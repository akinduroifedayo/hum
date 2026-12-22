import { isBacklogOrder, weekDaysOf } from "./planner-week.ts";
import {
  type PmMeterForecast,
  type PmMeterInfo,
  type PmNoForecast,
  pmForecastFor,
} from "./pm-meter.ts";
import { type PmTrigger, pmDay } from "./pm-schedule.ts";
import { pmGroupKey, type WorkOrder } from "./work-orders.ts";

/**
 * PMs in the planner's week (#533; PM rules 6, 7 and 10, AI rule 1). The
 * facts the week shows for each PM work order, AI on or off: its due point,
 * the day it is due or forecast, its on-time window and its same-asset group.
 * Windows are the ones recorded on the work order, never worked out again
 * from the PM.
 */

export type PmNoDate = PmNoForecast | "zero_use";

export type WeekPmWindow =
  /** Days that are on time. `through` is null when the meter shows no use, so no end can be forecast. */
  | {
      kind: "days";
      from: string;
      through: string | null;
      forecast: boolean;
      opened: boolean;
    }
  /** The last confirmed reading is already past the window's end. */
  | { kind: "ended" };

type DaysWindow = Extract<WeekPmWindow, { kind: "days" }>;
export type WeekPmDaysWindow = DaysWindow;

export interface WeekPm {
  work_order_id: string;
  asset_id: string | null;
  due_this_week: boolean;
  /** The recorded time point, and the recorded meter point with its tolerance points. */
  due_on: string | null;
  due_reading: {
    value: number;
    from: number;
    through: number;
    unit: string | null;
  } | null;
  /** Of the recorded due reading. Null without one, or once the work order is finished. */
  forecast: PmMeterForecast | null;
  /** The trigger whose day comes first, time on a tie: `day` and `window` are its own. Null with no day. */
  governing: PmTrigger | null;
  day: string | null;
  window: WeekPmWindow | null;
  /** Why there is no day, when there is none. */
  no_forecast: PmNoDate | null;
  /** Same asset, due the same week; null for a route's order, a finished order, or one with no day. */
  group_key: string | null;
}

/** The holds that need no detail; from `late` on, only a recovery plan gives them (#1265). */
export const WEEK_PM_PLAIN_HOLDS = [
  "no_shared_window",
  "outside_window",
  "late",
  "needs_planning",
  "no_estimate",
  "no_open_slot",
] as const;

/** Why a draft leaves a PM in the backlog. */
export type WeekPmHold =
  | { kind: "no_forecast"; reason: PmNoDate }
  | { kind: (typeof WEEK_PM_PLAIN_HOLDS)[number] };

const finished = (order: WorkOrder) =>
  order.status === "complete" || order.status === "closed";

/**
 * The meter window: the forecast days of the two tolerance points. Once the
 * lower point is reached it opens today; past the upper point it has ended.
 */
function meterWindow(
  reading: NonNullable<WorkOrder["pm_meter"]>,
  meter: PmMeterInfo,
  today: string,
): WeekPmWindow {
  const last = meter.last_confirmed?.value ?? null;
  if (last !== null && last > reading.reading_through) return { kind: "ended" };
  const at = (value: number) => pmForecastFor(value, meter, pmDay(today));
  const from = at(reading.reading_from);
  const through = at(reading.reading_through);
  return {
    kind: "days",
    from: from.kind === "date" ? from.on : today,
    through: through.kind === "date" ? through.on : null,
    forecast: true,
    opened: last !== null && last >= reading.reading_from,
  };
}

