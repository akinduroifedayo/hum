import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import type { PullResponse, PushRequest, Receipt, SyncedRow } from "@hum/sync";
import { DeviceStore, SyncEngine, type Transport } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import {
  addLocation,
  editLocations,
  locationsOf,
  moveLocation,
  renameLocation,
} from "../src/locations/store.ts";

const SITE = "6f1c2a52-0d0e-4b65-9a57-1f0d7c3b9a01";
const OTHER_SITE = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

function openStore(): DeviceStore {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-locations-"));
  dirs.push(dir);
  return DeviceStore.open(nodeSqliteDriver(path.join(dir, "phone.sqlite")));
}

/** A server that refuses every connection: the phone has no signal. */
const noSignal: Transport = {
  push: () => Promise.reject(new TypeError("Network request failed")),
  pull: () => Promise.reject(new TypeError("Network request failed")),
};

/**
 * A server that answers each push with `answer` and then hands back every
 * accepted location with the next code, as the real one does.
 */
function server(
  answer: (change: PushRequest["changes"][number]) => Receipt,
): Transport & { rows: Map<string, SyncedRow> } {
  const rows = new Map<string, SyncedRow>();
  let codes = 0;
  return {
    rows,
    async push({ changes }) {
      const receipts = changes.map((change) => {
        const receipt = answer(change);
        if (receipt.outcome === "applied") {
          const before = rows.get(change.record_id)?.row;
          rows.set(change.record_id, {
            table: "location",
            row: {
              id: change.record_id,
              site_id: change.site_id,
              parent_id: null,
              code: before?.code ?? `LOC-${String(++codes).padStart(4, "0")}`,
              deleted_at: null,
              ...before,
              ...change.fields,
              version: receipt.record_version,
              field_versions: receipt.field_versions,
            },
          });
        }
        return receipt;
      });
      return { receipts };
    },
    async pull(): Promise<PullResponse> {
      return {
        sites: [SITE],
        pages: [
          { site_id: SITE, cursor: "c", rows: [...rows.values()], more: false },
        ],
      };
    },
  };
}

const applied = (
  change: PushRequest["changes"][number],
  version = 1,
): Receipt => ({
  change_id: change.change_id,
  outcome: "applied",
  record_version: version,
  field_versions: Object.fromEntries(
    Object.keys(change.fields).map((f) => [f, version]),
  ),
  conflicts: [],
});

const byName = (store: DeviceStore, name: string) => {
  const found = locationsOf(store, SITE).find((l) => l.name === name);
  assert.ok(found, `${name} is on the phone`);
  return found;
};

