import { t } from "@hum/i18n/web";
import {
  type ChecklistGap,
  type ChecklistState,
  type CloseOut,
  type CloseOutChanges,
  type CloseOutCommand,
  type CloseOutRole,
  type CloseOutRowField,
  type CloseOutRowsView,
  type CloseOutRule,
  type CloseOutValueField,
  type CloseOutValues,
  type ComponentChoice,
  type ComponentsKnown,
  type ConfirmReason,
  checklistGate,
  closeOutChangesProblem,
  closeOutFieldLabels,
  closeOutFields,
  closeOutMissing,
  componentChoices,
  componentId,
  confirmProblem,
  confirmReasonLabels,
  type FailedComponent,
  failedComponentLabel,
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
  type RouteProgress,
  routeDoneOf,
  type SitePerson,
  seenMatches,
  siteClock,
  timeSheet,
  type WorkOrderDetail,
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
// `@hum/session` (`closeOutRowsView`, `closeOutRole`, `confirmForCandidates`,
// `closeOutMissing`, `closeOutChangesProblem`); this module words them.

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
  /** The part of the machine that failed (#1725); never required. */
  component: FailedComponent | null;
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
    component: closeOut?.component ?? null,
  };
}

/** A select's options: what the list offers, plus a retired pick kept on this close-out. */
export function pickChoices(
  list: readonly PickEntry[],
  which: PickList,
  current: PickValue | null,
): PickOption[] {
  const offered = pickOptions(list, which);
  if (!current || offered.some((o) => o.key === current.key)) return offered;
  return [
    { key: current.key, name: words.retiredOption(current.text), hint: null },
    ...offered,
  ];
}

/** Picking from a select: none, a choice with its name, or Other with any words typed. */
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
  const picked = pickOptions(list, which).find((o) => o.key === key);
  return picked ? { ...draft, [which]: { key, text: picked.name } } : draft;
}

export interface ComponentField {
  /** The machine's own components, then the site's list; an empty group is left out. */
  groups: { label: string; choices: ComponentChoice[] }[];
  /** The recorded one, once it can no longer be picked. */
  kept: ComponentChoice | null;
}

/**
 * The failed component's select (#1725), or null where there is nothing to
 * pick and nothing recorded: work that doesn't ask, or a machine with no
 * components at a site with no list.
 */
export function componentField(
  known: ComponentsKnown | null,
  current: FailedComponent | null,
): ComponentField | null {
  const choices = known ? componentChoices(known) : [];
  if (choices.length === 0 && !current) return null;
  return {
    groups: [
      {
        label: words.componentsInside,
        choices: choices.filter((c) => c.value.kind === "asset"),
      },
      {
        label: words.componentsListed,
        choices: choices.filter((c) => c.value.kind === "entry"),
      },
    ].filter((g) => g.choices.length > 0),
    kept:
      current && !choices.some((c) => c.id === componentId(current))
        ? {
            id: componentId(current),
            value: current,
            name: words.retiredOption(current.text),
            code: null,
          }
        : null,
  };
}

export const componentText = (c: Pick<ComponentChoice, "name" | "code">) =>
  c.code ? words.componentCode(c.name, c.code) : c.name;

