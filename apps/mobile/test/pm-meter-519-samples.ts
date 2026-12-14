import type {
  MeterSummary,
  PmMeterInfo,
  PmRow,
  PmTriggers,
} from "@hum/session";
import { newPmDraft, type PmDraft } from "@hum/session";

// Invented sample for the #519 phone pieces, as in DESIGN.md "PM setup
// (meter and whichever-first triggers)": Air Compressor AC-2 with Run hours
// (14,020 hr on 14 Nov, 14,280 hr on 7 Dec, 11.3 hr a day), Motor starts
// with no readings and Hour meter B with no confirmed reading.

export const ASSET = "a0000000-0000-4000-8000-000000000001";
export const RUN_HOURS = "b0000000-0000-4000-8000-000000000001";
export const STARTS = "b0000000-0000-4000-8000-000000000002";
export const HOUR_B = "b0000000-0000-4000-8000-000000000003";
export const ADDED = "b0000000-0000-4000-8000-000000000004";
export const PM = "c0000000-0000-4000-8000-000000000001";
export const SITE = "d0000000-0000-4000-8000-000000000001";
export const today = "2026-12-08";
export const now = "2026-12-08T09:41:00.000Z";
export const timeZone = "America/Chicago";

const point = (id: string, value: number, at: string) => ({
  id,
  value,
  at,
  adjustment: 0,
});

export const runHours: MeterSummary = {
  id: RUN_HOURS,
  asset_id: ASSET,
  name: "Run hours",
  kind: "hours",
  unit: "hr",
  flag_multiple: 3,
  created_at: "2026-10-01T12:00:00.000Z",
  last_confirmed: point("p-2", 14_280, "2026-12-07T14:55:00.000Z"),
  recent_confirmed: [
    point("p-1", 14_020, "2026-11-14T14:55:00.000Z"),
    point("p-2", 14_280, "2026-12-07T14:55:00.000Z"),
  ],
  flagged: 0,
  has_readings: true,
};

export const motorStarts: MeterSummary = {
  id: STARTS,
  asset_id: ASSET,
  name: "Motor starts",
  kind: "counter",
  unit: "starts",
  flag_multiple: 3,
  created_at: "2026-10-01T12:00:00.000Z",
  last_confirmed: null,
  recent_confirmed: [],
  flagged: 0,
  has_readings: false,
};

export const hourMeterB: MeterSummary = {
  ...motorStarts,
  id: HOUR_B,
  name: "Hour meter B",
  kind: "hours",
  unit: "hr",
  has_readings: true,
  flagged: 1,
};

export const meters = [runHours, motorStarts, hourMeterB];

export function draft(over: Partial<PmDraft> = {}): PmDraft {
  return {
    ...newPmDraft(today, ASSET),
    title: "Compressor service",
    interval_days: "90",
    lead_days: "7",
    ...over,
  };
}

export const info = (
  value: number | null,
  average: number | null,
  reason: PmMeterInfo["no_forecast"] = average === null ? "few_readings" : null,
  at = "2026-12-07T14:55:00.000Z",
): PmMeterInfo => ({
  id: RUN_HOURS,
  name: "Run hours",
  unit: "hr",
  kind: "hours",
  last_confirmed: value === null ? null : { value, at },
  average_per_day: average,
  no_forecast: reason,
  readings_to_check: 0,
});

export const time = {
  start_on: "2026-11-14",
  due_on: "2027-02-12",
  lead_on: "2027-02-05",
  interval_days: 90,
  used_days: 24,
  window_days: 9,
};

export const meter = {
  start: 14_020,
  due: 14_520,
  lead: 14_470,
  interval: 500,
  used: 260,
  window: 50,
  forecast: { kind: "date", on: "2026-12-29", average: 11.3 },
} satisfies PmTriggers["meter"];

export const triggers = (over: Partial<PmTriggers> = {}): PmTriggers => ({
  time,
  meter,
  likely_first: "meter",
  same_day: false,
  ...over,
});

/** A meter-only PM's time fields. */
export const noTime = {
  interval_days: null,
  start_on: null,
  lead_days: null,
  next_due_on: null,
} as const;

export function pmRow(over: Partial<PmRow> = {}): PmRow {
  return {
    id: PM,
    site_id: SITE,
    code: "PM-0042",
    asset_id: ASSET,
    title: "Compressor service",
    sub_type_id: null,
    mode: "fixed",
    interval_days: 90,
    start_on: "2026-11-14",
    lead_days: 7,
    meter_id: RUN_HOURS,
    meter_interval: 500,
    start_reading: 14_020,
    meter_lead_percent: 10,
    next_due_reading: 14_520,
    meter: info(14_280, 11.3),
    estimated_hours: null,
    default_crew_id: null,
    urgency: "normal",
    tolerance_share: null,
    switched_off: false,
    next_due_on: "2027-02-12",
    cycle_index: 1,
    version: 1,
    group_key: null,
    state: "on",
    open_due_on: null,
    open_due_reading: null,
    opens_at: { reading: 14_470, on: "2027-02-05" },
    triggers: triggers(),
    ...over,
  };
}
