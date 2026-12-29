import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  AutomationRule,
  AutomationRuleChoices,
  AutomationRuleState,
  PlanningAction,
  RuleChoice,
} from "@hum/session";
import {
  actionMisfits,
  actionsOffered,
  draftOfRule,
  emptyActions,
  exampleText,
  isDirty,
  misfitNote,
  overlapNotes,
  previewAsk,
  type RuleDraft,
  refWarnings,
  ruleInput,
  ruleProblems,
  ruleSentence,
  subTypesOffered,
} from "../src/automation-rules-model.ts";

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const HALL = id(1);
const LINE = id(2);
const YARD = id(3);
const LEAD = id(4);
const CREW_A = id(5);
const CREW_B = id(6);
const LEAK = id(7);
const GUARD = id(8);
const LIST = id(9);

const ON: AutomationRuleState = {
  kind: "on",
  by: "Priya Sample",
  at: "2026-12-20T10:00:00Z",
};
const ALL: PlanningAction[] = [
  { kind: "fill_lead", value: LEAD },
  { kind: "fill_crew", value: CREW_B },
  { kind: "fill_sub_type", value: LEAK },
  { kind: "apply_readiness", checks: ["parts_kitted", "permit_or_lockout"] },
  { kind: "apply_checklist", value: LIST },
];
const ref = (
  kind: AutomationRule["refs"][number]["kind"],
  at: string,
  name: string,
  gone = false,
) => ({ kind, id: at, code: null, name, gone });
const rule = (
  n: number,
  over: Partial<AutomationRule> = {},
): AutomationRule => ({
  id: id(n),
  version: 1,
  name: `Rule ${n}`,
  event: "work_order_created",
  conditions: [{ kind: "work_type", value: "breakdown" }],
  actions: ALL,
  author: { id: LEAD, name: "Priya Sample" },
  state: ON,
  needs_preview: false,
  runs: { week: 0, last: null },
  refs: [
    ref("lead", LEAD, "Sam Sample"),
    ref("crew", CREW_B, "Crew B"),
    ref("sub_type", LEAK, "Leak"),
    ref("checklist_template", LIST, "Belt check"),
    ref("location", LINE, "Line 3"),
  ],
  ...over,
});
const choice = (
  at: string,
  name: string,
  over: Partial<RuleChoice> = {},
): RuleChoice => ({
  id: at,
  code: null,
  name,
  work_type: null,
  parent_id: null,
  meter: null,
  ...over,
});
const CHOICES: AutomationRuleChoices = {
  sub_type: [
    choice(LEAK, "Leak", { work_type: "breakdown" }),
    choice(GUARD, "Guarding", { work_type: "safety" }),
  ],
  asset: [],
  asset_type: [],
  location: [
    choice(HALL, "Hall"),
    choice(LINE, "Line 3", { parent_id: HALL }),
    choice(YARD, "Yard"),
  ],
  crew: [choice(CREW_A, "Crew A"), choice(CREW_B, "Crew B")],
  shift: [],
  raised_by: [],
  person: [],
  lead: [choice(LEAD, "Sam Sample")],
  checklist_template: [choice(LIST, "Belt check")],
  meter: [],
  part: [],
  webhook: [],
};
const draft = (over: Partial<RuleDraft> = {}): RuleDraft => ({
  ...draftOfRule(rule(20)),
  ...over,
});

describe("building a rule that fills gaps", () => {
  it("sends back what it opened with, unchanged", () => {
    assert.deepEqual(ruleInput(draft()).actions, ALL);
    assert.equal(isDirty(draft(), draftOfRule(rule(20))), false);
  });
  it("counts an added action as a change before anything is chosen", () => {
    const was = draft({ checklist: null });
    assert.ok(isDirty({ ...was, checklist: emptyActions.checklist }, was));
  });
  it("reads as one sentence", () => {
    assert.equal(
      ruleSentence(
        draftOfRule(
          rule(20, {
            conditions: [
              { kind: "location", value: LINE },
              { kind: "work_type", value: "breakdown" },
            ],
            actions: [{ kind: "fill_crew", value: CREW_B }],
          }),
        ),
      ),
      "When a work order is created on Line 3 with work type Breakdown, fill in Crew B.",
    );
    assert.equal(
      ruleSentence(draft({ conditions: [] })),
      "When a work order is created, fill in Sam Sample as lead, Crew B, and sub-type Leak, choose the readiness checks Parts kitted and Permit or lockout, and use the checklist Belt check.",
    );
  });
  it("names what each action still needs", () => {
    const empty = draft({ ...emptyActions });
    assert.deepEqual(ruleProblems(empty, CHOICES), {
      notify: "Choose who to tell.",
      fill: "Choose a lead, a crew or a sub-type.",
      readiness: "Choose at least one check.",
      checklist: "Choose a checklist.",
      raise_title: "Give the work order a title.",
      raise_work_type: "Choose a work type.",
      raise_urgency: "Choose an urgency.",
      part: "Choose a part.",
      quantity: "Use a whole number of 1 or more.",
    });
    assert.equal(ruleSentence(empty), null);
  });
  it("offers and takes only sub-types of the rule’s work type", () => {
    assert.deepEqual(
      subTypesOffered(draft(), CHOICES).map((s) => s.name),
      ["Leak"],
    );
    assert.equal(subTypesOffered(draft({ conditions: [] }), CHOICES).length, 2);
    const { fill } = draft();
    assert.ok(fill);
    const other = draft({
      fill: { ...fill, fill_sub_type: { id: GUARD, name: "Guarding" } },
    });
    assert.deepEqual(Object.keys(ruleProblems(other, CHOICES)), [
      "fill_sub_type",
    ]);
  });
  it("offers only what fits the event, and holds the save for what doesn’t", () => {
    const moved = draft({ event: "asset_created", conditions: [] });
    assert.deepEqual(actionMisfits(moved), ["fill", "readiness", "checklist"]);
    assert.equal(misfitNote(moved), "An action doesn’t fit the event.");
    assert.equal(previewAsk(moved), null);
    assert.deepEqual(actionsOffered(moved), ["raise", "purchase", "notify"]);
    assert.deepEqual(actionsOffered(draft({ readiness: null })), [
      "readiness",
      "raise",
      "purchase",
      "notify",
    ]);
  });
  it("says what has gone", () => {
    assert.deepEqual(
      refWarnings(
        rule(20, {
          refs: [
            ref("lead", LEAD, "Sam Sample", true),
            ref("crew", CREW_B, "Crew B", true),
            ref("checklist_template", LIST, "Belt check", true),
          ],
        }),
      ),
      [
        "Sam Sample can’t lead work here any more. Choose another lead.",
        "Crew B was archived. Choose another crew.",
        "Belt check was removed. Choose another checklist.",
      ],
    );
  });
});

