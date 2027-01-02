import {
  type AgentProposalClosedAs,
  type AgentProposalConfirm,
  type AgentProposalDecided,
  type AgentProposalDecision,
  type AgentProposalError,
  type AgentProposalField,
  type AgentProposalKind,
  type AgentProposalQueueRow,
  type AgentProposalReading,
  type AgentProposalRow,
  type AgentProposalSource,
  type AgentProposalState,
  type AgentProposalUrgencyOption,
  type AgentProposalView,
  type AssetState,
  addDays,
  allowedMoves,
  andList,
  assetStateLabels,
  COMMENT_BODY_MAX,
  type CommentMention,
  closedLine,
  commentWithdrawalConfirmed,
  creditedWords,
  dayLabel,
  dayText,
  dayWithYear,
  decidedLine,
  estimateProblem,
  estimateValue,
  flagPreview,
  forecastAt,
  formatHours,
  holdNoteProblem,
  isClock,
  isCommentProposal,
  isDay,
  isWorkOrderStatus,
  keyOffLine,
  keyRevokedLine,
  liveCrews,
  liveShifts,
  MAX_REQUEST_TEXT,
  mayConfirm,
  moveReasonProblem,
  numberInput,
  type Priority,
  type WordsBy as Program,
  type ProposalFieldValue,
  type ProposalTarget,
  type ProposalValue,
  pausedLine,
  previewPoint,
  priorities,
  priorityChangedLine,
  proposalFieldLabel,
  proposalNeedsUrgency,
  proposalTarget,
  proposedLine,
  requestDecidedLine,
  requestDescriptionProblem,
  type SiteCrew,
  type SitePerson,
  type SiteShift,
  sameProposalValue,
  siteClock,
  siteGuestsToAssign,
  siteWorkers,
  staleFields,
  staleLine,
  triageDecisionLine,
  triageDecisionOf,
  trimCommentDraft,
  type Urgency,
  urgencyLabels,
  type WorkOrderAgentField,
  type WorkOrderGrantField,
  type WorkOrderStatus,
  type WorkSubType,
  type WorkType,
  waitsForLine,
  whatChanges,
  workOrderStatusLabels,
  workTypeLabels,
  workTypes,
  writtenUnderGrantLine,
} from "@hum/session";
import { agentRow } from "../agents/copy.ts";
import { whenText } from "../agents/model.ts";
import type { Answer } from "../auth/api.ts";
import { ageText } from "../inbox/notifications.ts";
import {
  flagText,
  meterDate,
  numberText,
  readingText,
} from "../meters/copy.ts";
import { requestsCopy } from "../requests/copy.ts";
import { workOrderCopy } from "../work-orders/copy.ts";
import { planRefusalText } from "../work-orders/model.ts";
import {
  blockCopy,
  createCopy,
  decisionCopy,
  moveCopy,
  provenanceCopy,
  queueCopy,
  triageCopy,
  waitCopy,
} from "./copy.ts";

export { withDecided as withDecision } from "@hum/session";

/**
 * What the phone shows of outside agents' proposals (#572, DESIGN *Outside
 * agents: proposals and agent settings*): the Inbox row, the pushed list,
 * the block on a work order and a create's preview. Plain values, so the
 * screens only draw them.
 */

export interface QueueState {
  /** Hum's last list, oldest first; null before the first answer. */
  rows: AgentProposalQueueRow[] | null;
  /** The person could confirm none here (403): no row, no list, no count. */
  hidden: boolean;
  loading: boolean;
  loadingSince: number | null;
  /** The last load got no list. */
  failed: boolean;
  /** Bumps on each new failure, so the Android Snackbar shows once per failure. */
  failures: number;
  /** When Hum last answered with a list, by this phone's clock. */
  loadedAt: number | null;
  /**
   * Proposals this person decided here, by when their Undo closes. A decided
   * proposal leaves every count at once, before the next list arrives.
   */
  held: Record<string, number>;
}

export const emptyQueue: QueueState = {
  rows: null,
  hidden: false,
  loading: false,
  loadingSince: null,
  failed: false,
  failures: 0,
  loadedAt: null,
  held: {},
};

/** The rows the list shows and the count counts. */
export function shownQueue(state: QueueState): AgentProposalQueueRow[] {
  if (state.hidden || !state.rows) return [];
  return state.rows.filter((r) => state.held[r.id] === undefined);
}

/** Held decisions whose Undo closed before this load began are in Hum's answer now. */
export function heldAfterLoad(
  held: Record<string, number>,
  loadBegan: number,
): Record<string, number> {
  return Object.fromEntries(
    Object.entries(held).filter(([, until]) => until >= loadBegan),
  );
}

export interface ProposalsWaiting {
  count: number;
  oldestAt: string | null;
}

/** For the Inbox's *Waiting for you* row and badge; null before Hum answers or for a person who could confirm none. */
export function proposalsWaiting(state: QueueState): ProposalsWaiting | null {
  if (state.hidden || !state.rows) return null;
  const rows = shownQueue(state);
  return { count: rows.length, oldestAt: rows[0]?.created_at ?? null };
}

export type QueueTarget =
  | {
      kind: "work_order";
      proposalId: string;
      workOrderId: string;
      code: string;
    }
  /** A change to an asset or location, or a request's triage (#575): its block sits on that record. */
  | {
      kind: "record";
      target: "asset" | "location" | "request";
      proposalId: string;
      recordId: string;
      code: string;
    }
  /** A create: opened on its own preview. */
  | { kind: "create"; proposalId: string };

export interface QueueRowView {
  id: string;
  /** The tag ID chip; null for a create, which has no record yet. */
  code: string | null;
  /** The neutral `New` chip; a request's title says it already. */
  newChip: boolean;
  title: string;
  title_by?: Program | undefined;
  what: string;
  meta: string;
  kind: AgentProposalQueueRow["agent"]["kind"];
  /** One screen-reader stop for the row. */
  label: string;
  target: QueueTarget;
}

export function queueRowView(
  row: AgentProposalQueueRow,
  now: number,
): QueueRowView {
  const title = row.record
    ? row.record.title
    : newRecordTitle(row.kind, row.place_name ?? "");
  const move =
    row.move && Object.hasOwn(moveCopy, row.move) ? moveCopy[row.move] : null;
  const what = move ?? whatChanges(row.fields, row.kind, row.meter_name);
  const meta = queueCopy.meta(row.agent.name, ageText(row.created_at, now));
  const code = row.record?.code ?? null;
  const newChip = code === null && row.kind !== "request_create";
  return {
    id: row.id,
    code,
    newChip,
    title,
    title_by: row.record?.title_by,
    what,
    meta,
    kind: row.agent.kind,
    label: [
      code ?? (newChip ? queueCopy.newChip : null),
      creditedWords(title, row.record?.title_by),
      what,
      row.agent.kind === "integration"
        ? `${agentRow.badge(row.agent.kind)} ${meta}`
        : meta,
    ]
      .filter(Boolean)
      .join(", "),
    target: queueTarget(row),
  };
}

