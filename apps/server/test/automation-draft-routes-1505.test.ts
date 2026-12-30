import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import {
  type AutomationRuleInput,
  aiFeatures,
  parseAgentWithKey,
  parseAutomationRules,
  parseRuleDraftDecided,
  parseRuleDraftReply,
  parseRulePreview,
  type Role,
} from "@hum/session";
import { parseAiConfig } from "../src/ai.ts";
import {
  createRuleDraftProofs,
  ruleDraftProofKey,
} from "../src/automation-draft.ts";
import { automationPlant } from "./automation-plant.ts";
import { webhookSteps } from "./automation-steps.ts";
import {
  callHeaders,
  count,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

/** Drafting a rule and deciding about the draft, through the app as a page calls it (#1505). */

const ASKED = "When a breakdown is created on Line 3, tell Crew B";
const OPEN = "When a breakdown is created on Line 9, tell Crew B";
const HOUR = 60 * 60 * 1000;
const breakdown = { kind: "work_type", value: "breakdown", said: "breakdown" };
const answered = (over: object = {}) => ({
  outcome: "draft",
  name: "Line 3 breakdowns",
  event: { value: "work_order_created", said: "is created" },
  conditions: [breakdown, { kind: "location", said: "Line 3" }],
  actions: [
    {
      kind: "notify",
      said: "tell",
      recipients: [{ kind: "crew", said: "Crew B" }],
    },
  ],
  ...over,
});
const openAnswer = () =>
  answered({
    name: "Breakdowns",
    conditions: [breakdown, { kind: "location", said: "Line 9" }],
  });
const CONFIG = {
  config: parseAiConfig(
    {
      install: "cloud",
      managed: {
        id: "sample",
        label: "Sample provider",
        base_url: "https://ai.example.test",
        check_path: "/check",
        request_path: "/run",
        no_training: true,
      },
    },
    { HUM_AI_MANAGED_KEY: "sample-key" },
  ),
};

let h: SyncHarness;
let sent: { feature: string; data: Record<string, unknown> }[] = [];
let reply: (init?: RequestInit) => Response | Promise<Response>;
let offset = 0;
const now = () => Date.now() + offset;
let plants = 0;

before(async () => {
  h = await startSyncHarness({
    now,
    ai: {
      ...CONFIG,
      fetch: async (_url, init) => {
        sent.push(JSON.parse(String(init?.body ?? "null")));
        return reply(init);
      },
    },
  });
});
after(() => h?.close());
beforeEach(() => {
  sent = [];
  offset = 0;
  reply = () => Response.json(answered());
});

async function plant(harness = h) {
  const at = await automationPlant(harness, `Example Mill ${++plants}`);
  const crew = await at.make("site_crew", { site_id: at.site, name: "Crew B" });
  const root = `/api/sites/${at.site}/automation-rules`;
  type Who = Parameters<typeof at.call>[0];
  const post = (path: string, body: unknown, who: Who = at.planner) =>
    at.call(who, "POST", root + path, body);
  const draft = async (
    request: string = ASKED,
    who: Who = at.planner,
  ): Promise<Drafted> => {
    const got = await post("/draft", { request }, who);
    assert.equal(got.status, 200, got.text);
    const read = parseRuleDraftReply(got.json());
    return read.kind === "draft" ? read : assert.fail(got.text);
  };
  const preview = async (rule: object, who: Who = at.planner) => {
    const got = await post("/preview", rule, who);
    assert.equal(got.status, 200, got.text);
    return parseRulePreview(got.json()).key;
  };
  const decide = (body: unknown, who: Who = at.planner) =>
    post("/draft/decision", body, who);
  const list = async (who = at.planner) =>
    parseAutomationRules(await at.read(who, root));
  const kept = async () =>
    (
      await harness.pool.query<Kept>(
        `SELECT draft_id, person_id, decision, edited, rule_id, drafted_name,
                drafted_event, drafted_conditions, drafted_actions, unsettled
         FROM automation_rule_draft_decision WHERE site_id = $1 ORDER BY sync_seq`,
        [at.site],
      )
    ).rows;
  const entries = async (table: string) =>
    (
      await harness.pool.query<{
        action: string;
        actor_role: string;
        by: string;
        source: string;
        value: Record<string, unknown>;
      }>(
        `SELECT action, actor_role, created_by AS by, source, after_value AS value
         FROM audit_entry WHERE site_id = $1 AND table_name = $2 ORDER BY id`,
        [at.site, table],
      )
    ).rows;
  /** Everything Hum wrote anywhere, for "it writes nothing". */
  const written = () =>
    count(
      harness.pool,
      "SELECT (SELECT count(*) FROM audit_entry) + (SELECT count(*) FROM automation_rule_draft_decision) AS n",
    );
  // Signing in is written down too, so it comes before anything is counted.
  await list();
  return {
    ...at,
    crew,
    root,
    post,
    draft,
    preview,
    decide,
    list,
    kept,
    entries,
    written,
  };
}
type Drafted = Extract<
  ReturnType<typeof parseRuleDraftReply>,
  { kind: "draft" }
>;
type Plant = Awaited<ReturnType<typeof plant>>;
interface Kept {
  draft_id: string;
  person_id: string;
  decision: string;
  edited: string[];
  rule_id: string | null;
  drafted_name: string | null;
  drafted_event: string | null;
  drafted_conditions: unknown;
  drafted_actions: unknown;
  unsettled: unknown;
}
type Answer = Awaited<ReturnType<Plant["call"]>>;
const is = (got: Answer, status: number, body: object, why?: string) =>
  assert.deepEqual([got.status, got.json()], [status, body], why);
const decided = (got: Answer) => {
  assert.equal(got.status, 200, got.text);
  return parseRuleDraftDecided(got.json());
};
const ruleOf = ({ draft }: Drafted, over: object = {}) => ({
  id: randomUUID(),
  ...(draft as AutomationRuleInput),
  ...over,
});
const keyOf = ({ preview }: Drafted) => preview?.key ?? assert.fail("no key");

/** A program's own headers, as a Manager at the site. */
async function keyFor(at: Plant) {
  const admin = h.bearer((await h.signIn(h.admin)).token);
  const made = await at.call(admin, "POST", "/api/agents", {
    kind: "agent",
    name: `Sample agent ${plants}`,
    acts_for_id: null,
    sites: [{ site_id: at.site, roles: ["Manager"] }],
    company_role: null,
  });
  assert.equal(made.status, 201, made.text);
  return h.bearer(parseAgentWithKey(made.json()).key.key);
}

describe("who may draft and decide", () => {
  it("answers a Planner, a Manager and an Admin, and nobody else", async () => {
    const at = await plant();
    const refused: Role[] = [
      "Requester",
      "Technician",
      "Supervisor",
      "Storekeeper",
      "Viewer",
    ];
    for (const role of refused) {
      const { person } = await at.member(`${role} Sample`, role);
      const error = role === "Requester" ? undefined : "role_refused";
      for (const got of [
        await at.post("/draft", { request: ASKED }, person),
        await at.decide({ proof: "x", rule: null }, person),
      ]) {
        assert.ok([403, 404].includes(got.status), `${role} ${got.text}`);
        if (error) assert.equal(got.json().error, error, role);
      }
    }
    assert.deepEqual(sent, []);
    for (const role of ["Planner", "Manager", "Admin"] as const) {
      const { person } = await at.member(`${role} Builder`, role);
      const got = await at.draft(ASKED, person);
      const rejected = decided(
        await at.decide({ proof: got.proof, rule: null }, person),
      );
      assert.equal(rejected.decision, "rejected");
      const [entry] = (
        await at.entries("automation_rule_draft_decision")
      ).slice(-1);
      assert.deepEqual([entry?.actor_role, entry?.by], [role, person]);
    }
    assert.equal(sent.length, 3);
  });

  it("refuses someone signed out, another site, another organisation's site and a key", async () => {
    const at = await plant();
    const other = await plant();
    const { person: far } = await other.member("Far Planner", "Planner");
    const key = await keyFor(at);
    // Another organisation, with a site of its own.
    const theirs = await withActor(h.pool, h.admin, async (tx) => {
      const { id: organisation_id } = await createRecord(tx, "organisation", {
        name: "Other Example Ltd",
      });
      const site = await createRecord(tx, "site", {
        organisation_id,
        name: "Their Mill",
        code: "THEIR",
        time_zone: "Europe/Berlin",
        currency: "EUR",
      });
      return site.id;
    });
    const nowhere = `/api/sites/${theirs}/automation-rules`;
    for (const [path, body] of [
      ["/draft", { request: ASKED }],
      ["/draft/decision", { proof: "x", rule: null }],
    ] as const) {
      assert.equal((await at.post(path, body, {})).status, 401);
      is(await at.post(path, body, far), 404, { error: "not_found" });
      const gone = await at.call(at.planner, "POST", nowhere + path, body);
      assert.equal(gone.status, 404);
      const byKey = await at.post(path, body, {
        ...key,
        "X-Hum-Request-Id": randomUUID(),
      });
      assert.deepEqual(
        [byKey.status, byKey.json().error],
        [403, "not_yet_for_agents"],
      );
    }
    assert.deepEqual(sent, []);
    const byKey = await at.call(key, "GET", at.root);
    assert.equal(byKey.status, 200);
    assert.ok(!("can_describe" in byKey.json()));
  });

  it("checks the role again after the answer and when the draft is confirmed", async () => {
    const at = await plant();
    const { person, membership } = await at.member("Moved Sample", "Planner");
    const roles = (...held: Role[]) =>
      at.edit("site_member", membership, { roles: held });
    reply = async () => {
      await roles("Technician");
      return Response.json(answered());
    };
    is(await at.post("/draft", { request: ASKED }, person), 403, {
      error: "role_refused",
    });
    is(await at.post("/draft", { request: ASKED }, person), 403, {
      error: "role_refused",
    });
    assert.equal(sent.length, 1);

    await roles("Planner");
    reply = () => Response.json(answered());
    const got = await at.draft(ASKED, person);
    await roles("Technician");
    const before = await at.written();
    const body = {
      proof: got.proof,
      rule: ruleOf(got),
      preview_key: keyOf(got),
    };
    for (const rule of [body.rule, null])
      is(await at.decide({ ...body, rule }, person), 403, {
        error: "role_refused",
      });
    assert.equal(await at.written(), before);

    await roles("Manager");
    assert.equal(
      decided(await at.decide(body, person)).decision,
      "accepted",
      "the role held now decides",
    );
    const [entry] = await at.entries("automation_rule");
    assert.equal(entry?.actor_role, "Manager");

    const next = await at.draft(ASKED, person);
    await at.edit("person", person, {
      access_ended_at: new Date(),
      access_ended_by: h.admin,
    });
    const ended = await at.decide({ proof: next.proof, rule: null }, person);
    assert.equal(ended.status, 401, ended.text);
  });
});

describe("the AI switch", () => {
  const setting = (at: Plant, values: object) =>
    at.make("site_ai_setting", {
      site_id: at.site,
      mode: "on",
      features: {},
      ...values,
    });

  it("is a feature like the others, and only a draft sends", async () => {
    assert.ok((aiFeatures as readonly string[]).includes("rule_drafts"));
    const at = await plant();
    assert.equal((await list(at)).can_describe, true);
    const admin = (await at.member("Switch Admin", "Admin")).person;
    const view = await at.read(admin, `/api/sites/${at.site}/ai`);
    assert.equal(view.features.rule_drafts, true);
    const turn = async (on: boolean) => {
      const got = await at.call(
        admin,
        "PATCH",
        `/api/sites/${at.site}/ai/features`,
        { feature: "rule_drafts", on },
      );
      assert.equal(got.status, 200, got.text);
    };
    sent = [];
    await turn(false);
    assert.equal((await list(at)).can_describe, undefined);
    is(await at.post("/draft", { request: ASKED }), 200, {
      kind: "none",
      reason: "ai_off",
    });
    await turn(true);
    assert.equal((await list(at)).can_describe, true);
    await at.preview(at.rule());
    const id = await at.add(at.planner, at.site, at.rule());
    await at.read(at.planner, `${at.root}/${id}/runs`);
    await at.read(admin, `/api/sites/${at.site}/ai-acceptance`);
    assert.deepEqual(sent, []);
    await at.draft();
    assert.deepEqual(sent, [
      {
        feature: "rule_drafts",
        data: {
          request: ASKED,
          work_types: [],
          crews: ["Crew B"],
          places: ["Line 3"],
          assets: [],
        },
      },
    ]);
  });
  const list = (at: Plant) => at.list();

  it("offers and sends nothing with AI off, the feature off or no destination", async () => {
    for (const values of [
      { mode: "off" },
      { features: { rule_drafts: false } },
      {
        mode: "local",
        slot_mode: "local",
        profile_id: "gone",
        profile_label: "Gone",
      },
    ]) {
      const at = await plant();
      await setting(at, values);
      assert.equal((await at.list()).can_describe, undefined);
      is(await at.post("/draft", { request: ASKED }), 200, {
        kind: "none",
        reason: "ai_off",
      });
    }
    assert.deepEqual(sent, []);
  });

  it("shows no draft when AI, the feature or the destination goes while the provider answers", async () => {
    for (const values of [
      { mode: "off" },
      { features: { rule_drafts: false } },
      {
        mode: "local",
        slot_mode: "local",
        profile_id: "gone",
        profile_label: "Gone",
      },
    ]) {
      const at = await plant();
      reply = async () => {
        await setting(at, values);
        return Response.json(answered());
      };
      is(await at.post("/draft", { request: ASKED }), 200, {
        kind: "none",
        reason: "ai_off",
      });
    }
    assert.equal(sent.length, 3);
  });

  it("says so when the provider is down, slow or malformed, asking once each time", async () => {
    const at = await plant();
    const before = await at.written();
    for (const down of [
      () => Promise.reject(new Error("unreachable")),
      () => Promise.reject(new DOMException("too slow", "TimeoutError")),
      () => new Response("busy", { status: 503 }),
      () => new Response("Tell Crew B yourself"),
      () => Response.json({ ...answered(), advice: "Isolate it first" }),
      () => Response.json({ ...answered(), state: "on" }),
    ]) {
      sent = [];
      reply = down;
      is(await at.post("/draft", { request: ASKED }), 200, {
        kind: "none",
        reason: "unavailable",
      });
      assert.equal(sent.length, 1);
    }
    assert.equal(await at.written(), before);
  });

  it("stops waiting for the provider when the page goes away", async () => {
    const at = await plant();
    const leave = new AbortController();
    let stopped = false;
    reply = (init) =>
      new Promise((_, refuse) => {
        init?.signal?.addEventListener("abort", () => {
          stopped = true;
          refuse(init.signal?.reason);
        });
        leave.abort();
      });
    const token = (await h.signIn(at.planner)).token;
    await h.app.request(`http://hum.test${at.root}/draft`, {
      method: "POST",
      headers: callHeaders(h.bearer(token)),
      body: JSON.stringify({ request: ASKED }),
      signal: leave.signal,
    });
    assert.ok(stopped);
  });
});

describe("a draft", () => {
  it("sends nothing for words Hum declines or can't read, and writes nothing", async () => {
    const at = await plant();
    const before = await at.written();
    for (const [request, reason] of [
      [`${ASKED} and close it`, "status"],
      ["When a breakdown is created, skip the lockout step", "safety"],
      ["When a breakdown is created, call https://hook.example.test", "secret"],
    ])
      is(await at.post("/draft", { request }), 200, {
        kind: "declined",
        reason,
      });
    for (const body of [
      null,
      {},
      { request: 7 },
      { request: "a".repeat(1001) },
    ])
      is(await at.post("/draft", body), 400, {
        error: "invalid",
        field: "request",
      });
    assert.deepEqual(sent, []);
    const got = await at.draft();
    assert.equal(got.preview?.days !== undefined, true);
    assert.equal(await at.written(), before);
  });

  it("isn't stored by the browser, and neither is the decision", async () => {
    const at = await plant();
    const token = h.bearer((await h.signIn(at.planner)).token);
    for (const [path, body] of [
      ["/draft", { request: ASKED }],
      ["/draft/decision", { proof: "x", rule: null }],
    ] as const) {
      const got = await h.app.request(`http://hum.test${at.root}${path}`, {
        method: "POST",
        headers: callHeaders(token),
        body: JSON.stringify(body),
      });
      assert.equal(got.headers.get("cache-control"), "no-store");
    }
  });
});

describe("confirming", () => {
  it("saves the rule off and last with who, their role and what was drafted, as one accepted decision", async () => {
    const at = await plant();
    const first = await at.add(at.planner, at.site, at.rule());
    const got = await at.draft();
    const rule = ruleOf(got);
    const result = decided(
      await at.decide({
        proof: got.proof,
        rule: {
          ...rule,
          state: "on",
          author: { id: at.tech, name: "Someone" },
          author_id: at.tech,
          position: 1,
          decision: "rejected",
        },
        preview_key: keyOf(got),
        decision: "edited",
        person: at.tech,
      }),
    );
    assert.deepEqual(
      [result.decision, result.edited, result.rule_id],
      ["accepted", [], rule.id],
    );
    assert.deepEqual(
      result.rules.map((r) => r.id),
      [first, rule.id],
    );
    const saved = result.rules[1] ?? assert.fail();
    assert.deepEqual(saved.state, { kind: "new" });
    assert.equal(saved.needs_preview, true);
    assert.equal(saved.author.id, at.planner);
    assert.deepEqual(
      Object.keys(saved).sort(),
      Object.keys(result.rules[0] ?? {}).sort(),
    );

    const [row, ...more] = await at.kept();
    assert.deepEqual(more, []);
    assert.deepEqual(
      { ...row, draft_id: null },
      {
        draft_id: null,
        person_id: at.planner,
        decision: "accepted",
        edited: [],
        rule_id: rule.id,
        drafted_name: "Line 3 breakdowns",
        drafted_event: "work_order_created",
        drafted_conditions: [
          { kind: "work_type", value: "breakdown" },
          { kind: "location", value: at.line },
        ],
        drafted_actions: [
          { kind: "notify", people: [], roles: [], crews: [at.crew] },
        ],
        unsettled: [],
      },
    );
    const [entry, ...others] = await at.entries(
      "automation_rule_draft_decision",
    );
    assert.deepEqual(others, []);
    assert.deepEqual(
      [entry?.action, entry?.actor_role, entry?.by, entry?.source],
      ["create", "Planner", at.planner, "person"],
    );
    const everything = JSON.stringify([row, entry]);
    assert.ok(!everything.includes(got.proof.split(".")[0] ?? ""));
    assert.ok(!everything.includes(ASKED));

    const order = await at.raise();
    await at.run([order]);
    assert.equal(
      await count(
        h.pool,
        "SELECT count(*) AS n FROM automation_rule_run WHERE rule_id = $1",
        [rule.id],
      ),
      0,
    );
    const on = (key?: string) =>
      at.post(`/${rule.id}/switch-on`, { version: 1, preview_key: key });
    is(await on(), 409, { error: "preview_needed" });
    assert.equal((await on(await at.preview(rule))).status, 200);
    await at.run([await at.raise("Belt torn")]);
    assert.equal(
      await count(
        h.pool,
        "SELECT count(*) AS n FROM automation_rule_run WHERE rule_id = $1",
        [rule.id],
      ),
      1,
    );
  });

  it("works out for itself what was edited", async () => {
    const at = await plant();
    const got = await at.draft();
    const rule = ruleOf(got, {
      name: "Mill breakdowns",
      conditions: [{ kind: "work_type", value: "breakdown" }],
    });
    const result = decided(
      await at.decide({
        proof: got.proof,
        rule,
        preview_key: await at.preview(rule),
        decision: "accepted",
      }),
    );
    assert.deepEqual(
      [result.decision, result.edited],
      ["edited", ["name", "conditions"]],
    );
    const [row] = await at.kept();
    assert.deepEqual(
      [row?.decision, row?.edited, row?.drafted_name],
      ["edited", ["name", "conditions"], "Line 3 breakdowns"],
    );
  });

  it("needs a preview of exactly this rule, run by this person within the hour", async () => {
    const at = await plant();
    const got = await at.draft();
    const { proof } = got;
    const needed = async (body: object, why: string) =>
      is(
        await at.decide({ proof, ...body }),
        409,
        { error: "preview_needed" },
        why,
      );
    const { person: mate } = await at.member("Mate Sample", "Planner");
    await at.preview(at.rule(), mate);
    const before = await at.written();
    const rule = ruleOf(got);
    const key = keyOf(got);
    const wider = { ...rule, conditions: rule.conditions.slice(0, 1) };
    await needed({ rule }, "no key");
    await needed({ rule, preview_key: null }, "a null key");
    await needed({ rule, preview_key: "x" }, "another key");
    await needed({ rule: wider, preview_key: key }, "conditions changed");
    await needed(
      { rule: { ...rule, event: "work_order_status_moved" }, preview_key: key },
      "event changed",
    );
    await needed(
      { rule, preview_key: await at.preview(wider) },
      "another rule's key",
    );
    const raise = {
      kind: "raise_work_order",
      title: "Check the guard",
      work_type: "inspection",
      urgency: "normal",
    };
    await needed(
      {
        rule: { ...rule, actions: [raise, ...rule.actions] },
        preview_key: key,
      },
      "an action added",
    );
    const narrow = {
      ...rule,
      conditions: [...rule.conditions, { kind: "urgency", value: "high" }],
    };
    const matesKey = await at.preview(narrow, mate);
    await needed(
      { rule: narrow, preview_key: matesKey },
      "run by someone else",
    );
    offset = HOUR + 1000;
    await needed({ rule, preview_key: key }, "run over an hour ago");
    assert.equal(await at.written(), before);

    const fresh = await at.preview(rule);
    assert.equal(fresh, key, "the key itself is as it was");
    assert.equal(
      decided(await at.decide({ proof, rule, preview_key: fresh })).decision,
      "accepted",
    );
  });

  it("saves an action the person added by hand, once it was previewed", async () => {
    const at = await plant();
    const got = await at.draft();
    const raise = {
      kind: "raise_work_order" as const,
      title: "Check the guard",
      work_type: "inspection" as const,
      urgency: "normal" as const,
    };
    const rule = ruleOf(got, { actions: [raise, ...got.draft.actions] });
    const answer = decided(
      await at.decide({
        proof: got.proof,
        rule,
        preview_key: await at.preview(rule),
      }),
    );
    assert.equal(answer.decision, "edited");
    const { rules } = await at.list();
    const saved = rules.find((r) => r.id === rule.id);
    assert.deepEqual(saved?.actions, rule.actions);
    assert.equal(saved?.state.kind, "new");
  });

  it("lets the person add a webhook whose own account has its name, and calls nothing", async () => {
    const at = await plant();
    const { person, membership } = await at.member("Webhook Sample", "Planner");
    const webhook = await webhookSteps(h.appPool, h.admin).add(at.site);
    const { choices } = await at.list(person);
    assert.ok(choices?.raised_by.some((c) => c.name === "Line board"));
    reply = () =>
      Response.json(
        answered({
          actions: [
            ...answered().actions,
            { kind: "call_webhook", said: "call Line board" },
          ],
        }),
      );
    const before = await at.written();
    const got = await at.draft(`${ASKED}, and call Line board.`, person);
    assert.deepEqual(got.unsettled, [
      {
        field: "actions",
        kind: "call_webhook",
        said: "call Line board",
        reason: "by_hand",
      },
    ]);
    assert.deepEqual(
      got.draft.actions.map((a) => a.kind),
      ["notify"],
    );
    assert.ok(got.preview);
    assert.ok(!JSON.stringify(sent[0]?.data.places).includes("board"));

    const rule = ruleOf(got, {
      actions: [...got.draft.actions, { kind: "webhook", webhook }],
    });
    is(
      await at.decide(
        { proof: got.proof, rule, preview_key: keyOf(got) },
        person,
      ),
      409,
      { error: "preview_needed" },
    );
    const body = {
      proof: got.proof,
      rule,
      preview_key: await at.preview(rule, person),
    };
    assert.equal(await at.written(), before);

    const roles = (...held: Role[]) =>
      at.edit("site_member", membership, { roles: held });
    await roles("Technician");
    is(await at.decide(body, person), 403, { error: "role_refused" });
    assert.deepEqual(await at.kept(), []);
    await roles("Planner");
    for (const _ of ["first", "again"]) {
      const answer = decided(await at.decide(body, person));
      assert.equal(answer.decision, "edited");
      assert.deepEqual(
        answer.rules.map((r) => [r.id, r.state.kind, r.actions]),
        [[rule.id, "new", rule.actions]],
      );
    }
    assert.equal((await at.kept()).length, 1);
    assert.equal(sent.length, 1);
    assert.equal(
      await count(h.pool, "SELECT count(*) AS n FROM webhook_delivery"),
      0,
    );
  });

  it("refuses while something is open, whatever else is edited or claimed", async () => {
    const at = await plant();
    reply = () => Response.json(openAnswer());
    const got = await at.draft(OPEN);
    assert.equal(got.preview, null);
    const open = got.unsettled;
    assert.deepEqual(
      open.map((u) => [u.field, u.kind, u.said, u.reason]),
      [["conditions", "location", "Line 9", "not_found"]],
    );
    const before = await at.written();
    const confirm = async (rule: AutomationRuleInput, more: object = {}) =>
      at.decide({
        proof: got.proof,
        rule,
        preview_key: await at.preview(rule),
        ...more,
      });
    for (const over of [
      {},
      { name: "Mine" },
      { conditions: [] },
      {
        conditions: [breakdown, { kind: "urgency", value: "high" }],
      },
    ])
      is(await confirm(ruleOf(got, over), { unsettled: [] }), 409, {
        error: "draft_unsettled",
        open,
      });
    const [body = "", mac = ""] = got.proof.split(".");
    const emptied = Buffer.from(
      JSON.stringify({
        ...JSON.parse(Buffer.from(body, "base64url").toString()),
        unsettled: [],
      }),
    ).toString("base64url");
    is(await confirm(ruleOf(got), { proof: `${emptied}.${mac}` }), 409, {
      error: "draft_not_found",
    });
    assert.equal(await at.written(), before);

    const settled = ruleOf(got, {
      conditions: [
        ...got.draft.conditions,
        { kind: "location", value: at.line },
      ],
    });
    assert.equal(decided(await confirm(settled)).decision, "edited");
    const [row] = await at.kept();
    assert.deepEqual(row?.unsettled, [
      { field: "conditions", kind: "location", reason: "not_found" },
    ]);
  });

  it("refuses a webhook, however it is claimed", async () => {
    const at = await plant();
    const got = await at.draft();
    const before = await at.written();
    const { actions } = got.draft;
    for (const claimed of [
      { kind: "call_webhook", url: "https://hook.example.test" },
      { kind: "webhook", webhook_id: randomUUID() },
      { ...actions[0], kind: "call_webhook" },
    ])
      for (const list of [[claimed], [...actions, claimed]])
        is(
          await at.decide({
            proof: got.proof,
            rule: ruleOf(got, { actions: list }),
            preview_key: keyOf(got),
          }),
          400,
          { error: "invalid", field: "actions" },
        );
    assert.equal(await at.written(), before);
  });

  it("refuses what can't be saved, naming the field, and a body that is no decision", async () => {
    const at = await plant();
    const got = await at.draft();
    const { proof } = got;
    const preview_key = keyOf(got);
    const taken = await at.add(at.planner, at.site, at.rule());
    const other = await plant();
    const theirs = await other.add(other.planner, other.site, other.rule());
    const before = await at.written();
    for (const [over, field] of [
      [{ id: "x" }, "id"],
      [{ name: " " }, "name"],
      [{ event: "stock_changed" }, "event"],
      [{ conditions: null }, "conditions"],
      [{ actions: [] }, "actions"],
      [{ id: taken }, "id"],
      [{ id: theirs }, "id"],
    ] as const)
      is(
        await at.decide({ proof, rule: ruleOf(got, over), preview_key }),
        400,
        { error: "invalid", field },
        JSON.stringify(over),
      );
    const foreign = ruleOf(got, {
      actions: [{ kind: "notify", people: [], roles: [], crews: [other.crew] }],
    });
    is(
      await at.decide({
        proof,
        rule: foreign,
        preview_key: await at.preview(foreign),
      }),
      400,
      { error: "invalid", field: "actions" },
      "another site's crew",
    );
    for (const body of [null, [], "x", { proof }, { proof, rule: 7 }])
      is(await at.decide(body), 400, { error: "bad_request" });
    assert.equal(await at.written(), before);
    assert.equal(
      decided(await at.decide({ proof, rule: ruleOf(got), preview_key }))
        .decision,
      "accepted",
      "the draft was left undecided",
    );
  });

  it("refuses a crew archived and an asset gone since the draft", async () => {
    const at = await plant();
    reply = () =>
      Response.json(
        answered({
          name: "Feed pump breakdowns",
          conditions: [breakdown, { kind: "asset", said: "Feed pump" }],
        }),
      );
    const asked = "When a breakdown is created on Feed pump, tell Crew B";
    const got = await at.draft(asked);
    assert.deepEqual(got.unsettled, []);
    const body = {
      proof: got.proof,
      rule: ruleOf(got),
      preview_key: keyOf(got),
    };
    await at.edit("site_crew", at.crew, { archived_at: new Date() });
    is(await at.decide(body), 400, { error: "invalid", field: "actions" });
    await at.edit("site_crew", at.crew, { archived_at: null });
    await at.remove("asset", at.pump);
    is(await at.decide(body), 400, { error: "invalid", field: "conditions" });
    assert.deepEqual(await at.kept(), []);
    assert.deepEqual((await at.list()).rules, []);
  });

  it("still confirms after AI or the switch went off, since nothing is sent", async () => {
    const at = await plant();
    const got = await at.draft();
    await at.make("site_ai_setting", {
      site_id: at.site,
      mode: "off",
      features: { rule_drafts: false },
    });
    sent = [];
    const rule = ruleOf(got);
    assert.equal(
      decided(
        await at.decide({
          proof: got.proof,
          rule,
          preview_key: await at.preview(rule),
        }),
      ).decision,
      "accepted",
    );
    assert.deepEqual(sent, []);
  });

  it("leaves a rule added by hand without a decision", async () => {
    const at = await plant();
    const got = await at.draft();
    const rule = ruleOf(got);
    const added = await at.post("", rule);
    assert.equal(added.status, 200, added.text);
    assert.deepEqual(await at.kept(), []);
    assert.deepEqual(await at.entries("automation_rule_draft_decision"), []);
    is(
      await at.decide({ proof: got.proof, rule, preview_key: keyOf(got) }),
      400,
      { error: "invalid", field: "id" },
      "a decision never claims a rule it didn't make",
    );
  });
});

describe("rejecting", () => {
  it("keeps the decision and no rule, with things open, no preview and AI off", async () => {
    const at = await plant();
    reply = () => Response.json(openAnswer());
    const got = await at.draft(OPEN);
    await at.make("site_ai_setting", {
      site_id: at.site,
      mode: "off",
      features: {},
    });
    const result = decided(await at.decide({ proof: got.proof, rule: null }));
    assert.deepEqual(result, {
      decision: "rejected",
      edited: [],
      rule_id: null,
      rules: [],
    });
    const [row] = await at.kept();
    assert.deepEqual(
      [row?.decision, row?.rule_id, row?.drafted_name, row?.unsettled],
      [
        "rejected",
        null,
        "Breakdowns",
        [{ field: "conditions", kind: "location", reason: "not_found" }],
      ],
    );
    const [entry] = await at.entries("automation_rule_draft_decision");
    assert.deepEqual(
      [entry?.action, entry?.actor_role, entry?.by],
      ["create", "Planner", at.planner],
    );
    assert.deepEqual(await at.entries("automation_rule"), []);
  });
});

describe("the proof", () => {
  it("is good for the person and site it was made for, a day long, and for this key", async () => {
    const at = await plant();
    const second = await plant();
    const { person: mate } = await at.member("Proof Mate", "Planner");
    const got = await at.draft();
    const none = { error: "draft_not_found" };
    const body = { proof: got.proof, rule: null };
    is(await at.decide(body, mate), 409, none);
    is(await second.decide(body, second.planner), 409, none);
    const foreign = createRuleDraftProofs(randomBytes(32), now).seal(
      at.planner,
      at.site,
      got.draft,
      [],
    );
    for (const proof of [foreign, undefined, null, 7, "", "a.b"])
      is(await at.decide({ proof, rule: null }), 409, none);
    offset = 24 * HOUR + 1000;
    is(await at.decide(body), 409, { error: "draft_expired" });
    offset = 23 * HOUR;
    assert.equal(decided(await at.decide(body)).decision, "rejected");
  });

  it("uses a key of its own, the same after a restart when Hum has a secret", () => {
    const secret = randomBytes(32);
    const key = ruleDraftProofKey(secret);
    assert.deepEqual(ruleDraftProofKey(secret), key);
    assert.notDeepEqual(key, secret);
    const draft = { name: null, event: null, conditions: [], actions: [] };
    const token = createRuleDraftProofs(key).seal("p", "s", draft, []);
    assert.ok(
      createRuleDraftProofs(ruleDraftProofKey(secret)).open(token, "p", "s"),
    );
    assert.equal(createRuleDraftProofs(secret).open(token, "p", "s"), null);
    assert.notDeepEqual(ruleDraftProofKey(null), ruleDraftProofKey(null));
  });
});

describe("sent again", () => {
  const confirmed = (got: Drafted, over: object = {}) => ({
    proof: got.proof,
    rule: ruleOf(got, over),
    preview_key: keyOf(got),
  });

  it("answers the same decision once more and adds nothing", async () => {
    const at = await plant();
    const got = await at.draft();
    const body = confirmed(got);
    const first = decided(await at.decide(body));
    const before = await at.written();
    offset = 2 * HOUR;
    const again = await at.decide({ ...body, preview_key: undefined });
    assert.deepEqual(decided(again), first);
    const rejected = await at.draft();
    const no = { proof: rejected.proof, rule: null };
    const once = decided(await at.decide(no));
    assert.deepEqual(decided(await at.decide(no)), once);
    assert.equal(
      await at.written(),
      before + 2,
      "one rejection: its row and its entry",
    );
  });

  it("refuses another decision, another id or other content for a decided draft", async () => {
    const at = await plant();
    const got = await at.draft();
    const body = confirmed(got);
    decided(await at.decide(body));
    const { id: _, ...content } = body.rule;
    const twin = await at.add(at.planner, at.site, content);
    const before = await at.written();
    const taken = { error: "draft_decided", rule_id: body.rule.id };
    for (const other of [
      { ...body, rule: { ...content, id: twin } },
      { proof: got.proof, rule: null },
      { ...body, rule: { ...body.rule, id: randomUUID() } },
      { ...body, rule: { ...body.rule, name: "Another name" } },
    ])
      is(await at.decide(other), 409, taken);
    const rejected = await at.draft();
    decided(await at.decide({ proof: rejected.proof, rule: null }));
    is(await at.decide(confirmed(rejected)), 409, { ...taken, rule_id: null });
    assert.equal(await at.written(), before + 2);
    assert.equal((await at.list()).rules.length, 2);
  });

  it("answers for a rule edited or removed since, and doesn't bring it back", async () => {
    const at = await plant();
    const got = await at.draft();
    const body = confirmed(got);
    decided(await at.decide(body));
    await at.change(at.planner, at.site, body.rule.id, { name: "Renamed" });
    const edited = decided(await at.decide(body));
    assert.equal(edited.decision, "accepted");
    assert.equal(edited.rules[0]?.name, "Renamed");
    const [rule] = (await at.list()).rules;
    const removed = await at.call(
      at.planner,
      "DELETE",
      `${at.root}/${body.rule.id}?version=${rule?.version}`,
    );
    assert.equal(removed.status, 200, removed.text);
    const before = await at.written();
    const again = decided(await at.decide(body));
    assert.deepEqual(
      [again.decision, again.rule_id, again.rules],
      ["accepted", body.rule.id, []],
    );
    assert.equal(await at.written(), before);
  });

  it("lands once when sent twice at the same moment", async () => {
    const at = await plant();
    const body = confirmed(await at.draft());
    const both = await Promise.all([at.decide(body), at.decide(body)]);
    assert.deepEqual(decided(both[0]), decided(both[1]));
    assert.equal((await at.kept()).length, 1);
    assert.equal((await at.list()).rules.length, 1);
  });

  it("lets one of a confirm and a reject win", async () => {
    const at = await plant();
    for (let round = 0; round < 4; round++) {
      const got = await at.draft();
      const body = confirmed(got);
      const no = { proof: got.proof, rule: null };
      const order = round % 2 ? [no, body] : [body, no];
      const both = await Promise.all(order.map((each) => at.decide(each)));
      assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
      const lost = both.find((r) => r.status === 409);
      const won = decided(both.find((r) => r.status === 200) ?? assert.fail());
      assert.deepEqual(lost?.json(), {
        error: "draft_decided",
        rule_id: won.rule_id,
      });
      const row = (await at.kept()).at(-1);
      assert.equal(row?.decision, won.decision);
      assert.equal(
        (await at.list()).rules.some((r) => r.id === body.rule.id),
        won.decision === "accepted",
      );
    }
    assert.equal((await at.kept()).length, 4);
  });

  for (const table of ["automation_rule", "automation_rule_draft_decision"])
    it(`leaves nothing behind when writing ${table} fails, and can be tried again`, async () => {
      const at = await plant();
      const body = confirmed(await at.draft());
      const before = await at.written();
      await h.pool.query(
        `CREATE OR REPLACE FUNCTION test_refuse() RETURNS trigger LANGUAGE plpgsql AS
           $$ BEGIN RAISE EXCEPTION 'refused by a test'; END $$;
         CREATE TRIGGER test_refuse BEFORE INSERT ON ${table}
           FOR EACH ROW EXECUTE FUNCTION test_refuse()`,
      );
      try {
        const got = await at.decide(body);
        assert.equal(got.status, 500, got.text);
      } finally {
        await h.pool.query(`DROP TRIGGER test_refuse ON ${table}`);
      }
      assert.equal(await at.written(), before);
      assert.deepEqual((await at.list()).rules, []);
      assert.equal(decided(await at.decide(body)).decision, "accepted");
    });
});

describe("what the record shows", () => {
  it("reads in the audit trail as accepted, edited or rejected, and counts for Managers", async () => {
    const at = await plant();
    const { person: manager } = await at.member("Count Manager", "Manager");
    const acceptance = async () =>
      (
        await at.read(
          manager,
          `/api/sites/${at.site}/ai-acceptance?features=rule_drafts`,
        )
      ).features.find((f: { feature: string }) => f.feature === "rule_drafts");
    assert.deepEqual(await acceptance(), {
      feature: "rule_drafts",
      on: true,
      kept: null,
    });
    const accept = await at.draft();
    decided(
      await at.decide({
        proof: accept.proof,
        rule: ruleOf(accept),
        preview_key: keyOf(accept),
      }),
    );
    const edit = await at.draft();
    decided(
      await at.decide({
        proof: edit.proof,
        rule: ruleOf(edit, { name: "My own name" }),
        preview_key: keyOf(edit),
      }),
    );
    reply = () => Response.json(openAnswer());
    const reject = await at.draft(OPEN);
    decided(await at.decide({ proof: reject.proof, rule: null }));
    assert.deepEqual((await acceptance()).kept, {
      days: 90,
      drafted: 3,
      confirmed: 1,
      edited: 1,
      cleared: 1,
    });

    const { entries } = await at.read(manager, `/api/sites/${at.site}/audit`);
    const shown = (
      entries as {
        action: string;
        fields: { name: string; after: string | null }[];
      }[]
    ).filter((e) => /^Rule draft/.test(e.action));
    assert.deepEqual(
      shown.map((e) => e.action),
      [
        "Rule draft rejected",
        "Rule draft confirmed with changes",
        "Rule draft confirmed as drafted",
      ],
    );
    const drafted = [
      ["Drafted actions", "Tell Crew B"],
      [
        "Drafted conditions",
        "Work type: Breakdown · Location: LOC-0001 Line 3",
      ],
      ["Drafted event", "Work order created"],
      ["Drafted name", "Line 3 breakdowns"],
    ];
    assert.deepEqual(
      shown.map((e) => e.fields.map((f) => [f.name, f.after])),
      [
        [
          ["Drafted actions", "Tell Crew B"],
          ["Drafted conditions", "Work type: Breakdown"],
          ["Drafted event", "Work order created"],
          ["Drafted name", "Breakdowns"],
          ["Left open by the draft", "If all of these match"],
        ],
        [
          ...drafted,
          ["Changed from the draft", "Rule name"],
          ["Automation rule", "My own name"],
        ],
        [...drafted, ["Automation rule", "Line 3 breakdowns"]],
      ],
    );
  });

  it("keeps a rule Hum can't read in the list each decision answers with", async () => {
    const at = await plant();
    const ruleOff = {
      ...at.rule({ name: "From a newer Hum" }),
      id: randomUUID(),
    };
    const added = await at.post("", ruleOff);
    assert.equal(added.status, 200, added.text);
    await at.as(h.admin, (tx) =>
      tx.client.query(
        `UPDATE automation_rule SET actions = '[{"kind":"future"}]' WHERE id = $1`,
        [ruleOff.id],
      ),
    );
    const got = await at.draft();
    const made = decided(
      await at.decide({
        proof: got.proof,
        rule: ruleOf(got),
        preview_key: keyOf(got),
      }),
    );
    const list = await at.list();
    assert.deepEqual(
      made.unavailable?.map((r) => [r.id, r.position]),
      [[ruleOff.id, 1]],
    );
    assert.deepEqual(made.unavailable, list.unavailable);
    const reject = await at.draft();
    assert.deepEqual(
      decided(await at.decide({ proof: reject.proof, rule: null })).unavailable,
      list.unavailable,
    );
  });

  it("drafts each work and parts event from its own words, off, and shows a key none of it", async () => {
    const at = await plant();
    const { person: manager } = await at.member("Trail Manager", "Manager");
    const key = await keyFor(at);
    for (const [event, words] of [
      ["work_assigned", "a work order is assigned to someone or to a crew"],
      ["work_rescheduled", "a work order’s day or shift changes"],
      ["work_due", "a work order is due today or overdue"],
      ["work_parts_moved", "reserved parts are moved to another work order"],
      ["work_parts_short", "there are not enough parts for a work order"],
      ["work_parts_issued", "parts are issued to a work order"],
      ["work_parts_returned", "parts from a work order are returned to stock"],
      ["work_parts_picked", "parts for a work order are picked"],
      ["work_parts_kit_ready", "a work order’s parts are ready to collect"],
    ] as const) {
      const written = await at.written();
      reply = () =>
        Response.json(
          answered({
            name: "Line 3 work",
            event: { value: event, said: words },
            conditions: [{ kind: "location", said: "Line 3" }],
          }),
        );
      const got = await at.draft(`When ${words} on Line 3, tell Crew B`);
      assert.equal(got.draft.event, event);
      assert.deepEqual(got.unsettled, [], event);
      assert.ok(got.preview, event);
      assert.equal(await at.written(), written, "a draft writes nothing");
      const made = decided(
        await at.decide({
          proof: got.proof,
          rule: ruleOf(got),
          preview_key: keyOf(got),
        }),
      );
      assert.equal(made.decision, "accepted");
      const saved = made.rules.find((r) => r.id === made.rule_id);
      assert.deepEqual([saved?.event, saved?.state.kind], [event, "new"]);
    }
    assert.deepEqual(await at.entries("automation_rule_run"), []);
    const trail = async (who: Parameters<Plant["call"]>[0]) =>
      (await at.call(who, "GET", `/api/sites/${at.site}/audit`)).text;
    const byPerson = await trail(manager);
    for (const label of [
      "Assigned to someone or to a crew",
      "Day or shift changed",
      "Due today or overdue",
      "Parts kit marked ready",
    ])
      assert.ok(byPerson.includes(label), label);
    assert.match(byPerson, /Rule draft confirmed/);
    assert.doesNotMatch(await trail(key), /Rule draft|Drafted event/);
  });

  it("drafts a rule on an approval for people, off, and shows a key none of it", async () => {
    const at = await plant();
    reply = () =>
      Response.json(
        answered({
          name: "Work order approved",
          event: { value: "approval_approved", said: "is approved" },
          conditions: [{ kind: "location", said: "Line 3" }],
        }),
      );
    const got = await at.draft(
      "When a work order is approved on Line 3, tell Crew B",
    );
    assert.equal(got.draft.event, "approval_approved");
    assert.deepEqual(got.unsettled, []);
    assert.ok(got.preview && got.preview.days <= 30);
    const made = decided(
      await at.decide({
        proof: got.proof,
        rule: ruleOf(got),
        preview_key: keyOf(got),
      }),
    );
    assert.equal(
      made.rules.find((r) => r.id === made.rule_id)?.state.kind,
      "new",
    );
    const key = await keyFor(at);
    const { person: manager } = await at.member("Count Manager", "Manager");
    const shown = async (who: Parameters<Plant["call"]>[0]) => {
      const page = await at.call(who, "GET", `/api/sites/${at.site}/audit`);
      assert.equal(page.status, 200, page.text);
      return (page.json().entries as { action: string }[]).filter((entry) =>
        entry.action.startsWith("Rule draft"),
      ).length;
    };
    assert.deepEqual([await shown(manager), await shown(key)], [1, 0]);
    const listed = await at.call(key, "GET", at.root);
    assert.deepEqual(listed.json().rules, []);
  });
});
