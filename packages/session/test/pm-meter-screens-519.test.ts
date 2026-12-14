import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { t as sessionText } from "@hum/i18n/session";
import type { MeterSummary } from "../src/meters.ts";
import type { PmMeterInfo, PmTriggers } from "../src/pm-meter.ts";
import { readPmMeterNote } from "../src/pm-meter-read.ts";
import {
  type PmMeterReason,
  pmMeterChoices,
  pmMeterInfoOf,
  pmMeterSetup,
  pmPickMeter,
  pmProblemFields,
} from "../src/pm-meter-setup.ts";
import { pmDueView } from "../src/pm-meter-view.ts";
import {
  checkPmDraft,
  newPmDraft,
  type PmDraft,
  type PmRow,
  pmPreview,
  readPmRow,
} from "../src/pms.ts";

// The #519 screens' shared layer: DESIGN.md "PM setup (meter and
// whichever-first triggers)". Invented sample: Air Compressor AC-2 with
// Run hours (14,020 hr on 14 Nov, 14,280 hr on 7 Dec, 11.3 hr a day).

const ASSET = "a0000000-0000-4000-8000-000000000001";
const RUN_HOURS = "b0000000-0000-4000-8000-000000000001";
const STARTS = "b0000000-0000-4000-8000-000000000002";
const HOUR_B = "b0000000-0000-4000-8000-000000000003";
const PM = "c0000000-0000-4000-8000-000000000001";
const SITE = "d0000000-0000-4000-8000-000000000001";
const ORDER = "e0000000-0000-4000-8000-000000000001";
const today = "2026-12-08";

