import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/session";
import type { BacklogInsight } from "./backlog-change.ts";
import { bool, isObject, SessionViewError, str, strOrNull } from "./parse.ts";
import {
  type PmComplianceComparison,
  pmComplianceChange,
} from "./pm-compliance-comparison.ts";
import type { PmComplianceAnswer } from "./pm-compliance-view.ts";
import {
  parseReportFigure,
  parseReportGap,
  projectReportChart,
  REPORT_MEASURES,
  type ReportChart,
  type ReportFigure,
  type ReportGap,
  type ReportGroup,
  type ReportGroupFigure,
  type ReportMeasure,
  type ReportProjection,
  type ReportResult,
  type ReportResultPeriod,
  type ReportUnavailableReason,
  type ReportUnit,
  reportGroupLabel,
} from "./report-builder.ts";
import type { CalculationComparison } from "./report-calculation.ts";
import { calculationChangeText } from "./report-calculation-text.ts";
import { reportFormulaInputs } from "./report-chart-calculation.ts";
import { reportChartDetails } from "./report-chart-details.ts";
import type {
  ExplainedChoice,
  ReportChartChoice,
  ReportPick,
} from "./report-connections.ts";
import {
  noFigureText,
  type OtherCurrency,
  otherCurrenciesBeforeText,
  otherCurrenciesText,
  parseOtherCurrencies,
} from "./report-cost.ts";
import { reportMeasureLabel } from "./report-draft.ts";
import {
  type FormulaExpression,
  type FormulaFigure,
  type FormulaOutcome,
  type FormulaUnit,
  formulaChange,
  parseFormulaFigure,
  parseFormulaOutcome,
} from "./report-formula.ts";
import {
  explainFormula,
  formulaAmountText,
  formulaOutcomeText,
} from "./report-formula-text.ts";
import {
  exactly,
  inField,
  listOf,
  numberOf,
  oneOf,
  ReportProblem,
  uuidOf,
  uuidOrNull,
} from "./report-parse.ts";
import { dayWithYear, isDay } from "./schedule.ts";
import { sitePhotoTime } from "./sites.ts";

const filterFields = [
  "asset",
  "asset_type",
  "location",
  "priority",
  "assignee",
  "crew",
  "plan",
  "part",
  "storeroom",
] as const;
export type ChartFilterField = (typeof filterFields)[number];
/** Only the filters in use: record ids, a priority's number, or `none`. */
export type ChartFilters = Readonly<Partial<Record<ChartFilterField, string>>>;

/** Site days, both ends included. */
export interface ChartDays {
  from: string;
  to: string;
}

const missingChangeReasons = [
  "before_history",
  "incomplete_history",
  "dates_not_reached",
  "empty_period",
  "nothing_due",
  "incomplete_figure",
] as const;
type MissingChange = (typeof missingChangeReasons)[number];

export type ChartChange =
  | { state: "not_compared" }
  | {
      state: "known";
      previous: ChartDays;
      now: FormulaFigure;
      before: FormulaFigure;
      change: FormulaFigure;
    }
  | {
      state: "missing";
      reason: MissingChange;
      /** What the earlier cost leaves out in other currencies, if that is why. */
      before_other_currencies?: OtherCurrency[];
    }
  /** Carries nothing else, so nothing about the hidden data can show. */
  | { state: "restricted" };

/** The saved calculation a chart shows, worked out from its permitted records. */
export interface ChartCalculation {
  name: string;
  /** Null when there were no records to read; the explanation's gaps say why. */
  outcome: FormulaOutcome | null;
}

/** What a chart's figure is and how it was reached. It never says why. */
export interface ChartExplanation {
  measure: ReportMeasure;
  group: ReportGroup | null;
  as_of: string;
  /** Null when the chart is live, or its dates have no figure. */
  dates: ChartDays | null;
  filters: ChartFilters;
  /** The reader's choice in another chart, when it narrows this one. */
  choice?: ExplainedChoice;
  /** What the chart shows when it has a calculation; null when it has none. */
  calculation: ChartCalculation | null;
  /** The measure's definition. Null when there is no figure to define. */
  definition: string | null;
  /** On cost figures only. */
  currency: string | null;
  /**
   * The measure's own figure: what the chart shows, or what is behind its
   * `calculation`. A null value is unknown or withheld, never zero.
   */
  total: ReportFigure;
  change: ChartChange;
  /** Records Hum doesn't have, or that lack a value the figure needs. */
  missing: ReportGap[];
  /** What this reader may not see. */
  restricted: ReportGap[];
  /** Other limits on the figure, such as what its definition leaves out. */
  notes: ReportGap[];
}

