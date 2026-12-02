import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { PmScheduler } from "../src/scheduler.ts";
import { RECOMMENDED_SPEC_POLICY } from "../src/types.ts";

/**
 * Minimal reproducible examples for the 5 spec ambiguities/gaps found in
 * specs/hum-v1.md (PM rules 1-10, 2026-12-02). Each test runs both readings
 * side-by-side to prove they diverge and cannot be resolved silently.
 */
describe("Spec Problems (SP-1 through SP-5): minimal reproductions", () => {
  it("SP-1 (Rule 3 Never behind vs Rule 5): fixed meter-only PM completed past next due point", () => {
    // Reading A: advance on fixed grid (1000 overdue, next due 1500)
    const sGrid = new PmScheduler(
      { ...RECOMMENDED_SPEC_POLICY, sp1FixedMeterNeverBehind: "advance_grid", oddJumpThreshold: 5000 },
      0
    );
    sGrid.addAsset("a1", "Pump 1", 0);
    sGrid.addPm({
      kind: "asset",
      id: "pm1",
      name: "500h Fixed",
      assetId: "a1",
      scheduleMode: "fixed",
      meter: { intervalUnits: 500, leadShare: 0.1, startReading: 0 },
    });
    sGrid.recordMeterReading("a1", 10, 450); // opens WO1 (due 500)
    sGrid.recordMeterReading("a1", 20, 1100); // crosses 1000 while WO1 open -> 1000 overdue
    sGrid.completeWorkOrder(sGrid.pms.get("pm1")!.openWorkOrderId!, 20);

    // Reading B: restart from completion reading (next due 1600)
    const sRestart = new PmScheduler(
      {
        ...RECOMMENDED_SPEC_POLICY,
        sp1FixedMeterNeverBehind: "restart_from_completion",
        oddJumpThreshold: 5000,
      },
      0
    );
    sRestart.addAsset("a1", "Pump 1", 0);
    sRestart.addPm({
      kind: "asset",
      id: "pm1",
      name: "500h Fixed",
      assetId: "a1",
      scheduleMode: "fixed",
      meter: { intervalUnits: 500, leadShare: 0.1, startReading: 0 },
    });
    sRestart.recordMeterReading("a1", 10, 450);
    sRestart.recordMeterReading("a1", 20, 1100);
    sRestart.completeWorkOrder(sRestart.pms.get("pm1")!.openWorkOrderId!, 20);

    assert.equal(sGrid.pms.get("pm1")!.active.meterDueReading, 1500);
    assert.equal(sRestart.pms.get("pm1")!.active.meterDueReading, 1600);
    assert.notEqual(
      sGrid.pms.get("pm1")!.active.meterDueReading,
      sRestart.pms.get("pm1")!.active.meterDueReading
    );
  });

  it("SP-2 (Rule 9 Resume): floating time PM paused 2 days BEFORE its annual due date", () => {
    // Reading A (literal Rule 9): resets to returnDate + 365 = day 667!
    const sLiteral = new PmScheduler(
      { ...RECOMMENDED_SPEC_POLICY, sp2FloatingTimeResumeBeforeDue: "reset_from_return" },
      0
    );
    sLiteral.addAsset("a1", "Turbine 1");
    sLiteral.addPm({
      kind: "asset",
      id: "pm1",
      name: "Annual Floating",
      assetId: "a1",
      scheduleMode: "floating",
      time: { intervalDays: 365, leadDays: 14, startDate: 0 },
    });
    sLiteral.setAssetState("a1", "out_of_service", 300);
    sLiteral.setAssetState("a1", "in_service", 302);

    // Reading B (keep due if no cycle fell due while paused): stays day 365
    const sKeep = new PmScheduler(
      { ...RECOMMENDED_SPEC_POLICY, sp2FloatingTimeResumeBeforeDue: "keep_due_if_no_cycle_paused" },
      0
    );
    sKeep.addAsset("a1", "Turbine 1");
    sKeep.addPm({
      kind: "asset",
      id: "pm1",
      name: "Annual Floating",
      assetId: "a1",
      scheduleMode: "floating",
      time: { intervalDays: 365, leadDays: 14, startDate: 0 },
    });
    sKeep.setAssetState("a1", "out_of_service", 300);
    sKeep.setAssetState("a1", "in_service", 302);

    assert.equal(sLiteral.pms.get("pm1")!.active.timeDueDate, 667);
    assert.equal(sKeep.pms.get("pm1")!.active.timeDueDate, 365);
  });

  it("SP-3 (Rule 9 Resume): 'Meter counts carry on from the current reading' has two readings", () => {
    // Reading A: keep existing due point 500h (100h left)
    const sKeep = new PmScheduler(
      { ...RECOMMENDED_SPEC_POLICY, sp3MeterResume: "keep_due_point" },
      0
    );
    sKeep.addAsset("a1", "Compressor 1", 0);
    sKeep.addPm({
      kind: "asset",
      id: "pm1",
      name: "500h Floating",
      assetId: "a1",
      scheduleMode: "floating",
      meter: { intervalUnits: 500, leadShare: 0.1, startReading: 0 },
    });
    sKeep.recordMeterReading("a1", 20, 400);
    sKeep.setAssetState("a1", "out_of_service", 21);
    sKeep.setAssetState("a1", "in_service", 40);

    // Reading B: restart full interval from current reading 400h -> due 900h
    const sRestart = new PmScheduler(
      { ...RECOMMENDED_SPEC_POLICY, sp3MeterResume: "restart_from_current_reading" },
      0
    );
    sRestart.addAsset("a1", "Compressor 1", 0);
    sRestart.addPm({
      kind: "asset",
      id: "pm1",
      name: "500h Floating",
      assetId: "a1",
      scheduleMode: "floating",
      meter: { intervalUnits: 500, leadShare: 0.1, startReading: 0 },
    });
    sRestart.recordMeterReading("a1", 20, 400);
    sRestart.setAssetState("a1", "out_of_service", 21);
    sRestart.setAssetState("a1", "in_service", 40);

    assert.equal(sKeep.pms.get("pm1")!.active.meterDueReading, 500);
    assert.equal(sRestart.pms.get("pm1")!.active.meterDueReading, 900);
  });

  it("SP-4 (Rule 9 + WO Rule 1): retiring an asset with an already-open PM work order", () => {
    // Reading A: Hum auto-cancels open WO and records cycle as paused (excluded from compliance)
    const sAuto = new PmScheduler(
      { ...RECOMMENDED_SPEC_POLICY, sp4RetireWithOpenWorkOrder: "auto_cancel_as_paused" },
      0
    );
    sAuto.addAsset("a1", "Old Lathe");
    sAuto.addPm({
      kind: "asset",
      id: "pm1",
      name: "Monthly",
      assetId: "a1",
      time: { intervalDays: 30, leadDays: 5, startDate: 0 },
    });
    sAuto.tick(25);
    sAuto.setAssetState("a1", "retired", 26);

    // Reading B: WO stays open; planner cancels it -> WO rule 1 marks cycle as skipped (missed)
    const sLeave = new PmScheduler(
      { ...RECOMMENDED_SPEC_POLICY, sp4RetireWithOpenWorkOrder: "leave_open_cancel_as_skipped" },
      0
    );
    sLeave.addAsset("a1", "Old Lathe");
    sLeave.addPm({
      kind: "asset",
      id: "pm1",
      name: "Monthly",
      assetId: "a1",
      time: { intervalDays: 30, leadDays: 5, startDate: 0 },
    });
    sLeave.tick(25);
    const woId = sLeave.pms.get("pm1")!.openWorkOrderId!;
    sLeave.setAssetState("a1", "retired", 26);
    assert.equal(sLeave.workOrders.get(woId)!.status, "open");
    sLeave.cancelWorkOrder(woId, 27, "Asset retired");

    assert.equal(sAuto.dueCycles[0]!.outcome, "paused");
    assert.equal(sAuto.getCompliance().denominator, 0);
    assert.equal(sLeave.dueCycles[0]!.outcome, "skipped");
    assert.equal(sLeave.getCompliance().denominator, 1);
    assert.equal(sLeave.getCompliance().rate, 0);
  });

  it("SP-5 (Rule 10): confirming a flagged reading AFTER the next cycle's WO is already open", () => {
    const setup = (mode: "update_open_wo_due" | "cancel_and_reschedule") => {
      const s = new PmScheduler(
        {
          ...RECOMMENDED_SPEC_POLICY,
          sp5FlaggedConfirmWithOpenNextWo: mode,
          oddJumpThreshold: 600,
        },
        0
      );
      s.addAsset("a1", "Motor 1", 0);
      s.addPm({
        kind: "asset",
        id: "pm1",
        name: "500h Floating",
        assetId: "a1",
        scheduleMode: "floating",
        meter: { intervalUnits: 500, leadShare: 0.1, startReading: 0 },
      });
      s.recordMeterReading("a1", 10, 460); // opens WO1 (due 500)
      const wo1Id = s.pms.get("pm1")!.openWorkOrderId!;
      const flagged = s.recordMeterReading("a1", 12, 1200); // jump 740 > 600 -> flagged!
      assert.equal(flagged.flagged, true);
      s.completeWorkOrder(wo1Id, 12); // cycle 2 starts at 460 -> due 960 (lead 910)
      // Day 13: confirmed reading 920 (jump 460 <= 600) arrives -> opens WO2 for due 960!
      s.recordMeterReading("a1", 13, 920);
      assert.ok(s.pms.get("pm1")!.openWorkOrderId);
      // Day 14: supervisor confirms the Day 12 reading of 1200h -> cycle 2 due moves to 1700h!
      s.confirmFlaggedReading("a1", flagged.id, 14);
      return s;
    };

    const sUpdate = setup("update_open_wo_due");
    const sCancel = setup("cancel_and_reschedule");

    // Reading A: WO2 stays open with dueReading updated to 1700 (450h before its new lead 1650)
    assert.ok(sUpdate.pms.get("pm1")!.openWorkOrderId);
    assert.equal(
      sUpdate.workOrders.get(sUpdate.pms.get("pm1")!.openWorkOrderId!)!.dueReading,
      1700
    );

    // Reading B: premature WO2 cancelled; no open WO until meter reaches 1650
    assert.equal(sCancel.pms.get("pm1")!.openWorkOrderId, null);
    assert.equal(sCancel.pms.get("pm1")!.active.meterDueReading, 1700);
  });
});
