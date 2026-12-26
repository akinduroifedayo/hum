import {
  type ActorTx,
  createRecord,
  type RecordFields,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type ApprovalDecision,
  type ApprovalDecisionError,
  type ApprovalReassignError,
  type ApprovalReassigned,
  type ApprovalSubmitError,
  type ApprovalSubmitOutcome,
  approvalRoles,
  type Role,
  readApprovalDecision,
  readApprovalReassign,
  readApprovalSubmit,
  roles,
} from "@hum/session";
import type { Pool } from "pg";
import {
  actAs,
  type HeldRoles,
  heldList,
  mayDo,
  rolesAt,
  siteVisibleTo,
} from "./access.ts";
import {
  emitApprovalDecided,
  emitApprovalReassigned,
} from "./approval-notices.ts";
import { lockApprovals } from "./approval-rules.ts";
import { ASKERS, type AskedOf, barredAsAsker } from "./approvals-waiting.ts";
import { lockPartReservations } from "./part-reservation-store.ts";
import {
  changedFacts,
  decisionOn,
  LATEST,
  MAY_SUBMIT_AGAIN,
  toldOf,
} from "./work-order-approval-reads.ts";
import { askAgain, hasStarted } from "./work-order-approvals.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const APPROVER = ["approver_person_id", "approver_role"] as const;

type FieldVersions = Record<string, number>;
const changedSince = (
  versions: FieldVersions,
  fields: readonly string[],
  seen: number,
) => fields.some((field) => (versions[field] ?? 1) > seen);

interface Asked extends AskedOf {
  id: string;
  site_id: string;
  work_order_id: string;
  state: "waiting" | ApprovalDecision["decision"] | "ended";
  version: number;
  field_versions: FieldVersions;
  /** Who raised the work order. The rest of `askers` sent the request it came from. */
  raised_by: string;
}

const noticeOf = ({ id, site_id: site, work_order_id: order }: Asked) => ({
  id,
  site,
  order,
});

type HeldError = { error: "not_found" | "approval_needs_person" };

/**
 * A work order about to be answered on, held still until the transaction
 * ends: the people first, as a role change takes them, then the site's
 * reserved parts and the work order, as a reservation does, then the site's
 * rules (`lockApprovals`). No agent gets past the first line (rule 12).
 */
async function holdWork(
  tx: ActorTx,
  order: { id: string } | { approval: string },
  people: readonly string[],
): Promise<{ id: string; site: string; held: HeldRoles } | HeldError> {
  const { rows: caller } = await tx.client.query<{ agent: boolean }>(
    "SELECT hum_is_agent($1) AS agent",
    [tx.actor],
  );
  if (caller[0]?.agent) return { error: "approval_needs_person" };
  const sent = "id" in order ? order.id : order.approval;
  if (!UUID.test(sent)) return { error: "not_found" };
  const found = await tx.client.query<{ id: string; site_id: string }>(
    `SELECT w.id, w.site_id FROM work_order w JOIN site s ON s.id = w.site_id
     WHERE ${"id" in order ? "w.id = $2" : "w.id = (SELECT work_order_id FROM work_order_approval WHERE id = $2)"}
       AND ${siteVisibleTo("$1")}`,
    [tx.actor, sent],
  );
  if (!found.rows[0]) return { error: "not_found" };
  const { id, site_id: site } = found.rows[0];
  await tx.client.query(
    "SELECT 1 FROM person WHERE id = ANY ($1::uuid[]) ORDER BY id FOR SHARE",
    [people],
  );
  await lockPartReservations(tx, site);
  const seen = await tx.client.query(
    `SELECT 1 FROM work_order w JOIN site s ON s.id = w.site_id
     WHERE w.id = $2 AND w.deleted_at IS NULL AND ${siteVisibleTo("$1")}
     FOR NO KEY UPDATE OF w`,
    [tx.actor, id],
  );
  if (seen.rows.length === 0) return { error: "not_found" };
  const held = await rolesAt(tx.client, tx.actor, site);
  if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };
  await lockApprovals(tx, site, "work_order");
  return { id, site, held };
}

