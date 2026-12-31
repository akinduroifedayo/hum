import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CriticalityAnswers } from "../src/asset-types.ts";
import {
  type PmCoverageAssetFacts,
  type PmCoverageExceptionFacts,
  type PmCoveragePlanFacts,
  pmCoverage,
} from "../src/pm-coverage.ts";

const scored = (top: 1 | 2 | 3 | 4 | 5): CriticalityAnswers => ({
  safety: top,
  production: 1,
  quality: 1,
  repairCost: 1,
});

const machine = (
  id: string,
  more: Partial<PmCoverageAssetFacts> = {},
): PmCoverageAssetFacts => ({
  id,
  name: `Machine ${id}`,
  code: id.toUpperCase(),
  state: "in_service",
  criticality: null,
  location: null,
  ...more,
});

const plan = (
  id: string,
  asset_ids: string[],
  more: Partial<PmCoveragePlanFacts> = {},
): PmCoveragePlanFacts => ({
  id,
  number: id.toUpperCase(),
  name: `Plan ${id}`,
  kind: "asset",
  asset_ids,
  switched_off: false,
  switched_off_because: null,
  ended: false,
  ...more,
});

const route = (
  id: string,
  asset_ids: string[],
  more: Partial<PmCoveragePlanFacts> = {},
) => plan(id, asset_ids, { kind: "route", ...more });

const OFF = { switched_off: true, switched_off_because: "person" } as const;

const exception = (asset_id: string): PmCoverageExceptionFacts => ({
  id: `exception-${asset_id}`,
  version: 1,
  asset_id,
  reason: "Run to failure, spare on the shelf",
  by_name: "Sam Kim",
  at: "2026-12-30T14:10:00.000Z",
});

const FOUR = ["direct", "walked", "excepted", "bare"].map((id) => machine(id));
const STORED = machine("stored", { state: "in_storage" });
const PLANS = [plan("pm-1", ["direct"]), route("rt-1", ["walked"])];
const facts = {
  assets: [...FOUR, STORED],
  plans: PLANS,
  exceptions: [exception("excepted")],
};
const two_of_four = {
  in_service: 4,
  covered: 2,
  excepted: 1,
  gaps: 1,
  in_storage: 1,
  out_of_service: 0,
};
const coverOf = (view: ReturnType<typeof pmCoverage>, id: string) =>
  view.machines.find((m) => m.asset.id === id)?.cover;

