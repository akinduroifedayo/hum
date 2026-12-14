import { t } from "@hum/i18n/mobile";
import { t as sessionText } from "@hum/i18n/session";
import {
  dayLabel,
  dayWithYear,
  type PmAfterSave,
  type PmOpenOrder,
  type PmOutcome,
  type PmPointFormat,
  type PmRowOpenOrder,
  type PmTriggerSettings,
  pmAfterSave,
  pmEndedText,
  pmGovernedText,
  pmOpenOrderText,
  pmPointsText,
  pmSavedOrderText,
} from "@hum/session";
import { numberText, readingText } from "../meters/copy.ts";
import type { PmDetail } from "./api.ts";
import { pmCopy } from "./copy.ts";
import { happenedText, rangeText } from "./model.ts";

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

/** `Open work order` on a meter or combined order: its points, windows and caption. Null on a dated-only order. */
export function openOrderLines(
  open: PmRowOpenOrder,
  unit: string | null,
): string | null {
  const text = pmOpenOrderText(open, {
    ...pointFormat(unit),
    dayRange: rangeText,
    readingRange: (from, through) => {
      const range = t("mobile.pms.meter.readingRange", {
        from: numberText(from),
        to: numberText(through),
      });
      return unit
        ? t("mobile.meters.numberUnit", { value: range, unit })
        : range;
    },
  });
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
 * What follows a save on a meter or combined PM. `pmAfterSave` reads only
 * the order's version, so a meter-only order goes in with its day blank and
 * every line that names the due point takes `due` instead. Null on a
 * time-only order: the #521 flow runs as it is.
 */
export function meterAfterSave(
  detail: Pick<PmDetail, "version" | "open" | "pm">,
  may: { apply: boolean },
): {
  outcome: PmAfterSave;
  due: string;
  note: { title: string; body: string } | null;
} | null {
  const open = detail.open;
  if (!open || open.due_reading === null) return null;
  const f = pointFormat(detail.pm.meter?.unit ?? null, dayWithYear);
  const due = pmPointsText(open, f);
  if (due === null) return null;
  const outcome = pmAfterSave(
    { version: detail.version, open: { ...open, due_on: open.due_on ?? "" } },
    may,
  );
  return {
    outcome,
    due: pmCopy.due(due),
    note: outcome.kind === "none" ? pmSavedOrderText(open, f) : null,
  };
}

/** The order as #518 and #521 read it: one with a due day. */
export function datedOpen(open: PmRowOpenOrder | null): PmOpenOrder | null {
  return open?.due_on ? { ...open, due_on: open.due_on } : null;
}
