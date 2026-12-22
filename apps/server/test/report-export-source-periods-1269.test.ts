import assert from "node:assert/strict";
import { it } from "node:test";
import {
  isReportCostChart,
  isReportPartsChart,
  isReportReliabilityChart,
  movementMoney,
  newReportChart,
  newReportChartOptions,
  pmDay,
  type ReportCostResult,
  type ReportPartsResult,
  type ReportReliabilityChart,
  type ReportReliabilityResult,
  type ReportResult,
  type ReportUnavailableResult,
  reportCostResult,
  reportCostResultBefore,
  reportPartsResult,
  reportPartsResultBefore,
  reportReliabilityResult,
  reportReliabilityResultBefore,
} from "@hum/session";
import {
  type MaintenanceCost,
  type MaintenanceCostPosting,
  withoutLabourCost,
} from "@hum/session/report-cost";
import type { PartUsageReportAnswer } from "@hum/session/report-parts";
import {
  type ReportPeriodDates,
  resolveReportDates,
} from "@hum/session/report-period";
import {
  type ReliabilityAnswer,
  type ReliabilityShiftRun,
  type ReliabilityStop,
  reliabilityPeriods,
} from "@hum/session/report-reliability";
import {
  type ReportExportInput,
  reportDetailCsv,
  reportPdfContent,
  reportSummaryCsv,
} from "../src/report-export-content.ts";

