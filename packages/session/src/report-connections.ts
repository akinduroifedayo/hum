import { backlogBarSize } from "./backlog-report.ts";
import { labourTotal } from "./labour-estimate.ts";
import { SessionViewError } from "./parse.ts";
import {
  pmComplianceCycleId,
  pmComplianceShare,
  pmComplianceTotals,
} from "./pm-compliance.ts";
import {
  filterReportChart,
  groupReportChart,
  isReportBacklogChart,
  isReportCostChart,
  isReportPartsChart,
  isReportReliabilityChart,
  projectReportChart,
  REPORT_MEASURES,
  REPORT_PAGE_ROWS,
  type ReportChart,
  type ReportChartDates,
  type ReportDefinition,
  type ReportEvidenceAsk,
  type ReportEvidencePage,
  type ReportGroup,
  type ReportProjection,
  type ReportResult,
  reportEvidence,
  resolveReportDefinition,
  type SavedReport,
  withoutSiteTarget,
} from "./report-builder.ts";
import { maintenanceCostPostingId } from "./report-cost.ts";
import type { ReportLink, ReportPages } from "./report-pages.ts";
import { type ReportDates, widgetDatesIn } from "./report-period.ts";
import { reliabilityEventId } from "./report-reliability.ts";

/** One group's value, null for records with nothing in that grouping. */
export interface ReportPick {
  readonly field: ReportGroup;
  readonly key: string | null;
}

/** A temporary choice in one chart. It is never saved with the report. */
export interface ReportSelection extends ReportPick {
  readonly chart: string;
}

/** Where a reader is in a report, to come back to. */
export interface ReportPlace {
  readonly report: string;
  readonly tab: string | null;
  readonly selection: ReportSelection | null;
}

/** The selection's part of a total, in the measure's own amounts. */
export interface ReportShare {
  part: number;
  whole: number;
  percent: number;
}

interface Shown {
  result: ReportResult;
  shown: ReportProjection;
}
/**
 * `incomplete` is a chart the selection reaches while only its first rows are
 * here: it shows as saved until `completeReportResult` has read the rest.
 */
export type ConnectedReportChart =
  | (Shown & { effect: "none" | "filter" | "incomplete" })
  | (Shown & {
      effect: "highlight";
      selected: ReportProjection;
      /** Null when it is no part of a known whole, such as an average's. */
      share: ReportShare | null;
    });

function groupsBy({ measure }: ReportChart, field: ReportGroup): boolean {
  const groups: readonly ReportGroup[] = REPORT_MEASURES[measure].groups;
  return groups.includes(field);
}

type ReadableResult = Exclude<ReportResult, { source: "unavailable" }>;

function recordIds(result: ReadableResult): string[] {
  switch (result.source) {
    case "backlog":
      return reportEvidence(result).map(({ id }) => id);
    case "pm_compliance":
      return reportEvidence(result).map(pmComplianceCycleId);
    case "asset_stops":
      return reportEvidence(result).map(reliabilityEventId);
    case "maintenance_cost":
      return reportEvidence(result).map(maintenanceCostPostingId);
    case "part_usage":
      return reportEvidence(result).map(({ id }) => id);
  }
}

/**
 * The result with every row, read from its run page by page. A refusal, such
 * as access withdrawn between pages, is all that comes back. Throws when the
 * pages repeat a record or don't add up to the chart.
 */
export async function completeReportResult<E extends string>(
  result: ReportResult,
  read: (ask: ReportEvidenceAsk) => Promise<ReportEvidencePage | { error: E }>,
): Promise<ReportResult | { error: E }> {
  if (result.source === "unavailable" || !result.page) return result;
  const pages: ReportEvidencePage[] = [];
  let from: number | null = result.page.next;
  while (from !== null) {
    const sent: ReportEvidencePage | { error: E } = await read({
      from,
      limit: REPORT_PAGE_ROWS,
    });
    if ("error" in sent) return sent;
    if (
      sent.source !== result.source ||
      (sent.next !== null && sent.next <= from)
    )
      throw new SessionViewError("page does not continue its chart");
    pages.push(sent);
    from = sent.next;
  }
  const { records } = result.page.figures.total;
  const whole = withRows(result, pages);
  const ids = recordIds(whole);
  if (new Set(ids).size !== ids.length)
    throw new SessionViewError("pages repeat a record");
  if (ids.length !== records)
    throw new SessionViewError("pages do not add up to their chart");
  return whole;
}

