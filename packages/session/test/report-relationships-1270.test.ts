import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type AssetType,
  assetReportValues,
  type CombinedRecords,
  type CombinedReport,
  type CombinedReportField,
  type CombinedReportMeasure,
  combinedReportProblem,
  combineRecords,
  creditMethods,
  creditReport,
  extraReportField,
  type ReportAnswer,
  type ReportOrder,
  type ReportRow,
  reportChartChoices,
  reportFieldChoices,
  reportFields,
  reportGroupsOverlap,
  workOrderReportValues,
} from "../src/index.ts";

const pump: AssetType = {
  id: "type-pump",
  version: 1,
  name: "Pump",
  starter: true,
  drawing: null,
  archivedAt: null,
  updatedAt: "2026-12-01T00:00:00.000Z",
  siteCount: 2,
  totalCount: 2,
  fields: [
    {
      id: "field-power",
      name: "Power",
      kind: "number",
      required: false,
      unit: "kW",
      usedOn: 0,
      samples: [],
    },
    {
      id: "field-seal",
      name: "Seal",
      kind: "choice",
      required: false,
      options: [
        { id: "seal-lip", label: "Lip", removed: false },
        { id: "seal-face", label: "Face", removed: true },
      ],
      usedOn: 0,
      samples: [],
    },
  ],
  removedFields: [
    {
      id: "field-old",
      name: "Old rating",
      kind: "text",
      required: false,
      usedOn: 0,
      samples: [],
      removedAt: "2026-12-01T00:00:00.000Z",
      removedBy: "Ana Admin",
    },
  ],
  defaults: null,
  defaultPms: [],
  frequentCheck: false,
};
const filler: AssetType = {
  ...pump,
  id: "type-filler",
  name: "Filler",
  fields: [],
  removedFields: [],
};
const fields = reportFields([pump, filler]);

const asset = (
  id: string,
  type: AssetType = pump,
  values: Record<string, string | number | boolean> = {},
): ReportRow => ({
  id,
  code: id.toUpperCase(),
  name: `Asset ${id}`,
  values: assetReportValues({
    asset_type_id: type.id,
    state: "in_service",
    field_values: values,
  }),
});

const order = (
  id: string,
  assets: string[],
  over: Partial<ReportOrder> = {},
): ReportOrder => ({
  id,
  code: `WO-${id}`,
  name: `Work ${id}`,
  values: workOrderReportValues({
    status: "approved",
    priority: 3,
    work_type: "corrective",
  }),
  asset_id: assets.length === 1 ? (assets[0] ?? null) : null,
  asset_ids: assets,
  lead_id: null,
  assigned_ids: [],
  ...over,
});

const HOUR = 3_600_000;
const time = (work_order_id: string, hours: number | null) => ({
  work_order_id,
  person_id: "dana",
  started_at: "2026-12-01T08:00:00.000Z",
  ms: hours === null ? null : hours * HOUR,
});
const part = (
  id: string,
  work_order_id: string,
  asset_id: string | null,
  amount: string,
  quantity = 1,
  unit = "each",
) => ({ id, work_order_id, asset_id, amount, quantity, unit });

const records = (over: Partial<CombinedRecords> = {}): CombinedRecords => ({
  coverage: { complete: true },
  currency: "EUR",
  assets: [],
  orders: [],
  labour: [],
  parts: [],
  ...over,
});

const count = (record: "asset" | "work_order" | "labour" | "part") =>
  ({ kind: "count", record }) as const satisfies CombinedReportMeasure;
const everything: CombinedReportMeasure[] = [
  count("work_order"),
  count("labour"),
  { kind: "hours_worked" },
  count("part"),
  { kind: "parts_cost" },
  { kind: "parts_quantity" },
];

const report = (over: Partial<CombinedReport> = {}): CombinedReport => ({
  activity: "all",
  filters: [],
  group: null,
  measures: [count("asset"), count("work_order")],
  ...over,
});

