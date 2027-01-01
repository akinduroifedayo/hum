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
  TransportError,
} from "../src/device/index.ts";
import { nodeSqliteDriver } from "../src/device/node-sqlite.ts";
import type {
  Change,
  PullResponse,
  PushRequest,
  Receipt,
  RefusalReason,
  SyncedRow,
} from "../src/protocol.ts";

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

it("reads the pulled copy of an edited record and excludes a pulled tombstone", () => {
  const store = seededStore();
  try {
    const removed = siteRow(OTHER_SITE, 2, { name: "Removed" });
    removed.row.deleted_at = "2026-12-01T00:00:00.000Z";
    store.applyPull(pullOf([SITE, []], [OTHER_SITE, [removed]]));
    store.update("site", SITE, { name: "Device edit" });
    assert.equal(store.record("site", SITE)?.data.name, "Device edit");
    assert.deepEqual(
      store
        .confirmedRecords("site")
        .map((record) => [record.id, record.data.name]),
      [[SITE, "North Plant"]],
    );
  } finally {
    store.close();
  }
});

it("stamps an entry on a work order with the status version this phone showed (#177)", () => {
  const store = seededStore();
  const ORDER = "4d2a0c1e-7b3f-4e8a-9c6d-2f1e0a9b8c7d";
  const CYCLE = "5d2a0c1e-7b3f-4e8a-9c6d-2f1e0a9b8c7d";
  try {
    store.applyPull(
      pullOf([
        SITE,
        [
          {
            table: "work_order",
            row: {
              id: ORDER,
              site_id: SITE,
              title: "Realign conveyor drive",
              status: "complete",
              version: 6,
              field_versions: { status: 6 },
            },
          },
          {
            table: "serial_spare_repair_cycle",
            row: {
              id: CYCLE,
              site_id: SITE,
              repair_work_order_id: ORDER,
              version: 1,
              field_versions: {},
            },
          },
        ],
      ]),
    );
    store.create("work_order_time", SITE, {
      work_order_id: ORDER,
      person_id: ORG,
      kind: "start",
      started_at: "2026-12-07T09:00:00.000Z",
    });
    store.create(
      "work_order_closeout",
      SITE,
      { note: "Belt replaced" },
      undefined,
      ORDER,
    );
    // Nothing to compare for a record with no work order, or one this
    // phone never pulled: Hum takes it as seen.
    store.create("work_order_time", SITE, {
      work_order_id: OTHER_SITE,
      person_id: ORG,
      kind: "start",
      started_at: "2026-12-07T09:00:00.000Z",
    });
    store.create("serial_spare_repair_cycle", SITE, {
      original_issue_id: ORG,
      repair_work_order_id: ORDER,
    });
    store.create("serial_spare_action", SITE, {
      cycle_id: CYCLE,
      outcome: "pass",
    });
    assert.deepEqual(
      store.outbox().map((e) => [e.change.table, e.change.seen_status]),
      [
        ["work_order_time", 6],
        ["work_order_closeout", 6],
        ["work_order_time", undefined],
        ["serial_spare_repair_cycle", 6],
        ["serial_spare_action", 6],
      ],
    );
  } finally {
    store.close();
  }
});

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

function refused(change: Change, reason: RefusalReason): Receipt {
  return { change_id: change.change_id, outcome: "refused", reason };
}

function probeRow(id: string, label: string): SyncedRow {
  return {
    table: "sync_probe",
    row: { id, site_id: SITE, label, version: 1, field_versions: {} },
  };
}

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

