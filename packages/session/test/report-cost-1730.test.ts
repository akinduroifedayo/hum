import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isReportCostChart, newReportChart } from "../src/report-builder.ts";
import {
  compareMaintenanceCost,
  type MaintenanceCost,
  type MaintenanceCostPosting,
  type MaintenanceCostView,
  maintenanceCostEvidence,
  maintenanceCostPostingId,
  maintenanceCostWorkTypeLabel,
  parseMaintenanceCost,
  projectMaintenanceCost,
  withoutLabourCost,
  withoutMissingRates,
} from "../src/report-cost.ts";
import { sharedReportResults } from "../src/report-schedule.ts";

const PUMP = { id: "pump", code: "AST-1", name: "Example Pump" };
const MOTOR = { id: "motor", code: "AST-2", name: "Example Motor" };
const REPAIR = { id: "repair", code: "WO-1", work_type: "corrective" } as const;
const SERVICE = {
  id: "service",
  code: "WO-2",
  work_type: "preventive",
} as const;

const posting = (
  id: string,
  amount: string,
  over: Partial<MaintenanceCostPosting> = {},
): MaintenanceCostPosting => ({
  id,
  source: "stock",
  kind: "parts",
  at: "2026-02-03T09:00:00.000Z",
  amount,
  no_cost: false,
  name: "Example Seal",
  work_order: REPAIR,
  assets: [PUMP],
  locations: [],
  cost_centre: null,
  ...over,
});
const time = (
  id: string,
  amount: string,
  over: Partial<MaintenanceCostPosting> = {},
) =>
  posting(id, amount, {
    source: "time",
    kind: "labour",
    name: "Example Technician",
    ...over,
  });
const direct = { work_order: null } as const;

const cost = (
  postings: MaintenanceCostPosting[],
  over: Partial<MaintenanceCost> = {},
): MaintenanceCost => ({
  site_id: "site",
  as_of: "2026-02-20T08:00:00.000Z",
  definition: "How cost is counted",
  currency: "USD",
  time_zone: "America/Chicago",
  range: { from: "2026-02-01", to: "2026-02-15", today: "2026-02-20" },
  excludes_labour: false,
  states_missing_rates: true,
  postings,
  ...over,
});
const view = (
  group: MaintenanceCostView["group"],
  over: Partial<MaintenanceCostView> = {},
): MaintenanceCostView => ({
  measure: "cost_total",
  group,
  filters: { asset: null, location: null },
  sort: { field: "date", direction: "desc" },
  ...over,
});
const shown = (
  of: MaintenanceCost,
  group: MaintenanceCostView["group"] = "work_type",
) => projectMaintenanceCost(of, view(group), null);
const values = (
  of: MaintenanceCost,
  group: MaintenanceCostView["group"] = "work_type",
) => shown(of, group).groups.map(({ key, value }) => [key, value]);
const readBack = (of: unknown) =>
  parseMaintenanceCost(JSON.parse(JSON.stringify(of)));

describe("grouping spend by work type", () => {
  const spend = cost([
    time("repair-time", "3000.00"),
    posting("repair-parts", "1000.0000"),
    time("pm-time", "1000.00", { work_order: SERVICE }),
    posting("bench", "500.0000", direct),
    posting("return", "-100.0000"),
  ]);

  it("keeps direct charges apart from every job type and meets the same total", () => {
    const { total, groups, rounding } = shown(spend);
    assert.equal(total.value, 5400);
    assert.deepEqual(
      groups.map(({ key, label, value, records }) => [
        key,
        label,
        value,
        records,
      ]),
      [
        ["corrective", "Corrective", 3900, 3],
        ["preventive", "Preventive", 1000, 1],
        ["direct", "Direct charges", 500, 1],
      ],
    );
    assert.equal(rounding, 0);
    assert.deepEqual(values(spend, "asset"), [["pump", 5400]]);
  });

  it("opens every posting behind exactly one group", () => {
    for (const group of ["asset", "work_type"] as const) {
      const opened = shown(spend, group).groups.flatMap(({ key }) =>
        maintenanceCostEvidence(spend, view(group), { key }),
      );
      assert.deepEqual(
        opened.map(maintenanceCostPostingId).sort(),
        spend.postings.map(maintenanceCostPostingId).sort(),
      );
    }
    assert.deepEqual(
      maintenanceCostEvidence(spend, view("work_type"), { key: "direct" }).map(
        ({ id }) => id,
      ),
      ["bench"],
    );
  });

  it("names only its own keys", () => {
    assert.equal(maintenanceCostWorkTypeLabel("safety"), "Safety");
    assert.equal(maintenanceCostWorkTypeLabel("direct"), "Direct charges");
    assert.equal(maintenanceCostWorkTypeLabel("toString"), null);
    assert.equal(maintenanceCostWorkTypeLabel(null), null);
  });

  it("keeps to the group fields that kept and cut results already have", () => {
    for (const group of shown(spend).groups)
      assert.deepEqual(Object.keys(group).sort(), [
        "counted",
        "key",
        "label",
        "records",
        "value",
      ]);
  });

  it("says what rounding leaves between the groups and the total", () => {
    const thirds = cost([
      posting("a", "0.0050"),
      posting("b", "0.0050", { work_order: SERVICE, assets: [MOTOR] }),
      posting("c", "0.0050", { ...direct, assets: [] }),
    ]);
    for (const group of ["asset", "work_type"] as const) {
      const { total, groups, rounding } = shown(thirds, group);
      assert.deepEqual(
        groups.map(({ value }) => value),
        [0.01, 0.01, 0.01],
      );
      assert.equal(total.value, 0.02);
      assert.equal(rounding, -0.01);
    }
  });
});

