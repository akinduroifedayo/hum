import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type AutomationRule,
  type AutomationRuleChoices,
  type AutomationRuleState,
  type RuleChoice,
  type RulePreviewCall,
  type RulePreviewView,
  type RuleRef,
  rulePreviewSkips,
} from "@hum/session";
import { observeWrites } from "../src/api-call.ts";
import { createAutomationRulesApi } from "../src/automation-rules-api.ts";
import {
  addedByLostSave,
  conditionKinds,
  controlOf,
  draftOfRule,
  exampleText,
  failureText,
  footAction,
  isDirty,
  latestView,
  misfits,
  movedTo,
  parseAutomationRulesError,
  previewMissing,
  previewTexts,
  type RuleDraft,
  refWarnings,
  ruleInput,
  ruleProblems,
  ruleQuestion,
  ruleSentence,
  stateText,
} from "../src/automation-rules-model.ts";

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const LINE = id(1);
const CREW = id(2);
const GRACE = id(3);
const RULE = id(9);
const BOARD = id(10);
const STORES = id(11);
const ZONE = "America/Chicago";
const NOW = new Date("2026-12-24T18:00:00Z");

const rule = (over: Partial<AutomationRule> = {}): AutomationRule => ({
  id: RULE,
  version: 3,
  name: "Line 1 breakdowns",
  event: "work_order_created",
  conditions: [
    { kind: "location", value: LINE },
    { kind: "work_type", value: "breakdown" },
  ],
  actions: [{ kind: "notify", people: [], roles: [], crews: [CREW] }],
  author: { id: GRACE, name: "Grace Sample" },
  state: { kind: "new" },
  needs_preview: true,
  refs: [
    { kind: "location", id: LINE, code: "L1", name: "Line 1", gone: false },
    { kind: "crew", id: CREW, code: null, name: "Crew B", gone: false },
  ],
  ...over,
});
const choice = (at: string, name: string): RuleChoice => ({
  id: at,
  code: null,
  name,
  work_type: null,
});
const CHOICES: AutomationRuleChoices = {
  sub_type: [],
  asset: [],
  asset_type: [],
  location: [choice(LINE, "Line 1")],
  crew: [choice(CREW, "Crew B")],
  shift: [],
  raised_by: [choice(GRACE, "Grace Sample")],
  person: [choice(GRACE, "Grace Sample")],
  webhook: [
    { ...choice(BOARD, "Line board"), state: "on" },
    { ...choice(STORES, "Stores board"), state: "paused" },
  ],
};
const draft = (over: Partial<RuleDraft> = {}): RuleDraft => ({
  ...draftOfRule(rule()),
  ...over,
});

describe("a rule in words", () => {
  const text = (over: Partial<AutomationRule>) =>
    ruleSentence(draftOfRule(rule(over)));
  it("reads the whole rule in one sentence", () => {
    assert.equal(
      text({}),
      "When a work order is created on Line 1 with work type Breakdown, tell Crew B.",
    );
    assert.equal(
      text({
        event: "pm_changed",
        conditions: [],
        actions: [
          {
            kind: "notify",
            people: [GRACE],
            roles: ["Planner", "Supervisor"],
            crews: [],
          },
        ],
        refs: [
          { kind: "person", id: GRACE, code: null, name: "Grace", gone: false },
        ],
      }),
      "When a PM is changed, tell every Planner, every Supervisor, and Grace.",
    );
    assert.equal(
      text({
        conditions: [
          { kind: "title_words", value: "hot bearing" },
          { kind: "raised_by", value: GRACE },
          { kind: "priority", value: 2 },
        ],
        refs: [
          ...rule().refs,
          {
            kind: "raised_by",
            id: GRACE,
            code: null,
            name: "Grace",
            gone: false,
          },
        ],
      }),
      "When a work order is created with “hot bearing” in the title and priority 2, raised by Grace, tell Crew B.",
    );
  });
  it("waits for an event and someone to tell", () => {
    assert.equal(ruleSentence(draft({ event: "" })), null);
    assert.equal(ruleSentence(draft({ notify: null })), null);
  });
  it("names what is gone and asks for another", () => {
    const refs = rule().refs.map((ref) => ({ ...ref, gone: true }));
    assert.deepEqual(refWarnings(rule({ refs })), [
      "Line 1 was removed. Choose another location.",
      "Crew B was archived. Choose another crew.",
    ]);
    assert.deepEqual(refWarnings(rule()), []);
  });
});

