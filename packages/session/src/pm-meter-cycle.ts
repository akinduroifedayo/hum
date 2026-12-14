import { t } from "@hum/i18n/session";
import { intervalDay } from "./pm-interval-proposal.ts";
import {
  type PmAnyOpenOrder,
  type PmOutcome,
  type PmRow,
  type PmRowOpenOrder,
  type PmSkipTarget,
  type PmView,
  readPmRowOpenOrder,
} from "./pms.ts";
import type { WorkOrder } from "./work-orders.ts";

/** How a platform prints a day and a reading; the words around them are shared. */
export interface PmPointFormat {
  day: (iso: string) => string;
  days: (count: number) => string;
  reading: (value: number) => string;
}

interface Points {
  due_on: string | null;
  due_reading?: number | null;
}

/** A cycle's due point or points: `14,520 hr`, `14,520 hr or 12 Feb 2027`. Null with neither. */
export function pmPointsText(at: Points, f: PmPointFormat): string | null {
  const day = at.due_on === null ? null : f.day(at.due_on);
  if (at.due_reading == null) return day;
  const reading = f.reading(at.due_reading);
  return day === null
    ? reading
    : t("session.pm-meter.cycle.points", { reading, day });
}

/** The cycle a skip would end, on any trigger: a meter-only cycle has no day. */
export interface PmRowSkipTarget extends Omit<PmSkipTarget, "order"> {
  due_reading: number | null;
  order: PmAnyOpenOrder | null;
}

export function pmRowSkipTarget(
  view: Pick<PmView<PmRow>, "pm" | "state" | "pausedBy">,
  open: PmRowOpenOrder | null,
): PmRowSkipTarget | null {
  const { pm } = view;
  if (view.state === "ended" || pm.switched_off) return null;
  const due: Points = open ?? {
    due_on: pm.next_due_on,
    due_reading: pm.next_due_reading,
  };
  const reading = due.due_reading ?? null;
  if (!open && due.due_on === null && reading === null) return null;
  return {
    cycle_index: pm.cycle_index,
    due_on: due.due_on,
    due_reading: reading,
    order: open,
    pausedBy: view.pausedBy,
  };
}

/** `Skip cycle due 14,520 hr?`, or null with no due point to name. */
export function pmSkipTitle(at: Points, f: PmPointFormat): string | null {
  const due = pmPointsText(at, f);
  return due && t("session.pm-meter.cycle.skip", { due });
}

/** The PM a work order was made from, with the points and windows recorded on the order. */
export interface PmOrderSource {
  pmId: string;
  code: string | null;
  title: string | null;
  /** The unit of the meter it is due on, when the reader has it. */
  unit: string | null;
  order: PmRowOpenOrder;
}

/** A generated work order's PM, on any trigger: `order.pm` holds dated orders only. */
export function pmOrderSource(order: WorkOrder): PmOrderSource | null {
  const { pm, pm_meter: meter } = order;
  const on = pm ?? meter;
  const pmId = pm?.id ?? meter?.pm_id;
  if (!on || !pmId) return null;
  const read = readPmRowOpenOrder({
    id: order.id,
    code: order.code,
    status: order.status,
    group_key: pm?.group_key,
    pm_cycle_index: on.cycle_index,
    pm_version: on.version,
    pm_due_on: pm?.due_on,
    pm_tolerance_days: pm?.tolerance_days,
    pm_due_reading: meter?.due_reading,
    pm_tolerance_reading: meter?.tolerance_reading,
  });
  return (
    read && {
      pmId,
      code: on.code ?? null,
      title: on.title ?? null,
      unit: meter?.unit ?? null,
      order: read,
    }
  );
}

/** The PM's open order among the synced work orders, on any trigger (`pmOpenOrderOf` reads dated ones only). */
export function pmRowOpenOrderOf(
  pm: Pick<PmRow, "id" | "cycle_index">,
  orders: readonly WorkOrder[],
): PmRowOpenOrder | null {
  for (const order of orders) {
    const made = pmOrderSource(order);
    if (made?.pmId !== pm.id) continue;
    if (made.order.cycle_index !== pm.cycle_index) continue;
    if (["complete", "closed", "cancelled"].includes(order.status)) continue;
    return made.order;
  }
  return null;
}

