import { t } from "@hum/i18n/session";
import {
  type ApprovalAskedAgain,
  type ApprovalWorkSeen,
  askedAgainOf,
  workTypeOf,
} from "./approval-asked-again.ts";
import { type ApprovalApprover, approvalApproverOf } from "./approval-rules.ts";
import type { LabourPlan } from "./labour-estimate.ts";
import {
  amount,
  amountOrNull,
  bool,
  codedOrNull,
  list,
  named,
  namedOrNull,
  object,
  oneOf,
  role,
  SessionViewError,
  str,
  strOrNull,
} from "./parse.ts";
import type { Role } from "./roles.ts";
import {
  type TitleBy,
  titleByOf,
  type WordsBy,
  wordsByOf,
} from "./words-by.ts";
import { type ApprovalWaitsFor, waitsForOf } from "./work-order-approval.ts";
import {
  type ApprovalDecision,
  parseApprovalDecision,
} from "./work-order-approval-decision.ts";
import {
  isPriority,
  isUrgency,
  type Priority,
  type Urgency,
} from "./work-order-priority.ts";
import { type Readiness, readinessOf } from "./work-order-readiness.ts";
import {
  estimatedCostText,
  isWorkType,
  type WorkType,
  workTypeLabels,
} from "./work-orders.ts";

/** The paths of an approval (#1488). A key or an agent is refused on each. */
export const approvalPaths = {
  queue: (site: string, scope: ApprovalQueue["scope"] = "me") =>
    `/api/sites/${site}/work-order-approvals?for=${scope}`,
  item: (approval: string) => `/api/work-order-approvals/${approval}`,
  decision: (approval: string) =>
    `/api/work-order-approvals/${approval}/decision`,
  /** Similar past fixes, with what each took and cost (#1492). */
  pastWork: (approval: string) =>
    `/api/work-order-approvals/${approval}/similar-fixes`,
  /** GET what is written, or POST to have the AI write it. */
  brief: (approval: string) => `/api/work-order-approvals/${approval}/brief`,
  reassign: (approval: string) =>
    `/api/work-order-approvals/${approval}/reassign`,
  submitAgain: (workOrder: string) =>
    `/api/work-orders/${workOrder}/submit-approval`,
};

/** Who raised the work order: for work from a request, the planner who accepted it. */
export type AskedBy =
  | { kind: "person"; id: string; name: string }
  | { kind: "pm"; id: string; name: string }
  | { kind: "agent"; id: string; name: string }
  | { kind: "hum" };

interface ApprovalSummary {
  approval_id: string;
  work_order: { id: string; code: string | null; title: string } & TitleBy;
  asset: { id: string; code: string | null; name: string } | null;
  location: { id: string; name: string } | null;
  asked_at: string;
  asked_by: AskedBy;
  estimated_cost: number | null;
  currency: string;
  /** Null while the work has not started. */
  started: "emergency" | "started" | null;
  /** Who can also decide now. Null when nobody else can. */
  backup: { id: string; name: string } | null;
  waits_for_me: boolean;
}

export interface ApprovalQueueItem extends ApprovalSummary {
  waits_for: ApprovalWaitsFor;
}

/** The approvals that wait at one site, oldest first. */
export interface ApprovalQueue {
  scope: "me" | "everyone";
  /** The reader is someone who can be asked, so the queue is theirs to see. */
  available: boolean;
  may_see_everyone: boolean;
  /**
   * What waits for the reader, whatever the scope. For an Admin it also
   * counts, and `me` also lists, what nobody is left to decide.
   */
  count: number;
  /** When the oldest of those `count` was asked. Null when it is 0. */
  oldest_asked_at: string | null;
  items: ApprovalQueueItem[];
}

export interface ApprovalReservedParts {
  lines: { part_id: string; name: string; quantity: number; unit: string }[];
  /** What the priced ones come to; null when none has a price. */
  amount: number | null;
  /** How many have no price, so aren't in `amount`. */
  unpriced: number;
}

export type ApprovalEndCause =
  | "cancelled"
  | "rule_off"
  | "rule_removed"
  | "site_off"
  /** Another rule asked about it instead. */
  | "replaced"
  /** Submitted again, and no rule asks about it any more. */
  | "no_longer_needed";

