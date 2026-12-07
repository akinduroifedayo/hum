import {
  type ChecklistGap,
  type ChecklistState,
  type CloseOut,
  type CloseOutChanges,
  type CloseOutCommand,
  type CloseOutField,
  type CloseOutRule,
  type CloseOutValueField,
  type CloseOutValues,
  type ConfirmReason,
  checklistGate,
  closeOutChangesProblem,
  closeOutFieldLabels,
  closeOutFields,
  closeOutMissing,
  confirmProblem,
  confirmReasonLabels,
  isLocked,
  type LateCloseOut,
  OTHER_KEY,
  type PartUsed,
  type PickEntry,
  type PickList,
  type PickLists,
  type PickOption,
  type PickValue,
  type ProposalField,
  pickLists,
  pickOptions,
  type SiteCrew,
  type SitePerson,
  siteClock,
  timeSheet,
  type WorkOrder,
  type WorkOrderDetail,
  type WorkOrderTime,
  type WorkType,
  workTypeLabels,
} from "@hum/session";
import { type ChecklistBlock, checklistBlock } from "./checklist-model.ts";
import { closeOutCopy as words } from "./close-out-copy.ts";
import type { IconId } from "./shell-model.ts";
import { formatDuration } from "./work-order-hold-model.ts";
import type { WorkOrdersFailure } from "./work-orders-api.ts";

// Close-out by hand on the web (#162; WO rules 10, 11, 18 and 23): what the
// sheet shows and checks before Complete, who may type or confirm, and the
// rows read-only viewers and late entries see. Hum's own rules come from
// `@hum/session` (`closeOutMissing`, `closeOutChangesProblem`).

/** A typed part row; the quantity stays text until it is checked. */
export interface PartRow {
  id: string;
  name: string;
  quantity: string;
}

export interface CloseOutDraft {
  problem: PickValue | null;
  cause: PickValue | null;
  remedy: PickValue | null;
  /** "No parts used", an explicit answer (WO rule 11). */
  noParts: boolean;
  parts: PartRow[];
  note: string;
}

export function draftOfCloseOut(
  closeOut: CloseOutValues | null,
  newId: () => string,
): CloseOutDraft {
  const parts = closeOut?.parts_used ?? null;
  return {
    problem: closeOut?.problem ?? null,
    cause: closeOut?.cause ?? null,
    remedy: closeOut?.remedy ?? null,
    noParts: parts !== null && parts.length === 0,
    parts: (parts ?? []).map((p) => ({
      id: newId(),
      name: p.name,
      quantity: String(p.quantity),
    })),
    note: closeOut?.note ?? "",
  };
}

/** A select's options: the live entries, then Other, plus a retired pick kept on this close-out. */
export function pickChoices(
  list: readonly PickEntry[],
  current: PickValue | null,
): PickOption[] {
  const offered = pickOptions(list);
  if (!current || offered.some((o) => o.key === current.key)) return offered;
  return [
    { key: current.key, name: words.retiredOption(current.text), hint: null },
    ...offered,
  ];
}

/** Picking from a select: none, a list entry with its name, or Other with any words typed. */
export function choosePick(
  draft: CloseOutDraft,
  which: PickList,
  key: string,
  list: readonly PickEntry[],
): CloseOutDraft {
  const was = draft[which];
  if (key === "") return { ...draft, [which]: null };
  if (key === OTHER_KEY)
    return {
      ...draft,
      [which]: { key, text: was?.key === OTHER_KEY ? was.text : "" },
    };
  if (was?.key === key) return draft;
  const entry = list.find((e) => e.key === key);
  return entry ? { ...draft, [which]: { key, text: entry.name } } : draft;
}

export function typeOther(
  draft: CloseOutDraft,
  which: PickList,
  text: string,
): CloseOutDraft {
  return { ...draft, [which]: { key: OTHER_KEY, text } };
}

export function addPartRow(draft: CloseOutDraft, id: string): CloseOutDraft {
  return {
    ...draft,
    noParts: false,
    parts: [...draft.parts, { id, name: "", quantity: "1" }],
  };
}

export function changePartRow(
  draft: CloseOutDraft,
  id: string,
  change: Partial<Omit<PartRow, "id">>,
): CloseOutDraft {
  return {
    ...draft,
    parts: draft.parts.map((p) => (p.id === id ? { ...p, ...change } : p)),
  };
}

export function removePartRow(draft: CloseOutDraft, id: string): CloseOutDraft {
  return { ...draft, parts: draft.parts.filter((p) => p.id !== id) };
}

