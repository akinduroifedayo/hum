import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/server";
import type { ReportPdfBlock, ReportPdfInput } from "@hum/labels/report-pdf";
import {
  type BacklogOrder,
  backlogAssetText,
  backlogColumnText,
  backlogLocationText,
  backlogOrderCells,
  backlogPriorityText,
  backlogReportCopy,
  backlogTargetText,
  isPriority,
  labourEstimate,
  labourEstimateText,
  NO_CREW,
  type PmComplianceCycle,
  pmComplianceState,
  projectReportChart,
  REPORT_PAGE_ROWS,
  type ReportBlock,
  type ReportChart,
  type ReportComplianceChart,
  type ReportDefinition,
  type ReportFigure,
  type ReportFilterField,
  type ReportGap,
  type ReportGroup,
  type ReportGroupFigure,
  type ReportProjection,
  type ReportResult,
  type ReportUnit,
  reportEvidence,
  sitePhotoTime,
  workOrderStatusLabels,
} from "@hum/session";
import { csvCell } from "./csv.ts";

/** What an export is made from: the chosen charts' whole results, and facts read when it is made. */
export interface ReportExportInput {
  organisation: string;
  site: string;
  timeZone: string;
  /** The site's PM compliance target now. */
  target: number | null;
  name: string;
  pages: ReportDefinition["pages"];
  results: readonly ReportResult[];
  /** The names of the records the charts are filtered to, by id. */
  names: ReadonlyMap<string, string>;
  at: Date;
}

const words = perLanguage(() => ({
  measures: {
    backlog_count: t("server.report-export.measure.backlog_count"),
    backlog_hours: t("server.report-export.measure.backlog_hours"),
    pm_compliance: t("server.report-export.measure.pm_compliance"),
  } satisfies Record<ReportChart["measure"], string>,
  groups: {
    priority: t("server.report-export.group.priority"),
    status: t("server.report-export.group.status"),
    asset: t("server.report-export.group.asset"),
    location: t("server.report-export.group.location"),
    crew: t("server.report-export.group.crew"),
    plan: t("server.report-export.group.plan"),
  } satisfies Record<ReportGroup, string>,
  units: {
    work_orders: t("server.report-export.unit.work_orders"),
    hours: t("server.report-export.unit.hours"),
    percent: t("server.report-export.unit.percent"),
  } satisfies Record<ReportUnit, string>,
  outcomes: {
    on_time: t("server.pm.on_time"),
    early: t("server.pm.early"),
    late: t("server.pm.late"),
    overdue: t("server.pm.overdue"),
    skipped: t("server.pm.skipped"),
    paused: t("server.pm.paused"),
    switched_off: t("server.pm.switched_off"),
  } satisfies Record<PmComplianceCycle["outcome"], string>,
  states: {
    no_data: t("server.report-export.state.no_data"),
    on_target: t("server.report-export.state.on_target"),
    below_target: t("server.report-export.state.below_target"),
  },
  cycleColumns: {
    plan: t("server.report-export.column.plan"),
    asset: t("server.report-export.column.asset"),
    crew: t("server.report-export.column.crew"),
    date: t("server.report-export.column.date"),
    outcome: t("server.report-export.column.outcome"),
    workOrder: t("server.report-export.column.workOrder"),
  } satisfies Record<ReportComplianceChart["columns"][number], string>,
}));

function gapText(gap: ReportGap): string {
  if (gap.kind === "nothing_due")
    return t("server.report-export.gap.nothing_due");
  if (gap.kind !== "unavailable") {
    const { kind, count } = gap;
    return kind === "left_out"
      ? t("server.report-export.gap.left_out", { count })
      : t("server.report-export.gap.missing_estimates", { count });
  }
  switch (gap.reason) {
    case "before_history":
      return t("server.report-export.gap.before_history");
    case "incomplete_history":
      return t("server.report-export.gap.incomplete_history");
    case "dates_not_reached":
      return t("server.report-export.gap.dates_not_reached");
  }
}

function groupText(
  group: ReportGroup | null,
  { label }: ReportGroupFigure,
): string {
  if (label !== null) return label;
  if (group === "crew") return t("server.report-export.noCrew");
  return group === "location"
    ? t("server.report-export.noLocation")
    : t("server.report-export.noAsset");
}

function figureText(unit: ReportUnit, { value }: ReportFigure): string {
  if (value === null) return t("server.report-export.noData");
  switch (unit) {
    case "work_orders":
      return t("server.report-export.workOrders", { count: value });
    case "hours":
      return t("server.report-export.hours", { hours: value.toFixed(1) });
    case "percent":
      return t("server.pm.share_percent", { value });
  }
}

