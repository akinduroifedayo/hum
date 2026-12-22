import { t } from "@hum/i18n/server";
import type { ReportPdfBlock } from "@hum/labels/report-pdf";
import {
  type CalculationComparison,
  type CalculationPeriod,
  calculationChangeText,
  calculationPeriodText,
  calculationStateText,
  explainFormula,
  type FormulaOutcome,
  formulaExpressionText,
  formulaOutcomeText,
  formulaUnitText,
  type PivotHeader,
  pivotDowntime,
  pivotPathId,
  previousReportResult,
  REPORT_MEASURES,
  REPORT_PAGE_ROWS,
  type ReportCalculation,
  type ReportCalculationFigures,
  type ReportChart,
  type ReportChartOptions,
  type ReportDrawing,
  type ReportDrawnFigure,
  type ReportDrawnSeries,
  type ReportHeatmap,
  type ReportHeatmapCell,
  type ReportMeasure,
  type ReportPareto,
  type ReportPivot,
  type ReportPivotField,
  type ReportPivotFigure,
  type ReportResult,
  type ReportTrend,
  reportChartDetails,
  reportChartProblemText,
  reportDowntimeRecords,
  reportFormulaInputs,
  reportReferenceText,
} from "@hum/session";
import {
  type ReportShiftNames,
  reportAmountText,
  reportGroupText,
  reportShiftText,
  reportUnitText,
  reportExportWords as words,
} from "./report-export-words.ts";

/** A formula's checked decimal text, kept whole where a JS number would round it. */
export interface ReportDecimal {
  readonly decimal: string;
}

/** Only text can hide a spreadsheet formula, so a number stays one: `-4` too. */
export type ReportCell = string | number | ReportDecimal;

export const reportNumberCell = (value: number | null): ReportCell =>
  value ?? "";

/** One figure of a chart's pivot, calculation or drawn view, as a CSV row. */
export interface ReportDetailFigure {
  measure: string;
  group: string;
  value: ReportCell;
  unit: string;
  records: ReportCell;
  counted: ReportCell;
  /** Why there is no value, or how it was reached. */
  exclusions: string;
  calculation: string;
}

interface Details {
  blocks: ReportPdfBlock[];
  figures: ReportDetailFigure[];
}

const WIDEST_TABLE = 7;
const FITTED_DECIMALS = 1;
const NOTHING: Details = { blocks: [], figures: [] };

const line = (text: string): ReportPdfBlock => ({ kind: "text", text });
const heading = (text: string): ReportPdfBlock => ({ kind: "heading", text });
const totalText = () => t("server.report-export.total");
const daysText = ({ from, to }: { from: string; to: string }) =>
  from === to ? from : t("server.report-export.dates", { from, to });

function tableOf(columns: string[], rows: string[][]): ReportPdfBlock[] {
  const shown = rows.slice(0, REPORT_PAGE_ROWS);
  return [
    ...(rows.length > shown.length
      ? [
          line(
            t("server.report-export.moreFigures", {
              shown: shown.length,
              total: rows.length,
            }),
          ),
        ]
      : []),
    { kind: "table", columns, rows: shown },
  ];
}

const figureRow = (
  measure: string,
  group: string,
  over: Partial<ReportDetailFigure>,
): ReportDetailFigure => ({
  measure,
  group,
  value: "",
  unit: "",
  records: "",
  counted: "",
  exclusions: "",
  calculation: "",
  ...over,
});

type Inputs = NonNullable<ReturnType<typeof reportFormulaInputs>>;

/** A class or format says in words what its colour shows on screen. */
const outcomeText = (outcome: FormulaOutcome) =>
  [
    formulaOutcomeText(outcome),
    ...(outcome.state === "known"
      ? [outcome.class?.name, outcome.format?.label]
      : []),
  ]
    .filter(Boolean)
    .join(" · ");