describe("locations on the phone's store", () => {
  it("adds with no signal: saved on device, then queued, with no code", async () => {
    const store = openStore();
    const hall = addLocation(store, SITE, "  Packaging Hall ", null);
    assert.ok(hall.ok);
    const line = addLocation(store, SITE, "Line 3", hall.id);
    assert.ok(line.ok);

    assert.deepEqual(
      locationsOf(store, SITE)
        .map((l) => [l.name, l.parent_id, l.code, l.sync])
        .sort(),
      [
        ["Line 3", hall.id, null, "saved_on_device"],
        ["Packaging Hall", null, null, "saved_on_device"],
      ],
    );

    const synced = await new SyncEngine(store, noSignal).push();
    assert.equal(synced, false);
    assert.equal(byName(store, "Line 3").sync, "saved_on_device");
    store.queueSaved();
    assert.equal(byName(store, "Line 3").sync, "queued");
    assert.equal(byName(store, "Packaging Hall").sync, "queued");
    assert.equal(store.pendingCount(), 2);
  });

  it("uploads when signal returns and then shows the server's code", async () => {
    const store = openStore();
    const added = addLocation(store, SITE, "Line 3", null);
    assert.ok(added.ok);
    await new SyncEngine(store, noSignal).push();

    const engine = new SyncEngine(
      store,
      server((c) => applied(c)),
    );
    assert.equal(await engine.push(), true);
    assert.equal(await engine.pull(), true);

    const line = byName(store, "Line 3");
    assert.equal(line.id, added.id);
    assert.equal(line.code, "LOC-0001");
    assert.equal(line.sync, "synced");
    assert.equal(store.pendingCount(), 0);
  });

  it("renames and moves, each queued as one change", () => {
    const store = openStore();
    const hall = addLocation(store, SITE, "Packaging Hall", null);
    const yard = addLocation(store, SITE, "Yard", null);
    const line = addLocation(store, SITE, "Line 3", null);
    assert.ok(hall.ok && yard.ok && line.ok);

    assert.deepEqual(
      renameLocation(store, SITE, line.id, " Line 3 — Bottling "),
      {
        ok: true,
        id: line.id,
      },
    );
    assert.deepEqual(moveLocation(store, SITE, line.id, hall.id), {
      ok: true,
      id: line.id,
    });

    const moved = byName(store, "Line 3 — Bottling");
    assert.equal(moved.parent_id, hall.id);
    const updates = store.outbox().filter((e) => e.change.op === "update");
    assert.deepEqual(
      updates.map((e) => e.change.fields),
      [{ name: "Line 3 — Bottling" }, { parent_id: hall.id }],
    );
  });

  it("writes nothing for a rename to the same name or a move to where it is", () => {
    const store = openStore();
    const hall = addLocation(store, SITE, "Packaging Hall", null);
    assert.ok(hall.ok);
    const before = store.outbox().length;
    assert.ok(renameLocation(store, SITE, hall.id, " Packaging Hall").ok);
    assert.ok(moveLocation(store, SITE, hall.id, null).ok);
    assert.equal(store.outbox().length, before);
  });

  it("refuses a move into itself or a location inside it before writing", () => {
    const store = openStore();
    const hall = addLocation(store, SITE, "Packaging Hall", null);
    assert.ok(hall.ok);
    const line = addLocation(store, SITE, "Line 3", hall.id);
    assert.ok(line.ok);
    const cell = addLocation(store, SITE, "Filling Cell", line.id);
    assert.ok(cell.ok);
    const before = store.outbox().length;

    for (const target of [hall.id, line.id, cell.id])
      assert.deepEqual(moveLocation(store, SITE, hall.id, target), {
        ok: false,
        problem: "location_cycle",
      });
    assert.equal(store.outbox().length, before);
    assert.equal(byName(store, "Packaging Hall").parent_id, null);
  });

  it("refuses a blank or too long name and stores nothing", () => {
    const store = openStore();
    assert.deepEqual(addLocation(store, SITE, "   ", null), {
      ok: false,
      problem: "blank",
    });
    assert.deepEqual(addLocation(store, SITE, "x".repeat(201), null), {
      ok: false,
      problem: "too_long",
    });
    const hall = addLocation(store, SITE, "Packaging Hall", null);
    assert.ok(hall.ok);
    assert.deepEqual(
      editLocations(store, SITE, { kind: "rename", id: hall.id, name: "" }),
      { ok: false, problem: "blank" },
    );
    assert.equal(store.outbox().length, 1);
  });

  it("shows a refused change as entered, marked needs review with the reason", async () => {
    const store = openStore();
    const engine = new SyncEngine(
      store,
      server((c) =>
        c.op === "create"
          ? applied(c)
          : {
              change_id: c.change_id,
              outcome: "refused",
              reason: "invalid",
              detail: "location_cycle",
            },
      ),
    );
    const hall = addLocation(store, SITE, "Packaging Hall", null);
    assert.ok(hall.ok);
    await engine.push();
    await engine.pull();
    renameLocation(store, SITE, hall.id, "Hall A");
    await engine.push();
    await engine.pull();

    const shown = byName(store, "Hall A");
    assert.equal(shown.sync, "needs_review");
    assert.deepEqual(shown.refusal, {
      reason: "invalid",
      detail: "location_cycle",
    });
    assert.equal(shown.code, "LOC-0001");
  });

  it("lists only the site's own locations", () => {
    const store = openStore();
    addLocation(store, SITE, "Packaging Hall", null);
    addLocation(store, OTHER_SITE, "Cold Store", null);
    assert.deepEqual(
      locationsOf(store, SITE).map((l) => l.name),
      ["Packaging Hall"],
    );
    assert.deepEqual(
      locationsOf(store, OTHER_SITE).map((l) => l.name),
      ["Cold Store"],
    );
  });
});
