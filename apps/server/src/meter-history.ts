import type { PoolClient } from "pg";

export interface Meter {
  id: string;
  site_id: string;
  asset_id: string;
  name: string;
  unit: string;
  kind: "hours" | "counter";
  flag_multiple: number;
  created_at: Date;
}
export type Flag = "lower" | "hours_per_day" | "high_use";
export type ReadingStatus = "held" | "flagged" | "confirmed" | "void";
interface Reading {
  sync_seq: string;
  id: string;
  value: number;
  source: string;
  recorded_at: Date;
  created_by: string;
  actor_name: string;
  work_order_id: string | null;
  flag: Flag | null;
  status: ReadingStatus;
}
interface Decision {
  sync_seq: string;
  id: string;
  kind: "confirm" | "release" | "void" | "rollover" | "replacement";
  reading_id: string | null;
  reason: string | null;
  created_by: string;
  actor_name: string;
  created_at: Date;
  effective_at: Date;
  old_final: number | null;
  new_start: number | null;
  flag: Flag | null;
}
interface Point {
  sync_seq: string;
  id: string;
  value: number;
  at: Date;
  // Due points shift by new_start - old_final. Usage removes that shift.
  adjustment: number;
}

const DAY = 86_400_000;
export type NoForecast = "few_readings" | "short_span";
/** PM rule 10: average daily use over the confirmed readings in the last 30 days. */
export function forecast(
  points: Point[],
  at: Date,
): { average: number } | { none: NoForecast } {
  const end = at.getTime();
  const window = points.filter((p) => +p.at >= end - 30 * DAY && +p.at <= end);
  const first = window[0];
  const last = window.at(-1);
  if (!first || !last || first === last) return { none: "few_readings" };
  const span = +last.at - +first.at;
  if (span < DAY) return { none: "short_span" };
  return {
    average:
      ((last.value - first.value - (last.adjustment - first.adjustment)) *
        DAY) /
      span,
  };
}

export function averageUse(points: Point[], at: Date) {
  const f = forecast(points, at);
  return "average" in f ? f.average : null;
}

export function flagReading(
  meter: Meter,
  points: Point[],
  value: number,
  at: Date,
): Flag | null {
  const last = points.at(-1);
  if (value < 0 || (last && value < last.value)) return "lower";
  if (!last || +at <= +last.at) return null;
  const rate = ((value - last.value) * DAY) / (+at - +last.at);
  if (meter.kind === "hours" && rate > 24) return "hours_per_day";
  const average = averageUse(points, at);
  return average !== null && average > 0 && rate > meter.flag_multiple * average
    ? "high_use"
    : null;
}

/** Called with a shared or write lock on the meter. The two reads see one history. */
export async function readMeterHistory(db: PoolClient, meter: Meter, at: Date) {
  const scope = [meter.site_id, meter.id];
  const { rows: readings } = await db.query<Reading>(
    `SELECT r.sync_seq,r.id,r.value,r.source,r.recorded_at,r.work_order_id,r.created_by,p.name AS actor_name,r.flag,
       CASE WHEN r.held THEN 'held' WHEN r.flag IS NULL THEN 'confirmed' ELSE 'flagged' END AS status
     FROM meter_reading r JOIN person p ON p.id::text=r.created_by
     WHERE r.site_id=$1 AND r.meter_id=$2 ORDER BY r.recorded_at,r.sync_seq`,
    scope,
  );
  const { rows: decisions } = await db.query<Decision>(
    `SELECT d.sync_seq,d.id,d.kind,d.reading_id,d.reason,d.created_by,p.name AS actor_name,d.created_at,
            d.effective_at,d.old_final,d.new_start,d.flag
     FROM meter_decision d JOIN person p ON p.id::text=d.created_by
     WHERE d.site_id=$1 AND d.meter_id=$2 ORDER BY d.sync_seq`,
    scope,
  );
  const byId = new Map(readings.map((r) => [r.id, r]));
  const points: Point[] = [];
  const afterReset = new Map<string, string>();
  for (const d of decisions) {
    const reading = d.reading_id && byId.get(d.reading_id);
    if (reading) {
      if (d.kind === "release") reading.flag = d.flag;
      reading.status =
        d.kind === "void"
          ? "void"
          : d.kind === "release" && d.flag
            ? "flagged"
            : "confirmed";
    }
    if (d.new_start !== null && d.old_final !== null) {
      points.push({
        sync_seq: d.sync_seq,
        id: d.id,
        at: d.effective_at,
        value: d.new_start,
        adjustment: d.new_start - d.old_final,
      });
      if (reading && +reading.recorded_at === +d.effective_at)
        afterReset.set(reading.id, d.sync_seq);
    }
  }
  for (const r of readings) {
    if (r.status === "confirmed")
      points.push({
        sync_seq: afterReset.get(r.id) ?? r.sync_seq,
        id: r.id,
        at: r.recorded_at,
        value: r.value,
        adjustment: 0,
      });
  }
  // At equal device times use insertion order, with the checked new-dial reading just after its reset.
  points.sort(
    (a, b) => +a.at - +b.at || Number(BigInt(a.sync_seq) - BigInt(b.sync_seq)),
  );
  let adjustment = 0;
  for (const p of points) {
    adjustment += p.adjustment;
    p.adjustment = adjustment;
  }
  const rate = forecast(points, at);
  return {
    meter,
    readings,
    decisions,
    confirmed: points,
    last_confirmed: points.at(-1) ?? null,
    average_per_day: "average" in rate ? rate.average : null,
    no_forecast: "none" in rate ? rate.none : null,
    rollover_adjustment: adjustment,
  };
}
