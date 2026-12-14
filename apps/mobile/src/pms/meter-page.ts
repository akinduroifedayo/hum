import { t } from "@hum/i18n/mobile";
import { t as sessionText } from "@hum/i18n/session";
import {
  dayLabel,
  dayWithYear,
  type MeterSummary,
  type PmOutcome,
  type PmPointFormat,
  type PmRowOpenOrder,
  type PmTriggerSettings,
  pmEndedText,
  pmFailedStepsText,
  pmGovernedText,
  pmOpenOrderText,
  pmOrderSource,
  pmPointsText,
  pmSavedOrderText,
  type WorkOrder,
} from "@hum/session";
import { numberText, readingText } from "../meters/copy.ts";
import type { PmDetail } from "./api.ts";
import { pmCopy } from "./copy.ts";
import {
  happenedText,
  outcomePill,
  type PmProvenance,
  pmProvenance,
  provenanceName,
  rangeText,
  windowText,
} from "./model.ts";
import type { PmNode } from "./store.ts";

/** A meter's name and unit, when the PM detail or the asset's meters give them. */
export interface MeterName {
  name: string;
  unit: string;
}

/** With no meter to name, a reading is the bare number: never an invented unit. */
export const readingOf =
  (unit: string | null) =>
  (value: number): string =>
    unit ? readingText(value, unit) : numberText(value);

export const pointFormat = (
  unit: string | null,
  day: (iso: string) => string = dayLabel,
): PmPointFormat => ({ day, days: pmCopy.days, reading: readingOf(unit) });

const tidy = (n: number) => Math.round(n * 1e9) / 1e9;

export interface SettingRow {
  label: string;
  value: string;
}

/**
 * A meter or combined trigger's settings (DESIGN.md, Next due on the PM
 * page): `Trigger` and `Interval` go above `Fixed or floating`, the rest
 * below it. `cycleStart` is this cycle's start reading on the PM page; a
 * version shows the start reading it was saved with. Null on time only.
 */
export function meterSettingRows(
  pm: Pick<PmTriggerSettings, "interval_days" | "start_on" | "lead_days"> &
    Partial<PmTriggerSettings>,
  at: { meter: MeterName | null; cycleStart: number | null },
): { top: SettingRow[]; rest: SettingRow[] } | null {
  if (pm.meter_id == null || pm.meter_interval == null) return null;
  const reading = readingOf(at.meter?.unit ?? null);
  const every = reading(pm.meter_interval);
  const days = pm.interval_days;
  const time = days !== null && pm.start_on !== null && pm.lead_days !== null;
  const percent = pm.meter_lead_percent ?? 10;
  const meterLead = t("mobile.pms.meter.leadShare", {
    percent,
    reading: reading(tidy((percent / 100) * pm.meter_interval)),
  });
  const start = at.cycleStart ?? pm.start_reading ?? null;
  const rest: SettingRow[] = [];
  if (time && pm.start_on !== null)
    rest.push({ label: pmCopy.startDate, value: dayWithYear(pm.start_on) });
  rest.push({
    label: sessionText("session.pm-meter.meter"),
    value: at.meter
      ? t("mobile.pms.meter.meterEvery", {
          meter: at.meter.name,
          reading: every,
        })
      : t("mobile.pms.meter.every", { reading: every }),
  });
  if (start !== null)
    rest.push({
      label: sessionText("session.pm-meter.start"),
      value:
        at.cycleStart === null
          ? reading(start)
          : t("mobile.pms.meter.startThisCycle", { reading: reading(start) }),
    });
  rest.push({
    label: t("mobile.pms.meter.lead"),
    value:
      time && pm.lead_days !== null
        ? t("mobile.pms.meter.leadBoth", {
            days: pmCopy.days(pm.lead_days),
            meter: meterLead,
          })
        : meterLead,
  });
  return {
    top: [
      {
        label: pmCopy.trigger,
        value: sessionText(
          time
            ? "session.pm-meter.trigger.both"
            : "session.pm-meter.trigger.meter",
        ),
      },
      {
        label: pmCopy.interval,
        value:
          days === null
            ? t("mobile.pms.meter.every", { reading: every })
            : `${pmCopy.every(days)} ${sessionText("session.pm-meter.register.or", { point: every })}`,
      },
    ],
    rest,
  };
}

/** The name and unit for a version's meter: the PM detail's, else the asset's. */
export function versionMeter(
  meterId: string | null,
  detail: { id: string; name: string; unit: string } | null | undefined,
  assetMeters: ReadonlyMap<string, { name: string; unit: string }> | undefined,
): MeterName | null {
  if (meterId === null) return null;
  const known =
    detail?.id === meterId ? detail : (assetMeters?.get(meterId) ?? null);
  return known ? { name: known.name, unit: known.unit } : null;
}

