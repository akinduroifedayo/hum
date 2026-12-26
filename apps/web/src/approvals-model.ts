import { t } from "@hum/i18n/web";
import {
  type ApprovalDecision,
  type ApprovalFact,
  type ApprovalFactChange,
  type ApprovalItem,
  type ApprovalQueue,
  type ApprovalQueueItem,
  type ApprovalReassigned,
  type ApprovalReservedParts,
  approvalFacts,
  estimatedCostText,
  labourEstimateText,
  moveReasonProblem,
  roleName,
  siteClock,
  siteDayTime,
  siteToday,
  urgencyLabels,
  workTypeLabels,
} from "@hum/session";
import { firstName } from "./device.ts";
import type { ApprovalsWaiting } from "./notifications-model.ts";
import { readinessCopy } from "./readiness-copy.ts";
import { whoDecides } from "./work-order-approval-model.ts";

/**
 * Deciding a work order's approval on the web (#1488, DESIGN.md "Where a
 * person decides"): the queue's rows, what the item says, and the foot, which
 * alone says whether this person can answer.
 */

/** Waits for this reader: theirs to answer, or, for an Admin, nobody's. */
export const waitsForReader = (
  item: Pick<ApprovalQueueItem, "waits_for_me" | "waits_for">,
): boolean => item.waits_for_me || item.waits_for.kind === "nobody";

/**
 * The queue without the ones this page knows are answered, so a list read
 * before the answer can't bring one back or count it.
 */
export function withoutAnswered(
  queue: ApprovalQueue,
  answered: ReadonlySet<string>,
): ApprovalQueue {
  const gone = queue.items.filter((i) => answered.has(i.approval_id));
  if (gone.length === 0) return queue;
  const items = queue.items.filter((i) => !answered.has(i.approval_id));
  const count = Math.max(0, queue.count - gone.filter(waitsForReader).length);
  return {
    ...queue,
    count,
    // Hum's own age stands until the oldest itself is answered.
    oldest_asked_at:
      count === 0
        ? null
        : gone.some((i) => i.asked_at === queue.oldest_asked_at)
          ? (items.find(waitsForReader)?.asked_at ?? null)
          : queue.oldest_asked_at,
    items,
  };
}

/** What waits for the reader, for `Waiting for you`. */
export function approvalsWaiting(
  queue: ApprovalQueue | null,
): ApprovalsWaiting {
  if (!queue?.available) return null;
  return { count: queue.count, oldest_at: queue.oldest_asked_at };
}

export type AnsweredRow = {
  row: ApprovalQueueItem;
  decision: ApprovalDecision["decision"];
};

export function answeredRow(
  item: ApprovalItem,
  { decision }: ApprovalDecision,
): AnsweredRow {
  return {
    row: { ...item, waits_for: item.waits_for ?? { kind: "nobody" } },
    decision,
  };
}

export type QueueRow = {
  row: ApprovalQueueItem;
  decision: ApprovalDecision["decision"] | null;
};

/** What waits, oldest first, with the ones answered on this visit still in place. */
export function queueRows(
  items: readonly ApprovalQueueItem[],
  answered: readonly AnsweredRow[],
): QueueRow[] {
  const known = new Set(answered.map(({ row }) => row.approval_id));
  return [
    ...items
      .filter((row) => !known.has(row.approval_id))
      .map((row) => ({ row, decision: null })),
    ...answered,
  ].sort(
    (a, b) =>
      Date.parse(a.row.asked_at) - Date.parse(b.row.asked_at) ||
      a.row.approval_id.localeCompare(b.row.approval_id),
  );
}

/** The one to open after `id`: the next that still waits, or the first. */
export function nextWaiting(
  rows: readonly QueueRow[],
  id: string | null,
): string | null {
  const at = rows.findIndex(({ row }) => row.approval_id === id);
  const waits = ({ row, decision }: QueueRow) =>
    decision === null && row.approval_id !== id;
  return (
    (rows.slice(at + 1).find(waits) ?? rows.find(waits))?.row.approval_id ??
    null
  );
}