function outcomeRow(
  name: string,
  group: string,
  outcome: FormulaOutcome,
  inputs: Inputs,
): ReportDetailFigure {
  const why = explainFormula(outcome, inputs).join(" ");
  return figureRow(
    name,
    group,
    outcome.state === "known"
      ? {
          value: { decimal: outcome.value },
          unit: formulaUnitText(outcome.unit),
          calculation: why,
        }
      : { exclusions: `${formulaOutcomeText(outcome)}. ${why}` },
  );
}

function periodRow(
  name: string,
  { dates, figure }: CalculationPeriod,
  inputs: Inputs,
): ReportDetailFigure {
  const said = calculationPeriodText({ dates, figure }, inputs);
  const why = said.why.join(" ");
  return figureRow(
    name,
    said.dates,
    figure.state === "known"
      ? {
          value: { decimal: figure.value },
          unit: formulaUnitText(figure.unit),
          calculation: why,
        }
      : { exclusions: `${said.figure}. ${why}` },
  );
}

function comparisonDetails(
  name: string,
  comparison: CalculationComparison,
  inputs: Inputs,
  previousApart: boolean,
): Details {
  if (comparison.state !== "dated") {
    const said = calculationStateText(comparison);
    return {
      blocks: [line(said)],
      figures: [
        figureRow(name, t("server.report-export.change"), { exclusions: said }),
      ],
    };
  }
  const { current, previous, change } = comparison;
  const periods = previous ? [current, previous] : [current];
  return {
    blocks: [
      ...tableOf(
        [t("server.report-export.column.dates"), name],
        periods.map((period) => {
          const { dates, figure } = calculationPeriodText(period, inputs);
          return [dates, figure];
        }),
      ),
      ...(previous
        ? [
            line(
              t("server.report-export.changeIs", {
                change: calculationChangeText(change),
              }),
            ),
          ]
        : []),
    ],
    figures: [
      ...(previousApart ? [current] : periods).map((period) =>
        periodRow(name, period, inputs),
      ),
      ...(previous
        ? [
            figureRow(
              name,
              t("server.report-export.change"),
              change
                ? {
                    value: { decimal: change.value },
                    unit: formulaUnitText(change.unit),
                  }
                : { exclusions: calculationChangeText(change) },
            ),
          ]
        : []),
    ],
  };
}

function calculationDetails(
  { name, description, formula }: ReportCalculation,
  { total, groups }: ReportCalculationFigures,
  { group, measure }: ReportChart,
  comparison: CalculationComparison | undefined,
  previousApart: boolean,
): Details {
  const inputs = reportFormulaInputs(measure);
  if (!inputs) return NOTHING;
  const compared = comparison
    ? comparisonDetails(name, comparison, inputs, previousApart)
    : NOTHING;
  return {
    blocks: [
      heading(name),
      ...(description === null ? [] : [line(description)]),
      { kind: "figure", text: outcomeText(total) },
      line(
        t("server.report-export.formula", {
          formula: formulaExpressionText(formula.expression, inputs),
        }),
      ),
      ...explainFormula(total, inputs).map(line),
      ...(groups.length > 0
        ? tableOf(
            [t("server.report-export.column.group"), name],
            groups.map((each) => [
              reportGroupText(group, each),
              outcomeText(each.outcome),
            ]),
          )
        : []),
      ...compared.blocks,
    ],
    figures: [
      outcomeRow(name, totalText(), total, inputs),
      ...groups.map((each) =>
        outcomeRow(name, reportGroupText(group, each), each.outcome, inputs),
      ),
      ...compared.figures,
    ],
  };
}

/** Names each header by its whole path: `Line 3 › Filler`. */
function headerTexts(
  headers: readonly PivotHeader[],
  fields: readonly ReportPivotField[],
  shiftNames: ReportShiftNames,
): string[] {
  const own = new Map(
    headers.map(({ path, label }) => {
      const field = fields[path.length - 1] ?? null;
      return [
        pivotPathId(path),
        field === "shift"
          ? reportShiftText(shiftNames, path.at(-1) ?? null)
          : reportGroupText(field, { label }),
      ];
    }),
  );
  return headers.map(({ path }) =>
    path.length === 0
      ? totalText()
      : path
          .map((_, depth) => own.get(pivotPathId(path.slice(0, depth + 1))))
          .join(" › "),
  );
}