async function open(
  tx: ActorTx,
  approval: string,
  people: readonly string[],
): Promise<{ asked: Asked; held: HeldRoles } | HeldError> {
  const work = await holdWork(tx, { approval }, people);
  if ("error" in work) return work;
  const { rows } = await tx.client.query<Asked>(
    `SELECT a.id, a.site_id, a.work_order_id, a.state, a.version, a.field_versions,
            a.approver_person_id, a.approver_role, a.backup_person_id,
            a.forbid_own_request, ${ASKERS} AS askers, w.created_by AS raised_by
     FROM work_order_approval a JOIN work_order w ON w.id = a.work_order_id
     WHERE a.id = $1`,
    [approval],
  );
  return { asked: rows[0] as Asked, held: work.held };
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
  await toldOf(tx.client, tx.actor, [asked.work_order_id]);
  return {
    error: "approval_decided",
    decided: await decisionOn(tx.client, asked.id),
  };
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
 * Decides, reassigns and submits again work order approvals (#1488, Approval
 * rules 2, 5, 6, 8 and 10 to 13). The first decision stands; sending the same
 * one again answers it and writes nothing. No decision moves a work order's
 * status.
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
        if (barredAsAsker(asked, actor))
          return { error: "approval_own_request" };
        const changes = await changedFacts(
          tx.client,
          asked.site_id,
          asked.work_order_id,
          input.facts_version,
        );
        if (!changes) return { error: "bad_request" };
        if (changes.length > 0)
          return { error: "approval_work_changed", changes };
        await setAuditContext(tx, { role });
        const { id } = await createRecord<RecordFields>(
          tx,
          "work_order_approval_decision",
          {
            approval_id: asked.id,
            decision: input.decision,
            reason,
            decided_as: isApprover ? "approver" : "backup",
            own_request: asked.askers.includes(actor),
          },
        );
        await emitApprovalDecided(tx, noticeOf(asked), {
          id,
          decision: input.decision,
        });
        await toldOf(tx.client, actor, [asked.work_order_id]);
        return { decided: await decisionOn(tx.client, asked.id) };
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
        // Who sent the request stays unsaid, so only who raised the work is named.
        if (barredAsAsker(asked, person))
          return refuse(
            person === asked.raised_by ? "own_request" : "cannot_decide",
          );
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
          await emitApprovalReassigned(tx, noticeOf(asked), person);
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

    /**
     * Asks again about work that was rejected before it started (rule 8).
     * Sending the same one twice answers what the first came to.
     */
    submitAgain(
      actor: string,
      order: string,
      body: unknown,
    ): Promise<{ outcome: ApprovalSubmitOutcome } | ApprovalSubmitError> {
      return withActor(pool, actor, async (tx) => {
        const work = await holdWork(tx, { id: order }, [actor]);
        if ("error" in work) return work;
        const { id, site, held } = work;
        if (!mayDo(held, "planWorkOrders")) return { error: "role_refused" };
        const input = readApprovalSubmit(body);
        if ("error" in input) return input;
        const { rows } = await tx.client.query<{
          state: Asked["state"];
          end_cause: string | null;
          latest: boolean;
          again: boolean;
          resubmitted: boolean;
        }>(
          `SELECT a.state, a.end_cause, ${LATEST} AS latest, ${MAY_SUBMIT_AGAIN} AS again,
                  EXISTS (SELECT 1 FROM work_order_approval next
                          WHERE next.resubmitted_from = a.id) AS resubmitted
           FROM work_order_approval a JOIN work_order w ON w.id = a.work_order_id
           WHERE a.id = $1 AND w.id = $2`,
          [input.approval_id, id],
        );
        const asked = rows[0];
        if (!asked) return { error: "not_found" };
        if (asked.resubmitted) return { outcome: "asked" };
        if (asked.end_cause === "no_longer_needed")
          return { outcome: "no_longer_needed" };
        if (asked.state === "ended") return { error: "approval_ended" };
        if (asked.state !== "rejected" || !asked.latest)
          return { error: "approval_not_rejected" };
        if (await hasStarted(tx, id)) return { error: "work_order_started" };
        if (!asked.again) {
          await toldOf(tx.client, actor, [id]);
          return { error: "approval_nothing_changed" };
        }
        await actAs(tx, held, "planWorkOrders");
        return { outcome: await askAgain(tx, site, id, input.approval_id) };
      });
    },
  };
}