function queueTarget(row: AgentProposalQueueRow): QueueTarget {
  if (!row.record) return { kind: "create", proposalId: row.id };
  const target = proposalTarget(row.kind);
  return target === "work_order"
    ? {
        kind: "work_order",
        proposalId: row.id,
        workOrderId: row.record.id,
        code: row.record.code,
      }
    : {
        kind: "record",
        target,
        proposalId: row.id,
        recordId: row.record.id,
        code: row.record.code,
      };
}

/** `New work order · Line 3`, `New asset · Line 3`, `New location · Building 2`, `New request on M-304`. */
export function newRecordTitle(kind: AgentProposalKind, place: string): string {
  switch (kind) {
    case "asset_create":
      return queueCopy.newAsset(place);
    case "location_create":
      return queueCopy.newLocation(place);
    case "request_create":
      return queueCopy.newRequest(place);
    default:
      return queueCopy.newWorkOrder(place);
  }
}

/** A value in the record's own words: names, `Fri 11 Dec`, `2.5 h`, `Priority 1`. */
export function valueText(
  field: AgentProposalField,
  value: ProposalValue | null,
): string {
  if (!value || value.value === null) return blockCopy.empty;
  if (value.names.length > 0) return value.names.join(", ");
  if (value.parts)
    return value.parts.length > 0
      ? value.parts
          .map((p) => [p.label, p.value, p.unit].filter(Boolean).join(" "))
          .join(", ")
      : blockCopy.empty;
  const v = value.value;
  if (Array.isArray(v)) return v.length > 0 ? v.join(", ") : blockCopy.empty;
  switch (field) {
    case "scheduled_day":
      return typeof v === "string" && isDay(v) ? dayLabel(v) : String(v);
    case "estimated_hours":
      return typeof v === "number"
        ? blockCopy.hours(formatHours(v))
        : String(v);
    case "priority":
      return blockCopy.priority(Number(v));
    case "work_type":
      return workTypeLabels[v as WorkType] ?? String(v);
    case "status":
      return isWorkOrderStatus(v) ? workOrderStatusLabels[v] : String(v);
    case "state":
      return assetStateLabels[v as AssetState] ?? String(v);
    case "installed_on":
      return typeof v === "string" && isDay(v) ? dayWithYear(v) : String(v);
    default:
      return String(v);
  }
}

export type BlockFooter =
  /** Confirm, Edit, Reject: the proposal waits, this person may decide, and Hum is reachable. */
  | { kind: "buttons" }
  /** No permission: the lock line where the buttons go. */
  | { kind: "waits"; line: string }
  /** No buttons, and the offline sentence under the block. */
  | { kind: "offline"; line: string }
  /** Decided, here or elsewhere: the neutral line; `mine` while this person's Undo runs. */
  | { kind: "decided"; line: string; mine: boolean }
  | { kind: "closed"; line: string };

export function blockFooter(
  view: AgentProposalView,
  input: {
    online: boolean;
    offlineSince: number | null;
    timeZone: string;
    now: number;
  },
): BlockFooter {
  const clock = (iso: string) => siteClock(iso, input.timeZone);
  if (view.closed_as)
    return { kind: "closed", line: closedProposalLine(view, input.timeZone) };
  if (view.state !== "waiting") {
    const decided = view.decided ?? { by_name: null, at: view.created_at };
    return {
      kind: "decided",
      line: decidedLine(view.state, decided, clock(decided.at)),
      mine: undoOpen(view, input.now),
    };
  }
  if (!view.may_decide)
    return { kind: "waits", line: waitsForLine(view.needs, view.waits_for) };
  if (!input.online)
    return {
      kind: "offline",
      line: blockCopy.offline(
        siteClock(new Date(input.offlineSince ?? input.now), input.timeZone),
      ),
    };
  return { kind: "buttons" };
}

/** A record's listed proposals with those its page saw end, oldest first. A listed one is newer. */
export function withKept(
  listed: AgentProposalView[],
  kept: AgentProposalView[],
): AgentProposalView[] {
  const gone = kept.filter((k) => !listed.some((v) => v.id === k.id));
  if (gone.length === 0) return listed;
  return [...listed, ...gone].sort(
    (a, b) => Date.parse(a.created_at) - Date.parse(b.created_at),
  );
}

/** This person's Undo is still open. */
export function undoOpen(view: AgentProposalView, now: number): boolean {
  return view.undo_until !== null && Date.parse(view.undo_until) > now;
}

/** When to ask Hum again after an Undo: a second after it closes. */
export function refreshAfterUndo(
  view: AgentProposalView,
  now: number,
): number | null {
  if (!view.undo_until) return null;
  return Math.max(0, Date.parse(view.undo_until) - now) + 1000;
}

export interface BlockHeader {
  agent: string;
  /** `proposed 08:12 · acting as Planner at D02`. */
  meta: string;
  /** The key was revoked after it proposed: a neutral note, the buttons stay. */
  revoked: string | null;
  /** The agent was switched read-only after it proposed (#573): the same. */
  paused: string | null;
  /** The person it acts for lost access (#1008): the same, while its key lives. */
  keyOff: string | null;
}

export function blockHeader(
  view: AgentProposalView,
  timeZone: string,
): BlockHeader {
  const time = siteClock(view.created_at, timeZone);
  return {
    agent: view.agent.name,
    meta: proposedLine(view.agent, time),
    revoked: view.agent.key_revoked_at
      ? keyRevokedLine(
          view.agent.name,
          siteClock(view.agent.key_revoked_at, timeZone),
          view.may_decide,
        )
      : null,
    paused: view.agent.read_only
      ? pausedLine(
          view.agent.name,
          view.agent.read_only,
          siteClock(view.agent.read_only.at, timeZone),
          view.may_decide,
        )
      : null,
    keyOff:
      view.agent.key_off && !view.agent.key_revoked_at
        ? keyOffLine(
            view.agent.name,
            view.agent.key_off,
            dayText(new Date(view.agent.key_off.ended_at), timeZone),
            view.may_decide,
          )
        : null,
  };
}

export interface RowView {
  /** `on`, `last_reading` and `tells` aren't proposed: they say what the change is about. */
  field: AgentProposalField | "on" | "last_reading" | "tells";
  label: string;
  /** Null for a create: `Field` / `Proposed` only. */
  now: string | null;
  /** The agent's value, or what a person kept once they decided. */
  proposed: string;
  /** The date a reading was taken. */
  when: string | null;
  /** What the meter holds now, in quiet text beside the new reading. */
  quiet: boolean;
  /** Stale blocks only: what the record held when the agent proposed. */
  base: string | null;
  /** The record changed this field after the proposal. */
  changed: boolean;
  /** Stale blocks only: why a field needs no choice. */
  settled: string | null;
  /** For a changed field: `For Scheduled keep: Fri 11 Dec (now) | Wed 9 Dec (proposed)`. */
  choice: { title: string; now: string; proposed: string } | null;
  /** `Edited · Plant Copilot proposed day shift`, once the saved value differs. */
  edited: string | null;
  /** A triage approve's title: `Plant Copilot’s words`. */
  words: string | null;
  /** A status move, drawn as `Scheduled → In progress`. */
  move: {
    /** What it was when the program proposed, once it has changed since. */
    base: WorkOrderStatus | null;
    from: WorkOrderStatus;
    to: WorkOrderStatus;
  } | null;
  /** A comment's words, read in full with whom they mention. */
  comment: {
    now: readonly CommentMention[];
    proposed: readonly CommentMention[];
  } | null;
  spoken: string;
}

