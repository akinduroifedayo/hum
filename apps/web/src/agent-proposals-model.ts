import { t } from "@hum/i18n/web";
import {
  type AgentProposalClosedAs,
  type AgentProposalConfirm,
  type AgentProposalDecided,
  type AgentProposalDecision,
  type AgentProposalEarlier,
  type AgentProposalField,
  type AgentProposalKind,
  type AgentProposalQueueRow,
  type AgentProposalRow,
  type AgentProposalState,
  type AgentProposalView,
  allowedMoves,
  andList,
  assetStateLabels,
  COMMENT_BODY_MAX,
  type CommentMention,
  closedLine,
  commentWithdrawalConfirmed,
  dayLabel,
  decidedLine,
  estimateProblem,
  estimateValue,
  flagPreview,
  forecastAt,
  holdNoteProblem,
  hoursText,
  isCommentProposal,
  isCreateProposal,
  isWorkOrderStatus,
  keyOffLine,
  MAX_REQUEST_TEXT,
  mayConfirm,
  moveReasonProblem,
  numberInput,
  type Priority,
  type ProposalFieldValue,
  type ProposalTarget,
  type ProposalValue,
  previewPoint,
  priorityChangedLine,
  proposalNeedsUrgency,
  requestDecidedLine,
  requestDescriptionProblem,
  type Session,
  sameProposalValue,
  siteClock,
  siteDayTime,
  siteToday,
  staleLine,
  type TriageKind,
  triageDecisionLine,
  triageDecisionOf,
  trimCommentDraft,
  UNDO_MS,
  type Urgency,
  type WorkOrderAgentField,
  waitsForLine,
  whatChanges,
  workOrderStatusLabels,
  workTypeLabels,
  workTypes,
} from "@hum/session";
import type {
  AgentProposalsApi,
  ProposalFailure,
} from "./agent-proposals-api.ts";
import { proposalsCopy as copy } from "./agent-proposals-copy.ts";
import { conflictsCopy } from "./conflicts-copy.ts";
import type { Hold } from "./conflicts-model.ts";
import { flagText } from "./meters-copy.ts";
import { shortDay } from "./people-model.ts";
import type { UndoTimer } from "./review-undo.ts";
import { triageCopy } from "./triage-copy.ts";
import { workOrdersCopy as words } from "./work-orders-copy.ts";

export { withDecided } from "@hum/session";

/**
 * Whether this person reads agent proposals at the open site (#575): never
 * a guest or a Requester alone, so the record pages make no call for them.
 */
export function mayReadProposals(
  session: Pick<
    Session,
    "guest" | "companyRole" | "rolesAt" | "currentSiteCode"
  >,
): boolean {
  if (session.guest) return false;
  const held = [
    ...(session.companyRole ? [session.companyRole] : []),
    ...(session.rolesAt[session.currentSiteCode] ?? []),
  ];
  return held.some((role) => role !== "Requester");
}

/** Whether a field holds nothing, so its words say so instead of a value. */
export function isEmptyValue(value: ProposalValue | null): boolean {
  const v = value?.value ?? null;
  if (v === null || (Array.isArray(v) && v.length === 0)) return true;
  return value?.names.length === 0 && value.parts?.length === 0;
}

/** A field as the record shows it, in the record's own words. */
export function valueText(
  field: AgentProposalField,
  value: ProposalValue | null,
): string {
  const v = value?.value ?? null;
  const names = value?.names ?? [];
  if (isEmptyValue(value)) return emptyText(field);
  if (names.length > 0) return names.join(", ");
  if (value?.parts)
    return value.parts
      .map((p) => [p.label, p.value, p.unit].filter(Boolean).join(" "))
      .join(", ");
  switch (field) {
    case "status":
      return isWorkOrderStatus(v) ? workOrderStatusLabels[v] : String(v);
    case "decision":
      return triageDecisionLine(v as TriageKind, null);
    case "state":
      return assetStateLabels[v as keyof typeof assetStateLabels] ?? String(v);
    case "installed_on":
      return typeof v === "string" ? dateText(v) : String(v);
    case "work_type":
      return workTypes.includes(v as (typeof workTypes)[number])
        ? workTypeLabels[v as (typeof workTypes)[number]]
        : String(v);
    case "estimated_hours":
      return typeof v === "number" ? hoursText(v) : String(v);
    case "scheduled_day":
      return typeof v === "string" ? dayLabel(v) : String(v);
    case "priority":
      return words.priority(v as Priority);
    default:
      return Array.isArray(v) ? v.join(", ") : String(v);
  }
}

const dateText = (value: string) =>
  new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(value));

/** A triage proposal's decision row: `Merge into WO-1042`, with the target's code. */
export function decisionText(
  view: Pick<AgentProposalView, "kind" | "rows">,
): string | null {
  const decision = triageDecisionOf(view);
  if (!decision) return null;
  const merge = view.rows.find((r) => r.field === "merge_into");
  return triageDecisionLine(decision, merge?.proposed.names[0] ?? null);
}