function answered(
  data: CombinedRecords,
  settings: CombinedReport,
  known: readonly CombinedReportField[] = fields,
): Extract<ReportAnswer, { state: "available" }> {
  const answer = combineRecords(data, settings, known);
  assert.equal(answer.state, "available");
  return answer as Extract<ReportAnswer, { state: "available" }>;
}
const values = (figures: readonly { value: number | null }[]) =>
  figures.map((figure) => figure.value);
const byLabel = (answer: Extract<ReportAnswer, { state: "available" }>) =>
  Object.fromEntries(
    answer.groups.map((group) => [group.label, values(group.figures)]),
  );

describe("records joined to a work order", () => {
  const example = records({
    assets: [asset("p1")],
    orders: [order("1", ["p1"])],
    labour: [time("1", 1), time("1", 2), time("1", 0.5)],
    parts: [
      part("a", "1", "p1", "10.0040"),
      part("b", "1", "p1", "0.0040"),
      part("c", "1", "p1", "5.0000"),
      part("d", "1", "p1", "5.0000"),
      part("e", "1", "p1", "-5.0000", -1),
    ],
  });

  it("counts the order once and sums three labour and five parts entries once", () => {
    const { totals } = answered(example, report({ measures: everything }));
    assert.deepEqual(values(totals), [1, 3, 3.5, 5, 1501, 3]);
    assert.deepEqual(totals[4]?.unit, { kind: "money", currency: "EUR" });
    assert.deepEqual(totals[5]?.unit, { kind: "quantity", unit: "each" });
  });

  it("keeps the same sums when grouped by a field of the asset or the order", () => {
    for (const group of ["asset.type", "work_order.priority"]) {
      const { groups } = answered(
        example,
        report({ group, measures: everything }),
      );
      assert.equal(groups.length, 1, group);
      assert.deepEqual(
        values(groups[0]?.figures ?? []),
        [1, 3, 3.5, 5, 1501, 3],
        group,
      );
    }
  });

  it("won't add quantities in different units", () => {
    const mixed = records({
      ...example,
      parts: [
        part("a", "1", "p1", "1", 2, "each"),
        part("b", "1", "p1", "1", 3, "m"),
      ],
    });
    const { totals } = answered(
      mixed,
      report({ measures: [{ kind: "parts_quantity" }] }),
    );
    assert.deepEqual(totals, [
      { value: null, unit: { kind: "quantity", unit: null }, missing: 0 },
    ]);
  });

  it("tells unlogged and running time apart from zero hours", () => {
    const hours = report({ measures: [{ kind: "hours_worked" }] });
    const read = (data: Partial<CombinedRecords>) =>
      answered(records(data), hours).totals[0];
    const unit = { kind: "hours" };
    assert.deepEqual(read({}), { value: 0, unit, missing: 0 });
    assert.deepEqual(read({ orders: [order("1", [])] }), {
      value: null,
      unit,
      missing: 1,
    });
    assert.deepEqual(
      read({
        orders: [order("1", []), order("2", []), order("3", [])],
        labour: [time("1", 2), time("2", null)],
      }),
      { value: 2, unit, missing: 2 },
    );
  });
});

