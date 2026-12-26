import type { ActorTx } from "@hum/db";
import type { ApprovalDecision } from "@hum/session/work-order-approval-decision";
import type { RuledWork } from "./approval-rules.ts";
import { standingDecisions } from "./work-order-approval-reads.ts";
import { askForApproval, hasStarted } from "./work-order-approvals.ts";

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

async function waitingOn(tx: ActorTx, order: string): Promise<string | null> {
  const { rows } = await tx.client.query<{ id: string }>(
    `SELECT id FROM work_order_approval
     WHERE work_order_id = $1 AND state = 'waiting'`,
    [order],
  );
  return rows[0]?.id ?? null;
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
  const started = await hasStarted(tx, order);
  const earlier =
    (await standingDecisions(tx.client, [order])).get(order) ?? null;
  if (earlier?.decision === "rejected" && !started) return null;
  const waited = await waitingOn(tx, order);
  await askForApproval(tx, order, before);
  const waits = await waitingOn(tx, order);
  if (!waits || waits === waited) return null;
  return { approval_id: waits, started_before: started, earlier };
}
