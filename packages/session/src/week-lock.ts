import { t } from "@hum/i18n/session";
import { isObject } from "./parse.ts";
import { can, type Role } from "./roles.ts";
import { addDays, isDay, siteToday } from "./schedule.ts";
import { siteInstantOf } from "./sites.ts";
import {
  timeSheet,
  type WorkOrderHold,
  type WorkOrderTime,
} from "./work-order-time.ts";
import { shownAt, type WorkOrder, type WorkOrderEvent } from "./work-orders.ts";

/**
 * Locked weeks (#175; WO rules 17 and 18, glossary "Locked week",
 * "Schedule compliance", "Break-in work"). A Planner locks a site's week,
 * which keeps a baseline of the work scheduled in it then. Hum reports the
 * week against its latest baseline. Later changes are allowed and recorded,
 * and a locked week never makes an offline entry late.
 */

/** A site's week once it was first locked (`planner_week`). */
export interface PlannerWeekLock {
  id: string;
  site_id: string;
  week_start: string;
  locked: boolean;
  /** The latest baseline: the last lock's, kept through an unlock. */
  baseline_id: string;
  locked_at: string;
  locked_by: string;
  locked_by_name: string;
  /** Set while the week is unlocked, all four together. */
  unlocked_at: string | null;
  unlocked_by: string | null;
  unlocked_by_name: string | null;
  unlock_reason: string | null;
  version: number;
}

/** One work order as the week's plan held it at the lock. */
export interface WeekBaselineEntry {
  work_order_id: string;
  code: string;
  title: string;
  day: string;
  shift_id: string | null;
  crew_id: string | null;
  lead_id: string | null;
  hours: number | null;
}

/** What a week's plan held when it was locked (`planner_week_baseline`). Never changes. */
export interface WeekBaseline {
  id: string;
  site_id: string;
  week_start: string;
  entries: WeekBaselineEntry[];
  locked_by_name: string;
  created_by: string;
  created_at: string;
}

/** A work order's placement before and after a change in a locked week (`planner_week_change`). */
export interface WeekScheduleChange {
  id: string;
  site_id: string;
  week_start: string;
  work_order_id: string;
  from_day: string | null;
  from_shift_id: string | null;
  from_crew_id: string | null;
  from_lead_id: string | null;
  to_day: string | null;
  to_shift_id: string | null;
  to_crew_id: string | null;
  to_lead_id: string | null;
  reason: string | null;
  actor_name: string;
  made_at: string | null;
  made_offline: boolean;
  created_by: string;
  created_at: string;
}

/** A lock or an unlock of a week (`planner_week_event`). Never changes. */
export interface WeekLockEvent {
  id: string;
  site_id: string;
  week_start: string;
  kind: "locked" | "unlocked";
  /** The baseline the lock made, or the one the unlock kept. */
  baseline_id: string;
  /** The unlock's reason; null for a lock. */
  reason: string | null;
  actor_name: string;
  created_by: string;
  /** When the week was locked or unlocked. */
  created_at: string;
}

export const MAX_UNLOCK_REASON_LENGTH = 500;

/**
 * The plan fields whose change a locked week records, with its reason
 * (`hum_planner_week_change`).
 */
export const placementFields = [
  "scheduled_day",
  "scheduled_shift_id",
  "crew_id",
  "lead_id",
] as const;

export function mayLockWeek(roles: readonly Role[]): boolean {
  return roles.some((r) => can(r, "lockWeek"));
}

