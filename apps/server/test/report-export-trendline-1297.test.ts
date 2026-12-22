import assert from "node:assert/strict";
import { it } from "node:test";
import { untranslatedWords } from "@hum/i18n";
import { forReader } from "@hum/i18n/server";
import {
  filterReportChart,
  groupReportChart,
  newReportChart,
  newReportChartOptions,
  type PmComplianceCycle,
  type ReportChart,
  type ReportChartOptions,
  type ReportComplianceChart,
  type ReportResult,
  reportComplianceResult,
} from "@hum/session";
import {
  type ReportExportInput,
  reportPdfContent,
  reportSummaryCsv,
} from "../src/report-export-content.ts";

const id = (n: number) =>
  `50000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const AS_OF = "2026-12-22T08:00:00.000Z";
const DAY = { id: id(41), name: "Day crew" };
const NIGHT = { id: id(42), name: "Night crew" };
const TRENDLINE = "Chart figures · Trendline · PM compliance";
const MEANING = "A straight line fitted to every period that has data";
const TOO_FEW = "No trendline: fewer than 3 periods have data";
const FIRST_WEEK = "2026-11-30 to 2026-12-06";
const LAST_WEEK = "2026-12-21 to 2026-12-22";

const cycles = (
  on: string,
  onTime: number,
  late: number,
  crew = DAY,
): PmComplianceCycle[] =>
  Array.from({ length: onTime + late }, (_, n) => ({
    pm: {
      id: id(200),
      number: "PM-1",
      name: "Sample plan",
      kind: "asset",
      mode: "fixed",
    },
    asset: { id: id(31), code: "AST-1", name: "Filler" },
    crew,
    cycle: n + 1,
    due_on: on,
    due_reading: null,
    on,
    outcome: n < onTime ? "on_time" : "late",
    still_open: false,
    work_order: null,
    done_on: null,
    window_closed_on: null,
    days_after_window: null,
    reason: null,
    by: null,
    at: null,
  }));

/** 50%, nothing due, 75% and 87.5%, which lie on one line. */
const steady = [
  ...cycles("2026-12-01", 1, 1),
  ...cycles("2026-12-15", 3, 1),
  ...cycles("2026-12-21", 7, 1),
];

const pm = newReportChart(id(9), "pm_compliance");
const opening = newReportChartOptions(pm, "line");
assert.ok(opening.view === "line");
const plain = { ...opening, interval: "week" } as const;
const line = { ...plain, trendline: true } as const;

function resultOf(
  chart: ReportChart,
  rows: PmComplianceCycle[],
  range = { from: "2026-11-30", to: "2026-12-22" },
) {
  assert.ok(chart.measure === "pm_compliance");
  return reportComplianceResult(chart, AS_OF, {
    range: { ...range, today: "2026-12-22" },
    definition: { metric: "On time over due", target: null, route: "Per stop" },
    cycles: rows,
  });
}

function withOptions(
  options: ReportChartOptions,
  chart = pm,
): ReportComplianceChart {
  assert.ok(chart.measure === "pm_compliance");
  return { ...chart, options };
}

const inputOf = (result: ReportResult): ReportExportInput => ({
  organisation: "Example Foods Ltd",
  site: "Example Bottling 1",
  timeZone: "Etc/UTC",
  target: null,
  backlogLimits: { count: null, hours: null },
  siteTargets: {
    currency: "EUR",
    downtime: null,
    time_to_repair: null,
    time_between_stops: null,
    cost: null,
  },
  name: "Weekly review",
  pages: undefined,
  results: [result],
  names: new Map([[DAY.id, DAY.name]]),
  at: new Date(AS_OF),
});

function rowsOf(csv: string): Record<string, string>[] {
  const [head = [], ...rest] = csv
    .slice(1)
    .trimEnd()
    .split("\r\n")
    .map((row) => row.slice(1, -1).split('","'));
  return rest.map((cells) =>
    Object.fromEntries(head.map((name, n) => [name, cells[n] ?? ""])),
  );
}

function exported(result: ReportResult) {
  const input = inputOf(result);
  const rows = rowsOf(reportSummaryCsv(input));
  return {
    rows,
    trends: rows.filter((row) => row.Measure?.includes("Trendline")),
    text: reportPdfContent(input).blocks.map((block) =>
      "text" in block ? block.text : "",
    ),
  };
}
const valuesOf = (rows: Record<string, string>[]) =>
  rows.map((row) => [row.Measure, row.Group, row.Value, row.Unit]);

it("exports a saved trendline's ends to both files, across a period with no data", () => {
  const { trends, text } = exported(resultOf(withOptions(line), steady));
  assert.deepEqual(valuesOf(trends), [
    [TRENDLINE, FIRST_WEEK, "50", "Percent"],
    [TRENDLINE, LAST_WEEK, "87.5", "Percent"],
  ]);
  for (const row of trends)
    assert.deepEqual(
      [row["How this is counted"], row.Records, row.Exclusions],
      [MEANING, "", ""],
    );
  const at = text.indexOf(
    `Trendline · PM compliance · 50% for ${FIRST_WEEK}, 87.5% for ${LAST_WEEK}`,
  );
  assert.ok(at > 0, text.join("\n"));
  assert.equal(text[at + 1], MEANING);
});

it("leaves every other figure as it was, and adds nothing when no trendline is saved", () => {
  const without = exported(resultOf(withOptions(plain), steady));
  const beside = exported(resultOf(withOptions(line), steady));
  assert.deepEqual(without.trends, []);
  assert.ok(!without.text.some((each) => /trendline|straight/i.test(each)));
  assert.deepEqual(
    beside.rows.filter((row) => !beside.trends.includes(row)),
    without.rows,
  );
});

it("fits the rate of a combined chart, never its due cycles", () => {
  const combo = newReportChartOptions(pm, "combo");
  assert.ok(combo.view === "combo");
  const { trends, text } = exported(
    resultOf(
      withOptions({ ...combo, interval: "week", trendline: true }),
      steady,
    ),
  );
  assert.deepEqual(
    trends.map((row) => row.Measure),
    [TRENDLINE, TRENDLINE],
  );
  assert.equal(text.filter((each) => each.startsWith("Trendline")).length, 1);
});

it("says a trendline has too few periods instead of leaving it out", () => {
  const { trends, text } = exported(
    resultOf(withOptions({ ...line, interval: "month" }), steady),
  );
  assert.deepEqual(
    trends.map((row) => [row.Measure, row.Group, row.Value, row.Exclusions]),
    [[TRENDLINE, "", "", TOO_FEW]],
  );
  assert.ok(text.includes(`Trendline · PM compliance · ${TOO_FEW}`));
});

it("keeps each group's trendline apart and fits only the filtered records", () => {
  const rows = [
    ...steady,
    ...cycles("2026-12-01", 0, 9, NIGHT),
    ...cycles("2026-12-15", 0, 9, NIGHT),
  ];
  const grouped = exported(
    resultOf(withOptions(line, groupReportChart(pm, "crew")), rows),
  ).trends;
  const of = (crew: string) =>
    grouped
      .filter((row) => row.Measure === `Chart figures · Trendline · ${crew}`)
      .map((row) => [row.Value, row.Exclusions]);
  assert.equal(grouped.length, 3);
  assert.deepEqual(of("Day crew"), [
    ["50", ""],
    ["87.5", ""],
  ]);
  assert.deepEqual(of("Night crew"), [["", TOO_FEW]]);

  const dayOnly = filterReportChart(pm, { crew: DAY.id });
  const filtered = exported(resultOf(withOptions(line, dayOnly), rows)).trends;
  assert.deepEqual(
    filtered.map((row) => [row.Value, row.Covers, row.Filters]),
    [
      ["50", "Filtered", "Crew: Day crew"],
      ["87.5", "Filtered", "Crew: Day crew"],
    ],
  );
});

it("rounds a fitted end once, to the chart's saved precision or one decimal", () => {
  const uneven = [
    ...cycles("2026-12-01", 2, 0),
    ...cycles("2026-12-08", 1, 1),
    ...cycles("2026-12-15", 1, 1),
  ];
  const ends = (precision: 0 | 1 | null) => {
    const chart = withOptions({ ...line, precision });
    return exported(resultOf(chart, uneven)).trends.map((row) => row.Value);
  };
  assert.deepEqual(ends(null), ["91.7", "41.7"]);
  assert.deepEqual(ends(1), ["91.7", "41.7"]);
  assert.deepEqual(ends(0), ["92", "42"]);
});

it("gives each compared period the trendline of its own records", () => {
  const chart = withOptions(line);
  const earlier = resultOf(
    chart,
    [
      ...cycles("2026-11-03", 2, 0),
      ...cycles("2026-11-10", 1, 1),
      ...cycles("2026-11-17", 0, 2),
    ],
    { from: "2026-11-02", to: "2026-11-24" },
  );
  const { trends } = exported({
    ...resultOf(chart, steady),
    period: {
      dates: {
        state: "dated",
        time_zone: "Etc/UTC",
        as_of: AS_OF,
        current: {
          from: "2026-11-30",
          to: "2026-12-22",
          start: "2026-11-30T00:00:00.000Z",
          end: AS_OF,
          ended: false,
        },
        previous: {
          from: "2026-11-02",
          to: "2026-11-24",
          start: "2026-11-02T00:00:00.000Z",
          end: "2026-11-25T00:00:00.000Z",
          ended: true,
        },
      },
      previous: earlier,
    },
  });
  const now = "This period · 2026-11-30 to 2026-12-22";
  const before = "Previous period · 2026-11-02 to 2026-11-24";
  assert.deepEqual(
    trends.map((row) => [row.Period, row.Group, row.Value]),
    [
      [now, FIRST_WEEK, "50"],
      [now, LAST_WEEK, "87.5"],
      [before, "2026-11-02 to 2026-11-08", "100"],
      [before, "2026-11-16 to 2026-11-22", "0"],
    ],
  );
});

it("takes a trendline's words from the catalog", () => {
  for (const interval of ["week", "month"] as const) {
    const chart = withOptions({ ...line, interval });
    const input = inputOf(resultOf(chart, steady));
    const said = forReader("pseudo", () =>
      reportPdfContent(input).blocks.flatMap((block) =>
        block.kind === "text" ? [block.text] : [],
      ),
    );
    assert.deepEqual(
      untranslatedWords(
        said
          .join("\n")
          .replaceAll("On time over due", " ")
          .replaceAll("Etc/UTC", " "),
      ),
      [],
    );
  }
});