export function rowViews(view: AgentProposalView, timeZone = "UTC"): RowView[] {
  if (view.reading) return readingRows(view, view.reading, timeZone);
  const stale = staleFields(view).length > 0;
  const rows = shownRows(view).map((row) => rowView(view, row, stale));
  const on = requestOn(view);
  if (view.move) return rows.map(withoutEmptyNow);
  return on ? [factRow("on", blockCopy.on, on), ...rows] : rows;
}

/** What a move carries replaces nothing, so only its status says what it is now. */
const withoutEmptyNow = (row: RowView): RowView =>
  row.field === "status" || row.changed
    ? row
    : {
        ...row,
        now: null,
        base: null,
        spoken: `${row.label}, ${row.proposed}`,
      };

/** What a proposed request is about: `M-304 · Drive Motor`, or its location. */
function requestOn(view: AgentProposalView): string | null {
  if (view.kind !== "request_create" || !view.place) return null;
  const { asset, location } = view.place;
  return asset ? `${asset.code} · ${asset.name}` : location.name;
}

/** A row with one value and nothing it replaces. */
function factRow(
  field: RowView["field"],
  label: string,
  value: string,
  more: Partial<Pick<RowView, "when" | "quiet" | "changed" | "edited">> = {},
): RowView {
  return {
    field,
    label,
    now: null,
    proposed: value,
    when: null,
    quiet: false,
    base: null,
    changed: false,
    settled: null,
    choice: null,
    edited: null,
    words: null,
    move: null,
    comment: null,
    ...more,
    spoken: [label, value, more.when, more.changed ? blockCopy.changed : null]
      .filter(Boolean)
      .join(", "),
  };
}

/** A meter reading (#1472): the meter, its newest reading, then the one proposed. */
function readingRows(
  view: AgentProposalView,
  { meter, last, changed }: AgentProposalReading,
  timeZone: string,
): RowView[] {
  const value = view.rows.find((r) => r.field === "value");
  const at = readAt(view);
  return [
    factRow("meter_id", blockCopy.meter, meter.name),
    factRow(
      "last_reading",
      blockCopy.lastReading,
      last ? readingText(last.value, meter.unit) : blockCopy.noConfirmedReading,
      {
        when: last ? meterDate(last.at, timeZone) : null,
        quiet: true,
        changed,
      },
    ),
    ...(value
      ? [
          factRow(
            "value",
            blockCopy.newReading,
            rowText(view, "value", value.saved ?? value.proposed),
            {
              when: at ? meterDate(at, timeZone) : null,
              edited:
                value.outcome === "edited"
                  ? blockCopy.edited(
                      view.agent.name,
                      rowText(view, "value", value.proposed),
                    )
                  : null,
            },
          ),
        ]
      : []),
  ];
}

/** When a program took its reading. */
function readAt(view: AgentProposalView): string | null {
  const at = view.rows.find((r) => r.field === "recorded_at")?.proposed.value;
  return typeof at === "string" ? at : null;
}

/**
 * The flag a waiting reading would be saved with, in words: as proposed, or
 * as `typed` while editing. Null when it would count at once.
 */
export function readingFlagNote(
  view: AgentProposalView,
  typed: string | undefined,
): string | null {
  const at = readAt(view);
  if (!view.reading || !at || view.state !== "waiting") return null;
  const { meter } = view.reading;
  const value =
    typed === undefined
      ? view.rows.find((r) => r.field === "value")?.proposed.value
      : numberInput(typed);
  if (typeof value !== "number") return null;
  const flag = flagPreview(meter, value, at);
  if (!flag) return null;
  return blockCopy.ifFlagged(
    flagText(
      flag,
      meter,
      previewPoint(meter, at),
      forecastAt(meter.recent_confirmed, at).average,
      value,
      at,
    ),
    view.may_decide,
  );
}

/** Why a confirmed proposal waits again, for a person who can decide it. */
export function returnedNote(view: AgentProposalView): string | null {
  if (view.state !== "waiting" || !view.may_decide) return null;
  const why = view.move?.returned;
  if (why)
    // What holds it now shows above, and may no longer be what sent it back.
    return view.move?.blocked
      ? blockCopy.returned.not_saved
      : `${blockCopy.returned.not_saved} ${why}`;
  return view.returned_as ? blockCopy.returned[view.returned_as] : null;
}

/** The same for the person whose confirm came back, once its Undo closed; null when it was saved. */
export function returnedLine(view: AgentProposalView): string | null {
  if (isCommentProposal(view.kind) && view.state === "closed" && view.closed_as)
    return closedLine(view.record?.code ?? "", view.closed_as);
  if (view.state !== "waiting" || view.decided) return null;
  const why = view.move?.returned;
  const returned = why ? "not_saved" : view.returned_as;
  if (!returned) return null;
  const line = decisionCopy.returned(
    returned,
    recordName(view),
    view.agent.name,
  );
  return why ? `${line} ${why}` : line;
}

/** Hum is still finishing a decision whose Undo closed, so whether it was saved isn't known yet. */
export const finishing = (view: AgentProposalView): boolean =>
  view.decided !== null && !view.final;

/** Why a proposed move can't be confirmed now, and what it waits for; null when it can. */
export function moveBlock(
  view: AgentProposalView,
): { reason: string | null; wait: string } | null {
  if (!view.move || view.state !== "waiting" || !view.may_decide) return null;
  if (view.move.blocked)
    return {
      reason: view.move.blocked,
      wait: moveWait(view.move.blocked_code ?? "") ?? waitCopy.review,
    };
  // The status moved on: the note above says who moved it.
  return staleFields(view).length > 0
    ? { reason: null, wait: waitCopy.changed }
    : null;
}

function moveWait(code: string): string | null {
  switch (code) {
    case "work_order_permit_not_met":
      return waitCopy.permit;
    case "work_order_waiting_approval":
      return waitCopy.approval;
    case "work_order_approval_rejected":
      return waitCopy.newApproval;
    case "checklist_not_signed":
      return waitCopy.signoff;
    case "work_order_closeout_no_checklist":
    case "work_order_closeout_incomplete":
    case "work_order_closeout_unconfirmed":
      return waitCopy.closeout;
    case "work_order_needs_schedule":
    case "work_order_schedule_incomplete":
      return waitCopy.schedule;
    case "work_order_media_uploading":
      return waitCopy.media;
    case "work_order_not_assigned":
      return waitCopy.assignment;
    case "work_order_checkpoints_undecided":
      return waitCopy.checkpoints;
    case "role_refused":
      return waitCopy.access;
    case "work_order_move_invalid":
    case "work_order_status_changed":
    case "work_order_locked":
      return waitCopy.changed;
    case "work_order_hold_changed":
    case "work_order_hold_reason_invalid":
      return waitCopy.hold;
    case "work_order_reason_required":
      return waitCopy.reason;
    default:
      return null;
  }
}

/** Until when an edit of a program's comment can be confirmed, while it waits. */
export function confirmUntil(
  view: AgentProposalView,
  timeZone: string,
): string | null {
  const until = view.comment?.confirm_until;
  return until && view.state === "waiting"
    ? blockCopy.confirmUntil(siteClock(until, timeZone))
    : null;
}