function withRows(
  result: ReadableResult,
  pages: readonly ReportEvidencePage[],
): ReadableResult {
  switch (result.source) {
    case "backlog": {
      const { page: _, backlog, ...rest } = result;
      const more = pages.flatMap((each) =>
        each.source === "backlog" ? each.rows : [],
      );
      const orders = [...backlog.orders, ...more];
      return { ...rest, backlog: { ...backlog, orders } };
    }
    case "pm_compliance": {
      const { page: _, compliance, ...rest } = result;
      const more = pages.flatMap((each) =>
        each.source === "pm_compliance" ? each.rows : [],
      );
      const cycles = [...compliance.cycles, ...more];
      return { ...rest, compliance: { ...compliance, cycles } };
    }
    case "asset_stops": {
      const { page: _, reliability, ...rest } = result;
      const more = pages.flatMap((each) =>
        each.source === "asset_stops" ? each.rows : [],
      );
      const events = [...reliability.events, ...more];
      return { ...rest, reliability: { ...reliability, events } };
    }
    case "maintenance_cost": {
      const { page: _, cost, ...rest } = result;
      const more = pages.flatMap((each) =>
        each.source === "maintenance_cost" ? each.rows : [],
      );
      const postings = [...cost.postings, ...more];
      return { ...rest, cost: { ...cost, postings } };
    }
    case "part_usage": {
      const { page: _, usage, ...rest } = result;
      const more = pages.flatMap((each) =>
        each.source === "part_usage" ? each.rows : [],
      );
      const movements = [...usage.movements, ...more];
      return { ...rest, usage: { ...usage, movements } };
    }
  }
}

/** The result's own rows in the pick; null when it can't be picked from. */
function narrowed(result: ReportResult, pick: ReportPick): ReportResult | null {
  if (!groupsBy(result.chart, pick.field)) return null;
  const chart = groupReportChart(result.chart, pick.field);
  if (result.source === "backlog" && isReportBacklogChart(chart)) {
    const { period, ...rest } = result;
    return {
      ...rest,
      backlog: {
        ...result.backlog,
        orders: reportEvidence({ ...result, chart }, pick),
      },
      ...(period && { period: { ...period, previous: null } }),
    };
  }
  if (result.source === "pm_compliance" && chart.measure === "pm_compliance") {
    const { comparison: _wholeChartOnly, period, ...rest } = result;
    return {
      ...rest,
      compliance: {
        ...withoutSiteTarget(result.compliance),
        cycles: reportEvidence({ ...result, chart }, pick),
      },
      ...(period && { period: { ...period, previous: null } }),
    };
  }
  if (result.source === "asset_stops" && isReportReliabilityChart(chart)) {
    const {
      target: _target,
      comparison: _wholeChartOnly,
      period,
      ...rest
    } = result;
    return {
      ...rest,
      reliability: {
        ...result.reliability,
        events: reportEvidence({ ...result, chart }, pick),
      },
      ...(period && { period: { ...period, previous: null } }),
    };
  }
  if (result.source === "maintenance_cost" && isReportCostChart(chart)) {
    const { period, ...rest } = result;
    const { monthly_target: _target, ...cost } = result.cost;
    return {
      ...rest,
      cost: { ...cost, postings: reportEvidence({ ...result, chart }, pick) },
      ...(period && { period: { ...period, previous: null } }),
    };
  }
  if (result.source === "part_usage" && isReportPartsChart(chart)) {
    const { period, ...rest } = result;
    return {
      ...rest,
      usage: {
        ...result.usage,
        movements: reportEvidence({ ...result, chart }, pick),
      },
      ...(period && { period: { ...period, previous: null } }),
    };
  }
  return null;
}

