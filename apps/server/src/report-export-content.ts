import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/server";
import type { ReportPdfBlock, ReportPdfInput } from "@hum/labels/report-pdf";
import {
  type BacklogLimits,
  type BacklogMeasure,
  type BacklogOrder,
  type BacklogTarget,
  backlogAssetText,
  backlogColumnText,
  backlogJudgement,
  backlogLimitText,
  backlogLocationText,
  backlogOrderCells,
  backlogPriorityText,
  backlogReportCopy,
  backlogTargetLine,
  creditedWords,
  type DowntimeRecords,
  dayIn,
  daysBetween,
  downtimeCauseText,
  isPriority,
  isReportBacklogChart,
  isReportCostChart,
  isReportPartsChart,
  isReportReliabilityChart,
  labourEstimate,
  labourEstimateText,
  movementMoney,
  NO_CREW,
  type PmComplianceCycle,
  pmComplianceState,
  previousReportResult,
  projectReportChart,
  REPORT_PAGE_ROWS,
  type ReportBlock,
  type ReportChart,
  type ReportComplianceChart,
  type ReportCostChart,
  type ReportDefinition,
  type ReportFigure,
  type ReportFilterField,
  type ReportGap,
  type ReportHandoverLine,
  type ReportHandoverProjection,
  type ReportPartsChart,
  type ReportProjection,
  type ReportRecordField,
  type ReportReliabilityChart,
  type ReportResult,
  type ReportUncheckedText,
  reportDowntimeRecords,
  reportEvidence,
  sitePhotoTime,
  stopRecordTime,
  workOrderStatusLabels,
} from "@hum/session";
import {
  chargeMoney,
  isCounted,
  isOtherCurrency,
  type MaintenanceCost,
  type MaintenanceCostPosting,
  maintenanceCostKindLabel,
  maintenanceCostRounding,
  noFigureText,
  otherCurrenciesText,
  projectMaintenanceCost,
} from "@hum/session/report-cost";
import type { PartUsageReportMovement } from "@hum/session/report-parts";
import type { ReportDays } from "@hum/session/report-period";
import {
  type ReliabilityEvent,
  type ReliabilityMeasure,
  reliabilityTargetView,
} from "@hum/session/report-reliability";
import { costTargetText, type SiteTargets } from "@hum/session/site-targets";
import { csvCell } from "./csv.ts";
import {
  type ReportCell,
  reportExportDetails,
  reportNumberCell,
} from "./report-export-details.ts";
import {
  type ReportShiftNames,
  reportAmountText,
  reportExportWords,
  reportGroupText,
  reportShiftNames,
  reportShiftText,
  reportUnitText,
} from "./report-export-words.ts";

/** What an export is made from: the chosen charts' whole results, and facts read when it is made. */
export interface ReportExportInput {
  organisation: string;
  site: string;
  timeZone: string;
  /** The site's PM compliance target now. */
  target: number | null;
  /** The site's Backlog limits now, which may differ from the run's. */
  backlogLimits: BacklogLimits;
  /** The site's stop and cost targets now; no `cost` for a reader who may not see labour cost. */
  siteTargets: SiteTargets;
  name: string;
  pages: ReportDefinition["pages"];
  results: readonly ReportResult[];
  /** The names of the records the charts are filtered to, by id. */
  names: ReadonlyMap<string, string>;
  at: Date;
}

type Column<Chart extends ReportChart> = Chart["columns"][number];
type ChartFilterField = ReportFilterField | ReportRecordField;

const words = perLanguage(() => ({
  filters: {
    ...backlogReportCopy.fields,
    crew: t("server.report-export.column.crew"),
    plan: t("server.report-export.column.plan"),
    part: t("server.report-export.column.part"),
    storeroom: t("server.report-export.column.storeroom"),
    asset_type: t("server.report-export.column.assetType"),
  } satisfies Record<ChartFilterField, string>,
  states: {
    no_data: t("server.report-export.state.no_data"),
    on_target: t("server.report-export.state.on_target"),
    below_target: t("server.report-export.state.below_target"),
    over_target: t("server.report-export.state.over_target"),
  },
  periods: {
    current: t("server.report-export.period.current"),
    previous: t("server.report-export.period.previous"),
  },
  movements: {
    issue: t("server.report-export.movement.issue"),
    return: t("server.report-export.movement.return"),
  } satisfies Record<PartUsageReportMovement["kind"], string>,
  cycleColumns: {
    plan: t("server.report-export.column.plan"),
    asset: t("server.report-export.column.asset"),
    crew: t("server.report-export.column.crew"),
    date: t("server.report-export.column.date"),
    outcome: t("server.report-export.column.outcome"),
    workOrder: t("server.report-export.column.workOrder"),
  } satisfies Record<Column<ReportComplianceChart>, string>,
  eventColumns: {
    asset: t("server.report-export.column.asset"),
    from: t("server.report-export.column.from"),
    to: t("server.report-export.column.to"),
    hours: t("server.report-export.column.length"),
    workOrder: t("server.report-export.column.workOrder"),
  } satisfies Record<Column<ReportReliabilityChart>, string>,
  costColumns: {
    date: t("server.report-export.column.date"),
    kind: t("server.report-export.column.kind"),
    item: t("server.report-export.column.item"),
    workOrder: t("server.report-export.column.workOrder"),
    asset: t("server.report-export.column.asset"),
    location: t("server.report-export.column.location"),
    costCentre: t("server.report-export.column.costCentre"),
    amount: t("server.report-export.column.amount"),
  } satisfies Record<Column<ReportCostChart>, string>,
  partsColumns: {
    date: t("server.report-export.column.date"),
    part: t("server.report-export.column.part"),
    storeroom: t("server.report-export.column.storeroom"),
    kind: t("server.report-export.column.kind"),
    quantity: t("server.report-export.column.quantity"),
    workOrder: t("server.report-export.column.workOrder"),
  } satisfies Record<Column<ReportPartsChart>, string>,
}));

