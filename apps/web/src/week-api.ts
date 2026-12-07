import {
  type BreakInWhy,
  type DraftPlacement,
  type PlannerWeekLock,
  plannerWeekLockOf,
  SessionViewError,
  type WeekBaseline,
  type WeekReport,
  type WeekScheduleChange,
  weekBaselineOf,
  weekDraftOf,
  weekScheduleChangeOf,
} from "@hum/session";
import * as api from "./api-call.ts";

/** What `GET /api/sites/:siteId/weeks/:weekStart` answers (#175). */
export interface WeekView {
  week: PlannerWeekLock | null;
  baseline: WeekBaseline | null;
  /** Newest first. */
  changes: WeekScheduleChange[];
  report: WeekReport | null;
}

/** One placement sent to `POST …/draft/confirm`, with the version the Planner saw. */
export interface ConfirmPlacement {
  work_order_id: string;
  version: number;
  day: string;
  shift_id: string;
  crew_id: string | null;
}

export interface DraftRowRefusal {
  work_order_id: string;
  reason: string;
}

export type WeekError =
  | {
      error: "not_found" | "role_refused" | "bad_request" | "reason_required";
    }
  | { error: "draft_invalid"; rows: DraftRowRefusal[] };

export type WeekFailure = api.Failure<WeekError>;
export type WeekResult<T> = api.Result<T, WeekError>;

/** Hum's draft: the placements it proposed, or why there is none. */
export type DraftAnswer =
  | { placements: DraftPlacement[] }
  | { placements: null; reason: "ai_off" | "unavailable" };

export interface WeekApi {
  week(siteId: string, weekStart: string): Promise<WeekResult<WeekView>>;
  lock(siteId: string, weekStart: string): Promise<WeekResult<WeekView>>;
  unlock(
    siteId: string,
    weekStart: string,
    reason: string,
  ): Promise<WeekResult<WeekView>>;
  /** Whether this person may ask Hum for a Draft week here now. */
  draftAvailable(
    siteId: string,
    weekStart: string,
  ): Promise<WeekResult<boolean>>;
  draft(
    siteId: string,
    weekStart: string,
    signal?: AbortSignal,
  ): Promise<WeekResult<DraftAnswer>>;
  confirmDraft(
    siteId: string,
    weekStart: string,
    placements: readonly ConfirmPlacement[],
  ): Promise<WeekResult<{ scheduled: number; left_in_backlog: number }>>;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const plainErrors = new Set([
  "not_found",
  "role_refused",
  "bad_request",
  "reason_required",
]);

function weekErrorOf(body: unknown): WeekError | null {
  if (!isObject(body) || typeof body.error !== "string") return null;
  if (body.error === "draft_invalid" && Array.isArray(body.rows))
    return {
      error: "draft_invalid",
      rows: body.rows.flatMap((row) =>
        isObject(row) &&
        typeof row.work_order_id === "string" &&
        typeof row.reason === "string"
          ? [{ work_order_id: row.work_order_id, reason: row.reason }]
          : [],
      ),
    };
  return plainErrors.has(body.error)
    ? ({ error: body.error } as WeekError)
    : null;
}

const count = (v: unknown): number => {
  if (typeof v !== "number" || !Number.isInteger(v) || v < 0)
    throw new SessionViewError("answer is not a count");
  return v;
};

function reportOf(body: unknown): WeekReport | null {
  if (body === null || body === undefined) return null;
  if (!isObject(body) || !Array.isArray(body.breakIn))
    throw new SessionViewError("answer is not a week report");
  const breakIn = body.breakIn.map((row) => {
    if (
      !isObject(row) ||
      typeof row.work_order_id !== "string" ||
      (row.why !== "added" && row.why !== "worked")
    )
      throw new SessionViewError("answer is not a week report");
    return { work_order_id: row.work_order_id, why: row.why as BreakInWhy };
  });
  return {
    baselineCount: count(body.baselineCount),
    completedCount: count(body.completedCount),
    compliance: body.compliance === null ? null : count(body.compliance),
    complianceText:
      typeof body.complianceText === "string" ? body.complianceText : "",
    breakIn,
    breakInCount: breakIn.length,
  };
}

function weekViewOf(body: unknown): WeekView {
  if (!isObject(body) || !Array.isArray(body.changes))
    throw new SessionViewError("answer is not a week");
  const week = body.week === null ? null : plannerWeekLockOf(body.week);
  const baseline =
    body.baseline === null ? null : weekBaselineOf(body.baseline);
  const changes = body.changes.map(weekScheduleChangeOf);
  if (
    (body.week !== null && !week) ||
    (body.baseline !== null && !baseline) ||
    changes.some((c) => c === null)
  )
    throw new SessionViewError("answer is not a week");
  return {
    week,
    baseline,
    changes: changes as WeekScheduleChange[],
    report: reportOf(body.report),
  };
}

/** The proposal's rows as placements: the page previews them again on its own week. */
function draftAnswerOf(body: unknown): DraftAnswer {
  if (!isObject(body)) throw new SessionViewError("answer is not a draft");
  if (body.proposal === null)
    return {
      placements: null,
      reason: body.reason === "ai_off" ? "ai_off" : "unavailable",
    };
  const proposal = body.proposal;
  if (!isObject(proposal) || !Array.isArray(proposal.rows))
    throw new SessionViewError("answer is not a draft");
  const placements = weekDraftOf({
    placements: proposal.rows.map((row) =>
      isObject(row) && isObject(row.order)
        ? {
            work_order_id: row.order.id,
            day: row.day,
            shift_id: row.shift_id,
            crew_id: row.crew_id,
            reason: row.reason,
          }
        : null,
    ),
  });
  if (!placements) throw new SessionViewError("answer is not a draft");
  return { placements };
}

/** Locked weeks and Draft week (#175), online only: none of these queue. */
export function createWeekApi(fetchImpl: api.Fetch = api.humFetch): WeekApi {
  const call = api.createCaller(fetchImpl, weekErrorOf);
  const path = (siteId: string, weekStart: string) =>
    `/api/sites/${encodeURIComponent(siteId)}/weeks/${encodeURIComponent(weekStart)}`;
  return {
    week: (siteId, weekStart) =>
      call(path(siteId, weekStart), { method: "GET" }, weekViewOf),
    // The CSRF guard refuses an empty body, so the lock sends `{}`.
    lock: (siteId, weekStart) =>
      call(
        `${path(siteId, weekStart)}/lock`,
        { method: "POST", body: {} },
        weekViewOf,
      ),
    unlock: (siteId, weekStart, reason) =>
      call(
        `${path(siteId, weekStart)}/unlock`,
        { method: "POST", body: { reason } },
        weekViewOf,
      ),
    draftAvailable: (siteId, weekStart) =>
      call(
        `${path(siteId, weekStart)}/draft`,
        { method: "GET" },
        (body) => isObject(body) && body.available === true,
      ),
    draft: (siteId, weekStart, signal) =>
      call(
        `${path(siteId, weekStart)}/draft`,
        { method: "POST", body: {}, ...(signal ? { signal } : {}) },
        draftAnswerOf,
      ),
    confirmDraft: (siteId, weekStart, placements) =>
      call(
        `${path(siteId, weekStart)}/draft/confirm`,
        { method: "POST", body: { placements } },
        (body) => {
          if (!isObject(body))
            throw new SessionViewError("answer is not a confirmation");
          return {
            scheduled: count(body.scheduled),
            left_in_backlog: count(body.left_in_backlog),
          };
        },
      ),
  };
}