/** "No parts used" clears the typed rows; pressing it again takes the answer back. */
export function toggleNoParts(draft: CloseOutDraft): CloseOutDraft {
  return draft.noParts
    ? { ...draft, noParts: false }
    : { ...draft, noParts: true, parts: [] };
}

const quantityOf = (text: string): number =>
  text.trim() === "" ? Number.NaN : Number(text.trim());

/**
 * The values a draft stands for. Rows with no part name are left out, so an
 * empty row is no answer; a quantity that isn't a number stays NaN for the
 * check to name.
 */
export function valuesOfDraft(draft: CloseOutDraft): CloseOutValues {
  const named = draft.parts.filter((p) => p.name.trim() !== "");
  const parts_used: PartUsed[] | null = draft.noParts
    ? []
    : named.length > 0
      ? named.map((p) => ({ name: p.name, quantity: quantityOf(p.quantity) }))
      : null;
  return {
    problem: draft.problem,
    cause: draft.cause,
    remedy: draft.remedy,
    parts_used,
    note: draft.note.trim() === "" ? null : draft.note,
  };
}

const EMPTY: CloseOutValues = {
  problem: null,
  cause: null,
  remedy: null,
  parts_used: null,
  note: null,
};

const valueKeys = [
  "problem",
  "cause",
  "remedy",
  "parts_used",
  "note",
] as const satisfies readonly CloseOutValueField[];

/** Only the fields that differ from what Hum holds, for one PATCH. */
export function closeOutChanges(
  saved: CloseOutValues | null,
  values: CloseOutValues,
): CloseOutChanges {
  const was = saved ?? EMPTY;
  const out: CloseOutChanges = {};
  for (const key of valueKeys)
    if (
      JSON.stringify(was[key] ?? null) !== JSON.stringify(values[key] ?? null)
    )
      (out as Record<string, unknown>)[key] = values[key];
  return out;
}

export function isCloseOutDirty(
  saved: CloseOutValues | null,
  draft: CloseOutDraft,
): boolean {
  return Object.keys(closeOutChanges(saved, valuesOfDraft(draft))).length > 0;
}

// What the section shows.

const PICKED: readonly CloseOutField[] = ["problem", "cause", "remedy"];
const FAILURE: readonly CloseOutField[] = [...PICKED, "parts"];

export interface CloseOutLayout {
  typeLabel: string;
  /** Problem, cause, remedy and parts used: hidden on routine work (WO rule 10, #145-13). */
  failure: boolean;
  checklist: boolean;
  required: Record<CloseOutField, boolean>;
  /** `Corrective needs problem, cause, remedy, parts used and time worked`. */
  needs: string;
  /** `2 of 3 required`, or null when no pick is required. */
  pickCount: string | null;
  autoClose: boolean;
}

const hasAny = (values: CloseOutValues | null) =>
  values !== null &&
  (values.problem !== null ||
    values.cause !== null ||
    values.remedy !== null ||
    values.parts_used !== null);

export function closeOutLayout(
  workType: WorkType,
  rule: CloseOutRule,
  values: CloseOutValues | null,
): CloseOutLayout {
  const required = Object.fromEntries(
    closeOutFields.map((f) => [f, rule.required.includes(f)]),
  ) as Record<CloseOutField, boolean>;
  const picksRequired = PICKED.filter((f) => required[f]);
  const filled = picksRequired.filter(
    (f) => values?.[f as PickList] != null,
  ).length;
  const typeLabel = workTypeLabels[workType];
  return {
    typeLabel,
    failure: FAILURE.some((f) => required[f]) || hasAny(values),
    checklist: required.checklist,
    required,
    needs: words.needs(
      typeLabel,
      closeOutFields
        .filter((f) => required[f])
        .map((f) => closeOutFieldLabels[f].toLowerCase()),
    ),
    pickCount:
      picksRequired.length > 0
        ? words.pickCount(filled, picksRequired.length)
        : null,
    autoClose: rule.close_automatically,
  };
}

// Checking before Complete (#145-14, W3).

export type CloseOutErrorField = PickList | "parts" | "time" | "note";

export interface CloseOutCheck {
  errors: Partial<Record<CloseOutErrorField, string>>;
  /** Fields with an error, in the order people see them. */
  fields: CloseOutErrorField[];
  summary: {
    title: string;
    body: string;
    goTo: { field: CloseOutErrorField; label: string };
  } | null;
  /** What the checklist holds Complete for, or null. */
  checklist: CloseOutChecklistBlock | null;
}

/**
 * No checklist on work whose type requires one (WO rule 11, #400), or blank
 * required steps, which hold Complete for every work type (WO rule 22).
 */
