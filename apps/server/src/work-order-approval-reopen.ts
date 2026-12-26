import type { ActorTx } from "@hum/db";
import type { ApprovalDecision } from "@hum/session/work-order-approval-decision";
import type { RuledWork } from "./approval-rules.ts";
import { standingDecisions } from "./work-order-approval-decisions.ts";
import { askForApproval } from "./work-order-approvals.ts";

/** An approval an edit asked for, to tell its approver and backup about. */
export interface AskedByEdit {
  approval_id: string;
  /** The work had started, so it carries on. */
  started_before: boolean;
  /**
   * The decision that stood until this edit, with its estimated cost. Null
   * when none did: a first ask, or a rule taking over one that waited.
   */
  earlier: ApprovalDecision | null;
}

async function approvalNow(tx: ActorTx, order: string) {
  const { rows } = await tx.client.query<{
    waiting: string | null;
    started: boolean;
  }>(
    `SELECT (SELECT id FROM work_order_approval
             WHERE work_order_id = $1 AND state = 'waiting') AS waiting,
            EXISTS (SELECT 1 FROM work_order_event
                    WHERE work_order_id = $1 AND to_status = 'in_progress') AS started`,
    [order],
  );
  return rows[0] ?? { waiting: null, started: false };
}

/**
 * Asks for approval after an edit that crosses a rule (#1491, Approval rule
 * 9), and answers what it asked, or null when it asked nobody. Rejected work
 * that hasn't started isn't asked about here: a planner submits it again
 * (rule 8). The caller holds the work order's row and has written the edit in
 * this transaction. `before` is the work as it was under that lock.
 */
export async function reopenApproval(
  tx: ActorTx,
  order: string,
  before: RuledWork,
): Promise<AskedByEdit | null> {
  const was = await approvalNow(tx, order);
  const earlier =
    (await standingDecisions(tx.client, [order])).get(order) ?? null;
  if (earlier?.decision === "rejected" && !was.started) return null;
  await askForApproval(tx, order, before);
  const { waiting } = await approvalNow(tx, order);
  if (!waiting || waiting === was.waiting) return null;
  return { approval_id: waiting, started_before: was.started, earlier };
}
