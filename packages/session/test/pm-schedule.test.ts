import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { pmCompliance } from "../src/pm-compliance.ts";
import {
  type PmAssetState,
  type PmCycleRecord,
  type PmEffect,
  type PmEvent,
  type PmPlan,
  PmScheduleError,
  type PmState,
  pmAssetsNow,
  pmAssetsState,
  pmDay,
  pmDecidedStops,
  pmGoverning,
  pmIsoDay,
  pmMeterLeadPoint,
  pmNeedsAttention,
  pmNextCheck,
  pmNextDue,
  pmPlanError,
  pmShares,
  pmStopState,
  pmTimeLeadDay,
  pmTimeWindow,
  samePmWeek,
  startPm,
  stepPm,
} from "../src/pm-schedule.ts";

// The PM scheduling engine (#516), against PM rules 1 to 9 and WO rule 1.
// Ported from proofs/pm-scheduling/test/rules.test.ts (the proof's reading
// flag tests go to #517 with PM rule 10's wording), plus Switched off and the
// cancellation causes. Northgate Bottling's plant: pumps, a compressor, a
// boiler and a press line.

/** One site's PMs: each keeps its own state; asset changes reach every PM on that asset. */
class Plant {
  assets: Record<string, PmAssetState> = {};
  readings: Record<string, number> = {};
  pms = new Map<string, PmState>();
  records = new Map<string, PmCycleRecord[]>();
  effects = new Map<string, PmEffect[]>();
  day = 0;

  asset(id: string, reading?: number) {
    this.assets[id] = "in_service";
    if (reading !== undefined) this.readings[id] = reading;
  }

  add(id: string, plan: Omit<PmPlan, "mode"> & { mode?: PmPlan["mode"] }) {
    const full: PmPlan = { mode: "fixed", ...plan };
    const reading = full.meter
      ? (this.readings[full.asset_ids[0] as string] ?? null)
      : null;
    const step = startPm(full, {
      day: this.day,
      reading,
      assets: this.assets,
    });
    this.pms.set(id, step.state);
    this.records.set(id, [...step.records]);
    this.effects.set(id, [...step.effects]);
    return step;
  }

  step(id: string, event: PmEvent) {
    const step = stepPm(this.pm(id), event);
    this.pms.set(id, step.state);
    this.records.get(id)?.push(...step.records);
    this.effects.get(id)?.push(...step.effects);
    return step;
  }

  pm(id: string): PmState {
    const pm = this.pms.get(id);
    assert.ok(pm, id);
    return pm;
  }

  tick(day: number) {
    this.day = day;
    for (const id of this.pms.keys()) this.step(id, { type: "advance", day });
  }

  read(assetId: string, day: number, value: number) {
    this.day = day;
    this.readings[assetId] = value;
    for (const [id, pm] of this.pms)
      if (pm.plan.meter && pm.plan.asset_ids[0] === assetId)
        this.step(id, { type: "advance", day, reading: value });
  }

  setAsset(assetId: string, state: PmAssetState, day: number) {
    this.day = day;
    this.assets[assetId] = state;
    for (const [id, pm] of this.pms)
      if (pm.plan.asset_ids.includes(assetId))
        this.step(id, { type: "asset_state", day, asset_id: assetId, state });
  }

  last(id: string): PmCycleRecord {
    const r = this.records.get(id)?.at(-1);
    assert.ok(r, `no cycle ended on ${id}`);
    return r;
  }
}

const monthly = (start_day: number, lead_days = 5) => ({
  interval_days: 30,
  lead_days,
  start_day,
  tolerance_share: 0.1,
});

const meter = (interval: number, start_reading: number) => ({
  interval,
  lead_share: 0.1,
  start_reading,
  tolerance_share: 0.1,
});

const throwsCode = (fn: () => unknown, code: string) =>
  assert.throws(
    fn,
    (e: unknown) => e instanceof PmScheduleError && e.code === code,
  );

