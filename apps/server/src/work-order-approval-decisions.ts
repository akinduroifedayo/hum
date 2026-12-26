import {
  type ActorTx,
  createRecord,
  type RecordFields,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import { approvalRoles, type Role, roles } from "@hum/session";
import {
  type ApprovalDecision,
  type ApprovalDecisionError,
  type ApprovalReassignError,
  type ApprovalReassigned,
  readApprovalDecision,
  readApprovalReassign,
} from "@hum/session/work-order-approval-decision";
import type { Pool, PoolClient } from "pg";
import {
  actAs,
  type HeldRoles,
  heldList,
  mayDo,
  rolesAt,
  siteVisibleTo,
} from "./access.ts";
import { lockApprovals } from "./approval-rules.ts";

type Db = Pool | PoolClient;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * What an approver goes by. A change to one of them after they looked asks
 * them to look again. Labour hours are the planner's own, else duration times
 * crew size. Reserved parts are in their own table, so they aren't covered.
 */
const DECIDED_ON = [
  "title",
  "description",
  "work_type",
  "asset_id",
  "location_id",
  "urgency",
  "priority",
  "finish_by",
  "estimated_cost",
  "estimated_hours",
  "planned_headcount",
  "labour_hours_override",
] as const;

const APPROVER = ["approver_person_id", "approver_role"] as const;

type FieldVersions = Record<string, number>;
const changedSince = (
  versions: FieldVersions,
  fields: readonly string[],
  seen: number,
) => fields.some((field) => (versions[field] ?? 1) > seen);

async function decisionsWhere(
  db: Db,
  where: string,
  ids: readonly string[],
): Promise<ApprovalDecision[]> {
  const { rows } = await db.query<
    Omit<ApprovalDecision, "by" | "at" | "rule"> & {
      by_id: string;
      by_name: string;
      at: Date;
      rule_id: string;
      rule_name: string;
    }
  >(
    `SELECT d.approval_id, d.work_order_id, d.decision, d.reason, d.decided_as,
            d.own_request, d.estimated_cost::float8 AS estimated_cost,
            d.rule_id, d.rule_name, d.created_at AS at, p.id AS by_id, p.name AS by_name,
            a.started_event_id IS NOT NULL AS started_before
     FROM work_order_approval_decision d
     JOIN work_order_approval a ON a.id = d.approval_id
     JOIN person p ON p.id = d.created_by::uuid
     WHERE ${where}`,
    [ids],
  );
  return rows.map(({ by_id, by_name, at, rule_id, rule_name, ...decided }) => ({
    ...decided,
    by: { id: by_id, name: by_name },
    at: at.toISOString(),
    rule: { id: rule_id, name: rule_name },
  }));
}

/**
 * The decision that stands on each of these work orders, by work order. None
 * while an approval waits, or once the latest one has ended.
 */
export async function standingDecisions(
  db: Db,
  orders: readonly string[],
): Promise<Map<string, ApprovalDecision>> {
  const decided = await decisionsWhere(
    db,
    `a.work_order_id = ANY ($1::uuid[]) AND a.state = d.decision
     AND NOT EXISTS (SELECT 1 FROM work_order_approval later
                     WHERE later.work_order_id = a.work_order_id
                       AND (later.created_at, later.id) > (a.created_at, a.id))`,
    orders,
  );
  return new Map(decided.map((d) => [d.work_order_id, d]));
}

interface Asked {
  id: string;
  site_id: string;
  work_order_id: string;
  state: "waiting" | ApprovalDecision["decision"] | "ended";
  version: number;
  field_versions: FieldVersions;
  approver_person_id: string | null;
  approver_role: Role | null;
  backup_person_id: string;
  forbid_own_request: boolean;
  work_versions: FieldVersions;
}

type OpenError = { error: "not_found" | "approval_needs_person" };

/**
 * The approval as it is now, held still until the transaction ends: the
 * people first, as a role change takes them, then the work order, as a start
 * does, then the site's rules (`lockApprovals`).
 */
async function open(
  tx: ActorTx,
  approval: string,
  people: readonly string[],
): Promise<{ asked: Asked; held: HeldRoles } | OpenError> {
  const id = UUID.test(approval) ? approval : null;
  const found = await tx.client.query<{ agent: boolean; order: string | null }>(
    `SELECT hum_is_agent($1) AS agent,
            (SELECT work_order_id FROM work_order_approval WHERE id = $2) AS "order"`,
    [tx.actor, id],
  );
  const { agent, order } = found.rows[0] ?? {};
  if (agent) return { error: "approval_needs_person" };
  if (!order) return { error: "not_found" };
  await tx.client.query(
    "SELECT 1 FROM person WHERE id = ANY ($1::uuid[]) ORDER BY id FOR SHARE",
    [people],
  );
  const seen = await tx.client.query<{ site_id: string }>(
    `SELECT w.site_id FROM work_order w JOIN site s ON s.id = w.site_id
     WHERE w.id = $2 AND w.deleted_at IS NULL AND ${siteVisibleTo("$1")}
     FOR NO KEY UPDATE OF w`,
    [tx.actor, order],
  );
  const site = seen.rows[0]?.site_id;
  if (!site) return { error: "not_found" };
  const held = await rolesAt(tx.client, tx.actor, site);
  if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };
  await lockApprovals(tx, site, "work_order");
  const { rows } = await tx.client.query<Asked>(
    `SELECT a.id, a.site_id, a.work_order_id, a.state, a.version, a.field_versions,
            a.approver_person_id, a.approver_role, a.backup_person_id,
            a.forbid_own_request, w.field_versions AS work_versions
     FROM work_order_approval a JOIN work_order w ON w.id = a.work_order_id
     WHERE a.id = $1`,
    [id],
  );
  return { asked: rows[0] as Asked, held };
}