describe("a rule's state and its control", () => {
  const at = "2026-12-22T15:00:00Z";
  const today = "2026-12-24T14:05:00Z";
  const says = (state: AutomationRuleState) =>
    stateText(rule({ state }), ZONE, NOW);
  it("says why a rule is off", () => {
    assert.equal(says({ kind: "on", by: "Grace", at }), null);
    assert.deepEqual(says({ kind: "new" }), { text: "Off", reason: null });
    assert.deepEqual(says({ kind: "restored" }), {
      text: "Off since the restore",
      reason: null,
    });
    assert.equal(
      says({ kind: "paused", by: "Grace", at })?.text,
      "Paused by Grace, 22 Dec",
    );
    assert.equal(
      says({ kind: "paused", by: "Grace", at: today })?.text,
      "Paused by Grace, 08:05",
    );
    assert.deepEqual(
      says({ kind: "paused_by_hum", reason: "too_many_runs", at: today }),
      {
        text: "Paused by Hum at 08:05",
        reason: "It ran more than 100 times in an hour.",
      },
    );
    assert.deepEqual(
      says({ kind: "paused_by_hum", reason: "author_gone", at: null }),
      {
        text: "Paused by Hum",
        reason:
          "Grace Sample can’t build rules here any more. You become its author when it resumes.",
      },
    );
  });
  it("puts a review before anything that needs the preview", () => {
    const control = (
      state: AutomationRuleState,
      needs_preview = true,
      admin = false,
    ) => controlOf(rule({ state, needs_preview }), admin);
    const paused = { kind: "paused", by: "Grace", at } as const;
    assert.equal(control({ kind: "on", by: "Grace", at }), "pause");
    assert.equal(control(paused, false), "resume");
    assert.equal(control(paused, true), "review-resume");
    assert.equal(
      control({ kind: "paused_by_hum", reason: "author_gone", at }),
      "review-resume",
    );
    assert.equal(control({ kind: "new" }), "review-on");
    assert.equal(control({ kind: "restored" }), "admin-only");
    assert.equal(control({ kind: "restored" }, true, true), "review-on");
  });
  it("saves before it switches on, and waits for a preview of what is saved", () => {
    const foot = (
      over: Partial<AutomationRule> | null,
      { dirty = false, fresh = true, admin = false } = {},
    ) => footAction(over && rule(over), { dirty, fresh, admin });
    assert.deepEqual(foot(null), { kind: "save" });
    assert.deepEqual(foot({}, { dirty: true }), { kind: "save" });
    assert.deepEqual(foot({}), { kind: "switch-on", waits: false });
    assert.deepEqual(foot({}, { fresh: false }), {
      kind: "switch-on",
      waits: true,
    });
    const paused = { kind: "paused", by: "Grace", at } as const;
    assert.deepEqual(
      foot({ state: paused, needs_preview: false }, { fresh: false }),
      { kind: "resume", waits: false },
    );
    assert.deepEqual(foot({ state: { kind: "restored" } }), {
      kind: "admin-only",
    });
    assert.deepEqual(foot({ state: { kind: "restored" } }, { admin: true }), {
      kind: "switch-on",
      waits: false,
    });
    assert.deepEqual(foot({ state: { kind: "on", by: "Grace", at } }), {
      kind: "none",
    });
  });
});

describe("the list after a change", () => {
  it("keeps what can be chosen, which only a read of the list brings", () => {
    const choices = CHOICES;
    const read = { rules: [], choices };
    const changed = { rules: [rule()] };
    assert.deepEqual(latestView(read, changed), { rules: [rule()], choices });
    const again = { rules: [], choices: { ...CHOICES } };
    assert.equal(latestView(read, again).choices, again.choices);
    assert.equal(latestView(null, changed).choices, undefined);
  });
});

