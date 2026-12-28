import { meterForecast } from "./meter-forecast.ts";
import type { MeterSummary } from "./meters.ts";
import { type PmMeterInfo, pmNoForecast } from "./pm-meter.ts";
import { PM_DEFAULT_SHARE, pmNextDue, startPm } from "./pm-schedule.ts";
import {
  checkPmMeter,
  type PmDraft,
  type PmDraftCheck,
  type PmField,
  type PmMeterField,
  type PmMeterFieldProblem,
  type PmTriggerChoice,
} from "./pms.ts";

/** What the meter option and the start reading's help say about its readings. */
export type PmMeterReadingState =
  | { kind: "confirmed"; value: number; at: string }
  | { kind: "no_readings" }
  | { kind: "no_confirmed" };

export interface PmMeterChoice {
  id: string;
  name: string;
  unit: string;
  kind: "hours" | "counter";
  reading: PmMeterReadingState;
}

/** The asset's meters for the `Meter` select, in the order given. */
export function pmMeterChoices(
  meters: readonly MeterSummary[],
  assetId: string,
): PmMeterChoice[] {
  return meters
    .filter((m) => m.asset_id === assetId)
    .map((m) => ({
      id: m.id,
      name: m.name,
      unit: m.unit,
      kind: m.kind,
      reading: m.last_confirmed
        ? {
            kind: "confirmed",
            value: m.last_confirmed.value,
            at: m.last_confirmed.at,
          }
        : { kind: m.has_readings ? "no_confirmed" : "no_readings" },
    }));
}

/** The forecast facts the preview needs, worked out as the server does. */
export function pmMeterInfoOf(meter: MeterSummary, now: string): PmMeterInfo {
  const last = meter.last_confirmed;
  const forecast = meterForecast(meter.recent_confirmed, now);
  return {
    id: meter.id,
    name: meter.name,
    unit: meter.unit,
    kind: meter.kind,
    last_confirmed: last
      ? { value: last.value, at: new Date(last.at).toISOString() }
      : null,
    average_per_day: forecast.average,
    no_forecast: pmNoForecast({
      has_readings: meter.has_readings,
      last_confirmed: last,
      no_forecast: forecast.none,
    }),
    readings_to_check: meter.flagged,
  };
}

/** Picks a meter; the start reading becomes its last confirmed reading, or blank. */
export function pmPickMeter(draft: PmDraft, meter: PmMeterChoice): PmDraft {
  return {
    ...draft,
    meter_id: meter.id,
    start_reading:
      meter.reading.kind === "confirmed" ? String(meter.reading.value) : "",
  };
}

/** A meter field's problem, one-to-one with `session.pm-meter.problem.*`. */
export type PmMeterReason =
  | "choose_meter"
  | "interval_above_zero"
  | "start_blank"
  | "start_zero_or_more"
  | "whole_percent";

export function pmMeterReason(
  field: PmMeterField,
  problem: PmMeterFieldProblem,
): PmMeterReason {
  switch (field) {
    case "meter_id":
      return "choose_meter";
    case "meter_interval":
      return "interval_above_zero";
    case "start_reading":
      return problem === "blank" ? "start_blank" : "start_zero_or_more";
    case "meter_lead_percent":
      return "whole_percent";
  }
}

export type PmMeterReadout =
  /** `decimals`: enough to show the exact threshold, finer than the inputs when needed. */
  | {
      kind: "ready";
      opens_at: number;
      before_due: number;
      due: number;
      decimals: number;
    }
  | { kind: "needs_start" }
  | { kind: "invalid" }
  | { kind: "no_meter" };

export interface PmMeterSetup {
  /** The start reading's help; null before a meter is chosen. */
  start: PmMeterReadingState | null;
  limits: {
    interval_above: number;
    start_at_least: number;
    lead_percent: { min: number; max: number; default: number };
  };
  readout: PmMeterReadout;
  reasons: Partial<Record<PmMeterField, PmMeterReason>>;
}

const tidy = (n: number) => Math.round(n * 1e9) / 1e9;
const decimalsOf = (n: number) =>
  (n.toFixed(9).replace(/0+$/, "").split(".")[1] ?? "").length;

/** The meter block's help, limits, live lead readout and field reasons. */
export function pmMeterSetup(
  draft: PmDraft,
  meter: PmMeterChoice | undefined,
  meters?: readonly { id: string; asset_id: string }[],
): PmMeterSetup {
  const check = checkPmMeter(draft, meters);
  const reasons: PmMeterSetup["reasons"] = {};
  for (const [field, problem] of Object.entries(check.problems) as [
    PmMeterField,
    PmMeterFieldProblem,
  ][])
    reasons[field] = pmMeterReason(field, problem);
  return {
    start: meter ? meter.reading : null,
    limits: {
      interval_above: 0,
      start_at_least: 0,
      lead_percent: { min: 0, max: 99, default: PM_DEFAULT_SHARE * 100 },
    },
    readout: readout(draft, check),
    reasons,
  };
}

function readout(
  draft: PmDraft,
  check: ReturnType<typeof checkPmMeter>,
): PmMeterReadout {
  const { problems, meter } = check;
  if (problems.meter_id) return { kind: "no_meter" };
  if (!meter)
    return problems.start_reading === "blank" &&
      Object.keys(problems).length === 1
      ? { kind: "needs_start" }
      : { kind: "invalid" };
  const next = pmNextDue(
    startPm(
      {
        kind: "asset",
        mode: draft.mode,
        time: null,
        meter: {
          interval: meter.interval,
          lead_share: meter.lead_percent / 100,
          start_reading: meter.start_reading,
          tolerance_share: PM_DEFAULT_SHARE,
        },
        asset_ids: ["asset"],
      },
      { day: 0, assets: { asset: "in_service" } },
    ).state,
  ).meter;
  if (!next) return { kind: "invalid" };
  const due = tidy(next.due);
  const opensAt = tidy(next.lead);
  const beforeDue = tidy(next.due - next.lead);
  return {
    kind: "ready",
    opens_at: opensAt,
    before_due: beforeDue,
    due,
    decimals: Math.max(...[due, opensAt, beforeDue].map(decimalsOf)),
  };
}

const FORM_ORDER: readonly (PmField | PmMeterField)[] = [
  "asset_id",
  "title",
  "interval_days",
  "start_on",
  "lead_days",
  "meter_id",
  "meter_interval",
  "start_reading",
  "meter_lead_percent",
  "tolerance_share",
  "estimated_hours",
];
const TIME_FIELDS: readonly string[] = [
  "interval_days",
  "start_on",
  "lead_days",
];
const METER_FIELDS: readonly string[] = [
  "meter_id",
  "meter_interval",
  "start_reading",
  "meter_lead_percent",
];

/**
 * The fields to fix for the picked trigger, in form order, for `Fix N
 * fields to save this PM`; the first one takes focus.
 */
export function pmProblemFields(
  check: PmDraftCheck,
  trigger: PmTriggerChoice,
): (PmField | PmMeterField)[] {
  return FORM_ORDER.filter(
    (field) =>
      (field in check.problems || field in check.meterProblems) &&
      !(trigger === "meter" && TIME_FIELDS.includes(field)) &&
      !(trigger === "time" && METER_FIELDS.includes(field)),
  );
}
