import {
  type ApprovalAskedAgain,
  askedAgainOf,
} from "./approval-asked-again.ts";
import {
  amount,
  bool,
  isObject,
  named,
  object,
  role,
  SessionViewError,
  str,
} from "./parse.ts";
import type { Role } from "./roles.ts";
import {
  type ApprovalDecision,
  decisionStopsStart,
  parseApprovalDecision,
} from "./work-order-approval-decision.ts";

/** Who a waiting approval waits for now. */
export type ApprovalWaitsFor =
  | { kind: "person"; id: string; name: string }
  /** Any one person holding it. */
  | { kind: "role"; role: Role }
  /** Nobody left can decide, until an Admin reassigns it. */
  | { kind: "nobody" };

/** An approval that waits, beside a work order's status (Approval rules 4 to 7). */
export interface WaitingApproval {
  id: string;
  /** Sent back to reassign it. */
  version: number;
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
  /** Why it was asked again. Missing on a first ask, and where Hum doesn't know. */
  asked_again?: ApprovalAskedAgain;
}

/** A decision that stands beside a work order's status (Approval rules 4 to 8). */
export interface DecidedApproval {
  id: string;
  state: ApprovalDecision["decision"];
  /** The work started before the decision, so a rejection stops nothing. */
  started_before: boolean;
  rule: { id: string; name: string };
  decided: ApprovalDecision;
  /**
   * Only for someone who may submit a rejection again. `locked` says why it
   * isn't `allowed` yet.
   */
  submit_again: { allowed: boolean; locked: "nothing_changed" | null } | null;
}

/** Something holds the start, and the reader can't be told what or can't read it. */
export interface HeldApproval {
  state: "held";
}

export type WorkOrderApproval =
  | WaitingApproval
  | DecidedApproval
  | HeldApproval;

/**
 * What an answer says of a work order's approval. A missing key says nothing:
 * the sender didn't look, so it never means there is none. Null means Hum
 * looked, and none waits or stands decided.
 */
export interface SaysApproval {
  approval?: WorkOrderApproval | null;
}

/**
 * Which edits of a work order ask for approval: any that changes what the
 * rules read, or only one that crosses into a rule (rules 1, 4 and 9). While
 * its approval is `awaitsSubmitAgain`, no edit asks, whatever this says.
 */
export type ApprovalAsksOn = "change" | "crossing";

export const approvalAsksOnOf = (value: unknown): ApprovalAsksOn | undefined =>
  value === "change" || value === "crossing" ? value : undefined;

/** What a start reads of an approval. */
export type StartApproval =
  | HeldApproval
  | Pick<WaitingApproval, "state" | "emergency" | "started_before">
  | Pick<DecidedApproval, "state" | "started_before">;

/**
 * Whether nobody can start the work until someone approves it (rules 5, 6).
 * False when nothing says so: Hum checks every start again.
 */
export function approvalStopsStart<A extends StartApproval>(
  approval: A | null | undefined,
): approval is A {
  if (!approval) return false;
  switch (approval.state) {
    case "held":
      return true;
    case "waiting":
      return !approval.emergency && !approval.started_before;
    default:
      return decisionStopsStart({
        decision: approval.state,
        started_before: approval.started_before,
      });
  }
}

/** Rejected before any start: an edit asks nobody until it is submitted again (rule 8). */
export const awaitsSubmitAgain = (
  approval: StartApproval | null | undefined,
): boolean => approval?.state === "rejected" && approvalStopsStart(approval);

/**
 * The work order that arrived, for a reader that keeps a copy: where it
 * doesn't say, what the reader already knew of its approval stands.
 */
export function withKnownApproval<W extends SaysApproval>(
  known: SaysApproval | undefined,
  arrived: W,
): W {
  return arrived.approval === undefined && known?.approval !== undefined
    ? { ...arrived, approval: known.approval }
    : arrived;
}

type Asked = Exclude<ApprovalWaitsFor, { kind: "nobody" }>;

/**
 * Who decides now, of who was asked: the approver, or the backup when the
 * approver can't, or nobody (rules 2 and 11). `people` is everyone who may
 * decide at the site. Where the rule lets nobody approve work they asked
 * for, `askers`, everyone who did, are left out.
 */
export function approvalDeciders(asked: {
  approver: Asked;
  backup: { id: string; name: string };
  forbid_own_request: boolean;
  askers: readonly string[];
  people: readonly { id: string; roles: readonly Role[] }[];
}): Pick<WaitingApproval, "waits_for" | "backup"> {
  const { approver, backup, forbid_own_request, askers } = asked;
  const people = asked.people.filter(
    (person) => !(forbid_own_request && askers.includes(person.id)),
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

export function waitsForOf(waits: Record<string, unknown>): ApprovalWaitsFor {
  switch (waits.kind) {
    case "person":
      return { kind: "person", ...named(waits, "waits_for") };
    case "role":
      return { kind: "role", role: role(waits.role, "waits_for.role") };
    case "nobody":
      return { kind: "nobody" };
    default:
      throw new SessionViewError("waits_for.kind is not known");
  }
}

function decidedOf(
  value: Record<string, unknown>,
  state: DecidedApproval["state"],
): DecidedApproval {
  const decided = parseApprovalDecision(value.decided);
  if (decided.decision !== state) throw new SessionViewError("approval.state");
  const again =
    value.submit_again === null
      ? null
      : object(value.submit_again, "approval.submit_again");
  return {
    id: str(value.id, "approval.id"),
    state,
    started_before: bool(value.started_before, "approval.started_before"),
    rule: named(value.rule, "approval.rule"),
    decided,
    submit_again: again && {
      allowed: bool(again.allowed, "submit_again.allowed"),
      locked: again.locked === "nothing_changed" ? "nothing_changed" : null,
    },
  };
}

/**
 * Reads an approval that was sent. One this version can't read still holds
 * the start, and never fails the list it came in.
 */
export function workOrderApprovalOf(value: unknown): WorkOrderApproval | null {
  if (value === null) return null;
  if (!isObject(value)) return { state: "held" };
  try {
    if (value.state === "approved" || value.state === "rejected")
      return decidedOf(value, value.state);
    if (value.state !== "waiting") return { state: "held" };
    const asked_again = askedAgainOf(value.asked_again);
    return {
      id: str(value.id, "approval.id"),
      version: amount(value.version, "approval.version"),
      state: "waiting",
      started_before: bool(value.started_before, "approval.started_before"),
      emergency: bool(value.emergency, "approval.emergency"),
      rule: named(value.rule, "approval.rule"),
      asked_at: str(value.asked_at, "approval.asked_at"),
      waits_for: waitsForOf(object(value.waits_for, "waits_for")),
      backup:
        value.backup === null ? null : named(value.backup, "approval.backup"),
      ...(asked_again && { asked_again }),
    };
  } catch (error) {
    if (error instanceof SessionViewError) return { state: "held" };
    throw error;
  }
}