/**
 * Why a rule asked, as both were at that moment: a later edit of the rule or
 * the work never changes it. A condition the rule didn't have is null, and
 * with none at all it covers all work.
 */
export interface ApprovalMatch {
  work_type: WorkType | null;
  /** Asked above this estimated cost. */
  cost_over: number | null;
  place: {
    kind: "asset" | "location";
    id: string;
    code: string | null;
    name: string;
  } | null;
  work: ApprovalWorkSeen;
  /** Only where an edit crossed a rule after someone had decided. */
  asked_again?: ApprovalAskedAgain;
}

/**
 * Who this approval asks, by its own record: after a reassignment, the new
 * approver. `can_decide` is about this approval, now, and never says why not.
 * It is false once the approval no longer waits, as nobody can decide it then.
 */
export interface ApprovalAsked {
  approver:
    | { kind: "person"; id: string; name: string; can_decide: boolean }
    /** `can_decide`: at least one person holding it can. */
    | { kind: "role"; role: Role; can_decide: boolean };
  backup: { id: string; name: string; can_decide: boolean };
}

export interface ApprovalItem extends ApprovalSummary {
  /** Sent back to reassign it. */
  version: number;
  /** Sent back with a decision. It changes with any fact, and means nothing else. */
  facts_version: string;
  state: "waiting" | ApprovalDecision["decision"] | "ended";
  /**
   * Emergency work, whether or not it started: `started` says that. It frees
   * a start only while `state` is "waiting". Rejected before its start, it is
   * held like any other.
   */
  emergency: boolean;
  /** Null once nobody is asked any more. */
  waits_for: ApprovalWaitsFor | null;
  asked: ApprovalAsked;
  facts: {
    description: string | null;
    /** The program whose words the description still is (#1475). */
    description_by?: WordsBy;
    work_type: WorkType;
    priority: Priority;
    urgency: Urgency;
    finish_by: string;
    /** Read with `labourEstimateText`, which also says what is missing. */
    labour_hours: LabourPlan;
    estimated_cost: number | null;
    reserved_parts: ApprovalReservedParts;
  };
  /** Its name is the one it had when it asked. */
  rule: { id: string; name: string };
  /** Null when Hum didn't keep it, which says nothing of the rule as it is now. */
  matched: ApprovalMatch | null;
  /** The work order's own. Not one of the facts, so a mark on it refuses no answer. */
  readiness: Readiness;
  you: {
    may_decide: boolean;
    as: ApprovalDecision["decided_as"] | null;
    own_request: boolean;
    /** They asked for the work, and the rule leaves it to someone else. */
    barred_own_request: boolean;
  };
  /** Only for the site's Admins, while it waits. */
  reassign: {
    /** Who it can go to. */
    people: { id: string; name: string }[];
    /**
     * The rule as it is now, whose approver the next approval goes to. Null
     * when it asks nobody any more: it or the site's rules are off, or it was
     * removed.
     */
    rule: { id: string; name: string; approver: ApprovalApprover } | null;
  } | null;
  decided: ApprovalDecision | null;
  ended: {
    cause: ApprovalEndCause;
    by: { id: string; name: string } | null;
    at: string;
  } | null;
  /** Earlier decisions on this work order, newest first. */
  history: ApprovalDecision[];
}

function askedByOf(value: unknown): AskedBy {
  const sent = object(value, "asked_by");
  const kind = oneOf(
    sent.kind,
    ["person", "pm", "agent", "hum"],
    "asked_by.kind",
  );
  return kind === "hum" ? { kind } : { kind, ...named(sent, "asked_by") };
}

function summaryOf(sent: Record<string, unknown>): ApprovalSummary {
  const order = object(sent.work_order, "work_order");
  return {
    approval_id: str(sent.approval_id, "approval_id"),
    work_order: {
      id: str(order.id, "work_order.id"),
      code: strOrNull(order.code, "work_order.code"),
      title: str(order.title, "work_order.title"),
      ...titleByOf(order),
    },
    asset: codedOrNull(sent.asset, "asset"),
    location: namedOrNull(sent.location, "location"),
    asked_at: str(sent.asked_at, "asked_at"),
    asked_by: askedByOf(sent.asked_by),
    estimated_cost: amountOrNull(sent.estimated_cost, "estimated_cost"),
    currency: str(sent.currency, "currency"),
    started:
      sent.started === null
        ? null
        : oneOf(sent.started, ["emergency", "started"], "started"),
    backup: namedOrNull(sent.backup, "backup"),
    waits_for_me: bool(sent.waits_for_me, "waits_for_me"),
  };
}