function gapText(
  gap: ReportGap,
  source: ReportResult["source"],
  timeZone: string,
): string {
  switch (gap.kind) {
    case "nothing_due":
      return t("server.report-export.gap.nothing_due");
    case "no_events":
      return t("server.report-export.gap.no_events");
    case "excludes_labour":
      return t("server.report-export.gap.excludes_labour");
    case "mixed_units":
      return t("server.report-export.gap.mixed_units");
    case "missing_estimates":
      return t("server.report-export.gap.missing_estimates", {
        count: gap.count,
      });
    case "ongoing":
      return t("server.report-export.gap.ongoing", { count: gap.count });
    case "no_cost":
      return t("server.report-export.gap.no_cost", { count: gap.count });
    case "left_out":
      return source === "asset_stops"
        ? t("server.report-export.gap.uncovered", { count: gap.count })
        : t("server.report-export.gap.left_out", { count: gap.count });
    case "history_starts":
      return gap.at === null
        ? t("server.report-export.gap.no_history")
        : t("server.report-export.gap.history_starts", {
            at: sitePhotoTime(gap.at, timeZone),
          });
    case "unavailable":
      break;
  }
  switch (gap.reason) {
    case "before_history":
      return t("server.report-export.gap.before_history");
    case "incomplete_history":
      return t("server.report-export.gap.incomplete_history");
    case "dates_not_reached":
      return t("server.report-export.gap.dates_not_reached");
    case "empty_period":
      return t("server.report-export.gap.empty_period");
  }
}

/** What a cost figure leaves out because it is in another currency. */
const otherCurrencyNotes = ({ other_currencies }: ReportFigure): string[] =>
  other_currencies ? [otherCurrenciesText(other_currencies)] : [];

/** The same and more for a group, which has no gaps of its own. */
function groupNotes(result: ReportResult, group: ReportFigure): string[] {
  if (result.source !== "maintenance_cost") return [];
  const { records, counted, other_currencies = [] } = group;
  const elsewhere = other_currencies.reduce(
    (sum, each) => sum + each.records,
    0,
  );
  const unpriced = (records ?? 0) - (counted ?? 0) - elsewhere;
  return [
    ...otherCurrencyNotes(group),
    ...(unpriced > 0
      ? [t("server.report-export.gap.no_cost", { count: unpriced })]
      : []),
  ];
}

/** Why what is exported may not add up to the total to the last cent. */
function roundingNotes(result: ReportResult): string[] {
  if (result.source !== "maintenance_cost") return [];
  const differing = maintenanceCostRounding(result.cost, result.chart);
  return differing.flatMap(({ currency, records, groups }) => [
    t("server.report-export.rounding.records", {
      amount: movementMoney(currency, records),
    }),
    ...(groups === null
      ? []
      : [
          t("server.report-export.rounding.groups", {
            amount: movementMoney(currency, groups),
          }),
        ]),
  ]);
}

const planText = ({ pm }: PmComplianceCycle) => `${pm.number} ${pm.name}`;

function filterText(
  names: ReportExportInput["names"],
  field: ChartFilterField,
  value: string,
): string {
  const level = Number(value);
  const shown =
    field === "priority" && isPriority(level)
      ? backlogPriorityText(level)
      : value === NO_CREW
        ? field === "location"
          ? t("server.report-export.noLocation")
          : t("server.report-export.noCrew")
        : (names.get(value) ?? t("server.report-export.unknownRecord"));
  return t("server.report-export.filter", {
    field: words.filters[field],
    value: shown,
  });
}

interface TargetText {
  target: string | null;
  state: string | null;
}

function backlogTargetOf(
  result: ReportResult,
  measure: BacklogMeasure,
  limits: BacklogLimits,
): TargetText {
  const limit = limits[measure];
  if (limit === null)
    return { target: backlogLimitText(measure, null), state: null };
  const judged: BacklogTarget =
    result.source === "backlog"
      ? backlogJudgement(result.backlog.orders, limits, "whole_site")[measure]
      : { state: "no_data", limit };
  return {
    target:
      measure === "count"
        ? t("server.backlog.countLimitValue", { value: limit })
        : t("server.backlog.hoursLimitValue", { value: limit.toFixed(1) }),
    state: backlogTargetLine(measure, judged).state,
  };
}

const NO_TARGET: TargetText = { target: null, state: null };
const notSet = (): TargetText => ({
  target: backlogLimitText("count", null),
  state: null,
});

function stopTargetText(measure: ReliabilityMeasure, hours: number): string {
  const value = hours.toFixed(1);
  switch (measure) {
    case "downtime":
      return t("server.targets.downtimeValue", { value });
    case "time_to_repair":
      return t("server.targets.timeToRepairValue", { value });
    case "time_between_stops":
      return t("server.targets.timeBetweenStopsValue", { value });
  }
}