function weekPmOf(
  order: WorkOrder,
  meter: PmMeterInfo | undefined,
  today: string,
  week: ReadonlySet<string>,
): WeekPm | null {
  const { pm, pm_meter: reading } = order;
  if (order.status === "cancelled" || (!pm && !reading)) return null;
  const done = finished(order);
  if (done && !pm) return null;
  const forecast: PmMeterForecast | null =
    reading && !done
      ? meter
        ? pmForecastFor(reading.due_reading, meter, pmDay(today))
        : { kind: "no_forecast", reason: "no_readings" }
      : null;
  const time = pm && {
    trigger: "time" as const,
    day: pm.due_on,
    window: {
      kind: "days" as const,
      from: pm.on_time_from,
      through: pm.on_time_through,
      forecast: false,
      opened: false,
    },
  };
  const metered =
    reading && meter && forecast?.kind === "date"
      ? {
          trigger: "meter" as const,
          day: forecast.on,
          window: meterWindow(reading, meter, today),
        }
      : null;
  const governing =
    metered && (!time || metered.day < time.day) ? metered : time;
  const day = governing?.day ?? null;
  const placedElsewhere =
    order.scheduled_day !== null && !week.has(order.scheduled_day);
  const dueThisWeek = day === null ? !done && !placedElsewhere : week.has(day);
  const placedHere =
    order.scheduled_day !== null && week.has(order.scheduled_day);
  if (!dueThisWeek && !placedHere && !isBacklogOrder(order)) return null;
  return {
    work_order_id: order.id,
    asset_id: order.asset_id,
    due_this_week: dueThisWeek,
    due_on: pm?.due_on ?? null,
    due_reading: reading
      ? {
          value: reading.due_reading,
          from: reading.reading_from,
          through: reading.reading_through,
          unit: reading.unit ?? null,
        }
      : null,
    forecast,
    governing: governing?.trigger ?? null,
    day,
    window: governing?.window ?? null,
    no_forecast:
      governing || !forecast
        ? null
        : forecast.kind === "zero_use"
          ? "zero_use"
          : forecast.kind === "no_forecast"
            ? forecast.reason
            : null,
    group_key:
      !done && order.asset_id && day ? pmGroupKey(order.asset_id, day) : null,
  };
}

/** The PM work orders the week shows, by day: due in it, placed in it, or in the backlog. */
export function weekPms({
  weekStart,
  today,
  orders,
  meters,
}: {
  weekStart: string;
  today: string;
  orders: readonly WorkOrder[];
  /** The meter of each open meter order, by work order id. */
  meters: ReadonlyMap<string, PmMeterInfo>;
}): WeekPm[] {
  const week = new Set(weekDaysOf(weekStart));
  return orders
    .flatMap((order) => {
      const pm = weekPmOf(order, meters.get(order.id), today, week);
      return pm ? [{ pm, sort: order.code ?? order.id }] : [];
    })
    .sort(
      (a, b) =>
        Number(a.pm.day === null) - Number(b.pm.day === null) ||
        (a.pm.day ?? "").localeCompare(b.pm.day ?? "") ||
        a.sort.localeCompare(b.sort),
    )
    .map(({ pm }) => pm);
}

/** Where a day stands against the window: a warning for a person, a limit for a draft. Null with no window. */
export function pmPlacementReading(
  pm: Pick<WeekPm, "window">,
  day: string,
): "early" | "on_time" | "late" | null {
  const window = pm.window;
  if (!window) return null;
  if (window.kind === "ended") return "late";
  if (window.through !== null && day > window.through) return "late";
  if (day < window.from && !window.opened) return "early";
  return "on_time";
}

function sharedWindow(members: readonly WeekPm[]): DaysWindow | null {
  const windows: DaysWindow[] = [];
  for (const { window } of members) {
    if (window?.kind !== "days") return null;
    windows.push(window);
  }
  const from =
    windows
      .map((w) => w.from)
      .sort()
      .at(-1) ?? "";
  const through =
    windows.flatMap((w) => (w.through === null ? [] : [w.through])).sort()[0] ??
    null;
  if (through !== null && from > through) return null;
  return {
    kind: "days",
    from,
    through,
    forecast: windows.some((w) => w.forecast),
    opened: windows.every((w) => w.opened),
  };
}

/** Two or more of `pms` with one group key, and the days inside every member's window. */
export function weekPmGroups(pms: readonly WeekPm[]): {
  key: string;
  asset_id: string;
  members: WeekPm[];
  shared: DaysWindow | null;
}[] {
  const byKey = new Map<string, { asset_id: string; members: WeekPm[] }>();
  for (const pm of pms) {
    if (pm.group_key === null || pm.asset_id === null) continue;
    const group = byKey.get(pm.group_key);
    if (group) group.members.push(pm);
    else byKey.set(pm.group_key, { asset_id: pm.asset_id, members: [pm] });
  }
  return [...byKey]
    .filter(([, group]) => group.members.length >= 2)
    .map(([key, group]) => ({
      key,
      ...group,
      shared: sharedWindow(group.members),
    }));
}