describe("device sync sends equipment flag photos", () => {
  it("drains queued photos in small batches without advancing later changes", async () => {
    const store = seededStore();
    try {
      const changes = Array.from({ length: 5 }, (_, index) => [
        store.create("equipment_flag_photo", SITE, { data: "/9j/AA==" }),
        store.create("equipment_flag", SITE, { name: `Flag ${index + 1}` }),
      ]).flat();
      const server = new ScriptedServer();
      server.answer = ({ changes }) =>
        changes.map((change) => applied(change, 1, {}));

      assert.equal(await new SyncEngine(store, server).push(), true);
      assert.deepEqual(
        server.pushes.map(
          ({ changes }) =>
            changes.filter(({ table }) => table === "equipment_flag_photo")
              .length,
        ),
        [2, 2, 1],
      );
      assert.deepEqual(
        server.pushes.flatMap(({ changes }) =>
          changes.map(({ change_id }) => change_id),
        ),
        changes.map(({ change_id }) => change_id),
      );
      assert.equal(store.pendingCount(), 0);
    } finally {
      store.close();
    }
  });
});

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

  it("a save cut off by a kill mid-send is still waiting on restart, not lost", () => {
    const dbPath = tempDbPath();
    seededStore(dbPath).close();

    runAndKill(dbPath, "upload");

    const store = DeviceStore.open(nodeSqliteDriver(dbPath));
    assert.equal(store.recordSyncState("site", SITE), "saved_on_device");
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
    assert.equal(store.recordSyncState("site", SITE), "saved_on_device");
    store.queueSaved();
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
    assert.equal(store.recordSyncState("site", SITE), "uploading");
    store.applyPull(
      pullOf([
        SITE,
        [siteRow(SITE, 2, { name: "North Plant A" }, { name: 2 })],
      ]),
    );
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
    assert.equal(store.recordsWithSync("site")[0]?.sync, "needs_review");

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
    assert.equal(store.recordsWithSync("site")[0]?.sync, "needs_review");
    assert.equal(store.record("site", SITE)?.data.name, "Someone else's name");

    store.applyPull(pullOf([SITE, [conflictRow(2, "resolved")]]));
    assert.equal(store.recordSyncState("site", SITE), "synced");
    assert.equal(store.recordsWithSync("site")[0]?.sync, "synced");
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

  it("a correction after a refused edit builds on the device's own accepted edit", async () => {
    const store = seededStore();
    const server = new ScriptedServer();
    server.answer = ({ changes }) =>
      changes.map((c) =>
        c.fields.name === ""
          ? refused(c, "invalid")
          : applied(c, 2, { name: 2 }),
      );
    const engine = new SyncEngine(store, server);
    store.update("site", SITE, { name: "First" });
    await engine.push();
    store.update("site", SITE, { name: "" });
    await engine.push();

    store.update("site", SITE, { name: "Corrected" });
    await engine.push();

    assert.deepEqual(
      server.pushes.map((p) => p.changes.map((c) => [c.fields.name, c.base])),
      [
        [["First", { name: 0 }]],
        [["", { name: 2 }]],
        [["Corrected", { name: 2 }]],
      ],
    );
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
  it("a refused change stays on the record as needs review with its reason, and later changes still send", async () => {
    const store = seededStore();
    const server = new ScriptedServer();
    server.answer = ({ changes }) =>
      changes.map((c) =>
        c.fields.time_zone === "Mars/Olympus"
          ? refused(c, "invalid")
          : applied(c, 2, { currency: 2 }),
      );
    const zone = store.update("site", SITE, { time_zone: "Mars/Olympus" });
    store.update("site", SITE, { currency: "USD" });

    await new SyncEngine(store, server).push();

    assert.deepEqual(
      server.pushes.map((p) => p.changes.map((c) => c.fields)),
      [[{ time_zone: "Mars/Olympus" }], [{ currency: "USD" }]],
    );
    assert.equal(store.pendingCount(), 0);
    store.applyPull(
      pullOf([
        SITE,
        [
          siteRow(
            SITE,
            2,
            { name: "North Plant", currency: "USD" },
            { currency: 2 },
          ),
        ],
      ]),
    );
    assert.equal(store.record("site", SITE)?.data.time_zone, "Mars/Olympus");
    assert.equal(store.record("site", SITE)?.data.currency, "USD");
    assert.equal(store.recordSyncState("site", SITE), "needs_review");
    assert.deepEqual(
      store
        .refusedChanges("site", SITE)
        .map((r) => [r.change.change_id, r.reason]),
      [[zone, "invalid"]],
    );

    store.update("site", SITE, { name: "Workshop" });
    const local = store.create("site", SITE, { name: "Storehouse" });
    const views = new Map(
      store.recordsWithSync("site").map((v) => [v.record.id, v]),
    );
    const existing = views.get(SITE);
    assert.equal(existing?.record.data.name, "Workshop");
    assert.equal(existing?.record.data.time_zone, "Mars/Olympus");
    assert.equal(existing?.record.data.currency, "USD");
    assert.equal(existing?.sync, "needs_review");
    assert.equal(existing?.refusal?.change.change_id, zone);
    assert.equal(existing?.refusal?.reason, "invalid");
    const added = views.get(local.record_id);
    assert.equal(added?.record.data.name, "Storehouse");
    assert.equal(added?.sync, "saved_on_device");
    assert.equal(added?.refusal, null);
    store.close();
  });

  it("a later accepted edit replaces a refused value, also after a pull", async () => {
    const store = seededStore();
    const server = new ScriptedServer();
    server.answer = ({ changes }) =>
      changes.map((c) =>
        c.fields.name === ""
          ? refused(c, "invalid")
          : applied(c, 2, { name: 2 }),
      );
    store.update("site", SITE, { name: "" });
    store.update("site", SITE, { name: "Fixed" });
    await new SyncEngine(store, server).push();
    store.applyPull(
      pullOf([SITE, [siteRow(SITE, 2, { name: "Fixed" }, { name: 2 })]]),
    );
    store.applyPull(
      pullOf([SITE, [siteRow(SITE, 3, { name: "Theirs" }, { name: 3 })]]),
    );
    assert.equal(store.record("site", SITE)?.data.name, "Theirs");
    store.close();
  });

  it("a correction over a refused value still catches another device's edit", async () => {
    const store = seededStore();
    const server = new ScriptedServer();
    server.answer = ({ changes }) => changes.map((c) => refused(c, "invalid"));
    store.update("site", SITE, { name: "" });
    await new SyncEngine(store, server).push();
    store.applyPull(
      pullOf([SITE, [siteRow(SITE, 3, { name: "Theirs" }, { name: 3 })]]),
    );
    assert.equal(store.record("site", SITE)?.data.name, "");
    store.update("site", SITE, { name: "Corrected" });
    assert.deepEqual(store.outbox().at(-1)?.change.base, { name: 0 });
    store.close();
  });

  it("a corrected resend keeps the base of an untouched field", async () => {
    const store = seededStore();
    const server = new ScriptedServer();
    server.answer = ({ changes }) => changes.map((c) => refused(c, "invalid"));
    const first = store.update("site", SITE, { name: "", currency: "USD" });
    await new SyncEngine(store, server).push();
    store.applyPull(
      pullOf([
        SITE,
        [siteRow(SITE, 3, { name: "Theirs" }, { name: 2, currency: 3 })],
      ]),
    );
    const resent = store.resend(first, { name: "Workshop" });
    const change = store
      .outbox()
      .find((e) => e.change.change_id === resent)?.change;
    assert.deepEqual(change?.fields, { name: "Workshop", currency: "USD" });
    assert.deepEqual(change?.base, { name: 2, currency: 0 });
    assert.equal(store.record("site", SITE)?.data.currency, "USD");
    store.close();
  });

  it("sending every refused edit again keeps what each field was typed against", async () => {
    const store = seededStore();
    const server = new ScriptedServer();
    server.answer = ({ changes }) => changes.map((c) => refused(c, "invalid"));
    const first = store.update("site", SITE, { name: "Early", currency: "" });
    const second = store.update("site", SITE, { name: "Late", currency: "" });
    await new SyncEngine(store, server).syncUntilDrained();
    store.applyPull(
      pullOf([
        SITE,
        [siteRow(SITE, 3, { name: "Theirs" }, { name: 2, currency: 3 })],
      ]),
    );
    store.resendRefused("site", SITE, { currency: "USD" });
    assert.deepEqual(
      store
        .outbox()
        .filter((e) => e.state !== "sent")
        .map(({ change }) => [change.fields, change.base, change.resends]),
      [first, second].map((id) => [
        { name: "Late", currency: "USD" },
        { name: 0, currency: 0 },
        id,
      ]),
    );
    store.close();
  });

  it("a refused command goes again only as the same command, and stays held until Hum answers", async () => {
    const store = seededStore();
    const JOB = "5a1e0000-0000-4000-8000-000000001725";
    const server = new ScriptedServer();
    server.answer = ({ changes }) => changes.map((c) => refused(c, "invalid"));
    const engine = new SyncEngine(store, server);
    const shown = () =>
      store.refusedChanges("work_order", JOB).map((r) => r.change.change_id);
    const held = () => store.outbox().map((e) => e.change.change_id);
    const first = store.command(
      "work_order",
      JOB,
      { kind: "complete", from: "a" },
      SITE,
    );
    const other = store.command(
      "work_order",
      JOB,
      { kind: "complete", from: "b" },
      SITE,
    );
    await engine.syncUntilDrained();
    assert.throws(() => store.resendCommand(first, { kind: "close" }));
    const again = store.resendCommand(first, { kind: "complete", from: "c" });
    assert.deepEqual(shown(), [other]);
    assert.ok(held().includes(first), "until the answer");
    await engine.syncUntilDrained();
    assert.deepEqual(shown(), [other, again]);
    assert.ok(!held().includes(first));
    assert.ok(store.outbox().every((e) => e.change.op !== "discard"));
    store.close();
  });

  it("a change refused because the person left the site leaves with the site's records", async () => {
    const store = seededStore();
    const server = new ScriptedServer();
    server.answer = ({ changes }) =>
      changes.map((c) => refused(c, "not_a_member"));
    store.update("site", SITE, { name: "Not allowed" });
    await new SyncEngine(store, server).push();

    store.applyPull({ sites: [], pages: [] });

    assert.equal(store.record("site", SITE), undefined);
    assert.deepEqual(store.refusedChanges("site", SITE), []);
    assert.deepEqual(store.outbox(), []);
    store.close();
  });

  it("nothing of a site comes back after the person leaves it", async () => {
    const store = seededStore();
    const server = new ScriptedServer();
    server.answer = ({ changes }) =>
      changes.map((c) => applied(c, 1, { label: 1 }));
    const engine = new SyncEngine(store, server);
    const pulled = store.create("sync_probe", SITE, { label: "Pump 7" });
    const notYetPulled = store.create("sync_probe", SITE, { label: "Pump 8" });
    await engine.push();
    store.applyPull(pullOf([SITE, [probeRow(pulled.record_id, "Pump 7")]]));

    store.applyPull({ sites: [], pages: [] });

    assert.deepEqual(store.records("sync_probe"), []);
    assert.equal(store.record("sync_probe", notYetPulled.record_id), undefined);
    assert.deepEqual(store.records("site"), []);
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

  it("an applied change reads Uploading until a pull brings its version, everywhere the record's state shows (#263)", () => {
    const store = seededStore();
    const edit = store.update("site", SITE, { name: "North Plant A" });
    const move = store.command("site", SITE, { kind: "state" });
    const shown = () => ({
      record: store.recordSyncState("site", SITE),
      list: store.recordsWithSync("site")[0]?.sync,
      commands: store.commandsShown("site").length,
    });
    const [first, second] = store.outbox();
    assert.ok(first && second);
    store.applyReceipts([applied(first.change, 2, { name: 2 })]);
    assert.deepEqual(shown(), {
      record: "saved_on_device",
      list: "saved_on_device",
      commands: 1,
    });
    store.applyReceipts([applied(second.change, 3, {})]);
    assert.deepEqual(shown(), {
      record: "uploading",
      list: "uploading",
      commands: 1,
    });
    assert.deepEqual(
      store.outbox().map((e) => [e.change.change_id, e.awaitingCopy]),
      [
        [edit, true],
        [move, true],
      ],
    );

    store.applyPull(
      pullOf([
        SITE,
        [siteRow(SITE, 2, { name: "North Plant A" }, { name: 2 })],
      ]),
    );
    assert.deepEqual(shown(), {
      record: "uploading",
      list: "uploading",
      commands: 1,
    });
    store.applyPull(
      pullOf([
        SITE,
        [siteRow(SITE, 3, { name: "North Plant A" }, { name: 2 })],
      ]),
    );
    assert.deepEqual(shown(), {
      record: "synced",
      list: "synced",
      commands: 0,
    });

    const again = store.update("site", SITE, { name: "North Plant B" });
    const [refusal] = store.outbox();
    assert.ok(refusal?.change.change_id === again);
    store.applyReceipts([refused(refusal.change, "invalid")]);
    assert.deepEqual(shown(), {
      record: "needs_review",
      list: "needs_review",
      commands: 0,
    });
    store.close();
  });

  it("keeps company-wide rows, such as work order sub-types, when the site that brought them is left or downloaded again", () => {
    const store = seededStore();
    const subType = {
      table: "work_sub_type",
      row: {
        id: "5b1e0c2d-3f4a-4b5c-8d6e-7f8091a2b3c4",
        organisation_id: ORG,
        work_type: "corrective",
        name: "Belts and drives",
        deleted_at: null,
        version: 1,
        field_versions: {},
      },
    };
    store.applyPull(
      pullOf(
        [SITE, [siteRow(SITE, 1, { name: "North Plant" })]],
        [
          OTHER_SITE,
          [siteRow(OTHER_SITE, 1, { name: "South Plant" }), subType],
        ],
      ),
    );
    store.applyPull(pullOf([SITE, []]));
    assert.deepEqual(
      store.records("work_sub_type").map((r) => r.data.name),
      ["Belts and drives"],
    );
    store.startRedownload(SITE);
    store.applyPull(
      pullOf([SITE, [siteRow(SITE, 2, { name: "North Plant" })]]),
    );
    assert.equal(store.records("work_sub_type").length, 1);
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
    assert.equal(store.recordSyncState("site", record_id), "uploading");

    store.applyPull(
      pullOf([SITE, [siteRow(record_id, 1, { name: "New one, trimmed" })]]),
    );
    assert.equal(store.recordSyncState("site", record_id), "synced");
    assert.equal(
      store.record("site", record_id)?.data.name,
      "New one, trimmed",
    );
    store.close();
  });
});

describe("device store: dropping changes the server confirmed", () => {
  const changeIds = (store: DeviceStore) =>
    store.outbox().map((e) => e.change.change_id);

  it("drops a sent change once a pull brings back the version it wrote", async () => {
    const store = seededStore();
    const server = new ScriptedServer();
    server.answer = ({ changes }) =>
      changes.map((c) => applied(c, 2, { name: 2 }));
    store.update("site", SITE, { name: "Mine" });
    await new SyncEngine(store, server).push();

    store.applyPull(
      pullOf([SITE, [siteRow(SITE, 2, { name: "Mine" }, { name: 2 })]]),
    );

    assert.deepEqual(store.outbox(), []);
    assert.equal(store.record("site", SITE)?.data.name, "Mine");
    assert.equal(store.recordSyncState("site", SITE), "synced");
    store.update("site", SITE, { name: "Mine again" });
    assert.deepEqual(store.outbox()[0]?.change.base, { name: 2 });
    store.close();
  });

  it("drops a created and then removed record's changes once the removal is pulled", async () => {
    const store = seededStore();
    const server = new ScriptedServer();
    const engine = new SyncEngine(store, server);
    server.answer = ({ changes }) => changes.map((c) => applied(c, 1, {}));
    const { record_id } = store.create("sync_probe", SITE, { label: "Bin" });
    await engine.push();
    store.remove("sync_probe", record_id);
    server.answer = ({ changes }) =>
      changes.map((c) => applied(c, 2, { deleted_at: 2 }));
    await engine.push();

    const removedAt = "2026-12-01T10:00:00.000Z";
    store.applyPull(
      pullOf([
        SITE,
        [
          {
            table: "sync_probe",
            row: {
              ...probeRow(record_id, "Bin").row,
              deleted_at: removedAt,
              version: 2,
              field_versions: { deleted_at: 2 },
            },
          },
        ],
      ]),
    );

    assert.deepEqual(store.outbox(), []);
    assert.equal(
      store.record("sync_probe", record_id)?.data.deleted_at,
      removedAt,
    );
    assert.equal(store.recordSyncState("sync_probe", record_id), "synced");
    store.close();
  });

  it("keeps a sent change until a pull brings back the version it wrote", async () => {
    const store = seededStore();
    const server = new ScriptedServer();
    server.answer = ({ changes }) =>
      changes.map((c) => applied(c, 3, { name: 3 }));
    const sent = store.update("site", SITE, { name: "Mine" });
    await new SyncEngine(store, server).push();

    store.applyPull(
      pullOf([SITE, [siteRow(SITE, 2, { name: "Older" }, { name: 2 })]]),
    );

    assert.deepEqual(changeIds(store), [sent]);
    assert.equal(store.record("site", SITE)?.data.name, "Mine");
    store.update("site", SITE, { name: "Mine again" });
    assert.deepEqual(store.outbox()[1]?.change.base, { name: 3 });
    store.close();
  });

  it("keeps a refused change and the accepted one that replaced it", async () => {
    const store = seededStore();
    const server = new ScriptedServer();
    server.answer = ({ changes }) =>
      changes.map((c) =>
        c.fields.name === ""
          ? refused(c, "invalid")
          : applied(c, 2, { name: 2 }),
      );
    const bad = store.update("site", SITE, { name: "" });
    const fixed = store.update("site", SITE, { name: "Fixed" });
    await new SyncEngine(store, server).push();

    store.applyPull(
      pullOf([SITE, [siteRow(SITE, 2, { name: "Fixed" }, { name: 2 })]]),
    );

    assert.deepEqual(changeIds(store), [bad, fixed]);
    assert.equal(store.record("site", SITE)?.data.name, "Fixed");
    assert.equal(store.recordSyncState("site", SITE), "needs_review");
    assert.deepEqual(
      store.refusedChanges("site", SITE).map((r) => r.change.change_id),
      [bad],
    );
    store.close();
  });

  it("drops an accepted change made before a refused one", async () => {
    const store = seededStore();
    const server = new ScriptedServer();
    server.answer = ({ changes }) =>
      changes.map((c) =>
        c.fields.name === ""
          ? refused(c, "invalid")
          : applied(c, 2, { name: 2 }),
      );
    store.update("site", SITE, { name: "First" });
    const bad = store.update("site", SITE, { name: "" });
    await new SyncEngine(store, server).push();

    store.applyPull(
      pullOf([SITE, [siteRow(SITE, 2, { name: "First" }, { name: 2 })]]),
    );

    assert.deepEqual(changeIds(store), [bad]);
    assert.equal(store.record("site", SITE)?.data.name, "");
    assert.equal(store.recordSyncState("site", SITE), "needs_review");
    store.close();
  });

  it("keeps a conflicting change until its conflict is pulled", async () => {
    const store = seededStore();
    const server = new ScriptedServer();
    server.answer = ({ changes }) =>
      changes.map((c) => ({
        change_id: c.change_id,
        outcome: "conflict",
        record_version: 3,
        field_versions: { name: 3 },
        conflicts: [{ id: CONFLICT, field: "name" }],
      }));
    const clash = store.update("site", SITE, { name: "Mine" });
    await new SyncEngine(store, server).push();
    const theirs = siteRow(SITE, 3, { name: "Theirs" }, { name: 3 });

    store.applyPull(pullOf([SITE, [theirs]]));
    assert.deepEqual(changeIds(store), [clash]);
    assert.equal(store.recordSyncState("site", SITE), "needs_review");

    store.applyPull(pullOf([SITE, [theirs, conflictRow(1, "open")]]));
    assert.deepEqual(store.outbox(), []);
    assert.equal(store.recordSyncState("site", SITE), "needs_review");
    assert.equal(store.record("site", SITE)?.data.name, "Theirs");

    store.applyPull(pullOf([SITE, [conflictRow(2, "resolved")]]));
    assert.equal(store.recordSyncState("site", SITE), "synced");
    store.close();
  });

  it("never drops a change the server has not answered, also after a restart", async () => {
    const dbPath = tempDbPath();
    const store = seededStore(dbPath);
    const newer = siteRow(SITE, 5, { name: "Theirs" }, { name: 5 });
    const saved = store.update("site", SITE, { name: "Saved" });
    store.applyPull(pullOf([SITE, [newer]]));
    assert.deepEqual(changeIds(store), [saved]);

    store.queueSaved();
    store.applyPull(pullOf([SITE, [newer]]));
    assert.deepEqual(changeIds(store), [saved]);

    const server = new ScriptedServer();
    let release: () => void = () => {};
    server.answer = async () => {
      store.applyPull(pullOf([SITE, [newer]]));
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return [];
    };
    const sending = new SyncEngine(store, server).push();
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(
      store.outbox().map((e) => [e.change.change_id, e.state]),
      [[saved, "uploading"]],
    );
    release();
    await sending;
    store.close();

    const reopened = DeviceStore.open(nodeSqliteDriver(dbPath));
    reopened.applyPull(pullOf([SITE, [newer]]));
    assert.deepEqual(changeIds(reopened), [saved]);
    assert.equal(reopened.record("site", SITE)?.data.name, "Saved");
    assert.equal(reopened.recordSyncState("site", SITE), "queued");
    reopened.close();
  });
});

describe("device store: downloading a site again after its cursor is refused", () => {
  const page = (
    site: string,
    rows: SyncedRow[],
    more: boolean,
    cursor: string,
  ): PullResponse => ({
    sites: [SITE, OTHER_SITE],
    pages: [{ site_id: site, cursor, rows, more }],
  });
  const P1 = "11111111-1111-4111-8111-111111111111";
  const P2 = "22222222-2222-4222-8222-222222222222";

  function heldStore(dbPath = tempDbPath()): DeviceStore {
    const store = DeviceStore.open(nodeSqliteDriver(dbPath));
    store.applyPull(
      pullOf(
        [
          SITE,
          [
            siteRow(SITE, 5, { name: "Old server" }, { name: 5 }),
            probeRow(P1, "Pump 1"),
            probeRow(P2, "Pump 2"),
          ],
        ],
        [OTHER_SITE, [siteRow(OTHER_SITE, 1, { name: "South Plant" })]],
      ),
    );
    return store;
  }

  it("keeps showing the old copy until the whole new copy is in, then shows exactly the server's", () => {
    const store = heldStore();
    store.startRedownload(SITE);
    assert.deepEqual(Object.keys(store.cursors()), [OTHER_SITE]);

    store.applyPull(
      page(
        SITE,
        [siteRow(SITE, 3, { name: "Restored" }, { name: 3 })],
        true,
        "c1",
      ),
    );
    assert.equal(store.record("site", SITE)?.data.name, "Old server");
    assert.equal(store.cursors()[SITE], "c1");

    store.applyPull(
      page(SITE, [probeRow(P1, "Pump 1, restored")], false, "c2"),
    );
    assert.equal(store.record("site", SITE)?.data.name, "Restored");
    assert.equal(store.record("site", SITE)?.version, 3);
    assert.deepEqual(
      store.records("sync_probe").map((r) => r.data.label),
      ["Pump 1, restored"],
    );
    assert.equal(store.record("site", OTHER_SITE)?.data.name, "South Plant");
    assert.equal(store.cursors()[SITE], "c2");

    store.applyPull(
      page(
        SITE,
        [siteRow(SITE, 4, { name: "Next" }, { name: 4 })],
        false,
        "c3",
      ),
    );
    assert.equal(store.record("site", SITE)?.data.name, "Next");
    store.close();
  });

  it("goes on where it stopped after a restart", () => {
    const dbPath = tempDbPath();
    const store = heldStore(dbPath);
    store.startRedownload(SITE);
    store.applyPull(
      page(
        SITE,
        [siteRow(SITE, 3, { name: "Restored" }, { name: 3 })],
        true,
        "c1",
      ),
    );
    store.close();

    const reopened = DeviceStore.open(nodeSqliteDriver(dbPath));
    assert.equal(reopened.cursors()[SITE], "c1");
    assert.equal(reopened.record("site", SITE)?.data.name, "Old server");
    reopened.applyPull(page(SITE, [], false, "c2"));
    assert.equal(reopened.record("site", SITE)?.data.name, "Restored");
    assert.deepEqual(reopened.records("sync_probe"), []);
    reopened.close();
  });

  it("keeps refused and unsent changes, queues nothing again, and leaves other sites as they were", async () => {
    const store = heldStore();
    const server = new ScriptedServer();
    server.answer = ({ changes }) =>
      changes.map((c) =>
        c.fields.name === "" ? refused(c, "invalid") : applied(c, 2, {}),
      );
    const blank = store.update("site", SITE, { name: "" });
    store.update("sync_probe", P1, { label: "Pump 1, renamed" });
    const elsewhere = store.update("site", OTHER_SITE, { currency: "CHF" });
    await new SyncEngine(store, server).push();
    const unsent = store.update("site", SITE, { time_zone: "Asia/Tokyo" });
    const before = store.outbox();

    store.startRedownload(SITE);
    assert.deepEqual(store.outbox(), before);
    store.applyPull(
      page(
        SITE,
        [siteRow(SITE, 2, { name: "Restored" }, { name: 2 })],
        false,
        "c1",
      ),
    );

    const shown = store.record("site", SITE)?.data;
    assert.deepEqual([shown?.name, shown?.time_zone], ["", "Asia/Tokyo"]);
    assert.equal(store.recordSyncState("site", SITE), "needs_review");
    assert.equal(
      store.refusedChanges("site", SITE)[0]?.change.change_id,
      blank,
    );
    assert.equal(store.record("site", OTHER_SITE)?.data.currency, "CHF");
    assert.deepEqual(
      store.outbox().map((e) => e.change.change_id),
      [blank, elsewhere, unsent],
    );

    await new SyncEngine(store, server).push();
    assert.deepEqual(
      server.pushes.at(-1)?.changes.map((c) => c.change_id),
      [unsent],
    );
    assert.equal(store.pendingCount(), 0);
    store.close();
  });

  it("an accepted change the new copy does not hold stops showing, and the record reads as the server's copy", async () => {
    const store = heldStore();
    const server = new ScriptedServer();
    server.answer = ({ changes }) =>
      changes.map((c) => applied(c, 6, { currency: 6 }));
    store.update("site", SITE, { currency: "USD" });
    await new SyncEngine(store, server).push();
    const restored = siteRow(SITE, 3, { name: "Restored" }, { name: 3 });

    store.startRedownload(SITE);
    store.applyPull(page(SITE, [restored], true, "c1"));
    assert.equal(store.record("site", SITE)?.data.currency, "USD");
    store.applyPull(page(SITE, [], false, "c2"));

    assert.deepEqual(store.record("site", SITE)?.data, restored.row);
    assert.equal(store.recordSyncState("site", SITE), "synced");
    store.update("site", SITE, { currency: "GBP" });
    await new SyncEngine(store, server).push();
    assert.deepEqual(server.pushes.at(-1)?.changes[0]?.base, { currency: 0 });
    store.close();
  });

  it("an accepted change after a refused one on the same record keeps the refused value hidden", async () => {
    const store = heldStore();
    const server = new ScriptedServer();
    server.answer = ({ changes }) =>
      changes.map((c) =>
        c.fields.name === ""
          ? refused(c, "invalid")
          : applied(c, 6, { name: 6 }),
      );
    store.update("site", SITE, { name: "" });
    store.update("site", SITE, { name: "Renamed" });
    await new SyncEngine(store, server).push();
    assert.equal(store.record("site", SITE)?.data.name, "Renamed");

    store.startRedownload(SITE);
    store.applyPull(
      page(
        SITE,
        [siteRow(SITE, 3, { name: "Restored" }, { name: 3 })],
        false,
        "c1",
      ),
    );

    assert.equal(store.record("site", SITE)?.data.name, "Restored");
    assert.equal(store.recordSyncState("site", SITE), "needs_review");
    assert.equal(store.refusedChanges("site", SITE).length, 1);
    store.close();
  });

  it("downloads a refused site again in the same pull", async () => {
    const store = heldStore();
    let refusals = 0;
    const transport: Transport = {
      push: async () => ({ receipts: [] }),
      pull: async () => {
        if (refusals++ === 0)
          throw new TransportError("refused", 400, "cursor_refused", [SITE]);
        return page(
          SITE,
          [siteRow(SITE, 2, { name: "Restored" })],
          false,
          "c1",
        );
      },
    };

    assert.equal(await new SyncEngine(store, transport).pull(), true);

    assert.equal(store.record("site", SITE)?.data.name, "Restored");
    assert.deepEqual(store.records("sync_probe"), []);
    assert.equal(store.cursors()[SITE], "c1");
    store.close();
  });

  it("gives up with the error when the site is refused again, keeping the copy and every change", async () => {
    const store = heldStore();
    const server = new ScriptedServer();
    server.answer = ({ changes }) => changes.map((c) => refused(c, "invalid"));
    store.update("site", SITE, { name: "" });
    await new SyncEngine(store, server).push();
    store.update("site", SITE, { currency: "USD" });
    const refusal = new TransportError("refused", 400, "cursor_refused", [
      SITE,
    ]);
    let pulls = 0;
    const transport: Transport = {
      push: async () => ({ receipts: [] }),
      pull: async () => {
        pulls++;
        throw refusal;
      },
    };

    await assert.rejects(
      new SyncEngine(store, transport).pull(),
      (err) => err === refusal,
    );

    assert.equal(pulls, 2);
    assert.equal(store.record("site", SITE)?.data.name, "");
    assert.equal(store.record("site", SITE)?.data.currency, "USD");
    assert.deepEqual(
      store.records("sync_probe").map((r) => r.id),
      [P1, P2],
    );
    assert.equal(store.refusedChanges("site", SITE).length, 1);
    assert.equal(store.pendingCount(), 1);
    store.close();
  });
});

describe("device store: whole commands (#71)", () => {
  const ROOT = "a0000000-0000-4000-8000-000000000001";
  const CHILD = "a0000000-0000-4000-8000-000000000002";
  const assetRow = (id: string, version: number): SyncedRow => ({
    table: "asset",
    row: {
      id,
      site_id: SITE,
      name: id === ROOT ? "Mixer" : "Paddle",
      state: "in_service",
      version,
      field_versions: {},
    },
  });
  const moved = {
    kind: "move",
    from: { location_id: SITE, parent_id: null },
    to: { location_id: OTHER_SITE, parent_id: null },
  };

  it("keeps a command off the record's fields and lists it until the pulled copy holds it", () => {
    const store = seededStore();
    store.applyPull(pullOf([SITE, [assetRow(ROOT, 1)]]));
    const id = store.command("asset", ROOT, moved);
    assert.deepEqual(
      Object.keys(store.record("asset", ROOT)?.data ?? {}).sort(),
      ["field_versions", "id", "name", "site_id", "state", "version"],
    );
    assert.equal(store.recordSyncState("asset", ROOT), "saved_on_device");
    assert.deepEqual(
      store.commandsShown("asset").map((c) => c.change_id),
      [id],
    );
    const [sent] = store.outbox();
    assert.ok(sent);
    store.applyReceipts([applied(sent.change, 2, {})]);
    assert.equal(
      store.commandsShown("asset").length,
      1,
      "accepted, not pulled",
    );
    store.applyPull(pullOf([SITE, [assetRow(ROOT, 2)]]));
    assert.deepEqual(store.commandsShown("asset"), []);
    assert.deepEqual(store.outbox(), []);
  });

  it("a command carries the versions of the fields it was decided on, as the pulled copy had them", () => {
    const store = seededStore();
    const { table, row } = assetRow(ROOT, 4);
    store.applyPull(
      pullOf([
        SITE,
        [{ table, row: { ...row, field_versions: { location_id: 3 } } }],
      ]),
    );
    const seen = ["location_id", "parent_id"];
    store.command("asset", ROOT, moved, SITE, seen);
    store.command("asset", ROOT, moved);
    // A newer copy doesn't change what the first was decided on.
    store.applyPull(
      pullOf([
        SITE,
        [
          {
            table,
            row: { ...row, version: 6, field_versions: { location_id: 6 } },
          },
        ],
      ]),
    );
    store.command("asset", ROOT, moved, SITE, seen);
    assert.deepEqual(
      store.outbox().map((e) => e.change.base),
      [{ location_id: 3, parent_id: 0 }, {}, { location_id: 6, parent_id: 0 }],
    );
  });

  it("a refused command shows Needs review and is not listed as shown", () => {
    const store = seededStore();
    store.applyPull(pullOf([SITE, [assetRow(ROOT, 1)]]));
    store.command("asset", ROOT, moved);
    const [sent] = store.outbox();
    assert.ok(sent);
    store.applyReceipts([refused(sent.change, "invalid")]);
    assert.equal(store.recordSyncState("asset", ROOT), "needs_review");
    assert.deepEqual(store.commandsShown("asset"), []);
  });

  it("a command held behind an earlier change holds back every later change", () => {
    const store = seededStore();
    store.applyPull(pullOf([SITE, [assetRow(ROOT, 1), assetRow(CHILD, 1)]]));
    store.update("asset", ROOT, { name: "Mixer M-1" });
    store.command("asset", ROOT, moved);
    store.update("asset", CHILD, { name: "Paddle P-1" });
    store.queueSaved();
    assert.deepEqual(
      store.oldestQueuedPerRecord(50).map((c) => [c.record_id, c.op]),
      [[ROOT, "update"]],
    );
  });
});

describe("device store: late entries (#77)", () => {
  const REVIEW = "d00dfeed-2222-4333-8444-555566667777";
  const reviewRow = (status: "open" | "resolved"): SyncedRow => ({
    table: "sync_conflict",
    row: {
      id: REVIEW,
      site_id: SITE,
      table_name: "site",
      record_id: SITE,
      field: null,
      route: "review_queue",
      status,
      version: status === "open" ? 1 : 2,
      field_versions: {},
    },
  });

  it("stamps each change with the access generation the last pull gave", () => {
    const store = seededStore();
    store.update("site", SITE, { name: "Before any access" });
    store.applyPull({ ...pullOf([SITE, []]), access: 2 });
    store.update("site", SITE, { name: "After access 2" });
    assert.deepEqual(
      store.outbox().map((e) => e.change.access),
      [undefined, 2],
    );
  });

  it("a late receipt stops showing the entry as applied, isn't Needs review, and leaves once its entry is pulled", () => {
    const store = seededStore();
    store.update("site", SITE, { name: "Late name" });
    const [sent] = store.outbox();
    assert.ok(sent);
    const late: Receipt = {
      change_id: sent.change.change_id,
      outcome: "late",
      review_id: REVIEW,
      record_version: 1,
      field_versions: {},
      conflicts: [],
    };
    store.applyReceipts([late]);
    assert.equal(store.record("site", SITE)?.data.name, "North Plant");
    assert.equal(store.recordSyncState("site", SITE), "synced");
    store.applyPull(pullOf([SITE, []]));
    assert.equal(store.outbox().length, 1, "kept until the entry is pulled");
    store.applyPull(pullOf([SITE, [reviewRow("open")]]));
    assert.deepEqual(store.outbox(), []);
    assert.equal(
      store.recordSyncState("site", SITE),
      "synced",
      "an open late entry is not a clash",
    );
    store.applyReceipts([late]);
    assert.deepEqual(store.outbox(), [], "a replayed receipt adds nothing");
  });
});

describe("device store: a plan move's reason (#175)", () => {
  const ORDER = "e0000000-0000-4000-8000-000000000001";
  const orderRow: SyncedRow = {
    table: "work_order",
    row: {
      id: ORDER,
      site_id: SITE,
      title: "Replace drive belt",
      scheduled_day: "2026-12-08",
      version: 2,
      field_versions: { scheduled_day: 2 },
    },
  };

  it("sends the reason with the queued plan move, and again with its corrected resend", async () => {
    const store = seededStore();
    store.applyPull(pullOf([SITE, [orderRow]]));
    const server = new ScriptedServer();
    server.answer = ({ changes }) => changes.map((c) => refused(c, "invalid"));
    const first = store.update(
      "work_order",
      ORDER,
      { scheduled_day: "2026-12-12" },
      "Breakdown on line 3",
    );
    await new SyncEngine(store, server).push();
    store.resend(first, { scheduled_day: "2026-12-10" });
    await new SyncEngine(store, server).push();

    assert.deepEqual(
      server.pushes
        .flatMap((p) => p.changes)
        .map((c) => [c.fields.scheduled_day, c.reason, c.resends]),
      [
        ["2026-12-12", "Breakdown on line 3", undefined],
        ["2026-12-10", "Breakdown on line 3", first],
      ],
    );
    store.close();
  });

  it("queues no reason on a change that doesn't move a work order", () => {
    const store = seededStore();
    store.applyPull(pullOf([SITE, [orderRow]]));
    assert.throws(() =>
      store.update("work_order", ORDER, { title: "Belt" }, "Breakdown"),
    );
    assert.throws(() =>
      store.update("site", SITE, { name: "North" }, "Breakdown"),
    );
    assert.throws(() =>
      store.update("work_order", ORDER, { scheduled_day: "2026-12-10" }, " "),
    );
    assert.deepEqual(store.outbox(), []);
    store.close();
  });
});
