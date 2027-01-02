import type { Pool, PoolClient } from "pg";
import {
  type SetupChange,
  type SetupHistory,
  setupHistory,
} from "./machine-coverage.ts";

/**
 * When a feed was on, and which mapping of each signal an Admin had approved
 * then (#1737). The feed and its signals hold only what is so now, and the
 * audit trail has each step that led to it, from the first. A restore writes
 * none for the feeds it leaves off, so its own entry, with the time the backup
 * was made, ends what was known before it.
 */
export async function setupOf(
  db: Pool | PoolClient,
  feedId: string,
  signalIds: readonly string[],
): Promise<SetupHistory> {
  const { rows } = await db.query<{
    table_name: string;
    record_id: string;
    at: Date;
    state: string | null;
    heartbeat: number | null;
    mapping: number | null;
    backup: Date | null;
  }>(
    `SELECT table_name, record_id, created_at AS at, after_value ->> 'state' AS state,
            (after_value ->> 'heartbeat_seconds')::integer AS heartbeat,
            CASE WHEN after_value ->> 'approved' = after_value ->> 'mapping'
                  AND after_value ->> 'deleted_at' IS NULL
                 THEN (after_value ->> 'mapping')::integer END AS mapping,
            (after_value ->> 'package_at')::timestamptz AS backup
     FROM audit_entry
     WHERE (table_name = 'machine_feed' AND record_id = $1)
        OR (table_name = 'machine_signal' AND record_id = ANY($2::uuid[]))
        OR table_name = 'restore_completion'
     ORDER BY id`,
    [feedId, signalIds],
  );
  return setupHistory(
    rows.map((row): SetupChange => {
      const at = row.at.getTime();
      if (row.table_name === "machine_feed")
        return {
          of: "feed",
          at,
          on: row.state === "on",
          heartbeat: row.heartbeat,
        };
      return row.table_name === "machine_signal"
        ? { of: "signal", signal: row.record_id, at, mapping: row.mapping }
        : { of: "restore", at, backup: row.backup?.getTime() ?? at };
    }),
  );
}
