import type { Role } from "./roles.ts";
import { mayHere, type Session } from "./sample-session.ts";
import {
  addDays,
  isAssignedTo,
  isOvernight,
  isShiftWorkingOn,
  MAX_CYCLE_DAYS,
  type SiteCrew,
  type SiteShift,
  siteToday,
  type WorkOrderPlan,
} from "./schedule.ts";
import { siteClock } from "./sites.ts";
import { shownAt, type WorkOrder } from "./work-orders.ts";

/**
 * The technician's list for today (#161, story 10; DESIGN.md #145 Day list
 * A; the product lead's calls on #161): the work in progress on top, then
 * what's up next by priority (with unstarted work from a past day first),
 * then what carried over on hold, then what they marked Complete today.
 */
export const todaySections = [
  "active",
  "up_next",
  "carried_over",
  "done",
] as const;
export type TodaySection = (typeof todaySections)[number];

/** Whether the roles a person holds give them their own list of work. */
export const holdsPersonalWork = (roles: readonly Role[]): boolean =>
  roles.some((role) => role === "Technician" || role === "Team lead");

export type TodayOrder = Pick<
  WorkOrder,
  | "id"
  | "code"
  | "status"
  | "status_since"
  | "priority"
  | "finish_by"
  | "scheduled_day"
> &
  Pick<
    WorkOrderPlan,
    | "lead_id"
    | "assignee_ids"
    | "crew_id"
    | "scheduled_shift_id"
    | "scheduled_start_time"
  >;

/** Who last moved a work order into Complete, and when. */
export interface Completion {
  by: string;
  at: string;
}

export interface TodayContext {
  personId: string;
  /**
   * A guest (#176): their Today is every work order assigned to them that
   * isn't Closed or Cancelled, whatever its day; Complete waits in Done.
   */
  guest?: boolean;
  crews: readonly Pick<
    SiteCrew,
    "id" | "member_ids" | "shift_id" | "archived_at"
  >[];
  shifts: readonly Pick<
    SiteShift,
    | "id"
    | "start_time"
    | "end_time"
    | "rotation_kind"
    | "days_of_week"
    | "cycle_pattern"
    | "effective_on"
    | "archived_at"
  >[];
  now: Date;
  timeZone: string;
  /** Work orders the person has logged time on, assigned to them or not. */
  worked: ReadonlySet<string>;
  /** Each work order's last move into Complete (`completionsOf`). */
  completions: ReadonlyMap<string, Completion>;
}

/** The status history rows `completionsOf` reads: a pulled event's columns. */
export interface StatusEntry {
  work_order_id: string;
  to_status: string | null;
  created_by: string;
  made_at: string | null;
  created_at: string;
}

/**
 * Pick the last Complete by server event time, then use its device time for
 * display. Queued moves follow the server history in their local queue order.
 */
export function completionsOf(
  entries: readonly StatusEntry[],
  pending: readonly StatusEntry[] = [],
): Map<string, Completion> {
  const latest = new Map<string, StatusEntry>();
  for (const e of entries) {
    if (e.to_status !== "complete") continue;
    const was = latest.get(e.work_order_id);
    if (!was || e.created_at >= was.created_at) latest.set(e.work_order_id, e);
  }
  for (const e of pending)
    if (e.to_status === "complete") latest.set(e.work_order_id, e);
  return new Map(
    Array.from(latest, ([id, e]) => [id, { by: e.created_by, at: shownAt(e) }]),
  );
}

/**
 * How a work order's scheduled day stands against the site's today, which
 * follows the shift: work on a night shift that began on the previous day
 * is today's until that shift ends.
 */
function dayStanding(
  order: TodayOrder,
  ctx: TodayContext,
): "today" | "past" | "later" | null {
  const day = order.scheduled_day;
  if (day === null) return null;
  const today = siteToday(ctx.now, ctx.timeZone);
  if (day === today) return "today";
  if (day > today) return "later";
  const shift = ctx.shifts.find((s) => s.id === order.scheduled_shift_id);
  if (
    shift &&
    isOvernight(shift) &&
    day === addDays(today, -1) &&
    siteClock(ctx.now, ctx.timeZone) < shift.end_time
  )
    return "today";
  return "past";
}

/** An instant as the site reads it: `YYYY-MM-DD HH:MM`, which sorts. */
function siteMoment(at: Date, timeZone: string): string {
  return `${siteToday(at, timeZone)} ${siteClock(at, timeZone)}`;
}

/**
 * The person's current shift, or most recent shift between shifts
 * (product lead, #161). With no shift, use the site's calendar day.
 */
interface TodayShiftWindow {
  start: string;
  end: string;
  shiftId: string | null;
}

/** The shift window used by Done, also used to label the technician’s day. */
export function todayShiftWindow(ctx: TodayContext): TodayShiftWindow {
  const today = siteToday(ctx.now, ctx.timeZone);
  const now = siteMoment(ctx.now, ctx.timeZone);
  const theirs = new Set(
    ctx.crews
      .filter(
        (c) =>
          c.archived_at === null &&
          c.shift_id !== null &&
          c.member_ids.includes(ctx.personId),
      )
      .map((c) => c.shift_id),
  );
  let current: TodayShiftWindow | null = null;
  let recent: TodayShiftWindow | null = null;
  for (const shift of ctx.shifts) {
    if (!theirs.has(shift.id) || shift.archived_at !== null) continue;
    for (let back = 0; back <= MAX_CYCLE_DAYS; back++) {
      const day = addDays(today, -back);
      const start = `${day} ${shift.start_time}`;
      if (start > now || !isShiftWorkingOn(shift, day)) continue;
      const endDay = isOvernight(shift) ? addDays(day, 1) : day;
      const end = `${endDay} ${shift.end_time}`;
      if (recent === null || start > recent.start)
        recent = { start, end, shiftId: shift.id };
      if (now < end && (current === null || start > current.start))
        current = { start, end, shiftId: shift.id };
      break;
    }
  }
  return (
    current ??
    recent ?? {
      start: `${today} 00:00`,
      end: `${addDays(today, 1)} 00:00`,
      shiftId: null,
    }
  );
}

