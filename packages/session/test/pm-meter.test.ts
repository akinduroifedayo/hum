import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type PmMeterInfo,
  pmDueOrder,
  pmForecastFor,
  pmMeterChange,
  pmOpensAt,
  pmReadingAt,
  pmTriggers,
  settlePmMeter,
} from "../src/pm-meter.ts";
import {
  type PmPlan,
  type PmState,
  pmDay,
  pmIsoDay,
  startPm,
  stepPm,
} from "../src/pm-schedule.ts";

// The #519 facts the server stores and the PM screens draw. Sample meters
// on Brookfield Dairy's air compressor.

const day = (iso: string) => pmDay(iso);
const point = (at: string, value: number, adjustment = 0) => ({
  at: `${at}T12:00:00.000Z`,
  value,
  adjustment,
});

function plan(
  meter: { start: number; interval: number } | null,
  time: { start: string; interval: number; lead: number } | null = null,
): PmPlan {
  return {
    kind: "asset",
    mode: "fixed",
    asset_ids: ["compressor"],
    meter: meter && {
      start_reading: meter.start,
      interval: meter.interval,
      lead_share: 0.1,
      tolerance_share: 0.1,
    },
    time: time && {
      start_day: day(time.start),
      interval_days: time.interval,
      lead_days: time.lead,
      tolerance_share: 0.1,
    },
  };
}

const meterInfo = (
  value: number,
  average: number | null,
  at = "2027-01-10",
): PmMeterInfo => ({
  id: "run-hours",
  name: "Run hours",
  unit: "hr",
  kind: "hours",
  last_confirmed: { value, at: `${at}T12:00:00.000Z` },
  average_per_day: average,
  no_forecast: average === null ? "few_readings" : null,
  readings_to_check: 0,
});

describe("pmReadingAt", () => {
  it("reads the confirmed reading in force on today's dial, null before the first", () => {
    const history = {
      confirmed: [point("2027-01-01", 900), point("2027-02-01", 50, 1_000)],
      rollover_adjustment: 1_000,
    };
    assert.equal(pmReadingAt(history, "2026-12-31T12:00:00Z"), null);
    assert.equal(pmReadingAt(history, "2027-01-15T12:00:00Z"), 1_900);
    assert.equal(pmReadingAt(history, "2027-02-15T12:00:00Z"), 50);
  });
});

describe("settlePmMeter", () => {
  const start = startPm(plan({ start: 14_020, interval: 500 }), {
    day: day("2027-01-01"),
    reading: 14_020,
    assets: { compressor: "in_service" },
  }).state;

  it("opens one order at the lead point and changes nothing when sent again", () => {
    const history = {
      confirmed: [point("2027-01-05", 14_470)],
      rollover_adjustment: 0,
    };
    const first = settlePmMeter(start, {
      applied: 0,
      completed_at: null,
      day: day("2027-01-05"),
      history,
    });
    assert.deepEqual(
      first.effects.map((e) => e.type),
      ["create_work_order"],
    );
    assert.equal(first.state.open?.due_reading, 14_520);
    const again = settlePmMeter(first.state, {
      applied: first.adjustment,
      completed_at: null,
      day: day("2027-01-05"),
      history,
    });
    assert.deepEqual(again.effects, []);
    assert.deepEqual(again.records, []);
    assert.deepEqual(again.state, first.state);
  });

  it("shifts the open order's due reading by a rollover", () => {
    const opened = settlePmMeter(start, {
      applied: 0,
      completed_at: null,
      day: day("2027-01-05"),
      history: {
        confirmed: [point("2027-01-05", 14_470)],
        rollover_adjustment: 0,
      },
    });
    const rolled = settlePmMeter(opened.state, {
      applied: 0,
      completed_at: null,
      day: day("2027-01-06"),
      history: {
        confirmed: [
          point("2027-01-05", 14_470),
          point("2027-01-06", 30, 1_000),
        ],
        rollover_adjustment: 1_000,
      },
    });
    assert.equal(rolled.adjustment, 1_000);
    assert.equal(rolled.state.open?.due_reading, 15_520);
    assert.deepEqual(
      rolled.effects
        .filter((e) => e.type === "update_work_order")
        .map((e) => ("work_order" in e ? e.work_order.due_reading : null)),
      [15_520],
    );
  });

  it("stands as a PM with no reading yet once every confirmed reading is voided", () => {
    const read = settlePmMeter(start, {
      applied: 0,
      completed_at: null,
      day: day("2027-01-03"),
      history: {
        confirmed: [point("2027-01-03", 14_300)],
        rollover_adjustment: 0,
      },
    });
    assert.equal(read.state.reading, 14_300);
    const voided = settlePmMeter(read.state, {
      applied: 0,
      completed_at: null,
      day: day("2027-01-04"),
      history: { confirmed: [], rollover_adjustment: 0 },
    });
    assert.equal(voided.state.reading, start.reading);
    assert.equal(voided.state.meter_due, start.meter_due);
  });

  it("leaves a time-only state alone", () => {
    const timeOnly = startPm(
      plan(null, { start: "2027-01-01", interval: 90, lead: 7 }),
      {
        day: day("2027-01-01"),
        assets: { compressor: "in_service" },
      },
    ).state;
    const settled = settlePmMeter(timeOnly, {
      applied: 0,
      completed_at: null,
      day: day("2027-02-01"),
      history: { confirmed: [point("2027-01-05", 10)], rollover_adjustment: 0 },
    });
    assert.equal(settled.state, timeOnly);
  });
});

