import { t } from "@hum/i18n/session";
import { isObject } from "./parse.ts";
import { weekDaysOf } from "./planner-week.ts";
import { readForecast } from "./pm-meter-read.ts";
import { dayLabel, isDay, isoWeekday, WEEKDAY_SHORT } from "./schedule.ts";
import type { HeldPm } from "./week-draft.ts";
import {
  type PmNoDate,
  pmPlacementReading,
  WEEK_PM_PLAIN_HOLDS,
  type WeekPm,
  type WeekPmDaysWindow,
  type WeekPmHold,
  type WeekPmWindow,
} from "./week-pms.ts";

/**
 * How a PM work order reads in the planner's week (#533; DESIGN.md, *PMs in
 * the planner's week*). The facts come from Hum's week answer (`WeekPm`);
 * this only reads them against a placement and words them. It never works
 * out a window or a forecast.
 */

export type WeekPmKind = "pm" | "route" | "meter" | "group";
export type WeekPmReading = "on_time" | "early" | "late";

/** Readings are written per app: a reading with its unit, and a range of two. */
export interface WeekPmFormat {
  reading: (value: number, unit: string | null) => string;
  readingRange: (from: number, through: number, unit: string | null) => string;
}

const PM_NO_DATE: readonly PmNoDate[] = [
  "few_readings",
  "short_span",
  "no_readings",
  "no_confirmed",
  "zero_use",
];

const num = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v);
const day = (v: unknown): v is string => typeof v === "string" && isDay(v);
const text = (v: unknown): v is string => typeof v === "string" && v !== "";

function windowOf(v: unknown): WeekPmWindow | null | undefined {
  if (v === null) return null;
  if (!isObject(v)) return undefined;
  if (v.kind === "ended") return { kind: "ended" };
  if (
    v.kind !== "days" ||
    !day(v.from) ||
    (v.through !== null && !day(v.through)) ||
    typeof v.forecast !== "boolean" ||
    typeof v.opened !== "boolean"
  )
    return undefined;
  return {
    kind: "days",
    from: v.from,
    through: v.through,
    forecast: v.forecast,
    opened: v.opened,
  };
}

function dueReadingOf(v: unknown): WeekPm["due_reading"] | undefined {
  if (v === null) return null;
  if (
    !isObject(v) ||
    !num(v.value) ||
    !num(v.from) ||
    !num(v.through) ||
    (v.unit !== null && typeof v.unit !== "string")
  )
    return undefined;
  return { value: v.value, from: v.from, through: v.through, unit: v.unit };
}

/** One PM of the week answer, or null when any field is not what Hum sends. */
export function weekPmOf(v: unknown): WeekPm | null {
  if (!isObject(v)) return null;
  const window = windowOf(v.window);
  const dueReading = dueReadingOf(v.due_reading);
  const forecast = v.forecast === null ? null : readForecast(v.forecast);
  if (
    !text(v.work_order_id) ||
    (v.asset_id !== null && !text(v.asset_id)) ||
    typeof v.due_this_week !== "boolean" ||
    (v.due_on !== null && !day(v.due_on)) ||
    dueReading === undefined ||
    (v.forecast !== null && forecast === null) ||
    (v.governing !== null &&
      v.governing !== "time" &&
      v.governing !== "meter") ||
    (v.day !== null && !day(v.day)) ||
    window === undefined ||
    (v.no_forecast !== null &&
      !(PM_NO_DATE as readonly unknown[]).includes(v.no_forecast)) ||
    (v.group_key !== null && !text(v.group_key))
  )
    return null;
  return {
    work_order_id: v.work_order_id,
    asset_id: v.asset_id,
    due_this_week: v.due_this_week,
    due_on: v.due_on,
    due_reading: dueReading,
    forecast,
    governing: v.governing,
    day: v.day,
    window,
    no_forecast: v.no_forecast as PmNoDate | null,
    group_key: v.group_key,
  };
}

/** `GET …/weeks/:weekStart/pms`: `{ pms }`, or null when it isn't that. */
export function weekPmsAnswerOf(body: unknown): WeekPm[] | null {
  if (!isObject(body) || !Array.isArray(body.pms)) return null;
  const pms = body.pms.map(weekPmOf);
  return pms.every((pm) => pm !== null) ? pms : null;
}

function holdOf(v: unknown): WeekPmHold | null {
  if (!isObject(v)) return null;
  const plain = WEEK_PM_PLAIN_HOLDS.find((kind) => kind === v.kind);
  if (plain) return { kind: plain };
  if (
    v.kind === "no_forecast" &&
    (PM_NO_DATE as readonly unknown[]).includes(v.reason)
  )
    return { kind: "no_forecast", reason: v.reason as PmNoDate };
  return null;
}