describe("building a rule", () => {
  it("sends back what it opened with, unchanged", () => {
    const { name, event, conditions, actions } = rule();
    assert.deepEqual(ruleInput(draft()), { name, event, conditions, actions });
    assert.equal(isDirty(draft(), draftOfRule(rule())), false);
    assert.equal(isDirty(draft({ name: "x" }), draftOfRule(rule())), true);
  });
  it("sends a priority as a number", () => {
    const conditions = [
      { key: "a", kind: "priority", value: "2", name: "" } as const,
    ];
    assert.deepEqual(ruleInput(draft({ conditions })).conditions, [
      { kind: "priority", value: 2 },
    ]);
  });
  it("names each missing part under its own field", () => {
    assert.deepEqual(ruleProblems(draftOfRule(null)), {
      name: "Give the rule a name.",
      event: "Choose an event.",
      actions: "Add at least one action.",
    });
    const rows = draft({
      name: "x".repeat(101),
      conditions: [
        { key: "a", kind: "", value: "", name: "" },
        { key: "b", kind: "crew", value: "", name: "" },
        { key: "c", kind: "title_words", value: " ? ", name: "" },
      ],
      notify: { people: [], roles: [], crews: [] },
    });
    assert.deepEqual(ruleProblems(rows), {
      name: "Use 100 characters or fewer.",
      a: "Choose a condition.",
      b: "Choose a crew.",
      c: "Type the words to look for, in 200 characters or fewer.",
      actions: "Choose who to tell.",
    });
  });
  it("keeps a condition that no longer fits, and holds the save for it", () => {
    const moved = draft({ event: "asset_created" });
    assert.equal(moved.conditions.length, 2);
    assert.deepEqual(
      misfits(moved).map((c) => c.kind),
      ["work_type"],
    );
    assert.equal(ruleQuestion(moved), null);
    assert.deepEqual(misfits(draft({ event: "" })), []);
  });
  it("offers only conditions that fit the event and aren't used", () => {
    const [first] = draft().conditions;
    assert.ok(first);
    const kinds = conditionKinds(draft(), first);
    assert.ok(kinds.includes("location"));
    assert.ok(!kinds.includes("work_type"));
    assert.deepEqual(
      conditionKinds(draft({ event: "location_created", conditions: [] })),
      ["location", "raised_by"],
    );
  });
});

describe("the preview", () => {
  const view = (over: Partial<RulePreviewView> = {}): RulePreviewView => ({
    key: "k",
    from: "2026-11-25T06:00:00Z",
    days: 30,
    matches: [],
    unknown: 0,
    calls: [],
    ...over,
  });
  const match = {
    event_id: id(20),
    record_table: "work_order",
    record_id: id(21),
    code: "WO-1067",
    title: "Conveyor stopped",
    at: "2026-12-21T15:00:00Z",
  };
  it("asks only for a whole event and conditions, saved or not", () => {
    assert.deepEqual(ruleQuestion(draft({ name: "", notify: null })), {
      event: "work_order_created",
      conditions: rule().conditions,
      webhooks: [],
    });
    assert.equal(previewMissing(draft()), null);
    assert.equal(previewMissing(draft({ event: "" })), "Choose an event.");
    const conditions = [
      { key: "b", kind: "crew", value: "", name: "" } as const,
    ];
    assert.equal(ruleQuestion(draft({ conditions })), null);
    assert.equal(previewMissing(draft({ conditions })), "Choose a crew.");
    assert.equal(
      previewMissing(draft({ event: "asset_created" })),
      "A condition doesn’t fit the event.",
    );
  });
  it("answers, and says when it covers less than 30 days", () => {
    assert.equal(
      previewTexts(view({ matches: [match] })).answer,
      "Would have matched once",
    );
    assert.equal(
      previewTexts(view({ matches: [match, match] })).answer,
      "Would have matched 2 times",
    );
    assert.deepEqual(previewTexts(view({ days: 12, unknown: 3 })), {
      calls: [],
      answer:
        "Would not have matched anything. Check the conditions, or switch it on for what comes next.",
      days: "Hum has kept events for 12 days, so this covers 12 days.",
      unknown:
        "3 more events can’t be judged. Hum didn’t record enough about them.",
    });
    assert.equal(previewTexts(view()).days, null);
  });
  it("shows an example with its record, its time and who it would tell", () => {
    assert.equal(
      exampleText(match, draft(), [], ZONE),
      "WO-1067 · Mon 21 Dec, 09:00 · Crew B",
    );
    assert.equal(
      exampleText({ ...match, code: null }, draft({ notify: null }), [], ZONE),
      "Conveyor stopped · Mon 21 Dec, 09:00",
    );
  });
});