function overlapHours(ms: number): string | null {
  const hours = Math.round(ms / 36_000) / 100;
  return hours > 0 ? String(hours) : null;
}

const pivotOverlapText: Partial<
  Record<ReportPivotField, (hours: string) => string>
> = {
  cause: (hours) => t("server.report-export.pivotCausesOverlap", { hours }),
  shift: (hours) => t("server.report-export.pivotShiftsOverlap", { hours }),
  day: (hours) => t("server.report-export.pivotDaysOverlap", { hours }),
};

function overlapTexts(
  fields: readonly ReportPivotField[],
  groups: readonly { path: PivotHeader["path"]; ms: number }[],
  outerMs: number | null = null,
): string[] {
  const msAt = (depth: number) =>
    groups.reduce(
      (sum, { path, ms }) => sum + (path.length === depth ? ms : 0),
      0,
    );
  return fields.flatMap((field, depth) => {
    const inside = (depth === 0 ? outerMs : null) ?? msAt(depth + 1);
    const hours = overlapHours(inside - msAt(depth));
    const text = hours && pivotOverlapText[field]?.(hours);
    return text ? [text] : [];
  });
}

function limitedOuterMs(result: ReportResult): number | null {
  if (result.source !== "asset_stops") return null;
  const { pivot } = result.chart;
  const outer = pivot?.rows[0];
  if (!pivot?.limit || !outer) return null;
  const { rows } = pivotDowntime(reportDowntimeRecords(result), {
    rows: [outer],
    columns: [],
    measures: ["downtime"],
    sort: null,
    limit: null,
  });
  return rows
    .slice(1)
    .reduce((sum, { cells }) => sum + (cells[0]?.[0]?.numerator ?? 0), 0);
}

function pivotOverlaps(
  { rows, columns }: Extract<ReportPivot, { state: "ready" }>,
  settings: NonNullable<ReportChart["pivot"]>,
  result: ReportResult,
): string[] {
  const msOf = (figures: readonly ReportPivotFigure[] | undefined) =>
    figures?.[0]?.numerator ?? 0;
  return [
    ...overlapTexts(
      settings.rows,
      rows.map(({ path, cells }) => ({ path, ms: msOf(cells[0]) })),
      limitedOuterMs(result),
    ),
    ...overlapTexts(
      settings.columns,
      columns.map(({ path }, n) => ({ path, ms: msOf(rows[0]?.cells[n]) })),
    ),
  ];
}

