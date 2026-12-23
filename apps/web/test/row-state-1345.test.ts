import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ReadinessCheckName, WorkOrder } from "@hum/session";
import { rowState } from "../src/work-orders/row-state.ts";

const order = (
  status: WorkOrder["status"],
  unmet: ReadinessCheckName[] = [],
  more: Partial<WorkOrder> = {},
): WorkOrder =>
  ({
    status,
    readiness: unmet.map((check) => ({ check, met: false })),
    scheduled_day: "2026-12-22",
    scheduled_shift_id: "shift",
    ...more,
  }) as WorkOrder;

describe("a list row's one state word (#1345)", () => {
  it("says on hold before anything else", () => {
    assert.deepEqual(rowState(order("on_hold", ["parts_kitted"]), true), {
      tone: "waiting",
      kind: "status",
      status: "on_hold",
    });
  });

  it("asks for a day before it lists checks", () => {
    assert.deepEqual(
      rowState(
        order("scheduled", ["parts_kitted"], { scheduled_day: null }),
        false,
      ),
      { tone: "waiting", kind: "needsDay" },
    );
  });

  it("names one unmet check and counts several", () => {
    assert.deepEqual(rowState(order("planned", ["permit_or_lockout"]), true), {
      tone: "waiting",
      kind: "check",
      check: "permit_or_lockout",
    });
    assert.deepEqual(
      rowState(order("planned", ["parts_kitted", "machine_available"]), true),
      { tone: "waiting", kind: "checks", count: 2 },
    );
  });

  it("ignores checks once the work is finished", () => {
    assert.deepEqual(rowState(order("complete", ["parts_kitted"]), false), {
      tone: "quiet",
      kind: "status",
      status: "complete",
    });
  });

  it("keeps Break-in and a moving status quiet", () => {
    assert.deepEqual(rowState(order("scheduled"), true), {
      tone: "quiet",
      kind: "breakIn",
    });
    assert.deepEqual(rowState(order("in_progress"), false), {
      tone: "quiet",
      kind: "status",
      status: "in_progress",
    });
  });

  it("says nothing about ready work that hasn't started", () => {
    for (const status of [
      "requested",
      "approved",
      "planned",
      "scheduled",
    ] as const)
      assert.equal(rowState(order(status), false), null);
  });
});
