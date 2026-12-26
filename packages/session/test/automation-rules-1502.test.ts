import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  mayRaiseWork,
  parseAutomationRules,
  parseRulePreview,
  parseWorkOrderDetail,
  type RaisedByRule,
  type RuleEventKind,
  raisedByRuleOf,
  readAutomationRuleInput,
  readRuleActions,
  ruleEventConditions,
  SessionViewError,
} from "../src/index.ts";

/** Rules about readings, and rules that raise work, in the one contract (#1502). */

const meter = randomUUID();
const told = { kind: "notify", people: [], roles: ["Planner"], crews: [] };
const raises = {
  kind: "raise_work_order",
  title: "Check the hot bearing",
  work_type: "corrective",
  urgency: "high",
};
const test90 = { is: "over", limit: 90, unit: "°C" };
const byMeter = { kind: "reading", value: { meter_id: meter, ...test90 } };
const byKind = { kind: "reading", value: { meter_kind: "counter", ...test90 } };
const rule = (over: object) => ({
  id: randomUUID(),
  version: 1,
  name: "Hot bearing",
  event: "asset_changed",
  conditions: [],
  actions: [told],
  author: { id: randomUUID(), name: "Sample Planner" },
  state: { kind: "new" },
  needs_preview: true,
  refs: [],
  ...over,
});
const READINGS = "meter_reading_confirmed";

test("the list reads every kind of rule", () => {
  const ref = { kind: "meter", id: meter, code: null, name: "T1", gone: false };
  const view = {
    rules: [
      rule({}),
      rule({ event: READINGS }),
      rule({ event: READINGS, conditions: [byMeter, byKind], refs: [ref] }),
      rule({ actions: [told, raises] }),
      rule({
        event: "work_order_created",
        actions: [
          told,
          { kind: "apply_readiness", checks: ["machine_available"] },
          raises,
        ],
      }),
    ],
  };
  assert.deepEqual(parseAutomationRules(view), view);
});

test("a reading names one meter or a kind, always with a unit, and fits only its own event", () => {
  const read = (condition: unknown, event = READINGS) =>
    readAutomationRuleInput({
      name: "Hot bearing",
      event,
      conditions: [condition],
      actions: [raises],
    });
  assert.ok("rule" in read(byMeter) && "rule" in read(byKind));
  for (const value of [
    { ...test90 },
    { meter_id: meter, meter_kind: "counter", ...test90 },
    { meter_kind: "pressure", ...test90 },
    { meter_kind: "counter", ...test90, unit: " " },
    { meter_kind: "counter", ...test90, limit: "90" },
  ])
    assert.deepEqual(read({ kind: "reading", value }), { field: "conditions" });
  for (const event of Object.keys(ruleEventConditions))
    assert.equal("rule" in read(byKind, event), event === READINGS, event);
});

test("work can be raised from every event about an asset or with one", () => {
  const events = Object.keys(ruleEventConditions) as RuleEventKind[];
  assert.deepEqual(
    events.filter((event) => !mayRaiseWork(event)),
    ["location_created", "location_changed"],
  );
});

test("a rule raises work once, however many people it tells", () => {
  const read = (...actions: object[]) =>
    readRuleActions(actions, "meter_reading_confirmed");
  const other = { ...raises, title: "Grease the bearing", urgency: "normal" };
  assert.equal(read(raises, other), null);
  assert.equal(read(raises, told, raises), null);
  assert.deepEqual(read(told, raises, told), [told, raises, told]);
});

test("what raised a work order reads whole, and anything unreadable in it is refused", () => {
  const match = {
    event_id: randomUUID(),
    at: "2026-12-21T08:05:00.000Z",
    reading: { meter: "Bearing temperature", value: 94, unit: "°C" },
  };
  const raised = {
    rule: "Hot bearing",
    author: "Sample Planner",
    match,
    limits: [test90],
    again: 1,
    matched_again: [{ ...match, reading: null }],
  } as RaisedByRule;
  assert.deepEqual(raisedByRuleOf(raised), raised);
  assert.ok(raisedByRuleOf({ ...raised, match: null }));
  for (const over of [
    { rule: null },
    { match: { ...match, reading: { ...match.reading, value: "94" } } },
    { limits: [{ ...test90, is: "at" }] },
    { matched_again: [{}] },
  ])
    assert.equal(raisedByRuleOf({ ...raised, ...over }), null);
  assert.equal(parseWorkOrderDetail({ raised_by_rule: raised }), null);
});

test("a preview says when the rule would have run too often, and only as Hum counts it", () => {
  const preview = (too_often?: unknown) =>
    parseRulePreview({
      key: "k",
      from: "2026-11-25T06:00:00Z",
      days: 30,
      unknown: 0,
      matches: [],
      ...(too_often === undefined ? {} : { too_often }),
    });
  assert.ok(!("too_often" in preview()));
  const busy = { matches: 130, day: "2026-12-12" };
  assert.deepEqual(preview(busy).too_often, busy);
  for (const wrong of [
    null,
    130,
    {},
    { matches: 130 },
    { ...busy, matches: 100 },
    { ...busy, matches: 130.5 },
    { ...busy, matches: "130" },
    { ...busy, day: "2026-02-30" },
    { ...busy, day: "2026-12-12T06:00:00Z" },
    { ...busy, day: null },
  ])
    assert.throws(
      () => preview(wrong),
      SessionViewError,
      JSON.stringify(wrong),
    );
});
