import assert from "node:assert/strict";
import { test } from "node:test";
import {
  dayWithYear,
  type PmOutcome,
  type PmRow,
  type PmRowOpenOrder,
  pmEndedText,
  pmFailedStepsText,
  pmGovernedText,
  pmOpenOrderText,
  pmOrderSource,
  pmPointsText,
  pmRowOpenOrderOf,
  pmRowSkipTarget,
  pmSavedOrderText,
  pmSkipBody,
  pmSkipTitle,
  readPmRowOpenOrder,
  type WorkOrder,
  withPmNames,
  workOrderOf,
} from "../src/index.ts";

// Samples from DESIGN.md "PM setup (meter and whichever-first triggers)".
const hr = (n: number) => `${n.toLocaleString("en-US")} hr`;
const f = {
  day: dayWithYear,
  days: (n: number) => `${n} days`,
  reading: hr,
  dayRange: (a: string, b: string) => `${dayWithYear(a)}–${dayWithYear(b)}`,
  readingRange: (a: number, b: number) =>
    `${a.toLocaleString("en-US")}–${hr(b)}`,
};
const order = (extra: object = {}) =>
  readPmRowOpenOrder({
    id: "e0000000-0000-4000-8000-000000000001",
    code: "WO-1240",
    status: "scheduled",
    pm_cycle_index: 3,
    pm_version: 2,
    pm_due_reading: 14_520,
    pm_tolerance_reading: 50,
    ...extra,
  }) as PmRowOpenOrder;
const dated = { pm_due_on: "2027-02-12", pm_tolerance_days: 9 };
const view = (pm: Partial<PmRow>, state: "on" | "ended" = "on") => ({
  pm: {
    cycle_index: 3,
    switched_off: false,
    next_due_on: null,
    next_due_reading: null,
    ...pm,
  } as PmRow,
  state,
  pausedBy: null,
});

test("the skip dialog names the due point of the cycle", () => {
  const meter = pmRowSkipTarget(view({}), order());
  assert.ok(meter);
  assert.equal(pmSkipTitle(meter, f), "Skip cycle due 14,520 hr?");
  const both = pmRowSkipTarget(view({}), order(dated));
  assert.ok(both);
  assert.equal(
    pmSkipTitle(both, f),
    `Skip cycle due 14,520 hr or ${dayWithYear("2027-02-12")}?`,
  );
  assert.deepEqual(pmSkipBody(both, " Filter on back order ", false), {
    cycle_index: 3,
    reason: "Filter on back order",
  });
});

test("a meter-only cycle with no order open can be skipped at its next due reading", () => {
  const target = pmRowSkipTarget(view({ next_due_reading: 15_020 }), null);
  assert.equal(target?.due_reading, 15_020);
  assert.equal(target?.due_on, null);
  assert.equal(target?.order, null);
});

test("the open order's points win over the PM's next due", () => {
  const target = pmRowSkipTarget(
    view({ next_due_on: "2027-05-13", next_due_reading: 15_020 }),
    order(),
  );
  assert.equal(target?.due_reading, 14_520);
  assert.equal(target?.due_on, null);
});

test("nothing to skip: ended, switched off, or no due point and no order", () => {
  const due = { next_due_reading: 15_020 };
  assert.equal(pmRowSkipTarget(view(due, "ended"), null), null);
  assert.equal(
    pmRowSkipTarget(view({ ...due, switched_off: true }), null),
    null,
  );
  assert.equal(pmRowSkipTarget(view({}), null), null);
});

test("the open order shows both recorded points and windows", () => {
  const both = pmOpenOrderText(order({ ...dated }), f);
  assert.equal(both?.due, `14,520 hr or ${dayWithYear("2027-02-12")}`);
  assert.equal(
    both?.window,
    `14,470–14,570 hr or ${f.dayRange("2027-02-03", "2027-02-21")}`,
  );
  assert.equal(
    both?.caption,
    "Current values on WO-1240. The trigger that governs at completion sets the window and the outcome.",
  );
  assert.deepEqual(pmOpenOrderText(order(), f), {
    due: "14,520 hr",
    window: "14,470–14,570 hr",
    caption: null,
  });
  assert.equal(
    pmOpenOrderText(order({ ...dated, pm_due_reading: null }), f),
    null,
  );
});

