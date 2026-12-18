import assert from "node:assert/strict";
import test from "node:test";
import type { SerialSpare } from "@hum/session";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import { serialSparesDevice } from "../src/parts/serial-spares-device.ts";

test("a cached, eligible inspection queues once as offline; release never queues", (t) => {
  const store = DeviceStore.open(nodeSqliteDriver(":memory:"), () => true);
  t.after(() => store.close());
  const site = "00000000-0000-4000-8000-000000000001";
  const cycle = "00000000-0000-4000-8000-000000000002";
  const id = "00000000-0000-4000-8000-000000000003";
  const part = "00000000-0000-4000-8000-000000000004";
  let writes = 0;
  const device = serialSparesDevice({
    store: () => store,
    onWrite: () => {
      writes++;
    },
  });
  const spare: SerialSpare = {
    cycle: { id: cycle, serial_number: "EX-001" },
    state: { kind: "awaiting_inspection" },
    eligibility: { inspect: true, release: false },
    inspection_pending: false,
    inspector: null,
    repair_order: null,
    return_bin: "A",
    projected_available: 1,
  };
  const inspect = { id, kind: "inspect", outcome: "pass" } as const;
  assert.equal(device.queue(site, part, cycle, inspect), false);
  device.save(site, part, { tracked: true, spares: [spare] });
  assert.equal(
    device.queue(site, part, cycle, { id, kind: "release", inspection_id: id }),
    false,
  );
  assert.equal(device.queue(site, part, cycle, inspect), true);
  assert.equal(device.pending(site, cycle), true);
  assert.equal(device.queue(site, part, cycle, inspect), false);
  assert.equal(writes, 1);
  const changes = store.outbox().map(({ change }) => change);
  assert.equal(changes.length, 1);
  assert.equal(changes[0]?.record_id, id);
  assert.equal(changes[0]?.made_offline, true);
  assert.deepEqual(changes[0]?.fields, { cycle_id: cycle, outcome: "pass" });
});
