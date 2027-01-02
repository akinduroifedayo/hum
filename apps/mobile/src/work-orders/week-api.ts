import {
  type DraftPlacement,
  draftPlacementOf,
  type HeldPm,
  heldPmsOf,
  type NumberedBaseline,
  type PlanChanges,
  type PmRecoverySuggestion,
  parsePmRecoverySuggestion,
  plannerWeekLockOf,
  type RejectedPlacements,
  rejectedPlacementsOf,
  type WeekConflicts,
  type WeekPm,
  type WeekReport,
  weekBaselineOf,
  weekConflictsAnswerOf,
  weekLockEventOf,
  weekPmsAnswerOf,
  weekScheduleChangeOf,
} from "@hum/session";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";
import type { WeekAnswer } from "./week-lock.ts";

/**
 * The online-only week calls (#175): lock, unlock, Draft week and its
 * confirm, a move in a locked week with its reason, and the week's PMs
 * (#533). None of them queues; with no connection the screen hides them.
 */

export type WeekError =
  | { error: "draft_invalid" | "recovery_taken"; rows: DraftRowRefusal[] }
  | { error: string };

export interface DraftRowRefusal {
  work_order_id: string;
  reason: string;
}

export interface ConfirmPlacement {
  work_order_id: string;
  version: number;
  day: string;
  shift_id: string;
  crew_id: string | null;
  lead_id?: string | null;
  scheduled_start_time?: string | null;
}

export type DraftAnswer =
  | {
      kind: "placements";
      placements: DraftPlacement[];
      /** PMs Hum left in the backlog, and why (#533). */
      held: HeldPm[];
      /** Rows of the provider's answer Hum couldn't use (#1799). */
      rejected: RejectedPlacements;
    }
  | { kind: "all_rejected"; rejected: RejectedPlacements }
  | { kind: "ai_off" }
  | { kind: "unavailable" };

