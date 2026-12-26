import { t } from "@hum/i18n/web";
import {
  type ApprovalAsksOn,
  type ApprovalRule,
  type ApprovalRulesView,
  type ApprovalWaiting,
  type ApprovalWaitsFor,
  type ApprovalWork,
  approvalDeciders,
  approvalRuleAsked,
  approvalStopsStart,
  dayLabel,
  estimatedCostText,
  hasUnmetChecks,
  permitBlocksStart,
  type Role,
  roleName,
  siteToday,
  type WaitingApproval,
  type WorkOrder,
  type WorkOrderDraft,
  type WorkOrderStatus,
  workTypeLabels,
} from "@hum/session";

/**
 * A work order's approval on the web (#1481, DESIGN.md "On the work order"):
 * the state beside its status, the check that holds the start, and the line
 * above a save that will ask someone. An order nobody said anything about,
 * or that has none, shows nothing.
 */

type Approved = Pick<WorkOrder, "status" | "approval">;

const NOT_STARTED: readonly WorkOrderStatus[] = [
  "requested",
  "approved",
  "planned",
  "scheduled",
  "on_hold",
];

/** Whether an approval holds this work order's first start now. */
export function approvalHolds({ status, approval }: Approved): boolean {
  return NOT_STARTED.includes(status) && approvalStopsStart(approval);
}

const waitingOf = ({ approval }: Approved): WaitingApproval | null =>
  approval?.state === "waiting" ? approval : null;

/** Who decides, in words, or null when nobody can. */
function whoDecides(
  waits: ApprovalWaitsFor,
  place: "first" | "inside" = "inside",
): string | null {
  switch (waits.kind) {
    case "person":
      return waits.name;
    case "role": {
      const role = roleName(waits.role);
      return place === "first"
        ? t("web.workOrderApproval.anyRoleFirst", { role })
        : t("web.workOrderApproval.anyRole", { role });
    }
    case "nobody":
      return null;
  }
}

/** Who one waiting approval asks, or null when nobody can decide it. */
export const whoWaits = ({
  waits_for,
}: Pick<ApprovalWaiting, "waits_for">): string | null => whoDecides(waits_for);

export interface ApprovalMark {
  text: string;
  /** What a screen reader hears in its place: who it waits for, too. */
  spoken: string;
  /** Amber only while it stops the start (Approval rule 5). */
  tone: "waiting" | "quiet";
}

/** The approval beside a work order's status, or null for none. */
export function approvalMark(order: Approved): ApprovalMark | null {
  const { approval, status } = order;
  if (!approval || status === "cancelled") return null;
  const tone = approvalHolds(order) ? "waiting" : "quiet";
  if (approval.state === "waiting" && approval.started_before) {
    const text = t("web.workOrderApproval.startedBefore");
    return { text, spoken: text, tone };
  }
  const text = t("web.workOrderApproval.waiting");
  const who =
    approval.state === "waiting" ? whoDecides(approval.waits_for) : null;
  return {
    text,
    spoken: who ? t("web.workOrderApproval.waitingFrom", { who }) : text,
    tone,
  };
}

/**
 * The one approval a tile of several work orders names: one that stops a
 * start first, and who it waits for only where they all wait for the same.
 */
export function approvalMarkOf(
  orders: readonly Approved[],
): ApprovalMark | null {
  const marks = orders.flatMap((order) => approvalMark(order) ?? []);
  const first = marks.find(({ tone }) => tone === "waiting") ?? marks[0];
  if (!first) return null;
  const same = marks.every(
    ({ text, spoken }) => text !== first.text || spoken === first.spoken,
  );
  return same ? first : { ...first, spoken: first.text };
}

/** What a list's row shows for its one state: the status, the approval in its place, or both. */
export interface OrderState {
  /** False where the approval takes the status's place, which is still read out. */
  showStatus: boolean;
  approval: ApprovalMark | null;
}

/**
 * The approval's place in a list: it takes a status's place while it holds
 * the start, and In progress's once work started before it. It never takes
 * On hold's or Complete's. Emergency work shows it quietly after its status.
 */
