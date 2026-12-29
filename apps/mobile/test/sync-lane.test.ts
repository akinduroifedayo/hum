import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { MEDIA_PART_BYTES } from "@hum/session";
import type { PushRequest, Receipt, SyncedRow } from "@hum/sync";
import { DeviceStore, httpTransport, keepForReview } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import { localEditsFor } from "../src/audit/local.ts";
import { addLocation, renameLocation } from "../src/locations/store.ts";
import { liveStatus, shownSyncError } from "../src/shell/sync.ts";
import {
  type LaneStatus,
  MEDIA_PART_MS,
  REQUEST_MS,
  RETRY_MS,
  SAVED_MS,
  type SyncLane,
  syncLane,
} from "../src/sync/lane.ts";
import { storeFileName } from "../src/sync/person-store.ts";
import { attachTaken } from "../src/work-orders/media.ts";

const SERVER = "https://hum.example.test";
const SITE = "6f1c2a52-0d0e-4b65-9a57-1f0d7c3b9a01";

let dir: string;
const lanes: SyncLane[] = [];
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-lane-"));
  mock.timers.enable({ apis: ["setTimeout"] });
});
afterEach(() => {
  for (const lane of lanes.splice(0)) lane.retire();
  mock.timers.reset();
  fs.rmSync(dir, { recursive: true, force: true });
});

const openStore = (personId = "p-dana") =>
  DeviceStore.open(
    nodeSqliteDriver(path.join(dir, storeFileName(SERVER, personId))),
  );

/** Lets every answer that is already due arrive; no real time passes. */
async function settle() {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
}

/** Moves the fake clock on, letting answers arrive after each timer. */
async function wait(ms: number) {
  for (let step = 0; step < ms; step += 500) {
    mock.timers.tick(Math.min(500, ms - step));
    await settle();
  }
}

type Mode = "up" | "down" | "hang" | { status: number; error?: string };

/**
 * A Hum server behind `fetch`, as the phone's real `httpTransport` sees it:
 * push answers a receipt per change and pull hands back every location.
 * `down` refuses the connection, `hang` never answers, and a status answers
 * that error. `hold` keeps answers back until `release`, and `delay` holds
 * one route's answers that many ms.
 */
function hum() {
  const rows = new Map<string, SyncedRow>();
  const requests: { path: string; token: string | null; changes: string[] }[] =
    [];
  const held: (() => void)[] = [];
  let inFlight = 0;
  const server = {
    mode: "up" as Mode,
    hold: false,
    delay: {} as Record<string, number>,
    refuseCursors: 0,
    requests,
    aborted: [] as string[],
    maxInFlight: 0,
    pushes: () => requests.filter((r) => r.path === "/api/sync/push"),
    release() {
      for (const go of held.splice(0)) go();
    },
    async fetch(url: string, init: RequestInit): Promise<Response> {
      const route = new URL(url).pathname;
      init.signal?.addEventListener("abort", () => server.aborted.push(route), {
        once: true,
      });
      const body = JSON.parse(String(init.body));
      const auth = new Headers(init.headers).get("authorization");
      requests.push({
        path: route,
        token: auth?.replace(/^Bearer /, "") ?? null,
        changes:
          route === "/api/sync/push"
            ? (body as PushRequest).changes.map((c) => c.change_id)
            : [],
      });
      const mode = server.mode;
      if (mode === "down") throw new TypeError("Network request failed");
      if (mode === "hang") return new Promise<Response>(() => {});
      inFlight++;
      server.maxInFlight = Math.max(server.maxInFlight, inFlight);
      if (server.hold) await new Promise<void>((go) => held.push(go));
      const delay = server.delay[route];
      if (delay) await new Promise((go) => setTimeout(go, delay));
      inFlight--;
      if (typeof mode === "object")
        return Response.json({ error: mode.error ?? "unavailable" }, mode);
      if (route === "/api/sync/push") {
        const receipts = (body as PushRequest).changes.map((change) => {
          const before = rows.get(change.record_id)?.row;
          const version = Number(before?.version ?? 0) + 1;
          rows.set(change.record_id, {
            table: "location",
            row: {
              id: change.record_id,
              site_id: change.site_id,
              parent_id: null,
              code: before?.code ?? `LOC-${rows.size + 1}`,
              deleted_at: null,
              ...before,
              ...change.fields,
              version,
              field_versions: Object.fromEntries(
                Object.keys(change.fields).map((f) => [f, version]),
              ),
            },
          });
          const receipt: Receipt = {
            change_id: change.change_id,
            outcome: "applied",
            record_version: version,
            field_versions: Object.fromEntries(
              Object.keys(change.fields).map((f) => [f, version]),
            ),
            conflicts: [],
          };
          return receipt;
        });
        return Response.json({ receipts });
      }
      if (server.refuseCursors > 0) {
        server.refuseCursors--;
        return Response.json(
          { error: "cursor_refused", sites: [SITE] },
          { status: 400 },
        );
      }
      return Response.json({
        sites: [SITE],
        pages: [
          { site_id: SITE, cursor: "c", rows: [...rows.values()], more: false },
        ],
      });
    },
  };
  return server;
}

function start(
  store: DeviceStore,
  server: ReturnType<typeof hum>,
  options: {
    syncIdentity?: string;
    token?: string;
    linkUp?: boolean;
    watch?: () => unknown;
  } = {},
) {
  const seen: LaneStatus[] = [];
  const watched: unknown[] = [];
  const events = { synced: 0, lost: [] as string[] };
  const lane = syncLane({
    store,
    syncIdentity: options.syncIdentity,
    transport: httpTransport({
      baseUrl: SERVER,
      syncIdentity: options.syncIdentity,
      token: () => options.token ?? "token-dana",
      fetch: (url, init) => server.fetch(url, init),
    }),
    linkUp: options.linkUp ?? true,
    active: true,
    onStatus: (status) => {
      seen.push(status);
      if (options.watch) watched.push(options.watch());
    },
    onSynced: () => events.synced++,
    onLost: (error) => events.lost.push(error),
  });
  lanes.push(lane);
  return { lane, seen, watched, events, last: () => seen.at(-1) };
}

const add = (store: DeviceStore, name: string) => {
  const added = addLocation(store, SITE, name, null);
  assert.ok(added.ok);
  return added.id;
};

