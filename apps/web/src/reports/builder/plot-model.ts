import { t } from "@hum/i18n/web";
import {
  backlogAssetText,
  backlogLocationText,
  backlogPriorityText,
  creditedWords,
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
  siteToday,
  stopRecordTime,
  workOrderStatusLabels,
} from "@hum/session";
import { sharesOf } from "../../charts/parts.ts";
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
  /** What the author called it. */
  name: string;
  /** Its name, saying it is the author's own and not a target. */
  label: string;
  value: number;
  /** The value in full. */
  figure: string;
}

/** The series an author's own line is read against. */
export const readOf = (series: readonly PlotSeries[]): PlotSeries | undefined =>
  series.find(({ mark }) => mark !== "bar") ?? series[0];

export interface PlotAxes {
  x: string | null;
  y: string | null;
  bars: string | null;
  min: number | null;
  max: number | null;
}

/** What a plot says beside its marks: headings, exact figures and shares. */
export interface PlotDetail {
  /** Names the column of places, or of parts when they are the rows. */
  head: string;
  /** Names the column of amounts when the parts are the rows. */
  amount: string;
  dated: boolean;
  /** The last place's dates include today. */
  unfinished: boolean;
  /** An amount in words. Nothing due and missing are never a number. */
  figure: (series: PlotSeries, place: number) => string;
  /** A part's share of its place. Null when the plot has no parts. */
  share: ((series: PlotSeries, place: number) => string) | null;
  /** What the parts of a pie add up to. */
  total: string | null;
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
  detail?: PlotDetail;
}

export type ChartPicture =
  | { kind: "number" }
  | Plot
  | { kind: "heatmap"; heatmap: ReportHeatmap }
  | { kind: "table"; columns: string[]; rows: string[][]; more: number }
  | { kind: "pivot"; pivot: ReportPivot }
  | { kind: "none"; why: string | null };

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
      values: only.marks.slice(0, places).map(({ shown }) => shown),
      trend: null,
    },
  ];
}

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

const nothingDue = () => t("web.charts.noneDue");
const noData = () => t("web.charts.noData");

/** A plot of finished places whose parts are not shares of anything. */
export const plainDetail = (
  head: string,
  figure: PlotDetail["figure"],
): PlotDetail => ({
  head,
  amount: "",
  dated: false,
  unfinished: false,
  figure,
  share: null,
  total: null,
});

function drawnDetail(
  { places, series }: Extract<ReportDrawing, { state: "drawn" }>,
  result: ReportResult,
  timeZone: string,
): PlotDetail {
  const { chart } = result;
  const compliance = result.source === "pm_compliance";
  const parts =
    chart.options && "amounts" in chart.options ? chart.options : null;
  const official = REPORT_MEASURES[chart.measure].unit;
  const unit = parts && compliance ? "cycles" : official;
  const { total, groups } = projectReportChart(result);
  const dated = places.some(({ period }) => period !== null);
  const now = asOf(result);
  const until = places.at(-1)?.period?.to;
  const words = (value: number, of: ReportChartUnit) =>
    amountText(value, of, { currency: null });
  const indexOf = ({ key }: PlotSeries) => Number(key.slice(1));

  /** A rate of zero is a result. Zero due is nothing due. */
  const isEmpty = (place: number) =>
    compliance &&
    series.every(({ unit: own, marks }) => {
      const value = marks[place]?.value ?? null;
      return value === null || (value === 0 && own !== "percent");
    });
  const whole = (place: number) =>
    chart.group === null || parts?.view !== "stacked_bar"
      ? total.value
      : (groups.find(({ key }) => key === places[place]?.key)?.value ?? null);
  /** Saved as shares, hours are only known where the place's own total is. */
  const hoursText = (share: number, place: number) => {
    const hours = places[place]?.period ? null : whole(place);
    return hours === null
      ? ""
      : words(Math.round((hours * share) / 10) / 10, "hours");
  };
  const shares = places.map((_, place) => {
    const marks = series.map((each) => each.marks[place]);
    return parts?.amounts === "share" && parts.precision !== null
      ? marks.map((mark) => mark?.shown ?? null)
      : sharesOf(marks.map((mark) => mark?.value ?? null));
  });

  return {
    head: dated
      ? t("web.report-builder.period.label")
      : compliance && parts?.view !== "stacked_bar"
        ? t("web.report-builder.column.outcome")
        : chart.group === null
          ? ""
          : fieldText(chart.group),
    amount: compliance
      ? t("web.report-builder.series.due")
      : reportMeasureLabel(chart.measure),
    dated,
    unfinished:
      now !== null &&
      until !== undefined &&
      until >= siteToday(new Date(now), timeZone),
    figure: (of, place) => {
      if (of.color === null) {
        const value = of.values[place] ?? null;
        return value === null
          ? compliance && place < of.values.length
            ? nothingDue()
            : noData()
          : words(value, of.unit);
      }
      const mark = series[indexOf(of)]?.marks[place];
      if (isEmpty(place)) return nothingDue();
      if (!mark || mark.shown === null || mark.value === null) return noData();
      if (parts?.amounts !== "share") return words(mark.shown, of.unit);
      return unit === "hours"
        ? hoursText(mark.value, place)
        : words(mark.counted ?? 0, unit);
    },
    share:
      parts &&
      ((of, place) => {
        const share = shares[place]?.[indexOf(of)] ?? null;
        return share === null || isEmpty(place) ? "" : words(share, "share");
      }),
    total: compliance
      ? words(
          series.reduce((sum, { marks }) => sum + (marks[0]?.counted ?? 0), 0),
          "cycles",
        )
      : total.value === null
        ? null
        : words(total.value, unit),
  };
}

