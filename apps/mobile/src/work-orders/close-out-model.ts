import { t } from "@hum/i18n/mobile";
import {
  type CloseOut,
  type CloseOutAiField,
  type CloseOutChanges,
  type CloseOutField,
  type CloseOutProblem,
  type CloseOutRule,
  type CloseOutSetting,
  type CloseOutValueField,
  type CloseOutView,
  type ComponentChoice,
  type ComponentsKnown,
  type ConfirmReason,
  closeOutOf,
  closeOutValueFields,
  componentChoices,
  componentId,
  confirmReasonLabels,
  type FailedComponent,
  failedComponentLabel,
  isWorkType,
  MAX_CLOSE_OUT_NOTE_LENGTH,
  MAX_CONFIRM_NOTE_LENGTH,
  MAX_OTHER_LENGTH,
  MAX_PART_NAME_LENGTH,
  MAX_PART_QUANTITY,
  MAX_PARTS,
  OTHER_KEY,
  type PickList,
  type PickOption,
  type PickValue,
  pickLists,
  pickOptions,
  siteClock,
  type TimeSheet,
  type WorkOrderStatus,
  type WorkType,
  workTypeLabels,
  workTypes,
} from "@hum/session";
import type { Change } from "@hum/sync";
import type { SyncState } from "@hum/sync/device";
import { provenanceOf } from "./close-out-draft-model.ts";
import { closeOutCopy as words } from "./copy.ts";
import { formatPhoneDuration } from "./hold-model.ts";

// Pure phone view-models for close-out by hand (#162; WO rules 10, 11, 18
// and 23; DESIGN.md "Close-out by hand (#162)").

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
  /** The part of the machine that failed (#1725); never required. */
  component: FailedComponent | null;
}

