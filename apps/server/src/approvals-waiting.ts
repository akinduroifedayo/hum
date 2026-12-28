import {
  type ApprovalAskedAgain,
  type ApprovalChoices,
  type ApprovalWaiting,
  type AskedBy,
  approvalDeciders,
  approvalRoles,
  type Role,
  type WaitingApproval,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { withTitleBy } from "./agent-fields.ts";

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
 * Everyone who asked for work order `w`, whom a rule can bar from approving
 * it (rule 11): the person who raised it and the signed-in sender of the
 * request it came from. The sender's name and id never leave the server.
 */
export const ASKERS = `ARRAY(SELECT w.created_by UNION
  SELECT r.created_by FROM request r
  WHERE r.work_order_id = w.id AND r.state = 'approved')`;

/** Work order `w` has been In progress. */
export const STARTED = `EXISTS (SELECT 1 FROM work_order_event e
  WHERE e.work_order_id = w.id AND e.to_status = 'in_progress')`;

/** Who raised work order `w`, or the PM that did. Never who sent the request it came from. */
export interface RaisedBy {
  raised_by: string | null;
  raised_by_name: string | null;
  raised_by_agent: boolean;
  pm_id: string | null;
  pm_title: string | null;
}
export const RAISED_BY = `raised.id AS raised_by, raised.name AS raised_by_name,
  hum_is_agent(w.created_by) AS raised_by_agent, pm.id AS pm_id, pm.title AS pm_title`;
export const RAISED_BY_FROM = `LEFT JOIN person raised ON raised.id::text = w.created_by
  LEFT JOIN pm ON pm.id = w.pm_id`;

export function askedByOf(row: RaisedBy): AskedBy {
  if (row.raised_by && row.raised_by_name)
    return {
      kind: row.raised_by_agent ? "agent" : "person",
      id: row.raised_by,
      name: row.raised_by_name,
    };
  return row.pm_id && row.pm_title
    ? { kind: "pm", id: row.pm_id, name: row.pm_title }
    : { kind: "hum" };
}

export interface AskedOf {
  approver_person_id: string | null;
  approver_role: Role | null;
  backup_person_id: string;
  forbid_own_request: boolean;
  askers: string[];
}

export type Decider = ApprovalChoices["people"][number];

export const isApprover = (
  asked: Pick<AskedOf, "approver_person_id" | "approver_role">,
  person: Pick<Decider, "id" | "roles">,
): boolean =>
  asked.approver_role
    ? person.roles.includes(asked.approver_role)
    : person.id === asked.approver_person_id;

export const barredAsAsker = (
  asked: Pick<AskedOf, "forbid_own_request" | "askers">,
  person: string,
): boolean => asked.forbid_own_request && asked.askers.includes(person);

export const canDecide = (
  asked: AskedOf,
  people: readonly Decider[],
): Decider[] =>
  people.filter(
    (person) =>
      (isApprover(asked, person) || person.id === asked.backup_person_id) &&
      !barredAsAsker(asked, person.id),
  );

export interface WaitingNow {
  work_order_id: string;
  approval: WaitingApproval;
  deciders: Decider[];
}

/**
 * The approvals that wait on these work orders, or at a whole site, oldest
 * first. Each row keeps who was asked; who can decide is worked out now,
 * because people leave and change roles.
 */
export async function waitingNow(
  db: Db,
  where: { orders: readonly string[] } | { site: string },
): Promise<WaitingNow[]> {
  const { rows } = await db.query<
    AskedOf & {
      id: string;
      version: number;
      site_id: string;
      work_order_id: string;
      started_before: boolean;
      emergency: boolean;
      rule_id: string;
      rule_name: string;
      asked_at: Date;
      asked_again: ApprovalAskedAgain | null;
      approver_name: string | null;
      backup_name: string;
    }
  >(
    `SELECT a.id, a.version, a.site_id, a.work_order_id, a.started_event_id IS NOT NULL AS started_before,
            ${EMERGENCY} AS emergency, a.rule_id, a.rule_name, a.created_at AS asked_at,
            a.matched -> 'asked_again' AS asked_again,
            a.approver_person_id, approver.name AS approver_name, a.approver_role,
            a.backup_person_id, backup.name AS backup_name,
            a.forbid_own_request, ${ASKERS} AS askers
     FROM work_order_approval a
     JOIN work_order w ON w.id = a.work_order_id
     JOIN person backup ON backup.id = a.backup_person_id
     LEFT JOIN person approver ON approver.id = a.approver_person_id
     WHERE a.state = 'waiting' AND ${"site" in where ? "a.site_id = $1" : "a.work_order_id = ANY ($1::uuid[])"}
     ORDER BY a.created_at, a.id`,
    ["site" in where ? where.site : where.orders],
  );
  const people = new Map<string, Decider[]>();
  for (const { site_id } of rows)
    if (!people.has(site_id))
      people.set(site_id, await decidersOf(db, site_id));
  return rows.map((row) => {
    const here = people.get(row.site_id) ?? [];
    return {
      work_order_id: row.work_order_id,
      approval: {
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
          askers: row.askers,
          people: here,
        }),
        ...(row.asked_again && { asked_again: row.asked_again }),
      },
      deciders: canDecide(row, here),
    };
  });
}

