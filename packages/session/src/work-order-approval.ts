import {
  bool,
  isObject,
  object,
  role,
  SessionViewError,
  str,
} from "./parse.ts";
import type { Role } from "./roles.ts";

/** Who a waiting approval waits for now. */
export type ApprovalWaitsFor =
  | { kind: "person"; id: string; name: string }
  /** Any one person holding it. */
  | { kind: "role"; role: Role }
  /** Nobody left can decide, until an Admin reassigns it. */
  | { kind: "nobody" };

/**
 * A work order's approval, beside its status (Approval rules 4 to 7). None
 * is no approval at all: no rule matched, or the one that did has ended.
 */
export interface WorkOrderApproval {
  id: string;
  state: "waiting";
  /** Its first start came before a decision. It never goes back to false. */
  started_before: boolean;
  /** Emergency work can start while it waits (rule 6). */
  emergency: boolean;
  rule: { id: string; name: string };
  asked_at: string;
  waits_for: ApprovalWaitsFor;
  /** Who can also decide now. Null when nobody else can. */
  backup: { id: string; name: string } | null;
}

/** Whether nobody can start the work until someone approves it (rule 5). */
export function approvalStopsStart(
  approval: WorkOrderApproval | null | undefined,
): approval is WorkOrderApproval {
  return !!approval && !approval.emergency && !approval.started_before;
}

type Asked = Exclude<ApprovalWaitsFor, { kind: "nobody" }>;

/**
 * Who decides now, of who was asked: the approver, or the backup when the
 * approver can't, or nobody (rules 2 and 11). `people` is everyone who may
 * decide at the site. Where the rule lets nobody approve work they asked
 * for, the person who raised it is left out.
 */
export function approvalDeciders(asked: {
  approver: Asked;
  backup: { id: string; name: string };
  forbid_own_request: boolean;
  raised_by: string;
  people: readonly { id: string; roles: readonly Role[] }[];
}): Pick<WorkOrderApproval, "waits_for" | "backup"> {
  const { approver, backup, forbid_own_request, raised_by } = asked;
  const people = asked.people.filter(
    (person) => !(forbid_own_request && person.id === raised_by),
  );
  const approverCan = people.some((person) =>
    approver.kind === "role"
      ? person.roles.includes(approver.role)
      : person.id === approver.id,
  );
  const backupCan = people.some((person) => person.id === backup.id);
  if (approverCan)
    return { waits_for: approver, backup: backupCan ? backup : null };
  return {
    waits_for: backupCan ? { kind: "person", ...backup } : { kind: "nobody" },
    backup: null,
  };
}

function namedOf(value: unknown, path: string): { id: string; name: string } {
  const named = object(value, path);
  return {
    id: str(named.id, `${path}.id`),
    name: str(named.name, `${path}.name`),
  };
}

function waitsForOf(waits: Record<string, unknown>): ApprovalWaitsFor {
  if (waits.kind === "nobody") return { kind: "nobody" };
  return waits.kind === "role"
    ? { kind: "role", role: role(waits.role, "waits_for.role") }
    : { kind: "person", ...namedOf(waits, "waits_for") };
}

/** Reads a work order's approval, or null when it has none this version knows. */
export function workOrderApprovalOf(value: unknown): WorkOrderApproval | null {
  if (!isObject(value) || value.state !== "waiting") return null;
  try {
    return {
      id: str(value.id, "approval.id"),
      state: "waiting",
      started_before: bool(value.started_before, "approval.started_before"),
      emergency: bool(value.emergency, "approval.emergency"),
      rule: namedOf(value.rule, "approval.rule"),
      asked_at: str(value.asked_at, "approval.asked_at"),
      waits_for: waitsForOf(object(value.waits_for, "waits_for")),
      backup:
        value.backup === null ? null : namedOf(value.backup, "approval.backup"),
    };
  } catch (error) {
    if (error instanceof SessionViewError) return null;
    throw error;
  }
}