describe("a rule that calls a webhook", () => {
  const calls = (...webhooks: string[]) =>
    webhooks.map((webhook) => ({ kind: "webhook" as const, webhook }));
  const board: RuleRef = {
    kind: "webhook",
    id: BOARD,
    code: null,
    name: "Line board",
    gone: false,
    state: "on",
  };
  const row = (at: string, name: string) => ({
    key: `row-${at}`,
    id: at,
    name,
  });
  const refs = [...rule().refs, board];
  it("reads back what it calls, alone or with who it tells", () => {
    const both = rule({ actions: [...rule().actions, ...calls(BOARD)], refs });
    assert.equal(
      ruleSentence(draftOfRule(both)),
      "When a work order is created on Line 1 with work type Breakdown, tell Crew B, and call Line board.",
    );
    const alone = draftOfRule(
      rule({ conditions: [], actions: calls(BOARD), refs }),
    );
    assert.equal(alone.notify, null);
    assert.equal(
      ruleSentence(alone),
      "When a work order is created, call Line board.",
    );
    assert.deepEqual(ruleInput(alone).actions, calls(BOARD));
    assert.deepEqual(ruleInput(draftOfRule(both)).actions, both.actions);
  });
  it("needs a webhook chosen, and nobody told", () => {
    const empty = { key: "new", id: "", name: "" };
    const start = draft({ notify: null, webhooks: [empty] });
    assert.deepEqual(ruleProblems(start), { new: "Choose a webhook." });
    assert.equal(ruleSentence(start), null);
    assert.deepEqual(ruleQuestion(start)?.webhooks, []);
    const chosen = draft({
      notify: null,
      webhooks: [row(BOARD, "Line board")],
    });
    assert.deepEqual(ruleProblems(chosen), {});
    assert.deepEqual(ruleQuestion(chosen)?.webhooks, [BOARD]);
    assert.ok(isDirty(chosen, start));
    assert.deepEqual(ruleProblems(draft({ notify: null })), {
      actions: "Add at least one action.",
    });
  });
  it("warns when the webhook can’t send or was removed", () => {
    const says = (over: Partial<RuleRef>) =>
      refWarnings(rule({ refs: [{ ...board, ...over }] }));
    assert.deepEqual(says({}), []);
    assert.deepEqual(says({ state: "paused" }), [
      "Line board is paused, so this rule’s call sends nothing.",
    ]);
    assert.deepEqual(says({ state: "off" }), [
      "Line board is switched off, so this rule’s call sends nothing.",
    ]);
    assert.deepEqual(says({ state: "off", gone: true }), [
      "Line board was removed. Choose another webhook.",
    ]);
  });
  it("counts the calls it would have made, or says why there are none", () => {
    const call = {
      webhook: BOARD,
      name: "Line board",
      calls: 6,
      skipped: null,
    };
    const texts = (...each: RulePreviewCall[]) =>
      previewTexts({
        key: "k",
        from: "2026-11-25T06:00:00Z",
        days: 30,
        matches: [],
        unknown: 0,
        calls: each,
      }).calls;
    assert.deepEqual(
      texts(call, { ...call, calls: 1 }, { ...call, calls: 0 }),
      [
        "Would have called Line board 6 times. Nothing was sent.",
        "Would have called Line board once. Nothing was sent.",
      ],
    );
    assert.deepEqual(
      rulePreviewSkips.flatMap((skipped) => texts({ ...call, skipped })),
      [
        "Wouldn’t have called Line board: it is paused.",
        "Wouldn’t have called Line board: it is switched off.",
        "Wouldn’t have called Line board: it was removed.",
        "Wouldn’t have called Line board: its account has no role here.",
      ],
    );
    const match = {
      event_id: id(20),
      record_table: "work_order",
      record_id: id(21),
      code: "WO-1067",
      title: null,
      at: "2026-12-21T15:00:00Z",
    };
    const stores = {
      ...call,
      name: "Stores board",
      skipped: "paused" as const,
    };
    assert.equal(
      exampleText(match, draft(), [call, stores], ZONE),
      "WO-1067 · Mon 21 Dec, 09:00 · Crew B, Line board",
    );
  });
});