/** What a share is counted in; null while part of it is unknown. */
function sizeOf(result: ReportResult): number | null {
  if (result.source === "unavailable") return null;
  if (result.source === "pm_compliance")
    return pmComplianceTotals(result.compliance.cycles).due;
  if (result.source !== "backlog") {
    const { measure } = result.chart;
    if (measure === "time_to_repair" || measure === "time_between_stops")
      return null;
    const { value, records, counted } = projectReportChart(result).total;
    return value !== null && value >= 0 && counted === records ? value : null;
  }
  const { orders } = result.backlog;
  if (result.chart.measure === "backlog_count") return orders.length;
  return labourTotal(orders).missing > 0
    ? null
    : backlogBarSize({ scope: "subset", orders }, "hours");
}

function shareOf(part: ReportResult, whole: ReportResult): ReportShare | null {
  const some = sizeOf(part);
  const all = sizeOf(whole);
  if (some === null || all === null || some > all) return null;
  const percent = pmComplianceShare(some, all);
  return percent === null ? null : { part: some, whole: all, percent };
}

/** Selects one of a chart's groups; null when the chart doesn't show it. */
export function selectReportGroup(
  result: ReportResult,
  key: string | null,
): ReportSelection | null {
  const { id, group } = result.chart;
  return group !== null &&
    projectReportChart(result).groups.some((each) => each.key === key)
    ? { chart: id, field: group, key }
    : null;
}

/** The pick, unless its own chart no longer shows it to this reader. */
function currentPick(
  results: readonly ReportResult[],
  pick: ReportPick | ReportSelection | null,
): ReportPick | ReportSelection | null {
  if (pick === null || !("chart" in pick)) return pick;
  const source = results.find(({ chart }) => chart.id === pick.chart);
  return source?.chart.group === pick.field &&
    selectReportGroup(source, pick.key)
    ? pick
    : null;
}

/** A total cost whose reader has a target, even while none can judge it. */
const knowsCostTarget = (result: ReportResult) =>
  result.source === "maintenance_cost" &&
  result.chart.measure === "cost_total" &&
  result.cost.monthly_target !== undefined;

/**
 * Each chart as the selection leaves it. A selection that arrived from another
 * report has no chart here, so it filters every chart that has its field.
 * Everything comes from `results`, so without a selection the saved view is back.
 */
export function connectReportCharts(
  { connections }: Pick<ReportPages, "connections">,
  results: readonly ReportResult[],
  selection: ReportPick | ReportSelection | null,
): ConnectedReportChart[] {
  const pick = currentPick(results, selection);
  const effectOn = (chart: string): ConnectedReportChart["effect"] => {
    if (!pick) return "none";
    if (!("chart" in pick)) return "filter";
    return (
      connections.find(({ from, to }) => from === pick.chart && to === chart)
        ?.effect ?? "none"
    );
  };
  return results.map((result): ConnectedReportChart => {
    const whole = { result, shown: projectReportChart(result) };
    const effect = effectOn(result.chart.id);
    const part = pick && effect !== "none" ? narrowed(result, pick) : null;
    if (!part) return { ...whole, effect: "none" };
    if (result.source !== "unavailable" && result.page)
      return { ...whole, effect: "incomplete" };
    const selected: ReportProjection = {
      ...projectReportChart(part),
      scope: "subset",
      ...((whole.shown.target || knowsCostTarget(result)) && {
        target: { state: "whole_site_only" as const },
      }),
    };
    return effect === "highlight"
      ? { ...whole, effect, selected, share: shareOf(part, result) }
      : { result: part, shown: selected, effect: "filter" };
  });
}