export function parseApprovalQueue(body: unknown): ApprovalQueue {
  const queue = object(body, "approval_queue");
  return {
    scope: oneOf(queue.scope, ["me", "everyone"], "scope"),
    available: bool(queue.available, "available"),
    may_see_everyone: bool(queue.may_see_everyone, "may_see_everyone"),
    count: amount(queue.count, "count"),
    oldest_asked_at: strOrNull(queue.oldest_asked_at, "oldest_asked_at"),
    items: list(queue.items, "items").map((raw) => {
      const item = object(raw, "item");
      return {
        ...summaryOf(item),
        waits_for: waitsForOf(object(item.waits_for, "waits_for")),
      };
    }),
  };
}

function factsOf(value: unknown): ApprovalItem["facts"] {
  const facts = object(value, "facts");
  const { work_type, priority, urgency } = facts;
  if (!isWorkType(work_type) || !isPriority(priority) || !isUrgency(urgency))
    throw new SessionViewError("facts are not readable");
  const labour = object(facts.labour_hours, "labour_hours");
  const parts = object(facts.reserved_parts, "reserved_parts");
  const description_by = wordsByOf(facts.description_by);
  return {
    description: strOrNull(facts.description, "description"),
    ...(description_by && { description_by }),
    work_type,
    priority,
    urgency,
    finish_by: str(facts.finish_by, "finish_by"),
    labour_hours: {
      estimated_hours: amountOrNull(labour.estimated_hours, "estimated_hours"),
      planned_headcount: amountOrNull(
        labour.planned_headcount,
        "planned_headcount",
      ),
      labour_hours_override: amountOrNull(
        labour.labour_hours_override,
        "labour_hours_override",
      ),
    },
    estimated_cost: amountOrNull(facts.estimated_cost, "estimated_cost"),
    reserved_parts: {
      lines: list(parts.lines, "lines").map((raw) => {
        const line = object(raw, "line");
        return {
          part_id: str(line.part_id, "line.part_id"),
          name: str(line.name, "line.name"),
          quantity: amount(line.quantity, "line.quantity"),
          unit: str(line.unit, "line.unit"),
        };
      }),
      amount: amountOrNull(parts.amount, "amount"),
      unpriced: amount(parts.unpriced, "unpriced"),
    },
  };
}

function matchOf(value: unknown): ApprovalMatch | null {
  if (value === null || value === undefined) return null;
  const sent = object(value, "matched");
  const work = object(sent.work, "matched.work");
  const place = codedOrNull(sent.place, "matched.place");
  const asked_again = askedAgainOf(sent.asked_again);
  return {
    work_type:
      sent.work_type === null
        ? null
        : workTypeOf(sent.work_type, "matched.work_type"),
    cost_over: amountOrNull(sent.cost_over, "matched.cost_over"),
    place: place && {
      kind: oneOf(
        object(sent.place, "matched.place").kind,
        ["asset", "location"],
        "matched.place.kind",
      ),
      ...place,
    },
    work: {
      work_type: workTypeOf(work.work_type, "matched.work.work_type"),
      estimated_cost: amountOrNull(
        work.estimated_cost,
        "matched.work.estimated_cost",
      ),
      asset: codedOrNull(work.asset, "matched.work.asset"),
      location: namedOrNull(work.location, "matched.work.location"),
    },
    ...(asked_again && { asked_again }),
  };
}

function askedOf(value: unknown): ApprovalAsked {
  const asked = object(value, "asked");
  const approver = object(asked.approver, "asked.approver");
  const backup = object(asked.backup, "asked.backup");
  const kind = oneOf(approver.kind, ["person", "role"], "asked.approver.kind");
  const can_decide = bool(approver.can_decide, "asked.approver.can_decide");
  return {
    approver:
      kind === "role"
        ? { kind, role: role(approver.role, "asked.approver.role"), can_decide }
        : { kind, ...named(approver, "asked.approver"), can_decide },
    backup: {
      ...named(backup, "asked.backup"),
      can_decide: bool(backup.can_decide, "asked.backup.can_decide"),
    },
  };
}

