import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  parseAutomationRules,
  parseSavedAutomationRules,
  ruleEventConditions,
  ruleStartConditions,
} from "../src/index.ts";

/** What the web's editor can show, beside everything a rule can have (#1502). */

const meter = randomUUID();
const told = { kind: "notify", people: [], roles: ["Planner"], crews: [] };
const raises = {
  kind: "raise_work_order",
  title: "Check the hot bearing",
  work_type: "corrective",
  urgency: "high",
};
const reading = {
  kind: "reading",
  value: { meter_id: meter, is: "over", limit: 90, unit: "°C" },
};
const listed = (rule: object) => ({
  rules: [
    {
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
      ...rule,
    },
  ],
});

test("a rule the web's editor can't show fails its list, and reads whole in the full one", () => {
  const plain = listed({});
  assert.deepEqual(parseAutomationRules(plain), plain);
  const ref = { kind: "meter", id: meter, code: null, name: "T1", gone: false };
  for (const rule of [
    { event: "meter_reading_confirmed" },
    {
      event: "meter_reading_confirmed",
      conditions: [reading],
      refs: [ref],
    },
    { actions: [told, raises] },
  ]) {
    const view = listed(rule);
    assert.throws(() => parseAutomationRules(view));
    assert.deepEqual(parseSavedAutomationRules(view), view);
  }
});

test("a reading fits only the event of a confirmed one, beside every event the editor has", () => {
  assert.deepEqual(
    Object.entries(ruleStartConditions)
      .filter(([, kinds]) => (kinds as readonly string[]).includes("reading"))
      .map(([event]) => event),
    ["meter_reading_confirmed"],
  );
  assert.deepEqual(
    Object.keys(ruleStartConditions).filter(
      (event) => !(event in ruleEventConditions),
    ),
    ["meter_reading_confirmed"],
  );
});