/** When to ask Hum if a waiting edit has closed: it still takes a confirm at the deadline itself. Null when time doesn't end it. */
export function confirmEndsAt(view: AgentProposalView): number | null {
  const until = view.comment?.confirm_until;
  if (!until || view.state !== "waiting") return null;
  const at = Date.parse(until);
  return Number.isNaN(at) ? null : at + 1;
}

/** Whom a waiting comment tells: `Dana Reyes, when you confirm`. While editing, those the typed words mention. */
export function tellsRow(
  view: AgentProposalView,
  pick: ProposalPick,
): RowView | null {
  if (!view.comment || view.state !== "waiting") return null;
  const typed = commentEdit(view, pick);
  const names = typed
    ? [...new Map(typed.mentions.map((m) => [m.id, m.label])).values()]
    : view.comment.tells;
  if (names.length === 0) return null;
  return factRow(
    "tells",
    blockCopy.tells,
    (view.may_decide ? blockCopy.tellsYou : blockCopy.tellsOnce)(
      andList(names),
    ),
  );
}

/** A comment's words as typed, trimmed; null while they are still the program's own. */
function commentEdit(
  view: AgentProposalView,
  pick: ProposalPick,
): ReturnType<typeof trimCommentDraft> | null {
  const typed = pick.edits.comment;
  if (!view.comment || typeof typed !== "string") return null;
  const words = trimCommentDraft(typed, pick.mentions ?? []);
  const was = view.rows.find((r) => r.field === "comment")?.proposed.value;
  const named = (list: readonly CommentMention[]) =>
    list.map((m) => `${m.kind}:${m.id}:${m.at}`).join();
  return words.body === was &&
    named(words.mentions) === named(view.comment.mentions)
    ? null
    : words;
}

/** The rows the block shows: a merge's target reads in its decision, `Merge into WO-1042`. */
export function shownRows(view: AgentProposalView): AgentProposalRow[] {
  return view.kind === "triage"
    ? view.rows.filter((r) => r.field !== "merge_into")
    : view.rows;
}

/** A merge proposal's target work order. */
function mergeTarget(
  view: AgentProposalView,
): { id: string; code: string } | null {
  const row = view.rows.find((r) => r.field === "merge_into");
  const id = row?.proposed.value;
  return typeof id === "string"
    ? { id, code: row?.proposed.names[0] ?? "" }
    : null;
}

/** A row's value; a triage decision in words, `Merge into WO-1042`, and a reading with its unit. */
function rowText(
  view: AgentProposalView,
  field: AgentProposalField,
  value: ProposalValue | null,
): string {
  if (view.reading && field === "value" && typeof value?.value === "number")
    return readingText(value.value, view.reading.meter.unit);
  if (field === "reason_key" && typeof value?.value === "string")
    return (
      view.move?.reasons.find((r) => r.key === value.value)?.name ?? value.value
    );
  const decision = triageDecisionOf(view);
  if (field === "decision" && decision)
    return triageDecisionLine(decision, mergeTarget(view)?.code ?? null);
  return valueText(field, value);
}

function rowView(
  view: AgentProposalView,
  row: AgentProposalRow,
  stale: boolean,
): RowView {
  const label = proposalFieldLabel(row.field, view.kind);
  const now = row.now ? rowText(view, row.field, row.now) : null;
  const proposed = rowText(view, row.field, row.proposed);
  const shown = row.saved ? rowText(view, row.field, row.saved) : proposed;
  const changed = row.changed_since !== null;
  const settled = stale && !changed ? settledNote(row) : null;
  const status = changed ? blockCopy.changed : settled;
  const from = row.now?.value;
  const was = row.base?.value;
  const to = (row.saved ?? row.proposed).value;
  const move =
    row.field === "status" && isWorkOrderStatus(from) && isWorkOrderStatus(to)
      ? { base: stale && isWorkOrderStatus(was) ? was : null, from, to }
      : null;
  return {
    field: row.field,
    label,
    now,
    proposed: shown,
    when: null,
    quiet: false,
    base: stale && row.base ? rowText(view, row.field, row.base) : null,
    changed,
    settled,
    choice:
      changed && now !== null && !view.move
        ? {
            title: blockCopy.keepFor(label),
            now: blockCopy.keepNow(now),
            proposed: blockCopy.keepProposed(proposed),
          }
        : null,
    edited:
      row.outcome !== "edited"
        ? null
        : view.comment
          ? blockCopy.editedComment
          : blockCopy.edited(view.agent.name, proposed),
    move,
    comment: view.comment
      ? {
          now: view.comment.now_mentions ?? [],
          proposed: view.comment.mentions,
        }
      : null,
    words:
      view.kind === "triage" && row.field === "title"
        ? triageCopy.words(view.agent.name)
        : null,
    spoken:
      now === null
        ? `${label}, ${shown}`
        : status
          ? blockCopy.spokenStale(label, now, shown, status)
          : move
            ? blockCopy.spokenMove(label, now, shown)
            : blockCopy.spokenRow(label, now, shown),
  };
}

function settledNote(row: AgentProposalRow): string {
  return sameProposalValue(row.base?.value ?? null, row.now?.value ?? null)
    ? blockCopy.notChanged
    : blockCopy.alreadyMatches;
}

/** The amber note above a stale block's fields: one sentence per changed field. */
export function staleNote(
  view: AgentProposalView,
  timeZone: string,
): string | null {
  const lines = view.rows
    .filter((r) => r.changed_since)
    .map((r) =>
      staleLine(
        r,
        view.agent.name,
        siteClock(r.changed_since?.at ?? view.created_at, timeZone),
        siteClock(view.created_at, timeZone),
        view.kind,
      ),
    );
  return lines.length > 0 ? lines.join(" ") : null;
}

/** Sources collapsed to one row: `3 sources · WO-1031, Line 3 PLC, …`; null when none is readable. */
export function sourcesLine(
  sources: readonly AgentProposalSource[],
): string | null {
  if (sources.length === 0) return null;
  const names = sources
    .slice(0, 2)
    .map((s) => s.code ?? creditedWords(s.title, s.title_by));
  if (sources.length > 2) names.push("…");
  return blockCopy.sources(sources.length, names.join(", "));
}

/** No readable source at all: `No sources given` and the note. A source left out still counts as cited. */
export const noSources = (view: AgentProposalView): boolean =>
  view.sources.length === 0 && !view.cited;

export type EditControl =
  | "text"
  | "multiline"
  | "comment"
  | "hours"
  | "reading"
  | "clock"
  | "day"
  | "work_type"
  | "sub_type"
  | "shift"
  | "lead"
  | "crew"
  | "people"
  | "priority";

const NOT_EDITED_HERE: readonly AgentProposalField[] = [
  "status",
  "move_reason",
  "reason_key",
  "note",
  "decision",
  "merge_into",
  "asset_type_id",
  "state",
  "location_id",
  "parent_id",
  "installed_on",
  "field_values",
  "meter_id",
  "recorded_at",
];

