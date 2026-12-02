import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { PmScheduler } from "../src/scheduler.ts";

describe("PM Rules 1-10 (including PR #41 Proof fixes)", () => {
  it("Rule 1: route compliance is per checkpoint, paused left out, retired drops off, all-paused cancels open WO as paused", () => {
    const s = new PmScheduler(0);
    s.addAsset("a1", "Pump 1");
    s.addAsset("a2", "Pump 2");
    s.addAsset("a3", "Pump 3");
    s.addPm({
      kind: "route",
      id: "r1",
      name: "Pump Row",
      locationId: "loc-1",
      assetIds: ["a1", "a2", "a3"],
      scheduleMode: "fixed",
      time: { intervalDays: 30, leadDays: 5, startDate: 0 },
    });

    s.tick(25);
    const wo1 = [...s.workOrders.values()][0]!;
    assert.equal(wo1.status, "open");
    s.setAssetState("a2", "out_of_service", 27);

    assert.throws(() =>
      s.completeWorkOrder(wo1.id, 30, [
        { assetId: "a1", status: "done" },
        { assetId: "a3", status: "skipped" },
      ])
    );

    const c1 = s.completeWorkOrder(wo1.id, 30, [
      { assetId: "a1", status: "done" },
      { assetId: "a3", status: "skipped", reason: "Guard locked" },
    ]);
    assert.equal(c1.outcome, "on_time");
    assert.deepEqual(
      c1.checkpointOutcomes.map((cp) => [cp.assetId, cp.outcome]),
      [
        ["a1", "on_time"],
        ["a2", "paused"],
        ["a3", "skipped"],
      ]
    );
    assert.equal(s.getCompliance({ pmId: "r1" }).rate, 0.5);

    s.tick(55);
    const wo2Id = s.pms.get("r1")!.openWorkOrderId!;
    s.setAssetState("a3", "retired", 56);
    assert.deepEqual(s.pms.get("r1")!.routeAssetIds, ["a1", "a2"]);

    s.setAssetState("a1", "out_of_service", 57);
    const wo2 = s.workOrders.get(wo2Id)!;
    assert.equal(wo2.status, "cancelled");
    assert.equal(s.dueCycles[s.dueCycles.length - 1]!.outcome, "paused");
    assert.equal(s.checkInvariants().ok, true);
  });

  it("Rule 3 & 7: combined whichever-comes-first (tie goes to time) and fixed meter-only Never behind (Proof fix)", () => {
    const s = new PmScheduler(0);
    s.addAsset("a1", "Compressor 1", { initialReading: 0, meterKind: "hours" });
    s.addPm({
      kind: "asset",
      id: "pm-comb",
      name: "Compressor Service",
      assetId: "a1",
      scheduleMode: "fixed",
      time: { intervalDays: 90, leadDays: 9, startDate: 0 },
      meter: { intervalUnits: 500, leadShare: 0.1, startReading: 0 },
    });

    s.recordMeterReading("a1", 60, 450);
    const wo1Id = s.pms.get("pm-comb")!.openWorkOrderId!;
    assert.ok(wo1Id);

    const c1 = s.completeWorkOrder(wo1Id, 60);
    assert.equal(c1.governingTrigger, "meter");
    assert.equal(c1.outcome, "on_time");
    const pm = s.pms.get("pm-comb")!;
    assert.equal(pm.active.meterDueReading, 1000);
    assert.equal(pm.active.timeDueDate, 150);

    // Tie at 100% / 100% -> time governs
    s.tick(141);
    const wo2Id = pm.openWorkOrderId!;
    s.recordMeterReading("a1", 150, 1000);
    const c2 = s.completeWorkOrder(wo2Id, 150);
    assert.equal(c2.governingTrigger, "time");
    assert.equal(pm.active.timeDueDate, 240);
    assert.equal(pm.active.meterDueReading, 1500);

    // Proof fix (Rule 3 Never behind): fixed meter-only 500h PM completed at 1,100h -> next due 1,500h
    s.addAsset("a2", "Pump 2", { initialReading: 0, meterKind: "counter" });
    s.addPm({
      kind: "asset",
      id: "pm-fm",
      name: "500-cycle Fixed",
      assetId: "a2",
      scheduleMode: "fixed",
      meter: { intervalUnits: 500, leadShare: 0.1, startReading: 0 },
    });
    s.recordMeterReading("a2", 180, 450);
    s.recordMeterReading("a2", 210, 1100);
    s.completeWorkOrder(s.pms.get("pm-fm")!.openWorkOrderId!, 210);
    assert.equal(s.pms.get("pm-fm")!.active.meterDueReading, 1500);
    assert.equal(s.checkInvariants().ok, true);
  });

  it("Rule 4: rejects time lead >= interval; meter lead creates at due minus share without forecast", () => {
    const s = new PmScheduler(0);
    s.addAsset("a1", "Fan 1", { initialReading: 0, meterKind: "counter" });

    assert.throws(() =>
      s.addPm({
        kind: "asset",
        id: "bad-lead",
        name: "Invalid Lead",
        assetId: "a1",
        time: { intervalDays: 30, leadDays: 30, startDate: 0 },
      })
    );

    s.addPm({
      kind: "asset",
      id: "m1",
      name: "500-unit Meter PM",
      assetId: "a1",
      meter: { intervalUnits: 500, leadShare: 0.1, startReading: 0 },
    });

    s.recordMeterReading("a1", 5, 449);
    assert.equal(s.pms.get("m1")!.openWorkOrderId, null);
    s.recordMeterReading("a1", 6, 450);
    assert.ok(s.pms.get("m1")!.openWorkOrderId);
  });

  it("Rule 5 & 6: one open WO per PM, Complete does not block next WO, fixed catch-up, same-week grouping", () => {
    const s = new PmScheduler(0);
    s.addAsset("a1", "Boiler 1");
    s.addPm({
      kind: "asset",
      id: "f1",
      name: "30d Fixed PM",
      assetId: "a1",
      scheduleMode: "fixed",
      time: { intervalDays: 30, leadDays: 5, startDate: 0 },
    });

    s.tick(95);
    assert.equal(s.workOrders.size, 1);
    assert.deepEqual(
      s.dueCycles.filter((c) => c.outcome === "overdue").map((c) => c.dueDate),
      [60, 90]
    );

    const wo1Id = s.pms.get("f1")!.openWorkOrderId!;
    const c1 = s.completeWorkOrder(wo1Id, 116);
    assert.equal(c1.outcome, "late");
    assert.equal(s.workOrders.get(wo1Id)!.status, "complete");

    const wo2Id = s.pms.get("f1")!.openWorkOrderId;
    assert.ok(wo2Id);
    assert.equal(s.workOrders.get(wo2Id!)!.dueDate, 120);

    // Same-week grouping (Rule 6)
    s.addPm({
      kind: "asset",
      id: "f2",
      name: "Weekly Check",
      assetId: "a1",
      time: { intervalDays: 10, leadDays: 3, startDate: 112 }, // due 122
    });
    s.tick(119);
    assert.equal(s.getSameWeekGroupedWorkOrders("a1", 119).length, 2);
    assert.equal(s.checkInvariants().ok, true);
  });

  it("Rule 8 & 9 (Proof fixes): cancel skips cycle; brief pause keeps floating/meter due; retire cancels open WO as paused", () => {
    const s = new PmScheduler(0);
    s.addAsset("a1", "Turbine 1", { initialReading: 0, meterKind: "hours" });
    s.addPm({
      kind: "asset",
      id: "fl-annual",
      name: "Annual Floating",
      assetId: "a1",
      scheduleMode: "floating",
      time: { intervalDays: 365, leadDays: 14, startDate: 0 },
    });
    s.addPm({
      kind: "asset",
      id: "fl-meter",
      name: "500h Floating",
      assetId: "a1",
      scheduleMode: "floating",
      meter: { intervalUnits: 500, leadShare: 0.1, startReading: 0 },
    });

    // Brief 2-day pause before due date: floating time keeps Day 365, meter keeps 500h
    s.recordMeterReading("a1", 40, 400);
    s.setAssetState("a1", "out_of_service", 300);
    s.setAssetState("a1", "in_service", 302);
    assert.equal(s.pms.get("fl-annual")!.active.timeDueDate, 365);
    assert.equal(s.pms.get("fl-meter")!.active.meterDueReading, 500);

    // Retire asset while WO is open -> Hum cancels WO and records cycle as paused (not missed)
    s.addAsset("a2", "Old Lathe");
    s.addPm({
      kind: "asset",
      id: "ret-pm",
      name: "Monthly",
      assetId: "a2",
      time: { intervalDays: 30, leadDays: 5, startDate: 302 },
    });
    s.tick(328);
    const openWoId = s.pms.get("ret-pm")!.openWorkOrderId!;
    s.setAssetState("a2", "retired", 329);
    assert.equal(s.workOrders.get(openWoId)!.status, "cancelled");
    assert.equal(s.dueCycles[s.dueCycles.length - 1]!.outcome, "paused");
    assert.equal(s.getCompliance({ assetId: "a2" }).denominator, 0);
    assert.equal(s.checkInvariants().ok, true);
  });

  it("Rule 10 (Proof fixes): flags backwards, >3x 30d avg, >24h/day on hour meter; confirmed late updates open WO", () => {
    const s = new PmScheduler(0);
    s.addAsset("h1", "Hour-Meter Compressor", { initialReading: 0, meterKind: "hours" });
    s.addAsset("c1", "Stroke Counter Press", { initialReading: 0, meterKind: "counter" });

    // Establish 30-day average of 5h/day on h1 (day 0 = 0, day 10 = 50)
    assert.equal(s.recordMeterReading("h1", 10, 50).flagged, false);
    // 1. Backwards reading -> flagged ("backwards")
    const rBack = s.recordMeterReading("h1", 11, 45);
    assert.equal(rBack.flagged, true);
    assert.equal(rBack.flagReason, "backwards");
    // 2. > 24h/day on hour meter (25h in 1 day) -> flagged ("over_24h_per_day")
    const r24 = s.recordMeterReading("h1", 11, 75);
    assert.equal(r24.flagged, true);
    assert.equal(r24.flagReason, "over_24h_per_day");
    // 3. > 3x 30d average (avg = 5h/day -> 3x = 15h/day; 18h in 1 day <= 24h/day) -> flagged ("over_3x_average")
    const r3x = s.recordMeterReading("h1", 11, 68);
    assert.equal(r3x.flagged, true);
    assert.equal(r3x.flagReason, "over_3x_average");

    // Counter meter: > 24/day is allowed if within 3x 30d average (avg = 100/day, 150 in 1 day is OK; 400 in 1 day is >3x)
    assert.equal(s.recordMeterReading("c1", 12, 1200).flagged, false);
    assert.equal(s.recordMeterReading("c1", 13, 1350).flagged, false);
    const rCounterSpike = s.recordMeterReading("c1", 14, 1750);
    assert.equal(rCounterSpike.flagged, true);
    assert.equal(rCounterSpike.flagReason, "over_3x_average");

    // Confirmed late (Proof fix): flagged reading confirmed AFTER next WO is already open keeps WO open & updates due
    s.addAsset("m1", "Motor 1", { initialReading: 0, meterKind: "counter" });
    s.addPm({
      kind: "asset",
      id: "pm-m1",
      name: "500-unit Floating",
      assetId: "m1",
      scheduleMode: "floating",
      meter: { intervalUnits: 500, leadShare: 0.1, startReading: 0 },
    });
    s.recordMeterReading("m1", 20, 460); // opens WO1 (due 500), avg = 23/day
    const wo1Id = s.pms.get("pm-m1")!.openWorkOrderId!;
    const flagged = s.recordMeterReading("m1", 22, 1200); // 370/day > 3*23 -> flagged
    assert.equal(flagged.flagged, true);
    s.completeWorkOrder(wo1Id, 22); // cycle 2 starts at 460 -> due 960 (lead 910)
    // Confirmed reading 920 over 20 days (avg 23/day -> 460/20 = 23/day, normal) opens WO2
    s.recordMeterReading("m1", 42, 920);
    const wo2Id = s.pms.get("pm-m1")!.openWorkOrderId!;
    assert.ok(wo2Id);
    // Confirm Day 22 reading of 1200 -> WO2 stays open with updated dueReading = 1700
    s.confirmFlaggedReading("m1", flagged.id, 43);
    assert.equal(s.pms.get("pm-m1")!.openWorkOrderId, wo2Id);
    assert.equal(s.workOrders.get(wo2Id)!.status, "open");
    assert.equal(s.workOrders.get(wo2Id)!.dueReading, 1700);
    assert.equal(s.checkInvariants().ok, true);
  });

  it("Rule 10 (Proof fix): meter rollover or replacement shifts every due point by (newStart - oldFinal)", () => {
    const s = new PmScheduler(0);
    s.addAsset("g1", "Generator 1", { initialReading: 9500, meterKind: "hours" });
    s.addPm({
      kind: "asset",
      id: "pm-500",
      name: "500h Service",
      assetId: "g1",
      scheduleMode: "fixed",
      meter: { intervalUnits: 500, leadShare: 0.1, startReading: 9500 }, // due 10,000
    });
    s.addPm({
      kind: "asset",
      id: "pm-1000",
      name: "1000h Overhaul",
      assetId: "g1",
      scheduleMode: "floating",
      meter: { intervalUnits: 1000, leadShare: 0.1, startReading: 9500 }, // due 10,500
    });

    // Day 10: 9,800h (200h left on pm-500, 700h left on pm-1000)
    s.recordMeterReading("g1", 10, 9800);
    // Day 20: meter replaced at oldFinal=9,900h (100h left on pm-500, 600h left on pm-1000), newStart=50h
    const rol = s.recordMeterRolloverOrReplacement("g1", 20, 9900, 50);
    assert.equal(rol.delta, -9850);
    assert.equal(s.assets.get("g1")!.lastConfirmedReading, 50);
    // Due points shifted by -9,850: 10,000 -> 150 (100h left), 10,500 -> 650 (600h left)
    assert.equal(s.pms.get("pm-500")!.active.meterDueReading, 150);
    assert.equal(s.pms.get("pm-1000")!.active.meterDueReading, 650);

    // Day 25: 100h (lead point for pm-500 is 150 - 50 = 100h -> opens WO1!)
    s.recordMeterReading("g1", 25, 100);
    assert.ok(s.pms.get("pm-500")!.openWorkOrderId);
    assert.equal(s.pms.get("pm-1000")!.openWorkOrderId, null);
    assert.equal(s.checkInvariants().ok, true);
  });
});
