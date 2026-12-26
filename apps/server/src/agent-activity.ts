import {
  type AgentActivity,
  type AgentActivityItem,
  type AgentActivityOutcome,
  type AgentProposalClosedAs,
  type AgentProposalField,
  type AgentProposalKind,
  agentWrites,
  assetProposalFields,
  commentProposalFields,
  isProposalFieldOf,
  type LaterWrite,
  locationProposalFields,
  type ProposalOutcome,
  type ProposalTarget,
  proposalTarget,
  readingProposalFields,
  requestProposalFields,
  sortProposalFields,
  workOrderProposalFields,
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
    // An asset or location not yet made waits for those who edit them (#575).
    allRecordCreates: mayDo(company, "editAssetsAndLocations"),
    recordCreates: sites.filter((s) =>
      mayDo(heldAt(viewer, s), "editAssetsAndLocations"),
    ),
    // A request not yet sent waits for those who may send one (#1475).
    allRequests: mayDo(company, "sendAppRequest"),
    requests: sites.filter((s) => mayDo(heldAt(viewer, s), "sendAppRequest")),
  };
}

const FIELDS: Record<
  Exclude<ProposalTarget, "request">,
  readonly AgentProposalField[]
> = {
  work_order: [...workOrderProposalFields, "status"],
  asset: assetProposalFields,
  location: locationProposalFields,
};

type WroteTable = ProposalTarget | "meter_reading" | "comment_version";

/** The record a granted write shows on: a reading's is its meter's asset. */
function wroteOn(table: WroteTable): ProposalTarget {
  if (table === "meter_reading") return "asset";
  return table === "comment_version" ? "work_order" : table;
}

/** A granted write's changed columns, as the fields its record shows. */
function wroteFields(
  target: WroteTable,
  keys: readonly string[],
  created: boolean,
): AgentProposalField[] {
  if (target === "meter_reading") return [...readingProposalFields];
  if (target === "comment_version") return [...commentProposalFields];
  if (target === "request" && created) return [...requestProposalFields];
  // A request changes as one decision: what it carries is named beside it.
  if (target === "request")
    return [
      "decision",
      ...(keys.includes("work_order_id") ? (["merge_into"] as const) : []),
      ...(keys.includes("reject_reason")
        ? (["requester_reason"] as const)
        : []),
    ];
  return FIELDS[target].filter((f) => keys.includes(f));
}

function proposedFields(
  kind: AgentProposalKind,
  keys: readonly string[],
): AgentProposalField[] {
  return sortProposalFields(
    keys.filter((k): k is AgentProposalField => isProposalFieldOf(kind, k)),
    kind,
  );
}

function outcomeOf(row: {
  status: string;
  outcomes: Record<string, ProposalOutcome> | null;
  by_name: string | null;
  closed_as: AgentProposalClosedAs | null;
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
      return {
        state: "closed",
        by_name: null,
        ...(row.closed_as ? { closed_as: row.closed_as } : {}),
      };
    default:
      return null;
  }
}

/** The agent's proposals `viewer` and their client can read: $1 is the agent, $2–$10 from `readableParams`. */
const READABLE_PROPOSALS = `FROM agent_proposal p
     JOIN site s ON s.id = p.site_id
     LEFT JOIN work_order w ON w.id = p.work_order_id
     LEFT JOIN asset a ON a.id = p.asset_id
     LEFT JOIN location l ON l.id = p.location_id
     LEFT JOIN request q ON q.id = p.request_id
     LEFT JOIN person d ON d.id = p.decided_by
     WHERE p.agent_id = $1 AND s.deleted_at IS NULL
       AND (p.work_order_id IS NULL OR w.deleted_at IS NULL)
       AND (p.asset_id IS NULL OR a.deleted_at IS NULL)
       AND (p.location_id IS NULL OR l.deleted_at IS NULL)
       AND (p.request_id IS NULL OR q.deleted_at IS NULL)
       AND ($2::boolean OR p.site_id = ANY($3::uuid[]))
       -- A create not confirmed has no record: only those who could confirm it see it.
       AND (p.kind <> 'create' OR p.status = 'confirmed'
            OR $4::boolean OR p.site_id = ANY($5::uuid[]))
       AND (p.kind NOT IN ('asset_create', 'location_create') OR p.status = 'confirmed'
            OR $6::boolean OR p.site_id = ANY($7::uuid[]))
       AND p.kind <> ALL ($8::text[])
       AND (p.kind <> 'request_create' OR p.status = 'confirmed'
            OR $9::boolean OR p.site_id = ANY($10::uuid[]))`;

function readableParams(
  viewer: PersonRoles,
  agentId: string,
  reads: readonly LaterWrite[],
) {
  const sites = readerSites(viewer);
  return [
    agentId,
    sites.all,
    sites.read,
    sites.allCreates,
    sites.creates,
    sites.allRecordCreates,
    sites.recordCreates,
    agentWrites.filter((w) => !reads.includes(w)),
    sites.allRequests,
    sites.requests,
  ];
}

/** How many readable proposals still wait for a person (#1008), as in Waiting for you. */
export async function waitingAgentProposals(
  db: Db,
  viewer: PersonRoles,
  agentId: string,
  reads: readonly LaterWrite[],
): Promise<number> {
  const res = await db.query<{ count: number }>(
    `SELECT count(*)::int AS count
     ${READABLE_PROPOSALS}
       AND p.status = 'waiting' AND p.pending IS NULL
       AND (p.kind <> 'triage' OR q.state = 'sent')`,
    readableParams(viewer, agentId, reads),
  );
  return res.rows[0]?.count ?? 0;
}

