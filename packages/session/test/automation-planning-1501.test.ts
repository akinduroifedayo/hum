import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type PlanningRule,
  planningOverlaps,
  readAutomationRuleInput,
  readRulePreview,
  ruleRefs,
} from "../src/index.ts";

/** Planning actions as a rule holds them, and the rules that fill the same gap (#1501). */

const A = "6c9f0c1e-0000-4000-8000-00000000000a";
const B = "6c9f0c1e-0000-4000-8000-00000000000b";
const crew = { kind: "fill_crew", value: A };
const checks = (...names: string[]) => ({
  kind: "apply_readiness",
  checks: names,
});
const input = (actions: unknown, event = "work_order_created") => ({
  name: "Line 3 breakdowns",
  event,
  conditions: [],
  actions,
});
const tell = { kind: "notify", people: [A], roles: [], crews: [] };

test("a rule holds each planning action once, and only about a work order", () => {
  const every = [
    tell,
    { kind: "fill_lead", value: A },
    crew,
    { kind: "fill_sub_type", value: A },
    checks("parts_kitted", "machine_available"),
    { kind: "apply_checklist", value: B },
  ];
  assert.deepEqual(readAutomationRuleInput(input(every)), {
    rule: input(every),
  });
  assert.deepEqual(ruleRefs({ actions: [] }), []);
  const read = readAutomationRuleInput(input(every));
  assert.ok("rule" in read);
  assert.deepEqual(
    ruleRefs(read.rule).map((ref) => ref.kind),
    ["person", "lead", "crew", "sub_type", "checklist_template"],
  );

  for (const actions of [
    [crew, { ...crew, value: B }],
    [
      { kind: "apply_checklist", value: A },
      { kind: "apply_checklist", value: B },
    ],
    [checks("parts_kitted"), checks("machine_available", "parts_kitted")],
    [checks()],
    [checks("met")],
    [{ kind: "apply_readiness" }],
    [{ kind: "fill_crew" }],
    [{ kind: "fill_crew", value: "Crew B" }],
    [{ kind: "fill_status", value: A }],
    [],
  ])
    assert.deepEqual(
      readAutomationRuleInput(input(actions)),
      { field: "actions" },
      JSON.stringify(actions),
    );
  for (const event of ["asset_created", "location_changed", "pm_changed"]) {
    assert.deepEqual(readAutomationRuleInput(input([crew], event)), {
      field: "actions",
    });
    assert.ok("rule" in readAutomationRuleInput(input([tell], event)));
  }
});

test("a preview reads a rule with no actions yet, and none that don't fit", () => {
  const { event, conditions } = input([]);
  assert.deepEqual(readRulePreview({ event, conditions }), {
    id: null,
    rule: { event, conditions, actions: [] },
  });
  assert.deepEqual(readRulePreview({ id: A, ...input([crew]) }), {
    id: A,
    rule: { event, conditions, actions: [crew] },
  });
  assert.deepEqual(readRulePreview({ id: "1", ...input([crew]) }), {
    field: "id",
  });
  assert.deepEqual(readRulePreview(input([crew], "asset_created")), {
    field: "actions",
  });
});

test("rules that may fill the same gap for one event are named, the earlier first", () => {
  const rule = (
    name: string,
    over: Partial<PlanningRule> = {},
  ): PlanningRule => ({
    id: name,
    name,
    event: "work_order_created",
    conditions: [{ kind: "work_type", value: "breakdown" }],
    actions: [
      { kind: "fill_crew", value: "crew" },
      { kind: "apply_readiness", checks: ["parts_kitted"] },
    ],
    ...over,
  });
  const found = planningOverlaps(
    [
      rule("A"),
      rule("Other type", {
        conditions: [{ kind: "work_type", value: "safety" }],
      }),
      rule("Other event", { event: "work_order_status_moved" }),
      rule("Other gap", { actions: [{ kind: "fill_lead", value: "lead" }] }),
      rule("Any place", {
        conditions: [{ kind: "location", value: "hall" }],
        actions: [{ kind: "fill_crew", value: "crew" }],
      }),
    ],
    new Map(),
  ).map(({ target, first, second }) => [target, first.name, second.name]);
  assert.deepEqual(found, [
    ["crew_id", "A", "Any place"],
    ["crew_id", "Other type", "Any place"],
  ]);
  assert.deepEqual(
    planningOverlaps([rule("A"), rule("B")], new Map()).map((o) => o.target),
    ["crew_id", "readiness:parts_kitted"],
  );
});

test("rules for two locations overlap only when one location is, or is above, the other", () => {
  const parents = new Map([
    ["hall", null],
    ["line 3", "hall"],
    ["line 4", "hall"],
    ["cell", "line 3"],
    ["yard", null],
    ["stray", "not listed"],
    ["loop", "loop"],
  ]);
  const overlap = (...places: [string, string]) =>
    planningOverlaps(
      places.map((value) => ({
        id: value,
        name: value,
        event: "work_order_created",
        conditions: [{ kind: "location", value }],
        actions: [{ kind: "fill_crew", value: "crew" }],
      })),
      parents,
    ).length > 0;
  for (const [a, b, warns] of [
    ["line 3", "line 4", false],
    ["cell", "line 4", false],
    ["hall", "yard", false],
    ["line 3", "line 3", true],
    ["hall", "line 3", true],
    ["hall", "cell", true],
    ["unknown", "line 3", true],
    ["stray", "line 3", true],
    ["loop", "line 3", true],
  ] as const) {
    assert.equal(overlap(a, b), warns, `${a}, then ${b}`);
    assert.equal(overlap(b, a), warns, `${b}, then ${a}`);
  }
});