const info = (
  value: number | null,
  average: number | null,
  reason: PmMeterInfo["no_forecast"] = average === null ? "few_readings" : null,
  at = "2026-12-07T08:55:00.000Z",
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

function draft(over: Partial<PmDraft>): PmDraft {
  return {
    ...newPmDraft(today, ASSET),
    title: "Compressor service",
    interval_days: "90",
    lead_days: "7",
    meter_id: RUN_HOURS,
    meter_interval: "500",
    start_reading: "14280",
    ...over,
  };
}

const ready = (p: ReturnType<typeof pmPreview>) => {
  assert.equal(p.kind, "triggers");
  assert.ok(p.kind === "triggers");
  return p;
};

describe("pmPreview for meter and combined drafts", () => {
  const at = { today, siteShare: 0.1 };

  it("gives both columns of the first cycle and the likely first trigger", () => {
    const p = ready(
      pmPreview(draft({ trigger: "both" }), {
        ...at,
        meter: info(14_280, 11.3),
      }),
    );
    assert.deepEqual(p.time, {
      due_on: "2027-03-08",
      order_on: "2027-03-01",
      on_time_from: "2027-02-27",
      on_time_through: "2027-03-17",
    });
    assert.deepEqual(p.meter, {
      due: 14_780,
      order_at: 14_730,
      on_time_from: 14_730,
      on_time_through: 14_830,
      forecast: { kind: "date", on: "2027-01-21", average: 11.3 },
    });
    assert.deepEqual(p.following, { kind: "set_when_cycle_ends" });
    assert.deepEqual(p.outlook, { kind: "likely_first", trigger: "meter" });
    assert.equal(p.current, null);
    assert.equal(p.tolerance.days, 9);
    assert.equal(p.tolerance.reading, 50);
  });

  it("gives a weekly time trigger a day each side and leaves the meter's window", () => {
    const weekly = (siteShare: number) =>
      ready(
        pmPreview(
          draft({ trigger: "both", interval_days: "7", lead_days: "0" }),
          { today, siteShare, meter: info(14_280, 11.3) },
        ),
      );
    const p = weekly(0.1);
    assert.deepEqual(p.time, {
      due_on: "2026-12-15",
      order_on: "2026-12-15",
      on_time_from: "2026-12-14",
      on_time_through: "2026-12-16",
    });
    assert.equal(p.tolerance.days, 1);
    assert.equal(p.meter.on_time_from, 14_730);
    assert.equal(p.meter.on_time_through, 14_830);
    assert.equal(p.tolerance.reading, 50);
    const none = weekly(0);
    assert.equal(none.time?.on_time_from, "2026-12-15");
    assert.equal(none.time?.on_time_through, "2026-12-15");
    assert.equal(none.tolerance.days, 0);
  });

  it("names time first when the meter's forecast date is later", () => {
    const p = ready(
      pmPreview(draft({ trigger: "both" }), {
        ...at,
        meter: info(14_280, 4.9),
      }),
    );
    assert.equal(p.meter.forecast.kind, "date");
    assert.ok(p.meter.forecast.kind === "date");
    assert.equal(p.meter.forecast.on, "2027-03-20");
    assert.deepEqual(p.outlook, { kind: "likely_first", trigger: "time" });
  });

  it("has a rate but no date at zero use, and no likely first", () => {
    const p = ready(
      pmPreview(draft({ trigger: "both", start_reading: "3100" }), {
        ...at,
        meter: info(3_100, 0),
      }),
    );
    assert.deepEqual(p.meter.forecast, { kind: "zero_use", average: 0 });
    assert.deepEqual(p.outlook, { kind: "zero_use" });
  });

  it("names neither when both projected dates fall on the same day", () => {
    const p = ready(
      pmPreview(
        draft({
          trigger: "both",
          meter_interval: "450",
          start_reading: "2236",
        }),
        { ...at, meter: info(2_236, 5) },
      ),
    );
    assert.equal(p.time?.due_on, "2027-03-08");
    assert.deepEqual(p.meter.forecast, {
      kind: "date",
      on: "2027-03-08",
      average: 5,
    });
    assert.deepEqual(p.outlook, { kind: "same_day" });
  });

  it("keeps both points with no forecast, and says why", () => {
    for (const reason of ["few_readings", "short_span"] as const) {
      const p = ready(
        pmPreview(draft({ trigger: "both" }), {
          ...at,
          meter: info(14_280, null, reason),
        }),
      );
      assert.equal(p.time?.due_on, "2027-03-08");
      assert.equal(p.meter.due, 14_780);
      assert.deepEqual(p.meter.forecast, { kind: "no_forecast", reason });
      assert.deepEqual(p.outlook, { kind: "no_forecast", reason });
    }
  });

  it("previews a meter-only PM from 0 on a meter with no readings", () => {
    const p = ready(
      pmPreview(
        draft({ trigger: "meter", meter_interval: "450", start_reading: "0" }),
        { ...at, meter: info(null, null, "no_readings") },
      ),
    );
    assert.equal(p.time, null);
    assert.equal(p.meter.due, 450);
    assert.equal(p.meter.order_at, 405);
    assert.deepEqual(p.meter.forecast, {
      kind: "no_forecast",
      reason: "no_readings",
    });
    assert.deepEqual(p.outlook, { kind: "no_forecast", reason: "no_readings" });
  });

  it("gives a fixed meter-only PM its next point, and floating After completion", () => {
    const fixed = ready(
      pmPreview(draft({ trigger: "meter" }), {
        ...at,
        meter: info(14_280, 11.3),
      }),
    );
    assert.deepEqual(fixed.following, { kind: "reading", due: 15_280 });
    assert.deepEqual(fixed.outlook, { kind: "forecast" });
    for (const trigger of ["meter", "both"] as const) {
      const floating = ready(
        pmPreview(draft({ trigger, mode: "floating" }), {
          ...at,
          meter: info(14_280, 11.3),
        }),
      );
      assert.deepEqual(floating.following, { kind: "after_completion" });
    }
  });

  it("gives Current next due under the floor when the start is behind it", () => {
    const p = ready(
      pmPreview(draft({ trigger: "meter", start_reading: "13400" }), {
        ...at,
        meter: info(14_280, 11.3),
      }),
    );
    assert.deepEqual(p.meter, {
      due: 13_900,
      order_at: 13_850,
      on_time_from: 13_850,
      on_time_through: 13_950,
      forecast: { kind: "behind" },
    });
    assert.deepEqual(p.outlook, { kind: "behind" });
    assert.deepEqual(p.following, { kind: "reading", due: 14_400 });
    assert.ok(p.current?.kind === "points");
    assert.equal(p.current.floor, "meter");
    assert.equal(p.current.triggers.meter?.due, 14_400);
    assert.equal(p.current.triggers.meter?.lead, 14_350);
    assert.deepEqual(p.current.triggers.meter?.forecast, {
      kind: "date",
      on: "2026-12-19",
      average: 11.3,
    });
  });

  it("names both floors when the start date and reading are both behind", () => {
    const p = ready(
      pmPreview(
        draft({
          trigger: "both",
          start_on: "2026-06-01",
          start_reading: "13400",
        }),
        { ...at, meter: info(14_280, 11.3) },
      ),
    );
    assert.ok(p.current?.kind === "points");
    assert.equal(p.current.floor, "both");
    assert.ok((p.current.triggers.time?.due_on ?? "") >= today);
  });

  it("says why there is no preview yet, keeping the fields", () => {
    const none = (d: PmDraft) => pmPreview(d, at);
    assert.deepEqual(none(draft({ trigger: "meter", meter_id: "" })), {
      kind: "none",
      why: "choose_meter",
    });
    assert.deepEqual(none(draft({ trigger: "meter", start_reading: "" })), {
      kind: "none",
      why: "needs_start",
    });
    assert.deepEqual(none(draft({ trigger: "both", meter_interval: "0" })), {
      kind: "none",
      why: "invalid",
    });
    assert.deepEqual(none(draft({ trigger: "both", lead_days: "90" })), {
      kind: "none",
      why: "invalid",
    });
  });

  it("leaves the time preview as it was", () => {
    assert.equal(pmPreview(draft({ trigger: "time" }), at).kind, "ready");
  });

  const saved: PmRow = {
    id: PM,
    site_id: SITE,
    code: "PM-0042",
    asset_id: ASSET,
    title: "Compressor service",
    sub_type_id: null,
    mode: "fixed",
    interval_days: null,
    start_on: null,
    lead_days: null,
    meter_id: RUN_HOURS,
    meter_interval: 500,
    start_reading: 14_020,
    meter_lead_percent: 10,
    next_due_reading: 14_520,
    estimated_hours: null,
    default_crew_id: null,
    urgency: "normal",
    tolerance_share: null,
    switched_off: false,
    next_due_on: null,
    cycle_index: 1,
    version: 1,
    group_key: null,
    triggers: {
      time: null,
      meter: {
        start: 14_020,
        due: 15_020,
        lead: 14_970,
        interval: 500,
        used: 260,
        window: 50,
        forecast: { kind: "date", on: "2027-01-31", average: 11.3 },
      },
      likely_first: null,
      same_day: false,
    },
  };

  it("shows a saved PM's next due beside the unchanged first cycle", () => {
    const d = draft({
      trigger: "meter",
      start_reading: "14020",
      interval_days: "",
      lead_days: "",
    });
    const p = ready(
      pmPreview(d, { ...at, meter: info(14_280, 11.3), current: saved }),
    );
    assert.equal(p.meter.due, 14_520);
    assert.ok(p.current?.kind === "points");
    assert.equal(p.current.floor, null);
    assert.equal(p.current.triggers.meter?.due, 15_020);
  });

  it("counts a changed meter interval from the running start, as the save does", () => {
    const running = { ...saved, next_due_reading: 15_020 };
    const edit = (over: Partial<PmDraft>, last = 14_600) =>
      ready(
        pmPreview(
          draft({
            trigger: "meter",
            start_reading: "14020",
            interval_days: "",
            lead_days: "",
            ...over,
          }),
          { ...at, meter: info(last, 11.3), current: running },
        ),
      );
    const p = edit({ meter_interval: "400" });
    assert.ok(p.current?.kind === "points");
    assert.equal(p.current.triggers.meter?.due, 14_920);
    assert.equal(p.current.floor, null);
    assert.equal(p.opens_order, null);
    assert.deepEqual(edit({ meter_interval: "400" }, 14_900).opens_order, {
      due_on: null,
      due_reading: 14_920,
    });
    const restarted = edit({ start_reading: "14100" });
    assert.equal(restarted.meter.due, 14_600);
    assert.equal(restarted.current, null);
  });

  it("follows the open order when an edit changes the schedule", () => {
    const d = draft({
      trigger: "meter",
      start_reading: "14020",
      meter_interval: "400",
    });
    const p = ready(
      pmPreview(d, {
        ...at,
        meter: info(14_280, 11.3),
        current: saved,
        open: {
          id: ORDER,
          code: "WO-1240",
          status: "scheduled",
          cycle_index: 1,
          version: 1,
          on_time_from: null,
          on_time_through: null,
          group_key: null,
          due_on: null,
          due_reading: 14_520,
          tolerance_reading: 50,
          reading_from: 14_470,
          reading_through: 14_570,
        },
      }),
    );
    assert.deepEqual(p.current, {
      kind: "after_open_order",
      due_on: null,
      due_reading: 14_520,
    });
  });
});

const summary = (over: Partial<MeterSummary>): MeterSummary => ({
  id: RUN_HOURS,
  asset_id: ASSET,
  name: "Run hours",
  kind: "hours",
  unit: "hr",
  flag_multiple: 3,
  created_at: "2026-10-01T08:00:00.000Z",
  last_confirmed: {
    id: "r2",
    value: 14_280,
    at: "2026-12-07T08:55:00.000Z",
    adjustment: 0,
  },
  recent_confirmed: [
    { id: "r1", value: 14_020, at: "2026-11-14T08:55:00.000Z", adjustment: 0 },
    { id: "r2", value: 14_280, at: "2026-12-07T08:55:00.000Z", adjustment: 0 },
  ],
  flagged: 0,
  has_readings: true,
  ...over,
});

const noReadings = summary({
  id: STARTS,
  name: "Motor starts",
  kind: "counter",
  unit: "starts",
  last_confirmed: null,
  recent_confirmed: [],
  has_readings: false,
});
const unconfirmed = summary({
  id: HOUR_B,
  name: "Hour meter B",
  last_confirmed: null,
  recent_confirmed: [],
  flagged: 1,
});

describe("PM setup's meter block", () => {
  it("lists the asset's meters with their last confirmed reading or why not", () => {
    const choices = pmMeterChoices(
      [summary({}), noReadings, unconfirmed, summary({ asset_id: SITE })],
      ASSET,
    );
    assert.deepEqual(
      choices.map((c) => [c.id, c.reading.kind]),
      [
        [RUN_HOURS, "confirmed"],
        [STARTS, "no_readings"],
        [HOUR_B, "no_confirmed"],
      ],
    );
    assert.deepEqual(choices[0]?.reading, {
      kind: "confirmed",
      value: 14_280,
      at: "2026-12-07T08:55:00.000Z",
    });
  });

  it("works out the meter's forecast facts from its confirmed readings", () => {
    const facts = pmMeterInfoOf(summary({}), "2026-12-08T09:41:00.000Z");
    assert.equal(facts.last_confirmed?.value, 14_280);
    assert.ok(Math.abs((facts.average_per_day ?? 0) - 260 / 23) < 1e-9);
    assert.equal(facts.no_forecast, null);
    assert.equal(
      pmMeterInfoOf(noReadings, "2026-12-08T09:41:00.000Z").no_forecast,
      "no_readings",
    );
    assert.equal(
      pmMeterInfoOf(unconfirmed, "2026-12-08T09:41:00.000Z").no_forecast,
      "no_confirmed",
    );
  });

  it("prefills the start reading with the picked meter's last confirmed", () => {
    const blank = draft({ meter_id: "", start_reading: "" });
    const [run, starts] = pmMeterChoices([summary({}), noReadings], ASSET);
    assert.ok(run && starts);
    const picked = pmPickMeter(blank, run);
    assert.equal(picked.meter_id, RUN_HOURS);
    assert.equal(picked.start_reading, "14280");
    const none = pmPickMeter(picked, starts);
    assert.equal(none.meter_id, STARTS);
    assert.equal(none.start_reading, "");
  });

  it("gives the start reading's help from the meter's readings", () => {
    const [run, starts, hourB] = pmMeterChoices(
      [summary({}), noReadings, unconfirmed],
      ASSET,
    );
    assert.deepEqual(pmMeterSetup(draft({}), run).start, {
      kind: "confirmed",
      value: 14_280,
      at: "2026-12-07T08:55:00.000Z",
    });
    assert.deepEqual(pmMeterSetup(draft({}), starts).start, {
      kind: "no_readings",
    });
    assert.deepEqual(pmMeterSetup(draft({}), hourB).start, {
      kind: "no_confirmed",
    });
  });

  it("states the limits before saving", () => {
    assert.deepEqual(pmMeterSetup(draft({}), undefined).limits, {
      interval_above: 0,
      start_at_least: 0,
      lead_percent: { min: 0, max: 99, default: 10 },
    });
  });

  it("reads out the lead point in the unit, finer than the inputs when needed", () => {
    assert.deepEqual(pmMeterSetup(draft({}), undefined).readout, {
      kind: "ready",
      opens_at: 14_730,
      before_due: 50,
      due: 14_780,
      decimals: 0,
    });
    assert.deepEqual(
      pmMeterSetup(
        draft({
          meter_interval: "1",
          meter_lead_percent: "1",
          start_reading: "0",
        }),
        undefined,
      ).readout,
      { kind: "ready", opens_at: 0.99, before_due: 0.01, due: 1, decimals: 2 },
    );
    assert.deepEqual(
      pmMeterSetup(draft({ start_reading: "" }), undefined).readout,
      { kind: "needs_start" },
    );
    assert.deepEqual(
      pmMeterSetup(draft({ meter_lead_percent: "100" }), undefined).readout,
      { kind: "invalid" },
    );
    assert.deepEqual(pmMeterSetup(draft({ meter_id: "" }), undefined).readout, {
      kind: "no_meter",
    });
  });

  it("gives each field problem its checked reason", () => {
    const reasons = (over: Partial<PmDraft>) =>
      pmMeterSetup(draft(over), undefined).reasons;
    assert.deepEqual(reasons({}), {});
    assert.deepEqual(reasons({ meter_id: "" }), { meter_id: "choose_meter" });
    for (const v of ["", "0", "-5", "abc"])
      assert.deepEqual(reasons({ meter_interval: v }), {
        meter_interval: "interval_above_zero",
      });
    assert.deepEqual(reasons({ start_reading: "" }), {
      start_reading: "start_blank",
    });
    for (const v of ["-1", "1.2.3"])
      assert.deepEqual(reasons({ start_reading: v }), {
        start_reading: "start_zero_or_more",
      });
    for (const v of ["", "100", "5.5", "-1"])
      assert.deepEqual(reasons({ meter_lead_percent: v }), {
        meter_lead_percent: "whole_percent",
      });
    assert.deepEqual(
      reasons({ meter_interval: "0.5", start_reading: "0" }),
      {},
    );
  });

  it("puts every reason's words in the shared catalog", () => {
    const keys = [
      "session.pm-meter.problem.choose_meter",
      "session.pm-meter.problem.interval_above_zero",
      "session.pm-meter.problem.start_blank",
      "session.pm-meter.problem.start_zero_or_more",
      "session.pm-meter.problem.whole_percent",
    ] as const satisfies readonly `session.pm-meter.problem.${PmMeterReason}`[];
    for (const key of keys) assert.notEqual(sessionText(key), key);
  });

  it("lists fields to fix in form order, so the first gets focus", () => {
    const d = draft({
      trigger: "both",
      title: "",
      interval_days: "0",
      meter_interval: "",
      meter_lead_percent: "100",
    });
    const check = checkPmDraft(d, { today, siteShare: 0.1 });
    assert.deepEqual(pmProblemFields(check, "both"), [
      "title",
      "interval_days",
      "meter_interval",
      "meter_lead_percent",
    ]);
    assert.deepEqual(pmProblemFields(check, "time"), [
      "title",
      "interval_days",
    ]);
  });
});

describe("readPmMeterNote", () => {
  it("reads each note the PM page shows", () => {
    const reset = {
      kind: "meter_reset",
      reset: "replacement",
      on: "2026-12-03T10:00:00.000Z",
      due_reading: 240,
      use_left: 240,
    };
    assert.deepEqual(readPmMeterNote(reset), reset);
    const moved = {
      kind: "due_point_updated",
      work_order: { id: ORDER, code: "WO-1240" },
      from: 14_520,
      to: 14_540,
      confirmed_at: "2026-12-08T09:41:00.000Z",
    };
    assert.deepEqual(readPmMeterNote(moved), moved);
    const corrected = {
      kind: "start_corrected",
      work_order: { id: ORDER, code: "WO-1101", outcome: "on_time" },
      reading: 14_020,
      confirmed_at: "2026-11-16T09:00:00.000Z",
      next_due_reading: 14_520,
    };
    assert.deepEqual(readPmMeterNote(corrected), corrected);
    assert.deepEqual(
      readPmMeterNote({
        ...corrected,
        work_order: null,
        next_due_reading: null,
      }),
      { ...corrected, work_order: null, next_due_reading: null },
    );
  });

  it("refuses a note it can't trust", () => {
    assert.equal(readPmMeterNote(null), null);
    assert.equal(readPmMeterNote({ kind: "other" }), null);
    assert.equal(
      readPmMeterNote({
        kind: "meter_reset",
        reset: "reset",
        on: "2026-12-03T10:00:00.000Z",
        due_reading: 240,
        use_left: 240,
      }),
      null,
    );
    assert.equal(
      readPmMeterNote({
        kind: "due_point_updated",
        work_order: { id: "nope", code: "WO-1240" },
        from: 1,
        to: 2,
        confirmed_at: "2026-12-08T09:41:00.000Z",
      }),
      null,
    );
    assert.equal(
      readPmMeterNote({
        kind: "due_point_updated",
        work_order: { id: ORDER, code: "WO-1240" },
        from: "1",
        to: 2,
        confirmed_at: "2026-12-08T09:41:00.000Z",
      }),
      null,
    );
    assert.equal(
      readPmMeterNote({
        kind: "start_corrected",
        work_order: { id: ORDER, code: "WO-1101", outcome: "done" },
        reading: 14_020,
        confirmed_at: "yesterday",
        next_due_reading: null,
      }),
      null,
    );
  });
});

describe("readPmRow's #519 facts", () => {
  const row = {
    id: PM,
    site_id: SITE,
    asset_id: ASSET,
    title: "Compressor service",
    mode: "fixed",
    meter_id: RUN_HOURS,
    meter_interval: 500,
    start_reading: 14_020,
    urgency: "normal",
    cycle_index: 1,
    version: 1,
  };

  it("keeps well-formed triggers, meter, opens_at and the open due reading", () => {
    const pm = readPmRow({
      ...row,
      meter: info(14_280, 11.3),
      triggers: listed.triggers,
      opens_at: { reading: 14_470, on: null },
      open_due_reading: null,
    });
    assert.deepEqual(pm?.meter, info(14_280, 11.3));
    assert.deepEqual(pm?.triggers, listed.triggers);
    assert.deepEqual(pm?.opens_at, { reading: 14_470, on: null });
    assert.equal(pm?.open_due_reading, null);
  });

  it("drops malformed ones rather than trust them", () => {
    const pm = readPmRow({
      ...row,
      meter: { ...info(14_280, 11.3), unit: 4 },
      triggers: { time: null, meter: { due: "soon" } },
      opens_at: { reading: "14470" },
    });
    assert.ok(pm);
    assert.equal(pm.meter, undefined);
    assert.equal(pm.triggers, undefined);
    assert.equal(pm.opens_at, null);
  });
});

const listed = {
  triggers: {
    time: null,
    meter: {
      start: 14_020,
      due: 14_520,
      lead: 14_470,
      interval: 500,
      used: 260,
      window: 50,
      forecast: { kind: "date", on: "2026-12-29", average: 11.3 },
    },
    likely_first: null,
    same_day: false,
  } satisfies PmTriggers,
};

function pmRow(over: Partial<PmRow>): PmRow {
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
    ...over,
  };
}

