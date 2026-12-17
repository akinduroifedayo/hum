import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  allocatePartReservations,
  movePartReservation,
  type PartReservation,
  type PartReservationAllocation,
} from "../src/part-reservations.ts";

function need(
  id: string,
  queue_position: number,
  requested: number,
): PartReservation {
  return {
    id,
    work_order_id: `job-${id}`,
    queue_position,
    requested,
    picked: 0,
    reserved: 0,
  };
}

function coverage(allocation: PartReservationAllocation) {
  return allocation.reservations.map(({ id, picked, reserved, shortage }) => ({
    id,
    picked,
    reserved,
    shortage,
  }));
}

describe("Part reservation allocation (#1106)", () => {
  it("allocates confirmed shelf stock oldest first, independent of input order", () => {
    const older = Object.freeze(need("older", 1, 4));
    const newer = Object.freeze(need("newer", 2, 3));
    const allocated = allocatePartReservations(
      5,
      Object.freeze([newer, older]),
    );

    assert.deepEqual(coverage(allocated), [
      { id: "older", picked: 0, reserved: 4, shortage: 0 },
      { id: "newer", picked: 0, reserved: 1, shortage: 2 },
    ]);
    assert.equal(allocated.reserved, 5);
    assert.equal(allocated.available, 0);
    assert.deepEqual(
      allocatePartReservations(5, allocated.reservations),
      allocated,
    );
  });

  it("fills more than one waiting shortage in queue order before leaving any surplus", () => {
    const initial = allocatePartReservations(0, [
      need("later", 2, 3),
      need("first", 1, 4),
    ]);
    const received = allocatePartReservations(5, initial.reservations);
    assert.deepEqual(coverage(received), [
      { id: "first", picked: 0, reserved: 4, shortage: 0 },
      { id: "later", picked: 0, reserved: 1, shortage: 2 },
    ]);
    const surplus = allocatePartReservations(8, received.reservations);
    assert.equal(surplus.reserved, 7);
    assert.equal(surplus.available, 1);
    assert.ok(surplus.reservations.every(({ shortage }) => shortage === 0));
  });

  it("releases newest unpicked cover first and preserves picked stock through a negative count", () => {
    const rows = [
      { ...need("kit", 3, 5), picked: 3, reserved: 2 },
      { ...need("older", 1, 4), reserved: 4 },
      { ...need("newer", 2, 3), reserved: 3 },
    ];
    const lost = allocatePartReservations(5, rows);
    assert.deepEqual(coverage(lost), [
      { id: "older", picked: 0, reserved: 4, shortage: 0 },
      { id: "newer", picked: 0, reserved: 1, shortage: 2 },
      { id: "kit", picked: 3, reserved: 0, shortage: 2 },
    ]);

    const negative = allocatePartReservations(-2, lost.reservations);
    assert.equal(negative.available, -2);
    assert.equal(negative.reserved, 0);
    assert.deepEqual(coverage(negative)[2], {
      id: "kit",
      picked: 3,
      reserved: 0,
      shortage: 2,
    });

    const received = allocatePartReservations(10, negative.reservations);
    assert.equal(received.reserved, 9);
    assert.equal(received.available, 1);
    assert.deepEqual(coverage(received)[2], {
      id: "kit",
      picked: 3,
      reserved: 2,
      shortage: 0,
    });
  });

  it("moves only the unpicked hold, leaving the source need and the original queue position", () => {
    const initial = allocatePartReservations(5, [
      { ...need("source", 1, 4), picked: 1 },
      need("middle", 2, 2),
      need("latest", 3, 1),
    ]);
    const moved = movePartReservation(initial, {
      source_id: "source",
      destination_id: "moved",
      destination_work_order_id: "job-latest",
      quantity: 2,
    });

    assert.equal(moved.reserved, 5);
    assert.equal(moved.available, 0);
    const [transferred, source] = moved.reservations;
    assert.deepEqual(transferred, {
      id: "moved",
      work_order_id: "job-latest",
      queue_position: 1,
      requested: 2,
      picked: 0,
      reserved: 2,
      shortage: 0,
    });
    assert.deepEqual(source, {
      id: "source",
      work_order_id: "job-source",
      queue_position: 1,
      requested: 4,
      picked: 1,
      reserved: 1,
      shortage: 2,
    });
    assert.equal(initial.reservations[0]?.reserved, 3);
    assert.deepEqual(allocatePartReservations(5, moved.reservations), moved);

    const lost = allocatePartReservations(2, moved.reservations);
    assert.deepEqual(coverage(lost), [
      { id: "moved", picked: 0, reserved: 2, shortage: 0 },
      { id: "source", picked: 1, reserved: 0, shortage: 3 },
      { id: "middle", picked: 0, reserved: 0, shortage: 2 },
      { id: "latest", picked: 0, reserved: 0, shortage: 1 },
    ]);
    const refill = allocatePartReservations(3, lost.reservations);
    assert.deepEqual(coverage(refill)[1], {
      id: "source",
      picked: 1,
      reserved: 1,
      shortage: 2,
    });
  });

  it("keeps a moved hold in its original queue position after loss and refill", () => {
    const initial = allocatePartReservations(2, [
      need("source", 1, 1),
      need("other", 2, 1),
    ]);
    const moved = movePartReservation(initial, {
      source_id: "source",
      destination_id: "moved",
      destination_work_order_id: "job-destination",
      quantity: 1,
    });
    const lost = allocatePartReservations(0, moved.reservations);
    assert.equal(lost.reservations[0]?.shortage, 1);
    const received = allocatePartReservations(1, lost.reservations);
    assert.deepEqual(coverage(received), [
      { id: "moved", picked: 0, reserved: 1, shortage: 0 },
      { id: "source", picked: 0, reserved: 0, shortage: 1 },
      { id: "other", picked: 0, reserved: 0, shortage: 1 },
    ]);
  });

  it("shows the source shortage after a move even when shelf stock is already free", () => {
    const initial = allocatePartReservations(3, [need("source", 1, 2)]);
    const moved = movePartReservation(initial, {
      source_id: "source",
      destination_id: "moved",
      destination_work_order_id: "job-destination",
      quantity: 1,
    });
    assert.equal(moved.available, 1);
    assert.equal(moved.reservations[1]?.shortage, 1);
    const reconciled = allocatePartReservations(3, moved.reservations);
    assert.equal(reconciled.available, 0);
    assert.equal(reconciled.reservations[1]?.shortage, 0);
  });

  it("conserves fractional stock across allocation, movement and repeated loss", () => {
    const initial = allocatePartReservations(0.3, [
      need("first", 1, 0.2),
      need("second", 2, 0.3),
    ]);
    assert.equal(initial.reservations[1]?.reserved, 0.1);
    assert.equal(initial.reservations[1]?.shortage, 0.2);
    const moved = movePartReservation(initial, {
      source_id: "first",
      destination_id: "moved",
      destination_work_order_id: "job-destination",
      quantity: 0.001,
    });
    const lost = allocatePartReservations(0.299, moved.reservations);
    assert.equal(lost.reserved, 0.299);
    assert.equal(lost.available, 0);
    assert.equal(lost.reservations[0]?.shortage, 0.001);
    assert.equal(lost.reservations[1]?.reserved, 0.001);
    assert.equal(lost.reservations[2]?.reserved, 0.099);
    assert.deepEqual(allocatePartReservations(0.299, lost.reservations), lost);
  });

  it("rejects duplicate rows, over-covered demand and moves that would take picked stock", () => {
    const row = { ...need("kit", 1, 4), picked: 3, reserved: 1 };
    assert.throws(
      () => allocatePartReservations(3, [row, row]),
      /duplicate reservation id/,
    );
    assert.throws(
      () => allocatePartReservations(3, [{ ...row, reserved: 2 }]),
      /invalid reservation/,
    );
    assert.throws(() => allocatePartReservations(Number.NaN, [row]), /on_hand/);
    const allocated = allocatePartReservations(1, [row]);
    assert.throws(
      () =>
        movePartReservation(allocated, {
          source_id: "kit",
          destination_id: "moved",
          destination_work_order_id: "job-destination",
          quantity: 2,
        }),
      /unpicked reserved quantity/,
    );
  });
});