describe("preventive coverage (#1709)", () => {
  it("covers two of four: one directly, one by a route, one excepted, one gap", () => {
    const view = pmCoverage(facts);
    assert.deepEqual(view.counts, two_of_four);
    assert.equal(coverOf(view, "direct"), "covered");
    assert.equal(coverOf(view, "walked"), "covered");
    assert.equal(coverOf(view, "excepted"), "excepted");
    assert.equal(coverOf(view, "bare"), "gap");
    assert.deepEqual(
      view.in_storage.map((m) => m.asset.id),
      ["stored"],
    );
    assert.equal(
      view.machines.some((m) => m.asset.id === "stored"),
      false,
    );
  });

  it("counts a machine once however many plans and routes reach it", () => {
    for (const extra of [
      [plan("pm-2", ["direct"])],
      [route("rt-2", ["direct"])],
      [plan("pm-2", ["direct"]), route("rt-2", ["direct", "walked"])],
    ]) {
      const view = pmCoverage({ ...facts, plans: [...PLANS, ...extra] });
      assert.deepEqual(view.counts, two_of_four);
      assert.equal(
        view.machines.filter((m) => m.asset.id === "direct").length,
        1,
      );
    }
  });

  it("does not cover with a plan or route that is off or ended, and still shows it", () => {
    for (const [plans, state] of [
      [[plan("pm-9", ["bare"], OFF)], "switched_off"],
      [[route("rt-9", ["bare"], OFF)], "switched_off"],
      [[plan("pm-9", ["bare"], { ended: true })], "ended"],
    ] as const) {
      const view = pmCoverage({ ...facts, plans: [...PLANS, ...plans] });
      assert.deepEqual(view.counts, two_of_four);
      const bare = view.machines.find((m) => m.asset.id === "bare");
      assert.deepEqual(
        bare?.plans.map((p) => [p.state, p.covers]),
        [[state, false]],
      );
    }
  });

  it("does not cover with a route whose checkpoints name other machines", () => {
    const view = pmCoverage({
      ...facts,
      plans: [...PLANS, route("rt-9", ["direct", "elsewhere"])],
    });
    assert.deepEqual(view.counts, two_of_four);
    assert.deepEqual(
      view.machines.find((m) => m.asset.id === "bare")?.plans,
      [],
    );
  });

  it("says why a plan is off, so an import waiting to be switched on reads apart", () => {
    const view = pmCoverage({
      ...facts,
      plans: [
        plan("pm-9", ["bare"], {
          switched_off: true,
          switched_off_because: "import",
        }),
      ],
    });
    assert.equal(
      view.machines.find((m) => m.asset.id === "bare")?.plans[0]
        ?.switched_off_because,
      "import",
    );
  });

  it("reads plans on stored and out of service machines as paused, outside the count", () => {
    const view = pmCoverage({
      assets: [
        machine("shelf", { state: "in_storage" }),
        machine("down", { state: "out_of_service" }),
        machine("gone", { state: "retired" }),
      ],
      plans: [plan("pm-1", ["shelf"]), route("rt-1", ["down", "gone"])],
      exceptions: [],
    });
    assert.deepEqual(view.counts, {
      in_service: 0,
      covered: 0,
      excepted: 0,
      gaps: 0,
      in_storage: 1,
      out_of_service: 1,
    });
    for (const row of [...view.in_storage, ...view.out_of_service])
      assert.deepEqual(
        row.plans.map((p) => [p.state, p.covers]),
        [["paused", false]],
      );
    assert.deepEqual(view.machines, []);
    assert.doesNotMatch(JSON.stringify(view), /"gone"/);
  });

  it("counts an excepted machine that gains cover as covered, once, and keeps its exception on file", () => {
    const view = pmCoverage({
      ...facts,
      plans: [...PLANS, plan("pm-9", ["excepted"])],
    });
    assert.deepEqual(view.counts, {
      ...two_of_four,
      covered: 3,
      excepted: 0,
    });
    const row = view.machines.find((m) => m.asset.id === "excepted");
    assert.equal(row?.cover, "covered");
    assert.equal(row?.exception?.id, "exception-excepted");
  });

  it("lists critical machines first, then gaps, in an order the input can't change", () => {
    const assets = [
      machine("u2", { name: "Unscored 2" }),
      machine("u10", { name: "Unscored 10" }),
      machine("d", { criticality: scored(1) }),
      machine("a-covered", { name: "Aligner", criticality: scored(5) }),
      machine("a-gap", { name: "Zinc bath", criticality: scored(5) }),
      machine("a-excepted", { name: "Mixer", criticality: scored(5) }),
      machine("b", { criticality: scored(4) }),
      machine("twin-2", { name: "Twin", code: "T", criticality: scored(3) }),
      machine("twin-1", { name: "Twin", code: "T", criticality: scored(3) }),
    ];
    const order = (rows: PmCoverageAssetFacts[]) =>
      pmCoverage({
        assets: rows,
        plans: [plan("pm-1", ["a-covered"])],
        exceptions: [exception("a-excepted")],
      }).machines.map((m) => m.asset.id);
    const expected = [
      "a-gap",
      "a-excepted",
      "a-covered",
      "b",
      "twin-1",
      "twin-2",
      "d",
      "u2",
      "u10",
    ];
    assert.deepEqual(order(assets), expected);
    assert.deepEqual(order([...assets].reverse()), expected);
  });
});