/** The chart a link was followed from, in the run that showed it. */
export interface ReportOrigin {
  readonly chart: string;
  readonly run: string;
}

/** What narrowed a chart, for the server to work out again. */
export interface ReportChartChoice extends ReportSelection {
  /** The run `chart` is in; null for the narrowed chart's own run. */
  readonly run: string | null;
}

/** A choice with the words its own chart gives it, null when it has none. */
export interface ExplainedChoice extends ReportPick {
  readonly label: string | null;
}

/** A finished run as its reader may see it now, with every row. */
export interface ReportRunContent {
  report_id: string | null;
  definition: ReportDefinition;
  results: readonly ReportResult[];
}

/**
 * The choice a chart's explanation must name. Null when the chart shows all of
 * itself; undefined while what it shows can't be explained.
 */
export function reportChartChoice(
  effect: ConnectedReportChart["effect"],
  {
    selection,
    arrived,
    origin,
  }: {
    readonly selection: ReportSelection | null;
    readonly arrived: ReportPick | null;
    readonly origin: ReportOrigin | null;
  },
): ReportChartChoice | null | undefined {
  if (effect === "incomplete") return undefined;
  if (effect !== "filter") return null;
  if (selection) return { ...selection, run: null };
  return arrived && origin ? { ...arrived, ...origin } : undefined;
}

export function explainedChoice(
  results: readonly ReportResult[],
  { chart, field, key }: ReportSelection,
): ExplainedChoice {
  const source = results.find((each) => each.chart.id === chart);
  const group =
    source &&
    projectReportChart(source).groups.find((each) => each.key === key);
  return { field, key, label: group?.label ?? null };
}

/**
 * The part of a chart a choice leaves, worked out from whole results alone.
 * `origin` is the run a link was followed from. Null unless the choice's chart
 * still shows that group and a saved connection or link takes it to this chart.
 */
export function chosenReportChart(
  { report_id, definition, results }: ReportRunContent,
  chart: string,
  choice: ReportChartChoice,
  origin: ReportRunContent | null = null,
): { result: ReportResult; choice: ExplainedChoice } | null {
  const linked = choice.run !== null;
  const from = linked ? origin : { definition, results };
  const source = from?.results.find((each) => each.chart.id === choice.chart);
  const selection = source && selectReportGroup(source, choice.key);
  if (!from || !selection || selection.field !== choice.field) return null;
  if (
    linked &&
    !from.definition.pages?.links.some(
      (link) => link.from === choice.chart && link.report === report_id,
    )
  )
    return null;
  const shown = connectReportCharts(
    { connections: definition.pages?.connections ?? [] },
    results,
    linked ? { field: choice.field, key: choice.key } : selection,
  ).find(({ result }) => result.chart.id === chart);
  return shown?.effect === "filter"
    ? { result: shown.result, choice: explainedChoice(from.results, selection) }
    : null;
}

export const clearReportSelection = (place: ReportPlace): ReportPlace => ({
  ...place,
  selection: null,
});

/** The place to come back to, from the report as it can be read now. */
export function returnToReport(
  { tab, selection }: ReportPlace,
  { id, definition }: SavedReport,
): ReportPlace {
  const tabs = definition.pages?.tabs ?? [];
  const source = definition.charts.find(
    (chart) => chart.id === selection?.chart,
  );
  return {
    report: id,
    tab: (tabs.find((each) => each.id === tab) ?? tabs[0])?.id ?? null,
    selection:
      selection && source?.group === selection.field ? selection : null,
  };
}

export interface OpenedReport {
  /** The report as saved. */
  report: SavedReport;
  /** What to run: as saved, but for the dates and filters the link maps. */
  definition: ReportDefinition;
  arrived: ReportPick;
}

interface PassedDates {
  dates: ReportChartDates;
  /** Set when the chart follows a period rather than its own days. */
  shared?: ReportDates;
}