const outcome = (extra: Partial<PmOutcome> = {}): PmOutcome => ({
  id: "f0000000-0000-4000-8000-000000000001",
  pm_id: null,
  cycle_index: 2,
  due_on: "2027-02-12",
  ended_on: "2027-02-03",
  outcome: "on_time",
  reason: null,
  work_order_id: null,
  work_order_code: "WO-1240",
  due_reading: 14_520,
  ended_reading: 14_490,
  governing: "meter",
  time_share: 0.667,
  meter_share: 0.94,
  time_interval_days: 90,
  meter_interval: 500,
  ...extra,
});

test("cycle history names the due reading, the end reading and the governing trigger", () => {
  assert.equal(pmPointsText(outcome({ due_on: null }), f), "14,520 hr");
  assert.equal(
    pmEndedText(outcome(), f),
    `${dayWithYear("2027-02-03")} at 14,490 hr`,
  );
  assert.equal(
    pmEndedText(outcome({ ended_reading: null }), f),
    dayWithYear("2027-02-03"),
  );
  assert.equal(
    pmGovernedText(outcome(), f),
    "Meter governed: 94% of 500 hr vs 67% of 90 days",
  );
  assert.equal(
    pmGovernedText(
      outcome({ governing: "time", time_share: 1.1, meter_share: 0.5 }),
      f,
    ),
    "Time governed: 110% of 90 days vs 50% of 500 hr",
  );
});

test("a single trigger, a skip and an overdue cycle name no governing trigger", () => {
  assert.equal(pmGovernedText(outcome({ time_share: null }), f), null);
  assert.equal(pmGovernedText(outcome({ outcome: "skipped" }), f), null);
  assert.equal(pmGovernedText(outcome({ outcome: "overdue" }), f), null);
});

test("a cycle completed with failed steps leads with them, then its on-time result (#1059)", () => {
  const done = outcome({
    outcome: "late",
    ended_on: "2026-11-03",
    work_order_code: "WO-2391",
    ended_reading: null,
    failed_steps: 1,
  });
  const late = { word: "Late", reading: hr };
  assert.deepEqual(pmFailedStepsText(done, late), {
    title: "Complete with 1 failed step",
    line: "Late · WO-2391 · Tue 3 Nov 2026",
  });
  assert.equal(
    pmFailedStepsText({ ...done, failed_steps: 3 }, late)?.title,
    "Complete with 3 failed steps",
  );
  assert.equal(
    pmFailedStepsText({ ...done, ended_reading: 14_990 }, late)?.line,
    "Late · WO-2391 · Tue 3 Nov 2026 at 14,990 hr",
  );
  assert.equal(
    pmFailedStepsText({ ...done, work_order_code: null }, late)?.line,
    "Late · Tue 3 Nov 2026",
  );
});

test("only a completed cycle with a failed step changes Last outcome (#1059)", () => {
  const at = { word: "On time", reading: hr };
  const said = (extra: Partial<PmOutcome>) =>
    pmFailedStepsText(outcome({ failed_steps: 2, ...extra }), at);
  for (const kind of ["on_time", "early", "late"] as const)
    assert.ok(said({ outcome: kind }), kind);
  for (const kind of ["overdue", "skipped", "paused", "switched_off"] as const)
    assert.equal(said({ outcome: kind }), null, kind);
  assert.equal(said({ failed_steps: 0 }), null);
  assert.equal(pmFailedStepsText(outcome(), at), null);
});

test("after Save PM the open order says what it keeps", () => {
  assert.equal(
    pmSavedOrderText(order({ ...dated, pm_due_reading: null }), f)?.body,
    `WO-1240 stays open and keeps its due date, ${dayWithYear("2027-02-12")}.`,
  );
  assert.equal(
    pmSavedOrderText(order(), f)?.body,
    "WO-1240 stays open and keeps its due reading, 14,520 hr.",
  );
});

