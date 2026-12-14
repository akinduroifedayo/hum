import assert from "node:assert/strict";
import { it } from "node:test";
import { type PmMeterInfo, pmOpensAt, pmTriggers } from "../src/pm-meter.ts";
import { pmRowFacts } from "../src/pm-row-facts.ts";
import {
  type PmEvent,
  type PmPlan,
  PmScheduleError,
  type PmState,
  pmIsoDay,
  pmNextDue,
  startPm,
  stepPm,
} from "../src/pm-schedule.ts";
import { type PmRow, pmShownState } from "../src/pms.ts";

const ASSET = "asset-1";

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a * 1664525 + 1013904223) >>> 0;
    return a / 4294967296;
  };
}

/** The synced columns the server saves beside the hidden schedule. */
function rowOf(s: PmState, share: number | null): PmRow {
  const next = pmNextDue(s);
  const { time, meter } = s.plan;
  return {
    id: "pm",
    site_id: "site",
    code: "PM-0001",
    asset_id: ASSET,
    title: "Change oil",
    sub_type_id: null,
    mode: s.plan.mode,
    interval_days: time?.interval_days ?? null,
    start_on: time ? pmIsoDay(time.start_day) : null,
    lead_days: time?.lead_days ?? null,
    ...(meter && {
      meter_id: "meter",
      meter_interval: meter.interval,
      start_reading: meter.start_reading,
      meter_lead_percent: meter.lead_share * 100,
      next_due_reading: next.meter?.due ?? null,
    }),
    estimated_hours: null,
    default_crew_id: null,
    urgency: "normal",
    tolerance_share: share,
    switched_off: s.switched_off,
    next_due_on: next.time ? pmIsoDay(next.time.due) : null,
    cycle_index: s.open?.cycle ?? s.cycle,
    version: 1,
    group_key: null,
  } as PmRow;
}

it("a synced row gives the same next due points as the server's schedule, through two years of changes", () => {
  const rand = rng(519);
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)] as T;
  let compared = 0;
  let open = 0;
  for (let i = 0; i < 120; i++) {
    const own = rand() < 0.5 ? 0.2 : null;
    const tolerance_share = own ?? 0.1;
    const kind = i % 3;
    let reading = Math.floor(rand() * 3000);
    const planOf = (): PmPlan => ({
      kind: "asset",
      asset_ids: [ASSET],
      mode: i % 2 ? "fixed" : "floating",
      time:
        kind === 1
          ? null
          : {
              start_day: -Math.floor(rand() * 60),
              interval_days: pick([14, 30, 90]),
              lead_days: pick([0, 3, 7]),
              tolerance_share,
            },
      meter:
        kind === 0
          ? null
          : {
              interval: pick([100, 250, 500]),
              lead_share: pick([0, 0.25, 0.5]),
              start_reading: reading - Math.floor(rand() * 90),
              tolerance_share,
            },
    });
    let state = startPm(planOf(), {
      day: 0,
      reading: kind ? reading : null,
      assets: { [ASSET]: "in_service" },
    }).state;
    const compare = (day: number) => {
      const meter: PmMeterInfo | null = kind
        ? {
            id: "meter",
            name: "Run hours",
            unit: "hr",
            kind: "hours",
            last_confirmed: { value: reading, at: "2026-12-01T00:00:00.000Z" },
            average_per_day: 5,
            no_forecast: null,
            readings_to_check: 0,
          }
        : null;
      const shown = pmShownState(
        state.switched_off,
        state.assets[ASSET] ?? "in_service",
        state.ended,
      );
      const facts = pmRowFacts(rowOf(state, own), {
        state: shown,
        meter,
        siteShare: 0.1,
        open: state.open && {
          due_on:
            state.open.due_day === null ? null : pmIsoDay(state.open.due_day),
          due_reading: state.open.due_reading,
        },
        today: pmIsoDay(day),
      });
      assert.deepEqual(facts.triggers, pmTriggers(state, meter, day));
      assert.deepEqual(facts.opens_at, pmOpensAt(state, shown));
      compared++;
      if (state.open) open++;
    };
    const apply = (event: PmEvent) => {
      try {
        state = stepPm(state, event).state;
      } catch (e) {
        assert.ok(e instanceof PmScheduleError, String(e));
      }
    };
    compare(0);
    for (let day = 1; day <= 730; day++) {
      apply({ type: "advance", day });
      if (kind && rand() < 0.4) {
        reading += Math.floor(rand() * 25);
        apply({ type: "advance", day, reading });
      }
      const r = rand();
      if (state.open && r < 0.08)
        apply({ type: "complete", day, ...(kind ? { reading } : {}) });
      else if (r < 0.1) apply({ type: "skip", day, reason: "Line down" });
      else if (r < 0.105)
        apply({ type: "switch_off", day, reason: "Seasonal" });
      else if (r < 0.15 && state.switched_off)
        apply({ type: "switch_on", day });
      else if (r < 0.155)
        apply({
          type: "asset_state",
          day,
          asset_id: ASSET,
          state: "out_of_service",
        });
      else if (r < 0.2)
        apply({
          type: "asset_state",
          day,
          asset_id: ASSET,
          state: "in_service",
        });
      else if (r < 0.203 && kind) {
        apply({ type: "meter_shift", delta: -reading });
        reading = 0;
      }
      compare(day);
    }
  }
  assert.ok(compared > 80_000);
  assert.ok(open > 1_000, "open orders were compared too");
});

