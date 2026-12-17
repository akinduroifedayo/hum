import assert from "node:assert/strict";
import { test } from "node:test";
import { parseOpeningBalanceActivity as read } from "../src/opening-balance-activity.ts";

const first = {
  id: "row-1",
  part_id: "seal",
  batch_id: "first",
  currency: "USD",
  created_at: "2026-12-10T09:00:00.000Z",
  storeroom_id: "main",
  storeroom_name: "Main",
  bin_id: "bin-1",
  bin_name: "A1",
  quantity: 2,
  unit_cost: 5,
  total_value: 10,
};

const second = {
  ...first,
  id: "row-2",
  bin_id: "bin-2",
  bin_name: "A2",
  quantity: 3,
  unit_cost: 10,
  total_value: 30,
};

function answer(entries: unknown[]) {
  return {
    site_id: "north",
    site_summary: { entry_count: entries.length },
    parts: [{ stock_value: 100, average_cost: 20, opening_value: 60 }],
    entries,
  };
}

test("each posting retains the opening amounts through that batch and the individual posted lines", () => {
  const later = {
    ...first,
    id: "row-3",
    batch_id: "later",
    created_at: "2026-12-11T09:00:00.000Z",
    quantity: 5,
    unit_cost: 4,
    total_value: 20,
  };
  const [newest, original] = read(
    answer([first, second, later]),
    "north",
    "seal",
  );
  assert.equal(original?.siteOpeningValue, 40);
  assert.equal(original?.averagePerStockUnit, 8);
  assert.deepEqual(original?.storerooms[0]?.bins, [
    {
      id: "bin-1",
      name: "A1",
      lines: [{ id: "row-1", quantity: 2, unitCost: 5, value: 10 }],
    },
    {
      id: "bin-2",
      name: "A2",
      lines: [{ id: "row-2", quantity: 3, unitCost: 10, value: 30 }],
    },
  ]);
  assert.equal(newest?.siteOpeningValue, 60);
  assert.equal(newest?.averagePerStockUnit, 6);
  assert.equal(newest?.storerooms[0]?.bins[0]?.lines[0]?.value, 20);
});

test("one bin keeps different posted costs, including zero, and uses recorded rounded totals", () => {
  const [batch] = read(
    answer([
      { ...first, quantity: 0.333, unit_cost: 0.3333, total_value: 0.111 },
      second,
      { ...first, id: "row-3", unit_cost: 0, total_value: 0 },
    ]),
    "north",
    "seal",
  );
  assert.equal(batch?.siteOpeningValue, 30.111);
  assert.deepEqual(
    batch?.storerooms[0]?.bins[0]?.lines.map((line) => [
      line.unitCost,
      line.value,
    ]),
    [
      [0.3333, 0.111],
      [0, 0],
    ],
  );
});

test("empty histories render no batches and incomplete or wrong-scope reads fail closed", () => {
  assert.deepEqual(read(answer([]), "north", "seal"), []);
  assert.throws(() => read(answer([first]), "south", "seal"));
  assert.throws(() => read(answer([first]), "north", "bearing"));
  assert.throws(() => read(answer([first, first]), "north", "seal"));
  assert.throws(() =>
    read(answer([{ ...first, unit_cost: null }]), "north", "seal"),
  );
  assert.throws(() =>
    read(
      { ...answer([first]), site_summary: { entry_count: 2 } },
      "north",
      "seal",
    ),
  );
});

test("a batch uses its first posting time even when bins arrive out of order", () => {
  const a = { ...first, created_at: "2026-12-17T03:12:39.572Z" };
  const b = { ...second, created_at: "2026-12-17T03:12:39.574Z" };
  for (const entries of [
    [a, b],
    [b, a],
  ]) {
    const batches = read(answer(entries), "north", "seal");
    assert.equal(batches.length, 1);
    assert.equal(batches[0]?.postedAt, a.created_at);
    assert.equal(batches[0]?.siteOpeningValue, 40);
    assert.equal(batches[0]?.averagePerStockUnit, 8);
  }
  assert.throws(() =>
    read(answer([a, { ...b, currency: "EUR" }]), "north", "seal"),
  );
});
