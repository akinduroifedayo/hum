import {
  type ChecklistStepField,
  type ChecklistStepFields,
  type ChecklistStepKind,
  type ChecklistStepProblem,
  checklistStepKindLabels,
  checklistStepProblem,
  type DocumentFile,
  type DocumentSummary,
  dayLabel,
  limitsLine,
  normaliseStepFields,
  type PmAfterSave,
  type PmApplyRefusal,
  type PmCarriesRefusal,
  type PmIssuedInstruction,
  type PmOpenOrder,
  type PmPartDraft,
  pmContentsOf,
  pmInstructionState,
  sitePhotoTime,
  workOrderStatusLabels,
} from "@hum/session";
import { pmCopy } from "./copy.ts";
import type { PmSaveFailure } from "./model.ts";

// The checklist step form: what a person types, before it is a step.

export interface StepDraft {
  section: string;
  kind: ChecklistStepKind;
  title: string;
  required: boolean;
  min: string;
  max: string;
  unit: string;
}

const numberText = (value: number | null) =>
  value === null ? "" : String(value);

export function stepDraftOf(
  step: ChecklistStepFields | null,
  section = "",
): StepDraft {
  if (!step)
    return {
      section,
      kind: "pass_fail",
      title: "",
      required: false,
      min: "",
      max: "",
      unit: "",
    };
  return {
    section: step.section,
    kind: step.kind,
    title: step.title,
    required: step.required,
    min: numberText(step.reading_min),
    max: numberText(step.reading_max),
    unit: step.reading_unit ?? "",
  };
}

export type StepDraftProblem = ChecklistStepProblem | "not_number";

const limitOf = (typed: string): number | null | undefined => {
  const text = typed.trim().replace(",", ".");
  if (text === "") return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : undefined;
};

/** The step a draft makes, or the first problem beside the field it is about. */
export function stepOfDraft(
  draft: StepDraft,
):
  | { ok: true; step: ChecklistStepFields }
  | { ok: false; field: ChecklistStepField; problem: StepDraftProblem } {
  const reading = draft.kind === "reading";
  const min = reading ? limitOf(draft.min) : null;
  const max = reading ? limitOf(draft.max) : null;
  if (min === undefined)
    return { ok: false, field: "reading_min", problem: "not_number" };
  if (max === undefined)
    return { ok: false, field: "reading_max", problem: "not_number" };
  const step = normaliseStepFields({
    section: draft.section,
    kind: draft.kind,
    title: draft.title,
    required: draft.required,
    reading_min: min,
    reading_max: max,
    reading_unit: reading ? draft.unit : null,
  });
  const problem = checklistStepProblem(step);
  return problem ? { ok: false, ...problem } : { ok: true, step };
}

export function stepProblemText(
  field: ChecklistStepField,
  problem: StepDraftProblem,
): string {
  if (problem === "too_long")
    return field === "title"
      ? pmCopy.stepProblems.titleTooLong
      : field === "section"
        ? pmCopy.stepProblems.sectionTooLong
        : pmCopy.stepProblems.unitTooLong;
  return pmCopy.stepProblems[problem];
}

/** `Reading · Limits 0–5 kPa · Required`, the line under a step. */
export function stepLine(step: ChecklistStepFields): string {
  return [
    checklistStepKindLabels[step.kind],
    step.kind === "reading"
      ? (limitsLine(step) ?? step.reading_unit ?? null)
      : null,
    step.required ? pmCopy.required : null,
  ]
    .filter((part): part is string => part !== null && part !== "")
    .join(" · ");
}

// Problems with what the PM carries, from the draft check or Hum's refusal.

/**
 * The checklist or parts problem to show: Hum's refusal after a save, else
 * the draft's own once a save was tried.
 */
export function contentsProblem(
  check: PmCarriesRefusal | null,
  failure: PmSaveFailure | null,
  attempted: boolean,
): PmCarriesRefusal | null {
  if (failure?.kind === "contents") return failure.refusal;
  return attempted ? check : null;
}

/** The words for a refusal at one step or part, or for the whole list. */
export function carriedProblemText(refusal: PmCarriesRefusal): string {
  const words =
    refusal.field === "checklist" ? pmCopy.carriedStep : pmCopy.carriedPart;
  return (
    (words as Record<string, string | undefined>)[refusal.problem] ??
    words.invalid
  );
}

