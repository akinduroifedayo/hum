import assert from "node:assert/strict";
import { it } from "node:test";
import { untranslatedWords } from "@hum/i18n";
import { forReader } from "@hum/i18n/server";
import {
  type BacklogOrder,
  groupReportChart,
  newReportChart,
  type PmComplianceCycle,
  type ReportChart,
  type ReportResult,
  reportBacklogResult,
  reportComplianceResult,
  showReportChartAs,
} from "@hum/session";
import {
  type ReportExportInput,
  reportDetailCsv,
  reportPdfContent,
  reportSummaryCsv,
} from "../src/report-export-content.ts";

const id = (n: number) =>
  `30000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const FILLER = { id: id(31), code: "AST-1", name: "Filler" };
const AS_OF = "2026-12-22T08:00:00.000Z";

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
  locations: [{ id: id(3), code: "LOC-3", name: "Line 3" }],
  assigned: [],
  ...over,
});
const cycle = (
  n: number,
  outcome: PmComplianceCycle["outcome"],
): PmComplianceCycle => ({
  pm: {
    id: id(200 + n),
    number: `PM-${n}`,
    name: "Sample plan",
    kind: "asset",
    mode: "fixed",
  },
  asset: FILLER,
  crew: null,
  cycle: 1,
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

function ofBacklog(chart: ReportChart, orders: BacklogOrder[]): ReportResult {
  assert.ok(chart.measure !== "pm_compliance");
  return reportBacklogResult(chart, {
    state: "available",
    site_id: id(1),
    as_of: AS_OF,
    definition: "How Backlog is counted",
    orders,
  });
}
function ofCycles(
  chart: ReportChart,
  cycles: PmComplianceCycle[],
): ReportResult {
  assert.ok(chart.measure === "pm_compliance");
  return reportComplianceResult(chart, AS_OF, {
    range: { from: "2026-11-23", to: "2026-12-22", today: "2026-12-22" },
    definition: {
      metric: "On time over due",
      target: "Target: at least 5%.",
      route: "Per stop",
    },
    cycles,
  });
}

const input = (
  results: ReportResult[],
  over: Partial<ReportExportInput> = {},
): ReportExportInput => ({
  organisation: "Example Foods Ltd",
  site: "Example Bottling 1",
  timeZone: "Europe/Berlin",
  target: null,
  name: "Weekly review",
  pages: undefined,
  results,
  names: new Map(),
  at: new Date(AS_OF),
  ...over,
});

/** Reads a whole file one quoted cell at a time, so a stray quote or comma fails. */
function rowsOf(csv: string): Record<string, string>[] {
  assert.ok(csv.startsWith("\uFEFF") && csv.endsWith("\r\n"));
  const cell = /"((?:[^"]|"")*)"(,|\r\n)/y;
  cell.lastIndex = 1;
  const lines: string[][] = [];
  let line: string[] = [];
  while (cell.lastIndex < csv.length) {
    const from = cell.lastIndex;
    const found = cell.exec(csv);
    assert.ok(found, `no quoted cell at ${from}`);
    const [, text = "", end] = found;
    line.push(text.replaceAll('""', '"'));
    if (end === ",") continue;
    lines.push(line);
    line = [];
  }
  const [head = [], ...rest] = lines;
  return rest.map((cells) => {
    assert.equal(cells.length, head.length);
    return Object.fromEntries(head.map((name, n) => [name, cells[n] ?? ""]));
  });
}
const pdfText = (from: ReportExportInput) =>
  reportPdfContent(from)
    .blocks.map((block) => ("text" in block ? block.text : ""))
    .join("\n");

it("quotes every cell and never lets a spreadsheet run one", () => {
  const chart = newReportChart(id(9), "backlog_count");
  const titles = [
    '=HYPERLINK("https://example.test")',
    "+1",
    "-1",
    "@SUM(A1)",
    " =1+1",
    'Say "stop", then\nwait',
  ];
  const orders = titles.map((title, n) => order(n, { title }));
  const rows = rowsOf(reportDetailCsv(input([ofBacklog(chart, orders)])));
  const safe = titles.map((title, n) => (n < 5 ? `'${title}` : title));
  assert.deepEqual(rows.map((row) => row.Title).sort(), safe.sort());
  const [named] = rowsOf(
    reportSummaryCsv(input([ofBacklog(chart, [])], { name: "=1+1" })),
  );
  assert.equal(named?.Report, "'=1+1");
});