/** A draft's `held_pms`, or null when it isn't that. */
export function heldPmsOf(v: unknown): HeldPm[] | null {
  if (!Array.isArray(v)) return null;
  const held = v.map((row): HeldPm | null => {
    if (!isObject(row) || !text(row.work_order_id)) return null;
    const reason = holdOf(row.reason);
    return reason && { work_order_id: row.work_order_id, reason };
  });
  return held.every((row) => row !== null) ? held : null;
}

/** A route's order names no asset; a meter PM has a reading as its only due point. */
export function weekPmKind(pm: WeekPm): Exclude<WeekPmKind, "group"> {
  if (pm.asset_id === null) return "route";
  return pm.due_reading !== null && pm.due_on === null ? "meter" : "pm";
}

/** Worst first: late, then early, then on time. */
const WORST: readonly WeekPmReading[] = ["late", "early", "on_time"];

export interface WeekPmGroupReading {
  /** The worst member's reading: it gives the colour and the icon. */
  reading: WeekPmReading;
  counts: Record<WeekPmReading, number>;
  allOnTime: boolean;
}

/** The members' readings on `day`; null when one has none to read. */
export function weekPmGroupReading(
  pms: readonly WeekPm[],
  day: string,
): WeekPmGroupReading | null {
  const counts: Record<WeekPmReading, number> = {
    on_time: 0,
    early: 0,
    late: 0,
  };
  for (const pm of pms) {
    const reading = pmPlacementReading(pm, day);
    if (reading === null) return null;
    counts[reading] += 1;
  }
  const reading = WORST.find((r) => counts[r] > 0) ?? "on_time";
  return { reading, counts, allOnTime: counts.on_time === pms.length };
}

/** The meta line's counts: PM work orders due in the week, and of those, with no forecast. */
export function weekPmCounts(pms: readonly WeekPm[]): {
  due: number;
  noForecast: number;
} {
  const due = pms.filter((pm) => pm.due_this_week);
  return {
    due: due.length,
    noForecast: due.filter((pm) => pm.no_forecast !== null).length,
  };
}

function shortDay(iso: string): string {
  return `${WEEKDAY_SHORT[isoWeekday(iso) - 1]} ${Number(iso.slice(8, 10))}`;
}

/**
 * Days on a tile, card or row: short, with the month only where one leaves
 * the visible week's months (`Sat 28 Nov – Sun 3 Jan`). In a sheet every
 * range ends with its month (`Tue 15 – Sat 19 Dec`).
 */
export interface WeekPmPlace {
  weekStart: string;
  sheet?: boolean;
}

const monthOf = (iso: string) => iso.slice(0, 7);

function visibleMonths(weekStart: string): Set<string> {
  return new Set(weekDaysOf(weekStart).map(monthOf));
}

function dayText(iso: string, at: WeekPmPlace): string {
  return at.sheet || !visibleMonths(at.weekStart).has(monthOf(iso))
    ? dayLabel(iso)
    : shortDay(iso);
}

function rangeText(from: string, through: string, at: WeekPmPlace): string {
  const months = visibleMonths(at.weekStart);
  const both =
    monthOf(from) !== monthOf(through) ||
    (!at.sheet && !(months.has(monthOf(from)) && months.has(monthOf(through))));
  const end = at.sheet || both ? dayLabel(through) : shortDay(through);
  return t("session.week-pm-view.range", {
    from: both ? dayLabel(from) : shortDay(from),
    through: end,
  });
}

/** `PM`, `Route PM`, `Meter PM`; a group's `2 PMs`, or `2 PMs on one asset` on a card, row or sheet. */
export function weekPmKindText(
  kind: WeekPmKind,
  count = 1,
  onOneAsset = false,
): string {
  if (kind === "route") return t("session.week-pm-view.kind.route");
  if (kind === "meter") return t("session.week-pm-view.kind.meter");
  if (kind === "pm") return t("session.week-pm-view.kind.pm");
  return onOneAsset
    ? t("session.week-pm-view.kind.groupOnAsset", { count })
    : t("session.week-pm-view.kind.group", { count });
}

export function weekPmReadingText(reading: WeekPmReading): string {
  return t(`session.week-pm-view.reading.${reading}`);
}

/** `No forecast · needs two confirmed readings in the last 30 days`, or `No forecast date`. */
export function weekPmNoForecastText(reason: PmNoDate): string {
  return reason === "zero_use"
    ? t("session.pm-meter.preview.noForecastDate")
    : t(`session.pm-meter.compact.${reason}`);
}