/** One recorded fact worth a look, from figures the reader can already see. */
export type ChartObservation =
  | { kind: "change"; now: FormulaFigure; before: FormulaFigure }
  /** `share`: one group holds at least half. `apart`: one is far from the rest. */
  | {
      kind: "share" | "apart";
      key: string;
      label: string;
      value: number;
      total: number;
      /** On a calculation's figures only; others are in their measure's unit. */
      unit?: FormulaUnit;
    };

export interface ChartInsight extends Pick<BacklogInsight, "ai" | "hidden"> {
  /** Null when there is nothing to offer, or this person dismissed it. */
  observation: ChartObservation | null;
}

export interface ChartInsightAnswer {
  /** Here whether or not AI is on. */
  explanation: ChartExplanation;
  insight: ChartInsight;
}

const daysOf = ({ from, to }: ChartDays): ChartDays => ({ from, to });

const filtersIn = (
  given: Readonly<Partial<Record<ChartFilterField, string | null>>>,
): ChartFilters =>
  Object.fromEntries(
    filterFields.flatMap((field) => {
      const value = given[field];
      return value ? [[field, value]] : [];
    }),
  );

function gapPlace(gap: ReportGap): "missing" | "restricted" | "notes" {
  switch (gap.kind) {
    case "excludes_labour":
      return "restricted";
    case "missing_estimates":
    case "no_cost":
    case "history_starts":
      return "missing";
    case "unavailable":
      return gap.reason === "before_history" ||
        gap.reason === "incomplete_history"
        ? "missing"
        : "notes";
    default:
      return "notes";
  }
}

const gapsIn = (gaps: readonly ReportGap[]) => ({
  missing: gaps.filter((gap) => gapPlace(gap) === "missing"),
  restricted: gaps.filter((gap) => gapPlace(gap) === "restricted"),
  notes: gaps.filter((gap) => gapPlace(gap) === "notes"),
});

const NOT_COMPARED: ChartChange = { state: "not_compared" };
const missing = (
  reason: MissingChange,
): Extract<ChartChange, { state: "missing" }> => ({
  state: "missing",
  reason,
});

const figureOf = (value: number, unit: FormulaUnit): FormulaFigure => ({
  value: String(Number(value.toFixed(4))),
  unit,
});

const knownChange = (
  previous: ChartDays,
  now: FormulaFigure,
  before: FormulaFigure,
  change = formulaChange(now, before),
): ChartChange => ({
  state: "known",
  previous: daysOf(previous),
  now,
  before,
  change,
});

const calculatedFigures = (result: ReportResult) =>
  reportChartDetails(result).calculation ?? null;

type PeriodResult = Exclude<
  ReportResult,
  { source: "pm_compliance" | "unavailable" }
>;

function periodUnit(result: PeriodResult): FormulaUnit {
  switch (result.source) {
    case "backlog":
      return { kind: REPORT_MEASURES[result.chart.measure].unit };
    case "asset_stops":
      return { kind: "hours" };
    case "maintenance_cost":
      return { kind: "money", currency: result.cost.currency };
    case "part_usage":
      return { kind: "number" };
  }
}

const isWithheld = (result: PeriodResult) =>
  gapsIn(projectReportChart(result).gaps).restricted.length > 0;

function periodFigure(
  result: PeriodResult,
  calculated: boolean,
): FormulaFigure | "missing" | "restricted" {
  if (calculated) {
    const outcome = calculatedFigures(result)?.total;
    if (outcome?.state === "restricted") return "restricted";
    return outcome?.state === "known"
      ? { value: outcome.value, unit: outcome.unit }
      : "missing";
  }
  const { total, gaps } = projectReportChart(result);
  // Part of the money is in another currency, so the rest isn't the figure.
  if (total.other_currencies) return "missing";
  if (total.value === null)
    return isWithheld(result) ? "restricted" : "missing";
  return gapsIn(gaps).missing.length > 0
    ? "missing"
    : figureOf(total.value, periodUnit(result));
}

function sameStockUnit(result: PeriodResult, previous: PeriodResult): boolean {
  const now = projectReportChart(result).total.stock_unit ?? null;
  const before = projectReportChart(previous).total.stock_unit ?? null;
  return now === null || before === null || now === before;
}

