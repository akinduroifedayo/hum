import assert from "node:assert/strict";
import { it } from "node:test";
import { untranslatedWords } from "@hum/i18n";
import { forReader } from "@hum/i18n/server";
import { nodeLabelFonts } from "@hum/labels/node-fonts";
import { reportPdf } from "@hum/labels/report-pdf";
import {
  isReportReliabilityChart,
  newReportChart,
  newReportChartOptions,
  pmDay,
  type ReportReliabilityChart,
  type ReportReliabilityResult,
  reportReliabilityResult,
} from "@hum/session";
import { resolveReportDates } from "@hum/session/report-period";
import {
  downtimeReadingWithin,
  type ReliabilityShiftRun,
  type ReliabilityStop,
  reliabilityPeriods,
} from "@hum/session/report-reliability";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import {
  type ReportExportInput,
  reportDetailCsv,
  reportPdfContent,
  reportSummaryCsv,
} from "../src/report-export-content.ts";

const id = (n: number) =>
  `50000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const RECORDED = "2026-01-01T00:00:00.000Z";
const FILLER = { id: id(31), code: "AST-1", name: "Filler" };
const CAPPER = { id: id(32), code: "AST-2", name: "Capper" };
const OUTSIDE = "Outside every shift";
const SHIFT_COLUMNS = [
  "Shift",
  "Shift day",
  "Exact start (UTC)",
  "Exact end (UTC)",
];
const STOP_OVERLAPS =
  "Overlaps another stop of this asset, so their shared time counts once in the total";
const SHIFT_OVERLAPS =
  "Overlaps another shift of this stop, so their shared time counts once in the total";

const at = (time: string) => `2026-12-${time}:00.000Z`;
const stop = (
  n: number,
  stopped_at: string,
  restarted_at: string | null,
  over: Partial<ReliabilityStop> = {},
): ReliabilityStop => ({
  id: id(100 + n),
  asset_id: FILLER.id,
  work_order: { id: id(200 + n), code: `WO-${n}` },
  stopped_at,
  restarted_at,
  cause: { key: "jam", text: "Jam" },
  ...over,
});
const run = (
  n: number,
  name: string,
  day: string,
  from: string,
  to: string,
): ReliabilityShiftRun => ({ shift: { id: id(50 + n), name }, day, from, to });

const stops = [
  stop(1, at("06T20:00"), at("07T01:00")),
  stop(2, at("07T15:00"), at("07T19:00")),
  stop(3, at("07T17:00"), at("07T17:30"), { cause: null }),
  stop(4, at("07T23:00"), at("08T07:00")),
  stop(5, at("08T05:00"), null, { asset_id: CAPPER.id }),
];
const shift_runs = [
  run(1, "Day", "2026-12-07", at("07T06:00"), at("07T18:00")),
  run(1, "Day", "2026-12-08", at("08T06:00"), at("08T18:00")),
  run(2, "Relief", "2026-12-07", at("07T16:00"), at("07T22:00")),
  run(3, "Night", "2026-12-06", at("06T18:00"), at("07T06:00")),
];

const blank = newReportChart(id(9), "downtime");
assert.ok(isReportReliabilityChart(blank));
const chart: ReportReliabilityChart = blank;
const heatmap = newReportChartOptions(chart, "heatmap");
const pareto = newReportChartOptions(chart, "pareto");
const pivotOf = (
  over: Partial<NonNullable<ReportReliabilityChart["pivot"]>>,
): Partial<ReportReliabilityChart> => ({
  pivot: {
    rows: [],
    columns: [],
    measures: ["downtime"],
    sort: null,
    limit: null,
    ...over,
  },
});

interface Facts {
  stops: ReliabilityStop[];
  shift_runs: ReliabilityShiftRun[] | null;
  from: string;
  to: string;
  as_of: string;
  zone: string;
}
const FACTS: Facts = {
  stops,
  shift_runs,
  from: "2026-12-07",
  to: "2026-12-08",
  as_of: at("08T12:00"),
  zone: "Etc/UTC",
};

function made(
  over: Partial<ReportReliabilityChart>,
  facts: Partial<Facts> = {},
): ReportReliabilityResult {
  const { from, to, as_of, zone, ...given } = { ...FACTS, ...facts };
  const said = { metric: "How stops are counted", target: null };
  return reportReliabilityResult(
    { ...chart, dates: { kind: "fixed", from, to }, ...over },
    {
      site_id: id(1),
      as_of,
      recorded_from: RECORDED,
      ...reliabilityPeriods(
        { from: pmDay(from), to: pmDay(to) },
        new Date(as_of),
        zone,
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
      stops: given.stops,
      ...(given.shift_runs && {
        calendar: { time_zone: zone, shift_runs: given.shift_runs },
      }),
    },
  );
}

const input = (
  results: ReportReliabilityResult[],
  timeZone = FACTS.zone,
): ReportExportInput => ({
  organisation: "Example Foods Ltd",
  site: "Example Bottling 1",
  timeZone,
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
  results,
  names: new Map([[FILLER.id, "AST-1 Filler"]]),
  at: new Date(FACTS.as_of),
});

type Row = Record<string, string>;

function linesOf(csv: string): string[][] {
  const cell = /"((?:[^"]|"")*)"(,|\r\n)/y;
  cell.lastIndex = 1;
  const lines: string[][] = [];
  let line: string[] = [];
  while (cell.lastIndex < csv.length) {
    const found = cell.exec(csv);
    assert.ok(found, "a cell is not quoted");
    const [, text = "", end] = found;
    line.push(text.replaceAll('""', '"'));
    if (end === ",") continue;
    lines.push(line);
    line = [];
  }
  return lines;
}
function rowsOf(csv: string): Row[] {
  const [head = [], ...rest] = linesOf(csv);
  assert.equal(new Set(head).size, head.length);
  return rest.map((cells) => {
    assert.equal(cells.length, head.length);
    return Object.fromEntries(head.map((name, n) => [name, cells[n] ?? ""]));
  });
}
const detailOf = (result: ReportReliabilityResult, zone?: string) =>
  rowsOf(reportDetailCsv(input([result], zone)));
const headOf = (results: ReportReliabilityResult[]) =>
  linesOf(reportDetailCsv(input(results)))[0] ?? [];

/** Hours a reader gets from the file alone, one asset's shared time once. */
function rebuiltHours(rows: readonly Row[]): number {
  let ms = 0;
  for (const asset of new Set(rows.map((row) => row.Asset))) {
    let reached = Number.NEGATIVE_INFINITY;
    const spans = rows
      .filter((row) => row.Asset === asset)
      .map((row) => ({
        from: Date.parse(row["Exact start (UTC)"] ?? ""),
        to: Date.parse(row["Exact end (UTC)"] ?? ""),
      }))
      .sort((a, b) => a.from - b.from);
    for (const { from, to } of spans) {
      ms += Math.max(0, to - Math.max(from, reached));
      reached = Math.max(reached, to);
    }
  }
  return ms / 3_600_000;
}

function assertHeatmapRebuilds(result: ReportReliabilityResult) {
  const detail = detailOf(result);
  const cells = rowsOf(reportSummaryCsv(input([result]))).filter(
    (row) => row.Measure === "Chart figures · Asset downtime",
  );
  const [total, ...rest] = cells;
  assert.equal(rebuiltHours(detail), Number(total?.Value));
  const groupOf = (row: Row) => `${row["Shift day"]} × ${row.Shift}`;
  for (const cell of rest)
    assert.equal(
      rebuiltHours(detail.filter((row) => groupOf(row) === cell.Group)),
      Number(cell.Value),
      cell.Group,
    );
  const groups = new Set(rest.map((row) => row.Group));
  assert.ok(detail.every((row) => groups.has(groupOf(row))));
  return { total: total?.Value, detail };
}

const partOf = (row: Row) => [
  row.Shift,
  row["Shift day"],
  row["Exact start (UTC)"],
  row["Exact end (UTC)"],
  row["Length (hours)"],
  row.Note,
];

it("rebuilds every heatmap cell and the total from the detail rows", () => {
  const { total, detail } = assertHeatmapRebuilds(made({ options: heatmap }));
  assert.equal(total, "20");
  const summed = detail.reduce(
    (sum, row) => sum + Number(row["Length (hours)"]),
    0,
  );
  assert.ok(summed > 20);
});

it("cuts a stop at each shift, the dates and the time of the data", () => {
  const detail = detailOf(made({ options: heatmap }));
  const partsOf = (order: string) =>
    detail.filter((row) => row["Work order"] === order).map(partOf);
  assert.deepEqual(partsOf("WO-1"), [
    ["Night", "2026-12-06", at("07T00:00"), at("07T01:00"), "1", ""],
  ]);
  const shared = `${STOP_OVERLAPS}; ${SHIFT_OVERLAPS}`;
  assert.deepEqual(partsOf("WO-2"), [
    ["Day", "2026-12-07", at("07T15:00"), at("07T18:00"), "3", shared],
    ["Relief", "2026-12-07", at("07T16:00"), at("07T19:00"), "3", shared],
  ]);
  assert.deepEqual(partsOf("WO-4"), [
    [OUTSIDE, "2026-12-07", at("07T23:00"), at("08T00:00"), "1", ""],
    [OUTSIDE, "2026-12-08", at("08T00:00"), at("08T06:00"), "6", ""],
    ["Day", "2026-12-08", at("08T06:00"), at("08T07:00"), "1", ""],
  ]);
  assert.deepEqual(partsOf("WO-5"), [
    [OUTSIDE, "2026-12-08", at("08T05:00"), at("08T06:00"), "1", ""],
    ["Day", "2026-12-08", at("08T06:00"), at("08T12:00"), "6", "Still stopped"],
  ]);
});

it("ends a stop that restarted after the data at the time of the data", () => {
  const result = made(
    { options: heatmap },
    { stops: [stop(1, at("08T10:00"), at("08T14:00"))] },
  );
  assert.deepEqual(detailOf(result).map(partOf), [
    ["Day", "2026-12-08", at("08T10:00"), at("08T12:00"), "2", "Still stopped"],
  ]);
});

it("keeps to the days a result was cut to", () => {
  const whole = made({ options: heatmap });
  const cut = {
    ...whole,
    reliability: downtimeReadingWithin(
      whole.reliability,
      "2026-12-07",
      "2026-12-07",
    ),
  };
  const { total, detail } = assertHeatmapRebuilds(cut);
  assert.equal(total, "6");
  for (const row of detail) {
    assert.ok((row["Exact start (UTC)"] ?? "") >= at("07T00:00"));
    assert.ok((row["Exact end (UTC)"] ?? "") <= at("08T00:00"));
    assert.doesNotMatch(row.Note ?? "", /Still stopped/);
  }
});

it("tells the repeated hour apart when the clocks go back, to the second", () => {
  const result = made(
    { options: heatmap },
    {
      zone: "Europe/Berlin",
      from: "2026-10-25",
      to: "2026-10-25",
      stops: [stop(1, "2026-10-25T00:30:00.000Z", "2026-10-25T01:30:15.000Z")],
      shift_runs: [
        run(
          3,
          "Night",
          "2026-10-24",
          "2026-10-24T20:00:00.000Z",
          "2026-10-25T05:00:00.000Z",
        ),
      ],
    },
  );
  const [row] = detailOf(result, "Europe/Berlin");
  assert.ok(row);
  assert.equal(row["From (Europe/Berlin)"], "25 Oct 2026, 02:30");
  assert.equal(row["To (Europe/Berlin)"], "25 Oct 2026, 02:30");
  assert.deepEqual(partOf(row), [
    "Night",
    "2026-10-24",
    "2026-10-25T00:30:00.000Z",
    "2026-10-25T01:30:15.000Z",
    "1",
    "",
  ]);
});

it("rebuilds a pivot's shifts for its filtered asset, and names no other", () => {
  for (const over of [
    pivotOf({ rows: ["shift"] }),
    pivotOf({ rows: ["cause"], columns: ["shift"] }),
  ]) {
    const result = made({ ...over, filters: { asset: FILLER.id } });
    const detail = detailOf(result);
    const hours = (shift: string) =>
      rebuiltHours(detail.filter((row) => row.Shift === shift));
    const across = (over.pivot?.columns.length ?? 0) > 0;
    const values = new Map(
      rowsOf(reportSummaryCsv(input([result])))
        .filter((row) => row.Measure === "Pivot table · Asset downtime")
        .map((row) => [row.Group, Number(row.Value)]),
    );
    for (const shift of ["Day", "Relief", "Night", OUTSIDE])
      assert.equal(
        hours(shift),
        values.get(across ? `Total × ${shift}` : shift),
        shift,
      );
    assert.equal(rebuiltHours(detail), 13);
    assert.doesNotMatch(JSON.stringify(detail), /Capper|WO-5/);
  }
});

it("leaves every other stop chart's columns and rows as they were", () => {
  const plain = made({});
  const others = [
    plain,
    made({ options: pareto }),
    made({ options: newReportChartOptions(chart, "line") }),
    made(pivotOf({ rows: ["cause"] })),
    made(pivotOf({ rows: ["asset"], columns: ["day"] })),
  ];
  const head = headOf([plain]);
  assert.equal(head.at(-1), "Cause");
  for (const result of others) {
    assert.deepEqual(headOf([result]), head);
    const orders = detailOf(result).map((row) => row["Work order"]);
    assert.equal(new Set(orders).size, orders.length);
  }

  const mixed = [plain, made({ options: heatmap })];
  assert.deepEqual(headOf(mixed), [...head, ...SHIFT_COLUMNS]);
  const alone = detailOf(plain);
  const beside = rowsOf(reportDetailCsv(input(mixed))).slice(0, alone.length);
  const empty = Object.fromEntries(SHIFT_COLUMNS.map((name) => [name, ""]));
  assert.deepEqual(
    beside,
    alone.map((row) => ({ ...row, ...empty })),
  );
});

it("keeps one row for each stop when a run was saved without its shifts", () => {
  const result = made({ options: heatmap }, { shift_runs: null });
  assert.ok(!headOf([result]).includes("Shift"));
  assert.deepEqual(
    detailOf(result)
      .map((row) => row["Work order"])
      .sort(),
    ["WO-1", "WO-2", "WO-3", "WO-4", "WO-5"],
  );
});

it("says a shift chart has no records under its own columns", () => {
  const [row, ...rest] = detailOf(made({ options: heatmap }, { stops: [] }));
  assert.deepEqual(rest, []);
  assert.equal(row?.Note, "No matching records");
  assert.deepEqual(
    SHIFT_COLUMNS.map((name) => row?.[name]),
    ["", "", "", ""],
  );
});

it("never lets a spreadsheet run a shift's name", () => {
  const names = ["=1+1", '@SUM("A1"),2'];
  const runs = names.map((name, n) =>
    run(n, name, "2026-12-07", at("07T06:00"), at("07T18:00")),
  );
  const detail = detailOf(
    made(
      { options: heatmap },
      {
        stops: [stop(1, at("07T08:00"), at("07T09:00"))],
        shift_runs: runs,
      },
    ),
  );
  assert.deepEqual(
    detail.map((row) => row.Shift),
    names.map((name) => `'${name}`),
  );
});

