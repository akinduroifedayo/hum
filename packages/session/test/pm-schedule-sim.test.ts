import assert from "node:assert/strict";
import { it } from "node:test";
import { pmCompliance } from "../src/pm-compliance.ts";
import {
  type PmAssetState,
  type PmCycleOutcome,
  type PmCycleRecord,
  type PmEvent,
  type PmPlan,
  PmScheduleError,
  type PmState,
  type PmStep,
  startPm,
  stepPm,
} from "../src/pm-schedule.ts";

// #516's simulation: 500 PMs across a seeded plant for two years, with assets
// pausing and retiring, meters running, rolling over and being confirmed late,
// people completing, skipping and switching PMs off, and routes whose
// checkpoints are done on different days and whose stops change. A checker that shares no
// code with the engine reads only the effects and records it gives out.

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DAYS = 730;
const PMS = 500;
const ASSETS = 160;
const OUTCOMES: PmCycleOutcome[] = [
  "on_time",
  "early",
  "late",
  "overdue",
  "skipped",
  "paused",
  "switched_off",
];
const PAUSED: PmAssetState[] = ["out_of_service", "in_storage"];

/** What the checker knows about one PM, from its effects and records alone. */
interface Watch {
  open: number | null;
  cycles: Set<number>;
  created: Set<number>;
  /** The last ended cycle's due points: one cycle covers both triggers, so neither ends a second one. */
  due: {
    day: number | null;
    reading: number | null;
    endDay: number | null;
    endReading: number | null;
  };
}

function check(id: string, w: Watch, step: PmStep) {
  // Completing closes a work order by its record; skips and pauses close it
  // by a cancel, whose record must name the same cycle.
  const completed = new Set(
    step.records
      .filter((r) => r.work_order && r.cause === "work_order")
      .map((r) => r.cycle),
  );
  const cancelled = new Set<number>();
  for (const e of step.effects) {
    if (e.type === "create_work_order") {
      if (w.open !== null && completed.has(w.open)) w.open = null;
      assert.equal(w.open, null, `${id}: a second work order at once`);
      assert.ok(!w.created.has(e.work_order.cycle), `${id}: duplicate WO`);
      assert.ok(
        !w.cycles.has(e.work_order.cycle),
        `${id}: WO for a scored cycle`,
      );
      w.created.add(e.work_order.cycle);
      w.open = e.work_order.cycle;
    } else if (e.type === "cancel_work_order") {
      assert.equal(e.cycle, w.open, `${id}: cancelled a work order not open`);
      cancelled.add(e.cycle);
      w.open = null;
    } else {
      assert.equal(e.work_order.cycle, w.open, `${id}: updated a closed WO`);
    }
  }
  if (w.open !== null && completed.has(w.open)) w.open = null;
  for (const r of step.records) {
    assert.ok(!w.cycles.has(r.cycle), `${id}: cycle ${r.cycle} scored twice`);
    w.cycles.add(r.cycle);
    // A due point may come round again only as a trigger restarted from the
    // day or reading the last cycle ended at, with nothing moved since.
    const { time, meter } = step.state.plan;
    if (r.due_day !== null && r.due_day === w.due.day)
      assert.equal(
        r.due_day - (time?.interval_days ?? 0),
        w.due.endDay,
        `${id}: due day ${r.due_day} ended twice`,
      );
    if (r.due_reading !== null && r.due_reading === w.due.reading)
      assert.equal(
        r.due_reading - (meter?.interval ?? 0),
        w.due.endReading,
        `${id}: due reading ${r.due_reading} ended twice`,
      );
    w.due = {
      day: r.due_day,
      // The calendar ending a paused cycle leaves the meter's due point (rule 9).
      reading:
        r.governing === "time" &&
        (r.outcome === "paused" || r.outcome === "switched_off")
          ? null
          : r.due_reading,
      endDay: r.day,
      endReading: r.reading,
    };
    if (!r.work_order) {
      assert.ok(!w.created.has(r.cycle), `${id}: cycle ${r.cycle} had a WO`);
    } else if (r.cause !== "work_order") {
      assert.ok(cancelled.has(r.cycle), `${id}: WO ${r.cycle} closed unseen`);
    } else {
      assert.ok(w.created.has(r.cycle), `${id}: completed a WO never made`);
    }
  }
  const s = step.state;
  assert.equal(s.open?.cycle ?? null, w.open, `${id}: open WO drifted`);
  if (s.ended || s.open) return;
  // Never behind: with no work order open, each due point is still ahead of
  // its lead point, or ahead of now while paused or switched off.
  const { time, meter } = s.plan;
  const off =
    s.switched_off ||
    s.plan.asset_ids
      .filter((a) => s.assets[a] !== "retired")
      .every((a) => PAUSED.includes(s.assets[a] as PmAssetState));
  if (time && s.time_due !== null)
    assert.ok(
      s.time_due - (off ? 0 : time.lead_days) > s.day,
      `${id}: time due ${s.time_due} behind day ${s.day}`,
    );
  if (meter && s.meter_due !== null && s.reading !== null)
    assert.ok(
      s.meter_due - (off ? 0 : meter.lead_share * meter.interval) > s.reading,
      `${id}: meter due ${s.meter_due} behind reading ${s.reading}`,
    );
}

