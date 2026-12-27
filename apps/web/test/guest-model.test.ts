import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { GuestWorkRow, WorkOrderDetail } from "@hum/session";
import { guestCopy } from "../src/guest-copy.ts";
import {
  guestActions,
  guestMinutes,
  guestStartHeld,
  guestToday,
} from "../src/guest-model.ts";

// A contractor guest's web (#176). Sample: Kai Brandt of Northside
// Mechanical at Lakeside Plant.

const KAI = "00000000-0000-4000-8000-00000000ca10";
const row = (id: string, status: GuestWorkRow["status"]): GuestWorkRow => ({
  id,
  code: `WO-${id}`,
  title: "Realign conveyor drive",
  status,
  priority: 3,
  scheduled_day: null,
  place: "Case Packer CP-04",
});

describe("a guest's Today on the web", () => {
  it("locks a Start an approval holds, in words that name nobody", () => {
    const held = (
      status: WorkOrderDetail["work_order"]["status"],
      approval?: WorkOrderDetail["work_order"]["approval"],
    ) =>
      guestStartHeld({
        work_order: { status, approval },
      } as unknown as WorkOrderDetail);
    assert.equal(held("scheduled", { state: "held" }), true);
    assert.equal(held("scheduled", null), false);
    assert.equal(held("scheduled"), false);
    assert.equal(held("in_progress", { state: "held" }), false);
    assert.equal(
      guestCopy.startHeld,
      "Can’t start yet. This is waiting for approval.",
    );
  });

  it("puts work in hand first and Complete last, and drops what is closed", () => {
    const today = guestToday([
      row("1", "scheduled"),
      row("2", "in_progress"),
      row("3", "complete"),
      row("4", "closed"),
      row("5", "approved"),
      row("6", "cancelled"),
    ]);
    assert.deepEqual(
      [today.working, today.upNext, today.waiting].map((l) =>
        l.map((r) => r.id),
      ),
      [["2"], ["1", "5"], ["3"]],
    );
  });

  it("offers Start, then their own timer, and nothing once Complete", () => {
    const detail = (
      status: WorkOrderDetail["work_order"]["status"],
      time: WorkOrderDetail["time"] = [],
    ) =>
      ({
        work_order: { id: "w", status },
        time,
        holds: [],
      }) as unknown as WorkOrderDetail;
    const now = "2026-12-07T15:00:00.000Z";
    assert.deepEqual(guestActions(detail("scheduled"), KAI, now), [
      { kind: "move", move: { kind: "start", from: "scheduled" } },
    ]);
    const started = [
      {
        id: "t1",
        work_order_id: "w",
        person_id: KAI,
        kind: "start",
        started_at: "2026-12-07T14:00:00.000Z",
        ended_at: null,
        hold_id: null,
        stop_reason: null,
        made_offline: false,
        created_at: "2026-12-07T14:00:00.000Z",
      },
    ] as unknown as WorkOrderDetail["time"];
    // Mark Complete is the close-out's, never a bare move (WO rule 11).
    assert.deepEqual(guestActions(detail("in_progress", started), KAI, now), [
      { kind: "timer", entry: "stop" },
    ]);
    assert.equal(guestMinutes(detail("in_progress", started), KAI, now), 60);
    assert.deepEqual(guestActions(detail("complete"), KAI, now), []);
  });
});
