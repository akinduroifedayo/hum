import assert from "node:assert/strict";
import test from "node:test";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import { fixturePick } from "../../../packages/session/test/part-kit-fixture.ts";
import { id } from "../../../packages/session/test/reservation-fixture.ts";
import {
  hasQueuedKit,
  queuePartKit,
} from "../src/work-orders/part-kit-queue.ts";

test("offline kit commands keep their ID and payload without changing confirmed stock", () => {
  const store = DeviceStore.open(nodeSqliteDriver(":memory:"), () => true);
  const orderId = id(1);
  const siteId = id(2);
  const putOrder = (status: string, version: number) =>
    store.applyPull({
      sites: [siteId],
      pages: [
        {
          site_id: siteId,
          cursor: String(version),
          more: false,
          rows: [
            {
              table: "work_order",
              row: {
                id: orderId,
                site_id: siteId,
                status,
                version,
                field_versions: {},
                deleted_at: null,
              },
            },
          ],
        },
      ],
    });
  try {
    putOrder("scheduled", 2);
    const before = store.record("work_order", orderId);
    assert.equal(queuePartKit(store, orderId, fixturePick), true);
    assert.equal(hasQueuedKit(store, orderId), true);
    assert.equal(queuePartKit(store, orderId, fixturePick), false);
    assert.equal(
      queuePartKit(store, orderId, { kind: "mark_part_kit_ready" }),
      false,
    );
    const [entry] = store.commandsShown("work_order");
    assert.ok(entry);
    assert.equal(entry.op, "command");
    assert.equal(entry.made_offline, true);
    assert.deepEqual(entry.fields, fixturePick);
    assert.deepEqual(store.record("work_order", orderId), before);

    store.queueSaved();
    assert.equal(
      store.commandsShown("work_order")[0]?.change_id,
      entry.change_id,
    );
    assert.deepEqual(store.commandsShown("work_order")[0]?.fields, fixturePick);
  } finally {
    store.close();
  }
});

test("offline sign-off respects the synced status and preserves the consolidation spot", () => {
  const store = DeviceStore.open(nodeSqliteDriver(":memory:"), () => true);
  const siteId = id(2);
  const ready = {
    kind: "mark_part_kit_ready",
    staging_spot: "Bench 4",
  } as const;
  try {
    store.applyPull({
      sites: [siteId],
      pages: [
        {
          site_id: siteId,
          cursor: "1",
          more: false,
          rows: ["closed", "cancelled", "complete"].map((status, i) => ({
            table: "work_order",
            row: {
              id: id(i + 4),
              site_id: siteId,
              status,
              version: 2,
              field_versions: {},
              deleted_at: null,
            },
          })),
        },
      ],
    });
    assert.equal(queuePartKit(store, id(4), ready), false);
    assert.equal(queuePartKit(store, id(5), ready), false);
    assert.equal(queuePartKit(store, id(6), ready), true);
    assert.deepEqual(store.commandsShown("work_order")[0]?.fields, ready);
  } finally {
    store.close();
  }
});