export type CloseOutChecklistBlock =
  | {
      gap: "none";
      title: string;
      /** `Go to Checklist`, for someone who may add one; else null. */
      goTo: string | null;
    }
  | ({ gap: "blank_required" } & ChecklistBlock);

const ERROR_ORDER: readonly CloseOutErrorField[] = [
  "problem",
  "cause",
  "remedy",
  "parts",
  "time",
  "note",
];

const errorLabel: Record<CloseOutErrorField, string> = {
  problem: closeOutFieldLabels.problem,
  cause: closeOutFieldLabels.cause,
  remedy: closeOutFieldLabels.remedy,
  parts: closeOutFieldLabels.parts,
  time: closeOutFieldLabels.time,
  note: words.note,
};

function formatError(
  values: CloseOutValues,
  field: CloseOutValueField,
  lists: PickLists,
): string | null {
  const found = closeOutChangesProblem(
    { [field]: values[field] } as CloseOutChanges,
    lists,
  );
  if (!found) return null;
  switch (found.problem) {
    case "blank":
      return words.otherBlank;
    case "too_long":
      return field === "parts_used"
        ? words.partLong
        : field === "note"
          ? words.noteLong
          : words.otherLong;
    case "entry_unknown":
      return words.entryGone;
    case "part_name_blank":
      return words.partBlank;
    case "quantity":
      return words.quantity;
    case "too_many_parts":
      return words.tooManyParts;
    default:
      return words.otherBlank;
  }
}

/**
 * What stands between this draft and Complete: each required field filled
 * (`closeOutMissing`; an explicit "No parts used" counts, time is what
 * people logged), each value well formed for the site's lists, every
 * required checklist step with a result, and a checklist when the work type
 * requires one (`checklistGate`).
 */
export function checkCloseOut({
  draft,
  rule,
  lists,
  workedMs,
  workType,
  checklist = null,
  mayBuildChecklists = false,
  draftPending = false,
}: {
  draft: CloseOutDraft;
  rule: CloseOutRule;
  lists: PickLists;
  workedMs: number;
  workType: WorkType;
  /** The work order's checklist as read (no steps when it has none); null when it isn't read yet, which holds nothing here. */
  checklist?: ChecklistState | null;
  /** The viewer may add a checklist here (`buildChecklists`). */
  mayBuildChecklists?: boolean;
  /** An AI draft is on its way (#165): Complete waits for no typed field. */
  draftPending?: boolean;
}): CloseOutCheck {
  const values = valuesOfDraft(draft);
  const errors: Partial<Record<CloseOutErrorField, string>> = {};
  for (const which of pickLists) {
    const wrong = formatError(values, which, lists);
    if (wrong) errors[which] = wrong;
  }
  const wrongParts = formatError(values, "parts_used", lists);
  if (wrongParts) errors.parts = wrongParts;
  const wrongNote = formatError(values, "note", lists);
  if (wrongNote) errors.note = wrongNote;

  const {
    complete: { missing },
    checklistGap,
  } = closeOutMissing({
    closeOut: values,
    rule,
    workedMs,
    checklist: checklist ? checklistGate(checklist) : null,
    draftPending,
  });
  const nouns: string[] = [];
  for (const field of missing) {
    if (field === "checklist") continue;
    nouns.push(words.nouns[field]);
    if (field === "parts") errors.parts ??= words.missingParts;
    else if (field === "time") errors.time ??= words.missingTime;
    else errors[field] ??= words.missingPick(words.nouns[field]);
  }
  const fields = ERROR_ORDER.filter((f) => errors[f] !== undefined);
  const first = fields[0];
  return {
    errors,
    fields,
    summary: first
      ? {
          title: words.needed(fields.length),
          body: words.neededBody(workTypeLabels[workType], nouns),
          goTo: { field: first, label: words.goTo(errorLabel[first]) },
        }
      : null,
    checklist: checklistBlockFor(
      checklistGap,
      checklist,
      workType,
      mayBuildChecklists,
    ),
  };
}

function checklistBlockFor(
  gap: ChecklistGap | null,
  checklist: ChecklistState | null,
  workType: WorkType,
  mayAuthor: boolean,
): CloseOutChecklistBlock | null {
  if (gap === "none")
    return {
      gap,
      title: words.needsChecklist(workTypeLabels[workType], mayAuthor),
      goTo: mayAuthor ? words.goToChecklist : null,
    };
  const block = gap === "blank_required" ? checklistBlock(checklist) : null;
  return block ? { gap: "blank_required", ...block } : null;
}

