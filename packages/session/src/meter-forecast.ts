// PM rule 10 and DESIGN.md Meters › Forecast. The one place that decides
// whether a meter has a forecast; the server and every web surface call it
// with the confirmed readings they hold and the current time (#840).

const DAY = 86_400_000;
const WINDOW = 30 * DAY;

/** A confirmed reading, or a rollover/replacement (`reset`). `adjustment` is
 * the running rollover/replacement total. */
export interface ForecastPoint {
  at: string | Date;
  value: number;
  adjustment: number;
  reset?: boolean;
}

export type NoForecast = "few_readings" | "short_span";

export type MeterForecast =
  | { average: number; none: null; flagCheck: boolean }
  | { average: null; none: NoForecast; flagCheck: false };

export type MeterFlag = "lower" | "hours_per_day" | "high_use";

const time = (at: string | Date) => new Date(at).getTime();

/** Average daily use over the confirmed readings in the 30 days up to `at`.
 * No forecast with fewer than two, or while they span less than a day. Resets
 * are never endpoints; they carry across in `adjustment`. The 3× check runs
 * only on a forecast above zero. */
export function meterForecast(
  points: readonly ForecastPoint[],
  at: string | Date,
): MeterForecast {
  const end = time(at);
  const window = points.filter(
    (p) => !p.reset && time(p.at) >= end - WINDOW && time(p.at) <= end,
  );
  const first = window[0];
  const last = window.at(-1);
  if (!first || !last || first === last)
    return { average: null, none: "few_readings", flagCheck: false };
  const span = time(last.at) - time(first.at);
  if (span < DAY)
    return { average: null, none: "short_span", flagCheck: false };
  const use = last.value - first.value - (last.adjustment - first.adjustment);
  const average = (use * DAY) / span;
  return { average, none: null, flagCheck: average > 0 };
}

/** The flag a new reading gets against the confirmed readings before it. */
export function meterFlag(
  meter: { kind: string; flag_multiple: number },
  points: readonly ForecastPoint[],
  value: number,
  at: string | Date,
): MeterFlag | null {
  const last = points.at(-1);
  if (value < 0 || (last && value < last.value)) return "lower";
  if (!last || time(at) <= time(last.at)) return null;
  const rate = ((value - last.value) * DAY) / (time(at) - time(last.at));
  if (meter.kind === "hours" && rate > 24) return "hours_per_day";
  const forecast = meterForecast(points, at);
  return forecast.average !== null &&
    forecast.flagCheck &&
    rate > meter.flag_multiple * forecast.average
    ? "high_use"
    : null;
}
