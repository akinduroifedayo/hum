import { t } from "@hum/i18n/web";
import {
  backlogAssetText,
  backlogLocationText,
  backlogPriorityText,
  dayLabel,
  dayWithYear,
  labourEstimateText,
  previousReportResult,
  projectReportChart,
  REPORT_MEASURES,
  type ReportChartColor,
  type ReportChartPlace,
  type ReportChartUnit,
  type ReportDrawing,
  type ReportDrawnSeries,
  type ReportHeatmap,
  type ReportPivot,
  type ReportResult,
  reportChartDetails,
  reportChartProblemText,
  reportEvidence,
  reportGroupLabel,
  reportMeasureLabel,
  reportReferenceText,
  sitePhotoTime,
  workOrderStatusLabels,
} from "@hum/session";
import { outcomeText } from "../../pms-copy.ts";
import { amountText, columnText, fieldText } from "./builder-words.ts";

export interface PlotSeries {
  key: string;
  label: string;
  mark: "line" | "area" | "bar" | "slice" | "gauge";
  unit: ReportChartUnit;
  /** Null for the period before, which is always the quiet dashed line. */
  color: ReportChartColor | null;
  values: (number | null)[];
  trend: { from: number; to: number; start: number; end: number } | null;
}

export interface PlotReference {
  label: string;
  value: number;
}

export interface PlotAxes {
  x: string | null;
  y: string | null;
  bars: string | null;
  min: number | null;
  max: number | null;
}

/** What the plot draws, and the same figures as words for its table. */
export interface Plot {
  kind: "plot";
  places: string[];
  series: PlotSeries[];
  references: PlotReference[];
  axes: PlotAxes;
  stacked: boolean;
  donut: boolean;
  legend: "none" | "top" | "right" | "bottom";
  values: boolean;
  text: (series: PlotSeries, place: number) => string;
}

export type ChartPicture =
  | { kind: "number" }
  | Plot
  | { kind: "heatmap"; heatmap: ReportHeatmap }
  | { kind: "table"; columns: string[]; rows: string[][]; more: number }
  | { kind: "pivot"; pivot: ReportPivot }
  | { kind: "none"; why: string | null };

const SERIES_COLORS: Record<ReportChartColor, string> = {
  iris: "var(--signal-focus)",
  // i18n-ignore: CSS colours, not words
  teal: "var(--data-series-2, color-mix(in oklab, var(--signal-focus) 58%, var(--bg-sheet)))",
  // i18n-ignore: CSS colours, not words
  rose: "var(--data-series-3, color-mix(in oklab, var(--signal-focus) 30%, var(--bg-sheet)))",
};
export const colorOf = (color: ReportChartColor | null): string =>
  color === null ? "var(--data-last-period)" : SERIES_COLORS[color];

/** Only the readings with a gap on both sides, which no line can reach. */
export const isolatedValues = (
  values: PlotSeries["values"],
): PlotSeries["values"] =>
  values.map((value, at) =>
    (values[at - 1] ?? null) === null && (values[at + 1] ?? null) === null
      ? value
      : null,
  );

const PREVIEW_ROWS = 10;
const NO_AXES: PlotAxes = {
  x: null,
  y: null,
  bars: null,
  min: null,
  max: null,
};

export const currencyOf = (result: ReportResult): string | null =>
  result.source === "maintenance_cost" ? result.cost.currency : null;

const named = (label: string | null) =>
  label ?? t("web.report-builder.noGroup");

const placeText = ({ label, period }: ReportChartPlace): string =>
  period
    ? period.from === period.to
      ? dayLabel(period.from)
      : t("web.report-builder.period.between", {
          from: dayLabel(period.from),
          to: dayLabel(period.to),
        })
    : named(label);

function seriesText({ of }: ReportDrawnSeries, result: ReportResult): string {
  switch (of.kind) {
    case "measure":
      return reportMeasureLabel(result.chart.measure);
    case "due":
      return t("web.report-builder.series.due");
    case "outcome":
      return outcomeText(of.outcome);
    case "group":
      return named(of.label);
  }
}

const previousName = () => t("web.report-builder.series.previous");

/** The period before, place by place. Only when both have the same places. */
function previousSeries(result: ReportResult, places: number): PlotSeries[] {
  const { options } = result.chart;
  const previous = previousReportResult(result);
  if (!previous || (options?.view !== "line" && options?.view !== "area"))
    return [];
  const { drawing } = reportChartDetails(previous);
  if (drawing?.state !== "drawn" || drawing.series.length !== 1) return [];
  const [only] = drawing.series;
  if (!only) return [];
  return [
    {
      key: "previous",
      label: previousName(),
      mark: "line",
      unit: only.unit,
      color: null,
      values: Array.from(
        { length: places },
        (_, at) => only.marks[at]?.shown ?? null,
      ),
      trend: null,
    },
  ];
}

