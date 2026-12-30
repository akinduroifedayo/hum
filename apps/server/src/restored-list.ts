import type { OffSinceRestore, RestoredList } from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { mayActOn, personRoles, rolesOf } from "./access.ts";
import type { OffKind, Row } from "./restore-off.ts";

type Db = Pool | PoolClient;

/**
 * What is still off, once for each live site whose screens show it: mail and AI
 * at their own site, people and agents where the People page lists them
 * (`people.ts` `list`, `agents.ts` `rowsAt`). Nobody whose access ended, and an
 * agent with no role anywhere is at every site.
 */
const LEFT = `SELECT o.kind, o.record_id::text AS id, o.kept, s.id AS site_id, s.code
  FROM restore_off o
  LEFT JOIN person p ON p.id = o.record_id AND p.deleted_at IS NULL AND p.access_ended_at IS NULL
  LEFT JOIN login l ON l.person_id = p.id AND l.deleted_at IS NULL
  LEFT JOIN site_guest g ON g.person_id = p.id
  LEFT JOIN agent a ON a.id = p.id
  LEFT JOIN person f ON f.id = a.acts_for_id
  LEFT JOIN LATERAL (
    SELECT array_agg(m.site_id) AS sites FROM site_member m
    WHERE m.person_id = p.id::text AND m.deleted_at IS NULL AND cardinality(m.roles) > 0) held ON true
  JOIN site s ON s.deleted_at IS NULL AND CASE
    WHEN o.kind IN ('mail', 'ai') THEN s.id = o.record_id
    WHEN coalesce(l.id, a.id) IS NULL OR f.access_ended_at IS NOT NULL THEN false
    ELSE p.company_role IS NOT NULL OR s.id = ANY(held.sites) OR s.id = g.site_id
      OR (a.id IS NOT NULL AND held.sites IS NULL) END
  WHERE o.settled_at IS NULL`;

/**
 * The webhooks a restore switched off, by live site. The webhook itself says so,
 * until its new signing secret or its removal, so none has a `restore_off` row.
 */
const WEBHOOKS_LEFT = `SELECT 'webhook' AS kind, sum(n)::bigint AS n,
    array_agg(site_id ORDER BY code, site_id) AS sites
  FROM (SELECT s.id AS site_id, s.code, count(*) AS n
        FROM webhook w JOIN site s ON s.id = w.site_id AND s.deleted_at IS NULL
        WHERE w.off_reason = 'restore' AND w.deleted_at IS NULL
        GROUP BY s.id, s.code) at_site
  HAVING count(*) > 0`;

/**
 * The rules each live site's list shows as off since the restore, as `set_here`
 * in `automation-rules.ts` tells it. They have no `restore_off` row.
 */
const RULES_LEFT = `SELECT s.id AS site_id, s.code, count(*) AS n
  FROM automation_rule r JOIN site s ON s.id = r.site_id AND s.deleted_at IS NULL
  WHERE r.deleted_at IS NULL AND r.state_seq <= (SELECT base_seq FROM sync_epoch)
  GROUP BY s.id`;

/** The list a company-level Admin works through; null once it is closed or nothing is left. */
export async function restoredList(db: Db): Promise<RestoredList | null> {
  const { rows } = await db.query<{
    id: string;
    organisation: string;
    made_at: Date;
    finished_at: Date;
    records: string;
    files: string;
    left: Partial<
      Record<OffKind | "webhook", { n: number; sites: string[] }>
    > | null;
    rules: { n: number; sites: string[] } | null;
  }>(
    `SELECT r.restore_id::text AS id, o.name AS organisation, r.package_at AS made_at,
       r.restored_at AS finished_at, r.records::text, r.files::text,
       (SELECT jsonb_object_agg(kind, jsonb_build_object('n', n, 'sites', sites))
        FROM (SELECT kind, count(DISTINCT id) AS n,
                array_agg(site_id ORDER BY code, site_id)
                  FILTER (WHERE kind IN ('mail', 'ai')) AS sites
              FROM (${LEFT}) l GROUP BY kind
              UNION ALL ${WEBHOOKS_LEFT}) k) AS left,
       (SELECT jsonb_build_object('n', sum(n), 'sites', array_agg(site_id ORDER BY code, site_id))
        FROM (${RULES_LEFT}) x HAVING count(*) > 0) AS rules
     FROM restore_completion r CROSS JOIN organisation o
     WHERE r.closed_at IS NULL`,
  );
  const row = rows[0];
  if (!row || (!row.left && !row.rules)) return null;
  const left = row.left ?? {};
  const sites = {
    mail: left.mail?.sites ?? [],
    ai: left.ai?.sites ?? [],
    webhooks: left.webhook?.sites ?? [],
    automations: row.rules?.sites ?? [],
  };
  return {
    id: row.id,
    organisation: row.organisation,
    made_at: row.made_at.toISOString(),
    finished_at: row.finished_at.toISOString(),
    records: Number(row.records),
    files: Number(row.files),
    remaining: {
      agents: left.agent?.n ?? 0,
      invitations: left.invitation?.n ?? 0,
      mail: sites.mail.length,
      passwords: left.password?.n ?? 0,
      ai: sites.ai.length,
      webhooks: left.webhook?.n ?? 0,
      automations: row.rules?.n ?? 0,
    },
    sites,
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
    `SELECT kind, id, kept FROM (${LEFT}) l WHERE site_id = $1 ORDER BY id`,
    [siteId],
  );
  const listed = (kind: OffKind) =>
    rows.filter((row) => row.kind === kind).map(({ id }) => id);
  const [mine, roles] = await Promise.all([
    personRoles(db, actor),
    rolesOf(db, listed("agent")),
  ]);
  // One with no role is only for those who may give it one, as in `rowsAt`.
  const agents = listed("agent").filter((id) => {
    const its = roles.get(id);
    return (
      its &&
      (its.company !== null || its.sites.has(siteId) || mayActOn(mine, its))
    );
  });
  const kept = (kind: OffKind) =>
    rows.find((row) => row.kind === kind)?.kept ?? null;
  return {
    since: since.toISOString(),
    agents,
    invitations: listed("invitation"),
    passwords: listed("password"),
    mail: kept("mail") as OffSinceRestore["mail"],
    ai: kept("ai") as OffSinceRestore["ai"],
  };
}
