import { t } from "@hum/i18n/session";
import {
  componentId,
  componentOf,
  entryInputsOf,
  type FailedComponent,
  type PickEntry,
  type PickEntryInput,
  type PickValue,
  pickListOf,
  pickValueOf,
  savedList,
} from "./close-out.ts";
import { isObject } from "./parse.ts";
import type { ReasonProblem } from "./work-order-lifecycle.ts";

// What a stop says beyond its times (#1736): why the machine stopped, and
// whether this machine failed. They are separate answers beside `planned`.
// None is ever worked out from another, from a linked work order or a fault.

export const failedChoices = ["yes", "no", "unknown"] as const;
export type FailedAnswer = (typeof failedChoices)[number];

/** "Unknown reason", an answer of its own: nobody knows why. Null is no answer. */
export const UNKNOWN_REASON_KEY = "unknown";
export const unknownReasonLabel = () => t("session.stopReasons.unknown");

/** Each one left out was not sent: an older client, or an older server. */
export interface StopAnswers {
  /** The site's reason with its words as they were given; null for none recorded. */
  stop_reason?: PickValue | null;
  /** Whether this machine failed. Unknown until someone answers. */
  failed?: FailedAnswer;
  /** The part affected, when known. A name from the site's list makes no asset. */
  component?: FailedComponent | null;
}

/**
 * An answer on whether a machine failed, as a person had it in view: the stop or
 * report it is on, and the revision Hum showed for it (`failed_revision`). Opaque
 * to a client. Hum gives the answer another one each time it changes.
 */
export type FailedEvidence = { id: string; revision: string };

/** Null when it can't be read. */
export function failedEvidenceOf(value: unknown): FailedEvidence[] | null {
  if (!Array.isArray(value) || value.length > 500) return null;
  const seen = value.flatMap((each): FailedEvidence[] =>
    isObject(each) &&
    Object.keys(each).sort().join() === "id,revision" &&
    typeof each.id === "string" &&
    /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(each.id) &&
    typeof each.revision === "string" &&
    /^\d{1,19}$/.test(each.revision)
      ? [{ id: each.id.toLowerCase(), revision: each.revision }]
      : [],
  );
  return seen.length === value.length ? seen : null;
}

/** Who gave an answer, and when. */
export interface AnswerStamp {
  by: string;
  by_name: string | null;
  /** When they gave it, ISO 8601: the phone's own time for an answer given offline. */
  at: string;
  /** `person` today. A client shows one it doesn't know as it is. */
  source: string;
  /** A Supervisor set it with a reason, so a later first answer never replaces it. */
  corrected: boolean;
}

export const answeredFields = [
  "planned",
  "stop_reason",
  "failed",
  "component",
] as const;
export type AnsweredField = (typeof answeredFields)[number];
export type AnswerStamps = Partial<Record<AnsweredField, AnswerStamp>>;

/**
 * Nobody has given this answer, or only that they don't know, and no
 * Supervisor settled it. Whoever may record the stop can still give it.
 */
export function answerOpen(
  stop: {
    stop_reason: PickValue | null;
    failed: FailedAnswer;
    component: FailedComponent | null;
    answered: AnswerStamps;
  },
  field: keyof StopAnswers,
): boolean {
  if (stop.answered[field]?.corrected) return false;
  switch (field) {
    case "failed":
      return stop.failed === "unknown";
    case "stop_reason":
      return !stop.stop_reason || stop.stop_reason.key === UNKNOWN_REASON_KEY;
    case "component":
      return stop.component === null;
  }
}

/** One answer given twice. A reason or component renamed since is the same one. */
export function sameAnswer(
  a: StopAnswers,
  b: StopAnswers,
  field: keyof StopAnswers,
): boolean {
  switch (field) {
    case "failed":
      return (a.failed ?? "unknown") === (b.failed ?? "unknown");
    case "stop_reason":
      return (a.stop_reason?.key ?? null) === (b.stop_reason?.key ?? null);
    case "component":
      return (
        (a.component ? componentId(a.component) : null) ===
        (b.component ? componentId(b.component) : null)
      );
  }
}

