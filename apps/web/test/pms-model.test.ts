import assert from "node:assert/strict";
import { it } from "node:test";
import {
  type Pm,
  type PmOutcome,
  pmIsoDay,
  pmMeterWindow,
  pmOpenCycle,
  pmTimeWindow,
  readPm,
  readPmRowOpenOrder,
  startPm,
  stepPm,
} from "@hum/session";
import { readPmDetail } from "../src/pms-api.ts";
import {
  countText,
  happenedText,
  intervalText,
  nextText,
  problemText,
  stateText,
  toleranceText,
} from "../src/pms-copy.ts";
import {
  outcomeChips,
  pmDayText,
  pmDetailView,
  pmFailure,
  pmHappened,
  pmListAsset,
  pmOrderLate,
  pmRangeText,
  pmRowView,
  pmWeekRange,
  stateChips,
} from "../src/pms-model.ts";

const SITE = "11111111-1111-4111-8111-111111111111";
const ASSET = "22222222-2222-4222-8222-222222222222";
const PM_ID = "33333333-3333-4333-8333-333333333333";
const ORDER = "44444444-4444-4444-8444-444444444444";

function row(extra: Record<string, unknown> = {}): Pm {
  const pm = readPm({
    id: PM_ID,
    site_id: SITE,
    code: "PM-0142",
    asset_id: ASSET,
    title: "Inspect air intake and filters",
    sub_type_id: null,
    mode: "fixed",
    interval_days: 30,
    start_on: "2026-11-14",
    lead_days: 7,
    estimated_hours: "1.5",
    default_crew_id: null,
    urgency: "normal",
    tolerance_share: null,
    switched_off: false,
    next_due_on: "2026-12-14",
    cycle_index: 1,
    version: 2,
    asset_state: "in_service",
    asset_name: "Drive Motor M-304",
    asset_code: "AST-0304",
    location_name: "Line 3",
    effective_tolerance_share: "0.1",
    last_outcome: null,
    ...extra,
  });
  assert.ok(pm);
  return pm;
}

function outcome(extra: Partial<PmOutcome>): PmOutcome {
  return {
    id: "55555555-5555-4555-8555-555555555555",
    pm_id: PM_ID,
    cycle_index: 0,
    due_on: "2026-11-14",
    ended_on: "2026-11-14",
    outcome: "on_time",
    reason: null,
    work_order_id: ORDER,
    work_order_code: "WO-1098",
    ...extra,
  };
}

it("writes site days in the board's short form, with a year only when it helps", () => {
  assert.equal(pmDayText("2026-12-14"), "14 Dec");
  assert.equal(pmDayText("2027-01-13", "2026-12-13"), "13 Jan 2027");
  assert.equal(pmDayText("2026-11-14", undefined, true), "14 Nov 2026");
  assert.equal(pmRangeText("2026-12-11", "2026-12-17"), "11–17 Dec");
  assert.equal(pmRangeText("2026-11-28", "2026-12-04"), "28 Nov–4 Dec");
  assert.equal(pmRangeText("2026-12-11", "2026-12-17", true), "11–17 Dec 2026");
  assert.equal(pmWeekRange("2026-12-14"), "14–20 Dec");
});

it("names intervals and counts in whole words", () => {
  assert.equal(intervalText(30), "Every 30 days");
  assert.equal(intervalText(1), "Every 1 day");
  assert.equal(countText(1), "1 PM");
  assert.equal(countText(6), "6 PMs");
});

