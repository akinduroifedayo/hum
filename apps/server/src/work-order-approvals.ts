import {
  type ActorTx,
  createRecord,
  type RecordFields,
  updateRecord,
} from "@hum/db";
import {
  type ApprovalAsksOn,
  approvalStopsStart,
  type StartApproval,
  type WaitingApproval,
  type WorkOrderApproval,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import {
  firstApprovalRule,
  lockApprovals,
  type RuledWork,
} from "./approval-rules.ts";
import { approvalsWaiting, EMERGENCY } from "./approvals-waiting.ts";

type Db = Pool | PoolClient;

/** Work orders with what Hum finds of each one's approval, null for none, in one read. */
export async function withApprovals<W extends { id: string }>(
  db: Db,
  orders: readonly W[],
): Promise<(W & { approval: WaitingApproval | null })[]> {
  const waiting = await approvalsWaiting(
    db,
    orders.map((order) => order.id),
  );
  return orders.map((order) => ({
    ...order,
    approval: waiting.get(order.id) ?? null,
  }));
}

/**
 * An approval as a guest reads it: only that the start is held. Who decides,
 * by which rule and since when are staff's to see.
 */
export function guestApproval(
  approval: WorkOrderApproval | null | undefined,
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

async function waitingOn(
  tx: ActorTx,
  order: string,
): Promise<{ id: string; rule_id: string } | undefined> {
  const { rows } = await tx.client.query<{ id: string; rule_id: string }>(
    `SELECT id, rule_id FROM work_order_approval
     WHERE work_order_id = $1 AND state = 'waiting'`,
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

/**
 * Which edits ask about this work: only one that crosses a rule once its
 * approval waits (rule 9) or when an import made it (rule 4), else any that
 * changes what the rules read, however old the rule is (rule 1). An approval
 * that ended was never decided. What a decision changes belongs here: decided
 * work asks on a crossing (#1488), and work rejected before its start asks
 * nobody until it is submitted again (#1491).
 */
export async function approvalAsksOn(
  db: Db,
  order: string,
): Promise<ApprovalAsksOn> {
  const { rows } = await db.query<{ crossing: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM work_order_approval
                    WHERE work_order_id = $1 AND state = 'waiting')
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
 * approval. The caller holds the work order's row.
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
  const rule = await firstApprovalRule(
    tx.client,
    row.site_id,
    work,
    before
      ? { before, asks_on: await approvalAsksOn(tx.client, order) }
      : undefined,
  );
  if (!rule) return;
  const waiting = await waitingOn(tx, order);
  if (waiting?.rule_id === rule.id) return;
  if (waiting)
    await updateRecord(tx, "work_order_approval", waiting.id, {
      state: "ended",
      end_cause: "replaced",
    });
  const { approver } = rule;
  const asked = await createRecord<RecordFields>(tx, "work_order_approval", {
    site_id: row.site_id,
    work_order_id: order,
    rule_id: rule.id,
    rule_name: rule.name,
    approver_person_id: approver.kind === "person" ? approver.id : null,
    approver_role: approver.kind === "role" ? approver.role : null,
    backup_person_id: rule.backup.id,
    forbid_own_request: rule.forbid_own_request,
  });
  if (await firstStart(tx, order))
    await recordStartedBefore(tx, asked.id, order);
}

/** The approval a start, or a resume before any start, has to get past; null when none waits. */
export async function approvalAtStart(
  tx: ActorTx,
  site: string,
  order: string,
): Promise<{ id: string; approval: StartApproval; offline: boolean } | null> {
  if (!(await waitingOn(tx, order))) return null;
  await lockApprovals(tx, site, "work_order");
  const { rows } = await tx.client.query<{
    id: string;
    emergency: boolean;
    started_before: boolean;
    offline: boolean;
  }>(
    `SELECT a.id, ${EMERGENCY} AS emergency,
            a.started_event_id IS NOT NULL AS started_before,
            coalesce(current_setting('hum.made_offline', true) = 'true', false) AS offline
     FROM work_order_approval a JOIN work_order w ON w.id = a.work_order_id
     WHERE a.work_order_id = $1 AND a.state = 'waiting'`,
    [order],
  );
  const row = rows[0];
  return row
    ? {
        id: row.id,
        approval: {
          state: "waiting",
          emergency: row.emergency,
          started_before: row.started_before,
        },
        offline: row.offline,
      }
    : null;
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

/** Cancelling a work order ends its approval: nobody is asked any more. */
export async function endCancelledApproval(
  tx: ActorTx,
  site: string,
  order: string,
): Promise<void> {
  if (!(await waitingOn(tx, order))) return;
  await lockApprovals(tx, site, "work_order");
  const waiting = await waitingOn(tx, order);
  if (waiting)
    await updateRecord(tx, "work_order_approval", waiting.id, {
      state: "ended",
      end_cause: "cancelled",
    });
}
