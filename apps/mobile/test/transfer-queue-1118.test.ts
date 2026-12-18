import assert from "node:assert/strict";
import test from "node:test";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import { transferClient } from "../../../packages/session/src/transfer-client.ts";
import { id } from "../../../packages/session/test/reservation-fixture.ts";
import { transferQueue } from "../src/parts/transfer-queue.ts";

test("offline dispatch remains a single unchanged command with no optimistic delivery", () => {
  const store = DeviceStore.open(nodeSqliteDriver(":memory:"), () => true);
  try {
    const site = id(1);
    let changed = 0;
    const queue = transferQueue(store, site, () => changed++);
    const move = transferClient(
      async () => null,
      () => id(6),
    )(site, id(2)).dispatch(id(3), id(4), id(5), 2, 5);
    assert.ok(queue.enqueue(move));
    assert.ok(!queue.enqueue(move));
    assert.equal(changed, 1);
    const [entry] = store.commandsShown("part_transfer_site");
    assert.ok(entry);
    assert.equal(entry.record_id, id(6));
    assert.equal(entry.made_offline, true);
    assert.deepEqual(entry.fields, {
      kind: "dispatch_part_transfer",
      source_part_bin_id: id(3),
      destination_site_id: id(4),
      destination_bin_id: id(5),
      quantity: 2,
      source_on_hand: 5,
    });
    store.queueSaved();
    assert.equal(
      store.commandsShown("part_transfer_site")[0]?.change_id,
      entry.change_id,
    );
    assert.ok(!store.record("part_transfer_site", id(6)));
  } finally {
    store.close();
  }
});

test("offline tracked dispatch carries the selected serials through the queue", () => {
  const store = DeviceStore.open(nodeSqliteDriver(":memory:"), () => true);
  try {
    const site = id(1);
    const queue = transferQueue(store, site, () => {});
    const move = transferClient(
      async () => null,
      () => id(6),
    )(site, id(2)).dispatch(id(3), id(4), id(5), 2, 5, [
      "SERIAL-A",
      "SERIAL-B",
    ]);
    assert.ok(queue.enqueue(move));
    const [entry] = store.commandsShown("part_transfer_site");
    assert.deepEqual(entry?.fields.serial_numbers, ["SERIAL-A", "SERIAL-B"]);
    assert.ok(!store.record("part_transfer_site", id(6)));
  } finally {
    store.close();
  }
});
