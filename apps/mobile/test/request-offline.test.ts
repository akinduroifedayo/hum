import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { labelToken, type NewRequest } from "@hum/session";
import { DeviceStore, pruneVerifiedFiles } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import {
  discardQueuedRequest,
  queuedRequests,
  resumeRequestSends,
} from "../src/requests/offline.ts";
import { requesterReportApi } from "../src/requests/report-api.ts";
import { RETRY_MS } from "../src/sync/lane.ts";

const sender = randomUUID();
const site = randomUUID();
const otherSite = randomUUID();
const members = new Set([site, otherSite]);
const label = { kind: "asset", id: randomUUID() } as const;
const description = "The guard is loose";
const fields = { label_token: labelToken(label), description };
const unexpectedCall = (): never => assert.fail("Unexpected send or sync");

function savedPhone(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "hum-request-"));
  const open = () => {
    const db = nodeSqliteDriver(join(dir, "phone.sqlite"));
    return { db, store: DeviceStore.open(db) };
  };
  let phone = open();
  t.after(() => {
    phone.store.close();
    rmSync(dir, { recursive: true });
  });
  return {
    ...phone,
    reopen() {
      phone.store.close();
      phone = open();
      return phone;
    },
  };
}

function originalPhoto(byteSize = 65, partSize = 65536) {
  const id = randomUUID();
  return {
    id,
    path: `/phone/${id}.jpg`,
    fields: {
      kind: "photo" as const,
      mime_type: "image/jpeg",
      duration_ms: null,
      byte_size: byteSize,
      part_size: partSize,
      part_count: 1,
      digest: id.replaceAll("-", "").repeat(2),
    },
  };
}

test("a restored report keeps Discard until its remaining photo verifies (#1487)", (t) => {
  const store = DeviceStore.open(nodeSqliteDriver(":memory:"), () => true);
  t.after(() => store.close());
  store.beginSession("first");
  const id = randomUUID();
  const photo = originalPhoto(64, 64);
  store.saveRequest(site, id, [photo], fields);
  store.applyReceipts(
    store
      .outbox()
      .map(({ change }) => ({
        change_id: change.change_id,
        outcome: "applied",
        record_version: 1,
        field_versions: {},
        conflicts: [],
      })),
  );
  store.beginSession("restored");
  assert.deepEqual(store.requestCopies()[0]?.paths, [photo.path]);
  store.applyPull({ sites: [otherSite], pages: [] });
  const copy = queuedRequests(store, otherSite, new Set([otherSite]))[0];
  assert.ok(copy);
  assert.equal(copy.id, id);
  discardQueuedRequest(store, copy);
  assert.deepEqual(store.requestCopies(), []);
  assert.deepEqual(store.unansweredChanges(10), []);
});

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

test("an accepted photo does not block discard of a refused report (#606)", (t) => {
  const store = DeviceStore.open(nodeSqliteDriver(":memory:"), () => true);
  t.after(() => store.close());
  const report = store.create("request", site, fields);
  const photo = store.create("media", site, {
    kind: "photo",
    request_id: report.record_id,
  });
  store.applyReceipts([
    { change_id: report.change_id, outcome: "refused", reason: "not_allowed" },
    {
      change_id: photo.change_id,
      outcome: "applied",
      record_version: 1,
      field_versions: {},
      conflicts: [],
    },
  ]);
  const request = queuedRequests(store, site, members)[0];
  assert.ok(request);

  assert.equal(discardQueuedRequest(store, request), true);
  assert.deepEqual(queuedRequests(store, site, members), []);
  assert.equal(
    store.outbox().find(({ change }) => change.change_id === photo.change_id)
      ?.state,
    "sent",
  );
});