describe("PM scheduling rules (#516, ported from the proof)", () => {
  it("PM rule 1: a route is scored per checkpoint; paused left out, Retired drops off, all paused cancels as paused", () => {
    const p = new Plant();
    for (const id of ["pump-1", "pump-2", "pump-3"]) p.asset(id);
    p.add("row", {
      kind: "route",
      time: monthly(0),
      meter: null,
      asset_ids: ["pump-1", "pump-2", "pump-3"],
    });

    p.tick(25);
    assert.equal(p.pm("row").open?.cycle, 1);
    p.setAsset("pump-2", "out_of_service", 27);

    throwsCode(
      () =>
        p.step("row", {
          type: "complete",
          day: 30,
          checkpoints: [
            { asset_id: "pump-1", status: "done" },
            { asset_id: "pump-3", status: "skipped" },
          ],
        }),
      "reason_required",
    );
    throwsCode(
      () =>
        p.step("row", {
          type: "complete",
          day: 30,
          checkpoints: [{ asset_id: "pump-1", status: "done" }],
        }),
      "checkpoint_undecided",
    );
    p.step("row", {
      type: "complete",
      day: 30,
      checkpoints: [
        { asset_id: "pump-1", status: "done" },
        { asset_id: "pump-3", status: "skipped", reason: "Guard locked" },
      ],
    });
    const c1 = p.last("row");
    assert.equal(c1.outcome, "on_time");
    assert.deepEqual(
      c1.checkpoints.map((cp) => [cp.asset_id, cp.outcome]),
      [
        ["pump-1", "on_time"],
        ["pump-2", "paused"],
        ["pump-3", "skipped"],
      ],
    );
    assert.equal(pmCompliance(p.records.get("row") ?? []).rate, 0.5);

    p.tick(55);
    const wo2 = p.pm("row").open;
    assert.equal(wo2?.due_day, 60);
    p.setAsset("pump-3", "retired", 56);
    assert.deepEqual(p.pm("row").open?.checkpoints, ["pump-1", "pump-2"]);

    p.setAsset("pump-1", "out_of_service", 57);
    assert.equal(p.pm("row").open, null);
    assert.deepEqual(p.effects.get("row")?.at(-1), {
      type: "cancel_work_order",
      cycle: wo2?.cycle,
      cause: "route_paused",
      reason: null,
    });
    assert.equal(p.last("row").outcome, "paused");
    assert.equal(p.pm("row").time_due, 90);
  });

  it("a route checkpoint is scored by the day it was done, within the work order's life", () => {
    const p = new Plant();
    for (const id of ["pump-1", "pump-2", "pump-3", "pump-4"]) p.asset(id);
    p.add("row", {
      kind: "route",
      time: monthly(0, 10),
      meter: null,
      asset_ids: ["pump-1", "pump-2", "pump-3", "pump-4"],
    });
    p.tick(20);
    assert.equal(p.pm("row").open?.created_day, 20);
    throwsCode(
      () =>
        p.step("row", {
          type: "complete",
          day: 34,
          checkpoints: [
            { asset_id: "pump-1", status: "done", day: 1.5 },
            { asset_id: "pump-2", status: "done" },
            { asset_id: "pump-3", status: "done" },
            { asset_id: "pump-4", status: "done" },
          ],
        }),
      "not_whole_days",
    );
    p.step("row", {
      type: "complete",
      day: 34,
      checkpoints: [
        { asset_id: "pump-1", status: "done", day: 22 },
        { asset_id: "pump-2", status: "done", day: 30 },
        { asset_id: "pump-3", status: "done", day: 5 },
        { asset_id: "pump-4", status: "done" },
      ],
    });
    const c = p.last("row");
    assert.equal(c.outcome, "late");
    assert.deepEqual(
      c.checkpoints.map((cp) => [cp.asset_id, cp.outcome]),
      [
        ["pump-1", "early"],
        ["pump-2", "on_time"],
        // Before the work order was made: counted from the day it was made.
        ["pump-3", "early"],
        ["pump-4", "late"],
      ],
    );
    const pump1 = pmCompliance([c], "pump-1");
    const pump4 = pmCompliance([c], "pump-4");
    assert.deepEqual([pump1.early, pump1.late], [1, 0]);
    assert.deepEqual([pump4.early, pump4.late], [0, 1]);
  });

  it("a route's stops change: the open work order's checkpoints follow, all paused cancels, one back resumes, all Retired ends", () => {
    const p = new Plant();
    for (const id of ["fan-1", "fan-2", "fan-3"]) p.asset(id);
    p.add("roof", {
      kind: "route",
      time: monthly(0),
      meter: null,
      asset_ids: ["fan-1", "fan-2"],
    });
    p.tick(26);
    const wo = p.pm("roof").open;
    assert.deepEqual(wo?.checkpoints, ["fan-1", "fan-2"]);

    const added = p.step("roof", {
      type: "route_assets",
      day: 27,
      asset_ids: ["fan-3", "fan-1", "fan-2"],
      assets: p.assets,
    });
    assert.deepEqual(added.effects, [
      {
        type: "update_work_order",
        work_order: { ...wo, checkpoints: ["fan-3", "fan-1", "fan-2"] },
      },
    ]);
    throwsCode(
      () =>
        p.step("roof", {
          type: "route_assets",
          day: 27,
          asset_ids: [],
          assets: p.assets,
        }),
      "route_without_assets",
    );
    throwsCode(
      () =>
        p.step("roof", {
          type: "route_assets",
          day: 27,
          asset_ids: ["fan-9"],
          assets: p.assets,
        }),
      "unknown_asset",
    );

    // Down to one paused asset: the work order is cancelled, its cycle paused.
    p.setAsset("fan-3", "in_storage", 28);
    const paused = p.step("roof", {
      type: "route_assets",
      day: 28,
      asset_ids: ["fan-3"],
      assets: p.assets,
    });
    assert.equal(p.pm("roof").open, null);
    assert.deepEqual(paused.effects.at(-1), {
      type: "cancel_work_order",
      cycle: wo?.cycle,
      cause: "route_paused",
      reason: null,
    });
    assert.deepEqual(
      paused.records.map((r) => [r.outcome, r.cause, r.checkpoints]),
      [["paused", "route_paused", [{ asset_id: "fan-3", outcome: "paused" }]]],
    );

    // A stop in service again: the route resumes and makes its next order on time.
    p.step("roof", {
      type: "route_assets",
      day: 40,
      asset_ids: ["fan-3", "fan-1"],
      assets: p.assets,
    });
    assert.equal(p.pm("roof").time_due, 60);

    p.setAsset("fan-3", "in_service", 50);
    p.tick(55);
    const last = p.pm("roof").open;
    assert.deepEqual(last?.checkpoints, ["fan-3", "fan-1"]);
    p.setAsset("fan-2", "retired", 56);
    const ended = p.step("roof", {
      type: "route_assets",
      day: 57,
      asset_ids: ["fan-2"],
      assets: p.assets,
    });
    assert.equal(p.pm("roof").ended, true);
    assert.deepEqual(ended.effects, [
      {
        type: "cancel_work_order",
        cycle: last?.cycle,
        cause: "asset_retired",
        reason: null,
      },
    ]);
    throwsCode(
      () =>
        p.step("roof", {
          type: "route_assets",
          day: 58,
          asset_ids: ["fan-1"],
          assets: p.assets,
        }),
      "pm_ended",
    );
    const asset = p.add("one", {
      kind: "asset",
      time: monthly(0),
      meter: null,
      asset_ids: ["fan-1"],
    });
    throwsCode(
      () =>
        stepPm(asset.state, {
          type: "route_assets",
          day: 58,
          asset_ids: ["fan-1"],
          assets: p.assets,
        }),
      "asset_pm_one_asset",
    );
  });

  it("a route edited while its work order is open goes on with its new stops when its last old one is Retired", () => {
    const p = new Plant();
    for (const id of ["fan-1", "fan-2"]) p.asset(id);
    p.add("roof", {
      kind: "route",
      time: monthly(0),
      meter: null,
      asset_ids: ["fan-1"],
    });
    p.tick(26);
    const wo = p.pm("roof").open;
    const retired = p.step("roof", {
      type: "asset_state",
      day: 27,
      asset_id: "fan-1",
      state: "retired",
      new_stops_waiting: true,
    });
    assert.deepEqual(retired.effects, [
      {
        type: "cancel_work_order",
        cycle: wo?.cycle,
        cause: "asset_retired",
        reason: null,
      },
    ]);
    assert.equal(p.pm("roof").ended, false);
    p.step("roof", {
      type: "route_assets",
      day: 27,
      asset_ids: ["fan-2"],
      assets: p.assets,
    });
    p.tick(55);
    assert.deepEqual(p.pm("roof").open?.checkpoints, ["fan-2"]);
    assert.equal(p.pm("roof").open?.cycle, (wo?.cycle ?? 0) + 1);

    // Nothing waiting: the route ends, as PM rule 1 says.
    p.step("roof", {
      type: "asset_state",
      day: 56,
      asset_id: "fan-2",
      state: "retired",
    });
    assert.equal(p.pm("roof").ended, true);
  });

  it("PM rule 3: whichever comes first, tie to time; a fixed meter-only PM never falls behind", () => {
    const p = new Plant();
    p.asset("compressor-1", 0);
    p.add("service", {
      kind: "asset",
      time: {
        interval_days: 90,
        lead_days: 9,
        start_day: 0,
        tolerance_share: 0.1,
      },
      meter: meter(500, 0),
      asset_ids: ["compressor-1"],
    });

    p.read("compressor-1", 60, 450);
    assert.ok(p.pm("service").open);
    p.step("service", { type: "complete", day: 60 });
    const c1 = p.last("service");
    assert.equal(c1.governing, "meter"); // 450 of 500 is 90%, day 60 of 90 is 67%
    assert.equal(c1.outcome, "on_time");
    assert.equal(p.pm("service").meter_due, 1000);
    assert.equal(p.pm("service").time_due, 150);

    p.tick(141);
    assert.ok(p.pm("service").open);
    p.read("compressor-1", 150, 1000);
    p.step("service", { type: "complete", day: 150 });
    assert.equal(p.last("service").governing, "time"); // 100% and 100%
    assert.equal(p.pm("service").time_due, 240);
    assert.equal(p.pm("service").meter_due, 1500);

    // A 500-cycle PM completed at 1,100 is next due at 1,500.
    p.asset("press-2", 0);
    p.add("cycles", {
      kind: "asset",
      time: null,
      meter: meter(500, 0),
      asset_ids: ["press-2"],
    });
    p.read("press-2", 180, 450);
    p.read("press-2", 210, 1100);
    p.step("cycles", { type: "complete", day: 210 });
    assert.equal(p.pm("cycles").meter_due, 1500);
  });

  it("PM rule 4: a time lead must be shorter than the interval; a meter lead is a share, with no forecast", () => {
    assert.equal(
      pmPlanError({
        kind: "asset",
        mode: "fixed",
        time: monthly(0, 30),
        meter: null,
        asset_ids: ["fan-1"],
      }),
      "time_lead_not_shorter",
    );
    const p = new Plant();
    p.asset("fan-1", 0);
    throwsCode(
      () =>
        p.add("bad", {
          kind: "asset",
          time: monthly(0, 30),
          meter: null,
          asset_ids: ["fan-1"],
        }),
      "time_lead_not_shorter",
    );
    p.add("units", {
      kind: "asset",
      time: null,
      meter: meter(500, 0),
      asset_ids: ["fan-1"],
    });
    p.read("fan-1", 5, 449);
    assert.equal(p.pm("units").open, null);
    p.read("fan-1", 6, 450);
    assert.equal(p.pm("units").open?.due_reading, 500);
  });

  it("PM rules 5 and 6: one open work order, Complete doesn't hold up the next, fixed catch-up, same-week grouping", () => {
    const p = new Plant();
    p.asset("boiler-1");
    p.add("monthly", {
      kind: "asset",
      time: monthly(0),
      meter: null,
      asset_ids: ["boiler-1"],
    });

    p.tick(95);
    const creates = p.effects
      .get("monthly")
      ?.filter((e) => e.type === "create_work_order");
    assert.equal(creates?.length, 1);
    assert.deepEqual(
      p.records
        .get("monthly")
        ?.filter((r) => r.outcome === "overdue")
        .map((r) => r.due_day),
      [60, 90],
    );

    p.step("monthly", { type: "complete", day: 116 });
    assert.equal(p.last("monthly").outcome, "late");
    // The next work order is for the next due point still ahead, made at once.
    assert.equal(p.pm("monthly").open?.due_day, 120);

    p.add("weekly", {
      kind: "asset",
      time: {
        interval_days: 10,
        lead_days: 3,
        start_day: 112,
        tolerance_share: 0.1,
      },
      meter: null,
      asset_ids: ["boiler-1"],
    });
    p.tick(119);
    const open = [p.pm("monthly").open, p.pm("weekly").open].filter(
      (o) => o !== null,
    );
    assert.deepEqual(
      samePmWeek(open, 119).map((g) => g.map((o) => o.due_day)),
      [[120, 122]],
    );
  });

  it("PM rules 8 and 9: a brief pause keeps floating and meter due points; Retired cancels the open work order as paused", () => {
    const p = new Plant();
    p.asset("turbine-1", 0);
    p.add("annual", {
      kind: "asset",
      mode: "floating",
      time: {
        interval_days: 365,
        lead_days: 14,
        start_day: 0,
        tolerance_share: 0.1,
      },
      meter: null,
      asset_ids: ["turbine-1"],
    });
    p.add("hours", {
      kind: "asset",
      mode: "floating",
      time: null,
      meter: meter(500, 0),
      asset_ids: ["turbine-1"],
    });
    p.read("turbine-1", 40, 400);
    p.setAsset("turbine-1", "out_of_service", 300);
    p.setAsset("turbine-1", "in_service", 302);
    assert.equal(p.pm("annual").time_due, 365);
    assert.equal(p.pm("hours").meter_due, 500);

    p.asset("lathe-1");
    p.add("lathe", {
      kind: "asset",
      time: monthly(302),
      meter: null,
      asset_ids: ["lathe-1"],
    });
    p.tick(328);
    const cycle = p.pm("lathe").open?.cycle;
    p.setAsset("lathe-1", "retired", 329);
    assert.deepEqual(p.effects.get("lathe")?.at(-1), {
      type: "cancel_work_order",
      cycle,
      cause: "asset_retired",
      reason: null,
    });
    assert.equal(p.last("lathe").outcome, "paused");
    assert.equal(p.pm("lathe").ended, true);
    assert.equal(pmCompliance(p.records.get("lathe") ?? []).due, 0);
  });

  it("PM rule 10 (scheduling side): a reading confirmed late updates the open work order in place", () => {
    const p = new Plant();
    p.asset("motor-1", 0);
    p.add("motor", {
      kind: "asset",
      mode: "floating",
      time: null,
      meter: meter(500, 0),
      asset_ids: ["motor-1"],
    });
    p.read("motor-1", 20, 460);
    // Completed while a reading of 1,200 was flagged (#517 ignores it): starts at 460.
    p.step("motor", { type: "complete", day: 22 });
    assert.equal(p.pm("motor").meter_due, 960);
    p.read("motor-1", 42, 920);
    const wo2 = p.pm("motor").open;
    assert.equal(wo2?.due_reading, 960);
    const step = p.step("motor", {
      type: "completion_reading_confirmed",
      reading: 1200,
    });
    assert.equal(p.pm("motor").open?.cycle, wo2?.cycle);
    assert.equal(p.pm("motor").open?.due_reading, 1700);
    assert.deepEqual(
      step.effects.map((e) => e.type),
      ["update_work_order"],
      "never cancelled and recreated",
    );
    assert.deepEqual(step.records, [], "the finished cycle is not re-scored");
  });

  it("PM rule 10 (scheduling side): a meter rollover or replacement shifts every due point by the difference", () => {
    const p = new Plant();
    p.asset("generator-1", 9500);
    p.add("h500", {
      kind: "asset",
      time: null,
      meter: meter(500, 9500),
      asset_ids: ["generator-1"],
    });
    p.add("h1000", {
      kind: "asset",
      mode: "floating",
      time: null,
      meter: meter(1000, 9500),
      asset_ids: ["generator-1"],
    });
    p.read("generator-1", 10, 9800);
    // Replaced at an old final reading of 9,900, new meter starting at 50.
    p.read("generator-1", 20, 9900);
    for (const id of ["h500", "h1000"])
      p.step(id, { type: "meter_shift", delta: 50 - 9900 });
    assert.equal(p.pm("h500").reading, 50);
    assert.equal(p.pm("h500").meter_due, 150); // 100 left, as before
    assert.equal(p.pm("h1000").meter_due, 650); // 600 left
    p.read("generator-1", 25, 100);
    assert.ok(p.pm("h500").open);
    assert.equal(p.pm("h1000").open, null);
  });
});

