import {
  type ApprovalChoices,
  type ApprovalWaiting,
  approvalDeciders,
  approvalRoles,
  type Role,
  type WaitingApproval,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";

type Db = Pool | PoolClient;

/**
 * Who may decide at the site (rule 2): anyone with access and a role there,
 * or at the company, other than Requester or Viewer. Never a guest, who has
 * no role, or an outside agent (rule 12).
 */
export async function decidersOf(
  db: Db,
  site: string,
): Promise<ApprovalChoices["people"]> {
  const { rows } = await db.query<{ id: string; name: string; roles: Role[] }>(
    `SELECT p.id, p.name, held.roles
     FROM site s
     JOIN person p ON p.organisation_id = s.organisation_id
     LEFT JOIN site_member m
       ON m.site_id = s.id AND m.person_id = p.id::text AND m.deleted_at IS NULL
     CROSS JOIN LATERAL (
       SELECT array_agg(DISTINCT r) AS roles
       FROM unnest(array_append(m.roles, p.company_role)) r
       WHERE r = ANY ($2::text[])) held
     WHERE s.id = $1 AND held.roles IS NOT NULL
       AND p.deleted_at IS NULL AND p.access_ended_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM agent a WHERE a.id = p.id)
     ORDER BY p.name, p.id`,
    [site, approvalRoles],
  );
  return rows;
}

/**
 * Emergency work (rule 6): raised on the spot, or urgency Emergency from a
 * person. An agent's or integration's own choice of urgency doesn't count
 * (rule 12), and one a person confirmed is a work order that person created.
 */
export const EMERGENCY = `(w.unplanned OR (w.urgency = 'emergency' AND NOT hum_is_agent(w.created_by)))`;

/**
 * The approvals that wait on these work orders, by work order. Each row keeps
 * who was asked; who can decide is worked out now, because people leave and
 * change roles.
 */
export async function approvalsWaiting(
  db: Db,
  orders: readonly string[],
): Promise<Map<string, WaitingApproval>> {
  const { rows } = await db.query<{
    id: string;
    version: number;
    site_id: string;
    work_order_id: string;
    started_before: boolean;
    emergency: boolean;
    rule_id: string;
    rule_name: string;
    asked_at: Date;
    approver_person_id: string | null;
    approver_name: string | null;
    approver_role: Role | null;
    backup_person_id: string;
    backup_name: string;
    forbid_own_request: boolean;
    raised_by: string;
  }>(
    `SELECT a.id, a.version, a.site_id, a.work_order_id, a.started_event_id IS NOT NULL AS started_before,
            ${EMERGENCY} AS emergency, a.rule_id, a.rule_name, a.created_at AS asked_at,
            a.approver_person_id, approver.name AS approver_name, a.approver_role,
            a.backup_person_id, backup.name AS backup_name,
            a.forbid_own_request, w.created_by AS raised_by
     FROM work_order_approval a
     JOIN work_order w ON w.id = a.work_order_id
     JOIN person backup ON backup.id = a.backup_person_id
     LEFT JOIN person approver ON approver.id = a.approver_person_id
     WHERE a.work_order_id = ANY ($1::uuid[]) AND a.state = 'waiting'`,
    [orders],
  );
  const deciders = new Map<string, Awaited<ReturnType<typeof decidersOf>>>();
  for (const { site_id } of rows)
    if (!deciders.has(site_id))
      deciders.set(site_id, await decidersOf(db, site_id));
  return new Map(
    rows.map((row) => [
      row.work_order_id,
      {
        id: row.id,
        version: row.version,
        state: "waiting",
        started_before: row.started_before,
        emergency: row.emergency,
        rule: { id: row.rule_id, name: row.rule_name },
        asked_at: row.asked_at.toISOString(),
        ...approvalDeciders({
          approver: row.approver_role
            ? { kind: "role", role: row.approver_role }
            : {
                kind: "person",
                id: row.approver_person_id ?? "",
                name: row.approver_name ?? "",
              },
          backup: { id: row.backup_person_id, name: row.backup_name },
          forbid_own_request: row.forbid_own_request,
          askers: [row.raised_by],
          people: deciders.get(row.site_id) ?? [],
        }),
      },
    ]),
  );
}

/** What waits at the site, oldest first, for whoever sets its rules up. */
export async function waitingAt(
  db: Db,
  site: string,
): Promise<ApprovalWaiting[]> {
  const { rows } = await db.query<Omit<ApprovalWaiting, "waits_for">>(
    `SELECT a.rule_id, w.id, w.code, w.title, w.estimated_cost::float8 AS estimated_cost
     FROM work_order_approval a JOIN work_order w ON w.id = a.work_order_id
     WHERE a.site_id = $1 AND a.state = 'waiting'
     ORDER BY a.created_at, a.id`,
    [site],
  );
  const waiting = await approvalsWaiting(
    db,
    rows.map((row) => row.id),
  );
  return rows.flatMap((row) => {
    const approval = waiting.get(row.id);
    return approval ? [{ ...row, waits_for: approval.waits_for }] : [];
  });
}