/**
 * Under a triage merge's decision: `WO-1042 keeps Priority 3. Merging
 * doesn’t change its priority or schedule.` Null while the work order
 * isn't among those read.
 */
export function mergeNote(
  view: Pick<AgentProposalView, "kind" | "rows">,
  orders: readonly { id: string; priority: Priority }[] | undefined,
): string | null {
  if (triageDecisionOf(view) !== "merge") return null;
  const into = view.rows.find((r) => r.field === "merge_into")?.proposed;
  const order = orders?.find((o) => o.id === into?.value);
  const code = into?.names[0];
  return order && code ? triageCopy.mergeNote(code, order.priority) : null;
}

function emptyText(field: AgentProposalField): string {
  switch (field) {
    case "estimated_hours":
    case "scheduled_start_time":
      return words.notSet;
    case "scheduled_day":
      return words.notScheduled;
    case "lead_id":
      return words.noLead;
    case "assignee_ids":
      return words.nobodyElse;
    case "crew_id":
      return words.noCrew;
    default:
      return words.none;
  }
}

/**
 * What stands where Confirm, Edit and Reject go. A decision inside its
 * Undo already shows as decided, to the decider and to every other reader.
 */
export type BlockMode =
  | { kind: "closed"; line: string }
  | { kind: "decided"; line: string }
  | { kind: "waits"; line: string }
  | { kind: "offline" }
  | { kind: "decide" };

export function decidedDirection(
  view: Pick<AgentProposalView, "state" | "reject_reason">,
): AgentProposalState {
  if (view.state !== "waiting") return view.state;
  return view.reject_reason !== null ? "rejected" : "confirmed";
}

export function blockMode(
  view: AgentProposalView,
  online: boolean,
  timeZone: string,
): BlockMode {
  if (view.state === "closed" && view.request_decision)
    return {
      kind: "closed",
      line: requestDecidedLine(
        view.request_decision,
        view.agent.name,
        siteClock(view.request_decision.at, timeZone),
      ),
    };
  if (view.state === "closed")
    return {
      kind: "closed",
      line: closedLine(view.record?.code ?? "", view.closed_as ?? "closed"),
    };
  if (view.decided)
    return {
      kind: "decided",
      line: decidedLine(
        decidedDirection(view),
        view.decided,
        siteClock(view.decided.at, timeZone),
      ),
    };
  if (view.state !== "waiting")
    return {
      kind: "decided",
      line: decidedLine(
        view.state,
        { by_name: null, at: view.created_at },
        siteClock(view.created_at, timeZone),
      ),
    };
  if (!view.may_decide)
    return { kind: "waits", line: waitsForLine(view.needs, view.waits_for) };
  if (!online) return { kind: "offline" };
  return { kind: "decide" };
}

/** Which table the block draws: two, three or four columns. */
export function tableKind(
  view: Pick<AgentProposalView, "kind" | "rows">,
): "create" | "stale" | "plain" {
  if (
    isCreateProposal(view.kind) ||
    view.kind === "triage" ||
    view.kind === "comment"
  )
    return "create";
  return view.rows.some((r) => r.changed_since) ? "stale" : "plain";
}

export function settledNote(
  row: Pick<AgentProposalRow, "base" | "now">,
): string {
  return sameProposalValue(row.base?.value ?? null, row.now?.value ?? null)
    ? copy.notChanged
    : copy.alreadyMatches;
}

export function staleNote(view: AgentProposalView, timeZone: string): string {
  const proposedAt = siteClock(view.created_at, timeZone);
  return view.rows
    .flatMap((row) =>
      row.changed_since
        ? [
            staleLine(
              row,
              view.agent.name,
              siteClock(row.changed_since.at, timeZone),
              proposedAt,
              view.kind,
            ),
          ]
        : [],
    )
    .join(" ");
}

/** A field's control while editing: what is typed, before it is a value. */
export type Typed = string | string[];

export type Drafts = Partial<Record<AgentProposalField, Typed>>;

export function typedOf(
  field: AgentProposalField,
  value: ProposalFieldValue,
): Typed {
  if (field === "assignee_ids") return Array.isArray(value) ? value : [];
  if (value === null) return "";
  return Array.isArray(value) ? value.join(", ") : String(value);
}

const NOT_TYPED: readonly AgentProposalField[] = [
  "asset_type_id",
  "state",
  "location_id",
  "parent_id",
  "field_values",
  "decision",
  "merge_into",
  "meter_id",
  "recorded_at",
];

/** An edit of a program's own comment is confirmed or rejected as it stands (#1473). */
export const mayEdit = (view: Pick<AgentProposalView, "kind">): boolean =>
  view.kind !== "comment_edit" && view.kind !== "comment_withdraw";

export function draftsOf(view: Pick<AgentProposalView, "rows">): Drafts {
  return Object.fromEntries(
    view.rows
      .filter((r) => !NOT_TYPED.includes(r.field))
      .map((r) => [r.field, typedOf(r.field, r.proposed.value)]),
  );
}