/** Whether Hum waits for a confirm before Complete (WO rule 11): a typed field is required and nobody confirmed. */
export function needsConfirm(
  closeOut: CloseOut | null,
  rule: CloseOutRule,
  workedMs: number,
): boolean {
  return closeOutMissing({ closeOut, rule, workedMs }).unconfirmed;
}

/** The values Hum holds, for a confirm's `seen`. */
export function seenOf(closeOut: CloseOut | null): CloseOutValues {
  if (!closeOut) return { ...EMPTY };
  return {
    problem: closeOut.problem,
    cause: closeOut.cause,
    remedy: closeOut.remedy,
    parts_used: closeOut.parts_used,
    note: closeOut.note,
  };
}

// Time, read-only from the timers ("From your timer").

export interface CloseOutTimeRow {
  icon: IconId;
  label: string;
  detail: string;
  value: string;
}

export function closeOutTimeRows({
  detail,
  viewerId,
  downtime,
  timeZone,
  nowIso,
}: {
  detail: WorkOrderDetail;
  viewerId: string;
  downtime: {
    asset: string;
    stopped_at: string;
    restarted_at: string | null;
  } | null;
  timeZone: string;
  nowIso: string;
}): CloseOutTimeRow[] {
  const sheet = timeSheet(detail.time, detail.holds, nowIso);
  const mine = sheet.people.find((p) => p.person_id === viewerId);
  const rows: CloseOutTimeRow[] = [];
  if (mine)
    rows.push({
      icon: "timer",
      label: words.myTime,
      detail: words.fromYourTimer,
      value: formatDuration(mine.total_ms),
    });
  if (!mine || sheet.people.length > 1)
    rows.push({
      icon: "timer",
      label: words.teamTime,
      detail: mine ? words.everyone : words.eachTimer,
      value: formatDuration(sheet.worked_ms),
    });
  if (downtime)
    rows.push({
      icon: "pause",
      label: words.downtimeOn(downtime.asset),
      detail:
        downtime.restarted_at === null
          ? words.stillStopped
          : words.stoppedAndRestarted,
      value: `${siteClock(downtime.stopped_at, timeZone)} → ${
        downtime.restarted_at === null
          ? words.stillStoppedValue
          : siteClock(downtime.restarted_at, timeZone)
      }`,
    });
  return rows;
}

export function workedMsOf(detail: WorkOrderDetail, nowIso: string): number {
  return timeSheet(detail.time, detail.holds, nowIso).worked_ms;
}

// Who types, who confirms in someone's place (WO rule 8, Q8).

export type CloseOutRole = "edit" | "confirm_for" | "read";

/**
 * Typing is for whoever may Complete this work order (WO rule 8, via the
 * order's own role rows); a Planner, Supervisor, Manager or Admin who can't
 * type confirms in the technician's place, never edits.
 */
export function closeOutRole(
  order: Pick<WorkOrder, "status">,
  mayOnOrder: (action: "startAndCompleteWork") => boolean,
  may: (action: "confirmCloseOutForTechnician") => boolean,
): CloseOutRole {
  if (isLocked(order.status)) return "read";
  if (mayOnOrder("startAndCompleteWork")) return "edit";
  return may("confirmCloseOutForTechnician") ? "confirm_for" : "read";
}

/**
 * The people Hum lets someone confirm for: the lead, the others on it, its
 * crew, and anyone who logged time on it, lead first; never the viewer.
 */
export function confirmForPeople(
  order: Pick<WorkOrder, "lead_id" | "assignee_ids" | "crew_id">,
  time: readonly Pick<WorkOrderTime, "person_id">[],
  crews: readonly Pick<SiteCrew, "id" | "member_ids">[],
  people: readonly Pick<SitePerson, "id" | "name">[],
  viewerId: string,
): { id: string; name: string }[] {
  const crew = crews.find((c) => c.id === order.crew_id);
  const ids = [
    ...(order.lead_id ? [order.lead_id] : []),
    ...order.assignee_ids,
    ...time.map((t) => t.person_id),
    ...(crew?.member_ids ?? []),
  ];
  const seen = new Set<string>();
  const out: { id: string; name: string }[] = [];
  for (const id of ids) {
    if (id === viewerId || seen.has(id)) continue;
    seen.add(id);
    const name = people.find((p) => p.id === id)?.name;
    if (name) out.push({ id, name });
  }
  return out;
}

export function waitingForConfirmation(
  role: CloseOutRole,
  technicianName?: string,
): string {
  if (role === "edit") return words.waitingForYou;
  return technicianName
    ? words.waitingFor(technicianName)
    : words.waitingForSomeone;
}

/** `Marco` from `Marco Vélez`, for the short lines. */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name;
}