function periodChange(result: PeriodResult): ChartChange {
  if (!result.period) return NOT_COMPARED;
  const { dates, previous } = result.period;
  if (dates.state === "not_started") return missing("dates_not_reached");
  if (previous?.source === "unavailable") return missing(previous.reason);
  if (!dates.previous || !previous) return NOT_COMPARED;
  const calculated = result.chart.calculation !== undefined;
  const now = periodFigure(result, calculated);
  const before = periodFigure(previous, calculated);
  if (
    now === "restricted" ||
    before === "restricted" ||
    isWithheld(result) !== isWithheld(previous)
  )
    return { state: "restricted" };
  if (
    now === "missing" ||
    before === "missing" ||
    JSON.stringify(now.unit) !== JSON.stringify(before.unit) ||
    !sameStockUnit(result, previous)
  ) {
    const { other_currencies } = projectReportChart(previous).total;
    return {
      ...missing("incomplete_figure"),
      ...(other_currencies && { before_other_currencies: other_currencies }),
    };
  }
  return result.source === "part_usage"
    ? knownChange(
        dates.previous,
        now,
        before,
        figureOf(Number(now.value) - Number(before.value), now.unit),
      )
    : knownChange(dates.previous, now, before);
}

function calculationChange(
  comparison: CalculationComparison | undefined,
): ChartChange {
  if (!comparison || comparison.state === "live") return NOT_COMPARED;
  if (comparison.state === "restricted") return { state: "restricted" };
  if (comparison.state === "invalid") return missing("incomplete_figure");
  if (comparison.state === "not_started") return missing("dates_not_reached");
  const { current, previous } = comparison;
  if (!previous) return NOT_COMPARED;
  const now = current.figure;
  const before = previous.figure;
  if (now.state === "restricted" || before.state === "restricted")
    return { state: "restricted" };
  for (const figure of [now, before]) {
    if (figure.state === "no_time") return missing("empty_period");
    if (figure.state === "unavailable") return missing(figure.reason);
  }
  return now.state === "known" && before.state === "known"
    ? knownChange(
        previous.dates,
        { value: now.value, unit: now.unit },
        { value: before.value, unit: before.unit },
      )
    : missing("incomplete_figure");
}

const periodDays = (period: ReportResultPeriod | undefined) =>
  period?.dates.state === "dated" ? daysOf(period.dates.current) : null;

function readingOf(
  result: ReportResult,
): Pick<ChartExplanation, "as_of" | "dates" | "currency" | "change"> {
  const plain = { currency: null, change: NOT_COMPARED };
  switch (result.source) {
    case "backlog":
      return {
        ...plain,
        as_of: result.backlog.as_of,
        dates: periodDays(result.period),
        change: periodChange(result),
      };
    case "pm_compliance":
      return {
        ...plain,
        as_of: result.as_of,
        dates: daysOf(result.compliance.range),
        change: calculationChange(result.comparison),
      };
    case "asset_stops":
      return {
        ...plain,
        as_of: result.reliability.as_of,
        dates: daysOf(result.reliability.period),
        change: periodChange(result),
      };
    case "maintenance_cost":
      return {
        ...plain,
        as_of: result.cost.as_of,
        dates: daysOf(result.cost.range),
        currency: result.cost.currency,
        change: periodChange(result),
      };
    case "part_usage":
      return {
        ...plain,
        as_of: result.usage.as_of,
        dates: daysOf(result.usage.range),
        change: periodChange(result),
      };
    case "unavailable":
      return {
        ...plain,
        as_of: result.as_of,
        dates: periodDays(result.period),
      };
  }
}

/** Reads only what the result holds, so it can't say more than the chart does. */
export function explainReportChart(
  result: ReportResult,
  choice: ExplainedChoice | null = null,
): ChartExplanation {
  const { calculation: definition, total, gaps } = projectReportChart(result);
  const { measure, group, filters, calculation } = result.chart;
  return {
    measure,
    group,
    ...readingOf(result),
    filters: filtersIn(filters),
    ...(choice && { choice }),
    calculation: calculation
      ? {
          name: calculation.name,
          outcome: calculatedFigures(result)?.total ?? null,
        }
      : null,
    definition,
    total,
    ...gapsIn(gaps),
  };
}

const PERCENT: FormulaUnit = { kind: "percent" };

function complianceChange(
  site: PmComplianceAnswer["site"],
  comparison: PmComplianceComparison | undefined,
): ChartChange {
  if (!comparison) return NOT_COMPARED;
  const change = pmComplianceChange(site, comparison);
  switch (change.kind) {
    case "no_history":
      return missing("before_history");
    case "partial_history":
      return missing("incomplete_history");
    case "nothing_due_now":
    case "nothing_due_before":
      return missing("nothing_due");
    case "points":
      return site.rate === null
        ? missing("nothing_due")
        : knownChange(
            comparison.previous,
            figureOf(site.rate, PERCENT),
            figureOf(site.rate - change.points, PERCENT),
          );
  }
}