function stopTargetOf(
  result: ReportResult,
  chart: ReportReliabilityChart,
  value: number | null,
  targets: SiteTargets,
): TargetText {
  const entered = targets[chart.measure];
  if (entered === null) return notSet();
  const target = stopTargetText(chart.measure, entered);
  if (result.source !== "asset_stops")
    return { target, state: words.states.no_data };
  const { period } = result.reliability;
  const judged = reliabilityTargetView({ targets, period }, chart, value);
  if (!("entered" in judged)) return NO_TARGET;
  const missed =
    judged.direction === "at_most"
      ? words.states.over_target
      : words.states.below_target;
  return {
    target:
      judged.days === null
        ? target
        : t("server.report-export.scaledTarget", {
            target,
            scaled: t("server.report-export.hours", {
              hours: judged.applied.toFixed(1),
            }),
            count: judged.days,
          }),
    state: judged.state === "off_target" ? missed : words.states[judged.state],
  };
}

function costTargetOf(
  result: ReportResult,
  chart: ReportCostChart,
  { cost: entered, currency }: SiteTargets,
): TargetText {
  if (entered === undefined) return NO_TARGET;
  if (entered === null) return notSet();
  const target = t("server.targets.costValue", {
    value: costTargetText(entered, currency),
  });
  if (result.source !== "maintenance_cost")
    return { target, state: words.states.no_data };
  const { cost } = result;
  if (cost.currency !== currency) return NO_TARGET;
  const judged = projectMaintenanceCost(cost, chart, entered).target;
  if (!judged || !("scaled" in judged)) return NO_TARGET;
  return {
    target: t("server.report-export.scaledTarget", {
      target,
      scaled: costTargetText(judged.scaled, currency),
      count: daysBetween(cost.range.from, cost.range.to) + 1,
    }),
    state:
      judged.state === "off_target"
        ? words.states.over_target
        : words.states.on_target,
  };
}

/**
 * A target belongs to an official measure of the whole site, and so does its
 * state. Null where the measure, or what its reader may see of it, has none.
 */
function targetOf(
  result: ReportResult,
  { scope, total }: ReportProjection,
  { target, backlogLimits, siteTargets }: ReportExportInput,
): TargetText {
  const { chart } = result;
  if (
    isReportPartsChart(chart) ||
    (isReportCostChart(chart) &&
      (chart.measure !== "cost_total" || siteTargets.cost === undefined)) ||
    (result.source === "maintenance_cost" && result.cost.excludes_labour)
  )
    return NO_TARGET;
  if (scope === "subset")
    return { target: backlogReportCopy.targetSubset, state: null };
  if (isReportBacklogChart(chart))
    return backlogTargetOf(
      result,
      chart.measure === "backlog_count" ? "count" : "hours",
      backlogLimits,
    );
  if (isReportReliabilityChart(chart))
    return stopTargetOf(result, chart, total.value, siteTargets);
  if (isReportCostChart(chart)) return costTargetOf(result, chart, siteTargets);
  if (target === null) return notSet();
  const state = pmComplianceState({ rate: total.value }, target);
  return {
    target: t("server.pm.compliance_target_value", { value: target }),
    state: state === "no_target_set" ? null : words.states[state],
  };
}

function datesOf(result: ReportResult): ReportDays | null {
  switch (result.source) {
    case "pm_compliance":
      return result.compliance.range;
    case "asset_stops":
      return result.reliability.period;
    case "maintenance_cost":
      return result.cost.range;
    case "part_usage":
      return result.usage.range;
    case "backlog":
    case "unavailable": {
      const ran = result.period?.dates;
      if (ran) return ran.state === "dated" ? ran.current : null;
      const { dates } = result.chart;
      return dates?.kind === "fixed" ? dates : null;
    }
  }
}

function asOf(result: ReportResult): string {
  switch (result.source) {
    case "backlog":
      return result.backlog.as_of;
    case "asset_stops":
      return result.reliability.as_of;
    case "maintenance_cost":
      return result.cost.as_of;
    case "part_usage":
      return result.usage.as_of;
    case "pm_compliance":
    case "unavailable":
      return result.as_of;
  }
}

interface PeriodReading {
  result: ReportResult;
  dates: ReportDays | null;
  which: "current" | "previous" | null;
  shiftNames: ReportShiftNames;
}

function readingsOf(result: ReportResult): [PeriodReading, ...PeriodReading[]] {
  const dates = datesOf(result);
  const previous = previousReportResult(result);
  const shiftNames = reportShiftNames(previous ? [result, previous] : [result]);
  if (!previous || !("period" in result))
    return [{ result, dates, which: null, shiftNames }];
  const ran = result.period?.dates;
  return [
    { result, dates, which: "current", shiftNames },
    {
      result: previous,
      dates: ran?.state === "dated" ? ran.previous : null,
      which: "previous",
      shiftNames,
    },
  ];
}

const comparesPeriods = ({ results }: ReportExportInput) =>
  results.some((result) => previousReportResult(result) !== null);

const daysText = ({ from, to }: ReportDays) =>
  t("server.report-export.dates", { from, to });

const periodText = ({ which, dates }: PeriodReading) =>
  which === null
    ? ""
    : [words.periods[which], ...(dates ? [daysText(dates)] : [])].join(" · ");