/** The field's own control in Edit; null for one the phone shows but doesn't edit. */
export function editControl(field: AgentProposalField): EditControl | null {
  if (NOT_EDITED_HERE.includes(field)) return null;
  switch (field) {
    case "title":
      return "text";
    case "requester_reason":
    case "description":
      return "multiline";
    case "estimated_hours":
      return "hours";
    case "value":
      return "reading";
    case "comment":
      return "comment";
    case "scheduled_start_time":
      return "clock";
    case "scheduled_day":
      return "day";
    case "work_type":
      return "work_type";
    case "sub_type_id":
      return "sub_type";
    case "scheduled_shift_id":
      return "shift";
    case "lead_id":
      return "lead";
    case "crew_id":
      return "crew";
    case "priority":
      return "priority";
    case "assignee_ids":
      return "people";
    default:
      return "text";
  }
}

/** What a text control starts with: the proposed value as typed. */
export function editText(row: AgentProposalRow): string {
  const v = row.proposed.value;
  if (v === null || Array.isArray(v)) return "";
  return String(v);
}

/** A typed or picked value as Hum stores it; undefined while it can't be saved. */
export function editValue(
  control: EditControl,
  text: string,
): ProposalFieldValue | undefined {
  const trimmed = text.trim();
  switch (control) {
    case "text":
    case "multiline":
      return trimmed === "" ? null : trimmed;
    case "comment":
      // As typed: a mention's place counts from the first character.
      return trimmed === "" ? undefined : text;
    case "hours":
      return estimateProblem(trimmed) === null
        ? estimateValue(trimmed)
        : undefined;
    case "reading":
      return numberInput(trimmed) ?? undefined;
    case "clock":
      return trimmed === "" ? null : isClock(trimmed) ? trimmed : undefined;
    case "day":
      return isDay(trimmed) ? trimmed : undefined;
    case "priority": {
      const p = Number(trimmed);
      return [1, 2, 3, 4].includes(p) ? p : undefined;
    }
    default:
      return trimmed === "" ? null : trimmed;
  }
}

/** The days a person may pick in Edit: the next four weeks, and the values already in play. */
export function dayChoices(
  today: string,
  include: readonly (string | null)[],
): string[] {
  const days = new Set<string>();
  for (let i = 0; i < 28; i++) days.add(addDays(today, i));
  for (const d of include) if (d && isDay(d)) days.add(d);
  return [...days].sort();
}

/** What a picked control offers: the site's lists, as this phone last pulled them. */
export interface EditLists {
  shifts: readonly SiteShift[];
  crews: readonly SiteCrew[];
  people: readonly SitePerson[];
  subTypes: readonly WorkSubType[];
  /** The site's today, for the day choices. */
  today: string;
}

export interface EditOption {
  value: string | null;
  label: string;
}

/** A text control types; every other control picks from `editOptions`. */
export const typedControl = (control: EditControl): boolean =>
  control === "text" ||
  control === "multiline" ||
  control === "comment" ||
  control === "hours" ||
  control === "reading" ||
  control === "clock";

/** A picked control's choices; the agent's value stays one, named as Hum named it, even when the list drops it. */
export function editOptions(
  control: EditControl,
  lists: EditLists,
  row: AgentProposalRow,
): EditOption[] {
  const none: EditOption = { value: null, label: blockCopy.empty };
  const named = (items: readonly { id: string; name: string }[]) =>
    items.map((i) => ({ value: i.id, label: i.name }));
  let options: EditOption[];
  switch (control) {
    case "day":
      options = dayChoices(lists.today, [
        row.now?.value as string | null,
        row.proposed.value as string | null,
      ]).map((d) => ({ value: d, label: dayLabel(d) }));
      break;
    case "work_type":
      options = workTypes.map((w) => ({ value: w, label: workTypeLabels[w] }));
      break;
    case "sub_type":
      options = [none, ...named(lists.subTypes)];
      break;
    case "shift":
      options = [none, ...named(liveShifts(lists.shifts))];
      break;
    case "lead":
      options = [none, ...named(siteWorkers(lists.people))];
      break;
    case "people":
      options = named([
        ...siteWorkers(lists.people),
        ...siteGuestsToAssign(lists.people),
      ]);
      break;
    case "crew":
      options = [none, ...named(liveCrews(lists.crews))];
      break;
    case "priority":
      options = priorities.map((p) => ({
        value: String(p),
        label: blockCopy.priority(p),
      }));
      break;
    default:
      return [];
  }
  const proposed = row.proposed.value;
  if (Array.isArray(proposed))
    proposed.forEach((id, i) => {
      if (!options.some((o) => o.value === id))
        options.push({ value: id, label: row.proposed.names[i] ?? id });
    });
  if (
    typeof proposed === "string" &&
    !options.some((o) => o.value === proposed)
  )
    options.push({
      value: proposed,
      label: valueText(row.field, row.proposed),
    });
  return options;
}

/** What a control holds while editing: typed text, a picked value, or the people ticked. */
export type EditRaw = string | string[] | null;

/** What a control starts with in Edit: the agent's value. */
export function editStart(
  control: EditControl,
  row: AgentProposalRow,
): EditRaw {
  const v = row.proposed.value;
  if (typedControl(control)) return editText(row);
  if (control === "people") return Array.isArray(v) ? v : [];
  if (v === null || Array.isArray(v)) return null;
  return String(v);
}

/** The control's raw value as Hum stores it; undefined while it can't be saved. */
export function editedValue(
  control: EditControl,
  raw: EditRaw,
): ProposalFieldValue | undefined {
  if (Array.isArray(raw)) return raw;
  if (typedControl(control)) return editValue(control, raw ?? "");
  if (control === "priority") return raw === null ? undefined : Number(raw);
  if (control === "day" || control === "work_type")
    return raw === null ? undefined : raw;
  return raw;
}

/** Typed fields that can't be saved blank, as on the web. */
const REQUIRED: readonly AgentProposalField[] = [
  "title",
  "name",
  "code",
  "requester_reason",
];

/** What blocks a typed reading or request, in words. */
export function editProblem(
  view: AgentProposalView,
  field: AgentProposalField,
  raw: EditRaw,
): string | null {
  if (Array.isArray(raw)) return null;
  const text = raw ?? "";
  if (field === "value" && numberInput(text) === null)
    return blockCopy.numberProblem;
  if (field === "comment") {
    const body = text.trim();
    if (body === "") return blockCopy.commentBlank;
    return [...body].length > COMMENT_BODY_MAX
      ? blockCopy.commentTooLong
      : null;
  }
  if (field === "note")
    return holdNoteProblem(text) ? blockCopy.noteTooLong : null;
  if (field === "move_reason") {
    const problem = moveReasonProblem(text);
    return problem
      ? (workOrderCopy.problems[`reason_${problem}`] ?? null)
      : null;
  }
  if (
    view.kind === "request_create" &&
    field === "description" &&
    requestDescriptionProblem(text)
  )
    return blockCopy.requestWordsProblem(numberText(MAX_REQUEST_TEXT));
  return null;
}

/** Every raw value as Hum stores it, or null while any can't be saved. */
export function editsOf(
  view: AgentProposalView,
  raw: Partial<Record<AgentProposalField, EditRaw>>,
): Partial<Record<AgentProposalField, ProposalFieldValue>> | null {
  if (view.move) return moveEditsOf(view, raw);
  const out: Partial<Record<AgentProposalField, ProposalFieldValue>> = {};
  for (const row of view.rows) {
    const control = editControl(row.field);
    if (!control || !(row.field in raw)) continue;
    if (editProblem(view, row.field, raw[row.field] ?? null)) return null;
    const value = editedValue(control, raw[row.field] ?? null);
    if (value === undefined) return null;
    if (value === null && REQUIRED.includes(row.field)) return null;
    out[row.field] = value;
  }
  return out;
}