describe("reading an answer kept before work types", () => {
  const { work_type: _, ...old } = REPAIR;
  const kept = cost([
    posting("job", "40.0000", { work_order: old }),
    posting("bench", "5.0000", direct),
  ]);
  const { states_missing_rates: __, ...before } = kept;

  it("still reads, and never calls an unknown job a direct charge", () => {
    const read = readBack(before);
    assert.deepEqual(read, before);
    assert.deepEqual(
      shown(read).groups.map(({ key, label, value }) => [key, label, value]),
      [
        ["direct", "Direct charges", 5],
        ["unknown", "Work type not recorded", 40],
      ],
    );
    assert.equal(shown(read).total.value, 45);
    assert.equal(shown(read).completeness, "not_stated");
  });

  it("refuses a work type, currency or claim that can't be", () => {
    const [first] = kept.postings;
    assert.ok(first);
    for (const over of [
      { postings: [{ ...first, work_order: { ...old, work_type: "direct" } }] },
      { postings: [{ ...first, work_order: { ...old, work_type: null } }] },
      { postings: [{ ...first, currency: "euro" }] },
      { states_missing_rates: false },
      { states_missing_rates: true, excludes_labour: true },
    ])
      assert.throws(() => parseMaintenanceCost({ ...kept, ...over }));
  });
});

describe("saying how complete a figure is", () => {
  const gappy = cost([
    time("rated", "50.00"),
    time("unrated", "0.00", { no_cost: true, work_order: SERVICE }),
  ]);

  it("calls it a subtotal, with a count, for a reader who may know", () => {
    const { completeness, unpriced, gaps, group_coverage } = shown(gappy);
    assert.deepEqual([completeness, unpriced], ["subtotal", 1]);
    assert.deepEqual(gaps, [{ kind: "no_cost", count: 1 }]);
    assert.deepEqual(
      group_coverage.map((group) => [
        group.key,
        group.completeness,
        group.unpriced,
      ]),
      [
        ["corrective", "complete", 0],
        ["preventive", "subtotal", 1],
      ],
    );
  });

  it("tells anyone else nothing, whether or not there is a gap", () => {
    const whole = cost([
      time("rated", "50.00"),
      time("unrated", "0.00", { work_order: SERVICE }),
    ]);
    const hidden = withoutMissingRates(gappy);
    assert.deepEqual(hidden, withoutMissingRates(whole));
    const { completeness, unpriced, gaps, group_coverage } = shown(hidden);
    assert.deepEqual([completeness, unpriced, gaps], ["not_stated", 0, []]);
    assert.equal(group_coverage.length, 2);
    for (const group of group_coverage) {
      assert.equal(group.completeness, "not_stated");
      assert.equal(group.unpriced, 0);
    }
    assert.equal(shown(withoutLabourCost(whole)).completeness, "not_stated");
  });

  it("drops the claim from an answer shared with someone who may not know", () => {
    const chart = newReportChart("chart", "cost_total");
    assert.ok(isReportCostChart(chart));
    const result = (of: MaintenanceCost) => [
      { source: "maintenance_cost" as const, chart, cost: of },
    ];
    for (const [mine, theirs, states] of [
      [gappy, gappy, true],
      [withoutMissingRates(gappy), gappy, undefined],
      [gappy, withoutMissingRates(gappy), undefined],
    ] as const) {
      const [shared] = sharedReportResults(result(mine), result(theirs));
      assert.ok(shared?.source === "maintenance_cost");
      assert.equal(shared.cost.states_missing_rates, states);
      assert.equal(shared.cost.postings.length, 2);
    }
  });

  it("still shows a missing part price to everyone", () => {
    const parts = cost([posting("free", "0.0000", { no_cost: true })]);
    for (const seen of [withoutMissingRates(parts), withoutLabourCost(parts)])
      assert.deepEqual(
        [shown(seen).completeness, shown(seen).unpriced],
        ["subtotal", 1],
      );
    const priced = withoutLabourCost(cost([posting("seal", "4.0000")]));
    assert.equal(
      projectMaintenanceCost(
        priced,
        view("work_type", { measure: "cost_parts" }),
        null,
      ).completeness,
      "complete",
    );
  });
});