function pivotDetails(
  pivot: ReportPivot,
  settings: NonNullable<ReportChart["pivot"]>,
  result: ReportResult,
  shiftNames: ReportShiftNames,
): Details {
  const title = t("server.report-export.pivot");
  if (pivot.state === "too_large") {
    const said = t("server.report-export.pivotTooLarge");
    return {
      blocks: [heading(title), line(said)],
      figures: [figureRow(title, "", { exclusions: said })],
    };
  }
  const measures: readonly ReportMeasure[] = settings.measures;
  const rowTexts = headerTexts(pivot.rows, settings.rows, shiftNames);
  const columnTexts = headerTexts(pivot.columns, settings.columns, shiftNames);
  const overlaps = pivotOverlaps(pivot, settings, result);
  const { omitted } = pivot;
  const omittedText =
    omitted &&
    t("server.report-export.pivotOmitted", { count: omitted.groups });
  const amount = (measure: ReportMeasure, figure: ReportPivotFigure) =>
    reportAmountText(REPORT_MEASURES[measure].unit, figure);

  const lines = [
    ...pivot.rows.map(({ cells }, n) => ({ row: rowTexts[n] ?? "", cells })),
    ...(omitted && omittedText
      ? [{ row: omittedText, cells: [omitted.figures] }]
      : []),
  ];
  const cells = lines.flatMap(({ row, cells: across }) =>
    across.flatMap((figures, n) =>
      figures.flatMap((figure, m) => {
        const measure = measures[m];
        return measure
          ? [{ row, column: columnTexts[n] ?? "", measure, figure }]
          : [];
      }),
    ),
  );
  const columnOf = (column: string, measure: ReportMeasure) =>
    measures.length === 1
      ? column
      : [column, words.measures[measure]].join(" · ");
  const wide = columnTexts.flatMap((column) =>
    measures.map((measure) => columnOf(column, measure)),
  );
  const group = t("server.report-export.column.group");
  return {
    blocks: [
      heading(title),
      line(measures.map((measure) => words.measures[measure]).join(", ")),
      ...overlaps.map(line),
      ...(wide.length < WIDEST_TABLE
        ? tableOf(
            [group, ...wide],
            lines.map(({ row, cells: across }) => {
              const shown = across.flatMap((figures) =>
                figures.flatMap((figure, m) => {
                  const measure = measures[m];
                  return measure ? [amount(measure, figure)] : [];
                }),
              );
              return [row, ...wide.map((_, n) => shown[n] ?? "")];
            }),
          )
        : tableOf(
            [
              group,
              t("server.report-export.column.across"),
              t("server.report-export.column.value"),
            ],
            cells.map(({ row, column, measure, figure }) => [
              row,
              columnOf(column, measure),
              amount(measure, figure),
            ]),
          )),
    ],
    figures: cells.map(({ row, column, measure, figure }, n) =>
      figureRow(
        [title, words.measures[measure]].join(" · "),
        settings.columns.length === 0 ? row : [row, column].join(" × "),
        {
          value: reportNumberCell(figure.value),
          unit: reportUnitText(REPORT_MEASURES[measure].unit),
          records: figure.records,
          counted: figure.counted,
          calculation: n === 0 ? overlaps.join("; ") : "",
        },
      ),
    ),
  };
}

function seriesText(
  { of }: ReportDrawnSeries,
  { group, measure }: ReportChart,
  options: ReportChartOptions,
): string {
  switch (of.kind) {
    case "measure":
      return words.measures[measure];
    case "due":
      return t("server.report-export.dueCycles");
    case "outcome":
      return words.outcomes[of.outcome];
    case "group":
      return reportGroupText(
        options.view === "stacked_bar" && options.stack !== "outcome"
          ? options.stack
          : group,
        of,
      );
  }
}

const shownText = (unit: ReportDrawnSeries["unit"], value: number | null) =>
  unit === "hours" && value !== null
    ? t("server.report-export.hours", { hours: String(value) })
    : reportAmountText(unit, { value });

const drawnCells = ({
  shown,
  records,
  counted,
}: ReportDrawnFigure): Partial<ReportDetailFigure> => ({
  value: reportNumberCell(shown),
  unit: reportUnitText("hours"),
  records,
  counted,
  exclusions: shown === null ? t("server.report-export.noData") : "",
});

const labelled = (label: string, { shown }: ReportDrawnFigure) =>
  line([label, shownText("hours", shown)].join(" · "));

const cellText = (cell: ReportHeatmapCell) =>
  cell.state === "measured"
    ? shownText("hours", cell.figure.shown)
    : words.emptyCells[cell.state];

function heatmapDetails(
  { days, shifts, cells, total }: ReportHeatmap,
  shiftNames: ReportShiftNames,
): Details {
  const title = t("server.report-export.drawn");
  const measure = [title, words.measures.downtime].join(" · ");
  const shiftTexts = new Map(
    shifts.map(({ key }) => [key, reportShiftText(shiftNames, key)]),
  );
  const shiftOf = ({ shift }: ReportHeatmapCell) => shiftTexts.get(shift) ?? "";
  const hours = overlapHours(
    cells.reduce((sum, { figure }) => sum + (figure?.numerator ?? 0), 0) -
      total.numerator,
  );
  const overlap = hours && t("server.report-export.shiftsOverlap", { hours });
  const date = t("server.report-export.column.date");
  const table =
    shifts.length < WIDEST_TABLE
      ? tableOf(
          [date, ...shiftTexts.values()],
          days.map((day) => [
            day,
            ...cells.filter((cell) => cell.day === day).map(cellText),
          ]),
        )
      : tableOf(
          [
            date,
            t("server.report-export.column.shift"),
            t("server.report-export.column.value"),
          ],
          cells.map((cell) => [cell.day, shiftOf(cell), cellText(cell)]),
        );
  return {
    blocks: [
      heading(title),
      labelled(totalText(), total),
      ...(overlap ? [line(overlap)] : []),
      ...(cells.length > 0 ? table : []),
    ],
    figures: [
      figureRow(measure, totalText(), {
        ...drawnCells(total),
        calculation: overlap ?? "",
      }),
      ...cells.map((cell) =>
        figureRow(
          measure,
          [cell.day, shiftOf(cell)].join(" × "),
          cell.state === "measured"
            ? drawnCells(cell.figure)
            : { exclusions: words.emptyCells[cell.state] },
        ),
      ),
    ],
  };
}