describe("phone sync lane", () => {
  it("sends the saved identity with the batch, retains the queue offline and retires once on restore (#1487)", async () => {
    const store = openStore();
    const server = hum();
    const { lane, events, last } = start(store, server, {
      syncIdentity: "old",
    });
    add(store, "Loading bay");
    const paths: string[] = [];
    server.fetch = async (url, init) => {
      paths.push(new URL(url).pathname);
      assert.equal(new Headers(init.headers).get("x-hum-sync-identity"), "old");
      if (paths.length === 1) throw new TypeError("offline");
      return Response.json(
        { error: "session_ended", restored: true },
        { status: 401 },
      );
    };
    lane.sync();
    await settle();
    assert.equal(last()?.connection, "offline");
    assert.deepEqual(events.lost, []);
    await wait(RETRY_MS);
    assert.deepEqual(events.lost, ["restored"]);
    assert.equal(store.pendingCount(), 1);
    assert.deepEqual(paths, ["/api/sync/push", "/api/sync/push"]);
  });

  it("works with an older server without identity or extra calls after sign-in", async () => {
    const store = openStore();
    const server = hum();
    const first = start(store, server);
    const id = add(store, "North");
    first.lane.sync();
    await settle();
    first.lane.retire();
    store.update("location", id, { name: "North dock" });
    server.requests.length = 0;
    const next = start(store, server, { token: "new token" });
    next.lane.sync();
    await settle();
    assert.deepEqual(
      server.requests.map((r) => r.path),
      ["/api/sync/push", "/api/sync/pull"],
    );
    assert.equal(store.record("location", id)?.data.name, "North dock");
    assert.equal(store.pendingCount(), 0);
  });

  it("keeps ordinary edits when a phone upgrades with a current cursor", async () => {
    const store = openStore();
    const server = hum();
    const initial = start(store, server);
    const id = add(store, "East");
    initial.lane.sync();
    await settle();
    initial.lane.retire();
    store.update("location", id, { name: "West" });
    const upgraded = start(store, server, { syncIdentity: "same" });
    assert.deepEqual(store.cursors(), { [SITE]: "c" });
    assert.equal(store.outbox()[0]?.change.before_restore, undefined);
    upgraded.lane.sync();
    await settle();
    assert.equal(store.pendingCount(), 0);
    assert.equal(store.record("location", id)?.data.name, "West");
  });

  it("waits through an interrupted second page, timeout, restart and repeat restore before sending (#1487)", async () => {
    const store = openStore();
    store.beginSession("original");
    const id = add(store, "West");
    const server = hum();
    const initial = start(store, server, { syncIdentity: "original" });
    initial.lane.sync();
    await settle();
    initial.lane.retire();
    const change = store.update("location", id, { name: "East" });
    server.requests.length = 0;
    const send = server.fetch;
    const other = "other";
    const cursors: unknown[] = [];
    server.fetch = async (url, init) => {
      if (url.endsWith("/pull")) {
        cursors.push(JSON.parse(String(init.body)).cursors);
        if (cursors.length === 1)
          return Response.json({
            sites: [SITE, other],
            pages: [
              { site_id: SITE, cursor: "a", more: false, rows: [] },
              { site_id: other, cursor: "b", more: true, rows: [] },
            ],
          });
      }
      return send(url, init);
    };
    server.mode = "hang";
    const next = start(store, server, { syncIdentity: "second" });
    next.lane.sync();
    await settle();
    await wait(REQUEST_MS);
    assert.equal(next.last()?.connection, "offline");
    assert.deepEqual(cursors, [{}, { [SITE]: "a", [other]: "b" }]);
    assert.equal(server.pushes().length, 0);
    next.lane.retire();
    store.close();
    const again = openStore();
    assert.ok(again.restorePending());
    const resumed = start(again, server, { syncIdentity: "second" });
    server.mode = "up";
    server.hold = true;
    resumed.lane.sync();
    await settle();
    assert.deepEqual(cursors.at(-1), { [SITE]: "a", [other]: "b" });
    resumed.lane.retire();
    const latest = start(again, server, { syncIdentity: "third" });
    latest.lane.sync();
    await settle();
    assert.deepEqual(cursors.at(-1), {});
    assert.equal(server.pushes().length, 0);
    server.hold = false;
    server.release();
    await settle();
    assert.deepEqual(
      server.pushes().map((r) => r.changes),
      [[change]],
    );
    assert.equal(again.restorePending(), false);
    assert.equal(resumed.events.synced, 0);
    assert.equal(latest.events.synced, 1);
  });

  it("confirms a requested sync after a restore only once the download and the push are in (#1520)", async () => {
    const store = openStore();
    store.beginSession("original");
    const id = add(store, "West");
    const server = hum();
    const initial = start(store, server, { syncIdentity: "original" });
    initial.lane.sync();
    await settle();
    initial.lane.retire();
    store.update("location", id, { name: "East" });
    server.requests.length = 0;
    const next = start(store, server, { syncIdentity: "second" });
    const results: [boolean, string][] = [];
    const ask = () =>
      next.lane.sync("sync", (ok, kind) => results.push([ok, kind]));
    // A site with no page: the download isn't whole, and nothing was refused.
    mock.method(
      server,
      "fetch",
      async () => Response.json({ sites: [SITE], pages: [] }),
      { times: 1 },
    );
    ask();
    await settle();
    assert.deepEqual(results, [[false, "no-answer"]]);
    assert.ok(store.restorePending());
    assert.equal(server.pushes().length, 0);
    // Hum refuses the edit made before the restore: a failure of this run.
    const send = server.fetch;
    let refusals = 1;
    server.fetch = async (url, init) =>
      url.endsWith("/push") && refusals-- > 0
        ? Response.json({ error: "phone_update_required" }, { status: 409 })
        : send(url, init);
    ask();
    await settle();
    assert.equal(store.restorePending(), false);
    assert.equal(store.pendingCount(), 1);
    assert.deepEqual(results.at(-1), [false, "failed"]);
    ask();
    await settle();
    assert.deepEqual(results.at(-1), [true, "synced"]);
    assert.equal(results.length, 3);
    assert.equal(store.pendingCount(), 0);
  });

  it("uploads queued work on its own once the server answers again, while the link stays up", async () => {
    const store = openStore();
    add(store, "Packaging Hall");
    const server = hum();
    server.mode = "down";
    const { lane, last } = start(store, server);
    lane.sync();
    await settle();
    assert.deepEqual(last(), {
      pending: 1,
      saved: 1,
      uploading: null,
      connection: "offline",
      failureId: null,
    });

    server.mode = "up";
    const before = server.pushes().length;
    await wait(RETRY_MS);
    assert.equal(server.pushes().length, before + 1);
    assert.deepEqual(last(), {
      pending: 0,
      saved: 0,
      uploading: null,
      connection: "online",
      failureId: null,
    });

    const settled = server.requests.length;
    await wait(60_000);
    assert.equal(server.requests.length, settled, "no calls while healthy");
  });

  it("first queued push reaches the server within 15 s of it coming back", async () => {
    const store = openStore();
    add(store, "Line 3");
    const server = hum();
    server.mode = "hang";
    const { lane, last } = start(store, server);
    lane.sync();
    await wait(1_000);
    server.mode = "up";
    let elapsed = 0;
    while (last()?.pending !== 0) {
      await wait(500);
      elapsed += 500;
      assert.ok(elapsed <= 15_000, `still queued after ${elapsed} ms`);
    }
  });

  it("caps an unanswered request at 8 s, then shows No connection and retries", async () => {
    const store = openStore();
    add(store, "Line 3");
    const server = hum();
    server.mode = "hang";
    const { lane, last } = start(store, server);
    lane.sync();
    await wait(REQUEST_MS - 500);
    assert.deepEqual(server.aborted, []);
    await wait(500);
    assert.deepEqual(server.aborted, ["/api/sync/push"]);
    assert.equal(last()?.connection, "offline");
    assert.equal(last()?.pending, 1);
    server.mode = "up";
    await wait(RETRY_MS);
    assert.equal(last()?.pending, 0);
  });

  it("after an offline relaunch, keeps work queued with no calls, then uploads the moment the link returns", async () => {
    const before = openStore();
    add(before, "Packaging Hall");
    before.close();

    const store = openStore();
    const server = hum();
    const { lane, last } = start(store, server, { linkUp: false });
    lane.sync();
    await wait(30_000);
    assert.equal(server.requests.length, 0);
    assert.deepEqual(last(), {
      pending: 1,
      saved: 0,
      uploading: null,
      connection: "offline",
      failureId: null,
    });
    assert.equal(store.outbox()[0]?.state, "queued");

    lane.setLink(true);
    await settle();
    assert.equal(server.pushes().length, 1);
    assert.equal(last()?.pending, 0);
    assert.equal(last()?.connection, "online");
  });

  it("shows No connection in the header while a record goes from Saved on device to Queued offline", async () => {
    const store = openStore();
    const server = hum();
    server.hold = true;
    const { lane, last } = start(store, server, { linkUp: false });
    const header = () =>
      liveStatus({ ...(last() as LaneStatus), syncedAt: 0, now: 1 }).sync;
    const hall = add(store, "Packaging Hall");
    lane.sync();
    await settle();
    assert.deepEqual(header(), { kind: "no-connection" });
    assert.equal(store.recordSyncState("location", hall), "saved_on_device");

    await wait(SAVED_MS - 500);
    assert.equal(store.recordSyncState("location", hall), "saved_on_device");
    await wait(500);
    assert.deepEqual(header(), { kind: "no-connection" });
    assert.equal(store.recordSyncState("location", hall), "queued");
    assert.equal(server.requests.length, 0, "nothing is sent with no signal");

    lane.setLink(true);
    await settle();
    assert.deepEqual(header(), { kind: "uploading", done: 0, total: 1 });
    assert.equal(store.recordSyncState("location", hall), "uploading");

    server.hold = false;
    server.release();
    await settle();
    assert.deepEqual(header(), { kind: "synced", ago: "just-now" });
    assert.equal(store.recordSyncState("location", hall), "synced");
  });

  it("shows No connection while Hum is unreachable and keeps each record’s local state", async () => {
    const store = openStore();
    const server = hum();
    server.mode = "down";
    const { lane, seen, last } = start(store, server);
    const header = () =>
      liveStatus({ ...(last() as LaneStatus), syncedAt: 0, now: 1 }).sync;

    const hall = add(store, "Packaging Hall");
    lane.sync();
    await settle();
    assert.equal(server.pushes().length, 1, "tried Hum at once");
    assert.deepEqual(header(), { kind: "no-connection" });
    assert.equal(store.recordSyncState("location", hall), "saved_on_device");
    await wait(SAVED_MS - 500);
    assert.equal(store.recordSyncState("location", hall), "saved_on_device");
    await wait(500);
    assert.deepEqual(header(), { kind: "no-connection" });
    assert.equal(store.recordSyncState("location", hall), "queued");
    assert.equal(last()?.connection, "offline");

    const line = add(store, "Line 3");
    lane.sync();
    await settle();
    assert.deepEqual(header(), { kind: "no-connection" });
    assert.equal(store.recordSyncState("location", line), "saved_on_device");
    assert.equal(store.recordSyncState("location", hall), "queued");
    await wait(SAVED_MS - 500);
    assert.equal(store.recordSyncState("location", line), "saved_on_device");
    await wait(500);
    assert.deepEqual(header(), { kind: "no-connection" });
    assert.equal(store.recordSyncState("location", line), "queued");

    server.mode = "up";
    server.hold = true;
    await wait(RETRY_MS);
    assert.equal(server.pushes().length, 3);
    assert.deepEqual(header(), { kind: "no-connection" });
    assert.equal(store.recordSyncState("location", hall), "queued");
    assert.equal(store.recordSyncState("location", line), "queued");

    server.hold = false;
    server.release();
    await settle();
    assert.ok(seen.some((s) => s.uploading?.done === 2));
    assert.deepEqual(header(), { kind: "synced", ago: "just-now" });
    assert.equal(store.recordSyncState("location", hall), "synced");
    assert.equal(store.recordSyncState("location", line), "synced");
  });

  it("a save whose unanswered upload outlasts Saved on device shows Queued while the try is still out", async () => {
    const store = openStore();
    const server = hum();
    server.mode = "hang";
    const { lane } = start(store, server);
    const hall = add(store, "Packaging Hall");
    lane.sync();
    await wait(SAVED_MS);
    assert.deepEqual(server.aborted, []);
    assert.equal(store.recordSyncState("location", hall), "queued");
    await wait(REQUEST_MS - SAVED_MS);
    assert.deepEqual(server.aborted, ["/api/sync/push"]);
    assert.equal(store.recordSyncState("location", hall), "queued");
  });

  it("a save made as Hum stops answering stays Saved on device until Hum answers, and only moves forward (#263)", async () => {
    const store = openStore();
    const server = hum();
    let hall = "";
    const { lane, seen, watched, last } = start(store, server, {
      watch: () => hall && store.recordSyncState("location", hall),
    });
    lane.sync();
    await settle();
    assert.equal(last()?.connection, "online");
    const from = seen.length;
    const header = (status: LaneStatus | undefined) =>
      liveStatus({ ...(status as LaneStatus), syncedAt: 0, now: 1 }).sync.kind;

    server.mode = "hang";
    hall = add(store, "Packaging Hall");
    lane.sync();
    await settle();
    assert.equal(server.pushes().length, 1, "tried Hum at once");
    assert.equal(header(last()), "saved-on-device");
    assert.equal(store.recordSyncState("location", hall), "saved_on_device");

    await wait(SAVED_MS);
    assert.deepEqual(server.aborted, [], "the first try is still out");
    assert.equal(header(last()), "queued");
    assert.equal(store.recordSyncState("location", hall), "queued");
    await wait(REQUEST_MS - SAVED_MS);
    assert.deepEqual(server.aborted, ["/api/sync/push"]);
    assert.equal(last()?.connection, "offline");

    server.mode = "down";
    const tries = server.pushes().length;
    await wait(RETRY_MS * 2);
    assert.ok(server.pushes().length >= tries + 2, "kept trying");
    assert.equal(header(last()), "no-connection");

    server.mode = "up";
    server.hold = true;
    await wait(RETRY_MS);
    assert.equal(server.pushes().length, tries + 3);
    assert.equal(header(last()), "no-connection", "no answer has begun");
    assert.equal(store.recordSyncState("location", hall), "queued");

    server.hold = false;
    server.release();
    await settle();
    assert.equal(header(last()), "synced");
    assert.equal(store.recordSyncState("location", hall), "synced");

    const steps = (states: unknown[]) =>
      states.filter((state, i) => state !== states[i - 1]);
    assert.deepEqual(steps(seen.slice(from).map(header)), [
      "saved-on-device",
      "queued",
      "no-connection",
      "uploading",
      "synced",
    ]);
    assert.deepEqual(steps(watched.slice(from)), [
      "saved_on_device",
      "queued",
      "uploading",
      "synced",
    ]);
  });

  it("keeps the record and Activity card queued through an outage, then uploading until Hum’s copy arrives (#263)", async () => {
    const store = openStore();
    const server = hum();
    server.mode = "down";
    let hall = "";
    const record = () => {
      const card = localEditsFor(
        store.outbox(),
        { table: "location", id: hall, siteId: SITE },
        { nameOf: () => null, refusal: (reason) => reason },
      );
      return {
        record: store.recordSyncState("location", hall),
        card: card[0]?.state ?? "synced",
      };
    };
    const { lane, seen, watched, last } = start(store, server, {
      watch: record,
    });
    const header = (status: LaneStatus | undefined) =>
      liveStatus({ ...(status as LaneStatus), syncedAt: 0, now: 1 }).sync.kind;

    hall = add(store, "Packaging Hall");
    lane.sync();
    await settle();
    await wait(SAVED_MS);
    assert.equal(header(last()), "no-connection");
    assert.deepEqual(record(), { record: "queued", card: "queued" });

    server.mode = "up";
    server.delay = { "/api/sync/push": 2_000, "/api/sync/pull": 3_000 };
    const tries = server.pushes().length;
    await wait(RETRY_MS - SAVED_MS);
    assert.equal(server.pushes().length, tries + 1, "the push is out");
    assert.equal(header(last()), "no-connection", "no answer has begun");
    assert.deepEqual(record(), { record: "queued", card: "queued" });

    await wait(2_000);
    assert.equal(
      server.requests.at(-1)?.path,
      "/api/sync/pull",
      "Hum answered the push; the pull is out",
    );
    assert.equal(header(last()), "uploading");
    assert.equal(
      last()?.connection,
      "online",
      "no offline note once Hum answers",
    );
    assert.deepEqual(record(), { record: "uploading", card: "uploading" });
    assert.deepEqual(watched.at(-1), record(), "shown with the header");

    await wait(3_000);
    assert.equal(header(last()), "synced");
    assert.deepEqual(record(), { record: "synced", card: "synced" });

    const steps = (states: unknown[]) =>
      states.filter((state, i) => state !== states[i - 1]);
    assert.deepEqual(steps(seen.map(header)), [
      "saved-on-device",
      "no-connection",
      "uploading",
      "synced",
    ]);
    assert.deepEqual(
      steps(watched.map((s) => (s as ReturnType<typeof record>).record)),
      ["saved_on_device", "queued", "uploading", "synced"],
    );
    for (const step of watched as ReturnType<typeof record>[])
      assert.equal(step.record, step.card);
  });

  it("when the pull times out, the header shows No connection and the record stays Uploading until a pull lands (#263)", async () => {
    const store = openStore();
    const server = hum();
    let hall = "";
    const { lane, seen, watched, last } = start(store, server, {
      watch: () => hall && store.recordSyncState("location", hall),
    });
    lane.sync();
    await settle();
    const shell = (status: LaneStatus | undefined) =>
      liveStatus({ ...(status as LaneStatus), syncedAt: 0, now: 1 });

    server.delay = { "/api/sync/pull": 60_000 };
    hall = add(store, "Packaging Hall");
    const from = seen.length;
    lane.sync();
    await settle();
    assert.equal(server.requests.at(-1)?.path, "/api/sync/pull");
    assert.deepEqual(shell(last()).sync, {
      kind: "uploading",
      done: 1,
      total: 1,
    });

    await wait(REQUEST_MS);
    assert.equal(store.recordSyncState("location", hall), "uploading");
    assert.deepEqual(
      shell(last()),
      {
        sync: { kind: "no-connection" },
        connection: "offline",
        syncError: null,
      },
      "the pull timed out",
    );

    const pulls = () =>
      server.requests.filter((r) => r.path === "/api/sync/pull").length;
    const tried = pulls();
    await wait(RETRY_MS + REQUEST_MS);
    assert.equal(pulls(), tried + 1, "the lane tries the pull again");
    assert.equal(shell(last()).sync.kind, "no-connection");
    assert.equal(store.recordSyncState("location", hall), "uploading");
    assert.equal(server.pushes().length, 1, "the change is not sent again");

    server.delay = {};
    await wait(RETRY_MS);
    assert.equal(store.recordSyncState("location", hall), "synced");
    assert.deepEqual(shell(last()), {
      sync: { kind: "synced", ago: "just-now" },
      connection: "online",
      syncError: null,
    });

    const steps = (states: unknown[]) =>
      states.filter((state, i) => state !== states[i - 1]);
    assert.deepEqual(
      steps(seen.slice(from).map((status) => shell(status).sync.kind)),
      ["saved-on-device", "uploading", "no-connection", "synced"],
    );
    assert.deepEqual(steps(watched.slice(from)), [
      "saved_on_device",
      "uploading",
      "synced",
    ]);
  });

  it("a save made online stays Saved on device until Hum answers, then shows Uploading and Synced", async () => {
    const store = openStore();
    const server = hum();
    let hall = "";
    const { lane, seen, watched, last } = start(store, server, {
      watch: () => hall && store.recordSyncState("location", hall),
    });
    lane.sync();
    await settle();
    const from = seen.length;
    const header = (status: LaneStatus | undefined) =>
      liveStatus({ ...(status as LaneStatus), syncedAt: 0, now: 1 }).sync.kind;

    server.hold = true;
    hall = add(store, "Packaging Hall");
    lane.sync();
    await settle();
    assert.equal(server.pushes().length, 1, "sent at once");
    assert.equal(header(last()), "saved-on-device");
    assert.equal(store.recordSyncState("location", hall), "saved_on_device");

    server.hold = false;
    server.release();
    await settle();
    assert.equal(store.recordSyncState("location", hall), "synced");
    assert.deepEqual(
      seen
        .slice(from)
        .map(header)
        .filter((state, i, all) => state !== all[i - 1]),
      ["saved-on-device", "uploading", "synced"],
    );
    assert.deepEqual(
      watched.slice(from).filter((state, i, all) => state !== all[i - 1]),
      ["saved_on_device", "uploading", "synced"],
    );
  });

  it("with a connection, uploads a new change at once instead of holding it", async () => {
    const store = openStore();
    const server = hum();
    const { lane } = start(store, server);
    add(store, "Line 3");
    lane.sync();
    await settle();
    assert.equal(server.pushes().length, 1);
    assert.equal(store.pendingCount(), 0);
  });

  it("syncs at once when another call reaches the server after no answer, and not while healthy", async () => {
    const store = openStore();
    add(store, "Line 3");
    const server = hum();
    server.mode = "down";
    const { lane, last } = start(store, server);
    lane.sync();
    await settle();
    server.mode = "up";
    lane.serverAnswered();
    await settle();
    assert.equal(last()?.pending, 0);
    const calls = server.requests.length;
    lane.serverAnswered();
    await settle();
    assert.equal(server.requests.length, calls);
  });

  it("stops retrying while the link is down", async () => {
    const store = openStore();
    add(store, "Line 3");
    const server = hum();
    server.mode = "down";
    const { lane, last } = start(store, server);
    lane.sync();
    await settle();
    lane.setLink(false);
    const calls = server.requests.length;
    await wait(60_000);
    assert.equal(server.requests.length, calls);
    assert.equal(last()?.connection, "offline");
  });

  it("stops retrying in the background and syncs again on foreground", async () => {
    const store = openStore();
    add(store, "Line 3");
    const server = hum();
    server.mode = "down";
    const { lane, last } = start(store, server);
    lane.sync();
    await settle();
    lane.setActive(false);
    const calls = server.requests.length;
    server.mode = "up";
    await wait(60_000);
    assert.equal(server.requests.length, calls);
    lane.setActive(true);
    await settle();
    assert.equal(last()?.pending, 0);
  });

  it("shows Uploading while queued work is in flight, with each record's badge, and Queued before that", async () => {
    const store = openStore();
    const hall = add(store, "Packaging Hall");
    add(store, "Line 3");
    store.queueSaved();
    const server = hum();
    server.hold = true;
    const { lane, seen, watched, last } = start(store, server, {
      watch: () =>
        store.outbox().filter((e) => e.state !== "sent" || e.awaitingCopy)
          .length,
    });
    lane.sync();
    await settle();
    assert.deepEqual(last(), {
      pending: 2,
      saved: 0,
      uploading: { done: 0, total: 2 },
      connection: "online",
      failureId: null,
    });
    assert.equal(store.recordSyncState("location", hall), "uploading");
    server.hold = false;
    assert.deepEqual(
      liveStatus({ ...(last() as LaneStatus), syncedAt: null, now: 0 }).sync,
      {
        kind: "uploading",
        done: 0,
        total: 2,
      },
    );
    server.release();
    await settle();
    assert.deepEqual(last(), {
      pending: 0,
      saved: 0,
      uploading: null,
      connection: "online",
      failureId: null,
    });
    assert.ok(
      seen.every((s, i) => s.uploading === null || Number(watched[i]) > 0),
      "never Uploading with nothing queued or waiting for Hum's copy",
    );
  });

  it("runs one push and pull at a time, and catches up once after triggers that land mid-sync", async () => {
    const store = openStore();
    const hall = add(store, "Packaging Hall");
    const server = hum();
    server.hold = true;
    const { lane, events } = start(store, server);
    lane.sync();
    await settle();
    assert.ok(renameLocation(store, SITE, hall, "Hall A").ok);
    lane.sync();
    lane.sync("try-again");
    lane.serverAnswered();
    lane.setActive(false);
    lane.setActive(true);
    for (let i = 0; i < 5; i++) {
      server.release();
      await settle();
    }
    assert.equal(server.maxInFlight, 1);
    assert.deepEqual(
      server.requests.map((r) => r.path),
      ["/api/sync/push", "/api/sync/push", "/api/sync/pull", "/api/sync/pull"],
    );
    assert.equal(events.synced, 2);
    assert.equal(store.pendingCount(), 0);
  });

  it("reports the requested rerun even when its rejection ID is already recorded", async () => {
    const store = openStore();
    add(store, "Line 3");
    const server = hum();
    server.mode = { status: 409 };
    const { lane, last } = start(store, server);
    lane.sync();
    await settle();
    const failure = last()?.failureId;
    assert.ok(failure);

    server.hold = true;
    lane.sync();
    const results: boolean[] = [];
    const finished = (ok: boolean) => results.push(ok);
    lane.sync("sync", finished);
    lane.sync("sync", finished);
    assert.deepEqual(results, [], "a recorded failure settles no new request");
    server.release();
    await settle();
    assert.deepEqual(results, [], "the earlier run settles neither caller");
    assert.equal(server.pushes().length, 3, "one push for the queued callers");
    server.release();
    await settle();
    assert.deepEqual(results, [false, false]);
    assert.equal(last()?.failureId, failure);
    assert.equal(server.maxInFlight, 1);
  });

  it("marks retired in-flight and queued syncs as skipped", async () => {
    const store = openStore();
    const server = hum();
    server.hold = true;
    const { lane } = start(store, server);
    const results: [boolean, string][] = [];
    lane.sync("sync", (ok, kind) => results.push([ok, kind]));
    await settle();
    lane.sync("sync", (ok, kind) => results.push([ok, kind]));
    lane.retire();
    await settle();
    assert.deepEqual(results, [
      [false, "skipped"],
      [false, "skipped"],
    ]);
    server.release();
    await settle();
    assert.equal(results.length, 2);
  });

  it("waits for the requested pull, even if the previous pull succeeded", async () => {
    const store = openStore();
    const server = hum();
    server.hold = true;
    const { lane } = start(store, server);
    lane.sync();
    await settle();
    const results: boolean[] = [];
    lane.sync("sync", (ok) => results.push(ok));
    server.mode = { status: 503 };
    server.release();
    await settle();
    assert.deepEqual(results, []);
    assert.equal(server.requests.length, 2);
    server.release();
    await settle();
    assert.deepEqual(results, [false]);
    server.hold = false;
    server.mode = "up";
    await wait(RETRY_MS);
    assert.equal(server.requests.length, 3, "automatic retry still runs");
    assert.deepEqual(results, [false], "it doesn't repeat the sheet result");
  });

  it("shows an answered 5xx as the sync error, online, and recovers on its own", async () => {
    const store = openStore();
    add(store, "Line 3");
    const server = hum();
    server.mode = { status: 503 };
    const { lane, last } = start(store, server);
    lane.sync();
    await settle();
    assert.equal(last()?.connection, "online");
    assert.equal(typeof last()?.failureId, "number");
    server.mode = "up";
    await wait(RETRY_MS);
    assert.deepEqual(last(), {
      pending: 0,
      saved: 0,
      uploading: null,
      connection: "online",
      failureId: null,
    });
  });

  it("does not retry a refusal on its own, and Try again sends a real push then pull", async () => {
    const store = openStore();
    add(store, "Line 3");
    const server = hum();
    server.mode = { status: 400, error: "bad_request" };
    const { lane, last } = start(store, server);
    lane.sync();
    await settle();
    assert.equal(typeof last()?.failureId, "number");
    const calls = server.requests.length;
    await wait(60_000);
    assert.equal(server.requests.length, calls);

    server.mode = "up";
    lane.sync("try-again");
    await settle();
    assert.deepEqual(
      server.requests.slice(calls).map((r) => r.path),
      ["/api/sync/push", "/api/sync/pull"],
    );
    assert.equal(last()?.failureId, null);
  });

  it("keeps a dismissed failure hidden through re-renders and automatic retries, and brings it back after a failed Try again", async () => {
    const store = openStore();
    add(store, "Line 3");
    const server = hum();
    server.mode = { status: 503 };
    const { lane, last } = start(store, server);
    lane.sync();
    await settle();
    const render = () =>
      liveStatus({ ...(last() as LaneStatus), syncedAt: null, now: 0 });
    const first = render().syncError;
    assert.ok(first);
    const dismissed = first.failureId;
    assert.equal(shownSyncError(render(), dismissed), null);

    await wait(RETRY_MS * 3);
    assert.ok(server.pushes().length >= 3, "retried on its own");
    assert.equal(shownSyncError(render(), dismissed), null);

    lane.sync("try-again");
    await settle();
    const again = shownSyncError(render(), dismissed);
    assert.ok(again, "a failed Try again shows the message again");
    assert.notEqual(again.failureId, dismissed);
    assert.equal(again.queued, 1);
  });

  it("reports missing receipts as unanswered and still retries the queued edit", async () => {
    const store = openStore();
    add(store, "Line 3");
    const server = hum();
    mock.method(server, "fetch", async () => Response.json({ receipts: [] }), {
      times: 1,
    });
    const { lane, last } = start(store, server);
    const results: [boolean, string][] = [];
    lane.sync("sync", (ok, kind) => results.push([ok, kind]));
    await settle();
    assert.deepEqual(results, [[false, "no-answer"]]);
    assert.equal(last()?.connection, "online");
    assert.ok(last()?.failureId);
    assert.equal(store.pendingCount(), 1);
    await wait(RETRY_MS);
    assert.equal(store.pendingCount(), 0);
    assert.equal(results.length, 1);
  });

  it("reports a device error applying the pull as a confirmed failure", async () => {
    const store = openStore();
    mock.method(store, "applyPull", () => {
      throw new Error("device storage full");
    });
    const { lane } = start(store, hum());
    const results: [boolean, string][] = [];
    lane.sync("sync", (ok, kind) => results.push([ok, kind]));
    await settle();
    assert.deepEqual(results, [[false, "failed"]]);
  });

  it("downloads a refused cursor again once, and shows the error when refused twice", async () => {
    const store = openStore();
    const server = hum();
    const { lane, last } = start(store, server);
    lane.sync();
    await settle();
    server.refuseCursors = 1;
    const results: [boolean, string][] = [];
    lane.sync("sync", (ok, kind) => results.push([ok, kind]));
    await settle();
    assert.equal(last()?.failureId, null);
    server.refuseCursors = 2;
    lane.sync("sync", (ok, kind) => results.push([ok, kind]));
    await settle();
    assert.equal(typeof last()?.failureId, "number");
    assert.deepEqual(results, [
      [true, "synced"],
      [false, "failed"],
    ]);
  });

  it("retires on a refused session: reports it once, shows no error and never calls again", async () => {
    const store = openStore();
    add(store, "Line 3");
    const server = hum();
    server.mode = { status: 401, error: "session_ended" };
    const { lane, seen, events } = start(store, server);
    lane.sync();
    await settle();
    assert.deepEqual(events.lost, ["session_ended"]);
    assert.ok(seen.every((s) => s.failureId === null));
    const calls = server.requests.length;
    server.mode = "up";
    lane.sync();
    lane.sync("try-again");
    lane.setLink(false);
    lane.setLink(true);
    await wait(60_000);
    assert.equal(server.requests.length, calls);
    assert.equal(store.pendingCount(), 1);
  });

  it("hands an unanswered count to review when its reconnect push discovers guest access ended", async () => {
    const store = openStore();
    store.create("part_bin_count", SITE, {
      part_bin_id: "bin-1",
      balance_version: 1,
      quantity: "8",
      reason: "Physical count",
    });
    const change = store.outbox()[0]?.change;
    assert.ok(change);
    store.queueSaved();
    const server = hum();
    server.mode = { status: 401, error: "guest_access_ended" };
    const { lane, events } = start(store, server);
    lane.sync();
    await settle();
    assert.deepEqual(events.lost, ["guest_access_ended"]);
    assert.deepEqual(server.pushes()[0]?.changes, [change.change_id]);

    await keepForReview(store, async ({ changes }) => {
      assert.deepEqual(changes, [change]);
      return {
        receipts: [
          {
            change_id: change.change_id,
            outcome: "late",
            review_id: "review-1",
            record_version: 0,
            field_versions: {},
            conflicts: [],
          },
        ],
      };
    });
    const receipt = store.outbox()[0]?.receipt;
    assert.ok(receipt?.outcome === "late");
    assert.equal(receipt.review_id, "review-1");
  });

  it("once retired, never touches the store when a late answer arrives, and starts nothing", async () => {
    const store = openStore();
    add(store, "Line 3");
    store.queueSaved();
    const server = hum();
    server.hold = true;
    const { lane, seen, events } = start(store, server);
    lane.sync();
    await settle();
    const statuses = seen.length;
    lane.retire();
    assert.deepEqual(server.aborted, ["/api/sync/push"]);
    server.release();
    await wait(60_000);
    lane.sync();
    lane.setActive(true);
    await settle();
    assert.equal(server.requests.length, 1);
    assert.equal(seen.length, statuses);
    assert.equal(events.synced, 0);
    assert.deepEqual(
      store.outbox().map((e) => [e.state, e.receipt]),
      [["uploading", null]],
      "the late receipt was never applied",
    );
    store.close();

    const reopened = openStore();
    assert.equal(reopened.outbox()[0]?.state, "queued");
    reopened.close();
  });

  it("sends each person's work only with their own token, from their own store", async () => {
    const dana = openStore("p-dana");
    add(dana, "Dana's cage");
    const danaChange = dana.outbox()[0]?.change.change_id;
    const server = hum();
    server.hold = true;
    const first = start(dana, server, { token: "token-dana" });
    first.lane.sync();
    await settle();
    first.lane.retire();
    dana.close();

    const marcus = openStore("p-marcus");
    assert.equal(marcus.pendingCount(), 0);
    add(marcus, "Marcus's bench");
    const second = start(marcus, server, { token: "token-marcus" });
    second.lane.sync();
    for (let i = 0; i < 3; i++) {
      server.release();
      await settle();
    }

    assert.deepEqual(
      server
        .pushes()
        .map((p) => [p.token, p.changes.includes(danaChange as string)]),
      [
        ["token-dana", true],
        ["token-marcus", false],
      ],
    );
    assert.equal(marcus.pendingCount(), 0);
    const danaAgain = openStore("p-dana");
    assert.equal(danaAgain.pendingCount(), 1);
    danaAgain.close();
  });
});