/** The window after the due point, for the reading the placement gives. */
function windowText(
  window: WeekPmWindow,
  reading: WeekPmReading | null,
  at: WeekPmPlace,
  onTimeWord = false,
): string {
  // The meter is already past the window: Hum has no end date to give.
  if (window.kind === "ended") return t("session.week-pm-view.window.ended");
  const { from, through, opened } = window;
  if (reading === "late" && through !== null)
    return t("session.week-pm-view.window.endedOn", {
      day: dayText(through, at),
    });
  // Opened: the lower point is reached, so every earlier day is on time too.
  if (opened)
    return through === null
      ? t("session.week-pm-view.window.open")
      : t("session.week-pm-view.window.through", {
          day: dayText(through, at),
        });
  // No use on the meter: no end can be forecast.
  if (through === null || reading === "early")
    return t("session.week-pm-view.window.from", { day: dayText(from, at) });
  if (from === through)
    return t("session.week-pm-view.window.only", { day: dayText(from, at) });
  const range = rangeText(from, through, at);
  return onTimeWord
    ? t("session.week-pm-view.window.onTime", { range })
    : t("session.week-pm-view.window.days", { range });
}

/** `Due Fri 18`, or `Forecast Sat 19` when the meter governs. */
function leadText(pm: WeekPm, iso: string, at: WeekPmPlace): string {
  return pm.governing === "meter"
    ? t("session.week-pm-view.lead.forecast", { day: dayText(iso, at) })
    : t("session.week-pm-view.lead.due", { day: dayText(iso, at) });
}

export interface WeekPmLines {
  /** Null with no window to read: no placement, or no forecast. */
  reading: WeekPmReading | null;
  /** `On time`, `Early here`, `Late here`. */
  status: string | null;
  /** `Due Fri 18 · window Wed 9 – Sun 27`, or the muted no-forecast line. */
  reason: string;
  /** The reason is the no-forecast line: the `no-forecast` icon, never amber. */
  noForecast: boolean;
}

/**
 * A tile or Draft week row placed on `placedOn`, or a Backlog card with
 * none (the due point and window, no reading).
 */
export function weekPmLines(
  pm: WeekPm,
  placedOn: string | null,
  at: WeekPmPlace,
): WeekPmLines {
  if (pm.day === null || pm.window === null)
    return {
      reading: null,
      status: null,
      reason: weekPmNoForecastText(pm.no_forecast ?? "no_readings"),
      noForecast: true,
    };
  const reading = placedOn === null ? null : pmPlacementReading(pm, placedOn);
  return {
    reading,
    status: reading && weekPmReadingText(reading),
    reason: t("session.week-pm-view.reason", {
      lead: leadText(pm, pm.day, at),
      window: windowText(pm.window, reading ?? "on_time", at),
    }),
    noForecast: false,
  };
}

/**
 * A Backlog card's lines: a meter PM's ID suffix (`due at 3,250 hr`) and
 * `Forecast Sat 19 Dec · on time Fri 18 – Sun 20`; a time PM's
 * `Due Thu 17 · window Mon 14 – Sun 20`.
 */
export function weekPmCardLines(
  pm: WeekPm,
  at: WeekPmPlace,
  f: WeekPmFormat,
): { dueAt: string | null; reason: string; noForecast: boolean } {
  const dueAt =
    pm.due_reading && weekPmKind(pm) === "meter"
      ? t("session.week-pm-view.dueAt", {
          reading: f.reading(pm.due_reading.value, pm.due_reading.unit),
        })
      : null;
  if (pm.governing !== "meter" || pm.day === null || pm.window === null)
    return { dueAt, ...weekPmLines(pm, null, at) };
  return {
    dueAt,
    reason: t("session.week-pm-view.reason", {
      lead: t("session.week-pm-view.lead.forecast", {
        day: dayLabel(pm.day),
      }),
      window: windowText(pm.window, "on_time", at, true),
    }),
    noForecast: false,
  };
}

/** A member line's due point: `due Thu 17`, `due at 3,250 hr`. */
export function weekPmMemberDue(
  pm: WeekPm,
  at: WeekPmPlace,
  f: WeekPmFormat,
): string | null {
  if (pm.governing === "meter" && pm.due_reading)
    return t("session.week-pm-view.dueAt", {
      reading: f.reading(pm.due_reading.value, pm.due_reading.unit),
    });
  return pm.day === null
    ? null
    : t("session.week-pm-view.dueOn", { day: dayText(pm.day, at) });
}

export interface WeekPmGroupLines {
  reading: WeekPmReading;
  /** `Both on time`, `All 3 on time`, `3 on time, 1 late here`. */
  status: string;
  /** `Shared window Tue 15 – Sat 19`, or `No shared window this week`. */
  reason: string;
}