describe("skips, cancels and pauses (#516)", () => {
  it("a person cancelling the work order skips its cycle with the same reason (WO rule 1)", () => {
    const p = new Plant();
    p.asset("pump-1");
    p.add("monthly", {
      kind: "asset",
      time: monthly(0),
      meter: null,
      asset_ids: ["pump-1"],
    });
    p.tick(26);
    const step = p.step("monthly", {
      type: "skip",
      day: 27,
      reason: "Line down for changeover",
    });
    assert.deepEqual(step.effects, [
      {
        type: "cancel_work_order",
        cycle: 1,
        cause: "person",
        reason: "Line down for changeover",
      },
    ]);
    assert.equal(step.records[0]?.outcome, "skipped");
    assert.equal(step.records[0]?.work_order, true);
    assert.equal(p.pm("monthly").time_due, 60);
    throwsCode(
      () => p.step("monthly", { type: "skip", day: 28, reason: "  " }),
      "reason_required",
    );
  });

  it("the planner skipping a paused asset's work order records paused, not missed (PM rule 9)", () => {
    const p = new Plant();
    p.asset("pump-1");
    p.add("monthly", {
      kind: "asset",
      time: monthly(0),
      meter: null,
      asset_ids: ["pump-1"],
    });
    p.tick(26);
    p.setAsset("pump-1", "out_of_service", 27);
    assert.equal(p.pm("monthly").open?.asset_paused, true);
    p.step("monthly", {
      type: "skip",
      day: 28,
      reason: "Pump away for rebuild",
      because: "asset_not_in_service",
    });
    assert.equal(p.last("monthly").outcome, "paused");
    assert.equal(p.last("monthly").cause, "asset_paused");
    assert.equal(pmCompliance(p.records.get("monthly") ?? []).due, 0);
  });

  it("a floating skip counts from the later of the due point and the skip (PM rule 8)", () => {
    const p = new Plant();
    p.asset("pump-1");
    p.add("floating", {
      kind: "asset",
      mode: "floating",
      time: monthly(0),
      meter: null,
      asset_ids: ["pump-1"],
    });
    p.step("floating", {
      type: "skip",
      day: 10,
      reason: "Done on a breakdown",
    });
    assert.equal(p.pm("floating").time_due, 60); // from the due point, 30
    p.tick(55);
    p.step("floating", { type: "skip", day: 70, reason: "Shutdown" });
    assert.equal(p.pm("floating").time_due, 100); // from the skip, 70
  });

  it("a combined skip moves the governing trigger on and restarts the other from the skip", () => {
    const p = new Plant();
    p.asset("compressor-1", 0);
    p.add("service", {
      kind: "asset",
      time: {
        interval_days: 90,
        lead_days: 9,
        start_day: 0,
        tolerance_share: 0.1,
      },
      meter: meter(500, 0),
      asset_ids: ["compressor-1"],
    });
    p.read("compressor-1", 30, 460); // meter 92%, time 33%
    p.step("service", { type: "skip", day: 30, reason: "Contractor visit" });
    assert.equal(p.last("service").governing, "meter");
    assert.equal(p.pm("service").meter_due, 1000);
    assert.equal(p.pm("service").time_due, 120);
  });

  it("paused wins over overdue: a due point passing during a pause is never also overdue (PM rule 9)", () => {
    const p = new Plant();
    p.asset("boiler-1");
    p.add("monthly", {
      kind: "asset",
      time: monthly(0),
      meter: null,
      asset_ids: ["boiler-1"],
    });
    p.tick(40);
    p.setAsset("boiler-1", "in_storage", 41);
    p.tick(70);
    assert.deepEqual(
      p.records.get("monthly")?.map((r) => [r.due_day, r.outcome]),
      [[60, "paused"]],
    );
    // The older work order's own cycle is scored by what happens to it.
    p.setAsset("boiler-1", "in_service", 75);
    p.step("monthly", { type: "complete", day: 76 });
    assert.deepEqual(
      p.records.get("monthly")?.map((r) => r.outcome),
      ["paused", "late"],
    );
    assert.equal(p.pm("monthly").time_due, 90);
  });

  it("a floating PM records nothing overdue while its work order is open (PM rule 5)", () => {
    const p = new Plant();
    p.asset("boiler-1");
    p.add("floating", {
      kind: "asset",
      mode: "floating",
      time: monthly(0),
      meter: null,
      asset_ids: ["boiler-1"],
    });
    p.tick(200);
    assert.deepEqual(p.records.get("floating"), []);
    p.step("floating", { type: "complete", day: 200 });
    assert.equal(p.last("floating").outcome, "late");
    assert.equal(p.pm("floating").time_due, 230);
  });

  it("a floating time PM with a cycle due during the pause counts a full interval from the return", () => {
    const p = new Plant();
    p.asset("chiller-1");
    p.add("floating", {
      kind: "asset",
      mode: "floating",
      time: monthly(0),
      meter: null,
      asset_ids: ["chiller-1"],
    });
    p.setAsset("chiller-1", "out_of_service", 10);
    p.tick(50);
    assert.equal(p.last("floating").outcome, "paused");
    p.setAsset("chiller-1", "in_service", 52);
    assert.equal(p.pm("floating").time_due, 82);
  });

  it("a fixed PM resumes at its next future grid point and flags a stale last completion", () => {
    const p = new Plant();
    p.asset("chiller-1");
    p.add("fixed", {
      kind: "asset",
      time: monthly(0),
      meter: null,
      asset_ids: ["chiller-1"],
    });
    p.tick(26);
    p.step("fixed", { type: "complete", day: 29 });
    p.setAsset("chiller-1", "out_of_service", 31);
    p.tick(100);
    p.setAsset("chiller-1", "in_service", 101);
    assert.equal(p.pm("fixed").time_due, 120);
    assert.equal(p.pm("fixed").needs_attention, true);
    assert.deepEqual(
      p.records.get("fixed")?.map((r) => r.outcome),
      ["on_time", "paused", "paused"],
    );
  });
});