describe("a route that covers several assets", () => {
  const route = records({
    assets: [asset("p1"), asset("f1", filler), asset("f2", filler)],
    orders: [order("route", ["p1", "f1", "f2"]), order("own", ["p1"])],
    labour: [time("route", 2), time("own", 1)],
    parts: [
      part("a", "route", "f1", "4.0000"),
      part("b", "own", "p1", "6.0000"),
    ],
  });
  const measures: CombinedReportMeasure[] = [
    count("work_order"),
    { kind: "hours_worked" },
    { kind: "parts_cost" },
  ];

  it("counts in each group it touches, and once in the total", () => {
    const answer = answered(route, report({ group: "asset.type", measures }));
    assert.deepEqual(values(answer.totals), [2, 3, 1000]);
    assert.deepEqual(byLabel(answer), {
      Pump: [2, 1, 600],
      Filler: [1, 0, 400],
      "No asset": [0, 2, 0],
    });
  });

  it("shows No asset only for a measure with something there", () => {
    const grouped = (data: CombinedRecords, measure: CombinedReportMeasure) =>
      byLabel(
        answered(data, report({ group: "asset.type", measures: [measure] })),
      );
    assert.deepEqual(grouped(route, count("work_order")), {
      Pump: [2],
      Filler: [1],
    });
    assert.deepEqual(grouped(route, { kind: "parts_cost" }), {
      Pump: [600],
      Filler: [400],
    });
    const unlogged = records({ ...route, labour: [time("own", 1)] });
    assert.deepEqual(grouped(unlogged, count("labour")), {
      Pump: [1],
      Filler: [0],
    });
    const hours = answered(
      unlogged,
      report({ group: "asset.type", measures: [{ kind: "hours_worked" }] }),
    );
    assert.deepEqual(
      hours.groups.map(({ label, figures }) => [
        label,
        figures[0]?.value,
        figures[0]?.missing,
      ]),
      [
        ["Pump", 1, 0],
        ["Filler", 0, 0],
        ["No asset", null, 1],
      ],
    );
  });

  it("says which measures can add up to more than the total", () => {
    const type = fields.find((field) => field.id === "asset.type");
    assert.ok(type);
    assert.deepEqual(
      measures.map((measure) => reportGroupsOverlap(measure, type, fields)),
      [true, false, false],
    );
  });

  it("leaves the route's own labour out of one asset type, and says so", () => {
    const answer = answered(
      route,
      report({
        filters: [{ field: "asset.type", is: ["type-filler"] }],
        measures,
      }),
    );
    assert.deepEqual(values(answer.totals), [1, 0, 400]);
    assert.deepEqual(answer.left_out, { labour: 1, parts: 0 });
  });

  const creditsFor = (data: CombinedRecords, types: string[]) => {
    const answer = answered(
      data,
      report({
        filters: types.length > 0 ? [{ field: "asset.type", is: types }] : [],
        measures: [{ kind: "hours_worked" }],
      }),
    );
    return {
      worked: answer.totals[0]?.value,
      credits: Object.fromEntries(
        creditMethods.map((method) => {
          const credit = creditReport(answer, method);
          return [
            method,
            [credit.credited, credit.work_orders, credit.uncredited],
          ];
        }),
      ),
    };
  };
  const led = records({
    ...route,
    orders: route.orders.map((each) => ({
      ...each,
      lead_id: "marco",
      assigned_ids: ["marco"],
    })),
  });

  it("credits time on the work orders its hours cover, and leads on them all", () => {
    assert.deepEqual(creditsFor(led, []), {
      worked: 3,
      credits: {
        lead: [2, 2, []],
        assigned: [2, 2, []],
        logged: [2, 2, []],
        hours: [2, 2, []],
      },
    });
    assert.deepEqual(creditsFor(led, ["type-pump"]), {
      worked: 1,
      credits: {
        lead: [2, 2, []],
        assigned: [2, 2, []],
        logged: [1, 1, []],
        hours: [1, 1, []],
      },
    });
    assert.deepEqual(creditsFor(led, ["type-filler"]), {
      worked: 0,
      credits: {
        lead: [1, 1, []],
        assigned: [1, 1, []],
        logged: [0, 0, []],
        hours: [0, 0, []],
      },
    });
  });

  it("still holds an asset's own unlogged work apart beside a logged route", () => {
    const unlogged = records({ ...led, labour: [time("route", 2)] });
    const { credits } = creditsFor(unlogged, ["type-pump"]);
    assert.deepEqual(credits.logged, [0, 1, ["own"]]);
    assert.deepEqual(credits.hours, [0, 1, ["own"]]);
  });
});