test("a photo still being sent stops a kept copy's discard too (#606)", (t) => {
  const store = DeviceStore.open(nodeSqliteDriver(":memory:"), () => true);
  t.after(() => store.close());
  store.applyPull({ sites: [site, otherSite], pages: [] });
  const photo = originalPhoto(64, 64);
  store.saveRequest(site, randomUUID(), [photo], fields);
  const [report, media] = store.outbox().map(({ change }) => change);
  if (!report || !media) return assert.fail("Expected a report and a photo");
  store.applyReceipts([
    {
      change_id: report.change_id,
      outcome: "applied",
      record_version: 1,
      field_versions: {},
      conflicts: [],
    },
  ]);
  store.applyPull({ sites: [otherSite], pages: [] });
  const memberSites = new Set([otherSite]);
  store.markUploading([media.change_id]);
  const copy = queuedRequests(store, otherSite, memberSites)[0];
  assert.ok(copy?.copyPaths);

  assert.equal(discardQueuedRequest(store, copy), false);
  assert.deepEqual(
    queuedRequests(store, otherSite, memberSites)[0]?.copyPaths,
    [photo.path],
  );
  assert.equal(store.mediaOn("request", report.record_id)[0]?.path, photo.path);
  assert.deepEqual(
    store.outbox().map(({ change }) => change.change_id),
    [media.change_id],
  );

  store.markQueued([media.change_id]);
  const again = queuedRequests(store, otherSite, memberSites)[0];
  assert.ok(again);
  assert.equal(discardQueuedRequest(store, again), true);
  assert.deepEqual(queuedRequests(store, otherSite, memberSites), []);
  assert.deepEqual(store.outbox(), []);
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
  store.interruptedRequestIds(sender);
  const path = "/phone/original.jpg";
  const verified = originalPhoto();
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
  store.keepRequestCopy(site, id, fields, [photo, verified]);
  assert.deepEqual(store.outbox(), []);
  assert.deepEqual(queuedRequests(store, site, members)[0]?.copyPaths, [
    path,
    verified.path,
  ]);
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
            row: {
              id,
              version: 1,
              field_versions: {},
              description,
              created_by: sender,
            },
          },
          {
            table: "media",
            row: {
              id: verified.id,
              version: 2,
              field_versions: {},
              request_id: id,
              ...verified.fields,
              verified_at: "2026-12-08T16:40:00Z",
            },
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
  assert.deepEqual(deleted, [verified.path, path]);
  assert.deepEqual(queuedRequests(store, otherSite, new Set([otherSite])), []);
});

for (const order of [
  "photo details accepted",
  "Hum's copy pulled first",
  "photo details still queued",
] as const)
  test(`an accepted offline report keeps its unsent photo after access is lost: ${order}`, async (t) => {
    const store = DeviceStore.open(nodeSqliteDriver(":memory:"), () => true);
    t.after(() => store.close());
    store.applyPull({ sites: [site, otherSite], pages: [] });
    const photo = originalPhoto(64, 64);
    store.saveRequest(site, randomUUID(), [photo], fields);
    const [report, media] = store.outbox().map(({ change }) => change);
    assert.equal(report?.table, "request");
    assert.equal(media?.table, "media");
    if (!report || !media) return;
    const accepted =
      order === "photo details still queued" ? [report] : [report, media];
    store.applyReceipts(
      accepted.map(({ change_id }) => ({
        change_id,
        outcome: "applied" as const,
        record_version: 1,
        field_versions: {},
        conflicts: [],
      })),
    );
    assert.equal(queuedRequests(store, site, members).length, 1);
    if (order === "Hum's copy pulled first")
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
                row: {
                  id: report.record_id,
                  version: 1,
                  field_versions: {},
                  description,
                  created_by: sender,
                },
              },
              {
                table: "media",
                row: {
                  id: media.record_id,
                  version: 1,
                  field_versions: {},
                  request_id: report.record_id,
                  kind: "photo",
                },
              },
            ],
          },
        ],
      });
    store.applyPull({ sites: [otherSite], pages: [] });

    const memberSites = new Set([otherSite]);
    const copy = queuedRequests(store, otherSite, memberSites)[0];
    assert.ok(copy);
    assert.equal(copy.id, report.record_id);
    assert.equal(copy.description, description);
    assert.equal(copy.formerSite, true);
    assert.equal(copy.sync, "needs_review");
    assert.deepEqual(copy.copyPaths, [photo.path]);
    assert.deepEqual(store.mediaToUpload(), []);

    discardQueuedRequest(store, copy);
    assert.deepEqual(
      store.outbox().filter(({ change }) => change.table === "media"),
      [],
    );
    const deleted: string[] = [];
    await pruneVerifiedFiles(store, async (file) => {
      deleted.push(file);
    });
    assert.deepEqual(deleted, [photo.path]);
    assert.deepEqual(queuedRequests(store, otherSite, memberSites), []);
  });

