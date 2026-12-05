import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import {
  DeviceStore,
  SyncEngine,
  type Transport,
  TransportError,
} from "../src/device/index.ts";
import { nodeSqliteDriver } from "../src/device/node-sqlite.ts";
import type { PushRequest, Receipt } from "../src/protocol.ts";

const SITE = "6f1c2a52-0d0e-4b65-9a57-1f0d7c3b9a01";

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

function openStore(): DeviceStore {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-outbox-saved-"));
  dirs.push(dir);
  return DeviceStore.open(nodeSqliteDriver(path.join(dir, "device.sqlite")));
}

function hum(...answeredPerPush: number[]) {
  const pushes: string[][] = [];
  const transport: Transport = {
    async push(request: PushRequest) {
      const answer = answeredPerPush[pushes.length];
      pushes.push(request.changes.map((c) => c.change_id));
      if (answer === undefined)
        throw new TransportError("Network request failed");
      return {
        receipts: request.changes.slice(0, answer).map(
          (change): Receipt => ({
            change_id: change.change_id,
            outcome: "applied",
            record_version: 1,
            field_versions: {},
            conflicts: [],
          }),
        ),
      };
    },
    async pull() {
      throw new TransportError("Network request failed");
    },
  };
  return { transport, pushes };
}

describe("an upload Hum doesn't answer", () => {
  it("sends a save at once and leaves it Saved on device", async () => {
    const store = openStore();
    const hall = store.create("location", SITE, { name: "Packaging Hall" });
    const { transport, pushes } = hum();

    assert.equal(await new SyncEngine(store, transport).push(), false);

    assert.deepEqual(pushes, [[store.outbox()[0]?.change.change_id]]);
    assert.equal(
      store.recordSyncState("location", hall.record_id),
      "saved_on_device",
    );
    assert.equal(store.pendingCount("saved_on_device"), 1);
  });

  it("leaves Queued work Queued and a save beside it Saved on device", async () => {
    const store = openStore();
    const hall = store.create("location", SITE, { name: "Packaging Hall" });
    store.queueSaved();
    const line = store.create("location", SITE, { name: "Line 3" });
    const { transport, pushes } = hum();

    await new SyncEngine(store, transport).push();

    assert.equal(pushes[0]?.length, 2);
    assert.equal(store.recordSyncState("location", hall.record_id), "queued");
    assert.equal(
      store.recordSyncState("location", line.record_id),
      "saved_on_device",
    );
  });

  it("shows a save Uploading once Hum answers part of its push, and Queued, never Saved on device, when the rest goes unanswered", async () => {
    const store = openStore();
    const hall = store.create("location", SITE, { name: "Packaging Hall" });
    const line = store.create("location", SITE, { name: "Line 3" });
    const during: (string | undefined)[] = [];
    const answered = hum(1);
    const transport: Transport = {
      push(request) {
        during.push(store.recordSyncState("location", line.record_id));
        return answered.transport.push(request);
      },
      pull: answered.transport.pull,
    };

    assert.equal(await new SyncEngine(store, transport).push(), false);

    assert.deepEqual(during, ["saved_on_device", "uploading"]);
    assert.equal(
      store.recordSyncState("location", hall.record_id),
      "uploading",
      "applied, waiting for Hum's copy",
    );
    assert.equal(store.recordSyncState("location", line.record_id), "queued");
  });

  it("keeps a save Saved on device while Hum hasn't answered, and Queued work beside it Uploading", async () => {
    const store = openStore();
    const hall = store.create("location", SITE, { name: "Packaging Hall" });
    store.queueSaved();
    const line = store.create("location", SITE, { name: "Line 3" });
    let during: (string | undefined)[] = [];
    const transport: Transport = {
      async push() {
        during = [
          store.recordSyncState("location", hall.record_id),
          store.recordSyncState("location", line.record_id),
        ];
        throw new TransportError("Network request failed");
      },
      async pull() {
        throw new TransportError("Network request failed");
      },
    };

    await new SyncEngine(store, transport).push();

    assert.deepEqual(during, ["uploading", "saved_on_device"]);
  });

  it("keeps Queued work Queued during a try while Hum isn't answering", async () => {
    const store = openStore();
    const hall = store.create("location", SITE, { name: "Packaging Hall" });
    store.queueSaved();
    let during: string | undefined;
    const transport: Transport = {
      async push() {
        during = store.recordSyncState("location", hall.record_id);
        throw new TransportError("Network request failed");
      },
      async pull() {
        throw new TransportError("Network request failed");
      },
    };

    await new SyncEngine(store, transport).push(undefined, false);

    assert.equal(during, "queued");
    assert.equal(store.recordSyncState("location", hall.record_id), "queued");
  });

  it("won't take back a save on its way, though it still shows Saved on device", async () => {
    const store = openStore();
    const hall = store.create("location", SITE, { name: "Packaging Hall" });
    let withdrawn: boolean | undefined;
    const transport: Transport = {
      async push() {
        withdrawn = store.withdraw(hall.change_id);
        throw new TransportError("Network request failed");
      },
      async pull() {
        throw new TransportError("Network request failed");
      },
    };

    await new SyncEngine(store, transport).push();

    assert.equal(withdrawn, false);
    assert.equal(store.pendingCount("saved_on_device"), 1);
    assert.equal(store.withdraw(hall.change_id), true);
  });
});
