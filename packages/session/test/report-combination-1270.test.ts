import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type CombinedReportField,
  combinedReportProblem,
  compareReportContent,
  duplicateReport,
  newReportChart,
  parseCombinedReportFields,
  parseReportCombinationAnswer,
  parseReportDefinition,
  parseReportTemplateDefinition,
  parseReportVersion,
  type ReportCombination,
  type ReportDefinition,
  type ReportOrder,
  ReportProblem,
  replaceReportChart,
  reportCombinationAnswer,
  reportCombinationPeriod,
  reportFields,
  reportTemplateOf,
  resolvedReportDefinition,
} from "../src/index.ts";

const id = (n: number) =>
  `20000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const chart = newReportChart(id(1), "backlog_count");
const power: CombinedReportField = {
  id: id(50),
  record: "asset",
  source: "asset_type",
  kind: "number",
  label: "Sample press · Power",
  unit: "kW",
};
const fields = [...reportFields([]), power];

const combination = (
  over: Partial<ReportCombination> = {},
): ReportCombination => ({
  id: id(2),
  title: "Sample repairs",
  chart: "bar",
  dates: { kind: "days", days: 30 },
  report: {
    activity: "with_work_orders",
    filters: [{ field: "work_order.priority", is: ["1", "2"] }],
    group: "work_order.status",
    measures: [{ kind: "count", record: "asset" }, { kind: "hours_worked" }],
  },
  credit: "hours",
  ...over,
});
const local = combination({
  id: id(3),
  chart: "headline",
  report: {
    activity: "all",
    filters: [{ field: power.id, from: 5, to: null }],
    group: null,
    measures: [{ kind: "average", field: power.id }],
  },
});
const definition = (
  ...combined: readonly ReportCombination[]
): ReportDefinition => ({ charts: [chart], combined });
const refuses = (combined: unknown) =>
  assert.throws(
    () => parseReportDefinition({ charts: [chart], combined }),
    (err) => err instanceof ReportProblem && err.field === "combined",
  );

const ids = () => {
  let next = 900;
  return () => id(next++);
};

describe("combined records in a report's definition", () => {
  it("keeps every choice through saving and reading back", () => {
    const saved = definition(combination(), local);
    const read = parseReportDefinition(JSON.parse(JSON.stringify(saved)));
    assert.deepEqual(read, saved);
    assert.deepEqual(resolvedReportDefinition(read), saved);
  });

  it("reads a report without any as it always did", () => {
    const read = parseReportDefinition({ charts: [chart] });
    assert.equal("combined" in read, false);
  });

  it("refuses settings it can't keep whole", () => {
    const { report } = combination();
    refuses([]);
    refuses([combination(), combination()]);
    refuses([combination({ report: { ...report, measures: [] } })]);
    refuses([combination({ report: { ...report, group: null } })]);
    refuses([
      combination({
        report: { ...report, filters: [{ field: "asset.state", is: [] }] },
      }),
    ]);
    refuses([
      combination({
        report: { ...report, filters: [{ field: power.id, from: 9, to: 2 }] },
      }),
    ]);
    refuses([
      combination({
        dates: { kind: "fixed", from: "2026-12-10", to: "2026-12-01" },
      }),
    ]);
    refuses([
      combination({
        dates: { kind: "fixed", from: "2024-01-01", to: "2026-12-01" },
      }),
    ]);
    refuses([{ ...combination(), extra: true }]);
  });

  it("gives a duplicate its own ids and the same settings", () => {
    const { combined } = duplicateReport(definition(combination()), ids());
    assert.equal(combined?.length, 1);
    assert.notEqual(combined?.[0]?.id, id(2));
    assert.deepEqual({ ...combined?.[0], id: id(2) }, combination());
  });

  it("puts only what means the same at any site in a template", () => {
    const template = reportTemplateOf(definition(combination(), local), ids());
    assert.equal(template.combined?.length, 1);
    assert.equal(template.combined?.[0]?.title, null);
    assert.deepEqual(template.combined?.[0]?.report, combination().report);
    assert.deepEqual(parseReportTemplateDefinition(template), template);
    const none = reportTemplateOf(definition(local), ids());
    assert.equal("combined" in none, false);
    assert.throws(
      () =>
        parseReportTemplateDefinition({
          ...definition({ ...local, title: null }),
          choose: [],
        }),
      ReportProblem,
    );
  });

  it("stays when a chart is replaced, and its changes show in the versions", () => {
    const before = definition(combination());
    assert.deepEqual(replaceReportChart(before, chart).combined, [
      combination(),
    ]);
    const changes = compareReportContent(
      { name: "Sample", definition: before },
      {
        name: "Sample",
        definition: definition(combination({ credit: "lead" })),
      },
    );
    assert.deepEqual(changes, {
      renamed_from: null,
      rearranged: false,
      charts: [],
      combined_changed: true,
    });
    const version = {
      revision: 2,
      name: "Sample",
      at: "2026-12-20T10:00:00.000Z",
      by: null,
      changes,
      definition: before,
    };
    assert.deepEqual(parseReportVersion(version), version);
  });
});

describe("the dates combined records cover", () => {
  it("ends moving dates today and leaves fixed ones alone", () => {
    assert.deepEqual(
      reportCombinationPeriod({ kind: "days", days: 7 }, "2026-12-22"),
      { from: "2026-12-16", to: "2026-12-22" },
    );
    const fixed = { from: "2026-11-01", to: "2026-11-30" };
    assert.deepEqual(
      reportCombinationPeriod({ kind: "fixed", ...fixed }, "2026-12-22"),
      fixed,
    );
  });
});

describe("the answer a reader gets", () => {
  const orders = Array.from(
    { length: 130 },
    (_, n): ReportOrder => ({
      id: id(1000 + n),
      code: `WO-${n}`,
      name: `Sample work ${n}`,
      values: { "work_order.status": "approved" },
      asset_id: null,
      asset_ids: [],
      lead_id: id(60),
      assigned_ids: [id(60)],
    }),
  );
  const count = { value: 130, unit: { kind: "count" as const }, missing: 0 };
  const { report } = combination();
  const asked = {
    ...report,
    measures: [
      { kind: "count" as const, record: "asset" as const },
      { kind: "count" as const, record: "work_order" as const },
    ],
  };
  const answer = reportCombinationAnswer(asked, fields, {
    as_of: "2026-12-22T10:00:00.000Z",
    period: { from: "2026-12-16", to: "2026-12-22" },
    report: {
      state: "available",
      coverage: { complete: true },
      totals: [{ ...count, value: 0 }, count],
      groups: [
        {
          key: { state: "value", value: "approved" },
          label: "Approved",
          figures: [{ ...count, value: 0 }, count],
          assets: [],
          work_orders: orders,
        },
      ],
      assets: [],
      work_orders: orders,
      time: { work_orders: orders, labour: [] },
      left_out: { labour: 0, parts: 0 },
    },
    credit: {
      method: "lead",
      work_orders: 130,
      credited: 129,
      uncredited: [id(1129)],
      running: [],
      overlaps: false,
      people: [
        {
          person_id: id(60),
          credit: 129,
          work_orders: orders.slice(0, 129).map((order) => order.id),
        },
      ],
    },
    people: [{ id: id(60), name: "Sample Dana" }],
  });

  it("lists the first records but keeps every count whole", () => {
    assert.ok(answer.figures.state === "available");
    assert.equal(answer.figures.totals[1]?.value, 130);
    assert.equal(answer.figures.work_orders.count, 130);
    assert.equal(answer.figures.work_orders.rows.length, 100);
    assert.equal(answer.figures.groups[0]?.work_orders.count, 130);
    assert.equal(answer.credit?.people[0]?.credit, 129);
    assert.equal(answer.credit?.people[0]?.name, "Sample Dana");
    assert.deepEqual(
      answer.credit?.uncredited.rows.map(({ code }) => code),
      ["WO-129"],
    );
  });

  it("says which measures' groups overlap, and names what it used", () => {
    assert.ok(answer.figures.state === "available");
    assert.deepEqual(answer.figures.overlaps, [true, false]);
    assert.deepEqual(answer.words, {
      measures: ["Assets", "Work orders"],
      group: "Status",
      filters: answer.words.filters,
    });
    assert.match(answer.words.filters[0] ?? "", /^Priority: .+, .+$/);
  });

  it("reads back the same, and refuses figures that don't match", () => {
    const wire = JSON.parse(JSON.stringify(answer));
    assert.deepEqual(parseReportCombinationAnswer(wire), answer);
    wire.figures.totals.pop();
    assert.throws(() => parseReportCombinationAnswer(wire));
  });

  it("reads the fields a site offers", () => {
    const read = parseCombinedReportFields(
      JSON.parse(JSON.stringify({ fields })),
    );
    assert.deepEqual(read, fields);
    assert.equal(combinedReportProblem(local.report, read), null);
  });
});