const ORDER = "4e5f6071-8293-4a41-b5c6-d7e8f9012345";

/**
 * Hum as a phone's photos see it: details by push, bytes by part, verified
 * once every part is in. `holdParts` keeps part answers back until
 * `release`, `partsMode` makes the parts routes refuse or hang.
 */
function humWithFiles() {
  const media = new Map<
    string,
    {
      fields: Record<string, unknown>;
      parts: Set<number>;
      verified: string | null;
    }
  >();
  const log: string[] = [];
  const held: (() => void)[] = [];
  const server = {
    log,
    media,
    aborted: [] as string[],
    holdParts: false,
    /** `hang` holds part uploads only. */
    partsMode: "up" as "up" | "hang" | { status: number },
    release() {
      for (const go of held.splice(0)) go();
    },
    async fetch(url: string, init: RequestInit): Promise<Response> {
      const route = new URL(url).pathname;
      log.push(`${init.method} ${route.replace(/[0-9a-f-]{36}/, ":id")}`);
      init.signal?.addEventListener("abort", () => server.aborted.push(route), {
        once: true,
      });
      if (route === "/api/sync/push") {
        const { changes } = JSON.parse(String(init.body)) as PushRequest;
        for (const c of changes)
          media.set(c.record_id, {
            fields: { ...c.fields, site_id: c.site_id },
            parts: new Set(),
            verified: null,
          });
        return Response.json({
          receipts: changes.map((c) => ({
            change_id: c.change_id,
            outcome: "applied",
            record_version: 1,
            field_versions: {},
            conflicts: [],
          })),
        });
      }
      if (route === "/api/sync/pull")
        return Response.json({
          sites: [SITE],
          pages: [
            {
              site_id: SITE,
              cursor: "c",
              more: false,
              rows: [...media].map(([id, m]) => ({
                table: "media",
                row: {
                  ...m.fields,
                  id,
                  version: 1,
                  field_versions: {},
                  verified_at: m.verified,
                  purged_at: null,
                  deleted_at: null,
                  created_by: "p-dana",
                  created_at: "2026-12-03T10:00:00.000Z",
                },
              })),
            },
          ],
        });
      const [, id, index] =
        /^\/api\/media\/([^/]+)\/parts(?:\/(\d+))?$/.exec(route) ?? [];
      const file = id ? media.get(id) : undefined;
      if (!file)
        return Response.json({ error: "media_unknown" }, { status: 404 });
      const mode = server.partsMode;
      if (mode === "hang" && index !== undefined)
        return new Promise<Response>(() => {});
      if (typeof mode === "object")
        return Response.json({ error: "unavailable" }, mode);
      if (index !== undefined) {
        if (server.holdParts) await new Promise<void>((go) => held.push(go));
        file.parts.add(Number(index));
        if (file.parts.size === file.fields.part_count)
          file.verified = "2026-12-03T10:01:00.000Z";
      }
      return Response.json({
        received: [...file.parts],
        verified_at: file.verified,
      });
    },
  };
  return server;
}

