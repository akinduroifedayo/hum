import {
  type Action,
  type CloseOut,
  type CloseOutChanges,
  type CloseOutField,
  type CloseOutProblem,
  type CloseOutRule,
  type CloseOutSetting,
  type CloseOutValueField,
  type ConfirmReason,
  confirmReasonLabels,
  isLocked,
  isWorkType,
  MAX_CLOSE_OUT_NOTE_LENGTH,
  MAX_CONFIRM_NOTE_LENGTH,
  MAX_OTHER_LENGTH,
  MAX_PART_NAME_LENGTH,
  MAX_PART_QUANTITY,
  MAX_PARTS,
  mayWorkOn,
  OTHER_KEY,
  type PickList,
  type PickOption,
  type PickValue,
  pickLists,
  pickOptions,
  type Role,
  type SiteCrew,
  type SitePerson,
  siteClock,
  type TimeSheet,
  type WorkOrder,
  type WorkOrderStatus,
  type WorkType,
  workTypeLabels,
  workTypes,
} from "@hum/session";
import type { SyncState } from "@hum/sync/device";
import { closeOutCopy as words } from "./copy.ts";
import { formatPhoneDuration } from "./hold-model.ts";

// Pure phone view-models for close-out by hand (#162; WO rules 10, 11, 18
// and 23; DESIGN.md "Close-out by hand (#162): v4 boards").

export type PickField = PickList;

/** A part on the sheet: as typed, and whether it came from a site suggestion (Q11). */
export interface DraftPart {
  name: string;
  quantity: number;
  typedBefore: boolean;
}

/** What the sheet holds while the person types; saved only as `CloseOutChanges`. */
export interface CloseOutDraft {
  problem: PickValue | null;
  cause: PickValue | null;
  remedy: PickValue | null;
  /** Null: not given. Empty: "No parts used", an explicit answer. */
  parts: DraftPart[] | null;
  note: string;
}

export function draftOf(closeOut: CloseOut | null): CloseOutDraft {
  return {
    problem: closeOut?.problem ?? null,
    cause: closeOut?.cause ?? null,
    remedy: closeOut?.remedy ?? null,
    parts:
      closeOut?.parts_used?.map((p) => ({ ...p, typedBefore: false })) ?? null,
    note: closeOut?.note ?? "",
  };
}

const pickFilled = (pick: PickValue | null) =>
  pick !== null && (pick.key !== OTHER_KEY || pick.text.trim() !== "");

const otherBlank = (pick: PickValue | null) =>
  pick !== null && pick.key === OTHER_KEY && pick.text.trim() === "";

const samePick = (a: PickValue | null, b: PickValue | null) =>
  a === null || b === null
    ? a === b
    : a.key === b.key && (a.key !== OTHER_KEY || a.text.trim() === b.text);

const partsOf = (parts: DraftPart[] | null) =>
  parts?.map((p) => ({ name: p.name, quantity: p.quantity })) ?? null;

/**
 * The fields the person changed from the close-out as the phone shows it.
 * With `savable`, an Other still waiting for its words stays out, so the
 * rest can be kept while the sheet asks for them.
 */
export function draftChanges(
  draft: CloseOutDraft,
  shown: CloseOut | null,
  savable = false,
): CloseOutChanges {
  const out: CloseOutChanges = {};
  for (const field of pickLists) {
    const pick = draft[field];
    if (savable && otherBlank(pick)) continue;
    if (!samePick(pick, shown?.[field] ?? null)) out[field] = pick;
  }
  const parts = partsOf(draft.parts);
  if (JSON.stringify(parts) !== JSON.stringify(shown?.parts_used ?? null))
    out.parts_used = parts;
  const note = draft.note.trim() === "" ? null : draft.note.trim();
  if (note !== (shown?.note ?? null)) out.note = note;
  return out;
}

