import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  parsePurchaseSuggestion,
  readRuleActions,
  ruleRefs,
  suggestedPurchase,
} from "../src/index.ts";

const PART = "f0000000-0000-4000-8000-00000000000a";
const suggest = (quantity: unknown, part: unknown = PART) => ({
  kind: "suggest_purchase",
  part,
  quantity,
});
const tell = { kind: "notify", people: [], roles: ["Planner"], crews: [] };

describe("a rule's purchase suggestion (#1502)", () => {
  it("reads a part and whole stock units, and keeps nothing else", () => {
    assert.deepEqual(
      readRuleActions([
        { ...suggest(4, PART.toUpperCase()), vendor: PART, bin: PART },
        tell,
      ]),
      [suggest(4), tell],
    );
    for (const bad of [0, -1, 1.5, "4", null, 1e12, Number.NaN])
      assert.equal(readRuleActions([suggest(bad)]), null, String(bad));
    assert.equal(readRuleActions([suggest(4, "P-7")]), null);
    assert.equal(readRuleActions([suggest(1), suggest(2)]), null);
    assert.deepEqual(readRuleActions([tell, tell]), [tell, tell]);
  });

  it("fits every event, beside planning and raised work, once each", () => {
    const fill = { kind: "fill_lead", value: PART };
    const raise = {
      kind: "raise_work_order",
      title: "Check the seal",
      work_type: "corrective",
      urgency: "high",
    };
    const all = [fill, raise, suggest(4), tell];
    assert.deepEqual(readRuleActions(all, "work_order_created"), all);
    // Planning still needs a work order, and raising an asset.
    assert.equal(readRuleActions(all, "meter_reading_confirmed"), null);
    for (const event of [
      "meter_reading_confirmed",
      "location_changed",
    ] as const)
      assert.deepEqual(readRuleActions([suggest(4)], event), [suggest(4)]);
    for (const twice of [raise, suggest(4), fill])
      assert.equal(readRuleActions([...all, twice]), null, twice.kind);
  });

  it("names its part among what the rule refers to", () => {
    const actions = readRuleActions([suggest(4)]) ?? [];
    assert.deepEqual(ruleRefs({ actions }), [{ kind: "part", id: PART }]);
  });

  it("finds the suggestion in what a run did", () => {
    const did = { kind: "suggest_purchase", part_id: PART, units: 4 };
    assert.deepEqual(suggestedPurchase([{ kind: "notify" }, did]), {
      part_id: PART,
      units: 4,
    });
    for (const none of [[], [{ kind: "notify" }], null, [{ ...did, units: 0 }]])
      assert.equal(suggestedPurchase(none), null);
  });

  it("refuses an answer that doesn't name the rule behind it", () => {
    const suggestion = {
      id: PART,
      site_id: PART,
      part_id: PART,
      units: 4,
      suggested_by: { rule: "Seal kits", author: "Priya Sample" },
      request_id: null,
    };
    assert.deepEqual(parsePurchaseSuggestion({ suggestion }), suggestion);
    assert.throws(() =>
      parsePurchaseSuggestion({
        suggestion: { ...suggestion, suggested_by: {} },
      }),
    );
  });
});