const NULLABLE: readonly AgentProposalField[] = [
  "make",
  "model",
  "serial_number",
  "installed_on",
  "sub_type_id",
  "description",
  "scheduled_day",
  "scheduled_shift_id",
  "scheduled_start_time",
  "lead_id",
  "crew_id",
];

export function typedValue(
  field: AgentProposalField,
  typed: Typed,
): ProposalFieldValue {
  if (Array.isArray(typed)) return typed;
  if (field === "estimated_hours") return estimateValue(typed);
  if (field === "priority") return Number(typed);
  if (field === "value") return numberInput(typed);
  if (field === "description") return typed.trim() === "" ? null : typed;
  if (NULLABLE.includes(field) && typed === "") return null;
  return typed;
}

/** What blocks `Save and confirm` for one control, in words. */
export function typedProblem(
  field: AgentProposalField,
  typed: Typed,
  kind?: AgentProposalKind,
): string | null {
  if (Array.isArray(typed)) return null;
  if (kind === "request_create" && field === "description")
    return requestDescriptionProblem(typed)
      ? copy.requestWordsProblem(MAX_REQUEST_TEXT)
      : null;
  if (
    field === "title" ||
    field === "name" ||
    field === "code" ||
    field === "requester_reason"
  )
    return typed.trim() === "" ? conflictsCopy.correctedProblem : null;
  if (field === "estimated_hours")
    return estimateProblem(typed) ? words.hoursProblem : null;
  if (field === "value")
    return numberInput(typed) === null ? t("web.meters.numberError") : null;
  if (field === "comment") {
    const body = typed.trim();
    if (body === "") return conflictsCopy.correctedProblem;
    return [...body].length > COMMENT_BODY_MAX ? copy.commentTooLong : null;
  }
  return null;
}

/** The fields a person changed while editing; one left as proposed stays the agent's. */
export function editsOf(
  view: Pick<AgentProposalView, "rows">,
  drafts: Drafts,
): Partial<Record<AgentProposalField, ProposalFieldValue>> {
  const edits: Partial<Record<AgentProposalField, ProposalFieldValue>> = {};
  for (const r of view.rows) {
    const typed = drafts[r.field];
    if (typed === undefined) continue;
    const value = typedValue(r.field, typed);
    if (!sameProposalValue(value, r.proposed.value)) edits[r.field] = value;
  }
  return edits;
}

export interface ProposalPick {
  choices: Partial<Record<AgentProposalField, "now" | "proposed">>;
  drafts: Drafts | null;
  urgency: Urgency | null;
  /** The mentions in a new comment's typed words (#1473). */
  mentions?: CommentMention[];
}

/** A new comment's words as typed, trimmed; null when they are still the program's own. */
function commentEdit(
  view: Pick<AgentProposalView, "rows" | "comment">,
  pick: ProposalPick,
): ReturnType<typeof trimCommentDraft> | null {
  const typed = pick.drafts?.comment;
  if (typeof typed !== "string") return null;
  const words = trimCommentDraft(typed, pick.mentions ?? []);
  const was = view.rows.find((r) => r.field === "comment")?.proposed.value;
  const named = (list: readonly CommentMention[]) =>
    list.map((m) => `${m.kind}:${m.id}:${m.at}`).join();
  return words.body === was &&
    named(words.mentions) === named(view.comment?.mentions ?? [])
    ? null
    : words;
}

/**
 * Who a comment proposal tells, as `Dana Reyes, when you confirm`: while
 * editing, those the words typed so far mention. Null when nobody is told.
 */
export function tellsText(
  view: AgentProposalView,
  pick: ProposalPick,
): string | null {
  if (!view.comment || view.state !== "waiting" || view.reject_reason !== null)
    return null;
  const typed = commentEdit(view, pick);
  const names = typed
    ? [...new Map(typed.mentions.map((m) => [m.id, m.label])).values()]
    : view.comment.tells;
  if (names.length === 0) return null;
  return view.may_decide && !view.decided
    ? copy.tellsYou(andList(names))
    : copy.tellsOnce(andList(names));
}

export function queueChange(row: AgentProposalQueueRow) {
  const labels: Record<string, string> = {
    plan: t("web.statusMove.plan"),
    schedule: t("web.statusMove.schedule"),
    start: t("web.statusMove.start"),
    hold: t("web.statusMove.hold"),
    resume: t("web.statusMove.resume"),
    complete: t("web.statusMove.complete"),
    close: t("web.statusMove.close"),
    reopen: t("web.statusMove.reopen"),
    back: t("web.statusMove.back"),
    cancel: t("web.statusMove.cancel"),
  };
  return row.move && Object.hasOwn(labels, row.move)
    ? labels[row.move]
    : whatChanges(row.fields, row.kind, row.meter_name);
}

export function moveBlock(move: AgentProposalView["move"]) {
  if (!move?.blocked) return null;
  return { reason: move.blocked, wait: moveWait(move.blocked_code) };
}