/** An edit of a program's own comment is confirmed or rejected as it stands (#1473). */
export const mayEdit = (view: AgentProposalView): boolean =>
  view.kind !== "comment_edit" && view.kind !== "comment_withdraw";

/** What Edit starts with: the agent's values, and no status this person can't pick. */
export function rawOf(
  view: AgentProposalView,
): Partial<Record<AgentProposalField, EditRaw>> {
  if (view.move) {
    const { targets } = view.move;
    return Object.fromEntries(
      view.rows.map((row) => {
        const value = row.proposed.value;
        return [
          row.field,
          typeof value !== "string" ||
          (row.field === "status" && !targets.some((to) => to === value))
            ? null
            : value,
        ];
      }),
    );
  }
  return Object.fromEntries(
    view.rows.flatMap((r) => {
      const control = editControl(r.field);
      return control ? [[r.field, editStart(control, r)]] : [];
    }),
  );
}

/** What the status picked needs beside it: a hold's reason and note, or a reason. */
export function moveNeeds(
  view: AgentProposalView,
  to: EditRaw | undefined,
): "hold" | "reason" | null {
  if (to === "on_hold") return "hold";
  const from = view.record?.status;
  return isWorkOrderStatus(from) &&
    allowedMoves(from, () => true).some((m) => m.to === to && m.reason)
    ? "reason"
    : null;
}

/** The whole move a person picked, as Hum checks it; null while it can't be sent. */
function moveEditsOf(
  view: AgentProposalView,
  raw: Partial<Record<AgentProposalField, EditRaw>>,
): Partial<Record<AgentProposalField, ProposalFieldValue>> | null {
  const { status, reason_key, note, move_reason } = raw;
  const { move } = view;
  if (typeof status !== "string" || !move?.targets.some((to) => to === status))
    return null;
  switch (moveNeeds(view, status)) {
    case "hold": {
      const reason = move.reasons.find((r) => r.active && r.key === reason_key);
      if (!reason || editProblem(view, "note", note ?? null)) return null;
      const words = typeof note === "string" ? note.trim() : "";
      return { status, reason_key: reason.key, note: words || null };
    }
    case "reason":
      return editProblem(view, "move_reason", move_reason ?? null)
        ? null
        : { status, move_reason: String(move_reason).trim() };
    default: {
      const asked = view.rows.find((r) => r.field === "status")?.proposed.value;
      return move.blocked && asked === status ? null : { status };
    }
  }
}

/** Whether Confirm may be sent now, or Save and confirm while `edits` are typed. */
export function mayConfirmPick(
  view: AgentProposalView,
  pick: ProposalPick,
): boolean {
  if (!view.move)
    return mayConfirm(view, { ...pick, urgency: pick.urgency ?? undefined });
  if (!view.may_decide || view.state !== "waiting") return false;
  return Object.keys(pick.edits).length > 0 || moveBlock(view) === null;
}

/** Only the values the person changed from the agent's go back as edits. */
export function changedEdits(
  view: AgentProposalView,
  edits: Partial<Record<AgentProposalField, ProposalFieldValue>>,
): Partial<Record<AgentProposalField, ProposalFieldValue>> {
  const out: Partial<Record<AgentProposalField, ProposalFieldValue>> = {};
  for (const row of view.rows) {
    const value = edits[row.field];
    if (value !== undefined && !sameProposalValue(value, row.proposed.value))
      out[row.field] = value;
  }
  return out;
}

/** The edited line under a field while editing: `Edited · Plant Copilot proposed day shift`. */
export function editingLine(
  view: AgentProposalView,
  row: AgentProposalRow,
  value: ProposalFieldValue | undefined,
): string | null {
  if (value === undefined || sameProposalValue(value, row.proposed.value))
    return null;
  if (view.comment) return blockCopy.editedComment;
  return blockCopy.edited(
    view.agent.name,
    rowText(view, row.field, row.proposed),
  );
}

export interface ProposalPick {
  choices: Partial<Record<AgentProposalField, "now" | "proposed">>;
  edits: Partial<Record<AgentProposalField, ProposalFieldValue>>;
  urgency: Urgency | null;
  /** Whom a comment's typed words mention (#1473). */
  mentions?: readonly CommentMention[];
}

export const noPick: ProposalPick = { choices: {}, edits: {}, urgency: null };

/** The fields a confirm would change: Hum leaves one kept as it is now. */
export function writtenFields(
  view: AgentProposalView,
  { edits, choices }: AgentProposalConfirm,
): AgentProposalField[] {
  return view.rows
    .filter(({ field, now, proposed }) => {
      const edit = edits?.[field];
      if (edit === undefined && choices?.[field] === "now") return false;
      const value = edit === undefined ? proposed.value : edit;
      return now === null || !sameProposalValue(value, now.value);
    })
    .map(({ field }) => field);
}

/** The confirm Hum gets: the versions read, then only what the person picked or changed. */
export function confirmBody(
  view: AgentProposalView,
  pick: ProposalPick,
): AgentProposalConfirm {
  const body: AgentProposalConfirm = { seen: view.seen };
  // Hum reads an edited move whole, and takes no field's choice for one.
  if (view.move) {
    if (Object.keys(pick.edits).length > 0) body.edits = pick.edits;
    if (view.move.exact)
      body.expected_status = isWorkOrderStatus(pick.edits.status)
        ? pick.edits.status
        : view.move.expected_status;
    return body;
  }
  const edits = changedEdits(view, pick.edits);
  delete edits.comment;
  const words = commentEdit(view, pick);
  if (words) {
    edits.comment = words.body;
    body.mentions = words.mentions;
  }
  if (Object.keys(edits).length > 0) body.edits = edits;
  const stale = staleFields(view);
  const choices = Object.fromEntries(
    stale
      .filter((f) => pick.choices[f] !== undefined && edits[f] === undefined)
      .map((f) => [f, pick.choices[f]]),
  );
  if (Object.keys(choices).length > 0) body.choices = choices;
  if (needsUrgency(view) && pick.urgency) {
    body.urgency = pick.urgency;
    const option = urgencyOption(view, pick.urgency);
    if (option) body.priority = option.priority;
  }
  return body;
}

/** A person picks urgency first: a work order create, or a triage approve (WO rule 6). */
export const needsUrgency = (view: AgentProposalView): boolean =>
  proposalNeedsUrgency(view.kind, triageDecisionOf(view));

/** `Confirm with my choices` whenever the person must pick first: a stale field or urgency. */
export function confirmLabel(view: AgentProposalView): string {
  return needsUrgency(view) || (!view.move && staleFields(view).length > 0)
    ? blockCopy.confirmChoices
    : blockCopy.confirm;
}

/** The fields a confirm saves as changes: each row but those kept as they are now. */
export function changeCount(
  view: AgentProposalView,
  pick: ProposalPick,
): number {
  return view.rows.filter(
    (r) => pick.choices[r.field] !== "now" || pick.edits[r.field] !== undefined,
  ).length;
}