const planText = ({ pm }: PmComplianceCycle) => `${pm.number} ${pm.name}`;

function filterText(
  names: ReportExportInput["names"],
  field: ReportFilterField,
  value: string,
): string {
  const level = Number(value);
  const shown =
    field === "priority" && isPriority(level)
      ? backlogPriorityText(level)
      : value === NO_CREW
        ? t("server.report-export.noCrew")
        : (names.get(value) ?? t("server.report-export.unknownRecord"));
  return t("server.report-export.filter", {
    field:
      field === "crew"
        ? t("server.report-export.column.crew")
        : backlogReportCopy.fields[field],
    value: shown,
  });
}

/** A target belongs to an official measure of the whole site, and so does its state. */
function targetOf(
  { chart }: ReportResult,
  { scope, total }: ReportProjection,
  target: number | null,
): { target: string; state: string | null } {
  if (
    scope === "subset" ||
    chart.measure !== "pm_compliance" ||
    target === null
  )
    return { target: backlogTargetText(scope), state: null };
  const state = pmComplianceState({ rate: total.value }, target);
  return {
    target: t("server.pm.compliance_target_value", { value: target }),
    state: state === "no_target_set" ? null : words.states[state],
  };
}

function datesOf(result: ReportResult): { from: string; to: string } | null {
  if (result.source === "pm_compliance") return result.compliance.range;
  const { dates } = result.chart;
  return dates?.kind === "fixed" ? dates : null;
}

function chartFacts(
  { names, target, timeZone }: ReportExportInput,
  result: ReportResult,
) {
  const { chart } = result;
  const figures = projectReportChart(result);
  const measure = words.measures[chart.measure];
  const filters = Object.entries(chart.filters) as [
    ReportFilterField,
    string | null,
  ][];
  return {
    figures,
    measure,
    title:
      chart.title ??
      (chart.group === null
        ? measure
        : t("server.report-export.grouped", {
            measure,
            group: words.groups[chart.group],
          })),
    scope:
      figures.scope === "site"
        ? t("server.report-export.wholeSite")
        : t("server.report-export.filtered"),
    filters: filters.flatMap(([field, value]) =>
      value === null ? [] : [filterText(names, field, value)],
    ),
    dates: datesOf(result),
    asOf: sitePhotoTime(
      result.source === "backlog" ? result.backlog.as_of : result.as_of,
      timeZone,
    ),
    gaps: figures.gaps.map(gapText),
    ...targetOf(result, figures, target),
  };
}

const csvOf = (rows: readonly (readonly string[])[]) =>
  `\uFEFF${rows
    .map((row) => `${row.map((cell) => csvCell(cell)).join(",")}\r\n`)
    .join("")}`;

const numberCell = (value: number | null) =>
  value === null ? "" : String(value);

/** One row for each chart's whole figure and one for each of its groups. */
export function reportSummaryCsv(input: ReportExportInput): string {
  const rows = [
    [
      t("server.report-export.column.report"),
      t("server.report-export.column.site"),
      t("server.report-export.column.chart"),
      t("server.report-export.column.measure"),
      t("server.report-export.column.scope"),
      t("server.report-export.column.filters"),
      t("server.report-export.column.from"),
      t("server.report-export.column.to"),
      t("server.report-export.column.asOf", { timeZone: input.timeZone }),
      t("server.report-export.column.group"),
      t("server.report-export.column.value"),
      t("server.report-export.column.unit"),
      t("server.report-export.column.records"),
      t("server.report-export.column.countedRecords"),
      t("server.report-export.column.target"),
      t("server.report-export.column.state"),
      t("server.report-export.column.exclusions"),
      t("server.report-export.column.calculation"),
    ],
  ];
  for (const result of input.results) {
    const facts = chartFacts(input, result);
    const { figures } = facts;
    const row = (
      group: string,
      figure: ReportFigure,
      [target, state, exclusions]: readonly [string, string, string],
    ) => [
      input.name,
      input.site,
      facts.title,
      facts.measure,
      facts.scope,
      facts.filters.join("; "),
      facts.dates?.from ?? "",
      facts.dates?.to ?? "",
      facts.asOf,
      group,
      numberCell(figure.value),
      words.units[figures.unit],
      numberCell(figure.records),
      numberCell(figure.counted),
      target,
      state,
      exclusions,
      figures.calculation ?? "",
    ];
    rows.push(
      row(t("server.report-export.total"), figures.total, [
        facts.target,
        facts.state ?? "",
        facts.gaps.join("; "),
      ]),
      ...figures.groups.map((group) =>
        row(groupText(result.chart.group, group), group, [
          backlogTargetText("subset"),
          "",
          "",
        ]),
      ),
    );
  }
  return csvOf(rows);
}