function moveWait(code?: string): string {
  switch (code) {
    case "work_order_permit_not_met":
      return t("web.statusMove.permit");
    case "work_order_waiting_approval":
    case "work_order_approval_rejected":
      return t("web.statusMove.approval");
    case "checklist_not_signed":
      return t("web.statusMove.signoff");
    case "work_order_closeout_no_checklist":
    case "work_order_closeout_incomplete":
    case "work_order_closeout_unconfirmed":
      return t("web.statusMove.closeout");
    case "work_order_needs_schedule":
    case "work_order_schedule_incomplete":
      return t("web.statusMove.scheduleWait");
    case "work_order_media_uploading":
      return t("web.statusMove.media");
    case "work_order_not_assigned":
      return t("web.statusMove.assignment");
    case "work_order_checkpoints_undecided":
      return t("web.statusMove.checkpoints");
    case "role_refused":
      return t("web.statusMove.access");
    case "work_order_move_invalid":
    case "work_order_status_changed":
    case "work_order_locked":
      return t("web.statusMove.changed");
    case "work_order_hold_changed":
    case "work_order_hold_reason_invalid":
      return t("web.statusMove.holdWait");
    case "work_order_reason_required":
      return t("web.statusMove.reasonWait");
    default:
      return t("web.statusMove.review");
  }
}

export function moveNeedsReason(
  view: AgentProposalView,
  to: Typed | undefined,
) {
  const from = view.record?.status;
  return (
    isWorkOrderStatus(from) &&
    allowedMoves(from, () => true).some((m) => m.to === to && m.reason)
  );
}

function moveEdits(view: AgentProposalView, drafts: Drafts) {
  const { status, reason_key, note, move_reason } = drafts;
  if (status === "on_hold") return { status, reason_key, note: note || null };
  if (moveNeedsReason(view, status)) return { status, move_reason };
  return { status };
}

/** Confirm (and the C key) is on only when the decision may be sent now. */
export function confirmEnabled(
  view: AgentProposalView,
  online: boolean,
  pick: ProposalPick,
): boolean {
  if (!online) return false;
  if (view.move) {
    if (!view.may_decide || view.state !== "waiting") return false;
    if (!pick.drafts)
      return !view.move.blocked && !view.rows.some((r) => r.changed_since);
    const { status, reason_key, note, move_reason } = pick.drafts;
    if (!isWorkOrderStatus(status) || !view.move.targets.includes(status))
      return false;
    if (status === "on_hold")
      return (
        view.move.reasons.some((r) => r.active && r.key === reason_key) &&
        !holdNoteProblem(String(note ?? ""))
      );
    if (moveNeedsReason(view, status))
      return typeof move_reason === "string" && !moveReasonProblem(move_reason);
    return (
      !view.move.blocked ||
      view.rows.find((r) => r.field === "status")?.proposed.value !== status
    );
  }
  if (pick.drafts) {
    for (const r of view.rows) {
      const typed = pick.drafts[r.field];
      if (typed !== undefined && typedProblem(r.field, typed, view.kind))
        return false;
    }
  }
  const edits = pick.drafts ? editsOf(view, pick.drafts) : {};
  return mayConfirm(view, {
    choices: pick.choices,
    edits,
    ...(pick.urgency ? { urgency: pick.urgency } : {}),
  });
}

/** The priority the site's table gives for the urgency picked; null before a pick. */
export function priorityFor(
  view: Pick<AgentProposalView, "urgency">,
  urgency: Urgency | null,
): Priority | null {
  if (!urgency) return null;
  return (
    view.urgency?.options.find((o) => o.urgency === urgency)?.priority ?? null
  );
}

export function confirmBody(
  view: AgentProposalView,
  pick: ProposalPick,
): AgentProposalConfirm {
  if (view.move)
    return {
      seen: view.seen,
      ...(view.move.exact
        ? {
            expected_status:
              pick.drafts && isWorkOrderStatus(pick.drafts.status)
                ? pick.drafts.status
                : view.move.expected_status,
          }
        : {}),
      ...(pick.drafts ? { edits: moveEdits(view, pick.drafts) } : {}),
    };
  const edits = pick.drafts ? editsOf(view, pick.drafts) : {};
  const words = commentEdit(view, pick);
  if (words) edits.comment = words.body;
  else delete edits.comment;
  const choices = Object.fromEntries(
    Object.entries(pick.choices).filter(
      ([f]) => edits[f as AgentProposalField] === undefined,
    ),
  );
  const priority = priorityFor(view, pick.urgency);
  const urgent = proposalNeedsUrgency(view.kind, triageDecisionOf(view));
  return {
    seen: view.seen,
    ...(Object.keys(edits).length > 0 ? { edits } : {}),
    ...(words ? { mentions: words.mentions } : {}),
    ...(Object.keys(choices).length > 0 ? { choices } : {}),
    ...(urgent && pick.urgency ? { urgency: pick.urgency } : {}),
    ...(urgent && priority !== null ? { priority } : {}),
  };
}

/** The `Changed` mark on a create's priority after a rescore. */
export function priorityChange(
  was: AgentProposalView,
  now: AgentProposalView,
  urgency: Urgency | null,
  timeZone: string,
): string | null {
  const from = priorityFor(was, urgency);
  const to = priorityFor(now, urgency);
  if (from === null || to === null || from === to) return null;
  const rescored = now.urgency?.rescored ?? null;
  return priorityChangedLine(
    from,
    to,
    rescored,
    rescored ? siteClock(rescored.at, timeZone) : "",
  );
}