/** Which parts of the sheet a work type's rule shows (WO rules 10, 11). */
export interface CloseOutLayout {
  /** Problem, Cause and Remedy: shown when the rule requires any of them. */
  failure: boolean;
  parts: "required" | "optional" | null;
  checklist: boolean;
}

export function closeOutLayoutOf(rule: CloseOutRule): CloseOutLayout {
  const failure = pickLists.some((f) => rule.required.includes(f));
  return {
    failure,
    parts: rule.required.includes("parts")
      ? "required"
      : failure
        ? "optional"
        : null,
    checklist: rule.required.includes("checklist"),
  };
}

/** `N of M required` over Problem, Cause and Remedy. */
export function requiredCountOf(
  draft: CloseOutDraft,
  rule: CloseOutRule,
): { filled: number; of: number } {
  const required = pickLists.filter((f) => rule.required.includes(f));
  return {
    filled: required.filter((f) => pickFilled(draft[f])).length,
    of: required.length,
  };
}

export interface CloseOutGap {
  field: CloseOutField;
  /** `other_blank`: Other was picked and its words are still missing. */
  reason: "empty" | "other_blank";
}

/**
 * What stops Complete, in the order people see the fields (#145-14): each
 * required field empty (an explicit "No parts used" fills Parts used; time
 * comes from the timers), and any Other still waiting for its words.
 */
export function closeOutGapsOf(
  draft: CloseOutDraft,
  rule: CloseOutRule,
  workedMs: number,
): CloseOutGap[] {
  const gaps: CloseOutGap[] = [];
  for (const field of [
    "problem",
    "cause",
    "remedy",
    "time",
    "parts",
  ] as const) {
    if (field === "time") {
      if (rule.required.includes("time") && workedMs <= 0)
        gaps.push({ field, reason: "empty" });
    } else if (field === "parts") {
      if (rule.required.includes("parts") && draft.parts === null)
        gaps.push({ field, reason: "empty" });
    } else if (otherBlank(draft[field]))
      gaps.push({ field, reason: "other_blank" });
    else if (rule.required.includes(field) && draft[field] === null)
      gaps.push({ field, reason: "empty" });
  }
  return gaps;
}

/** The fields Hum's own check found missing, as gaps. */
export function gapsFromMissing(missing: readonly CloseOutField[]) {
  return missing
    .filter((f) => f !== "checklist")
    .map((field): CloseOutGap => ({ field, reason: "empty" }));
}

