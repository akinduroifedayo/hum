import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  editPmSchedule,
  type PmEditFacts,
  samePmTriggers,
  startPmSchedule,
} from "../src/pm-plan-edit.ts";
import { type PmPlan, type PmStep, stepPm } from "../src/pm-schedule.ts";

// Edits to a sample compressor's PM with no work order open.

const COMBINED: PmPlan = {
  kind: "asset",
  mode: "fixed",
  asset_ids: ["compressor"],
  time: {
    start_day: 0,
    interval_days: 30,
    lead_days: 3,
    tolerance_share: 0.1,
  },
  meter: {
    start_reading: 0,
    interval: 200,
    lead_share: 0.1,
    tolerance_share: 0.1,
  },
};
const withMeter = (change: Partial<NonNullable<PmPlan["meter"]>>): PmPlan => ({
  ...COMBINED,
  meter: COMBINED.meter && { ...COMBINED.meter, ...change },
});

const facts = (change: Partial<PmEditFacts>): PmEditFacts => ({
  day: 10,
  reading: 230,
  assets: { compressor: "in_service" },
  switched_off_reason: null,
  last_due_day: null,
  same_meter: true,
  meter_shift: 0,
  ...change,
});

/** Completed on day 5 at 210 hours, the meter at 230 on day 10: next due day 35 or 400 hours. */
function running(): PmStep {
  let step = startPmSchedule(COMBINED, facts({ day: 0, reading: 0 }));
  step = stepPm(step.state, { type: "advance", day: 5, reading: 210 });
  step = stepPm(step.state, { type: "complete", day: 5 });
  return stepPm(step.state, { type: "advance", day: 10, reading: 230 });
}

it("keeps the switch-off reason when a schedule starts already ended", () => {
  const step = startPmSchedule(
    COMBINED,
    facts({ assets: { compressor: "retired" }, switched_off_reason: "import" }),
  );
  assert.equal(step.state.ended, true);
  assert.equal(step.state.switched_off, true);
  assert.equal(step.state.switched_off_reason, "import");
  assert.equal(step.state.open, null);
  assert.deepEqual(step.records, []);
  assert.deepEqual(step.effects, []);
});

describe("an edited plan with no work order open", () => {
  it("keeps the running start point of the trigger left alone, and of the meter given another interval", () => {
    const { state } = running();
    assert.deepEqual([state.time_due, state.meter_due], [35, 400]);
    const next = editPmSchedule(
      state,
      withMeter({ interval: 300 }),
      facts({}),
    ).state;
    assert.deepEqual([next.time_due, next.meter_due], [35, 500]);
    assert.equal(next.cycle, state.cycle);
    assert.equal(next.last_completed_day, 5);
    assert.equal(next.last_completed_reading, 210);
    assert.equal(next.plan.meter?.start_reading, 0);
  });

  it("moves the running meter start by a rollover the schedule doesn't carry yet, once", () => {
    const { state } = running();
    const edited = (meter_shift: number, from = state) =>
      editPmSchedule(
        from,
        withMeter({ interval: 300 }),
        facts({ reading: 10, meter_shift }),
      );
    const shifted = edited(-220);
    assert.equal(shifted.state.meter_start, -20);
    assert.equal(shifted.state.meter_due, 280);
    assert.equal(shifted.state.last_completed_reading, -10);
    assert.deepEqual(shifted.effects, []);
    const carried = stepPm(state, { type: "meter_shift", delta: -220 }).state;
    assert.deepEqual(edited(0, carried), shifted);
  });

  it("counts from the new start reading, or on another meter from the plan's", () => {
    const { state } = running();
    const restarted = editPmSchedule(
      state,
      withMeter({ start_reading: 150 }),
      facts({}),
    ).state;
    assert.equal(restarted.meter_due, 350);
    assert.equal(restarted.last_completed_reading, null);
    const moved = editPmSchedule(
      state,
      COMBINED,
      facts({ same_meter: false, meter_shift: -220, reading: 50 }),
    ).state;
    assert.equal(moved.meter_due, 200);
    assert.equal(moved.time_due, 35);
  });

  it("never makes a due day already on record fall due again, and opens the order numbered on", () => {
    const { state } = running();
    const time = COMBINED.time && { ...COMBINED.time, start_day: -20 };
    const step = editPmSchedule(
      state,
      { ...COMBINED, time },
      facts({ last_due_day: 40 }),
    );
    assert.equal(step.state.time_due, 70);
    const due = editPmSchedule(
      state,
      withMeter({ interval: 230 }),
      facts({ reading: 415 }),
    );
    assert.deepEqual(
      due.effects.map(
        (e) => e.type === "create_work_order" && e.work_order.cycle,
      ),
      [state.cycle],
    );
  });

  it("keeps a switched-off PM off, with no work order", () => {
    const step = editPmSchedule(
      running().state,
      withMeter({ interval: 230 }),
      facts({ reading: 415, switched_off_reason: "Line stopped" }),
    );
    assert.equal(step.state.switched_off, true);
    assert.equal(step.state.open, null);
    assert.deepEqual(step.effects, []);
  });

  it("reads another on-time window as the same schedule", () => {
    assert.ok(samePmTriggers(COMBINED, withMeter({ tolerance_share: 0.2 })));
    assert.ok(!samePmTriggers(COMBINED, withMeter({ lead_share: 0 })));
    assert.ok(!samePmTriggers(COMBINED, { ...COMBINED, time: null }));
    assert.ok(!samePmTriggers(COMBINED, { ...COMBINED, mode: "floating" }));
  });
});