/** The PM compliance page's own figure, over the part of the site it covers. */
export function explainPmCompliance(
  { site, range, comparison, definition }: PmComplianceAnswer,
  asked: { as_of: string; filters: ChartFilters },
): ChartExplanation {
  const gaps: ReportGap[] = [];
  if (site.left_out > 0) gaps.push({ kind: "left_out", count: site.left_out });
  if (site.due === 0) gaps.push({ kind: "nothing_due" });
  return {
    measure: "pm_compliance",
    group: null,
    as_of: asked.as_of,
    dates: daysOf(range),
    filters: filtersIn(asked.filters),
    calculation: null,
    definition: definition.metric,
    currency: null,
    total: {
      value: site.rate,
      records: site.due + site.left_out,
      counted: site.due,
    },
    change: complianceChange(site, comparison),
    ...gapsIn(gaps),
  };
}

const MIN_ORDERS = 3;
const MIN_POINTS = 5;
const MIN_POINTS_APART = 10;
const MIN_SHARE_MOVED = 0.1;
const MIN_SHARE_APART = 0.5;

/** How far a figure must move to count: jobs, points, or a tenth of anything else. */
function moved(
  unit: FormulaUnit["kind"] | ReportUnit,
  a: number,
  b: number,
): boolean {
  const gap = Math.abs(a - b);
  if (unit === "work_orders") return gap >= MIN_ORDERS;
  if (unit === "percent") return gap >= MIN_POINTS;
  return gap > 0 && gap >= MIN_SHARE_MOVED * Math.max(Math.abs(a), Math.abs(b));
}

const figureMoved = (a: FormulaFigure, b: FormulaFigure) =>
  JSON.stringify(a.unit) !== JSON.stringify(b.unit) ||
  moved(a.unit.kind, Number(a.value), Number(b.value));

/** `sum`: its groups add up. `level`: each group stands alone. */
type GroupsRead = "sum" | "level" | null;
const groupsRead: Record<ReportMeasure, GroupsRead> = {
  backlog_count: "sum",
  backlog_hours: "sum",
  downtime: "sum",
  time_to_repair: "level",
  time_between_stops: "level",
  cost_total: "sum",
  cost_labour: "sum",
  cost_parts: "sum",
  cost_services: "sum",
  cost_other: "sum",
  parts_issued: "sum",
  parts_returned: "sum",
  // Returns can outweigh issues, so a share of the net means nothing.
  parts_net_used: null,
  pm_compliance: "level",
};

/** The same for a formula. Null for one whose groups can't be set against it. */
function formulaGroupsRead(from: FormulaExpression): GroupsRead {
  switch (from.kind) {
    case "count":
    case "sum":
      return "sum";
    case "average":
    case "percentage":
      return "level";
    case "add":
      return formulaGroupsRead(from.left) === "sum" &&
        formulaGroupsRead(from.right) === "sum"
        ? "sum"
        : null;
    case "multiply":
      if (from.left.kind === "number") return formulaGroupsRead(from.right);
      return from.right.kind === "number" ? formulaGroupsRead(from.left) : null;
    case "divide":
      if (from.right.kind === "number") return formulaGroupsRead(from.left);
      return formulaGroupsRead(from.left) === "sum" &&
        formulaGroupsRead(from.right) === "sum"
        ? "level"
        : null;
    default:
      return null;
  }
}

const farApart = (
  unit: FormulaUnit["kind"] | ReportUnit,
  value: number,
  total: number,
) =>
  unit === "percent"
    ? Math.abs(value - total) >= MIN_POINTS_APART
    : Math.abs(value - total) >= MIN_SHARE_APART * total;

interface ShownFigures {
  read: GroupsRead;
  whole: number | null;
  groups: Pick<ReportGroupFigure, "key" | "label" | "value">[];
  /** The calculation's own unit; absent for a plain measure. */
  unit?: FormulaUnit;
}

/** The figures the chart shows: its calculation's, or else its measure's. */
function shownFigures(result: ReportResult): ShownFigures | null {
  const { measure, calculation } = result.chart;
  if (!calculation) {
    const { total, groups } = projectReportChart(result);
    return { read: groupsRead[measure], whole: total.value, groups };
  }
  const figures = calculatedFigures(result);
  const total = figures?.total;
  if (!figures || total?.state !== "known") return null;
  const groups = figures.groups.map(({ key, label, outcome }) => ({
    key,
    label,
    value: outcome.state === "known" ? Number(outcome.value) : null,
  }));
  const read = formulaGroupsRead(calculation.formula.expression);
  const negative = groups.some(({ value }) => value !== null && value < 0);
  return {
    read: read === "sum" && negative ? null : read,
    whole: Number(total.value),
    groups,
    unit: total.unit,
  };
}

/**
 * The one thing to point out, or null. A figure with records missing or
 * withheld gets none: what stands out could be the gap itself. Without the
 * chart's `result` there are no groups to compare.
 */
