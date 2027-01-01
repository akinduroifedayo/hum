import { t } from "@hum/i18n/mobile";
import {
  backlogAssetText,
  backlogLocationText,
  backlogPriorityText,
  type ChartFilterField,
  type ConnectedReportChart,
  chartExplanationFacts,
  dayLabel,
  dayWithYear,
  type ExplainedChoice,
  explainFormula,
  explainReportChart,
  type FormulaBaseUnit,
  type FormulaTone,
  filterReportChart,
  formulaAmountText,
  formulaOutcomeText,
  labourEstimateText,
  maintenanceCostPostingId,
  type WordsBy as Program,
  parseReportChart,
  pivotPathId,
  pmComplianceCycleId,
  previousReportResult,
  projectReportChart,
  REPORT_MEASURES,
  type ReportChart,
  type ReportChartColor,
  type ReportChartPlace,
  type ReportChartUnit,
  type ReportDefinition,
  type ReportEvidencePage,
  type ReportFigure,
  type ReportFilterField,
  type ReportHeatmap,
  type ReportMeasure,
  type ReportPivot,
  ReportProblem,
  type ReportResult,
  reliabilityEventId,
  reportChartDetails,
  reportChartPeriod,
  reportChartProblemText,
  reportEvidence,
  reportFormulaInputs,
  reportGroupLabel,
  reportMeasureLabel,
  reportReferenceText,
  sitePhotoTime,
  siteToday,
  stopRecordTime,
  workOrderStatusLabels,
} from "@hum/session";
import { noFigureText, type OtherCurrency } from "@hum/session/report-cost";
import { outcomeText } from "../pm-compliance/copy.ts";
import { codeOf } from "../work-orders/model.ts";

type ReportColumn = (typeof REPORT_MEASURES)[ReportMeasure]["columns"][number];

export type SharedDates = NonNullable<ReportDefinition["dates"]>;

const PREVIEW_ROWS = 10;
const MOST_DAYS = 3660;
const DAY_MS = 86_400_000;

export const chartName = ({
  title,
  measure,
}: Pick<ReportChart, "title" | "measure">): string =>
  title ?? reportMeasureLabel(measure);

export const fieldText = (
  field: ReportFilterField | ChartFilterField,
): string => t(`mobile.customReport.field.${field}`);
const columnText = (column: ReportColumn): string =>
  t(`mobile.customReport.column.${column}`);
export const factText = (name: string, value: string): string =>
  t("mobile.customReport.fact", { name, value });
export const groupText = (label: string | null): string =>
  label ?? t("mobile.customReport.noGroup");

const formulaUnits: Record<
  Exclude<ReportChartUnit, "money" | "stock_units">,
  FormulaBaseUnit
> = {
  work_orders: { kind: "work_orders" },
  cycles: { kind: "records" },
  hours: { kind: "hours" },
  percent: { kind: "percent" },
  share: { kind: "percent" },
};

/** An amount with its unit. Null is unknown, never zero. */
export function amountText(
  value: number | null,
  unit: ReportChartUnit,
  {
    currency,
    stock,
    others,
  }: {
    currency: string | null;
    stock?: string | null;
    /** What a cost figure leaves out, so a null one says it has none of its own. */
    others?: readonly OtherCurrency[] | undefined;
  },
): string {
  if (value === null && currency !== null && others)
    return noFigureText(currency);
  if (value === null)
    return formulaAmountText({ state: "missing", unit: { kind: "number" } });
  if (unit === "stock_units" || (unit === "money" && currency === null)) {
    const amount = value.toLocaleString(undefined, {
      maximumFractionDigits: 3,
    });
    return stock
      ? t("mobile.customReport.amount.stock", { amount, unit: stock })
      : amount;
  }
  return formulaAmountText({
    state: "known",
    value: value.toFixed(4).replace(/\.?0+$/, ""),
    unit:
      unit === "money"
        ? { kind: "money", currency: currency ?? "" }
        : formulaUnits[unit],
  });
}

const currencyOf = (result: ReportResult): string | null =>
  result.source === "maintenance_cost" ? result.cost.currency : null;

const noData = () => t("mobile.charts.noData");
const noneDue = () => t("mobile.charts.noneDue");

export interface PlotSeries {
  key: string;
  label: string;
  /** The period before is the quiet line. */
  before: boolean;
  color: ReportChartColor;
  unit: ReportChartUnit;
  values: (number | null)[];
  texts: string[];
}

