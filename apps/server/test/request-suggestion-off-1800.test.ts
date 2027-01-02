import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { createRecord, type RecordFields, withActor } from "@hum/db";
import type { AiFeature, RequestSuggestion, Urgency } from "@hum/session";
import { createRequestSuggestions } from "../src/request-suggestions.ts";
import { beforeSwitching, setAi, whileSwitching } from "./late-ai-race.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

// A Planner's decision that names Hum's suggestion for a request, when triage
// suggestions are off by the time it reaches Hum (#1800). What only the
// suggestion filled in isn't applied; what the person chose is. Invented data.

// biome-ignore lint/suspicious/noExplicitAny: test answers are read loosely
type Body = any;

describe("a decision on a withdrawn request suggestion", () => {
  let h: SyncHarness;
  let site: string;
  let line: string;
  let planner: string;
  let token: string;
  before(async () => {
    h = await startSyncHarness();
    site = (await h.createSite("Sample Works", [])).id;
    planner = await h.person("Sample Planner");
    token = (await h.signIn(planner)).token;
    line = await withActor(h.pool, h.admin, async (tx) => {
      await createRecord(tx, "site_member", {
        site_id: site,
        person_id: planner,
        roles: ["Planner"],
      });
      const place = await createRecord<RecordFields>(tx, "location", {
        site_id: site,
        name: "Dock 2",
      });
      return place.id;
    });
  });
  after(() => h?.close());
  const ai = (change: {
    mode?: "on" | "off";
    features?: Partial<Record<AiFeature, boolean>>;
  }) => setAi(h.appPool, h.admin, site, change);
  const ON = {
    mode: "on",
    features: { triage_suggestions: true, ask_hum: true },
  } as const;
  const OFFS = [
    ["the site's AI", { mode: "off" }],
    ["triage suggestions", { features: { triage_suggestions: false } }],
  ] as const;
  beforeEach(() => ai(ON));

  const call = async (path: string, body: unknown): Promise<Body> => {
    const res = await h.app.request(`http://hum.test${path}`, {
      method: "POST",
      headers: { ...h.bearer(token), "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };
  const decide = (id: string, body: object) =>
    call(`/api/requests/${id}/decision`, body);

  let words = 0;
  const sent = async (text: string) => {
    const id = randomUUID();
    await withActor(h.pool, `request:${id}`, (tx) =>
      createRecord(tx, "request", {
        id,
        site_id: site,
        location_id: line,
        description: text,
        token_hash: createHash("sha256").update(id).digest("hex"),
        device_hash: "b".repeat(64),
        ip_hash: "b".repeat(64),
      }),
    );
    return id;
  };
  /** A request, one like it, and Hum's suggestion: High, and a match. */
  async function suggested() {
    words += 1;
    const text = `Leveller${words} lip${words} stuck${words} halfway${words}`;
    const made = await call(`/api/sites/${site}/work-orders`, {
      asset_id: null,
      location_id: line,
      title: text,
      work_type: "corrective",
      urgency: "normal",
    });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const related = await sent(text);
    const id = await sent(text);
    const found = await createRequestSuggestions({
      pool: h.pool,
      gateway: {
        ready: async () => true,
        send: async () => ({
          sent: true,
          status: 200,
          body: { value: "high", reason: "The dock is blocked." },
        }),
      },
    }).read(planner, site, id);
    assert.ok("suggestion" in found && found.suggestion, "it is suggested");
    const suggestion: RequestSuggestion = found.suggestion;
    assert.equal(suggestion.urgency?.value, "high");
    assert.equal(suggestion.duplicate?.work_order_id, made.body.work_order.id);
    assert.equal(suggestion.related_request_id, related);
    return {
      id,
      related,
      suggestion,
      match: made.body.work_order.id as string,
    };
  }
  const approve = (urgency: Urgency, over: object) => ({
    kind: "approve",
    work_order_id: randomUUID(),
    title: "Free the dock leveller",
    work_type: "corrective",
    urgency,
    ...over,
  });
  /** The request now, with what its row says of the suggestion. */
  const now = async (id: string) =>
    (
      await h.pool.query(
        `SELECT state, version, work_order_id, decided_suggestion_id AS named,
           suggestion_urgency_decision AS urgency,
           suggestion_duplicate_decision AS duplicate
         FROM request WHERE id = $1`,
        [id],
      )
    ).rows[0];
  const NOTHING = { named: null, urgency: null, duplicate: null };
  const said = ({ named, urgency, duplicate }: Body) => ({
    named,
    urgency,
    duplicate,
  });
  const orders = async () =>
    (await h.pool.query("SELECT count(*)::int AS n FROM work_order")).rows[0].n;
  const NEEDS_URGENCY = {
    error: "invalid",
    field: "urgency",
    problem: "required",
  };
  const NEEDS_TARGET = {
    error: "invalid",
    field: "work_order_id",
    problem: "required",
  };

  for (const [what, off] of OFFS) {
    describe(`with ${what} off`, () => {
      it("doesn't take an urgency only the suggestion filled in, and changes nothing", async () => {
        const { id, suggestion } = await suggested();
        const was = await now(id);
        const made = await orders();
        await ai(off);
        const body = approve("high", { suggestion_id: suggestion.id });
        assert.deepEqual(await decide(id, body), {
          status: 400,
          body: NEEDS_URGENCY,
        });
        assert.deepEqual(await now(id), was);
        assert.equal(await orders(), made);
        // A person picks it: that is their decision, and nobody else's.
        const picked = { ...body, suggestion_id: undefined };
        assert.equal((await decide(id, picked)).status, 200);
        assert.deepEqual(said(await now(id)), NOTHING);
      });

      it("doesn't take a target only the suggestion filled in, nor its related request", async () => {
        const { id, related, suggestion, match } = await suggested();
        const was = [await now(id), await now(related)];
        await ai(off);
        const merge = {
          kind: "merge",
          work_order_id: match,
          suggestion_id: suggestion.id,
        };
        assert.deepEqual((await decide(id, merge)).body, NEEDS_TARGET);
        for (const over of [{}, { own_choice: true }]) {
          const both = { ...merge, ...over, related_request_id: related };
          const answer = await decide(id, both);
          assert.equal(answer.body.error, "related_request_unavailable");
        }
        assert.deepEqual([await now(id), await now(related)], was);
      });

      it("takes what the person chose, equal or not, and says nothing of the suggestion", async () => {
        const choices = await Promise.all(
          [1, 2, 3, 4, 5].map(() => suggested()),
        );
        await ai(off);
        const other = choices[4]?.match as string;
        const bodies = [
          approve("high", { own_choice: true }),
          approve("low", {}),
          { kind: "merge", work_order_id: choices[2]?.match, own_choice: true },
          { kind: "merge", work_order_id: other },
          { kind: "reject", reason: "Already fixed" },
        ];
        for (const [i, body] of bodies.entries()) {
          const { id, suggestion } = choices[i] as (typeof choices)[number];
          const answer = await decide(id, {
            ...body,
            suggestion_id: suggestion.id,
          });
          assert.equal(answer.status, 200, JSON.stringify([body, answer.body]));
          assert.deepEqual(said(await now(id)), NOTHING);
        }
        const first = choices[0]?.id as string;
        const { rows } = await h.pool.query(
          "SELECT urgency FROM work_order WHERE id = $1",
          [(await now(first)).work_order_id],
        );
        assert.equal(rows[0].urgency, "high");
      });

      it("keeps a phone's queued default for a person to decide, and applies their own choice", async () => {
        const [filled, chosen] = [await suggested(), await suggested()];
        const phone = await h.device(planner, `phone-${randomUUID()}`);
        await phone.engine.syncUntilDrained();
        const queue = (of: typeof filled, over: object) =>
          phone.store.command(
            "request",
            of.id,
            approve("high", { suggestion_id: of.suggestion.id, ...over }),
          );
        queue(filled, {});
        queue(chosen, { own_choice: true });
        await ai(off);
        await phone.engine.syncUntilDrained();
        assert.deepEqual(
          phone.store
            .notApplied()
            .map((r) => [r.change.record_id, r.reason, r.detail]),
          [[filled.id, "invalid", "urgency_invalid"]],
        );
        assert.equal((await now(filled.id)).state, "sent");
        assert.equal((await now(chosen.id)).state, "approved");
        assert.deepEqual(said(await now(chosen.id)), NOTHING);
        // Deciding it again by hand works, from the same phone.
        phone.store.command("request", filled.id, approve("high", {}));
        await phone.engine.syncUntilDrained();
        assert.equal((await now(filled.id)).state, "approved");
      });

      it("is settled by whichever was saved first, the switch or the decision", async () => {
        const [first, second] = [await suggested(), await suggested()];
        const byDefault = (of: typeof first) => () =>
          decide(of.id, approve("high", { suggestion_id: of.suggestion.id }));
        const late = await whileSwitching(
          h.appPool,
          h.admin,
          site,
          { mode: "on", ...off },
          byDefault(first),
        );
        assert.deepEqual(late.body, NEEDS_URGENCY);
        assert.equal((await now(first.id)).state, "sent");
        await ai(ON);
        const { answer, waited } = await beforeSwitching(
          h.appPool,
          ["SELECT 1 FROM request WHERE id = $1 FOR UPDATE", [second.id]],
          byDefault(second),
          () => ai(off),
        );
        assert.equal(answer.status, 200, JSON.stringify(answer.body));
        assert.ok(waited, "the switch waits for the decision");
        assert.equal((await now(second.id)).urgency, "accepted");
      });
    });
  }

  it("doesn't apply a late decision's withdrawn default when a Supervisor accepts it", async () => {
    const admin = (await h.signIn(h.admin)).token;
    const as = async (who: string, method: string, path: string, body = {}) => {
      const res = await h.app.request(`http://hum.test${path}`, {
        method,
        headers: { ...h.bearer(who), "content-type": "application/json" },
        ...(method === "GET" ? {} : { body: JSON.stringify(body) }),
      });
      return { status: res.status, body: (await res.json()) as Body };
    };
    const boss = await h.person("Sample Supervisor");
    const gone = await h.person("Returning Planner");
    await withActor(h.pool, h.admin, async (tx) => {
      for (const [person_id, role] of [
        [boss, "Supervisor"],
        [gone, "Planner"],
      ])
        await createRecord(tx, "site_member", {
          site_id: site,
          person_id,
          roles: [role],
        });
    });
    const bossToken = (await h.signIn(boss)).token;
    const phone = await h.signIn(gone);
    const { access } = await h.httpTransport(phone.token).pull({ cursors: {} });
    const [filled, chosen, undone] = [
      await suggested(),
      await suggested(),
      await suggested(),
    ];
    const change = (of: typeof filled, over: object) => ({
      change_id: randomUUID(),
      table: "request",
      record_id: of.id,
      site_id: site,
      op: "command" as const,
      fields: approve("high", { suggestion_id: of.suggestion.id, ...over }),
      base: {},
      made_at: new Date().toISOString(),
      made_offline: true,
      access,
    });
    const changes = [
      change(filled, {}),
      change(chosen, { own_choice: true }),
      change(undone, {}),
    ];
    const person = `/api/people/${gone}`;
    assert.equal((await as(admin, "POST", `${person}/end-access`)).status, 200);
    const restored = await as(admin, "POST", `${person}/restore`);
    const back = await as(
      admin,
      "POST",
      `/api/links/${restored.body.link.token}`,
      {
        password: "restored sample password",
        client: "phone",
        device_id: phone.device_id,
      },
    );
    assert.equal(back.status, 200, JSON.stringify(back.body));
    const { receipts } = await h
      .httpTransport(back.body.token)
      .push({ changes: changes as never });
    assert.deepEqual(
      receipts.map((r) => r.outcome),
      ["late", "late", "late"],
    );
    const queue = await as(bossToken, "GET", `/api/sites/${site}/conflicts`);
    const accept = async (review: string) => {
      const item = queue.body.review.find((r: Body) => r.row.id === review);
      const { receipts } = await h.httpTransport(bossToken).push({
        changes: [
          {
            change_id: randomUUID(),
            table: "sync_conflict",
            record_id: review,
            site_id: site,
            op: "command",
            fields: { kind: "accept", seen: item.record.version },
            base: {},
            made_at: new Date().toISOString(),
          },
        ],
      });
      return receipts[0];
    };
    const [one, two, three] = receipts as { review_id: string }[];
    assert.ok(one && two && three);
    // The switch falls in this one's time to undo.
    assert.equal((await accept(three.review_id))?.outcome, "applied");
    await ai({ mode: "off" });
    const refused = await accept(one.review_id);
    assert.ok(refused?.outcome === "refused");
    assert.equal(refused.detail, "urgency_invalid");
    assert.equal((await accept(two.review_id))?.outcome, "applied");
    await withActor(h.pool, h.admin, ({ client }) =>
      client.query(
        "UPDATE sync_conflict SET undo_until = now() - interval '1 second' WHERE undo_until IS NOT NULL",
      ),
    );
    await h.sync.finalizeDue();
    assert.equal((await now(filled.id)).state, "sent");
    assert.equal((await now(undone.id)).state, "sent");
    assert.equal((await now(chosen.id)).state, "approved");
    assert.deepEqual(said(await now(chosen.id)), NOTHING);
  });

  it("answers a decision already made the same way after the switch", async () => {
    const { id, suggestion } = await suggested();
    const body = approve("high", { suggestion_id: suggestion.id });
    assert.equal((await decide(id, body)).status, 200);
    await ai({ mode: "off" });
    assert.equal((await decide(id, body)).status, 200);
  });

  it("records what became of it while it is on, and with another feature off", async () => {
    await ai({ features: { ask_hum: false } });
    for (const [body, said_] of [
      [approve("high", {}), ["accepted", "rejected"]],
      [approve("high", { own_choice: true }), ["accepted", "rejected"]],
      [approve("low", {}), ["edited", "rejected"]],
      [{ kind: "reject", reason: "Already fixed" }, ["rejected", "rejected"]],
    ] as const) {
      const { id, suggestion } = await suggested();
      const named = { ...body, suggestion_id: suggestion.id };
      assert.equal((await decide(id, named)).status, 200);
      const row = await now(id);
      assert.deepEqual([row.urgency, row.duplicate], said_);
      assert.equal(row.named, suggestion.id);
    }
    const { id, related, suggestion, match } = await suggested();
    const merged = await decide(id, {
      kind: "merge",
      work_order_id: match,
      suggestion_id: suggestion.id,
      related_request_id: related,
    });
    assert.equal(merged.status, 200);
    assert.equal((await now(related)).state, "merged");
  });

  it("refuses the person's mark with no suggestion, or on a rejection", async () => {
    const { id, suggestion } = await suggested();
    for (const body of [
      approve("high", { own_choice: true }),
      approve("high", { suggestion_id: suggestion.id, own_choice: false }),
      {
        kind: "reject",
        reason: "No",
        suggestion_id: suggestion.id,
        own_choice: true,
      },
    ])
      assert.equal((await decide(id, body)).status, 400);
    assert.equal((await now(id)).state, "sent");
  });
});
