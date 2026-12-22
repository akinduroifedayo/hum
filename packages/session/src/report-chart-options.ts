import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/session";
import type { BacklogOrder } from "./backlog.ts";
import { labourSum } from "./labour-estimate.ts";
import { isObject, SessionViewError } from "./parse.ts";
import {
  PM_COUNTED_OUTCOMES,
  type PmComplianceCycle,
  type PmCountedOutcome,
  pmComplianceTotals,
} from "./pm-compliance.ts";
import {
  groupReportChart,
  isReportBacklogChart,
  isReportReliabilityChart,
  MAX_REPORT_NAME,
  projectReportChart,
  REPORT_MEASURES,
  type ReportBacklogChart,
  type ReportBacklogResult,
  type ReportChart,
  type ReportComplianceChart,
  type ReportComplianceResult,
  type ReportFigure,
  type ReportGap,
  type ReportGroup,
  type ReportProjection,
  type ReportReliabilityChart,
  type ReportReliabilityResult,
  type ReportResult,
  type ReportUnavailableReason,
  type ReportUnavailableResult,
  type ReportUnit,
  reportEvidence,
} from "./report-builder.ts";
import type { PivotLimit } from "./report-pivot.ts";
import {
  type DowntimeFigure,
  type DowntimeHeatmap,
  type DowntimePareto,
  downtimeHeatmap,
  downtimePareto,
  reportDowntimeRecords,
} from "./report-pivot-downtime.ts";
import {
  downtimeReadingWithin,
  type ReliabilityEvent,
  reliabilityEventsMs,
  reliabilityPeriodDays,
  weeklyTargetOver,
} from "./report-reliability.ts";
import { addDays, daysBetween, isoWeekday } from "./schedule.ts";

export const MAX_REPORT_REFERENCES = 5;
export const MAX_REPORT_CHART_POINTS = 120;
export const MAX_REPORT_CHART_PARTS = 6;
const MAX_SCALE = 1_000_000_000;
const HOUR_MS = 3_600_000;

export const reportChartViews = [
  "line",
  "area",
  "stacked_bar",
  "combo",
  "pie",
  "donut",
  "gauge",
  "heatmap",
  "pareto",
] as const;
export type ReportChartView = (typeof reportChartViews)[number];

export const reportChartIntervals = ["day", "week", "month"] as const;
export type ReportChartInterval = (typeof reportChartIntervals)[number];

/** The data palette in `DESIGN.md`, *Reports and chart colour*, by name. */
export const reportChartColors = ["iris", "teal", "rose"] as const;
export type ReportChartColor = (typeof reportChartColors)[number];

export const reportChartLegends = ["none", "top", "right", "bottom"] as const;
export const reportChartLabels = ["none", "values"] as const;
/** The measure's own amounts, or each part's percentage of its whole. */
export const reportChartAmounts = ["measure", "share"] as const;
const precisions = [0, 1, 2] as const;

const reportStacks = [
  "priority",
  "status",
  "asset",
  "location",
  "outcome",
] as const;
export type ReportStack = (typeof reportStacks)[number];

export interface ReportValueAxis {
  /** Null for the title Hum gives it. */
  readonly title: string | null;
  /** Null for the end Hum works out from the values. */
  readonly min: number | null;
  readonly max: number | null;
}

/** The author's own line. It never judges a number and is never a target. */
export interface ReportReference {
  readonly label: string;
  readonly value: number;
}

interface Look {
  /** The palette in the order this chart's series take it. */
  readonly colors: readonly [
    ReportChartColor,
    ReportChartColor,
    ReportChartColor,
  ];
  readonly legend: (typeof reportChartLegends)[number];
  readonly labels: (typeof reportChartLabels)[number];
  /** Decimals shown; null for the measure's official precision. */
  readonly precision: (typeof precisions)[number] | null;
}

interface PlainAxes {
  readonly x: string | null;
  readonly y: ReportValueAxis;
}

interface TrendOptions extends Look {
  readonly view: "line" | "area";
  readonly interval: ReportChartInterval;
  readonly axes: PlainAxes;
  readonly references: readonly ReportReference[];
  readonly trendline: boolean;
}

/** Due cycles as bars with the rate as a line; references read on `y`, the line's axis. */
interface ComboOptions extends Look {
  readonly view: "combo";
  readonly interval: ReportChartInterval;
  readonly axes: PlainAxes & { readonly bars: ReportValueAxis };
  readonly references: readonly ReportReference[];
  readonly trendline: boolean;
}

interface StackedOptions extends Look {
  readonly view: "stacked_bar";
  /** A bar per period; null for a bar per group of the chart. */
  readonly interval: ReportChartInterval | null;
  readonly stack: ReportStack;
  readonly amounts: (typeof reportChartAmounts)[number];
  readonly axes: PlainAxes;
  readonly references: readonly ReportReference[];
}

interface PieOptions extends Look {
  readonly view: "pie" | "donut";
  readonly amounts: (typeof reportChartAmounts)[number];
}

interface GaugeOptions extends Look {
  readonly view: "gauge";
  /** Null for a percentage, whose gauge ends at 100. */
  readonly max: number | null;
  readonly references: readonly ReportReference[];
}

/** Downtime by site day and shift. */
interface HeatmapOptions extends Look {
  readonly view: "heatmap";
}