function drawnPlot(
  drawing: Extract<ReportDrawing, { state: "drawn" }>,
  result: ReportResult,
  timeZone: string,
): Plot {
  const { options } = result.chart;
  const axes = options && "axes" in options ? options.axes : null;
  const words = (value: number | null, unit: ReportChartUnit) =>
    amountText(value, unit, { currency: currencyOf(result) });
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
  const read = readOf(series);
  return {
    kind: "plot",
    places: drawing.places.map(placeText),
    series:
      series.length === 1
        ? [...previousSeries(result, drawing.places.length), ...series]
        : series,
    references:
      read && options && "references" in options
        ? options.references.map((each) => ({
            name: each.label,
            label: reportReferenceText(each),
            value: each.value,
            figure: words(each.value, read.unit),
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
    text: (each, place) => words(each.values[place] ?? null, each.unit),
    detail: drawnDetail(drawing, result, timeZone),
  };
}

function groupPlot(result: ReportResult): Plot {
  const { unit, groups } = projectReportChart(result);
  const previous = previousReportResult(result);
  const before = previous && projectReportChart(previous).groups;
  const label = reportMeasureLabel(result.chart.measure);
  const { group } = result.chart;
  const text: Plot["text"] = ({ key, values }, place) =>
    amountText(values[place] ?? null, unit, {
      currency: currencyOf(result),
      stock: groups[place]?.stock_unit ?? null,
      others: (key === "previous"
        ? before?.find((each) => each.key === groups[place]?.key)
        : groups[place]
      )?.other_currencies,
    });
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
    text,
    detail: plainDetail(group === null ? "" : fieldText(group), (of, place) => {
      if ((of.values[place] ?? null) !== null) return text(of, place);
      const known = before?.some(({ key }) => key === groups[place]?.key);
      if (of.color === null && !known) return noData();
      return result.source === "pm_compliance" ? nothingDue() : text(of, place);
    }),
  };
}

function paretoPlot(
  { bars }: Extract<ReportDrawing, { state: "pareto" }>,
  result: ReportResult,
): Plot {
  const [first, second] = result.chart.options?.colors ?? [];
  const text: Plot["text"] = (each, place) =>
    amountText(each.values[place] ?? null, each.unit, { currency: null });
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
    text,
    detail: plainDetail(fieldText("cause"), text),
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
        others: each.other_currencies,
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
            [order?.code, order && creditedWords(order.title, order.title_by)]
              .filter(Boolean)
              .join(" "),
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
          from: ({ from, stops }) => stopRecordTime(stops, from, at(from)),
          to: ({ to, ongoing, stops }) =>
            ongoing
              ? t("web.report-builder.table.ongoing")
              : stopRecordTime(stops, to, at(to)),
          hours: (event) =>
            amountText(hoursOf(event), "hours", { currency: null }),
          workOrder: ({ stops }) =>
            stops
              .flatMap(({ work_order }) => work_order?.code ?? [])
              .join(", "),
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
          amount: (posting) =>
            amountText(
              posting.no_cost ? null : Number(posting.amount),
              "money",
              { currency: posting.currency ?? currency },
            ),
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
        return drawnPlot(drawing, result, timeZone);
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
      others: total.other_currencies,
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