function chartFacts(
  input: ReportExportInput,
  { result, dates, which }: PeriodReading,
) {
  const { names, timeZone } = input;
  const { chart } = result;
  const figures = projectReportChart(result);
  const official = reportExportWords.measures[chart.measure];
  const withoutLabour = figures.gaps.some(
    ({ kind }) => kind === "excludes_labour",
  );
  const measure =
    withoutLabour && chart.measure === "cost_total"
      ? t("server.report-export.excludingLabour", { measure: official })
      : official;
  const filters = Object.entries(chart.filters) as [
    ChartFilterField,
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
            group: reportExportWords.groups[chart.group],
          })),
    scope:
      figures.scope === "site"
        ? t("server.report-export.wholeSite")
        : t("server.report-export.filtered"),
    filters: filters.flatMap(([field, value]) =>
      value === null ? [] : [filterText(names, field, value)],
    ),
    dates,
    asOf: sitePhotoTime(asOf(result), timeZone),
    currency:
      result.source === "maintenance_cost" ? result.cost.currency : null,
    /** Labour's own chart, for someone who may not see labour cost. */
    withheld: withoutLabour && chart.measure === "cost_labour",
    gaps: [
      ...figures.gaps.map((gap) => gapText(gap, result.source, timeZone)),
      ...otherCurrencyNotes(figures.total),
      ...roundingNotes(result),
    ],
    ...(which === "previous" ? NO_TARGET : targetOf(result, figures, input)),
  };
}

function reportCsvCell(cell: ReportCell): string {
  if (typeof cell === "string") return csvCell(cell);
  return `"${typeof cell === "number" ? cell : cell.decimal}"`;
}

const csvOf = (rows: readonly (readonly ReportCell[])[]) =>
  `\uFEFF${rows
    .map((row) => `${row.map(reportCsvCell).join(",")}\r\n`)
    .join("")}`;

/**
 * One row for each chart's whole figure and one for each of its groups, then
 * the figures of its pivot, calculation and drawn view. A chart that compares
 * periods has these for each, and only then is there a Period column.
 */
export function reportSummaryCsv(input: ReportExportInput): string {
  const compared = comparesPeriods(input);
  const rows: ReportCell[][] = [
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
      ...(compared ? [t("server.report-export.column.period")] : []),
    ],
  ];
  for (const reading of input.results.flatMap(readingsOf)) {
    const { result } = reading;
    const facts = chartFacts(input, reading);
    const { figures } = facts;
    const period = compared ? [periodText(reading)] : [];
    const source = (measure: string) => [
      input.name,
      input.site,
      facts.title,
      measure,
      facts.scope,
      facts.filters.join("; "),
      facts.dates?.from ?? "",
      facts.dates?.to ?? "",
      facts.asOf,
    ];
    const row = (
      group: string,
      figure: ReportFigure,
      target: string,
      state: string,
      exclusions: readonly string[],
    ): ReportCell[] => [
      ...source(facts.measure),
      group,
      reportNumberCell(figure.value),
      reportUnitText(figures.unit, figure, facts.currency),
      reportNumberCell(figure.records),
      reportNumberCell(figure.counted),
      target,
      state,
      // An empty value cell must not read as zero.
      (figure.value === null && figure.other_currencies && facts.currency
        ? [noFigureText(facts.currency), ...exclusions]
        : exclusions
      ).join("; "),
      figures.calculation ?? "",
      ...period,
    ];
    rows.push(
      row(
        t("server.report-export.total"),
        figures.total,
        facts.target ?? "",
        facts.state ?? "",
        facts.gaps,
      ),
      ...figures.groups.map((group) =>
        row(
          reportGroupText(result.chart.group, group),
          group,
          facts.target === null ? "" : backlogReportCopy.targetSubset,
          "",
          groupNotes(result, group),
        ),
      ),
      ...reportExportDetails(result, reading.shiftNames).figures.map(
        (each): ReportCell[] => [
          ...source(each.measure),
          each.group,
          each.value,
          each.unit,
          each.records,
          each.counted,
          "",
          "",
          each.exclusions,
          each.calculation,
          ...period,
        ],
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
  "from",
  "to",
  "length",
  "kind",
  "item",
  "part",
  "storeroom",
  "quantity",
  "stockUnit",
  "costCentre",
  "amount",
  "currency",
  "counted",
  "note",
  "asOf",
  "cause",
  "shift",
  "shiftDay",
  "exactFrom",
  "exactTo",
  "period",
] as const;
type DetailColumn = (typeof detailColumns)[number];
type DetailRow = Partial<Record<DetailColumn, ReportCell>>;

const shiftColumns: ReadonlySet<DetailColumn> = new Set([
  "shift",
  "shiftDay",
  "exactFrom",
  "exactTo",
]);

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
    title: creditedWords(order.title, order.title_by),
    priority: backlogPriorityText(order.priority),
    status: workOrderStatusLabels[order.status],
    hours: missing ? "" : estimate.hundredths / 100,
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
  outcome: reportExportWords.outcomes[cycle.outcome],
  doneOn: cycle.done_on ?? "",
  reason: cycle.reason ?? "",
  counted: yesNo(
    cycle.outcome !== "paused" && cycle.outcome !== "switched_off",
  ),
});