it("exports only the filtered records, and says what they are filtered to", () => {
  const chart = newReportChart(id(9), "backlog_count");
  assert.ok(chart.measure === "backlog_count");
  const filtered = {
    ...chart,
    filters: { ...chart.filters, asset: FILLER.id, priority: "3" },
  };
  const from = input(
    [
      ofBacklog(filtered, [
        order(1),
        order(2, { asset: null }),
        order(3, { priority: 1 }),
      ]),
    ],
    { names: new Map([[FILLER.id, "AST-1 Filler"]]), target: 90 },
  );
  const [total] = rowsOf(reportSummaryCsv(from));
  assert.ok(total);
  assert.equal(total.Value, "1");
  assert.equal(total.Covers, "Filtered");
  assert.equal(total.Filters, "Asset: AST-1 Filler; Priority: P3");
  assert.equal(total.Target, "Targets apply to the whole site");
  assert.deepEqual(
    rowsOf(reportDetailCsv(from)).map((row) => row["Work order"]),
    ["WO-1"],
  );
});

it("lists what a figure leaves out, and marks it as not counted", () => {
  const hours = ofBacklog(newReportChart(id(8), "backlog_hours"), [
    order(1),
    order(2, { estimated_hours: null }),
  ]);
  const rate = ofCycles(newReportChart(id(9), "pm_compliance"), [
    cycle(1, "on_time"),
    cycle(2, "late"),
    cycle(3, "paused"),
  ]);
  const from = input([hours, rate]);
  const [work, plans] = rowsOf(reportSummaryCsv(from));
  assert.ok(work && plans);
  assert.deepEqual(
    [work.Value, work.Records, work["Records counted"], work.Exclusions],
    [
      "2",
      "2",
      "1",
      "1 work order has no estimate and is left out of the hours",
    ],
  );
  assert.deepEqual(
    [plans.Value, plans.Unit, plans.Records, plans["Records counted"]],
    ["50", "Percent", "3", "2"],
  );
  assert.deepEqual([plans.From, plans.To], ["2026-11-23", "2026-12-22"]);
  assert.equal(plans.Exclusions, "1 paused or switched-off cycle is left out");
  const counted = rowsOf(reportDetailCsv(from)).map((row) => [
    row["Work order"] || row.PM,
    row["Counted in the figure"],
  ]);
  assert.deepEqual(counted.sort(), [
    ["PM-1 Sample plan", "Yes"],
    ["PM-2 Sample plan", "Yes"],
    ["PM-3 Sample plan", "No"],
    ["WO-1", "Yes"],
    ["WO-2", "No"],
  ]);
});

it("judges only a whole-site official measure against the current target", () => {
  const blank = newReportChart(id(9), "pm_compliance");
  assert.ok(blank.measure === "pm_compliance");
  const cycles = [cycle(1, "on_time"), cycle(2, "late")];
  const judged = (
    target: number | null,
    chart: ReportChart = blank,
    rows = cycles,
  ) =>
    rowsOf(reportSummaryCsv(input([ofCycles(chart, rows)], { target }))).map(
      (row) => [row.Target, row["Target state"]],
    );
  assert.deepEqual(judged(50), [["At least 50%", "On target"]]);
  assert.deepEqual(judged(51), [["At least 51%", "Below target"]]);
  assert.deepEqual(judged(51, blank, []), [["At least 51%", "No data"]]);
  assert.deepEqual(judged(null), [["No target set", ""]]);
  const subset = ["Targets apply to the whole site", ""];
  const filtered = { ...blank, filters: { asset: FILLER.id, crew: null } };
  assert.deepEqual(judged(51, filtered), [subset]);
  assert.deepEqual(judged(51, groupReportChart(blank, "asset")), [
    ["At least 51%", "Below target"],
    subset,
  ]);
  const words = pdfText(input([ofCycles(blank, cycles)], { target: 51 }));
  assert.match(words, /Target: At least 51% · Below target/);
  assert.doesNotMatch(words, /at least 5%/);
});

