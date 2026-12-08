import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { labelToken } from "@hum/session";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import {
  discardQueuedRequest,
  queuedRequests,
} from "../src/requests/offline.ts";

const site = randomUUID();
const otherSite = randomUUID();
const members = new Set([site, otherSite]);
const label = { kind: "asset", id: randomUUID() } as const;
const description = "The guard is loose";
const fields = { label_token: labelToken(label), description };

test("shows a saved report until Hum's copy reaches the phone", (t) => {
  const store = DeviceStore.open(nodeSqliteDriver(":memory:"), () => true);
  t.after(() => store.close());
  store.applyPull({ sites: [site, otherSite], pages: [] });
  store.create("request", otherSite, fields);
  const { change_id, record_id } = store.create("request", site, fields);

  const visible = queuedRequests(store, site, members);
  assert.equal(visible.length, 1);
  assert.equal(visible[0]?.id, record_id);
  assert.deepEqual(visible[0]?.label, label);
  assert.equal(visible[0]?.description, description);
  assert.equal(visible[0]?.sync, "saved_on_device");
  assert.equal(
    store.outbox().find(({ change }) => change.change_id === change_id)?.change
      .made_offline,
    true,
  );

  store.applyReceipts([
    {
      change_id,
      outcome: "applied",
      record_version: 1,
      field_versions: {},
      conflicts: [],
    },
  ]);
  assert.equal(queuedRequests(store, site, members)[0]?.id, record_id);
  store.applyPull({
    sites: [site, otherSite],
    pages: [
      {
        site_id: site,
        cursor: "current",
        more: false,
        rows: [
          {
            table: "request",
            row: { id: record_id, version: 1, field_versions: {}, description },
          },
        ],
      },
    ],
  });
  assert.deepEqual(queuedRequests(store, site, members), []);
});

test("an offline refusal keeps the report until its sender discards it", (t) => {
  const store = DeviceStore.open(nodeSqliteDriver(":memory:"), () => true);
  t.after(() => store.close());
  const { change_id, record_id } = store.create("request", site, fields);
  store.create("media", site, { kind: "photo", request_id: record_id });
  store.applyReceipts([
    {
      change_id,
      outcome: "refused",
      reason: "invalid",
      detail: "request_paused",
    },
  ]);
  const request = queuedRequests(store, site, members)[0];
  assert.ok(request);
  assert.equal(request.sync, "needs_review");
  assert.equal(request.description, description);
  assert.equal(request.refusal?.detail, "request_paused");

  discardQueuedRequest(store, request);
  assert.deepEqual(queuedRequests(store, site, members), []);
  assert.deepEqual(store.notApplied(), []);
  assert.equal(
    store.outbox().some(({ change }) => change.table === "media"),
    false,
  );
});

test("losing a site keeps a refused report and its photos visible until discard", (t) => {
  const store = DeviceStore.open(nodeSqliteDriver(":memory:"), () => true);
  t.after(() => store.close());
  store.applyPull({ sites: [site, otherSite], pages: [] });
  const report = store.create("request", site, fields);
  const photo = store.create("media", site, {
    kind: "photo",
    request_id: report.record_id,
  });
  store.applyReceipts(
    [report, photo].map(({ change_id }) => ({
      change_id,
      outcome: "refused",
      reason: "not_a_member",
    })),
  );
  store.applyPull({ sites: [otherSite], pages: [] });

  const memberSites = new Set([otherSite]);
  const request = queuedRequests(store, otherSite, memberSites)[0];
  assert.ok(request);
  assert.equal(request.formerSite, true);
  assert.equal(request.description, description);
  assert.equal(store.notApplied().length, 2);

  discardQueuedRequest(store, request);
  assert.deepEqual(queuedRequests(store, otherSite, memberSites), []);
  assert.deepEqual(store.notApplied(), []);
});