export function askedByText({
  asked_by,
}: Pick<ApprovalQueueItem, "asked_by">): string {
  switch (asked_by.kind) {
    case "person":
      return t("web.approvals.askedBy", { name: asked_by.name });
    case "pm":
      return t("web.approvals.raisedByPm", { name: asked_by.name });
    case "agent":
      return t("web.approvals.raisedBy", { name: asked_by.name });
    case "hum":
      return t("web.approvals.raisedByHum");
  }
}

export function startedText(
  started: ApprovalQueueItem["started"],
): string | null {
  return started === "emergency"
    ? t("web.approvals.emergencyStarted")
    : started === "started"
      ? t("web.approvals.alreadyStarted")
      : null;
}

const either = (first: string, second: string | null | undefined) =>
  second ? t("web.approvals.either", { first, second }) : first;

/** Who can decide now, or null when nobody can. */
export function decidersText({
  waits_for,
  backup,
}: Pick<ApprovalQueueItem, "backup"> & {
  waits_for: ApprovalItem["waits_for"];
}): string | null {
  const who = waits_for && whoDecides(waits_for);
  return who ? either(who, backup?.name) : null;
}

export function costText(item: {
  estimated_cost: number | null;
  currency: string;
}): string {
  return item.estimated_cost === null
    ? t("web.estimatedCost.none")
    : estimatedCostText(item.currency, item.estimated_cost);
}

export function reservedText(
  parts: ApprovalReservedParts,
  currency: string,
): string {
  if (parts.lines.length === 0) return t("web.estimatedCost.none");
  if (parts.amount === null)
    return t("web.approvals.partsUnpriced", { count: parts.unpriced });
  const amount = estimatedCostText(currency, parts.amount);
  return parts.unpriced > 0
    ? t("web.approvals.partsSomeUnpriced", { amount, count: parts.unpriced })
    : amount;
}

/**
 * What the rule matched, one line for each condition, from what Hum kept when
 * it asked. The rule and the work may both have changed since.
 */
export function matchedLines({ matched, currency }: ApprovalItem): string[] {
  if (!matched) return [];
  const { work_type, cost_over, place, work } = matched;
  const lines: string[] = [];
  if (work_type)
    lines.push(
      t("web.approvalRules.matches.type", { type: workTypeLabels[work_type] }),
    );
  if (cost_over !== null) {
    const limit = estimatedCostText(currency, cost_over);
    lines.push(
      work.estimated_cost === null
        ? t("web.approvalRules.matches.cost", { amount: limit })
        : t("web.approvals.matchedCost", {
            amount: estimatedCostText(currency, work.estimated_cost),
            limit,
          }),
    );
  }
  if (place) {
    const on = work.asset ?? work.location;
    lines.push(
      !on
        ? t("web.approvalRules.matches.place", { place: place.name })
        : on.id === place.id
          ? place.name
          : t("web.approvals.matchedPlace", {
              name: on.name,
              place: place.name,
            }),
    );
  }
  return lines.length > 0 ? lines : [t("web.approvalRules.matches.every")];
}

/** The heading over the readiness checks, or null when they have no place here. */
export function readinessHeading({
  readiness,
  started,
  state,
}: ApprovalItem): string | null {
  if (readiness.length === 0 || state === "ended") return null;
  if (!started) return t("web.approvals.beforeStart");
  const count = readiness.filter(({ met }) => !met).length;
  return count > 0
    ? t("web.orderPage.checksNotMet", { count })
    : readinessCopy.heading;
}

function decided(item: ApprovalItem): ApprovalDecision | null {
  return item.state === "approved" || item.state === "rejected"
    ? item.decided
    : null;
}

/** `at 09:14`, or `on Wed 23 Dec, 14:20` for another day. */
function atText(at: string, timeZone: string, now: Date): string {
  return siteToday(new Date(at), timeZone) === siteToday(now, timeZone)
    ? t("web.approvals.at", { time: siteClock(at, timeZone) })
    : t("web.approvals.on", { time: siteDayTime(at, timeZone) });
}

/** `today, 08:30`, or `on Wed 23 Dec, 14:40`. */
function endedAt(at: string, timeZone: string, now: Date): string {
  return siteToday(new Date(at), timeZone) === siteToday(now, timeZone)
    ? t("web.approvals.today", { time: siteClock(at, timeZone) })
    : t("web.approvals.on", { time: siteDayTime(at, timeZone) });
}