test("the phone finds a meter-only open order among its synced work orders", () => {
  const meterOnly = (status: string, cycle = 3) =>
    ({
      id: "e0000000-0000-4000-8000-000000000001",
      code: "WO-1240",
      status,
      pm_meter: {
        pm_id: "p",
        cycle_index: cycle,
        due_reading: 14_520,
        tolerance_reading: 50,
      },
    }) as unknown as WorkOrder;
  const pm = { id: "p", cycle_index: 3 };
  const found = pmRowOpenOrderOf(pm, [
    meterOnly("complete"),
    meterOnly("scheduled", 2),
    meterOnly("in_progress"),
  ]);
  assert.equal(found?.status, "in_progress");
  assert.equal(found?.due_reading, 14_520);
  assert.equal(found?.reading_through, 14_570);
  assert.equal(found?.due_on, null);
  assert.equal(pmRowOpenOrderOf(pm, [meterOnly("cancelled")]), null);
});

const SITE = "a0000000-0000-4000-8000-000000000001";
const PM_ID = "b0000000-0000-4000-8000-000000000001";

/** A work order row as Hum sends it, made by version 2 of a PM. */
const generated = (extra: Record<string, unknown> = {}) => {
  const read = workOrderOf({
    id: "e0000000-0000-4000-8000-000000000001",
    site_id: SITE,
    code: "WO-1240",
    asset_id: "c0000000-0000-4000-8000-000000000001",
    location_id: "c0000000-0000-4000-8000-000000000002",
    title: "Change oil",
    work_type: "preventive",
    status: "scheduled",
    status_since: "2026-12-01T00:00:00Z",
    urgency: "normal",
    priority: 3,
    target_from: "2026-12-01T00:00:00Z",
    finish_by: "2026-12-08T00:00:00Z",
    created_by: "hum",
    created_at: "2026-12-01T00:00:00Z",
    version: 1,
    pm_id: PM_ID,
    pm_cycle_index: 1,
    pm_version: 2,
    pm_due_reading: 14_520,
    pm_tolerance_reading: 50,
    pm_meter_unit: "hr",
    ...extra,
  });
  assert.ok(read);
  return read;
};

test("a meter-only work order names its PM, the version that made it and its reading", () => {
  const made = pmOrderSource(
    generated({ pm_code: "PM-0001", pm_title: "Change oil" }),
  );
  assert.equal(made?.pmId, PM_ID);
  assert.equal(made?.code, "PM-0001");
  assert.equal(made?.title, "Change oil");
  assert.equal(made?.unit, "hr");
  assert.equal(made?.order.version, 2);
  assert.equal(made?.order.due_on, null);
  assert.equal(made?.order.due_reading, 14_520);
  assert.equal(made?.order.reading_from, 14_470);
});

test("a combined work order keeps both due points, and a time-only one has no reading", () => {
  const dates = { pm_due_on: "2027-02-12", pm_tolerance_days: 9 };
  const both = pmOrderSource(generated(dates));
  assert.equal(both?.order.due_on, "2027-02-12");
  assert.equal(both?.order.due_reading, 14_520);
  assert.equal(both?.unit, "hr");
  const time = pmOrderSource(
    generated({ ...dates, pm_due_reading: null, pm_tolerance_reading: null }),
  );
  assert.equal(time?.order.due_reading, null);
  assert.equal(time?.order.version, 2);
  assert.equal(
    pmOrderSource(generated({ pm_id: null, pm_due_reading: null })),
    null,
  );
});

test("a synced work order takes its PM's number and title from the PM the phone holds", () => {
  const pms = [{ id: PM_ID, code: "PM-0001", title: "Change oil" }];
  const made = pmOrderSource(withPmNames(generated(), pms));
  assert.equal(made?.code, "PM-0001");
  assert.equal(made?.title, "Change oil");
});

test("the meter side of a work order survives an API answer", () => {
  const names = { pm_code: "PM-0001", pm_title: "Change oil" };
  const dates = { pm_due_on: "2027-02-12", pm_tolerance_days: 9 };
  for (const read of [
    generated({ ...names, pm_asset_paused: true }),
    generated({ ...names, ...dates }),
  ]) {
    const again = workOrderOf(JSON.parse(JSON.stringify(read)));
    assert.deepEqual(again?.pm_meter, read.pm_meter);
    assert.deepEqual(again?.pm, read.pm);
  }
});
