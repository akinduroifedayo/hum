import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type MaintenanceCost,
  type MaintenanceCostChart,
  type MaintenanceCostPosting,
  maintenanceCostEvidence,
  parseMaintenanceCost,
  projectMaintenanceCost,
  withoutLabourCost,
  withoutMissingRates,
} from "../src/report-cost.ts";

const HALL = { id: "hall", code: "LOC-1", name: "Hall" };
const LINE = { id: "line", code: "LOC-2", name: "Line 3" };
const FILLER = { id: "filler", code: "AST-1", name: "Filler" };
const PUMP = { id: "pump", code: "AST-2", name: "Pump" };
const JOB = { id: "job", code: "WO-1" };
const ROUTE = { id: "route", code: "WO-2" };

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
  name: "Sample seal",
  work_order: JOB,
  assets: [FILLER],
  locations: [HALL, LINE],
  cost_centre: null,
  ...over,
});

const postings: MaintenanceCostPosting[] = [
  posting("time-job", "50.00", {
    source: "time",
    kind: "labour",
    name: "Sample Technician",
    at: "2026-01-31T22:30:00.000Z",
  }),
  posting("time-route", "100.00", {
    source: "time",
    kind: "labour",
    name: "Sample Technician",
    work_order: ROUTE,
    assets: [],
    locations: [HALL],
  }),
  posting("issue", "16.0000", { at: "2026-01-31T23:30:00.000Z" }),
  posting("return", "-8.0000"),
  posting("checkpoint", "12.0040", {
    work_order: ROUTE,
    assets: [FILLER, PUMP],
  }),
  posting("direct", "20.0040", { work_order: null, assets: [FILLER, PUMP] }),
  posting("centre", "7.5000", {
    work_order: null,
    assets: [],
    locations: [],
    cost_centre: "Training",
  }),
  posting("service", "5.00", { source: "purchase", kind: "services" }),
  posting("hire", "3.50", {
    source: "other_cost",
    kind: "other",
    at: "2026-01-20T09:00:00.000Z",
  }),
];

const cost = (over: Partial<MaintenanceCost> = {}): MaintenanceCost => ({
  site_id: "site",
  as_of: "2026-02-20T08:00:00.000Z",
  definition: "How cost is counted",
  currency: "EUR",
  time_zone: "Europe/Berlin",
  range: { from: "2026-01-16", to: "2026-02-15", today: "2026-02-20" },
  excludes_labour: false,
  postings,
  ...over,
});

const chart = (
  over: Partial<MaintenanceCostChart> = {},
): MaintenanceCostChart => ({
  measure: "cost_total",
  group: null,
  filters: { asset: null, location: null },
  sort: { field: "date", direction: "desc" },
  ...over,
});

const total = (over: Partial<MaintenanceCostChart>, of = cost()) =>
  projectMaintenanceCost(of, chart(over), null).total.value;
const groups = (group: MaintenanceCostChart["group"], of = cost()) =>
  projectMaintenanceCost(of, chart({ group }), null).groups.map(
    ({ key, value }) => [key, value],
  );

