import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  DeviceStore,
  SyncEngine,
  type Transport,
} from "../src/device/index.ts";
import { nodeSqliteDriver } from "../src/device/node-sqlite.ts";
import type {
  Change,
  PullResponse,
  PushRequest,
  Receipt,
  SyncedRow,
} from "../src/protocol.ts";

// Invented sample data only.
const ORG = "0b7e2f4a-1c3d-4e5f-8a9b-0c1d2e3f4a5b";
const SITE = "6f1c2a52-0d0e-4b65-9a57-1f0d7c3b9a01";
const OTHER_SITE = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";
const CONFLICT = "c0ffee00-1111-4222-8333-444455556666";

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

function tempDbPath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-sync-device-"));
  dirs.push(dir);
  return path.join(dir, "device.sqlite");
}

function siteRow(
  id: string,
  version: number,
  fields: { name: string; currency?: string },
  fieldVersions: Record<string, number> = {},
): SyncedRow {
  return {
    table: "site",
    row: {
      id,
      organisation_id: ORG,
      time_zone: "Europe/Berlin",
      currency: "EUR",
      deleted_at: null,
      ...fields,
      version,
      field_versions: fieldVersions,
    },
  };
}

function conflictRow(version: number, status: "open" | "resolved"): SyncedRow {
  return {
    table: "sync_conflict",
    row: {
      id: CONFLICT,
      site_id: SITE,
      table_name: "site",
      record_id: SITE,
      field: "name",
      status,
      version,
      field_versions: {},
    },
  };
}

function pullOf(...pages: Array<[string, SyncedRow[]]>): PullResponse {
  return {
    sites: pages.map(([site]) => site),
    pages: pages.map(([site_id, rows]) => ({
      site_id,
      cursor: `cursor-${site_id}-${rows.length}`,
      rows,
      more: false,
    })),
  };
}

function seededStore(dbPath = tempDbPath()): DeviceStore {
  const store = DeviceStore.open(nodeSqliteDriver(dbPath));
  store.applyPull(pullOf([SITE, [siteRow(SITE, 1, { name: "North Plant" })]]));
  return store;
}

function applied(
  change: Change,
  recordVersion: number,
  fieldVersions: Record<string, number>,
): Receipt {
  return {
    change_id: change.change_id,
    outcome: "applied",
    record_version: recordVersion,
    field_versions: fieldVersions,
    conflicts: [],
  };
}

/** A server stand-in that records what it is sent and answers from a script. */
class ScriptedServer implements Transport {
  readonly pushes: PushRequest[] = [];
  answer: (request: PushRequest) => Promise<Receipt[]> | Receipt[] = () => [];
  pulls: PullResponse[] = [];

  async push(request: PushRequest) {
    this.pushes.push(structuredClone(request));
    return { receipts: await this.answer(request) };
  }

  async pull() {
    return this.pulls.shift() ?? { sites: [SITE], pages: [] };
  }
}

const fixture = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "fixtures",
  "edit-then-die.ts",
);

function runAndKill(dbPath: string, mode: "edit" | "upload") {
  const child = spawnSync(process.execPath, [fixture, dbPath, mode], {
    encoding: "utf8",
  });
  assert.equal(child.signal, "SIGKILL", child.stderr);
}

describe("device store: saved on the device first", () => {
  it("a change survives the app being killed before it is sent", async () => {
    const dbPath = tempDbPath();
    seededStore(dbPath).close();

    runAndKill(dbPath, "edit");

    const store = DeviceStore.open(nodeSqliteDriver(dbPath));
    assert.equal(
      store.record("site", SITE)?.data.name,
      "Edited before the kill",
    );
    assert.equal(store.recordSyncState("site", SITE), "saved_on_device");

    const server = new ScriptedServer();
    server.answer = ({ changes }) =>
      changes.map((c) => applied(c, 2, { name: 2 }));
    assert.equal(await new SyncEngine(store, server).push(), true);
    assert.equal(server.pushes.length, 1);
    const [sent] = server.pushes[0]?.changes ?? [];
    assert.equal(sent?.op, "update");
    assert.equal(sent?.record_id, SITE);
    assert.deepEqual(sent?.fields, { name: "Edited before the kill" });
    assert.deepEqual(sent?.base, { name: 0 });
    store.close();
  });

  it("a send cut off by a kill is queued again on restart, not lost", () => {
    const dbPath = tempDbPath();
    seededStore(dbPath).close();

    runAndKill(dbPath, "upload");

    const store = DeviceStore.open(nodeSqliteDriver(dbPath));
    assert.equal(store.recordSyncState("site", SITE), "queued");
    assert.equal(store.pendingCount(), 1);
    assert.equal(store.outbox()[0]?.attempts, 1);
    store.close();
  });
});