async function printed(result: ReportReliabilityResult): Promise<string> {
  const pdf = await getDocument({
    data: new Uint8Array(
      await reportPdf({
        ...reportPdfContent(input([result])),
        fonts: await nodeLabelFonts(),
      }),
    ),
    verbosity: 0,
  }).promise;
  const { items } = await (await pdf.getPage(1)).getTextContent();
  await pdf.loadingTask.destroy();
  return items
    .map((item) => ("str" in item ? item.str : ""))
    .join(" ")
    .replace(/\s+/g, " ");
}

it("tells a shift named like the time outside every shift from that time", async () => {
  const result = made(
    { options: heatmap },
    {
      zone: "Europe/Berlin",
      from: "2026-10-25",
      to: "2026-10-25",
      stops: [stop(1, "2026-10-25T06:00:00.000Z", "2026-10-25T08:00:00.000Z")],
      shift_runs: [
        run(
          1,
          OUTSIDE,
          "2026-10-25",
          "2026-10-25T07:30:00.000Z",
          "2026-10-25T15:30:00.000Z",
        ),
      ],
    },
  );
  const { total, detail } = assertHeatmapRebuilds(result);
  assert.equal(total, "2");
  assert.deepEqual(
    detail.map((row) => [row.Shift, row["Length (hours)"]]),
    [
      [OUTSIDE, "1.5"],
      [`${OUTSIDE} (shift 1)`, "0.5"],
    ],
  );
  const text = await printed(result);
  const table = `Date ${OUTSIDE} (shift 1) ${OUTSIDE} 2026-10-25 0.5 h 1.5 h`;
  assert.ok(text.includes(table), text);
});

