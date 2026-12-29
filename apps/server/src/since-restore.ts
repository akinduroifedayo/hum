import type { Pool, PoolClient } from "pg";

/**
 * The restore this install came from (#1487), so the server's own sweeps tell
 * nobody about what was already so then (Event rules 5). `entry` is the audit
 * entry the restore added last: a record's later entries are what people and
 * Hum changed since. Null on an install that was never restored.
 */
export interface Restored {
  at: Date;
  entry: string;
}

export async function restoredFrom(
  db: Pool | PoolClient,
): Promise<Restored | null> {
  const { rows } = await db.query<Restored>(
    `SELECT r.restored_at AS at, a.id::text AS entry
     FROM restore_completion r
     JOIN audit_entry a ON a.table_name = 'restore_completion' AND a.record_id = r.restore_id`,
  );
  return rows[0] ?? null;
}
