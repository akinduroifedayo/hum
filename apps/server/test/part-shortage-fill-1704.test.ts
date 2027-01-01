import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  allocatePartReservations,
  fillShortage,
  type PartReservation,
} from "../src/part-reservations.ts";

const need = (
  id: string,
  queue_position: number,
  requested = 1,
): PartReservation => ({
  id,
  work_order_id: `job-${id}`,
  queue_position,
  requested,
  picked: 0,
  reserved: 0,
});
const lines = (a: ReturnType<typeof allocatePartReservations>) =>
  a.reservations.map((r) => [
    r.id,
    r.queue_position,
    r.requested,
    r.reserved,
    r.shortage,
  ]);
const fill = { source_id: "standby", demand_id: "pump", quantity: 1 };

describe("Fill an existing shortage (#1704)", () => {
  const start = allocatePartReservations(1, [
    need("standby", 1),
    need("pump", 2),
  ]);

  it("moves the hold to the need already there, and keeps both needs and their places", () => {
    const after = fillShortage(start, fill);
    assert.deepEqual(lines(after), [
      ["standby", 1, 1, 0, 1],
      ["pump", 2, 1, 1, 0],
    ]);
    assert.deepEqual(
      [after.on_hand, after.reserved, after.available],
      [1, 1, 0],
    );
  });

  it("gives the displaced need the next one in, by its original place", () => {
    const after = fillShortage(start, fill);
    const later = allocatePartReservations(2, [
      ...after.reservations,
      need("new", 3),
    ]);
    assert.deepEqual(lines(later), [
      ["standby", 1, 1, 1, 0],
      ["pump", 2, 1, 1, 0],
      ["new", 3, 1, 0, 1],
    ]);
  });

  it("refuses more than is held or more than is short, the same job, and unknown lines", () => {
    const wide = allocatePartReservations(3, [
      need("standby", 1, 3),
      need("pump", 2, 2),
    ]);
    for (const bad of [
      { ...fill, quantity: 3 },
      { ...fill, quantity: 0 },
      { ...fill, quantity: -1 },
      { ...fill, demand_id: "standby" },
      { ...fill, source_id: "gone" },
    ])
      assert.throws(() => fillShortage(wide, bad), RangeError);
    assert.throws(
      () => fillShortage(start, { ...fill, quantity: 2 }),
      RangeError,
    );
    // Applied once: there is nothing left to hold or to fill.
    assert.throws(
      () => fillShortage(fillShortage(start, fill), fill),
      RangeError,
    );
    const own = allocatePartReservations(1, [
      need("standby", 1),
      { ...need("pump", 2), work_order_id: "job-standby" },
    ]);
    assert.throws(() => fillShortage(own, fill), RangeError);
  });
});