/** What the screen does with a refused decision (DESIGN.md #554, Foundation rule 10). */
export type Refusal =
  | { kind: "replace"; view: AgentProposalView; toast: string | null }
  | {
      kind: "decided";
      state: AgentProposalState;
      decided: AgentProposalDecided;
      closed_as?: AgentProposalClosedAs;
    }
  | { kind: "reload"; toast: string | null }
  // The person may not decide it any more, or it isn't here any more. The
  // answer itself says so: a new read of either can be refused too.
  | { kind: "barred"; text: string }
  | { kind: "gone"; text: string }
  | { kind: "toast"; text: string };

/** What the person asked for when Hum refused. Reject's dialog stays open. */
export type ProposalAct = "confirm" | "reject";

/**
 * The proposal as someone who may no longer decide it sees it. The names it
 * waited for were read before their roles changed and can include them.
 */
export function barredView(view: AgentProposalView): AgentProposalView {
  return { ...view, may_decide: false, waits_for: { names: [], more: 0 } };
}

/**
 * What a toast says when a decision is refused after its proposal left the
 * screen: which proposal, unless the refusal already stands on its own.
 */
export function lateLine(
  view: AgentProposalView,
  failure: ProposalFailure,
): string {
  const refusal = refusalOf(failure);
  if (refusal.kind === "barred") return refusal.text;
  if ("toast" in refusal && refusal.toast) {
    if (
      failure.error === "work_order_closeout_unconfirmed" ||
      failure.error === "proposal_changed"
    )
      return `${copy.lateNotSaved(recordName(view), view.agent.name)} ${refusal.toast}`;
    return refusal.toast;
  }
  // Hum may have saved it: only its answer is known to be lost.
  const say =
    failure.error === "no_connection"
      ? copy.lateUnsure
      : refusal.kind === "gone"
        ? copy.lateGone
        : copy.lateNotSaved;
  return say(recordName(view), view.agent.name);
}

/**
 * What a toast says when an Undo didn't go through. Its proposal has left the
 * list, so the toast names it.
 */
export function undoLine(
  view: AgentProposalView,
  failure: ProposalFailure,
): string {
  const say = () => {
    switch (failure.error) {
      case "undo_too_late":
        return copy.undoTooLate;
      // It may be waiting again, so this doesn't say the choice was kept.
      case "undo_unavailable":
      case "not_found":
      case "role_refused":
        return copy.undoRefused;
      default:
        return copy.undoUnsure;
    }
  };
  return say()(recordName(view), view.agent.name);
}

/**
 * Why a decision whose Undo closed wasn't saved: it came back to the queue,
 * or a comment's closed meanwhile (#1473). Null when it was saved.
 */
export function returnedLine(view: AgentProposalView): string | null {
  if (isCommentProposal(view.kind) && view.state === "closed" && view.closed_as)
    return closedLine(view.record?.code ?? "", view.closed_as);
  if (view.state !== "waiting" || view.decided) return null;
  const reason = view.move?.returned;
  const returned = reason ? "not_saved" : view.returned_as;
  if (!returned) return null;
  const toast = copy.returnedToast(returned, recordName(view), view.agent.name);
  return reason ? `${toast} ${reason}` : toast;
}

/**
 * The flag a waiting reading would be saved with, in words: as proposed, or
 * as typed while editing. Null when it would count at once.
 */
export function readingFlagNote(
  view: AgentProposalView,
  typed: Typed | undefined,
): string | null {
  if (!view.reading || view.state !== "waiting" || view.decided) return null;
  const { meter } = view.reading;
  const { value, at } = proposedReading(view);
  const checked = typeof typed === "string" ? numberInput(typed) : value;
  const flag = checked === null ? null : flagPreview(meter, checked, at);
  if (checked === null || !flag) return null;
  return copy.ifFlagged(
    flagText(
      flag,
      meter,
      previewPoint(meter, at),
      forecastAt(meter.recent_confirmed, at).average,
      checked,
      at,
    ),
    view.may_decide,
  );
}

/** The value and time a program read, with the value a person saved in its place. */
export function proposedReading(view: Pick<AgentProposalView, "rows">): {
  value: number;
  at: string;
  saved: number;
} {
  const row = (field: AgentProposalField) =>
    view.rows.find((r) => r.field === field);
  const value = Number(row("value")?.proposed.value);
  return {
    value,
    at: String(row("recorded_at")?.proposed.value),
    saved: Number(row("value")?.saved?.value ?? value),
  };
}

const recordName = (view: AgentProposalView) =>
  view.record?.code ?? newRecordWord(view.kind);

/** An Undo advances the decision even when the waiting comment looks identical.
 * Reject can come from a dialog opened before the card itself refreshed. */
