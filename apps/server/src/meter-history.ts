import { type MeterFlag, meterForecast } from "@hum/session";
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
export type Flag = MeterFlag;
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
  /** What the flag was checked against (#842); null before it was stored. */
  flag_multiple: number | null;
  flag_rate: number | null;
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
  flag_multiple: number | null;
  flag_rate: number | null;
}
interface Point {
  sync_seq: string;
  id: string;
  value: number;
  at: Date;
  // Due points shift by new_start - old_final. Usage removes that shift.
  adjustment: number;
  // A rollover or replacement, not a reading: never a forecast endpoint (#840).
  reset: boolean;
}

/** The confirmed points a meter summary carries for `meterForecast` and
 * `meterFlag`: 60 days, so a record dialog that keeps its opening time still
 * has its whole 30-day window after the list refreshes (#840), plus the point
 * in effect when those 60 days start, so a reading anywhere in them has the
 * point it is compared with even before a later reset (#844). That also keeps
 * the last point. `meterForecast` trims to the window itself. */
export function recentConfirmed<P extends { at: Date }>(points: P[], at: Date) {
  const from = at.getTime() - 60 * 86_400_000;
  const start = points.findLastIndex((p) => +p.at <= from);
  return points.slice(Math.max(start, 0));
}

/** A flag stored before 0071 has no multiple. Read the one the meter had when
 * the flag was written: its last audited state before the fact's sync_seq,
 * from the same sequence (#842). */
const checkedMultiple = (fact: string) =>
  `coalesce(${fact}.flag_multiple, CASE WHEN ${fact}.flag IS NOT NULL THEN (
     SELECT (a.after_value->>'flag_multiple')::double precision FROM audit_entry a
     WHERE a.table_name='meter' AND a.record_id=${fact}.meter_id AND a.sync_seq<${fact}.sync_seq
     ORDER BY a.sync_seq DESC LIMIT 1) END) AS flag_multiple`;

/** Called with a shared or write lock on the meter. The two reads see one history. */
export async function readMeterHistory(db: PoolClient, meter: Meter, at: Date) {
  const scope = [meter.site_id, meter.id];
  const { rows: readings } = await db.query<Reading>(
    `SELECT r.sync_seq,r.id,r.value,r.source,r.recorded_at,r.work_order_id,r.created_by,p.name AS actor_name,r.flag,${checkedMultiple("r")},r.flag_rate,
       CASE WHEN r.held THEN 'held' WHEN r.flag IS NULL THEN 'confirmed' ELSE 'flagged' END AS status
     FROM meter_reading r JOIN person p ON p.id::text=r.created_by
     WHERE r.site_id=$1 AND r.meter_id=$2 ORDER BY r.recorded_at,r.sync_seq`,
    scope,
  );
  const { rows: decisions } = await db.query<Decision>(
    `SELECT d.sync_seq,d.id,d.kind,d.reading_id,d.reason,d.created_by,p.name AS actor_name,d.created_at,
            d.effective_at,d.old_final,d.new_start,d.flag,${checkedMultiple("d")},d.flag_rate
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
      if (d.kind === "release")
        Object.assign(reading, {
          flag: d.flag,
          flag_multiple: d.flag_multiple,
          flag_rate: d.flag_rate,
        });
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
        reset: true,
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
        reset: false,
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
  const forecast = meterForecast(points, at);
  return {
    meter,
    readings,
    decisions,
    confirmed: points,
    last_confirmed: points.at(-1) ?? null,
    average_per_day: forecast.average,
    no_forecast: forecast.none,
    rollover_adjustment: adjustment,
  };
}