/** An open order's recorded points and windows, or null on a time-only order. */
export function pmOpenOrderText(
  order: PmRowOpenOrder,
  f: PmPointFormat & {
    dayRange: (from: string, through: string) => string;
    readingRange: (from: number, through: number) => string;
  },
): { due: string; window: string | null; caption: string | null } | null {
  if (order.due_reading === null) return null;
  const due = pmPointsText(order, f);
  if (due === null) return null;
  const reading =
    order.reading_from !== null && order.reading_through !== null
      ? f.readingRange(order.reading_from, order.reading_through)
      : null;
  const day =
    order.on_time_from !== null && order.on_time_through !== null
      ? f.dayRange(order.on_time_from, order.on_time_through)
      : null;
  return {
    due,
    window:
      reading !== null && day !== null
        ? t("session.pm-meter.cycle.points", { reading, day })
        : (reading ?? day),
    caption:
      order.due_on !== null && order.code
        ? t("session.pm-meter.cycle.openCaption", { order: order.code })
        : null,
  };
}

/** `3 Feb at 14,990 hr`, or the day alone when no reading was recorded. */
export function pmEndedText(
  outcome: Pick<PmOutcome, "ended_on" | "ended_reading">,
  f: Pick<PmPointFormat, "day" | "reading">,
): string {
  const day = f.day(outcome.ended_on);
  return outcome.ended_reading == null
    ? day
    : t("session.pm-meter.cycle.endedAt", {
        day,
        reading: f.reading(outcome.ended_reading),
      });
}

/**
 * `Last outcome` for a cycle completed with failed steps: `Complete with 1
 * failed step`, then `Late · WO-2391 · Tue 3 Nov 2026`. `word` is the
 * platform's on-time word for the outcome. Null for any other cycle.
 */
export function pmFailedStepsText(
  outcome: PmOutcome,
  at: { word: string; reading: (value: number) => string },
): { title: string; line: string } | null {
  if (!["on_time", "early", "late"].includes(outcome.outcome)) return null;
  if (!outcome.failed_steps) return null;
  const ended = pmEndedText(outcome, {
    day: (iso) => intervalDay(iso, { weekday: true }),
    reading: at.reading,
  });
  return {
    title: t("session.pm-meter.cycle.failedSteps", {
      count: outcome.failed_steps,
    }),
    line: [at.word, outcome.work_order_code, ended].filter(Boolean).join(" · "),
  };
}

/**
 * `Meter governed: 94% of 500 hr vs 67% of 90 days`, for a finished cycle of
 * a combined PM. The shares are the scheduler's record, never worked out here.
 */
export function pmGovernedText(
  outcome: PmOutcome,
  f: PmPointFormat,
): string | null {
  if (!["on_time", "early", "late"].includes(outcome.outcome)) return null;
  const { governing, time_share, meter_share } = outcome;
  const days = outcome.time_interval_days;
  const interval = outcome.meter_interval;
  if (
    !governing ||
    time_share == null ||
    meter_share == null ||
    days == null ||
    interval == null
  )
    return null;
  const of = (share: number, of: string) =>
    t("session.pm-meter.cycle.share", { percent: Math.round(share * 100), of });
  const time = of(time_share, f.days(days));
  const meter = of(meter_share, f.reading(interval));
  return governing === "meter"
    ? t("session.pm-meter.cycle.meterGoverned", { meter, time })
    : t("session.pm-meter.cycle.timeGoverned", { time, meter });
}

/** After `Save PM` with an order open: what that order keeps. */
export function pmSavedOrderText(
  order: PmRowOpenOrder,
  f: PmPointFormat,
): { title: string; body: string } | null {
  const due = pmPointsText(order, f);
  if (!order.code || due === null) return null;
  const at = { order: order.code, due };
  return {
    title: t("session.pm-meter.saved.title"),
    body:
      order.due_reading === null
        ? t("session.pm-meter.saved.date", at)
        : order.due_on === null
          ? t("session.pm-meter.saved.reading", at)
          : t("session.pm-meter.saved.points", at),
  };
}