function endedText(item: ApprovalItem, timeZone: string, now: Date): string {
  const { ended } = item;
  if (!ended) return "";
  const when = endedAt(ended.at, timeZone, now);
  const rule = item.rule.name;
  const who = ended.by?.name;
  switch (ended.cause) {
    case "cancelled":
      return who
        ? t("web.approvals.ended.cancelledBy", { who, when })
        : t("web.approvals.ended.cancelled", { when });
    case "rule_off":
      return who
        ? t("web.approvals.ended.ruleOffBy", { who, rule, when })
        : t("web.approvals.ended.ruleOff", { rule, when });
    case "rule_removed":
      return who
        ? t("web.approvals.ended.ruleRemovedBy", { who, rule, when })
        : t("web.approvals.ended.ruleRemoved", { rule, when });
    case "site_off":
      return who
        ? t("web.approvals.ended.siteOffBy", { who, when })
        : t("web.approvals.ended.siteOff", { when });
    case "replaced":
      return t("web.approvals.ended.replaced");
    case "no_longer_needed":
      return t("web.approvals.ended.notNeeded");
  }
}

export type Foot =
  /** This person can answer. */
  | { kind: "decide"; text: string; own: boolean }
  /** It waits, and not for this person. */
  | { kind: "waits"; text: string; nobody: boolean }
  /** Nobody is asked any more. */
  | { kind: "over"; title: string; lines: string[]; reason: string | null };

/** Who else this person's answer waits beside, or null for nobody. */
function otherDecider(item: ApprovalItem, personId: string): string | null {
  const { waits_for } = item;
  if (waits_for?.kind === "person" && waits_for.id !== personId)
    return waits_for.name;
  if (waits_for?.kind === "role" && item.you.as === "backup")
    return whoDecides(waits_for);
  return item.backup && item.backup.id !== personId ? item.backup.name : null;
}

/** Any holder of the role can answer, so the words can't name only this reader. */
const asksRole = ({ waits_for, you }: ApprovalItem) =>
  waits_for?.kind === "role" && you.as === "approver";

export function footOf(
  item: ApprovalItem,
  personId: string,
  timeZone: string,
  now: Date,
): Foot {
  const by = decided(item);
  if (by) {
    const when = atText(by.at, timeZone, now);
    const mine = by.by.id === personId;
    const approved = by.decision === "approved";
    const who = by.by.name;
    const first = firstName(who);
    return {
      kind: "over",
      title: mine
        ? approved
          ? t("web.approvals.youApproved", { when })
          : t("web.approvals.youRejected", { when })
        : approved
          ? t("web.approvals.theyApproved", { who, when })
          : t("web.approvals.theyRejected", { who, when }),
      lines: mine
        ? []
        : [
            by.decided_as === "backup"
              ? t("web.approvals.asBackup", { who: first })
              : t("web.approvals.asApprover", { who: first }),
          ],
      reason: by.reason,
    };
  }
  if (item.state !== "waiting")
    return {
      kind: "over",
      title: t("web.approvals.ended.title"),
      lines: [endedText(item, timeZone, now)].filter(Boolean),
      reason: null,
    };
  const who = decidersText(item);
  if (item.you.may_decide) {
    const other = otherDecider(item, personId);
    return {
      kind: "decide",
      text: item.started
        ? t("web.approvals.startedFoot")
        : item.emergency
          ? t("web.approvals.emergencyFoot")
          : asksRole(item) && who
            ? t("web.approvals.nobodyStartsUntil", { who })
            : other
              ? t("web.approvals.untilYouOr", { who: other })
              : t("web.approvals.untilYou"),
      own: item.you.own_request,
    };
  }
  if (!who)
    return {
      kind: "waits",
      text: t("web.workOrderApproval.nobody"),
      nobody: true,
    };
  if (item.you.barred_own_request) {
    const left =
      item.waits_for?.kind === "role" && item.you.as === "approver"
        ? t("web.approvals.anotherRole", {
            role: roleName(item.waits_for.role),
          })
        : (item.waits_for && whoDecides(item.waits_for)) || who;
    const backup = item.backup?.id === personId ? null : item.backup?.name;
    return {
      kind: "waits",
      text: t("web.approvals.ownBarred", { who: either(left, backup) }),
      nobody: false,
    };
  }
  return {
    kind: "waits",
    text:
      item.waits_for?.kind === "role"
        ? t("web.approvals.decidesThis", {
            who: either(
              t("web.approvals.anyRole", {
                role: roleName(item.waits_for.role),
              }),
              item.backup?.name ?? null,
            ),
          })
        : t("web.approvals.decidesThis", { who }),
    nobody: false,
  };
}

