import { t } from "@hum/i18n/web";
import {
  AUTOMATION_ACTOR,
  addDays,
  buildPlannerWeek,
  capacityRatioText,
  formatHours,
  isoWeekday,
  isoWeekNumber,
  type NumberedBaseline,
  type SiteCrew,
  type SiteShift,
  shownAt,
  siteClock,
  siteToday,
  WEEKDAY_SHORT,
  type WeekHistoryItem,
  type WordsBy,
  type WorkOrder,
  weekTimeline,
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
  t("web.week-model.MONTHS"),
  t("web.week-model.MONTHS.2"),
  t("web.week-model.MONTHS.3"),
  t("web.week-model.MONTHS.4"),
  t("web.week-model.MONTHS.5"),
  t("web.week-model.MONTHS.6"),
  t("web.week-model.MONTHS.7"),
  t("web.week-model.MONTHS.8"),
  t("web.week-model.MONTHS.9"),
  t("web.week-model.MONTHS.10"),
  t("web.week-model.MONTHS.11"),
  t("web.week-model.MONTHS.12"),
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
export function weekBandOf(view: WeekView, timeZone: string): WeekBand | null {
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
  const worked = report?.breakInWorkedCount ?? 0;
  const hours = (report?.breakInWorkedMs ?? 0) / 3_600_000;
  return {
    compliance,
    breakIn:
      worked === 0
        ? { value: "0", zero: true }
        : { value: `${worked} · ${formatHours(hours)} h`, zero: false },
    baseline: baselineLine(view, timeZone),
  };
}

function baselineLine({ week, baselines }: WeekView, timeZone: string): string {
  if (!week) return "";
  const number = baselines[0]?.number ?? 1;
  if (!week.locked && week.unlocked_at && week.unlocked_by_name)
    return [
      words.baselineNumber(number),
      words.unlockedBy(
        siteMoment(week.unlocked_at, timeZone),
        week.unlocked_by_name,
      ),
    ].join(" · ");
  const locked = words.lockedBy(
    siteMoment(week.locked_at, timeZone),
    week.locked_by_name,
  );
  return number > 1 ? `${words.baselineNumber(number)} · ${locked}` : locked;
}

/** Work orders with a Break-in marker on the locked planner grid. */
export function breakInTileIds(view: WeekView | null): ReadonlySet<string> {
  return new Set(
    view?.week?.locked ? view.report?.breakIn.map((b) => b.work_order_id) : [],
  );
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

export type ScheduleChangeRow = {
  id: string;
  by: string;
  reason: string | null;
} & (
  | { icon: "lock"; title: string }
  | {
      icon: "break-in" | "history";
      code: string;
      title: string;
      title_by?: WordsBy | undefined;
      /** `Tue 8 · Day shift · Crew A → Thu 10 · Day shift · Crew B`. */
      move: string;
      breakIn: boolean;
    }
);

export interface ScheduleChangesView {
  count: number;
  baselines: {
    number: number;
    current: boolean;
    meta: string;
    unlockReason: string | null;
    /** Newest first. */
    rows: ScheduleChangeRow[];
  }[];
}

export function scheduleChangesCount(view: WeekView | null): number {
  return view ? view.changes.length + view.events.length : 0;
}

export function scheduleChangesOf(
  view: WeekView,
  ctx: PlanContext,
  timeZone: string,
): ScheduleChangesView {
  const timeline = weekTimeline({
    baselines: view.baselines.map(({ baseline }) => baseline),
    events: view.events,
    changes: view.changes,
  });
  const rowOf = (
    item: WeekHistoryItem,
    { baseline, report }: NumberedBaseline,
  ): ScheduleChangeRow => {
    if (item.kind === "event") {
      const { event } = item;
      return {
        id: event.id,
        icon: "lock",
        title: event.kind === "locked" ? words.locked : words.unlocked,
        by: words.byAt(
          event.actor_name,
          siteMoment(event.created_at, timeZone),
        ),
        reason: event.reason,
      };
    }
    const { change: c } = item;
    const order = ctx.orders.find((o) => o.id === c.work_order_id);
    const entry =
      baseline.entries.find((e) => e.work_order_id === c.work_order_id) ??
      view.baselines
        .flatMap((b) => b.baseline.entries)
        .find((e) => e.work_order_id === c.work_order_id);
    const title_by = (order ?? entry)?.title_by;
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
    const added =
      inWeek(ctx.weekStart, c.to_day) &&
      !inWeek(ctx.weekStart, c.from_day) &&
      !baseline.entries.some((e) => e.work_order_id === c.work_order_id);
    return {
      id: c.id,
      icon: added ? "break-in" : "history",
      code: order?.code ?? entry?.code ?? "",
      title: order?.title ?? entry?.title ?? "",
      ...(title_by && { title_by }),
      move: `${from} → ${to}`,
      by: (c.created_by === AUTOMATION_ACTOR ? words.byRule : words.byAt)(
        c.actor_name,
        siteMoment(shownAt(c), timeZone),
      ),
      reason: c.reason,
      breakIn:
        added ||
        report.breakIn.some((b) => b.work_order_id === c.work_order_id),
    };
  };

  return {
    count: scheduleChangesCount(view),
    baselines: view.baselines.map((item, index) => {
      const { baseline, number, report } = item;
      const unlock = view.events.find(
        (e) => e.baseline_id === baseline.id && e.kind === "unlocked",
      );
      const meta = [
        words.lockedBy(
          siteMoment(baseline.created_at, timeZone),
          baseline.locked_by_name,
        ),
        ...(unlock
          ? [
              words.unlockedBy(
                siteMoment(unlock.created_at, timeZone),
                unlock.actor_name,
              ),
            ]
          : []),
        words.complete(report.completedCount, report.baselineCount),
      ].join(" · ");
      return {
        number,
        current: index === 0,
        meta,
        unlockReason: unlock?.reason ?? null,
        rows: timeline
          .filter((entry) =>
            entry.kind === "event"
              ? entry.event.baseline_id === baseline.id
              : entry.baseline === number,
          )
          .map((entry) => rowOf(entry, item)),
      };
    }),
  };
}