describe("work order activity in the period", () => {
  const assets = Array.from({ length: 100 }, (_, i) =>
    asset(`a${i}`, i < 60 ? pump : filler),
  );
  const orders = Array.from({ length: 70 }, (_, i) => order(`${i}`, [`a${i}`]));
  const site = records({
    assets,
    orders: [...orders, order("again", ["a0"]), order("place", [])],
  });
  const assetsIn = (data: CombinedRecords, over: Partial<CombinedReport>) =>
    answered(data, report(over)).totals[0]?.value;

  it("splits 100 assets into 70 with work orders and 30 without", () => {
    assert.equal(assetsIn(site, {}), 100);
    assert.equal(assetsIn(site, { activity: "with_work_orders" }), 70);
    const without = answered(site, report({ activity: "without_work_orders" }));
    assert.deepEqual(values(without.totals), [30, 0]);
    assert.equal(without.assets.length, 30);
    assert.equal(without.assets[0]?.id, "a70");
  });

  it("judges activity on the work orders the filters keep", () => {
    const urgent = records({
      ...site,
      orders: site.orders.map((o, i) =>
        i < 10
          ? { ...o, values: { ...o.values, "work_order.priority": "1" } }
          : o,
      ),
    });
    const filters = [{ field: "work_order.priority", is: ["1"] }];
    assert.equal(
      assetsIn(urgent, { filters, activity: "with_work_orders" }),
      10,
    );
    assert.equal(
      assetsIn(urgent, { filters, activity: "without_work_orders" }),
      90,
    );
  });

  it("never lists assets without work orders when some may be unseen", () => {
    for (const coverage of [
      { complete: false, reason: "restricted" },
      {
        complete: false,
        reason: "before_history",
        recorded_from: "2026-12-04",
      },
    ] as const) {
      const partial = records({ ...site, coverage });
      assert.deepEqual(
        combineRecords(
          partial,
          report({ activity: "without_work_orders" }),
          fields,
        ),
        { state: "unavailable", coverage },
      );
      const known = answered(partial, report({ activity: "with_work_orders" }));
      assert.equal(known.totals[0]?.value, 70);
      assert.deepEqual(known.coverage, coverage);
    }
  });
});

describe("compatible fields", () => {
  const problemsFor = (use: Parameters<typeof reportFieldChoices>[1]) =>
    Object.fromEntries(
      reportFieldChoices(fields, use).map(({ field, problem }) => [
        field.id,
        problem,
      ]),
    );

  it("offers live asset type fields, never removed ones", () => {
    const power = fields.find((field) => field.id === "field-power");
    assert.equal(power?.label, "Pump · Power");
    assert.equal(
      fields.some((field) => field.id === "field-old"),
      false,
    );
  });

  it("says why a field doesn't fit a use", () => {
    const group = problemsFor("group");
    assert.equal(group["field-seal"], null);
    assert.equal(group["field-power"], "needs_ranges");
    const calculate = problemsFor("calculate");
    assert.equal(calculate["field-power"], null);
    assert.equal(calculate["field-seal"], "not_a_number");
    assert.equal(problemsFor("range")["asset.type"], "no_order");
  });

  it("refuses a report that uses a field the wrong way", () => {
    const problem = (over: Partial<CombinedReport>) =>
      combinedReportProblem(report(over), fields);
    assert.equal(problem({ group: "field-seal" }), null);
    assert.deepEqual(problem({ group: "field-old" }), {
      field: "field-old",
      problem: "unknown_field",
    });
    assert.deepEqual(
      problem({ measures: [{ kind: "sum", field: "field-seal" }] }),
      { field: "field-seal", problem: "not_a_number" },
    );
    assert.deepEqual(
      problem({ filters: [{ field: "asset.type", from: "a", to: null }] }),
      { field: "asset.type", problem: "no_order" },
    );
  });

  it("leads with bars once there is a group, and a headline without one", () => {
    assert.deepEqual(
      reportChartChoices(report({ group: "asset.type" })).map((c) => c.chart),
      ["bar", "table", "headline"],
    );
    assert.deepEqual(reportChartChoices(report()), [
      { chart: "headline", problem: null },
      { chart: "table", problem: null },
      { chart: "bar", problem: "needs_group" },
    ]);
  });

  it("adds an asset's number once however many work orders it has", () => {
    const data = records({
      assets: [
        asset("p1", pump, { "field-power": 10, "field-seal": "seal-lip" }),
        asset("p2", pump, { "field-power": 5, "field-seal": "seal-face" }),
        asset("p3"),
      ],
      orders: [order("1", ["p1"]), order("2", ["p1"]), order("3", ["p2"])],
    });
    const answer = answered(
      data,
      report({
        group: "field-seal",
        measures: [
          { kind: "sum", field: "field-power" },
          { kind: "average", field: "field-power" },
        ],
      }),
    );
    assert.deepEqual(values(answer.totals), [15, 7.5]);
    assert.equal(answer.totals[0]?.missing, 1);
    assert.deepEqual(byLabel(answer), {
      Lip: [10, 10],
      Face: [5, 5],
      "Not recorded": [null, null],
    });
  });

  it("keeps a range to recorded values, both ends included", () => {
    const data = records({
      assets: [
        asset("p1", pump, { "field-power": 10 }),
        asset("p2", pump, { "field-power": 5 }),
        asset("p3", pump, { "field-power": 9 }),
        asset("p4"),
      ],
    });
    const { assets } = answered(
      data,
      report({ filters: [{ field: "field-power", from: 9, to: 10 }] }),
    );
    assert.deepEqual(
      assets.map((row) => row.id),
      ["p1", "p3"],
    );
  });
});

