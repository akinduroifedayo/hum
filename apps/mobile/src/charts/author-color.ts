import type { HomeChartColor } from "@hum/session";
import { resolvedColors, type Scheme } from "@hum/tokens";

const series = {
  iris: "data-series-1",
  teal: "data-series-2",
  rose: "data-series-3",
} as const;

/** A colour a person can give a chart, as this theme draws it (DESIGN.md, Charts). */
export const authorColor = (color: HomeChartColor, scheme: Scheme): string =>
  resolvedColors(scheme)[series[color]];