/** A refusal about the whole list rather than one row, for a note on the page. */
export function listProblem(
  refusal: PmCarriesRefusal | null,
  field: "checklist" | "parts",
): string | null {
  return refusal?.field === field && refusal.index === undefined
    ? carriedProblemText(refusal)
    : null;
}

/** The problem with one step, for the line under it. */
export function stepProblemAt(
  refusal: PmCarriesRefusal | null,
  index: number,
): string | null {
  return refusal?.field === "checklist" && refusal.index === index
    ? carriedProblemText(refusal)
    : null;
}

/** One part's own problem, judged alone (the row shows it under its field). */
export function partRowProblem(
  part: PmPartDraft,
): { field: "name" | "quantity"; text: string } | null {
  const result = pmContentsOf({ checklist: [], parts: [part] });
  if (!("field" in result)) return null;
  return {
    field: result.problem === "quantity" ? "quantity" : "name",
    text: carriedProblemText(result),
  };
}

/** Hum's refusal for part `index`, placed under its field. */
export function partRefusalAt(
  refusal: PmCarriesRefusal | null,
  index: number,
): { field: "name" | "quantity"; text: string } | null {
  if (refusal?.field !== "parts" || refusal.index !== index) return null;
  return {
    field: refusal.problem === "quantity" ? "quantity" : "name",
    text: carriedProblemText(refusal),
  };
}

// Work instructions on a saved PM: the documents beside what Hum issues.

export interface PmInstructionRow {
  id: string;
  title: string;
  newest: DocumentFile;
  /** The version a work order is issued, or null. */
  issued: number | null;
  /** A safety procedure whose newest version waits for approval. */
  waiting: boolean;
  line: string;
}

/**
 * Hum issues every instruction's newest version, except that a safety
 * procedure issues its newest approved one; so a document missing from the
 * issued list is a safety procedure with nothing approved yet.
 */
export function pmInstructionRows(
  documents: readonly DocumentSummary[],
  issued: readonly PmIssuedInstruction[],
): PmInstructionRow[] {
  return documents.map((doc) => {
    const out = issued.find((i) => i.document_id === doc.id);
    const safety = out ? out.safety : true;
    const number = out ? out.number : null;
    const waiting = safety && doc.newest.number > (number ?? 0);
    const state = pmInstructionState({ title: doc.title, safety, number });
    return {
      id: doc.id,
      title: doc.title,
      newest: doc.newest,
      issued: number,
      waiting,
      line:
        waiting && number !== null
          ? pmCopy.waitingLine(state, doc.newest.number)
          : state,
    };
  });
}

// REST reads the phone keeps in memory, labelled with when they loaded.

export interface Loaded<T> {
  value: T;
  /** ISO time it loaded. */
  at: string;
}

export interface PmReadCache {
  get<T>(key: string): Loaded<T> | null;
  put<T>(key: string, value: T, at: Date): void;
}

export function pmReadCache(): PmReadCache {
  const kept = new Map<string, Loaded<unknown>>();
  return {
    get: <T>(key: string) => (kept.get(key) as Loaded<T> | undefined) ?? null,
    put: (key, value, at) => {
      kept.set(key, { value, at: at.toISOString() });
    },
  };
}

export type RemoteStatus = "loading" | "ok" | "failed" | "gone";

export type RemoteView<T> =
  | { kind: "loading" }
  | { kind: "ready"; value: T }
  /** An older copy, because the refresh failed or there is no connection. */
  | { kind: "cached"; value: T; offline: boolean; at: string }
  | { kind: "needs_connection" }
  | { kind: "failed" }
  /** Hum answered that this person may no longer see it. */
  | { kind: "gone" };

export function remoteView<T>(
  cached: Loaded<T> | null,
  status: RemoteStatus,
  online: boolean,
): RemoteView<T> {
  if (status === "gone") return { kind: "gone" };
  if (cached) {
    if (status === "ok" || (status === "loading" && online))
      return { kind: "ready", value: cached.value };
    return {
      kind: "cached",
      value: cached.value,
      offline: !online,
      at: cached.at,
    };
  }
  if (!online) return { kind: "needs_connection" };
  return status === "failed" ? { kind: "failed" } : { kind: "loading" };
}

export type RemoteSubject = "history" | "version" | "instructions";

