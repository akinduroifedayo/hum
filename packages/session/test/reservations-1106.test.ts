import assert from "node:assert/strict";
import test from "node:test";
import {
  moveReview,
  partsRequired,
  reserveReview,
} from "../src/reservation-view.ts";
import { readinessOf } from "../src/work-order-readiness.ts";

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const bin = {
  id: id(1),
  bin_name: "B1",
  storeroom_name: "North",
  available: 0.1,
  on_order: 20,
};
const catalog = [
  {
    id: id(2),
    name: "Filter",
    code: "AF",
    stock_unit: "ea",
    storerooms: [{ bins: [bin, { ...bin, id: id(3), bin_name: "B2" }] }],
  },
];
const line = {
  id: id(4),
  work_order_id: id(5),
  part_bin_id: bin.id,
  requested: 3,
  reserved: 1,
  picked: 1,
  shortage: 1,
};
test("unknown differs from confirmed empty and zero cover", () => {
  assert.equal(partsRequired(null, catalog), null);
  assert.equal(partsRequired([line], []), null);
  assert.deepEqual(partsRequired([], catalog), []);
  assert.equal(
    partsRequired(
      [{ ...line, reserved: 0, picked: 0, shortage: 3 }],
      catalog,
    )?.[0]?.shortage,
    3,
  );
});
test("shows zero cover for a confirmed unplaced PM need, with no invented allocation", () => {
  const part = catalog[0];
  assert.ok(part);
  const planned = {
    part_id: part.id,
    part_code: part.code,
    stock_unit: part.stock_unit,
    name: part.name,
    quantity: 4,
  };
  const row = partsRequired([], [], [planned])?.[0];
  assert.equal(row?.required, 4);
  assert.equal(row?.shortage, 4);
  assert.equal(row?.covered, 0);
  assert.deepEqual(row?.allocations, []);
  const partlyPlaced = partsRequired([line], catalog, [planned])?.[0];
  assert.equal(partlyPlaced?.required, 4);
  assert.equal(partlyPlaced?.covered, 2);
  assert.equal(partlyPlaced?.shortage, 2);
  assert.equal(partlyPlaced?.allocations.length, 1);
});

test("groups bins by part and keeps picked cover separate from movable stock", () => {
  const row = partsRequired(
    [line, { ...line, id: id(6), part_bin_id: id(3) }],
    catalog,
  )?.[0];
  assert.equal(row?.covered, 4);
  assert.equal(row?.required, 6);
  assert.equal(row?.shortage, 2);
  assert.deepEqual(
    row?.allocations.map((a) => [a.bin, a.movable]),
    [
      ["B1", 1],
      ["B2", 1],
    ],
  );
});
test("accept demand above available, ignoring on order and respecting stock precision", () => {
  assert.equal(reserveReview(bin, 0.3, id(7))?.shortage, 0.2);
  for (const q of [0, -1, Infinity, NaN, 0.0001])
    assert.equal(reserveReview(bin, q, id(7)), null);
});
const part = catalog[0];
assert.ok(part);
const job = (n: number, met: boolean, reservations: (typeof line)[]) => ({
  id: id(n),
  readiness: readinessOf({ parts_kitted: { met } }),
  reservations,
});
const from = job(5, true, [{ ...line, requested: 2, shortage: 0 }]);
const to = job(6, true, []);
const moved = {
  ...line,
  id: id(7),
  work_order_id: to.id,
  requested: 1,
  picked: 0,
  shortage: 0,
};
const preview = {
  before: { work_orders: [from, to] },
  work_orders: [
    job(6, true, [moved]),
    job(5, false, [{ ...line, requested: 2, reserved: 0 }]),
  ],
};
test("match both jobs by ID and warn when the source loses readiness", () => {
  const result = moveReview(preview, part, from.id, line.id, to.id, id(7));
  assert.equal(result?.losesReadiness, true);
  assert.equal(result?.command.quantity, 1);
  assert.equal(result?.from.after.shortage, 1);
  assert.equal(result?.to.after.covered, 1);
});
test("reject missing jobs, changed holds, wrong destination and picked-only lines", () => {
  for (const p of [
    null,
    { ...preview, work_orders: [to] },
    {
      ...preview,
      before: { work_orders: [job(5, true, [{ ...line, reserved: 0 }]), to] },
    },
  ])
    assert.equal(moveReview(p, part, from.id, line.id, to.id, id(7)), null);
  assert.equal(
    moveReview(preview, part, from.id, line.id, from.id, id(7)),
    null,
  );
  assert.equal(moveReview(preview, part, from.id, line.id, to.id, id(8)), null);
});

test("review includes other bins of the same part", () => {
  const other = { ...moved, id: id(9), part_bin_id: id(3) };
  const review = moveReview(
    {
      ...preview,
      work_orders: [
        ...preview.work_orders.filter((j) => j.id !== to.id),
        job(6, true, [other, moved]),
      ],
    },
    part,
    from.id,
    line.id,
    to.id,
    id(7),
  );
  assert.equal(review?.to.after.covered, 2);
});
