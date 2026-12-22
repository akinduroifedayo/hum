import {
  openingBacklogView,
  type Shortage,
  type ShortageBoard,
  type ShortageKit,
  siteToday,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { mayDo, workOrderVisibleTo } from "./access.ts";
import { readSnapshot } from "./backlog.ts";
import { readSitePickList } from "./part-reservation-store.ts";
import { pmShared } from "./pms.ts";
import type { PurchasingService } from "./purchasing.ts";

const NOT_FOUND = { error: "not_found" } as const;
const ROLE_REFUSED = { error: "role_refused" } as const;

export type ShortagesService = ReturnType<typeof createShortagesService>;

/**
 * Parts below their minimum, and parts a job the reader may see still lacks. A
 * job they may not see adds no row, name or count. A minimum is enough here;
 * `part_stock_below_minimum` also needs a maximum, to suggest a purchase.
 */
async function readShortages(
  db: PoolClient,
  site: string,
  person: string,
): Promise<Shortage[]> {
  const { rows } = await db.query<Shortage>(
    `WITH work AS (
       SELECT w.id, w.code, w.title, w.status, w.scheduled_day, w.pm_unplaced_parts
       FROM work_order w JOIN site s ON s.id = w.site_id
       WHERE w.site_id = $1 AND w.deleted_at IS NULL
         AND w.status NOT IN ('closed', 'cancelled') AND ${workOrderVisibleTo("$2")}
     ), placed AS (
       SELECT res.work_order_id, pb.part_id, pb.storeroom_id,
              sum(res.requested) AS requested, sum(res.shortage) AS units
       FROM work_order_part_reservation res
       JOIN work ON work.id = res.work_order_id
       JOIN part_bin pb ON pb.id = res.part_bin_id AND pb.deleted_at IS NULL
       WHERE res.site_id = $1 AND res.deleted_at IS NULL
       GROUP BY res.work_order_id, pb.part_id, pb.storeroom_id
     ), planned AS (
       SELECT work.id AS work_order_id, (need->>'part_id')::uuid AS part_id,
              sum((need->>'quantity')::numeric) AS units
       FROM work CROSS JOIN LATERAL jsonb_array_elements(work.pm_unplaced_parts) need
       WHERE need->>'part_id' IS NOT NULL
       GROUP BY 1, 2
     ), needs AS (
       SELECT work_order_id, part_id, storeroom_id, units FROM placed WHERE units > 0
       UNION ALL
       SELECT n.work_order_id, n.part_id, NULL::uuid, n.units - coalesce(sum(p.requested), 0)
       FROM planned n
       LEFT JOIN placed p ON p.work_order_id = n.work_order_id AND p.part_id = n.part_id
       GROUP BY n.work_order_id, n.part_id, n.units
       HAVING n.units > coalesce(sum(p.requested), 0)
     ), low AS (
       SELECT t.part_id, t.storeroom_id
       FROM part_stock_target t
       JOIN storeroom r ON r.id = t.storeroom_id AND r.deleted_at IS NULL
       JOIN part_bin pb ON pb.site_id = t.site_id AND pb.part_id = t.part_id
         AND pb.storeroom_id = t.storeroom_id AND pb.deleted_at IS NULL
       JOIN storeroom_bin b ON b.id = pb.bin_id AND b.deleted_at IS NULL
       WHERE t.site_id = $1 AND t.minimum IS NOT NULL
       GROUP BY t.id
       HAVING sum(pb.on_hand - pb.reserved) < t.minimum
     ), short AS (
       SELECT part_id, storeroom_id FROM needs
       UNION
       SELECT part_id, storeroom_id FROM low
     )
     SELECT CASE
              WHEN stock.on_hand <= 0 THEN 'stockout'
              WHEN EXISTS (SELECT 1 FROM low WHERE low.part_id = short.part_id
                AND low.storeroom_id = short.storeroom_id) THEN 'low_stock'
              ELSE 'job_short'
            END AS kind,
            jsonb_build_object('id', p.id, 'code', p.code, 'name', p.name,
              'stock_unit', p.stock_unit) AS part,
            CASE WHEN r.id IS NOT NULL
              THEN jsonb_build_object('id', r.id, 'name', r.name) END AS storeroom,
            stock.bins, stock.on_hand::float8 AS on_hand,
            stock.available::float8 AS available, stock.on_order::float8 AS on_order,
            t.minimum::float8 AS minimum, lacking.jobs
     FROM short
     JOIN part p ON p.id = short.part_id AND p.deleted_at IS NULL
     LEFT JOIN storeroom r ON r.id = short.storeroom_id
     LEFT JOIN part_stock_target t ON t.site_id = $1
       AND t.part_id = short.part_id AND t.storeroom_id = short.storeroom_id
     CROSS JOIN LATERAL (
       SELECT coalesce(sum(pb.on_hand), 0) AS on_hand,
              coalesce(sum(pb.on_hand - pb.reserved), 0) AS available,
              coalesce(sum(pb.on_order), 0) AS on_order,
              coalesce(jsonb_agg(b.name ORDER BY lower(b.name), b.id), '[]'::jsonb) AS bins
       FROM part_bin pb JOIN storeroom_bin b ON b.id = pb.bin_id AND b.deleted_at IS NULL
       WHERE pb.site_id = $1 AND pb.part_id = short.part_id AND pb.deleted_at IS NULL
         AND (short.storeroom_id IS NULL OR pb.storeroom_id = short.storeroom_id)
     ) stock
     CROSS JOIN LATERAL (
       SELECT coalesce(jsonb_agg(jsonb_build_object('id', work.id, 'code', work.code,
                'title', work.title, 'status', work.status,
                'scheduled_day', work.scheduled_day, 'units', needs.units)
                ORDER BY work.scheduled_day NULLS LAST, work.code, work.id), '[]'::jsonb) AS jobs
       FROM needs JOIN work ON work.id = needs.work_order_id
       WHERE needs.part_id = short.part_id
         AND needs.storeroom_id IS NOT DISTINCT FROM short.storeroom_id
     ) lacking
     ORDER BY p.name, r.name, p.id, r.id`,
    [site, person],
  );
  return rows;
}

async function readKits(
  db: PoolClient,
  site: string,
  person: string,
  today: string,
): Promise<ShortageKit[] | null> {
  const list = await readSitePickList(db, person, site);
  if ("error" in list) return null;
  return list.items.flatMap((item) => {
    const { work_order_id, code, title, status, scheduled_day } = item;
    const lines = item.reservations.filter((line) => line.reserved > 0).length;
    if (
      lines === 0 ||
      status === "complete" ||
      scheduled_day === null ||
      scheduled_day > today
    )
      return [];
    const short = item.reservations.filter((line) => line.shortage > 0).length;
    return [
      { work_order_id, code, title, status, scheduled_day, lines, short },
    ];
  });
}

export function createShortagesService({
  pool,
  purchasing,
  now = () => new Date(),
}: {
  pool: Pool;
  /** Without it, deliveries are withheld. */
  purchasing?: PurchasingService | undefined;
  now?: () => Date;
}) {
  return {
    async read(person: string, site: string) {
      const at = now();
      const incoming = await purchasing?.incomingDeliveries(person, site);
      const deliveries =
        incoming && "deliveries" in incoming ? incoming.deliveries : null;
      const data = await readSnapshot(pool, async (db) => {
        const held = await pmShared.readablePmSite(db, person, site);
        if (!held) return NOT_FOUND;
        if (!mayDo(held, "kitPartReservations")) return ROLE_REFUSED;
        const {
          rows: [place],
        } = await db.query<{ time_zone: string }>(
          "SELECT time_zone FROM site WHERE id = $1",
          [site],
        );
        if (!place) return NOT_FOUND;
        const today = siteToday(at, place.time_zone);
        const kits = await readKits(db, site, person, today);
        if (!kits) return NOT_FOUND;
        const shortages = await readShortages(db, site, person);
        return { today, shortages, kits, deliveries } satisfies ShortageBoard;
      });
      if ("error" in data) return data;
      return {
        site_id: site,
        as_of: at.toISOString(),
        filters: openingBacklogView.filters,
        data,
      };
    },
  };
}
