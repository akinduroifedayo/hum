import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import { assetsOf } from "../src/assets/store.ts";
import { localEditsFor } from "../src/audit/local.ts";
import { locationsOf, renameLocation } from "../src/locations/store.ts";
import { pillFor, stateTag } from "../src/locations/view.ts";

const SITE = "6f1c2a52-0d0e-4b65-9a57-1f0d7c3b9a01";
const BAY = "7a2c2a52-0d0e-4b65-9a57-1f0d7c3b9a02";
const PUMP = "8b3c2a52-0d0e-4b65-9a57-1f0d7c3b9a03";

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

const words = {
  nameOf: () => null,
  refusal: (reason: string) => `refused ${reason}`,
};

function openStore(): DeviceStore {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-activity-pending-"));
  dirs.push(dir);
  const store = DeviceStore.open(
    nodeSqliteDriver(path.join(dir, "phone.sqlite")),
  );
  const sync = { version: 1, field_versions: {}, deleted_at: null };
  store.applyPull({
    sites: [SITE],
    pages: [
      {
        site_id: SITE,
        cursor: "c",
        more: false,
        rows: [
          {
            table: "location",
            row: {
              ...sync,
              id: BAY,
              site_id: SITE,
              parent_id: null,
              name: "Offline Bay",
              code: "LOC-0001",
            },
          },
          {
            table: "asset",
            row: {
              ...sync,
              id: PUMP,
              site_id: SITE,
              location_id: BAY,
              parent_id: null,
              name: "Test Pump",
              code: "AST-0001",
              state: "in_service",
              asset_type_id: null,
              field_values: {},
              criticality: null,
              criticality_source: null,
              criticality_by: {},
            },
          },
        ],
      },
    ],
  });
  return store;
}

const card = (store: DeviceStore, table: string, id: string) => {
  const edits = localEditsFor(
    store.outbox(),
    { table, id, siteId: SITE },
    words,
  );
  assert.equal(edits.length, 1);
  const [edit] = edits;
  assert.ok(edit);
  return stateTag(edit.state);
};

/** Each step of one save, as DESIGN.md's Sync states name them. */
const steps = [
  { label: "Saved on device", tone: "amber" },
  { label: "Queued", tone: "amber" },
  { label: "Uploading", tone: "focus" },
  { label: "Needs review", tone: "redline" },
] as const;

function walk(store: DeviceStore, see: (step: (typeof steps)[number]) => void) {
  const [change] = store.outbox();
  assert.ok(change);
  see(steps[0]);
  store.queueSaved();
  see(steps[1]);
  store.markUploading([change.change.change_id]);
  see(steps[2]);
  store.applyReceipts([
    {
      change_id: change.change.change_id,
      outcome: "refused",
      reason: "invalid",
      detail: "location_cycle",
    },
  ]);
  see(steps[3]);
}

describe("the On this phone, not sent yet card (#258, Ink R2)", () => {
  it("reads the location header's state word and tone at every step", () => {
    const store = openStore();
    renameLocation(store, SITE, BAY, "Offline Bay East");
    walk(store, (step) => {
      const node = locationsOf(store, SITE).find((l) => l.id === BAY);
      assert.ok(node);
      const header = pillFor(node);
      assert.deepEqual(
        { label: header?.label, tone: header?.tone },
        { ...step },
      );
      assert.deepEqual(card(store, "location", BAY), { ...step });
    });
  });

  it("reads the asset header's state word and tone at every step", () => {
    const store = openStore();
    store.update("asset", PUMP, { model: "Model 7" });
    walk(store, (step) => {
      const node = assetsOf(store, SITE).find((a) => a.id === PUMP);
      assert.ok(node && node.sync !== "synced");
      assert.deepEqual(stateTag(node.sync), { ...step });
      assert.deepEqual(card(store, "asset", PUMP), { ...step });
    });
  });
});