export function confirmedToast(
  view: AgentProposalView,
  pick: ProposalPick,
): string {
  if (view.reading)
    return decisionCopy.confirmedReading(
      view.reading.meter.name,
      view.record?.code ?? "",
    );
  if (view.kind === "comment_withdraw") return commentWithdrawalConfirmed();
  if (isCommentProposal(view.kind))
    return (
      view.kind === "comment"
        ? decisionCopy.confirmedComment
        : decisionCopy.confirmedCommentEdit
    )(view.agent.name, view.record?.code ?? "");
  return decisionCopy.confirmed(
    view.kind === "triage" ? 1 : changeCount(view, pick),
    view.record?.code ?? "",
  );
}

/** What confirming a create or triage approve made: `Created WO-1063 from …`, or `Request sent to triage`. */
export function createdToast(
  view: AgentProposalView,
  pick: ProposalPick,
  code: string,
): string {
  if (view.kind === "triage") return approvedToast(view, pick, code);
  return view.kind === "request_create"
    ? decisionCopy.requestSent
    : decisionCopy.created(code, view.agent.name);
}

/** `Approved. WO-1064 made from the M-304 request, Priority 1.` */
export function approvedToast(
  view: AgentProposalView,
  pick: ProposalPick,
  workOrderCode: string,
): string {
  return triageCopy.approved(
    workOrderCode,
    view.record?.code ?? "",
    urgencyOption(view, pick.urgency)?.priority ?? 0,
  );
}

/** `WO-1042 keeps Priority 3. Merging doesn’t change its priority or schedule.`; null for another decision, or a target this phone doesn't hold. */
export function mergeNote(
  view: AgentProposalView,
  priorityOf: (workOrderId: string) => Priority | null,
): string | null {
  if (triageDecisionOf(view) !== "merge") return null;
  const target = mergeTarget(view);
  const priority = target ? priorityOf(target.id) : null;
  return target && priority !== null
    ? requestsCopy.mergeNote(target.code, priority)
    : null;
}

/** The requests with a triage proposal waiting, for the tray row's `Proposal waiting`. */
export function waitingRequestIds(state: QueueState): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const row of shownQueue(state))
    if (row.kind === "triage" && row.record) ids.add(row.record.id);
  return ids;
}

export function urgencyOption(
  view: AgentProposalView,
  urgency: Urgency | null,
): AgentProposalUrgencyOption | null {
  if (!urgency) return null;
  return view.urgency?.options.find((o) => o.urgency === urgency) ?? null;
}

/** `Plant Copilot suggests High. A person always sets urgency.`; null with no suggestion. */
export function suggestsLine(view: AgentProposalView): string | null {
  const suggested = view.urgency?.suggested;
  return suggested
    ? createCopy.suggests(view.agent.name, urgencyLabels[suggested])
    : null;
}

export interface PriorityRow {
  value: string;
  line: string | null;
  /** Amber `Changed`, and why, when the level moved since the person picked. */
  changed: string | null;
}

/** Priority is never proposed: `Set from urgency and criticality` until urgency is picked, then the table's level. */
export function priorityRow(
  view: AgentProposalView,
  urgency: Urgency | null,
  seen: Priority | null,
  timeZone: string,
): PriorityRow {
  const option = urgencyOption(view, urgency);
  if (!option)
    return { value: createCopy.priorityUnset, line: null, changed: null };
  const rescored = view.urgency?.rescored ?? null;
  return {
    value: blockCopy.priority(option.priority),
    line: createCopy.prioritySaved,
    changed:
      seen !== null && seen !== option.priority
        ? priorityChangedLine(
            seen,
            option.priority,
            rescored,
            rescored ? siteClock(rescored.at, timeZone) : "",
          )
        : null,
  };
}

/** The header's place line for a create: the location path, then the asset. */
export function placeLine(view: AgentProposalView): string {
  const place = view.place;
  if (!place) return "";
  return [...place.path, ...(place.asset ? [place.asset.name] : [])].join(
    " › ",
  );
}

/** A create's proposed title or name, or its place when it has none; a record's own title otherwise. */
export function createTitle(view: AgentProposalView): string {
  if (view.record) return view.record.title;
  const named = view.rows.find((r) => r.field === "title" || r.field === "name")
    ?.proposed.value;
  return typeof named === "string" && named !== ""
    ? named
    : newRecordTitle(
        view.kind,
        (view.kind === "request_create"
          ? view.place?.asset?.code
          : view.place?.asset?.name) ??
          view.place?.location.name ??
          "",
      );
}

/** What a confirm made; no target is a work order. */
export interface CreatedRecord {
  target?: ProposalTarget;
  id: string;
  code: string;
}

export type DecisionOutcome =
  | {
      kind: "done";
      view: AgentProposalView;
      created: CreatedRecord | null;
    }
  /** Someone decided first: the neutral line, then a fresh read. */
  | {
      kind: "decided";
      state: AgentProposalState;
      decided: AgentProposalDecided;
      closed_as?: AgentProposalClosedAs;
    }
  /** The record or the table moved: show the view Hum sent, for the person to choose again. */
  | { kind: "changed"; view: AgentProposalView; line?: string }
  /** The work order is Closed or Cancelled, the asset Retired, or the request decided: the line, and the proposal closes. */
  | { kind: "closed"; view: AgentProposalView; line: string }
  /** The work order's own rules refused the values: why, beside the buttons. `reload` when the record moved too. */
  | { kind: "refused"; line: string; reload?: true }
  /** Any other refusal: read the proposal again. */
  | { kind: "reload" }
  /** No answer: Hum may have saved it. */
  | { kind: "failed" };

export function decisionOutcome(
  answer: Answer<AgentProposalDecision, AgentProposalError>,
  timeZone = "UTC",
): DecisionOutcome {
  if (answer.kind === "unreachable") return { kind: "failed" };
  if (answer.kind === "ok")
    return {
      kind: "done",
      view: answer.value.proposal,
      created: answer.value.work_order ?? answer.value.record ?? null,
    };
  const error = answer.error;
  switch (error.error) {
    case "already_decided":
      return {
        kind: "decided",
        state: error.state,
        decided: error.decided,
        ...(error.closed_as ? { closed_as: error.closed_as } : {}),
      };
    case "proposal_changed":
      return {
        kind: "changed",
        view: error.proposal,
        ...(error.message ? { line: error.message } : {}),
      };
    case "priority_changed":
      return { kind: "changed", view: error.proposal };
    case "work_order_locked":
      // A work order error of the same name carries no proposal: read it again.
      if (!("proposal" in error)) return { kind: "reload" };
      return {
        kind: "closed",
        view: error.proposal,
        line: closedLine(
          error.proposal.record?.code ?? "",
          error.proposal.closed_as ?? "closed",
        ),
      };
    case "asset_retired":
    case "request_decided":
      if (!("proposal" in error)) return { kind: "reload" };
      return {
        kind: "closed",
        view: error.proposal,
        line: closedProposalLine(error.proposal, timeZone),
      };
    case "comment_edit_window":
    case "comment_withdrawn":
      if (!("proposal" in error)) return { kind: "reload" };
      return {
        kind: "closed",
        view: error.proposal,
        line: closedLine(error.proposal.record?.code ?? "", error.error),
      };
    case "mention_refused":
      return { kind: "refused", line: decisionCopy.mentionRefused };
    case "checklist_not_signed":
      return { kind: "refused", line: decisionCopy.notSigned, reload: true };
    case "work_order_waiting_approval":
      return {
        kind: "refused",
        line: decisionCopy.waitingApproval,
        reload: true,
      };
    case "work_order_approval_rejected":
      return {
        kind: "refused",
        line: decisionCopy.approvalRejected,
        reload: true,
      };
    case "role_refused":
      return { kind: "reload" };
    case "request_paused":
      return { kind: "refused", line: decisionCopy.requestPaused };
    case "request_place_missing":
      return { kind: "refused", line: decisionCopy.requestPlaceGone };
    default: {
      const line = planRefusalText(error.error);
      if (line) return { kind: "refused", line };
      const wait = moveWait(error.error);
      return wait
        ? { kind: "refused", line: wait, reload: true }
        : { kind: "reload" };
    }
  }
}