/** A row of words: what it is, then each figure by name. */
export interface FactRow {
  key: string;
  title: string;
  facts: string[];
}

export type Picture =
  | { kind: "number" }
  | {
      kind: "plot";
      /** Drawn as lines over its dates, not as bars. */
      line: boolean;
      /** Its places are dates, so its rows read newest first. */
      dated?: boolean;
      /** Null is all the chart counts, so its rows are its series. */
      places: (string | null)[];
      /** The last place's dates include the day the figures were read. */
      unfinished: boolean;
      series: PlotSeries[];
      notes: string[];
    }
  | { kind: "rows"; rows: FactRow[]; notes: string[] }
  | { kind: "pivot"; pivot: Extract<ReportPivot, { state: "ready" }> }
  | { kind: "none"; why: string | null };

/** Null when the place is all the chart counts, as in a pie or a gauge. */
const placeText = (
  { label, period }: ReportChartPlace,
  whole: boolean,
): string | null =>
  period
    ? period.from === period.to
      ? dayLabel(period.from)
      : t("mobile.customReport.period.between", {
          from: dayLabel(period.from),
          to: dayLabel(period.to),
        })
    : whole
      ? null
      : groupText(label);

const asOf = (result: ReportResult): string | null => {
  switch (result.source) {
    case "backlog":
      return result.backlog.as_of;
    case "asset_stops":
      return result.reliability.as_of;
    case "pm_compliance":
      return result.as_of;
    default:
      return null;
  }
};

function drawnPlot(
  result: ReportResult,
  drawing: Extract<
    NonNullable<ReturnType<typeof reportChartDetails>["drawing"]>,
    { state: "drawn" }
  >,
  timeZone: string,
): Picture {
  const { options, measure } = result.chart;
  const currency = currencyOf(result);
  const line = options?.view === "line" || options?.view === "area";
  const compliance = result.source === "pm_compliance";
  /** A rate of zero is a result. Zero due is nothing due. */
  const isEmpty = (at: number) =>
    compliance &&
    drawing.series.every(({ unit, marks }) => {
      const value = marks[at]?.value ?? null;
      return value === null || (value === 0 && unit !== "percent");
    });
  const seriesOf = (
    { of, marks, unit, color }: (typeof drawing.series)[number],
    key: string,
    before: boolean,
  ): PlotSeries => {
    const values = drawing.places.map((_, at) => marks[at]?.shown ?? null);
    return {
      key,
      label: before
        ? t("mobile.customReport.series.previous")
        : of.kind === "measure"
          ? reportMeasureLabel(measure)
          : of.kind === "due"
            ? t("mobile.customReport.series.due")
            : of.kind === "outcome"
              ? outcomeText(of.outcome)
              : groupText(of.label),
      before,
      color,
      unit,
      values,
      texts: values.map((value, at) => {
        const nothing = before
          ? compliance && value === null && at < marks.length
          : isEmpty(at);
        if (nothing) return noneDue();
        return value === null
          ? noData()
          : amountText(value, unit, { currency });
      }),
    };
  };
  const series = drawing.series.map((each, at) =>
    seriesOf(each, `s${at}`, false),
  );
  const previous = line && series.length === 1 && previousReportResult(result);
  const then = previous && reportChartDetails(previous).drawing;
  const [only] =
    then && then.state === "drawn" && then.series.length === 1
      ? then.series
      : [];
  const now = asOf(result);
  const until = drawing.places.at(-1)?.period?.to;
  return {
    kind: "plot",
    line,
    dated: line || drawing.places.some(({ period }) => period),
    places: drawing.places.map((place) =>
      placeText(place, options?.view !== "stacked_bar"),
    ),
    unfinished:
      now !== null &&
      until !== undefined &&
      until >= siteToday(new Date(now), timeZone),
    series: only ? [...series, seriesOf(only, "previous", true)] : series,
    notes:
      options && "references" in options
        ? options.references.map((each) =>
            factText(
              reportReferenceText(each),
              amountText(each.value, drawing.series[0]?.unit ?? "hours", {
                currency,
              }),
            ),
          )
        : [],
  };
}

