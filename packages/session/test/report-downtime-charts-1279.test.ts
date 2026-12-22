import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  completeReportResult,
  connectReportCharts,
  firstReportPage,
  isReportReliabilityChart,
  newReportChart,
  newReportChartOptions,
  OTHER_LABEL,
  parseReportDefinition,
  parseReportEvidencePage,
  parseReportRun,
  pmDay,
  projectReportChart,
  projectReportChartOptions,
  type ReportChart,
  type ReportChartOptions,
  ReportProblem,
  type ReportReliabilityChart,
  type ReportResult,
  reportChartDetails,
  reportChartTarget,
  reportEvidencePage,
  reportReliabilityResult,
} from "../src/index.ts";
import {
  type ReliabilityAnswer,
  type ReliabilityStop,
  reliabilityPeriods,
} from "../src/report-reliability.ts";

const id = (n: number) =>
  `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const AT = "2026-12-22T12:00:00.000Z";
const ZONE = "America/Chicago";
const RECORDED = "2026-01-01T00:00:00.000Z";
const FILLER = { id: id(31), code: "AST-1", name: "Filler" };
const CAPPER = { id: id(32), code: "AST-2", name: "Capper" };
const DAY = { id: id(51), name: "Day" };
const NIGHT = { id: id(52), name: "Night" };

const stop = (
  n: number,
  asset: string,
  cause: ReliabilityStop["cause"],
  from: string,
  to: string,
): ReliabilityStop => ({
  id: id(100 + n),
  asset_id: asset,
  work_order: { id: id(200 + n), code: `WO-${n}` },
  stopped_at: `2026-${from}:00.000Z`,
  restarted_at: `2026-${to}:00.000Z`,
  cause,
});

/** The second runs from 23:00 on 8 December to 01:00 on the 9th at the site. */
const stops = [
  stop(1, FILLER.id, { key: "jam", text: "Jam" }, "12-08T14:00", "12-08T16:00"),
  stop(
    2,
    FILLER.id,
    { key: "other", text: "Loose guard" },
    "12-09T05:00",
    "12-09T07:00",
  ),
  stop(
    3,
    CAPPER.id,
    { key: "wear", text: "Wear" },
    "12-15T14:00",
    "12-15T19:00",
  ),
  stop(
    4,
    CAPPER.id,
    { key: "other", text: "Bent pin" },
    "12-16T14:00",
    "12-16T15:00",
  ),
  stop(5, CAPPER.id, null, "12-17T14:00", "12-17T14:30"),
];

const twelveHoursFrom = (from: string) => ({
  from: new Date(from).toISOString(),
  to: new Date(Date.parse(from) + 12 * 3_600_000).toISOString(),
});
const days = Array.from({ length: 14 }, (_, n) =>
  new Date(Date.UTC(2026, 11, 7 + n)).toISOString().slice(0, 10),
);
const shift_runs = [
  ...days.map((day) => ({
    shift: DAY,
    day,
    ...twelveHoursFrom(`${day}T12:00:00.000Z`),
  })),
  ...["2026-12-06", ...days].map((day) => ({
    shift: NIGHT,
    day,
    ...twelveHoursFrom(
      new Date(Date.parse(`${day}T00:00:00.000Z`) + 86_400_000).toISOString(),
    ),
  })),
];

const answerOf = (
  over: Partial<ReliabilityAnswer> = {},
  range = { from: "2026-12-07", to: "2026-12-20" },
): ReliabilityAnswer => ({
  site_id: id(1),
  as_of: AT,
  recorded_from: RECORDED,
  ...reliabilityPeriods(
    { from: pmDay(range.from), to: pmDay(range.to) },
    new Date(AT),
    ZONE,
  ),
  targets: { downtime: null, time_to_repair: null, time_between_stops: null },
  definition: {
    downtime: { metric: "Hours stopped", target: null },
    time_to_repair: { metric: "Average stop", target: null },
    time_between_stops: { metric: "Average gap", target: null },
  },
  assets: [FILLER, CAPPER].map((asset) => ({
    ...asset,
    recorded_from: RECORDED,
    retired: [],
  })),
  stops,
  calendar: { time_zone: ZONE, shift_runs },
  ...over,
});

function chartOf(
  over: Partial<ReportReliabilityChart> = {},
): ReportReliabilityChart {
  const chart = newReportChart(id(9), "downtime");
  assert.ok(isReportReliabilityChart(chart));
  return { ...chart, ...over };
}
const byAsset = { group: "asset", presentation: "bar" } as const;
const mostFirst = { field: "hours", direction: "desc" } as const;
const pivot = {
  rows: ["asset"],
  columns: [],
  measures: ["downtime"],
  sort: { measure: "downtime", direction: "desc" },
  limit: null,
} as const;

const weekly = (view: "line" | "area" | "stacked_bar"): ReportChartOptions => {
  const options = newReportChartOptions(chartOf(), view);
  assert.ok("interval" in options);
  return { ...options, interval: "week" } as ReportChartOptions;
};
const daily = newReportChartOptions(chartOf(), "line");
const heatmap = newReportChartOptions(chartOf(), "heatmap");
const pareto = newReportChartOptions(chartOf(), "pareto");
const gauge = { ...newReportChartOptions(chartOf(), "gauge"), max: 40 };
const topTwo = { ...pareto, limit: { keep: "top", count: 2 } };

const wired = (value: unknown): unknown => JSON.parse(JSON.stringify(value));
function received(result: ReportResult): ReportResult {
  const [sent] =
    parseReportRun(
      wired({
        id: id(2),
        report_id: null,
        name: "Sample",
        state: "ready",
        progress: { done: 1, total: 1 },
        started_at: AT,
        finished_at: AT,
        results: [result],
      }),
    ).results ?? [];
  assert.ok(sent);
  return sent;
}

function drawn(
  options: ReportChartOptions,
  over: Partial<ReportReliabilityChart> = {},
  answer = answerOf(),
) {
  const chart = chartOf({ ...over, options });
  const drawing = projectReportChartOptions(
    reportReliabilityResult(chart, answer),
    options,
    {},
  );
  assert.ok(drawing.state === "drawn", JSON.stringify(drawing));
  return drawing;
}
const shownIn = (drawing: ReturnType<typeof drawn>) =>
  drawing.series.map(({ of, marks }) => [
    of.kind === "group" ? of.key : of.kind,
    marks.map(({ shown }) => shown),
  ]);

describe("saving downtime charts", () => {
  const saving = (chart: object) => () =>
    parseReportDefinition(wired({ charts: [chart] }));

  it("keeps each view and a pivot whole", () => {
    const pie = newReportChartOptions(chartOf(byAsset), "pie");
    for (const chart of [
      { ...chartOf(), options: daily },
      { ...chartOf(byAsset), options: weekly("line") },
      { ...chartOf(), options: weekly("area") },
      { ...chartOf(), options: weekly("stacked_bar") },
      { ...chartOf(byAsset), options: pie },
      { ...chartOf(), options: gauge },
      { ...chartOf(), options: heatmap },
      { ...chartOf(), options: topTwo },
      {
        ...chartOf(),
        pivot: { ...pivot, rows: ["cause", "asset"], columns: ["day"] },
      },
    ])
      assert.deepEqual(saving(chart)().charts, [chart]);
  });

  it("refuses what it can't draw or split truthfully", () => {
    const stacked = weekly("stacked_bar");
    for (const [chart, field] of [
      [{ options: newReportChartOptions(chartOf(), "combo") }, "options"],
      [{ ...byAsset, options: heatmap }, "options"],
      [{ options: { ...stacked, interval: null } }, "options"],
      [{ options: { ...stacked, stack: "outcome" } }, "options"],
      [{ options: { ...gauge, max: null } }, "options"],
      [{ options: { ...pareto, limit: { keep: "top", count: 0 } } }, "options"],
      [{ options: { ...pareto, limit: { keep: "all", count: 1 } } }, "options"],
      [{ pivot: { ...pivot, rows: ["crew"] } }, "pivot"],
      [{ pivot: { ...pivot, measures: ["time_to_repair"] } }, "pivot"],
      [{ measure: "time_to_repair", pivot }, "pivot"],
      [{ measure: "time_between_stops", options: daily }, "options"],
    ] as const)
      assert.throws(
        saving({ ...chartOf(), ...chart }),
        (err) => err instanceof ReportProblem && err.field === field,
        JSON.stringify(chart),
      );
    assert.throws(
      saving({ ...newReportChart(id(9), "pm_compliance"), options: heatmap }),
      ReportProblem,
    );
  });
});

describe("downtime over the site's days", () => {
  it("cuts a stop at the site's midnight, and its days add up", () => {
    const { places, series } = drawn(daily);
    const marks = series[0]?.marks ?? [];
    assert.deepEqual(
      places
        .map(({ key }, n) => [key, marks[n]?.shown])
        .filter(([, hours]) => hours !== 0),
      [
        ["2026-12-08", 3],
        ["2026-12-09", 1],
        ["2026-12-15", 5],
        ["2026-12-16", 1],
        ["2026-12-17", 0.5],
      ],
    );
    assert.deepEqual(shownIn(drawn(weekly("line"))), [["measure", [4, 6.5]]]);
  });

  it("gives the day the clocks go back its 25 hours", () => {
    const answer = answerOf(
      {
        stops: [stop(1, FILLER.id, null, "10-30T00:00", "11-05T00:00")],
        calendar: { time_zone: ZONE, shift_runs: [] },
      },
      { from: "2026-11-01", to: "2026-11-01" },
    );
    assert.deepEqual(shownIn(drawn(daily, {}, answer)), [["measure", [25]]]);
  });

  it("tells weeks with no stops from weeks with no records", () => {
    const quiet = answerOf({
      stops: [],
      recorded_from: "2026-12-14T06:00:00.000Z",
    });
    assert.deepEqual(shownIn(drawn(weekly("line"), {}, quiet)), [
      ["measure", [null, 0]],
    ]);
    const map = reportChartDetails(
      reportReliabilityResult(chartOf({ options: heatmap }), quiet),
    ).drawing;
    assert.ok(map?.state === "heatmap");
    const stateOn = (day: string) =>
      map.cells.find((cell) => cell.day === day && cell.shift === DAY.id)
        ?.state;
    assert.equal(stateOn("2026-12-08"), "not_recorded");
    assert.equal(stateOn("2026-12-15"), "measured");
    assert.equal(map.total.shown, 0);

    const never = reportChartDetails(
      reportReliabilityResult(
        chartOf({ options: pareto, pivot }),
        answerOf({ stops: [], recorded_from: null }),
      ),
    );
    assert.ok(never.drawing?.state === "pareto");
    assert.equal(never.drawing.total.shown, null);
    assert.ok(never.pivot?.state === "ready");
    assert.equal(never.pivot.rows[0]?.cells[0]?.[0]?.value, null);
  });

  it("refuses a heatmap of more days than a chart can show", () => {
    const long = answerOf(
      { stops: [] },
      { from: "2026-08-01", to: "2026-11-29" },
    );
    const result = reportReliabilityResult(chartOf({ options: heatmap }), long);
    assert.deepEqual(reportChartDetails(received(result)).drawing, {
      state: "incompatible",
      problems: [{ option: "view", reason: "too_many_points" }],
    });
  });

  it("waits for the site's calendar instead of guessing its days", () => {
    const { calendar: _, ...bare } = answerOf();
    const result = reportReliabilityResult(chartOf({ options: daily }), bare);
    for (const options of [daily, heatmap, pareto])
      assert.equal(
        projectReportChartOptions(result, options, {}).state,
        "incomplete",
      );
    assert.throws(
      () =>
        reportChartDetails(reportReliabilityResult(chartOf({ pivot }), bare)),
      (err) => err instanceof ReportProblem && err.field === "source",
    );
  });
});

describe("which assets stopped longest", () => {
  it("keeps the asked order in bars, stacks and slices", () => {
    const pie = {
      ...newReportChartOptions(chartOf(byAsset), "pie"),
      amounts: "share",
    } as ReportChartOptions;
    assert.deepEqual(shownIn(drawn(pie, { ...byAsset, sort: mostFirst })), [
      [CAPPER.id, [61.9]],
      [FILLER.id, [38.1]],
    ]);
    const leastFirst = { field: "hours", direction: "asc" } as const;
    assert.deepEqual(
      shownIn(drawn(weekly("stacked_bar"), { sort: leastFirst })),
      [
        [FILLER.id, [4, 0]],
        [CAPPER.id, [0, 6.5]],
      ],
    );
  });

  it("keeps the longest in a pivot, and its total covers them all", () => {
    const limit = { keep: "top", count: 1, measure: "downtime" } as const;
    const details = reportChartDetails(
      reportReliabilityResult(
        chartOf({ pivot: { ...pivot, limit } }),
        answerOf(),
      ),
    );
    assert.ok(details.pivot?.state === "ready");
    assert.deepEqual(
      details.pivot.rows.map(({ path, cells }) => [path, cells[0]?.[0]?.value]),
      [
        [[], 10.5],
        [[CAPPER.id], 6.5],
      ],
    );
    assert.equal(details.pivot.omitted?.groups, 1);
    assert.equal(details.pivot.omitted?.figures[0]?.value, 4);
  });

  it("counts only the asset a filter or a selection leaves", () => {
    const filtered = reportChartDetails(
      reportReliabilityResult(
        chartOf({ options: pareto, filters: { asset: FILLER.id } }),
        answerOf(),
      ),
    ).drawing;
    assert.ok(filtered?.state === "pareto");
    assert.equal(filtered.total.shown, 4);
    assert.deepEqual(filtered.bars.map(({ key }) => key).sort(), [
      "jam",
      "other",
    ]);

    const [selected] = connectReportCharts(
      { connections: [] },
      [reportReliabilityResult(chartOf({ pivot }), answerOf())],
      { field: "asset", key: FILLER.id },
    );
    assert.ok(selected?.effect === "filter");
    const table = reportChartDetails(selected.result).pivot;
    assert.ok(table?.state === "ready");
    assert.equal(table.rows[0]?.cells[0]?.[0]?.value, 4);
  });
});

describe("downtime by shift and cause", () => {
  it("sends the same drawing and pivot with only the first row", async () => {
    const byCause = { ...pivot, rows: ["cause"], columns: ["shift"] } as const;
    const charts: ReportChart[] = [daily, heatmap, pareto].map((options) =>
      chartOf({ options, pivot: byCause }),
    );
    for (const chart of charts) {
      assert.ok(isReportReliabilityChart(chart));
      const whole = reportReliabilityResult(chart, answerOf());
      const details = reportChartDetails(whole);
      assert.ok(details.drawing && details.pivot);
      const sent = received(firstReportPage(whole, 1));
      assert.ok(sent.source === "asset_stops");
      assert.equal(sent.reliability.events.length, 1);
      assert.deepEqual(reportChartDetails(sent), details);
      assert.deepEqual(reportChartDetails(received(whole)), details);
      const complete = await completeReportResult<never>(sent, async (ask) =>
        parseReportEvidencePage(wired(reportEvidencePage(whole, ask))),
      );
      assert.ok(!("error" in complete));
      assert.deepEqual(complete, whole);
      assert.deepEqual(reportChartDetails(complete), details);
    }
  });

  it("credits a night stop to the day its shift began", () => {
    const result = reportReliabilityResult(
      chartOf({ options: heatmap }),
      answerOf(),
    );
    const { drawing } = reportChartDetails(result);
    assert.ok(drawing?.state === "heatmap");
    assert.deepEqual(
      drawing.cells
        .filter(({ figure }) => (figure?.shown ?? 0) > 0)
        .map(({ day, shift, figure }) => [day, shift, figure?.shown]),
      [
        ["2026-12-08", DAY.id, 2],
        ["2026-12-08", NIGHT.id, 2],
        ["2026-12-15", DAY.id, 5],
        ["2026-12-16", DAY.id, 1],
        ["2026-12-17", DAY.id, 0.5],
      ],
    );
    assert.equal(drawing.total.value, projectReportChart(result).total.value);
  });

  it("ranks causes and names Other once, whatever was typed", () => {
    const { drawing } = reportChartDetails(
      reportReliabilityResult(chartOf({ options: pareto }), answerOf()),
    );
    assert.ok(drawing?.state === "pareto");
    assert.deepEqual(
      drawing.bars.map(({ key, label, figure, share, cumulative }) => [
        key,
        label,
        figure.shown,
        share,
        cumulative.value,
      ]),
      [
        ["wear", "Wear", 5, 47.6, 47.6],
        ["other", OTHER_LABEL, 3, 28.6, 76.2],
        ["jam", "Jam", 2, 19, 95.2],
        [null, null, 0.5, 4.8, 100],
      ],
    );
  });
});

describe("the official downtime target", () => {
  const result = reportReliabilityResult(chartOf(), answerOf());

  it("is scaled from a week to the chart's days", () => {
    assert.deepEqual(reportChartTarget(result, gauge, { downtime: 5 }), {
      kind: "official",
      direction: "at_most",
      value: 10,
      actual: 10.5,
      state: "off_target",
    });
    assert.partialDeepStrictEqual(
      reportChartTarget(result, daily, { downtime: 6 }),
      { value: 12, state: "on_target" },
    );
  });

  it("stays with its comparison beside a live pivot, whole or cut", () => {
    const targets = {
      downtime: 5,
      time_to_repair: null,
      time_between_stops: null,
    };
    const answer = answerOf({ targets });
    const whole = reportReliabilityResult(chartOf({ pivot }), answer);
    const cut = received(firstReportPage(whole, 1));
    for (const each of [whole, cut]) {
      assert.deepEqual(projectReportChart(each).target, {
        state: "off_target",
        direction: "at_most",
        entered: 5,
        applied: 10,
        days: 14,
      });
      assert.ok(each.source === "asset_stops");
      assert.partialDeepStrictEqual(each.comparison, {
        previous: { value: 0 },
        change: 10.5,
        missing_history: false,
      });
      const table = reportChartDetails(each).pivot;
      assert.ok(table?.state === "ready");
      assert.equal(table.rows[0]?.cells[0]?.[0]?.value, 10.5);
    }

    const [selected] = connectReportCharts({ connections: [] }, [whole], {
      field: "asset",
      key: FILLER.id,
    });
    assert.ok(selected?.effect === "filter");
    assert.deepEqual(selected.shown.target, { state: "whole_site_only" });
    const part = reportChartDetails(selected.result).pivot;
    assert.ok(part?.state === "ready");
    assert.equal(part.rows[0]?.cells[0]?.[0]?.value, 4);

    const filters = { asset: null, asset_type: id(61) };
    assert.deepEqual(
      projectReportChart(
        reportReliabilityResult(chartOf({ pivot, filters }), answer),
      ).target,
      { state: "whole_site_only" },
    );
  });

  it("is never guessed, and never judges a part", () => {
    assert.deepEqual(reportChartTarget(result, gauge, {}), { kind: "unknown" });
    assert.deepEqual(reportChartTarget(result, gauge, { downtime: null }), {
      kind: "none_set",
    });
    for (const options of [heatmap, pareto, weekly("stacked_bar")])
      assert.deepEqual(reportChartTarget(result, options, { downtime: 5 }), {
        kind: "subset",
      });
  });
});
