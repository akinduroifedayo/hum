import assert from "node:assert/strict";
import { test } from "node:test";
import { approvalRuleAsked } from "../src/approval-rules.ts";

const placed = (kind: "asset" | "location", id: string) => ({
  name: `Work under ${id}`,
  enabled: true,
  work_type: null,
  cost_over: null,
  place: { kind, id, code: "", name: "" },
});
const at = (...within: string[]) => ({
  work_type: "corrective" as const,
  estimated_cost: null,
  within: new Set(within),
});

// Line holds Press, which holds Pump. Store holds Shelf.
const PLACES = {
  line: at("line", "plant"),
  press: at("press", "line", "plant"),
  pump: at("pump", "press", "line", "plant"),
  shelf: at("shelf", "store", "plant"),
};
const MOVES: [
  string,
  "asset" | "location",
  string,
  keyof typeof PLACES,
  keyof typeof PLACES,
  boolean,
][] = [
  ["into an asset", "asset", "press", "shelf", "press", true],
  ["to a part of an asset", "asset", "press", "line", "pump", true],
  ["out of an asset", "asset", "press", "pump", "shelf", false],
  ["within an asset", "asset", "press", "press", "pump", false],
  ["nowhere, on an asset", "asset", "press", "press", "press", false],
  ["into a location", "location", "line", "shelf", "pump", true],
  ["out of a location", "location", "line", "press", "shelf", false],
  ["within a location", "location", "line", "line", "press", false],
  ["nowhere, at a location", "location", "line", "line", "line", false],
];
for (const [what, kind, place, from, to, asks] of MOVES)
  test(`work moved ${what} ${asks ? "is" : "isn't"} asked about`, () => {
    const rule = placed(kind, place);
    assert.equal(
      approvalRuleAsked([rule], PLACES[to], PLACES[from]),
      asks ? rule : null,
    );
  });

test("the first rule that matches asks, whichever rule the edit crossed", () => {
  const everything = { ...placed("location", "plant"), name: "All work" };
  const press = placed("asset", "press");
  const asked = (rules: (typeof press)[]) =>
    approvalRuleAsked(rules, PLACES.press, PLACES.shelf)?.name;
  assert.equal(asked([everything, press]), "All work");
  assert.equal(asked([press, everything]), "Work under press");
  assert.equal(asked([{ ...everything, enabled: false }, press]), press.name);
  assert.equal(asked([everything, { ...press, enabled: false }]), undefined);
});
