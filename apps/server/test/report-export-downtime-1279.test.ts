import assert from "node:assert/strict";
import { it } from "node:test";
import {
  isReportReliabilityChart,
  newReportChart,
  newReportChartOptions,
  OTHER_LABEL,
  pmDay,
  type ReportReliabilityChart,
  reportReliabilityResult,
} from "@hum/session";
import {
  type ReliabilityAnswer,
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
  `40000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const AT = "2026-12-08T12:00:00.000Z";
const RECORDED = "2026-01-01T00:00:00.000Z";
const ZONE = "Etc/UTC";
const FILLER = { id: id(31), code: "AST-1", name: "Filler" };
const CAPPER = { id: id(32), code: "AST-2", name: "Capper" };
const DOWNTIME = "Chart figures · Asset downtime";
const TYPED = "Loose guard";

const at = (time: string) => `2026-12-${time}:00.000Z`;
const stop = (
  n: number,
  cause: ReliabilityStop["cause"],
  from: string,
  to: string,
  asset_id = FILLER.id,
): ReliabilityStop => ({
  id: id(100 + n),
  asset_id,
  work_order: { id: id(200 + n), code: `WO-${n}` },
  stopped_at: at(from),
  restarted_at: at(to),
  cause,
});
const stops = [
  stop(1, { key: "jam", text: "Jam" }, "07T08:00", "07T10:30"),
  stop(2, { key: "other", text: TYPED }, "07T09:30", "07T11:00"),
  stop(3, null, "07T23:00", "07T23:30"),
];

const run = (
  n: number,
  name: string,
  day: string,
  from: string,
  to: string,
) => ({
  shift: { id: id(50 + n), name },
  day: `2026-12-${day}`,
  from: at(from),
  to: at(to),
});
const shift_runs = [
  run(1, "Day", "07", "07T06:00", "07T18:00"),
  run(1, "Day", "08", "08T06:00", "08T18:00"),
  run(2, "Night", "06", "06T18:00", "07T06:00"),
  run(2, "Night", "07", "07T18:00", "08T06:00"),
  run(2, "Night", "08", "08T18:00", "09T06:00"),
];

const blank = newReportChart(id(9), "downtime");
assert.ok(isReportReliabilityChart(blank));
const chart: ReportReliabilityChart = {
  ...blank,
  dates: { kind: "fixed", from: "2026-12-07", to: "2026-12-08" },
};
const heatmap = newReportChartOptions(chart, "heatmap");
const pareto = newReportChartOptions(chart, "pareto");
assert.ok(pareto.view === "pareto");

function exported(
  over: Partial<ReportReliabilityChart>,
  answer: Partial<ReliabilityAnswer> = {},
) {
  const said = { metric: "How stops are counted", target: null };
  const input: ReportExportInput = {
    organisation: "Example Foods Ltd",
    site: "Example Bottling 1",
    timeZone: ZONE,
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
    results: [
      reportReliabilityResult(
        { ...chart, ...over },
        {
          site_id: id(1),
          as_of: AT,
          recorded_from: RECORDED,
          ...reliabilityPeriods(
            { from: pmDay("2026-12-07"), to: pmDay("2026-12-08") },
            new Date(AT),
            ZONE,
          ),
          targets: {
            downtime: null,
            time_to_repair: null,
            time_between_stops: null,
          },
          definition: {
            downtime: said,
            time_to_repair: said,
            time_between_stops: said,
          },
          assets: [FILLER, CAPPER].map((asset) => ({
            ...asset,
            recorded_from: RECORDED,
            retired: [],
          })),
          stops,
          calendar: { time_zone: ZONE, shift_runs },
          ...answer,
        },
      ),
    ],
    names: new Map([[FILLER.id, "AST-1 Filler"]]),
    at: new Date(AT),
  };
  const { blocks } = reportPdfContent(input);
  return {
    summary: rowsOf(reportSummaryCsv(input)),
    detail: rowsOf(reportDetailCsv(input)),
    text: blocks.map((block) => ("text" in block ? block.text : "")),
    table: blocks.findLast((block) => block.kind === "table"),
  };
}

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
const valuesOf = (rows: Record<string, string>[], measure: string) =>
  rows
    .filter((row) => row.Measure === measure)
    .map((row) => [row.Group, row.Value]);

it("exports a heatmap's days and shifts, and says why a cell is empty", () => {
  const { summary, text, table } = exported({ options: heatmap });
  assert.deepEqual(table, {
    kind: "table",
    columns: ["Date", "Day", "Night"],
    rows: [
      ["2026-12-06", "Shift not running", "0 h"],
      ["2026-12-07", "3 h", "0.5 h"],
      ["2026-12-08", "0 h", "Not reached yet"],
    ],
  });
  assert.ok(text.includes("Total · 3.5 h"));
  assert.ok(!text.some((each) => /overlap/.test(each)));
  assert.deepEqual(valuesOf(summary, DOWNTIME), [
    ["Total", "3.5"],
    ["2026-12-06 × Day", ""],
    ["2026-12-06 × Night", "0"],
    ["2026-12-07 × Day", "3"],
    ["2026-12-07 × Night", "0.5"],
    ["2026-12-08 × Day", "0"],
    ["2026-12-08 × Night", ""],
  ]);
  const cell = (group: string) => summary.find((row) => row.Group === group);
  assert.equal(cell("2026-12-06 × Day")?.Exclusions, "Shift not running");
  assert.equal(cell("2026-12-08 × Night")?.Exclusions, "Not reached yet");
  assert.equal(cell("2026-12-07 × Day")?.Records, "2");
});

it("tells a shift before the site's records from one with no stops", () => {
  const { table } = exported(
    { options: heatmap },
    { stops: [], recorded_from: at("08T06:00") },
  );
  assert.ok(table?.kind === "table");
  assert.deepEqual(table.rows.slice(1), [
    ["2026-12-07", "Before Hum’s records begin", "Before Hum’s records begin"],
    ["2026-12-08", "0 h", "Not reached yet"],
  ]);
});

it("names time outside every shift, and says when shifts share time", () => {
  const none = exported(
    { options: heatmap },
    { calendar: { time_zone: ZONE, shift_runs: [] } },
  );
  assert.ok(none.table?.kind === "table");
  assert.deepEqual(none.table.columns, ["Date", "Outside every shift"]);
  assert.deepEqual(none.table.rows, [
    ["2026-12-07", "3.5 h"],
    ["2026-12-08", "0 h"],
  ]);

  const relief = run(3, "Relief", "07", "07T08:00", "07T16:00");
  const shared = exported(
    { options: heatmap },
    { calendar: { time_zone: ZONE, shift_runs: [...shift_runs, relief] } },
  );
  const said =
    "Some shifts overlap, so the days and shifts add up to 3 h more than the total";
  assert.ok(shared.text.includes("Total · 3.5 h"));
  assert.ok(shared.text.includes(said));
  const total = shared.summary.find((row) => row.Measure === DOWNTIME);
  assert.deepEqual(
    [total?.Value, total?.["How this is counted"]],
    ["3.5", said],
  );
});

it("lists a heatmap of many shifts down the page, with every cell", () => {
  const many = Array.from({ length: 7 }, (_, n) =>
    run(n, `Shift ${n}`, "07", "07T06:00", "07T18:00"),
  );
  const { table } = exported(
    { options: heatmap },
    { calendar: { time_zone: ZONE, shift_runs: many } },
  );
  assert.ok(table?.kind === "table");
  assert.deepEqual(table.columns, ["Date", "Shift", "Value"]);
  assert.equal(table.rows.length, 16);
  assert.deepEqual(table.rows[0], ["2026-12-07", "Shift 0", "3 h"]);
});

it("exports a Pareto's causes and shares, counting shared time once", () => {
  const { summary, detail, text, table } = exported({ options: pareto });
  assert.deepEqual(table, {
    kind: "table",
    columns: [
      "Cause",
      "Asset downtime",
      "Share of downtime",
      "Cumulative share",
    ],
    rows: [
      ["Jam", "2.5 h", "71.4%", "71.4%"],
      [OTHER_LABEL, "1.5 h", "42.9%", "85.7%"],
      ["No cause recorded", "0.5 h", "14.3%", "100%"],
    ],
  });
  const said =
    "Some stops overlap, so the causes add up to 1 h more than the total";
  assert.ok(text.includes("Total · 3.5 h"));
  assert.ok(text.includes(said));
  assert.deepEqual(valuesOf(summary, DOWNTIME), [
    ["Total", "3.5"],
    ["Jam", "2.5"],
    [OTHER_LABEL, "1.5"],
    ["No cause recorded", "0.5"],
  ]);
  assert.deepEqual(valuesOf(summary, "Chart figures · Cumulative share"), [
    ["Jam", "71.4"],
    [OTHER_LABEL, "85.7"],
    ["No cause recorded", "100"],
  ]);
  const shared =
    "Overlaps another stop of this asset, so their shared time counts once in the total";
  assert.deepEqual(
    detail.map((row) => [
      row["Work order"],
      row.Cause,
      row["Length (hours)"],
      row.Note,
    ]),
    [
      ["WO-3", "No cause recorded", "0.5", ""],
      ["WO-1", "Jam", "2.5", shared],
      ["WO-2", OTHER_LABEL, "1.5", shared],
    ],
  );
  assert.ok(!JSON.stringify([summary, detail, text, table]).includes(TYPED));
});

it("lists stops that add up to each Pareto cause, within the dates and under its name", () => {
  const { summary, detail } = exported(
    { options: pareto },
    {
      stops: [
        stop(1, { key: "jam", text: "Jam" }, "06T20:00", "07T01:00"),
        stop(2, { key: "seal", text: "=1+1" }, "06T21:00", "06T23:00"),
        stop(3, { key: "seal", text: "=1+1" }, "07T03:00", "07T04:00"),
        stop(4, { key: "jam", text: "Jammed" }, "08T07:00", "08T09:00"),
      ],
    },
  );
  assert.deepEqual(
    detail.map((row) => row["Work order"]),
    ["WO-4", "WO-3", "WO-1"],
  );
  const hours = new Map<string, number>();
  for (const { Cause: cause = "", "Length (hours)": length } of detail)
    hours.set(cause, (hours.get(cause) ?? 0) + Number(length));
  assert.deepEqual(
    [...hours].map(([cause, sum]) => [cause, String(sum)]),
    valuesOf(summary, DOWNTIME).slice(1),
  );
  assert.deepEqual([...hours.keys()], ["Jammed", "'=1+1"]);
});

it("keeps one detail row for each spell of downtime in an undivided chart", () => {
  const { detail } = exported({});
  assert.deepEqual(
    detail.map((row) => [row["Work order"], row.Cause, row["Length (hours)"]]),
    [
      ["WO-3", "No cause recorded", "0.5"],
      ["WO-1, WO-2", `Jam, ${OTHER_LABEL}`, "3"],
    ],
  );
});

it("says a stop was still open when it restarted after the report's time", () => {
  const jam = { key: "jam", text: "Jam" };
  const answer = {
    stops: [
      stop(1, jam, "08T07:00", "08T08:00"),
      stop(2, jam, "08T09:00", "08T14:00"),
      stop(3, null, "08T11:00", "08T12:00", CAPPER.id),
    ],
  };
  for (const over of [{ options: pareto }, {}])
    assert.deepEqual(
      exported(over, answer).detail.map((row) => [
        row["Work order"],
        row["Length (hours)"],
        row.Note,
      ]),
      [
        ["WO-3", "1", ""],
        ["WO-2", "3", "Still stopped"],
        ["WO-1", "1", ""],
      ],
    );
});

it("keeps the whole total when a Pareto shows only its top causes", () => {
  const { summary, text, table } = exported({
    options: { ...pareto, limit: { keep: "top", count: 1 } },
  });
  assert.ok(table?.kind === "table");
  assert.deepEqual(table.rows, [["Jam", "2.5 h", "71.4%", "71.4%"]]);
  assert.ok(text.includes("Total · 3.5 h"));
  assert.ok(text.includes("2 groups not shown · 2 h"));
  assert.deepEqual(valuesOf(summary, DOWNTIME), [
    ["Total", "3.5"],
    ["Jam", "2.5"],
    ["2 groups not shown", "2"],
  ]);
});

it("says there is no data instead of zero for days before the records", () => {
  for (const options of [heatmap, pareto]) {
    const { summary, text } = exported(
      { options },
      { stops: [], recorded_from: null },
    );
    assert.ok(text.includes("Total · No data"));
    const total = summary.find((row) => row.Measure === DOWNTIME);
    assert.deepEqual([total?.Value, total?.Exclusions], ["", "No data"]);
  }
});

it("exports only the filtered asset's downtime, and names the filter", () => {
  const { summary, detail, text, table } = exported(
    { options: pareto, filters: { asset: FILLER.id } },
    {
      stops: [
        ...stops,
        stop(
          4,
          { key: "seal", text: "Seal" },
          "08T07:00",
          "08T09:00",
          CAPPER.id,
        ),
      ],
    },
  );
  const drawn = summary.filter((row) => row.Measure === DOWNTIME);
  assert.equal(drawn[0]?.Value, "3.5");
  for (const row of drawn)
    assert.deepEqual(
      [row.Covers, row.Filters],
      ["Filtered", "Asset: AST-1 Filler"],
    );
  assert.doesNotMatch(
    JSON.stringify([summary, detail, text, table]),
    /Seal|Capper|WO-4/,
  );
});

it("names a pivot's missing causes and shifts for what they are", () => {
  const pivot = {
    rows: ["cause"],
    columns: ["shift"],
    measures: ["downtime"],
    sort: null,
    limit: null,
  } as const;
  const measure = "Pivot table · Asset downtime";
  const { summary, table } = exported({ pivot });
  const values = new Map(
    summary
      .filter((row) => row.Measure === measure)
      .map((row) => [row.Group, row.Value]),
  );
  assert.equal(values.get("Total × Total"), "3.5");
  assert.equal(values.get("Total × Day"), "3");
  assert.equal(values.get("No cause recorded × Night"), "0.5");
  assert.ok(table?.kind === "table");
  assert.deepEqual(table.columns, ["Group", "Total", "Day", "Night"]);

  const off = exported(
    { pivot },
    { calendar: { time_zone: ZONE, shift_runs: [] } },
  );
  assert.ok(off.table?.kind === "table");
  assert.deepEqual(off.table.columns, [
    "Group",
    "Total",
    "Outside every shift",
  ]);
});

it("says how far a pivot's causes, shifts and days add up past their totals", () => {
  const settings = {
    rows: [],
    columns: [],
    measures: ["downtime"],
    sort: null,
    limit: null,
  } as const;
  const relief = run(3, "Relief", "07", "07T08:00", "07T16:00");
  const early = run(4, "Early", "08", "07T22:00", "08T06:00");
  const past = (groups: string, cause: string, hours: string) =>
    `Some ${cause} overlap, so the ${groups} add up to ${hours} h more than the totals they are part of`;
  const top = { keep: "top", count: 1, measure: "downtime" } as const;
  const bottom = { ...top, keep: "bottom" } as const;
  const cases: [
    Partial<NonNullable<ReportReliabilityChart["pivot"]>>,
    typeof shift_runs,
    string[],
  ][] = [
    [{ rows: ["asset"], columns: ["shift"] }, [], []],
    [{ rows: ["cause"] }, [], [past("causes", "stops", "1")]],
    [{ rows: ["cause"], limit: top }, [], [past("causes", "stops", "1")]],
    [{ rows: ["cause"], limit: bottom }, [], [past("causes", "stops", "1")]],
    [
      { rows: ["shift"], limit: bottom },
      [relief],
      [past("shifts", "shifts", "3")],
    ],
    [
      { rows: ["cause"], columns: ["shift"] },
      [relief],
      [past("causes", "stops", "1"), past("shifts", "shifts", "3")],
    ],
    [
      { rows: ["shift", "cause"] },
      [relief],
      [past("shifts", "shifts", "3"), past("causes", "stops", "2")],
    ],
    [{ columns: ["day"] }, [early], [past("days", "shifts", "0.5")]],
  ];
  for (const [over, more, said] of cases) {
    const { summary, text } = exported(
      { pivot: { ...settings, ...over } },
      { calendar: { time_zone: ZONE, shift_runs: [...shift_runs, ...more] } },
    );
    assert.deepEqual(
      text.filter((each) => /overlap/.test(each)),
      said,
    );
    const [total, ...rest] = summary.filter(
      (row) => row.Measure === "Pivot table · Asset downtime",
    );
    assert.deepEqual(
      [total?.Value, total?.["How this is counted"]],
      ["3.5", said.join("; ")],
    );
    assert.ok(rest.every((row) => row["How this is counted"] === ""));
  }
});

it("exports a downtime line day by day", () => {
  const options = newReportChartOptions(chart, "line");
  const { summary, table } = exported({ options });
  assert.deepEqual(table, {
    kind: "table",
    columns: ["Group", "Asset downtime"],
    rows: [
      ["2026-12-07", "3.5 h"],
      ["2026-12-08", "0 h"],
    ],
  });
  assert.deepEqual(valuesOf(summary, DOWNTIME), [
    ["2026-12-07", "3.5"],
    ["2026-12-08", "0"],
  ]);
});
