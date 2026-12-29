import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type {
  AutomationRule,
  AutomationRuleChoices,
  RaisedByRule,
  RuleAction,
  RuleChoice,
  RuleCondition,
  RulePreview,
  WorkOrderDetail,
} from "@hum/session";
import {
  type ActivityPlace,
  readStamp,
  sourceStamp,
  stampState,
} from "../src/activity-return.ts";
import {
  actionMisfits,
  actionsOffered,
  type ConditionDraft,
  conditionKinds,
  draftOfRule,
  emptyActions,
  emptyCondition,
  eventGroups,
  eventName,
  exampleText,
  goneCondition,
  isDirty,
  meterOptions,
  misfitNote,
  misfits,
  previewAsk,
  previewMissing,
  previewTexts,
  type RuleDraft,
  refWarnings,
  ruleInput,
  ruleProblems,
  ruleSentence,
} from "../src/automation-rules-model.ts";
import {
  MATCHES_SHOWN,
  raisedTexts,
} from "../src/work-orders/raised-by-rule.ts";
import { type DetailState, detailAfter } from "../src/work-orders-model.ts";

/** Rules about readings and rules that raise work, in the web's own words (#1502). */

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const OVEN = id(1);
const FAN = id(2);
const HOURS = id(3);
const ZONE = "America/Chicago";

const reading = (value: object): RuleCondition =>
  ({
    kind: "reading",
    value: { meter_id: OVEN, is: "over", limit: 90, unit: "°C", ...value },
  }) as RuleCondition;
const anyCounter: RuleCondition = {
  kind: "reading",
  value: { meter_kind: "counter", is: "under", limit: 1500.5, unit: "°C" },
};
const RAISE: RuleAction = {
  kind: "raise_work_order",
  title: "Check the hot bearing",
  work_type: "corrective",
  urgency: "high",
};
const rule = (over: Partial<AutomationRule> = {}): AutomationRule => ({
  id: id(9),
  version: 3,
  name: "Hot bearing",
  event: "meter_reading_confirmed",
  conditions: [reading({})],
  actions: [RAISE],
  author: { id: id(8), name: "Priya Sample" },
  runs: { week: 0, last: null },
  state: { kind: "new" },
  needs_preview: true,
  refs: [
    {
      kind: "meter",
      id: OVEN,
      code: "AST-0001",
      name: "Bearing temperature",
      gone: false,
    },
  ],
  ...over,
});
const meter = (
  at: string,
  code: string,
  name: string,
  unit = "°C",
  kind: "counter" | "hours" = "counter",
): RuleChoice => ({
  id: at,
  code,
  name,
  work_type: null,
  parent_id: null,
  meter: { kind, unit },
});
const choices = (...meters: RuleChoice[]): AutomationRuleChoices => ({
  sub_type: [],
  asset: [],
  asset_type: [],
  location: [],
  crew: [],
  shift: [],
  raised_by: [],
  person: [],
  lead: [],
  checklist_template: [],
  meter: meters,
  part: [],
  webhook: [],
});
const SITE = choices(
  meter(OVEN, "AST-0001", "Bearing temperature"),
  meter(FAN, "AST-0002", "Bearing temperature"),
  meter(HOURS, "AST-0002", "Running hours", "hr", "hours"),
);
const draft = (over: Partial<RuleDraft> = {}): RuleDraft => ({
  ...draftOfRule(rule()),
  ...over,
});
const rowOf = (from: RuleDraft): ConditionDraft =>
  from.conditions[0] ?? assert.fail();
/** The draft with something else typed as its limit. */
const typed = (limit: string): RuleDraft => {
  const row = rowOf(draft());
  assert.ok(row.reading);
  return draft({
    conditions: [{ ...row, reading: { ...row.reading, limit } }],
  });
};
const limitSent = (from: RuleDraft) => {
  const [sent] = ruleInput(from).conditions;
  return sent?.kind === "reading" ? sent.value.limit : assert.fail();
};