const detailColumns = [
  "chart",
  "measure",
  "workOrder",
  "title",
  "priority",
  "status",
  "hours",
  "asset",
  "location",
  "assignee",
  "plan",
  "crew",
  "date",
  "outcome",
  "doneOn",
  "reason",
  "counted",
  "note",
  "asOf",
] as const;
type DetailRow = Partial<Record<(typeof detailColumns)[number], string>>;

const yesNo = (yes: boolean) =>
  yes ? t("server.report-export.yes") : t("server.report-export.no");

function orderRow(
  order: BacklogOrder,
  measure: ReportChart["measure"],
): DetailRow {
  const estimate = labourEstimate(order);
  const missing = estimate.kind === "missing";
  return {
    workOrder: order.code ?? "",
    title: order.title,
    priority: backlogPriorityText(order.priority),
    status: workOrderStatusLabels[order.status],
    hours: missing ? "" : String(estimate.hundredths / 100),
    asset: order.asset ? backlogAssetText(order.asset) : "",
    location: backlogLocationText(order.locations),
    assignee: order.assigned.map(({ name }) => name).join(", "),
    counted: yesNo(measure === "backlog_count" || !missing),
    note: missing ? labourEstimateText(order) : "",
  };
}

const cycleRow = (cycle: PmComplianceCycle): DetailRow => ({
  workOrder: cycle.work_order?.number ?? "",
  asset: backlogAssetText(cycle.asset),
  plan: planText(cycle),
  crew: cycle.crew?.name ?? "",
  date: cycle.on,
  outcome: words.outcomes[cycle.outcome],
  doneOn: cycle.done_on ?? "",
  reason: cycle.reason ?? "",
  counted: yesNo(
    cycle.outcome !== "paused" && cycle.outcome !== "switched_off",
  ),
});

function detailRows(result: ReportResult, gaps: string[]): DetailRow[] {
  const rows =
    result.source === "backlog"
      ? reportEvidence(result).map((order) =>
          orderRow(order, result.chart.measure),
        )
      : result.source === "pm_compliance"
        ? reportEvidence(result).map(cycleRow)
        : [];
  // A chart with nothing behind it says so, rather than going missing.
  return rows.length > 0
    ? rows
    : [{ note: gaps.join("; ") || t("server.report-export.noRecords") }];
}

/** Every record behind the chosen charts, those left out of a figure too. */
export function reportDetailCsv(input: ReportExportInput): string {
  const heads: Record<(typeof detailColumns)[number], string> = {
    ...words.cycleColumns,
    chart: t("server.report-export.column.chart"),
    measure: t("server.report-export.column.measure"),
    title: t("server.report-export.column.title"),
    priority: t("server.report-export.column.priority"),
    status: t("server.report-export.column.status"),
    hours: t("server.report-export.column.hours"),
    location: t("server.report-export.column.location"),
    assignee: t("server.report-export.column.assignee"),
    doneOn: t("server.report-export.column.doneOn"),
    reason: t("server.report-export.column.reason"),
    counted: t("server.report-export.column.counted"),
    note: t("server.report-export.column.note"),
    asOf: t("server.report-export.column.asOf", { timeZone: input.timeZone }),
  };
  const rows = input.results.flatMap((result) => {
    const { title: chart, measure, asOf, gaps } = chartFacts(input, result);
    return detailRows(result, gaps).map((row): DetailRow => ({
      ...row,
      chart,
      measure,
      asOf,
    }));
  });
  return csvOf(
    [heads, ...rows].map((row: DetailRow) =>
      detailColumns.map((column) => row[column] ?? ""),
    ),
  );
}

function cycleCell(
  cycle: PmComplianceCycle,
  column: ReportComplianceChart["columns"][number],
): string {
  switch (column) {
    case "plan":
      return planText(cycle);
    case "asset":
      return backlogAssetText(cycle.asset);
    case "crew":
      return cycle.crew?.name ?? t("server.report-export.noCrew");
    case "date":
      return cycle.on;
    case "outcome":
      return words.outcomes[cycle.outcome];
    case "workOrder":
      return cycle.work_order?.number ?? "";
  }
}