/** Whether `Approvals` is this person's to see: someone who can be asked, or an Admin. */
async function canBeAsked(
  db: Db,
  site: string,
  person: Decider | undefined,
): Promise<boolean> {
  if (!person) return false;
  const { rows } = await db.query(
    `SELECT 1 FROM approval_rule r JOIN site s ON s.id = r.site_id
     WHERE r.site_id = $1 AND r.enabled AND r.deleted_at IS NULL AND s.approval_rules_on
       AND ($2::uuid IN (r.approver_person_id, r.backup_person_id) OR r.approver_role = ANY ($3::text[]))
     UNION ALL
     SELECT 1 FROM work_order_approval a
     WHERE a.site_id = $1 AND a.state = 'waiting'
       AND ($2::uuid IN (a.approver_person_id, a.backup_person_id) OR a.approver_role = ANY ($3::text[]))
     LIMIT 1`,
    [site, person.id, person.roles],
  );
  return rows.length > 0;
}

/**
 * What the site's approvals are to one person, for the queue and for its count
 * in the inbox: `mine` is what waits for them, oldest first, and for an
 * `admin` also what nobody is left to decide.
 */
export async function approvalsFor(
  db: Db,
  site: string,
  reader: string,
  admin: boolean,
): Promise<{ available: boolean; waiting: WaitingNow[]; mine: WaitingNow[] }> {
  const me = (await decidersOf(db, site)).find(({ id }) => id === reader);
  const waiting = await waitingNow(db, { site });
  return {
    available: admin || (await canBeAsked(db, site, me)),
    waiting,
    mine: waiting.filter(
      ({ deciders }) =>
        deciders.some(({ id }) => id === reader) ||
        (admin && deciders.length === 0),
    ),
  };
}

export const approvalsWaiting = async (
  db: Db,
  orders: readonly string[],
): Promise<Map<string, WaitingApproval>> =>
  new Map(
    (await waitingNow(db, { orders })).map((w) => [
      w.work_order_id,
      w.approval,
    ]),
  );

/** What waits at the site, oldest first, for whoever sets its rules up. */
export async function waitingAt(
  db: Db,
  site: string,
): Promise<ApprovalWaiting[]> {
  const waiting = await waitingNow(db, { site });
  const { rows } = await db.query<
    Pick<ApprovalWaiting, "id" | "code" | "title" | "estimated_cost">
  >(
    `SELECT id, code, title, estimated_cost::float8 AS estimated_cost
     FROM work_order WHERE id = ANY ($1::uuid[])`,
    [waiting.map(({ work_order_id }) => work_order_id)],
  );
  const named = await withTitleBy(db, rows, ({ id }) => id);
  const orders = new Map(named.map((row) => [row.id, row]));
  return waiting.flatMap(({ work_order_id, approval }) => {
    const order = orders.get(work_order_id);
    return order
      ? [{ rule_id: approval.rule.id, ...order, waits_for: approval.waits_for }]
      : [];
  });
}