export function orderState(order: Approved): OrderState {
  const mark = approvalMark(order);
  const { status } = order;
  if (mark && status !== "on_hold") {
    if (mark.tone === "waiting") return { showStatus: false, approval: mark };
    if (NOT_STARTED.includes(status))
      return { showStatus: true, approval: mark };
    if (status === "in_progress" && waitingOf(order)?.started_before)
      return { showStatus: false, approval: mark };
  }
  return { showStatus: true, approval: null };
}

/** Unmet checks give way to an approval that stops the start, in a row that shows one state. */
export function rowShowsChecks(
  order: Approved & Pick<WorkOrder, "readiness">,
): boolean {
  return (
    hasUnmetChecks(order) &&
    !(approvalHolds(order) && !orderState(order).showStatus)
  );
}

/** The Approval check's line, first in `Before this can start`. */
export function approvalCheckLine(order: Approved, timeZone: string): string {
  const waiting = waitingOf(order);
  if (!waiting) return t("web.workOrderApproval.waiting");
  const who = whoDecides(waiting.waits_for);
  if (!who) return t("web.workOrderApproval.nobody");
  const day = dayLabel(siteToday(new Date(waiting.asked_at), timeZone));
  return waiting.backup
    ? t("web.workOrderApproval.sinceBackup", {
        who,
        day,
        backup: waiting.backup.name,
      })
    : t("web.workOrderApproval.since", { who, day });
}

/** Why Start work is locked by an approval, the same for every role; null when it isn't. */
export function approvalHeldReason(
  order: Approved & Pick<WorkOrder, "readiness">,
): string | null {
  if (!approvalHolds(order)) return null;
  const waiting = waitingOf(order);
  const who = waiting && whoDecides(waiting.waits_for);
  const reason = who
    ? t("web.workOrderApproval.held", { who })
    : waiting
      ? t("web.workOrderApproval.heldNobody")
      : t("web.workOrderApproval.heldUnsaid");
  return permitBlocksStart(order.readiness)
    ? t("web.workOrderApproval.heldPermitToo", { reason })
    : reason;
}

/** What a refused start says, naming who once the page has read the approval. */
export function approvalRefusedText(order: Approved): string {
  const waiting = waitingOf(order);
  const who = waiting && whoDecides(waiting.waits_for);
  return who
    ? t("web.workOrderApproval.refusedFrom", { who })
    : t("web.workOrderApproval.refused");
}

/** What the lead says of emergency work that doesn't wait, before and after its start. */
export function emergencyLine(order: Approved): string | null {
  const waiting = waitingOf(order);
  if (!waiting?.emergency) return null;
  const before = !waiting.started_before && NOT_STARTED.includes(order.status);
  if (!before && order.status !== "in_progress") return null;
  const who = whoDecides(waiting.waits_for, "first");
  if (!who) return t("web.workOrderApproval.emergencyNobody");
  return before
    ? t("web.workOrderApproval.emergencyBefore", { who })
    : t("web.workOrderApproval.emergencyAfter", { who });
}

interface Placed {
  id: string;
  parent_id?: string | null;
}

/** An asset and location with everything above each, as a rule reads them. */
export function placesAbove(
  assets: readonly Placed[],
  places: readonly Placed[],
): (at: {
  asset_id: string | null;
  location_id: string | null;
}) => ReadonlySet<string> {
  const above = (rows: readonly Placed[]) =>
    new Map(rows.map((row) => [row.id, row.parent_id ?? null]));
  const trees = { asset_id: above(assets), location_id: above(places) };
  return (at) => {
    const within = new Set<string>();
    for (const key of ["asset_id", "location_id"] as const)
      for (
        let id = at[key];
        id !== null && !within.has(id);
        id = trees[key].get(id) ?? null
      )
        within.add(id);
    return within;
  };
}