/**
 * Last activity on the agent page (#553): its granted writes, from the audit
 * trail, and its proposals, each once and newest first. Only what `viewer`
 * can read is taken, before the newest are picked, so an entry at a site
 * they can't read never pushes out one they can.
 */
export async function agentActivity(
  db: Db,
  viewer: PersonRoles,
  agentId: string,
  reads: readonly LaterWrite[],
): Promise<AgentActivity> {
  const sites = readerSites(viewer);
  // Only the granted record itself (#573, #575), not what its write touches
  // on the way, such as an asset's copied PMs.
  const wrote = await db.query<{
    id: string;
    table_name: WroteTable;
    record_id: string;
    code: string | null;
    at: Date;
    changed: string[] | null;
    created: boolean;
  }>(
    `SELECT g.id::text, g.table_name, g.record_id, g.code, g.at, g.changed, g.created FROM (
       SELECT min(e.id) AS id, e.table_name, coalesce(m.asset_id, c.work_order_id, e.record_id) AS record_id,
              coalesce(w.code, a.code, l.code) AS code, min(e.created_at) AS at,
              array_agg(DISTINCT k.key) FILTER (WHERE k.key IS NOT NULL) AS changed,
              bool_or(e.action = 'create') AS created
       FROM audit_entry e
       LEFT JOIN comment_version cv ON e.table_name = 'comment_version' AND cv.id = e.record_id
       LEFT JOIN comment c ON c.id = cv.comment_id
       LEFT JOIN work_order w ON w.id = CASE e.table_name
         WHEN 'work_order' THEN e.record_id WHEN 'comment_version' THEN c.work_order_id END
       LEFT JOIN meter_reading mr ON e.table_name = 'meter_reading' AND mr.id = e.record_id
       LEFT JOIN meter m ON m.id = mr.meter_id
       LEFT JOIN asset a ON a.id = CASE e.table_name
         WHEN 'asset' THEN e.record_id WHEN 'meter_reading' THEN m.asset_id END
       LEFT JOIN location l ON e.table_name = 'location' AND l.id = e.record_id
       LEFT JOIN request q ON e.table_name = 'request' AND q.id = e.record_id
       JOIN site s ON s.id = coalesce(w.site_id, a.site_id, l.site_id, q.site_id)
       LEFT JOIN LATERAL jsonb_each(e.after_value -> 'field_versions') k
         ON (e.before_value -> 'field_versions' -> k.key) IS DISTINCT FROM k.value
       WHERE e.created_by = $1 AND e.grant_actions IS NOT NULL
         AND e.table_name = ANY ($4::text[])
         AND ($5::boolean OR NOT ('moveWorkOrderStatus' = ANY(e.grant_actions)))
         AND ($6::boolean OR e.table_name <> 'request' OR e.action <> 'create')
         AND coalesce(w.deleted_at, a.deleted_at, l.deleted_at, q.deleted_at) IS NULL
         AND s.deleted_at IS NULL
         AND ($2::boolean OR s.id = ANY($3::uuid[]))
       GROUP BY e.sync_txid, hum_sync_era(e.sync_seq), e.table_name, e.record_id, m.asset_id,
                c.work_order_id, w.code, a.code, l.code
     ) g
     ORDER BY g.at DESC, g.id DESC LIMIT ${RECENT}`,
    [
      agentId,
      sites.all,
      sites.read,
      [
        "work_order",
        "asset",
        "location",
        "request",
        ...(reads.includes("meter_reading") ? ["meter_reading"] : []),
        ...(reads.includes("comment") ? ["comment_version"] : []),
      ],
      reads.includes("status_move"),
      reads.includes("request_create"),
    ],
  );
  const proposed = await db.query<{
    id: string;
    kind: AgentProposalKind;
    record_id: string | null;
    work_order_id: string | null;
    code: string | null;
    at: Date;
    proposed: Record<string, unknown>;
    status: string;
    outcomes: Record<string, ProposalOutcome> | null;
    by_name: string | null;
    closed_as: AgentProposalClosedAs | null;
  }>(
    `SELECT p.id, p.kind,
            coalesce(p.request_id, p.asset_id, p.location_id, p.work_order_id)::text AS record_id,
            p.work_order_id, coalesce(w.code, a.code, l.code) AS code,
            p.created_at AS at, p.proposed, p.status, p.closed_as,
            p.decision -> 'outcomes' AS outcomes, d.name AS by_name
     ${READABLE_PROPOSALS}
     ORDER BY p.created_at DESC, p.id DESC LIMIT ${RECENT}`,
    readableParams(viewer, agentId, reads),
  );
  const recent: AgentActivityItem[] = [
    ...wrote.rows.map(
      (r): AgentActivityItem => ({
        kind: "wrote",
        id: r.id,
        target: wroteOn(r.table_name),
        record_id: r.record_id,
        work_order_id:
          wroteOn(r.table_name) === "work_order" ? r.record_id : null,
        code: r.code,
        fields: wroteFields(r.table_name, r.changed ?? [], r.created),
        at: r.at.toISOString(),
        outcome: null,
      }),
    ),
    ...proposed.rows.map(
      (r): AgentActivityItem => ({
        kind: "proposed",
        id: r.id,
        target: proposalTarget(r.kind),
        record_id: r.record_id,
        work_order_id: r.work_order_id,
        code: r.code,
        fields: proposedFields(r.kind, Object.keys(r.proposed)),
        at: r.at.toISOString(),
        outcome: outcomeOf(r),
      }),
    ),
  ]
    .sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id))
    .slice(0, RECENT);
  return { last_change: recent[0] ?? null, recent };
}