const eventHours = ({ from, to }: ReliabilityEvent) =>
  Math.round((Date.parse(to) - Date.parse(from)) / 36_000) / 100;
const eventTime = (
  event: ReliabilityEvent,
  end: "from" | "to",
  timeZone: string,
) =>
  stopRecordTime(event.stops, event[end], sitePhotoTime(event[end], timeZone));
const eventOrders = ({ stops }: ReliabilityEvent) =>
  [...new Set(stops.flatMap(({ work_order }) => work_order?.code ?? []))].join(
    ", ",
  );

const stopEvents = (
  event: ReliabilityEvent,
  asOf: string,
): ReliabilityEvent[] =>
  event.stops.flatMap((stop) => {
    const { stopped_at, restarted_at } = stop;
    const end = Date.parse(event.to);
    const from = Math.max(Date.parse(stopped_at), Date.parse(event.from));
    const to =
      restarted_at === null ? end : Math.min(Date.parse(restarted_at), end);
    return from < to
      ? [
          {
            ...event,
            from: new Date(from).toISOString(),
            to: new Date(to).toISOString(),
            ongoing:
              restarted_at === null ||
              Date.parse(restarted_at) > Date.parse(asOf),
            stops: [stop],
          },
        ]
      : [];
  });

const shareTime = (a: ReliabilityEvent, b: ReliabilityEvent) =>
  Date.parse(a.from) < Date.parse(b.to) &&
  Date.parse(b.from) < Date.parse(a.to);

function causeNames(events: readonly ReliabilityEvent[]): Map<string, string> {
  const names = new Map<string, string>();
  for (const { stops } of events)
    for (const { cause } of stops)
      if (cause && !names.has(cause.key))
        names.set(cause.key, downtimeCauseText(cause));
  return names;
}

const eventCauses = (
  { stops }: ReliabilityEvent,
  names: ReadonlyMap<string, string>,
) =>
  [
    ...new Set(
      stops.flatMap(({ cause }) =>
        cause === undefined
          ? []
          : [
              reportGroupText("cause", {
                label: cause && (names.get(cause.key) ?? null),
              }),
            ],
      ),
    ),
  ].join(", ");

type StopsResult = Extract<ReportResult, { source: "asset_stops" }>;
type StopPieces = ReadonlyMap<string, DowntimeRecords["pieces"]>;

interface EventPart {
  event: ReliabilityEvent;
  shift: DetailRow;
}

function splitsByShift(result: ReportResult): boolean {
  if (result.source !== "asset_stops") return false;
  const { chart, reliability, page } = result;
  const { measure, options, pivot } = chart;
  return (
    measure === "downtime" &&
    !page &&
    reliability.calendar !== undefined &&
    (options?.view === "heatmap" ||
      (pivot !== undefined &&
        [...pivot.rows, ...pivot.columns].some((field) => field === "shift")))
  );
}

function stopPieces(result: StopsResult): StopPieces {
  const pieces = new Map<string, DowntimeRecords["pieces"][number][]>();
  for (const piece of reportDowntimeRecords(result).pieces) {
    const own = pieces.get(piece.stop.id);
    if (own) own.push(piece);
    else pieces.set(piece.stop.id, [piece]);
  }
  for (const own of pieces.values()) own.sort((a, b) => a.from - b.from);
  return pieces;
}

const shiftParts = (
  whole: ReliabilityEvent,
  asOf: string,
  pieces: StopPieces,
  shiftNames: ReportShiftNames,
): EventPart[] =>
  stopEvents(whole, asOf).flatMap((event) =>
    event.stops.flatMap(({ id }) =>
      (pieces.get(id) ?? []).map((piece) => {
        const from = new Date(piece.from).toISOString();
        const to = new Date(piece.to).toISOString();
        const ongoing =
          whole.ongoing && event.ongoing && piece.to === Date.parse(whole.to);
        return {
          event: { ...event, from, to, ongoing },
          shift: {
            shift: reportShiftText(shiftNames, piece.shift.key),
            shiftDay: piece.day,
            exactFrom: from,
            exactTo: to,
          },
        };
      }),
    ),
  );

function eventRows(
  result: StopsResult,
  timeZone: string,
  shiftNames: ReportShiftNames,
): DetailRow[] {
  const { measure, options, pivot } = result.chart;
  const { as_of } = result.reliability;
  const byStop =
    pivot !== undefined ||
    options?.view === "pareto" ||
    options?.view === "heatmap";
  const pieces = splitsByShift(result) ? stopPieces(result) : null;
  const partsOf = (event: ReliabilityEvent): EventPart[] =>
    pieces
      ? shiftParts(event, as_of, pieces, shiftNames)
      : (byStop ? stopEvents(event, as_of) : [event]).map((each) => ({
          event: each,
          shift: {},
        }));
  const shown = reportEvidence(result).flatMap((whole) => {
    const parts = partsOf(whole);
    return parts.map((part) => {
      const shared = parts.filter(
        (other) => other !== part && shareTime(other.event, part.event),
      );
      const ownStop = ({ event }: EventPart) =>
        event.stops[0]?.id === part.event.stops[0]?.id;
      return {
        ...part,
        overlaps: shared.some((other) => !ownStop(other)),
        shiftOverlaps: shared.some(ownStop),
      };
    });
  });
  const names = causeNames(shown.map(({ event }) => event));
  return shown.map(({ event, shift, overlaps, shiftOverlaps }) => ({
    ...shift,
    workOrder: eventOrders(event),
    asset: backlogAssetText(event.asset),
    from: eventTime(event, "from", timeZone),
    to: eventTime(event, "to", timeZone),
    length: eventHours(event),
    cause: measure === "time_between_stops" ? "" : eventCauses(event, names),
    counted: yesNo(event.counted),
    note: [
      ...(event.ongoing ? [t("server.report-export.stillStopped")] : []),
      ...(overlaps ? [t("server.report-export.stopOverlaps")] : []),
      ...(shiftOverlaps ? [t("server.report-export.shiftOverlaps")] : []),
    ].join("; "),
  }));
}

