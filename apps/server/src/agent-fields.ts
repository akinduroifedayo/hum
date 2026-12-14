import {
  type AgentProposalField,
  isAgentProposalField,
  type ProposalFieldValue,
  type ProposalOutcome,
  sortProposalFields,
  type WorkOrderAgentField,
  type WorkOrderGrantField,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";

type Db = Pool | PoolClient;

const NAMED: Partial<Record<AgentProposalField, string>> = {
  sub_type_id: "work_sub_type",
  scheduled_shift_id: "site_shift",
  crew_id: "site_crew",
  lead_id: "person",
  assignee_ids: "person",
};

/** The names of the records a proposal's value points at, in its order. */
export async function proposalNames(
  db: Db,
  field: AgentProposalField,
  value: ProposalFieldValue,
): Promise<string[]> {
  const table = NAMED[field];
  if (!table || value === null) return [];
  const ids = Array.isArray(value) ? value : [String(value)];
  if (ids.length === 0) return [];
  const res = await db.query<{ id: string; name: string }>(
    `SELECT id::text, name FROM ${table} WHERE id::text = ANY($1::text[])`,
    [ids],
  );
  const names = new Map(res.rows.map((r) => [r.id, r.name]));
  return ids.map((id) => names.get(id) ?? "");
}

/**
 * The fields of a work order still holding a value a person confirmed from
 * an agent's proposal (#572): the field's version now is the one the
 * confirm saved, so a later change by anyone ends it. Newest confirm first.
 */
export async function agentFieldsOf(
  db: Db,
  workOrderId: string,
): Promise<WorkOrderAgentField[]> {
  const res = await db.query<{
    id: string;
    agent_name: string;
    by_name: string | null;
    proposed: Record<string, ProposalFieldValue>;
    outcomes: Record<string, ProposalOutcome> | null;
    saved_versions: Record<string, number>;
    field_versions: Record<string, number>;
  }>(
    `SELECT p.id, a.name AS agent_name, d.name AS by_name, p.proposed,
            p.decision -> 'outcomes' AS outcomes, p.saved_versions, w.field_versions
     FROM agent_proposal p
     JOIN work_order w ON w.id = p.work_order_id
     JOIN person a ON a.id = p.agent_id
     LEFT JOIN person d ON d.id = p.decided_by
     WHERE p.work_order_id = $1 AND p.status = 'confirmed' AND p.saved_versions IS NOT NULL
     ORDER BY p.decided_at DESC, p.id`,
    [workOrderId],
  );
  const out: WorkOrderAgentField[] = [];
  for (const p of res.rows) {
    const fields = sortProposalFields(
      Object.keys(p.saved_versions) as AgentProposalField[],
    );
    for (const field of fields) {
      if (out.some((f) => f.field === field)) continue;
      if ((p.field_versions[field] ?? 0) !== p.saved_versions[field]) continue;
      const value = p.proposed[field] ?? null;
      out.push({
        field,
        proposal_id: p.id,
        agent_name: p.agent_name,
        by_name: p.by_name,
        edited: (p.outcomes?.[field] ?? "unchanged") !== "unchanged",
        proposed: { value, names: await proposalNames(db, field, value) },
      });
    }
  }
  return out;
}

/**
 * The fields of a work order still holding a value an outside agent wrote
 * under a grant (#573). The entry that set each field's version now is the
 * owner of the fact: a granted one marks the field, and a later change by
 * anyone, a person's offline value included, sets a new version and ends it.
 */
export async function agentGrantFieldsOf(
  db: Db,
  workOrderId: string,
): Promise<WorkOrderGrantField[]> {
  const res = await db.query<{
    field: string;
    agent_id: string;
    agent_name: string;
    at: Date;
  }>(
    `SELECT k.key AS field, a.id::text AS agent_id, a.name AS agent_name, e.created_at AS at
     FROM work_order w
     CROSS JOIN LATERAL jsonb_each(w.field_versions) k
     JOIN LATERAL (
       SELECT x.created_by, x.created_at, x.grant_actions FROM audit_entry x
       WHERE x.table_name = 'work_order' AND x.record_id = w.id
         AND x.after_value -> 'field_versions' -> k.key = k.value
         AND (x.before_value -> 'field_versions' -> k.key) IS DISTINCT FROM k.value
       ORDER BY x.id LIMIT 1) e ON true
     JOIN person a ON a.id::text = e.created_by
     WHERE w.id = $1 AND e.grant_actions IS NOT NULL`,
    [workOrderId],
  );
  const marks = new Map(res.rows.map((r) => [r.field, r]));
  return sortProposalFields(
    [...marks.keys()].filter(isAgentProposalField),
  ).flatMap((field) => {
    const r = marks.get(field);
    return r
      ? [
          {
            field,
            agent_id: r.agent_id,
            agent_name: r.agent_name,
            at: r.at.toISOString(),
          },
        ]
      : [];
  });
}
