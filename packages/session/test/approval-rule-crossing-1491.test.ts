import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type ApprovalWork,
  approvalFactsCrossed,
  approvalRuleAsked,
} from "../src/approval-rules.ts";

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
/** An edit of this work that only a crossing asks about (rule 9). */
const crossing = (before: ApprovalWork) => ({
  before,
  asks_on: "crossing" as const,
});

for (const [what, kind, place, from, to, asks] of MOVES)
  test(`work moved ${what} ${asks ? "is" : "isn't"} asked about`, () => {
    const rule = placed(kind, place);
    assert.equal(
      approvalRuleAsked([rule], PLACES[to], crossing(PLACES[from])),
      asks ? rule : null,
    );
    assert.deepEqual(
      approvalFactsCrossed([rule], PLACES[to], PLACES[from]),
      asks ? [kind] : [],
    );
  });

test("the first rule that matches asks, whichever rule the edit crossed", () => {
  const everything = { ...placed("location", "plant"), name: "All work" };
  const press = placed("asset", "press");
  const asked = (rules: (typeof press)[]) =>
    approvalRuleAsked(rules, PLACES.press, crossing(PLACES.shelf))?.name;
  assert.equal(asked([everything, press]), "All work");
  assert.equal(asked([press, everything]), "Work under press");
  assert.equal(asked([{ ...everything, enabled: false }, press]), press.name);
  assert.equal(asked([everything, { ...press, enabled: false }]), undefined);
});

const ANY = { ...placed("location", "plant"), place: null };
const over = (cost_over: number) => ({ ...ANY, cost_over });
const typed = (work_type: "safety" | "inspection") => ({ ...ANY, work_type });
const work = (over: Partial<ApprovalWork> = {}): ApprovalWork => ({
  ...PLACES.press,
  ...over,
});

test("only the facts that crossed a rule are the cause, whichever rule asks", () => {
  const cheap = work({ estimated_cost: 2400 });
  const dear = work({ estimated_cost: 4850 });
  const both = { ...dear, work_type: "safety" as const };
  const crossed = approvalFactsCrossed;
  assert.deepEqual(crossed([over(2500)], dear, cheap), ["estimated_cost"]);
  assert.deepEqual(crossed([over(2500)], both, cheap), ["estimated_cost"]);
  assert.deepEqual(crossed([over(2500)], dear, work()), ["estimated_cost"]);
  const atLimit = work({ estimated_cost: 2500 });
  assert.deepEqual(crossed([over(2500)], dear, atLimit), ["estimated_cost"]);
  assert.deepEqual(crossed([typed("safety"), over(2500)], both, cheap), [
    "work_type",
    "estimated_cost",
  ]);
  assert.deepEqual(crossed([ANY, over(2500)], dear, cheap), ["estimated_cost"]);
  const bigSafety = { ...over(2500), ...{ work_type: "safety" as const } };
  assert.deepEqual(crossed([bigSafety], both, dear), ["work_type"]);
  assert.deepEqual(crossed([over(2500), over(3000)], dear, cheap), [
    "estimated_cost",
  ]);
});

test("a fact that crossed nothing is no cause", () => {
  const dear = work({ estimated_cost: 4850 });
  const none: [string, Parameters<typeof approvalFactsCrossed>][] = [
    ["over it already", [[over(2500)], dear, work({ estimated_cost: 3000 })]],
    ["back under it", [[over(2500)], work({ estimated_cost: 2500 }), dear]],
    ["a rule that is off", [[{ ...over(2500), enabled: false }], dear, work()]],
    [
      "one condition of two",
      [[{ ...over(2500), work_type: "safety" as const }], dear, work()],
    ],
    ["the same work", [[ANY, over(2500)], dear, dear]],
  ];
  for (const [what, [rules, now, before]] of none) {
    assert.deepEqual(approvalFactsCrossed(rules, now, before), [], what);
    assert.equal(approvalRuleAsked(rules, now, crossing(before)), null, what);
  }
});
