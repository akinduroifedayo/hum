import assert from "node:assert/strict";
import { it } from "node:test";
import type { Role } from "@hum/session";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import { attachTaken } from "../src/work-orders/media.ts";
import {
  addOtherCost,
  otherCostChoices,
  otherCostDraftInput,
} from "../src/work-orders/other-cost.ts";

const site = "1a200000-0000-4000-8000-000000000001";
const person = "1a200000-0000-4000-8000-000000000002";
const order = {
  id: "1a200000-0000-4000-8000-000000000003",
  site_id: site,
  status: "in_progress",
  lead_id: person,
  assignee_ids: [],
  crew_id: null,
};
const who = { id: person, roles: ["Technician"] satisfies Role[], crews: [] };
const now = "2026-12-08T12:30:00.000Z";

it("offers the site's live offline categories and queues the chosen key", (t) => {
  const store = DeviceStore.open(nodeSqliteDriver(":memory:"), () => true);
  t.after(() => store.close());
  assert.deepEqual(
    otherCostChoices(store, site).map(({ key }) => key),
    ["equipment_hire", "travel", "consumables", "other"],
  );

  store.applyPull({
    sites: [site],
    pages: [
      {
        site_id: site,
        cursor: "categories",
        more: false,
        rows: [
          {
            table: "site_other_cost_setting",
            row: {
              id: "1a200000-0000-4000-8000-000000000004",
              site_id: site,
              version: 1,
              field_versions: {},
              deleted_at: null,
              categories: [
                { key: "lift", name: "Lift hire", retired_at: null },
                { key: "parking", name: "Parking", retired_at: now },
              ],
            },
          },
        ],
      },
    ],
  });
  const choices = otherCostChoices(store, site);
  assert.deepEqual(
    choices.map(({ key, name }) => [key, name]),
    [["lift", "Lift hire"]],
  );
  assert.equal(otherCostDraftInput("Lift", "8", "parking", choices), null);
  assert.equal(
    otherCostDraftInput("Lift", "8", "equipment_hire", choices),
    null,
  );
  const input = otherCostDraftInput(" Lift hire ", "8,50", "lift", choices);
  assert.ok(input);
  assert.ok(addOtherCost(store, order, input, now, who).ok);
  const [entry] = store.outbox();
  assert.equal(entry?.state, "saved_on_device");
  assert.equal(entry.change.table, "work_order_other_cost");
  assert.equal(entry.change.made_offline, true);
  assert.deepEqual(entry.change.fields, {
    work_order_id: order.id,
    description: "Lift hire",
    amount: "8.50",
    category_key: "lift",
    receipt_media_id: null,
    recorded_at: now,
  });
});

it("queues the receipt ahead of the linked cost and stops a cancelled capture before enqueue", async (t) => {
  const store = DeviceStore.open(nodeSqliteDriver(":memory:"), () => true);
  t.after(() => store.close());
  const photo = {
    siteId: site,
    workOrderId: order.id,
    kind: "photo" as const,
    path: "receipt.jpg",
    byteSize: 3,
    durationMs: null,
  };
  const limit = {
    name: "North Plant",
    max_file_bytes: 100,
    time_zone: "America/Chicago",
  };
  let live = true;
  const cancelled = await attachTaken(
    store,
    photo,
    limit,
    async () => {
      live = false;
      return new Uint8Array([1, 2, 3]);
    },
    () => live,
  );
  assert.equal(cancelled.ok, false);
  assert.deepEqual(store.outbox(), []);

  const attached = await attachTaken(
    store,
    photo,
    limit,
    async () => new Uint8Array([1, 2, 3]),
  );
  assert.ok(attached.ok);
  const input = otherCostDraftInput(
    "Lift hire",
    "8.50",
    "equipment_hire",
    otherCostChoices(store, site),
  );
  assert.ok(input);
  const result = addOtherCost(
    store,
    order,
    { ...input, receipt_media_id: attached.media_id },
    now,
    who,
  );
  assert.ok(result.ok);
  assert.deepEqual(
    store.outbox().map(({ change }) => [change.op, change.table]),
    [
      ["create", "media"],
      ["create", "work_order_other_cost"],
    ],
  );
  const [receipt, cost] = store.outbox();
  assert.equal(receipt?.change.fields.work_order_id, order.id);
  assert.equal(cost?.change.fields.receipt_media_id, receipt?.change.record_id);
  assert.equal(store.mediaOn("work_order", order.id)[0]?.path, photo.path);
});
