import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SYNC_REGISTRY } from "../src/registry.ts";

describe("sync registry", () => {
  it("every table a device may write names the role permission it needs", () => {
    const writable = SYNC_REGISTRY.flatMap((t) =>
      "needs" in t ? [[t.table, t.needs]] : [],
    );
    assert.deepEqual(writable, [
      ["sync_conflict", "settleOwnConflict"],
      ["location", "editAssetsAndLocations"],
      ["asset", "editAssetsAndLocations"],
      ["label_print", "printQrLabels"],
      ["equipment_flag_photo", "flagEquipment"],
      ["equipment_flag", "flagEquipment"],
      ["asset_downtime", ["recordAssetDowntime", "recordStopWithoutWorkOrder"]],
      ["work_order", "editWorkOrders"],
      ["part_movement", ["issueParts", "returnParts"]],
      ["part_bin_count", "recordBinCount"],
      ["serial_spare_repair_cycle", "inspectSerialSpare"],
      ["serial_spare_action", "inspectSerialSpare"],
      ["part_transfer_site", "dispatchPartTransfers"],
      ["work_order_time", "startAndCompleteWork"],
      ["work_order_closeout", "startAndCompleteWork"],
      ["checklist_result", "startAndCompleteWork"],
      ["checkpoint_result", "startAndCompleteWork"],
      ["checklist_signoff", "startAndCompleteWork"],
      [
        "checklist_finding_response",
        ["startAndCompleteWork", "planWorkOrders"],
      ],
      [
        "checklist_finding_recheck",
        ["startAndCompleteWork", "closeWorkOrders"],
      ],
      [
        "temporary_fix_record",
        ["startAndCompleteWork", "planWorkOrders", "closeWorkOrders"],
      ],
      ["work_order_other_cost", "addOtherCost"],
      ["comment", "commentOnRecords"],
      ["comment_version", "commentOnRecords"],
      [
        "media",
        [
          "startAndCompleteWork",
          "editWorkOrders",
          "planWorkOrders",
          "closeWorkOrders",
          "moveBackOrCancelWorkOrders",
        ],
      ],
      ["request", "triageRequests"],
      ["pm", "skipPmCycle"],
      ["meter_reading", "recordMeterReading"],
    ]);
  });

  it("keeps a site's cost target off devices, since everyone who reads the site pulls its row", () => {
    const site = SYNC_REGISTRY.find((t) => t.table === "site");
    assert.deepEqual(site?.hidden, ["cost_target_monthly"]);
  });

  it("syncs reservations, staged picks and stock totals as read-only site records (#1106, #1107)", () => {
    for (const table of [
      "work_order_part_reservation",
      "work_order_part_pick",
      "part_bin",
    ]) {
      const entries = SYNC_REGISTRY.filter((entry) => entry.table === table);
      assert.equal(entries.length, 1, table);
      const [entry] = entries;
      assert.ok(entry);
      assert.equal(entry.scope, "site_id");
      assert.deepEqual(entry.ops, []);
      assert.deepEqual(entry.writable, []);
    }
  });

  it("a Planner makes a work order, or a person on the work raises a checklist step's follow-up; its status and place are set once, and every move, priority override and readiness change is a whole command with its role row (#155, #156, #159, #171)", () => {
    const order = SYNC_REGISTRY.find((t) => t.table === "work_order");
    assert.ok(order && "needs" in order);
    assert.deepEqual(order.ops, ["create", "update", "command"]);
    assert.deepEqual(order.creates, ["planWorkOrders", "startAndCompleteWork"]);
    assert.deepEqual(order.createOnly, [
      "asset_id",
      "location_id",
      "status",
      "urgency",
      "follow_up_of",
      "follow_up_step_id",
    ]);
    for (const owned of [
      "status",
      "code",
      "site_id",
      "status_since",
      "priority",
      "finish_by",
      "target_from",
      "readiness",
      "parts_kitted_stock_met",
      "parts_kit_marked_ready",
      "parts_kit_staging_spot",
      "parts_kit_ready_at",
      "parts_kit_ready_by",
      "parts_non_stock_pending",
      "follow_up_of",
      "follow_up_step_id",
    ])
      assert.ok(!order.writable.includes(owned), owned);
    assert.deepEqual(order.commands, {
      plan: "planWorkOrders",
      schedule: "planWorkOrders",
      start: "startAndCompleteWork",
      complete: "startAndCompleteWork",
      close: "closeWorkOrders",
      back: "moveBackOrCancelWorkOrders",
      cancel: "moveBackOrCancelWorkOrders",
      reopen: "closeWorkOrders",
      priority: "overridePriority",
      reserve_part: "reserveParts",
      move_part_reservation: "movePartReservations",
      pick_part_reservation: "kitPartReservations",
      mark_part_kit_ready: "kitPartReservations",
      readiness_applies: "chooseReadinessChecks",
      // Any marking row gets a mark in; its own check's row decides.
      readiness_mark: [
        "markPartsKittedCheck",
        "markMachineOrToolsCheck",
        "markPermitOrLockoutCheck",
      ],
      hold: "startAndCompleteWork",
      resume: "startAndCompleteWork",
      undo_hold: "startAndCompleteWork",
    });
    for (const field of [
      "planned_headcount",
      "labour_hours_override",
      "lead_id",
      "assignee_ids",
      "crew_id",
      "scheduled_day",
      "scheduled_shift_id",
      "scheduled_start_time",
    ])
      assert.ok(order.writable.includes(field), field);
    for (const table of [
      "work_order_event",
      "work_sub_type",
      "site_priority_setting",
      "site_shift",
      "site_crew",
      "site_member",
      "site_hold_reasons",
      "work_order_hold",
      "site_closeout_setting",
      "planner_week",
      "planner_week_baseline",
      "planner_week_change",
      "planner_week_event",
    ])
      assert.deepEqual(
        SYNC_REGISTRY.find((t) => t.table === table)?.ops,
        [],
        table,
      );
  });

  it("each person's time is only ever added, from a device too; a hold changes only by work order commands (#158)", () => {
    const time = SYNC_REGISTRY.find((t) => t.table === "work_order_time");
    assert.ok(time && "needs" in time);
    assert.deepEqual(time.ops, ["create"]);
    for (const owned of ["hold_id", "site_id", "created_by"])
      assert.ok(!time.writable.includes(owned), owned);
  });

  it("a close-out is typed by field and confirmed only by whole commands, never by setting who confirmed (#162)", () => {
    const closeOut = SYNC_REGISTRY.find(
      (t) => t.table === "work_order_closeout",
    );
    assert.ok(closeOut && "needs" in closeOut);
    assert.deepEqual(closeOut.ops, ["create", "update", "command"]);
    assert.deepEqual(closeOut.commands, {
      confirm: "startAndCompleteWork",
      confirm_for: "confirmCloseOutForTechnician",
      // Hum's AI draft (#165): confirmed or dismissed only by whole commands.
      confirm_draft: "startAndCompleteWork",
      confirm_draft_for: "confirmCloseOutForTechnician",
      dismiss_draft: ["startAndCompleteWork", "confirmCloseOutForTechnician"],
    });
    for (const owned of [
      "site_id",
      "confirmed_at",
      "confirmed_by",
      "confirmed_for",
      "confirm_reason",
    ])
      assert.ok(!closeOut.writable.includes(owned), owned);
  });

  it("an AI close-out draft and its ledger only pull: Hum drafts, people decide by close-out command (#165)", () => {
    for (const table of ["closeout_draft", "closeout_ai_field"]) {
      const entry = SYNC_REGISTRY.find((t) => t.table === table);
      assert.ok(entry, table);
      assert.deepEqual(entry.ops, [], table);
      assert.deepEqual(entry.writable, [], table);
    }
  });

  it("allows an offline request, Planner triage, and sender edits while keeping private fields off pulls (#287, #168, #304, #905)", () => {
    const request = SYNC_REGISTRY.find((t) => t.table === "request");
    assert.ok(request && "needs" in request);
    assert.deepEqual(request.ops, ["create", "command", "update"]);
    // Only the description; `decide` checks the sender and that it is Sent.
    assert.deepEqual(request.writable, ["description"]);
    assert.deepEqual(request.commands, {
      approve: "triageRequests",
      merge: "triageRequests",
      reject: "triageRequests",
    });
    assert.deepEqual(request.hidden, [
      "token_hash",
      "device_hash",
      "ip_hash",
      "from_staff",
    ]);
  });

  it("a flag is raised as a create, and changes after only as whole commands (#98)", () => {
    const flag = SYNC_REGISTRY.find((t) => t.table === "equipment_flag");
    assert.ok(flag && "needs" in flag);
    assert.deepEqual(flag.ops, ["create", "command"]);
    for (const owned of [
      "status",
      "asset_id",
      "reason",
      "withdrawn",
      "site_id",
    ])
      assert.ok(!flag.writable.includes(owned), owned);
    assert.deepEqual(flag.commands, {
      edit: "flagEquipment",
      withdraw: "flagEquipment",
      add: "handleEquipmentFlag",
      attach: "handleEquipmentFlag",
      dismiss: "handleEquipmentFlag",
    });
    const photo = SYNC_REGISTRY.find((t) => t.table === "equipment_flag_photo");
    assert.ok(photo && "needs" in photo);
    assert.deepEqual(photo.ops, ["create"]);
  });

  it("a device only adds a label print, never changes one (#73)", () => {
    const print = SYNC_REGISTRY.find((t) => t.table === "label_print");
    assert.ok(print && "needs" in print);
    assert.deepEqual(print.ops, ["create"]);
    assert.ok(!print.writable.includes("site_id"));
  });

  it("a choice on a conflict, or a decision on a late entry, comes only as a whole command (#76, #77)", () => {
    const conflict = SYNC_REGISTRY.find((t) => t.table === "sync_conflict");
    assert.ok(conflict && "needs" in conflict);
    assert.deepEqual(conflict.ops, ["command"]);
    assert.deepEqual(conflict.writable, []);
    assert.deepEqual(conflict.commands, {
      settle: "settleOwnConflict",
      undo: "settleOwnConflict",
      accept: "settleAnyConflict",
      reject: "settleAnyConflict",
    });
  });

  it("a route's stops only pull; a stop's result is only ever added, never by naming who made it (#522)", () => {
    const stops = SYNC_REGISTRY.find(
      (t) => t.table === "work_order_checkpoint",
    );
    assert.deepEqual(stops?.ops, []);
    const result = SYNC_REGISTRY.find((t) => t.table === "checkpoint_result");
    assert.ok(result && "needs" in result);
    assert.deepEqual(result.ops, ["create"]);
    for (const owned of [
      "site_id",
      "recorded_by_name",
      "recorded_by_role",
      "made_offline",
    ])
      assert.ok(!result.writable.includes(owned), owned);
  });

  it("a device sets an asset's place and first state only when it makes the asset", () => {
    const asset = SYNC_REGISTRY.find((t) => t.table === "asset");
    assert.ok(asset && "needs" in asset);
    assert.deepEqual(asset.createOnly, ["location_id", "parent_id", "state"]);
    assert.ok(!asset.writable.some((f) => asset.createOnly?.includes(f)));
    assert.deepEqual(asset.updateOnly, ["code", "main_photo"]);
    assert.ok(!asset.writable.includes("code"));
    assert.ok(!asset.writable.includes("main_photo"));
  });

  it("state, moves, retiring, restoring and scoring come only as whole commands, each with its role row", () => {
    const asset = SYNC_REGISTRY.find((t) => t.table === "asset");
    assert.ok(asset && "needs" in asset);
    assert.ok(asset.ops.includes("command"));
    assert.deepEqual(asset.commands, {
      state: "moveAsset",
      move: "moveAsset",
      retire: "retireAsset",
      restore: "retireAsset",
      score: "scoreCriticality",
    });
    assert.ok(
      ![...asset.writable, ...(asset.createOnly ?? [])].some((f) =>
        f.startsWith("criticality"),
      ),
    );
    const events = SYNC_REGISTRY.find((t) => t.table === "asset_event");
    assert.deepEqual(events?.ops, []);
  });

  it("what people said about temporary fixes is only ever added, and never says who said it (#1726)", () => {
    const entry = SYNC_REGISTRY.find((t) => t.table === "temporary_fix_record");
    assert.ok(entry && "needs" in entry);
    assert.deepEqual(entry.ops, ["create"]);
    assert.equal(entry.addOnly, true);
    for (const owned of ["created_by", "decided_by_name", "site_id"])
      assert.ok(!entry.writable.some((f) => f === owned), owned);
  });
});