/** Downtime by cause, longest first, with its running share. */
interface ParetoOptions extends Look {
  readonly view: "pareto";
  /** Null shows every cause; shares are always of all of them. */
  readonly limit: PivotLimit | null;
}

type SeriesOptions =
  | TrendOptions
  | ComboOptions
  | StackedOptions
  | PieOptions
  | GaugeOptions;

/** How a chart is drawn: settings only, never a record or an official target. */
export type ReportChartOptions = SeriesOptions | HeatmapOptions | ParetoOptions;

export type ReportChartControl =
  | keyof Look
  | "limit"
  | "interval"
  | "stack"
  | "amounts"
  | "axes"
  | "references"
  | "trendline"
  | "max";

interface Controls {
  readonly basic: readonly ReportChartControl[];
  /** Shown only once the author asks for them. */
  readonly advanced: readonly ReportChartControl[];
}

const lookControls = ["colors", "legend", "precision"] as const;
const trendControls: Controls = {
  basic: ["interval", "labels"],
  advanced: ["axes", ...lookControls, "references", "trendline"],
};
const pieControls: Controls = {
  basic: ["amounts", "labels"],
  advanced: lookControls,
};

/** Every setting each view saves. */
export const reportChartControls: Record<ReportChartView, Controls> = {
  line: trendControls,
  area: trendControls,
  combo: trendControls,
  stacked_bar: {
    basic: ["interval", "stack", "amounts", "labels"],
    advanced: ["axes", ...lookControls, "references"],
  },
  pie: pieControls,
  donut: pieControls,
  gauge: {
    basic: ["max", "labels"],
    advanced: [...lookControls, "references"],
  },
  heatmap: { basic: ["labels"], advanced: lookControls },
  pareto: { basic: ["limit", "labels"], advanced: lookControls },
};

export type ReportChartOptionsField = ReportChartControl | "view" | "options";

/** Options Hum can't keep whole: refused, never repaired. */
export class ReportChartOptionsProblem extends SessionViewError {
  readonly field: ReportChartOptionsField;
  constructor(field: ReportChartOptionsField) {
    super(field);
    this.field = field;
  }
}

function exactly<K extends string>(
  value: unknown,
  keys: readonly K[],
  field: ReportChartOptionsField,
): Record<K, unknown> {
  if (
    !isObject(value) ||
    Object.keys(value).length !== keys.length ||
    !keys.every((key) => Object.hasOwn(value, key))
  )
    throw new ReportChartOptionsProblem(field);
  return value as Record<K, unknown>;
}

function oneOf<T extends string | number>(
  value: unknown,
  known: readonly T[],
  field: ReportChartOptionsField,
): T {
  const found = known.find((each) => each === value);
  if (found === undefined) throw new ReportChartOptionsProblem(field);
  return found;
}

function wordsOf(value: unknown, field: ReportChartOptionsField): string {
  const words = typeof value === "string" ? value.trim() : "";
  if (
    words.length === 0 ||
    words.length > MAX_REPORT_NAME ||
    /[\p{Cc}\p{Cs}]/u.test(words)
  )
    throw new ReportChartOptionsProblem(field);
  return words;
}

function amountOf(value: unknown, field: ReportChartOptionsField): number {
  if (typeof value !== "number" || !(value >= 0 && value <= MAX_SCALE))
    throw new ReportChartOptionsProblem(field);
  return value;
}

const titleOf = (value: unknown) =>
  value === null ? null : wordsOf(value, "axes");
const endOf = (value: unknown) =>
  value === null ? null : amountOf(value, "axes");

function axisOf(value: unknown): ReportValueAxis {
  const { title, min, max } = exactly(value, ["title", "min", "max"], "axes");
  return { title: titleOf(title), min: endOf(min), max: endOf(max) };
}

function plainAxesOf(value: unknown): PlainAxes {
  const { x, y } = exactly(value, ["x", "y"], "axes");
  return { x: titleOf(x), y: axisOf(y) };
}

function referencesOf(value: unknown): ReportReference[] {
  if (!Array.isArray(value) || value.length > MAX_REPORT_REFERENCES)
    throw new ReportChartOptionsProblem("references");
  return value.map((each) => {
    const given = exactly(each, ["label", "value"], "references");
    return {
      label: wordsOf(given.label, "references"),
      value: amountOf(given.value, "references"),
    };
  });
}

function colorsOf(value: unknown): Look["colors"] {
  if (!Array.isArray(value) || value.length !== reportChartColors.length)
    throw new ReportChartOptionsProblem("colors");
  const at = (i: number) => oneOf(value[i], reportChartColors, "colors");
  const colors = [at(0), at(1), at(2)] as const;
  if (new Set(colors).size !== colors.length)
    throw new ReportChartOptionsProblem("colors");
  return colors;
}

function trendlineOf(value: unknown): boolean {
  if (typeof value !== "boolean")
    throw new ReportChartOptionsProblem("trendline");
  return value;
}

function gaugeMaxOf(value: unknown): number | null {
  if (value === null) return null;
  const max = amountOf(value, "max");
  if (max === 0) throw new ReportChartOptionsProblem("max");
  return max;
}

function limitOf(value: unknown): PivotLimit | null {
  if (value === null) return null;
  const { keep, count } = exactly(value, ["keep", "count"], "limit");
  if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 1)
    throw new ReportChartOptionsProblem("limit");
  return { keep: oneOf(keep, ["top", "bottom"], "limit"), count };
}