function drawnPlot(
  drawing: Extract<ReportDrawing, { state: "drawn" }>,
  result: ReportResult,
): Plot {
  const { options } = result.chart;
  const axes = options && "axes" in options ? options.axes : null;
  const series = drawing.series.map((each, at): PlotSeries => {
    const { trend } = each;
    return {
      key: `s${at}`,
      label: seriesText(each, result),
      mark: each.mark,
      unit: each.unit,
      color: each.color,
      values: each.marks.map(({ shown }) => shown),
      trend:
        trend === null || trend === "too_few_points"
          ? null
          : {
              from: trend.from.value,
              to: trend.to.value,
              start: trend.from.place,
              end: trend.to.place,
            },
    };
  });
  return {
    kind: "plot",
    places: drawing.places.map(placeText),
    series:
      series.length === 1
        ? [...previousSeries(result, drawing.places.length), ...series]
        : series,
    references:
      options && "references" in options
        ? options.references.map((each) => ({
            label: reportReferenceText(each),
            value: each.value,
          }))
        : [],
    axes: axes
      ? {
          x: axes.x,
          y: axes.y.title,
          bars: options?.view === "combo" ? options.axes.bars.title : null,
          min: axes.y.min,
          max: axes.y.max,
        }
      : options?.view === "gauge"
        ? { ...NO_AXES, max: options.max ?? 100 }
        : NO_AXES,
    stacked: options?.view === "stacked_bar",
    donut: options?.view === "donut",
    legend: options?.legend ?? "none",
    values: options?.labels === "values",
    text: (each, place) =>
      amountText(each.values[place] ?? null, each.unit, {
        currency: currencyOf(result),
      }),
  };
}

function groupPlot(result: ReportResult): Plot {
  const { unit, groups } = projectReportChart(result);
  const previous = previousReportResult(result);
  const before = previous && projectReportChart(previous).groups;
  const label = reportMeasureLabel(result.chart.measure);
  const one: PlotSeries = {
    key: "s0",
    label,
    mark: "bar",
    unit,
    color: "iris",
    values: groups.map(({ value }) => value),
    trend: null,
  };
  return {
    kind: "plot",
    places: groups.map((group) => named(group.label)),
    series: before
      ? [
          {
            ...one,
            key: "previous",
            label: previousName(),
            color: null,
            values: groups.map(
              ({ key }) =>
                before.find((each) => each.key === key)?.value ?? null,
            ),
          },
          one,
        ]
      : [one],
    references: [],
    axes: NO_AXES,
    stacked: false,
    donut: false,
    legend: "none",
    values: true,
    text: ({ values }, place) =>
      amountText(values[place] ?? null, unit, {
        currency: currencyOf(result),
        stock: groups[place]?.stock_unit ?? null,
      }),
  };
}

function paretoPlot(
  { bars }: Extract<ReportDrawing, { state: "pareto" }>,
  result: ReportResult,
): Plot {
  const [first, second] = result.chart.options?.colors ?? [];
  return {
    kind: "plot",
    places: bars.map(({ label }) => named(label)),
    series: [
      {
        key: "s0",
        label: reportMeasureLabel(result.chart.measure),
        mark: "bar",
        unit: "hours",
        color: first ?? "iris",
        values: bars.map(({ figure }) => figure.shown),
        trend: null,
      },
      {
        key: "s1",
        label: t("web.report-builder.series.running"),
        mark: "line",
        unit: "percent",
        color: second ?? "teal",
        values: bars.map(({ cumulative }) => cumulative.value),
        trend: null,
      },
    ],
    references: [],
    axes: NO_AXES,
    stacked: false,
    donut: false,
    legend: result.chart.options?.legend ?? "none",
    values: result.chart.options?.labels === "values",
    text: (each, place) =>
      amountText(each.values[place] ?? null, each.unit, { currency: null }),
  };
}

function groupTable(result: ReportResult): ChartPicture {
  const { groups, unit } = projectReportChart(result);
  const { group, measure } = result.chart;
  return {
    kind: "table",
    columns: [
      group === null ? "" : fieldText(group),
      reportMeasureLabel(measure),
      t("web.report-builder.table.records"),
    ],
    rows: groups.map((each) => [
      named(each.label),
      amountText(each.value, unit, {
        currency: currencyOf(result),
        stock: each.stock_unit ?? null,
      }),
      each.records === null ? "" : String(each.records),
    ]),
    more: 0,
  };
}

const hoursOf = ({ from, to }: { from: string; to: string }) =>
  Math.round((Date.parse(to) - Date.parse(from)) / 36_000) / 100;

