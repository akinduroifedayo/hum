import {
  OTHER_KEY,
  type PartUsed,
  type SimilarFix,
  timeSheet,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { workOrderVisibleTo } from "./access.ts";
import { withTitleBy } from "./agent-fields.ts";
import { workOrderStockPartRows } from "./part-cost.ts";
import { holdsOf, timeOf } from "./work-order-time.ts";

const MAX_FIXES = 3;

/**
 * SQL: when work order `w` was completed. Work imported as Closed has the old
 * system's day, or `-infinity` when its file gave none: nothing says what it
 * came before or after.
 */
const completedAt = (w: string) => `coalesce(
  (SELECT least(coalesce(e.made_at, e.created_at), e.created_at)
   FROM work_order_event e
   WHERE e.work_order_id = ${w}.id AND e.kind = 'moved' AND e.to_status = 'complete'
   ORDER BY e.created_at DESC, e.id DESC LIMIT 1),
  (SELECT coalesce(coalesce(i.completed_on, i.closed_on)::timestamp AT TIME ZONE z.time_zone,
                   '-infinity')
   FROM work_order_import i JOIN site z ON z.id = i.site_id
   WHERE i.work_order_id = ${w}.id AND i.status = 'closed'),
  ${w}.status_since)`;

/** SQL: a detail of `w`'s old record, each line's own once. */
export const importedText = (
  w: string,
  field: "problem" | "cause" | "remedy",
) =>
  `(SELECT string_agg(said.text, '; ' ORDER BY said.at) FROM (
     SELECT line ->> '${field}' AS text, min(n) AS at FROM work_order_import i,
       jsonb_array_elements(i.history) WITH ORDINALITY AS h (line, n)
     WHERE i.work_order_id = ${w}.id AND btrim(line ->> '${field}') <> ''
     GROUP BY 1) said)`;

/**
 * SQL: whether `w` is on `o`'s own asset with the same specific recorded
 * problem (`recordedProblem`). `$3` is the key of `Other`.
 */
const SAME_PROBLEM = `(w.asset_id = o.asset_id AND c.problem ->> 'key' = own_c.problem ->> 'key'
  AND own_c.problem ->> 'key' <> $3) IS TRUE`;

interface Row {
  id: string;
  code: string;
  problem: string | null;
  title: string;
  cause: string | null;
  remedy: string | null;
  parts_used: PartUsed[] | null;
  completed_at: Date;
  asset_code: string | null;
  asset_name: string | null;
  other: boolean;
  same_problem: boolean;
}

async function stockUsed(
  db: Pool | PoolClient,
  ids: readonly string[],
): Promise<Map<string, SimilarFix["parts"]>> {
  const used = new Map<string, Map<string, number>>();
  for (const line of await workOrderStockPartRows(db, ids)) {
    const parts = used.get(line.work_order_id) ?? new Map<string, number>();
    used.set(line.work_order_id, parts);
    const change = line.returned ? -line.quantity : line.quantity;
    parts.set(line.name, (parts.get(line.name) ?? 0) + change);
  }
  return new Map(
    [...used].map(([id, parts]) => [
      id,
      [...parts]
        .map(([name, sum]) => ({
          name,
          quantity: Math.round(sum * 1000) / 1000,
        }))
        .filter((part) => part.quantity > 0),
    ]),
  );
}

/** The list, and which of it the order put first for the same recorded problem. */
export interface RankedFixes {
  fixes: SimilarFix[];
  same_problem: string[];
}

/**
 * Up to three earlier finished work orders most like this one (AI rule 14):
 * its own asset first, then others of the type at its site; in each, the same
 * work type first, then the newest. On its own asset, work with the same
 * recorded problem comes before both. `compareFixes` is this order for phones.
 * Work on a location matches that location, whatever the problem.
 * Imported work with no closing day is left out, and has no earlier work itself.
 * The caller has checked that the person may read the work order. A guest gets
 * only work assigned to them, and only their own time on it.
 */
export async function readRankedFixes(
  db: Pool | PoolClient,
  personId: string,
  workOrderId: string,
  { guest, now }: { guest: boolean; now: number },
): Promise<RankedFixes> {
  const found = await db.query<Row>(
    `SELECT w.id, w.code, coalesce(c.problem ->> 'text', ${importedText("w", "problem")}) AS problem, w.title,
            coalesce(c.cause ->> 'text', ${importedText("w", "cause")}) AS cause,
            coalesce(c.remedy ->> 'text', ${importedText("w", "remedy")}) AS remedy, c.parts_used,
            done.at AS completed_at, a.code AS asset_code, a.name AS asset_name,
            w.asset_id IS DISTINCT FROM o.asset_id AS other,
            ${SAME_PROBLEM} AS same_problem
     FROM work_order o
     JOIN site s ON s.id = o.site_id
     CROSS JOIN LATERAL (
       SELECT array_agg(near.id) AS assets
       FROM asset mine JOIN asset near ON near.id = mine.id
         OR (near.asset_type_id = mine.asset_type_id AND near.site_id = o.site_id
             AND near.deleted_at IS NULL)
       WHERE mine.id = o.asset_id
     ) alike
     CROSS JOIN LATERAL (SELECT ${completedAt("o")} AS at) own
     JOIN work_order w ON w.site_id = o.site_id AND w.id <> o.id
       AND (w.asset_id = ANY(alike.assets)
            OR (o.asset_id IS NULL AND w.asset_id IS NULL AND w.location_id = o.location_id))
     CROSS JOIN LATERAL (SELECT ${completedAt("w")} AS at) done
     LEFT JOIN asset a ON a.id = w.asset_id
     LEFT JOIN work_order_closeout c ON c.id = w.id AND c.deleted_at IS NULL
     LEFT JOIN work_order_closeout own_c ON own_c.id = o.id AND own_c.deleted_at IS NULL
     WHERE o.id = $2::uuid AND w.status IN ('complete', 'closed') AND w.deleted_at IS NULL
       AND ${workOrderVisibleTo("$1")}
       AND done.at > '-infinity'
       AND (o.status NOT IN ('complete', 'closed') OR (done.at, w.id) < (own.at, o.id))
     ORDER BY other, same_problem DESC,
       (w.work_type = o.work_type) DESC, done.at DESC, w.id DESC
     LIMIT ${MAX_FIXES}`,
    [personId, workOrderId, OTHER_KEY],
  );
  const rows = await withTitleBy(db, found.rows, ({ id }) => id);
  const ids = rows.map((row) => row.id);
  if (ids.length === 0) return { fixes: [], same_problem: [] };
  const [time, holds, stock] = await Promise.all([
    timeOf(db, ids, guest ? personId : undefined),
    holdsOf(db, ids),
    guest ? new Map<string, SimilarFix["parts"]>() : stockUsed(db, ids),
  ]);
  const at = new Date(now).toISOString();
  const fixes = rows.map((row) => ({
    id: row.id,
    code: row.code,
    problem: row.problem ?? row.title,
    ...(row.problem === null && row.title_by
      ? { problem_by: row.title_by }
      : {}),
    cause: row.cause,
    remedy: row.remedy,
    parts: row.parts_used?.length
      ? row.parts_used.map(({ name, quantity }) => ({ name, quantity }))
      : (stock.get(row.id) ?? []),
    worked_ms: timeSheet(
      time.filter((entry) => entry.work_order_id === row.id),
      holds.filter((hold) => hold.work_order_id === row.id),
      at,
    ).worked_ms,
    completed_at: row.completed_at.toISOString(),
    other_asset:
      row.other && row.asset_name !== null
        ? { code: row.asset_code, name: row.asset_name }
        : null,
  }));
  return {
    fixes,
    same_problem: rows.filter((row) => row.same_problem).map(({ id }) => id),
  };
}

/** `readRankedFixes`, for a reader who needs only the list. */
export const readSimilarFixes = async (
  ...ask: Parameters<typeof readRankedFixes>
): Promise<SimilarFix[]> => (await readRankedFixes(...ask)).fixes;

/**
 * A mark of every record an answer about these fixes comes from: who the person
 * is and what they may see, the work with its close-outs, time, holds and
 * stock, the site's AI setting and the manuals. The same mark twice means none
 * of it was changed, removed or put out of reach in between, so what was read
 * between the two still stands. One statement, so it is all as of one moment.
 */
export async function markOf(
  db: Pool | PoolClient,
  personId: string,
  workOrderIds: readonly string[],
  documentIds: readonly string[],
): Promise<string> {
  const rows = (from: string, where: string) =>
    `(SELECT string_agg(r.ctid::text || r.xmin::text, ' ' ORDER BY r.ctid) FROM ${from} r WHERE ${where})`;
  const { rows: found } = await db.query<{ mark: string }>(
    `WITH RECURSIVE work AS (SELECT * FROM work_order WHERE id = ANY($2::uuid[])),
       up AS (
         SELECT a.id, a.parent_id FROM asset a JOIN work ON work.asset_id = a.id
         UNION SELECT p.id, p.parent_id FROM up JOIN asset p ON p.id = up.parent_id)
     SELECT jsonb_build_array(
       -- A guest's access ends by the clock, with no record changed.
       (SELECT jsonb_agg(w.id ORDER BY w.id) FROM work w JOIN site s ON s.id = w.site_id
        WHERE w.deleted_at IS NULL AND ${workOrderVisibleTo("$1")}),
       ${rows("person", "r.id = $1::uuid")},
       ${rows("login", "r.person_id = $1::uuid")},
       ${rows("site_guest", "r.person_id = $1::uuid")},
       ${rows("site_member", "r.person_id = ($1::uuid)::text")},
       ${rows("site", "r.id IN (SELECT site_id FROM work)")},
       ${rows("site_ai_setting", "r.site_id IN (SELECT site_id FROM work)")},
       ${rows("work_order", "r.id = ANY($2::uuid[])")},
       ${rows("work_order_closeout", "r.id = ANY($2::uuid[])")},
       ${rows("work_order_import", "r.work_order_id = ANY($2::uuid[])")},
       ${rows("work_order_time", "r.work_order_id = ANY($2::uuid[])")},
       ${rows("work_order_hold", "r.work_order_id = ANY($2::uuid[])")},
       ${rows("part_movement", "r.work_order_id = ANY($2::uuid[])")},
       ${rows("asset", "r.id IN (SELECT id FROM up)")},
       ${rows("document", "r.id = ANY($3::uuid[])")},
       ${rows("document_version", "r.document_id = ANY($3::uuid[])")}
     )::text AS mark`,
    [personId, workOrderIds, documentIds],
  );
  return found[0]?.mark ?? "";
}