describe("a rule about readings", () => {
  it("starts from its own group of events", () => {
    assert.deepEqual(eventGroups.at(-1), {
      label: "Meter readings",
      events: ["meter_reading_confirmed"],
    });
    assert.equal(
      eventName("meter_reading_confirmed"),
      "A meter reading is confirmed",
    );
    assert.ok(conditionKinds(draft({ conditions: [] })).includes("reading"));
    assert.ok(
      !conditionKinds(
        draft({ event: "asset_changed", conditions: [] }),
      ).includes("reading"),
    );
  });

  it("opens and sends back every rule it can have, unchanged", () => {
    for (const each of [
      rule(),
      rule({ conditions: [anyCounter] }),
      rule({ conditions: [reading({}), anyCounter] }),
      rule({ conditions: [reading({ limit: 1e-7 })] }),
      rule({ conditions: [reading({ limit: -1.23456789012345e21 })] }),
    ]) {
      const opened = draftOfRule(each);
      assert.deepEqual(ruleInput(opened).conditions, each.conditions);
      assert.deepEqual(ruleInput(opened).actions, each.actions);
      assert.equal(isDirty(opened, draftOfRule(each)), false);
    }
  });

  it("keeps the limit as it is typed, and takes what other number fields take", () => {
    for (const [text, limit] of [
      ["-5", -5],
      [" 1,500.5 ", 1500.5],
      [".5", 0.5],
      ["0", 0],
    ] as const) {
      const row = typed(text);
      assert.equal(rowOf(row).reading?.limit, text);
      assert.equal(limitSent(row), limit);
      assert.equal(isDirty(row, draft()), true);
    }
    for (const text of ["", "90.", "90,5", "hot", "1e3"]) {
      const row = typed(text);
      assert.equal(rowOf(row).reading?.limit, text);
      assert.deepEqual(ruleProblems(row), {
        "saved-0": "Use numbers only, like 14,298.",
      });
      assert.equal(previewAsk(row), null);
      assert.equal(previewMissing(row), "Use numbers only, like 14,298.");
      assert.equal(isDirty(row, draft()), true, text);
    }
    // Two texts that can't be sent are still two drafts.
    assert.equal(isDirty(typed("90."), typed("")), true);
  });

  it("asks for the meter first, then for the limit", () => {
    const row = { key: "new", ...emptyCondition("reading") };
    const from = draft({ conditions: [row] });
    assert.deepEqual(ruleProblems(from), {
      new: "Choose a meter, or a kind of meter.",
    });
    assert.deepEqual(emptyCondition("priority"), {
      kind: "priority",
      value: "",
      name: "",
    });
  });

  it("offers each kind in each unit, and tells same-named meters apart by asset", () => {
    const { options, chosen, gone } = meterOptions(SITE, rowOf(draft()));
    assert.deepEqual(
      options.map(({ code, name, detail }) => [code, name, detail]),
      [
        [null, "Any counter", "°C"],
        [null, "Any hours meter", "hr"],
        ["AST-0001", "Bearing temperature", "°C"],
        ["AST-0002", "Bearing temperature", "°C"],
        ["AST-0002", "Running hours", "hr"],
      ],
    );
    assert.equal(chosen, options[2]?.id);
    assert.equal(gone, false);
    assert.equal(new Set(options.map((option) => option.id)).size, 5);
    assert.deepEqual(meterOptions(choices()).options, []);
  });

  it("says so when its meter is gone, its unit changed, or no meter of its kind is left", () => {
    const row = rowOf(draft());
    const kind = rowOf(draftOfRule(rule({ conditions: [anyCounter] })));
    const hours = rowOf(
      draftOfRule(
        rule({
          conditions: [
            {
              kind: "reading",
              value: { meter_kind: "hours", is: "over", limit: 9, unit: "hr" },
            },
          ],
        }),
      ),
    );
    for (const each of [row, kind, hours])
      assert.equal(goneCondition(each, SITE), null);
    const other = choices(meter(OVEN, "AST-0001", "Bearing temperature", "°F"));
    assert.equal(
      goneCondition(row, choices()),
      "Bearing temperature on AST-0001 was removed, or its asset was retired. Choose another meter.",
    );
    assert.equal(
      goneCondition(row, other),
      "Bearing temperature on AST-0001 counts in °F now. Choose it again, then check the limit.",
    );
    assert.equal(
      goneCondition(kind, other),
      "There is no counter in °C here any more. Choose another meter.",
    );
    assert.equal(
      goneCondition(hours, other),
      "There is no hours meter here any more. Choose another meter.",
    );
    // What was chosen stays shown, beside the same meter in its unit now.
    const { options, chosen } = meterOptions(other, row);
    assert.equal(options[0]?.id, chosen);
    assert.equal(options[0]?.name, "Bearing temperature on AST-0001");
    assert.deepEqual(options.at(-1)?.of, { meter_id: OVEN, unit: "°F" });
    assert.deepEqual(refWarnings(rule(), SITE), []);
    assert.equal(refWarnings(rule(), other).length, 1);
    const [ref] = rule().refs;
    assert.ok(ref);
    assert.equal(
      refWarnings(rule({ refs: [{ ...ref, gone: true }] })).length,
      1,
    );
  });

  it("stays, marked, when the event changes", () => {
    const moved = draft({ event: "work_order_created" });
    assert.deepEqual(misfits(moved), moved.conditions);
    assert.equal(misfitNote(moved), "A condition doesn’t fit the event.");
    assert.deepEqual(actionMisfits(moved), []);
    assert.equal(previewAsk(moved), null);
  });
});