export function parseReportChartOptions(value: unknown): ReportChartOptions {
  if (!isObject(value)) throw new ReportChartOptionsProblem("options");
  const view = oneOf(value.view, reportChartViews, "view");
  const { basic, advanced } = reportChartControls[view];
  const given: Partial<Record<ReportChartControl, unknown>> = exactly(
    value,
    ["view", ...basic, ...advanced],
    "options",
  );
  const look: Look = {
    colors: colorsOf(given.colors),
    legend: oneOf(given.legend, reportChartLegends, "legend"),
    labels: oneOf(given.labels, reportChartLabels, "labels"),
    precision:
      given.precision === null
        ? null
        : oneOf(given.precision, precisions, "precision"),
  };
  const interval = () =>
    oneOf(given.interval, reportChartIntervals, "interval");
  const amounts = () => oneOf(given.amounts, reportChartAmounts, "amounts");
  switch (view) {
    case "line":
    case "area":
      return {
        ...look,
        view,
        interval: interval(),
        axes: plainAxesOf(given.axes),
        references: referencesOf(given.references),
        trendline: trendlineOf(given.trendline),
      };
    case "combo": {
      const { x, y, bars } = exactly(given.axes, ["x", "y", "bars"], "axes");
      return {
        ...look,
        view,
        interval: interval(),
        axes: { x: titleOf(x), y: axisOf(y), bars: axisOf(bars) },
        references: referencesOf(given.references),
        trendline: trendlineOf(given.trendline),
      };
    }
    case "stacked_bar":
      return {
        ...look,
        view,
        interval: given.interval === null ? null : interval(),
        stack: oneOf(given.stack, reportStacks, "stack"),
        amounts: amounts(),
        axes: plainAxesOf(given.axes),
        references: referencesOf(given.references),
      };
    case "pie":
    case "donut":
      return { ...look, view, amounts: amounts() };
    case "gauge":
      return {
        ...look,
        view,
        max: gaugeMaxOf(given.max),
        references: referencesOf(given.references),
      };
    case "heatmap":
      return { ...look, view };
    case "pareto":
      return { ...look, view, limit: limitOf(given.limit) };
  }
}

type DowntimeChart = ReportReliabilityChart & { readonly measure: "downtime" };
const isDowntimeChart = (chart: ReportChart): chart is DowntimeChart =>
  isReportReliabilityChart(chart) && chart.measure === "downtime";

/** The charts these views can draw; any other shows as a number, bars or a table. */
type DrawnChart = ReportBacklogChart | ReportComplianceChart | DowntimeChart;
const isDrawn = (chart: ReportChart): chart is DrawnChart =>
  isReportBacklogChart(chart) ||
  chart.measure === "pm_compliance" ||
  isDowntimeChart(chart);

/** Stops of two assets add up; causes and shifts can share the same time. */
const stacksFor = (chart: ReportChart): readonly ReportStack[] =>
  isReportBacklogChart(chart)
    ? REPORT_MEASURES[chart.measure].groups
    : isDowntimeChart(chart)
      ? ["asset"]
      : ["outcome"];

function openingInterval({ dates }: ReportChart): ReportChartInterval {
  if (dates?.kind !== "days" && dates?.kind !== "fixed") return "week";
  const days =
    dates.kind === "days" ? dates.days : daysBetween(dates.from, dates.to) + 1;
  return days <= 31 ? "day" : days <= 182 ? "week" : "month";
}

const openAxis: ReportValueAxis = { title: null, min: null, max: null };

/** A view as it first shows for this chart. */
export function newReportChartOptions(
  chart: ReportChart,
  view: ReportChartView,
): ReportChartOptions {
  const look: Look = {
    colors: reportChartColors,
    legend: "none",
    labels: "none",
    precision: null,
  };
  const axes: PlainAxes = { x: null, y: openAxis };
  const interval = openingInterval(chart);
  switch (view) {
    case "line":
    case "area":
      return {
        ...look,
        view,
        interval,
        axes,
        references: [],
        trendline: false,
      };
    case "combo":
      return {
        ...look,
        view,
        interval,
        axes: { ...axes, bars: openAxis },
        references: [],
        trendline: false,
      };
    case "stacked_bar":
      return {
        ...look,
        view,
        interval:
          REPORT_MEASURES[chart.measure].dated && chart.group === null
            ? interval
            : null,
        stack:
          stacksFor(chart).find((stack) => stack !== chart.group) ?? "outcome",
        amounts: "measure",
        axes,
        references: [],
      };
    case "pie":
    case "donut":
      return { ...look, view, amounts: "measure" };
    case "gauge":
      return { ...look, view, max: null, references: [] };
    case "heatmap":
      return { ...look, view };
    case "pareto":
      return { ...look, view, limit: null };
  }
}

/** What the drawn amounts are in; a share is a part's percentage of its whole. */
export type ReportChartUnit = ReportUnit | "cycles" | "share";

function unitOf(
  { measure }: ReportChart,
  options: ReportChartOptions,
): ReportChartUnit {
  if ("amounts" in options) {
    if (options.amounts === "share") return "share";
    if (measure === "pm_compliance") return "cycles";
  }
  return REPORT_MEASURES[measure].unit;
}

