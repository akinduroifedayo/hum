import { hueOf } from "./author-words.ts";
import type { PlotSeries } from "./plot-model.ts";

/** The sign beside a series' name: how its mark looks, in its colour. */
export function PlotKey({
  series,
  trend = false,
}: {
  series: PlotSeries;
  /** The thin line through the readings instead of the readings. */
  trend?: boolean;
}) {
  const kind = trend
    ? "is-trend"
    : series.mark === "bar" || series.mark === "slice"
      ? "is-column"
      : series.color === null
        ? "is-previous"
        : "is-line";
  return (
    <span
      className={`author-key ${kind}`}
      style={{ color: hueOf(series) }}
      aria-hidden="true"
    />
  );
}