describe("pmMeterChange", () => {
  const floating = (): PmPlan => ({
    ...plan({ start: 13_520, interval: 500 }),
    mode: "floating",
  });
  const side = (schedule: PmState, meter_adjustment = 0) => ({
    meter_id: "run-hours",
    meter_adjustment,
    schedule,
  });
  const begun = startPm(floating(), {
    day: day("2027-06-01"),
    reading: 13_520,
    assets: { compressor: "in_service" },
  }).state;
  const opened = stepPm(begun, {
    type: "advance",
    day: day("2027-07-11"),
    reading: 13_980,
  }).state;
  const done = stepPm(opened, {
    type: "complete",
    day: day("2027-07-12"),
    reading: 13_980,
  }).state;

  it("names a rollover or replacement by the adjustment it moved", () => {
    assert.deepEqual(pmMeterChange(side(opened), side(opened, -480)), {
      kind: "meter_reset",
    });
  });

  it("names the open order's moved due reading, and nothing when a cycle opened or ended", () => {
    const next = stepPm(done, {
      type: "advance",
      day: day("2027-07-31"),
      reading: 14_440,
    }).state;
    const corrected = stepPm(next, {
      type: "completion_reading_confirmed",
      reading: 14_020,
      current: 14_440,
      day: day("2027-07-31"),
    }).state;
    assert.deepEqual(pmMeterChange(side(next), side(corrected)), {
      kind: "due_point_updated",
      cycle: next.open?.cycle,
      from: 14_480,
      to: 14_520,
    });
    assert.equal(pmMeterChange(side(begun), side(opened)), null);
    assert.equal(pmMeterChange(side(opened), side(done)), null);
    assert.equal(pmMeterChange(side(next), side(next)), null);
  });

  it("names a corrected start with no order open, and nothing for another meter", () => {
    const corrected = stepPm(done, {
      type: "completion_reading_confirmed",
      reading: 14_020,
      current: 14_020,
      day: day("2027-07-13"),
    }).state;
    assert.deepEqual(pmMeterChange(side(done), side(corrected)), {
      kind: "start_corrected",
      reading: 14_020,
    });
    assert.equal(
      pmMeterChange(side(done), { ...side(corrected), meter_id: "other" }),
      null,
    );
  });
});

