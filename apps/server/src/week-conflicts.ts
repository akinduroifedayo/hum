import {
  addDays,
  type PartClaim,
  type PartConflict,
  partConflicts,
  type TimeConflict,
  type TitleBy,
  type WorkOrder,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { mayDo, rolesAt, siteVisibleTo, workOrderVisibleTo } from "./access.ts";
import { withTitleBy } from "./agent-fields.ts";
import { timeConflictsAt } from "./schedule.ts";

export interface WeekConflicts {
  /** People planned on two jobs at once, or who may be. */
  time: TimeConflict[];
  /** Parts more than one job wants, with a job of this week among them. */
  parts: (PartConflict & {
    code: string | null;
    name: string;
    stock_unit: string;
  })[];
  /** Every job named above, so each conflict can link to its source. */
  work_orders: (Pick<
    WorkOrder,
    "id" | "code" | "title" | "status" | "scheduled_day"
  > &
    TitleBy)[];
  people: { id: string; name: string }[];
}

export type WeekConflictsService = ReturnType<
  typeof createWeekConflictsService
>;

/** Competing people and parts in a week (#1704). It reads and changes nothing. */
export function createWeekConflictsService({ pool }: { pool: Pool }) {
  async function read(
    db: PoolClient,
    person: string,
    site: string,
    weekStart: string,
  ): Promise<WeekConflicts | { error: "not_found" }> {
    const visible = await db.query(
      `SELECT 1 FROM site s WHERE s.id = $2 AND ${siteVisibleTo("$1")}`,
      [person, site],
    );
    if (
      !visible.rowCount ||
      !mayDo(await rolesAt(db, person, site), "readSiteRecords")
    )
      return { error: "not_found" };
    const weekEnd = addDays(weekStart, 6);
    const time = await timeConflictsAt(db, site, weekStart, weekEnd);

    // A job the reader may not see adds no claim, name or count.
    const claims = await db.query<PartClaim & { this_week: boolean }>(
      `SELECT r.id AS reservation_id, r.work_order_id, pb.part_id, r.part_bin_id,
              r.requested::float8,
              (r.picked + r.issued - r.issued_from_picks)::float8 AS picked,
              r.reserved::float8, r.shortage::float8,
              coalesce(w.scheduled_day BETWEEN $3 AND $4, false) AS this_week
       FROM work_order_part_reservation r
       JOIN part_bin pb ON pb.id = r.part_bin_id AND pb.deleted_at IS NULL
       JOIN work_order w ON w.id = r.work_order_id
       JOIN site s ON s.id = w.site_id
       WHERE r.site_id = $1 AND r.deleted_at IS NULL
         AND (r.reserved > 0 OR r.shortage > 0)
         AND w.deleted_at IS NULL AND w.status NOT IN ('closed', 'cancelled')
         AND ${workOrderVisibleTo("$2")}
       ORDER BY r.queue_position, r.id`,
      [site, person, weekStart, weekEnd],
    );
    const thisWeek = new Set(
      claims.rows.flatMap((c) => (c.this_week ? [c.work_order_id] : [])),
    );
    const parts = await db.query<{
      part_id: string;
      code: string | null;
      name: string;
      stock_unit: string;
      available: number;
    }>(
      `SELECT p.id AS part_id, p.code, p.name, p.stock_unit,
              (pb.on_hand - pb.reserved)::float8 AS available
       FROM part_bin pb JOIN part p ON p.id = pb.part_id
       WHERE pb.site_id = $1 AND pb.part_id = ANY($2::uuid[])
         AND pb.deleted_at IS NULL`,
      [site, [...new Set(claims.rows.map((c) => c.part_id))]],
    );
    const partOf = new Map(parts.rows.map((part) => [part.part_id, part]));
    const competing = partConflicts(
      claims.rows.map(({ this_week: _, ...claim }) => claim),
      parts.rows,
    ).flatMap((conflict) => {
      const part = partOf.get(conflict.part_id);
      if (!part || !conflict.claims.some((c) => thisWeek.has(c.work_order_id)))
        return [];
      const { code, name, stock_unit } = part;
      return [{ ...conflict, code, name, stock_unit }];
    });

    const jobs = await db.query<WeekConflicts["work_orders"][number]>(
      `SELECT id, code, title, status, scheduled_day::text AS scheduled_day
       FROM work_order WHERE id = ANY($1::uuid[]) ORDER BY scheduled_day, code, id`,
      [
        [
          ...time.flatMap((c) => c.work_order_ids),
          ...competing.flatMap((c) => c.claims.map((l) => l.work_order_id)),
        ],
      ],
    );
    const people = await db.query<{ id: string; name: string }>(
      "SELECT id, name FROM person WHERE id = ANY($1::uuid[]) ORDER BY name, id",
      [time.map((c) => c.person_id)],
    );
    return {
      time,
      parts: competing,
      work_orders: await withTitleBy(db, jobs.rows, (job) => job.id),
      people: people.rows,
    };
  }

  return {
    async conflicts(person: string, site: string, weekStart: string) {
      // One snapshot, so a hold moving meanwhile isn't counted at both jobs.
      const db = await pool.connect();
      try {
        await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
        const answer = await read(db, person, site, weekStart);
        await db.query("COMMIT");
        return answer;
      } catch (err) {
        await db.query("ROLLBACK");
        throw err;
      } finally {
        db.release();
      }
    },
  };
}