type NoDecision = Exclude<
  Answer<AgentProposalDecision, AgentProposalError>,
  { kind: "ok" }
>;

/** Which proposal a line is about once it has left the screen. */
function recordName(view: AgentProposalView): string {
  if (view.record) return view.record.code;
  switch (view.kind) {
    case "asset_create":
      return decisionCopy.newAsset;
    case "location_create":
      return decisionCopy.newLocation;
    case "request_create":
      return decisionCopy.newRequest;
    default:
      return decisionCopy.newWorkOrder;
  }
}

/**
 * What to say when a choice isn't saved after its proposal left the screen.
 * `unsettled`: an earlier choice on it got no answer, and Hum may have saved
 * that one, so only how the proposal ended is known.
 */
export function lateLine(
  view: AgentProposalView,
  answer: NoDecision,
  unsettled = false,
): string {
  const named = [recordName(view), view.agent.name] as const;
  // Hum may have saved it: only its answer is known to be lost.
  if (answer.kind === "unreachable") return decisionCopy.lateUnsure(...named);
  const { error } = answer;
  switch (error.error) {
    case "proposal_changed":
      if (!unsettled && error.message)
        return `${decisionCopy.lateNotSaved(...named)} ${error.message}`;
      break;
    case "role_refused":
      if (unsettled) break;
      return decisionCopy.roleRefused;
    case "not_found":
      if (unsettled) break;
      return decisionCopy.lateGone(...named);
    case "comment_edit_window":
    case "comment_withdrawn":
      if ("proposal" in error)
        return closedLine(error.proposal.record?.code ?? "", error.error);
      break;
    case "work_order_locked":
    case "asset_retired":
      if ("proposal" in error && error.proposal.record)
        return closedLine(
          error.proposal.record.code,
          error.proposal.closed_as ??
            (error.error === "asset_retired" ? "retired" : "closed"),
        );
  }
  return unsettled
    ? decisionCopy.lateUnsure(...named)
    : decisionCopy.lateNotSaved(...named);
}

/** What to say when an Undo didn't go through. */
export function undoLine(view: AgentProposalView, answer: NoDecision): string {
  const named = [recordName(view), view.agent.name] as const;
  switch (answer.kind === "refused" ? answer.error.error : null) {
    case "undo_too_late":
      return decisionCopy.undoTooLate(...named);
    // It may be waiting again, so this doesn't say the choice was kept.
    case "undo_unavailable":
    case "not_found":
    case "role_refused":
      return decisionCopy.undoRefused(...named);
    default:
      return decisionCopy.undoUnsure(...named);
  }
}

/** Why a proposal closed: `Lena Okafor approved this request at 09:14. Plant Copilot’s proposal is closed.`, or `AST-0304 is Retired, …`. */
function closedProposalLine(view: AgentProposalView, timeZone: string): string {
  const decision = view.request_decision;
  if (decision)
    return requestDecidedLine(
      decision,
      view.agent.name,
      siteClock(decision.at, timeZone),
    );
  return closedLine(
    view.record?.code ?? "",
    view.closed_as ?? (view.kind === "triage" ? "request_decided" : "closed"),
  );
}

export type ProvenanceFact =
  | "nameplate"
  | "day"
  | "duration"
  | "lead"
  | "with"
  | "problem";

const FACT_OF: Partial<Record<AgentProposalField, ProvenanceFact>> = {
  // i18n-ignore: a key
  title: "nameplate",
  work_type: "nameplate",
  sub_type_id: "nameplate",
  priority: "nameplate",
  // i18n-ignore: a key
  description: "problem",
  estimated_hours: "duration",
  scheduled_day: "day",
  scheduled_shift_id: "day",
  scheduled_start_time: "day",
  lead_id: "lead",
  assignee_ids: "with",
  crew_id: "with",
};

/** `Proposed by Plant Copilot · confirmed by Priya Nair` (or `· edited by`). */
export function provenanceLine(field: WorkOrderAgentField): string {
  const name = field.by_name ?? provenanceCopy.someone;
  return field.edited
    ? provenanceCopy.edited(field.agent_name, name)
    : provenanceCopy.confirmed(field.agent_name, name);
}

/** `Written by Plant Copilot under grant · 09:12` (#573). */
export function grantLine(
  field: WorkOrderGrantField,
  timeZone: string,
  now: Date,
): string {
  return writtenUnderGrantLine(
    field.agent_name,
    whenText(field.at, timeZone, now),
  );
}

/**
 * Each fact on the page with the provenance lines under its value, once
 * each: confirmed proposals, then fields written under a grant.
 */
export function provenanceByFact(
  fields: readonly WorkOrderAgentField[],
  granted?: {
    fields: readonly WorkOrderGrantField[];
    timeZone: string;
    now: Date;
  },
): Partial<Record<ProvenanceFact, string[]>> {
  return provenanceBy(
    (field) => FACT_OF[field as AgentProposalField],
    fields,
    granted,
  );
}

/** An asset's or location's provenance lines by field (#575): `name`, `make`, `parent_id`. */
export function provenanceByField(
  fields: readonly WorkOrderAgentField[],
  granted?: {
    fields: readonly WorkOrderGrantField[];
    timeZone: string;
    now: Date;
  },
): Partial<Record<string, string[]>> {
  return provenanceBy((field) => field, fields, granted);
}

function provenanceBy<K extends string>(
  keyOf: (field: string) => K | undefined,
  fields: readonly WorkOrderAgentField[],
  granted?: {
    fields: readonly WorkOrderGrantField[];
    timeZone: string;
    now: Date;
  },
): Partial<Record<K, string[]>> {
  const out: Partial<Record<K, string[]>> = {};
  const add = (field: string, line: string) => {
    const key = keyOf(field);
    if (!key) return;
    const lines = out[key] ?? [];
    if (!lines.includes(line)) lines.push(line);
    out[key] = lines;
  };
  for (const f of fields) add(f.field, provenanceLine(f));
  if (granted)
    for (const f of granted.fields)
      add(f.field, grantLine(f, granted.timeZone, granted.now));
  return out;
}

/** The reason's counter shows from 450 characters. */
export const REJECT_COUNTER_FROM = 450;