it("numbers shifts that share a name the same way in every file", () => {
  const facts = {
    stops: [stop(1, at("07T08:00"), at("07T14:30"))],
    shift_runs: [
      run(1, "Day", "2026-12-07", at("07T08:00"), at("07T09:00")),
      run(2, "day", "2026-12-07", at("07T09:00"), at("07T11:00")),
      run(3, "Day (shift 1)", "2026-12-07", at("07T11:00"), at("07T14:00")),
      run(4, "Total", "2026-12-07", at("07T14:00"), at("07T14:30")),
    ],
  };
  assertHeatmapRebuilds(made({ options: heatmap }, facts));

  const result = made(pivotOf({ rows: ["shift"] }), facts);
  const hours = [
    ["Day (shift 2)", "1"],
    ["day (shift 3)", "2"],
    ["Day (shift 1)", "3"],
    ["Total (shift 1)", "0.5"],
  ];
  assert.deepEqual(
    detailOf(result).map((row) => [row.Shift, row["Length (hours)"]]),
    hours,
  );
  assert.deepEqual(
    rowsOf(reportSummaryCsv(input([result])))
      .filter((row) => row.Measure === "Pivot table · Asset downtime")
      .map((row) => [row.Group, row.Value]),
    [["Total", "6.5"], ...hours],
  );
  const table = reportPdfContent(input([result])).blocks.findLast(
    (block) => block.kind === "table",
  );
  assert.ok(table?.kind === "table");
  assert.deepEqual(
    table.rows.map(([group]) => group),
    ["Total", ...hours.map(([shift]) => shift)],
  );
});

