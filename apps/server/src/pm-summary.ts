import { withActor } from "@hum/db";
import { localClock } from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { wallInstant } from "./due-work.ts";
import { emitEvent } from "./events.ts";

/**
 * The daily PM summary (#524): a site's Planners get one notification a day
 * that sums up the PM work orders Hum created, instead of one each.
 *
 * Every minute the sweep looks at each live site. Once the site's clock is
 * past today's `SUMMARY_CLOCK` (the earliest instant it reads it, by
 * `wallInstant`) and the site has no summary for today, it takes the
 * `pm_work_order_created` events there dated before that instant whose
 * work order no earlier summary names, and writes one
 * `pm_work_orders_summary` event naming them all. With none, it writes
 * nothing. So an order Hum made in the afternoon is in the next morning's.
 *
 * Covered orders are found by id, not by a time window: an order whose
 * transaction commits after a summary is written, though dated before it,
 * is in the next day's. Once only, across restarts and server processes,
 * comes from the event list itself: one summary per site day, written
 * under a lock per site. No new table.
 */

export const SYSTEM_PM_SUMMARY = "system:pm-summary";

/** The site's wall clock at which the day's summary goes out. */
export const SUMMARY_CLOCK = "06:00";

type Db = Pool | PoolClient;

async function summarised(db: Db, siteId: string, day: string) {
  const res = await db.query(
    `SELECT 1 FROM hum_event
     WHERE kind = 'pm_work_orders_summary' AND site_id = $1 AND record_id = $1
       AND payload->>'day' = $2`,
    [siteId, day],
  );
  return (res.rowCount ?? 0) > 0;
}

/** The site's PM work orders made before `before` that no summary names, oldest first. */
async function uncovered(
  db: Db,
  siteId: string,
  before: Date,
): Promise<string[]> {
  const res = await db.query<{ id: string }>(
    `SELECT e.record_id::text AS id FROM hum_event e
     WHERE e.kind = 'pm_work_order_created' AND e.site_id = $1 AND e.created_at < $2
       AND NOT EXISTS (
         SELECT 1 FROM hum_event s
         WHERE s.kind = 'pm_work_orders_summary' AND s.site_id = $1 AND s.record_id = $1
           AND s.payload->'work_order_ids' ? e.record_id::text)
     GROUP BY e.record_id
     ORDER BY min(e.created_at), e.record_id`,
    [siteId, before],
  );
  return res.rows.map((r) => r.id);
}

async function summarise(
  pool: Pool,
  siteId: string,
  day: string,
  cutoff: Date,
  now: Date,
): Promise<boolean> {
  // Most minutes there is nothing to do: look before taking the lock.
  if (
    (await summarised(pool, siteId, day)) ||
    (await uncovered(pool, siteId, cutoff)).length === 0
  )
    return false;
  return withActor(pool, SYSTEM_PM_SUMMARY, async (tx) => {
    await tx.client.query("SELECT set_config('hum.source', 'hum', true)");
    // One sweep at a time per site, across server processes; read again
    // under the lock, so a summary another server just wrote counts.
    await tx.client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended('pm_summary:' || $1, 0))",
      [siteId],
    );
    if (await summarised(tx.client, siteId, day)) return false;
    const ids = await uncovered(tx.client, siteId, cutoff);
    if (ids.length === 0) return false;
    await emitEvent(tx, {
      kind: "pm_work_orders_summary",
      siteId,
      recordId: siteId,
      at: now,
      payload: { day, work_order_ids: ids },
    });
    return true;
  });
}

/** Writes each live site's summary for today once it is due. Returns how many it wrote. */
export async function sweepPmSummaries(pool: Pool, now: Date): Promise<number> {
  const sites = await pool.query<{ id: string; time_zone: string }>(
    "SELECT id, time_zone FROM site WHERE deleted_at IS NULL ORDER BY id",
  );
  let written = 0;
  for (const site of sites.rows) {
    const { day } = localClock(now, site.time_zone);
    const cutoff = wallInstant(`${day} ${SUMMARY_CLOCK}`, site.time_zone);
    if (now.getTime() < cutoff.getTime()) continue;
    if (await summarise(pool, site.id, day, cutoff, now)) written += 1;
  }
  return written;
}
