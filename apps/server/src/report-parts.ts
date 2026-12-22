import {
  type PmComplianceRangeError,
  partUsagePeriod,
  pmComplianceRange,
  pmDay,
  pmIsoDay,
  type ReportDates,
  siteToday,
} from "@hum/session";
import type { Pool } from "pg";
import { pmShared } from "./pms.ts";

const { readablePmSite } = pmShared;

export type PartUsageReportService = ReturnType<
  typeof createPartUsageReportService
>;

interface MovementRow {
  id: string;
  kind: "issue" | "return";
  made_at: string;
  quantity: string;
  part: { id: string; code: string; name: string; stock_unit: string };
  storeroom: { id: string; name: string };
  bin: { id: string; name: string };
  original_issue: { id: string; made_at: string } | null;
  work_order: { id: string; code: string } | null;
  asset: { id: string; code: string | null; name: string } | null;
  cost_centre: string | null;
  pending: boolean;
}

const utc = (column: string) =>
  `to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

/** Every issue and return at a site in a period; a transfer is neither. */
export function createPartUsageReportService({
  pool,
  now = Date.now,
}: {
  pool: Pool;
  now?: () => number;
}) {
  return {
    async read(
      person: string,
      site: string,
      dates: ReportDates,
    ): Promise<
      | {
          as_of: string;
          range: { from: string; to: string; today: string };
          movements: MovementRow[];
        }
      | { error: "not_found" }
      | ({ error: "bad_request" } & PmComplianceRangeError)
    > {
      const clock = new Date(now());
      const client = await pool.connect();
      try {
        await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
        if (!(await readablePmSite(client, person, site)))
          return { error: "not_found" };
        const found = await client.query<{ time_zone: string }>(
          "SELECT time_zone FROM site WHERE id = $1 AND deleted_at IS NULL",
          [site],
        );
        const zone = found.rows[0]?.time_zone;
        if (zone === undefined) return { error: "not_found" };
        const today = siteToday(clock, zone);
        const days = pmComplianceRange(
          dates.kind === "days"
            ? { days: String(dates.days) }
            : { from: dates.from, to: dates.to },
          pmDay(today),
        );
        if ("problem" in days) return { error: "bad_request", ...days };
        const range = {
          from: pmIsoDay(days.from),
          to: pmIsoDay(days.to),
          today,
        };
        const period = partUsagePeriod(range.from, range.to, zone);
        if (!period)
          return { error: "bad_request", field: "from", problem: "not_a_date" };
        const { rows } = await client.query<MovementRow>(
          `SELECT m.id, CASE WHEN m.issue_id IS NULL THEN 'issue' ELSE 'return' END AS kind,
             ${utc("m.made_at")} AS made_at, m.quantity::text, m.cost_centre, m.pending,
             json_build_object('id', p.id, 'code', p.code, 'name', p.name,
               'stock_unit', p.stock_unit) AS part,
             json_build_object('id', r.id, 'name', r.name) AS storeroom,
             json_build_object('id', sb.id, 'name', sb.name) AS bin,
             CASE WHEN i.id IS NOT NULL THEN
               json_build_object('id', i.id, 'made_at', ${utc("i.made_at")}) END AS original_issue,
             CASE WHEN w.id IS NOT NULL THEN
               json_build_object('id', w.id, 'code', w.code) END AS work_order,
             CASE WHEN a.id IS NOT NULL THEN
               json_build_object('id', a.id, 'code', a.code, 'name', a.name) END AS asset
           FROM part_movement m
           JOIN part p ON p.id = m.part_id
           JOIN part_bin b ON b.id = m.part_bin_id
           JOIN storeroom r ON r.id = b.storeroom_id
           JOIN storeroom_bin sb ON sb.id = b.bin_id
           LEFT JOIN part_movement i ON i.id = m.issue_id
           LEFT JOIN work_order w ON w.id = m.work_order_id AND w.site_id = m.site_id
             AND w.deleted_at IS NULL
           LEFT JOIN asset a ON a.id = m.asset_id AND a.site_id = m.site_id
             AND a.deleted_at IS NULL
           WHERE m.site_id = $1 AND m.made_at >= $2 AND m.made_at < $3
           ORDER BY m.made_at DESC, m.id DESC`,
          [site, new Date(period.from), new Date(period.until)],
        );
        return { as_of: clock.toISOString(), range, movements: rows };
      } finally {
        await client.query("ROLLBACK");
        client.release();
      }
    },
  };
}