function groupPlot(result: ReportResult): Picture {
  const { unit, groups } = projectReportChart(result);
  const compliance = result.source === "pm_compliance";
  const previous = previousReportResult(result);
  const then = previous && projectReportChart(previous).groups;
  const seriesOf = (
    key: string,
    label: string,
    before: boolean,
    figures: (ReportFigure | undefined)[],
  ): PlotSeries => ({
    key,
    label,
    before,
    color: "iris",
    unit,
    values: figures.map((figure) => figure?.value ?? null),
    texts: figures.map((figure, at) => {
      const value = figure?.value ?? null;
      const others = figure?.other_currencies;
      if (value === null && !others)
        return compliance && !before ? noneDue() : noData();
      return amountText(value, unit, {
        currency: currencyOf(result),
        stock: groups[at]?.stock_unit ?? null,
        others,
      });
    }),
  });
  return {
    kind: "plot",
    line: false,
    places: groups.map(({ label }) => groupText(label)),
    unfinished: false,
    series: [
      seriesOf("s0", reportMeasureLabel(result.chart.measure), false, groups),
      ...(then
        ? [
            seriesOf(
              "previous",
              t("mobile.customReport.series.previous"),
              true,
              groups.map(({ key }) => then.find((each) => each.key === key)),
            ),
          ]
        : []),
    ],
    notes: [],
  };
}

function heatmapRows({ days, shifts, cells }: ReportHeatmap): FactRow[] {
  return days.map((day) => ({
    key: day,
    title: dayLabel(day),
    facts: shifts.map(({ key, label }) => {
      const cell = cells.find((each) => each.day === day && each.shift === key);
      const shown = cell?.figure?.shown ?? null;
      return factText(
        label ?? t("mobile.customReport.heatmap.offShift"),
        cell && cell.state !== "measured"
          ? t(`mobile.customReport.heatmap.${cell.state}`)
          : shown === null
            ? noData()
            : amountText(shown, "hours", { currency: null }),
      );
    }),
  }));
}

function groupRows(result: ReportResult): FactRow[] {
  const { groups, unit } = projectReportChart(result);
  return groups.map((group, at) => ({
    key: `${at}/${group.key}`,
    title: groupText(group.label),
    facts: [
      factText(
        reportMeasureLabel(result.chart.measure),
        amountText(group.value, unit, {
          currency: currencyOf(result),
          stock: group.stock_unit ?? null,
          others: group.other_currencies,
        }),
      ),
      ...(group.records === null
        ? []
        : [
            factText(
              t("mobile.customReport.table.count"),
              String(group.records),
            ),
          ]),
    ],
  }));
}

const hoursOf = ({ from, to }: { from: string; to: string }) =>
  Math.round((Date.parse(to) - Date.parse(from)) / 36_000) / 100;