/** The #145-34 panel: Other needs words; a bad reason names the fix. */
export function confirmForError(
  reason: ConfirmReason,
  note: string,
  first: string,
): string | null {
  const problem = confirmProblem({
    kind: "confirm_for",
    seen: { ...EMPTY },
    for: "",
    reason,
    note,
  });
  if (problem === "blank") return words.reasonBlank(first);
  return problem === "too_long" ? words.reasonLong : null;
}

/** `Confirmed by Sam Kim for Dana Reyes · Other: off sick today`. */
export function recordedLine(
  by: string,
  forName: string,
  reason: ConfirmReason,
  note: string,
): string {
  return words.confirmedForLine(
    by,
    forName,
    confirmReasonLabels[reason],
    note.trim() || null,
  );
}

export function confirmForCommand(
  seen: CloseOutValues,
  forId: string,
  reason: ConfirmReason,
  note: string,
): Extract<CloseOutCommand, { kind: "confirm_for" }> {
  return {
    kind: "confirm_for",
    seen,
    for: forId,
    reason,
    note: note.trim() === "" ? null : note.trim(),
  };
}

// Read-only rows.

export interface CloseOutSummaryRow {
  label: string;
  value: string;
  /** `Drafted by Hum · confirmed by Dana Reyes` (#165, AI rule 6), or null. */
  provenance: string | null;
}

export function closeOutSummary(
  closeOut: CloseOutValues | null,
  layout: CloseOutLayout,
  provenance: Partial<Record<PickList | "parts", string>> = {},
  pendingFields: readonly ProposalField[] = [],
): CloseOutSummaryRow[] {
  const rows: CloseOutSummaryRow[] = [];
  if (layout.failure) {
    for (const which of pickLists) {
      if (pendingFields.includes(which)) continue;
      rows.push({
        label: closeOutFieldLabels[which],
        value: closeOut?.[which]?.text ?? words.notGiven,
        provenance: provenance[which] ?? null,
      });
    }
    if (!pendingFields.includes("parts_used")) {
      const parts = closeOut?.parts_used ?? null;
      rows.push({
        label: closeOutFieldLabels.parts,
        provenance: provenance.parts ?? null,
        value:
          parts === null
            ? words.notGiven
            : parts.length === 0
              ? words.noPartsUsed
              : parts.map((p) => words.partLine(p.name, p.quantity)).join(", "),
      });
    }
  }
  if (closeOut?.note)
    rows.push({ label: words.note, value: closeOut.note, provenance: null });
  return rows;
}

/** Who confirmed, or null while nobody has. */
export function confirmedLine(
  closeOut: CloseOut | null,
  timeZone: string,
): string | null {
  if (!closeOut?.confirmed_at) return null;
  const by = closeOut.confirmed_by_name ?? words.someone;
  if (closeOut.confirmed_for_name && closeOut.confirm_reason)
    return recordedLine(
      by,
      closeOut.confirmed_for_name,
      closeOut.confirm_reason,
      closeOut.confirm_note ?? "",
    );
  return words.confirmedBy(by, siteClock(closeOut.confirmed_at, timeZone));
}

/** P13: `Confirmed after it was closed · kept as recorded · sent to the supervisor review queue`. */
export function lateCloseOutLines(late: readonly LateCloseOut[]): string[] {
  return late.map((entry) =>
    [
      `${words.late[entry.kind]} ${words.lateWhen(entry.late_reason)}`,
      words.lateKept,
      entry.status === "open" || entry.resolution === null
        ? words.lateOpen
        : words.lateDecided[entry.resolution],
    ].join(" · "),
  );
}

/** Who reviews and closes it after, or the auto-close note (WO rule 10). */
export function afterCompleteLine(
  layout: Pick<CloseOutLayout, "autoClose" | "typeLabel">,
  people: readonly Pick<SitePerson, "id" | "name" | "roles" | "active">[],
  viewerId: string,
): string {
  if (layout.autoClose) return words.autoClose(layout.typeLabel);
  const supervisor =
    people.find(
      (p) => p.active && p.id !== viewerId && p.roles.includes("Supervisor"),
    ) ?? null;
  return supervisor ? words.reviewer(supervisor.name) : words.aSupervisor;
}

const CLOSE_OUT_REFUSALS = Object.keys(words.refused) as Array<
  keyof typeof words.refused
>;

/** A refusal's words, or null when it isn't a close-out one. */
export function closeOutRefusal(failure: WorkOrdersFailure): string | null {
  const found = CLOSE_OUT_REFUSALS.find((r) => r === failure.error);
  return found ? words.refused[found] : null;
}
