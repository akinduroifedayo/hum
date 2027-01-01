import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { type ActorTx, withActor } from "@hum/db";
import type { AiFeature, CloseOutValues, DraftProposal } from "@hum/session";
import type { Change, Json } from "@hum/sync";
import { createAiGateway } from "../src/ai.ts";
import { closeIfAutomatic, NO_DRAFTING } from "../src/close-out.ts";
import { createCloseOutDrafts } from "../src/close-out-draft.ts";
import { createSyncService } from "../src/sync.ts";
import { REVIEW_UNDO_GRACE_MS } from "../src/undo-time.ts";
import { applyWorkOrderCommand } from "../src/work-orders.ts";
import {
  type DraftFixture,
  GOOD_ANSWER,
  MANAGED,
  setUpDrafts,
} from "./close-out-draft-fixture.ts";
import { beforeSwitching, setAi, whileSwitching } from "./late-ai-race.ts";
import {
  callHeaders,
  closeOutRuleAt,
  type Device,
  noCloseOutRequired,
  PASSWORD,
} from "./sync-harness.ts";

// A close-out draft that was ready before AI was switched off (#1800): nobody
// reads or accepts it, and the work is finished by hand. Invented data.

const PROPOSAL: DraftProposal = {
  problem: { key: "leaking", text: "Leaking" },
  cause: { key: "wear", text: "Wear" },
  remedy: { key: "replaced", text: "Replaced part" },
  parts_used: [{ name: "O-ring 12 mm", quantity: 2 }],
  follow_up: { title: "Check manifold seals on CP-03" },
};
const NOTHING: CloseOutValues = {
  problem: null,
  cause: null,
  remedy: null,
  parts_used: null,
  note: null,
};
const typedWords = (text: string) => ({ key: "other", text });
const BY_HAND = {
  problem: typedWords("air leak"),
  cause: typedWords("perished seal"),
  remedy: typedWords("new seal"),
  parts_used: [{ name: "Seal kit", quantity: 1 }],
};
const FEATURE: AiFeature = "structured_close_out";
const OFF = [
  { mode: "off" },
  { mode: "on", features: { [FEATURE]: false } },
] as const;
const AI_OFF = "work_order_closeout_draft_ai_off";

// biome-ignore lint/suspicious/noExplicitAny: answers are read loosely
type Loose = any;