export function chartObservation(
  {
    measure,
    calculation,
    change,
    missing,
    restricted,
    total,
  }: ChartExplanation,
  result?: ReportResult,
): ChartObservation | null {
  if (
    missing.length > 0 ||
    total.other_currencies !== undefined ||
    restricted.length > 0 ||
    change.state === "restricted" ||
    (calculation && calculation.outcome?.state !== "known")
  )
    return null;
  if (change.state === "known" && figureMoved(change.now, change.before))
    return { kind: "change", now: change.now, before: change.before };

  const shown = result ? shownFigures(result) : null;
  if (!shown) return null;
  const { read, whole, groups } = shown;
  if (!read || whole === null || whole <= 0 || groups.length < 2) return null;
  const unit = shown.unit?.kind ?? REPORT_MEASURES[measure].unit;
  const own = shown.unit ? { unit: shown.unit } : {};
  const named = groups.flatMap(({ key, label, value }) =>
    key === null || label === null || value === null
      ? []
      : [{ key, label, value }],
  );
  const distance = ({ value }: { value: number }) =>
    read === "sum" ? value : Math.abs(value - whole);
  const [first, ...rest] = named;
  if (!first) return null;
  const top = rest.reduce(
    (best, each) => (distance(each) > distance(best) ? each : best),
    first,
  );
  if (read === "level")
    return farApart(unit, top.value, whole)
      ? { kind: "apart", ...top, total: whole, ...own }
      : null;
  return top.value * 2 >= whole &&
    (unit !== "work_orders" || top.value >= MIN_ORDERS)
    ? { kind: "share", ...top, total: whole, ...own }
    : null;
}

/** Whether nothing material changed since the person dismissed `seen`. */
export function sameChartObservation(
  measure: ReportMeasure,
  seen: ChartObservation,
  now: ChartObservation,
): boolean {
  if (seen.kind === "change")
    return (
      now.kind === "change" &&
      !figureMoved(seen.now, now.now) &&
      !figureMoved(seen.before, now.before)
    );
  return (
    now.kind !== "change" &&
    now.kind === seen.kind &&
    now.key === seen.key &&
    JSON.stringify(now.unit) === JSON.stringify(seen.unit) &&
    !moved(
      now.unit?.kind ?? REPORT_MEASURES[measure].unit,
      seen.value,
      now.value,
    )
  );
}

/**
 * Tells one chart's question from another's. A new title or look keeps it;
 * another measure, filter, grouping, period, formula or choice asks something
 * else.
 */
export const chartInsightSubject = (
  { id, measure, group, filters, dates, calculation }: ReportChart,
  choice: ReportPick | null = null,
): string =>
  JSON.stringify([
    id,
    measure,
    group,
    filterFields.map((field) => filtersIn(filters)[field] ?? null),
    dates,
    calculation ? [calculation.formula, calculation.comparison] : null,
    ...(choice ? [[choice.field, choice.key]] : []),
  ]);

/** The same for the PM compliance page, from the dates and filters asked for. */
export const pmInsightSubject = (
  asked: { days?: string; from?: string; to?: string },
  filters: ChartFilters,
): string =>
  JSON.stringify([
    "pm_compliance",
    asked.days ?? null,
    asked.from ?? null,
    asked.to ?? null,
    filterFields.map((field) => filters[field] ?? null),
  ]);

export const pmInsightFilters = (
  query: Readonly<Record<string, string | undefined>>,
): ChartFilters =>
  filtersIn({
    asset: query.asset?.toLowerCase() ?? null,
    location: query.location?.toLowerCase() ?? null,
    crew: query.crew?.toLowerCase() ?? null,
    plan: query.plan?.toLowerCase() ?? null,
  });

function timeOf(value: unknown, path: string): string {
  const at = str(value, path);
  if (Number.isNaN(Date.parse(at)))
    throw new SessionViewError(`${path} is not a time`);
  return at;
}

function parseDays(value: unknown): ChartDays {
  const { from, to } = exactly(value, ["from", "to"], "dates");
  if (!isDay(from) || !isDay(to) || from > to) throw new ReportProblem("dates");
  return { from, to };
}

function parseChange(value: unknown): ChartChange {
  if (!isObject(value)) throw new ReportProblem("source");
  const state = oneOf(
    value.state,
    ["not_compared", "known", "missing", "restricted"],
    "source",
  );
  switch (state) {
    case "known":
      return {
        state,
        previous: parseDays(value.previous),
        now: parseFormulaFigure(value.now),
        before: parseFormulaFigure(value.before),
        change: parseFormulaFigure(value.change),
      };
    case "missing":
      return {
        state,
        reason: oneOf(value.reason, missingChangeReasons, "source"),
        ...(value.before_other_currencies !== undefined && {
          before_other_currencies: parseOtherCurrencies(
            value.before_other_currencies,
          ),
        }),
      };
    default:
      return { state };
  }
}