describe("raise now (#520, PM rule 9)", () => {
  const resumed = () => {
    const p = new Plant();
    p.asset("pump-1");
    p.add("monthly", {
      kind: "asset",
      time: monthly(0),
      meter: null,
      asset_ids: ["pump-1"],
    });
    p.tick(25);
    p.step("monthly", { type: "complete", day: 30 });
    return p;
  };

  it("raises the next cycle before its lead time once the last completion is more than one interval old", () => {
    const p = resumed();
    throwsCode(
      () => p.step("monthly", { type: "raise_now", day: 31 }),
      "not_overdue_for_completion",
    );
    p.setAsset("pump-1", "out_of_service", 31);
    throwsCode(
      () => p.step("monthly", { type: "raise_now", day: 40 }),
      "pm_paused",
    );
    p.setAsset("pump-1", "in_service", 65);
    assert.equal(p.pm("monthly").time_due, 90);
    assert.equal(p.pm("monthly").open, null, "its lead point is day 85");
    assert.equal(pmNeedsAttention(p.pm("monthly"), 60), false);
    assert.equal(pmNeedsAttention(p.pm("monthly"), 61), true);
    const step = p.step("monthly", { type: "raise_now", day: 66 });
    assert.equal(step.effects[0]?.type, "create_work_order");
    assert.equal(p.pm("monthly").open?.due_day, 90);
    throwsCode(
      () => p.step("monthly", { type: "raise_now", day: 66 }),
      "work_order_open",
    );
    p.step("monthly", { type: "complete", day: 67 });
    assert.equal(pmNeedsAttention(p.pm("monthly"), 67), false);
  });

  it("refuses a switched-off PM", () => {
    const p = resumed();
    p.step("monthly", { type: "switch_off", day: 31, reason: "Seasonal line" });
    throwsCode(
      () => p.step("monthly", { type: "raise_now", day: 70 }),
      "pm_switched_off",
    );
    assert.equal(pmNeedsAttention(p.pm("monthly"), 70), true);
  });
});

describe("Switched off (#516; GLOSSARY, Ife's decision on #520)", () => {
  it("makes no work orders; its cycles are left out of compliance; switching on picks up ahead", () => {
    const p = new Plant();
    p.asset("pump-1");
    p.add("monthly", {
      kind: "asset",
      time: monthly(0),
      meter: null,
      asset_ids: ["pump-1"],
    });
    throwsCode(
      () => p.step("monthly", { type: "switch_off", day: 1, reason: "" }),
      "reason_required",
    );
    p.step("monthly", { type: "switch_off", day: 1, reason: "Seasonal line" });
    p.tick(95);
    assert.deepEqual(
      p.effects.get("monthly")?.filter((e) => e.type === "create_work_order"),
      [],
    );
    assert.deepEqual(
      p.records.get("monthly")?.map((r) => [r.due_day, r.outcome, r.cause]),
      [
        [30, "switched_off", "switched_off"],
        [60, "switched_off", "switched_off"],
        [90, "switched_off", "switched_off"],
      ],
    );
    const c = pmCompliance(p.records.get("monthly") ?? []);
    assert.equal(c.switched_off, 3);
    assert.equal(c.due, 0);
    assert.equal(c.rate, null);
    p.step("monthly", { type: "switch_on", day: 100 });
    assert.equal(p.pm("monthly").time_due, 120);
    throwsCode(
      () => p.step("monthly", { type: "switch_on", day: 101 }),
      "not_switched_off",
    );
  });

  it("a cycle due while the asset is also paused is paused: paused wins over switched off", () => {
    const p = new Plant();
    p.asset("pump-1");
    p.add("monthly", {
      kind: "asset",
      time: monthly(0),
      meter: null,
      asset_ids: ["pump-1"],
    });
    p.step("monthly", { type: "switch_off", day: 1, reason: "Seasonal line" });
    p.setAsset("pump-1", "out_of_service", 2);
    p.tick(31);
    assert.deepEqual(
      [p.last("monthly").outcome, p.last("monthly").cause],
      ["paused", "asset_paused"],
    );
  });

  it("leaves an open work order open; its passed due points are switched off, not overdue", () => {
    const p = new Plant();
    p.asset("pump-1");
    p.add("monthly", {
      kind: "asset",
      time: monthly(0),
      meter: null,
      asset_ids: ["pump-1"],
    });
    p.tick(26);
    p.step("monthly", { type: "switch_off", day: 27, reason: "Under review" });
    p.tick(65);
    assert.equal(p.pm("monthly").open?.cycle, 1);
    assert.equal(p.last("monthly").outcome, "switched_off");
  });
});