/** The first records with the chart's own columns, each under its name. */
function recordFacts(result: ReportResult, timeZone: string): FactRow[] {
  const at = (time: string) => sitePhotoTime(time, timeZone);
  const rowsOf = <T, C extends ReportColumn>(
    rows: readonly T[],
    columns: readonly C[],
    keyOf: (row: T) => string,
    titleOf: (row: T) => string,
    read: Record<C, (row: T) => string>,
  ): FactRow[] =>
    rows.slice(0, PREVIEW_ROWS).map((row) => {
      const title = titleOf(row);
      return {
        key: keyOf(row),
        title,
        facts: columns.flatMap((column) => {
          const value = read[column](row);
          return value === "" || value === title
            ? []
            : [factText(columnText(column), value)];
        }),
      };
    });
  switch (result.source) {
    case "unavailable":
      return [];
    case "backlog":
      return rowsOf(
        reportEvidence(result),
        result.chart.columns,
        ({ id }) => id,
        ({ code, title }) => [code, title].filter(Boolean).join(" "),
        {
          priority: ({ priority }) => backlogPriorityText(priority),
          status: ({ status }) => workOrderStatusLabels[status],
          labour: (order) => labourEstimateText(order),
          asset: ({ asset }) => (asset ? backlogAssetText(asset) : ""),
          location: ({ locations }) => backlogLocationText(locations),
          assignee: ({ assigned }) =>
            assigned.map(({ name }) => name).join(", "),
        },
      );
    case "pm_compliance":
      return rowsOf(
        reportEvidence(result),
        result.chart.columns,
        pmComplianceCycleId,
        ({ pm }) => `${pm.number} ${pm.name}`,
        {
          plan: ({ pm }) => `${pm.number} ${pm.name}`,
          asset: ({ asset }) => backlogAssetText(asset),
          crew: ({ crew }) => crew?.name ?? "",
          date: ({ on }) => dayWithYear(on),
          outcome: ({ outcome }) => outcomeText(outcome),
          workOrder: ({ work_order }) => work_order?.number ?? "",
        },
      );
    case "asset_stops":
      return rowsOf(
        reportEvidence(result),
        result.chart.columns,
        reliabilityEventId,
        ({ asset }) => backlogAssetText(asset),
        {
          asset: ({ asset }) => backlogAssetText(asset),
          from: ({ from, stops }) => stopRecordTime(stops, from, at(from)),
          to: ({ to, ongoing, stops }) =>
            ongoing
              ? t("mobile.customReport.records.ongoing")
              : stopRecordTime(stops, to, at(to)),
          hours: (event) =>
            amountText(hoursOf(event), "hours", { currency: null }),
          workOrder: ({ stops }) =>
            stops
              .flatMap(({ work_order }) => work_order?.code ?? [])
              .join(", "),
        },
      );
    case "maintenance_cost":
      return rowsOf(
        reportEvidence(result),
        result.chart.columns,
        maintenanceCostPostingId,
        ({ name }) => name,
        {
          date: (posting) => at(posting.at),
          kind: ({ kind }) => reportGroupLabel("kind", kind, null) ?? "",
          item: ({ name }) => name,
          workOrder: ({ work_order }) => work_order?.code ?? "",
          asset: ({ assets }) => {
            const charged = assets.at(-1);
            return charged ? backlogAssetText(charged) : "";
          },
          location: ({ locations }) => backlogLocationText(locations),
          costCentre: ({ cost_centre }) => cost_centre ?? "",
          amount: ({ amount, currency, no_cost }) =>
            amountText(no_cost ? null : Number(amount), "money", {
              currency: currency ?? currencyOf(result),
            }),
        },
      );
    case "part_usage":
      return rowsOf(
        reportEvidence(result),
        result.chart.columns,
        ({ id }) => id,
        ({ part }) => `${part.code} ${part.name}`,
        {
          date: ({ made_at }) => at(made_at),
          part: ({ part }) => `${part.code} ${part.name}`,
          storeroom: ({ storeroom }) => storeroom.name,
          kind: ({ kind }) => t(`mobile.customReport.movement.${kind}`),
          quantity: ({ quantity, part }) =>
            amountText(Number(quantity), "stock_units", {
              currency: null,
              stock: part.stock_unit,
            }),
          workOrder: ({ work_order }) => work_order?.code ?? "",
        },
      );
  }
}

/** How a chart reads on the phone: marks with their words, or rows of words. */
export function pictureOf(result: ReportResult, timeZone: string): Picture {
  if (result.source === "unavailable") return { kind: "none", why: null };
  const { chart } = result;
  const { drawing, pivot } = reportChartDetails(result);
  switch (drawing?.state) {
    case "drawn":
      return drawnPlot(result, drawing, timeZone);
    case "heatmap":
      return { kind: "rows", rows: heatmapRows(drawing), notes: [] };
    case "pareto":
      return {
        kind: "plot",
        line: false,
        places: drawing.bars.map(({ label }) => groupText(label)),
        unfinished: false,
        series: [
          {
            key: "s0",
            label: reportMeasureLabel(chart.measure),
            before: false,
            color: "iris",
            unit: "hours",
            values: drawing.bars.map(({ figure }) => figure.shown),
            texts: drawing.bars.map(({ figure, cumulative }) =>
              [
                amountText(figure.shown, "hours", { currency: null }),
                factText(
                  t("mobile.customReport.series.running"),
                  amountText(cumulative.value, "percent", { currency: null }),
                ),
              ].join(" · "),
            ),
          },
        ],
        notes: drawing.omitted
          ? [
              t("mobile.customReport.pivot.omitted", {
                count: drawing.omitted.groups,
              }),
            ]
          : [],
      };
    case "incompatible":
      return {
        kind: "none",
        why: drawing.problems.map(reportChartProblemText).join(" ") || null,
      };
  }
  if (pivot && chart.presentation === "table")
    return pivot.state === "ready"
      ? { kind: "pivot", pivot }
      : { kind: "none", why: t("mobile.customReport.pivot.tooLarge") };
  if (chart.presentation === "headline") return { kind: "number" };
  if (chart.presentation === "bar") return groupPlot(result);
  if (chart.group !== null)
    return { kind: "rows", rows: groupRows(result), notes: [] };
  const rows = recordFacts(result, timeZone);
  const { records } = projectReportChart(result).total;
  const more = Math.max(0, (records ?? rows.length) - rows.length);
  return {
    kind: "rows",
    rows,
    notes: more ? [t("mobile.customReport.table.more", { count: more })] : [],
  };
}

