import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import {
  AGENT_WRITES_HEADER,
  agentWrites,
  parseAgentProposalAnswer,
  parseAgentWrittenAnswer,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { createAgentsService } from "../src/agents.ts";
import { createApp } from "../src/app.ts";
import { REVIEW_UNDO_GRACE_MS } from "../src/undo-time.ts";
import {
  type Answer,
  commentIn,
  errorOf,
  proposalIn,
  read,
} from "./answers.ts";
import {
  callHeaders,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

// An Admin cuts a program off at the moment a person confirms what it
// proposed, Hum saves it, or it writes under its grant (#1473). Each side
// runs on its own PostgreSQL connection. One stops just before its COMMIT
// with its locks held, and the other runs until it ends or PostgreSQL says it
// waits, so no sleep decides an order. Invented sample data only.

/** Holds the first COMMIT of a transaction that ran `match`, with its locks. */
interface Gate {
  match: RegExp;
  reached: () => void;
  open: Promise<void>;
}

function later() {
  let resolve = () => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function gatedPool(pool: Pool) {
  let gate: Gate | null = null;
  const own = <T extends object>(target: T, key: PropertyKey) => {
    const value = Reflect.get(target, key);
    return typeof value === "function" ? value.bind(target) : value;
  };
  const watch = (client: PoolClient) => {
    let mine: Gate | null = null;
    return new Proxy(client, {
      get(target, key) {
        if (key !== "query") return own(target, key);
        return async (...args: unknown[]) => {
          const [sql] = args;
          const text = typeof sql === "string" ? sql : "";
          if (gate?.match.test(text)) {
            mine = gate;
            gate = null;
          }
          if (text === "COMMIT" && mine) {
            mine.reached();
            await mine.open;
            mine = null;
          }
          return Reflect.apply(target.query, target, args);
        };
      },
    });
  };
  return {
    pool: new Proxy(pool, {
      get: (target, key) =>
        key === "connect"
          ? async () => watch(await target.connect())
          : own(target, key),
    }),
    hold(match: RegExp) {
      const reached = later();
      const open = later();
      gate = { match, reached: reached.resolve, open: open.promise };
      return { reached: reached.promise, open: open.resolve };
    },
  };
}

const KINDS = ["comment", "comment_edit", "meter_reading"] as const;
type Kind = (typeof KINDS)[number];
const CUTS = ["read only", "role removed", "key revoked", "grant off"] as const;
type Cut = (typeof CUTS)[number];

const ENV = { incoming: { socket: { remoteAddress: "192.0.2.10" } } };
const WHY = { reason: "The run log shows the same fault twice" };
/** What each side writes, for the gate to know its transaction by. */
const CUT_WRITES =
  /^UPDATE "(agent|site_member|agent_key|agent_grant)"|^\s*UPDATE site_member/;
const CONFIRM_WRITES = /^UPDATE "agent_proposal"/;
const POST_WRITES = /INSERT INTO "?(comment_version|meter_reading)\b/;

describe("cutting a program off while its write is confirmed, saved or made (#1473)", () => {
  let h: SyncHarness;
  let clock = Date.now();
  let site = "";
  let bay = "";
  let meter = "";
  let tess = "";
  let mine: ReturnType<typeof side>;
  let theirs: ReturnType<typeof side>;
  let made = 0;

  /** The server's own services, and its app, on a pool whose COMMIT can be held. */
  function side() {
    const gate = gatedPool(h.appPool);
    const { relay: _, ...rest } = services(
      gate.pool,
      undefined,
      undefined,
      () => clock,
    );
    const agents = createAgentsService({
      pool: gate.pool,
      callsPerMinute: 10_000,
    });
    const app = createApp({
      checkDatabase: async () => ({ version: "test" }),
      services: { ...rest, agents },
    });
    return { gate, agents, app, proposals: rest.agentProposals };
  }

  before(async () => {
    h = await startSyncHarness({ now: () => clock });
    mine = side();
    theirs = side();
    site = (await h.createSite("North Works", [])).id;
    tess = await h.person("Tess Sample");
    await withActor(h.pool, h.admin, async (tx) => {
      await createRecord(tx, "site_member", {
        site_id: site,
        person_id: tess,
        roles: ["Technician"],
      });
      bay = (
        await createRecord(tx, "location", { site_id: site, name: "Bay 2" })
      ).id;
      const pump = await createRecord(tx, "asset", {
        site_id: site,
        location_id: bay,
        name: "Sample Pump P-7",
      });
      meter = (
        await createRecord(tx, "meter", {
          site_id: site,
          asset_id: pump.id,
          name: "Run hours",
          kind: "hours",
          unit: "hr",
        })
      ).id;
    });
  });
  after(() => h?.close());

  interface Program {
    id: string;
    name: string;
    key: string;
    keyId: string;
  }

  async function program(): Promise<Program> {
    const name = `Bot ${++made}`;
    const added = await mine.agents.add(h.admin, {
      name,
      kind: "agent",
      acts_for_id: null,
      sites: [{ site_id: site, roles: ["Technician"] }],
      company_role: null,
    });
    assert.ok(!("error" in added), JSON.stringify(added));
    const [key] = added.agent.keys;
    assert.ok(key, `no key in ${JSON.stringify(added.agent)}`);
    return {
      id: added.agent.id,
      name,
      key: added.key.key,
      keyId: key.id,
    };
  }

  const grant = (who: Program, kind: Kind, on: boolean, by = mine) =>
    by.agents.setGrant(h.admin, who.id, {
      site_id: site,
      action:
        kind === "meter_reading" ? "recordMeterReading" : "commentOnWorkOrders",
      on,
    });

  /** Cuts the program off as an Admin does, on `theirs`' connections. */
  async function cutOff(who: Program, kind: Kind, cut: Cut): Promise<void> {
    const { agents } = theirs;
    const done =
      cut === "read only"
        ? await agents.setReadOnly(h.admin, who.id, { on: true })
        : cut === "role removed"
          ? await agents.changeRoles(h.admin, who.id, {
              scope: "site",
              site_id: site,
              roles: [],
              from: ["Technician"],
            })
          : cut === "key revoked"
            ? await agents.revokeKey(h.admin, who.id, who.keyId)
            : await grant(who, kind, false, theirs);
    assert.ok(!("error" in done), `${cut}: ${JSON.stringify(done)}`);
  }

  async function write(
    who: Program,
    method: string,
    path: string,
    body: object,
  ): Promise<Answer> {
    const res = await mine.app.request(
      `http://hum.test${path}`,
      {
        method,
        headers: callHeaders({
          authorization: `Bearer ${who.key}`,
          [AGENT_WRITES_HEADER]: agentWrites.join(),
        }),
        body: JSON.stringify({ ...body, ...WHY }),
      },
      ENV,
    );
    return {
      from: `${who.name}: ${method} ${path}`,
      status: res.status,
      body: await res.json(),
    };
  }

  const makeOrder = async () =>
    (
      await withActor(h.pool, h.admin, (tx) =>
        createRecord(tx, "work_order", {
          site_id: site,
          location_id: bay,
          title: `Check guard ${++made}`,
          work_type: "corrective",
          status: "approved",
          urgency: "normal",
          priority: 3,
          target_from: new Date(),
          finish_by: new Date(),
        }),
      )
    ).id;

  /** One write of the kind, by the program, as its key makes it. */
  async function ask(who: Program, kind: Kind) {
    const order = await makeOrder();
    const at = `/api/work-orders/${order}/comments`;
    const text = (body: string) => ({ body, mentions: [] });
    if (kind === "meter_reading")
      return () =>
        write(who, "POST", `/api/sites/${site}/meters/${meter}/readings`, {
          value: 100 + ++made,
          recorded_at: new Date(clock).toISOString(),
        });
    if (kind === "comment")
      return () => write(who, "POST", at, text("Same fault as last week"));
    await grant(who, kind, true);
    const own = await write(who, "POST", at, text("First words"));
    await grant(who, kind, false);
    return () =>
      write(who, "PATCH", `${at}/${commentIn(own)}`, text("Better words"));
  }

  /** `done` once `second` ended, or `waits` once PostgreSQL shows it blocked by a lock. */
  async function endsOrWaits(second: Promise<unknown>) {
    let ended = false;
    const end = () => {
      ended = true;
    };
    second.then(end, end);
    for (;;) {
      const { rows } = await h.pool.query<{ blocked: number }>(
        `SELECT count(*)::int AS blocked FROM pg_stat_activity
         WHERE datname = current_database() AND cardinality(pg_blocking_pids(pid)) > 0`,
      );
      if (ended) return "ends";
      if ((rows[0]?.blocked ?? 0) > 0) return "waits";
    }
  }

  /** Runs `first` to just before its COMMIT, then `second`, then lets `first` end. */
  async function overlap<A, B>(
    first: () => Promise<A>,
    gate: { reached: Promise<void>; open: () => void },
    second: () => Promise<B>,
  ) {
    const one = first();
    await Promise.race([
      gate.reached,
      one.then((answer) => {
        throw new Error(`ended before its gate: ${JSON.stringify(answer)}`);
      }),
    ]);
    const two = second();
    const other = await endsOrWaits(two);
    gate.open();
    return { first: await one, second: await two, other };
  }

  /** Every entry the write and its proposal left, and what was posted. */
  async function left(id: string) {
    const { rows: entries } = await h.pool.query<{ line: string }>(
      `SELECT concat_ws(' ', e.table_name, e.action, 'by', p.name,
         'grant ' || array_to_string(e.grant_actions, ',')) AS line
       FROM audit_entry e LEFT JOIN person p ON p.id::text = e.created_by
       WHERE e.record_id = $1 ORDER BY e.id`,
      [id],
    );
    const { rows: posted } = await h.pool.query<{ by: string }>(
      `SELECT created_by AS by FROM comment_version WHERE id = $1
       UNION ALL SELECT created_by FROM meter_reading WHERE id = $1`,
      [id],
    );
    const { rows: halves } = await h.pool.query(
      `SELECT 1 FROM comment c WHERE NOT EXISTS (SELECT 1 FROM comment_version v WHERE v.comment_id = c.id)`,
    );
    assert.equal(halves.length, 0, "no comment without its words");
    return { entries: entries.map((e) => e.line), posted };
  }

  async function confirm(id: string) {
    const detail = await mine.proposals.detail(tess, id, agentWrites);
    assert.ok(!("error" in detail), JSON.stringify(detail));
    return mine.proposals.confirm(tess, id, { seen: detail.proposal.seen });
  }
  const pastUndo = () => {
    clock += REVIEW_UNDO_GRACE_MS + 1;
  };

  const MOMENTS = {
    "just before the confirm": async (id: string, cut: () => Promise<void>) => {
      await cut();
      const confirmed = await confirm(id);
      pastUndo();
      return {
        confirmed,
        saved: await mine.proposals.finalizeDue(),
        other: "",
      };
    },
    "open while the confirm runs": async (
      id: string,
      cut: () => Promise<void>,
    ) => {
      const gate = theirs.gate.hold(CUT_WRITES);
      const { second, other } = await overlap(cut, gate, () => confirm(id));
      pastUndo();
      return {
        confirmed: second,
        saved: await mine.proposals.finalizeDue(),
        other: `confirm ${other}`,
      };
    },
    "started while the confirm holds its locks": async (
      id: string,
      cut: () => Promise<void>,
    ) => {
      const gate = mine.gate.hold(CONFIRM_WRITES);
      const { first, other } = await overlap(() => confirm(id), gate, cut);
      pastUndo();
      return {
        confirmed: first,
        saved: await mine.proposals.finalizeDue(),
        other: `cut ${other}`,
      };
    },
    "during Undo": async (id: string, cut: () => Promise<void>) => {
      const confirmed = await confirm(id);
      await cut();
      pastUndo();
      return {
        confirmed,
        saved: await mine.proposals.finalizeDue(),
        other: "",
      };
    },
    "open while Hum saves": async (id: string, cut: () => Promise<void>) => {
      const confirmed = await confirm(id);
      pastUndo();
      const gate = theirs.gate.hold(CUT_WRITES);
      const { second, other } = await overlap(cut, gate, () =>
        mine.proposals.finalizeDue(),
      );
      return { confirmed, saved: second, other: `save ${other}` };
    },
    "started while Hum's save holds its locks": async (
      id: string,
      cut: () => Promise<void>,
    ) => {
      const confirmed = await confirm(id);
      pastUndo();
      const gate = mine.gate.hold(CONFIRM_WRITES);
      const { first, other } = await overlap(
        () => mine.proposals.finalizeDue(),
        gate,
        cut,
      );
      return { confirmed, saved: first, other: `cut ${other}` };
    },
  };

  for (const kind of KINDS)
    for (const cut of CUTS)
      it(`${kind}, ${cut}: a person's confirm saves it once as the program's, whenever the cut lands`, async (t) => {
        for (const [moment, run] of Object.entries(MOMENTS)) {
          const who = await program();
          const asked = await (await ask(who, kind))();
          assert.equal(asked.status, 202, JSON.stringify(asked.body));
          const id = proposalIn(asked);
          // On from here, so there is one to remove; the proposal came before it.
          await grant(who, kind, true);
          const done = await run(id, () => cutOff(who, kind, cut));
          const refused =
            "error" in done.confirmed ? done.confirmed.error : undefined;
          const { entries, posted } = await left(id);
          t.diagnostic(
            [
              kind,
              cut,
              moment,
              done.other || "one after the other",
              refused ?? "confirmed",
              posted.length === 1 ? "posted" : `posted ${posted.length} times`,
              entries.join("; ").replaceAll(who.name, "the program"),
            ].join(" | "),
          );
          assert.equal(refused, undefined, moment);
          assert.equal(done.saved, 1, moment);
          assert.deepEqual(posted, [{ by: who.id }], moment);
          assert.deepEqual(
            entries,
            [
              `agent_proposal create by ${who.name}`,
              "agent_proposal update by Tess Sample",
              ...(kind === "comment" ? [`comment create by ${who.name}`] : []),
              `${kind === "meter_reading" ? kind : "comment_version"} create by ${who.name}`,
              "agent_proposal update by Tess Sample",
            ],
            moment,
          );
          const { rows: decision } = await h.pool.query(
            "SELECT status, decided_by, pending, undo_until FROM agent_proposal WHERE id = $1",
            [id],
          );
          assert.deepEqual(
            decision,
            [
              {
                status: "confirmed",
                decided_by: tess,
                pending: null,
                undo_until: null,
              },
            ],
            moment,
          );
          assert.equal(await mine.proposals.finalizeDue(), 0);
        }
      });

  /** What a write under the grant gets when the cut commits before Hum looks. */
  const REFUSED: Record<Cut, [number, string | undefined]> = {
    "read only": [403, "agent_read_only"],
    "role removed": [404, "not_found"],
    "key revoked": [401, "key_refused"],
    "grant off": [202, undefined],
  };
  for (const kind of KINDS)
    for (const cut of CUTS)
      it(`${kind}, ${cut}: a write under the grant is saved whole or not at all`, async (t) => {
        const say = async (moment: string, other: string, res: Answer) => {
          const proposal =
            res.status === 202
              ? read(res, parseAgentProposalAnswer).proposal
              : null;
          const written =
            res.status === 200
              ? read(res, parseAgentWrittenAnswer).written
              : null;
          const id =
            proposal?.id ??
            written?.reading?.id ??
            (
              await h.pool.query<{ id: string }>(
                "SELECT id FROM comment_version WHERE comment_id = $1 ORDER BY number DESC LIMIT 1",
                [written?.comment?.id ?? null],
              )
            ).rows[0]?.id;
          const { entries, posted } = id
            ? await left(id)
            : { entries: [], posted: [] };
          t.diagnostic(
            [
              `${kind} under its grant`,
              cut,
              moment,
              other,
              `${res.status} ${errorOf(res) ?? (written ? "written" : "proposal")}`,
              posted.length === 1 ? "posted" : "not posted",
              entries
                .map((e) => e.replace(/Bot \d+/, "the program"))
                .join("; "),
            ].join(" | "),
          );
          assert.equal(posted.length, res.status === 200 ? 1 : 0, moment);
          for (const line of entries.filter((e) => !e.startsWith("agent_")))
            assert.match(line, / by Bot \d+ grant (comment|record)/);
        };
        const start = async () => {
          const who = await program();
          const post = await ask(who, kind);
          await grant(who, kind, true);
          return { post, cutNow: () => cutOff(who, kind, cut) };
        };
        const [status, error] =
          kind === "meter_reading" && cut === "role removed"
            ? [403, "role_refused"]
            : REFUSED[cut];

        const first = await start();
        await first.cutNow();
        const late = await first.post();
        await say("cut first", "one after the other", late);
        assert.deepEqual([late.status, errorOf(late)], [status, error]);

        const open = await start();
        const cutGate = theirs.gate.hold(CUT_WRITES);
        const during = await overlap(open.cutNow, cutGate, open.post);
        await say("cut open", `post ${during.other}`, during.second);
        // It waits for the cut, except for a role, which no write locks: then it
        // is saved before the cut commits.
        const waits = cut !== "role removed";
        assert.equal(during.other, waits ? "waits" : "ends");
        assert.deepEqual(
          [during.second.status, errorOf(during.second)],
          waits ? [status, error] : [200, undefined],
        );

        const held = await start();
        const postGate = mine.gate.hold(POST_WRITES);
        const before = await overlap(held.post, postGate, held.cutNow);
        await say("post open", `cut ${before.other}`, before.first);
        assert.equal(before.first.status, 200, JSON.stringify(before.first));
      });
});