const postingDay = ({ at }: MaintenanceCostPosting, timeZone: string) =>
  dayIn(timeZone, new Date(at));
const postingAsset = ({ assets }: MaintenanceCostPosting) => {
  const asset = assets.at(-1);
  return asset ? backlogAssetText(asset) : "";
};
const postingKind = ({ kind }: MaintenanceCostPosting) =>
  maintenanceCostKindLabel(kind) ?? "";

const postingRow = (
  posting: MaintenanceCostPosting,
  { currency, time_zone }: MaintenanceCost,
): DetailRow => ({
  workOrder: posting.work_order?.code ?? "",
  asset: postingAsset(posting),
  location: backlogLocationText(posting.locations),
  date: postingDay(posting, time_zone),
  kind: postingKind(posting),
  item: posting.name,
  costCentre: posting.cost_centre ?? "",
  amount: Number(posting.amount),
  currency: posting.currency ?? currency,
  counted: yesNo(isCounted(posting)),
  note: posting.no_cost
    ? t("server.report-export.noPrice")
    : isOtherCurrency(posting)
      ? t("server.report-export.otherCurrency", { currency })
      : "",
});

const movementRow = (
  movement: PartUsageReportMovement,
  timeZone: string,
  counted: boolean,
): DetailRow => ({
  workOrder: movement.work_order?.code ?? "",
  asset: movement.asset ? backlogAssetText(movement.asset) : "",
  date: dayIn(timeZone, new Date(movement.made_at)),
  kind: words.movements[movement.kind],
  part: backlogAssetText(movement.part),
  storeroom: movement.storeroom.name,
  quantity: Number(movement.quantity),
  stockUnit: movement.part.stock_unit,
  costCentre: movement.cost_centre ?? "",
  counted: yesNo(counted),
});

function recordRows(
  { result, shiftNames }: PeriodReading,
  { total }: ReportProjection,
  timeZone: string,
): DetailRow[] {
  switch (result.source) {
    case "backlog":
      return reportEvidence(result).map((order) =>
        orderRow(order, result.chart.measure),
      );
    case "pm_compliance":
      return reportEvidence(result).map(cycleRow);
    case "asset_stops":
      return eventRows(result, timeZone, shiftNames);
    case "maintenance_cost":
      return reportEvidence(result).map((posting) =>
        postingRow(posting, result.cost),
      );
    case "part_usage":
      return reportEvidence(result).map((movement) =>
        movementRow(movement, timeZone, total.value !== null),
      );
    case "unavailable":
      return [];
  }
}

/**
 * Every record behind the chosen charts, those left out of a figure too. A
 * record in both periods a chart compares has a row for each. A chart split by
 * shift has a row for each part of a stop inside a shift run or outside them
 * all, and only then are there shift columns.
 */
export function reportDetailCsv(input: ReportExportInput): string {
  const { timeZone } = input;
  const compared = comparesPeriods(input);
  const readings = input.results.flatMap(readingsOf);
  const byShift = readings.some(({ result }) => splitsByShift(result));
  const columns = detailColumns.filter(
    (column) =>
      (compared || column !== "period") &&
      (byShift || !shiftColumns.has(column)),
  );
  const heads: Record<DetailColumn, string> = {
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
    from: t("server.report-export.column.fromTime", { timeZone }),
    to: t("server.report-export.column.toTime", { timeZone }),
    length: t("server.report-export.column.length"),
    kind: t("server.report-export.column.kind"),
    item: t("server.report-export.column.item"),
    part: t("server.report-export.column.part"),
    storeroom: t("server.report-export.column.storeroom"),
    quantity: t("server.report-export.column.quantity"),
    stockUnit: t("server.report-export.column.stockUnit"),
    costCentre: t("server.report-export.column.costCentre"),
    amount: t("server.report-export.column.amount"),
    currency: t("server.report-export.column.currency"),
    counted: t("server.report-export.column.counted"),
    note: t("server.report-export.column.note"),
    asOf: t("server.report-export.column.asOf", { timeZone }),
    cause: t("server.report-export.column.cause"),
    shift: t("server.report-export.column.shift"),
    shiftDay: t("server.report-export.column.shiftDay"),
    exactFrom: t("server.report-export.column.exactFrom"),
    exactTo: t("server.report-export.column.exactTo"),
    period: t("server.report-export.column.period"),
  };
  const rows = readings.flatMap((reading) => {
    const facts = chartFacts(input, reading);
    const { title: chart, measure, asOf, gaps } = facts;
    const period = periodText(reading);
    const records = recordRows(reading, facts.figures, timeZone);
    // A chart with nothing behind it says so, rather than going missing.
    const shown: DetailRow[] =
      records.length > 0
        ? records
        : [{ note: gaps.join("; ") || t("server.report-export.noRecords") }];
    return shown.map((row) => ({ ...row, chart, measure, asOf, period }));
  });
  return csvOf(
    [heads, ...rows].map((row: DetailRow) =>
      columns.map((column) => row[column] ?? ""),
    ),
  );
}