/** Decimals: the official or opening precision, and the most a chart may show. */
const decimals: Record<ReportChartUnit, { opening: number; most: number }> = {
  work_orders: { opening: 0, most: 0 },
  cycles: { opening: 0, most: 0 },
  hours: { opening: 1, most: 2 },
  money: { opening: 2, most: 4 },
  stock_units: { opening: 0, most: 3 },
  percent: { opening: 0, most: 1 },
  share: { opening: 1, most: 1 },
};

/** The same chart another way, keeping each setting that still means the same. */
export function showReportChartOptionsAs(
  chart: ReportChart,
  options: ReportChartOptions,
  view: ReportChartView,
): ReportChartOptions {
  if (view === options.view) return options;
  const { colors, legend, labels } = options;
  let next: ReportChartOptions = {
    ...newReportChartOptions(chart, view),
    colors,
    legend,
    labels,
  };
  if ("interval" in next && "interval" in options) {
    const { interval } = options;
    if (interval !== null && next.interval !== null)
      next = { ...next, interval };
  }
  const sameUnit = unitOf(chart, next) === unitOf(chart, options);
  if (sameUnit) next = { ...next, precision: options.precision };
  if (sameUnit && "references" in next && "references" in options)
    next = { ...next, references: options.references };
  if (!("axes" in next && "axes" in options)) return next;
  const { x, y } = options.axes;
  const title = sameUnit ? y.title : null;
  return next.view === "combo"
    ? { ...next, axes: { ...next.axes, x, y: { ...openAxis, title } } }
    : { ...next, axes: { x, y: { ...openAxis, title } } };
}

/** The options a template may carry: none of the author's words or references. */
export function reportTemplateChartOptions(
  options: ReportChartOptions,
): ReportChartOptions {
  const untitled = (axis: ReportValueAxis) => ({ ...axis, title: null });
  switch (options.view) {
    case "pie":
    case "donut":
    case "heatmap":
    case "pareto":
      return options;
    case "gauge":
      return { ...options, references: [] };
    case "combo": {
      const { y, bars } = options.axes;
      return {
        ...options,
        axes: { x: null, y: untitled(y), bars: untitled(bars) },
        references: [],
      };
    }
    default:
      return {
        ...options,
        axes: { x: null, y: untitled(options.axes.y) },
        references: [],
      };
  }
}

export type ReportChartProblemReason =
  | "not_offered"
  | "needs_dates"
  | "needs_group"
  | "needs_interval"
  | "one_series"
  | "time_or_group"
  | "stack_not_offered"
  | "same_as_group"
  | "too_precise"
  | "over_100"
  | "scale_order"
  | "starts_at_zero"
  | "needs_max"
  | "too_many_series"
  | "too_many_parts"
  | "too_many_points";

/** Why a setting can't be drawn, and the setting to change. */
export interface ReportChartProblem {
  option: ReportChartControl | "view";
  reason: ReportChartProblemReason;
}

/** Everything about the options that doesn't fit the chart, before any data. */
export function reportChartProblems(
  chart: ReportChart,
  options: ReportChartOptions,
): ReportChartProblem[] {
  if (!isDrawn(chart)) return [{ option: "view", reason: "not_offered" }];
  const problems: ReportChartProblem[] = [];
  const add = (
    option: ReportChartProblem["option"],
    reason: ReportChartProblemReason,
  ) => problems.push({ option, reason });
  const { dated } = REPORT_MEASURES[chart.measure];
  const grouped = chart.group !== null;
  const downtime = isDowntimeChart(chart);

  switch (options.view) {
    case "line":
      if (!dated) add("view", "needs_dates");
      break;
    case "area":
    case "combo":
      if (!dated) add("view", "needs_dates");
      else if (downtime && options.view === "combo") add("view", "not_offered");
      else if (grouped) add("view", "one_series");
      break;
    case "heatmap":
    case "pareto":
      if (!downtime) add("view", "not_offered");
      else if (grouped) add("view", "one_series");
      break;
    case "stacked_bar":
      if (downtime && grouped) {
        add("view", "one_series");
        break;
      }
      if (downtime && options.interval === null) {
        add("interval", "needs_interval");
      } else if (options.interval === null) {
        if (!grouped) add("view", "needs_group");
      } else if (!dated) add("interval", "needs_dates");
      else if (grouped) add("interval", "time_or_group");
      if (!stacksFor(chart).includes(options.stack))
        add("stack", "stack_not_offered");
      else if (options.stack === chart.group) add("stack", "same_as_group");
      break;
    case "pie":
    case "donut":
      if (chart.measure === "pm_compliance") {
        if (grouped) add("view", "one_series");
      } else if (!grouped) add("view", "needs_group");
      break;
    case "gauge":
      break;
  }

  const unit = unitOf(chart, options);
  const outOf100 = unit === "percent" || unit === "share";
  if (options.precision !== null && options.precision > decimals[unit].most)
    add("precision", "too_precise");
  if (options.view === "gauge") {
    if (options.max === null) {
      if (!outOf100) add("max", "needs_max");
    } else if (outOf100 && options.max > 100) add("max", "over_100");
  }
  if (
    outOf100 &&
    "references" in options &&
    options.references.some(({ value }) => value > 100)
  )
    add("references", "over_100");
  if ("axes" in options) {
    const { y } = options.axes;
    const zeroBased =
      options.view === "combo"
        ? [options.axes.bars]
        : options.view === "line"
          ? []
          : [y];
    const all = options.view === "combo" ? [y, options.axes.bars] : [y];
    if (all.some(({ min, max }) => max !== null && (min ?? 0) >= max))
      add("axes", "scale_order");
    if (zeroBased.some(({ min }) => min !== null && min > 0))
      add("axes", "starts_at_zero");
    if (outOf100 && y.max !== null && y.max > 100) add("axes", "over_100");
  }
  return problems;
}