export type PlotPicture = Extract<Picture, { kind: "plot" }>;

export interface PlotRow {
  key: string;
  label: string;
  unfinished: boolean;
  marks: {
    key: string;
    text: string;
    before: boolean;
    color: ReportChartColor;
    /** Where its bar starts, as a share of the plot. */
    from: number;
    /** Its share of the plot, on either side of zero; null draws none. */
    width: number | null;
  }[];
}

/**
 * Each figure as a percentage of the plot, with gaps kept. Every unit is sized
 * by its own furthest amount, and all of them share the one zero.
 */
export function plotRates({ series }: PlotPicture): {
  zero: number;
  rates: (number | null)[][];
} {
  const furthest = new Map<ReportChartUnit, number>();
  for (const { unit, values } of series)
    furthest.set(
      unit,
      Math.max(
        furthest.get(unit) ?? 0,
        ...values.map((value) => Math.abs(value ?? 0)),
      ),
    );
  const sizes = series.map(({ unit, values }) =>
    values.map((value) =>
      value === null ? null : value / (furthest.get(unit) || 1),
    ),
  );
  const all = sizes.flat().map((size) => size ?? 0);
  const low = Math.min(0, ...all);
  const range = Math.max(0, ...all) - low || 1;
  const rateOf = (size: number) => (100 * (size - low)) / range;
  return {
    zero: rateOf(0),
    rates: sizes.map((each) =>
      each.map((size) => (size === null ? null : rateOf(size))),
    ),
  };
}

/** Each place's figures in words, with the length of each bar. */
export function plotRows(plot: PlotPicture): PlotRow[] {
  const { line, dated = line, places, unfinished, series } = plot;
  const { zero, rates } = plotRates(plot);
  const markOf = (
    { key, label: name, before, color, values, texts }: PlotSeries,
    of: number,
    at: number,
    named: boolean,
  ): PlotRow["marks"][number] => {
    const rate = rates[of]?.[at] ?? zero;
    const text = texts[at] ?? "";
    return {
      key,
      text: named ? factText(name, text) : text,
      before,
      color,
      from: Math.min(rate, zero) / 100,
      width: line || !values[at] ? null : Math.abs(rate - zero) / 100,
    };
  };
  const rows = places.flatMap((label, at): PlotRow[] =>
    label === null
      ? series.map((each, of) => ({
          key: each.key,
          label: each.label,
          unfinished: false,
          marks: [markOf(each, of, at, false)],
        }))
      : [
          {
            key: `${at}/${label}`,
            label,
            unfinished: unfinished && at === places.length - 1,
            marks: series.map((each, of) =>
              markOf(each, of, at, series.length > 1),
            ),
          },
        ],
  );
  return dated ? rows.reverse() : rows;
}

/** One summary row, with a figure for each of its columns and measures. */
export function pivotFacts(
  { columns, rows }: Extract<ReportPivot, { state: "ready" }>,
  row: (typeof rows)[number],
  measures: readonly ReportMeasure[],
): FactRow {
  const named = (label: string | null, path: readonly unknown[]) =>
    path.length === 0 ? t("mobile.customReport.pivot.total") : groupText(label);
  return {
    key: pivotPathId(row.path),
    title: named(row.label, row.path),
    facts: row.cells.map((figures, at) => {
      const column = columns[at];
      const amounts = figures.flatMap(({ value }, index) => {
        const measure = measures[index];
        if (!measure) return [];
        const amount = amountText(value, REPORT_MEASURES[measure].unit, {
          currency: null,
        });
        return [
          measures.length > 1
            ? factText(reportMeasureLabel(measure), amount)
            : amount,
        ];
      });
      return factText(
        named(column?.label ?? null, column?.path ?? []),
        amounts.join(", "),
      );
    }),
  };
}

export interface Headline {
  now: string;
  /** The calculation's name, or the figure in the period before. */
  note: string | null;
  tone: { tone: FormulaTone; label: string } | null;
}

