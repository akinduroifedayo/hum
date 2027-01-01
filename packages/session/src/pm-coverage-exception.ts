import type {
  PmCoverageAnswer,
  PmCoverageAsset,
  PmCoverageError,
  PmCoverageException,
  PmCoverageMachine,
} from "./pm-coverage.ts";
import {
  moveReasonProblem,
  type ReasonProblem,
} from "./work-order-lifecycle.ts";

/**
 * Documenting why a machine needs no PM (#1709), from the form to Hum's
 * answer, the same on web and phone. It writes down a reason and nothing else.
 */
export interface PmExceptionForm {
  machine: PmCoverageAsset;
  /** Made when the form opens and kept for every retry, so one press saves one. */
  id: string;
  /** The exception it changes; null for a new one. */
  editing: Pick<PmCoverageException, "id" | "version"> | null;
}

export const startPmException = (
  { asset, exception }: Pick<PmCoverageMachine, "asset" | "exception">,
  id: string,
): PmExceptionForm => ({
  machine: asset,
  id,
  editing: exception && { id: exception.id, version: exception.version },
});

export interface PmExceptionRequest {
  method: "POST" | "PUT";
  /** After `/api/sites/:siteId/pm-coverage/exceptions`. */
  path: string;
  body: Record<string, unknown>;
}

export function pmExceptionSave(
  form: PmExceptionForm,
  reason: string,
): PmExceptionRequest {
  const words = reason.trim();
  return form.editing
    ? {
        method: "PUT",
        path: `/${encodeURIComponent(form.editing.id)}`,
        body: { version: form.editing.version, reason: words },
      }
    : {
        method: "POST",
        path: "",
        body: { id: form.id, asset_id: form.machine.id, reason: words },
      };
}

export const pmExceptionWithdraw = (
  exception: Pick<PmCoverageException, "id" | "version">,
): PmExceptionRequest => ({
  method: "POST",
  path: `/${encodeURIComponent(exception.id)}/withdraw`,
  body: { version: exception.version },
});

export const pmExceptionProblem = (reason: string): ReasonProblem | null =>
  moveReasonProblem(reason);

const ERRORS = [
  "not_found",
  "role_refused",
  "bad_request",
  "id_taken",
  "asset_not_in_service",
  "asset_covered",
] as const;

/** A refusal as the two routes send it; null for anything else. */
export function parsePmCoverageError(body: unknown): PmCoverageError | null {
  if (typeof body !== "object" || body === null || !("error" in body))
    return null;
  const sent = body as Record<string, unknown>;
  if (sent.error === "pm_exception_changed")
    return typeof sent.by_name === "string" && typeof sent.at === "string"
      ? { error: sent.error, by_name: sent.by_name, at: sent.at }
      : null;
  if (sent.error === "invalid")
    return sent.problem === "blank" || sent.problem === "too_long"
      ? { error: sent.error, field: "reason", problem: sent.problem }
      : null;
  const error = ERRORS.find((e) => e === sent.error);
  return error ? { error } : null;
}

/** What a save or a withdrawal came back with when it didn't land. */
export type PmExceptionFailure =
  | PmCoverageError
  /** No answer, or one that says nothing: it may have been saved. */
  | { error: string };

export type PmExceptionNotice =
  | { kind: "field"; problem: ReasonProblem }
  /** Someone else came first. `theirs` is what it says now, when it was read. */
  | { kind: "changed"; by_name: string; at: string; theirs: string | null }
  /** The first try was saved after all, with other words. */
  | { kind: "saved_before" }
  | { kind: "withdrawn" }
  | { kind: "covered" }
  | { kind: "not_in_service" }
  | { kind: "gone" }
  | { kind: "role" }
  | { kind: "retry" };

/** Nothing typed here can save it any more. */
export const pmExceptionEnds = (notice: PmExceptionNotice): boolean =>
  notice.kind === "covered" ||
  notice.kind === "not_in_service" ||
  notice.kind === "gone" ||
  notice.kind === "role";

/**
 * A withdrawal that finds the exception gone is done: someone else took it
 * back, or the first try landed. Trying again would document it anew.
 */
export const pmExceptionIsWithdrawn = (notice: PmExceptionNotice): boolean =>
  notice.kind === "withdrawn";

/** Whether Hum's view changed under the form, so it has to be read again. */
export const pmExceptionRereads = (failure: PmExceptionFailure): boolean =>
  failure.error !== "invalid" &&
  failure.error !== "bad_request" &&
  failure.error !== "no_connection" &&
  failure.error !== "server_error";

const exceptionsOf = ({ machines }: PmCoverageAnswer) =>
  machines
    .flatMap(({ asset, exception: e }) =>
      e ? [`${asset.id}/${e.id}/${e.version}`] : [],
    )
    .sort()
    .join();

/**
 * Whether a view has every exception as a save's own answer gave them. One that
 * doesn't may be from before the save, so it isn't shown as now.
 */
export const pmCoverageHolds = (
  view: PmCoverageAnswer,
  saved: PmCoverageAnswer,
): boolean => exceptionsOf(view) === exceptionsOf(saved);

/**
 * What to say after a refusal and what the next press sends. `now` is the
 * coverage read after it, or null when that read failed.
 */
export function pmExceptionAfter(
  form: PmExceptionForm,
  failure: PmExceptionFailure,
  now: PmCoverageAnswer | null,
  newId: () => string,
): { form: PmExceptionForm; notice: PmExceptionNotice } {
  const found = now?.machines.find((m) => m.asset.id === form.machine.id);
  const standing = found?.exception ?? null;
  const over = (e: PmCoverageException): PmExceptionForm => ({
    ...form,
    editing: { id: e.id, version: e.version },
  });
  const fresh = (): PmExceptionForm => ({
    ...form,
    id: newId(),
    editing: null,
  });
  switch (failure.error) {
    case "invalid":
      return {
        form,
        notice:
          "problem" in failure
            ? { kind: "field", problem: failure.problem }
            : { kind: "retry" },
      };
    case "pm_exception_changed":
      return {
        form: standing ? over(standing) : form,
        notice:
          "by_name" in failure
            ? {
                kind: "changed",
                by_name: failure.by_name,
                at: failure.at,
                theirs: standing?.reason ?? null,
              }
            : { kind: "retry" },
      };
    case "id_taken":
      // Unread, so the id may be this form's own first try: it stays.
      if (!now) return { form, notice: { kind: "retry" } };
      return standing?.id === form.id
        ? { form: over(standing), notice: { kind: "saved_before" } }
        : standing
          ? {
              form: over(standing),
              notice: {
                kind: "changed",
                by_name: standing.by_name,
                at: standing.at,
                theirs: standing.reason,
              },
            }
          : { form: fresh(), notice: { kind: "retry" } };
    case "not_found":
      return form.editing && found?.cover === "gap"
        ? { form: fresh(), notice: { kind: "withdrawn" } }
        : { form, notice: { kind: "gone" } };
    case "asset_covered":
      return { form, notice: { kind: "covered" } };
    case "asset_not_in_service":
      return { form, notice: { kind: "not_in_service" } };
    case "role_refused":
      return { form, notice: { kind: "role" } };
    default:
      return { form, notice: { kind: "retry" } };
  }
}