export interface WeekApi {
  /** The week's PMs as Hum reads them (#533), for the phone to show and keep. */
  pms(weekStart: string): Promise<Answer<WeekPm[], WeekError>>;
  /** People on two jobs at once, and parts several jobs want (#1704). */
  conflicts(weekStart: string): Promise<Answer<WeekConflicts, WeekError>>;
  lock(weekStart: string): Promise<Answer<WeekAnswer, WeekError>>;
  unlock(
    weekStart: string,
    reason: string,
  ): Promise<Answer<WeekAnswer, WeekError>>;
  draftAvailable(weekStart: string): Promise<Answer<boolean, WeekError>>;
  draft(weekStart: string): Promise<Answer<DraftAnswer, WeekError>>;
  confirm(
    weekStart: string,
    placements: readonly ConfirmPlacement[],
  ): Promise<Answer<{ scheduled: number; left_in_backlog: number }, WeekError>>;
  /** Open PM work in priority order, with on-time slots or why it has none (#1265). */
  recoveryPlan(
    weekStart: string,
  ): Promise<Answer<PmRecoverySuggestion, WeekError>>;
  /** Schedules the reviewed plan, with the reason a locked week records; Hum checks every on-time rule again. */
  confirmRecovery(
    weekStart: string,
    placements: readonly ConfirmPlacement[],
    reason: string | null,
  ): Promise<Answer<{ scheduled: number; left_in_backlog: number }, WeekError>>;
  /** A plan change with the reason a locked week records (`PATCH /api/work-orders/:id`). */
  move(
    workOrderId: string,
    changes: PlanChanges,
    reason: string,
  ): Promise<Answer<unknown, WeekError>>;
  /** Planned to Scheduled once the move is saved. */
  schedule(workOrderId: string): Promise<Answer<unknown, WeekError>>;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export function parseWeekError(body: unknown): WeekError | null {
  if (!isRecord(body) || typeof body.error !== "string") return null;
  if (
    (body.error === "draft_invalid" || body.error === "recovery_taken") &&
    Array.isArray(body.rows)
  )
    return {
      error: body.error,
      rows: body.rows.flatMap((r) =>
        isRecord(r) &&
        typeof r.work_order_id === "string" &&
        typeof r.reason === "string"
          ? [{ work_order_id: r.work_order_id, reason: r.reason }]
          : [],
      ),
    };
  return { error: body.error };
}

function parseReport(value: unknown): WeekReport {
  if (
    !isRecord(value) ||
    typeof value.baselineCount !== "number" ||
    typeof value.completedCount !== "number" ||
    !(value.compliance === null || typeof value.compliance === "number") ||
    typeof value.complianceText !== "string" ||
    typeof value.breakInCount !== "number" ||
    typeof value.breakInWorkedCount !== "number" ||
    typeof value.breakInWorkedMs !== "number" ||
    !Array.isArray(value.breakIn)
  )
    throw new Error("not a week report");
  const breakIn = value.breakIn.map((item): WeekReport["breakIn"][number] => {
    if (
      !isRecord(item) ||
      typeof item.work_order_id !== "string" ||
      (item.why !== "added" && item.why !== "worked")
    )
      throw new Error("not a break-in work order");
    return { work_order_id: item.work_order_id, why: item.why };
  });
  return {
    baselineCount: value.baselineCount,
    completedCount: value.completedCount,
    compliance: value.compliance,
    complianceText: value.complianceText,
    breakInCount: value.breakInCount,
    breakInWorkedCount: value.breakInWorkedCount,
    breakInWorkedMs: value.breakInWorkedMs,
    breakIn,
  };
}

export function parseWeekAnswer(body: unknown): WeekAnswer {
  if (
    !isRecord(body) ||
    !Array.isArray(body.baselines) ||
    !Array.isArray(body.changes) ||
    !Array.isArray(body.events)
  )
    throw new Error("not a week");
  const week = body.week === null ? null : plannerWeekLockOf(body.week);
  if (body.week !== null && !week) throw new Error("not a week");
  return {
    week,
    baselines: body.baselines.map((row): NumberedBaseline => {
      if (!isRecord(row) || typeof row.number !== "number")
        throw new Error("not a numbered baseline");
      const baseline = weekBaselineOf(row.baseline);
      if (!baseline) throw new Error("not a baseline");
      return { number: row.number, baseline, report: parseReport(row.report) };
    }),
    changes: body.changes.map(weekScheduleChangeOf).filter((c) => c !== null),
    events: body.events.map(weekLockEventOf).filter((e) => e !== null),
  };
}

/**
 * The server's proposal, read as placements: the phone builds its own
 * `Proposal` from them over the work orders it holds, so the previews and
 * every later edit come from one place.
 */
export function parseDraft(body: unknown): DraftAnswer {
  if (!isRecord(body)) throw new Error("not a draft");
  const rejected = rejectedPlacementsOf(body.rejected_placements);
  if (!rejected) throw new Error("not a draft");
  if (body.proposal === null && body.reason === "all_rejected")
    return { kind: "all_rejected", rejected };
  if (body.proposal === null)
    return body.reason === "ai_off"
      ? { kind: "ai_off" }
      : { kind: "unavailable" };
  const proposal = body.proposal;
  if (!isRecord(proposal) || !Array.isArray(proposal.rows))
    throw new Error("not a draft");
  const placements = proposal.rows.map((row) => {
    const placement =
      isRecord(row) && isRecord(row.order)
        ? draftPlacementOf({ ...row, work_order_id: row.order.id })
        : null;
    if (!placement) throw new Error("not a draft row");
    return placement;
  });
  const held = heldPmsOf(body.held_pms);
  if (!held) throw new Error("not a draft");
  return { kind: "placements", placements, held, rejected };
}

function parseWeekPms(body: unknown): WeekPm[] {
  const pms = weekPmsAnswerOf(body);
  if (!pms) throw new Error("not the week's PMs");
  return pms;
}

function parseConflicts(body: unknown): WeekConflicts {
  const conflicts = weekConflictsAnswerOf(body);
  if (!conflicts) throw new Error("not the week's conflicts");
  return conflicts;
}

function parseAvailable(body: unknown): boolean {
  if (!isRecord(body) || typeof body.available !== "boolean")
    throw new Error("not an answer");
  return body.available;
}

function parseConfirmed(body: unknown): {
  scheduled: number;
  left_in_backlog: number;
} {
  if (
    !isRecord(body) ||
    typeof body.scheduled !== "number" ||
    typeof body.left_in_backlog !== "number"
  )
    throw new Error("not an answer");
  return { scheduled: body.scheduled, left_in_backlog: body.left_in_backlog };
}

export function weekApi(
  baseUrl: string,
  token: string,
  siteId: string,
  options: ApiOptions = {},
): WeekApi {
  const call = apiCaller(baseUrl, parseWeekError, options);
  const week = (weekStart: string) =>
    `/api/sites/${encodeURIComponent(siteId)}/weeks/${encodeURIComponent(weekStart)}`;
  const order = (id: string) => `/api/work-orders/${encodeURIComponent(id)}`;
  return {
    conflicts: (weekStart) =>
      call(
        `${week(weekStart)}/conflicts`,
        { method: "GET", secret: true, token },
        parseConflicts,
      ),
    pms: (weekStart) =>
      call(
        `${week(weekStart)}/pms`,
        { method: "GET", secret: true, token },
        parseWeekPms,
      ),
    // The CSRF guard refuses a write with no body, so these send `{}`.
    lock: (weekStart) =>
      call(
        `${week(weekStart)}/lock`,
        { method: "POST", secret: true, token, body: {} },
        parseWeekAnswer,
      ),
    unlock: (weekStart, reason) =>
      call(
        `${week(weekStart)}/unlock`,
        { method: "POST", secret: true, token, body: { reason } },
        parseWeekAnswer,
      ),
    draftAvailable: (weekStart) =>
      call(
        `${week(weekStart)}/draft`,
        { method: "GET", secret: true, token },
        parseAvailable,
      ),
    draft: (weekStart) =>
      call(
        `${week(weekStart)}/draft`,
        { method: "POST", secret: true, token, body: {} },
        parseDraft,
      ),
    confirm: (weekStart, placements) =>
      call(
        `${week(weekStart)}/draft/confirm`,
        { method: "POST", secret: true, token, body: { placements } },
        parseConfirmed,
      ),
    recoveryPlan: (weekStart) =>
      call(
        `${week(weekStart)}/recovery-plan`,
        { method: "GET", secret: true, token },
        parsePmRecoverySuggestion,
      ),
    confirmRecovery: (weekStart, placements, reason) =>
      call(
        `${week(weekStart)}/recovery-plan/confirm`,
        { method: "POST", secret: true, token, body: { placements, reason } },
        parseConfirmed,
      ),
    move: (id, changes, reason) =>
      call(
        order(id),
        { method: "PATCH", secret: true, token, body: { ...changes, reason } },
        (body) => body,
      ),
    schedule: (id) =>
      call(
        `${order(id)}/schedule`,
        { method: "POST", secret: true, token, body: { from: "planned" } },
        (body) => body,
      ),
  };
}