/**
 * Where a work order sits on the person's list today, or null when it isn't
 * on it. Theirs is work they lead, are another technician on or their crew
 * holds (WO rule 8), or have logged time on (on-the-spot work has no
 * assignment, WO rule 4). Done is what they marked Complete within their
 * shift, whether it has since been Closed or not.
 */
export function todaySection(
  order: TodayOrder,
  ctx: TodayContext,
  window = todayShiftWindow(ctx),
): TodaySection | null {
  if (ctx.guest) {
    if (!isAssignedTo(order, ctx.personId, ctx.crews)) return null;
    if (order.status === "closed" || order.status === "cancelled") return null;
    if (order.status === "complete") return "done";
    if (order.status === "in_progress") return "active";
    return order.status === "on_hold" ? "carried_over" : "up_next";
  }
  if (order.status === "complete" || order.status === "closed") {
    const done = ctx.completions.get(order.id);
    if (done?.by !== ctx.personId) return null;
    const completedAt = siteMoment(new Date(done.at), ctx.timeZone);
    const { start, end } = window;
    return completedAt >= start && completedAt < end ? "done" : null;
  }
  if (
    order.status === "cancelled" ||
    (!isAssignedTo(order, ctx.personId, ctx.crews) && !ctx.worked.has(order.id))
  )
    return null;
  if (order.status === "in_progress") return "active";
  const standing = dayStanding(order, ctx);
  if (standing === "today") return "up_next";
  if (standing === "later") return null;
  if (order.status === "on_hold") return "carried_over";
  return standing === "past" ? "up_next" : null;
}

const NO_CODE = "￿";

/** Priority, then scheduled start (untimed last), then finish by and code. */
export function byTodayOrder(a: TodayOrder, b: TodayOrder): number {
  return (
    a.priority - b.priority ||
    (a.scheduled_start_time ?? "24:00").localeCompare(
      b.scheduled_start_time ?? "24:00",
    ) ||
    a.finish_by.localeCompare(b.finish_by) ||
    (a.code ?? NO_CODE).localeCompare(b.code ?? NO_CODE) ||
    a.id.localeCompare(b.id)
  );
}

export interface TodayLists<W> extends Record<TodaySection, W[]> {
  /** Unstarted work from a past day at the top of Up next, by its own day. */
  carried_from: Map<string, string>;
}

export function todayLists<W extends TodayOrder>(
  orders: readonly W[],
  ctx: TodayContext,
): TodayLists<W> {
  const lists: TodayLists<W> = {
    active: [],
    up_next: [],
    carried_over: [],
    done: [],
    carried_from: new Map(),
  };
  const window = todayShiftWindow(ctx);
  for (const order of orders) {
    const section = todaySection(order, ctx, window);
    if (!section) continue;
    lists[section].push(order);
    if (
      section === "up_next" &&
      order.scheduled_day !== null &&
      dayStanding(order, ctx) === "past"
    )
      lists.carried_from.set(order.id, order.scheduled_day);
  }
  const carried = (w: W) => (lists.carried_from.has(w.id) ? 0 : 1);
  lists.active.sort(byTodayOrder);
  lists.up_next.sort((a, b) => carried(a) - carried(b) || byTodayOrder(a, b));
  lists.carried_over.sort(byTodayOrder);
  const doneAt = (w: W) => ctx.completions.get(w.id)?.at ?? "";
  lists.done.sort(
    (a, b) => doneAt(b).localeCompare(doneAt(a)) || byTodayOrder(a, b),
  );
  return lists;
}

type OpenSections<R> = Record<Exclude<TodaySection, "done">, readonly R[]>;

/** Today's open work, with every held job together whatever day it was for. */
export function openToday<R>(
  { active, up_next, carried_over }: OpenSections<R>,
  statusOf: (row: R) => WorkOrder["status"],
): Record<"active" | "to_do" | "on_hold", readonly R[]> {
  const held = (row: R) => statusOf(row) === "on_hold";
  return {
    active,
    to_do: up_next.filter((row) => !held(row)),
    on_hold: [...up_next.filter(held), ...carried_over],
  };
}

/**
 * Whether the person gets Today's personal list: a guest, or a Technician or
 * Team lead (by a site or company role) who may start work at this site.
 */
export function hasPersonalList({
  guest,
  shown,
}: {
  /** The real session's guest, not a previewed role's. */
  guest: boolean;
  shown: Session;
}): boolean {
  const workRoles: Role[] = [
    ...(shown.rolesAt[shown.currentSiteCode] ?? []),
    ...(shown.companyRole ? [shown.companyRole] : []),
  ];
  return (
    guest ||
    (holdsPersonalWork(workRoles) && mayHere(shown, "startAndCompleteWork"))
  );
}