export function staleCommentDecision(
  shown: AgentProposalView,
  failure: ProposalFailure,
  act: ProposalAct = "confirm",
): AgentProposalView | null {
  if (failure.error !== "proposal_changed" || !isCommentProposal(shown.kind))
    return null;
  const next = failure.proposal;
  return next.id === shown.id &&
    next.site_id === shown.site_id &&
    next.kind === shown.kind &&
    next.state === "waiting" &&
    !next.decided &&
    (act === "reject" || (next.seen.decision ?? 0) > (shown.seen.decision ?? 0))
    ? next
    : null;
}

export function refusalOf(
  failure: ProposalFailure,
  act: ProposalAct = "confirm",
): Refusal {
  switch (failure.error) {
    case "checklist_not_signed":
      return { kind: "toast", text: t("web.statusMove.signed") };
    case "work_order_waiting_approval":
      return { kind: "reload", toast: t("web.workOrderApproval.refused") };
    case "work_order_approval_rejected":
      return {
        kind: "reload",
        toast: t("web.workOrderApproval.refusedRejected"),
      };
    case "work_order_closeout_unconfirmed":
      return {
        kind: "reload",
        toast: t(
          "web.close-out-copy.closeOutCopy.refused.work_order_closeout_unconfirmed",
        ),
      };
    case "proposal_changed":
      return {
        kind: "replace",
        view: failure.proposal,
        // The card that comes back can look the same as the one rejected (#1525).
        toast:
          act === "reject"
            ? copy.lateNotSaved(
                recordName(failure.proposal),
                failure.proposal.agent.name,
              )
            : (failure.message ?? null),
      };
    case "priority_changed":
      return { kind: "replace", view: failure.proposal, toast: null };
    case "work_order_locked":
      // The work order's own refusal shares the name but carries no proposal.
      if (!("proposal" in failure)) return { kind: "reload", toast: null };
      return {
        kind: "replace",
        view: failure.proposal,
        toast: failure.proposal.record
          ? closedLine(
              failure.proposal.record.code,
              failure.proposal.closed_as ?? "closed",
            )
          : null,
      };
    case "asset_retired":
      if (!("proposal" in failure)) return { kind: "reload", toast: null };
      return {
        kind: "replace",
        view: failure.proposal,
        toast: closedLine(failure.proposal.record?.code ?? "", "retired"),
      };
    case "comment_edit_window":
    case "comment_withdrawn":
      if (!("proposal" in failure) || !failure.proposal)
        return { kind: "reload", toast: null };
      return {
        kind: "replace",
        view: failure.proposal,
        toast: closedLine(failure.proposal.record?.code ?? "", failure.error),
      };
    case "mention_refused":
      return { kind: "toast", text: copy.mentionRefused };
    case "request_decided":
      if (!("proposal" in failure)) return { kind: "reload", toast: null };
      return { kind: "replace", view: failure.proposal, toast: null };
    case "already_decided":
      return {
        kind: "decided",
        state: failure.state,
        decided: failure.decided,
        ...(failure.closed_as ? { closed_as: failure.closed_as } : {}),
      };
    case "role_refused":
      return { kind: "barred", text: copy.roleRefused };
    case "not_found":
      return { kind: "gone", text: copy.gone };
    case "person_only":
      return { kind: "toast", text: failure.reason };
    case "request_paused":
      return { kind: "toast", text: copy.requestPaused };
    case "request_place_missing":
      return { kind: "toast", text: copy.requestPlaceGone };
    case "work_order_shift_off":
    case "work_order_schedule_incomplete":
    case "work_order_person_invalid":
    case "work_order_crew_invalid":
    case "work_order_shift_invalid":
    case "work_order_lead_twice":
      return { kind: "toast", text: words.refused[failure.error] };
    default:
      return {
        kind: "toast",
        text: act === "reject" ? copy.rejectFailed : conflictsCopy.failed,
      };
  }
}

/**
 * A confirm that makes a record (a create, or a triage approve) is kept like
 * any other record, so it has no Undo; its toast opens the record instead.
 */
export function makesRecord(
  view: Pick<AgentProposalView, "kind" | "rows">,
): boolean {
  return isCreateProposal(view.kind) || triageDecisionOf(view) === "approve";
}

/** The record a confirm made, for its toast's `Open AST-0312`. */
export function madeRecord(
  decision: Pick<AgentProposalDecision, "work_order" | "record">,
): { target: ProposalTarget; id: string; code: string } | null {
  if (decision.record) return decision.record;
  if (decision.work_order)
    return { target: "work_order", ...decision.work_order };
  return null;
}

/** The record header's link: `Open asset`. */
export function openWord(target: ProposalTarget): string {
  switch (target) {
    case "asset":
      return copy.openAsset;
    case "location":
      return copy.openLocation;
    case "request":
      return copy.openRequest;
    default:
      return copy.openWorkOrder;
  }
}

/** The toast's link to the record a confirm made: `Open AST-0312`. A request has no code. */
export function openMadeWord(made: {
  target: ProposalTarget;
  code: string;
}): string {
  return made.target === "request"
    ? copy.openRequest
    : copy.openCode(made.code);
}

