import {
  type DraftPlacement,
  type PlanChanges,
  plannerWeekLockOf,
  type WeekScheduleChange,
  weekBaselineOf,
  weekDraftOf,
  weekScheduleChangeOf,
} from "@hum/session";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";
import type { WeekAnswer } from "./week-lock.ts";

/**
 * The online-only week calls (#175): lock, unlock, Draft week and its
 * confirm, and a move in a locked week with its reason. None of them
 * queues; with no connection the screen hides them.
 */

export type WeekError =
  | { error: "draft_invalid"; rows: DraftRowRefusal[] }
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
}

export type DraftAnswer =
  | { kind: "placements"; placements: DraftPlacement[] }
  | { kind: "ai_off" }
  | { kind: "unavailable" };

export interface WeekApi {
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
  if (body.error === "draft_invalid" && Array.isArray(body.rows))
    return {
      error: "draft_invalid",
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

export function parseWeekAnswer(body: unknown): WeekAnswer {
  if (!isRecord(body) || !Array.isArray(body.changes))
    throw new Error("not a week");
  const week = body.week === null ? null : plannerWeekLockOf(body.week);
  const baseline =
    body.baseline === null ? null : weekBaselineOf(body.baseline);
  if ((body.week !== null && !week) || (body.baseline !== null && !baseline))
    throw new Error("not a week");
  return {
    week,
    baseline,
    changes: body.changes
      .map(weekScheduleChangeOf)
      .filter((c): c is WeekScheduleChange => c !== null),
  };
}

/**
 * The server's proposal, read as placements: the phone builds its own
 * `Proposal` from them over the work orders it holds, so the previews and
 * every later edit come from one place.
 */
export function parseDraft(body: unknown): DraftAnswer {
  if (!isRecord(body)) throw new Error("not a draft");
  if (body.proposal === null)
    return body.reason === "ai_off"
      ? { kind: "ai_off" }
      : { kind: "unavailable" };
  const proposal = body.proposal;
  if (!isRecord(proposal) || !Array.isArray(proposal.rows))
    throw new Error("not a draft");
  const placements = weekDraftOf({
    placements: proposal.rows.map((row) =>
      isRecord(row) && isRecord(row.order)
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
  if (!placements) throw new Error("not a draft");
  return { kind: "placements", placements };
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