/**
 * A technician finished the order at a reading below the last confirmed one:
 * their phone synced after a higher reading was already confirmed. The next
 * order opens already due, and the screens must say so (issue 516, "Never
 * behind" in the spec).
 */
for (const { name, mode, time } of [
  { name: "floating, meter only", mode: "floating", time: null },
  {
    name: "fixed, whichever comes first",
    mode: "fixed",
    time: {
      start_day: 0,
      interval_days: 365,
      lead_days: 0,
      tolerance_share: 0.1,
    },
  },
] as const)
  it(`${name}: work finished below the confirmed reading leaves the next order already due`, () => {
    const started = startPm(
      {
        kind: "asset",
        asset_ids: [ASSET],
        mode,
        time,
        meter: {
          interval: 2,
          lead_share: 0,
          start_reading: 0,
          tolerance_share: 0.1,
        },
      },
      { day: 1, reading: 0, assets: { [ASSET]: "in_service" } },
    ).state;
    const opened = stepPm(started, { type: "advance", day: 2, reading: 2 });
    assert.equal(opened.state.open?.due_reading, 2);
    const read = stepPm(opened.state, { type: "advance", day: 3, reading: 5 });
    const late = stepPm(read.state, {
      type: "complete",
      day: 3,
      reading: mode === "floating" ? 2 : 3,
    }).state;
    // The server then follows up with the last confirmed reading.
    const state = stepPm(late, { type: "advance", day: 3, reading: 5 }).state;
    assert.equal(state.open?.due_reading, 4);

    const meter: PmMeterInfo = {
      id: "meter",
      name: "Run hours",
      unit: "hr",
      kind: "hours",
      last_confirmed: { value: 5, at: "2026-12-01T00:00:00.000Z" },
      average_per_day: 1,
      no_forecast: null,
      readings_to_check: 0,
    };
    const facts = pmRowFacts(rowOf(state, null), {
      state: "active",
      meter,
      siteShare: 0.1,
      open: state.open && {
        due_on:
          state.open.due_day === null ? null : pmIsoDay(state.open.due_day),
        due_reading: state.open.due_reading,
      },
      today: pmIsoDay(3),
    });
    assert.deepEqual(facts.triggers, pmTriggers(state, meter, 3));
    assert.deepEqual(facts.opens_at, pmOpensAt(state, "active"));
    assert.equal(facts.open_due_reading, 4);

    // In between, the PM shows due 4 as due today, never moved ahead to 6.
    const between = pmRowFacts(rowOf(late, null), {
      state: "active",
      meter,
      siteShare: 0.1,
      open: null,
      today: pmIsoDay(3),
    }).triggers.meter;
    assert.equal(between?.due, 4);
    assert.deepEqual(between?.forecast, {
      kind: "date",
      on: pmIsoDay(3),
      average: 1,
    });
  });
