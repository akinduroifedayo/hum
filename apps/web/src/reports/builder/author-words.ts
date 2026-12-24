import { t } from "@hum/i18n/web";
import type { ReportChartColor, ReportChartUnit } from "@hum/session";
import {
  type Plot,
  type PlotDetail,
  type PlotSeries,
  plainDetail,
} from "./plot-model.ts";

const HUES: Record<ReportChartColor, string> = {
  iris: "var(--data-series-1)",
  teal: "var(--data-series-2)",
  rose: "var(--data-series-3)",
};
export const hueOf = ({ color }: PlotSeries): string =>
  color === null ? "var(--data-last-period)" : HUES[color];

export interface AuthorDrawing extends Plot {
  detail: PlotDetail;
}

export const withDetail = (plot: Plot): AuthorDrawing => ({
  ...plot,
  detail:
    plot.detail ?? plainDetail(t("web.report-builder.table.place"), plot.text),
});

/** A place's group or dates, which say when they can still change. */
export function placeName(
  { places, detail }: AuthorDrawing,
  place: number,
): string {
  const name = places[place] ?? "";
  return detail.unfinished && place === places.length - 1
    ? t("web.charts.valueSoFar", { value: name })
    : name;
}

/** A figure short enough for a scale or a mark. */
export const shortAmount = (value: number, unit: ReportChartUnit): string => {
  const amount = value.toLocaleString(undefined, {
    notation: "compact",
    maximumFractionDigits: 1,
  });
  return unit === "percent" || unit === "share" ? `${amount}%` : amount;
};

/** The words for a mark: its share when that is what it draws. */
export function markText(
  { detail }: AuthorDrawing,
  series: PlotSeries,
  place: number,
): string {
  const value = series.values[place] ?? null;
  if (value === null) return "";
  return series.unit === "share" && detail.share
    ? detail.share(series, place)
    : shortAmount(value, series.unit);
}

/** A part's name, after its number when the chart shows numbers for names. */
export const partName = (
  { label }: PlotSeries,
  at: number,
  numbered: boolean,
): string => (numbered ? `${at + 1} ${label}` : label);