function paretoDetails({
  bars,
  total,
  overlap: shared,
  omitted,
}: ReportPareto): Details {
  const title = t("server.report-export.drawn");
  const downtime = words.measures.downtime;
  const measure = [title, downtime].join(" · ");
  const share = t("server.report-export.shareOfDowntime");
  const cumulative = t("server.report-export.cumulativeShare");
  const hours = overlapHours(shared);
  const overlap = hours && t("server.report-export.causesOverlap", { hours });
  const left = omitted && {
    text: t("server.report-export.pivotOmitted", { count: omitted.groups }),
    figure: omitted.figure,
  };
  const named = bars.map((bar) => ({
    ...bar,
    cause: reportGroupText("cause", bar),
  }));
  const shareRow = (name: string, cause: string, value: number) =>
    figureRow([title, name].join(" · "), cause, {
      value,
      unit: reportUnitText("share"),
    });
  return {
    blocks: [
      heading(title),
      labelled(totalText(), total),
      ...(left ? [labelled(left.text, left.figure)] : []),
      ...(overlap ? [line(overlap)] : []),
      ...(named.length > 0
        ? tableOf(
            [
              t("server.report-export.column.cause"),
              downtime,
              share,
              cumulative,
            ],
            named.map((bar) => [
              bar.cause,
              shownText("hours", bar.figure.shown),
              shownText("share", bar.share),
              shownText("share", bar.cumulative.value),
            ]),
          )
        : []),
    ],
    figures: [
      figureRow(measure, totalText(), {
        ...drawnCells(total),
        calculation: overlap ?? "",
      }),
      ...named.flatMap((bar) => [
        figureRow(measure, bar.cause, drawnCells(bar.figure)),
        shareRow(share, bar.cause, bar.share),
        shareRow(cumulative, bar.cause, bar.cumulative.value),
      ]),
      ...(left ? [figureRow(measure, left.text, drawnCells(left.figure))] : []),
    ],
  };
}

/** The figures a drawn view shows, as a table: a PDF has no drawing of it. */
function drawingDetails(
  drawing: ReportDrawing,
  chart: ReportChart,
  options: ReportChartOptions,
  shiftNames: ReportShiftNames,
): Details {
  switch (drawing.state) {
    case "heatmap":
      return heatmapDetails(drawing, shiftNames);
    case "pareto":
      return paretoDetails(drawing);
    case "drawn":
      return seriesDetails(drawing, chart, options);
    case "incompatible": {
      const title = t("server.report-export.drawn");
      const said = drawing.problems.map(reportChartProblemText);
      return {
        blocks: [heading(title), ...said.map(line)],
        figures: [figureRow(title, "", { exclusions: said.join(" ") })],
      };
    }
  }
}

