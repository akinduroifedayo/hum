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
import type pg from "pg";
import { createApp } from "../src/app.ts";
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

async function restoreInto(from: pg.Pool, to: pg.Pool): Promise<void> {
  const tables = await from.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
       AND table_name NOT IN ('schema_migration', 'sync_epoch')`,
  );
  const client = await to.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL session_replication_role = replica");
    // Migrations add Hum's own event readers here too (0205). The other
    // install's rows take their place.
    await client.query("DELETE FROM hum_event_reader");
    for (const { table_name: table } of tables.rows) {
      const rows = await from.query<{ rows: unknown }>(
        `SELECT coalesce(json_agg(t), '[]'::json) AS rows FROM "${table}" t`,
      );
      const columns = await client.query<{ names: string }>(
        `SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position) AS names
         FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = $1 AND is_generated = 'NEVER'`,
        [table],
      );
      const names = columns.rows[0]?.names;
      assert.ok(names, table);
      await client.query(
        `INSERT INTO "${table}" (${names}) OVERRIDING SYSTEM VALUE
         SELECT ${names} FROM json_populate_recordset(NULL::"${table}", $1)`,
        [JSON.stringify(rows.rows[0]?.rows ?? [])],
      );
      const stamped = await client.query(
        `SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = $1 AND column_name = 'sync_txid'`,
        [table],
      );
      if (stamped.rowCount)
        await client.query(`UPDATE "${table}" SET sync_txid = '3'`);
    }
    const sequences = await client.query<{
      seq: string;
      tbl: string;
      col: string;
    }>(
      `SELECT pg_get_serial_sequence(format('%I', table_name), column_name) AS seq,
              table_name AS tbl, column_name AS col
       FROM information_schema.columns WHERE table_schema = 'public'
         AND pg_get_serial_sequence(format('%I', table_name), column_name) IS NOT NULL`,
    );
    for (const { seq, tbl, col } of sequences.rows)
      await client.query(
        `SELECT setval($1, coalesce((SELECT max("${col}") FROM "${tbl}"), 0) + 1, false)`,
        [seq],
      );
    await client.query(
      `SELECT setval('hum_sync_seq', (SELECT last_value FROM hum_sync_seq) + 1000000)`,
    );
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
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
