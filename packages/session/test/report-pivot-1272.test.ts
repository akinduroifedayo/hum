import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { BacklogOrder } from "../src/backlog.ts";
import type { PmComplianceCycle } from "../src/pm-compliance.ts";
import {
  isReportBacklogChart,
  newReportChart,
  ReportProblem,
  reportBacklogResult,
  reportComplianceResult,
} from "../src/report-builder.ts";
import {
  type PivotSettings,
  type PivotTable,
  pivotBacklog,
  pivotCompliance,
  pivotPathId,
  pivotSettingsProblem,
  visiblePivotHeaders,
} from "../src/report-pivot.ts";

const id = (n: number) =>
  `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const AT = "2026-12-22T08:00:00.000Z";
const FILLER = { id: id(31), name: "Filler", code: "AST-1" };
const CAPPER = { id: id(32), name: "Capper", code: "AST-2" };
const DAY = { id: id(41), name: "Day crew" };
const NIGHT = { id: id(42), name: "Night crew" };

const cycle = (
  n: number,
  outcome: PmComplianceCycle["outcome"],
  crew: PmComplianceCycle["crew"],
  asset = FILLER,
): PmComplianceCycle => ({
  pm: {
    id: id(200),
    number: "PM-1",
    name: "Sample plan",
    kind: "asset",
    mode: "fixed",
  },
  asset,
  crew,
  cycle: n,
  due_on: "2026-12-10",
  due_reading: null,
  on: "2026-12-10",
  outcome,
  still_open: false,
  work_order: null,
  done_on: null,
  window_closed_on: null,
  days_after_window: null,
  reason: null,
  by: null,
  at: null,
});

function complianceResult(cycles: PmComplianceCycle[]) {
  const chart = newReportChart(id(9), "pm_compliance");
  assert.ok(chart.measure === "pm_compliance");
  return reportComplianceResult(chart, AT, {
    range: { from: "2026-11-23", to: "2026-12-22", today: "2026-12-22" },
    definition: { metric: "On time over due", target: null, route: "Per stop" },
    cycles,
  });
}

const order = (n: number, over: Partial<BacklogOrder> = {}): BacklogOrder => ({
  id: id(100 + n),
  code: `WO-${n}`,
  title: `Sample work ${n}`,
  status: "approved",
  priority: 3,
  scheduled_day: null,
  scheduled_shift_id: null,
  estimated_hours: 2,
  planned_headcount: 1,
  labour_hours_override: null,
  asset: FILLER,
  locations: [],
  assigned: [],
  ...over,
});

function backlogResult(orders: BacklogOrder[]) {
  const chart = newReportChart(id(9), "backlog_count");
  assert.ok(isReportBacklogChart(chart));
  return reportBacklogResult(chart, {
    state: "available",
    site_id: id(1),
    as_of: AT,
    definition: "How Backlog is counted",
    orders,
    limits: { count: null, hours: null },
  });
}

/** Nine of ten on time, then 50 of 100 split over two assets. */
const cycles = [
  ...Array.from({ length: 10 }, (_, n) =>
    cycle(n, n < 9 ? "on_time" : "late", DAY),
  ),
  ...Array.from({ length: 100 }, (_, n) =>
    cycle(
      100 + n,
      n < 50 ? "on_time" : "overdue",
      NIGHT,
      n < 40 ? FILLER : CAPPER,
    ),
  ),
];

const byCrew: PivotSettings<"crew" | "asset" | "plan", "pm_compliance"> = {
  rows: ["crew"],
  columns: [],
  measures: ["pm_compliance"],
  sort: null,
  limit: null,
};

const firstColumn = <M extends string>({ rows }: PivotTable<M>) =>
  rows.map(({ label, cells }) => [label, cells[0]?.[0]?.value]);

describe("a rate in a pivot", () => {
  it("divides the summed counts: 9 of 10 and 50 of 100 are 59 of 110", () => {
    const table = pivotCompliance(complianceResult(cycles), byCrew);
    assert.deepEqual(firstColumn(table), [
      [null, 53.6],
      ["Day crew", 90],
      ["Night crew", 50],
    ]);
    const total = table.rows[0]?.cells[0]?.[0];
    assert.equal(total?.numerator, 59);
    assert.equal(total?.denominator, 110);
    assert.equal(total?.records.length, 110);
  });

  it("lists paused cycles as records it did not count", () => {
    const table = pivotCompliance(
      complianceResult([cycle(1, "on_time", DAY), cycle(2, "paused", DAY)]),
      byCrew,
    );
    const total = table.rows[0]?.cells[0]?.[0];
    assert.equal(total?.value, 100);
    assert.equal(total?.records.length, 2);
    assert.deepEqual(total?.counted, [`${id(200)}:1:${FILLER.id}`]);
  });

  it("has no value with nothing due, and stays apart from a true zero", () => {
    const nothing = pivotCompliance(complianceResult([]), byCrew);
    assert.deepEqual(firstColumn(nothing), [[null, null]]);
    assert.equal(nothing.rows[0]?.cells[0]?.[0]?.denominator, 0);

    const missed = pivotCompliance(
      complianceResult([cycle(1, "overdue", DAY)]),
      byCrew,
    );
    assert.equal(missed.rows[0]?.cells[0]?.[0]?.value, 0);
  });
});

describe("rows, columns and measures", () => {
  it("works out each subtotal and both grand totals from their own records", () => {
    const table = pivotCompliance(complianceResult(cycles), {
      ...byCrew,
      columns: ["asset"],
    });
    assert.deepEqual(
      table.columns.map(({ label }) => label),
      [null, "AST-2 Capper", "AST-1 Filler"],
    );
    assert.deepEqual(
      table.rows.map(({ cells }) =>
        cells.map(([figure]) => [figure?.numerator, figure?.denominator]),
      ),
      [
        [
          [59, 110],
          [10, 60],
          [49, 50],
        ],
        [
          [9, 10],
          [0, 0],
          [9, 10],
        ],
        [
          [50, 100],
          [10, 60],
          [40, 40],
        ],
      ],
    );
  });

  it("opens a group to its own subgroups only", () => {
    const { rows } = pivotCompliance(complianceResult(cycles), {
      ...byCrew,
      rows: ["crew", "asset"],
    });
    assert.deepEqual(
      visiblePivotHeaders(rows, new Set()).map(({ path }) => path),
      [[], [DAY.id], [NIGHT.id]],
    );
    const open = visiblePivotHeaders(rows, new Set([pivotPathId([NIGHT.id])]));
    assert.deepEqual(
      open.map(({ path }) => path),
      [[], [DAY.id], [NIGHT.id], [NIGHT.id, CAPPER.id], [NIGHT.id, FILLER.id]],
    );
    assert.deepEqual(
      open.map(({ expandable }) => expandable),
      [true, true, true, false, false],
    );
  });

  it("shows count and hours together, and keeps unknown hours unknown", () => {
    const table = pivotBacklog(
      backlogResult([
        order(1, { labour_hours_override: 0.1 }),
        order(2, { labour_hours_override: 149.95 }),
        order(3, { asset: CAPPER, estimated_hours: null }),
        order(4, { asset: null }),
      ]),
      {
        rows: ["asset"],
        columns: [],
        measures: ["backlog_count", "backlog_hours"],
        sort: null,
        limit: null,
      },
    );
    assert.deepEqual(
      table.rows.map(({ path, cells }) => [
        path,
        ...(cells[0]?.map(({ value }) => value) ?? []),
      ]),
      [
        [[], 4, 152.1],
        [[CAPPER.id], 1, null],
        [[FILLER.id], 2, 150.1],
        [[null], 1, 2],
      ],
    );
    const hours = table.rows[0]?.cells[0]?.[1];
    assert.equal(hours?.numerator, 15_205);
    assert.deepEqual(hours?.counted, [id(101), id(102), id(104)]);
  });

  it("refuses a grouping the measure doesn't have", () => {
    assert.throws(
      () =>
        pivotCompliance(complianceResult(cycles), {
          ...byCrew,
          rows: ["priority"],
        }),
      ReportProblem,
    );
  });

  it("says why settings can't make a pivot", () => {
    assert.equal(pivotSettingsProblem(byCrew), null);
    assert.equal(
      pivotSettingsProblem({ ...byCrew, measures: [] }),
      "no_measures",
    );
    assert.equal(
      pivotSettingsProblem({ ...byCrew, columns: ["crew"] }),
      "repeated",
    );
    for (const count of [0, -1, 1.5])
      assert.equal(
        pivotSettingsProblem({
          ...byCrew,
          limit: { keep: "top", count, measure: "pm_compliance" },
        }),
        "limit",
      );
    assert.equal(
      pivotSettingsProblem({
        ...byCrew,
        measures: ["backlog_count"],
        sort: { measure: "backlog_hours", direction: "asc" },
      }),
      "measure_not_shown",
    );
  });
});

describe("sorting and top or bottom groups", () => {
  const result = complianceResult([
    ...cycles,
    cycle(300, "paused", { id: id(43), name: "Away crew" }),
  ]);
  const sorted = (direction: "asc" | "desc") =>
    firstColumn(
      pivotCompliance(result, {
        ...byCrew,
        sort: { measure: "pm_compliance", direction },
      }),
    ).slice(1);

  it("sorts by value, with unknown last either way", () => {
    assert.deepEqual(sorted("desc"), [
      ["Day crew", 90],
      ["Night crew", 50],
      ["Away crew", null],
    ]);
    assert.deepEqual(sorted("asc"), [
      ["Night crew", 50],
      ["Day crew", 90],
      ["Away crew", null],
    ]);
  });

  it("keeps the whole total and discloses the groups left out", () => {
    for (const [keep, shown, leftOut] of [
      ["top", "Day crew", [50, 100]],
      ["bottom", "Night crew", [9, 10]],
    ] as const) {
      const table = pivotCompliance(result, {
        ...byCrew,
        limit: { keep, count: 1, measure: "pm_compliance" },
      });
      assert.deepEqual(
        table.rows.map(({ label }) => label),
        [null, shown],
      );
      assert.equal(table.rows[0]?.cells[0]?.[0]?.value, 53.6);
      assert.equal(table.omitted?.groups, 2);
      const [figure] = table.omitted?.figures ?? [];
      assert.deepEqual([figure?.numerator, figure?.denominator], leftOut);
    }
  });

  it("leaves nothing out when every group fits", () => {
    const table = pivotCompliance(result, {
      ...byCrew,
      limit: { keep: "top", count: 3, measure: "pm_compliance" },
    });
    assert.equal(table.omitted, null);
  });
});
