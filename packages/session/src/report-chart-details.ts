import { isObject, SessionViewError, str } from "./parse.ts";
import { PM_COUNTED_OUTCOMES } from "./pm-compliance.ts";
import {
  type ReportBacklogResult,
  type ReportChart,
  type ReportComplianceResult,
  type ReportGroup,
  type ReportMeasure,
  type ReportResult,
  reportGroupLabel,
} from "./report-builder.ts";
import {
  type ReportCalculationFigures,
  reportCalculationFigures,
} from "./report-chart-calculation.ts";
import {
  projectReportChartOptions,
  type ReportChartMark,
  type ReportChartOptions,
  type ReportChartPlace,
  type ReportChartProblem,
  type ReportChartSeries,
  type ReportSeriesSubject,
  type ReportTrend,
  reportChartColors,
} from "./report-chart-options.ts";
import { parseFormulaOutcome } from "./report-formula.ts";
import {
  countOf,
  countOrNull,
  numberOf,
  numberOrNull,
} from "./report-parse.ts";
import {
  type PivotFigure,
  type PivotHeader,
  type PivotSettings,
  type PivotTable,
  PivotTooLarge,
  pivotBacklog,
  pivotCompliance,
} from "./report-pivot.ts";

export const MAX_REPORT_PIVOT_CELLS = 10_000;

export interface ReportDrawnSeries extends Omit<ReportChartSeries, "marks"> {
  marks: Omit<ReportChartMark, "rows">[];
}

/**
 * The chart's saved options drawn from every row. References are in its
 * options, gaps in its figures, and `reportChartTarget` gives its target.
 */
export type ReportDrawing =
  | { state: "drawn"; places: ReportChartPlace[]; series: ReportDrawnSeries[] }
  | { state: "incompatible"; problems: ReportChartProblem[] };

/** `records` and `counted` say how many; `pivotBacklog` and `pivotCompliance` say which. */
export interface ReportPivotFigure
  extends Pick<
    PivotFigure<ReportMeasure>,
    "value" | "numerator" | "denominator"
  > {
  records: number;
  counted: number;
}

/** Each list of figures follows the order of the pivot's measures. */
export type ReportPivot =
  | {
      state: "ready";
      columns: PivotHeader[];
      rows: (PivotHeader & { cells: ReportPivotFigure[][] })[];
      omitted: { groups: number; figures: ReportPivotFigure[] } | null;
    }
  | { state: "too_large" };

/** What the chart's saved options, pivot and calculation come to. */
export interface ReportChartDetails {
  drawing?: ReportDrawing;
  pivot?: ReportPivot;
  calculation?: ReportCalculationFigures;
}

type Readable = ReportBacklogResult | ReportComplianceResult;

function drawingOf(
  result: Readable,
  options: ReportChartOptions,
): ReportDrawing | null {
  const drawing = projectReportChartOptions(result, options, {});
  switch (drawing.state) {
    case "drawn":
      return {
        state: "drawn",
        places: drawing.places,
        series: drawing.series.map((series) => ({
          ...series,
          marks: series.marks.map(({ rows: _, ...mark }) => mark),
        })),
      };
    case "incompatible":
      return drawing;
    case "unavailable":
    case "incomplete":
      return null;
  }
}

const countedFigures = (
  figures: readonly PivotFigure<ReportMeasure>[],
): ReportPivotFigure[] =>
  figures.map(({ value, numerator, denominator, records, counted }) => ({
    value,
    numerator,
    denominator,
    records: records.length,
    counted: counted.length,
  }));

function tableOf(result: Readable): PivotTable<ReportMeasure> | null {
  if (result.source === "backlog") {
    const { pivot } = result.chart;
    return pivot ? pivotBacklog(result, pivot, MAX_REPORT_PIVOT_CELLS) : null;
  }
  const { pivot } = result.chart;
  return pivot ? pivotCompliance(result, pivot, MAX_REPORT_PIVOT_CELLS) : null;
}