describe("a rule that raises work", () => {
  it("is offered for an event with an asset, or about one", () => {
    const offered = (event: RuleDraft["event"]) =>
      actionsOffered(draft({ event, conditions: [], raise: null }));
    const always = ["purchase", "notify"];
    assert.deepEqual(offered("meter_reading_confirmed"), ["raise", ...always]);
    assert.deepEqual(offered("asset_changed"), ["raise", ...always]);
    assert.deepEqual(offered("pm_created"), ["raise", ...always]);
    assert.deepEqual(offered("location_changed"), always);
    assert.ok(offered("work_order_created").includes("raise"));
    assert.deepEqual(
      actionMisfits(draft({ event: "location_changed", conditions: [] })),
      ["raise"],
    );
  });

  it("names each missing part under its own field", () => {
    const empty = draft({ raise: emptyActions.raise });
    assert.deepEqual(ruleProblems(empty), {
      raise_title: "Give the work order a title.",
      raise_work_type: "Choose a work type.",
      raise_urgency: "Choose an urgency.",
    });
    assert.equal(ruleSentence(empty), null);
    // The preview goes on without it, as with any action that isn't finished.
    assert.deepEqual(previewAsk(empty)?.actions, []);
    const { raise } = draft();
    assert.ok(raise);
    const long = draft({ raise: { ...raise, title: "x".repeat(201) } });
    assert.deepEqual(ruleProblems(long), {
      raise_title: "Use 200 characters or fewer.",
    });
  });

  it("plans, raises and tells in one rule", () => {
    const mixed = rule({
      event: "work_order_created",
      conditions: [],
      actions: [
        { kind: "apply_readiness", checks: ["machine_available"] },
        RAISE,
        { kind: "notify", people: [], roles: ["Planner"], crews: [] },
      ],
    });
    const opened = draftOfRule(mixed);
    assert.deepEqual(ruleInput(opened).actions, mixed.actions);
    assert.deepEqual(previewAsk(opened)?.actions, mixed.actions);
    assert.equal(
      ruleSentence(opened),
      "When a work order is created, choose the readiness check Machine available, raise the work order “Check the hot bearing” with work type Corrective and urgency High, and tell every Planner.",
    );
  });

  it("reads back in one sentence", () => {
    const does =
      "raise the work order “Check the hot bearing” with work type Corrective and urgency High.";
    assert.equal(
      ruleSentence(draft()),
      `When a meter reading is confirmed with Bearing temperature on AST-0001 over 90 °C, ${does}`,
    );
    assert.equal(
      ruleSentence(draftOfRule(rule({ conditions: [anyCounter] }))),
      `When a meter reading is confirmed with any counter under 1,500.5 °C, ${does}`,
    );
  });
});

describe("its preview", () => {
  const match = {
    event_id: id(20),
    record_table: "meter_reading",
    record_id: id(21),
    code: "AST-0001",
    title: "Bearing temperature",
    reading: { value: 94, unit: "°C" },
    at: "2026-12-21T14:05:00.000Z",
    planning: [],
  };
  const preview = (over: Partial<RulePreview>): RulePreview => ({
    from: "2026-12-12T06:00:00.000Z",
    days: 30,
    matches: [match],
    unknown: 0,
    ...over,
  });
  it("says at least how much it would have raised, and that none was", () => {
    const raised = (at_least: number) =>
      previewTexts(preview({ raises: { at_least } }), ZONE).raised;
    assert.equal(
      raised(1),
      "Would have raised at least 1 work order. None was raised.",
    );
    assert.equal(
      raised(3),
      "Would have raised at least 3 work orders. None was raised.",
    );
    assert.equal(raised(0), "Would have raised no work order.");
    assert.equal(previewTexts(preview({}), ZONE).raised, null);
    const none = preview({ matches: [], raises: { at_least: 0 } });
    assert.equal(previewTexts(none, ZONE).raised, null);
  });
  it("shows each example's asset, meter, time, reading and what raising would have done", () => {
    const text = (over: object) =>
      exampleText({ ...match, ...over }, draft(), ZONE);
    const start = "AST-0001 · Bearing temperature · Mon 21 Dec, 08:05 · 94 °C";
    assert.equal(
      text({ raise: { did: "raised" } }),
      `${start} · work order raised`,
    );
    assert.equal(
      text({ raise: { did: "matched_again" }, voided_since: true }),
      `${start} · voided since · matched again`,
    );
    assert.equal(
      text({ raise: { did: "nothing", why: "asset_retired" } }),
      `${start} · no work order raised: its asset is retired`,
    );
    assert.equal(
      text({ raise: { did: "nothing", why: "no_asset" } }),
      `${start} · no work order raised: there is no asset on this`,
    );
  });
});

