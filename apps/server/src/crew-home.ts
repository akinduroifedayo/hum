import {
  type CrewHomeData,
  type CrewLeads,
  type CrewTimers,
  crewHomeData,
  crewTimersOf,
  hasCrewDuty,
  type PlacedOrder,
  siteToday,
  workOrderOf,
} from "@hum/session";
import type { PoolClient } from "pg";
import { type HeldRoles, heldList, mayDo } from "./access.ts";
import { crewsOf, peopleOf, shiftsOf } from "./schedule.ts";
import { holdsOf, timeOf } from "./work-order-time.ts";

/** Who the site's editors designated to lead each crew. */
export type ReadCrewLeads = (
  db: PoolClient,
  site: string,
) => Promise<CrewLeads[]>;

async function openOrders(
  db: PoolClient,
  site: string,
): Promise<PlacedOrder[]> {
  const { rows } = await db.query<{
    asset_name: string | null;
    location_name: string | null;
  }>(
    `SELECT w.*, w.scheduled_day::text AS scheduled_day,
       a.name AS asset_name, l.name AS location_name
     FROM work_order w
     LEFT JOIN asset a ON a.id = w.asset_id
     LEFT JOIN location l ON l.id =
       CASE WHEN w.asset_id IS NULL THEN w.location_id ELSE a.location_id END
     WHERE w.site_id = $1 AND w.status NOT IN ('closed', 'cancelled')`,
    [site],
  );
  return rows.map((row) => {
    const order = workOrderOf(row);
    if (!order) throw new Error("work_order row does not read as a work order");
    const { asset_name, location_name } = row;
    return { ...order, asset_name, location_name };
  });
}

/** Finished work counts too: a timer left on it means its person isn't Free. */
async function timersOf(
  db: PoolClient,
  site: string,
  people: readonly string[],
  now: Date,
): Promise<CrewTimers> {
  const { rows } = await db.query<{ id: string; status: string }>(
    `SELECT w.id, w.status FROM work_order w WHERE w.id IN (
       SELECT t.work_order_id FROM work_order_time t
       LEFT JOIN work_order_hold h ON h.id = t.hold_id
       WHERE t.site_id = $1 AND t.person_id = ANY($2::uuid[])
         AND t.kind IN ('start', 'stop')
         AND h.end_kind IS DISTINCT FROM 'undone'
       GROUP BY t.work_order_id, t.person_id
       HAVING max(t.started_at) >= coalesce(max(t.ended_at), '-infinity'))
     ORDER BY w.id`,
    [site, people],
  );
  const ids = rows.map((row) => row.id);
  return crewTimersOf(
    rows,
    await timeOf(db, ids),
    await holdsOf(db, ids),
    now.toISOString(),
  );
}

export async function crewHome(
  db: PoolClient,
  site: string,
  person: string,
  held: HeldRoles,
  crewLeads: ReadCrewLeads,
): Promise<CrewHomeData> {
  const now = new Date();
  const zone = await db.query<{ time_zone: string }>(
    "SELECT time_zone FROM site WHERE id = $1",
    [site],
  );
  const time_zone = zone.rows[0]?.time_zone ?? "UTC";
  const roles = heldList(held);
  if (!hasCrewDuty(roles))
    return {
      today: siteToday(now, time_zone),
      mine: null,
      led: [],
      supervised: [],
      attention: [],
      orders: [],
    };
  const crews = await crewsOf(db, site);
  const orders = await openOrders(db, site);
  const worked = await db.query<{ id: string }>(
    `SELECT DISTINCT work_order_id AS id FROM work_order_time
     WHERE site_id = $1 AND person_id = $2`,
    [site, person],
  );
  const watched = new Set([person, ...crews.flatMap((c) => c.member_ids)]);
  return crewHomeData({
    person_id: person,
    roles,
    now,
    time_zone,
    crews,
    leads: await crewLeads(db, site),
    people: await peopleOf(db, site),
    shifts: await shiftsOf(db, site),
    orders,
    holds: await holdsOf(
      db,
      orders.filter((o) => o.status === "on_hold").map((o) => o.id),
    ),
    timers: mayDo(held, "startAndCompleteWork")
      ? await timersOf(db, site, [...watched], now)
      : null,
    worked: new Set(worked.rows.map((row) => row.id)),
  });
}