export function headlineOf(result: ReportResult): Headline {
  const { calculation } = reportChartDetails(result);
  const settings = result.chart.calculation;
  if (calculation && settings) {
    const { total } = calculation;
    return {
      now: formulaOutcomeText(total),
      note: settings.name,
      tone: total.state === "known" && total.format ? total.format : null,
    };
  }
  const figure = (each: ReportResult) => {
    const { total } = projectReportChart(each);
    return amountText(total.value, REPORT_MEASURES[each.chart.measure].unit, {
      currency: currencyOf(each),
      stock: total.stock_unit ?? null,
      others: total.other_currencies,
    });
  };
  const previous = previousReportResult(result);
  return {
    now: figure(result),
    note: previous
      ? t("mobile.customReport.series.before", { amount: figure(previous) })
      : null,
    tone: null,
  };
}

/** What the figure counts, in words, with the author's formula first. */
export function explanationOf(
  result: ReportResult,
  timeZone: string,
  choice: ExplainedChoice | null = null,
): string[] {
  const { calculation } = reportChartDetails(result);
  const inputs = reportFormulaInputs(result.chart.measure);
  return [
    ...new Set([
      ...(calculation && inputs
        ? explainFormula(calculation.total, inputs)
        : []),
      ...chartExplanationFacts(explainReportChart(result, choice), timeZone),
    ]),
  ];
}

/** What the reader's choice elsewhere does to this chart. */
export function effectText(chart: ConnectedReportChart): string | null {
  switch (chart.effect) {
    case "none":
      return null;
    case "filter":
      return t("mobile.customReport.filtered");
    case "incomplete":
      return t("mobile.customReport.incomplete");
    case "highlight":
      return [
        ...(chart.share
          ? [
              t("mobile.customReport.share", {
                percent: Math.round(chart.share.percent),
              }),
            ]
          : []),
        t("mobile.customReport.wholeChart"),
      ].join(" ");
  }
}

export interface RecordRow {
  key: string;
  title: string;
  by?: Program | undefined;
  facts: string[];
  /** The work orders it opens; a stop may have several. */
  orders: { id: string; code: string }[];
  /** The stops with no work order it can name, which open themselves (#1734). */
  stops?: RecordStop[];
}

export interface RecordStop {
  id: string;
  asset_id: string;
  stopped_at: string;
  start_uncertain?: boolean;
}

const orderOf = (
  order: { id: string; code: string | null } | null,
): RecordRow["orders"] =>
  order ? [{ id: order.id, code: codeOf({ code: order.code }) }] : [];

/** One page of a figure's records as rows to read and open. */
export function recordRows(
  page: ReportEvidencePage,
  timeZone: string,
  currency: string | null = null,
): RecordRow[] {
  const at = (time: string) => sitePhotoTime(time, timeZone);
  switch (page.source) {
    case "backlog":
      return page.rows.map((order) => ({
        key: order.id,
        title: order.title,
        by: order.title_by,
        facts: [
          codeOf(order),
          workOrderStatusLabels[order.status],
          ...(order.asset ? [backlogAssetText(order.asset)] : []),
        ],
        orders: orderOf(order),
      }));
    case "pm_compliance":
      return page.rows.map((cycle) => ({
        key: pmComplianceCycleId(cycle),
        title: `${cycle.pm.number} ${cycle.pm.name}`,
        facts: [
          backlogAssetText(cycle.asset),
          dayWithYear(cycle.on),
          outcomeText(cycle.outcome),
        ],
        orders: cycle.work_order
          ? [{ id: cycle.work_order.id, code: cycle.work_order.number }]
          : [],
      }));
    case "asset_stops":
      return page.rows.map((event) => ({
        key: reliabilityEventId(event),
        title: backlogAssetText(event.asset),
        facts: [
          stopRecordTime(event.stops, event.from, at(event.from)),
          event.ongoing
            ? t("mobile.customReport.records.ongoing")
            : t("mobile.customReport.records.until", {
                time: stopRecordTime(event.stops, event.to, at(event.to)),
              }),
        ],
        orders: [
          ...new Map(
            event.stops.flatMap(({ work_order }) =>
              work_order ? [[work_order.id, work_order] as const] : [],
            ),
          ).values(),
        ].flatMap(orderOf),
        stops: event.stops.flatMap((stop) =>
          stop.work_order ? [] : [{ ...stop, asset_id: event.asset.id }],
        ),
      }));
    case "maintenance_cost":
      return page.rows.map((posting) => ({
        key: maintenanceCostPostingId(posting),
        title: posting.name,
        facts: [
          amountText(posting.no_cost ? null : Number(posting.amount), "money", {
            currency: posting.currency ?? currency,
          }),
          at(posting.at),
        ],
        orders: orderOf(posting.work_order),
      }));
    case "part_usage":
      return page.rows.map((movement) => ({
        key: movement.id,
        title: `${movement.part.code} ${movement.part.name}`,
        facts: [
          t("mobile.customReport.amount.stock", {
            amount: movement.quantity,
            unit: movement.part.stock_unit,
          }),
          at(movement.made_at),
        ],
        orders: orderOf(movement.work_order),
      }));
    case "unavailable":
      return [];
  }
}