const id = (n: number) =>
  `60000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const NOW = new Date("2026-12-15T09:00:00.000Z");
const AS_OF = NOW.toISOString();
const CLOCK = { time_zone: "UTC", now: NOW };
const RECORDED = "2026-01-01T00:00:00.000Z";
const FILLER = { id: id(31), code: "AST-1", name: "Filler" };
const WORKER = "Sample Worker";
const THIS_PERIOD = "This period · 2026-12-01 to 2026-12-15";
const PREVIOUS_PERIOD = "Previous period · 2026-11-01 to 2026-11-15";

const MONTH = { kind: "to_date", unit: "month" } as const;
const MATCHED = resolveReportDates(
  { period: MONTH, comparison: { kind: "matched_elapsed" } },
  CLOCK,
);
assert.ok(MATCHED.state === "dated" && MATCHED.previous);
const { end: MATCHED_END } = MATCHED.previous;

interface Days {
  from: string;
  to: string;
}
const DECEMBER: Days = { from: "2026-12-01", to: "2026-12-15" };
const NOVEMBER: Days = { from: "2026-11-01", to: "2026-11-15" };

const stop = (n: number, from: string, to: string): ReliabilityStop => ({
  id: id(100 + n),
  asset_id: FILLER.id,
  work_order: { id: id(200 + n), code: `WO-${n}` },
  stopped_at: `2026-${from}:00.000Z`,
  restarted_at: `2026-${to}:00.000Z`,
  cause: { key: "jam", text: "Jam" },
});
const run = (name: string, day: string, hours: [string, string]) => ({
  shift: { id: name === "Day" ? id(51) : id(52), name },
  day: `2026-${day}`,
  from: `2026-${day}T${hours[0]}:00.000Z`,
  to: `2026-${day}T${hours[1]}:00.000Z`,
});

function stopsOver(
  { from, to }: Days,
  stops: ReliabilityStop[],
  shift_runs: ReliabilityShiftRun[],
): ReliabilityAnswer {
  const said = { metric: "How stops are counted", target: null };
  return {
    site_id: id(1),
    as_of: AS_OF,
    recorded_from: RECORDED,
    ...reliabilityPeriods({ from: pmDay(from), to: pmDay(to) }, NOW, "UTC"),
    targets: { downtime: 10, time_to_repair: null, time_between_stops: null },
    definition: {
      downtime: said,
      time_to_repair: said,
      time_between_stops: said,
    },
    assets: [{ ...FILLER, recorded_from: RECORDED, retired: [] }],
    stops,
    calendar: { time_zone: "UTC", shift_runs },
  };
}

/** The last days of November hold 3 hours that only the unasked comparison counts. */
function stopsResult(
  over: Partial<ReportReliabilityChart> = {},
): ReportReliabilityResult {
  const blank = newReportChart(id(9), "downtime");
  assert.ok(isReportReliabilityChart(blank));
  const chart = { ...blank, ...over };
  const day: [string, string] = ["06:00", "18:00"];
  const now = stopsOver(
    DECEMBER,
    [
      stop(9, "11-20T08:00", "11-20T11:00"),
      stop(1, "12-03T08:00", "12-03T09:30"),
    ],
    [run("Day", "12-03", day)],
  );
  const before = stopsOver(
    NOVEMBER,
    [
      stop(2, "11-02T08:00", "11-02T09:30"),
      stop(3, "11-15T08:00", "11-15T10:30"),
      stop(4, "11-15T10:00", "11-15T12:00"),
    ],
    [
      run("Day", "11-02", day),
      run("Day", "11-15", day),
      run("Late", "11-15", ["18:00", "23:00"]),
    ],
  );
  return {
    ...reportReliabilityResult(chart, now),
    period: {
      dates: MATCHED,
      previous: reportReliabilityResultBefore(chart, before, MATCHED_END),
    },
  };
}

const costOver = (
  { from, to }: Days,
  charges: [at: string, amount: string][],
): MaintenanceCost => ({
  site_id: id(1),
  as_of: AS_OF,
  definition: "How cost is counted",
  currency: "EUR",
  time_zone: "UTC",
  range: { from, to, today: "2026-12-15" },
  excludes_labour: false,
  monthly_target: "90.00",
  postings: [
    ...charges.map(
      ([at, amount], n): MaintenanceCostPosting => ({
        id: id(300 + n),
        source: "stock",
        kind: "parts",
        at: `2026-${at}:00.000Z`,
        amount,
        no_cost: false,
        name: "Sample seal",
        work_order: null,
        assets: [FILLER],
        locations: [],
        cost_centre: null,
      }),
    ),
    {
      id: id(390),
      source: "time",
      kind: "labour",
      at: `${from}T08:00:00.000Z`,
      amount: "7.00",
      no_cost: false,
      name: WORKER,
      work_order: null,
      assets: [],
      locations: [],
      cost_centre: null,
    },
  ],
});
function costResult(
  seen: (cost: MaintenanceCost) => MaintenanceCost = (cost) => cost,
): ReportCostResult {
  const chart = newReportChart(id(8), "cost_total");
  assert.ok(isReportCostChart(chart));
  const now = costOver(DECEMBER, [["12-02T08:00", "25.5000"]]);
  const before = costOver(NOVEMBER, [
    ["11-02T08:00", "-4.0000"],
    ["11-15T08:00", "10.0000"],
    ["11-15T10:00", "100.0000"],
  ]);
  return {
    ...reportCostResult(chart, seen(now)),
    period: {
      dates: MATCHED,
      previous: reportCostResultBefore(chart, seen(before), MATCHED_END),
    },
  };
}

const usageOver = (
  { from, to }: Days,
  issues: [at: string, quantity: string][],
): PartUsageReportAnswer => ({
  as_of: AS_OF,
  range: { from, to, today: "2026-12-15" },
  movements: issues.map(([at, quantity], n) => ({
    id: id(400 + n),
    kind: "issue",
    made_at: `2026-${at}:00.000Z`,
    quantity,
    part: { id: id(41), code: "PRT-1", name: "Seal", stock_unit: "each" },
    storeroom: { id: id(61), name: "Main store" },
    bin: { id: id(62), name: "A1" },
    original_issue: null,
    work_order: null,
    asset: null,
    cost_centre: "Sample outage",
    pending: false,
  })),
});
function partsResult(): ReportPartsResult {
  const chart = newReportChart(id(7), "parts_issued");
  assert.ok(isReportPartsChart(chart));
  const now = usageOver(DECEMBER, [["12-02T08:00", "3.000"]]);
  const before = usageOver(NOVEMBER, [
    ["11-15T08:00", "2.000"],
    ["11-15T10:00", "8.000"],
  ]);
  return {
    ...reportPartsResult(chart, now),
    period: {
      dates: MATCHED,
      previous: reportPartsResultBefore(chart, before, MATCHED_END),
    },
  };
}

const input = (results: ReportResult[]): ReportExportInput => ({
  organisation: "Example Foods Ltd",
  site: "Example Bottling 1",
  timeZone: "UTC",
  target: null,
  backlogLimits: { count: null, hours: null },
  siteTargets: {
    currency: "EUR",
    downtime: 10,
    time_to_repair: null,
    time_between_stops: null,
    cost: "90.00",
  },
  name: "Monthly review",
  pages: undefined,
  results,
  names: new Map(),
  at: NOW,
});

function rowsOf(csv: string): Record<string, string>[] {
  const [head = [], ...rest] = csv
    .slice(1)
    .trimEnd()
    .split("\r\n")
    .map((row) => row.slice(1, -1).split('","'));
  return rest.map((cells) => {
    assert.equal(cells.length, head.length);
    return Object.fromEntries(head.map((name, n) => [name, cells[n] ?? ""]));
  });
}
const summaryOf = (result: ReportResult) =>
  rowsOf(reportSummaryCsv(input([result])));
const detailOf = (result: ReportResult) =>
  rowsOf(reportDetailCsv(input([result])));
const textsOf = (result: ReportResult, kind: "heading" | "text" | "figure") =>
  reportPdfContent(input([result])).blocks.flatMap((block) =>
    block.kind === kind ? [block.text] : [],
  );

it("gives stops, cost and parts a figure for each period, under its own dates", () => {
  const money = (value: number) => movementMoney("EUR", value);
  const cases: [ReportResult, string[], string[], string][] = [
    [stopsResult(), ["1.5", "2.5"], ["1.5 h", "2.5 h"], "Hours"],
    [costResult(), ["32.5", "13"], [money(32.5), money(13)], "EUR"],
    [partsResult(), ["3", "2"], ["3 each", "2 each"], "each"],
  ];
  for (const [result, [now, before], figures, unit] of cases) {
    const data = "15 Dec 2026, 09:00";
    assert.deepEqual(
      summaryOf(result).map((row) => [
        row.Period,
        row.From,
        row.To,
        row["Data as of (UTC)"],
        row.Value,
        row.Unit,
      ]),
      [
        [THIS_PERIOD, DECEMBER.from, DECEMBER.to, data, now, unit],
        [PREVIOUS_PERIOD, NOVEMBER.from, NOVEMBER.to, data, before, unit],
      ],
    );
    assert.deepEqual(textsOf(result, "figure"), figures);
    const [title = "", earlier] = textsOf(result, "heading");
    assert.equal(earlier, `Previous period · ${title}`);
    const lines = textsOf(result, "text");
    for (const period of [THIS_PERIOD, PREVIOUS_PERIOD])
      assert.ok(lines.includes(`${period} · Data as of ${data}`), period);
  }
});

it("lists each period's own records, and none from after the matched time", () => {
  assert.deepEqual(
    detailOf(stopsResult()).map((row) => [
      row.Period,
      row["Work order"],
      row["To (UTC)"],
      row["Length (hours)"],
      row.Note,
    ]),
    [
      [THIS_PERIOD, "WO-1", "3 Dec 2026, 09:30", "1.5", ""],
      [PREVIOUS_PERIOD, "WO-3", "15 Nov 2026, 09:00", "1", ""],
      [PREVIOUS_PERIOD, "WO-2", "2 Nov 2026, 09:30", "1.5", ""],
    ],
  );
  assert.deepEqual(
    detailOf(costResult()).map((row) => [
      row.Period,
      row.Date,
      row.Amount,
      row.Currency,
    ]),
    [
      [THIS_PERIOD, "2026-12-02", "25.5", "EUR"],
      [THIS_PERIOD, "2026-12-01", "7", "EUR"],
      [PREVIOUS_PERIOD, "2026-11-15", "10", "EUR"],
      [PREVIOUS_PERIOD, "2026-11-02", "-4", "EUR"],
      [PREVIOUS_PERIOD, "2026-11-01", "7", "EUR"],
    ],
  );
  assert.deepEqual(
    detailOf(partsResult()).map((row) => [
      row.Period,
      row.Date,
      row.Quantity,
      row["Stock unit"],
    ]),
    [
      [THIS_PERIOD, "2026-12-02", "3", "each"],
      [PREVIOUS_PERIOD, "2026-11-15", "2", "each"],
    ],
  );
});

it("splits an earlier period's downtime only up to the time it is matched to", () => {
  const blank = newReportChart(id(9), "downtime");
  const pivot = {
    rows: ["cause"],
    columns: [],
    measures: ["downtime"],
    sort: null,
    limit: null,
  } as const;
  const cases: [Partial<ReportReliabilityChart>, string, string][] = [
    [
      { options: newReportChartOptions(blank, "heatmap") },
      "Chart figures · Asset downtime",
      "2026-11-15 × Day",
    ],
    [
      { options: newReportChartOptions(blank, "pareto") },
      "Chart figures · Asset downtime",
      "Jam",
    ],
    [{ pivot }, "Pivot table · Asset downtime", "Jam"],
  ];
  for (const [over, measure, group] of cases) {
    const result = stopsResult(over);
    const rows = summaryOf(result).filter((row) => row.Measure === measure);
    const periodValue = (period: string, name: string) =>
      rows.find((row) => row.Period === period && row.Group === name)?.Value;
    assert.equal(periodValue(THIS_PERIOD, "Total"), "1.5");
    assert.equal(periodValue(PREVIOUS_PERIOD, "Total"), "2.5");
    assert.equal(
      periodValue(PREVIOUS_PERIOD, group),
      group === "Jam" ? "2.5" : "1",
    );
    const earlier = detailOf(result).filter(
      (row) => row.Period === PREVIOUS_PERIOD,
    );
    assert.deepEqual(
      earlier.map((row) => [row["Work order"], row["Length (hours)"]]),
      [
        ["WO-3", "1"],
        ["WO-2", "1.5"],
      ],
    );
  }
  const heatmap = stopsResult({
    options: newReportChartOptions(blank, "heatmap"),
  });
  const cut = detailOf(heatmap).find((row) => row["Work order"] === "WO-3");
  assert.equal(cut?.Shift, "Day");
  assert.equal(cut?.["Exact end (UTC)"], MATCHED_END);
});

it("never exports the days before that a stops chart wasn't asked to compare", () => {
  const compared = stopsResult();
  assert.equal(compared.comparison?.previous.value, 3);
  const { period: _, ...alone } = compared;
  for (const result of [compared, alone]) {
    const files = JSON.stringify([
      reportSummaryCsv(input([result])),
      reportDetailCsv(input([result])),
      reportPdfContent(input([result])).blocks,
    ]);
    assert.doesNotMatch(files, /WO-9|2026-11-16|2026-11-30|20 Nov/);
  }
  const [only, ...rest] = summaryOf(alone);
  assert.deepEqual(rest, []);
  assert.ok(only && !("Period" in only));
});

it("judges only the current period against the site's targets", () => {
  for (const result of [stopsResult(), costResult()]) {
    const [now, before] = summaryOf(result);
    assert.equal(now?.["Target state"], "On target");
    assert.deepEqual([before?.Target, before?.["Target state"]], ["", ""]);
    const targets = textsOf(result, "text").filter((each) =>
      each.startsWith("Target:"),
    );
    assert.equal(targets.length, 1);
  }
});

it("keeps labour out of the earlier period for a reader who may not see it", () => {
  const result = costResult(withoutLabourCost);
  assert.deepEqual(
    summaryOf(result).map((row) => [row.Period, row.Measure, row.Value]),
    [
      [THIS_PERIOD, "Maintenance cost, excluding labour", "25.5"],
      [PREVIOUS_PERIOD, "Maintenance cost, excluding labour", "6"],
    ],
  );
  assert.ok(!reportDetailCsv(input([result])).includes(WORKER));
});

it("says why an earlier period has no figure, and never shows zero for it", () => {
  const ahead = resolveReportDates(
    { period: MONTH, comparison: { kind: "none" } },
    CLOCK,
  );
  const cases: [
    ReportPeriodDates,
    ReportUnavailableResult["reason"],
    string,
    RegExp,
  ][] = [
    [MATCHED, "before_history", PREVIOUS_PERIOD, /before Hum’s records begin/],
    [MATCHED, "incomplete_history", PREVIOUS_PERIOD, /are incomplete/],
    [ahead, "dates_not_reached", "Previous period", /are still ahead/],
  ];
  for (const whole of [stopsResult(), costResult(), partsResult()])
    for (const [dates, reason, label, said] of cases) {
      const previous: ReportUnavailableResult = {
        source: "unavailable",
        chart: whole.chart,
        as_of: AS_OF,
        reason,
      };
      const result: ReportResult = { ...whole, period: { dates, previous } };
      const [now, before] = summaryOf(result);
      assert.equal(now?.Period, THIS_PERIOD);
      assert.notEqual(now?.Value, "");
      assert.deepEqual(
        [before?.Period, before?.Value, before?.Records],
        [label, "", ""],
      );
      assert.match(before?.Exclusions ?? "", said);
      const missing = detailOf(result).filter((row) => row.Period === label);
      assert.equal(missing.length, 1);
      assert.match(missing[0]?.Note ?? "", said);
      assert.equal(textsOf(result, "figure")[1], "No data");
    }
});