export function parseChartObservation(
  value: unknown,
  group: ReportGroup | null = null,
): ChartObservation {
  if (!isObject(value)) throw new ReportProblem("source");
  const kind = oneOf(value.kind, ["change", "share", "apart"], "source");
  if (kind === "change")
    return {
      kind,
      now: parseFormulaFigure(value.now),
      before: parseFormulaFigure(value.before),
    };
  const key = str(value.key, "observation.key");
  const label = str(value.label, "observation.label");
  return {
    kind,
    key,
    label: reportGroupLabel(group, key, label) ?? label,
    value: numberOf(value.value, "observation.value"),
    total: numberOf(value.total, "observation.total"),
    ...(value.unit !== undefined && {
      unit: parseFormulaFigure({ value: "0", unit: value.unit }).unit,
    }),
  };
}

function parseCalculation(value: unknown): ChartCalculation | null {
  if (value === null) return null;
  const { name, outcome } = exactly(value, ["name", "outcome"], "calculation");
  return {
    name: str(name, "calculation.name"),
    outcome: outcome === null ? null : parseFormulaOutcome(outcome),
  };
}

const measures = Object.keys(REPORT_MEASURES) as ReportMeasure[];
const reportGroups = measures.flatMap(
  (measure): readonly ReportGroup[] => REPORT_MEASURES[measure].groups,
);

function parseExplainedChoice(value: unknown): ExplainedChoice {
  const given = exactly(value, ["field", "key", "label"], "source");
  const field = oneOf(given.field, reportGroups, "source");
  const key = strOrNull(given.key, "choice.key");
  const label = strOrNull(given.label, "choice.label");
  return { field, key, label: label && reportGroupLabel(field, key, label) };
}

export function parseReportChartChoice(value: unknown): ReportChartChoice {
  const { chart, run, field, key } = exactly(
    value,
    ["chart", "run", "field", "key"],
    "source",
  );
  return {
    chart: uuidOf(chart, "source"),
    run: uuidOrNull(run, "source"),
    field: oneOf(field, reportGroups, "source"),
    key: inField("source", () => strOrNull(key, "choice.key")),
  };
}

/** A chart to explain and what narrows it. No `key` means records without one. */
export function chartInsightQuery(
  chart: string,
  choice: ReportChartChoice | null,
): string {
  const query = new URLSearchParams({ chart });
  if (choice) {
    query.set("from", choice.chart);
    if (choice.run !== null) query.set("from_run", choice.run);
    query.set("field", choice.field);
    if (choice.key !== null) query.set("key", choice.key);
  }
  return query.toString();
}

export function parseChartChoiceQuery({
  from,
  from_run,
  field,
  key,
}: Readonly<Record<string, string | undefined>>): ReportChartChoice | null {
  if ([from, from_run, field, key].every((each) => each === undefined))
    return null;
  return parseReportChartChoice({
    chart: from,
    run: from_run ?? null,
    field,
    key: key ?? null,
  });
}

function parseExplanation(value: unknown): ChartExplanation {
  if (!isObject(value) || !isObject(value.filters) || !isObject(value.total))
    throw new SessionViewError("explanation is not an object");
  const measure = oneOf(value.measure, measures, "measure");
  const groups: readonly ReportGroup[] = REPORT_MEASURES[measure].groups;
  const gaps = (list: unknown) => listOf(list, parseReportGap, "source");
  return {
    measure,
    group: value.group === null ? null : oneOf(value.group, groups, "group"),
    as_of: timeOf(value.as_of, "explanation.as_of"),
    dates: value.dates === null ? null : parseDays(value.dates),
    filters: Object.fromEntries(
      Object.entries(value.filters).map(([field, id]) => [
        oneOf(field, filterFields, "filters"),
        str(id, "explanation.filters"),
      ]),
    ),
    ...(value.choice !== undefined && {
      choice: parseExplainedChoice(value.choice),
    }),
    calculation: parseCalculation(value.calculation),
    definition: strOrNull(value.definition, "explanation.definition"),
    currency: strOrNull(value.currency, "explanation.currency"),
    total: parseReportFigure(value.total),
    change: parseChange(value.change),
    missing: gaps(value.missing),
    restricted: gaps(value.restricted),
    notes: gaps(value.notes),
  };
}

export function parseChartInsightAnswer(body: unknown): ChartInsightAnswer {
  if (!isObject(body) || !isObject(body.insight))
    throw new SessionViewError("insight is not an object");
  const explanation = parseExplanation(body.explanation);
  const { ai, hidden, observation } = body.insight;
  return {
    explanation,
    insight: {
      ai: bool(ai, "insight.ai"),
      hidden: bool(hidden, "insight.hidden"),
      observation:
        observation === null
          ? null
          : parseChartObservation(observation, explanation.group),
    },
  };
}

