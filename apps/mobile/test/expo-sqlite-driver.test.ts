import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, describe, it } from "node:test";
import { DeviceStore } from "@hum/sync/device";
import {
  type ExpoSqliteDatabase,
  expoSqliteDriver,
} from "../src/sync/expo-sqlite-driver.ts";

// expo-sqlite's native module only loads on a phone. This stand-in gives
// node:sqlite the same synchronous methods, so the driver's mapping onto
// expo's API is exercised against real SQLite.
function expoLike(file: string): ExpoSqliteDatabase {
  const db = new DatabaseSync(file);
  return {
    execSync: (source) => db.exec(source),
    runSync: (source, params) => db.prepare(source).run(...params),
    getFirstSync: <T>(source: string, params: (string | number | null)[]) =>
      (db.prepare(source).get(...params) as T | undefined) ?? null,
    getAllSync: <T>(source: string, params: (string | number | null)[]) =>
      db.prepare(source).all(...params) as T[],
    withTransactionSync(task) {
      db.exec("BEGIN");
      try {
        task();
        db.exec("COMMIT");
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    },
    closeSync: () => db.close(),
  };
}

// Invented sample data only.
const SITE = "6f1c2a52-0d0e-4b65-9a57-1f0d7c3b9a01";

describe("the device store on the expo-sqlite driver", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-mobile-sync-"));
  const file = path.join(dir, "hum-sync.db");
  after(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("saves a change on the phone and still has it after reopening", () => {
    const store = DeviceStore.open(expoSqliteDriver(expoLike(file)));
    store.applyPull({
      sites: [SITE],
      pages: [
        {
          site_id: SITE,
          cursor: "c1",
          more: false,
          rows: [
            {
              table: "site",
              row: {
                id: SITE,
                name: "North Plant",
                version: 1,
                field_versions: {},
              },
            },
          ],
        },
      ],
    });
    store.update("site", SITE, { name: "North Plant A" });
    assert.throws(() => store.update("site", "not-here", { name: "x" }));
    store.close();

    const reopened = DeviceStore.open(expoSqliteDriver(expoLike(file)));
    assert.equal(reopened.record("site", SITE)?.data.name, "North Plant A");
    assert.equal(reopened.recordSyncState("site", SITE), "saved_on_device");
    assert.equal(reopened.pendingCount(), 1);
    assert.deepEqual(reopened.cursors(), { [SITE]: "c1" });
    reopened.close();
  });
});