const joinWords = (list: readonly string[]) =>
  list.length <= 1
    ? (list[0] ?? "")
    : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`;

const typeLabel = (workType: string) =>
  isWorkType(workType) ? workTypeLabels[workType] : workType;

/** The red summary: `2 fields needed to complete`, why, and `Go to <first>`. */
export function gapSummaryOf(
  gaps: readonly CloseOutGap[],
  workType: string,
): { title: string; body: string; goTo: string; first: CloseOutField } | null {
  const first = gaps[0];
  if (!first) return null;
  return {
    title: words.gapsTitle(gaps.length),
    body: words.gapsBody(
      typeLabel(workType),
      joinWords(gaps.map((g) => words.gapWord[g.field])),
    ),
    goTo: words.goTo(words.fieldName[first.field]),
    first: first.field,
  };
}

export function gapText(gap: CloseOutGap): string {
  return gap.reason === "other_blank"
    ? words.otherBlank
    : words.fieldError[gap.field];
}

/** Words for a refusal `saveCloseOut` gives. */
export function problemText(
  field: CloseOutValueField,
  problem: CloseOutProblem,
): string {
  switch (problem) {
    case "blank":
      return field === "parts_used" ? words.partNameBlank : words.otherBlank;
    case "too_long":
      return field === "note"
        ? words.tooLong(MAX_CLOSE_OUT_NOTE_LENGTH)
        : field === "parts_used"
          ? words.tooLong(MAX_PART_NAME_LENGTH)
          : words.tooLong(MAX_OTHER_LENGTH);
    case "entry_unknown":
      return words.entryUnknown;
    case "part_name_blank":
      return words.partNameBlank;
    case "quantity":
      return words.quantity;
    case "too_many_parts":
      return words.tooManyParts(MAX_PARTS);
  }
}

/** A label segment; `strong` is the board's bold `Required`. */
export interface Segment {
  text: string;
  strong: boolean;
}

/**
 * A Problem, Cause or Remedy row: `Cause · Required`, `Cause · Other` once
 * Other has words, and `· kept as Other` while the phone has no site lists
 * (P7), with the chosen words or the prompt.
 */
export function pickRowOf(
  field: PickField,
  pick: PickValue | null,
  input: { required: boolean; typed: boolean },
): { label: Segment[]; value: string | null; placeholder: string } {
  const filled = pickFilled(pick);
  const label: Segment[] = [{ text: words.fieldName[field], strong: false }];
  if (!filled && input.required)
    label.push({ text: words.required, strong: true });
  if (input.typed) label.push({ text: words.keptAsOther, strong: false });
  else if (filled && pick?.key === OTHER_KEY)
    label.push({ text: words.other, strong: false });
  return {
    label,
    value: filled ? (pick?.text ?? null) : null,
    placeholder: input.typed
      ? words.typePlaceholder[field]
      : words.chooseFromList,
  };
}

/** What the stacked list sheet offers: the site's live entries, then Other. */
export function listOptionsOf(
  setting: CloseOutSetting,
  workType: string,
  field: PickField,
): PickOption[] {
  const type: WorkType = isWorkType(workType) ? workType : "corrective";
  return pickOptions(setting.lists[type][field]);
}

/** `Dallas Plant 02's list for Breakdown, Corrective and Safety work. …` */
export function listIntroOf(
  setting: CloseOutSetting,
  workType: string,
  field: PickField,
  siteName: string,
): string {
  const type: WorkType = isWorkType(workType) ? workType : "corrective";
  const same = JSON.stringify(setting.lists[type][field]);
  const sharing = workTypes.filter(
    (t) => JSON.stringify(setting.lists[t][field]) === same,
  );
  return words.listIntro(
    siteName,
    joinWords(sharing.map((t) => workTypeLabels[t])),
  );
}

/** Adds a typed part; the same name again adds one to its quantity. */
export function addPart(
  draft: CloseOutDraft,
  name: string,
  typedBefore: boolean,
): CloseOutDraft {
  const typed = name.trim();
  if (typed === "") return draft;
  const parts = draft.parts ?? [];
  const at = parts.findIndex((p) => p.name === typed);
  if (at >= 0) return stepPart(draft, at, 1);
  if (parts.length >= MAX_PARTS) return draft;
  return {
    ...draft,
    parts: [...parts, { name: typed, quantity: 1, typedBefore }],
  };
}

/** The 48pt stepper: down from 1 takes the part off; none left is not given. */
export function stepPart(
  draft: CloseOutDraft,
  index: number,
  delta: 1 | -1,
): CloseOutDraft {
  const parts = draft.parts ?? [];
  const part = parts[index];
  if (!part) return draft;
  const quantity = Math.min(MAX_PART_QUANTITY, part.quantity + delta);
  const next =
    quantity < 1
      ? parts.filter((_, i) => i !== index)
      : parts.map((p, i) => (i === index ? { ...p, quantity } : p));
  return { ...draft, parts: next.length === 0 ? null : next };
}

/** `No parts used` is an explicit answer; choosing it again takes it back. */
export function toggleNoParts(draft: CloseOutDraft): CloseOutDraft {
  return { ...draft, parts: draft.parts?.length === 0 ? null : [] };
}

/** `Parts used`'s trailing word: `Required`, `Optional` or `1 part`. */
export function partsTrailOf(
  draft: CloseOutDraft,
  layout: CloseOutLayout,
): string {
  const n = draft.parts?.length ?? 0;
  if (n > 0) return words.partCount(n);
  return layout.parts === "required" ? words.required : words.optional;
}