function reassignOf(value: unknown): ApprovalItem["reassign"] {
  if (value === null) return null;
  const reassign = object(value, "reassign");
  const rule =
    reassign.rule === null ? null : object(reassign.rule, "reassign.rule");
  return {
    people: list(reassign.people, "people").map((person) =>
      named(person, "person"),
    ),
    rule: rule && {
      ...named(rule, "reassign.rule"),
      approver: approvalApproverOf(rule.approver),
    },
  };
}

export function parseApprovalItem(body: unknown): ApprovalItem {
  const item = object(body, "approval_item");
  const you = object(item.you, "you");
  const ended = item.ended === null ? null : object(item.ended, "ended");
  return {
    ...summaryOf(item),
    version: amount(item.version, "version"),
    facts_version: str(item.facts_version, "facts_version"),
    state: oneOf(
      item.state,
      ["waiting", "approved", "rejected", "ended"],
      "state",
    ),
    emergency: bool(item.emergency, "emergency"),
    waits_for:
      item.waits_for === null
        ? null
        : waitsForOf(object(item.waits_for, "waits_for")),
    asked: askedOf(item.asked),
    facts: factsOf(item.facts),
    rule: named(item.rule, "rule"),
    matched: matchOf(item.matched),
    readiness: readinessOf(list(item.readiness, "readiness")),
    you: {
      may_decide: bool(you.may_decide, "you.may_decide"),
      as:
        you.as === null
          ? null
          : oneOf(you.as, ["approver", "backup"], "you.as"),
      own_request: bool(you.own_request, "you.own_request"),
      barred_own_request: bool(
        you.barred_own_request,
        "you.barred_own_request",
      ),
    },
    reassign: reassignOf(item.reassign),
    decided: item.decided === null ? null : parseApprovalDecision(item.decided),
    ended: ended && {
      cause: oneOf(
        ended.cause,
        [
          "cancelled",
          "rule_off",
          "rule_removed",
          "site_off",
          "replaced",
          "no_longer_needed",
        ],
        "ended.cause",
      ),
      by: namedOrNull(ended.by, "ended.by"),
      at: str(ended.at, "ended.at"),
    },
    history: list(item.history, "history").map(parseApprovalDecision),
  };
}

export type ApprovalSubmitOutcome = "asked" | "no_longer_needed";

export function parseApprovalSubmitOutcome(
  body: unknown,
): ApprovalSubmitOutcome {
  return oneOf(
    object(body, "submitted").outcome,
    ["asked", "no_longer_needed"],
    "outcome",
  );
}

/** `Asked again because the estimated cost went from $2,400 to $4,850.` */
export function askedAgainText(
  again: ApprovalAskedAgain,
  currency: string,
): string {
  const { estimated_cost, work_type, asset, location } = again;
  const cost = (value: number | null) =>
    value === null
      ? t("session.approvalAskedAgain.noEstimate")
      : estimatedCostText(currency, value);
  const place = (value: { name: string } | null) =>
    value?.name ?? t("session.approvalAskedAgain.noPlace");
  const causes = [
    ...(estimated_cost
      ? [
          t("session.approvalAskedAgain.estimatedCost", {
            from: cost(estimated_cost.from),
            to: cost(estimated_cost.to),
          }),
        ]
      : []),
    ...(work_type
      ? [
          t("session.approvalAskedAgain.workType", {
            from: workTypeLabels[work_type.from],
            to: workTypeLabels[work_type.to],
          }),
        ]
      : []),
    ...(asset
      ? [
          t("session.approvalAskedAgain.asset", {
            from: place(asset.from),
            to: place(asset.to),
          }),
        ]
      : []),
    ...(location
      ? [
          t("session.approvalAskedAgain.location", {
            from: place(location.from),
            to: place(location.to),
          }),
        ]
      : []),
  ];
  const last = causes.at(-1) ?? "";
  return t("session.approvalAskedAgain.because", {
    cause:
      causes.length < 2
        ? last
        : t("session.approvalAskedAgain.and", {
            // The phone's Hermes has no Intl.ListFormat (#501).
            first: causes.slice(0, -1).join(", "),
            last,
          }),
  });
}
