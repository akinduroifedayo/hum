// PM rule 10 and DESIGN.md Meters › Forecast (#840). The one place that
// decides whether there is enough span to forecast. The server and every web
// surface call it with the points they hold and the current time, and render
// only its result: the forecast, the no-forecast reason, the 3× check, and the
// readings the chart and average line draw from.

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

/** `readings`: the confirmed readings it measured, oldest first. With no
 * forecast it is empty, so nothing draws. */
export type MeterForecast<P extends ForecastPoint = ForecastPoint> =
  | { average: number; none: null; flagCheck: boolean; readings: P[] }
  | { average: null; none: NoForecast; flagCheck: false; readings: [] };

export type MeterFlag = "lower" | "hours_per_day" | "high_use";

const time = (at: string | Date) => new Date(at).getTime();

/** Average daily use over the confirmed readings in the 30 days up to `at`.
 * The span is measured over confirmed readings only, after the rollover and
 * replacement adjustment: a reset is never an endpoint, and its adjustment
 * carries across the readings around it. No forecast with fewer than two
 * readings, or while they span less than a day. The 3× check runs only on a
 * forecast above zero. */
export function meterForecast<P extends ForecastPoint>(
  points: readonly P[],
  at: string | Date,
): MeterForecast<P> {
  const end = time(at);
  const readings = points.filter(
    (p) => !p.reset && time(p.at) >= end - WINDOW && time(p.at) <= end,
  );
  const first = readings[0];
  const last = readings.at(-1);
  if (!first || !last || first === last)
    return {
      average: null,
      none: "few_readings",
      flagCheck: false,
      readings: [],
    };
  const span = time(last.at) - time(first.at);
  if (span < DAY)
    return {
      average: null,
      none: "short_span",
      flagCheck: false,
      readings: [],
    };
  const use = last.value - first.value - (last.adjustment - first.adjustment);
  const average = (use * DAY) / span;
  return { average, none: null, flagCheck: average > 0, readings };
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