describe("reconciling maintenance cost", () => {
  it("counts every posting once and rounds the exact sum once", () => {
    assert.equal(total({}), 206.01);
    assert.equal(total({ measure: "cost_labour" }), 150);
    assert.equal(total({ measure: "cost_parts" }), 47.51);
    assert.equal(total({ measure: "cost_services" }), 5);
    assert.equal(total({ measure: "cost_other" }), 3.5);
    assert.deepEqual(groups("kind"), [
      ["labour", 150],
      ["parts", 47.51],
      ["services", 5],
      ["other", 3.5],
    ]);
  });

  it("rolls children up and leaves route labour at the route's location", () => {
    assert.equal(
      total({ filters: { asset: "filler", location: null } }),
      98.51,
    );
    assert.equal(total({ filters: { asset: "pump", location: null } }), 32.01);
    assert.equal(total({ filters: { asset: null, location: "line" } }), 98.51);
    assert.equal(total({ filters: { asset: null, location: "hall" } }), 198.51);
    assert.deepEqual(groups("asset"), [
      ["filler", 66.5],
      ["pump", 32.01],
      [null, 107.5],
    ]);
    assert.deepEqual(groups("cost_centre"), [
      ["Training", 7.5],
      [null, 198.51],
    ]);
  });

  it("splits months on the site's calendar", () => {
    assert.deepEqual(groups("month"), [
      ["2026-01", 53.5],
      ["2026-02", 152.51],
    ]);
  });

  it("opens exactly the postings behind a figure, in the chart's order", () => {
    const byAsset = chart({
      group: "asset",
      sort: { field: "amount", direction: "asc" },
    });
    assert.deepEqual(
      maintenanceCostEvidence(cost(), byAsset, { key: "pump" }).map(
        ({ id }) => id,
      ),
      ["checkpoint", "direct"],
    );
    assert.deepEqual(
      maintenanceCostEvidence(cost(), byAsset, { key: null }).map(
        ({ id }) => id,
      ),
      ["centre", "time-route"],
    );
    assert.equal(maintenanceCostEvidence(cost(), byAsset).length, 9);
  });

  it("tells a true zero from charges with no price", () => {
    const empty = projectMaintenanceCost(cost({ postings: [] }), chart(), null);
    assert.deepEqual(empty.total, { value: 0, records: 0, counted: 0 });
    assert.deepEqual(empty.gaps, []);

    const unpriced = projectMaintenanceCost(
      cost({ postings: [posting("free", "0.0000", { no_cost: true })] }),
      chart(),
      null,
    );
    assert.deepEqual(unpriced.total, { value: 0, records: 1, counted: 0 });
    assert.deepEqual(unpriced.gaps, [{ kind: "no_cost", count: 1 }]);
  });

  it("rounds once to the currency's own smallest unit", () => {
    const yen = cost({
      currency: "JPY",
      postings: [posting("bolt", "10.4950")],
    });
    assert.equal(total({}, yen), 10);
    assert.equal(projectMaintenanceCost(yen, chart(), null).currency, "JPY");
  });
});

describe("hiding labour", () => {
  const hidden = withoutLabourCost(cost());

  it("leaves no labour in any figure, group, count, gap or record", () => {
    for (const group of [
      "kind",
      "asset",
      "location",
      "cost_centre",
      "month",
    ] as const) {
      const shown = projectMaintenanceCost(hidden, chart({ group }), "50000");
      const same = projectMaintenanceCost(
        cost({
          excludes_labour: true,
          postings: postings.filter(({ kind }) => kind !== "labour"),
        }),
        chart({ group }),
        null,
      );
      assert.deepEqual(shown, same);
      assert.equal(shown.total.value, 56.01);
      assert.equal(shown.total.records, 7);
      assert.equal(shown.excludes_labour, true);
      assert.equal(shown.target, null);
    }
    assert.doesNotMatch(JSON.stringify(hidden), /"labour"|time-|Technician/);
  });

  it("shows labour's own measure as withheld, never as zero", () => {
    const labour = projectMaintenanceCost(
      hidden,
      chart({ measure: "cost_labour", group: "asset" }),
      null,
    );
    assert.deepEqual(labour.total, {
      value: null,
      records: null,
      counted: null,
    });
    assert.deepEqual(labour.groups, []);
    assert.equal(labour.excludes_labour, true);
    const parts = projectMaintenanceCost(
      hidden,
      chart({ measure: "cost_parts" }),
      null,
    );
    assert.equal(parts.excludes_labour, false);
  });

  it("drops labour rows an answer marked as excluding labour still holds", () => {
    const leaking = cost({ excludes_labour: true });
    assert.equal(total({}, leaking), 56.01);
    assert.equal(maintenanceCostEvidence(leaking, chart()).length, 7);
    assert.throws(() => parseMaintenanceCost(leaking), /labour/);
  });
});