const time = {
  start_on: "2026-11-14",
  due_on: "2027-02-12",
  lead_on: "2027-02-05",
  interval_days: 90,
  used_days: 24,
  window_days: 9,
};
const meter = listed.triggers.meter;
const triggers = (over: Partial<PmTriggers>): PmTriggers => ({
  time,
  meter,
  likely_first: "meter",
  same_day: false,
  ...over,
});
const now = "2026-12-08T09:41:00.000Z";

describe("pmDueView, the Next due rows and register cell", () => {
  it("orders by projected date with the likely first chip, and gives bar values", () => {
    const view = pmDueView(pmRow({ triggers: triggers({}) }), now, today);
    assert.equal(view.next, "points");
    assert.deepEqual(view.rows, [
      {
        kind: "meter",
        due: 14_520,
        start: 14_020,
        interval: 500,
        used: 260,
        lead_after: 450,
        order_at: 14_470,
        likely_first: true,
        forecast: { kind: "date", on: "2026-12-29", average: 11.3 },
        meter: { name: "Run hours", unit: "hr", kind: "hours" },
      },
      {
        kind: "time",
        due_on: "2027-02-12",
        start_on: "2026-11-14",
        interval: 90,
        used: 24,
        lead_after: 83,
        order_on: "2027-02-05",
        likely_first: false,
        only_date: false,
      },
    ]);
    assert.deepEqual(view.outlook, { kind: "likely_first", trigger: "meter" });
    assert.deepEqual(view.opens_at, { reading: 14_470, on: "2027-02-05" });
    assert.equal(view.readings_to_check, 0);
  });

  it("puts time first when it is likely first", () => {
    const view = pmDueView(
      pmRow({
        triggers: triggers({
          likely_first: "time",
          meter: {
            ...meter,
            forecast: { kind: "date", on: "2027-02-21", average: 3.2 },
          },
        }),
      }),
      now,
      today,
    );
    assert.deepEqual(
      view.rows.map((r) => [r.kind, "likely_first" in r && r.likely_first]),
      [
        ["time", true],
        ["meter", false],
      ],
    );
  });

  it("with no forecast keeps both, time first as the only date, and the reason", () => {
    const view = pmDueView(
      pmRow({
        meter: info(14_280, null, "short_span"),
        triggers: triggers({
          likely_first: null,
          meter: {
            ...meter,
            forecast: { kind: "no_forecast", reason: "short_span" },
          },
        }),
      }),
      now,
      today,
    );
    const [first, second] = view.rows;
    assert.ok(first?.kind === "time");
    assert.equal(first.only_date, true);
    assert.equal(first.likely_first, false);
    assert.ok(second?.kind === "meter");
    assert.deepEqual(second.forecast, {
      kind: "no_forecast",
      reason: "short_span",
      stale: null,
    });
    assert.deepEqual(view.outlook, {
      kind: "no_forecast",
      reason: "short_span",
    });
  });

  it("names zero use and the same day, time first, no chip", () => {
    const zero = pmDueView(
      pmRow({
        triggers: triggers({
          likely_first: null,
          meter: { ...meter, forecast: { kind: "zero_use", average: 0 } },
        }),
      }),
      now,
      today,
    );
    assert.equal(zero.rows[0]?.kind, "time");
    assert.deepEqual(zero.outlook, { kind: "zero_use" });
    const same = pmDueView(
      pmRow({ triggers: triggers({ likely_first: null, same_day: true }) }),
      now,
      today,
    );
    assert.equal(same.rows[0]?.kind, "time");
    assert.deepEqual(same.outlook, { kind: "same_day" });
    assert.ok(
      same.rows.every((r) => !("likely_first" in r) || !r.likely_first),
    );
  });

  it("names a stale last reading with how long ago", () => {
    const view = pmDueView(
      pmRow({
        interval_days: null,
        start_on: null,
        lead_days: null,
        next_due_on: null,
        meter: info(5_980, null, "few_readings", "2026-10-02T09:00:00.000Z"),
        triggers: triggers({
          time: null,
          likely_first: null,
          meter: {
            ...meter,
            forecast: { kind: "no_forecast", reason: "few_readings" },
          },
        }),
      }),
      now,
      today,
    );
    const [row] = view.rows;
    assert.ok(row?.kind === "meter");
    assert.deepEqual(row.forecast, {
      kind: "no_forecast",
      reason: "few_readings",
      stale: { value: 5_980, at: "2026-10-02T09:00:00.000Z", days_ago: 67 },
    });
  });

  it("has no bar progress before a confirmed reading", () => {
    for (const reason of ["no_readings", "no_confirmed"] as const) {
      const view = pmDueView(
        pmRow({
          interval_days: null,
          start_on: null,
          lead_days: null,
          meter: info(null, null, reason),
          triggers: triggers({
            time: null,
            likely_first: null,
            meter: {
              start: 500,
              due: 1_000,
              lead: 950,
              interval: 500,
              used: null,
              window: 50,
              forecast: { kind: "no_forecast", reason },
            },
          }),
        }),
        now,
        today,
      );
      const [row] = view.rows;
      assert.ok(row?.kind === "meter");
      assert.equal(row.used, null);
      assert.equal(row.order_at, 950);
      assert.deepEqual(view.outlook, { kind: "no_forecast", reason });
    }
  });

  it("counts readings to check", () => {
    const view = pmDueView(
      pmRow({
        meter: { ...info(14_280, 11.3), readings_to_check: 1 },
        triggers: triggers({}),
      }),
      now,
      today,
    );
    assert.equal(view.readings_to_check, 1);
  });

  it("drops the work order points while paused, switched off or ended", () => {
    for (const state of ["paused", "switched_off"] as const) {
      const view = pmDueView(
        pmRow({ state, opens_at: null, triggers: triggers({}) }),
        now,
        today,
      );
      assert.equal(view.state, state);
      assert.equal(view.opens_at, null);
      for (const row of view.rows)
        assert.equal(
          row.kind === "time"
            ? row.order_on
            : row.kind === "meter"
              ? row.order_at
              : null,
          null,
        );
    }
    const ended = pmDueView(
      pmRow({
        state: "ended",
        opens_at: null,
        triggers: triggers({ time: null, meter: null, likely_first: null }),
      }),
      now,
      today,
    );
    assert.equal(ended.next, "none");
    assert.deepEqual(ended.rows, []);
  });

  it("shows only the time grid's date while a fixed combined PM's order is open", () => {
    const view = pmDueView(
      pmRow({
        open_due_on: "2027-02-12",
        open_due_reading: 14_520,
        opens_at: null,
        next_due_on: "2027-05-13",
        triggers: triggers({
          time: {
            ...time,
            due_on: "2027-05-13",
            start_on: "2027-02-12",
            lead_on: "2027-05-06",
          },
          meter: null,
          likely_first: null,
        }),
      }),
      now,
      today,
    );
    assert.deepEqual(
      view.rows.map((r) => r.kind),
      ["time", "meter_later"],
    );
    assert.deepEqual(view.outlook, { kind: "open_time_only" });
    assert.deepEqual(view.open_order, {
      due_on: "2027-02-12",
      due_reading: 14_520,
      held: false,
    });
  });

  it("says a fixed meter PM's next order is held while the open one stays", () => {
    const view = pmDueView(
      pmRow({
        interval_days: null,
        start_on: null,
        lead_days: null,
        next_due_on: null,
        open_due_on: null,
        open_due_reading: 14_520,
        opens_at: null,
        meter: info(14_990, 11.3),
        triggers: triggers({
          time: null,
          likely_first: null,
          meter: {
            ...meter,
            start: 14_520,
            due: 15_020,
            lead: 14_970,
            used: 470,
          },
        }),
      }),
      now,
      today,
    );
    assert.equal(view.rows[0]?.kind, "meter");
    assert.deepEqual(view.open_order, {
      due_on: null,
      due_reading: 14_520,
      held: true,
    });
  });

  it("reads After completion for a floating PM with its order open", () => {
    const view = pmDueView(
      pmRow({
        mode: "floating",
        next_due_on: null,
        open_due_on: "2027-02-12",
        open_due_reading: 14_520,
        opens_at: null,
        triggers: triggers({ time: null, meter: null, likely_first: null }),
      }),
      now,
      today,
    );
    assert.equal(view.next, "after_completion");
    assert.deepEqual(view.rows, []);
  });

  it("takes Opens at only from the server", () => {
    const view = pmDueView(
      pmRow({ opens_at: undefined, triggers: triggers({}) }),
      now,
      today,
    );
    assert.equal(view.opens_at, null);
  });

  it("gives a time-only PM its row and no outlook", () => {
    const view = pmDueView(
      pmRow({
        meter_id: null,
        meter: null,
        meter_interval: null,
        start_reading: null,
        opens_at: null,
        triggers: triggers({ meter: null, likely_first: null }),
      }),
      now,
      today,
    );
    assert.deepEqual(
      view.rows.map((r) => r.kind),
      ["time"],
    );
    assert.equal(view.outlook, null);
  });
});

describe("the shared catalog", () => {
  it("holds the #519 words both platforms read", () => {
    assert.equal(
      sessionText("session.pm-meter.trigger.both"),
      "Whichever comes first",
    );
    assert.equal(sessionText("session.pm-meter.likelyFirst"), "Likely first");
    assert.equal(
      sessionText("session.pm-meter.readout", {
        reading: "14,730 hr",
        before: "50 hr",
      }),
      "Automatic work order when a confirmed reading reaches 14,730 hr, 50 hr before the due reading.",
    );
    assert.equal(
      sessionText("session.pm-meter.opensAt.both", {
        reading: "14,470 hr",
        date: "5 Feb",
      }),
      "Opens at a confirmed 14,470 hr or on 5 Feb, whichever comes first.",
    );
    assert.equal(
      sessionText("session.pm-meter.fixFields", { count: 3 }),
      "Fix 3 fields to save this PM",
    );
  });
});