describe("never behind and one cycle per due point (#516, verifier on #567)", () => {
  it("finds a finite first due reading across an overflowing distance", () => {
    const p = new Plant();
    const limit = Number.MAX_VALUE;
    p.asset("pump-1", limit);
    p.add("hours", {
      kind: "asset",
      time: null,
      meter: meter(limit, -limit),
      asset_ids: ["pump-1"],
    });
    assert.equal(p.pm("hours").meter_start, 0);
    assert.equal(p.pm("hours").meter_due, limit);
  });

  it("refuses a meter interval too small to make a representable next step", () => {
    const p = new Plant();
    p.asset("pump-1", 1e30);
    assert.throws(
      () =>
        p.add("hours", {
          kind: "asset",
          time: null,
          meter: meter(1, 1e30),
          asset_ids: ["pump-1"],
        }),
      { code: "trigger_out_of_range" },
    );
  });

  it("a skip-ahead on a paused floating PM holds when the asset returns (PM rules 8 and 9, model trace)", () => {
    const p = new Plant();
    p.asset("pump-1");
    p.add("floating", {
      kind: "asset",
      mode: "floating",
      time: monthly(0),
      meter: null,
      asset_ids: ["pump-1"],
    });
    p.setAsset("pump-1", "out_of_service", 2);
    p.step("floating", {
      type: "skip",
      day: 3,
      reason: "Pump away for rebuild",
      because: "asset_not_in_service",
    });
    assert.equal(p.last("floating").due_day, 30);
    assert.equal(p.pm("floating").time_due, 60);
    p.setAsset("pump-1", "in_service", 10);
    assert.equal(
      p.pm("floating").time_due,
      60,
      "the return doesn't undo the skip",
    );

    const q = new Plant();
    q.asset("pump-1");
    q.add("floating", {
      kind: "asset",
      mode: "floating",
      time: monthly(0),
      meter: null,
      asset_ids: ["pump-1"],
    });
    q.setAsset("pump-1", "out_of_service", 2);
    q.step("floating", {
      type: "skip",
      day: 3,
      reason: "Pump away for rebuild",
      because: "asset_not_in_service",
    });
    q.setAsset("pump-1", "in_service", 45);
    assert.equal(
      q.pm("floating").time_due,
      75,
      "a full interval from a late return",
    );
  });

  it("a start point already passed is due at its next point, with no backlog (PM rules 3 and 5)", () => {
    const p = new Plant();
    p.day = 365;
    p.asset("pump-1");
    p.asset("pump-2", 9700);
    p.asset("pump-3");
    p.assets["pump-3"] = "out_of_service";
    p.add("fixed", {
      kind: "asset",
      time: monthly(0),
      meter: null,
      asset_ids: ["pump-1"],
    });
    p.add("floating", {
      kind: "asset",
      mode: "floating",
      time: monthly(0),
      meter: null,
      asset_ids: ["pump-1"],
    });
    p.add("hours", {
      kind: "asset",
      time: null,
      meter: meter(500, 0),
      asset_ids: ["pump-2"],
    });
    p.add("paused", {
      kind: "asset",
      time: monthly(0),
      meter: null,
      asset_ids: ["pump-3"],
    });
    for (const id of ["fixed", "floating", "hours", "paused"]) {
      assert.deepEqual(p.records.get(id), [], `${id}: no backlog`);
      assert.deepEqual(p.effects.get(id), [], `${id}: no work order yet`);
    }
    assert.equal(p.pm("fixed").time_due, 390);
    assert.equal(p.pm("floating").time_due, 390);
    assert.equal(p.pm("hours").meter_due, 10000);
    assert.equal(p.pm("paused").time_due, 390);
    p.add("ancient", {
      kind: "asset",
      time: { ...monthly(0), start_day: -1_000_000_020 },
      meter: null,
      asset_ids: ["pump-1"],
    });
    assert.equal(
      p.pm("ancient").time_due,
      390,
      "found by arithmetic, not a loop",
    );

    // A due point that is today stays today.
    p.day = 360;
    p.add("today", {
      kind: "asset",
      time: monthly(0),
      meter: null,
      asset_ids: ["pump-1"],
    });
    assert.equal(p.pm("today").time_due, 360);
    assert.equal(p.pm("today").open?.cycle, 1);
  });

  it("a combined PM paused past its time due point keeps the meter's due reading; the meter passing it too is a second paused cycle", () => {
    const p = new Plant();
    p.asset("compressor-1", 0);
    p.add("service", {
      kind: "asset",
      time: {
        interval_days: 90,
        lead_days: 9,
        start_day: 0,
        tolerance_share: 0.1,
      },
      meter: meter(500, 0),
      asset_ids: ["compressor-1"],
    });
    p.setAsset("compressor-1", "out_of_service", 1);
    p.read("compressor-1", 60, 450);
    p.tick(91);
    const ended = () =>
      p.records.get("service")?.map((r) => [r.cycle, r.governing, r.outcome]);
    assert.deepEqual(ended(), [[1, "time", "paused"]]);
    assert.equal(p.pm("service").time_due, 180);
    assert.equal(p.pm("service").meter_due, 500);
    p.read("compressor-1", 100, 600);
    assert.deepEqual(ended(), [
      [1, "time", "paused"],
      [2, "meter", "paused"],
    ]);
    assert.equal(p.pm("service").meter_due, 1000);
  });

  it("a combined PM switched off past its meter due point restarts the time trigger", () => {
    const p = new Plant();
    p.asset("compressor-1", 0);
    p.add("service", {
      kind: "asset",
      time: {
        interval_days: 90,
        lead_days: 9,
        start_day: 0,
        tolerance_share: 0.1,
      },
      meter: meter(500, 0),
      asset_ids: ["compressor-1"],
    });
    p.step("service", { type: "switch_off", day: 1, reason: "Seasonal line" });
    p.read("compressor-1", 30, 520);
    p.tick(91);
    assert.deepEqual(
      p.records.get("service")?.map((r) => [r.governing, r.outcome, r.reason]),
      [["meter", "switched_off", "Seasonal line"]],
    );
    assert.equal(p.pm("service").meter_due, 1000);
    assert.equal(p.pm("service").time_due, 120);
  });

  it("a floating combined PM switched off records each trigger that falls due once and restarts both on switch on", () => {
    const p = new Plant();
    p.asset("compressor-1", 0);
    p.add("service", {
      kind: "asset",
      mode: "floating",
      time: {
        interval_days: 90,
        lead_days: 9,
        start_day: 0,
        tolerance_share: 0.1,
      },
      meter: meter(500, 0),
      asset_ids: ["compressor-1"],
    });
    p.step("service", { type: "switch_off", day: 1, reason: "Seasonal line" });
    p.tick(91);
    p.read("compressor-1", 100, 600);
    p.tick(119);
    assert.deepEqual(
      p.records.get("service")?.map((r) => [r.cycle, r.governing]),
      [
        [1, "time"],
        [2, "meter"],
      ],
    );
    p.step("service", { type: "switch_on", day: 120 });
    assert.equal(p.pm("service").time_due, 210);
    assert.equal(p.pm("service").meter_due, 1100);
  });

  it("a route switched off keeps a paused checkpoint paused (PM rule 9)", () => {
    const p = new Plant();
    p.asset("pump-1");
    p.asset("pump-2");
    p.add("row", {
      kind: "route",
      time: monthly(0),
      meter: null,
      asset_ids: ["pump-1", "pump-2"],
    });
    p.step("row", { type: "switch_off", day: 1, reason: "Seasonal line" });
    p.setAsset("pump-2", "out_of_service", 2);
    p.tick(31);
    assert.deepEqual(
      p.last("row").checkpoints.map((c) => [c.asset_id, c.outcome]),
      [
        ["pump-1", "switched_off"],
        ["pump-2", "paused"],
      ],
    );
  });

  it("an order completed at a reading the meter has since passed never brings back a recorded due reading (PM rules 3, 5)", () => {
    const p = new Plant();
    p.asset("compressor-1", 0);
    const plan = { kind: "asset" as const, asset_ids: ["compressor-1"] };
    const yearly = {
      interval_days: 365,
      lead_days: 7,
      start_day: 0,
      tolerance_share: 0.1,
    };
    p.add("fixed", { ...plan, time: null, meter: meter(500, 0) });
    p.add("floating", {
      ...plan,
      time: null,
      meter: meter(500, 0),
      mode: "floating",
    });
    p.add("both", { ...plan, time: yearly, meter: meter(500, 0) });
    p.read("compressor-1", 30, 460);
    p.read("compressor-1", 60, 990);
    p.read("compressor-1", 62, 1005);
    for (const id of ["fixed", "floating", "both"])
      p.step(id, { type: "complete", day: 62, reading: 990 });

    assert.equal(p.pm("fixed").meter_due, 1500);
    assert.equal(p.pm("fixed").open, null);
    assert.deepEqual(
      p.records.get("fixed")?.map((r) => [r.due_reading, r.outcome]),
      [
        [1000, "overdue"],
        [500, "late"],
      ],
    );
    assert.equal(p.pm("floating").meter_due, 1490);
    assert.equal(p.pm("both").meter_due, 1000);
  });

  it("a confirmed reading leaves a fixed combined PM's meter grid alone when the meter governed", () => {
    const p = new Plant();
    p.asset("compressor-1", 0);
    p.add("service", {
      kind: "asset",
      time: {
        interval_days: 90,
        lead_days: 9,
        start_day: 0,
        tolerance_share: 0.1,
      },
      meter: meter(500, 0),
      asset_ids: ["compressor-1"],
    });
    p.read("compressor-1", 60, 450);
    p.step("service", { type: "complete", day: 60 });
    assert.equal(p.pm("service").meter_due, 1000);
    p.step("service", { type: "completion_reading_confirmed", reading: 600 });
    assert.equal(p.pm("service").meter_due, 1000);
  });

  it("refuses part days and readings that aren't numbers, and completing an ended PM", () => {
    const p = new Plant();
    p.asset("pump-1", 0);
    p.add("hours", {
      kind: "asset",
      time: null,
      meter: meter(500, 0),
      asset_ids: ["pump-1"],
    });
    throwsCode(
      () => p.step("hours", { type: "advance", day: 1.5 }),
      "not_whole_days",
    );
    throwsCode(
      () => p.step("hours", { type: "advance", day: Number.NaN }),
      "not_whole_days",
    );
    throwsCode(
      () => p.step("hours", { type: "advance", day: 2, reading: Number.NaN }),
      "not_a_number",
    );
    throwsCode(
      () => p.step("hours", { type: "meter_shift", delta: Number.NaN }),
      "not_a_number",
    );
    assert.equal(
      pmPlanError({
        kind: "asset",
        mode: "fixed",
        time: null,
        meter: meter(Number.NaN, 0),
        asset_ids: ["pump-1"],
      }),
      "interval_not_positive",
    );
    assert.equal(
      pmPlanError({
        kind: "asset",
        mode: "fixed",
        time: null,
        meter: meter(500, Number.NaN),
        asset_ids: ["pump-1"],
      }),
      "not_a_number",
    );
    p.read("pump-1", 10, 460);
    p.setAsset("pump-1", "retired", 11);
    throwsCode(
      () => p.step("hours", { type: "complete", day: 12 }),
      "pm_ended",
    );
  });
});

