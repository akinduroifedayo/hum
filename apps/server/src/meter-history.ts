import { foldMeterHistory, type MeterFlag } from "@hum/session";
import type { Pool, PoolClient } from "pg";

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
/** A flag stored before 0071 has no multiple. Read the one the meter had when
 * the flag was written: its last audited state before the fact's sync_seq,
 * from the same sequence (#842). */
const checkedMultiple = (fact: string) =>
  `coalesce(${fact}.flag_multiple, CASE WHEN ${fact}.flag IS NOT NULL THEN (
     SELECT (a.after_value->>'flag_multiple')::double precision FROM audit_entry a
     WHERE a.table_name='meter' AND a.record_id=${fact}.meter_id AND a.sync_seq<${fact}.sync_seq
     ORDER BY a.sync_seq DESC LIMIT 1) END) AS flag_multiple`;

/** Called with a shared or write lock on the meter. The two reads see one history. */
export async function readMeterHistory(
  db: Pool | PoolClient,
  meter: Meter,
  at: Date,
) {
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
  return { meter, decisions, ...foldMeterHistory(readings, decisions, at) };
}