async function decisionOn(
  tx: ActorTx,
  approval: string,
): Promise<ApprovalDecision> {
  const [decided] = await decisionsWhere(
    tx.client,
    "d.approval_id = ANY ($1::uuid[])",
    [approval],
  );
  if (!decided) throw new Error(`no decision for approval ${approval}`);
  return decided;
}

/** Why an approval that no longer waits can't be answered, or null while it waits. */
async function over(
  tx: ActorTx,
  asked: Asked,
): Promise<
  | { error: "approval_ended" }
  | { error: "approval_decided"; decided: ApprovalDecision }
  | null
> {
  if (asked.state === "waiting") return null;
  if (asked.state === "ended") return { error: "approval_ended" };
  return { error: "approval_decided", decided: await decisionOn(tx, asked.id) };
}

/** Whether the person raised the work order, or sent the request it came from. */
async function askedForWork(
  tx: ActorTx,
  order: string,
  person: string,
): Promise<boolean> {
  const { rows } = await tx.client.query(
    `SELECT 1 FROM work_order w WHERE w.id = $1 AND w.created_by = $2
     UNION ALL
     SELECT 1 FROM request r
     WHERE r.work_order_id = $1 AND r.state = 'approved' AND r.created_by = $2`,
    [order, person],
  );
  return rows.length > 0;
}

/** The role a person decides in: the one the rule names, else their most senior that may. */
function decidingRole(
  held: HeldRoles,
  named: Role | null,
): { role: Role; company: boolean } | null {
  const may = (role: Role) =>
    named ? role === named : approvalRoles.includes(role);
  const site = held.site
    .filter(may)
    .sort((a, b) => roles.indexOf(b) - roles.indexOf(a))[0];
  if (site) return { role: site, company: false };
  return held.company && may(held.company)
    ? { role: held.company, company: true }
    : null;
}

const holds = (held: HeldRoles, role: Role | null) =>
  role !== null && heldList(held).includes(role);

export type WorkOrderApprovalDecisionsService = ReturnType<
  typeof createWorkOrderApprovalDecisionsService
>;

/**
 * Decides and reassigns work order approvals (#1488, Approval rules 2, 5, 6, 8
 * and 10 to 13). The first decision stands; sending the same one again answers
 * it and writes nothing. No decision moves a work order's status.
 */