describe("device store: the five sync states", () => {
  it("moves a record through saved, queued, uploading, synced and needs review", async () => {
    const store = seededStore();
    const server = new ScriptedServer();
    const engine = new SyncEngine(store, server);
    assert.equal(store.recordSyncState("site", SITE), "synced");

    store.update("site", SITE, { name: "North Plant A" });
    assert.equal(store.recordSyncState("site", SITE), "saved_on_device");

    const offline: Transport = {
      push: () => Promise.reject(new Error("offline")),
      pull: () => Promise.reject(new Error("offline")),
    };
    assert.equal(await new SyncEngine(store, offline).push(), false);
    assert.equal(store.recordSyncState("site", SITE), "queued");

    let release: () => void = () => {};
    let seenWhileSending: string | undefined;
    server.answer = async ({ changes }) => {
      seenWhileSending = store.recordSyncState("site", SITE);
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return changes.map((c) => applied(c, 2, { name: 2 }));
    };
    const sending = engine.push();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(seenWhileSending, "uploading");
    release();
    assert.equal(await sending, true);
    assert.equal(store.recordSyncState("site", SITE), "synced");

    store.update("site", SITE, { name: "North Plant B" });
    server.answer = ({ changes }) =>
      changes.map((c) => ({
        change_id: c.change_id,
        outcome: "conflict",
        record_version: 3,
        field_versions: { name: 3 },
        conflicts: [{ id: CONFLICT, field: "name" }],
      }));
    await engine.push();
    assert.equal(store.recordSyncState("site", SITE), "needs_review");

    store.applyPull(
      pullOf([
        SITE,
        [
          siteRow(SITE, 3, { name: "Someone else's name" }, { name: 3 }),
          conflictRow(1, "open"),
        ],
      ]),
    );
    assert.equal(store.recordSyncState("site", SITE), "needs_review");
    assert.equal(store.record("site", SITE)?.data.name, "Someone else's name");

    store.applyPull(pullOf([SITE, [conflictRow(2, "resolved")]]));
    assert.equal(store.recordSyncState("site", SITE), "synced");
    store.close();
  });
});

describe("device store: a device's own queued edits", () => {
  it("sends a second edit to the same field only after the first, rebased on what it wrote", async () => {
    const store = seededStore();
    const server = new ScriptedServer();
    server.answer = ({ changes }) =>
      changes.map((c) => applied(c, 7, { name: 7, currency: 7 }));
    store.update("site", SITE, { name: "First" });
    store.update("site", SITE, { name: "Second", currency: "USD" });
    assert.equal(store.record("site", SITE)?.data.name, "Second");

    await new SyncEngine(store, server).push();

    assert.equal(server.pushes.length, 2);
    assert.deepEqual(
      server.pushes.map((p) => p.changes.map((c) => c.fields.name)),
      [["First"], ["Second"]],
    );
    assert.deepEqual(server.pushes[1]?.changes[0]?.base, {
      name: 7,
      currency: 0,
    });
    store.close();
  });

  it("an edit made after a receipt but before the next pull builds on that receipt", async () => {
    const store = seededStore();
    const server = new ScriptedServer();
    server.answer = ({ changes }) =>
      changes.map((c) => applied(c, 4, { name: 4 }));
    const engine = new SyncEngine(store, server);
    store.update("site", SITE, { name: "First" });
    await engine.push();
    assert.equal(store.record("site", SITE)?.data.name, "First");

    store.update("site", SITE, { name: "Second" });
    await engine.push();
    assert.deepEqual(server.pushes[1]?.changes[0]?.base, { name: 4 });
    store.close();
  });

  it("an edit to a field another device changed keeps the base the person saw", async () => {
    const store = seededStore();
    store.update("site", SITE, { name: "Mine" });
    store.applyPull(
      pullOf([SITE, [siteRow(SITE, 2, { name: "Theirs" }, { name: 2 })]]),
    );
    assert.equal(store.record("site", SITE)?.data.name, "Mine");
    store.update("site", SITE, { name: "Mine again" });
    const bases = store.outbox().map((e) => e.change.base);
    assert.deepEqual(bases, [{ name: 0 }, { name: 0 }]);
    store.close();
  });

  it("different records go in one batch", async () => {
    const store = seededStore();
    store.applyPull(
      pullOf(
        [SITE, [siteRow(SITE, 1, { name: "North Plant" })]],
        [OTHER_SITE, [siteRow(OTHER_SITE, 1, { name: "South Plant" })]],
      ),
    );
    const server = new ScriptedServer();
    server.answer = ({ changes }) =>
      changes.map((c) => applied(c, 2, { name: 2 }));
    store.update("site", SITE, { name: "North 2" });
    store.update("site", OTHER_SITE, { name: "South 2" });
    await new SyncEngine(store, server).push();
    assert.equal(server.pushes.length, 1);
    assert.equal(server.pushes[0]?.changes.length, 2);
    store.close();
  });
});