/** Every view, and why this chart can't use it; null when it can. */
export const reportChartViewChoices = (
  chart: ReportChart,
): { view: ReportChartView; problem: ReportChartProblem | null }[] =>
  reportChartViews.map((view) => ({
    view,
    problem:
      reportChartProblems(chart, newReportChartOptions(chart, view)).find(
        ({ option }) => option === "view",
      ) ?? null,
  }));

const problemTexts = perLanguage(
  (): Record<ReportChartProblemReason, string> => ({
    not_offered: t("session.reportChart.problem.notOffered"),
    needs_dates: t("session.reportChart.problem.needsDates"),
    needs_group: t("session.reportChart.problem.needsGroup"),
    needs_interval: t("session.reportChart.problem.needsInterval"),
    one_series: t("session.reportChart.problem.oneSeries"),
    time_or_group: t("session.reportChart.problem.timeOrGroup"),
    stack_not_offered: t("session.reportChart.problem.stackNotOffered"),
    same_as_group: t("session.reportChart.problem.sameAsGroup"),
    too_precise: t("session.reportChart.problem.tooPrecise"),
    over_100: t("session.reportChart.problem.over100"),
    scale_order: t("session.reportChart.problem.scaleOrder"),
    starts_at_zero: t("session.reportChart.problem.startsAtZero"),
    needs_max: t("session.reportChart.problem.needsMax"),
    too_many_series: t("session.reportChart.problem.tooManySeries", {
      most: reportChartColors.length,
    }),
    too_many_parts: t("session.reportChart.problem.tooManyParts", {
      most: MAX_REPORT_CHART_PARTS,
    }),
    too_many_points: t("session.reportChart.problem.tooManyPoints", {
      most: MAX_REPORT_CHART_POINTS,
    }),
  }),
);

export const reportChartProblemText = ({
  reason,
}: Pick<ReportChartProblem, "reason">): string => problemTexts[reason];

export const reportReferenceText = ({
  label,
}: Pick<ReportReference, "label">): string =>
  t("session.reportChart.personalReference", { label });

/** The site's current targets by measure, as entered: null is none set, absent is not known. */
export type ReportOfficialTargets = Partial<
  Record<DrawnChart["measure"], number | null>
>;

export type ReportChartTarget =
  | {
      kind: "official";
      direction: "at_least" | "at_most";
      /** As judged: downtime's weekly target is scaled to the chart's days. */
      value: number;
      /** The whole site's number at its official precision, as judged. */
      actual: number | null;
      state: "no_data" | "on_target" | "off_target";
    }
  | { kind: "none_set" }
  /** The chart covers part of the site, so no target applies. */
  | { kind: "subset" }
  | { kind: "unknown" };

const targetDirections: Record<DrawnChart["measure"], "at_least" | "at_most"> =
  {
    backlog_count: "at_most",
    backlog_hours: "at_most",
    pm_compliance: "at_least",
    downtime: "at_most",
  };

/** Null when a weekly target has no days to be scaled to. */
function appliedTarget(result: ReportResult, entered: number): number | null {
  if (result.chart.measure !== "downtime") return entered;
  return result.source === "asset_stops"
    ? weeklyTargetOver(
        entered,
        reliabilityPeriodDays(result.reliability.period),
      )
    : null;
}

function targetOf(
  result: Readable | UnreadableResult,
  { view }: ReportChartOptions,
  { scope, total, gaps }: ReportProjection,
  targets: ReportOfficialTargets,
): ReportChartTarget {
  const { chart } = result;
  const inParts =
    view === "stacked_bar" ||
    view === "pie" ||
    view === "donut" ||
    view === "heatmap" ||
    view === "pareto" ||
    (view !== "gauge" && chart.group !== null);
  if (scope === "subset" || inParts) return { kind: "subset" };
  const entered = targets[chart.measure];
  if (entered === undefined) return { kind: "unknown" };
  if (entered === null) return { kind: "none_set" };
  const value = appliedTarget(result, entered);
  if (value === null) return { kind: "unknown" };
  const direction = targetDirections[chart.measure];
  const actual = total.value;
  const official = { kind: "official", direction, value, actual } as const;
  if (actual === null) return { ...official, state: "no_data" };
  if (direction === "at_least" ? actual < value : actual > value)
    return { ...official, state: "off_target" };
  return {
    ...official,
    state: gaps.some(({ kind }) => kind === "missing_estimates")
      ? "no_data"
      : "on_target",
  };
}

/** The chart's official target, judged on whole figures even when only first rows are here. */
export const reportChartTarget = (
  result: ReportResult,
  options: ReportChartOptions,
  targets: ReportOfficialTargets,
): ReportChartTarget =>
  isDrawable(result)
    ? targetOf(result, options, projectReportChart(result), targets)
    : { kind: "unknown" };

type DowntimeResult = ReportReliabilityResult & {
  readonly chart: DowntimeChart;
};
type Readable = ReportBacklogResult | ReportComplianceResult | DowntimeResult;

