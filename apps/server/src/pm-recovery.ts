import {
  type PmMeterInfo,
  type PmRecoveryAnswer,
  type PmRecoveryJob,
  type PmState,
  pmRecoveryRows,
  readPmRowOpenOrder,
  siteToday,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { meterInfoOf, pmShared } from "./pms.ts";

const { readablePmSite } = pmShared;

interface OpenOrderRow {
  id: string;
  code: string;
  status: string;
  pm_cycle_index: number;
  pm_version: number;
  pm_due_on: string | null;
  pm_tolerance_days: number | null;
  pm_due_reading: number | null;
  pm_tolerance_reading: number | null;
  pm_id: string;
  pm_code: string;
  title: string;
  schedule: PmState;
  meter_id: string | null;
}

export async function openJobs(
  db: PoolClient,
  site: string,
  now: Date,
): Promise<PmRecoveryJob[]> {
  const orders = await db.query<OpenOrderRow>(
    `SELECT w.id, w.code, w.status, w.pm_cycle_index, w.pm_version,
       w.pm_due_on::text, w.pm_tolerance_days, w.pm_due_reading,
       w.pm_tolerance_reading, p.id AS pm_id, p.code AS pm_code, p.title,
       p.schedule, v.snapshot->>'meter_id' AS meter_id
     FROM work_order w
     JOIN pm p ON p.id = w.pm_id AND p.site_id = w.site_id
     LEFT JOIN pm_version v ON v.id = w.pm_version_id
     WHERE w.site_id = $1 AND NOT w.pm_cycle_ended AND w.deleted_at IS NULL
       AND w.status NOT IN ('complete', 'closed', 'cancelled')
       AND p.deleted_at IS NULL AND p.schedule IS NOT NULL`,
    [site],
  );
  const meters = new Map<string, PmMeterInfo | null>();
  const jobs: PmRecoveryJob[] = [];
  for (const row of orders.rows) {
    const order = readPmRowOpenOrder(row);
    if (!order) continue;
    const { meter_id } = row;
    if (meter_id !== null && !meters.has(meter_id))
      meters.set(
        meter_id,
        await meterInfoOf(db, { site_id: site, meter_id }, now),
      );
    const meter = meter_id === null ? null : (meters.get(meter_id) ?? null);
    jobs.push({
      source: {
        pmId: row.pm_id,
        code: row.pm_code,
        title: row.title,
        unit: meter?.unit ?? null,
        order,
      },
      state: row.schedule,
      reading: meter?.last_confirmed?.value ?? null,
    });
  }
  return jobs;
}

/** The site's open PM work now, or null when there is no such site. */
export async function pmRecoveryAt(
  db: PoolClient,
  site: string,
  now: Date,
): Promise<PmRecoveryAnswer | null> {
  const found = await db.query<{ time_zone: string }>(
    "SELECT time_zone FROM site WHERE id=$1 AND deleted_at IS NULL",
    [site],
  );
  const zone = found.rows[0]?.time_zone;
  if (!zone) return null;
  const today = siteToday(now, zone);
  return {
    today,
    rows: pmRecoveryRows(await openJobs(db, site, now), today),
  };
}

export async function readPmRecovery(
  pool: Pool,
  person: string,
  site: string,
  now: Date,
): Promise<PmRecoveryAnswer | { error: "not_found" }> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    if (!(await readablePmSite(client, person, site)))
      return { error: "not_found" };
    return (await pmRecoveryAt(client, site, now)) ?? { error: "not_found" };
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
}
