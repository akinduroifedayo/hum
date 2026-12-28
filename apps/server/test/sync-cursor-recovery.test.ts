import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { after, before, describe, it } from "node:test";
import { updateRecord, withActor } from "@hum/db";
import { freshDatabase } from "@hum/db/testing";
import {
  httpTransport,
  type Transport,
  TransportError,
} from "@hum/sync/device";
import { createApp } from "../src/app.ts";
import { restoreInto } from "./restore-into.ts";
import {
  type Device,
  type SyncHarness,
  services,
  startSyncHarness,
  WRITABLE_SITES,
} from "./sync-harness.ts";

function setStoredCursor(device: Device, site: string, value: string): void {
  device.store.close();
  const db = new DatabaseSync(device.dbPath);
  db.prepare(
    "INSERT OR REPLACE INTO sync_cursor (site_id, value) VALUES (?, ?)",
  ).run(site, value);
  db.close();
  device.restart();
}

/** The phone app's sync (`apps/mobile/src/SignedIn.tsx`): one push, then one pull. */
async function phoneSync(device: Device): Promise<number> {
  const pushed = await device.engine.push();
  assert.equal(pushed && (await device.engine.pull()), true);
  return device.store.pendingCount();
}

describe("a phone whose pull cursor is refused or foreign (#142)", () => {
  let h: SyncHarness;
  let ADA: string;

  before(async () => {
    h = await startSyncHarness({ registry: WRITABLE_SITES });
    ADA = await h.person("Ada Tech");
  });
  after(() => h.close());

  it("drops a refused cursor, re-downloads the site and sends its work, keeping what needs review", async () => {
    const site = await h.createSite("Refused Cursor Plant", [ADA]);
    const phone = await h.device(ADA, "phone-refused");
    await phone.engine.syncUntilDrained();

    phone.store.update("site", site.id, { time_zone: "Mars/Olympus" });
    await phone.engine.syncUntilDrained();
    assert.equal(phone.store.recordSyncState("site", site.id), "needs_review");

    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site", site.id, { name: "Renamed On Server" }),
    );
    phone.store.update("site", site.id, { currency: "GBP" });
    setStoredCursor(phone, site.id, "garbage");

    assert.equal(await phoneSync(phone), 0);

    const server = await h.pool.query(
      "SELECT name, currency, time_zone FROM site WHERE id = $1",
      [site.id],
    );
    assert.deepEqual(server.rows[0], {
      name: "Renamed On Server",
      currency: "GBP",
      time_zone: "Europe/Berlin",
    });
    const shown = phone.store.record("site", site.id)?.data;
    assert.equal(shown?.name, "Renamed On Server");
    assert.equal(shown?.currency, "GBP");
    assert.equal(shown?.time_zone, "Mars/Olympus");
    assert.equal(phone.store.recordSyncState("site", site.id), "needs_review");
    assert.equal(phone.store.refusedChanges("site", site.id).length, 1);
    assert.equal(phone.store.pendingCount(), 0);
    assert.notEqual(phone.store.cursors()[site.id], "garbage");
  });

  it("after a restore onto a new server, a phone with an old cursor re-downloads and sends only what the server never confirmed (Restore rule 8)", async () => {
    const site = await h.createSite("Restored Plant", [ADA]);
    let target: Transport | undefined;
    const phone = await h.device(ADA, "phone-restored", (http) => {
      target = http;
      return {
        push: (r) => (target ?? http).push(r),
        pull: (r) => (target ?? http).pull(r),
      };
    });
    await phone.engine.syncUntilDrained();

    phone.store.update("site", site.id, { time_zone: "Mars/Olympus" });
    await phone.engine.syncUntilDrained();
    assert.equal(phone.store.recordSyncState("site", site.id), "needs_review");

    const restored = await freshDatabase();
    try {
      await restoreInto(h.pool, restored.pool);

      await withActor(h.pool, h.admin, (tx) =>
        updateRecord(tx, "site", site.id, { name: "Renamed After Export" }),
      );
      await phone.engine.pull();
      assert.equal(
        phone.store.record("site", site.id)?.data.name,
        "Renamed After Export",
      );
      phone.store.update("site", site.id, { time_zone: "Asia/Tokyo" });
      assert.equal(await phone.engine.push(), true);
      phone.store.update("site", site.id, { currency: "GBP" });

      const app = createApp({
        checkDatabase: async () => ({ version: "test" }),
        services: services(restored.appPool, WRITABLE_SITES),
      });
      target = httpTransport({
        baseUrl: "http://restored.test",
        token: () => phone.token,
        fetch: async (url, init) => app.request(url, init),
      });

      assert.equal(await phoneSync(phone), 0);
      await phone.engine.syncUntilDrained();

      const server = await restored.pool.query(
        "SELECT name, currency, time_zone FROM site WHERE id = $1",
        [site.id],
      );
      assert.deepEqual(server.rows[0], {
        name: "Restored Plant",
        currency: "GBP",
        time_zone: "Europe/Berlin",
      });
      const shown = phone.store.record("site", site.id)?.data;
      assert.equal(shown?.name, "Restored Plant");
      assert.equal(shown?.currency, "GBP");
      assert.equal(shown?.time_zone, "Europe/Berlin");
      assert.equal(
        phone.store.recordSyncState("site", site.id),
        "needs_review",
      );
      assert.equal(phone.store.refusedChanges("site", site.id).length, 1);
      assert.equal(phone.store.pendingCount(), 0);
    } finally {
      await restored.close();
    }
  });

  it("a cursor refused again after its reset stops the sync with an error, keeping the work", async () => {
    const site = await h.createSite("Stubborn Cursor Plant", [ADA]);
    let refusing = false;
    let refusals = 0;
    const refuser = httpTransport({
      baseUrl: "http://hum.test",
      token: () => null,
      fetch: async () => {
        refusals++;
        return Response.json(
          { error: "cursor_refused", sites: [site.id] },
          { status: 400 },
        );
      },
    });
    const phone = await h.device(ADA, "phone-stubborn", (http) => ({
      push: (r) => http.push(r),
      pull: (r) => (refusing ? refuser : http).pull(r),
    }));
    await phone.engine.syncUntilDrained();
    phone.store.update("site", site.id, { time_zone: "Mars/Olympus" });
    await phone.engine.syncUntilDrained();

    refusing = true;
    phone.store.update("site", site.id, { currency: "GBP" });
    await assert.rejects(
      phone.engine.syncUntilDrained(),
      (err) => err instanceof TransportError && err.error === "cursor_refused",
    );

    assert.equal(refusals, 2);
    const shown = phone.store.record("site", site.id)?.data;
    assert.equal(shown?.currency, "GBP");
    assert.equal(shown?.time_zone, "Mars/Olympus");
    assert.equal(phone.store.recordSyncState("site", site.id), "needs_review");
    assert.equal(phone.store.refusedChanges("site", site.id).length, 1);
    assert.equal(phone.store.pendingCount(), 0);

    refusing = false;
    await phone.engine.syncUntilDrained();
    const server = await h.pool.query(
      "SELECT currency, time_zone FROM site WHERE id = $1",
      [site.id],
    );
    assert.deepEqual(server.rows[0], {
      currency: "GBP",
      time_zone: "Europe/Berlin",
    });
    assert.equal(phone.store.record("site", site.id)?.data.currency, "GBP");
    assert.equal(phone.store.refusedChanges("site", site.id).length, 1);
    assert.equal(phone.store.pendingCount(), 0);
  });
});
