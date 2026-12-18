import assert from "node:assert/strict";
import { test } from "node:test";
import {
  phoneMovementSnapshot,
  queuePartMovement,
} from "../src/parts/part-issue-queue.ts";

type Store = Parameters<typeof queuePartMovement>[0];
type Row = NonNullable<ReturnType<Store["record"]>>;

function memoryStore() {
  const records: Row[] = [
    {
      table: "work_order",
      site_id: "site",
      id: "job",
      version: 1,
      data: { status: "in_progress" },
      field_versions: { status: 3 },
    },
    {
      table: "part_bin",
      site_id: "site",
      id: "bin",
      version: 1,
      data: { part_id: "seal" },
      field_versions: {},
    },
  ];
  const store: Store = {
    outbox: () => [],
    record: (table, id) =>
      records.find((record) => record.id === id && record.table === table),
    create(table, site_id, data, _nameplate, id) {
      assert.ok(id);
      records.push({
        table,
        site_id,
        data,
        id,
        version: 0,
        field_versions: {},
      });
      return { change_id: `change-${id}`, record_id: id };
    },
    confirmedRecords: (table) =>
      records.filter((record) => record.table === table && record.version > 0),
    recordsWithSync: (table) =>
      records
        .filter((record) => record.table === table)
        .map((record) => ({
          record,
          sync: record.version > 0 ? "synced" : "saved_on_device",
          refusal: null,
          media: null,
        })),
  };
  return { records, store };
}

test("queues one movement under its own ID and leaves a cross-site job untouched", () => {
  const { store } = memoryStore();
  const intent = {
    kind: "issue" as const,
    input: {
      id: "movement",
      part_bin_id: "bin",
      quantity: 0.5,
      work_order_id: "job",
      checkpoint_id: "stop",
      seen_on_hand: 0,
    },
  };
  assert.equal(queuePartMovement(store, "other-site", intent), false);
  assert.equal(queuePartMovement(store, "site", intent), true);
  assert.equal(queuePartMovement(store, "site", intent), false);
  assert.deepEqual(store.record("part_movement", "movement")?.data, {
    part_bin_id: "bin",
    quantity: 0.5,
    work_order_id: "job",
    checkpoint_id: "stop",
    seen_on_hand: 0,
  });
  assert.equal(
    phoneMovementSnapshot(store, "site", { part_id: "seal" }).pending.length,
    1,
  );
  assert.equal(
    phoneMovementSnapshot(store, "other-site", {}).pending.length,
    0,
  );
});

test("queues the original return ID and recomputes balances from confirmed pull rows", () => {
  const { store, records } = memoryStore();
  const original: Row = {
    table: "part_movement",
    site_id: "site",
    id: "issue",
    version: 1,
    field_versions: {},
    data: {
      part_id: "seal",
      part_bin_id: "bin",
      quantity: 2,
      issue_id: null,
      work_order_id: "job",
      checkpoint_id: null,
      asset_id: "pump",
      location_id: "hall",
      cost_centre: null,
      reason: null,
      currency: "USD",
      unit_cost: "3.0000",
      amount: "6.0000",
      no_cost: false,
      pending: false,
      made_at: "2026-12-04T09:00:00Z",
      created_at: "2026-12-04T09:00:00Z",
      created_by: "tech",
    },
  };
  records.push(original);
  const intent = {
    kind: "return" as const,
    issueId: "issue",
    input: { id: "credit", quantity: 0.5, seen_returned: 0 },
  };
  assert.equal(queuePartMovement(store, "other-site", intent), false);
  assert.equal(queuePartMovement(store, "site", intent), true);
  assert.deepEqual(store.record("part_movement", "credit")?.data, {
    issue_id: "issue",
    quantity: 0.5,
    seen_returned: 0,
  });
  const sent = phoneMovementSnapshot(store, "site", { work_order_id: "job" });
  assert.equal(sent.pending[0]?.issueId, "issue");
  assert.equal(sent.issues[0]?.remaining_quantity, 2);
  records.splice(
    records.findIndex(({ id }) => id === "credit"),
    1,
    {
      ...original,
      id: "credit",
      data: {
        ...original.data,
        issue_id: "issue",
        quantity: 0.5,
        amount: "1.5000",
      },
    },
  );
  const pulled = phoneMovementSnapshot(store, "site", { work_order_id: "job" });
  assert.equal(pulled.pending.length, 0);
  assert.equal(pulled.issues[0]?.remaining_quantity, 1.5);
  assert.equal(pulled.issues[0]?.amount, "6.0000");
});

test("returns queued stock on the same disconnected phone before any price is known", () => {
  const { store } = memoryStore();
  const scope = { work_order_id: "job" };
  assert.ok(
    queuePartMovement(store, "site", {
      kind: "issue",
      input: {
        id: "issue",
        part_bin_id: "bin",
        quantity: 2,
        work_order_id: "job",
      },
    }),
  );
  const before = phoneMovementSnapshot(store, "site", scope);
  assert.equal(before.queuedIssues[0]?.remaining_quantity, 2);
  assert.equal(before.issues.length, 0);
  assert.ok(
    queuePartMovement(store, "site", {
      kind: "return",
      issueId: "issue",
      input: { id: "return", quantity: 1, seen_returned: 0 },
    }),
  );
  assert.equal(
    phoneMovementSnapshot(store, "site", scope).pending[1]?.issueId,
    "issue",
  );
});
