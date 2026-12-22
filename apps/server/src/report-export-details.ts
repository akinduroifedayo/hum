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
  pivotPathId,
  REPORT_MEASURES,
  REPORT_PAGE_ROWS,
  type ReportCalculation,
  type ReportCalculationFigures,
  type ReportChart,
  type ReportChartOptions,
  type ReportDrawing,
  type ReportDrawnSeries,
  type ReportGroup,
  type ReportMeasure,
  type ReportPivot,
  type ReportPivotFigure,
  type ReportResult,
  reportChartDetails,
  reportChartProblemText,
  reportFormulaInputs,
  reportReferenceText,
} from "@hum/session";
import {
  reportAmountText,
  reportGroupText,
  reportUnitText,
  reportExportWords as words,
} from "./report-export-words.ts";

/** Only text can hide a spreadsheet formula, so a number stays one: `-4` too. */
export type ReportCell = string | number;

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
          value: Number(outcome.value),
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
          value: Number(figure.value),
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
      ...periods.map((period) => periodRow(name, period, inputs)),
      ...(previous
        ? [
            figureRow(
              name,
              t("server.report-export.change"),
              change
                ? {
                    value: Number(change.value),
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
): Details {
  const inputs = reportFormulaInputs(measure);
  if (!inputs) return NOTHING;
  const compared = comparison
    ? comparisonDetails(name, comparison, inputs)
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
  fields: readonly ReportGroup[],
): string[] {
  const own = new Map(
    headers.map(({ path, label }) => [
      pivotPathId(path),
      reportGroupText(fields[path.length - 1] ?? null, { label }),
    ]),
  );
  return headers.map(({ path }) =>
    path.length === 0
      ? totalText()
      : path
          .map((_, depth) => own.get(pivotPathId(path.slice(0, depth + 1))))
          .join(" › "),
  );
}

function pivotDetails(
  pivot: ReportPivot,
  settings: NonNullable<ReportChart["pivot"]>,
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
  const rowTexts = headerTexts(pivot.rows, settings.rows);
  const columnTexts = headerTexts(pivot.columns, settings.columns);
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
    figures: cells.map(({ row, column, measure, figure }) =>
      figureRow(
        [title, words.measures[measure]].join(" · "),
        settings.columns.length === 0 ? row : [row, column].join(" × "),
        {
          value: reportNumberCell(figure.value),
          unit: reportUnitText(REPORT_MEASURES[measure].unit),
          records: figure.records,
          counted: figure.counted,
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

/** The figures a drawn view shows, as a table: a PDF has no drawing of it. */
function drawingDetails(
  drawing: ReportDrawing,
  chart: ReportChart,
  options: ReportChartOptions,
): Details {
  const title = t("server.report-export.drawn");
  if (drawing.state === "incompatible") {
    const said = drawing.problems.map(reportChartProblemText);
    return {
      blocks: [heading(title), ...said.map(line)],
      figures: [figureRow(title, "", { exclusions: said.join(" ") })],
    };
  }
  const { places, series } = drawing;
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
  const shownText = (unit: ReportDrawnSeries["unit"], value: number | null) =>
    unit === "hours" && value !== null
      ? t("server.report-export.hours", { hours: String(value) })
      : reportAmountText(unit, { value });
  const unit = series.at(-1)?.unit ?? REPORT_MEASURES[chart.measure].unit;
  const references = "references" in options ? options.references : [];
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
      ...references.map((reference) =>
        figureRow([title, reportReferenceText(reference)].join(" · "), "", {
          value: reference.value,
          unit: reportUnitText(unit),
        }),
      ),
    ],
  };
}

/** What the chart's own options, pivot and calculation add to its figures. */
export function reportExportDetails(result: ReportResult): Details {
  const { chart } = result;
  const { options, pivot, calculation } = chart;
  if (!options && !pivot && !calculation) return NOTHING;
  const details = reportChartDetails(result);
  const parts = [
    options && details.drawing
      ? drawingDetails(details.drawing, chart, options)
      : NOTHING,
    pivot && details.pivot ? pivotDetails(details.pivot, pivot) : NOTHING,
    calculation && details.calculation
      ? calculationDetails(
          calculation,
          details.calculation,
          chart,
          result.source === "pm_compliance" ? result.comparison : undefined,
        )
      : NOTHING,
  ];
  return {
    blocks: parts.flatMap(({ blocks }) => blocks),
    figures: parts.flatMap(({ figures }) => figures),
  };
}