it("500 PMs over two years keep one outcome per cycle, one work order at a time, and never fall behind", () => {
  const rand = rng(516);
  const pick = <T>(xs: readonly T[]): T =>
    xs[Math.floor(rand() * xs.length)] as T;

  const assets: Record<string, PmAssetState> = {};
  const readings: Record<string, number> = {};
  const rates: Record<string, number> = {};
  const ids = Array.from({ length: ASSETS }, (_, i) => `asset-${i}`);
  for (const a of ids) {
    assets[a] = "in_service";
    readings[a] = Math.floor(rand() * 5000);
    rates[a] = 2 + Math.floor(rand() * 40);
  }

  const pms = new Map<string, PmState>();
  const watch = new Map<string, Watch>();
  const records = new Map<string, PmCycleRecord[]>();
  const seen = new Set<PmCycleOutcome>();

  const apply = (id: string, event: PmEvent) => {
    const prev = pms.get(id) as PmState;
    let step: PmStep;
    const stopsBefore = prev.plan.asset_ids;
    try {
      step = stepPm(prev, event);
    } catch (e) {
      // Refusals are fine; they must leave nothing behind.
      assert.ok(e instanceof PmScheduleError, String(e));
      return;
    }
    check(id, watch.get(id) as Watch, step);
    // An asset coming back never pulls a floating due date back before one
    // still ahead (a skip-ahead made while it was away holds, PM rule 8).
    const next = step.state;
    if (
      event.type === "asset_state" &&
      next.plan.mode === "floating" &&
      next.plan.meter === null &&
      prev.time_due !== null &&
      prev.time_due > next.day &&
      next.time_due !== null
    )
      assert.ok(
        next.time_due >= prev.time_due,
        `${id}: return moved due ${prev.time_due} back to ${next.time_due}`,
      );
    pms.set(id, step.state);
    records.get(id)?.push(...step.records);
    for (const r of step.records) seen.add(r.outcome);
    if (event.type === "route_assets") {
      for (const a of stopsBefore)
        byAsset.set(
          a,
          (byAsset.get(a) ?? []).filter((other) => other !== id),
        );
      for (const a of step.state.plan.asset_ids)
        byAsset.set(a, [...(byAsset.get(a) ?? []), id]);
    }
    if (event.type === "complete")
      for (const r of step.records)
        for (const cp of r.checkpoints)
          if (cp.outcome !== "paused" && cp.outcome !== "skipped")
            routeScores.add(cp.outcome);
  };
  const routeScores = new Set<PmCycleOutcome>();

  for (let i = 0; i < PMS; i++) {
    const id = `pm-${i}`;
    const route = rand() < 0.15;
    const hasTime = route || rand() < 0.7;
    const hasMeter = !route && (!hasTime || rand() < 0.35);
    const asset_ids = route
      ? Array.from(new Set([pick(ids), pick(ids), pick(ids), pick(ids)]))
      : [pick(ids)];
    const interval_days = pick([7, 14, 30, 60, 90, 180, 365]);
    const interval = pick([250, 500, 1000, 2000]);
    const first = asset_ids[0] as string;
    const plan: PmPlan = {
      kind: route && asset_ids.length > 1 ? "route" : "asset",
      mode: rand() < 0.6 ? "fixed" : "floating",
      time: hasTime
        ? {
            interval_days,
            lead_days: Math.min(interval_days - 1, pick([0, 1, 3, 5, 7, 14])),
            // Some PMs are set up from a service long before Hum knew them.
            start_day:
              rand() < 0.3
                ? -Math.floor(rand() * 800)
                : Math.floor(rand() * 60),
            tolerance_share: pick([0.05, 0.1, 0.2]),
          }
        : null,
      meter: hasMeter
        ? {
            interval,
            lead_share: pick([0, 0.1, 0.2]),
            start_reading:
              (readings[first] as number) -
              (rand() < 0.3 ? Math.floor(rand() * 6000) : 0),
            tolerance_share: pick([0.05, 0.1, 0.2]),
          }
        : null,
      asset_ids,
    };
    if (plan.kind === "asset") plan.asset_ids = [first];
    const step = startPm(plan, {
      day: 0,
      reading: hasMeter ? (readings[first] as number) : null,
      assets,
    });
    assert.deepEqual(step.records, [], `${id}: a backlog at set-up`);
    const w: Watch = {
      open: null,
      cycles: new Set(),
      created: new Set(),
      due: { day: null, reading: null, endDay: null, endReading: null },
    };
    pms.set(id, step.state);
    watch.set(id, w);
    records.set(id, []);
    check(id, w, step);
  }

  const byAsset = new Map<string, string[]>();
  for (const [id, pm] of pms)
    for (const a of pm.plan.asset_ids)
      byAsset.set(a, [...(byAsset.get(a) ?? []), id]);

  for (let day = 1; day <= DAYS; day++) {
    // The plant: assets pause, come back and, rarely, retire.
    for (const a of ids) {
      if (assets[a] === "retired") continue;
      const r = rand();
      let next: PmAssetState | null = null;
      if (assets[a] === "in_service") {
        if (r < 0.004) next = pick(PAUSED);
        else if (r < 0.0045) next = "retired";
      } else if (r < 0.08) next = "in_service";
      if (!next) continue;
      assets[a] = next;
      for (const id of byAsset.get(a) ?? [])
        apply(id, { type: "asset_state", day, asset_id: a, state: next });
    }

    for (const [id, pm] of pms) {
      if (pm.ended) continue;
      const first = pm.plan.asset_ids[0] as string;
      if (pm.day < day) apply(id, { type: "advance", day });
      if (pm.plan.meter && assets[first] === "in_service") {
        readings[first] =
          (readings[first] as number) +
          Math.floor(rand() * (rates[first] as number));
        if ((readings[first] as number) > (pms.get(id)?.reading ?? 0))
          apply(id, { type: "advance", day, reading: readings[first] });
      }
      const now = pms.get(id) as PmState;
      const r = rand();
      if (now.open) {
        if (r < 0.06) {
          apply(id, {
            type: "complete",
            day,
            ...(now.plan.meter ? { reading: now.reading ?? undefined } : {}),
            checkpoints: now.open.checkpoints.map((asset_id, k) =>
              k === 1 && rand() < 0.2
                ? {
                    asset_id,
                    status: "skipped" as const,
                    reason: "Guard locked",
                  }
                : {
                    asset_id,
                    status: "done" as const,
                    // Each stop on its own day, some before the order was made.
                    ...(rand() < 0.7
                      ? { day: day - Math.floor(rand() * 40) }
                      : {}),
                  },
            ),
          });
        } else if (r < 0.07) {
          apply(id, {
            type: "skip",
            day,
            reason: "Line down",
            because: rand() < 0.5 ? "person" : "asset_not_in_service",
          });
        }
      } else if (r > 0.2 && r < 0.203) {
        // Skipped ahead, before its work order is made, sometimes because a
        // paused asset is away (its return mustn't undo the skip).
        apply(id, {
          type: "skip",
          day,
          reason: "Done on a breakdown",
          because: rand() < 0.5 ? "person" : "asset_not_in_service",
        });
      }
      if (now.plan.kind === "route" && r > 0.6 && r < 0.604) {
        // The planner changes the stops: kept ones in a new order, a new one added.
        const kept = now.plan.asset_ids.filter(() => rand() < 0.7);
        apply(id, {
          type: "route_assets",
          day,
          asset_ids: Array.from(new Set([...kept.reverse(), pick(ids)])),
          assets,
        });
      }
      if (r > 0.9985 && !now.switched_off)
        apply(id, { type: "switch_off", day, reason: "Seasonal" });
      else if (r > 0.97 && r < 0.975 && now.switched_off)
        apply(id, { type: "switch_on", day });
      if (now.plan.meter && r > 0.4 && r < 0.4008) {
        // A meter replaced: every PM on that meter shifts together.
        const delta = -Math.floor(rand() * (readings[first] as number));
        readings[first] = (readings[first] as number) + delta;
        for (const other of byAsset.get(first) ?? [])
          if (pms.get(other)?.plan.meter && !pms.get(other)?.ended)
            apply(other, { type: "meter_shift", delta });
      }
      if (now.plan.meter && r > 0.5 && r < 0.501)
        apply(id, {
          type: "completion_reading_confirmed",
          reading: (now.last_completed_reading ?? 0) + Math.floor(rand() * 400),
        });
    }
  }

  let total = 0;
  for (const [id, list] of records) {
    total += list.length;
    const c = pmCompliance(list);
    const counted = OUTCOMES.reduce((n, o) => n + c[o], 0);
    const pm = pms.get(id) as PmState;
    const scored =
      pm.plan.kind === "route"
        ? list.reduce((n, r) => n + Math.max(1, r.checkpoints.length), 0)
        : list.length;
    assert.equal(counted, scored, `${id}: compliance lost a cycle`);
    assert.equal(c.due, counted - c.paused - c.switched_off, id);
    if (c.rate !== null) assert.ok(c.rate >= 0 && c.rate <= 1, id);
    // A fixed time-only PM keeps to its grid, however it was moved.
    if (pm.plan.mode === "fixed" && pm.plan.time && !pm.plan.meter) {
      const { start_day, interval_days } = pm.plan.time;
      for (const r of list)
        if (r.due_day !== null)
          assert.equal(
            (((r.due_day - start_day) % interval_days) + interval_days) %
              interval_days,
            0,
            `${id}: due day ${r.due_day} off the grid`,
          );
      // Every grid point behind the next one is scored exactly once, or is
      // the open work order's (PM rule 5's catch-up misses none).
      if (!pm.ended) {
        const dues = list.flatMap((r) =>
          r.due_day === null ? [] : [r.due_day],
        );
        if (pm.open?.due_day != null) dues.push(pm.open.due_day);
        const until = pm.open
          ? (pm.open.next_grid as number)
          : (pm.time_due as number);
        if (dues.length > 0) {
          const from = Math.min(...dues);
          const want: number[] = [];
          for (let g = from; g < until; g += interval_days) want.push(g);
          assert.deepEqual(
            [...dues].sort((a, b) => a - b),
            want,
            `${id}: grid points missed or doubled`,
          );
        }
      }
    }
  }
  assert.ok(total > 10_000, `only ${total} cycles ran`);
  assert.deepEqual(
    [...routeScores].sort(),
    ["early", "late", "on_time"],
    "route checkpoints scored by their own days",
  );
  assert.deepEqual(
    OUTCOMES.filter((o) => !seen.has(o)),
    [],
    "every outcome is reached",
  );
});