/** The note over an older copy: board 11's `History didn’t refresh`. */
export function cachedNote(
  view: Extract<RemoteView<unknown>, { kind: "cached" }>,
  subject: RemoteSubject,
  timeZone: string,
): { title: string; body: string } {
  const when = sitePhotoTime(view.at, timeZone);
  return {
    title: view.offline ? pmCopy.noConnection : pmCopy.notRefreshed[subject],
    body: pmCopy.showingFrom[subject](when),
  };
}

/** `Priya Nair · 8 Dec 2026, 10:41`, a version's author and site time. */
export function versionByLine(
  version: { created_at: string; created_by_name: string | null },
  timeZone: string,
): string {
  const when = sitePhotoTime(version.created_at, timeZone);
  return version.created_by_name
    ? pmCopy.byAt(version.created_by_name, when)
    : when;
}

// After `Save PM`: the question, the started case and the not-permitted case.

export const orderName = (order: PmOpenOrder) =>
  order.code ?? pmCopy.openWorkOrder;

/** `WO-1130 · Scheduled`, the order a question is about. */
export function orderLine(order: PmOpenOrder): string {
  return order.status
    ? pmCopy.orderStatus(orderName(order), workOrderStatusLabels[order.status])
    : orderName(order);
}

export type AfterSaveWords =
  | { kind: "ask"; title: string; body: string }
  | { kind: "started"; title: string; body: string }
  | { kind: "message"; text: string };

/** What the phone says after a save; null when there is nothing to say. */
export function afterSaveWords(outcome: PmAfterSave): AfterSaveWords | null {
  switch (outcome.kind) {
    case "none":
      return null;
    case "ask": {
      const due = pmCopy.due(dayLabel(outcome.order.due_on));
      return {
        kind: "ask",
        title: pmCopy.applyTitle,
        body: [
          outcome.from === null
            ? pmCopy.applyBodyNew(outcome.to)
            : pmCopy.applyBody(outcome.from, outcome.to),
          orderLine(outcome.order),
          [
            outcome.from === null
              ? pmCopy.version(outcome.to)
              : pmCopy.versionChange(outcome.from, outcome.to),
            due,
          ].join(" · "),
        ].join("\n"),
      };
    }
    case "started":
      return {
        kind: "started",
        title: pmCopy.keepsTitle,
        body: [
          pmCopy.keepsBody,
          orderLine(outcome.order),
          [
            outcome.keeps === null ? null : pmCopy.keepsVersion(outcome.keeps),
            pmCopy.due(dayLabel(outcome.order.due_on)),
          ]
            .filter((part): part is string => part !== null)
            .join(" · "),
        ].join("\n"),
      };
    case "not_allowed":
      return {
        kind: "message",
        text:
          outcome.keeps === null
            ? pmCopy.notAllowedKeeps(orderName(outcome.order))
            : pmCopy.notAllowedKeepsVersion(
                orderName(outcome.order),
                outcome.keeps,
              ),
      };
  }
}

/**
 * Why `Update work order` did nothing, with the version the order really
 * has now (`now`: the PM's open order after the refusal, if any).
 */
export function applyRefusalText(
  refusal: PmApplyRefusal | "unreachable" | "failed",
  asked: PmOpenOrder,
  now: PmOpenOrder | null,
): string {
  const reason =
    refusal === "started"
      ? pmCopy.applyRefused.started(orderName(asked))
      : refusal === "order_changed"
        ? pmCopy.applyRefused.order_changed
        : refusal === "pm_changed"
          ? pmCopy.applyRefused.pm_changed
          : refusal === "not_allowed"
            ? pmCopy.applyRefused.not_allowed
            : refusal === "unreachable"
              ? pmCopy.applyRefused.unreachable
              : pmCopy.applyRefused.failed;
  const same = now && now.id === asked.id ? now : null;
  if (!same || same.version === null) return reason;
  return [reason, pmCopy.orderHasVersion(orderName(same), same.version)].join(
    "\n",
  );
}

/** How a REST read ended, for `remoteView`; a signed-out answer is the shell's. */
export function readStatus(
  answer:
    | { kind: "ok" }
    | { kind: "refused"; error: { error: string } }
    | {
        kind: "unreachable";
      },
): RemoteStatus | "signed_out" {
  if (answer.kind === "ok") return "ok";
  if (answer.kind === "unreachable") return "failed";
  switch (answer.error.error) {
    case "not_found":
    case "role_refused":
      return "gone";
    case "signed_out":
    case "session_ended":
      return "signed_out";
    default:
      return "failed";
  }
}
