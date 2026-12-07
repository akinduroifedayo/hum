import {
  addDays,
  buildPlannerWeek,
  capacityRatioText,
  formatHours,
  isoWeekday,
  isoWeekNumber,
  type SiteCrew,
  type SiteShift,
  siteClock,
  siteToday,
  WEEKDAY_SHORT,
  type WeekScheduleChange,
  type WorkOrder,
} from "@hum/session";
import type { WeekView } from "./week-api.ts";
import { weekCopy as words } from "./week-copy.ts";

/**
 * Locked weeks on the Planner's week page (#175). Everything here is pure:
 * the page passes the week it loaded and the site's work orders, shifts and
 * crews, and renders what comes back.
 */

/** The week as the page last loaded it from Hum. */
export type WeekLoad =
  | { kind: "loading" }
  | { kind: "failed"; view: WeekView | null }
  | { kind: "loaded"; view: WeekView };

/** `unknown` until the week first loads: no lock action is offered then. */
export type WeekLockState = "unknown" | "never_locked" | "locked" | "unlocked";

export function weekLockStateOf(load: WeekLoad): WeekLockState {
  const view = load.kind === "loading" ? null : load.view;
  if (!view) return "unknown";
  if (!view.week) return "never_locked";
  return view.week.locked ? "locked" : "unlocked";
}

export type WeekHeaderItem =
  | "draft"
  | "lock"
  | "locked"
  | "backlog"
  | "changes"
  | "unlock";

/** The web header's right side after the week navigator, in the spec's order. */
const HEADER_ORDER: Record<WeekLockState, readonly WeekHeaderItem[]> = {
  unknown: ["backlog"],
  never_locked: ["draft", "lock", "backlog"],
  locked: ["locked", "backlog", "changes", "unlock"],
  unlocked: ["draft", "lock", "backlog", "changes"],
};

/** Header items that need a connection and a permission; hidden, never disabled. */
const NEEDS: Partial<Record<WeekHeaderItem, "lock" | "draft">> = {
  draft: "draft",
  lock: "lock",
  unlock: "lock",
};

export interface WeekAccess {
  /** `lockWeek`: the Planner alone. */
  mayLock: boolean;
  /** `GET …/draft` answered `available` (a Planner, with the site's AI on). */
  draftAvailable: boolean;
  online: boolean;
}

export function weekHeaderItems(
  state: WeekLockState,
  { mayLock, draftAvailable, online }: WeekAccess,
): WeekHeaderItem[] {
  return HEADER_ORDER[state].filter((item) => {
    const need = NEEDS[item];
    if (!need) return true;
    return online && (need === "lock" ? mayLock : draftAvailable);
  });
}

/** Offline, a Planner who would see lock or Draft week reads why they are gone. */
export function showsConnectionNote({
  mayLock,
  draftAvailable,
  online,
}: WeekAccess): boolean {
  return !online && (mayLock || draftAvailable);
}

/** `Fri 4 Dec 14:20`, at the site. */
export function siteMoment(at: string, timeZone: string): string {
  return `${dayMonth(siteToday(new Date(at), timeZone))} ${siteClock(at, timeZone)}`;
}

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** `Tue 8`. */
export function shortDay(day: string): string {
  return `${WEEKDAY_SHORT[isoWeekday(day) - 1]} ${Number(day.slice(8, 10))}`;
}

function dayMonth(day: string): string {
  return `${shortDay(day)} ${MONTHS[Number(day.slice(5, 7)) - 1]}`;
}

/** `Mon 7 – Sun 13 Dec`, or `Mon 28 Dec – Sun 3 Jan` across a month. */
export function weekSpanLabel(weekStart: string): string {
  const end = addDays(weekStart, 6);
  const sameMonth = weekStart.slice(5, 7) === end.slice(5, 7);
  return `${sameMonth ? shortDay(weekStart) : dayMonth(weekStart)} – ${dayMonth(end)}`;
}

