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

test("submitting offline saves the report before its photos in one batch", (t) => {
  const store = DeviceStore.open(nodeSqliteDriver(":memory:"), () => false);
  t.after(() => store.close());
  const id = randomUUID();
  store.saveRequest(
    site,
    id,
    [
      {
        path: "/phone/submitted.jpg",
        fields: {
          kind: "photo",
          mime_type: "image/jpeg",
          byte_size: 64,
          part_size: 64,
          part_count: 1,
          duration_ms: null,
          digest: "digest",
        },
      },
    ],
    fields,
  );

  const changes = store.outbox().map(({ change }) => change);
  assert.deepEqual(
    changes.map(({ table }) => table),
    ["request", "media"],
  );
  assert.equal(changes[0]?.record_id, id);
  assert.equal(changes[0]?.made_offline, true);
  assert.equal(changes[1]?.fields.request_id, id);
});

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

test("an online report keeps unverified photo copies after access is lost", async (t) => {
  const store = DeviceStore.open(nodeSqliteDriver(":memory:"), () => false);
  t.after(() => store.close());
  const id = randomUUID();
  const path = "/phone/original.jpg";
  const photo = {
    id: randomUUID(),
    path,
    fields: {
      kind: "photo" as const,
      mime_type: "image/jpeg",
      byte_size: 64,
      part_size: 64,
      part_count: 1,
      duration_ms: null,
      digest: "digest",
    },
  };
  store.applyPull({ sites: [site, otherSite], pages: [] });
  store.keepRequestCopy(site, id, fields, [photo]);
  assert.deepEqual(store.outbox(), []);
  assert.deepEqual(queuedRequests(store, site, members)[0]?.copyPaths, [path]);
  store.requestCopyReceived(id);
  store.applyPull({
    sites: [site, otherSite],
    pages: [
      {
        site_id: site,
        cursor: "received",
        more: false,
        rows: [
          {
            table: "request",
            row: { id, version: 1, field_versions: {}, description },
          },
          {
            table: "media",
            row: {
              id: photo.id,
              version: 1,
              field_versions: {},
              request_id: id,
              kind: "photo",
            },
          },
        ],
      },
    ],
  });
  assert.deepEqual(queuedRequests(store, site, members), []);
  assert.equal(store.mediaToUpload()[0]?.media_id, photo.id);
  store.applyPull({ sites: [otherSite], pages: [] });
  const copy = queuedRequests(store, otherSite, new Set([otherSite]))[0];
  assert.ok(copy);
  assert.equal(copy.id, id);
  assert.equal(copy.description, description);
  assert.equal(copy.sync, "needs_review");
  assert.deepEqual(copy.copyPaths, [path]);
  assert.deepEqual(store.mediaToUpload(), []);
  discardQueuedRequest(store, copy);
  const deleted: string[] = [];
  await pruneVerifiedFiles(store, async (file) => {
    deleted.push(file);
  });
  assert.deepEqual(deleted, [path]);
  assert.deepEqual(queuedRequests(store, otherSite, new Set([otherSite])), []);
});

test("a lost online answer queues the same photo ID with the offline report", (t) => {
  const store = DeviceStore.open(nodeSqliteDriver(":memory:"), () => true);
  t.after(() => store.close());
  const id = randomUUID();
  const photo = {
    id: randomUUID(),
    path: "/phone/awaiting.jpg",
    fields: {
      kind: "photo" as const,
      mime_type: "image/jpeg",
      byte_size: 64,
      part_size: 64,
      part_count: 1,
      duration_ms: null,
      digest: "digest",
    },
  };
  store.keepRequestCopy(site, id, fields, [photo]);
  store.saveRequest(site, id, [photo], fields);
  assert.deepEqual(store.requestCopies(), []);
  assert.deepEqual(
    store.outbox().map(({ change }) => change.record_id),
    [id, photo.id],
  );
  assert.equal(store.mediaOn("request", id)[0]?.path, photo.path);
});