/** `Shared window Mon 14 – Sun 20` or `No shared window this week`: a Backlog group has nothing placed to read. */
export function weekPmSharedText(
  shared: WeekPmDaysWindow | null,
  at: WeekPmPlace,
): string {
  if (shared === null) return t("session.week-pm-view.noShared");
  const range =
    shared.through === null
      ? t("session.week-pm-view.window.from", { day: dayText(shared.from, at) })
      : shared.from === shared.through
        ? dayText(shared.from, at)
        : rangeText(shared.from, shared.through, at);
  return t("session.week-pm-view.shared", { range });
}

export function weekPmGroupStatusText(
  group: WeekPmGroupReading,
  size: number,
): string {
  if (group.allOnTime)
    return size === 2
      ? t("session.week-pm-view.group.bothOnTime")
      : t("session.week-pm-view.group.allOnTime", { count: size });
  return (["on_time", "early", "late"] as const)
    .filter((r) => group.counts[r] > 0)
    .map((r) =>
      t(`session.week-pm-view.group.count.${r}`, { count: group.counts[r] }),
    )
    .join(t("session.week-pm-view.group.joiner"));
}

/** A placed group's reading on `day`, or null when a member has none to read. */
export function weekPmGroupLines(
  pms: readonly WeekPm[],
  shared: WeekPmDaysWindow | null,
  day: string,
  at: WeekPmPlace,
): WeekPmGroupLines | null {
  const group = weekPmGroupReading(pms, day);
  if (!group) return null;
  return {
    reading: group.reading,
    status: weekPmGroupStatusText(group, pms.length),
    reason: weekPmSharedText(shared, at),
  };
}

/**
 * The opened group's two lines per work order: `Due at 14,500 hr · forecast
 * Thu 17 Dec` or `Due Wed 16 Dec`, then `On time 14,450–14,550 hr · forecast
 * Tue 15 – Sun 20 Dec` or `On time Sun 13 – Sat 19 Dec`.
 */
export function weekPmSheetLines(
  pm: WeekPm,
  f: WeekPmFormat,
  weekStart: string,
): { due: string | null; onTime: string | null; noForecast: boolean } {
  const at: WeekPmPlace = { weekStart, sheet: true };
  const meter =
    pm.due_reading && pm.governing !== "time" ? pm.due_reading : null;
  const window = pm.window;
  if (meter) {
    const dueAt = f.reading(meter.value, meter.unit);
    const points = f.readingRange(meter.from, meter.through, meter.unit);
    if (pm.day === null || window === null)
      return {
        due: t("session.week-pm-view.sheet.dueAt", { reading: dueAt }),
        onTime: weekPmNoForecastText(pm.no_forecast ?? "no_readings"),
        noForecast: true,
      };
    return {
      due: t("session.week-pm-view.sheet.dueAtForecast", {
        reading: dueAt,
        day: dayLabel(pm.day),
      }),
      onTime: t("session.week-pm-view.sheet.onTimeReading", {
        points,
        window: forecastWindowText(window, at),
      }),
      noForecast: false,
    };
  }
  if (pm.day === null || window === null)
    return { due: null, onTime: null, noForecast: false };
  return {
    due: t("session.week-pm-view.lead.due", { day: dayLabel(pm.day) }),
    onTime:
      window.kind === "days" && window.through !== null
        ? window.from === window.through
          ? t("session.week-pm-view.sheet.onTimeOnly", {
              day: dayLabel(window.from),
            })
          : t("session.week-pm-view.sheet.onTime", {
              range: rangeText(window.from, window.through, at),
            })
        : null,
    noForecast: false,
  };
}

/** `forecast Tue 15 – Sun 20 Dec`, and the honest short forms. */
function forecastWindowText(window: WeekPmWindow, at: WeekPmPlace): string {
  if (window.kind === "ended") return t("session.week-pm-view.window.ended");
  if (window.through === null)
    return t("session.week-pm-view.sheet.forecastFrom", {
      day: dayText(window.from, at),
    });
  if (window.opened)
    return t("session.week-pm-view.sheet.forecastThrough", {
      day: dayText(window.through, at),
    });
  return t("session.week-pm-view.sheet.forecastRange", {
    range:
      window.from === window.through
        ? dayText(window.from, at)
        : rangeText(window.from, window.through, at),
  });
}

/** Why a draft left a PM in the backlog, ending with what the Planner does. */
export function weekPmHoldText(hold: WeekPmHold): string {
  switch (hold.kind) {
    case "late":
    case "needs_planning":
    case "no_estimate":
    case "no_open_slot":
      return t(`session.week-pm-view.hold.${hold.kind}`);
  }
  const why =
    hold.kind === "no_forecast"
      ? weekPmNoForecastText(hold.reason)
      : hold.kind === "no_shared_window"
        ? t("session.week-pm-view.hold.no_shared_window")
        : t("session.week-pm-view.hold.noOnTimeShift");
  return t("session.week-pm-view.hold.chooseYourself", { why });
}