/** What the reject dialog says will happen. */
export function rejectIntro(item: ApprovalItem, personId: string): string {
  if (item.started) return t("web.approvals.rejectStarted");
  const who = asksRole(item) ? decidersText(item) : null;
  if (who) return t("web.approvals.rejectUntil", { who });
  const other = otherDecider(item, personId);
  return other
    ? t("web.approvals.rejectUntilYouOr", { who: other })
    : t("web.approvals.rejectUntilYou");
}

export function rejectProblem(reason: string): string | null {
  switch (moveReasonProblem(reason.trim())) {
    case "blank":
      return t("web.approvals.reasonBlank");
    case "too_long":
      return t("web.approvals.reasonLong");
    default:
      return null;
  }
}

/** One fact that moved while the item was open. `at` is null when only this page saw it. */
export type SeenChange = Pick<ApprovalFactChange, "field"> & {
  by: string | null;
  at: string | null;
};

const factText: Record<ApprovalFact, (item: ApprovalItem) => string> = {
  title: (item) => item.work_order.title,
  description: ({ facts }) => facts.description ?? t("web.estimatedCost.none"),
  work_type: ({ facts }) => workTypeLabels[facts.work_type],
  asset: ({ asset }) => asset?.name ?? t("web.estimatedCost.none"),
  location: ({ location }) => location?.name ?? t("web.estimatedCost.none"),
  priority: ({ facts }) => String(facts.priority),
  urgency: ({ facts }) => urgencyLabels[facts.urgency],
  finish_by: ({ facts }) => facts.finish_by,
  labour_hours: ({ facts }) => labourEstimateText(facts.labour_hours),
  estimated_cost: costText,
  reserved_parts: ({ facts, currency }) =>
    JSON.stringify(facts.reserved_parts.lines) +
    reservedText(facts.reserved_parts, currency),
};

/**
 * What to say changed: Hum's own list with who and when, and any other fact
 * this page can see is different. A later word on a fact replaces an earlier.
 */
export function seenChanges(
  before: ApprovalItem | null,
  after: ApprovalItem,
  told: readonly ApprovalFactChange[],
  earlier: readonly SeenChange[] = [],
): SeenChange[] {
  const seen = new Map(earlier.map((change) => [change.field, change]));
  if (before && before.facts_version !== after.facts_version)
    for (const field of approvalFacts)
      if (factText[field](before) !== factText[field](after))
        seen.set(field, { field, by: null, at: null });
  for (const { field, by, at } of told)
    seen.set(field, { field, by: by?.name ?? null, at });
  return [...seen.values()];
}

const FACT_NAMES: Record<ApprovalFact, () => string> = {
  title: () => t("web.approvals.fact.title"),
  description: () => t("web.approvals.fact.description"),
  work_type: () => t("web.approvals.fact.workType"),
  asset: () => t("web.approvals.fact.asset"),
  location: () => t("web.approvals.fact.location"),
  priority: () => t("web.approvals.fact.priority"),
  urgency: () => t("web.approvals.fact.urgency"),
  finish_by: () => t("web.approvals.fact.finishBy"),
  labour_hours: () => t("web.approvals.fact.labourHours"),
  estimated_cost: () => t("web.approvals.fact.estimatedCost"),
  reserved_parts: () => t("web.approvals.fact.reservedParts"),
};