export const recordsCurrency = (
  results: readonly ReportResult[] | null,
  chart: string,
): string | null => {
  const result = results?.find((each) => each.chart.id === chart);
  return result ? currencyOf(result) : null;
};

export const filterFields = ({
  measure,
}: ReportChart): readonly ReportFilterField[] =>
  REPORT_MEASURES[measure].filters;

/** The one value every chart with this filter has, else null. */
export function sharedFilter(
  charts: readonly ReportChart[],
  field: ReportFilterField,
): string | null {
  const values = charts
    .filter((chart) => filterFields(chart).includes(field))
    .map((chart) => new Map(Object.entries(chart.filters)).get(field) ?? null);
  const [first = null] = values;
  return values.every((value) => value === first) ? first : null;
}

export const withFilter =
  (field: ReportFilterField, value: string | null) =>
  (chart: ReportChart): ReportChart | null =>
    filterFields(chart).includes(field)
      ? filterReportChart(chart, { [field]: value })
      : null;

/** The dates a chart uses now; null for one that is live. */
export function datesOf(
  chart: ReportChart,
  shared: SharedDates | null,
): SharedDates | null {
  const { dates } = chart;
  if (dates?.kind === "own") return dates.dates;
  if (dates === null || dates.kind === "inherit") return shared;
  const period = reportChartPeriod(chart, shared);
  return period && { period, comparison: { kind: "none" } };
}

/** Follows the report's dates again when these are the same. */
export const withDates =
  (dates: SharedDates, shared: SharedDates | null) =>
  (chart: ReportChart): ReportChart | null => {
    if (!datesOf(chart, shared)) return null;
    const same = JSON.stringify(dates) === JSON.stringify(shared);
    try {
      return parseReportChart({
        ...chart,
        dates: same ? { kind: "inherit" } : { kind: "own", dates },
      });
    } catch (error) {
      if (error instanceof ReportProblem) return null;
      throw error;
    }
  };

export const COMMON_DAYS = [7, 30, 90, 365] as const;
export const PERIOD_UNITS = ["week", "month", "quarter", "year"] as const;
export const COMPARISONS = [
  "none",
  "matched_elapsed",
  "full_previous",
  "custom",
] as const;

export function periodText({ period }: SharedDates): string {
  switch (period.kind) {
    case "rolling":
      return t("mobile.customReport.period.last", { count: period.days });
    case "to_date":
      return t(`mobile.customReport.period.${period.unit}`);
    case "fixed":
      return betweenText(period.from, period.to);
  }
}

const betweenText = (from: string, to: string) =>
  t("mobile.customReport.period.between", {
    from: dayWithYear(from),
    to: dayWithYear(to),
  });

export const comparisonText = ({ comparison }: SharedDates): string =>
  comparison.kind === "custom"
    ? betweenText(comparison.from, comparison.to)
    : t(`mobile.customReport.comparison.${comparison.kind}`);

export type RangeProblem = "wrongOrder" | "tooLong";

export function rangeProblem(from: string, to: string): RangeProblem | null {
  if (from > to) return "wrongOrder";
  const days = (Date.parse(to) - Date.parse(from)) / DAY_MS + 1;
  return days > MOST_DAYS ? "tooLong" : null;
}

export const rangeProblemText = (problem: RangeProblem): string =>
  problem === "tooLong"
    ? t("mobile.customReport.period.tooLong", { count: MOST_DAYS })
    : t("mobile.customReport.period.wrongOrder");