describe("answers that refuse", () => {
  it("reads only the answers these calls give", () => {
    const changed = { error: "automation_rule_changed", by: null, at: "x" };
    assert.deepEqual(parseAutomationRulesError(changed), changed);
    for (const error of [
      "not_found",
      "role_refused",
      "bad_request",
      "admin_only",
      "preview_needed",
      "automation_order_changed",
    ])
      assert.deepEqual(parseAutomationRulesError({ error }), { error });
    for (const body of [
      null,
      { error: "signed_out" },
      { error: "invalid" },
      { error: "invalid", field: "color" },
      { error: "automation_rule_changed", by: "Grace" },
    ])
      assert.equal(parseAutomationRulesError(body), null);
  });
  it("says who changed the rule, or that Hum did", () => {
    const at = "2026-12-24T15:20:00Z";
    const say = (by: string | null) =>
      failureText({ error: "automation_rule_changed", by, at }, ZONE);
    assert.equal(say("Grace"), "Grace changed this rule at 09:20.");
    assert.equal(say(null), "Hum changed this rule at 09:20.");
  });
  it("tells the person what each refusal of a switch-on means", async () => {
    const at = "2026-12-24T15:20:00Z";
    for (const [status, body, words] of [
      [
        409,
        { error: "automation_rule_changed", by: "Grace", at },
        "Grace changed this rule at 09:20.",
      ],
      [
        409,
        { error: "preview_needed" },
        "This rule changed since you looked. Look at the preview again, then switch it on.",
      ],
      [403, { error: "admin_only" }, "An Admin can switch it on."],
      [
        404,
        { error: "not_found" },
        "This rule isn’t here any more. This is the list now.",
      ],
    ] as const) {
      const api = createAutomationRulesApi(async () =>
        Response.json(body, { status }),
      );
      const answer = await api.switchOn("P02", rule(), null);
      assert.ok(!answer.ok);
      assert.equal(failureText(answer.error, ZONE), words);
    }
  });
  it("finds a rule whose add was saved but never answered", () => {
    const refused = { error: "invalid", field: "id" } as const;
    const added = addedByLostSave(refused, [rule()], RULE);
    // From its first version, so a change someone made since is told.
    assert.equal(added?.version, 1);
    assert.equal(addedByLostSave(refused, [], RULE), null);
    assert.equal(
      addedByLostSave({ error: "invalid", field: "name" }, [rule()], RULE),
      null,
    );
  });
  it("moves one rule and sends the order it moved from", () => {
    const rules = ["a", "b", "c"].map((at) => rule({ id: at }));
    assert.deepEqual(movedTo(rules, "c", 1), {
      from: ["a", "b", "c"],
      to: ["a", "c", "b"],
    });
  });
});

describe("the calls", () => {
  const sent: [string, string, unknown][] = [];
  const answer = (path: string) =>
    path.endsWith("/preview")
      ? { key: "k", from: "x", days: 1, matches: [], unknown: 0, calls: [] }
      : { rules: [rule()], choices: CHOICES };
  let writes = 0;
  const api = createAutomationRulesApi(async (input, init) => {
    const path = String(input);
    sent.push([
      init?.method ?? "GET",
      path,
      init?.body ? JSON.parse(String(init.body)) : null,
    ]);
    writes += 1;
    return Response.json(answer(path));
  });
  const root = "/api/sites/plant/automation-rules";
  it("follows the shared contract", async () => {
    const input = ruleInput(draft());
    const { event, conditions } = input;
    assert.ok((await api.list("plant")).ok);
    await api.preview("plant", { event, conditions, webhooks: [BOARD] });
    await api.add("plant", RULE, input);
    await api.edit("plant", rule(), input);
    await api.pause("plant", rule());
    await api.switchOn("plant", rule(), "k");
    await api.switchOn("plant", rule(), null);
    await api.reorder("plant", { from: ["a"], to: ["a"] });
    assert.deepEqual(sent, [
      ["GET", root, null],
      ["POST", `${root}/preview`, { event, conditions, webhooks: [BOARD] }],
      ["POST", root, { ...input, id: RULE }],
      ["PUT", `${root}/${RULE}`, { ...input, version: 3 }],
      ["POST", `${root}/${RULE}/pause`, { version: 3 }],
      ["POST", `${root}/${RULE}/switch-on`, { version: 3, preview_key: "k" }],
      ["POST", `${root}/${RULE}/switch-on`, { version: 3 }],
      ["PUT", `${root}/order`, { from: ["a"], to: ["a"] }],
    ]);
    assert.equal(writes, 8);
  });
  it("doesn't count a preview as a write", async () => {
    const { writeSignal } = await import("../src/api-call.ts");
    const observed = observeWrites(async () => Response.json({}));
    const before = writeSignal.current();
    await observed(`${root}/preview`, { method: "POST" });
    assert.equal(writeSignal.current(), before);
    await observed(`${root}/${RULE}/pause`, { method: "POST" });
    assert.equal(writeSignal.current(), before + 1);
  });
});