describe("hiding which time had no rate", () => {
  const answer = (noRate: boolean) =>
    cost({
      postings: [
        posting("time", "0.00", {
          source: "time",
          kind: "labour",
          no_cost: noRate,
        }),
        posting("free", "0.0000", { no_cost: true }),
      ],
    });

  it("reads the same as a zero rate, and still flags unpriced parts", () => {
    const hidden = withoutMissingRates(answer(true));
    assert.deepEqual(hidden, answer(false));
    const shown = projectMaintenanceCost(
      hidden,
      chart({ group: "kind" }),
      null,
    );
    assert.deepEqual(shown.total, { value: 0, records: 2, counted: 1 });
    assert.deepEqual(
      shown.groups.map(({ key, counted }) => [key, counted]),
      [
        ["labour", 1],
        ["parts", 0],
      ],
    );
    assert.deepEqual(shown.gaps, [{ kind: "no_cost", count: 1 }]);
  });
});

describe("judging the site's cost target", () => {
  const target = (
    monthly: string | null,
    of = cost(),
    over: Partial<MaintenanceCostChart> = {},
  ) => projectMaintenanceCost(of, chart(over), monthly).target;
  const april = (amount: string) =>
    cost({
      range: { from: "2026-04-01", to: "2026-04-15", today: "2026-04-15" },
      postings: [posting("april", amount, { at: "2026-04-10T09:00:00.000Z" })],
    });

  it("adds each month's covered fraction and rounds once", () => {
    assert.deepEqual(target("50000"), {
      state: "on_target",
      monthly: 50000,
      scaled: 52592.17,
    });
    assert.deepEqual(target("50000", cost({ currency: "JPY" })), {
      state: "on_target",
      monthly: 50000,
      scaled: 52592,
    });
    assert.deepEqual(target("100"), {
      state: "off_target",
      monthly: 100,
      scaled: 105.18,
    });
    const quarter = cost({
      range: { from: "2026-01-01", to: "2026-03-31", today: "2026-04-15" },
    });
    assert.deepEqual(target("50000", quarter), {
      state: "on_target",
      monthly: 50000,
      scaled: 150000,
    });
  });

  it("compares the figures as they show", () => {
    assert.equal(target("50", april("25.0049"))?.state, "on_target");
    assert.equal(target("50", april("25.0050"))?.state, "off_target");
  });

  it("judges only the whole site's inclusive total", () => {
    assert.deepEqual(target(null), { state: "no_target_set" });
    assert.deepEqual(
      target("50", cost(), { filters: { asset: "pump", location: null } }),
      { state: "whole_site_only" },
    );
    assert.equal(target("50", cost(), { measure: "cost_parts" }), null);
    assert.equal(
      target("50", withoutLabourCost(cost()), {
        filters: { asset: "pump", location: null },
      }),
      null,
    );
  });

  it("says when the range isn't over yet", () => {
    assert.equal(
      projectMaintenanceCost(april("1"), chart(), null).so_far,
      true,
    );
    assert.equal(projectMaintenanceCost(cost(), chart(), null).so_far, false);
  });
});

describe("reading a cost answer", () => {
  it("keeps a valid one whole through JSON", () => {
    assert.deepEqual(
      parseMaintenanceCost(JSON.parse(JSON.stringify(cost()))),
      cost(),
    );
  });

  it("refuses one that could count or reveal the wrong thing", () => {
    const [first] = postings;
    assert.ok(first);
    for (const over of [
      { postings: [first, first] },
      { postings: [{ ...first, kind: "other" }] },
      { postings: [{ ...first, amount: "1e3" }] },
      { postings: [{ ...first, amount: 50 }] },
      { postings: [{ ...first, at: "yesterday" }] },
      { currency: "euro" },
      { excludes_labour: "false" },
      { range: { from: "2026-02-15", to: "2026-01-16", today: "2026-02-20" } },
    ])
      assert.throws(() => parseMaintenanceCost({ ...cost(), ...over }));
  });
});
