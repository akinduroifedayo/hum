import {
  type DraftPlacement,
  draftPlacementOf,
  type HeldPm,
  heldPmsOf,
  isClock,
  type NumberedBaseline,
  type PlannerWeekLock,
  type PmRecoverySuggestion,
  parsePmRecoverySuggestion,
  plannerWeekLockOf,
  type RejectedPlacements,
  rejectedPlacementsOf,
  SessionViewError,
  type WeekBaseline,
  type WeekConflicts,
  type WeekLockEvent,
  type WeekPm,
  type WeekReport,
  type WeekScheduleChange,
  weekBaselineOf,
  weekConflictsAnswerOf,
  weekLockEventOf,
  weekPmsAnswerOf,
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
  /** Every baseline with its own report, newest first. */
  baselines: NumberedBaseline[];
  /** Lock and unlock events, newest first. */
  events: WeekLockEvent[];
}

/** One placement sent to `POST …/draft/confirm`, with the version the Planner saw. */
export interface ConfirmPlacement {
  work_order_id: string;
  version: number;
  day: string;
  shift_id: string;
  crew_id: string | null;
  lead_id: string | null;
  scheduled_start_time: string | null;
}

export interface DraftRowRefusal {
  work_order_id: string;
  reason: string;
}

export type WeekError =
  | {
      error: "not_found" | "role_refused" | "bad_request" | "reason_required";
    }
  | { error: "draft_invalid" | "recovery_taken"; rows: DraftRowRefusal[] };

export type WeekFailure = api.Failure<WeekError>;
export type WeekResult<T> = api.Result<T, WeekError>;

/** Hum's draft: the placements it proposed and the PMs it held, or why there is none. */
export type DraftAnswer =
  | {
      placements: DraftPlacement[];
      held_pms: HeldPm[];
      /** Rows of the provider's answer Hum couldn't use (#1799). */
      rejected: RejectedPlacements;
    }
  | { placements: null; reason: "ai_off" | "unavailable" }
  | {
      placements: null;
      reason: "all_rejected";
      rejected: RejectedPlacements;
    };

export interface WeekApi {
  week(siteId: string, weekStart: string): Promise<WeekResult<WeekView>>;
  /** The week's PM work orders with their due points and windows (#533). */
  pms(siteId: string, weekStart: string): Promise<WeekResult<WeekPm[]>>;
  /** People on two jobs at once, and parts several jobs want (#1704). */
  conflicts(
    siteId: string,
    weekStart: string,
  ): Promise<WeekResult<WeekConflicts>>;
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
  ): Promise<WeekResult<DraftConfirmed>>;
  /** Open PM work in priority order, with on-time slots or why it has none (#1265). */
  recoveryPlan(
    siteId: string,
    weekStart: string,
    signal?: AbortSignal,
  ): Promise<WeekResult<PmRecoverySuggestion>>;
  /** Schedules the reviewed plan, with the reason a locked week records; Hum checks every on-time rule again. */
  confirmRecovery(
    siteId: string,
    weekStart: string,
    placements: readonly ConfirmPlacement[],
    reason: string | null,
  ): Promise<WeekResult<DraftConfirmed>>;
}