describe("custom fields, by fixture until Launch 2 records them", () => {
  const custom = [
    ...fields,
    extraReportField("custom", "work_order", {
      id: "custom-shutdown",
      name: "Needs shutdown",
      kind: "boolean",
    }),
    extraReportField("custom", "work_order", {
      id: "custom-loss",
      name: "Lost output",
      kind: "number",
      unit: "cases",
    }),
  ];
  const withValues = (
    id: string,
    assets: string[],
    extra: Record<string, string | number | boolean>,
  ) => {
    const made = order(id, assets);
    return { ...made, values: { ...made.values, ...extra } };
  };
  const data = records({
    assets: [asset("p1"), asset("f1", filler)],
    orders: [
      withValues("1", ["p1", "f1"], {
        "custom-shutdown": true,
        "custom-loss": 40,
      }),
      withValues("2", ["p1"], { "custom-shutdown": false, "custom-loss": 2 }),
      order("3", ["p1"]),
    ],
  });

  it("filters, groups and calculates like any other field", () => {
    const settings = report({
      group: "custom-shutdown",
      measures: [count("work_order"), { kind: "sum", field: "custom-loss" }],
    });
    assert.equal(combinedReportProblem(settings, custom), null);
    assert.deepEqual(byLabel(answered(data, settings, custom)), {
      Yes: [1, 40],
      No: [1, 2],
      "Not recorded": [1, null],
    });
  });

  it("counts a work order's number once in the total across asset types", () => {
    const answer = answered(
      data,
      report({
        group: "asset.type",
        measures: [{ kind: "sum", field: "custom-loss" }],
      }),
      custom,
    );
    assert.deepEqual(values(answer.totals), [42]);
    assert.deepEqual(byLabel(answer), { Pump: [42], Filler: [40] });
    assert.deepEqual(
      answer.groups.map((group) => [group.label, group.figures[0]?.missing]),
      [
        ["Pump", 1],
        ["Filler", 0],
      ],
    );
  });

  it("isn't offered from Hum's own records at Launch 1", () => {
    assert.equal(
      fields.some((field) => field.source === "custom"),
      false,
    );
    assert.deepEqual(
      combinedReportProblem(report({ group: "custom-shutdown" }), fields),
      { field: "custom-shutdown", problem: "unknown_field" },
    );
  });
});