it("arranges the chosen charts with the author's words, and leaves out the rest", () => {
  const kept = newReportChart(id(8), "backlog_count");
  const size = { columns: 6, rows: 4 };
  const chartAt = (chart: string) => ({ kind: "chart" as const, chart, size });
  const { blocks, facts, organisation } = reportPdfContent(
    input([ofBacklog(kept, [order(1)])], {
      pages: {
        tabs: [
          {
            id: id(50),
            title: "Overview",
            groups: [
              {
                id: id(51),
                title: null,
                blocks: [
                  {
                    kind: "text",
                    id: id(52),
                    text: "Two jobs wait for parts.",
                    size,
                  },
                  chartAt(id(8)),
                ],
              },
              { id: id(53), title: "Not chosen", blocks: [chartAt(id(9))] },
            ],
          },
        ],
        filters: [],
        connections: [],
        links: [],
      },
    }),
  );
  assert.equal(organisation, "Example Foods Ltd");
  assert.deepEqual(facts, [
    "Example Bottling 1",
    "Exported 22 Dec 2026, 09:00 (Europe/Berlin)",
  ]);
  assert.deepEqual(blocks.slice(0, 3), [
    { kind: "heading", text: "Overview" },
    { kind: "text", text: "Two jobs wait for parts." },
    { kind: "heading", text: "Backlog work orders" },
  ]);
  assert.ok(!JSON.stringify(blocks).includes("Not chosen"));
});

it("shows a table's first records and says where the rest are", () => {
  const chart = showReportChartAs(
    newReportChart(id(9), "backlog_count"),
    "table",
  );
  const from = input([
    ofBacklog(
      chart,
      Array.from({ length: 101 }, (_, n) => order(n)),
    ),
  ]);
  const table = reportPdfContent(from).blocks.find((b) => b.kind === "table");
  assert.ok(table?.kind === "table");
  assert.equal(table.rows.length, 100);
  assert.match(pdfText(from), /first 100 of 101\. The detail CSV has every/);
  assert.equal(rowsOf(reportDetailCsv(from)).length, 101);
});

it("says a chart has no figure instead of showing zero or dropping it", () => {
  const chart = newReportChart(id(9), "backlog_count");
  const from = input([
    {
      source: "unavailable",
      chart,
      as_of: AS_OF,
      reason: "incomplete_history",
    },
    ofBacklog(newReportChart(id(8), "backlog_count"), []),
  ]);
  const [missing, zero] = rowsOf(reportSummaryCsv(from));
  assert.deepEqual([missing?.Value, zero?.Value], ["", "0"]);
  assert.match(missing?.Exclusions ?? "", /^Not available/);
  const [gone, none] = rowsOf(reportDetailCsv(from));
  assert.match(gone?.Note ?? "", /^Not available/);
  assert.equal(none?.Note, "No matching records");
});

it("takes every heading from the catalogs", () => {
  const from = input([]);
  const heads = forReader("pseudo", () => [
    reportSummaryCsv(from),
    reportDetailCsv(from),
  ]);
  for (const head of heads)
    assert.deepEqual(
      untranslatedWords(head.replaceAll("Europe/Berlin", " ")),
      [],
    );
});