export function draftOf(closeOut: CloseOut | null): CloseOutDraft {
  return {
    problem: closeOut?.problem ?? null,
    cause: closeOut?.cause ?? null,
    remedy: closeOut?.remedy ?? null,
    parts:
      closeOut?.parts_used?.map((p) => ({ ...p, typedBefore: false })) ?? null,
    note: closeOut?.note ?? "",
    component: closeOut?.component ?? null,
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

const sameComponent = (a: FailedComponent | null, b: FailedComponent | null) =>
  (a && componentId(a)) === (b && componentId(b));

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
  if (!sameComponent(draft.component, shown?.component ?? null))
    out.component = draft.component;
  return out;
}

/** Merge a new sync snapshot with the fields the technician has edited here. */
export function draftOnLatest(
  draft: CloseOutDraft,
  base: CloseOut | null,
  latest: CloseOut | null,
): CloseOutDraft {
  const changes = draftChanges(draft, base);
  const current = draftOf(latest);
  for (const field of pickLists) {
    if (field in changes) current[field] = draft[field];
  }
  if ("parts_used" in changes) current.parts = draft.parts;
  if (draft.note !== (base?.note ?? "")) current.note = draft.note;
  if ("component" in changes) current.component = draft.component;
  return current;
}

/** Which parts of the sheet show, from the shared close-out view (WO rules 10, 11). */
export interface CloseOutLayout {
  /** Problem, Cause and Remedy: failure work, or a value already there. */
  failure: boolean;
  parts: "required" | "optional" | null;
  checklist: boolean;
  /** The optional note: routine work, or a note already there. */
  note: boolean;
}

export function closeOutLayoutOf(
  view: Pick<CloseOutView, "rows">,
): CloseOutLayout {
  const row = (field: CloseOutView["rows"][number]["field"]) =>
    view.rows.find((r) => r.field === field);
  const parts = row("parts");
  return {
    failure: row("problem") !== undefined,
    parts: parts ? (parts.required ? "required" : "optional") : null,
    checklist: row("checklist") !== undefined,
    note: row("note") !== undefined,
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
  catalogueParts = false,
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
      if (
        rule.required.includes("parts") &&
        draft.parts === null &&
        !catalogueParts
      )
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
    : t("mobile.work-orders.close-out-model.joinWords", {
        join: list.slice(0, -1).join(", "),
        at: String(list.at(-1)),
      });

const typeLabel = (workType: string) =>
  isWorkType(workType) ? workTypeLabels[workType] : workType;

export function routineCloseOutNoteOf({
  workType,
  rule,
  state,
}: {
  workType: string;
  rule: Pick<CloseOutRule, "required">;
  state: Pick<CloseOutView["state"], "checklist" | "checklistGap">;
}): string {
  if (state.checklist?.attached === false && state.checklistGap === null)
    return rule.required.includes("time") ? words.routineTimeOnly : "";
  return words.routineNote(typeLabel(workType));
}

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

export const isValueField = (field: unknown): field is CloseOutValueField =>
  (closeOutValueFields as readonly unknown[]).includes(field);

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

/** The failed component's row: `Failed component · Optional` until one is picked. */
export function componentRowOf(
  component: FailedComponent | null,
): ReturnType<typeof pickRowOf> {
  return {
    label: [
      { text: failedComponentLabel(), strong: false },
      ...(component ? [] : [{ text: words.optional, strong: false }]),
    ],
    value: component?.text ?? null,
    placeholder: words.chooseComponent,
  };
}

/**
 * What the failed component's list offers (#1725), each asset with its code
 * under it, or null when the row stays off the sheet: nothing to pick and
 * nothing recorded.
 */
export function componentOptionsOf(
  known: ComponentsKnown,
  recorded: FailedComponent | null,
): (PickOption & Pick<ComponentChoice, "value">)[] | null {
  const choices = componentChoices(known);
  if (choices.length === 0 && !recorded) return null;
  return choices.map((c) => ({
    key: c.id,
    name: c.name,
    hint: c.code,
    value: c.value,
  }));
}

/** What the stacked list sheet offers: the site's live entries, then Hum's own. */
export function listOptionsOf(
  setting: CloseOutSetting,
  workType: string,
  field: PickField,
): PickOption[] {
  const type: WorkType = isWorkType(workType) ? workType : "corrective";
  return pickOptions(setting.lists[type][field], field);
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

export interface WaitingFor {
  id: string;
  name: string;
  first: string;
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

/**
 * Who may do what, read from the shared view (product lead, #162): editing
 * is for whoever may Complete the work (WO rule 8); a Planner, Supervisor,
 * Manager or Admin who can't edit may confirm in the technician's place
 * (Q8), never edit. Nothing changes once Closed or Cancelled.
 */
export function closeOutRoleOf(view: Pick<CloseOutView, "mode">): {
  edit: boolean;
  confirmFor: WaitingFor | null;
} {
  const { mode } = view;
  return {
    edit: mode.kind === "edit",
    confirmFor:
      mode.kind === "waiting_for"
        ? { ...mode.technician, first: firstName(mode.technician.name) }
        : null,
  };
}

export interface SummaryRow {
  label: string;
  value: string;
  provenance?: string;
}

/** The read-only close-out: label beside value, parts as `name × quantity`. */
export function summaryRowsOf(
  closeOut: CloseOut,
  ledger: readonly CloseOutAiField[] = [],
): SummaryRow[] {
  const provenance = provenanceOf(closeOut, ledger);
  const rows: SummaryRow[] = [];
  for (const field of pickLists) {
    const pick = closeOut[field];
    if (pick)
      rows.push({
        label: words.fieldName[field],
        value: pick.text,
        ...(provenance[field] ? { provenance: provenance[field] } : {}),
      });
  }
  if (closeOut.component)
    rows.push({
      label: failedComponentLabel(),
      value: closeOut.component.text,
    });
  if (closeOut.parts_used)
    rows.push({
      label: words.parts,
      ...(provenance.parts_used ? { provenance: provenance.parts_used } : {}),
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

/**
 * Whether a work order lists its catalogue parts. Hum keeps part movements
 * to a site's own people, so a guest types parts by hand and is shown no
 * list that can only fail to load (#1725).
 */
export function listsPartMovements(input: {
  accessSiteId: string | undefined;
  siteId: string;
  guest: boolean;
  mayRead: boolean;
}): boolean {
  return input.accessSiteId === input.siteId && !input.guest && input.mayRead;
}

/** The component typed in a refused close-out change, or null. */
export function componentEntered(
  change: Pick<Change, "record_id" | "site_id" | "fields">,
): FailedComponent | null {
  return enteredCloseOut(change, change.fields)?.component ?? null;
}

const enteredCloseOut = (
  change: Pick<Change, "record_id" | "site_id">,
  values: unknown,
) =>
  closeOutOf({
    ...(typeof values === "object" ? values : null),
    id: change.record_id,
    site_id: change.site_id,
  });

/** What was typed or confirmed in a refused close-out change, in the words the close-out shows. */
export function closeOutEntered(
  change: Pick<Change, "record_id" | "site_id" | "op" | "fields">,
): SummaryRow[] {
  const typed = enteredCloseOut(
    change,
    change.op === "command" ? change.fields.seen : change.fields,
  );
  return typed ? summaryRowsOf(typed) : [];
}

const hasValues = (c: CloseOut | null): c is CloseOut =>
  c !== null &&
  (pickLists.some((f) => c[f] !== null) ||
    c.parts_used !== null ||
    c.note !== null ||
    Boolean(c.component));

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
      /** Set when the viewer may confirm in their place (Q8). */
      confirmFor: WaitingFor | null;
    };

/** The close-out block on the work order page. */
export function closeOutPanelOf(input: {
  status: WorkOrderStatus;
  closeOut: CloseOut | null;
  rule: CloseOutRule;
  role: { edit: boolean; confirmFor: WaitingFor | null };
  sync: SyncState;
  /** When the move to Complete was made on this phone, if it was. */
  completedAt: string | null;
  late: boolean;
  timeZone: string;
  ledger?: readonly CloseOutAiField[];
}): CloseOutPanel {
  const { status, closeOut, rule, role } = input;
  const done = status === "complete" || status === "closed";
  if (status === "cancelled") return { kind: "none" };
  if (!hasValues(closeOut))
    return done && input.late
      ? { kind: "summary", rows: [], saved: null, note: null, late: true }
      : { kind: "none" };
  const rows = summaryRowsOf(closeOut, input.ledger);
  const waits =
    status !== "closed" &&
    closeOut.confirmed_at === null &&
    rule.required.some((f) => f !== "time" && f !== "checklist");
  if (waits && !role.edit)
    return { kind: "waiting", rows, confirmFor: role.confirmFor };
  if (!done) return role.edit ? { kind: "draft", rows } : { kind: "none" };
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
  "worklet";
  const travel = trackWidth - size.thumbWidth - 2 * size.inset;
  if (travel <= 0) return 0;
  return Math.max(0, Math.min(1, dx / travel));
}

/** Released past 82% completes; anything less springs back. */
export const slideCompletes = (progress: number) => {
  "worklet";
  return progress >= SLIDE_THRESHOLD;
};

/**
 * The slide's state (#824 G3). Busy (the app is saving) ignores drags as
 * shipped. Locked, with the thumb dimmed to `45%` opacity (it stays at the
 * track start), while a required field or step
 * is missing or the keyboard is up; `Complete with a button` still says
 * what's missing.
 */
export type SlideState = "busy" | "locked" | "ready";

export function slideStateOf({
  busy,
  missing,
  keyboardUp,
}: {
  busy: boolean;
  missing: boolean;
  keyboardUp: boolean;
}): SlideState {
  return busy ? "busy" : missing || keyboardUp ? "locked" : "ready";
}

/**
 * Why the slide is locked for something missing (#824 G3): the words of the
 * summary the sheet already brings up, which are also the slide's
 * screen-reader hint. A checklist line comes first, as `attempt` checks it
 * first; else the fields summary, `2 fields needed to complete. Go to …`.
 * Null when nothing is missing: a keyboard-only lock gives no reason.
 */
export function slideReasonOf({
  checklist,
  gaps,
  workType,
}: {
  /** The checklist summary's words, when it stops the slide. */
  checklist: readonly string[] | null;
  gaps: readonly CloseOutGap[];
  workType: string;
}): string | null {
  if (checklist) return checklist.join(". ");
  const summary = gapSummaryOf(gaps, workType);
  return summary ? `${summary.title}. ${summary.goTo}` : null;
}

/**
 * Whether a touch at `touchX` (from the track's left edge) is on the thumb,
 * which sits `thumbX` along its travel.
 */
export function slideOnThumb(
  touchX: number,
  thumbX: number,
  size: { thumbWidth: number; inset: number },
): boolean {
  "worklet";
  const left = size.inset + thumbX;
  return touchX >= left && touchX <= left + size.thumbWidth;
}

/**
 * What a released drag does. The drag starts on the thumb (#824, a change
 * from #145's track-wide drag), so a drag that began elsewhere on the track
 * never commits, however far it went.
 */
export function slideReleaseOf({
  onThumb,
  dx,
  trackWidth,
  size,
}: {
  onThumb: boolean;
  dx: number;
  trackWidth: number;
  size: { thumbWidth: number; inset: number };
}): "commit" | "back" {
  "worklet";
  return onThumb && slideCompletes(slideProgressOf(dx, trackWidth, size))
    ? "commit"
    : "back";
}