describe("pmForecastFor", () => {
  const today = day("2027-01-10");
  it("projects a day from the average use, rounds to the nearest day", () => {
    assert.deepEqual(pmForecastFor(14_400, meterInfo(14_280, 11.3), today), {
      kind: "date",
      on: pmIsoDay(today + 11),
      average: 11.3,
    });
  });
  it("is due today once reached, a rate with no date at zero use, none without an average", () => {
    assert.equal(
      pmForecastFor(14_000, meterInfo(14_280, 11.3), today).kind,
      "date",
    );
    assert.equal(
      pmForecastFor(14_400, meterInfo(14_280, 0), today).kind,
      "zero_use",
    );
    assert.deepEqual(pmForecastFor(14_400, meterInfo(14_280, null), today), {
      kind: "no_forecast",
      reason: "few_readings",
    });
  });
});

describe("pmTriggers and pmOpensAt", () => {
  const today = day("2027-01-10");
  const combined = startPm(
    plan(
      { start: 13_400, interval: 500 },
      { start: "2027-01-01", interval: 90, lead: 7 },
    ),
    { day: today, reading: 14_280, assets: { compressor: "in_service" } },
  ).state;

  it("gives each trigger's start, due, lead and use, and the likely first", () => {
    const triggers = pmTriggers(combined, meterInfo(14_280, 12), today);
    assert.equal(triggers.meter?.start, 13_900);
    assert.equal(triggers.meter?.due, 14_400);
    assert.equal(triggers.meter?.lead, 14_350);
    assert.equal(triggers.meter?.used, 380);
    assert.equal(triggers.time?.due_on, "2027-04-01");
    assert.equal(triggers.likely_first, "meter");
    assert.equal(triggers.same_day, false);
  });

  it("names no likely first with no forecast, zero use, or the same day", () => {
    assert.equal(
      pmTriggers(combined, meterInfo(14_280, null), today).likely_first,
      null,
    );
    assert.equal(
      pmTriggers(combined, meterInfo(14_280, 0), today).likely_first,
      null,
    );
    // 120 hr left at 120/81 a day lands on 1 April, the time due date.
    const same = pmTriggers(combined, meterInfo(14_280, 120 / 81), today);
    assert.equal(same.likely_first, null);
    assert.equal(same.same_day, true);
  });

  it("shows where the next order opens only while On with no order open", () => {
    assert.deepEqual(pmOpensAt(combined, "on"), {
      reading: 14_350,
      on: "2027-03-25",
    });
    assert.equal(pmOpensAt(combined, "paused"), null);
    const opened = settlePmMeter(combined, {
      applied: 0,
      completed_at: null,
      day: today,
      history: {
        confirmed: [point("2027-01-10", 14_360)],
        rollover_adjustment: 0,
      },
    }).state;
    assert.ok(opened.open);
    assert.equal(pmOpensAt(opened, "on"), null);
  });

  it("gives a 7-day trigger one day each side and none at 0%; the meter keeps its share (PM rule 7, #1042)", () => {
    const weekly = plan(
      { start: 13_400, interval: 500 },
      { start: "2027-01-08", interval: 7, lead: 3 },
    );
    const at = {
      day: today,
      reading: 14_280,
      assets: { compressor: "in_service" as const },
    };
    const triggers = pmTriggers(startPm(weekly, at).state, null, today);
    assert.equal(triggers.time?.window_days, 1);
    assert.equal(triggers.meter?.window, 50);
    const none = {
      ...weekly,
      time: weekly.time && { ...weekly.time, tolerance_share: 0 },
    };
    assert.equal(
      pmTriggers(startPm(none, at).state, null, today).time?.window_days,
      0,
    );
  });
});

describe("pmDueOrder", () => {
  it("puts dated rows first by the earliest of due and forecast date, undated after", () => {
    const rows = [
      { id: "4", title: "Undated", due_on: null, forecast_on: null },
      { id: "1", title: "Time", due_on: "2027-03-01", forecast_on: null },
      { id: "2", title: "Meter", due_on: null, forecast_on: "2027-02-01" },
      {
        id: "3",
        title: "Both",
        due_on: "2027-05-01",
        forecast_on: "2027-01-15",
      },
    ];
    assert.deepEqual(
      rows.sort(pmDueOrder).map((row) => row.title),
      ["Both", "Meter", "Time", "Undated"],
    );
  });
});