/** The toast for a decision just taken. */
export function decisionToast(
  view: AgentProposalView,
  decision: { kind: "confirm"; pick: ProposalPick } | { kind: "reject" },
  made: { code: string } | undefined,
): string {
  if (decision.kind === "reject") return copy.rejectedToast(view.agent.name);
  const place = view.record?.code ?? "";
  switch (triageDecisionOf(view)) {
    case "approve": {
      const priority = priorityFor(view, decision.pick.urgency);
      if (made && priority !== null)
        return triageCopy.approved(made.code, place, priority);
      break;
    }
    case "merge": {
      const into = view.rows.find((r) => r.field === "merge_into");
      return triageCopy.merged(place, into?.proposed.names[0] ?? "");
    }
    case "reject":
      return triageCopy.rejected(place);
  }
  if (view.kind === "request_create") return copy.requestSent;
  if (view.reading)
    return copy.confirmedReading(view.reading.meter.name, place);
  if (isCreateProposal(view.kind) && made)
    return copy.createdToast(made.code, view.agent.name);
  if (view.kind === "comment")
    return copy.commentConfirmedToast(view.agent.name, place);
  if (view.kind === "comment_withdraw") return commentWithdrawalConfirmed();
  if (view.kind === "comment_edit")
    return copy.commentEditConfirmedToast(view.agent.name, place);
  const { choices, drafts } = decision.pick;
  const changes = view.rows.filter(
    (r) => choices[r.field] !== "now" || drafts?.[r.field] !== undefined,
  );
  return copy.confirmedToast(changes.length, view.record?.code ?? "");
}

/** An Undo this browser shows for a decision it just took. */
export interface ProposalUndo extends UndoTimer {
  id: string;
  /** The proposal as it was when the person decided it. */
  view: AgentProposalView;
  text: string;
}

export function startUndo(
  view: AgentProposalView,
  text: string,
  now: number,
): ProposalUndo {
  return {
    id: view.id,
    view,
    text,
    left: UNDO_MS,
    startedAt: now,
    holds: { hover: false, focus: false } satisfies Record<Hold, boolean>,
  };
}

/**
 * Hum's own Undo runs one second longer for the trip, and makes the
 * decision final on the next read after that, so the record is read then.
 */
export const SETTLE_MS = 1_500;

/** How often a decision is asked after while Hum is still finishing it. */
const OUTCOME_TRIES = 4;

/** Why a decision whose Undo is over wasn't saved, once Hum has finished it; null when it was. */
export async function undoOutcome(
  api: Pick<AgentProposalsApi, "detail">,
  id: string,
  wait = () => new Promise((done) => setTimeout(done, SETTLE_MS)),
): Promise<string | null> {
  for (let tries = 1; ; tries += 1) {
    const read = await api.detail(id);
    if (!read.ok) return null;
    const { proposal } = read.value;
    const finishing = proposal.decided !== null && !proposal.final;
    if (!finishing || tries === OUTCOME_TRIES) return returnedLine(proposal);
    await wait();
  }
}

/** The programs with a proposal in the tray, for its `From: everyone` select. */
export function proposers(
  rows: readonly Pick<AgentProposalQueueRow, "agent">[],
): { id: string; name: string }[] {
  const byId = new Map(rows.map((r) => [r.agent.id, r.agent.name]));
  return [...byId]
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

/** The tray's rows: oldest first, without those decided here, for one agent or all. */
export function trayRows(
  rows: readonly AgentProposalQueueRow[],
  agentId: string | null,
  decided: ReadonlySet<string>,
): AgentProposalQueueRow[] {
  return rows
    .filter((r) => !decided.has(r.id))
    .filter((r) => agentId === null || r.agent.id === agentId)
    .sort(
      (a, b) =>
        a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id),
    );
}

export function keepOpen(
  before: readonly AgentProposalQueueRow[],
  read: readonly AgentProposalQueueRow[],
  openId: string | null,
): AgentProposalQueueRow | undefined {
  return read.some((row) => row.id === openId)
    ? undefined
    : before.find((row) => row.id === openId);
}

/**
 * My decisions the list still hides. One stays listed for me until its Undo
 * closes; one listed after that went back to waiting, so it shows again.
 */
export function stillHidden(
  hidden: ReadonlySet<string>,
  listed: readonly Pick<AgentProposalQueueRow, "id">[],
  undoClosed: ReadonlySet<string>,
): ReadonlySet<string> {
  const ids = new Set(listed.map((r) => r.id));
  return new Set(
    [...hidden].filter((id) => ids.has(id) && !undoClosed.has(id)),
  );
}

/** A tray row's title: the record's, or `New asset · <location>` for a create. A request is `New request on M-304`. */
export function rowTitle(row: AgentProposalQueueRow): string {
  if (row.record) return row.record.title;
  const place = row.place_name;
  switch (row.kind) {
    case "asset_create":
      return place ? copy.newAssetAt(place) : copy.newAsset;
    case "location_create":
      return place ? copy.newLocationAt(place) : copy.newLocation;
    case "request_create":
      return place ? copy.newRequestOn(place) : copy.newRequest;
    default:
      return place ? copy.newWorkOrderAt(place) : copy.newWorkOrder;
  }
}