function datesToPass(
  { dates }: ReportChart,
  shared: ReportDates | undefined,
): PassedDates | null {
  switch (dates?.kind) {
    case "days":
    case "fixed":
      return { dates };
    case "own":
      return { dates: { kind: "inherit" }, shared: dates.dates };
    case "inherit":
      return shared ? { dates, shared } : null;
    default:
      return null;
  }
}

/** The destination on the passed dates; a chart that was live there stays live. */
function onPassedDates(
  definition: ReportDefinition,
  { dates, shared }: PassedDates,
): ReportDefinition {
  const wasLive = !definition.dates;
  return {
    ...definition,
    charts: definition.charts.map((chart): ReportChart => {
      if (!isReportBacklogChart(chart)) return { ...chart, dates };
      return shared && wasLive && chart.dates === null
        ? { ...chart, dates: { kind: "live" } }
        : chart;
    }),
    ...(shared && { dates: shared }),
  };
}

/** Null when the link passes dates its chart no longer has. */
function passedBy(
  chart: ReportChart,
  { pass }: ReportLink,
  shared: ReportDates | undefined,
) {
  const dates = pass.dates ? datesToPass(chart, shared) : null;
  if (pass.dates && !dates) return null;
  return {
    dates,
    filters: Object.entries(chart.filters).filter(
      ([name, value]) =>
        value !== null && pass.filters.some((each) => each === name),
    ),
  };
}

/** Whether a report has a chart for everything passed; a null field passes no selection. */
function takes(
  { charts, dates: own }: ReportDefinition,
  field: ReportGroup | null,
  { dates, filters }: NonNullable<ReturnType<typeof passedBy>>,
): boolean {
  const takesDates = (each: ReportChart) =>
    !isReportBacklogChart(each) ||
    (dates?.shared !== undefined &&
      widgetDatesIn(each.dates, own ?? null) === own);
  return (
    (field === null || charts.some((each) => groupsBy(each, field))) &&
    (dates === null || charts.some(takesDates)) &&
    filters.every(([name]) =>
      charts.some((each) => Object.hasOwn(each.filters, name)),
    )
  );
}

/** Whether the destination could take every link the source has to `to`. */
export function reportLinksFit(
  source: ReportDefinition,
  to: string,
  destination: ReportDefinition,
): boolean {
  const { charts } = resolveReportDefinition(source);
  return (source.pages?.links ?? [])
    .filter(({ report }) => report === to)
    .every((link) => {
      const chart = charts.find(({ id }) => id === link.from);
      const passed = chart && passedBy(chart, link, source.dates);
      return passed && takes(destination, chart.group, passed);
    });
}

/**
 * Follows a chart's link. `open` reads the destination with the reader's
 * access at that moment, and its refusal is all that comes back. `source` is
 * the definition on show. Anything the destination can't take is refused, so
 * it never opens wider than the reader asked.
 */
export async function openLinkedReport<E extends string>(
  source: ReportDefinition,
  { chart: from, field, key }: ReportSelection,
  open: (report: string) => Promise<SavedReport | { error: E }>,
): Promise<OpenedReport | { error: E | "link_outdated" }> {
  const outdated = { error: "link_outdated" } as const;
  const link = source.pages?.links.find((each) => each.from === from);
  const chart = resolveReportDefinition(source).charts.find(
    ({ id }) => id === from,
  );
  const passed = link && chart && passedBy(chart, link, source.dates);
  if (!link || !passed) return outdated;
  const report = await open(link.report);
  if ("error" in report) return report;

  const saved = resolveReportDefinition(report.definition);
  if (!takes(saved, field, passed)) return outdated;
  const { dates, filters } = passed;
  const definition: ReportDefinition = {
    ...saved,
    charts: saved.charts.map((each) =>
      filterReportChart(each, Object.fromEntries(filters)),
    ),
  };
  return {
    report,
    definition: dates ? onPassedDates(definition, dates) : definition,
    arrived: { field, key },
  };
}