describe("the work order a rule raised", () => {
  const NOW = new Date("2026-12-26T18:00:00Z");
  const at = (time: string, value = 94) => ({
    event_id: `${time}-${value}`,
    at: `2026-12-26T${time}:00.000Z`,
    reading: { meter: "Bearing temperature", value, unit: "°C" },
  });
  const raised = (over: Partial<RaisedByRule> = {}): RaisedByRule => ({
    rule: "Hot bearing on Line 3",
    author: "Priya Sample",
    match: at("14:05"),
    limits: [{ is: "over", limit: 90, unit: "°C" }],
    again: 0,
    matched_again: [],
    ...over,
  });
  const texts = (over?: Partial<RaisedByRule>) =>
    raisedTexts(raised(over), ZONE, NOW);

  it("names the rule and its author, with the reading and the limit it was past", () => {
    const { before, rule, after, reading: read, spoken } = texts();
    assert.equal(
      before + rule + after,
      "Raised by rule “Hot bearing on Line 3”, by Priya Sample",
    );
    assert.equal(rule, "“Hot bearing on Line 3”");
    assert.equal(read, "Bearing temperature 94 °C, limit 90 °C, today 08:05");
    assert.equal(spoken, null);
    assert.equal(
      texts({ limits: [] }).reading,
      "Bearing temperature 94 °C, today 08:05",
    );
    assert.equal(texts({ match: null }).reading, null);
  });

  it("lists later matches newest first, and reads the count with the newest", () => {
    const later = [at("17:20", 97), at("16:00", 95)];
    const { again, spoken, newest } = texts({ again: 2, matched_again: later });
    assert.deepEqual(
      again.map((line) => line.text),
      [
        "Matched again at 97 °C, today 11:20",
        "Matched again at 95 °C, today 10:00",
      ],
    );
    assert.equal(
      spoken,
      "Matched 2 more times. Matched again at 97 °C, today 11:20",
    );
    assert.equal(newest, null);
    const yesterday = { ...at("17:20"), at: "2026-12-25T17:20:00.000Z" };
    assert.equal(
      texts({ again: 700, matched_again: [{ ...yesterday, reading: null }] })
        .again[0]?.text,
      "Matched again, Fri 25 Dec, 11:20",
    );
    assert.equal(
      texts({ again: 700, matched_again: later }).newest,
      "The newest 2 are shown.",
    );
    assert.equal(MATCHES_SHOWN, 3);
  });

  it("stays on the page after a write, whose answer leaves it out, and goes with another record", () => {
    const detail = (n: number, over = {}) =>
      ({ work_order: { id: id(n) }, ...over }) as WorkOrderDetail;
    const was: DetailState = {
      kind: "loaded",
      detail: detail(1, { raised_by_rule: raised() }),
      at: "then",
    };
    const after = (n: number, fromWrite: boolean) => {
      const next = detailAfter(
        was,
        { ok: true, value: detail(n) },
        "now",
        fromWrite,
      );
      assert.ok(next.kind === "loaded");
      return next.detail.raised_by_rule;
    };
    assert.deepEqual(after(1, true), raised());
    assert.equal(after(1, false), undefined);
    assert.equal(after(2, true), undefined);
  });

  it("keeps where the rule's name was, for browser Back", () => {
    const place: ActivityPlace = {
      kind: null,
      anchor: { kind: "raised" },
      offset: 90,
      scrollTop: 0,
    };
    const stamp = sourceStamp(
      1,
      "tok",
      "site-a",
      { table: "work_order", recordId: id(1) },
      place,
    );
    assert.deepEqual(
      readStamp(structuredClone(stampState(stamp)), "tok", "site-a"),
      stamp,
    );
    // Only someone who may open the rule gets the link.
    const block = readFileSync(
      new URL("../src/work-orders/RaisedByRule.tsx", import.meta.url),
      "utf8",
    );
    assert.match(block, /\{open && ruleId \? \(\s+<RuleLink/);
  });
});