export interface PlanContext {
  weekStart: string;
  orders: readonly WorkOrder[];
  shifts: readonly SiteShift[];
  crews: readonly SiteCrew[];
}

function inWeek(weekStart: string, day: string | null): boolean {
  return day !== null && day >= weekStart && day <= addDays(weekStart, 6);
}

export interface LockPreview {
  weekNumber: number;
  span: string;
  /** What the baseline will hold: work scheduled Mon–Sun, Cancelled aside. */
  baselineCount: number;
  crewCount: number;
  /** `129 / 192 h`, the whole site week. */
  hours: string;
  backlogCount: number;
}

/** The counts the lock confirmation previews, never narrowed by a filter. */
export function lockPreviewOf(ctx: PlanContext): LockPreview {
  const week = buildPlannerWeek(ctx);
  return {
    weekNumber: isoWeekNumber(ctx.weekStart),
    span: weekSpanLabel(ctx.weekStart),
    baselineCount: ctx.orders.filter(
      (o) => o.status !== "cancelled" && inWeek(ctx.weekStart, o.scheduled_day),
    ).length,
    crewCount: week.crewCount,
    hours: capacityRatioText(week.plannedHours, week.availableHours),
    backlogCount: week.backlogAll.length,
  };
}

export type ComplianceReadout =
  | { kind: "ratio"; value: string; qualifier: string }
  | { kind: "empty"; text: string };

export interface WeekBand {
  compliance: ComplianceReadout;
  breakIn: { value: string; zero: boolean };
  baseline: string;
}

/**
 * The locked band, or null before the first lock. The percentage is whole
 * and rounded down, so `100%` means every baseline work order is done.
 */
export function weekBandOf(
  view: WeekView,
  orders: readonly WorkOrder[],
  timeZone: string,
): WeekBand | null {
  const { week, report } = view;
  if (!week) return null;
  const total = report?.baselineCount ?? 0;
  const done = report?.completedCount ?? 0;
  const compliance: ComplianceReadout =
    total === 0
      ? { kind: "empty", text: words.noBaselineWork }
      : {
          kind: "ratio",
          value: `${done} / ${total}`,
          qualifier: words.complianceQualifier(
            Math.floor((done / total) * 100),
          ),
        };
  const ids = breakInIds(view);
  const hours = orders
    .filter((o) => ids.has(o.id))
    .reduce((sum, o) => sum + (o.estimated_hours ?? 0), 0);
  return {
    compliance,
    breakIn:
      ids.size === 0
        ? { value: "0", zero: true }
        : { value: `${ids.size} · ${formatHours(hours)} h`, zero: false },
    baseline: baselineLine(view, timeZone),
  };
}

function baselineLine({ week }: WeekView, timeZone: string): string {
  if (!week) return "";
  if (!week.locked && week.unlocked_at && week.unlocked_by_name)
    return words.unlockedBy(
      siteMoment(week.unlocked_at, timeZone),
      week.unlocked_by_name,
    );
  return words.lockedBy(
    siteMoment(week.locked_at, timeZone),
    week.locked_by_name,
  );
}

/** Work orders Hum counts as Break-in work this week. */
export function breakInIds(view: WeekView | null): ReadonlySet<string> {
  return new Set(view?.report?.breakIn.map((b) => b.work_order_id) ?? []);
}

/** A Break-in tile's accessible name: `WO-1093, Clear infeed jam, 3 h, break-in work`. */
export function breakInTileName(
  code: string,
  title: string,
  hours: number,
  notReady: string | null,
): string {
  return [code, title, `${formatHours(hours)} h`, notReady, words.breakInName]
    .filter((part): part is string => Boolean(part))
    .join(", ");
}

/** A move touching a locked week asks for a reason; the baseline stays. */
export function moveNeedsReason(
  view: WeekView | null,
  fromDay: string | null,
  toDay: string | null,
): boolean {
  const week = view?.week;
  if (!week?.locked) return false;
  return inWeek(week.week_start, fromDay) || inWeek(week.week_start, toDay);
}

