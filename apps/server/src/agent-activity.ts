import {
  type AgentActivity,
  type AgentActivityItem,
  type AgentActivityOutcome,
  type AgentProposalField,
  isAgentProposalField,
  type ProposalOutcome,
  sortProposalFields,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { heldAt, mayDo, type PersonRoles } from "./access.ts";

type Db = Pool | PoolClient;

const RECENT = 10;

/** Where the viewer reads site records, and where they could decide a create. */
function readerSites(viewer: PersonRoles) {
  const company = heldAt(viewer, null);
  const sites = [...viewer.sites.keys()];
  return {
    all: mayDo(company, "readSiteRecords"),
    read: sites.filter((s) => mayDo(heldAt(viewer, s), "readSiteRecords")),
    allCreates: mayDo(company, "planWorkOrders"),
    creates: sites.filter((s) => mayDo(heldAt(viewer, s), "planWorkOrders")),
  };
}

function fieldsOf(keys: readonly string[]): AgentProposalField[] {
  return sortProposalFields(keys.filter(isAgentProposalField));
}

function outcomeOf(row: {
  status: string;
  outcomes: Record<string, ProposalOutcome> | null;
  by_name: string | null;
}): AgentActivityOutcome | null {
  switch (row.status) {
    case "confirmed":
      return {
        state: Object.values(row.outcomes ?? {}).some((o) => o !== "unchanged")
          ? "edited"
          : "confirmed",
        by_name: row.by_name,
      };
    case "rejected":
      return { state: "rejected", by_name: row.by_name };
    case "closed":
      return { state: "closed", by_name: null };
    default:
      return null;
  }
}

/**
 * Last activity on the agent page (#553): its granted writes, from the audit
 * trail, and its proposals, each once and newest first. Only what `viewer`
 * can read is taken, before the newest are picked, so an entry at a site
 * they can't read never pushes out one they can. Two queries; no reads are
 * kept.
 */
export async function agentActivity(
  db: Db,
  viewer: PersonRoles,
  agentId: string,
): Promise<AgentActivity> {
  const sites = readerSites(viewer);
  const wrote = await db.query<{
    id: string;
    record_id: string;
    code: string;
    at: Date;
    changed: string[] | null;
  }>(
    `SELECT g.id::text, g.record_id, g.code, g.at, g.changed FROM (
       SELECT min(e.id) AS id, e.record_id, w.code, min(e.created_at) AS at,
              array_agg(DISTINCT k.key) FILTER (WHERE k.key IS NOT NULL) AS changed
       FROM audit_entry e
       JOIN work_order w ON w.id = e.record_id
       JOIN site s ON s.id = w.site_id
       LEFT JOIN LATERAL jsonb_each(e.after_value -> 'field_versions') k
         ON (e.before_value -> 'field_versions' -> k.key) IS DISTINCT FROM k.value
       WHERE e.created_by = $1 AND e.grant_actions IS NOT NULL
         AND e.table_name = 'work_order'
         AND w.deleted_at IS NULL AND s.deleted_at IS NULL
         AND ($2::boolean OR w.site_id = ANY($3::uuid[]))
       GROUP BY e.sync_txid, e.record_id, w.code
     ) g
     ORDER BY g.at DESC, g.id DESC LIMIT ${RECENT}`,
    [agentId, sites.all, sites.read],
  );
  const proposed = await db.query<{
    id: string;
    work_order_id: string | null;
    code: string | null;
    at: Date;
    proposed: Record<string, unknown>;
    status: string;
    outcomes: Record<string, ProposalOutcome> | null;
    by_name: string | null;
  }>(
    `SELECT p.id, p.work_order_id, w.code, p.created_at AS at, p.proposed, p.status,
            p.decision -> 'outcomes' AS outcomes, d.name AS by_name
     FROM agent_proposal p
     JOIN site s ON s.id = p.site_id
     LEFT JOIN work_order w ON w.id = p.work_order_id
     LEFT JOIN person d ON d.id = p.decided_by
     WHERE p.agent_id = $1 AND s.deleted_at IS NULL
       AND (p.work_order_id IS NULL OR w.deleted_at IS NULL)
       AND ($2::boolean OR p.site_id = ANY($3::uuid[]))
       -- A create not confirmed has no record: only those who could confirm it see it.
       AND (p.kind <> 'create' OR p.status = 'confirmed'
            OR $4::boolean OR p.site_id = ANY($5::uuid[]))
     ORDER BY p.created_at DESC, p.id DESC LIMIT ${RECENT}`,
    [agentId, sites.all, sites.read, sites.allCreates, sites.creates],
  );
  const recent: AgentActivityItem[] = [
    ...wrote.rows.map(
      (r): AgentActivityItem => ({
        kind: "wrote",
        id: r.id,
        work_order_id: r.record_id,
        code: r.code,
        fields: fieldsOf(r.changed ?? []),
        at: r.at.toISOString(),
        outcome: null,
      }),
    ),
    ...proposed.rows.map(
      (r): AgentActivityItem => ({
        kind: "proposed",
        id: r.id,
        work_order_id: r.work_order_id,
        code: r.code,
        fields: fieldsOf(Object.keys(r.proposed)),
        at: r.at.toISOString(),
        outcome: outcomeOf(r),
      }),
    ),
  ]
    .sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id))
    .slice(0, RECENT);
  return { last_change: recent[0] ?? null, recent };
}