describe("the engine's shape (#516)", () => {
  it("never changes the state it is given", () => {
    const p = new Plant();
    p.asset("pump-1");
    p.add("monthly", {
      kind: "asset",
      time: monthly(0),
      meter: null,
      asset_ids: ["pump-1"],
    });
    const before = structuredClone(p.pm("monthly"));
    stepPm(p.pm("monthly"), { type: "advance", day: 200 });
    assert.deepEqual(p.pm("monthly"), before);
  });

  it("refuses a day behind, a meter on a route, and a PM with no trigger", () => {
    const p = new Plant();
    p.asset("pump-1");
    p.add("monthly", {
      kind: "asset",
      time: monthly(0),
      meter: null,
      asset_ids: ["pump-1"],
    });
    p.tick(10);
    throwsCode(
      () => p.step("monthly", { type: "advance", day: 9 }),
      "day_behind",
    );
    assert.equal(
      pmPlanError({
        kind: "route",
        mode: "fixed",
        time: monthly(0),
        meter: meter(500, 0),
        asset_ids: ["pump-1"],
      }),
      "route_meter_trigger",
    );
    assert.equal(
      pmPlanError({
        kind: "asset",
        mode: "fixed",
        time: null,
        meter: null,
        asset_ids: ["pump-1"],
      }),
      "no_trigger",
    );
  });

  it("gives a PM's assets one state: in service while any is, Retired once all are", () => {
    assert.equal(
      pmAssetsState(["retired", "out_of_service", "in_service"]),
      "in_service",
    );
    assert.equal(
      pmAssetsState(["out_of_service", "retired", "in_storage"]),
      "in_storage",
    );
    assert.equal(pmAssetsState(["retired", "retired"]), "retired");
    assert.equal(pmAssetsState([]), "retired");
  });

  it("takes an asset as Retired once it holds it so, or once it is gone", () => {
    assert.deepEqual(
      pmAssetsNow(
        ["pump-1", "pump-2", "fan-1"],
        { "pump-1": "in_service", "pump-2": "out_of_service" },
        { "pump-1": "retired", "pump-2": "in_service" },
      ),
      { "pump-1": "retired", "pump-2": "out_of_service", "fan-1": "retired" },
    );
  });

  it("says what each stop is on the open work order, and the next day to look", () => {
    const p = new Plant();
    for (const id of ["pump-1", "pump-2", "fan-1"]) p.asset(id);
    p.add("round", {
      kind: "route",
      time: monthly(0),
      meter: null,
      asset_ids: ["pump-1", "pump-2", "fan-1"],
    });
    const stops = () =>
      ["pump-1", "pump-2", "fan-1"].map((id) => pmStopState(p.pm("round"), id));
    assert.deepEqual(stops(), ["dropped", "dropped", "dropped"]);
    assert.equal(pmNextCheck(p.pm("round")), 25);
    p.tick(25);
    assert.deepEqual(stops(), ["active", "active", "active"]);
    assert.equal(
      pmNextCheck(p.pm("round")),
      pmNextDue(p.pm("round")).time?.due,
    );
    p.setAsset("pump-2", "out_of_service", 26);
    p.setAsset("fan-1", "retired", 26);
    assert.deepEqual(stops(), ["active", "left_out", "dropped"]);
    p.setAsset("pump-2", "in_service", 27);
    assert.deepEqual(stops(), ["active", "active", "dropped"]);
    p.setAsset("pump-1", "retired", 28);
    p.setAsset("pump-2", "retired", 28);
    assert.equal(p.pm("round").ended, true);
    assert.equal(pmNextCheck(p.pm("round")), null);
  });

  it("holds any Complete until each active stop is done or skipped with a reason", () => {
    const stops = [
      { asset_id: "pump-1", state: "active" },
      { asset_id: "pump-2", state: "left_out" },
      { asset_id: "fan-1", state: "dropped" },
    ] as const;
    throwsCode(() => pmDecidedStops(stops, []), "checkpoint_undecided");
    throwsCode(
      () =>
        pmDecidedStops(stops, [
          { asset_id: "pump-1", status: "skipped", reason: " " },
        ]),
      "reason_required",
    );
    assert.equal(
      pmDecidedStops(stops, [{ asset_id: "pump-1", status: "done" }]).size,
      1,
    );
    assert.equal(pmDecidedStops([], []).size, 0);
  });

  it("looks on the due day while every asset is paused", () => {
    const p = new Plant();
    p.asset("pump-1");
    p.add("monthly", {
      kind: "asset",
      time: monthly(0),
      meter: null,
      asset_ids: ["pump-1"],
    });
    p.setAsset("pump-1", "in_storage", 2);
    assert.equal(pmNextCheck(p.pm("monthly")), 30);
  });

  it("counts site days the same in every time zone", () => {
    assert.equal(pmDay("1970-01-01"), 0);
    assert.equal(pmIsoDay(pmDay("2027-03-14")), "2027-03-14");
    assert.equal(pmDay("2028-03-01") - pmDay("2028-02-28"), 2);
  });
});

