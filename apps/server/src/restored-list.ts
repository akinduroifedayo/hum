import type { OffSinceRestore, RestoredList } from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { mayActOn, personRoles, rolesOf } from "./access.ts";
import type { OffKind, Row } from "./restore-off.ts";

type Db = Pool | PoolClient;

/** Still off, and there to be settled: not at a removed site, nor for someone whose access ended. */
const LEFT = `SELECT o.kind, o.record_id::text AS id, o.kept
  FROM restore_off o
  LEFT JOIN site s ON s.id = o.record_id AND s.deleted_at IS NULL
  LEFT JOIN person p ON p.id = o.record_id AND p.deleted_at IS NULL AND p.access_ended_at IS NULL
  LEFT JOIN agent a ON a.id = p.id
  LEFT JOIN person f ON f.id = a.acts_for_id
  WHERE o.settled_at IS NULL AND f.access_ended_at IS NULL
    AND CASE WHEN o.kind IN ('mail', 'ai') THEN s.id ELSE p.id END IS NOT NULL`;

/** The list a company-level Admin works through; null once it is closed or nothing is left. */
export async function restoredList(db: Db): Promise<RestoredList | null> {
  const { rows } = await db.query<{
    id: string;
    organisation: string;
    made_at: Date;
    finished_at: Date;
    records: string;
    files: string;
    left: Partial<Record<OffKind, number>> | null;
  }>(
    `SELECT r.restore_id::text AS id, o.name AS organisation, r.package_at AS made_at,
       r.restored_at AS finished_at, r.records::text, r.files::text,
       (SELECT jsonb_object_agg(kind, n)
        FROM (SELECT kind, count(*) AS n FROM (${LEFT}) l GROUP BY kind) k) AS left
     FROM restore_completion r CROSS JOIN organisation o
     WHERE r.closed_at IS NULL`,
  );
  const row = rows[0];
  if (!row?.left) return null;
  const { left } = row;
  return {
    id: row.id,
    organisation: row.organisation,
    made_at: row.made_at.toISOString(),
    finished_at: row.finished_at.toISOString(),
    records: Number(row.records),
    files: Number(row.files),
    remaining: {
      agents: left.agent ?? 0,
      invitations: left.invitation ?? 0,
      mail: left.mail ?? 0,
      passwords: left.password ?? 0,
      ai: left.ai ?? 0,
      // Neither exists yet. Each counts its own here when it does.
      webhooks: 0,
      automations: 0,
    },
  };
}

/** False when `id` isn't the restore this install came from. */
export async function closeRestoredList(db: Db, id: string): Promise<boolean> {
  const { rows } = await db.query<{ closed: boolean }>(
    "SELECT hum_close_restored_list($1) AS closed",
    [id],
  );
  return rows[0]?.closed ?? false;
}

/**
 * What one site's screens show as off since the restore, for its Admin. People
 * and agents are those its People page lists. It goes on after the list is
 * closed: what was left off stays off.
 */
export async function offAtSite(
  db: Db,
  actor: string,
  siteId: string,
): Promise<OffSinceRestore | null> {
  const restored = await db.query<{ at: Date }>(
    "SELECT restored_at AS at FROM restore_completion",
  );
  const since = restored.rows[0]?.at;
  if (!since) return null;
  const { rows } = await db.query<{ kind: OffKind; id: string; kept: Row }>(
    `${LEFT} AND (o.kind NOT IN ('mail', 'ai') OR o.record_id = $1) ORDER BY id`,
    [siteId],
  );
  const [mine, theirs] = await Promise.all([
    personRoles(db, actor),
    rolesOf(
      db,
      rows.map(({ id }) => id),
    ),
  ]);
  const listed = (kind: OffKind) =>
    rows.flatMap((row) => {
      const roles = theirs.get(row.id);
      if (row.kind !== kind || !roles) return [];
      const here =
        roles.company !== null ||
        roles.sites.has(siteId) ||
        roles.guestSite === siteId ||
        (kind === "agent" && roles.sites.size === 0 && mayActOn(mine, roles));
      return here ? [row.id] : [];
    });
  const kept = (kind: OffKind) =>
    rows.find((row) => row.kind === kind)?.kept ?? null;
  return {
    since: since.toISOString(),
    agents: listed("agent"),
    invitations: listed("invitation"),
    passwords: listed("password"),
    mail: kept("mail") as OffSinceRestore["mail"],
    ai: kept("ai") as OffSinceRestore["ai"],
  };
}