function pivotOf(result: Readable): ReportPivot | null {
  try {
    const table = tableOf(result);
    return (
      table && {
        state: "ready",
        columns: table.columns,
        rows: table.rows.map((line) => ({
          ...line,
          cells: line.cells.map(countedFigures),
        })),
        omitted: table.omitted && {
          groups: table.omitted.groups,
          figures: countedFigures(table.omitted.figures),
        },
      }
    );
  } catch (err) {
    if (err instanceof PivotTooLarge) return { state: "too_large" };
    throw err;
  }
}

/** Worked out from every row: here, or before the first page was cut. */
export function reportChartDetails(result: ReportResult): ReportChartDetails {
  if (result.source === "unavailable") return {};
  if (result.page) return result.page.details ?? {};
  if (result.source !== "backlog" && result.source !== "pm_compliance")
    return {};
  const { options, calculation } = result.chart;
  const drawing = options && drawingOf(result, options);
  const pivot = pivotOf(result);
  return {
    ...(drawing && { drawing }),
    ...(pivot && { pivot }),
    ...(calculation && {
      calculation: reportCalculationFigures(result, calculation),
    }),
  };
}

function objectOf(value: unknown, path: string): Record<string, unknown> {
  if (!isObject(value)) throw new SessionViewError(`${path} is not an object`);
  return value;
}

function listAt<T>(
  value: unknown,
  path: string,
  read: (each: Record<string, unknown>) => T,
): T[] {
  if (!Array.isArray(value))
    throw new SessionViewError(`${path} is not a list`);
  return value.map((each) => read(objectOf(each, path)));
}

function wordOf<T extends string>(
  value: unknown,
  known: readonly T[],
  path: string,
): T {
  const found = known.find((each) => each === value);
  if (found === undefined) throw new SessionViewError(`${path} is not known`);
  return found;
}

const textOrNull = (value: unknown, path: string) =>
  value === null ? null : str(value, path);

const placedOf = (
  given: Record<string, unknown>,
  group: ReportGroup | null,
) => {
  const key = textOrNull(given.key, "group.key");
  const label = textOrNull(given.label, "group.label");
  return { key, label: reportGroupLabel(group, key, label) };
};

function subjectOf(
  value: unknown,
  group: ReportGroup | null,
): ReportSeriesSubject {
  const given = objectOf(value, "series.of");
  const kind = wordOf(
    given.kind,
    ["measure", "due", "outcome", "group"],
    "series.of",
  );
  switch (kind) {
    case "outcome":
      return {
        kind,
        outcome: wordOf(given.outcome, PM_COUNTED_OUTCOMES, "series.outcome"),
      };
    case "group":
      return { kind, ...placedOf(given, group) };
    default:
      return { kind };
  }
}

function trendOf(value: unknown): ReportChartSeries["trend"] {
  if (value === null || value === "too_few_points") return value;
  const given = objectOf(value, "series.trend");
  const end = (at: unknown): ReportTrend["from"] => {
    const { place, value: amount } = objectOf(at, "series.trend");
    return {
      place: countOf(place, "trend.place"),
      value: numberOf(amount, "trend.value"),
    };
  };
  return { from: end(given.from), to: end(given.to) };
}

function parseDrawing(
  value: unknown,
  { group }: ReportChart,
  options: ReportChartOptions,
): ReportDrawing {
  const given = objectOf(value, "drawing");
  const state = wordOf(given.state, ["drawn", "incompatible"], "drawing.state");
  if (state === "incompatible")
    return {
      state,
      problems: listAt(given.problems, "drawing.problems", (each) => ({
        option: wordOf(
          each.option,
          ["interval", "stack", "view"],
          "problem.option",
        ),
        reason: wordOf(
          each.reason,
          ["too_many_series", "too_many_parts", "too_many_points"],
          "problem.reason",
        ),
      })),
    };
  const places = listAt(
    given.places,
    "drawing.places",
    (each): ReportChartPlace => {
      const period =
        each.period === null ? null : objectOf(each.period, "place.period");
      return {
        ...placedOf(each, group),
        period: period && {
          from: str(period.from, "period.from"),
          to: str(period.to, "period.to"),
        },
      };
    },
  );
  const splitBy =
    options.view !== "stacked_bar"
      ? group
      : options.stack === "outcome"
        ? null
        : options.stack;
  const series = listAt(
    given.series,
    "drawing.series",
    (each): ReportDrawnSeries => {
      const marks = listAt(each.marks, "series.marks", (mark) => ({
        value: numberOrNull(mark.value, "mark.value"),
        shown: numberOrNull(mark.shown, "mark.shown"),
        records: countOrNull(mark.records, "mark.records"),
        counted: countOrNull(mark.counted, "mark.counted"),
      }));
      if (marks.length !== places.length)
        throw new SessionViewError("series.marks do not match their places");
      return {
        of: subjectOf(each.of, splitBy),
        mark: wordOf(
          each.mark,
          ["line", "area", "bar", "slice", "gauge"],
          "series.mark",
        ),
        unit: wordOf(
          each.unit,
          ["work_orders", "hours", "percent", "cycles", "share"],
          "series.unit",
        ),
        color: wordOf(each.color, reportChartColors, "series.color"),
        marks,
        trend: trendOf(each.trend),
      };
    },
  );
  return { state, places, series };
}