const openFormat = (unit: string | null, day?: (iso: string) => string) => ({
  ...pointFormat(unit, day),
  dayRange: rangeText,
  readingRange: (from: number, through: number) => {
    const range = t("mobile.pms.meter.readingRange", {
      from: numberText(from),
      to: numberText(through),
    });
    return unit ? t("mobile.meters.numberUnit", { value: range, unit }) : range;
  },
});

/** `Open work order` on a meter or combined order: its points, windows and caption. Null on a dated-only order. */
export function openOrderLines(
  open: PmRowOpenOrder,
  unit: string | null,
): string | null {
  const text = pmOpenOrderText(open, openFormat(unit));
  if (!text) return null;
  return [
    text.window ? pmCopy.openDue(text.due, text.window) : pmCopy.due(text.due),
    text.caption,
  ]
    .filter((line): line is string => line !== null)
    .join("\n");
}

/** A meter cycle's history row: its due point or points, how it ended and which trigger governed. Null keeps the #518 row. */
export function cycleRowText(
  outcome: PmOutcome,
  unit: string | null,
): { label: string; detail: string } | null {
  if (outcome.due_reading == null) return null;
  const f = pointFormat(unit);
  const due = pmPointsText(outcome, f);
  const label = due
    ? pmCopy.cycleDue(outcome.cycle_index, due)
    : pmCopy.cycle(outcome.cycle_index);
  const completed = ["on_time", "early", "late"].includes(outcome.outcome);
  const ended = pmCopy.happenedCompleted(pmEndedText(outcome, f));
  const happened = completed
    ? outcome.work_order_code
      ? pmCopy.withOrder(ended, outcome.work_order_code)
      : ended
    : happenedText(outcome);
  return {
    label,
    detail: [happened, pmGovernedText(outcome, f)]
      .filter((line): line is string => line !== null)
      .join("\n"),
  };
}

/**
 * `Last outcome` when its order was completed with failed steps. The synced
 * outcome has no count, so it comes from the PM detail's `outcomes`, by ID: a
 * detail read before this cycle ended says nothing about it. Null keeps the
 * outcome pill and its line.
 */
export function lastOutcomeFailed(
  last: PmOutcome,
  detail: readonly PmOutcome[] | undefined,
  unit: string | null,
): { title: string; detail: string } | null {
  const count = detail?.find((o) => o.id === last.id)?.failed_steps;
  if (count === undefined) return null;
  const f = pointFormat(unit);
  const text = pmFailedStepsText(
    { ...last, failed_steps: count },
    { word: outcomePill(last.outcome).label, reading: f.reading },
  );
  return (
    text && {
      title: text.title,
      detail: [text.line, pmGovernedText(last, f)].filter(Boolean).join("\n"),
    }
  );
}

/**
 * A saved PM's open order by its due reading: `due` for the lines that name
 * its points, `note` for a save that asks nothing. Null on a time-only order.
 */
export function savedOrderWords(detail: Pick<PmDetail, "open" | "pm">): {
  due: string;
  note: { title: string; body: string } | null;
} | null {
  const open = detail.open;
  if (!open || open.due_reading === null) return null;
  const f = pointFormat(detail.pm.meter?.unit ?? null, dayWithYear);
  const due = pmPointsText(open, f);
  return due === null
    ? null
    : { due: pmCopy.due(due), note: pmSavedOrderText(open, f) };
}

/**
 * The unit of a synced order's or cycle's readings. Its PM may have moved to
 * another meter since, and the phone has no PM versions, so the unit shows
 * only when it can't be wrong: the order is `open` (the server holds its meter
 * until it closes), the PM never changed meter, or all of the asset's meters
 * count the same thing. Else null, and the reading is a bare number.
 */
export function orderUnit(
  node: Pick<PmNode, "pm" | "firstMeter"> | undefined,
  meters: readonly Pick<MeterSummary, "id" | "unit">[] | null,
  open = false,
): string | null {
  if (!node || !meters) return null;
  if (node.firstMeter || (open && node.pm.meter_id))
    return meters.find((m) => m.id === node.pm.meter_id)?.unit ?? null;
  const [unit, ...others] = new Set(meters.map((m) => m.unit));
  return others.length ? null : (unit ?? null);
}

/**
 * The PM a work order was made from, on any trigger, with the points and
 * windows recorded on the order. `unit` is `orderUnit`'s, for an order that
 * came without one.
 */
export function orderProvenance(
  order: WorkOrder,
  unit: string | null,
): PmProvenance | null {
  const made = pmOrderSource(order);
  if (!made || made.order.due_reading === null) return pmProvenance(order);
  const { code, title } = made;
  const { version } = made.order;
  const text = pmOpenOrderText(made.order, {
    ...openFormat(made.unit ?? unit, dayWithYear),
    dayRange: windowText,
  });
  return (
    text && {
      pmId: made.pmId,
      name: provenanceName(code, title),
      number: version,
      version: version === null ? null : pmCopy.version(version),
      due: text.due,
      window: text.window,
    }
  );
}