/** `Priya Nair changed the estimated cost to $5,200 at 09:20.` */
export function changeLine(
  { field, by, at }: SeenChange,
  item: ApprovalItem,
  timeZone: string,
  now: Date,
): string {
  const fact = FACT_NAMES[field]();
  // Its new words show in full in the item, and may be long.
  const value =
    field === "description"
      ? null
      : field === "finish_by"
        ? siteDayTime(item.facts.finish_by, timeZone)
        : field === "reserved_parts"
          ? reservedText(item.facts.reserved_parts, item.currency)
          : factText[field](item);
  const when = at && atText(at, timeZone, now);
  if (by && when)
    return value === null
      ? t("web.approvals.changedBy", { who: by, fact, when })
      : t("web.approvals.changedByTo", { who: by, fact, value, when });
  if (when)
    return value === null
      ? t("web.approvals.changedAt", { fact, when })
      : t("web.approvals.changedAtTo", { fact, value, when });
  return value === null
    ? t("web.approvals.changedSince", { fact })
    : t("web.approvals.changedSinceTo", { fact, value });
}

/** Who the approval's own record asks: a name, or any holder of a role. */
export const askedApproverText = ({ asked: { approver } }: ApprovalItem) =>
  approver.kind === "role"
    ? t("web.approvals.anyRole", { role: roleName(approver.role) })
    : approver.name;

/** Whether two readings of one approval ask the same approver. */
export const sameApprover = (a: ApprovalItem, b: ApprovalItem): boolean => {
  const key = ({ asked: { approver } }: ApprovalItem) =>
    approver.kind === "role" ? approver.role : approver.id;
  return key(a) === key(b);
};

/** The approval once it moved, until it is read again. */
export const movedTo = (
  item: ApprovalItem,
  { version, approver }: ApprovalReassigned,
): ApprovalItem => ({
  ...item,
  version,
  waits_for: { kind: "person", ...approver },
  backup: item.asked.backup.can_decide ? item.asked.backup : null,
  asked: {
    ...item.asked,
    approver: { kind: "person", ...approver, can_decide: true },
  },
  you:
    item.you.as === "approver"
      ? { ...item.you, may_decide: false, as: null, barred_own_request: false }
      : item.you,
});

/** What the foot says, in one piece, for a screen reader to hear once. */
export function footSays(
  foot: Foot,
  changes: readonly string[],
  unsent: boolean,
): string {
  const left = unsent ? [t("web.approvals.unsent")] : [];
  switch (foot.kind) {
    case "over":
      return [
        `${foot.title}.`,
        ...foot.lines,
        ...(foot.reason
          ? [t("web.approvals.quoted", { reason: foot.reason })]
          : []),
        ...left,
      ].join(" ");
    case "waits":
      return [...changes, foot.text, ...left].join(" ");
    case "decide":
      return changes.join(" ");
  }
}

export interface ReassignWords {
  intro: string;
  /** Null when the approver can't decide any more, so there is nobody to keep. */
  keep: string | null;
  /** What doesn't change. Null when neither the backup nor the rule is left. */
  stays: string | null;
  alreadyDecides: string | null;
}

/**
 * Reassigning replaces the approver this approval asks, also while the backup
 * stands in. The rule is as it is now, and may name someone else already.
 */
export function reassignWords(
  item: ApprovalItem,
  siteName: string,
): ReassignWords {
  const { approver, backup } = item.asked;
  const role =
    approver.kind === "role"
      ? t("web.approvals.roleHolders", { role: roleName(approver.role) })
      : null;
  const who = approver.kind === "role" ? (role ?? "") : approver.name;
  const next = item.reassign?.rule;
  const rule =
    next &&
    t("web.approvals.ruleGoesTo", {
      rule: next.name,
      who: whoDecides(next.approver) ?? "",
    });
  const kept = backup.can_decide ? { backup: backup.name } : null;
  return {
    intro: role
      ? t("web.approvals.reassignFromRole", { role, site: siteName })
      : t("web.approvals.reassignFrom", { who }),
    keep: approver.can_decide ? t("web.approvals.keep", { who }) : null,
    stays: kept
      ? rule
        ? t("web.approvals.backupStays", { ...kept, rule })
        : t("web.approvals.backupKept", kept)
      : (rule ?? null),
    alreadyDecides: kept && t("web.approvals.backupDecides", kept),
  };
}