interface DraftConfirmed {
  scheduled: number;
  left_in_backlog: number;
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
  if (
    (body.error === "draft_invalid" || body.error === "recovery_taken") &&
    Array.isArray(body.rows)
  )
    return {
      error: body.error,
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

function reportOf(body: unknown): WeekReport {
  if (!isObject(body) || !Array.isArray(body.breakIn))
    throw new SessionViewError("answer is not a week report");
  const breakIn = body.breakIn.map((row): WeekReport["breakIn"][number] => {
    if (
      !isObject(row) ||
      typeof row.work_order_id !== "string" ||
      (row.why !== "added" && row.why !== "worked")
    )
      throw new SessionViewError("answer is not a week report");
    return { work_order_id: row.work_order_id, why: row.why };
  });
  return {
    baselineCount: count(body.baselineCount),
    completedCount: count(body.completedCount),
    compliance: body.compliance === null ? null : count(body.compliance),
    complianceText:
      typeof body.complianceText === "string" ? body.complianceText : "",
    breakIn,
    breakInCount: count(body.breakInCount),
    breakInWorkedCount: count(body.breakInWorkedCount),
    breakInWorkedMs: count(body.breakInWorkedMs),
  };
}

function numberedBaselineOf(body: unknown): NumberedBaseline {
  if (!isObject(body))
    throw new SessionViewError("answer is not a numbered baseline");
  const baseline = weekBaselineOf(body.baseline);
  const number = count(body.number);
  if (!baseline || number === 0)
    throw new SessionViewError("answer is not a numbered baseline");
  return { number, baseline, report: reportOf(body.report) };
}

function weekViewOf(body: unknown): WeekView {
  if (
    !isObject(body) ||
    !Array.isArray(body.changes) ||
    !Array.isArray(body.baselines) ||
    !Array.isArray(body.events)
  )
    throw new SessionViewError("answer is not a week");
  const week = body.week === null ? null : plannerWeekLockOf(body.week);
  const baselines = body.baselines.map(numberedBaselineOf);
  const changes: (WeekScheduleChange | null)[] =
    body.changes.map(weekScheduleChangeOf);
  const events: (WeekLockEvent | null)[] = body.events.map(weekLockEventOf);
  if (
    (body.week !== null && !week) ||
    !changes.every((change) => change !== null) ||
    !events.every((event) => event !== null)
  )
    throw new SessionViewError("answer is not a week");
  return {
    week,
    baseline: baselines[0]?.baseline ?? null,
    changes,
    report: baselines[0]?.report ?? null,
    baselines,
    events,
  };
}

/** The proposal's rows as placements: the page previews them again on its own week. */
function draftAnswerOf(body: unknown): DraftAnswer {
  if (!isObject(body)) throw new SessionViewError("answer is not a draft");
  const rejected = rejectedPlacementsOf(body.rejected_placements);
  if (!rejected) throw new SessionViewError("answer is not a draft");
  if (body.proposal === null && body.reason === "all_rejected")
    return { placements: null, reason: "all_rejected", rejected };
  if (body.proposal === null)
    return {
      placements: null,
      reason: body.reason === "ai_off" ? "ai_off" : "unavailable",
    };
  const proposal = body.proposal;
  if (!isObject(proposal) || !Array.isArray(proposal.rows))
    throw new SessionViewError("answer is not a draft");
  const placements = proposal.rows.map((row) => {
    if (!isObject(row) || !isObject(row.order))
      throw new SessionViewError("answer is not a draft row");
    const placement = draftPlacementOf({
      work_order_id: row.order.id,
      day: row.day,
      shift_id: row.shift_id,
      crew_id: row.crew_id,
      reason: row.reason,
    });
    const { lead_id, start_time } = row;
    if (
      !placement ||
      (lead_id !== null && typeof lead_id !== "string") ||
      (start_time !== null && !isClock(start_time))
    )
      throw new SessionViewError("answer is not a draft row");
    return { ...placement, lead_id, start_time };
  });
  const held_pms = heldPmsOf(body.held_pms);
  if (!held_pms) throw new SessionViewError("answer is not a draft");
  return { placements, held_pms, rejected };
}

function confirmedOf(body: unknown): DraftConfirmed {
  if (!isObject(body))
    throw new SessionViewError("answer is not a confirmation");
  return {
    scheduled: count(body.scheduled),
    left_in_backlog: count(body.left_in_backlog),
  };
}

function weekPmsOf(body: unknown): WeekPm[] {
  const pms = weekPmsAnswerOf(body);
  if (!pms) throw new SessionViewError("answer is not the week's PMs");
  return pms;
}

function weekConflictsOf(body: unknown): WeekConflicts {
  const conflicts = weekConflictsAnswerOf(body);
  if (!conflicts)
    throw new SessionViewError("answer is not the week's conflicts");
  return conflicts;
}

/** Locked weeks and Draft week (#175), online only: none of these queue. */
export function createWeekApi(fetchImpl: api.Fetch = api.humFetch): WeekApi {
  const call = api.createCaller(fetchImpl, weekErrorOf);
  const path = (siteId: string, weekStart: string) =>
    `/api/sites/${encodeURIComponent(siteId)}/weeks/${encodeURIComponent(weekStart)}`;
  return {
    week: (siteId, weekStart) =>
      call(path(siteId, weekStart), { method: "GET" }, weekViewOf),
    pms: (siteId, weekStart) =>
      call(`${path(siteId, weekStart)}/pms`, { method: "GET" }, weekPmsOf),
    conflicts: (siteId, weekStart) =>
      call(
        `${path(siteId, weekStart)}/conflicts`,
        { method: "GET" },
        weekConflictsOf,
      ),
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
        confirmedOf,
      ),
    recoveryPlan: (siteId, weekStart, signal) =>
      call(
        `${path(siteId, weekStart)}/recovery-plan`,
        { method: "GET", ...(signal ? { signal } : {}) },
        parsePmRecoverySuggestion,
      ),
    confirmRecovery: (siteId, weekStart, placements, reason) =>
      call(
        `${path(siteId, weekStart)}/recovery-plan/confirm`,
        { method: "POST", body: { placements, reason } },
        confirmedOf,
      ),
  };
}