interface UnreadableResult extends ReportUnavailableResult {
  chart: DrawnChart;
}
const isDrawable = (
  result: ReportResult,
): result is Readable | UnreadableResult => isDrawn(result.chart);

const withOrders = (
  result: ReportBacklogResult,
  orders: BacklogOrder[],
): ReportBacklogResult => ({
  ...result,
  backlog: { ...result.backlog, orders },
});
const withCycles = (
  result: ReportComplianceResult,
  cycles: PmComplianceCycle[],
): ReportComplianceResult => ({
  ...result,
  compliance: { ...result.compliance, cycles },
});
const withEvents = (
  result: DowntimeResult,
  events: ReliabilityEvent[],
): DowntimeResult => ({
  ...result,
  reliability: { ...result.reliability, events },
});

function regroup(result: Readable, group: ReportGroup): Readable {
  const chart = groupReportChart(result.chart, group);
  switch (result.source) {
    case "backlog":
      return isReportBacklogChart(chart) ? { ...result, chart } : result;
    case "asset_stops":
      return isDowntimeChart(chart) ? { ...result, chart } : result;
    case "pm_compliance":
      return chart.measure === "pm_compliance" ? { ...result, chart } : result;
  }
}

/** The part of a result that one group of it covers. */
function partIn(
  result: Readable,
  group: ReportGroup,
  key: string | null,
): Readable {
  const grouped = regroup(result, group);
  switch (grouped.source) {
    case "backlog":
      return withOrders(grouped, reportEvidence(grouped, { key }));
    case "asset_stops":
      return withEvents(grouped, reportEvidence(grouped, { key }));
    case "pm_compliance":
      return withCycles(grouped, reportEvidence(grouped, { key }));
  }
}

function rowsOf(part: Readable): ReportChartMark["rows"] {
  switch (part.source) {
    case "backlog":
      return part.backlog.orders;
    case "asset_stops":
      return part.reliability.events;
    case "pm_compliance":
      return part.compliance.cycles;
  }
}

/** An exact amount as whole numbers, so it is rounded only once. */
interface Amount {
  n: number;
  d: number;
}

const roundedTo = ({ n, d }: Amount, places: number): number => {
  const scale = 10 ** places;
  return Math.floor((2 * n * scale + d) / (2 * d)) / scale;
};

function measured(part: Readable): Amount | null {
  if (projectReportChart(part).total.value === null) return null;
  if (part.source === "pm_compliance") {
    const { counts, due } = pmComplianceTotals(part.compliance.cycles);
    return { n: 100 * counts.on_time, d: due };
  }
  if (part.source === "asset_stops")
    return { n: reliabilityEventsMs(part.reliability.events), d: HOUR_MS };
  const { orders } = part.backlog;
  return part.chart.measure === "backlog_count"
    ? { n: orders.length, d: 1 }
    : { n: labourSum(orders).hundredths, d: 100 };
}

/** An amount that parts of a whole add up to: a rate's due cycles, never the rate. */
const additive = (part: Readable): Amount | null =>
  part.source === "pm_compliance"
    ? { n: pmComplianceTotals(part.compliance.cycles).due, d: 1 }
    : measured(part);

function shareOf(part: Readable, whole: Readable): Amount | null {
  const own = additive(part);
  const all = additive(whole);
  return own && all && all.n > 0 ? { n: 100 * own.n, d: all.n } : null;
}

export interface ReportChartPlace {
  key: string | null;
  label: string | null;
  /** The days it covers, clipped to the report's dates; null for a group. */
  period: { from: string; to: string } | null;
}

export type ReportSeriesSubject =
  | { kind: "measure" }
  | { kind: "due" }
  | { kind: "outcome"; outcome: PmCountedOutcome }
  | { kind: "group"; key: string | null; label: string | null };

export interface ReportChartMark extends ReportFigure {
  /** `value`, which is exact, rounded once to the chart's precision. */
  shown: number | null;
  /** The records behind the mark, to open from it. */
  rows:
    | readonly BacklogOrder[]
    | readonly PmComplianceCycle[]
    | readonly ReliabilityEvent[];
}

export interface ReportTrend {
  from: { place: number; value: number };
  to: { place: number; value: number };
}

export interface ReportChartSeries {
  of: ReportSeriesSubject;
  mark: "line" | "area" | "bar" | "slice" | "gauge";
  unit: ReportChartUnit;
  color: ReportChartColor;
  /** One for each place, in order. */
  marks: ReportChartMark[];
  trend: ReportTrend | "too_few_points" | null;
}

interface PatternHead {
  calculation: string | null;
  target: ReportChartTarget;
  gaps: ReportGap[];
}

export type ReportChartDrawing =
  | {
      state: "drawn";
      unit: ReportChartUnit;
      calculation: string | null;
      places: ReportChartPlace[];
      series: ReportChartSeries[];
      target: ReportChartTarget;
      references: ({ kind: "personal" } & ReportReference)[];
      gaps: ReportGap[];
    }
  | (PatternHead & { state: "heatmap"; heatmap: DowntimeHeatmap })
  | (PatternHead & { state: "pareto"; pareto: DowntimePareto })
  | { state: "incompatible"; problems: ReportChartProblem[] }
  | {
      state: "unavailable";
      reason: ReportUnavailableReason;
      target: ReportChartTarget;
    }
  /**
   * Only its first rows are here: read the rest with `completeReportResult`.
   * Or downtime ran without the calendar this view needs: run it with these options.
   */
  | { state: "incomplete"; target: ReportChartTarget };

