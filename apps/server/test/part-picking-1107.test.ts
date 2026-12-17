import assert from "node:assert/strict";
import { test } from "node:test";
import { isReady, readinessOf } from "@hum/session";
import { partReservationEffects } from "../src/part-reservation-effects.ts";
import {
  allocatePartReservations,
  movePartReservation,
  type PartReservationAllocation,
  pickPartReservation,
} from "../src/part-reservations.ts";

const needs = ["old", "middle", "new"].map((id, index) => ({
  id,
  work_order_id: `job-${id}`,
  queue_position: index + 1,
  requested: 3,
  reserved: 0,
  picked: 0,
}));

function pick(
  allocation: PartReservationAllocation,
  id: string,
  quantity: number,
) {
  return pickPartReservation(allocation, {
    work_order_id: `job-${id}`,
    reservation_id: id,
    quantity,
  });
}

function ready(
  allocation: PartReservationAllocation,
  staffed: boolean,
  marked: boolean,
) {
  const jobs = new Map(
    needs.map(({ work_order_id }) => [
      work_order_id,
      {
        readiness: readinessOf({ parts_kitted: { met: false } }),
        kit: {
          has_storekeeper: staffed,
          allow_reserved_as_kitted: true,
          kit_marked_ready: marked,
          non_stock_received: true,
        },
        other_stock: [],
      },
    ]),
  );
  const result = partReservationEffects(allocation, 10, jobs);
  return needs.map((row) =>
    isReady(result.readiness.get(row.work_order_id) ?? []),
  );
}

test("a fractional pick transfers only held units without freeing stock", () => {
  const start = allocatePartReservations(10, needs);
  const staged = pick(pick(start, "middle", 0.1), "middle", 0.2);
  assert.equal(staged.on_hand, 9.7);
  assert.equal(staged.reserved, 8.7);
  assert.equal(staged.available, 1);
  assert.deepEqual(staged.reservations[1], {
    ...start.reservations[1],
    picked: 0.3,
    reserved: 2.7,
  });
  assert.equal(start.reservations[1]?.picked, 0);
});

test("another job cannot pick the line and a picked kit cannot be picked or moved again", () => {
  const start = allocatePartReservations(9, needs);
  assert.throws(
    () =>
      pickPartReservation(start, {
        work_order_id: "job-new",
        reservation_id: "old",
        quantity: 1,
      }),
    /kit reservation/,
  );
  const staged = pick(start, "old", 3);
  assert.throws(() => pick(staged, "old", 1), /unpicked/);
  assert.throws(
    () =>
      movePartReservation(staged, {
        source_id: "old",
        destination_id: "transfer",
        destination_work_order_id: "job-new",
        quantity: 1,
      }),
    /unpicked/,
  );
  for (const n of [0, -1, NaN, Infinity, 0.0009, 3.001])
    assert.throws(() => pick(start, "new", n), RangeError);
});

test("shelf loss removes newest unpicked cover first and regresses affected jobs only", () => {
  const staged = pick(allocatePartReservations(9, needs), "new", 1);
  assert.deepEqual(ready(staged, false, false), [true, true, true]);
  const loss = allocatePartReservations(5, staged.reservations);
  assert.deepEqual(
    loss.reservations.map((r) => [r.id, r.picked, r.reserved, r.shortage]),
    [
      ["old", 0, 3, 0],
      ["middle", 0, 2, 1],
      ["new", 1, 0, 2],
    ],
  );
  assert.deepEqual(ready(loss, false, true), [true, false, false]);
  assert.throws(() => pick(loss, "middle", 3), /unpicked/);
});

test("staffed sites require a complete pick and kit mark, even when the shelf goes negative", () => {
  const staged = pick(allocatePartReservations(9, needs), "new", 3);
  assert.deepEqual(ready(staged, true, false), [false, false, false]);
  assert.deepEqual(ready(staged, true, true), [false, false, true]);
  const loss = allocatePartReservations(-1, staged.reservations);
  assert.deepEqual(ready(loss, true, true), [false, false, true]);
  assert.equal(loss.reservations[2]?.picked, 3);
  assert.equal(loss.reserved, 0);
});