test("converting a saved copy to an offline report preserves its photo ID", (t) => {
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

test("restart before POST replays the original online submission once and leaves a running form alone", async (t) => {
  const phone = savedPhone(t);
  const id = randomUUID();
  const photos = [originalPhoto(), originalPhoto(96, 131072)];
  phone.store.keepRequestCopy(site, id, fields, photos);
  // Reopen the schema shipped before the phone kept explicit original-photo IDs.
  phone.db.exec(
    "ALTER TABLE request_copy DROP COLUMN photo_ids; ALTER TABLE request_copy DROP COLUMN refusal;",
  );
  const { store } = phone.reopen();
  const calls: { url: string; token: string | null; body: NewRequest }[] = [];
  const response = Promise.withResolvers<Response>();
  const server = "https://hum.example";
  const api = requesterReportApi(server, "test-session", {
    fetch: async (url, init) => {
      calls.push({
        url,
        token: new Headers(init.headers).get("authorization"),
        body: JSON.parse(String(init.body)),
      });
      return response.promise;
    },
  });
  const sync = t.mock.fn();
  const resumed = resumeRequestSends(
    store,
    sender,
    api.send,
    sync,
    unexpectedCall,
  );
  const live = randomUUID();
  store.keepRequestCopy(site, live, fields, []);
  store.applyPull({ sites: [site], pages: [] });
  const sending = resumed.afterSync();
  await resumed.afterSync();
  const originals = photos.map(
    ({ id, fields: { byte_size, part_size, digest } }) => ({
      id,
      byte_size,
      part_size,
      digest,
    }),
  );
  assert.deepEqual(calls, [
    {
      url: `${server}/api/requester/requests`,
      token: "Bearer test-session",
      body: { id, label: fields.label_token, description, photos: originals },
    },
  ]);
  response.resolve(
    Response.json({
      token: "a".repeat(22),
      photos: originals.map(({ id }) => ({
        id,
        received: [],
        verified_at: null,
      })),
    }),
  );
  await sending;
  await resumed.afterSync();
  assert.equal(calls.length, 1);
  assert.equal(sync.mock.callCount(), 1);
  assert.equal(store.pendingRequest(id), undefined);
  assert.ok(store.pendingRequest(live));
  assert.deepEqual(store.outbox(), []);
  resumed.stop();
});

test("restart after commit settles from pull and erases the description once the last photo verifies", async (t) => {
  const phone = savedPhone(t);
  const id = randomUUID();
  const textOnly = randomUUID();
  const photos = [originalPhoto(), originalPhoto()] as const;
  phone.store.keepRequestCopy(site, id, fields, photos);
  phone.store.keepRequestCopy(site, textOnly, fields, []);
  const { store, db } = phone.reopen();
  const resumed = resumeRequestSends(
    store,
    sender,
    unexpectedCall,
    unexpectedCall,
    unexpectedCall,
  );
  store.applyPull({
    sites: [site],
    pages: [
      {
        site_id: site,
        cursor: "committed",
        more: false,
        rows: [
          ...[id, textOnly].map((id) => ({
            table: "request",
            row: {
              id,
              version: 2,
              field_versions: {},
              description: "Edited after sending",
              created_by: sender,
            },
          })),
          ...photos.map((photo) => ({
            table: "media",
            row: {
              id: photo.id,
              request_id: id,
              version: 1,
              field_versions: {},
              ...photo.fields,
            },
          })),
        ],
      },
    ],
  });
  await resumed.afterSync();
  assert.equal(
    db.get("SELECT 1 FROM request_copy WHERE id = ?", [textOnly]),
    undefined,
  );
  assert.deepEqual(
    store.mediaToUpload().map((file) => file.media_id),
    photos.map((photo) => photo.id),
  );
  // A photo the sender adds later has its own upload and does not keep the submitted text.
  store.attachMedia({
    ...originalPhoto(),
    recordTable: "request",
    recordId: id,
    siteId: site,
  });
  store.mediaAnswered(photos[0].id, { received: 1, verified: true });
  const removed: string[] = [];
  const remove = async (path: string) => {
    removed.push(path);
  };
  await pruneVerifiedFiles(store, remove);
  assert.deepEqual(
    store.requestCopies().map((copy) => copy.paths),
    [[photos[1].path]],
  );
  store.mediaAnswered(photos[1].id, { received: 1, verified: true });
  await pruneVerifiedFiles(store, remove);
  assert.deepEqual(
    removed,
    photos.map((photo) => photo.path),
  );
  assert.equal(
    db.get("SELECT 1 FROM request_copy WHERE id = ?", [id]),
    undefined,
  );
  resumed.stop();
});

test("a refusal on recovery stays visible across restarts without retrying or entering the offline outbox", async (t) => {
  const phone = savedPhone(t);
  const id = randomUUID();
  phone.store.keepRequestCopy(site, id, fields, []);
  const { store } = phone.reopen();
  const send = t.mock.fn(async () => ({
    kind: "refused" as const,
    error: {
      error: "device_limit" as const,
      limit: 5,
      free_at: "2026-12-08T16:45:00Z",
    },
  }));
  const resumed = resumeRequestSends(
    store,
    sender,
    send,
    () => {},
    unexpectedCall,
  );
  await resumed.afterSync();
  await resumed.afterSync();
  assert.equal(send.mock.callCount(), 1);
  resumed.stop();
  const next = phone.reopen().store;
  const restarted = resumeRequestSends(
    next,
    sender,
    unexpectedCall,
    unexpectedCall,
    unexpectedCall,
  );
  await restarted.afterSync();
  const draft = queuedRequests(next, site, members)[0];
  assert.ok(draft);
  assert.equal(draft.sync, "needs_review");
  assert.equal(draft.description, description);
  assert.equal(draft.refusal?.detail, "device_limit");
  assert.deepEqual(next.outbox(), []);
  discardQueuedRequest(next, draft);
  assert.deepEqual(next.requestCopies(), []);
  restarted.stop();
});

test("an ambiguous live POST hands off its copy and teardown ignores a late retry answer", async (t) => {
  const phone = savedPhone(t);
  const { store } = phone;
  const reply = Promise.withResolvers<Response>();
  const signals: (AbortSignal | null | undefined)[] = [];
  const api = requesterReportApi("https://hum.example", "test-session", {
    fetch: async (_url, init) => {
      signals.push(init.signal);
      return signals.length === 1
        ? new Response(null, { status: 503 })
        : reply.promise;
    },
  });
  const resumed = resumeRequestSends(
    store,
    sender,
    api.send,
    unexpectedCall,
    unexpectedCall,
  );
  const id = randomUUID();
  store.keepRequestCopy(site, id, fields, [originalPhoto()]);
  await resumed.afterSync();
  assert.equal(signals.length, 0);
  const report = store.pendingRequest(id);
  assert.ok(report);
  assert.deepEqual(await resumed.postCopy(report), { kind: "unreachable" });
  assert.deepEqual(store.outbox(), []);
  const sending = resumed.afterSync();
  resumed.stop();
  assert.equal(signals[1]?.aborted, true);
  const next = phone.reopen().store;
  reply.resolve(Response.json({ error: "paused" }, { status: 409 }));
  await sending;
  assert.ok(next.pendingRequest(id));
  assert.deepEqual(next.outbox(), []);
});

test("a repeated unknown answer waits for the retry interval and retirement clears the timer", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const phone = savedPhone(t);
  phone.store.keepRequestCopy(site, randomUUID(), fields, []);
  const store = phone.reopen().store;
  const send = t.mock.fn(async () => ({ kind: "unreachable" as const }));
  const sync = t.mock.fn();
  const reports = resumeRequestSends(store, sender, send, sync, unexpectedCall);
  await reports.afterSync();
  await reports.afterSync();
  assert.equal(send.mock.callCount(), 1);
  assert.equal(sync.mock.callCount(), 0);
  t.mock.timers.tick(RETRY_MS);
  assert.equal(sync.mock.callCount(), 1);
  await reports.afterSync();
  assert.equal(send.mock.callCount(), 2);
  reports.stop();
  t.mock.timers.tick(RETRY_MS);
  assert.equal(sync.mock.callCount(), 1);
});