it("tells apart names that differ only by what a file drops or adds", () => {
  const names = ["Night", "Night\u200b", "=1+1", "'=1+1"];
  const detail = detailOf(
    made(
      { options: heatmap },
      {
        stops: [stop(1, at("07T08:00"), at("07T09:00"))],
        shift_runs: names.map((name, n) =>
          run(n, name, "2026-12-07", at("07T06:00"), at("07T18:00")),
        ),
      },
    ),
  );
  const shown = detail.map((row) => row.Shift?.replace(/\p{Cf}/gu, ""));
  assert.equal(shown.length, names.length);
  assert.equal(new Set(shown).size, names.length);
});

it("keeps one name for a shift across the periods a chart compares", () => {
  const over = { options: heatmap };
  const current = made(over, {
    stops: [stop(1, at("07T08:00"), at("07T09:00"))],
    shift_runs: [run(1, "Day", "2026-12-07", at("07T06:00"), at("07T18:00"))],
  });
  const previous = made(over, {
    from: "2026-11-07",
    to: "2026-11-08",
    stops: [stop(2, "2026-11-07T08:00:00.000Z", "2026-11-07T09:00:00.000Z")],
    shift_runs: [
      run(
        2,
        "Day",
        "2026-11-07",
        "2026-11-07T06:00:00.000Z",
        "2026-11-07T18:00:00.000Z",
      ),
    ],
  });
  const dates = resolveReportDates(
    {
      period: { kind: "to_date", unit: "month" },
      comparison: { kind: "matched_elapsed" },
    },
    { time_zone: "UTC", now: new Date(FACTS.as_of) },
  );
  const compared = { ...current, period: { dates, previous } };
  const expected = ["2026-12-07 × Day (shift 1)", "2026-11-07 × Day (shift 2)"];
  assert.deepEqual(
    detailOf(compared).map((row) => `${row["Shift day"]} × ${row.Shift}`),
    expected,
  );
  assert.deepEqual(
    rowsOf(reportSummaryCsv(input([compared])))
      .filter((row) => row.Group?.includes(" × ") && row.Value === "1")
      .map((row) => row.Group),
    expected,
  );
});

it("takes the shift columns and overlap note from the catalogs", () => {
  const result = made({ options: heatmap });
  const lines = forReader("pseudo", () =>
    linesOf(reportDetailCsv(input([result]))),
  );
  const [head = [], ...rows] = lines;
  const note = head.length - SHIFT_COLUMNS.length - 3;
  const words = [...head, ...rows.map((row) => row[note] ?? "")]
    .join("\n")
    .replaceAll(FACTS.zone, " ");
  assert.deepEqual(untranslatedWords(words), []);
});