/** The first records as the chart's own columns show them. */
function recordTable(result: ReportResult, timeZone: string): ChartPicture {
  const at = (time: string) => sitePhotoTime(time, timeZone);
  const cells = <T, C extends string>(
    rows: readonly T[],
    columns: readonly C[],
    read: Record<C, (row: T) => string>,
  ) =>
    rows
      .slice(0, PREVIEW_ROWS)
      .map((row) => columns.map((column) => read[column](row)));
  const table = (
    lead: readonly string[],
    columns: Parameters<typeof columnText>[0][],
    rows: string[][],
  ): ChartPicture => {
    const { records } = projectReportChart(result).total;
    return {
      kind: "table",
      columns: [...lead, ...columns.map(columnText)],
      rows,
      more: Math.max(0, (records ?? rows.length) - rows.length),
    };
  };
  switch (result.source) {
    case "unavailable":
      return { kind: "none", why: null };
    case "backlog": {
      const orders = reportEvidence(result);
      const { columns } = result.chart;
      const own = cells(orders, columns, {
        priority: ({ priority }) => backlogPriorityText(priority),
        status: ({ status }) => workOrderStatusLabels[status],
        labour: (order) => labourEstimateText(order),
        asset: ({ asset }) => (asset ? backlogAssetText(asset) : ""),
        location: ({ locations }) => backlogLocationText(locations),
        assignee: ({ assigned }) => assigned.map(({ name }) => name).join(", "),
      });
      return table(
        [columnText("workOrder")],
        [...columns],
        own.map((row, index) => {
          const order = orders[index];
          return [
            [order?.code, order?.title].filter(Boolean).join(" "),
            ...row,
          ];
        }),
      );
    }
    case "pm_compliance": {
      const { columns } = result.chart;
      return table(
        [],
        [...columns],
        cells(reportEvidence(result), columns, {
          plan: ({ pm }) => `${pm.number} ${pm.name}`,
          asset: ({ asset }) => backlogAssetText(asset),
          crew: ({ crew }) => crew?.name ?? "",
          date: ({ on }) => dayWithYear(on),
          outcome: ({ outcome }) => outcomeText(outcome),
          workOrder: ({ work_order }) => work_order?.number ?? "",
        }),
      );
    }
    case "asset_stops": {
      const { columns } = result.chart;
      return table(
        [],
        [...columns],
        cells(reportEvidence(result), columns, {
          asset: ({ asset }) => backlogAssetText(asset),
          from: ({ from }) => at(from),
          to: ({ to, ongoing }) =>
            ongoing ? t("web.report-builder.table.ongoing") : at(to),
          hours: (event) =>
            amountText(hoursOf(event), "hours", { currency: null }),
          workOrder: ({ stops }) =>
            stops.flatMap(({ work_order }) => work_order.code ?? []).join(", "),
        }),
      );
    }
    case "maintenance_cost": {
      const { columns } = result.chart;
      const currency = currencyOf(result);
      return table(
        [],
        [...columns],
        cells(reportEvidence(result), columns, {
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
          amount: ({ amount, no_cost }) =>
            amountText(no_cost ? null : Number(amount), "money", { currency }),
        }),
      );
    }
    case "part_usage": {
      const { columns } = result.chart;
      return table(
        [],
        [...columns],
        cells(reportEvidence(result), columns, {
          date: ({ made_at }) => at(made_at),
          part: ({ part }) => `${part.code} ${part.name}`,
          storeroom: ({ storeroom }) => storeroom.name,
          kind: ({ kind }) => t(`web.report-builder.movement.${kind}`),
          quantity: ({ quantity, part }) =>
            amountText(Number(quantity), "stock_units", {
              currency: null,
              stock: part.stock_unit,
            }),
          workOrder: ({ work_order }) => work_order?.code ?? "",
        }),
      );
    }
  }
}

/** How the chart looks with these results. */
export function pictureOf(
  result: ReportResult,
  timeZone: string,
): ChartPicture {
  if (result.source === "unavailable") return { kind: "none", why: null };
  const { chart } = result;
  const { drawing, pivot } = reportChartDetails(result);
  if (drawing)
    switch (drawing.state) {
      case "drawn":
        return drawnPlot(drawing, result);
      case "heatmap":
        return { kind: "heatmap", heatmap: drawing };
      case "pareto":
        return paretoPlot(drawing, result);
      case "incompatible":
        return {
          kind: "none",
          why: drawing.problems.map(reportChartProblemText).join(" ") || null,
        };
    }
  if (pivot && chart.presentation === "table") return { kind: "pivot", pivot };
  switch (chart.presentation) {
    case "headline":
      return { kind: "number" };
    case "bar":
      return groupPlot(result);
    case "table":
      return chart.group === null
        ? recordTable(result, timeZone)
        : groupTable(result);
  }
}

/** The headline, with the period before when the chart compares one. */
export function headlineOf(result: ReportResult): {
  now: string;
  before: string | null;
} {
  const figure = (each: ReportResult) => {
    const { total } = projectReportChart(each);
    return amountText(total.value, REPORT_MEASURES[each.chart.measure].unit, {
      currency: currencyOf(each),
      stock: total.stock_unit ?? null,
    });
  };
  const previous = previousReportResult(result);
  return {
    now: figure(result),
    before: previous
      ? t("web.report-builder.series.before", { amount: figure(previous) })
      : null,
  };
}