describe("meter triggers on asset PMs (#519)", () => {
  it("records both shares and both intervals on the cycle, so a screen can say which governed and by how much", () => {
    const p = new Plant();
    p.asset("compressor-1", 0);
    p.add("service", {
      kind: "asset",
      time: {
        interval_days: 90,
        lead_days: 9,
        start_day: 0,
        tolerance_share: 0.1,
      },
      meter: meter(500, 0),
      asset_ids: ["compressor-1"],
    });
    p.read("compressor-1", 60, 470);
    p.step("service", { type: "complete", day: 60 });
    const c = p.last("service");
    assert.equal(c.governing, "meter");
    assert.equal(c.meter_share, 0.94);
    assert.equal(c.time_share, 60 / 90);
    assert.equal(c.time_interval_days, 90);
    assert.equal(c.meter_interval, 500);
  });

  it("exports the lead points and the governing trigger the server and screens show", () => {
    const p = new Plant();
    p.asset("pump-9", 14_280);
    p.add("hours", {
      kind: "asset",
      time: null,
      meter: meter(500, 13_400),
      asset_ids: ["pump-9"],
    });
    const s = p.pm("hours");
    assert.equal(s.meter_due, 14_400);
    assert.equal(pmMeterLeadPoint(s), 14_350);
    assert.equal(pmTimeLeadDay(s), null);
    assert.equal(pmGoverning(s, 0), "meter");
    assert.deepEqual(pmShares(s, 0), { time: null, meter: 380 / 500 });
    assert.deepEqual(pmNextDue(s), {
      time: null,
      meter: { start: 13_900, due: 14_400, lead: 14_350 },
    });
  });

  it("gives a combined fixed PM with its order open the next time-grid date and no meter point; a floating one gives none", () => {
    const p = new Plant();
    p.asset("press-2", 13_000);
    for (const mode of ["fixed", "floating"] as const)
      p.add(mode, {
        kind: "asset",
        mode,
        time: {
          interval_days: 90,
          lead_days: 9,
          start_day: 0,
          tolerance_share: 0.1,
        },
        meter: meter(500, 13_000),
        asset_ids: ["press-2"],
      });
    p.read("press-2", 20, 13_460);
    assert.ok(p.pm("fixed").open);
    assert.deepEqual(pmNextDue(p.pm("fixed")), {
      time: { start: 90, due: 180, lead: 171 },
      meter: null,
    });
    assert.deepEqual(pmNextDue(p.pm("floating")), { time: null, meter: null });
  });

  it("a fixed meter-only PM whose completion reading is confirmed late steps on from that reading, moving its open work order and catch-up grid", () => {
    const p = new Plant();
    p.asset("press-1", 14_020);
    p.add("hours", {
      kind: "asset",
      time: null,
      meter: meter(500, 14_020),
      asset_ids: ["press-1"],
    });
    p.read("press-1", 10, 14_480);
    // Completed while 15,120 was flagged: the confirmed reading then was 14,480.
    p.step("hours", { type: "complete", day: 12 });
    assert.equal(p.pm("hours").meter_due, 15_020);
    p.read("press-1", 20, 14_990);
    const open = p.pm("hours").open;
    assert.equal(open?.due_reading, 15_020);
    const step = p.step("hours", {
      type: "completion_reading_confirmed",
      reading: 15_120,
      current: 15_150,
      day: 21,
    });
    assert.equal(p.pm("hours").open?.cycle, open?.cycle);
    assert.equal(p.pm("hours").open?.due_reading, 15_520);
    assert.equal(p.pm("hours").open?.next_grid, 16_020);
    assert.deepEqual(
      step.effects.map((e) => e.type),
      ["update_work_order"],
    );
    assert.deepEqual(step.records, []);
    assert.equal(p.pm("hours").reading, 15_150);
    assert.equal(p.pm("hours").day, 21);
  });

  it("a corrected start point is in place before the work order is made, and a void can lower the reading", () => {
    const p = new Plant();
    p.asset("motor-2", 0);
    p.add("motor", {
      kind: "asset",
      mode: "floating",
      time: null,
      meter: meter(500, 0),
      asset_ids: ["motor-2"],
    });
    p.read("motor-2", 20, 460);
    p.step("motor", { type: "complete", day: 22 });
    assert.equal(p.pm("motor").meter_due, 960);
    // 900 is confirmed today, and the completion reading is now 700: one
    // work order, for 1,200, made against the corrected start.
    const up = p.step("motor", {
      type: "completion_reading_confirmed",
      reading: 700,
      current: 1_150,
      day: 30,
    });
    assert.deepEqual(
      up.effects.map((e) => [
        e.type,
        "work_order" in e ? e.work_order.due_reading : null,
      ]),
      [["create_work_order", 1_200]],
    );
    // Voiding the 1,150 and the reading the cycle completed at: the reading
    // drops back, the work order already raised stays.
    const down = p.step("motor", {
      type: "completion_reading_confirmed",
      reading: 460,
      current: 600,
      day: 31,
    });
    assert.equal(p.pm("motor").reading, 600);
    assert.equal(p.pm("motor").open?.cycle, 2);
    assert.equal(p.pm("motor").open?.due_reading, 960);
    assert.deepEqual(
      down.effects.map((e) => e.type),
      ["update_work_order"],
    );
    assert.equal(p.pm("motor").last_completed_reading, 460);
  });

  it("corrects nothing once a later cycle has set the start point, and changes nothing when sent twice", () => {
    const p = new Plant();
    p.asset("fan-1", 0);
    p.add("fan", {
      kind: "asset",
      mode: "floating",
      time: null,
      meter: meter(500, 0),
      asset_ids: ["fan-1"],
    });
    p.read("fan-1", 5, 460);
    p.step("fan", { type: "complete", day: 6 });
    p.step("fan", { type: "skip", day: 7, reason: "Done on a breakdown" });
    const before = structuredClone(p.pm("fan"));
    const step = p.step("fan", {
      type: "completion_reading_confirmed",
      reading: 480,
      current: 460,
      day: 7,
    });
    assert.deepEqual(step.effects, []);
    assert.equal(p.pm("fan").meter_due, before.meter_due);
    const again = p.step("fan", {
      type: "completion_reading_confirmed",
      reading: 480,
      current: 460,
      day: 7,
    });
    assert.deepEqual(again.effects, []);
    assert.deepEqual(again.state, step.state);
  });

  /** A fixed PM completed at 1,010 after its order stayed open past the 1,000 due point, also recorded overdue. */
  const meterOnlyPastDue = () => {
    const p = new Plant();
    p.asset("gearbox-1", 0);
    p.add("hours", {
      kind: "asset",
      time: null,
      meter: meter(500, 0),
      asset_ids: ["gearbox-1"],
    });
    p.read("gearbox-1", 20, 460);
    p.read("gearbox-1", 40, 1_010);
    p.step("hours", { type: "complete", day: 42 });
    assert.deepEqual(
      p.records.get("hours")?.map((r) => [r.cycle, r.outcome, r.due_reading]),
      [
        [2, "overdue", 1_000],
        [1, "late", 500],
      ],
    );
    assert.equal(p.pm("hours").meter_due, 1_500);
    return p;
  };
  const confirmed1510: PmEvent = {
    type: "completion_reading_confirmed",
    reading: 1_510,
    current: 1_510,
    day: 45,
  };

  it("a fixed meter-only PM open past its next due point still steps on from a completion reading confirmed late", () => {
    const p = meterOnlyPastDue();
    const scored = structuredClone(p.records.get("hours"));
    const step = p.step("hours", confirmed1510);
    assert.equal(p.pm("hours").meter_due, 2_000);
    assert.equal(p.pm("hours").open, null);
    assert.deepEqual(step.effects, []);
    assert.deepEqual(p.records.get("hours"), scored);
  });

  it("a fixed combined PM open past its next due date still restarts the meter from a completion reading confirmed late", () => {
    const p = new Plant();
    p.asset("compressor-2", 0);
    p.add("service", {
      kind: "asset",
      time: {
        interval_days: 90,
        lead_days: 9,
        start_day: 0,
        tolerance_share: 0.1,
      },
      meter: meter(500, 0),
      asset_ids: ["compressor-2"],
    });
    p.read("compressor-2", 100, 200);
    p.step("service", { type: "complete", day: 185 });
    const scored = structuredClone(p.records.get("service"));
    assert.deepEqual(
      scored?.map((r) => [r.cycle, r.outcome, r.due_day]),
      [
        [2, "overdue", 180],
        [1, "late", 90],
      ],
    );
    assert.equal(p.pm("service").meter_due, 700);
    const step = p.step("service", {
      type: "completion_reading_confirmed",
      reading: 240,
      current: 240,
      day: 190,
    });
    assert.equal(p.pm("service").meter_due, 740);
    assert.equal(p.pm("service").time_due, 270);
    assert.deepEqual(step.effects, []);
    assert.deepEqual(p.records.get("service"), scored);
  });

  it("corrects nothing after a skip that follows a completion made past a due point", () => {
    const p = meterOnlyPastDue();
    p.step("hours", { type: "skip", day: 43, reason: "Done on a breakdown" });
    assert.equal(p.pm("hours").meter_due, 2_000);
    p.step("hours", { ...confirmed1510, reading: 2_010, current: 1_010 });
    assert.equal(p.pm("hours").meter_due, 2_000);
  });

  it("a state saved without the completion's next cycle still loads: corrected with no due point passed, else its due points stay", () => {
    const saved = (state: PmState): PmState => {
      const old = JSON.parse(JSON.stringify(state)) as PmState;
      delete old.completed?.next_cycle;
      return old;
    };
    const p = new Plant();
    p.asset("gearbox-2", 0);
    p.add("hours", {
      kind: "asset",
      time: null,
      meter: meter(500, 0),
      asset_ids: ["gearbox-2"],
    });
    p.read("gearbox-2", 20, 460);
    p.step("hours", { type: "complete", day: 22 });
    const plain = stepPm(saved(p.pm("hours")), {
      type: "completion_reading_confirmed",
      reading: 1_060,
      current: 1_060,
      day: 30,
    });
    assert.equal(plain.state.meter_due, 1_500);

    // Which cycle the completion moved to can't be told, so 1,500 stays: its
    // order opens, and the next completion is exact again.
    const past = stepPm(saved(meterOnlyPastDue().pm("hours")), confirmed1510);
    assert.equal(past.state.open?.due_reading, 1_500);
    assert.deepEqual(past.records, []);
    const next = stepPm(past.state, { type: "complete", day: 46 });
    assert.equal(next.state.meter_due, 2_000);
    assert.equal(next.state.completed?.next_cycle, next.state.cycle);
  });

  it("refuses a correction with a reading or day that isn't usable", () => {
    const p = new Plant();
    p.asset("pump-4", 0);
    p.add("hours", {
      kind: "asset",
      time: null,
      meter: meter(500, 0),
      asset_ids: ["pump-4"],
    });
    p.tick(5);
    throwsCode(
      () =>
        p.step("hours", {
          type: "completion_reading_confirmed",
          reading: 10,
          current: Number.NaN,
        }),
      "not_a_number",
    );
    throwsCode(
      () =>
        p.step("hours", {
          type: "completion_reading_confirmed",
          reading: 10,
          day: 4,
        }),
      "day_behind",
    );
  });
});

