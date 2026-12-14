import {
  type PmMeterInfo,
  siteToday,
  type WeekPm,
  type WorkOrder,
  weekPms,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { mayDo, rolesAt, siteVisibleTo } from "./access.ts";
import { meterInfoOf } from "./pms.ts";
import { workOrdersAt } from "./work-orders.ts";

type Db = Pool | PoolClient;

const DONE = new Set(["complete", "closed", "cancelled"]);

/**
 * The week's PMs (#533) at the site's day `now`. An open meter order reads
 * the meter of the PM version that made it, as `pm_meter_unit` does: it keeps
 * that meter after the PM moves to another.
 */
export async function weekPmsAt(
  db: Db,
  siteId: string,
  weekStart: string,
  orders: readonly WorkOrder[],
  now: Date,
): Promise<WeekPm[]> {
  const site = await db.query<{ time_zone: string }>(
    "SELECT time_zone FROM site WHERE id = $1",
    [siteId],
  );
  const zone = site.rows[0]?.time_zone;
  if (!zone) return [];
  const open = orders.filter((o) => o.pm_meter && !DONE.has(o.status));
  const meters = new Map<string, PmMeterInfo>();
  if (open.length > 0) {
    const found = await db.query<{ id: string; meter_id: string | null }>(
      `SELECT w.id, v.snapshot ->> 'meter_id' AS meter_id
         FROM work_order w JOIN pm_version v ON v.id = w.pm_version_id
        WHERE w.site_id = $1 AND w.id = ANY($2::uuid[])`,
      [siteId, open.map((o) => o.id)],
    );
    const infos = new Map<string, PmMeterInfo | null>();
    for (const { id, meter_id } of found.rows) {
      if (!meter_id) continue;
      if (!infos.has(meter_id))
        infos.set(
          meter_id,
          await meterInfoOf(db, { site_id: siteId, meter_id }, now),
        );
      const info = infos.get(meter_id);
      if (info) meters.set(id, info);
    }
  }
  return weekPms({
    weekStart,
    today: siteToday(now, zone),
    orders,
    meters,
  });
}

export type WeekPmsService = ReturnType<typeof createWeekPmsService>;

/** The week's PMs for anyone who reads the site's records, AI on or off. */
export function createWeekPmsService({
  pool,
  now = Date.now,
}: {
  pool: Pool;
  /** The server's clock, for today at the site and the meter forecasts. */
  now?: () => number;
}) {
  return {
    async weekPms(
      person: string,
      site: string,
      weekStart: string,
    ): Promise<{ pms: WeekPm[] } | { error: "not_found" }> {
      const visible = await pool.query(
        `SELECT 1 FROM site s WHERE s.id = $2 AND ${siteVisibleTo("$1")}`,
        [person, site],
      );
      if (!visible.rowCount) return { error: "not_found" };
      if (!mayDo(await rolesAt(pool, person, site), "readSiteRecords"))
        return { error: "not_found" };
      const orders = await workOrdersAt(pool, site);
      return {
        pms: await weekPmsAt(pool, site, weekStart, orders, new Date(now())),
      };
    },
  };
}