/** A create's page title: the name proposed for it, or `New request on M-304`. */
export function createTitle(
  view: Pick<AgentProposalView, "kind" | "place" | "rows">,
): string {
  if (view.kind === "request_create") {
    const place = view.place?.asset?.code ?? view.place?.location.name;
    return place ? copy.newRequestOn(place) : copy.newRequest;
  }
  const named = view.rows.find(
    (r) => r.field === (view.kind === "create" ? "title" : "name"),
  )?.proposed.value;
  return typeof named === "string" ? named : newRecordWord(view.kind);
}

/** What a proposed request is about, for the block's `On` row: `M-304 · Drive Motor`. */
export function requestOn(
  view: Pick<AgentProposalView, "kind" | "place">,
): string | null {
  if (view.kind !== "request_create" || !view.place) return null;
  const { asset, location } = view.place;
  return asset ? `${asset.code} · ${asset.name}` : location.name;
}

/** A create's breadcrumb tag: `New asset`. */
export function newRecordWord(kind: AgentProposalKind): string {
  switch (kind) {
    case "asset_create":
      return copy.newAsset;
    case "location_create":
      return copy.newLocation;
    case "request_create":
      return copy.newRequest;
    default:
      return copy.newWorkOrder;
  }
}

/** After a decision, the row that takes the selection: the next, else the one before. */
export function nextAfter(
  rows: readonly AgentProposalQueueRow[],
  id: string,
): string | null {
  const i = rows.findIndex((r) => r.id === id);
  if (i === -1) return rows[0]?.id ?? null;
  return rows[i + 1]?.id ?? rows[i - 1]?.id ?? null;
}

export type ProposalKey = "next" | "previous" | "confirm" | "edit";

/** J / K, C and E. Reject has no key: it always opens its dialog by click. */
export function proposalKey(e: {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  target: EventTarget | null;
}): ProposalKey | null {
  if (e.metaKey || e.ctrlKey || e.altKey) return null;
  const target = e.target as {
    tagName?: string;
    isContentEditable?: boolean;
  } | null;
  const tag = target?.tagName?.toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select") return null;
  if (target?.isContentEditable) return null;
  switch (e.key.toLowerCase()) {
    case "j":
      return "next";
    case "k":
      return "previous";
    case "c":
      return "confirm";
    case "e":
      return "edit";
    default:
      return null;
  }
}

/** The sidebar's one badge: crimson Needs review wins, else the neutral count of approvals and proposals. */
export function inboxBadge(
  needsReview: number,
  waiting: number | null | undefined,
): { count: number; alert: boolean } | null {
  if (needsReview > 0) return { count: needsReview, alert: true };
  if (waiting && waiting > 0) return { count: waiting, alert: false };
  return null;
}

/** `Proposed by Plant Copilot · confirmed by Priya Nair`, or null for a field no agent proposed. */
export function provenanceLine(
  fields: readonly WorkOrderAgentField[] | undefined,
  field: string,
): string | null {
  const f = fields?.find((a) => a.field === field);
  if (!f) return null;
  const name = f.by_name ?? copy.someone;
  return f.edited
    ? copy.editedBy(f.agent_name, name)
    : copy.confirmedBy(f.agent_name, name);
}

/** The first line among several fields shown together, so a pair reads once. */
export function provenanceOf(
  fields: readonly WorkOrderAgentField[] | undefined,
  among: readonly string[],
): string | null {
  for (const field of among) {
    const line = provenanceLine(fields, field);
    if (line) return line;
  }
  return null;
}

/** `Confirmed`, `Edited`, `Rejected`; a closed one isn't listed. */
export function earlierWord(
  state: AgentProposalEarlier["state"],
): string | null {
  switch (state) {
    case "confirmed":
      return copy.confirmedWord;
    case "edited":
      return copy.editedWord;
    case "rejected":
      return copy.rejectedWord;
    default:
      return null;
  }
}

/** `08:12` today at the site, `Sat 5 Dec, 07:51` before. */
export function whenText(at: string, now: Date, timeZone: string): string {
  return siteToday(new Date(at), timeZone) === siteToday(now, timeZone)
    ? siteClock(at, timeZone)
    : siteDayTime(at, timeZone);
}

/**
 * The block's Key off note (#1008); null when its keys aren't off, or when
 * the key it proposed with is revoked: that line says more.
 */
export function keyOffNote(
  view: Pick<AgentProposalView, "agent" | "may_decide">,
  now: Date,
): string | null {
  const off = view.agent.key_off;
  return off && !view.agent.key_revoked_at
    ? keyOffLine(
        view.agent.name,
        off,
        shortDay(off.ended_at, now),
        view.may_decide,
      )
    : null;
}

/** The rail's `Role` value: `Planner at D02`. */
export function roleText(view: Pick<AgentProposalView, "agent">): string {
  return copy.roleAt(view.agent.acting_role, view.agent.site_code);
}