function cycleCell(
  cycle: PmComplianceCycle,
  column: Column<ReportComplianceChart>,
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
      return reportExportWords.outcomes[cycle.outcome];
    case "workOrder":
      return cycle.work_order?.number ?? "";
  }
}

function eventCell(
  event: ReliabilityEvent,
  column: Column<ReportReliabilityChart>,
  timeZone: string,
): string {
  switch (column) {
    case "asset":
      return backlogAssetText(event.asset);
    case "from":
      return eventTime(event, "from", timeZone);
    case "to":
      return event.ongoing
        ? t("server.report-export.stillStopped")
        : eventTime(event, "to", timeZone);
    case "hours":
      return String(eventHours(event));
    case "workOrder":
      return eventOrders(event);
  }
}

function postingCell(
  posting: MaintenanceCostPosting,
  column: Column<ReportCostChart>,
  { currency, time_zone }: MaintenanceCost,
): string {
  switch (column) {
    case "date":
      return postingDay(posting, time_zone);
    case "kind":
      return postingKind(posting);
    case "item":
      return posting.name;
    case "workOrder":
      return posting.work_order?.code ?? "";
    case "asset":
      return postingAsset(posting);
    case "location":
      return backlogLocationText(posting.locations);
    case "costCentre":
      return posting.cost_centre ?? "";
    case "amount":
      return posting.no_cost
        ? t("server.report-export.noPrice")
        : chargeMoney(posting, currency);
  }
}

function movementCell(
  movement: PartUsageReportMovement,
  column: Column<ReportPartsChart>,
  timeZone: string,
): string {
  switch (column) {
    case "date":
      return dayIn(timeZone, new Date(movement.made_at));
    case "part":
      return backlogAssetText(movement.part);
    case "storeroom":
      return movement.storeroom.name;
    case "kind":
      return words.movements[movement.kind];
    case "quantity":
      return t("server.report-export.quantity", {
        value: Number(movement.quantity),
        unit: movement.part.stock_unit,
      });
    case "workOrder":
      return movement.work_order?.code ?? "";
  }
}

/** The first records behind a chart, under the columns its author chose. */
function firstRecords(
  result: Exclude<ReportResult, { source: "unavailable" }>,
  timeZone: string,
): { columns: string[]; rows: string[][] } {
  const first = <T>(rows: readonly T[]) => rows.slice(0, REPORT_PAGE_ROWS);
  switch (result.source) {
    case "backlog": {
      const { columns } = result.chart;
      return {
        columns: [
          backlogReportCopy.workOrder,
          ...columns.map(backlogColumnText),
        ],
        rows: first(reportEvidence(result)).map((order) => [
          [order.code, creditedWords(order.title, order.title_by)]
            .filter(Boolean)
            .join(" "),
          ...backlogOrderCells(order, columns).map(({ text }) => text),
        ]),
      };
    }
    case "pm_compliance": {
      const { columns } = result.chart;
      return {
        columns: columns.map((column) => words.cycleColumns[column]),
        rows: first(reportEvidence(result)).map((cycle) =>
          columns.map((column) => cycleCell(cycle, column)),
        ),
      };
    }
    case "asset_stops": {
      const { columns } = result.chart;
      return {
        columns: columns.map((column) => words.eventColumns[column]),
        rows: first(reportEvidence(result)).map((event) =>
          columns.map((column) => eventCell(event, column, timeZone)),
        ),
      };
    }
    case "maintenance_cost": {
      const { columns } = result.chart;
      return {
        columns: columns.map((column) => words.costColumns[column]),
        rows: first(reportEvidence(result)).map((posting) =>
          columns.map((column) => postingCell(posting, column, result.cost)),
        ),
      };
    }
    case "part_usage": {
      const { columns } = result.chart;
      return {
        columns: columns.map((column) => words.partsColumns[column]),
        rows: first(reportEvidence(result)).map((movement) =>
          columns.map((column) => movementCell(movement, column, timeZone)),
        ),
      };
    }
  }
}

function recordTable(result: ReportResult, timeZone: string): ReportPdfBlock[] {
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
  const table = firstRecords(result, timeZone);
  return table.columns.length === 0
    ? more
    : [...more, { kind: "table", ...table }];
}

function groupBlocks(
  result: ReportResult,
  { unit, groups }: ReportProjection,
  currency: string | null,
): ReportPdfBlock[] {
  const { chart } = result;
  if (chart.presentation === "headline" || groups.length === 0) return [];
  const shown = groups.slice(0, REPORT_PAGE_ROWS).map((group) => ({
    notes: groupNotes(result, group),
    label: reportGroupText(chart.group, group),
    value: reportAmountText(unit, group, currency),
    size: group.value ?? 0,
  }));
  const most =
    unit === "percent" ? 100 : Math.max(...groups.map((g) => g.value ?? 0));
  // Bars compare lengths, which means nothing between litres and boxes.
  const oneUnit = new Set(groups.map((group) => group.stock_unit)).size === 1;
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
    chart.presentation === "bar" && oneUnit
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
    ...shown.flatMap(({ label, notes }) =>
      notes.map((note) => ({
        kind: "text" as const,
        text: t("server.report-export.groupNote", { group: label, note }),
      })),
    ),
  ];
}