export const answerFields = [
  "stop_reason",
  "failed",
  "component",
] as const satisfies readonly (keyof StopAnswers)[];

/** The answers that were sent, or null when one can't be read. */
export function stopAnswersOf(
  value: Record<string, unknown>,
): StopAnswers | null {
  const out: StopAnswers = {};
  if (value.stop_reason !== undefined) {
    const reason = pickValueOf(value.stop_reason);
    if (reason === undefined) return null;
    out.stop_reason = reason;
  }
  if (value.failed !== undefined) {
    const failed = failedChoices.find((choice) => choice === value.failed);
    if (!failed) return null;
    out.failed = failed;
  }
  if (value.component !== undefined) {
    const component = componentOf(value.component);
    if (component === undefined) return null;
    out.component = component;
  }
  return out;
}

export function answerStampsOf(value: Record<string, unknown>): AnswerStamps {
  const out: AnswerStamps = {};
  for (const field of answeredFields) {
    const stamp = value[field];
    if (
      isObject(stamp) &&
      typeof stamp.by === "string" &&
      typeof stamp.at === "string" &&
      typeof stamp.source === "string"
    )
      out[field] = {
        by: stamp.by,
        by_name: typeof stamp.by_name === "string" ? stamp.by_name : null,
        at: stamp.at,
        source: stamp.source,
        corrected: stamp.corrected === true,
      };
  }
  return out;
}

export const failedQuestion = () => t("session.stopAnswers.failed");
export const stopReasonLabel = () => t("session.stopAnswers.reason");
export const failedLabel = (failed: FailedAnswer): string =>
  ({
    yes: t("session.stopAnswers.failed.yes"),
    no: t("session.stopAnswers.failed.no"),
    unknown: t("session.stopAnswers.failed.unknown"),
  })[failed];

// The site's own list of reasons. An Admin adds, renames and retires them.
// Nothing on it is ever removed. Hum puts none there.

export type SiteStopReason = PickEntry;
export type SiteStopReasonInput = PickEntryInput;

export interface StopReasons {
  /** In the order people see them, retired ones too. */
  reasons: SiteStopReason[];
  /** 0 before the site's first save. */
  version: number;
}

export type StopReasonsError =
  | { error: "invalid"; field: "name"; problem: ReasonProblem }
  | { error: "stop_reason_kept" }
  | { error: "stop_reason_name_taken" }
  | { error: "stop_reasons_changed" };

/** A site's list from its row or the API, or null when it doesn't read. */
export function parseStopReasons(value: unknown): StopReasons | null {
  if (!isObject(value)) return null;
  const reasons = pickListOf(value.reasons);
  return (
    reasons && {
      reasons,
      version: typeof value.version === "number" ? value.version : 0,
    }
  );
}

export function parseStopReasonsInput(
  value: unknown,
): { version: number; reasons: SiteStopReasonInput[] } | null {
  if (
    !isObject(value) ||
    Object.keys(value).sort().join() !== "reasons,version" ||
    typeof value.version !== "number" ||
    !Number.isInteger(value.version) ||
    value.version < 0
  )
    return null;
  const reasons = entryInputsOf(value.reasons);
  return reasons && !reasons.some((r) => r.key === UNKNOWN_REASON_KEY)
    ? { version: value.version, reasons }
    : null;
}

/** The list as it will be saved, by the same rules as a close-out list. */
export function savedStopReasons(
  before: readonly SiteStopReason[],
  input: readonly SiteStopReasonInput[],
  stamp: { by: string; at: string; newKey: () => string },
): SiteStopReason[] | StopReasonsError {
  const saved = savedList(before, input, stamp, [unknownReasonLabel()]);
  if (!("error" in saved)) return saved;
  switch (saved.error) {
    case "closeout_entry_kept":
      return { error: "stop_reason_kept" };
    case "closeout_entry_name_taken":
      return { error: "stop_reason_name_taken" };
    default:
      return saved;
  }
}