/**
 * The read-only Time rows: the person's own time worked, never typed here,
 * and the asset's downtime as mono `08:10 → 09:05` when this work recorded it.
 */
export function timeRowsOf(
  sheet: TimeSheet,
  viewerId: string,
  downtime: { stopped_at: string; restarted_at: string | null } | null,
  timeZone: string,
): { mine: string | null; downtime: string | null } {
  const mine = sheet.people.find((p) => p.person_id === viewerId);
  return {
    mine: mine && mine.total_ms > 0 ? formatPhoneDuration(mine.total_ms) : null,
    downtime: downtime
      ? `${siteClock(downtime.stopped_at, timeZone)} → ${
          downtime.restarted_at
            ? siteClock(downtime.restarted_at, timeZone)
            : words.stillStopped
        }`
      : null,
  };
}

/**
 * Who may do what with a close-out (product lead, #162): editing is for
 * whoever may Complete the work (WO rule 8); a Planner, Supervisor, Manager
 * or Admin who can't edit may confirm in the technician's place (Q8), never
 * edit. Nothing changes once Closed or Cancelled.
 */
export function closeOutAccessOf(
  order: WorkOrder,
  viewer: { id: string; roles: readonly Role[] },
  may: (action: Action) => boolean,
  crews: readonly Pick<SiteCrew, "id" | "member_ids">[],
): { edit: boolean; confirmFor: boolean } {
  if (isLocked(order.status)) return { edit: false, confirmFor: false };
  const edit =
    may("startAndCompleteWork") &&
    mayWorkOn(order, viewer.id, crews, viewer.roles);
  return {
    edit,
    confirmFor: !edit && may("confirmCloseOutForTechnician"),
  };
}

