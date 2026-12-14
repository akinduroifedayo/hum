import type {
  MeterSummary,
  PmMeterInfo,
  PmRow,
  PmTriggers,
} from "@hum/session";

// Invented samples for the #519 web pieces, after DESIGN.md "PM setup (meter
// and whichever-first triggers)": Air Compressor AC-2 with Run hours (14,020
// hr on 14 Nov, 14,280 hr on 7 Dec, 11.3 hr a day), Motor starts with no
// readings and Hour meter B with no confirmed reading.

export const ASSET = "a0000000-0000-4000-8000-000000000001";
export const OTHER_ASSET = "a0000000-0000-4000-8000-000000000002";
export const RUN_HOURS = "b0000000-0000-4000-8000-000000000001";
export const STARTS = "b0000000-0000-4000-8000-000000000002";
export const HOUR_B = "b0000000-0000-4000-8000-000000000003";
export const ADDED = "b0000000-0000-4000-8000-000000000004";
export const PM = "c0000000-0000-4000-8000-000000000001";
export const SITE = "d0000000-0000-4000-8000-000000000001";
export const ORDER = "e0000000-0000-4000-8000-000000000001";
export const today = "2026-12-08";
export const now = "2026-12-08T15:41:00.000Z";
export const timeZone = "America/Chicago";

const point = (id: string, value: number, at: string) => ({
  id,
  value,
  at,
  adjustment: 0,
});

const meter = (
  id: string,
  name: string,
  extra: Partial<MeterSummary>,
): MeterSummary => ({
  id,
  asset_id: ASSET,
  name,
  kind: "hours",
  unit: "hr",
  flag_multiple: 3,
  created_at: "2026-10-01T12:00:00.000Z",
  last_confirmed: null,
  recent_confirmed: [],
  flagged: 0,
  has_readings: false,
  ...extra,
});

export const runHours = meter(RUN_HOURS, "Run hours", {
  last_confirmed: point("p-2", 14_280, "2026-12-07T14:55:00.000Z"),
  recent_confirmed: [
    point("p-1", 14_020, "2026-11-14T14:55:00.000Z"),
    point("p-2", 14_280, "2026-12-07T14:55:00.000Z"),
  ],
  has_readings: true,
});
export const motorStarts = meter(STARTS, "Motor starts", {
  kind: "counter",
  unit: "starts",
});
export const hourMeterB = meter(HOUR_B, "Hour meter B", {
  has_readings: true,
  flagged: 1,
});
export const otherAssetMeter: MeterSummary = {
  ...meter(ADDED, "Belt hours", {}),
  asset_id: OTHER_ASSET,
};

export const runInfo: PmMeterInfo = {
  id: RUN_HOURS,
  name: "Run hours",
  unit: "hr",
  kind: "hours",
  last_confirmed: { value: 14_280, at: "2026-12-07T14:55:00.000Z" },
  average_per_day: 11.3,
  no_forecast: null,
  readings_to_check: 0,
};

export const timeFacts: NonNullable<PmTriggers["time"]> = {
  start_on: "2026-11-14",
  due_on: "2027-02-12",
  lead_on: "2027-02-05",
  interval_days: 90,
  used_days: 24,
  window_days: 9,
};

export const meterFacts: NonNullable<PmTriggers["meter"]> = {
  start: 14_020,
  due: 14_520,
  lead: 14_470,
  interval: 500,
  used: 260,
  window: 50,
  forecast: { kind: "date", on: "2026-12-29", average: 11.3 },
};

/** Every 90 days from 14 Nov 2026 and every 500 hr from 14,020 hr, both 10% lead. */
export const bothTriggers: PmTriggers = {
  time: timeFacts,
  meter: meterFacts,
  likely_first: "meter",
  same_day: false,
};

export function pmRow(extra: Partial<PmRow> = {}): PmRow {
  return {
    id: PM,
    site_id: SITE,
    code: "PM-0215",
    asset_id: ASSET,
    title: "Change compressor oil",
    sub_type_id: null,
    mode: "fixed",
    interval_days: 90,
    start_on: "2026-11-14",
    lead_days: 7,
    meter_id: RUN_HOURS,
    meter_interval: 500,
    start_reading: 14_020,
    meter_lead_percent: 10,
    meter: runInfo,
    triggers: bothTriggers,
    opens_at: { reading: 14_470, on: "2027-02-05" },
    open_due_on: null,
    open_due_reading: null,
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
    ...extra,
  };
}

/** A meter-only PM: no time trigger. */
export function meterOnlyRow(extra: Partial<PmRow> = {}): PmRow {
  return pmRow({
    interval_days: null,
    start_on: null,
    lead_days: null,
    next_due_on: null,
    triggers: { ...bothTriggers, time: null, likely_first: null },
    opens_at: { reading: 14_470, on: null },
    ...extra,
  });
}