/** Why the rule asks: `Over $2,500`, `Improvement work on Line 1`. */
function because(rule: ApprovalRule, currency: string): string {
  const type = rule.work_type && workTypeLabels[rule.work_type];
  const place = rule.place?.name;
  const amount =
    rule.cost_over === null
      ? null
      : estimatedCostText(currency, rule.cost_over);
  if (type && place && amount)
    return t("web.workOrderApproval.because.typePlaceCost", {
      type,
      place,
      amount,
    });
  if (type && place)
    return t("web.workOrderApproval.because.typePlace", { type, place });
  if (type && amount)
    return t("web.workOrderApproval.because.typeCost", { type, amount });
  if (place && amount)
    return t("web.workOrderApproval.because.placeCost", { place, amount });
  if (type) return t("web.workOrderApproval.because.type", { type });
  if (place) return t("web.workOrderApproval.because.place", { place });
  if (amount) return t("web.workOrderApproval.because.cost", { amount });
  return t("web.workOrderApproval.because.every");
}

/** Who the rule would ask for work this person raised. */
function askedBy(
  { approver, backup, forbid_own_request }: ApprovalRule,
  raisedBy: string,
): ApprovalWaitsFor {
  const holders: { id: string; roles: readonly Role[] }[] =
    approver.kind === "role"
      ? approver.holders > 0
        ? [{ id: "", roles: [approver.role] }]
        : []
      : approver.can_decide
        ? [{ id: approver.id, roles: [] }]
        : [];
  return approvalDeciders({
    approver,
    backup,
    forbid_own_request,
    raised_by: raisedBy,
    people: [
      ...holders,
      ...(backup.can_decide ? [{ id: backup.id, roles: [] }] : []),
    ],
  }).waits_for;
}

/** What the rules read of a work order, and where it is. */
export type AskedWork = Pick<WorkOrder, "work_type" | "estimated_cost"> & {
  asset_id: string | null;
  location_id: string | null;
};

/**
 * What the form would save. A work order stays where it was raised, though its
 * asset may have moved since, so an edit reads the place from the order.
 */
export function workOfForm(
  form: Pick<WorkOrderDraft, "work_type" | "on" | "asset_id" | "location_id">,
  order: AskedWork | null,
  assets: readonly { id: string; location_id: string }[],
): AskedWork {
  const { work_type } = form;
  if (order) {
    const { estimated_cost, asset_id, location_id } = order;
    return { work_type, estimated_cost, asset_id, location_id };
  }
  const asset =
    form.on === "asset" ? assets.find((a) => a.id === form.asset_id) : null;
  return {
    work_type,
    estimated_cost: null,
    asset_id: form.on === "asset" ? form.asset_id : null,
    location_id:
      form.on === "asset" ? (asset?.location_id ?? null) : form.location_id,
  };
}

export interface ApprovalAsk {
  view: ApprovalRulesView | null;
  work: ApprovalWork;
  /** The work order being changed, as it was; null for a new one. */
  before: ApprovalWork | null;
  /** What Hum said of it. Undefined, when it said nothing, reads as a crossing. */
  asksOn?: ApprovalAsksOn;
  /** The rule its approval already waits under. */
  waitingRule: string | null;
  raisedBy: string;
  started: boolean;
  emergency: boolean;
}

/**
 * The line above a save that will ask someone, or null when it asks nobody.
 * It informs and never blocks: Hum reads the rules again as it saves.
 */
export function approvalAskLine(ask: ApprovalAsk): string | null {
  const { view, work, before, asksOn, waitingRule, raisedBy } = ask;
  if (!view?.on) return null;
  const rule = approvalRuleAsked(
    view.rules,
    work,
    before && { before, asks_on: asksOn ?? "crossing" },
  );
  if (!rule || rule.id === waitingRule) return null;
  const words = { because: because(rule, view.currency) };
  const who = whoDecides(askedBy(rule, raisedBy));
  if (!who) return t("web.workOrderApproval.asksNobody", words);
  if (ask.started)
    return t("web.workOrderApproval.asksStarted", { ...words, who });
  if (ask.emergency)
    return t("web.workOrderApproval.asksEmergency", { ...words, who });
  return t("web.workOrderApproval.asks", { ...words, who });
}