interface Place extends ReportChartPlace {
  result: Readable;
}

function nextStart(day: string, interval: ReportChartInterval): string {
  switch (interval) {
    case "day":
      return addDays(day, 1);
    case "week":
      return addDays(day, 8 - isoWeekday(day));
    case "month":
      return `${addDays(`${day.slice(0, 7)}-01`, 31).slice(0, 7)}-01`;
  }
}

type DatedResult = ReportComplianceResult | DowntimeResult;

const daysIn = (result: DatedResult): { from: string; to: string } =>
  result.source === "asset_stops"
    ? result.reliability.period
    : result.compliance.range;

const resultWithin = (
  result: DatedResult,
  from: string,
  to: string,
): DatedResult =>
  result.source === "asset_stops"
    ? {
        ...result,
        reliability: downtimeReadingWithin(result.reliability, from, to),
      }
    : withCycles(
        result,
        result.compliance.cycles.filter(({ on }) => on >= from && on <= to),
      );

function periodPlaces(
  result: DatedResult,
  interval: ReportChartInterval,
): Place[] {
  const range = daysIn(result);
  const places: Place[] = [];
  let from = range.from;
  while (from <= range.to && places.length <= MAX_REPORT_CHART_POINTS) {
    const start = from;
    const next = nextStart(start, interval);
    const last = addDays(next, -1);
    const to = last < range.to ? last : range.to;
    places.push({
      key: start,
      label: null,
      period: { from: start, to },
      result: resultWithin(result, start, to),
    });
    from = next;
  }
  return places;
}

function groupPlaces(result: Readable, group: ReportGroup): Place[] {
  return projectReportChart(regroup(result, group)).groups.map(
    ({ key, label }) => ({
      key,
      label,
      period: null,
      result: partIn(result, group, key),
    }),
  );
}

function placesOf(result: Readable, options: SeriesOptions): Place[] {
  if ("interval" in options && options.interval !== null)
    return result.source === "backlog"
      ? []
      : periodPlaces(result, options.interval);
  if (options.view === "stacked_bar")
    return result.chart.group === null
      ? []
      : groupPlaces(result, result.chart.group);
  return [{ key: null, label: null, period: null, result }];
}

interface Series extends Pick<ReportChartSeries, "of" | "mark" | "unit"> {
  /** The series' own part of a place. */
  within: (place: Readable) => Readable;
  amount: (part: Readable, place: Readable) => Amount | null;
}

const groupSeries = (result: Readable, group: ReportGroup) =>
  groupPlaces(result, group).map(({ key, label }) => ({
    of: { kind: "group", key, label } as const,
    within: (place: Readable) => partIn(place, group, key),
  }));

function outcomeSeries(result: Readable) {
  if (result.source !== "pm_compliance") return [];
  const { counts } = pmComplianceTotals(result.compliance.cycles);
  return PM_COUNTED_OUTCOMES.filter((outcome) => counts[outcome] > 0).map(
    (outcome) => ({
      of: { kind: "outcome", outcome } as const,
      within: (place: Readable) =>
        place.source === "pm_compliance"
          ? withCycles(
              place,
              place.compliance.cycles.filter(
                (cycle) => cycle.outcome === outcome,
              ),
            )
          : place,
    }),
  );
}

function seriesOf(result: Readable, options: SeriesOptions): Series[] {
  const { group } = result.chart;
  const unit = unitOf(result.chart, options);
  const whole = {
    of: { kind: "measure" },
    unit,
    within: (place: Readable) => place,
    amount: measured,
  } as const;
  switch (options.view) {
    case "line":
      return group === null
        ? [{ ...whole, mark: "line" }]
        : groupSeries(result, group).map(
            (own): Series => ({ ...whole, ...own, mark: "line" }),
          );
    case "area":
    case "gauge":
      return [{ ...whole, mark: options.view }];
    case "combo":
      return [
        {
          ...whole,
          of: { kind: "due" },
          mark: "bar",
          unit: "cycles",
          amount: additive,
        },
        { ...whole, mark: "line" },
      ];
    case "stacked_bar":
    case "pie":
    case "donut": {
      const by =
        options.view === "stacked_bar"
          ? options.stack
          : result.source === "pm_compliance"
            ? "outcome"
            : group;
      const parts: Pick<Series, "of" | "within">[] =
        by === null
          ? []
          : by === "outcome"
            ? outcomeSeries(result)
            : groupSeries(result, by);
      return parts.map(
        (own): Series => ({
          ...own,
          unit,
          mark: options.view === "stacked_bar" ? "bar" : "slice",
          amount: options.amounts === "share" ? shareOf : additive,
        }),
      );
    }
  }
}

function dataProblems(
  options: ReportChartOptions,
  places: readonly Place[],
  series: readonly Series[],
): ReportChartProblem[] {
  const problems: ReportChartProblem[] = [];
  if (places.length > MAX_REPORT_CHART_POINTS)
    problems.push({
      option:
        "interval" in options && options.interval !== null
          ? "interval"
          : "view",
      reason: "too_many_points",
    });
  if (options.view === "line" && series.length > reportChartColors.length)
    problems.push({ option: "view", reason: "too_many_series" });
  if ("amounts" in options && series.length > MAX_REPORT_CHART_PARTS)
    problems.push({
      option: options.view === "stacked_bar" ? "stack" : "view",
      reason: "too_many_parts",
    });
  return problems;
}

