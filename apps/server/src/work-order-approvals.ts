import {
  type ActorTx,
  createRecord,
  type RecordFields,
  updateRecord,
} from "@hum/db";
import { t as sessionText } from "@hum/i18n/session";
import {
  type ApprovalAskedAgain,
  type ApprovalAsksOn,
  type ApprovalFactRead,
  type ApprovalMatch,
  type ApprovalRule,
  type ApprovalWorkSeen,
  approvalStopsStart,
  awaitsSubmitAgain,
  type StartApproval,
  type WorkOrderApproval,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import type { HeldRoles } from "./access.ts";
import { emitApprovalWaiting } from "./approval-notices.ts";
import {
  firstApprovalRule,
  lockApprovals,
  type RuledWork,
} from "./approval-rules.ts";
import { approvalsWaiting, EMERGENCY } from "./approvals-waiting.ts";
import {
  type ApprovalReader,
  decidedApprovals,
  LATEST,
  tellRejections,
} from "./work-order-approval-reads.ts";

type Db = Pool | PoolClient;

/**
 * Work orders with what this reader may see of each one's approval, null for
 * none. It writes nothing: whoever sends the answer calls `tellRejections`.
 */
export async function readApprovals<W extends { id: string }>(
  db: Db,
  orders: readonly W[],
  held: HeldRoles,
): Promise<(W & { approval: WorkOrderApproval | null })[]> {
  const ids = orders.map((order) => order.id);
  const waiting = await approvalsWaiting(db, ids);
  const decided = await decidedApprovals(db, ids, held);
  return orders.map((order) => {
    const approval = waiting.get(order.id) ?? decided.get(order.id) ?? null;
    return {
      ...order,
      approval: held.guest ? guestApproval(approval) : approval,
    };
  });
}

/** `readApprovals` for an answer that is about to go, keeping who it tells of a rejection. */
export async function withApprovals<W extends { id: string }>(
  db: Db,
  orders: readonly W[],
  reader: ApprovalReader,
): Promise<(W & { approval: WorkOrderApproval | null })[]> {
  const shown = await readApprovals(db, orders, reader.held);
  if (!reader.automatic) await tellRejections(db, reader.id, shown);
  return shown;
}

/**
 * An approval as a guest reads it: only that the start is held. Who decides,
 * by which rule and since when are staff's to see.
 */
function guestApproval(
  approval: WorkOrderApproval | null,
): WorkOrderApproval | null {
  return approvalStopsStart(approval) ? { state: "held" } : null;
}

/** The part of a work order's row the rules read. */
export function ruledWorkOf(row: Record<string, unknown>): RuledWork {
  const { work_type, estimated_cost, location_id, asset_id } = row;
  return {
    work_type: work_type as RuledWork["work_type"],
    estimated_cost: estimated_cost == null ? null : Number(estimated_cost),
    location_id: location_id as string,
    asset_id: (asset_id as string | null) ?? null,
  };
}

const sameWork = (a: RuledWork, b: RuledWork) =>
  a.work_type === b.work_type &&
  a.estimated_cost === b.estimated_cost &&
  a.location_id === b.location_id &&
  a.asset_id === b.asset_id;

interface Latest {
  id: string;
  rule_id: string;
  state: "waiting" | "approved" | "rejected" | "ended";
}

async function latestOn(
  tx: ActorTx,
  order: string,
): Promise<Latest | undefined> {
  const { rows } = await tx.client.query<Latest>(
    `SELECT a.id, a.rule_id, a.state FROM work_order_approval a
     WHERE a.work_order_id = $1 AND ${LATEST}`,
    [order],
  );
  return rows[0];
}

/** Its first start, or null while it hasn't been In progress. */
async function firstStart(tx: ActorTx, order: string): Promise<string | null> {
  const { rows } = await tx.client.query<{ id: string }>(
    `SELECT id FROM work_order_event
     WHERE work_order_id = $1 AND to_status = 'in_progress'
     ORDER BY created_at, id LIMIT 1`,
    [order],
  );
  return rows[0]?.id ?? null;
}

export const hasStarted = async (tx: ActorTx, order: string) =>
  (await firstStart(tx, order)) !== null;

/**
 * Which edits ask about this work: only one that crosses a rule while its
 * latest approval waits or stands decided (rule 9), or when an import made it
 * (rule 4), else any that changes what the rules read, however old the rule is
 * (rule 1). A latest one that ended leaves no decision standing, even when a
 * person decided on the work before it. Work rejected before its start asks
 * nobody at all: `awaitsSubmitAgain` reads that from the approval itself.
 */
export async function approvalAsksOn(
  db: Db,
  order: string,
): Promise<ApprovalAsksOn> {
  const { rows } = await db.query<{ crossing: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM work_order_approval a
                    WHERE a.work_order_id = $1 AND a.state <> 'ended' AND ${LATEST})
         OR EXISTS (SELECT 1 FROM audit_entry
                    WHERE table_name = 'work_order' AND record_id = $1
                      AND action = 'create' AND source = 'import') AS crossing`,
    [order],
  );
  return rows[0]?.crossing === false ? "change" : "crossing";
}

/**
 * Reads the site's rules after every write that makes a work order or
 * changes what the rules read of one, and asks the approver when one now
 * matches (rules 3, 4 and 9). `before` is the work order as it was, or null
 * for a new one. Work already started carries on, recorded as Started before
 * approval. Work rejected before it started waits for a Planner to submit it
 * again (rule 8). The caller holds the work order's row.
 */
export async function askForApproval(
  tx: ActorTx,
  order: string,
  before: RuledWork | null,
): Promise<void> {
  const { rows } = await tx.client.query<
    Record<string, unknown> & { site_id: string; imported: boolean }
  >(
    `SELECT w.site_id, w.work_type, w.estimated_cost, w.location_id, w.asset_id,
            current_setting('hum.source', true) = 'import' AS imported
     FROM work_order w JOIN site s ON s.id = w.site_id
     WHERE w.id = $1 AND s.approval_rules_on`,
    [order],
  );
  const row = rows[0];
  if (!row) return;
  const work = ruledWorkOf(row);
  // An import asks nobody, for work it brings or changes (rule 4). The rules
  // needn't be read for an edit that leaves alone what they read.
  if (row.imported || (before && sameWork(before, work))) return;
  await lockApprovals(tx, row.site_id, "work_order");
  const latest = await latestOn(tx, order);
  if (
    latest?.state === "rejected" &&
    awaitsSubmitAgain({
      state: "rejected",
      started_before: await hasStarted(tx, order),
    })
  )
    return;
  const asking = await firstApprovalRule(
    tx.client,
    row.site_id,
    work,
    before
      ? { before, asks_on: await approvalAsksOn(tx.client, order) }
      : undefined,
  );
  if (!asking) return;
  const { rule, crossed } = asking;
  const waiting = latest?.state === "waiting" ? latest : undefined;
  if (waiting?.rule_id === rule.id) return;
  if (waiting)
    await updateRecord(tx, "work_order_approval", waiting.id, {
      state: "ended",
      end_cause: "replaced",
    });
  const again =
    before && crossed.length > 0 && (await hasDecision(tx, order))
      ? { from: await seenNow(tx, before), crossed }
      : undefined;
  await ask(tx, row.site_id, order, work, rule, { again });
}

/** Whether a person ever decided on this work order. */
async function hasDecision(tx: ActorTx, order: string): Promise<boolean> {
  const { rows } = await tx.client.query(
    "SELECT 1 FROM work_order_approval_decision WHERE work_order_id = $1 LIMIT 1",
    [order],
  );
  return rows.length > 0;
}

/** The work with its places' names as they are now, because they can be renamed. */
async function seenNow(
  tx: ActorTx,
  work: RuledWork,
): Promise<ApprovalWorkSeen> {
  const { rows } = await tx.client.query<
    Pick<ApprovalWorkSeen, "asset" | "location">
  >(
    `SELECT (SELECT jsonb_build_object('id', a.id, 'code', a.code, 'name', a.name)
             FROM asset a WHERE a.id = $1) AS asset,
            (SELECT jsonb_build_object('id', l.id, 'name', hum_location_name(l, $3))
             FROM location l WHERE l.id = $2) AS location`,
    [
      work.asset_id,
      work.location_id,
      sessionText("session.records.unplacedAssets"),
    ],
  );
  const { asset = null, location = null } = rows[0] ?? {};
  return {
    work_type: work.work_type,
    estimated_cost: work.estimated_cost,
    asset,
    location,
  };
}

/** An edit that crossed a rule after someone had decided: the work before it, and the facts that did. */
interface Crossing {
  from: ApprovalWorkSeen;
  crossed: readonly ApprovalFactRead[];
}

const changes = (
  { from, crossed }: Crossing,
  to: ApprovalWorkSeen,
): ApprovalAskedAgain =>
  Object.fromEntries(
    crossed.map((fact) => [fact, { from: from[fact], to: to[fact] }]),
  );

async function ask(
  tx: ActorTx,
  site: string,
  order: string,
  work: RuledWork,
  rule: ApprovalRule,
  why: {
    again?: Crossing | undefined;
    resubmittedFrom?: string;
  },
  tell = true,
): Promise<void> {
  const { approver, work_type, cost_over, place } = rule;
  const now = await seenNow(tx, work);
  const matched: ApprovalMatch = {
    work_type,
    cost_over,
    place: place && { ...place, code: place.code || null },
    work: now,
    ...(why.again && { asked_again: changes(why.again, now) }),
  };
  const asked = await createRecord<RecordFields>(tx, "work_order_approval", {
    site_id: site,
    work_order_id: order,
    rule_id: rule.id,
    rule_name: rule.name,
    approver_person_id: approver.kind === "person" ? approver.id : null,
    approver_role: approver.kind === "role" ? approver.role : null,
    backup_person_id: rule.backup.id,
    forbid_own_request: rule.forbid_own_request,
    resubmitted_from: why.resubmittedFrom ?? null,
    matched: JSON.stringify(matched),
  });
  if (await firstStart(tx, order))
    await recordStartedBefore(tx, asked.id, order);
  if (tell) await emitApprovalWaiting(tx, { id: asked.id, site, order });
}

/**
 * Asks about work that waited for nobody only because this Hum's older version
 * asked nobody (`approval-upgrade.ts`). It tells nobody of its own: one summary
 * names all of these to each person (Ife, 2026-12-26). The caller holds the
 * work order's row and `lockApprovals`, and has checked that nothing asked yet.
 */
export const askAtUpgrade = (
  tx: ActorTx,
  site: string,
  order: string,
  work: RuledWork,
  rule: ApprovalRule,
): Promise<void> => ask(tx, site, order, work, rule, {}, false);

/**
 * Reads the site's rules again for rejected work submitted again (rule 8):
 * asks when one matches, and otherwise ends the approval, so the work can
 * start. The caller holds the work order's row and `lockApprovals`.
 */
export async function askAgain(
  tx: ActorTx,
  site: string,
  order: string,
  rejected: string,
): Promise<"asked" | "no_longer_needed"> {
  const { rows } = await tx.client.query(
    "SELECT work_type, estimated_cost, location_id, asset_id FROM work_order WHERE id = $1",
    [order],
  );
  const work = ruledWorkOf(rows[0] ?? {});
  const asking = await firstApprovalRule(tx.client, site, work);
  if (asking) {
    await ask(tx, site, order, work, asking.rule, {
      resubmittedFrom: rejected,
    });
    return "asked";
  }
  await updateRecord(tx, "work_order_approval", rejected, {
    state: "ended",
    end_cause: "no_longer_needed",
  });
  return "no_longer_needed";
}

/**
 * The approval a start, or a resume before any start, has to get past, or null when none waits or
 * stands rejected. `offline`: the start was made with no signal and stands
 * (rule 7). While it waits, that is the phone's word. Once it is rejected it
 * also needs Hum not to have told this person, which the phone can't claim.
 */
export async function approvalAtStart(
  tx: ActorTx,
  site: string,
  order: string,
  held: HeldRoles,
): Promise<{ id: string; approval: StartApproval; offline: boolean } | null> {
  const stops = (latest: Latest | undefined) =>
    latest?.state === "waiting" || latest?.state === "rejected";
  if (!stops(await latestOn(tx, order))) return null;
  await lockApprovals(tx, site, "work_order");
  const latest = await latestOn(tx, order);
  if (!latest || !stops(latest)) return null;
  const { id } = latest;
  const rejected = latest.state === "rejected";
  // `tellRejections` holds this row until its answer can go: wait for it, then
  // read who was told in a statement of its own.
  if (rejected)
    await tx.client.query(
      "SELECT 1 FROM work_order_approval WHERE id = $1 FOR UPDATE",
      [id],
    );
  const { rows } = await tx.client.query<{
    emergency: boolean;
    started_before: boolean;
    offline: boolean;
    told: boolean;
  }>(
    `SELECT ${EMERGENCY} AS emergency,
            a.started_event_id IS NOT NULL AS started_before,
            coalesce(current_setting('hum.made_offline', true) = 'true', false) AS offline,
            hum_is_agent($3) OR EXISTS (SELECT 1 FROM work_order_approval_told t
              WHERE t.approval_id = $2 AND t.person_id::text = $3) AS told
     FROM work_order_approval a JOIN work_order w ON w.id = a.work_order_id
     WHERE a.work_order_id = $1 AND a.id = $2`,
    [order, id, tx.actor],
  );
  if (!rows[0]) throw new Error(`no approval ${id} on work order ${order}`);
  const { emergency, started_before, offline, told } = rows[0];
  if (!rejected)
    return {
      id,
      approval: { state: "waiting", emergency, started_before },
      offline,
    };
  return {
    id,
    // A guest hears only that the start is held.
    approval:
      held.guest && !started_before
        ? { state: "held" }
        : { state: "rejected", started_before },
    offline: offline && !told,
  };
}

/** Records that the work started before anyone decided (rules 6 and 7). */
export async function recordStartedBefore(
  tx: ActorTx,
  approval: string,
  order: string,
): Promise<void> {
  await updateRecord(tx, "work_order_approval", approval, {
    started_event_id: await firstStart(tx, order),
  });
}

/**
 * Cancelling a work order ends an approval that waits or was rejected: nobody
 * is asked any more. One already given keeps its record.
 */
export async function endCancelledApproval(
  tx: ActorTx,
  site: string,
  order: string,
): Promise<void> {
  if (!(await latestOn(tx, order))) return;
  await lockApprovals(tx, site, "work_order");
  const latest = await latestOn(tx, order);
  if (latest?.state === "waiting" || latest?.state === "rejected")
    await updateRecord(tx, "work_order_approval", latest.id, {
      state: "ended",
      end_cause: "cancelled",
    });
}
