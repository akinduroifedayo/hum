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
/** What a flag was checked against when it was set (#840): the last confirmed
 * reading and the forecast then. Stored flags explain themselves from this, so
 * a reading confirmed later never changes the explanation. */
export interface FlagBasis {
  last: Point | null;
  average: number | null;
}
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
  flag_basis?: FlagBasis | null;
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
  // A rollover or replacement, not a reading: never a forecast endpoint (#840).
  reset: boolean;
}

/** The confirmed points a meter summary carries for `meterForecast` and
 * `meterFlag`: always the last one, and 60 days, so a record dialog that keeps
 * its opening time still has its whole 30-day window after the list refreshes
 * (#840). `meterForecast` trims to the window itself. */
export function recentConfirmed<P extends { at: Date }>(points: P[], at: Date) {
  const from = at.getTime() - 60 * 86_400_000;
  return points.filter((p, i) => +p.at >= from || i === points.length - 1);
}

type Status = Map<string, ReadingStatus>;

/** The confirmed readings, with running adjustments, as they stood before
 * `before` (a sync_seq), or now when null. Readings and decisions are
 * insert-only, so the replay is exact. */
function confirmedPoints(
  readings: readonly Reading[],
  initial: Status,
  decisions: readonly Decision[],
  before: bigint | null,
): Point[] {
  const seen = (seq: string) => before === null || BigInt(seq) < before;
  const byId = new Map(readings.map((r) => [r.id, r]));
  const status: Status = new Map();
  for (const r of readings)
    if (seen(r.sync_seq)) status.set(r.id, initial.get(r.id) ?? r.status);
  const points: Point[] = [];
  const afterReset = new Map<string, string>();
  for (const d of decisions) {
    if (!seen(d.sync_seq)) continue;
    const reading = d.reading_id ? byId.get(d.reading_id) : undefined;
    if (reading && status.has(reading.id))
      status.set(
        reading.id,
        d.kind === "void"
          ? "void"
          : d.kind === "release" && d.flag
            ? "flagged"
            : "confirmed",
      );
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
    if (status.get(r.id) === "confirmed")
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
  return points;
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
  const initial: Status = new Map(readings.map((r) => [r.id, r.status]));
  const byId = new Map(readings.map((r) => [r.id, r]));
  // The sync_seq that set each reading's current flag: its insert, or a release.
  const flaggedAt = new Map(readings.map((r) => [r.id, r.sync_seq]));
  for (const d of decisions) {
    const reading = d.reading_id && byId.get(d.reading_id);
    if (!reading) continue;
    if (d.kind === "release") {
      reading.flag = d.flag;
      flaggedAt.set(reading.id, d.sync_seq);
    }
    reading.status =
      d.kind === "void"
        ? "void"
        : d.kind === "release" && d.flag
          ? "flagged"
          : "confirmed";
  }
  const points = confirmedPoints(readings, initial, decisions, null);
  const adjustment = points.at(-1)?.adjustment ?? 0;
  for (const r of readings) {
    if (!r.flag) continue;
    const seq = BigInt(flaggedAt.get(r.id) ?? r.sync_seq);
    const then = confirmedPoints(readings, initial, decisions, seq);
    r.flag_basis = {
      last: then.at(-1) ?? null,
      average: meterForecast(then, r.recorded_at).average,
    };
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