/** Neighbours never share a colour, the last and first of a pie included. */
function colorAt(
  colors: Look["colors"],
  index: number,
  count: number,
): ReportChartColor {
  const closesOnFirst = index > 0 && index === count - 1 && index % 3 === 0;
  return colors[closesOnFirst ? 1 : index % 3] ?? colors[0];
}

/** A straight least-squares line through the known marks. */
function trendOf(
  marks: readonly ReportChartMark[],
): ReportTrend | "too_few_points" {
  const known = marks.flatMap(({ value }, place) =>
    value === null ? [] : [{ place, value }],
  );
  const first = known[0];
  const last = known.at(-1);
  if (!first || !last || known.length < 3) return "too_few_points";
  const mean = (of: (point: (typeof known)[number]) => number) =>
    known.reduce((sum, point) => sum + of(point), 0) / known.length;
  const x = mean(({ place }) => place);
  const y = mean(({ value }) => value);
  const slope =
    mean(({ place, value }) => (place - x) * (value - y)) /
    mean(({ place }) => (place - x) ** 2);
  const at = (place: number) => ({ place, value: y + slope * (place - x) });
  return { from: at(first.place), to: at(last.place) };
}

const incompatible = (
  option: ReportChartProblem["option"],
  reason: ReportChartProblemReason,
): ReportChartDrawing => ({
  state: "incompatible",
  problems: [{ option, reason }],
});

const lacksCalendar = (
  result: Readable,
  options: ReportChartOptions,
): boolean =>
  result.source === "asset_stops" &&
  !result.reliability.calendar &&
  (options.view === "heatmap" ||
    options.view === "pareto" ||
    ("interval" in options && options.interval !== null));

function patternOf(
  result: Readable,
  options: HeatmapOptions | ParetoOptions,
  head: PatternHead,
): ReportChartDrawing {
  if (result.source !== "asset_stops")
    return incompatible("view", "not_offered");
  if (options.view === "pareto") {
    const pareto = downtimePareto(reportDowntimeRecords(result), options.limit);
    return pareto.bars.length > MAX_REPORT_CHART_POINTS
      ? incompatible("limit", "too_many_points")
      : { ...head, state: "pareto", pareto };
  }
  return reliabilityPeriodDays(result.reliability.period) >
    MAX_REPORT_CHART_POINTS
    ? incompatible("view", "too_many_points")
    : {
        ...head,
        state: "heatmap",
        heatmap: downtimeHeatmap(reportDowntimeRecords(result)),
      };
}

const precisionOf = (
  { precision }: ReportChartOptions,
  unit: ReportChartUnit,
): number => Math.min(precision ?? decimals[unit].opening, decimals[unit].most);

/** A heatmap or Pareto figure in hours, rounded once to the chart's precision. */
export const reportShownDowntime = (
  { value, numerator }: Pick<DowntimeFigure, "value" | "numerator">,
  options: ReportChartOptions,
): number | null =>
  value === null
    ? null
    : roundedTo({ n: numerator, d: HOUR_MS }, precisionOf(options, "hours"));

/** What to draw from a report's own rows, or why it can't be drawn. */
export function projectReportChartOptions(
  result: ReportResult,
  options: ReportChartOptions,
  targets: ReportOfficialTargets,
): ReportChartDrawing {
  const unfit = reportChartProblems(result.chart, options);
  if (unfit.length > 0 || !isDrawable(result))
    return { state: "incompatible", problems: unfit };
  const { chart } = result;
  const projection = projectReportChart(result);
  const target = targetOf(result, options, projection, targets);
  if (result.source === "unavailable")
    return { state: "unavailable", reason: result.reason, target };
  if (result.page || lacksCalendar(result, options))
    return { state: "incomplete", target };
  if (options.view === "heatmap" || options.view === "pareto")
    return patternOf(result, options, {
      calculation: projection.calculation,
      target,
      gaps: projection.gaps,
    });

  const places = placesOf(result, options);
  const series = seriesOf(result, options);
  const problems = dataProblems(options, places, series);
  if (problems.length > 0) return { state: "incompatible", problems };

  const markOf = (own: Series, place: Readable): ReportChartMark => {
    const part = own.within(place);
    const { records, counted } = projectReportChart(part).total;
    const amount = own.amount(part, place);
    return {
      value: amount && amount.n / amount.d,
      shown: amount && roundedTo(amount, precisionOf(options, own.unit)),
      records,
      counted,
      rows: rowsOf(part),
    };
  };
  const trended = "trendline" in options && options.trendline;
  return {
    state: "drawn",
    unit: unitOf(chart, options),
    calculation: projection.calculation,
    places: places.map(({ key, label, period }) => ({ key, label, period })),
    series: series.map((own, index) => {
      const marks = places.map((place) => markOf(own, place.result));
      return {
        of: own.of,
        mark: own.mark,
        unit: own.unit,
        color: colorAt(options.colors, index, series.length),
        marks,
        trend: trended && own.mark !== "bar" ? trendOf(marks) : null,
      };
    }),
    target,
    references:
      "references" in options
        ? options.references.map((each) => ({
            kind: "personal" as const,
            ...each,
          }))
        : [],
    gaps: projection.gaps,
  };
}