function recordTable(result: ReportResult): ReportPdfBlock[] {
  if (result.source === "unavailable") return [];
  const total = reportEvidence(result).length;
  if (total === 0)
    return [{ kind: "text", text: t("server.report-export.noRecords") }];
  const more: ReportPdfBlock[] =
    total > REPORT_PAGE_ROWS
      ? [
          {
            kind: "text",
            text: t("server.report-export.moreRecords", {
              shown: REPORT_PAGE_ROWS,
              total,
            }),
          },
        ]
      : [];
  if (result.source === "backlog") {
    const { columns } = result.chart;
    return [
      ...more,
      {
        kind: "table",
        columns: [
          backlogReportCopy.workOrder,
          ...columns.map(backlogColumnText),
        ],
        rows: reportEvidence(result)
          .slice(0, REPORT_PAGE_ROWS)
          .map((order) => [
            [order.code, order.title].filter(Boolean).join(" "),
            ...backlogOrderCells(order, columns).map(({ text }) => text),
          ]),
      },
    ];
  }
  const { columns } = result.chart;
  if (columns.length === 0) return more;
  return [
    ...more,
    {
      kind: "table",
      columns: columns.map((column) => words.cycleColumns[column]),
      rows: reportEvidence(result)
        .slice(0, REPORT_PAGE_ROWS)
        .map((cycle) => columns.map((column) => cycleCell(cycle, column))),
    },
  ];
}

function groupBlocks(
  { chart }: ReportResult,
  { unit, groups }: ReportProjection,
): ReportPdfBlock[] {
  if (chart.presentation === "headline" || groups.length === 0) return [];
  const shown = groups.slice(0, REPORT_PAGE_ROWS).map((group) => ({
    label: groupText(chart.group, group),
    value: figureText(unit, group),
    size: group.value ?? 0,
  }));
  const most =
    unit === "percent" ? 100 : Math.max(...groups.map((g) => g.value ?? 0));
  return [
    ...(groups.length > shown.length
      ? [
          {
            kind: "text" as const,
            text: t("server.report-export.moreGroups", {
              shown: shown.length,
              total: groups.length,
            }),
          },
        ]
      : []),
    chart.presentation === "bar"
      ? {
          kind: "bars",
          bars: shown.map(({ label, value, size }) => ({
            label,
            value,
            share: most > 0 ? size / most : 0,
          })),
        }
      : {
          kind: "table",
          columns: [
            t("server.report-export.column.group"),
            t("server.report-export.column.value"),
          ],
          rows: shown.map(({ label, value }) => [label, value]),
        },
  ];
}

function chartBlocks(
  input: ReportExportInput,
  result: ReportResult,
): ReportPdfBlock[] {
  const facts = chartFacts(input, result);
  const { figures, dates, target, state } = facts;
  const line = (text: string): ReportPdfBlock => ({ kind: "text", text });
  return [
    { kind: "heading", text: facts.title },
    line([facts.measure, facts.scope, ...facts.filters].join(" · ")),
    line(
      [
        ...(dates ? [t("server.report-export.dates", dates)] : []),
        t("server.report-export.asOf", { at: facts.asOf }),
      ].join(" · "),
    ),
    { kind: "figure", text: figureText(figures.unit, figures.total) },
    line(
      state === null
        ? t("server.report-export.target", { target })
        : t("server.report-export.targetState", { target, state }),
    ),
    ...facts.gaps.map(line),
    ...(result.chart.presentation === "table" && result.chart.group === null
      ? recordTable(result)
      : groupBlocks(result, figures)),
    ...(figures.calculation === null ? [] : [line(figures.calculation)]),
  ];
}

/** The report as its author arranged it: every written block, and the chosen charts. */
export function reportPdfContent(
  input: ReportExportInput,
): Omit<ReportPdfInput, "fonts"> {
  const { pages, results, timeZone } = input;
  const titled = (title: string | null, blocks: ReportPdfBlock[]) =>
    title === null || blocks.length === 0
      ? blocks
      : [{ kind: "heading" as const, text: title }, ...blocks];
  const blockOf = (block: ReportBlock): ReportPdfBlock[] => {
    if (block.kind !== "chart") return [{ kind: block.kind, text: block.text }];
    const result = results.find(({ chart }) => chart.id === block.chart);
    return result ? chartBlocks(input, result) : [];
  };
  return {
    organisation: input.organisation,
    title: input.name,
    facts: [
      input.site,
      t("server.report-export.exported", {
        at: sitePhotoTime(input.at, timeZone),
        timeZone,
      }),
    ],
    blocks: pages
      ? pages.tabs.flatMap((tab) =>
          titled(
            tab.title,
            tab.groups.flatMap((group) =>
              titled(group.title, group.blocks.flatMap(blockOf)),
            ),
          ),
        )
      : results.flatMap((result) => chartBlocks(input, result)),
    pageText: (page, count) =>
      t("server.report-export.page", { page, pages: count }),
  };
}
