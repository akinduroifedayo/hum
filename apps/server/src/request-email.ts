import type { EmailUpdates } from "@hum/session";
import type { Pool, PoolClient } from "pg";

type Db = Pool | PoolClient;

export type SiteCanEmail = (siteId: string) => Promise<boolean>;

export async function emailUpdatesOf(
  db: Db,
  requestIds: readonly string[],
): Promise<Map<string, EmailUpdates>> {
  const states = new Map<string, EmailUpdates>(
    requestIds.map((id) => [id, "none"]),
  );
  if (requestIds.length === 0) return states;
  const { rows } = await db.query<{ request_id: string; stopped: boolean }>(
    `SELECT request_id::text, stopped_at IS NOT NULL AS stopped
     FROM request_email WHERE request_id = ANY($1::uuid[]) AND deleted_at IS NULL`,
    [requestIds],
  );
  for (const row of rows)
    states.set(row.request_id, row.stopped ? "stopped" : "on");
  return states;
}

export async function requestEmailAddress(
  db: Db,
  siteId: string,
  requestId: string,
): Promise<string | null> {
  const { rows } = await db.query<{ address: string }>(
    `SELECT address FROM request_email
     WHERE site_id = $1 AND request_id = $2 AND deleted_at IS NULL`,
    [siteId, requestId],
  );
  return rows[0]?.address ?? null;
}