it("gives undated PMs a reason in words, not a dash", () => {
  const dated = pmRowView(row());
  assert.equal(stateText(dated.state), "On");
  assert.equal(nextText(dated.next, "2026-12-13"), "14 Dec");

  const waiting = pmRowView(
    row({ mode: "floating", next_due_on: null, open_due_on: "2026-12-14" }),
  );
  assert.equal(stateText(waiting.state), "On");
  assert.equal(nextText(waiting.next, "2026-12-13"), "After completion");

  const off = pmRowView(row({ switched_off: true, state: "switched_off" }));
  assert.equal(stateText(off.state), "Switched off");
  assert.equal(nextText(off.next, "2026-12-13"), "Not while switched off");

  const paused = pmRowView(
    row({ asset_state: "out_of_service", state: "paused" }),
  );
  assert.equal(stateText(paused.state), "Paused");
  assert.equal(paused.pausedBy, "out_of_service");

  const ended = pmRowView(row({ asset_state: "retired", state: "ended" }));
  assert.equal(stateText(ended.state), "Ended");
  assert.equal(nextText(ended.next, "2026-12-13"), "No more cycles");
});

it("gives each of the four states its own icon", () => {
  assert.deepEqual(stateChips, {
    on: { color: "clear", icon: "check-circle" },
    paused: { color: "neutral", icon: "pause-bars" },
    switched_off: { color: "neutral", icon: "lock" },
    ended: { color: "neutral", icon: "archive" },
  });
});

it("keeps the outcome treatments of the state matrix", () => {
  assert.deepEqual(outcomeChips.on_time, {
    color: "clear",
    icon: "check-circle",
  });
  assert.equal(outcomeChips.early.color, "focus");
  assert.equal(outcomeChips.late.color, "amber");
  assert.equal(outcomeChips.overdue.color, "redline");
  assert.equal(outcomeChips.skipped.icon, "ban");
  assert.equal(outcomeChips.paused.color, "neutral");
  assert.equal(outcomeChips.switched_off.icon, "lock");
});

it("says what happened in each cycle", () => {
  const today = "2026-12-13";
  assert.equal(
    happenedText(pmHappened(outcome({})), today),
    "Completed 14 Nov · WO-1098",
  );
  assert.equal(
    happenedText(
      pmHappened(
        outcome({
          outcome: "skipped",
          reason: "Guard replacement in progress",
          work_order_code: "WO-0986",
        }),
      ),
      today,
    ),
    "Guard replacement in progress · WO-0986 cancelled",
  );
  assert.equal(
    happenedText(
      pmHappened(
        outcome({
          outcome: "overdue",
          work_order_id: null,
          work_order_code: null,
        }),
      ),
      today,
    ),
    "The previous work order was still open. No additional work order was created.",
  );
  assert.match(
    happenedText(
      pmHappened(
        outcome({
          outcome: "paused",
          work_order_id: null,
          work_order_code: null,
        }),
      ),
      today,
    ),
    /Left out of compliance/,
  );
});

it("names the tolerance and where it comes from", () => {
  assert.equal(
    toleranceText(pmRowView(row()).tolerance),
    "10% each side · Site default",
  );
  assert.equal(
    toleranceText(
      pmRowView(
        row({ tolerance_share: "0.15", effective_tolerance_share: "0.15" }),
      ).tolerance,
    ),
    "15% each side · Set on this PM",
  );
});

it("puts the lead limit in the field error", () => {
  assert.equal(
    problemText("lead_days", "lead_not_shorter", 29),
    "Enter fewer than 30 days.",
  );
  assert.equal(problemText("asset_id", "blank", null), "Choose an asset.");
  assert.equal(
    problemText("interval_days", "blank", null),
    "Enter whole days.",
  );
});

it("maps the server's refusals to what the screens show", () => {
  assert.equal(pmFailure({ error: "pm_changed" }), "changed");
  assert.equal(pmFailure({ error: "role_refused" }), "access");
  assert.equal(pmFailure({ error: "not_found" }), "access");
  assert.equal(pmFailure({ error: "session_ended" }), "signed_out");
  assert.equal(pmFailure({ error: "pm_cycle_changed" }), "cycle_changed");
  assert.equal(pmFailure({ error: "pm_asset_retired" }), "asset_retired");
  assert.equal(
    pmFailure({ error: "bad_request", field: "lead_days" }),
    "field",
  );
  assert.equal(pmFailure({ error: "no_connection" }), "offline");
  assert.equal(pmFailure({ error: "server_error" }), "failed");
});