const chartBlocks = (
  input: ReportExportInput,
  result: ReportResult,
): ReportPdfBlock[] =>
  readingsOf(result).flatMap((reading) => readingBlocks(input, reading));

function readingBlocks(
  input: ReportExportInput,
  reading: PeriodReading,
): ReportPdfBlock[] {
  const { result, which } = reading;
  const facts = chartFacts(input, reading);
  const { figures, dates, target, state, currency } = facts;
  const line = (text: string): ReportPdfBlock => ({ kind: "text", text });
  const shownDates = which
    ? periodText(reading)
    : dates
      ? daysText(dates)
      : null;
  return [
    {
      kind: "heading",
      text:
        which === "previous"
          ? [words.periods.previous, facts.title].join(" · ")
          : facts.title,
    },
    line([facts.measure, facts.scope, ...facts.filters].join(" · ")),
    line(
      [
        ...(shownDates === null ? [] : [shownDates]),
        t("server.report-export.asOf", { at: facts.asOf }),
      ].join(" · "),
    ),
    {
      kind: "figure",
      text: facts.withheld
        ? t("server.report-export.notShown")
        : reportAmountText(figures.unit, figures.total, currency),
    },
    ...(target === null
      ? []
      : [
          line(
            state === null
              ? t("server.report-export.target", { target })
              : t("server.report-export.targetState", { target, state }),
          ),
        ]),
    ...facts.gaps.map(line),
    ...(facts.withheld
      ? []
      : result.chart.presentation === "table" && result.chart.group === null
        ? recordTable(result, input.timeZone)
        : groupBlocks(result, figures, currency)),
    ...(figures.calculation === null ? [] : [line(figures.calculation)]),
    ...reportExportDetails(result, reading.shiftNames).blocks,
  ];
}

const exportedText = ({ at, timeZone }: ReportExportInput) =>
  t("server.report-export.exported", {
    at: sitePhotoTime(at, timeZone),
    timeZone,
  });
const pageText = (page: number, count: number) =>
  t("server.report-export.page", { page, pages: count });

/** The report as its author arranged it: every written block, and the chosen charts. */
export function reportPdfContent(
  input: ReportExportInput,
): Omit<ReportPdfInput, "fonts"> {
  const { pages, results } = input;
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
    facts: [input.site, exportedText(input)],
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
    pageText,
  };
}

/** A handover its author exports, checked against the run it is made from. */
export interface ReportHandoverExport {
  author: string;
  shown: ReportHandoverProjection;
}

/**
 * A person's words in a ruled box under their label, one row per paragraph,
 * so no line break in them can pass for a line Hum wrote.
 */
const personWords = (
  { label, text }: ReportUncheckedText,
  name: string | null,
): ReportPdfBlock => ({
  kind: "table",
  columns: [
    name === null
      ? label
      : t("server.report-handover.writtenBy", { label, name }),
  ],
  rows: text
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => [line]),
});

function decisionText(
  decision: ReportHandoverLine["decision"],
  name: string,
): string {
  switch (decision) {
    case "drafted":
      return t("server.report-handover.decision.drafted");
    case "confirmed":
      return t("server.report-handover.decision.confirmed", { name });
    case "edited":
      return t("server.report-handover.decision.edited", { name });
  }
}

/**
 * The checked lines, each with what its figure covers, then the person's
 * words apart. The report's own written blocks stay out: nobody checked them.
 */
export function reportHandoverPdfContent(
  input: ReportExportInput,
  { author, shown }: ReportHandoverExport,
): Omit<ReportPdfInput, "fonts"> {
  const line = (text: string): ReportPdfBlock => ({ kind: "text", text });
  const covers = (chart: string): ReportPdfBlock[] => {
    const result = input.results.find((each) => each.chart.id === chart);
    if (!result) return [];
    const [current] = readingsOf(result);
    const { scope, filters, asOf } = chartFacts(input, current);
    const dated = t("server.report-export.asOf", { at: asOf });
    return [line([scope, ...filters, dated].join(" · "))];
  };
  const { summary, withheld, commentary } = shown;
  const blocks: ReportPdfBlock[] = [
    ...(summary
      ? [
          { kind: "heading" as const, text: summary.label },
          ...summary.statements.flatMap((each) => [
            line(each.checked.text),
            ...covers(each.chart),
            line(decisionText(each.decision, author)),
            ...(each.chart_title ? [personWords(each.chart_title, null)] : []),
            ...(each.note ? [personWords(each.note, author)] : []),
          ]),
        ]
      : []),
    ...(withheld.length > 0
      ? [line(t("server.report-handover.withheld", { count: withheld.length }))]
      : []),
    ...(commentary ? [personWords(commentary, author)] : []),
  ];
  return {
    organisation: input.organisation,
    title: t("server.report-handover.title"),
    facts: [
      input.site,
      t("server.report-handover.report", { name: input.name }),
      t("server.report-handover.author", { name: author }),
      exportedText(input),
    ],
    blocks:
      blocks.length > 0 ? blocks : [line(t("server.report-handover.empty"))],
    pageText,
  };
}