describe("the preview of a rule that fills gaps", () => {
  it("asks about the finished actions, and leaves out the rest", () => {
    assert.deepEqual(
      previewAsk(draft({ readiness: [], notify: emptyActions.notify }))
        ?.actions,
      ALL.filter((a) => a.kind !== "apply_readiness"),
    );
  });
  const match = {
    event_id: id(30),
    record_table: "work_order",
    record_id: id(31),
    code: "WO-1067",
    title: "Conveyor stopped",
    at: "2026-12-21T15:00:00Z",
    planning: ALL.slice(1, 4),
  };
  const example = (over = {}, on = draft()) =>
    exampleText({ ...match, ...over }, on, "America/Chicago");
  it("shows what each example would have been given", () => {
    assert.equal(
      example(),
      "WO-1067 · Mon 21 Dec, 09:00 · Crew B · Leak · Parts kitted, Permit or lockout",
    );
    assert.equal(
      example({ planning: [] }),
      "WO-1067 · Mon 21 Dec, 09:00 · Nothing to fill in",
    );
    assert.equal(
      example(
        { planning: [ALL[1]] },
        draft({
          notify: {
            people: [],
            roles: [],
            crews: [{ id: CREW_B, name: "Crew B" }],
          },
        }),
      ),
      "WO-1067 · Mon 21 Dec, 09:00 · Crew B · tells Crew B",
    );
  });
});

describe("two rules that fill the same gap", () => {
  const crew = (value: string): PlanningAction[] => [
    { kind: "fill_crew", value },
  ];
  const at = (place: string) => [{ kind: "location" as const, value: place }];
  const texts = (...args: Parameters<typeof overlapNotes>) =>
    [...overlapNotes(...args)].map(([on, notes]) => [
      on,
      notes.map((n) => n.text),
    ]);
  const CREW_TEXT =
    "Fills Crew on the same work as rule 1. Rule 1 is higher, so its crew is used.";
  it("warns on the lower one, by its number in the list", () => {
    const rules = [
      rule(21, { actions: crew(CREW_A), conditions: at(HALL) }),
      rule(22, { actions: crew(CREW_B), conditions: at(YARD) }),
      rule(23, { actions: crew(CREW_B), conditions: at(LINE) }),
    ];
    assert.deepEqual(texts(rules, CHOICES), [[id(23), [CREW_TEXT]]]);
  });
  it("counts a rule Hum can't read, which warns of nothing itself", () => {
    const rules = [
      { id: id(20), position: 1, name: "Sample", version: 1 },
      rule(21, { actions: crew(CREW_A) }),
      rule(22, { actions: crew(CREW_B) }),
    ];
    assert.deepEqual(texts(rules, CHOICES), [
      [id(22), [CREW_TEXT.replaceAll("ule 1", "ule 2")]],
    ]);
  });
  it("says each kind once, and warns only between rules that are on", () => {
    const rules = [rule(21), rule(22, { state: { kind: "new" } }), rule(23)];
    const [only, ...rest] = texts(rules, CHOICES);
    assert.deepEqual(rest, []);
    assert.deepEqual(only, [
      id(23),
      [
        "Fills Lead on the same work as rule 1. Rule 1 is higher, so its lead is used.",
        CREW_TEXT,
        "Fills Sub-type on the same work as rule 1. Rule 1 is higher, so its sub-type is used.",
        "Chooses the same readiness check as rule 1 on the same work. Rule 1 is higher, so it does it.",
        "Uses a checklist on the same work as rule 1. Rule 1 is higher, so its checklist is used.",
      ],
    ]);
  });
  it("warns about a draft before it is saved or on, until it is moved up", () => {
    const rules = [rule(21, { actions: crew(CREW_A) })];
    const ask = previewAsk(draft());
    assert.ok(ask);
    const drafted = { id: id(40), rule: ask, index: 1 };
    assert.deepEqual(texts(rules, CHOICES, drafted), [[id(40), [CREW_TEXT]]]);
    assert.equal(
      overlapNotes(rules, CHOICES, { ...drafted, index: 0 }).get(id(40)),
      undefined,
    );
  });
});