it("groups rows by the asset names the REST row carries", () => {
  assert.deepEqual(pmListAsset(row()), {
    id: ASSET,
    name: "Drive Motor M-304",
    code: "AST-0304",
    location: "Line 3",
  });
});

it("reads the detail with its open order and newest outcome", () => {
  const detail = readPmDetail({
    pm: {
      id: PM_ID,
      site_id: SITE,
      code: "PM-0142",
      asset_id: ASSET,
      title: "Inspect air intake and filters",
      mode: "fixed",
      interval_days: 30,
      start_on: "2026-11-14",
      lead_days: 7,
      urgency: "normal",
      tolerance_share: null,
      switched_off: false,
      next_due_on: "2027-01-13",
      cycle_index: 1,
      version: 2,
      asset_state: "in_service",
      effective_tolerance_share: 0.1,
    },
    version: { number: 2, created_at: "2026-11-01T10:00:00Z" },
    outcomes: [
      outcome({ cycle_index: 0 }),
      outcome({
        id: "66666666-6666-4666-8666-666666666666",
        cycle_index: -1,
        due_on: "2026-10-15",
        ended_on: "2026-10-10",
        outcome: "early",
      }),
    ],
    open_work_order: {
      id: ORDER,
      code: "WO-1182",
      status: "scheduled",
      pm_cycle_index: 1,
      pm_due_on: "2026-12-14",
      pm_version: 2,
      pm_tolerance_days: 3,
      group_key: null,
    },
  });
  const view = pmDetailView(detail);
  assert.equal(view.open?.code, "WO-1182");
  assert.equal(view.open?.on_time_from, "2026-12-11");
  assert.equal(view.open?.on_time_through, "2026-12-17");
  assert.equal(view.last?.outcome, "on_time");
  assert.equal(detail.version?.number, 2);
});

it("calls an open combined order late on the same days and readings as the scheduler", () => {
  const seen = { late: 0, open: 0, readingWaits: 0 };
  for (const mode of ["fixed", "floating"] as const)
    for (const interval_days of [7, 9, 10, 14, 90])
      for (const tolerance_share of [0, 0.1, 0.2]) {
        const start = 20_000;
        const time = { interval_days, lead_days: 2, start_day: start };
        const meter = { interval: 500, lead_share: 0.1, start_reading: 0 };
        const { state } = startPm(
          {
            kind: "asset",
            asset_ids: [ASSET],
            mode,
            time: { ...time, tolerance_share },
            meter: { ...meter, tolerance_share },
          },
          { day: start, reading: 0, assets: { [ASSET]: "in_service" } },
        );
        const raised = stepPm(state, {
          type: "advance",
          day: start + interval_days - 1,
          reading: 460,
        }).state;
        const { open: order, plan } = raised;
        assert.ok(order?.due_day && plan.time && plan.meter);
        const window_days = pmTimeWindow(plan.time);
        const open = readPmRowOpenOrder({
          id: ORDER,
          pm_due_on: pmIsoDay(order.due_day),
          pm_tolerance_days: window_days,
          pm_due_reading: order.due_reading,
          pm_tolerance_reading: pmMeterWindow(plan.meter),
        });
        assert.ok(open?.on_time_through && open.reading_through);
        for (let day = order.due_day - 1; day <= order.due_day + 20; day++)
          for (let reading = 460; reading <= 1200; reading += 10) {
            const today = pmIsoDay(day);
            const late = pmOrderLate(
              open,
              { interval_days, meter_interval: meter.interval },
              { today, reading },
            );
            const scored = pmOpenCycle(
              { ...raised, day, reading },
              { day, window_days },
            );
            assert.equal(
              late,
              scored !== null,
              `${mode}, ${interval_days} days at ${tolerance_share}: ${today}, ${reading} hr`,
            );
            seen[late ? "late" : "open"]++;
            if (!late && reading > open.reading_through) seen.readingWaits++;
          }
      }
  assert.ok(seen.late && seen.open && seen.readingWaits, JSON.stringify(seen));
});