describe("device store: receipts and pulls", () => {
  it("a refused change drops out of what the person sees", async () => {
    const store = seededStore();
    const server = new ScriptedServer();
    server.answer = ({ changes }) =>
      changes.map((c) => ({
        change_id: c.change_id,
        outcome: "refused",
        reason: "not_a_member",
      }));
    store.update("site", SITE, { name: "Not allowed" });
    await new SyncEngine(store, server).push();
    assert.equal(store.record("site", SITE)?.data.name, "North Plant");
    assert.equal(store.outbox()[0]?.receipt?.outcome, "refused");
    store.close();
  });

  it("a pulled row replaces the device's copy only when its version is higher", () => {
    const store = seededStore();
    store.applyPull(
      pullOf([SITE, [siteRow(SITE, 3, { name: "Version 3" }, { name: 3 })]]),
    );
    store.applyPull(
      pullOf([SITE, [siteRow(SITE, 2, { name: "Version 2" }, { name: 2 })]]),
    );
    store.applyPull(
      pullOf([SITE, [siteRow(SITE, 3, { name: "Version 3" }, { name: 3 })]]),
    );
    assert.equal(store.record("site", SITE)?.data.name, "Version 3");
    assert.equal(store.record("site", SITE)?.version, 3);
    store.close();
  });

  it("drops records of a site the person left, but keeps their unsent changes", () => {
    const store = seededStore();
    store.applyPull(
      pullOf(
        [SITE, [siteRow(SITE, 1, { name: "North Plant" })]],
        [OTHER_SITE, [siteRow(OTHER_SITE, 1, { name: "South Plant" })]],
      ),
    );
    store.update("site", OTHER_SITE, { name: "Queued before leaving" });
    store.applyPull(pullOf([SITE, []]));
    assert.deepEqual(
      store.records("site").map((r) => r.id),
      [SITE],
    );
    assert.deepEqual(Object.keys(store.cursors()), [SITE]);
    assert.equal(store.pendingCount(), 1);
    store.close();
  });

  it("a created record shows at once and gives way to the server's copy", async () => {
    const store = seededStore();
    const { record_id } = store.create("site", SITE, { name: "New one" });
    assert.equal(store.record("site", record_id)?.data.name, "New one");
    assert.equal(store.recordSyncState("site", record_id), "saved_on_device");
    assert.match(
      record_id,
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );

    const server = new ScriptedServer();
    server.answer = ({ changes }) => changes.map((c) => applied(c, 1, {}));
    await new SyncEngine(store, server).push();
    assert.equal(store.record("site", record_id)?.data.name, "New one");
    assert.equal(store.recordSyncState("site", record_id), "synced");

    store.applyPull(
      pullOf([SITE, [siteRow(record_id, 1, { name: "New one, trimmed" })]]),
    );
    assert.equal(
      store.record("site", record_id)?.data.name,
      "New one, trimmed",
    );
    store.close();
  });
});