describe("weekly PMs get at least a day each side (#1042, PM rule 7)", () => {
  const outcomeOn = (
    interval_days: number,
    tolerance_share: number,
    day: number,
    window_days?: number,
  ) => {
    const step = stepPm(
      startPm(
        {
          kind: "asset",
          mode: "fixed",
          time: { interval_days, lead_days: 5, start_day: 0, tolerance_share },
          meter: null,
          asset_ids: ["pump-1"],
        },
        { day: 0, assets: { "pump-1": "in_service" } },
      ).state,
      {
        type: "complete",
        day,
        ...(window_days !== undefined && { window_days }),
      },
    );
    const done = step.records.find((r) => r.work_order);
    assert.ok(done, "the completion is recorded");
    return done.outcome;
  };

  const around = (interval: number, share: number, window_days?: number) =>
    [-2, -1, 0, 1, 2].map((d) =>
      outcomeOn(interval, share, interval + d, window_days),
    );

  const weekly = ["early", "on_time", "on_time", "on_time", "late"];
  const dueDayOnly = ["early", "early", "on_time", "late", "late"];

  it("a 7-day PM at 10% is on time from the day before to the day after its due day, early two days before and late two days after", () => {
    assert.deepEqual(around(7, 0.1), weekly);
  });

  it("a 10-day and a 30-day PM keep their share of the interval", () => {
    assert.equal(pmTimeWindow({ interval_days: 10, tolerance_share: 0.1 }), 1);
    assert.deepEqual(around(10, 0.1), weekly);
    assert.equal(
      pmTimeWindow({ interval_days: 30, tolerance_share: 0.1 }),
      0.1 * 30,
    );
    assert.deepEqual(
      [-4, -3, 3, 4].map((d) => outcomeOn(30, 0.1, 30 + d)),
      ["early", "on_time", "on_time", "late"],
    );
  });

  it("a PM under 7 days keeps its share, so a 6-day PM at 10% is on time on its due day only", () => {
    assert.equal(
      pmTimeWindow({ interval_days: 6, tolerance_share: 0.1 }),
      0.1 * 6,
    );
    assert.deepEqual(around(6, 0.1), dueDayOnly);
  });

  it("a 7-day PM at 0% is on time on its due day only", () => {
    assert.equal(pmTimeWindow({ interval_days: 7, tolerance_share: 0 }), 0);
    assert.deepEqual(around(7, 0), dueDayOnly);
  });

  it("a small per-PM share on a 7-day PM gets the day; a share already over a day keeps its share", () => {
    assert.equal(pmTimeWindow({ interval_days: 7, tolerance_share: 0.05 }), 1);
    assert.deepEqual(around(7, 0.05), weekly);
    assert.equal(
      pmTimeWindow({ interval_days: 7, tolerance_share: 0.2 }),
      0.2 * 7,
    );
    assert.deepEqual(around(7, 0.2), weekly);
  });

  it("the window the work order recorded scores it, not the plan's", () => {
    assert.deepEqual(around(7, 0.1, 0.1 * 7), dueDayOnly);
    assert.equal(outcomeOn(30, 0.1, 33, 1), "late");
  });

  it("each stop on a weekly route is scored on the window its work order recorded (#522)", () => {
    const stops = (window_days?: number) => {
      const p = new Plant();
      for (const id of ["pump-1", "pump-2", "pump-3"]) p.asset(id);
      p.add("row", {
        kind: "route",
        time: {
          interval_days: 7,
          lead_days: 3,
          start_day: 0,
          tolerance_share: 0.1,
        },
        meter: null,
        asset_ids: ["pump-1", "pump-2", "pump-3"],
      });
      p.tick(4);
      p.step("row", {
        type: "complete",
        day: 9,
        checkpoints: [
          { asset_id: "pump-1", status: "done", day: 6 },
          { asset_id: "pump-2", status: "done", day: 8 },
          { asset_id: "pump-3", status: "done", day: 9 },
        ],
        ...(window_days !== undefined && { window_days }),
      });
      return p.last("row").checkpoints.map((cp) => cp.outcome);
    };
    assert.deepEqual(stops(1), ["on_time", "on_time", "late"]);
    assert.deepEqual(stops(), ["on_time", "on_time", "late"]);
    // Made before #1042: its work order recorded 0.7 days, the due day only.
    assert.deepEqual(stops(0.1 * 7), ["early", "late", "late"]);
  });

  it("a meter PM's window does not change", () => {
    const outcomeAt = (reading: number) => {
      const step = stepPm(
        startPm(
          {
            kind: "asset",
            mode: "fixed",
            time: null,
            meter: { ...meter(5, 0), lead_share: 0.4 },
            asset_ids: ["pump-1"],
          },
          { day: 0, reading: 0, assets: { "pump-1": "in_service" } },
        ).state,
        { type: "complete", day: 1, reading },
      );
      return step.records.find((r) => r.work_order)?.outcome;
    };
    assert.deepEqual([4, 4.5, 5.5, 6].map(outcomeAt), [
      "early",
      "on_time",
      "on_time",
      "late",
    ]);
  });

  it("a combined 7-day PM gets the day when time governs and keeps the meter's own window when the meter governs", () => {
    const combined = (event: Extract<PmEvent, { type: "complete" }>) => {
      const step = stepPm(
        startPm(
          {
            kind: "asset",
            mode: "fixed",
            time: {
              interval_days: 7,
              lead_days: 5,
              start_day: 0,
              tolerance_share: 0.1,
            },
            meter: { ...meter(5, 0), lead_share: 0.4 },
            asset_ids: ["pump-1"],
          },
          { day: 0, reading: 0, assets: { "pump-1": "in_service" } },
        ).state,
        event,
      );
      const done = step.records.find((r) => r.work_order);
      return done && [done.governing, done.outcome];
    };
    assert.deepEqual(combined({ type: "complete", day: 6, reading: 1 }), [
      "time",
      "on_time",
    ]);
    assert.deepEqual(combined({ type: "complete", day: 8, reading: 1 }), [
      "time",
      "on_time",
    ]);
    assert.deepEqual(combined({ type: "complete", day: 9, reading: 1 }), [
      "time",
      "late",
    ]);
    assert.deepEqual(combined({ type: "complete", day: 1, reading: 6 }), [
      "meter",
      "late",
    ]);
    assert.deepEqual(
      combined({ type: "complete", day: 1, reading: 6, window_days: 3 }),
      ["meter", "late"],
    );
  });
});