function parsePivot(
  value: unknown,
  settings: PivotSettings<ReportGroup, ReportMeasure>,
): ReportPivot {
  const given = objectOf(value, "pivot");
  const state = wordOf(given.state, ["ready", "too_large"], "pivot.state");
  if (state === "too_large") return { state };
  const headerOf = (
    each: Record<string, unknown>,
    fields: readonly ReportGroup[],
  ): PivotHeader => {
    if (!Array.isArray(each.path) || typeof each.expandable !== "boolean")
      throw new SessionViewError("pivot header is not whole");
    const path = each.path.map((key) => textOrNull(key, "header.path"));
    return {
      path,
      label: reportGroupLabel(
        fields[path.length - 1] ?? null,
        path.at(-1) ?? null,
        textOrNull(each.label, "header.label"),
      ),
      expandable: each.expandable,
    };
  };
  const figuresOf = (cell: unknown): ReportPivotFigure[] => {
    const figures = listAt(cell, "pivot.figures", (each) => ({
      value: numberOrNull(each.value, "figure.value"),
      numerator: numberOf(each.numerator, "figure.numerator"),
      denominator: numberOrNull(each.denominator, "figure.denominator"),
      records: countOf(each.records, "figure.records"),
      counted: countOf(each.counted, "figure.counted"),
    }));
    if (figures.length !== settings.measures.length)
      throw new SessionViewError("pivot figures do not match their measures");
    return figures;
  };
  const columns = listAt(given.columns, "pivot.columns", (each) =>
    headerOf(each, settings.columns),
  );
  const rows = listAt(given.rows, "pivot.rows", (each) => {
    if (!Array.isArray(each.cells) || each.cells.length !== columns.length)
      throw new SessionViewError("pivot cells do not match their columns");
    return {
      ...headerOf(each, settings.rows),
      cells: each.cells.map(figuresOf),
    };
  });
  const omitted =
    given.omitted === null ? null : objectOf(given.omitted, "pivot.omitted");
  return {
    state,
    columns,
    rows,
    omitted: omitted && {
      groups: countOf(omitted.groups, "omitted.groups"),
      figures: figuresOf(omitted.figures),
    },
  };
}

function parseCalculationFigures(
  value: unknown,
  { group }: ReportChart,
): ReportCalculationFigures {
  const given = objectOf(value, "calculation");
  return {
    total: parseFormulaOutcome(given.total),
    groups: listAt(given.groups, "calculation.groups", (each) => ({
      ...placedOf(each, group),
      outcome: parseFormulaOutcome(each.outcome),
    })),
  };
}

/** Reads back exactly the details the chart's own settings call for. */
export function parseReportChartDetails(
  value: unknown,
  chart: ReportChart,
): ReportChartDetails {
  const given = objectOf(value, "details");
  const { options, pivot, calculation } = chart;
  return {
    ...(options && { drawing: parseDrawing(given.drawing, chart, options) }),
    ...(pivot && { pivot: parsePivot(given.pivot, pivot) }),
    ...(calculation && {
      calculation: parseCalculationFigures(given.calculation, chart),
    }),
  };
}