export function createWorkOrderApprovalDecisionsService({
  pool,
}: {
  pool: Pool;
}) {
  return {
    decide(
      actor: string,
      approval: string,
      body: unknown,
    ): Promise<{ decided: ApprovalDecision } | ApprovalDecisionError> {
      return withActor(pool, actor, async (tx) => {
        const at = await open(tx, approval, [actor]);
        if ("error" in at) return at;
        const input = readApprovalDecision(body);
        if ("error" in input) return input;
        const { asked, held } = at;
        const reason = input.decision === "rejected" ? input.reason : null;
        const done = await over(tx, asked);
        if (done) {
          if (done.error === "approval_ended") return done;
          const { decided } = done;
          const again =
            decided.by.id === actor &&
            decided.decision === input.decision &&
            decided.reason === reason;
          return again ? { decided } : done;
        }
        const byRole = holds(held, asked.approver_role);
        const isApprover = byRole || asked.approver_person_id === actor;
        if (!isApprover && asked.backup_person_id !== actor)
          return { error: "approval_not_asked" };
        const role = decidingRole(held, byRole ? asked.approver_role : null);
        if (!role) return { error: "role_refused" };
        const own = await askedForWork(tx, asked.work_order_id, actor);
        if (own && asked.forbid_own_request)
          return { error: "approval_own_request" };
        const seen = Number(input.facts_version);
        if (!(seen > 0) || changedSince(asked.work_versions, DECIDED_ON, seen))
          return { error: "approval_work_changed", changes: [] };
        await setAuditContext(tx, { role });
        await createRecord<RecordFields>(tx, "work_order_approval_decision", {
          approval_id: asked.id,
          decision: input.decision,
          reason,
          decided_as: isApprover ? "approver" : "backup",
          own_request: own,
        });
        return { decided: await decisionOn(tx, asked.id) };
      });
    },

    /** Names another approver for this one approval. The backup and the rule stay as they are. */
    reassign(
      actor: string,
      approval: string,
      body: unknown,
    ): Promise<{ reassigned: ApprovalReassigned } | ApprovalReassignError> {
      const input = readApprovalReassign(body);
      const person = "error" in input ? actor : input.approver_person_id;
      return withActor(pool, actor, async (tx) => {
        const at = await open(tx, approval, [actor, person]);
        if ("error" in at) return at;
        const { asked, held } = at;
        if (!mayDo(held, "setUpApprovalRules"))
          return { error: "role_refused" };
        if ("error" in input) return input;
        const done = await over(tx, asked);
        if (done) return done;
        const refuse = (
          problem: "cannot_decide" | "already_decides" | "own_request",
        ) => ({ error: "invalid", field: "approver", problem }) as const;
        const { rows } = await tx.client.query<{ name: string }>(
          `SELECT p.name FROM person p, site s
           WHERE p.id = $1 AND s.id = $2 AND ${siteVisibleTo("$1")}
             AND NOT hum_is_agent(p.id::text)`,
          [person, asked.site_id],
        );
        const theirs = await rolesAt(tx.client, person, asked.site_id);
        const name = rows[0]?.name;
        if (name === undefined || !decidingRole(theirs, null))
          return refuse("cannot_decide");
        if (
          asked.forbid_own_request &&
          (await askedForWork(tx, asked.work_order_id, person))
        )
          return refuse("own_request");
        let { version } = asked;
        if (asked.approver_person_id !== person) {
          if (
            asked.backup_person_id === person ||
            holds(theirs, asked.approver_role)
          )
            return refuse("already_decides");
          if (changedSince(asked.field_versions, APPROVER, input.version))
            return { error: "approval_reassigned" };
          await actAs(tx, held, "setUpApprovalRules");
          ({ version } = await updateRecord<RecordFields>(
            tx,
            "work_order_approval",
            asked.id,
            { approver_person_id: person, approver_role: null },
          ));
        }
        return {
          reassigned: {
            approval_id: asked.id,
            work_order_id: asked.work_order_id,
            version,
            approver: { id: person, name },
          },
        };
      });
    },
  };
}