describe("a ready close-out draft", () => {
  let f: DraftFixture;
  let guest: { id: string; token: string };
  let agent = "";
  const set = (change: Parameters<typeof setAi>[3]) =>
    setAi(f.h.appPool, f.h.admin, f.site.id, change);
  /** Without the settings' lock, which the request being held here has: as after a restart. */
  const unlocked = (mode: string) =>
    withActor(f.h.pool, f.h.admin, ({ client }) =>
      client.query("UPDATE site_ai_setting SET mode = $2 WHERE site_id = $1", [
        f.site.id,
        mode,
      ]),
    );
  const on = () => set({ mode: "on", features: { [FEATURE]: true } });

  const json = async (
    headers: Record<string, string>,
    method: string,
    path: string,
    body?: object,
  ): Promise<Loose> => {
    const res = await f.h.app.request(`http://hum.test${path}`, {
      method,
      headers: {
        ...callHeaders(headers),
        accept: "application/json, text/event-stream",
      },
      ...(body && { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    assert.ok(res.ok, `${method} ${path} ${text}`);
    return JSON.parse(/^data: (.*)$/m.exec(text)?.[1] ?? text);
  };

  before(async () => {
    f = await setUpDrafts();
    const as = (who: string) => f.h.bearer(f.token(who));
    const invited = await json(
      as("Planner"),
      "POST",
      `/api/sites/${f.site.id}/guests`,
      {
        name: "Gil Sample",
        email: "gil.sample@contractor.example",
        ends_on: "2099-12-31",
      },
    );
    const { token } = await json(
      {},
      "POST",
      `/api/links/${invited.link.token}`,
      { password: PASSWORD, client: "phone", device_id: randomUUID() },
    );
    guest = { id: invited.guest.id, token };
    const added = await json(
      f.h.bearer((await f.h.signIn(f.h.admin)).token),
      "POST",
      "/api/agents",
      {
        kind: "agent",
        name: "Sample helper",
        acts_for_id: null,
        sites: [{ site_id: f.site.id, roles: ["Planner"] }],
        company_role: null,
      },
    );
    agent = added.key.key;
  });
  after(() => f?.h.close());
  beforeEach(on);

  /** In progress with Hum's draft ready, the guest beside Dana. */
  const drafted = async () => {
    const wo = await f.inProgress();
    await f.call("Planner", "PATCH", `/api/work-orders/${wo}`, {
      assignee_ids: [f.id("Marco"), guest.id],
    });
    await f.record(wo);
    assert.equal((await f.draftOf(wo))?.state, "ready");
    return wo;
  };
  const stored = async (wo: string) =>
    (
      await f.h.pool.query(
        `SELECT d.*, (SELECT count(*)::int FROM closeout_ai_field x
           WHERE x.work_order_id = d.id) AS ledger,
           (SELECT count(*)::int FROM audit_entry e
             WHERE e.table_name = 'closeout_draft' AND e.record_id = d.id) AS entries
         FROM closeout_draft d WHERE d.id = $1`,
        [wo],
      )
    ).rows[0];

  const post = (who: string, wo: string, path: string, body: object) =>
    f.call(who, "POST", `/api/work-orders/${wo}/${path}`, body);
  const done = async (who: string, wo: string, path: string, body: object) => {
    const res = await post(who, wo, path, body);
    assert.equal(res.status, 200, `${path} ${JSON.stringify(res.body)}`);
    return res.body;
  };
  const confirmBody = { seen: NOTHING, proposal: PROPOSAL, edits: {} };
  const typed = async (wo: string) => {
    const edited = await f.call(
      "Dana",
      "PATCH",
      `/api/work-orders/${wo}/close-out`,
      BY_HAND,
    );
    assert.equal(edited.status, 200, JSON.stringify(edited.body));
    await done("Dana", wo, "close-out/confirm", {
      seen: { ...NOTHING, ...BY_HAND },
    });
  };
  /** Finished by hand, from In progress to Closed. */
  const closedByHand = async (wo: string) => {
    await typed(wo);
    await done("Dana", wo, "complete", { from: "in_progress" });
    const closed = await done("Supervisor", wo, "close", { from: "complete" });
    assert.equal(closed.work_order?.status, "closed");
    return closed;
  };

  /** What each way of reading the work order gives of its draft. */
  const readers = async (wo: string, phones: Device[] = []) => {
    const got: Record<string, unknown> = {};
    const path = `/api/work-orders/${wo}`;
    for (const who of ["Dana", "Supervisor", "Planner"])
      got[who] = (await f.call(who, "GET", path)).body.closeout_draft;
    const asGuest = f.h.bearer(guest.token);
    got.guest = (await json(asGuest, "GET", path)).closeout_draft;
    got["an agent's key"] = (
      await json(f.h.bearer(agent), "GET", path)
    ).closeout_draft;
    const called = await json(f.h.bearer(agent), "POST", "/api/mcp", {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "get_work_order", arguments: { work_order_id: wo } },
    });
    got.MCP = JSON.parse(called.result.content[0].text).closeout_draft;
    const first = async (headers: Record<string, string>) => {
      const rows: Loose[] = [];
      let cursors: Record<string, string> = {};
      for (let more = true; more; ) {
        const { pages } = await json(headers, "POST", "/api/sync/pull", {
          cursors,
        });
        rows.push(...pages.flatMap((p: Loose) => p.rows));
        more = pages.some((p: Loose) => p.more);
        cursors = Object.fromEntries(
          pages.map((p: Loose) => [p.site_id, p.cursor]),
        );
      }
      return rows.find((r) => r.table === "closeout_draft" && r.row.id === wo)
        ?.row;
    };
    got["a new phone"] = await first(f.h.bearer(f.token("Marco")));
    got["the guest's phone"] = await first(asGuest);
    for (const phone of phones) {
      await phone.engine.pull();
      got[`a phone that had it ${phones.indexOf(phone)}`] = phone.store.record(
        "closeout_draft",
        wo,
      )?.data;
    }
    return Object.fromEntries(
      Object.entries(got).map(([who, draft]) => [
        who,
        (draft as { state?: string } | null | undefined)?.state ?? null,
      ]),
    );
  };
  const every = (state: string | null, got: object) =>
    Object.fromEntries(Object.keys(got).map((who) => [who, state]));

  it("is read by no one while AI or its feature is off, and comes back as it was", async () => {
    const wo = await drafted();
    const phone = await f.h.device(f.id("Dana"), "ready-reads");
    const samsPhone = await f.h.device(f.id("Supervisor"), "ready-reads-2");
    const phones = [phone, samsPhone];
    let got = await readers(wo, phones);
    assert.deepEqual(got, every("ready", got));
    const before = await stored(wo);
    for (const off of OFF) {
      await set(off);
      got = await readers(wo, phones);
      assert.deepEqual(got, every(null, got), JSON.stringify(off));
      got = await readers(wo, phones);
      assert.deepEqual(got, every(null, got), "the same readers again");
      assert.deepEqual(await stored(wo), before, "kept as it was");
      await on();
      got = await readers(wo, phones);
      assert.deepEqual(got, every("ready", got));
    }
    await set({ features: { ask_hum: false } });
    got = await readers(wo, phones);
    assert.deepEqual(got, every("ready", got), "an unrelated feature");
    await set({ features: { ask_hum: true } });
  });

  it("stays readable once confirmed or dismissed, with its history", async () => {
    const wo = await drafted();
    await done("Dana", wo, "close-out/draft/confirm", confirmBody);
    const other = await drafted();
    await done("Dana", other, "close-out/draft/dismiss", {});
    await set({ mode: "off" });
    for (const [id, state] of [
      [wo, "confirmed"],
      [other, "dismissed"],
    ] as const) {
      const got = await readers(id);
      assert.deepEqual(got, every(state, got));
    }
    const { body } = await f.call("Dana", "GET", `/api/work-orders/${wo}`);
    assert.equal(body.closeout_ai_fields?.length, 5);
    assert.equal(body.closeout?.cause?.text, "Wear");
  });

  const push = (
    who: string,
    ...sent: [string, string, Change["op"], object][]
  ) =>
    json(f.h.bearer(f.token(who)), "POST", "/api/sync/push", {
      changes: sent.map(([table, record_id, op, fields]) => ({
        change_id: randomUUID(),
        site_id: f.site.id,
        table,
        record_id,
        op,
        fields: fields as Record<string, Json>,
        base: {},
        made_at: new Date().toISOString(),
        made_offline: true,
      })),
    }).then(({ receipts }) =>
      receipts.map((r: Loose) => (r.detail ? r.detail : r.outcome)),
    );

  it("is not accepted while AI is off: online, for someone else, tried again or queued on a phone", async () => {
    const wo = await drafted();
    const before = await stored(wo);
    for (const off of OFF) {
      await set(off);
      for (const [who, path, body] of [
        ["Dana", "draft/confirm", confirmBody],
        [
          "Dana",
          "draft/confirm",
          { ...confirmBody, edits: { cause: typedWords("my own words") } },
        ],
        [
          "Supervisor",
          "draft/confirm-for",
          {
            ...confirmBody,
            edits: { follow_up: null },
            for: f.id("Dana"),
            reason: "other",
            note: "Off shift",
          },
        ],
        ["Dana", "draft/retry", {}],
      ] as const) {
        const res = await post(who, wo, `close-out/${path}`, body);
        assert.deepEqual([res.status, res.body.error], [409, AI_OFF], path);
      }
      assert.deepEqual(
        await push("Dana", [
          "work_order_closeout",
          wo,
          "command",
          { kind: "confirm_draft", ...confirmBody },
        ]),
        [AI_OFF],
      );
      assert.deepEqual(await stored(wo), before);
      const { body } = await f.call("Dana", "GET", `/api/work-orders/${wo}`);
      assert.equal(body.closeout, null, "nothing of it was written");
    }
  });

  it("is refused when the switch is saved first, and kept when the accept is", async () => {
    const accept = (wo: string) => () =>
      post("Dana", wo, "close-out/draft/confirm", confirmBody);
    for (const off of OFF) {
      await on();
      const wo = await drafted();
      const before = await stored(wo);
      const late = await whileSwitching(
        f.h.pool,
        f.h.admin,
        f.site.id,
        off,
        accept(wo),
      );
      assert.deepEqual([late.status, late.body.error], [409, AI_OFF]);
      assert.deepEqual(await stored(wo), before);
      await on();
      const { answer, waited } = await beforeSwitching(
        f.h.pool,
        ["SELECT 1 FROM work_order WHERE id = $1 FOR UPDATE", [wo]],
        accept(wo),
        () => set(off),
      );
      assert.equal(answer.status, 200, JSON.stringify(answer.body));
      assert.ok(waited, "the switch waits for the whole of it");
      assert.equal((await stored(wo)).state, "confirmed");
    }
  });

  it("doesn't hold Close: typed and closed by hand online", async () => {
    for (const off of OFF) {
      await on();
      const wo = await drafted();
      const before = await stored(wo);
      await set(off);
      const waits = await post("Dana", wo, "complete", { from: "in_progress" });
      assert.equal(waits.body.error, "work_order_closeout_incomplete");
      const closed = await closedByHand(wo);
      assert.equal(closed.closeout?.cause?.text, "perished seal");
      assert.deepEqual(await stored(wo), before, "no decision is made up");
    }
  });

  it("doesn't hold Close: typed and closed from offline queues", async () => {
    const wo = await drafted();
    const before = await stored(wo);
    await set({ mode: "off" });
    assert.deepEqual(
      await push(
        "Dana",
        ["work_order_closeout", wo, "create", BY_HAND],
        [
          "work_order_closeout",
          wo,
          "command",
          { kind: "confirm", seen: { ...NOTHING, ...BY_HAND } },
        ],
        [
          "work_order",
          wo,
          "command",
          { kind: "complete", from: "in_progress" },
        ],
      ),
      ["applied", "applied", "applied"],
    );
    assert.deepEqual(
      await push("Supervisor", [
        "work_order",
        wo,
        "command",
        { kind: "close", from: "complete" },
      ]),
      ["applied"],
    );
    assert.deepEqual(await stored(wo), before);
  });

  it("is never applied to work closed by hand meanwhile, nor after it is reopened", async () => {
    const wo = await drafted();
    const before = await stored(wo);
    await set({ mode: "off" });
    await closedByHand(wo);
    await on();
    const phone = await f.h.device(f.id("Dana"), "ready-closed");
    const hidden = async (when: string) => {
      const got = await readers(wo, [phone]);
      assert.deepEqual(got, every(null, got), when);
      assert.deepEqual(await stored(wo), before, when);
    };
    await hidden("closed");
    const locked = await post("Dana", wo, "close-out/draft/confirm", {
      ...confirmBody,
      seen: { ...NOTHING, ...BY_HAND },
    });
    assert.equal(locked.body.error, "work_order_locked");

    await done("Supervisor", wo, "reopen", {
      from: "closed",
      reason: "Leak is back",
    });
    await hidden("reopened");
    for (const [path, body] of [
      ["draft/confirm", { ...confirmBody, seen: { ...NOTHING, ...BY_HAND } }],
      ["draft/retry", {}],
    ] as const) {
      const res = await post("Dana", wo, `close-out/${path}`, body);
      assert.equal(
        res.body.error,
        "work_order_closeout_draft_missing",
        `${path} ${res.status}`,
      );
    }
    await hidden("after both were refused");
    const { body } = await f.call("Dana", "GET", `/api/work-orders/${wo}`);
    assert.equal(body.closeout?.cause?.text, "perished seal");
    const status = String(body.work_order?.status);
    if (status === "in_progress")
      await done("Dana", wo, "complete", { from: status });
    await done("Supervisor", wo, "close", { from: "complete" });
    await hidden("closed again");
  });

  it("is not applied by accepting a phone's late confirm of it, with AI off or back on", async () => {
    const later = createSyncService({
      pool: f.h.appPool,
      now: () => Date.now() + REVIEW_UNDO_GRACE_MS + 60_000,
      drafting: f.h.closeOutDrafts.drafting,
    });
    for (const back of [false, true]) {
      await on();
      const wo = await drafted();
      const before = await stored(wo);
      await set({ mode: "off" });
      await closedByHand(wo);
      const accepted = { ...confirmBody, seen: { ...NOTHING, ...BY_HAND } };
      assert.deepEqual(
        await push("Dana", [
          "work_order_closeout",
          wo,
          "command",
          { kind: "confirm_draft", ...accepted },
        ]),
        ["late"],
      );
      if (back) await on();
      const { rows } = await f.h.pool.query<{ id: string; version: number }>(
        `SELECT c.id, o.version FROM sync_conflict c
         JOIN work_order_closeout o ON o.id = c.record_id
         WHERE c.route = 'review_queue' AND c.record_id = $1`,
        [wo],
      );
      const decided = await push("Supervisor", [
        "sync_conflict",
        rows[0]?.id as string,
        "command",
        { kind: "accept", seen: rows[0]?.version },
      ]);
      const { device_id } = await f.h.signIn(f.id("Supervisor"));
      await later.push(
        { person_id: f.id("Supervisor"), device_id, client: "phone" },
        [],
      );
      const why = `${back} ${decided}`;
      assert.deepEqual(await stored(wo), before, why);
      const { body } = await f.call("Dana", "GET", `/api/work-orders/${wo}`);
      assert.equal(body.closeout?.cause?.text, "perished seal", why);
      assert.equal(body.work_order?.status, "closed", why);
      assert.equal(body.closeout_draft, null, why);
    }
  });

  it("still being written when AI goes off doesn't hold Close, and is not sent again after", async () => {
    const wo = await f.inProgress();
    const sent = f.sent.length;
    f.reply.next = "hold";
    const recording = f.record(wo);
    try {
      await f.waitForRequest(sent);
      await unlocked("off");
      assert.equal(await f.draftOf(wo), null);
      await closedByHand(wo);
      await unlocked("on");
      await done("Supervisor", wo, "reopen", {
        from: "closed",
        reason: "Leak is back",
      });
      const later = createCloseOutDrafts({
        pool: f.h.appPool,
        gateway: createAiGateway({
          pool: f.h.appPool,
          config: MANAGED,
          fetch: async () => Response.json(GOOD_ANSWER),
        }),
        now: () => Date.now() + 10 * 60 * 1000,
      });
      assert.equal(await later.sweep(), 0);
      await later.idle();
      assert.equal(await f.draftOf(wo), null);
    } finally {
      f.reply.next = { status: 200, body: GOOD_ANSWER };
      f.release();
      await recording;
    }
    assert.notEqual((await stored(wo)).state, "ready");
    assert.equal(await f.draftOf(wo), null, "its answer came too late");
  });

  /** Hum's own pool, held still once after it has picked what to send again. */
  const pausedAfter = (picks: RegExp) => {
    const signal = () => {
      let say = () => {};
      const said = new Promise<void>((resolve) => {
        say = resolve;
      });
      return { said, say };
    };
    const picked = signal();
    const go = signal();
    const { appPool } = f.h;
    const pool = new Proxy(appPool, {
      get(target, key) {
        const value = Reflect.get(target, key, target);
        if (typeof value !== "function") return value;
        if (key !== "query") return value.bind(target);
        return async (sql: string, values?: unknown[]) => {
          const rows = await target.query(sql, values);
          if (!picks.test(sql)) return rows;
          picked.say();
          await go.said;
          return rows;
        };
      },
    });
    return { pool, picked: picked.said, go: go.say };
  };

  it("picked by the sweep, then closed by hand and reopened, is neither sent again nor changed", async () => {
    const wo = await f.inProgress();
    const asked = f.sent.length;
    f.reply.next = "hold";
    const recording = f.record(wo);
    try {
      await f.waitForRequest(asked);
      const before = await stored(wo);
      assert.equal(before.state, "drafting");
      const { pool, picked, go } = pausedAfter(
        /FROM closeout_draft d\s+JOIN work_order/,
      );
      let sends = 0;
      const sweeper = createCloseOutDrafts({
        pool,
        gateway: createAiGateway({
          pool: f.h.appPool,
          config: MANAGED,
          fetch: async () => {
            sends += 1;
            return Response.json(GOOD_ANSWER);
          },
        }),
        now: () => Date.now() + 10 * 60 * 1000,
      });
      const sweeping = sweeper.sweep();
      await picked;
      await unlocked("off");
      await closedByHand(wo);
      await done("Supervisor", wo, "reopen", {
        from: "closed",
        reason: "Leak is back",
      });
      await unlocked("on");
      go();
      assert.equal(await sweeping, 0);
      await sweeper.idle();
      assert.equal(sends, 0);
      assert.deepEqual(await stored(wo), before);

      // Nor by the first request's own answer, another note, or Try again.
      f.reply.next = { status: 200, body: GOOD_ANSWER };
      f.release();
      await recording;
      assert.deepEqual(await stored(wo), before, "its own answer");
      const sent = f.sent.length;
      await f.record(wo);
      assert.deepEqual(await stored(wo), before, "another note");
      const again = await post("Dana", wo, "close-out/draft/retry", {});
      assert.equal(again.body.error, "work_order_closeout_draft_missing");
      assert.equal(f.sent.length, sent);
      assert.deepEqual(await stored(wo), before, "Try again");
    } finally {
      f.reply.next = { status: 200, body: GOOD_ANSWER };
      f.release();
      await recording;
    }
  });

  it("whose first request fails after the work was closed by hand and reopened stays as it was", async () => {
    const wo = await f.inProgress();
    const asked = f.sent.length;
    f.reply.next = "hold";
    const recording = f.record(wo);
    await f.waitForRequest(asked);
    const before = await stored(wo);
    await unlocked("off");
    await closedByHand(wo);
    await done("Supervisor", wo, "reopen", {
      from: "closed",
      reason: "Leak is back",
    });
    f.reply.next = { status: 500, body: {} };
    f.release();
    await recording;
    f.reply.next = { status: 200, body: GOOD_ANSWER };
    assert.deepEqual(await stored(wo), before);
  });

  it("leaves a guest's phone alone when it is on work that isn't theirs", async () => {
    const theirs = await drafted();
    const other = await f.inProgress();
    await f.record(other);
    assert.equal((await f.draftOf(other))?.state, "ready");
    const pull = async (cursors: Record<string, string>) => {
      const res = await f.h.app.request("http://hum.test/api/sync/pull", {
        method: "POST",
        headers: callHeaders(f.h.bearer(guest.token)),
        body: JSON.stringify({ cursors }),
      });
      return { status: res.status, body: (await res.json()) as Loose };
    };
    const cursor = async () => {
      let cursors: Record<string, string> = {};
      for (let more = true; more; ) {
        const { body } = await pull(cursors);
        more = body.pages[0].more;
        cursors = { [f.site.id]: body.pages[0].cursor };
      }
      return cursors;
    };
    // Only the other draft is hidden for good: closed by hand, AI off.
    const held = await cursor();
    await set({ mode: "off" });
    const off = await pull(held);
    assert.notEqual(off.status, 200, "theirs is hidden");
    await closedByHand(other);
    await on();
    assert.equal((await pull(held)).status, 200, "only the other is hidden");
    await set({ mode: "off" });
    await closedByHand(theirs);
    await on();
    assert.notEqual((await pull(held)).status, 200, "theirs is hidden again");
  });

  it("of a type that closes by itself lets Complete close it while AI is off", async () => {
    await noCloseOutRequired(f.h.pool, f.site.id);
    await closeOutRuleAt(f.h.pool, f.site.id, "breakdown", {
      required: ["time"],
      close_automatically: true,
    });
    const held = await drafted();
    const waiting = await done("Dana", held, "complete", {
      from: "in_progress",
    });
    assert.equal(waiting.work_order?.status, "complete", "AI on: it waits");
    const wo = await drafted();
    await set({ mode: "off" });
    const closed = await done("Dana", wo, "complete", { from: "in_progress" });
    assert.equal(closed.work_order?.status, "closed");
    const byHand = await done("Supervisor", held, "close", {
      from: "complete",
    });
    assert.equal(byHand.work_order?.status, "closed");
  });

  it("names itself to the Close gate only while it is closed, also after a refused write", async () => {
    const rule = (close_automatically: boolean) =>
      closeOutRuleAt(f.h.pool, f.site.id, "breakdown", {
        required: [],
        close_automatically,
      });
    await rule(false);
    const wo = await drafted();
    const other = await drafted();
    await set({ mode: "off" });
    await f.h.pool.query(`
      CREATE FUNCTION test_refuse_close() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'test_refused' USING ERRCODE = 'P0001'; END $$;
      CREATE TRIGGER zz_test_refuse_close BEFORE UPDATE ON work_order
        FOR EACH ROW WHEN (NEW.status = 'closed') EXECUTE FUNCTION test_refuse_close()`);
    const named = async (tx: ActorTx) =>
      (
        await tx.client.query(
          "SELECT coalesce(current_setting('hum.closeout_draft_hidden', true), '') AS id",
        )
      ).rows[0].id;
    await done("Dana", wo, "complete", { from: "in_progress" });
    await rule(true);
    try {
      await withActor(f.h.appPool, f.h.admin, async (tx) => {
        assert.equal(await closeIfAutomatic(tx, wo, NO_DRAFTING), false);
        assert.equal(await named(tx), "", "a refused automatic close");
        await tx.client.query("SAVEPOINT one");
        await assert.rejects(
          applyWorkOrderCommand(
            tx,
            f.id("Supervisor"),
            wo,
            { kind: "close", from: "complete" },
            undefined,
            null,
            Date.now,
            NO_DRAFTING,
          ),
          /test_refused/,
        );
        await tx.client.query("ROLLBACK TO SAVEPOINT one");
        assert.equal(await named(tx), "", "a refused Close");
      });
    } finally {
      await f.h.pool.query("DROP FUNCTION test_refuse_close CASCADE");
    }
    await withActor(f.h.appPool, f.h.admin, async (tx) => {
      assert.equal(await closeIfAutomatic(tx, wo, NO_DRAFTING), true);
      assert.equal(await named(tx), "", "after it closed");
      const { rows } = await tx.client.query(
        "SELECT hum_closeout_refusal(w) AS why FROM work_order w WHERE id = $1",
        [other],
      );
      assert.equal(rows[0].why, "work_order_closeout_unconfirmed");
    });
  });
});
