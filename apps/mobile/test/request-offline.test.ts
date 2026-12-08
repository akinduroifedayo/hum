import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { labelToken } from "@hum/session";
import { DeviceStore, pruneVerifiedFiles } from "@hum/sync/device";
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

test("a photo still being sent stops the discard; the report and photo stay (#606)", (t) => {
  const store = DeviceStore.open(nodeSqliteDriver(":memory:"), () => true);
  t.after(() => store.close());
  const report = store.create("request", site, fields);
  const sent = store.create("media", site, {
    kind: "photo",
    request_id: report.record_id,
  });
  const waiting = store.create("media", site, {
    kind: "photo",
    request_id: report.record_id,
  });
  store.applyReceipts([
    {
      change_id: report.change_id,
      outcome: "refused",
      reason: "invalid",
      detail: "request_paused",
    },
  ]);
  store.markUploading([sent.change_id]);
  const request = queuedRequests(store, site, members)[0];
  assert.ok(request);

  assert.equal(discardQueuedRequest(store, request), false);
  assert.equal(queuedRequests(store, site, members)[0]?.id, report.record_id);
  assert.deepEqual(
    store.notApplied().map(({ change }) => change.change_id),
    [report.change_id],
  );
  assert.deepEqual(
    store
      .outbox()
      .filter(({ change }) => change.table === "media")
      .map(({ change }) => change.change_id)
      .sort(),
    [sent.change_id, waiting.change_id].sort(),
  );

  store.markQueued([sent.change_id]);
  const again = queuedRequests(store, site, members)[0];
  assert.ok(again);
  assert.equal(discardQueuedRequest(store, again), true);
  assert.deepEqual(queuedRequests(store, site, members), []);
  assert.equal(
    store.outbox().some(({ change }) => change.table === "media"),
    false,
  );
});

test("losing the last site keeps a report until discard, then deletes its photo copy", async (t) => {
  const store = DeviceStore.open(nodeSqliteDriver(":memory:"), () => true);
  t.after(() => store.close());
  store.applyPull({ sites: [site, otherSite], pages: [] });
  const report = store.create("request", site, fields);
  const path = "/phone/report.jpg";
  const photo = store.attachMedia({
    recordTable: "request",
    recordId: report.record_id,
    siteId: site,
    path,
    fields: {
      kind: "photo",
      mime_type: "image/jpeg",
      byte_size: 64,
      part_size: 64,
      part_count: 1,
      duration_ms: null,
      digest: "digest",
    },
  });
  store.applyReceipts(
    [report, photo].map(({ change_id }) => ({
      change_id,
      outcome: "refused",
      reason: "not_a_member",
    })),
  );
  store.applyPull({ sites: [], pages: [] });

  const memberSites = new Set<string>();
  const request = queuedRequests(store, null, memberSites)[0];
  assert.ok(request);
  assert.equal(request.formerSite, true);
  assert.equal(request.description, description);
  assert.equal(store.notApplied().length, 2);
  assert.equal(store.mediaOn("request", report.record_id)[0]?.path, path);

  discardQueuedRequest(store, request);
  assert.deepEqual(queuedRequests(store, null, memberSites), []);
  assert.deepEqual(store.notApplied(), []);
  const copies: string[] = [];
  await pruneVerifiedFiles(store, async (copy) => {
    copies.push(copy);
  });
  assert.deepEqual(copies, [path]);
  assert.deepEqual(store.discardedReportCopies(), []);
});