describe("money in more than one currency", () => {
  const mixed = cost([
    posting("new", "10.0000"),
    posting("old", "7.0000", { currency: "EUR" }),
    posting("yen", "10.4950", { currency: "JPY", ...direct }),
  ]);

  it("totals each currency by itself and drops none", () => {
    const { total, groups, group_coverage, other_currencies, completeness } =
      shown(mixed);
    assert.deepEqual(total, { value: 10, records: 3, counted: 1 });
    assert.deepEqual(other_currencies, [
      { currency: "EUR", value: 7, records: 1 },
      { currency: "JPY", value: 10, records: 1 },
    ]);
    assert.equal(completeness, "subtotal");
    assert.deepEqual(
      group_coverage.map(({ key, other_currencies: other }, i) => [
        key,
        groups[i]?.value,
        other.map(({ currency, value }) => [currency, value]),
      ]),
      [
        ["corrective", 10, [["EUR", 7]]],
        // Nothing here is in dollars, which isn't the same as $0.
        ["direct", null, [["JPY", 10]]],
      ],
    );
    assert.deepEqual(readBack(mixed), mixed);
  });

  it("judges no target against part of the money", () => {
    assert.equal(projectMaintenanceCost(mixed, view(null), "50").target, null);
  });
});

describe("explaining a change in spend", () => {
  const before = cost(
    [time("t0", "100.00"), posting("p0", "30.0000", direct)],
    { range: { from: "2026-01-17", to: "2026-01-31", today: "2026-02-20" } },
  );
  const now = cost([
    time("t1", "400.00"),
    posting("p1", "50.0000", { work_order: SERVICE }),
  ]);
  const changes = (a: MaintenanceCost, b: MaintenanceCost) => {
    const { change, groups } = compareMaintenanceCost(a, b, view("work_type"));
    return {
      change,
      groups: groups.map(({ key, current, previous, change }) => [
        key,
        current,
        previous,
        change,
      ]),
    };
  };

  it("lists what moved most first, and adds up to the change", () => {
    assert.deepEqual(changes(now, before), {
      change: 320,
      groups: [
        ["corrective", 400, 100, 300],
        ["preventive", 50, 0, 50],
        ["direct", 0, 30, -30],
      ],
    });
  });

  it("leaves labour out of both sides when either side does", () => {
    const expected = {
      change: 20,
      groups: [
        ["preventive", 50, 0, 50],
        ["direct", 0, 30, -30],
      ],
    };
    assert.deepEqual(changes(withoutLabourCost(now), before), expected);
    assert.deepEqual(changes(now, withoutLabourCost(before)), expected);
    const { current } = compareMaintenanceCost(
      now,
      { ...withoutLabourCost(before), definition: "Excluding labour" },
      view("work_type"),
    );
    assert.equal(current.calculation, "Excluding labour");
  });

  it("never reveals a missing rate that only one side may state", () => {
    const unrated = cost([time("t1", "0.00", { no_cost: true })]);
    const compared = compareMaintenanceCost(
      unrated,
      withoutMissingRates(before),
      view("work_type"),
    );
    assert.equal(compared.current.completeness, "not_stated");
    assert.equal(compared.current.unpriced, 0);
  });

  it("gives no change between two currencies", () => {
    const euros = { ...before, currency: "EUR" };
    const { change, groups } = changes(now, euros);
    assert.equal(change, null);
    assert.ok(groups.every((group) => group[3] === null));
  });
});