export function parseDismissReportInsight(body: unknown): {
  chart: string;
  choice: ReportChartChoice | null;
} {
  if (!isObject(body) || body.choice === undefined)
    return {
      chart: uuidOf(exactly(body, ["chart"], "source").chart, "charts"),
      choice: null,
    };
  const { chart, choice } = exactly(body, ["chart", "choice"], "source");
  return {
    chart: uuidOf(chart, "charts"),
    choice: parseReportChartChoice(choice),
  };
}

/** The observation as the person saw it, so a changed one is never dismissed. */
export const parseDismissPmInsight = (
  body: unknown,
): { observation: ChartObservation } => {
  const { observation } = exactly(body, ["observation"], "source");
  return {
    observation: inField("source", () => parseChartObservation(observation)),
  };
};

const filterWords: Record<ChartFilterField, string> = perLanguage(() => ({
  asset: t("session.chart-insight.filter.asset"),
  asset_type: t("session.chart-insight.filter.assetType"),
  location: t("session.chart-insight.filter.location"),
  priority: t("session.chart-insight.filter.priority"),
  assignee: t("session.chart-insight.filter.assignee"),
  crew: t("session.chart-insight.filter.crew"),
  plan: t("session.chart-insight.filter.plan"),
  part: t("session.chart-insight.filter.part"),
  storeroom: t("session.chart-insight.filter.storeroom"),
}));

const unavailableWords: Record<ReportUnavailableReason, string> = perLanguage(
  () => ({
    before_history: t("session.report-calculation.beforeHistoryWhy"),
    incomplete_history: t("session.report-calculation.incompleteHistoryWhy"),
    dates_not_reached: t("session.chart-insight.datesNotReached"),
    empty_period: t("session.report-calculation.noTimeWhy"),
  }),
);

/** Why two figures aren't compared when either leaves something out. */
export const incompleteChangeText = (): string => changeWords.incomplete_figure;

const changeWords: Record<MissingChange, string> = perLanguage(() => ({
  before_history: t("session.chart-insight.change.beforeHistory"),
  incomplete_history: t("session.chart-insight.change.incompleteHistory"),
  dates_not_reached: t("session.chart-insight.change.datesNotReached"),
  empty_period: t("session.chart-insight.change.emptyPeriod"),
  nothing_due: t("session.chart-insight.change.nothingDue"),
  incomplete_figure: t("session.chart-insight.change.incompleteFigure"),
}));

const daysText = ({ from, to }: ChartDays) =>
  from === to
    ? dayWithYear(from)
    : t("session.report-calculation.dates", {
        from: dayWithYear(from),
        to: dayWithYear(to),
      });

const withStockUnit = ({ total }: ChartExplanation, amount: string) =>
  total.stock_unit ? `${amount} ${total.stock_unit}` : amount;

function amountText(
  explanation: ChartExplanation,
  value: number,
  locale?: string,
): string {
  const { measure, currency } = explanation;
  const { unit } = REPORT_MEASURES[measure];
  const show = (as: FormulaUnit) =>
    formulaAmountText({ state: "known", ...figureOf(value, as) }, locale);
  switch (unit) {
    case "money":
      return show(
        currency === null ? { kind: "number" } : { kind: "money", currency },
      );
    case "stock_units":
      return withStockUnit(explanation, show({ kind: "number" }));
    default:
      return show({ kind: unit });
  }
}

function gapText(gap: ReportGap, timeZone: string): string {
  switch (gap.kind) {
    case "missing_estimates":
      return t("session.chart-insight.gap.missingEstimates", {
        count: gap.count,
      });
    case "left_out":
      return t("session.chart-insight.gap.leftOut", { count: gap.count });
    case "ongoing":
      return t("session.chart-insight.gap.ongoing", { count: gap.count });
    case "no_cost":
      return t("session.chart-insight.gap.noCost", { count: gap.count });
    case "nothing_due":
      return t("session.chart-insight.gap.nothingDue");
    case "no_events":
      return t("session.chart-insight.gap.noEvents");
    case "excludes_labour":
      return t("session.chart-insight.gap.excludesLabour");
    case "mixed_units":
      return t("session.chart-insight.gap.mixedUnits");
    case "history_starts":
      return gap.at === null
        ? t("session.chart-insight.gap.noHistory")
        : t("session.chart-insight.gap.historyStarts", {
            at: sitePhotoTime(gap.at, timeZone),
          });
    case "unavailable":
      return unavailableWords[gap.reason];
  }
}

