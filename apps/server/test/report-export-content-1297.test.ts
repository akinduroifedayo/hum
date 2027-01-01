import assert from "node:assert/strict";
import { it } from "node:test";
import { untranslatedWords } from "@hum/i18n";
import { forReader } from "@hum/i18n/server";
import {
  type BacklogOrder,
  type CalculationPeriod,
  filterReportChart,
  groupReportChart,
  isReportBacklogChart,
  isReportCostChart,
  isReportPartsChart,
  isReportReliabilityChart,
  newReportChart,
  newReportChartOptions,
  type PmComplianceCycle,
  projectReportHandover,
  type ReportChart,
  type ReportResult,
  readHandoverAnswer,
  reportBacklogResult,
  reportComplianceResult,
  reportCostResult,
  reportPartsResult,
  reportReliabilityResult,
  showReportChartAs,
} from "@hum/session";
import {
  type MaintenanceCost,
  type MaintenanceCostPosting,
  withoutLabourCost,
} from "@hum/session/report-cost";
import type { PartUsageReportMovement } from "@hum/session/report-parts";
import type { ReliabilityStop } from "@hum/session/report-reliability";
import type { SiteTargets } from "@hum/session/site-targets";
import {
  type ReportExportInput,
  reportDetailCsv,
  reportHandoverPdfContent,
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
  assert.ok(isReportBacklogChart(chart));
  return reportBacklogResult(chart, {
    state: "available",
    site_id: id(1),
    as_of: AS_OF,
    definition: "How Backlog is counted",
    orders,
    limits: { count: null, hours: null },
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

const NO_STOP_TARGETS = {
  downtime: null,
  time_to_repair: null,
  time_between_stops: null,
};
const NO_SITE_TARGETS: SiteTargets = {
  currency: "EUR",
  ...NO_STOP_TARGETS,
  cost: null,
};
const stop = (
  n: number,
  stopped_at: string,
  restarted_at: string | null,
): ReliabilityStop => ({
  id: id(800 + n),
  asset_id: FILLER.id,
  work_order: { id: id(100 + n), code: `WO-${n}` },
  stopped_at,
  restarted_at,
});
function ofStops(
  chart: ReportChart,
  stops: ReliabilityStop[],
  targets: Partial<SiteTargets> = {},
): ReportResult {
  assert.ok(isReportReliabilityChart(chart));
  const recorded_from = "2026-12-01T00:00:00.000Z";
  const period = {
    from: "2026-12-16",
    to: "2026-12-22",
    starts_at: "2026-12-15T23:00:00.000Z",
    ends_at: AS_OF,
    so_far: true,
  };
  const said = { metric: "How stops are counted", target: null };
  return reportReliabilityResult(chart, {
    site_id: id(1),
    as_of: AS_OF,
    recorded_from,
    period,
    previous: period,
    targets: { ...NO_STOP_TARGETS, ...targets },
    definition: {
      downtime: said,
      time_to_repair: said,
      time_between_stops: said,
    },
    assets: [{ ...FILLER, recorded_from, retired: [] }],
    stops,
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
  backlogLimits: { count: null, hours: null },
  siteTargets: NO_SITE_TARGETS,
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

it("names the program a title quotes in the detail CSV and the PDF, and leaves a person's row as it was (#1475)", () => {
  const chart = showReportChartAs(
    newReportChart(id(9), "backlog_count"),
    "table",
  );
  const by = { agent_name: "Line Watch", kind: "integration" } as const;
  const csv = (over: Partial<BacklogOrder>) =>
    reportDetailCsv(input([ofBacklog(chart, [order(1, over), order(2)])]));
  const [marked, own] = rowsOf(csv({ title_by: by }));
  const [plain, same] = rowsOf(csv({}));
  assert.deepEqual(marked, {
    ...plain,
    Title: "Sample work 1 · by Integration Line Watch",
  });
  assert.deepEqual(own, same);
  const table = reportPdfContent(
    input([ofBacklog(chart, [order(1, { title_by: by })])]),
  ).blocks.find((b) => b.kind === "table");
  assert.ok(table?.kind === "table");
  assert.equal(
    table.rows[0]?.[0],
    "WO-1 Sample work 1 · by Integration Line Watch",
  );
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

it("judges whole-site Backlog against each current limit, and never a part of it", () => {
  const count = newReportChart(id(8), "backlog_count");
  const hours = newReportChart(id(9), "backlog_hours");
  const unestimated = order(3, { estimated_hours: null });
  const exported = (
    result: ReportResult,
    backlogLimits: ReportExportInput["backlogLimits"],
  ) => input([result], { backlogLimits });
  const judged = (from: ReportExportInput) =>
    rowsOf(reportSummaryCsv(from)).map((row) => [
      row.Target,
      row["Target state"],
    ]);
  const two = [order(1), order(2)];
  const none = ["No target set", ""];
  const subset = ["Targets apply to the whole site", ""];

  const cases: [
    ReportChart,
    BacklogOrder[],
    ReportExportInput["backlogLimits"],
    (string | undefined)[],
  ][] = [
    [count, two, { count: 2, hours: 1 }, ["At most 2", "On target"]],
    [count, two, { count: 1, hours: 9 }, ["At most 1", "Over target"]],
    [count, [], { count: 1, hours: null }, ["At most 1", "On target"]],
    [count, two, { count: null, hours: 1 }, none],
    [hours, two, { count: 1, hours: 4 }, ["At most 4.0 h", "On target"]],
    [hours, two, { count: 9, hours: 3.9 }, ["At most 3.9 h", "Over target"]],
    [
      hours,
      [...two, unestimated],
      { count: null, hours: 4 },
      ["At most 4.0 h", "No data"],
    ],
    [hours, two, { count: 1, hours: null }, none],
  ];
  for (const [chart, orders, limits, expected] of cases)
    assert.deepEqual(judged(exported(ofBacklog(chart, orders), limits)), [
      expected,
    ]);

  const tight = { count: 1, hours: 1 };
  const filtered = filterReportChart(count, { asset: FILLER.id });
  assert.deepEqual(judged(exported(ofBacklog(filtered, two), tight)), [subset]);
  assert.deepEqual(
    judged(exported(ofBacklog(groupReportChart(count, "asset"), two), tight)),
    [["At most 1", "Over target"], subset],
  );
  const missing: ReportResult = {
    source: "unavailable",
    chart: count,
    as_of: AS_OF,
    reason: "incomplete_history",
  };
  assert.deepEqual(judged(exported(missing, tight)), [
    ["At most 1", "No data"],
  ]);
  assert.match(
    pdfText(exported(ofBacklog(count, two), tight)),
    /Target: At most 1 · Over target/,
  );
});

it("puts the same Backlog orders in the detail CSV and the PDF table", () => {
  const chart = showReportChartAs(
    newReportChart(id(9), "backlog_count"),
    "table",
  );
  const from = input([ofBacklog(chart, [order(1), order(2)])]);
  assert.deepEqual(
    rowsOf(reportDetailCsv(from))
      .map((row) => [row["Work order"], row.Title].join(" "))
      .sort(),
    ["WO-1 Sample work 1", "WO-2 Sample work 2"],
  );
  const table = reportPdfContent(from).blocks.find((b) => b.kind === "table");
  assert.ok(table?.kind === "table");
  assert.deepEqual(table.rows.map(([work]) => work).sort(), [
    "WO-1 Sample work 1",
    "WO-2 Sample work 2",
  ]);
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

it("gives a Backlog chart the days its run covered, and says when they only just began", () => {
  const chart = newReportChart(id(9), "backlog_count");
  assert.ok(isReportBacklogChart(chart));
  const made = ofBacklog({ ...chart, dates: { kind: "inherit" } }, [order(1)]);
  assert.ok(made.source === "backlog");
  const current = {
    from: "2026-12-16",
    to: "2026-12-22",
    start: "2026-12-15T23:00:00.000Z",
    end: AS_OF,
    ended: false,
  };
  const period = {
    dates: {
      state: "dated",
      time_zone: "Europe/Berlin",
      as_of: AS_OF,
      current,
      previous: null,
    },
    previous: null,
  } as const;
  const [dated, begun, ahead] = rowsOf(
    reportSummaryCsv(
      input([
        { ...made, period },
        {
          source: "unavailable",
          chart: { ...chart, id: id(8) },
          as_of: AS_OF,
          reason: "empty_period",
          period,
        },
        {
          source: "unavailable",
          chart: { ...chart, id: id(7) },
          as_of: AS_OF,
          reason: "dates_not_reached",
          period: {
            dates: {
              state: "not_started",
              time_zone: "Europe/Berlin",
              as_of: AS_OF,
              which: "period",
              from: "2027-01-01",
            },
            previous: null,
          },
        },
      ]),
    ),
  );
  assert.deepEqual(
    [dated, begun, ahead].map((row) => [row?.From, row?.To, row?.Value]),
    [
      ["2026-12-16", "2026-12-22", "1"],
      ["2026-12-16", "2026-12-22", ""],
      ["", "", ""],
    ],
  );
  assert.match(begun?.Exclusions ?? "", /only just started/);
});

it("exports a PM chart's location and plan, and never as the whole site", () => {
  const blank = newReportChart(id(9), "pm_compliance");
  assert.ok(blank.measure === "pm_compliance");
  const at = (made: PmComplianceCycle, location: string | null) => ({
    ...made,
    asset: {
      ...made.asset,
      location: location === null ? null : { id: location, name: "Line 3" },
    },
  });
  const cycles = [
    at(cycle(1, "on_time"), id(3)),
    at(cycle(2, "late"), id(3)),
    at(cycle(3, "on_time"), null),
  ];
  const names = new Map([
    [id(3), "Line 3"],
    [id(202), "PM-2 Sample plan"],
  ]);
  const exported = (filters: { location?: string; plan?: string }) => {
    const chart = { ...blank, filters: { ...blank.filters, ...filters } };
    const from = input([ofCycles(chart, cycles)], { names, target: 90 });
    const [total] = rowsOf(reportSummaryCsv(from));
    return [
      total?.Filters,
      total?.Value,
      total?.Covers,
      total?.Target,
      rowsOf(reportDetailCsv(from)).map((row) => row.PM),
    ];
  };
  const subset = ["Filtered", "Targets apply to the whole site"];
  assert.deepEqual(exported({ location: id(3) }), [
    "Location: Line 3",
    "50",
    ...subset,
    ["PM-1 Sample plan", "PM-2 Sample plan"],
  ]);
  assert.deepEqual(exported({ location: "none" }), [
    "Location: No location",
    "100",
    ...subset,
    ["PM-3 Sample plan"],
  ]);
  assert.deepEqual(exported({ location: id(3), plan: id(202) }), [
    "Location: Line 3; PM: PM-2 Sample plan",
    "0",
    ...subset,
    ["PM-2 Sample plan"],
  ]);
});

it("names the asset type a chart is filtered to", () => {
  const chart = filterReportChart(newReportChart(id(9), "downtime"), {
    asset_type: id(33),
  });
  const [row] = rowsOf(
    reportSummaryCsv(
      input(
        [
          {
            source: "unavailable",
            chart,
            as_of: AS_OF,
            reason: "dates_not_reached",
          },
        ],
        { names: new Map([[id(33), "Pump"]]) },
      ),
    ),
  );
  assert.equal(row?.Filters, "Asset type: Pump");
});

const WORKER = "Sample Worker";
const posting = (
  n: number,
  over: Partial<MaintenanceCostPosting>,
): MaintenanceCostPosting => ({
  id: id(400 + n),
  source: "stock",
  kind: "parts",
  at: "2026-12-21T23:30:00.000Z",
  amount: "0.0000",
  no_cost: false,
  name: "Seal kit",
  work_order: { id: id(101), code: "WO-1" },
  assets: [FILLER],
  locations: [{ id: id(3), code: "LOC-3", name: "Line 3" }],
  cost_centre: null,
  ...over,
});
const COST: MaintenanceCost = {
  site_id: id(1),
  as_of: AS_OF,
  definition: "How cost is counted",
  currency: "EUR",
  time_zone: "Europe/Berlin",
  range: { from: "2026-11-23", to: "2026-12-22", today: "2026-12-22" },
  excludes_labour: false,
  postings: [
    posting(1, {
      source: "time",
      kind: "labour",
      amount: "50.00",
      name: WORKER,
    }),
    posting(2, { amount: "-4.0000" }),
    posting(3, { no_cost: true }),
  ],
};
function ofCost(chart: ReportChart, cost = COST): ReportResult {
  assert.ok(isReportCostChart(chart));
  return reportCostResult(chart, cost);
}

it("names each cost's source record, day and currency, and keeps a credit a number", () => {
  const chart = groupReportChart(newReportChart(id(9), "cost_total"), "kind");
  const from = input([ofCost(chart)]);
  const [total, ...groups] = rowsOf(reportSummaryCsv(from));
  assert.ok(total);
  assert.deepEqual(
    [total.Value, total.Unit, total.Records, total["Records counted"]],
    ["46", "EUR", "3", "2"],
  );
  assert.match(total.Exclusions ?? "", /^1 charge has no price or rate/);
  assert.deepEqual(groups.map((row) => [row.Group, row.Value]).sort(), [
    ["Labour", "50"],
    ["Parts", "-4"],
  ]);
  const rows = rowsOf(reportDetailCsv(from));
  assert.deepEqual(
    rows
      .map((row) => [row.Amount, row.Item, row["Counted in the figure"]])
      .sort(),
    [
      ["-4", "Seal kit", "Yes"],
      ["0", "Seal kit", "No"],
      ["50", WORKER, "Yes"],
    ],
  );
  for (const row of rows)
    assert.deepEqual(
      [row.Date, row["Work order"], row.Asset, row.Location, row.Currency],
      ["2026-12-22", "WO-1", "AST-1 Filler", "Line 3", "EUR"],
    );
});

const own = posting(1, { amount: "100.0000" });
const IN_EUROS = {
  ...COST,
  currency: "USD",
  postings: [
    own,
    posting(2, { amount: "900.0000", currency: "EUR", kind: "services" }),
    posting(3, { amount: "1500.0000", currency: "JPY", kind: "services" }),
  ],
};

it("labels each charge in its own currency and says what the total leaves out", () => {
  const chart = groupReportChart(newReportChart(id(9), "cost_total"), "kind");
  const from = input([ofCost(chart, IN_EUROS)], {
    siteTargets: { ...NO_SITE_TARGETS, currency: "USD", cost: "150.00" },
  });
  const left = "Not included, in another currency: €900.00 · ¥1,500";
  const rows = rowsOf(reportSummaryCsv(from));
  const row = (group: string) => {
    const found = rows.find(({ Group }) => Group === group);
    assert.ok(found, group);
    return [
      found.Value,
      found.Unit,
      found["Records counted"],
      found.Exclusions,
    ];
  };
  const [total] = rows;
  assert.deepEqual(row(total?.Group ?? ""), ["100", "USD", "1", left]);
  assert.deepEqual(row("Parts"), ["100", "USD", "1", ""]);
  assert.deepEqual(row("Services"), [
    "",
    "USD",
    "0",
    `No figure in USD; ${left}`,
  ]);
  assert.deepEqual(
    rowsOf(reportDetailCsv(from)).map((each) => [
      each.Amount,
      each.Currency,
      each["Counted in the figure"],
      each.Note,
    ]),
    [
      ["100", "USD", "Yes", ""],
      ...["EUR", "JPY"].map((currency) => [
        currency === "EUR" ? "900" : "1500",
        currency,
        "No",
        "In another currency, so it isn’t in the USD total",
      ]),
    ],
  );
  const pdf = pdfText(from);
  assert.ok(pdf.includes(left) && pdf.includes(`Services: ${left}`));
  const tables = JSON.stringify(reportPdfContent(from).blocks);
  for (const amount of ["€900.00", "¥1,500", "No figure in USD"])
    assert.ok(tables.includes(amount), amount);
  assert.doesNotMatch(tables, /\$(900|1,500|1,000)/);
});

it("states why rounded figures differ from the exact records", () => {
  const thirds = {
    ...COST,
    postings: [
      posting(1, { amount: "0.0040" }),
      posting(2, { amount: "0.0040", kind: "services" }),
    ],
  };
  const chart = groupReportChart(newReportChart(id(9), "cost_total"), "kind");
  const [total] = rowsOf(reportSummaryCsv(input([ofCost(chart, thirds)])));
  assert.equal(total?.Value, "0.01");
  assert.match(
    total?.Exclusions ?? "",
    /Before rounding, the records add up to €0\.008/,
  );
  assert.match(total?.Exclusions ?? "", /the groups add up to €0\.00/);
});

it("leaves labour out of every file for a reader who may not see it", () => {
  const cost = withoutLabourCost(COST);
  const from = input([
    ofCost(newReportChart(id(8), "cost_total"), cost),
    ofCost(newReportChart(id(9), "cost_labour"), cost),
  ]);
  const [total, labour] = rowsOf(reportSummaryCsv(from));
  assert.ok(total && labour);
  assert.deepEqual(
    [total.Measure, total.Value],
    ["Maintenance cost, excluding labour", "-4"],
  );
  assert.deepEqual([labour.Value, labour.Records], ["", ""]);
  for (const row of [total, labour])
    assert.match(row.Exclusions ?? "", /Labour cost isn’t included/);
  assert.match(pdfText(from), /Labour cost\n.*\n.*\nNot shown\n/);
  const files = [
    reportSummaryCsv(from),
    reportDetailCsv(from),
    JSON.stringify(reportPdfContent(from).blocks),
  ];
  for (const file of files) {
    assert.ok(!file.includes(WORKER));
    assert.doesNotMatch(file, /\b(46|50)\b/);
  }
});

const targetsOf = (result: ReportResult, over: Partial<SiteTargets>) => {
  const siteTargets = { ...NO_SITE_TARGETS, ...over };
  const from = input([result], { siteTargets });
  return {
    rows: rowsOf(reportSummaryCsv(from)).map((row) => [
      row.Target,
      row["Target state"],
    ]),
    pdf: pdfText(from),
  };
};
const SUBSET = ["Targets apply to the whole site", ""];

it("judges whole-site stops against the targets now, not those of the run", () => {
  const stops = [
    stop(1, "2026-12-20T08:00:00.000Z", "2026-12-20T10:00:00.000Z"),
    stop(2, "2026-12-21T08:00:00.000Z", "2026-12-21T11:00:00.000Z"),
  ];
  const ranWith = { downtime: 99, time_to_repair: 99, time_between_stops: 99 };
  const weekly = (hours: string) =>
    `At most ${hours} h a week, ${hours} h for these 7 days`;
  const cases: [
    keyof typeof NO_STOP_TARGETS,
    Partial<SiteTargets>,
    [string, string],
  ][] = [
    ["downtime", { downtime: 5 }, [weekly("5.0"), "On target"]],
    ["downtime", { downtime: 4.9 }, [weekly("4.9"), "Over target"]],
    ["downtime", { downtime: null }, ["No target set", ""]],
    ["time_to_repair", { time_to_repair: 2.5 }, ["At most 2.5 h", "On target"]],
    [
      "time_to_repair",
      { time_to_repair: 2.4 },
      ["At most 2.4 h", "Over target"],
    ],
    [
      "time_between_stops",
      { time_between_stops: 22 },
      ["At least 22.0 h", "On target"],
    ],
    [
      "time_between_stops",
      { time_between_stops: 22.1 },
      ["At least 22.1 h", "Below target"],
    ],
  ];
  for (const [measure, targets, expected] of cases) {
    const chart = newReportChart(id(9), measure);
    assert.deepEqual(
      targetsOf(ofStops(chart, stops, ranWith), targets).rows,
      [expected],
      JSON.stringify(targets),
    );
  }

  const repair = newReportChart(id(9), "time_to_repair");
  assert.deepEqual(targetsOf(ofStops(repair, []), { time_to_repair: 2 }).rows, [
    ["At most 2.0 h", "No data"],
  ]);
  const downtime = newReportChart(id(9), "downtime");
  const part = filterReportChart(downtime, { asset: FILLER.id });
  const byAsset = groupReportChart(downtime, "asset");
  const now = { downtime: 4.9 };
  assert.deepEqual(targetsOf(ofStops(part, stops), now).rows, [SUBSET]);
  const grouped = targetsOf(ofStops(byAsset, stops), now);
  assert.deepEqual(grouped.rows, [[weekly("4.9"), "Over target"], SUBSET]);
  assert.match(
    grouped.pdf,
    /Target: At most 4\.9 h a week, 4\.9 h for these 7 days · Over target/,
  );
});

it("judges whole-site cost by each month's share of the target now", () => {
  const total = newReportChart(id(9), "cost_total");
  const ran = ofCost(total, { ...COST, monthly_target: "1.00" });
  const on = targetsOf(ran, { cost: "60.00" });
  assert.deepEqual(on.rows, [
    ["At most €60.00 a month, €58.58 for these 30 days", "On target"],
  ]);
  assert.match(on.pdf, /€58\.58 for these 30 days · On target/);
  assert.deepEqual(targetsOf(ran, { cost: "40.00" }).rows, [
    ["At most €40.00 a month, €39.05 for these 30 days", "Over target"],
  ]);
  assert.deepEqual(targetsOf(ran, { cost: null }).rows, [
    ["No target set", ""],
  ]);
  const part = filterReportChart(total, { asset: FILLER.id });
  assert.deepEqual(targetsOf(ofCost(part), { cost: "60.00" }).rows, [SUBSET]);
  const parts = newReportChart(id(9), "cost_parts");
  assert.deepEqual(targetsOf(ofCost(parts), { cost: "60.00" }).rows, [
    ["", ""],
  ]);
});

it("never judges a run's cost by a target in another currency", () => {
  const total = newReportChart(id(9), "cost_total");
  const { rows, pdf } = targetsOf(ofCost(total), {
    currency: "USD",
    cost: "40.00",
  });
  assert.deepEqual(rows, [["", ""]]);
  assert.doesNotMatch(pdf, /Target:|\$/);
});

it("says nothing of a cost target to a reader who may not see labour", () => {
  const total = newReportChart(id(9), "cost_total");
  const part = filterReportChart(total, { asset: FILLER.id });
  const ahead: ReportResult = {
    source: "unavailable",
    chart: total,
    as_of: AS_OF,
    reason: "dates_not_reached",
  };
  const { cost: _, ...withheld } = NO_SITE_TARGETS;
  const hidden = withoutLabourCost({ ...COST, monthly_target: "40.00" });
  for (const result of [ofCost(total, hidden), ofCost(part, hidden), ahead]) {
    const from = input([result], { siteTargets: withheld });
    const [row] = rowsOf(reportSummaryCsv(from));
    assert.deepEqual([row?.Target, row?.["Target state"]], ["", ""]);
    assert.doesNotMatch(pdfText(from), /Target/);
  }
  assert.deepEqual(targetsOf(ofCost(total, hidden), { cost: "40.00" }).rows, [
    ["", ""],
  ]);
  assert.deepEqual(targetsOf(ahead, { cost: "40.00" }).rows, [
    ["At most €40.00 a month", "No data"],
  ]);
});

it("keeps parts in different units apart", () => {
  const moved = (
    n: number,
    stock_unit: string,
    quantity: string,
  ): PartUsageReportMovement => ({
    id: id(500 + n),
    kind: "issue",
    made_at: "2026-12-10T08:00:00.000Z",
    quantity,
    part: { id: id(600 + n), code: `PRT-${n}`, name: "Sample", stock_unit },
    storeroom: { id: id(700), name: "Stores" },
    bin: { id: id(701), name: "A1" },
    original_issue: null,
    work_order: { id: id(101), code: "WO-1" },
    asset: FILLER,
    cost_centre: null,
    pending: false,
  });
  const chart = groupReportChart(newReportChart(id(9), "parts_issued"), "part");
  assert.ok(isReportPartsChart(chart));
  const from = input([
    reportPartsResult(chart, {
      as_of: AS_OF,
      range: COST.range,
      movements: [moved(1, "each", "2.000"), moved(2, "litre", "1.500")],
    }),
  ]);
  assert.deepEqual(
    rowsOf(reportSummaryCsv(from)).map((row) => [
      row.Group,
      row.Value,
      row.Unit,
    ]),
    [
      ["Total", "", "Stock units"],
      ["PRT-1 Sample", "2", "each"],
      ["PRT-2 Sample", "1.5", "litre"],
    ],
  );
  assert.deepEqual(
    rowsOf(reportDetailCsv(from))
      .map((row) => [
        row.Part,
        row.Storeroom,
        row.Kind,
        row.Quantity,
        row["Stock unit"],
        row["Counted in the figure"],
      ])
      .sort(),
    [
      ["PRT-1 Sample", "Stores", "Issue", "2", "each", "No"],
      ["PRT-2 Sample", "Stores", "Issue", "1.5", "litre", "No"],
    ],
  );
  const { blocks } = reportPdfContent(from);
  assert.ok(blocks.some((b) => b.kind === "figure" && /units/.test(b.text)));
  assert.ok(!blocks.some(({ kind }) => kind === "bars"));
});

it("gives each stop its own hours and work order, and says one is still going on", () => {
  const from = input([
    ofStops(newReportChart(id(9), "downtime"), [
      stop(7, "2026-12-20T08:00:00.000Z", "2026-12-20T10:00:00.000Z"),
      stop(8, "2026-12-22T05:00:00.000Z", null),
    ]),
  ]);
  const [total] = rowsOf(reportSummaryCsv(from));
  assert.ok(total);
  assert.deepEqual(
    [total.Value, total.Unit, total.From, total.To],
    ["5", "Hours", "2026-12-16", "2026-12-22"],
  );
  assert.match(total.Exclusions ?? "", /^1 stop is still going on/);
  assert.deepEqual(
    rowsOf(reportDetailCsv(from)).map((row) => [
      row["Work order"],
      row.Asset,
      row["From (Europe/Berlin)"],
      row["Length (hours)"],
      row.Note,
    ]),
    [
      ["WO-8", "AST-1 Filler", "22 Dec 2026, 06:00", "3", "Still stopped"],
      ["WO-7", "AST-1 Filler", "20 Dec 2026, 09:00", "2", ""],
    ],
  );
});

it("gives a cause to a stop, never to the time between stops or another record", () => {
  const cause = { key: "jam", text: "Jam" };
  const stops = [
    stop(1, "2026-12-20T08:00:00.000Z", "2026-12-20T10:00:00.000Z"),
    stop(2, "2026-12-21T08:00:00.000Z", "2026-12-21T11:00:00.000Z"),
  ].map((each) => ({ ...each, cause }));
  const causes = (result: ReportResult) =>
    rowsOf(reportDetailCsv(input([result]))).map((row) => row.Cause);
  const repair = newReportChart(id(9), "time_to_repair");
  const between = newReportChart(id(9), "time_between_stops");
  const backlog = newReportChart(id(9), "backlog_count");
  assert.deepEqual(causes(ofStops(repair, stops)), ["Jam", "Jam"]);
  assert.deepEqual(causes(ofStops(between, stops)), [""]);
  assert.deepEqual(causes(ofBacklog(backlog, [order(1)])), [""]);
});

it("exports a chart's calculation, comparison, pivot and drawn view with its figures", () => {
  const blank = newReportChart(id(9), "pm_compliance");
  assert.ok(blank.measure === "pm_compliance");
  const sum = (field: string) =>
    ({ kind: "sum", of: { kind: "field", field }, where: null }) as const;
  const made = ofCycles(
    {
      ...blank,
      options: newReportChartOptions(blank, "donut"),
      pivot: {
        rows: ["crew"],
        columns: [],
        measures: ["pm_compliance"],
        sort: null,
        limit: null,
      },
      calculation: {
        name: "Late share",
        description: null,
        formula: {
          expression: {
            kind: "percentage",
            left: sum("late"),
            right: sum("due"),
          },
          classes: null,
          formats: [],
        },
        comparison: { kind: "matched_elapsed" },
      },
    },
    [cycle(1, "on_time"), cycle(2, "late")],
  );
  assert.ok(made.source === "pm_compliance");
  const period = (month: string, value: string): CalculationPeriod => ({
    dates: {
      from: `2026-${month}-01`,
      to: `2026-${month}-20`,
      start: `2026-${month}-01T00:00:00.000Z`,
      end: `2026-${month}-21T00:00:00.000Z`,
      ended: true,
    },
    figure: {
      state: "known",
      value,
      unit: { kind: "percent" },
      class: null,
      format: null,
      steps: [],
    },
  });
  const from = input([
    {
      ...made,
      comparison: {
        state: "dated",
        time_zone: "Europe/Berlin",
        as_of: AS_OF,
        current: period("12", "50"),
        previous: period("11", "60"),
        change: { value: "-10", unit: { kind: "percent" } },
      },
    },
  ]);
  const rows = rowsOf(reportSummaryCsv(from));
  const measureValue = (measure: string, group: string) =>
    rows.find((row) => row.Measure === measure && row.Group === group)?.Value;
  assert.equal(rows[0]?.Value, "50");
  assert.equal(measureValue("Late share", "Total"), "50");
  assert.equal(measureValue("Late share", "Change"), "-10");
  assert.equal(measureValue("Pivot table · PM compliance", "No crew"), "50");
  assert.equal(measureValue("Chart figures · Late", "Total"), "1");
  const text = pdfText(from);
  for (const heading of ["Chart figures", "Pivot table", "Late share"])
    assert.ok(text.includes(heading), heading);
  assert.match(text, /Formula: .*Sum of/);
});

it("exports every digit of a long calculation, its periods and its change", () => {
  const blank = newReportChart(id(9), "pm_compliance");
  assert.ok(blank.measure === "pm_compliance");
  const literal = (value: string) =>
    ({ kind: "number", value, unit: { kind: "number" } }) as const;
  const made = ofCycles(
    {
      ...blank,
      calculation: {
        name: "Long product",
        description: null,
        formula: {
          expression: {
            kind: "multiply",
            left: literal("-999999999999"),
            right: literal("999999999999"),
          },
          classes: null,
          formats: [],
        },
        comparison: { kind: "full_previous" },
      },
    },
    [cycle(1, "on_time")],
  );
  assert.ok(made.source === "pm_compliance");
  const period = (
    dates: CalculationPeriod["dates"],
    value: string,
  ): CalculationPeriod => ({
    dates,
    figure: {
      state: "known",
      value,
      unit: { kind: "number" },
      class: null,
      format: null,
      steps: [],
    },
  });
  const from = input([
    {
      ...made,
      comparison: {
        ...COMPARED,
        current: period(DECEMBER, "-999999999998000000000001"),
        previous: period(NOVEMBER, "999999999998000000000001.25"),
        change: {
          value: "-1999999999996000000000002.25",
          unit: { kind: "number" },
        },
      },
    },
  ]);
  assert.deepEqual(
    rowsOf(reportSummaryCsv(from))
      .filter((row) => row.Measure === "Long product")
      .map((row) => row.Value),
    [
      "-999999999998000000000001",
      "-999999999998000000000001",
      "999999999998000000000001.25",
      "-1999999999996000000000002.25",
    ],
  );
  const { blocks } = reportPdfContent(from);
  const digits = JSON.stringify(blocks).replace(/(\d)[^\d"](?=\d)/g, "$1");
  for (const shown of [
    "999999999998000000000001",
    "99999999999800000000000125",
    "199999999999600000000000225",
  ])
    assert.ok(digits.includes(`${shown}"`), shown);
});

const NOVEMBER_CLOSE = "2026-11-30T22:59:59.999Z";
const DECEMBER = {
  from: "2026-12-01",
  to: "2026-12-22",
  start: "2026-11-30T23:00:00.000Z",
  end: AS_OF,
  ended: false,
};
const NOVEMBER = {
  from: "2026-11-01",
  to: "2026-11-30",
  start: "2026-10-31T23:00:00.000Z",
  end: "2026-11-30T23:00:00.000Z",
  ended: true,
};
const COMPARED = {
  state: "dated",
  time_zone: "Europe/Berlin",
  as_of: AS_OF,
  current: DECEMBER,
  previous: NOVEMBER,
} as const;
const THIS_PERIOD = "This period · 2026-12-01 to 2026-12-22";
const PREVIOUS_PERIOD = "Previous period · 2026-11-01 to 2026-11-30";

function comparedBacklog(
  chart: ReportChart,
  now: BacklogOrder[],
  before: BacklogOrder[] | null,
): ReportResult {
  const current = ofBacklog(chart, now);
  const earlier = ofBacklog(chart, before ?? []);
  assert.ok(current.source === "backlog" && earlier.source === "backlog");
  return {
    ...current,
    period: {
      dates: COMPARED,
      previous: before
        ? {
            ...earlier,
            backlog: { ...earlier.backlog, as_of: NOVEMBER_CLOSE },
          }
        : {
            source: "unavailable",
            chart,
            as_of: NOVEMBER_CLOSE,
            reason: "before_history",
          },
    },
  };
}

it("exports a Backlog chart's earlier close beside this period, each with its own dates", () => {
  const chart = showReportChartAs(
    newReportChart(id(9), "backlog_count"),
    "table",
  );
  const from = input(
    [comparedBacklog(chart, [order(1), order(2)], [order(1)])],
    { backlogLimits: { count: 1, hours: null } },
  );
  assert.deepEqual(
    rowsOf(reportSummaryCsv(from)).map((row) => [
      row.Period,
      row.From,
      row.To,
      row["Data as of (Europe/Berlin)"],
      row.Value,
      row["Target state"],
    ]),
    [
      [
        THIS_PERIOD,
        "2026-12-01",
        "2026-12-22",
        "22 Dec 2026, 09:00",
        "2",
        "Over target",
      ],
      [
        PREVIOUS_PERIOD,
        "2026-11-01",
        "2026-11-30",
        "30 Nov 2026, 23:59",
        "1",
        "",
      ],
    ],
  );
  assert.deepEqual(
    rowsOf(reportDetailCsv(from))
      .map((row) => [row["Work order"], row.Period])
      .sort(),
    [
      ["WO-1", PREVIOUS_PERIOD],
      ["WO-1", THIS_PERIOD],
      ["WO-2", THIS_PERIOD],
    ],
  );

  const { blocks } = reportPdfContent(from);
  const shown = (kind: "heading" | "figure") =>
    blocks.flatMap((block) => (block.kind === kind ? [block.text] : []));
  assert.deepEqual(shown("heading"), [
    "Backlog work orders",
    "Previous period · Backlog work orders",
  ]);
  assert.deepEqual(shown("figure"), ["2 work orders", "1 work order"]);
  const text = pdfText(from);
  assert.ok(text.includes(`${THIS_PERIOD} · Data as of 22 Dec 2026, 09:00`));
  assert.ok(
    text.includes(`${PREVIOUS_PERIOD} · Data as of 30 Nov 2026, 23:59`),
  );
  assert.deepEqual(
    blocks.flatMap((block) =>
      block.kind === "table" ? [block.rows.map(([work]) => work).sort()] : [],
    ),
    [["WO-1 Sample work 1", "WO-2 Sample work 2"], ["WO-1 Sample work 1"]],
  );
});

it("tells a missing earlier period from one with nothing in it", () => {
  const chart = newReportChart(id(9), "backlog_count");
  const missing = input([comparedBacklog(chart, [order(1)], null)]);
  const empty = input([comparedBacklog(chart, [order(1)], [])]);
  const previous = (csv: string) =>
    rowsOf(csv).find(({ Period }) => Period === PREVIOUS_PERIOD);

  const gone = previous(reportSummaryCsv(missing));
  assert.deepEqual([gone?.Value, gone?.Records], ["", ""]);
  assert.match(gone?.Exclusions ?? "", /before Hum’s records begin/);
  assert.match(
    previous(reportDetailCsv(missing))?.Note ?? "",
    /before Hum’s records begin/,
  );
  assert.match(pdfText(missing), /\nNo data\n.*before Hum’s records begin/);

  const none = previous(reportSummaryCsv(empty));
  assert.deepEqual([none?.Value, none?.Exclusions], ["0", ""]);
  assert.equal(previous(reportDetailCsv(empty))?.Note, "No matching records");
});

it("adds the Period column only when a chosen chart compares periods", () => {
  const plain = ofBacklog(newReportChart(id(8), "backlog_count"), [order(1)]);
  const compared = comparedBacklog(
    newReportChart(id(9), "backlog_count"),
    [order(1)],
    [order(1)],
  );
  for (const make of [reportSummaryCsv, reportDetailCsv]) {
    const [alone] = rowsOf(make(input([plain])));
    const [beside] = rowsOf(make(input([plain, compared])));
    assert.ok(alone && beside);
    assert.deepEqual(Object.keys(beside), [...Object.keys(alone), "Period"]);
    assert.deepEqual(beside, { ...alone, Period: "" });
  }
  assert.doesNotMatch(pdfText(input([plain])), /period/i);
});

it("exports a PM chart's earlier cycles and figures once, under their own dates", () => {
  const blank = newReportChart(id(9), "pm_compliance");
  assert.ok(blank.measure === "pm_compliance");
  const sum = (field: string) =>
    ({ kind: "sum", of: { kind: "field", field }, where: null }) as const;
  const chart: ReportChart = {
    ...blank,
    calculation: {
      name: "Late share",
      description: null,
      formula: {
        expression: {
          kind: "percentage",
          left: sum("late"),
          right: sum("due"),
        },
        classes: null,
        formats: [],
      },
      comparison: { kind: "full_previous" },
    },
  };
  const reading = (
    { from, to }: { from: string; to: string },
    cycles: PmComplianceCycle[],
  ) => {
    const made = ofCycles(chart, cycles);
    assert.ok(made.source === "pm_compliance");
    const range = { from, to, today: "2026-12-22" };
    return { ...made, compliance: { ...made.compliance, range } };
  };
  const known = (dates: typeof DECEMBER, value: string): CalculationPeriod => ({
    dates,
    figure: {
      state: "known",
      value,
      unit: { kind: "percent" },
      class: null,
      format: null,
      steps: [],
    },
  });
  const from = input(
    [
      {
        ...reading(DECEMBER, [cycle(1, "on_time"), cycle(2, "late")]),
        comparison: {
          ...COMPARED,
          current: known(DECEMBER, "50"),
          previous: known(NOVEMBER, "100"),
          change: { value: "-50", unit: { kind: "percent" } },
        },
        period: {
          dates: COMPARED,
          previous: reading(NOVEMBER, [
            { ...cycle(3, "late"), on: "2026-11-10" },
          ]),
        },
      },
    ],
    { target: 60 },
  );

  const rows = rowsOf(reportSummaryCsv(from));
  const measured = (measure: string) =>
    rows
      .filter((row) => row.Measure === measure)
      .map((row) => [row.Period, row.From, row.Value, row["Target state"]]);
  assert.deepEqual(measured("PM compliance"), [
    [THIS_PERIOD, "2026-12-01", "50", "Below target"],
    [PREVIOUS_PERIOD, "2026-11-01", "0", ""],
  ]);
  const late = rows.filter((row) => row.Measure === "Late share");
  assert.deepEqual(
    late
      .filter((row) => row.Value === "100")
      .map((row) => [row.Period, row.From, row.Group]),
    [[PREVIOUS_PERIOD, "2026-11-01", "Total"]],
  );
  assert.equal(late.find(({ Group }) => Group === "Change")?.Value, "-50");
  assert.deepEqual(
    rowsOf(reportDetailCsv(from))
      .map((row) => [row.PM, row.Date, row.Period])
      .sort(),
    [
      ["PM-1 Sample plan", "2026-12-10", THIS_PERIOD],
      ["PM-2 Sample plan", "2026-12-10", THIS_PERIOD],
      ["PM-3 Sample plan", "2026-11-10", PREVIOUS_PERIOD],
    ],
  );
  const text = pdfText(from);
  assert.ok(text.includes("Previous period · PM compliance"));
  assert.ok(text.includes(PREVIOUS_PERIOD));
});

it("sets a handover's checked lines apart from the words its author typed", () => {
  const result = ofBacklog(newReportChart(id(9), "backlog_count"), [order(1)]);
  const run = { id: id(700), report_id: id(800), results: [result] };
  const [figure] = readHandoverAnswer({ figures: ["f1"] }, run) ?? [];
  assert.ok(figure);
  const author = "Sample Owner";
  const content = () =>
    reportHandoverPdfContent(input([result]), {
      author,
      shown: projectReportHandover(
        {
          report_id: run.report_id,
          summary: [
            {
              ...figure,
              id: id(500),
              decision: "edited",
              note: "Really 7\n\nBacklog: 0 work orders",
            },
          ],
          withheld: [
            { id: id(501), chart: id(9), group: null, reason: "outdated" },
          ],
          commentary: "Two people short.",
        },
        run,
      ),
    });
  assert.deepEqual(content().blocks, [
    { kind: "heading", text: "Drafted by Hum" },
    { kind: "text", text: "Backlog: 1 work order" },
    { kind: "text", text: "Whole site · Data as of 22 Dec 2026, 09:00" },
    { kind: "text", text: "Note added by Sample Owner" },
    {
      kind: "table",
      columns: ["Note, not checked against the report · Sample Owner"],
      rows: [["Really 7"], ["Backlog: 0 work orders"]],
    },
    {
      kind: "text",
      text: "1 drafted line isn’t shown: Hum couldn’t check its figure against this report",
    },
    {
      kind: "table",
      columns: ["Commentary, not checked against the report · Sample Owner"],
      rows: [["Two people short."]],
    },
  ]);

  const { title, facts, blocks } = forReader("pseudo", content);
  const written = blocks.flatMap((block) =>
    block.kind === "table" ? block.columns : "text" in block ? block.text : [],
  );
  const words = [title, ...facts, ...written]
    .join("\n")
    .replaceAll(author, " ")
    .replaceAll("Example Bottling 1", " ");
  assert.deepEqual(untranslatedWords(words), []);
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