export interface WaitingFor {
  id: string;
  name: string;
  first: string;
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

/**
 * The technician a confirm waits for: whoever last typed the close-out,
 * else the work's lead, else its first other technician. Never the viewer.
 */
export function waitingForOf(
  order: Pick<WorkOrder, "lead_id" | "assignee_ids">,
  editorId: string | null,
  viewerId: string,
  people: readonly Pick<SitePerson, "id" | "name">[],
): WaitingFor | null {
  const id = [editorId, order.lead_id, ...order.assignee_ids].find(
    (p): p is string => typeof p === "string" && p !== viewerId,
  );
  if (!id) return null;
  const name = people.find((p) => p.id === id)?.name ?? words.theTechnician;
  return { id, name, first: firstName(name) };
}

export interface SummaryRow {
  label: string;
  value: string;
}

/** The read-only close-out: label beside value, parts as `name × quantity`. */
export function summaryRowsOf(closeOut: CloseOut): SummaryRow[] {
  const rows: SummaryRow[] = [];
  for (const field of pickLists) {
    const pick = closeOut[field];
    if (pick) rows.push({ label: words.fieldName[field], value: pick.text });
  }
  if (closeOut.parts_used)
    rows.push({
      label: words.parts,
      value:
        closeOut.parts_used.length === 0
          ? words.noPartsUsed
          : closeOut.parts_used
              .map((p) => words.partLine(p.name, p.quantity))
              .join("\n"),
    });
  if (closeOut.note) rows.push({ label: words.note, value: closeOut.note });
  return rows;
}

const hasValues = (c: CloseOut | null): c is CloseOut =>
  c !== null &&
  (pickLists.some((f) => c[f] !== null) ||
    c.parts_used !== null ||
    c.note !== null);

export type CloseOutPanel =
  | { kind: "none" }
  /** Complete or Closed: the read-only close-out (P8, P13). */
  | {
      kind: "summary";
      rows: SummaryRow[];
      /** `Saved on device · 09:12` while the Complete hasn't reached Hum. */
      saved: string | null;
      note: string | null;
      /** Confirmed after it was closed: kept, in the supervisor review queue (P13). */
      late: boolean;
    }
  /** Typed and saved on an open work order; its editor carries on. */
  | { kind: "draft"; rows: SummaryRow[] }
  /** Waiting for the technician's confirm, for everyone who can't edit (P12). */
  | {
      kind: "waiting";
      rows: SummaryRow[];
      who: WaitingFor | null;
      confirmFor: boolean;
    };

/** The close-out block on the work order page. */
export function closeOutPanelOf(input: {
  status: WorkOrderStatus;
  closeOut: CloseOut | null;
  rule: CloseOutRule;
  access: { edit: boolean; confirmFor: boolean };
  who: WaitingFor | null;
  sync: SyncState;
  /** When the move to Complete was made on this phone, if it was. */
  completedAt: string | null;
  late: boolean;
  timeZone: string;
}): CloseOutPanel {
  const { status, closeOut, rule, access } = input;
  const done = status === "complete" || status === "closed";
  if (status === "cancelled") return { kind: "none" };
  if (!hasValues(closeOut))
    return done && input.late
      ? { kind: "summary", rows: [], saved: null, note: null, late: true }
      : { kind: "none" };
  const rows = summaryRowsOf(closeOut);
  const waits =
    status !== "closed" &&
    closeOut.confirmed_at === null &&
    rule.required.some((f) => f !== "time" && f !== "checklist");
  if (waits && !access.edit)
    return {
      kind: "waiting",
      rows,
      who: input.who,
      confirmFor: access.confirmFor && input.who !== null,
    };
  if (!done) return access.edit ? { kind: "draft", rows } : { kind: "none" };
  const offline =
    status === "complete" &&
    (input.sync === "saved_on_device" || input.sync === "queued");
  return {
    kind: "summary",
    rows,
    saved:
      offline && input.completedAt
        ? words.savedOnDevice(siteClock(input.completedAt, input.timeZone))
        : null,
    note: offline ? words.madeOffline(rule.close_automatically) : null,
    late: status === "closed" && input.late,
  };
}

/** What the confirm-for panel refuses before queueing (Q8, #145-34). */
export function confirmForProblemOf(
  reason: ConfirmReason | null,
  note: string,
  first: string,
): string | null {
  if (reason === null) return words.chooseWhy(first);
  if (reason === "other" && note.trim() === "") return words.reasonHelp(first);
  if ([...note.trim()].length > MAX_CONFIRM_NOTE_LENGTH)
    return words.tooLong(MAX_CONFIRM_NOTE_LENGTH);
  return null;
}

/** `Recorded as "Confirmed by Sam Kim for Dana Reyes · Other: off sick today" …` */
export function recordedLineOf(
  me: string,
  name: string,
  reason: ConfirmReason | null,
  note: string,
): string {
  const why =
    reason === null
      ? null
      : reason === "other" && note.trim()
        ? `${confirmReasonLabels.other}: ${note.trim()}`
        : confirmReasonLabels[reason];
  return words.recordedAs(me, name, why);
}

// Slide to complete (WCAG 2.5.7; DESIGN.md #145 and the pinned action bar).

export const SLIDE_THRESHOLD = 0.82;

/** The track grows to 80pt at large text sizes (P11); the thumb keeps its 56pt width. */
export function slideSizeOf(large: boolean): {
  height: number;
  thumbWidth: number;
  thumbHeight: number;
  inset: number;
} {
  return large
    ? { height: 80, thumbWidth: 56, thumbHeight: 72, inset: 4 }
    : { height: 56, thumbWidth: 56, thumbHeight: 48, inset: 4 };
}

/** How far along the track the thumb is, from 0 to 1. */
export function slideProgressOf(
  dx: number,
  trackWidth: number,
  size: { thumbWidth: number; inset: number },
): number {
  const travel = trackWidth - size.thumbWidth - 2 * size.inset;
  if (travel <= 0) return 0;
  return Math.max(0, Math.min(1, dx / travel));
}

/** Released past 82% completes; anything less springs back. */
export const slideCompletes = (progress: number) => progress >= SLIDE_THRESHOLD;