/** What a cost figure withholds or leaves out, as its explanation says it. */
export const costLeftOutText = (
  { gaps, total }: Pick<ReportProjection, "gaps" | "total">,
  locale?: string,
): string[] => [
  // No cost gap names a time, so the zone is never read.
  ...gaps.map((gap) => gapText(gap, "UTC")),
  ...(total.other_currencies
    ? [otherCurrenciesText(total.other_currencies, locale)]
    : []),
];

const comparedText = (
  explanation: ChartExplanation,
  figure: FormulaFigure,
  locale?: string,
) =>
  withStockUnit(
    explanation,
    formulaAmountText({ state: "known", ...figure }, locale),
  );

function changeText(explanation: ChartExplanation, locale?: string): string[] {
  const { change } = explanation;
  switch (change.state) {
    case "not_compared":
      return [];
    case "restricted":
      return [t("session.chart-insight.change.restricted")];
    case "missing":
      return [
        changeWords[change.reason],
        ...(change.before_other_currencies
          ? [otherCurrenciesBeforeText(change.before_other_currencies, locale)]
          : []),
      ];
    case "known":
      return [
        t("session.chart-insight.change.known", {
          before: comparedText(explanation, change.before, locale),
          dates: daysText(change.previous),
          change: calculationChangeText(change.change, locale),
        }),
      ];
  }
}

function calculationFacts(
  { measure, calculation }: ChartExplanation,
  locale?: string,
): string[] {
  if (!calculation) return [];
  const { name, outcome } = calculation;
  const fields = reportFormulaInputs(measure)?.fields ?? [];
  return [
    t("session.chart-insight.figure", {
      measure: name,
      amount: outcome
        ? formulaOutcomeText(outcome, locale)
        : t("session.report-formula.unknown"),
    }),
    ...(outcome ? explainFormula(outcome, { fields }, locale) : []),
  ];
}

/** Which of the site's records the figure covers. */
function coverageText({ filters, choice }: ChartExplanation): string[] {
  const used = filterFields.filter((field) => filters[field] !== undefined);
  if (used.length === 0 && !choice)
    return [t("session.chart-insight.wholeSite")];
  return [
    ...(used.length === 0
      ? []
      : [
          t("session.chart-insight.filtered", {
            fields: used.map((field) => filterWords[field]).join(", "),
          }),
        ]),
    ...(choice
      ? [
          choice.label === null
            ? t("session.chart-insight.chosen")
            : t("session.chart-insight.chosenNamed", { choice: choice.label }),
        ]
      : []),
  ];
}

/**
 * The explanation in words, in order: a calculation's result and working come
 * before the measure's own figure. None of them gives a cause.
 */
export function chartExplanationFacts(
  explanation: ChartExplanation,
  timeZone: string,
  locale?: string,
): string[] {
  const { measure, total, dates, definition, currency } = explanation;
  return [
    ...calculationFacts(explanation, locale),
    t("session.chart-insight.figure", {
      measure: reportMeasureLabel(measure),
      amount:
        total.value === null
          ? currency !== null && total.other_currencies
            ? noFigureText(currency)
            : t("session.report-formula.unknown")
          : amountText(explanation, total.value, locale),
    }),
    ...(total.counted === null || total.records === null
      ? []
      : [
          t("session.chart-insight.counted", {
            counted: total.counted,
            records: total.records,
          }),
        ]),
    ...(total.other_currencies
      ? [otherCurrenciesText(total.other_currencies, locale)]
      : []),
    dates
      ? t("session.chart-insight.dates", { dates: daysText(dates) })
      : t("session.chart-insight.noDates"),
    ...coverageText(explanation),
    t("session.chart-insight.asOf", {
      at: sitePhotoTime(explanation.as_of, timeZone),
    }),
    ...(definition === null ? [] : [definition]),
    ...changeText(explanation, locale),
    ...[
      ...explanation.restricted,
      ...explanation.missing,
      ...explanation.notes,
    ].map((gap) => gapText(gap, timeZone)),
  ];
}

export function chartObservationText(
  explanation: ChartExplanation,
  observation: ChartObservation,
  locale?: string,
): string {
  if (observation.kind === "change")
    return t("session.chart-insight.observed.change", {
      before: comparedText(explanation, observation.before, locale),
      now: comparedText(explanation, observation.now, locale),
    });
  const { unit } = observation;
  const amount = (value: number) =>
    unit
      ? formulaAmountText({ state: "known", ...figureOf(value, unit) }, locale)
      : amountText(explanation, value, locale);
  const words = {
    label: observation.label,
    value: amount(observation.value),
    total: amount(observation.total),
  };
  return observation.kind === "share"
    ? t("session.chart-insight.observed.share", words)
    : t("session.chart-insight.observed.apart", words);
}