/** Placing work the locked baseline doesn't hold, into the week. */
export function placesOutsideBaseline(
  view: WeekView | null,
  orderId: string,
  toDay: string | null,
): boolean {
  const { week, baseline } = view ?? {};
  if (!week?.locked || !baseline || !inWeek(week.week_start, toDay))
    return false;
  return !baseline.entries.some((e) => e.work_order_id === orderId);
}

/** `Tue 8 · Day shift · Crew A`, or `Backlog` with no day. */
export function placeText(
  place: { day: string | null; shiftId: string | null; crewId: string | null },
  shifts: readonly SiteShift[],
  crews: readonly SiteCrew[],
): string {
  if (!place.day) return words.backlog;
  const shift = shifts.find((s) => s.id === place.shiftId);
  const crew = crews.find((c) => c.id === place.crewId);
  return [shortDay(place.day), shift?.name, crew?.name]
    .filter((part): part is string => Boolean(part))
    .join(" · ");
}

export interface ScheduleChangeRow {
  id: string;
  /** `break-in` for work added from the backlog, `history` for a move. */
  icon: "break-in" | "history";
  code: string;
  title: string;
  /** `Tue 8 · Day shift · Crew A → Thu 10 · Day shift · Crew B`. */
  move: string;
  by: string;
  reason: string | null;
  breakIn: boolean;
}

export interface ScheduleChangesView {
  count: number;
  weekNumber: number;
  baseline: { meta: string; unlockReason: string | null } | null;
  /** Newest first. */
  since: ScheduleChangeRow[];
  before: ScheduleChangeRow[];
}

export function scheduleChangesOf(
  view: WeekView,
  ctx: PlanContext,
  timeZone: string,
): ScheduleChangesView {
  const { week, baseline, report } = view;
  const breakIn = breakInIds(view);
  const planned = new Set(baseline?.entries.map((e) => e.work_order_id));
  const rowOf = (c: WeekScheduleChange): ScheduleChangeRow => {
    const order = ctx.orders.find((o) => o.id === c.work_order_id);
    const entry = baseline?.entries.find(
      (e) => e.work_order_id === c.work_order_id,
    );
    const from = placeText(
      { day: c.from_day, shiftId: c.from_shift_id, crewId: c.from_crew_id },
      ctx.shifts,
      ctx.crews,
    );
    const to = placeText(
      { day: c.to_day, shiftId: c.to_shift_id, crewId: c.to_crew_id },
      ctx.shifts,
      ctx.crews,
    );
    return {
      id: c.id,
      icon:
        c.from_day === null && !planned.has(c.work_order_id)
          ? "break-in"
          : "history",
      code: order?.code ?? entry?.code ?? "",
      title: order?.title ?? entry?.title ?? "",
      move: `${from} → ${to}`,
      by: words.byAt(
        c.actor_name,
        siteMoment(c.made_at ?? c.created_at, timeZone),
      ),
      reason: c.reason,
      breakIn: breakIn.has(c.work_order_id),
    };
  };
  const since = baseline
    ? view.changes.filter((c) => c.created_at >= baseline.created_at)
    : view.changes;
  const before = baseline
    ? view.changes.filter((c) => c.created_at < baseline.created_at)
    : [];
  const meta = week
    ? [
        words.lockedBy(
          siteMoment(week.locked_at, timeZone),
          week.locked_by_name,
        ),
        ...(!week.locked && week.unlocked_at && week.unlocked_by_name
          ? [
              words.unlockedBy(
                siteMoment(week.unlocked_at, timeZone),
                week.unlocked_by_name,
              ),
            ]
          : []),
        words.complete(report?.completedCount ?? 0, report?.baselineCount ?? 0),
      ].join(" · ")
    : null;
  return {
    count: view.changes.length,
    weekNumber: isoWeekNumber(ctx.weekStart),
    baseline:
      week && meta
        ? { meta, unlockReason: week.locked ? null : week.unlock_reason }
        : null,
    since: since.map(rowOf),
    before: before.map(rowOf),
  };
}
