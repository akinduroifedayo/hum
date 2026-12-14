import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  assetPmDetail,
  type PmMeterInfo,
  type PmRow,
  type PmShownState,
  pmDueView,
  pmRowFacts,
} from "../src/index.ts";

const today = "2026-12-08";
const now = "2026-12-08T09:41:00.000Z";

const runHours = (over: Partial<PmMeterInfo> = {}): PmMeterInfo => ({
  id: "run-hours",
  name: "Run hours",
  unit: "hr",
  kind: "hours",
  last_confirmed: { value: 14_280, at: "2026-12-08T08:00:00.000Z" },
  average_per_day: 17.2,
  no_forecast: null,
  readings_to_check: 0,
  ...over,
});

const meterOnly: Partial<PmRow> = {
  interval_days: null,
  start_on: null,
  lead_days: null,
  next_due_on: null,
};

/** The row's line, from the points the shared scheduler gives for it. */
function line(
  over: Partial<PmRow> = {},
  at: {
    meter?: Partial<PmMeterInfo>;
    state?: PmShownState;
    open?: { due_on: string | null; due_reading: number | null };
  } = {},
) {
  const row: PmRow = {
    id: "pm",
    site_id: "site",
    code: "PM-0042",
    asset_id: "asset",
    title: "Compressor service",
    sub_type_id: null,
    mode: "fixed",
    interval_days: 90,
    start_on: "2026-11-14",
    lead_days: 7,
    meter_id: "run-hours",
    meter_interval: 500,
    start_reading: 14_020,
    meter_lead_percent: 10,
    next_due_on: "2027-02-12",
    next_due_reading: 14_520,
    estimated_hours: null,
    default_crew_id: null,
    urgency: "normal",
    tolerance_share: null,
    switched_off: false,
    cycle_index: 1,
    version: 1,
    group_key: null,
    ...over,
  };
  const state = at.state ?? (row.switched_off ? "switched_off" : "on");
  const pm = {
    ...row,
    state,
    ...pmRowFacts(row, {
      state,
      meter: runHours(at.meter),
      siteShare: 0.1,
      open: at.open ?? null,
      today,
    }),
  };
  return assetPmDetail(pm, pmDueView(pm, now, today), {
    today,
    reading: (value, unit) => `${value.toLocaleString("en-US")} ${unit}`,
  });
}

const noUse = { average_per_day: 0 };
const noForecast = (no_forecast: PmMeterInfo["no_forecast"]) => ({
  average_per_day: null,
  no_forecast,
});

describe("a PM row's timing on the asset's page (#1057)", () => {
  it("meter-only: the interval, the due reading and the forecast date", () => {
    assert.equal(
      line(meterOnly),
      "Every 500 hr · Next due 14,520 hr · about 22 Dec",
    );
  });

  it("keeps the steps between the interval and the next due", () => {
    assert.equal(
      line({ ...meterOnly, checklist: [] }),
      "Every 500 hr · No steps · Next due 14,520 hr · about 22 Dec",
    );
  });

  it("meter-only with no forecast gives the PM list's compact reason", () => {
    const reasons = {
      no_readings: "No forecast · No readings yet",
      no_confirmed: "No forecast · No confirmed reading yet",
      few_readings:
        "No forecast · needs two confirmed readings in the last 30 days",
      short_span:
        "No forecast · needs readings at least a day apart in the last 30 days",
    } as const;
    for (const [reason, words] of Object.entries(reasons))
      assert.equal(
        line(meterOnly, {
          meter: noForecast(reason as keyof typeof reasons),
        }),
        `Every 500 hr · Next due 14,520 hr · ${words}`,
      );
  });

  it("meter-only with no use has no forecast date", () => {
    assert.equal(
      line(meterOnly, { meter: noUse }),
      "Every 500 hr · Next due 14,520 hr · No forecast date",
    );
  });

  it("combined: the likely first point leads", () => {
    assert.equal(
      line({}, { meter: { average_per_day: 11.3 } }),
      "Every 90 days or 500 hr · Next due 14,520 hr · about 29 Dec, or 12 Feb 2027",
    );
    assert.equal(
      line(
        { next_due_on: "2027-03-08", next_due_reading: 14_780 },
        { meter: { average_per_day: 4.9 } },
      ),
      "Every 90 days or 500 hr · Next due 8 Mar 2027, or 14,780 hr · about 20 Mar 2027",
    );
  });

  it("combined with no forecast, no use or the same day: time leads", () => {
    const next = "Every 90 days or 500 hr · Next due 12 Feb 2027, or 14,520 hr";
    assert.equal(
      line({}, { meter: noForecast("no_readings") }),
      `${next} · No forecast · No readings yet`,
    );
    assert.equal(line({}, { meter: noUse }), `${next} · No forecast date`);
    assert.equal(
      line({ next_due_on: "2026-12-22" }),
      "Every 90 days or 500 hr · Next due 22 Dec, or 14,520 hr · about the same day",
    );
  });

  it("combined with its work order open: the date, until the cycle ends", () => {
    assert.equal(
      line(
        { next_due_reading: null },
        { open: { due_on: "2026-11-14", due_reading: 14_020 } },
      ),
      "Every 90 days or 500 hr · Next due 12 Feb 2027",
    );
  });

  it("switched off: the interval and no next due", () => {
    assert.equal(line({ ...meterOnly, switched_off: true }), "Every 500 hr");
    assert.equal(line({ switched_off: true }), "Every 90 days or 500 hr");
  });
});