describe("photos and recordings in the phone sync lane (#160)", () => {
  const readPart = async (file: string, offset: number, length: number) =>
    new Uint8Array(fs.readFileSync(file).subarray(offset, offset + length));

  async function photo(store: DeviceStore, size = MEDIA_PART_BYTES + 5) {
    const file = path.join(dir, `${Math.random().toString(36).slice(2)}.jpg`);
    fs.writeFileSync(file, new Uint8Array(size).fill(7));
    const made = await attachTaken(
      store,
      {
        siteId: SITE,
        workOrderId: ORDER,
        kind: "photo",
        path: file,
        byteSize: size,
        durationMs: null,
      },
      {
        name: "Dallas Plant 02",
        max_file_bytes: 100 * MEDIA_PART_BYTES,
        time_zone: "UTC",
      },
      readPart,
    );
    assert.ok(made.ok);
    return made.media_id;
  }

  function startWithFiles(
    store: DeviceStore,
    server: ReturnType<typeof humWithFiles>,
    linkUp = true,
    syncIdentity?: string,
  ) {
    const seen: LaneStatus[] = [];
    const lane = syncLane({
      store,
      syncIdentity,
      transport: httpTransport({
        syncIdentity,
        baseUrl: SERVER,
        token: () => "token-dana",
        fetch: (url, init) => server.fetch(url, init),
      }),
      readPart,
      linkUp,
      active: true,
      onStatus: (status) => seen.push(status),
      onSynced: () => {},
      onLost: () => {},
    });
    lanes.push(lane);
    const header = () =>
      liveStatus({ ...(seen.at(-1) as LaneStatus), syncedAt: 0, now: 1 }).sync;
    return { lane, seen, last: () => seen.at(-1), header };
  }

  for (const snapshot of [
    "with details",
    "without details",
    "without parent",
  ]) {
    it(`resumes a partially sent file from an export ${snapshot} (#1487)`, async () => {
      const store = openStore();
      store.beginSession("original");
      const id = await photo(store);
      const original = store.unansweredChanges(1)[0];
      assert.ok(original);
      const server = humWithFiles();
      const send = server.fetch;
      const pushed: string[] = [];
      server.fetch = async (url, init) => {
        if (url.endsWith("/push")) {
          const [change] = JSON.parse(String(init.body)).changes;
          pushed.push(change.change_id);
          if (pushed.length === 2) {
            assert.equal(change.before_restore, true);
            if (snapshot === "without parent")
              return Response.json({
                receipts: [
                  {
                    change_id: change.change_id,
                    outcome: "refused",
                    reason: "unknown_record",
                  },
                ],
              });
            if (server.media.has(id))
              return Response.json({
                receipts: [
                  {
                    change_id: change.change_id,
                    outcome: "applied",
                    replayed: true,
                    record_version: 1,
                    field_versions: {},
                    conflicts: [],
                  },
                ],
              });
          }
        }
        if (url.endsWith("/parts/1") && pushed.length === 1)
          return Response.json({ error: "unavailable" }, { status: 503 });
        return send(url, init);
      };
      const first = startWithFiles(store, server, true, "original");
      first.lane.sync();
      await settle();
      first.lane.retire();
      assert.deepEqual([...(server.media.get(id)?.parts ?? [])], [0]);
      const pulled = await send(`${SERVER}/api/sync/pull`, { method: "POST" });
      store.applyPull(await pulled.json());
      if (snapshot !== "with details") server.media.clear();
      server.log.length = 0;
      const next = startWithFiles(store, server, true, "restored");
      next.lane.sync();
      await settle();
      assert.deepEqual(pushed, [original.change_id, original.change_id]);
      if (snapshot === "without parent") {
        assert.equal(
          store.notApplied()[0]?.change.change_id,
          original.change_id,
        );
        assert.equal(
          server.log.some((x) => x.includes("/parts")),
          false,
        );
      } else {
        assert.ok(server.media.get(id)?.verified);
        assert.equal(
          server.log.includes("PUT /api/media/:id/parts/0"),
          snapshot === "without details",
        );
      }
    });
  }

  it("uses exactly push, media and pull on a normal versioned session (#1487)", async () => {
    const store = openStore();
    store.beginSession("unchanged");
    await photo(store, 32);
    const server = humWithFiles();
    const { lane } = startWithFiles(store, server, true, "unchanged");
    lane.sync();
    await settle();
    assert.deepEqual(server.log, [
      "POST /api/sync/push",
      "GET /api/media/:id/parts",
      "PUT /api/media/:id/parts/0",
      "POST /api/sync/pull",
    ]);
  });

  it("waits for the other site's last page after restart before registering or resuming files (#1487)", async () => {
    const store = openStore();
    store.beginSession("first");
    const registered = await photo(store, 32);
    const server = humWithFiles();
    server.partsMode = "hang";
    const initial = startWithFiles(store, server, true, "first");
    initial.lane.sync();
    await settle();
    assert.ok(server.media.has(registered));
    initial.lane.retire();
    server.partsMode = "up";
    server.log.length = 0;
    const waiting = await photo(store, 32);
    const send = server.fetch;
    const other = "other";
    const cursors: unknown[] = [];
    server.fetch = async (url, init) => {
      if (!url.endsWith("/pull")) return send(url, init);
      cursors.push(JSON.parse(String(init.body)).cursors);
      if (cursors.length === 2) throw new TypeError("lost connection");
      const answer = await (await send(url, init)).json();
      answer.sites.push(other);
      answer.pages.push({
        site_id: other,
        cursor: "other-page",
        more: cursors.length === 1,
        rows: [],
      });
      return Response.json(answer);
    };
    const interrupted = startWithFiles(store, server, true, "second");
    interrupted.lane.sync();
    await settle();
    assert.deepEqual(server.log, ["POST /api/sync/pull"]);
    assert.equal(store.restorePending(), true);
    assert.equal(server.media.has(waiting), false);
    assert.equal(server.media.get(registered)?.parts.size, 0);
    interrupted.lane.retire();
    store.close();
    const again = openStore();
    const resumed = startWithFiles(again, server, true, "second");
    resumed.lane.sync();
    await settle();
    assert.deepEqual(cursors[2], { [SITE]: "c", [other]: "other-page" });
    assert.deepEqual(server.log, [
      "POST /api/sync/pull",
      "POST /api/sync/pull",
      "POST /api/sync/push",
      "GET /api/media/:id/parts",
      "PUT /api/media/:id/parts/0",
      "GET /api/media/:id/parts",
      "PUT /api/media/:id/parts/0",
      "POST /api/sync/pull",
    ]);
    assert.equal(again.mediaInFlight(), 0);
    assert.ok(server.media.get(registered)?.verified);
    assert.ok(server.media.get(waiting)?.verified);
  });

  it("sends the files after push and before pull, and shows Uploading while a part is on its way", async () => {
    const store = openStore();
    await photo(store);
    const server = humWithFiles();
    server.holdParts = true;
    const { lane, header } = startWithFiles(store, server);
    lane.sync();
    await settle();
    assert.equal(header().kind, "uploading");
    assert.deepEqual(server.log, [
      "POST /api/sync/push",
      "GET /api/media/:id/parts",
      "PUT /api/media/:id/parts/0",
    ]);
    assert.equal(store.mediaOn("work_order", ORDER)[0]?.sync, "uploading");

    server.holdParts = false;
    server.release();
    await settle();
    assert.deepEqual(server.log.slice(3), [
      "PUT /api/media/:id/parts/1",
      "POST /api/sync/pull",
    ]);
    assert.deepEqual(header(), { kind: "synced", ago: "just-now" });
    assert.equal(store.mediaInFlight(), 0);
    assert.equal(store.mediaOn("work_order", ORDER)[0]?.verified, true);
  });

  it("uploads an online request photo in the same sync that pulls its registration", async () => {
    const store = openStore();
    const server = humWithFiles();
    const request = "ae46171a-ef2a-4d87-bca9-c51adb088663";
    const media = "3ddaf07f-5e14-4776-a2dd-bc739eb1b79a";
    const file = path.join(dir, "registered-request.jpg");
    fs.writeFileSync(file, new Uint8Array(5).fill(7));
    const fields = {
      kind: "photo" as const,
      mime_type: "image/jpeg",
      byte_size: 5,
      part_size: MEDIA_PART_BYTES,
      part_count: 1,
      duration_ms: null,
      digest: "digest",
    };
    store.keepRequestCopy(
      SITE,
      request,
      { label_token: "label", description: "A loud noise" },
      [{ id: media, path: file, fields }],
    );
    store.requestCopyReceived(request);
    server.media.set(media, {
      fields: { ...fields, site_id: SITE, request_id: request },
      parts: new Set(),
      verified: null,
    });
    const { lane } = startWithFiles(store, server);
    lane.sync();
    await settle();
    assert.deepEqual(server.log, [
      "POST /api/sync/pull",
      "GET /api/media/:id/parts",
      "PUT /api/media/:id/parts/0",
    ]);
    assert.ok(server.media.get(media)?.verified);
    assert.deepEqual(store.requestCopies(), []);
  });

  it("counts a photo once while it waits, and keeps it counted until Hum verifies its file", async () => {
    const store = openStore();
    await photo(store);
    const server = humWithFiles();
    server.partsMode = { status: 503 };
    const { lane, last, header } = startWithFiles(store, server, false);
    lane.sync();
    await settle();
    assert.equal(last()?.pending, 1, "its details and file are one photo");
    await wait(SAVED_MS);
    assert.deepEqual(header(), { kind: "no-connection" });
    assert.equal(last()?.pending, 1);

    lane.setLink(true);
    await settle();
    assert.equal(server.media.size, 1, "the details reached Hum");
    assert.equal(last()?.pending, 1, "the file is still on its way");
    assert.notEqual(last()?.failureId, null);
    assert.ok(!server.log.includes("POST /api/sync/pull"));

    server.partsMode = "up";
    await wait(RETRY_MS);
    assert.equal(last()?.pending, 0);
    assert.equal(last()?.failureId, null);
    assert.deepEqual(header(), { kind: "synced", ago: "just-now" });
  });

  it("gives a part 60 s to arrive, not the 8 s of a sync request", async () => {
    const store = openStore();
    await photo(store, 100);
    const server = humWithFiles();
    const { lane, last } = startWithFiles(store, server);
    lane.sync();
    await settle();
    server.partsMode = "hang";
    server.media.clear();
    await photo(store, 100);
    lane.sync();
    await settle();
    await wait(REQUEST_MS + 500);
    assert.ok(!server.aborted.some((r) => r.includes("/parts/")));
    await wait(MEDIA_PART_MS - REQUEST_MS);
    assert.ok(server.aborted.some((r) => r.includes("/parts/")));
    assert.equal(last()?.connection, "offline");
    assert.equal(last()?.pending, 1);
  });
});