/** A Monday as `YYYY-MM-DD`: the only day a week starts. */
/** The trimmed reason to unlock, or null when it is blank or too long. */
export function unlockReasonOf(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const reason = value.trim();
  return reason !== "" && [...reason].length <= MAX_UNLOCK_REASON_LENGTH
    ? reason
    : null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (v: unknown): string | null => (typeof v === "string" ? v : null);
const id = (v: unknown): string | null =>
  typeof v === "string" && UUID.test(v) ? v.toLowerCase() : null;
const time = (v: unknown): string | null => {
  if (v instanceof Date) return v.toISOString();
  return typeof v === "string" && !Number.isNaN(Date.parse(v))
    ? new Date(v).toISOString()
    : null;
};
const day = (v: unknown): string | null => (isDay(v) ? v : null);
const hours = (v: unknown): number | null => {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};
/** An optional value: null when absent, undefined when present but malformed. */
const optional = <T>(v: unknown, read: (v: unknown) => T | null) =>
  v === null || v === undefined ? null : (read(v) ?? undefined);

export function plannerWeekLockOf(row: unknown): PlannerWeekLock | null {
  if (!isObject(row)) return null;
  const week = {
    id: id(row.id),
    site_id: id(row.site_id),
    week_start: day(row.week_start),
    baseline_id: id(row.baseline_id),
    locked_at: time(row.locked_at),
    locked_by: text(row.locked_by),
    locked_by_name: text(row.locked_by_name),
  };
  const unlock = {
    unlocked_at: optional(row.unlocked_at, time),
    unlocked_by: optional(row.unlocked_by, text),
    unlocked_by_name: optional(row.unlocked_by_name, text),
    unlock_reason: optional(row.unlock_reason, text),
  };
  if (
    Object.values(week).some((v) => v === null) ||
    Object.values(unlock).some((v) => v === undefined) ||
    typeof row.locked !== "boolean" ||
    typeof row.version !== "number" ||
    Object.values(unlock).some((v) => (v === null) !== row.locked)
  )
    return null;
  return {
    ...(week as { [K in keyof typeof week]: string }),
    ...(unlock as { [K in keyof typeof unlock]: string | null }),
    locked: row.locked,
    version: row.version,
  };
}

function baselineEntryOf(entry: unknown): WeekBaselineEntry | null {
  if (!isObject(entry)) return null;
  const fixed = {
    work_order_id: id(entry.work_order_id),
    code: text(entry.code),
    title: text(entry.title),
    day: day(entry.day),
  };
  const placed = {
    shift_id: optional(entry.shift_id, id),
    crew_id: optional(entry.crew_id, id),
    lead_id: optional(entry.lead_id, id),
    hours: optional(entry.hours, hours),
  };
  if (
    Object.values(fixed).some((v) => v === null) ||
    Object.values(placed).some((v) => v === undefined)
  )
    return null;
  return {
    ...(fixed as { [K in keyof typeof fixed]: string }),
    shift_id: placed.shift_id ?? null,
    crew_id: placed.crew_id ?? null,
    lead_id: placed.lead_id ?? null,
    hours: placed.hours ?? null,
  };
}

export function weekBaselineOf(row: unknown): WeekBaseline | null {
  if (!isObject(row) || !Array.isArray(row.entries)) return null;
  const entries = row.entries.map(baselineEntryOf);
  const fields = {
    id: id(row.id),
    site_id: id(row.site_id),
    week_start: day(row.week_start),
    locked_by_name: text(row.locked_by_name),
    created_by: text(row.created_by),
    created_at: time(row.created_at),
  };
  if (
    Object.values(fields).some((v) => v === null) ||
    entries.some((e) => e === null)
  )
    return null;
  return {
    ...(fields as { [K in keyof typeof fields]: string }),
    entries: entries as WeekBaselineEntry[],
  };
}

export function weekScheduleChangeOf(row: unknown): WeekScheduleChange | null {
  if (!isObject(row)) return null;
  const fixed = {
    id: id(row.id),
    site_id: id(row.site_id),
    week_start: day(row.week_start),
    work_order_id: id(row.work_order_id),
    actor_name: text(row.actor_name),
    created_by: text(row.created_by),
    created_at: time(row.created_at),
  };
  const placed = {
    from_day: optional(row.from_day, day),
    from_shift_id: optional(row.from_shift_id, id),
    from_crew_id: optional(row.from_crew_id, id),
    from_lead_id: optional(row.from_lead_id, id),
    to_day: optional(row.to_day, day),
    to_shift_id: optional(row.to_shift_id, id),
    to_crew_id: optional(row.to_crew_id, id),
    to_lead_id: optional(row.to_lead_id, id),
    reason: optional(row.reason, text),
    made_at: optional(row.made_at, time),
  };
  if (
    Object.values(fixed).some((v) => v === null) ||
    Object.values(placed).some((v) => v === undefined) ||
    typeof row.made_offline !== "boolean"
  )
    return null;
  return {
    ...(fixed as { [K in keyof typeof fixed]: string }),
    ...(placed as { [K in keyof typeof placed]: string | null }),
    made_offline: row.made_offline,
  };
}

export function weekLockEventOf(row: unknown): WeekLockEvent | null {
  if (!isObject(row)) return null;
  const fields = {
    id: id(row.id),
    site_id: id(row.site_id),
    week_start: day(row.week_start),
    baseline_id: id(row.baseline_id),
    actor_name: text(row.actor_name),
    created_by: text(row.created_by),
    created_at: time(row.created_at),
  };
  const reason = optional(row.reason, text);
  if (
    Object.values(fields).some((v) => v === null) ||
    (row.kind !== "locked" && row.kind !== "unlocked") ||
    reason === undefined ||
    (reason === null) !== (row.kind === "locked")
  )
    return null;
  return {
    ...(fields as { [K in keyof typeof fields]: string }),
    kind: row.kind,
    reason,
  };
}

export type BreakInWhy = "added" | "worked";

export interface WeekReport {
  baselineCount: number;
  completedCount: number;
  /** Percent of the baseline completed in the week, rounded down to a whole number; null for an empty baseline. */
  compliance: number | null;
  /** `4 of 5 · 80%`, or `No work in the plan`. */
  complianceText: string;
  breakIn: Array<{ work_order_id: string; why: BreakInWhy }>;
  breakInCount: number;
  /** Work orders outside the baseline that started or have recorded work this week. */
  breakInWorkedCount: number;
  /** Recorded, finished work intervals outside the baseline, clipped to the week. */
  breakInWorkedMs: number;
}

export interface WeekReportInput {
  weekStart: string;
  /** The site's time zone: the week is its seven local days. */
  timeZone: string;
  baseline: WeekBaseline | null;
  orders: ReadonlyArray<Pick<WorkOrder, "id" | "status" | "scheduled_day">>;
  events: ReadonlyArray<
    Pick<
      WorkOrderEvent,
      "work_order_id" | "to_status" | "made_at" | "created_at"
    >
  >;
  times: readonly WorkOrderTime[];
  holds?: readonly WorkOrderHold[];
}

/** Start inclusive, end exclusive, in the site's calendar rather than UTC. */
export function siteWeekBounds(weekStart: string, timeZone: string) {
  const midnight = (day: string): string => {
    const at = siteInstantOf(`${day}T00:00`, timeZone);
    if (at !== null) return at;
    // When midnight repeats or is skipped, take the first instant of the day.
    let before = Date.parse(`${addDays(day, -1)}T00:00:00Z`);
    let after = Date.parse(`${addDays(day, 2)}T00:00:00Z`);
    while (after - before > 1) {
      const middle = Math.floor((before + after) / 2);
      if (siteToday(new Date(middle), timeZone) < day) before = middle;
      else after = middle;
    }
    return new Date(after).toISOString();
  };
  return {
    start: midnight(weekStart),
    end: midnight(addDays(weekStart, 7)),
  };
}

function byOrder<T extends { work_order_id: string }>(
  rows: readonly T[],
): Map<string, T[]> {
  const grouped = new Map<string, T[]>();
  for (const row of rows) {
    const group = grouped.get(row.work_order_id);
    if (group) group.push(row);
    else grouped.set(row.work_order_id, [row]);
  }
  return grouped;
}

function recordedWorkInWeek(
  times: readonly WorkOrderTime[],
  holds: readonly WorkOrderHold[],
  weekStart: string,
  timeZone: string,
): Map<string, number> {
  const worked = new Map<string, number>();
  if (times.length === 0) return worked;
  const { start, end } = siteWeekBounds(weekStart, timeZone);
  const from = Date.parse(start);
  const to = Date.parse(end);
  const holdsByOrder = byOrder(holds);
  for (const [order, entries] of byOrder(times)) {
    const sheet = timeSheet(entries, holdsByOrder.get(order) ?? [], end);
    let duration = 0;
    for (const { intervals } of sheet.people)
      for (const interval of intervals) {
        if (interval.ended_at === null) continue;
        duration += Math.max(
          0,
          Math.min(to, Date.parse(interval.ended_at)) -
            Math.max(from, Date.parse(interval.started_at)),
        );
      }
    if (duration > 0) worked.set(order, duration);
  }
  return worked;
}

export const NO_WORK_IN_PLAN = t("session.week-lock.NO_WORK_IN_PLAN");

/**
 * Schedule compliance and Break-in work for a week, against its latest
 * baseline; null before its first lock. A baseline work order counts as
 * completed when its first move into Complete or Closed falls within the
 * week. Break-in work is any other work order, Cancelled ones aside, now
 * scheduled in the week (`added`) or with a start or recorded interval in
 * it (`worked`). A moment is the device's time unless it is later than Hum's
 * receipt (Foundation rule 13), read in the site's time zone. Only finished
 * intervals contribute hours.
 */
export function weekReport({
  weekStart,
  timeZone,
  baseline,
  orders,
  events,
  times,
  holds = [],
}: WeekReportInput): WeekReport | null {
  if (!baseline) return null;
  const weekEnd = addDays(weekStart, 6);
  const inDays = (day: string | null) =>
    day !== null && day >= weekStart && day <= weekEnd;
  const inWeek = (moment: string) =>
    inDays(siteToday(new Date(moment), timeZone));

  const planned = new Set(baseline.entries.map((e) => e.work_order_id));
  const firstCompletion = new Map<string, string>();
  for (const event of events) {
    if (event.to_status !== "complete" && event.to_status !== "closed")
      continue;
    const at = shownAt(event);
    const earlier = firstCompletion.get(event.work_order_id);
    if (earlier === undefined || at < earlier)
      firstCompletion.set(event.work_order_id, at);
  }
  const completedCount = [...planned].filter((orderId) => {
    const at = firstCompletion.get(orderId);
    return at !== undefined && inWeek(at);
  }).length;

  const started = new Set<string>();
  for (const event of events)
    if (event.to_status === "in_progress" && inWeek(shownAt(event)))
      started.add(event.work_order_id);
  for (const entry of times)
    if (
      entry.kind === "start" &&
      entry.started_at !== null &&
      inWeek(
        shownAt({ made_at: entry.started_at, created_at: entry.created_at }),
      )
    )
      started.add(entry.work_order_id);

  const recorded = recordedWorkInWeek(times, holds, weekStart, timeZone);
  const breakIn: WeekReport["breakIn"] = [];
  let breakInWorkedCount = 0;
  let breakInWorkedMs = 0;
  for (const order of orders) {
    if (planned.has(order.id) || order.status === "cancelled") continue;
    const duration = recorded.get(order.id) ?? 0;
    const worked = started.has(order.id) || duration > 0;
    if (inDays(order.scheduled_day))
      breakIn.push({ work_order_id: order.id, why: "added" });
    else if (worked) breakIn.push({ work_order_id: order.id, why: "worked" });
    if (worked) breakInWorkedCount += 1;
    breakInWorkedMs += duration;
  }

  const baselineCount = planned.size;
  const compliance =
    baselineCount === 0
      ? null
      : Math.floor((completedCount * 100) / baselineCount);
  return {
    baselineCount,
    completedCount,
    compliance,
    complianceText:
      compliance === null
        ? NO_WORK_IN_PLAN
        : t("session.week-lock.weekReport.complianceText", {
            completedCount,
            baselineCount,
            compliance,
          }),
    breakIn,
    breakInCount: breakIn.length,
    breakInWorkedCount,
    breakInWorkedMs,
  };
}

/** A baseline of the week with its place in lock order and its report. */
export interface NumberedBaseline {
  /** 1 for the week's first lock, counting up with each relock. */
  number: number;
  baseline: WeekBaseline;
  report: WeekReport;
}

/** A change or a lock event, with the number of the baseline in force then. */
export type WeekHistoryItem = { baseline: number } & (
  | { kind: "change"; change: WeekScheduleChange }
  | { kind: "event"; event: WeekLockEvent }
);

export interface WeekHistory {
  /** Newest first: the first is the current baseline. */
  baselines: NumberedBaseline[];
  /** Changes and lock events, newest first. */
  items: WeekHistoryItem[];
}

export interface WeekTimelineInput {
  baselines: readonly WeekBaseline[];
  events: readonly WeekLockEvent[];
  changes: readonly WeekScheduleChange[];
}

const inLockOrder = (baselines: readonly WeekBaseline[]) =>
  [...baselines].sort((a, b) => a.created_at.localeCompare(b.created_at));

/**
 * The week's changes and lock events, newest first, each under the baseline
 * in force when it happened: the last one made by then. A lock's event is
 * under the baseline it made, and an unlock's under the one it kept.
 */
export function weekTimeline({
  baselines,
  events,
  changes,
}: WeekTimelineInput): WeekHistoryItem[] {
  const made = inLockOrder(baselines).map((b) => b.created_at);
  const under = (at: string) => made.findLastIndex((m) => m <= at) + 1;
  const at = (item: WeekHistoryItem) =>
    item.kind === "change" ? item.change.created_at : item.event.created_at;
  const items: WeekHistoryItem[] = [
    ...changes.map((change) => ({
      kind: "change" as const,
      baseline: under(change.created_at),
      change,
    })),
    ...events.map((event) => ({
      kind: "event" as const,
      baseline: under(event.created_at),
      event,
    })),
  ];
  return items.sort((a, b) => at(b).localeCompare(at(a)));
}

/**
 * Every baseline of a week, numbered in lock order and newest first, each
 * with its own report (`weekReport` against that baseline), and the week's
 * timeline (`weekTimeline`).
 */
export function weekHistory({
  report,
  ...timeline
}: WeekTimelineInput & {
  report: Omit<WeekReportInput, "baseline">;
}): WeekHistory {
  return {
    baselines: inLockOrder(timeline.baselines)
      .map((baseline, i) => ({
        number: i + 1,
        baseline,
        report: weekReport({ ...report, baseline }) as WeekReport,
      }))
      .reverse(),
    items: weekTimeline(timeline),
  };
}