/** Picking a component: none, the recorded one as it was, or one now offered. */
export function chooseComponent(
  draft: CloseOutDraft,
  id: string,
  field: ComponentField,
): CloseOutDraft {
  if (id === "") return { ...draft, component: null };
  if (draft.component && componentId(draft.component) === id) return draft;
  const picked = [
    ...(field.kept ? [field.kept] : []),
    ...field.groups.flatMap((g) => g.choices),
  ].find((c) => c.id === id);
  return picked ? { ...draft, component: picked.value } : draft;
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

const namedParts = (rows: readonly PartRow[]) =>
  rows.filter((row) => row.name.trim() !== "");
const partValue = (row: PartRow): PartUsed => ({
  name: row.name,
  quantity: quantityOf(row.quantity),
});

/**
 * The values a draft stands for. Rows with no part name are left out, so an
 * empty row is no answer; a quantity that isn't a number stays NaN for the
 * check to name.
 */
export function valuesOfDraft(draft: CloseOutDraft): CloseOutValues {
  const named = namedParts(draft.parts);
  const parts_used: PartUsed[] | null = draft.noParts
    ? []
    : named.length > 0
      ? named.map(partValue)
      : null;
  return {
    problem: draft.problem,
    cause: draft.cause,
    remedy: draft.remedy,
    parts_used,
    note: draft.note.trim() === "" ? null : draft.note,
    ...(draft.component ? { component: draft.component } : {}),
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
  "component",
] as const satisfies readonly CloseOutValueField[];

const sameValue = (a: unknown, b: unknown): boolean =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Only the fields that differ from what Hum holds, for one PATCH. */
export function closeOutChanges(
  saved: CloseOutValues | null,
  values: CloseOutValues,
): CloseOutChanges {
  const was = saved ?? EMPTY;
  const out: CloseOutChanges = {};
  for (const key of valueKeys)
    if (!sameValue(was[key], values[key]))
      (out as Record<string, unknown>)[key] = values[key] ?? null;
  return out;
}

/** Whether a quantity is typed for a part with no name yet: not an answer. */
export const quantityWaits = (draft: CloseOutDraft): boolean =>
  draft.parts.some((p) => p.name.trim() === "" && p.quantity !== "1");

interface Submission {
  seen: CloseOutValues;
  expected: CloseOutValues;
  rows: readonly PartRow[];
}

/** What is typed, with the saved close-out it was typed over. */
export interface CloseOutForm {
  confirmation?:
    | import("./guest/close-out-choices.ts").Confirmation
    | undefined;
  followUpEdit?: { title: string } | null;
  review?: import("./guest/close-out-choices.ts").Review | undefined;
  held: CloseOut | null;
  /** The server values actually shown before typing, by field. */
  reviewed?: CloseOutValues;
  /** Distinct possible commits since one review, newest first. */
  uncertain?: readonly Submission[] | undefined;
  sending?: Submission | undefined;
  draft: CloseOutDraft;
  /** Fields edited locally, including edits since a failed submission. */
  edited?: ReadonlySet<CloseOutValueField>;
  beforeParts?: readonly PartRow[];
  recovered?: {
    /** Only a read started after this failure can end pending recovery. */
    compareUntil?: CloseOutValues | undefined;
    parts?: PartRecovery;
    unresolved: readonly CloseOutValueField[];
    failure: WorkOrdersFailure;
  };
}

export function closeOutSubmission(
  draft: CloseOutDraft,
  seen: CloseOutValues,
  expected: CloseOutValues,
): Submission {
  return { seen, expected, rows: namedParts(draft.parts) };
}

/** A read can settle a submission before its network error arrives. Never
 * reinstall an already consumed snapshot, or forget a prior possible commit
 * just because its revision got no answer. */
export function finishSubmission(
  form: CloseOutForm,
  request: Submission,
  unanswered: boolean,
): CloseOutForm {
  const sending = form.sending;
  if (!sending || sending.expected !== request.expected) return form;
  if (!unanswered) return { ...form, sending: undefined };
  return {
    ...form,
    sending: undefined,
    uncertain: [
      sending,
      ...(form.uncertain ?? []).filter(
        (entry) =>
          seenMatches(entry.seen, sending.seen) &&
          !seenMatches(entry.expected, sending.expected),
      ),
    ],
  };
}

/** Replacing a removed line with an equal new line still expresses a
 * choice about this list. Editing a quantity and undoing it keeps its ID. */
export function reenteredParts(form: CloseOutForm) {
  const before = form.beforeParts;
  if (!before || form.review || !form.edited?.has("parts_used")) return false;
  const rows = namedParts(form.draft.parts);
  return (
    before.some((old) => !rows.some((row) => row.id === old.id)) &&
    rows.some((row) => !before.some((old) => old.id === row.id)) &&
    !("parts_used" in closeOutChanges(form.held, valuesOfDraft(form.draft)))
  );
}

/** One entry per serialized row. A new row has no position in the held list. */
export type PartOrigins = readonly (number | null)[];

export function partOrigins({ beforeParts, draft }: CloseOutForm): PartOrigins {
  const baseline = new Map(
    namedParts(beforeParts ?? draft.parts).map((p, i) => [p.id, i]),
  );
  return namedParts(draft.parts).map((p) => baseline.get(p.id) ?? null);
}

export interface CloseOutRecovery {
  original?: CloseOutForm | undefined;
  rebased: ReadonlySet<CloseOutValueField>;
  expected: CloseOutValues;
  seen: CloseOutValues;
  origins: PartOrigins;
  changes: CloseOutChanges;
  failure: WorkOrdersFailure;
}

/** Raw edits count even if they serialize to the same answer. */
export function editCloseOutForm(
  form: CloseOutForm,
  draft: CloseOutDraft,
): CloseOutForm {
  const edited = new Set(form.edited);
  const before = form.draft;
  // A read settles the last press, not subsequent edits. Track each
  // control even when the guest types back to its previous value.
  const review = form.review;
  const pending = review?.check && review.unanswered;
  const newer = pending ? new Set(pending.edited) : undefined;
  for (const key of valueKeys) {
    if (
      key === "parts_used"
        ? before.parts !== draft.parts || before.noParts !== draft.noParts
        : before[key] !== draft[key]
    ) {
      edited.add(key);
      newer?.add(key);
    }
  }
  return {
    ...form,
    review:
      review && pending && newer
        ? { ...review, unanswered: { ...pending, edited: newer } }
        : review,
    draft,
    edited,
    beforeParts:
      form.beforeParts ?? (edited.has("parts_used") ? before.parts : undefined),
  };
}

interface PartRecovery {
  submitted: PartRow[];
  rows: Map<string, PartRow | null>;
  removed: boolean;
  empty: boolean;
}

/** The held list is unchanged while this submission is recoverable.
 * Translate its positions into this visit's row IDs, preserving local edits. */
function recoverParts(
  form: CloseOutForm,
  draft: CloseOutDraft,
  submitted: PartUsed[] | null,
  origins: PartOrigins,
  newId: () => string,
): PartRecovery {
  const pending = draftOfCloseOut({ ...EMPTY, parts_used: submitted }, newId);
  const result: PartRecovery = {
    submitted: pending.parts,
    rows: new Map(),
    removed: false,
    empty: false,
  };
  const edited = form.edited?.has("parts_used");
  if (edited && draft.noParts) return result;
  const before = namedParts(form.beforeParts ?? draft.parts);
  const current = [...draft.parts];
  const survivors = new Map<number, PartRow>();
  const additions: PartRow[] = [];
  for (const [i, row] of pending.parts.entries()) {
    const origin = origins[i];
    if (origin == null) additions.push(row);
    else {
      row.id = before[origin]?.id ?? row.id;
      survivors.set(origin, row);
    }
  }
  for (const [i, base] of before.entries()) {
    // A changed row is a different object, even after typing and undoing.
    const at = current.indexOf(base);
    if (at < 0) continue;
    const saved = survivors.get(i);
    if (!saved) {
      result.removed = true;
      current.splice(at, 1);
    } else if (saved.name !== base.name || saved.quantity !== base.quantity) {
      current[at] = saved;
      result.rows.set(base.id, base);
    }
  }
  // Preserve the existing single-answer quantity correction on an empty
  // baseline. Equal answers are independent additions, as are all siblings.
  const quantityCorrection =
    !before.length &&
    current.length === 1 &&
    additions.length === 1 &&
    current[0]?.name.trim() === additions[0]?.name.trim() &&
    current[0]?.quantity !== additions[0]?.quantity;
  if (!quantityCorrection) {
    for (const row of additions) {
      result.rows.set(row.id, null);
      current.push(row);
    }
  }
  draft.parts = current;
  if (!edited) {
    draft.noParts = pending.noParts;
    result.empty = !pending.parts.length;
  }
  return result;
}

export const unansweredSave = ({ error }: WorkOrdersFailure) =>
  error === "no_connection" || error === "server_error";

/** Only the fields still missing from a guest's failed PATCH. */
export function recoverCloseOut(
  form: CloseOutForm,
  recovery: CloseOutRecovery | undefined,
  newId: () => string,
): CloseOutForm {
  if (!recovery || form.recovered) return form;
  const { failure } = recovery;
  const changes = { ...recovery.changes };
  for (const key of form.edited ?? [])
    if (key !== "parts_used") delete changes[key];
  const unresolved = valueKeys.filter((key) => key in changes);
  if (!unresolved.length) return form;
  const { parts_used, ...answers } = changes;
  const draft = {
    ...form.draft,
    ...answers,
    note: "note" in changes ? (changes.note ?? "") : form.draft.note,
  };
  const parts =
    parts_used === undefined
      ? undefined
      : recoverParts(form, draft, parts_used, recovery.origins, newId);
  // Advance the review only for fields recovered over a known submission.
  // Keep the original whole snapshot for the server's retry guard.
  const reviewed = form.reviewed ?? seenOf(form.held);
  return {
    ...form,
    draft,
    reviewed: keepReview(
      reviewed,
      recovery.seen,
      unresolved.filter((key) => !recovery.rebased.has(key)),
    ),
    beforeParts: form.beforeParts ?? (parts ? form.draft.parts : undefined),
    ...(unansweredSave(failure) && {
      uncertain: [
        {
          seen: recovery.seen,
          expected: recovery.expected,
          rows: parts?.submitted ?? [],
        },
      ],
    }),
    recovered: { parts, unresolved, failure },
  };
}

/** A guest saves the whole list. Replay local changes over the refresh,
 * consuming each unchanged server occurrence once, even for identical rows.
 * Only a missing local ID from the previous baseline means removal. */
function refreshGuestParts(
  form: CloseOutForm,
  draft: CloseOutDraft,
  saved: PartRow[],
) {
  const submitted = form.recovered?.parts?.submitted;
  if (submitted && sameValue(submitted.map(partValue), saved.map(partValue)))
    return submitted;

  const previous = namedParts(form.beforeParts ?? []);
  const local = new Map(draft.parts.map((row) => [row.id, row]));
  // Reserve surviving originals first, including removed rows. An exact
  // match to a pending quantity can also be a separate staff addition.
  // Each saved occurrence and each local ID can participate only once.
  const assigned = new Map<PartRow, PartRow>();
  const reserved = new Set<string>();
  for (const base of previous) {
    const row = saved.find(
      (p) =>
        !assigned.has(p) &&
        p.name === base.name &&
        p.quantity === base.quantity,
    );
    if (!row) continue;
    assigned.set(row, base);
    reserved.add(base.id);
  }

  // Try one submission at a time against the unclaimed occurrences.
  // Use the IDs captured at dispatch, even if another row was removed.
  for (const entry of [form.sending, ...(form.uncertain ?? [])]) {
    if (!entry) continue;
    const matches = new Map<PartRow, PartRow>();
    const aligned = entry.rows.every((row, i) => {
      if (reserved.has(row.id)) return true;
      const sent = entry.expected.parts_used?.[i];
      if (!sent) return false;
      const found = saved.find(
        (p) =>
          !assigned.has(p) &&
          !matches.has(p) &&
          p.name === sent.name &&
          quantityOf(p.quantity) === sent.quantity,
      );
      if (!found) return false;
      matches.set(found, row);
      return true;
    });
    if (!aligned || !matches.size) continue;
    for (const [row, sent] of matches) {
      const updated = { ...row, id: sent.id };
      assigned.set(row, updated);
      if (local.get(sent.id) === sent) local.set(sent.id, updated);
    }
    break;
  }
  // When a removed occurrence is gone, a new quantity of that name
  // could be its replacement. Keep unmatched lines of that name on the
  // saved side and in the counted omissions, without guessing row identity.
  // An exact surviving occurrence already accounts for its removal.
  const removed = new Set(
    previous
      .filter((p) => !local.has(p.id) && !reserved.has(p.id))
      .map((p) => p.name),
  );
  const merged: PartRow[] = [];
  const baseline = saved.map((row) => {
    const base = assigned.get(row);
    if (!base) {
      if (!removed.has(row.name)) merged.push(row);
      return row;
    }
    const current = local.get(base.id);
    if (current) merged.push(current);
    local.delete(base.id);
    return base;
  });

  // Staff replaced or removed the remaining baseline occurrences. Drop
  // untouched copies. Without shared IDs, keep independent typing visible.
  for (const old of previous)
    if (local.get(old.id) === old) local.delete(old.id);
  draft.parts = [...merged, ...local.values()];
  if (draft.parts.length) draft.noParts = false;
  return baseline;
}

/** A read can refresh the record without showing a field obscured by typing. */
function keepReview(
  latest: CloseOutValues,
  previous: CloseOutValues,
  hidden: readonly CloseOutValueField[],
): CloseOutValues {
  const result = { ...latest };
  for (const key of hidden) {
    if (key === "component" && !previous.component) delete result.component;
    else Object.assign(result, { [key]: previous[key] });
  }
  return result;
}

/** Whether `was` is a later save than `now`, so `now` was read before it. */
export const savedSince = (
  was: CloseOut | null,
  now: CloseOut | null,
): boolean => (was?.version ?? 0) > (now?.version ?? 0);

/**
 * The form once Hum answers with the close-out as saved: a field left as it
 * was takes the saved answer, and one typed in since keeps its typing, an
 * emptied one too. `sent` is what a save sent, which its answer replaces. An
 * answer read before the last save changes nothing.
 */
export function withSaved(
  form: CloseOutForm,
  answer: CloseOut | null,
  newId: () => string,
  sent?: CloseOutValues | null,
): CloseOutForm {
  const held = savedSince(form.held, answer) ? form.held : answer;
  // A successful PATCH settles its own raw values, including whitespace.
  // Only a background read needs the earlier uncertain submission.
  const submissions = [form.sending, ...(form.uncertain ?? [])];
  const matched = submissions.find(
    (entry) => entry && seenMatches(entry.expected, held),
  );
  // A later revision may have been dropped and staff may have edited
  // a different field. Match the same candidates as the guest comparison.
  // Only an entire snapshot can settle the submission itself.
  const receiptFor = (key: CloseOutValueField) =>
    sent === undefined && !sameValue(form.held?.[key], held?.[key])
      ? (matched ??
        submissions.find(
          (entry) => entry && sameValue(entry.expected[key], held?.[key]),
        ))
      : undefined;
  const baseline = sent === undefined ? form.held : sent;
  const typed = valuesOfDraft(form.draft);
  const saved = draftOfCloseOut(held, newId);
  const draft = { ...form.draft };
  const takes = (key: CloseOutValueField) =>
    // An untouched recovery yields to a real server change. A read of
    // the same server answer acknowledges nothing about the local draft.
    (form.recovered?.unresolved.includes(key) &&
      !form.edited?.has(key) &&
      !sameValue(form.held?.[key], held?.[key])) ||
    (!receiptFor(key) &&
      sameValue(typed[key], baseline?.[key]) &&
      !sameValue(typed[key], held?.[key]));
  for (const key of ["problem", "cause", "remedy"] as const)
    if (takes(key)) draft[key] = saved[key];
  if (takes("note")) draft.note = saved.note;
  if (takes("component")) draft.component = saved.component;
  if (
    takes("parts_used") &&
    !quantityWaits(form.draft) &&
    !reenteredParts(form)
  ) {
    draft.parts = saved.parts;
    draft.noParts = saved.noParts;
  }
  if (sent !== undefined)
    return {
      held,
      draft,
      ...(form.followUpEdit !== undefined && {
        followUpEdit: form.followUpEdit,
      }),
    };
  if (!sameValue(form.held?.parts_used, held?.parts_used)) {
    let beforeParts: readonly PartRow[] | undefined;
    const receipt = receiptFor("parts_used");
    if (receipt && receipt.rows.length === saved.parts.length) {
      // Match the complete ordered list once, then replay edits by ID.
      // A later, even identical, addition has its own ID.
      const rows = new Map<PartRow, PartRow>();
      beforeParts = receipt.rows.map((old, i) => {
        const row = { ...old, name: saved.parts[i]?.name ?? old.name };
        rows.set(old, row);
        return row;
      });
      if (draft.parts !== saved.parts)
        draft.parts = draft.parts.map((row) => rows.get(row) ?? row);
      else beforeParts = undefined;
    } else
      beforeParts =
        !form.beforeParts ||
        draft.parts === saved.parts ||
        sameValue(typed.parts_used, held?.parts_used)
          ? undefined
          : refreshGuestParts(form, draft, saved.parts);
    form = { ...form, beforeParts };
  }
  const visible = valuesOfDraft(draft);
  const hidden = valueKeys.filter(
    (key) =>
      // The parts merge above brings staff rows onto the screen alongside
      // local ones. A scalar field can only show one answer at a time.
      !(key === "parts_used" && form.beforeParts && !draft.noParts) &&
      !receiptFor(key) &&
      !sameValue(visible[key], held?.[key]),
  );
  const reviewed = keepReview(
    seenOf(held),
    form.reviewed ?? seenOf(form.held),
    hidden,
  );
  const changed = valueKeys.some(
    (key) => !sameValue(form.held?.[key], held?.[key]),
  );
  if (changed) {
    // A read of B may have started before C was sent. Retire B and older
    // candidates, but C can still have committed after this read.
    const index = matched ? submissions.indexOf(matched) : -1;
    const rebase = (entry: Submission) => ({ ...entry, seen: seenOf(held) });
    form = {
      ...form,
      uncertain:
        index > 1 ? form.uncertain?.slice(0, index - 1).map(rebase) : undefined,
      sending:
        index === 0
          ? undefined
          : index > 0 && form.sending
            ? rebase(form.sending)
            : form.sending,
    };
  }
  form = { ...form, reviewed };
  if (!form.recovered) return { ...form, held, draft };
  // A changed server field confirms or supersedes the failed answer.
  // Compare against held, which already excludes stale reads.
  const unresolved = form.recovered.unresolved.filter((key) =>
    sameValue(form.held?.[key], held?.[key]),
  );
  return unresolved.length
    ? { ...form, held, draft, recovered: { ...form.recovered, unresolved } }
    : { ...form, held, draft, recovered: undefined };
}

/** Only rows still carrying a failed change can keep its warning visible. */
function pendingParts(parts: PartRecovery, draft: CloseOutDraft) {
  if (parts.removed || (parts.empty && !draft.parts.length)) return true;
  return draft.parts.some((part) => {
    const previous = parts.rows.get(part.id);
    return (
      previous !== undefined &&
      !!part.name.trim() &&
      (previous === null ||
        previous.name !== part.name ||
        quantityOf(previous.quantity) !== quantityOf(part.quantity))
    );
  });
}

/** A later edit elsewhere on the form has no bearing on a failed PATCH. */
export function recoveryFailure({ held, draft, recovered }: CloseOutForm) {
  if (!recovered) return;
  const values = valuesOfDraft(draft);
  for (const key of recovered.unresolved) {
    if (sameValue(values[key], held?.[key])) continue;
    if (
      key !== "parts_used" ||
      (recovered.parts && pendingParts(recovered.parts, draft))
    )
      return recovered.failure;
  }
}

export function isCloseOutDirty(
  saved: CloseOutValues | null,
  draft: CloseOutDraft,
): boolean {
  return (
    quantityWaits(draft) ||
    Object.keys(closeOutChanges(saved, valuesOfDraft(draft))).length > 0
  );
}

// What the section shows.

const PICKED: readonly CloseOutRowField[] = ["problem", "cause", "remedy"];
const FAILURE: readonly CloseOutRowField[] = [...PICKED, "parts"];

export interface CloseOutLayout {
  typeLabel: string;
  /** Problem, cause, remedy and parts used: hidden on routine work (WO rule 10, #145-13). */
  failure: boolean;
  checklist: boolean;
  /** `Corrective needs problem, cause, remedy, parts used and time worked`. */
  needs: string;
  /** `2 of 3 required`, or null when no pick is required. */
  pickCount: string | null;
  autoClose: boolean;
}

/**
 * The section's words over the shared rows. The web shows problem, cause,
 * remedy and parts as one group whenever any of them shows, where the
 * phone shows each row on its own.
 */
export function closeOutLayout(
  workType: WorkType,
  view: Pick<CloseOutRowsView, "rows" | "closeAutomatically">,
  route = false,
): CloseOutLayout {
  const shows = (f: CloseOutRowField) => view.rows.some((r) => r.field === f);
  const required = view.rows.filter((r) => r.required);
  const picksRequired = required.filter((r) => PICKED.includes(r.field));
  const filled = picksRequired.filter((r) => !r.missing).length;
  const typeLabel = workTypeLabels[workType];
  return {
    typeLabel,
    failure: FAILURE.some(shows),
    checklist: shows("checklist"),
    needs: words.needs(
      typeLabel,
      closeOutFields
        .filter((f) => required.some((r) => r.field === f))
        .map((f) =>
          (f === "checklist" && route
            ? t("web.routes.checkpoints")
            : closeOutFieldLabels[f]
          ).toLowerCase(),
        ),
    ),
    pickCount:
      picksRequired.length > 0
        ? words.pickCount(filled, picksRequired.length)
        : null,
    autoClose: view.closeAutomatically,
  };
}

export function closeOutCheckpointLine(progress: RouteProgress): string {
  const { done, of } = routeDoneOf(progress);
  return [
    progress.to_do === 0
      ? t("web.routes.closeOutHandled", { done })
      : t("web.routes.doneOf", { done, total: of }),
    progress.skipped > 0
      ? t("web.routes.closeOutSkipped", { count: progress.skipped })
      : null,
    progress.left_out > 0
      ? t("web.routes.closeOutLeftOut", { count: progress.left_out })
      : null,
  ]
    .filter(Boolean)
    .join(" · ");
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

export function partProblemText(problem: string): string | null {
  switch (problem) {
    case "too_long":
      return words.partLong;
    case "part_name_blank":
      return words.partBlank;
    case "quantity":
      return words.quantity;
    case "too_many_parts":
      return words.tooManyParts;
    default:
      return null;
  }
}

export function formatError(
  values: CloseOutValues,
  field: CloseOutValueField,
  lists: PickLists,
): string | null {
  const found = closeOutChangesProblem(
    { [field]: values[field] } as CloseOutChanges,
    lists,
  );
  if (!found) return null;
  if (field === "parts_used") return partProblemText(found.problem);
  switch (found.problem) {
    case "blank":
      return words.otherBlank;
    case "too_long":
      return field === "note" ? words.noteLong : words.otherLong;
    case "entry_unknown":
      return words.entryGone;
    default:
      return words.otherBlank;
  }
}

/** The input in each part row that a parts message is about. Too many parts is about no one row. */
export function faultyParts(
  draft: CloseOutDraft,
  message: string,
  lists: PickLists,
): Map<string, "name" | "quantity"> {
  const found = new Map<string, "name" | "quantity">();
  for (const row of draft.parts) {
    const fault = quantityWaits({ ...draft, parts: [row] })
      ? words.partBlank
      : formatError(
          valuesOfDraft({ ...draft, parts: [row], noParts: false }),
          "parts_used",
          lists,
        );
    if (fault === message)
      found.set(row.id, message === words.quantity ? "quantity" : "name");
  }
  return found;
}

/**
 * What stands between this draft and Complete: each required field filled
 * (`closeOutMissing`; an explicit "No parts used" counts, time is what
 * people logged), each value well formed for the site's lists, every
 * required checklist step with a result, and a checklist when the work type
 * requires one and no PM made the work order (`checklistGap`).
 */
export function checkCloseOut({
  draft,
  rule,
  lists,
  workedMs,
  workType,
  checklist = null,
  fromPm = false,
  mayBuildChecklists = false,
  draftPending = false,
  catalogueParts = false,
}: {
  draft: CloseOutDraft;
  rule: CloseOutRule;
  lists: PickLists;
  workedMs: number;
  workType: WorkType;
  /** The work order's checklist as read (no steps when it has none); null when it isn't read yet, which holds nothing here. */
  checklist?: ChecklistState | null;
  /** A PM made the work order (`madeFromPm`). */
  fromPm?: boolean;
  /** The viewer may add a checklist here (`buildChecklists`). */
  mayBuildChecklists?: boolean;
  /** An AI draft is on its way (#165): Complete waits for no typed field. */
  draftPending?: boolean;
  catalogueParts?: boolean;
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
    fromPm,
    draftPending,
    catalogueParts,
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

/** The values Hum holds, for a confirm's `seen`. */
export function seenOf(closeOut: CloseOut | null): CloseOutValues {
  if (!closeOut) return { ...EMPTY };
  return {
    problem: closeOut.problem,
    cause: closeOut.cause,
    remedy: closeOut.remedy,
    parts_used: closeOut.parts_used,
    note: closeOut.note,
    ...(closeOut.component ? { component: closeOut.component } : {}),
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
  components: ComponentsKnown | null = null,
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
  const component = closeOut?.component ?? null;
  if (componentField(components, component)) {
    const code =
      component?.kind === "asset"
        ? (components?.assets.find((a) => a.id === component.asset_id)?.code ??
          null)
        : null;
    rows.push({
      label: failedComponentLabel(),
      value: component
        ? componentText({ name: component.text, code })
        : words.notGiven,
      provenance: null,
    });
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
