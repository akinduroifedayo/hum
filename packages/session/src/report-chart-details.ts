import { isObject, SessionViewError, str } from "./parse.ts";
import { PM_COUNTED_OUTCOMES } from "./pm-compliance.ts";
import {
  type ReportBacklogResult,
  type ReportChart,
  type ReportComplianceResult,
  type ReportGroup,
  type ReportMeasure,
  type ReportPivotField,
  type ReportReliabilityResult,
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
  reportShownDowntime,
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
import {
  type DowntimeCell,
  type DowntimeFigure,
  type DowntimeHeatmap,
  type DowntimePareto,
  type ParetoBar,
  pivotDowntime,
  reportDowntimeRecords,
} from "./report-pivot-downtime.ts";

export const MAX_REPORT_PIVOT_CELLS = 10_000;

export interface ReportDrawnSeries extends Omit<ReportChartSeries, "marks"> {
  marks: Omit<ReportChartMark, "rows">[];
}

/** `records` and `counted` say how many; the source's own pivot says which. */
export interface ReportPivotFigure
  extends Pick<
    PivotFigure<ReportMeasure>,
    "value" | "numerator" | "denominator"
  > {
  records: number;
  counted: number;
}

export interface ReportDrawnFigure extends ReportPivotFigure {
  /** `value` in hours, rounded once to the chart's precision. */
  shown: number | null;
}

type NoFigure = Exclude<DowntimeCell["state"], "measured">;
export type ReportHeatmapCell = Pick<DowntimeCell, "day" | "shift"> &
  (
    | { state: "measured"; figure: ReportDrawnFigure }
    | { state: NoFigure; figure: null }
  );

export interface ReportHeatmap
  extends Pick<DowntimeHeatmap, "days" | "shifts"> {
  /** Every day and shift, a day at a time. */
  cells: ReportHeatmapCell[];
  total: ReportDrawnFigure;
}

export interface ReportParetoBar extends Omit<ParetoBar, "figure"> {
  figure: ReportDrawnFigure;
}

export interface ReportPareto extends Pick<DowntimePareto, "overlap"> {
  /** Longest first. */
  bars: ReportParetoBar[];
  total: ReportDrawnFigure;
  omitted: { groups: number; figure: ReportDrawnFigure } | null;
}

/**
 * The chart's saved options drawn from every row. References are in its
 * options, gaps in its figures, and `reportChartTarget` gives its target.
 */
export type ReportDrawing =
  | { state: "drawn"; places: ReportChartPlace[]; series: ReportDrawnSeries[] }
  | ({ state: "heatmap" } & ReportHeatmap)
  | ({ state: "pareto" } & ReportPareto)
  | { state: "incompatible"; problems: ReportChartProblem[] };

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

type Readable =
  | ReportBacklogResult
  | ReportComplianceResult
  | ReportReliabilityResult;

const countedFigure = ({
  value,
  numerator,
  denominator,
  records,
  counted,
}: PivotFigure<ReportMeasure>): ReportPivotFigure => ({
  value,
  numerator,
  denominator,
  records: records.length,
  counted: counted.length,
});

function heatmapOf(
  { days, shifts, cells, total }: DowntimeHeatmap,
  drawn: (figure: DowntimeFigure) => ReportDrawnFigure,
): ReportHeatmap {
  return {
    days,
    shifts,
    cells: cells.map((cell) =>
      cell.state === "measured"
        ? { ...cell, figure: drawn(cell.figure) }
        : cell,
    ),
    total: drawn(total),
  };
}

function paretoOf(
  { bars, total, overlap, omitted }: DowntimePareto,
  drawn: (figure: DowntimeFigure) => ReportDrawnFigure,
): ReportPareto {
  return {
    bars: bars.map((bar) => ({ ...bar, figure: drawn(bar.figure) })),
    total: drawn(total),
    overlap,
    omitted: omitted && {
      groups: omitted.groups,
      figure: drawn(omitted.figure),
    },
  };
}

function drawingOf(
  result: Readable,
  options: ReportChartOptions,
): ReportDrawing | null {
  const drawing = projectReportChartOptions(result, options, {});
  const drawn = (figure: DowntimeFigure): ReportDrawnFigure => ({
    ...countedFigure(figure),
    shown: reportShownDowntime(figure, options),
  });
  switch (drawing.state) {
    case "heatmap":
      return { state: "heatmap", ...heatmapOf(drawing.heatmap, drawn) };
    case "pareto":
      return { state: "pareto", ...paretoOf(drawing.pareto, drawn) };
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
): ReportPivotFigure[] => figures.map(countedFigure);

function tableOf(result: Readable): PivotTable<ReportMeasure> | null {
  if (result.source === "asset_stops") {
    const { pivot } = result.chart;
    return pivot
      ? pivotDowntime(
          reportDowntimeRecords(result),
          pivot,
          MAX_REPORT_PIVOT_CELLS,
        )
      : null;
  }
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
  if (result.source === "maintenance_cost" || result.source === "part_usage")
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
  group: ReportPivotField | null,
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

const parseFigure = (given: Record<string, unknown>): ReportPivotFigure => ({
  value: numberOrNull(given.value, "figure.value"),
  numerator: numberOf(given.numerator, "figure.numerator"),
  denominator: numberOrNull(given.denominator, "figure.denominator"),
  records: countOf(given.records, "figure.records"),
  counted: countOf(given.counted, "figure.counted"),
});

function parseDrawnFigure(value: unknown): ReportDrawnFigure {
  const given = objectOf(value, "figure");
  return {
    ...parseFigure(given),
    shown: numberOrNull(given.shown, "figure.shown"),
  };
}

function parseHeatmapCell(given: Record<string, unknown>): ReportHeatmapCell {
  const state = wordOf(
    given.state,
    ["measured", "no_run_in_period", "not_reached", "not_recorded"],
    "cell.state",
  );
  const place = {
    day: str(given.day, "cell.day"),
    shift: textOrNull(given.shift, "cell.shift"),
  };
  if (state === "measured")
    return { ...place, state, figure: parseDrawnFigure(given.figure) };
  if (given.figure !== null)
    throw new SessionViewError("cell has a figure it can't have");
  return { ...place, state, figure: null };
}

function parseHeatmap(given: Record<string, unknown>): ReportHeatmap {
  if (!Array.isArray(given.days))
    throw new SessionViewError("heatmap.days is not a list");
  const days = given.days.map((day) => str(day, "heatmap.days"));
  const shifts = listAt(given.shifts, "heatmap.shifts", (each) =>
    placedOf(each, "shift"),
  );
  const cells = listAt(given.cells, "heatmap.cells", parseHeatmapCell);
  const places = days.flatMap((day) => shifts.map(({ key }) => ({ day, key })));
  if (
    cells.length !== places.length ||
    places.some(
      ({ day, key }, n) => cells[n]?.day !== day || cells[n]?.shift !== key,
    )
  )
    throw new SessionViewError("heatmap cells do not match their places");
  return { days, shifts, cells, total: parseDrawnFigure(given.total) };
}

function parsePareto(given: Record<string, unknown>): ReportPareto {
  const omitted =
    given.omitted === null ? null : objectOf(given.omitted, "pareto.omitted");
  return {
    bars: listAt(given.bars, "pareto.bars", (each): ReportParetoBar => {
      const cumulative = objectOf(each.cumulative, "bar.cumulative");
      return {
        ...placedOf(each, "cause"),
        figure: parseDrawnFigure(each.figure),
        share: numberOf(each.share, "bar.share"),
        cumulative: {
          value: numberOf(cumulative.value, "cumulative.value"),
          numerator: numberOf(cumulative.numerator, "cumulative.numerator"),
          denominator: numberOf(
            cumulative.denominator,
            "cumulative.denominator",
          ),
        },
      };
    }),
    total: parseDrawnFigure(given.total),
    overlap: countOf(given.overlap, "pareto.overlap"),
    omitted: omitted && {
      groups: countOf(omitted.groups, "omitted.groups"),
      figure: parseDrawnFigure(omitted.figure),
    },
  };
}

function parseDrawing(
  value: unknown,
  { group }: ReportChart,
  options: ReportChartOptions,
): ReportDrawing {
  const given = objectOf(value, "drawing");
  const drawn =
    options.view === "heatmap" || options.view === "pareto"
      ? options.view
      : "drawn";
  const state = wordOf(given.state, [drawn, "incompatible"], "drawing.state");
  if (state === "heatmap") return { state, ...parseHeatmap(given) };
  if (state === "pareto") return { state, ...parsePareto(given) };
  if (state === "incompatible")
    return {
      state,
      problems: listAt(given.problems, "drawing.problems", (each) => ({
        option: wordOf(
          each.option,
          ["interval", "limit", "stack", "view"],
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
  settings: PivotSettings<ReportPivotField, ReportMeasure>,
): ReportPivot {
  const given = objectOf(value, "pivot");
  const state = wordOf(given.state, ["ready", "too_large"], "pivot.state");
  if (state === "too_large") return { state };
  const headerOf = (
    each: Record<string, unknown>,
    fields: readonly ReportPivotField[],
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
    const figures = listAt(cell, "pivot.figures", parseFigure);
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