function trendDetails(
  { trend, unit }: ReportDrawnSeries,
  name: string,
  placeTexts: readonly string[],
  { precision }: ReportChartOptions,
): Details {
  if (trend === null) return NOTHING;
  const title = [t("server.report-export.trendline"), name].join(" · ");
  const measure = [t("server.report-export.drawn"), title].join(" · ");
  const said = (text: string) => line([title, text].join(" · "));
  if (trend === "too_few_points") {
    const why = t("server.report-export.trendlineTooFew");
    return {
      blocks: [said(why)],
      figures: [figureRow(measure, "", { exclusions: why })],
    };
  }
  const endOf = ({ place, value }: ReportTrend["from"]) => ({
    dates: placeTexts[place] ?? "",
    value: Number(value.toFixed(precision ?? FITTED_DECIMALS)) || 0,
  });
  const first = endOf(trend.from);
  const last = endOf(trend.to);
  const meaning = t("server.report-export.trendlineMeaning");
  return {
    blocks: [
      said(
        t("server.report-export.trendlineEnds", {
          first: shownText(unit, first.value),
          firstDates: first.dates,
          last: shownText(unit, last.value),
          lastDates: last.dates,
        }),
      ),
      line(meaning),
    ],
    figures: [first, last].map(({ dates, value }) =>
      figureRow(measure, dates, {
        value,
        unit: reportUnitText(unit),
        calculation: meaning,
      }),
    ),
  };
}

function seriesDetails(
  { places, series }: Extract<ReportDrawing, { state: "drawn" }>,
  chart: ReportChart,
  options: ReportChartOptions,
): Details {
  const title = t("server.report-export.drawn");
  const placeTexts = places.map((place) =>
    place.period
      ? daysText(place.period)
      : options.view === "stacked_bar"
        ? reportGroupText(chart.group, place)
        : totalText(),
  );
  const named = series.map((each) => ({
    ...each,
    name: seriesText(each, chart, options),
  }));
  const unit = series.at(-1)?.unit ?? REPORT_MEASURES[chart.measure].unit;
  const references = "references" in options ? options.references : [];
  const trends = named.map((each) =>
    trendDetails(each, each.name, placeTexts, options),
  );
  return {
    blocks: [
      heading(title),
      ...(series.length > 0
        ? tableOf(
            [
              t("server.report-export.column.group"),
              ...named.map(({ name }) => name),
            ],
            placeTexts.map((place, n) => [
              place,
              ...named.map((each) =>
                shownText(each.unit, each.marks[n]?.shown ?? null),
              ),
            ]),
          )
        : [line(t("server.report-export.noRecords"))]),
      ...trends.flatMap(({ blocks }) => blocks),
      ...references.map((reference) =>
        line(
          [
            reportReferenceText(reference),
            shownText(unit, reference.value),
          ].join(" · "),
        ),
      ),
    ],
    figures: [
      ...named.flatMap(({ name, unit: own, marks }) =>
        marks.map((mark, n) =>
          figureRow([title, name].join(" · "), placeTexts[n] ?? "", {
            value: reportNumberCell(mark.shown),
            unit: reportUnitText(own),
            records: reportNumberCell(mark.records),
            counted: reportNumberCell(mark.counted),
          }),
        ),
      ),
      ...trends.flatMap(({ figures }) => figures),
      ...references.map((reference) =>
        figureRow([title, reportReferenceText(reference)].join(" · "), "", {
          value: reference.value,
          unit: reportUnitText(unit),
        }),
      ),
    ],
  };
}

/**
 * What the chart's own options, pivot and calculation add to its figures. A
 * result that keeps its earlier period leaves that period's rows to it.
 */
export function reportExportDetails(
  result: ReportResult,
  shiftNames: ReportShiftNames,
): Details {
  const { chart } = result;
  const { options, pivot, calculation } = chart;
  if (!options && !pivot && !calculation) return NOTHING;
  const details = reportChartDetails(result);
  const parts = [
    options && details.drawing
      ? drawingDetails(details.drawing, chart, options, shiftNames)
      : NOTHING,
    pivot && details.pivot
      ? pivotDetails(details.pivot, pivot, result, shiftNames)
      : NOTHING,
    calculation && details.calculation
      ? calculationDetails(
          calculation,
          details.calculation,
          chart,
          result.source === "pm_compliance" ? result.comparison : undefined,
          previousReportResult(result) !== null,
        )
      : NOTHING,
  ];
  return {
    blocks: parts.flatMap(({ blocks }) => blocks),
    figures: parts.flatMap(({ figures }) => figures),
  };
}
