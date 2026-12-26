import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import type pg from "pg";
import { migrate, migrationsDir } from "../src/migrate.ts";
import {
  type ActorTx,
  createRecord,
  setAuditContext,
  updateRecord,
  withActor,
} from "../src/records.ts";
import { freshDatabase } from "../src/testing.ts";

// After a restore PostgreSQL gives out transaction IDs that restored rows may
// already carry (#1487). Hum tells such writes apart by the restores between
// them.

const ACTOR = "person:ada";

async function addPlace(pool: pg.Pool): Promise<string> {
  return withActor(pool, ACTOR, async (tx) => {
    const organisation = await createRecord(tx, "organisation", {
      name: "Example Foods Ltd",
    });
    const site = await createRecord(tx, "site", {
      organisation_id: organisation.id,
      name: "Example Plant 02",
      code: "P02",
      time_zone: "UTC",
      currency: "EUR",
    });
    return site.id;
  });
}

const restore = (db: pg.Pool | pg.PoolClient) =>
  db.query("UPDATE sync_epoch SET id = gen_random_uuid()");

describe("record events after a restore (#1487)", () => {
  let pool: pg.Pool;
  let appPool: pg.Pool;
  let close = async () => {};
  let site = "";

  before(async () => {
    ({ pool, appPool, close } = await freshDatabase());
    site = await addPlace(pool);
  });
  after(() => close());

  const as = <T>(fn: (tx: ActorTx) => Promise<T>) =>
    withActor(appPool, ACTOR, fn);
  const addLine = () =>
    as((tx) => createRecord(tx, "location", { site_id: site, name: "Line 1" }));
  const rename = (tx: ActorTx, id: string, name: string, table = "location") =>
    updateRecord(tx, table, id, { name });

  /** Restores, with every entry of `record` carrying the ID `tx` has. */
  async function restoreCarrying(tx: ActorTx, record: string): Promise<void> {
    const { rows } = await tx.client.query<{ xid: string }>(
      "SELECT pg_current_xact_id()::text AS xid",
    );
    const loader = await pool.connect();
    try {
      await loader.query("BEGIN");
      await loader.query("SET LOCAL session_replication_role = replica");
      await loader.query(
        "UPDATE audit_entry SET sync_txid = $2::xid8 WHERE record_id = $1",
        [record, rows[0]?.xid],
      );
      await loader.query("COMMIT");
    } finally {
      loader.release();
    }
    await restore(pool);
  }

  const changes = async (record: string) =>
    (
      await pool.query<{ before: string; after: string }>(
        `SELECT changes #>> '{0,fields,name,before}' AS before,
                changes #>> '{0,fields,name,after}' AS after
         FROM hum_event WHERE record_id = $1 AND kind LIKE '%_changed'
         ORDER BY created_at`,
        [record],
      )
    ).rows.map((e) => `${e.before} > ${e.after}`);

  it("raises the first change after each restore, once for each transaction", async () => {
    const { id } = await addLine();
    for (const [first, last] of [
      ["Line 2", "Line 3"],
      ["Line 4", "Line 5"],
      ["Line 6", "Line 7"],
    ] as const)
      await as(async (tx) => {
        await restoreCarrying(tx, id);
        await rename(tx, id, first);
        await rename(tx, id, last);
      });
    assert.deepEqual(await changes(id), [
      "Line 1 > Line 3",
      "Line 3 > Line 5",
      "Line 5 > Line 7",
    ]);
  });

  it("keeps a quiet change quiet", async () => {
    const { id } = await addLine();
    await as(async (tx) => {
      await restoreCarrying(tx, id);
      await setAuditContext(tx, { quiet: true });
      await rename(tx, id, "Line 2");
    });
    assert.deepEqual(await changes(id), []);
    await as((tx) => rename(tx, id, "Line 3"));
    assert.deepEqual(await changes(id), ["Line 2 > Line 3"]);
  });

  it("raises one event for each of two transactions that commit out of order", async () => {
    const { id: line } = await addLine();
    // Two tables: Hum takes one location change at a site at a time.
    const { id: pump } = await as((tx) =>
      createRecord(tx, "asset", {
        site_id: site,
        location_id: line,
        name: "Pump 1",
      }),
    );
    await as(async (tx) => {
      await restoreCarrying(tx, pump);
      await rename(tx, pump, "Pump 2", "asset");
      await as(async (other) => {
        await rename(other, line, "Line 2");
        await rename(other, line, "Line 3");
      });
      await rename(tx, pump, "Pump 3", "asset");
    });
    assert.deepEqual(await changes(line), ["Line 1 > Line 3"]);
    assert.deepEqual(await changes(pump), ["Pump 1 > Pump 3"]);
  });
});

describe("the eras between restores (#1487)", () => {
  const eras = async (pool: pg.Pool) =>
    (
      await pool.query<{ last_seq: string }>(
        "SELECT last_seq FROM sync_era ORDER BY last_seq",
      )
    ).rows.map((r) => Number(r.last_seq));
  const eraOf = async (pool: pg.Pool, seq: number) =>
    Number(
      (
        await pool.query<{ era: string }>("SELECT hum_sync_era($1) AS era", [
          seq,
        ])
      ).rows[0]?.era,
    );

  it("an upgraded install that was never restored has one era; one restored before keeps that boundary", async (t) => {
    const upTo = (last: string) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-migrations-"));
      t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
      for (const file of fs.readdirSync(migrationsDir))
        if (file.endsWith(".sql") && file <= last)
          fs.copyFileSync(path.join(migrationsDir, file), path.join(dir, file));
      return dir;
    };
    const { pool, close } = await freshDatabase(
      upTo("0178_sync_epoch_base.sql"),
    );
    t.after(close);
    const restored = await freshDatabase(upTo("0178_sync_epoch_base.sql"));
    t.after(restored.close);
    await restored.pool.query("SELECT setval('hum_sync_seq', 40)");
    await restore(restored.pool);

    await migrate(pool);
    await migrate(restored.pool);
    assert.deepEqual(await eras(pool), []);
    assert.equal(await eraOf(pool, 1_000_000), 0);
    assert.deepEqual(await eras(restored.pool), [40]);
    assert.deepEqual(
      [await eraOf(restored.pool, 40), await eraOf(restored.pool, 41)],
      [0, 40],
    );
  });

  it("each restore ends one, also from a loader with ordinary triggers off, and none is changed or removed", async (t) => {
    const { pool, appPool, close } = await freshDatabase();
    t.after(close);
    await pool.query("SELECT setval('hum_sync_seq', 100)");
    await restore(pool);
    await restore(pool);
    const loader = await pool.connect();
    try {
      await loader.query("BEGIN");
      await loader.query("SET LOCAL session_replication_role = replica");
      await loader.query("SELECT setval('hum_sync_seq', 250)");
      await restore(loader);
      await loader.query("COMMIT");
    } finally {
      loader.release();
    }
    assert.deepEqual((await eras(pool)).slice(-2), [100, 250]);
    assert.deepEqual(
      [
        await eraOf(appPool, 100),
        await eraOf(appPool, 101),
        await eraOf(appPool, 250),
        await eraOf(appPool, 251),
      ],
      [(await eras(pool)).at(-3) ?? 0, 100, 100, 250],
    );
    for (const change of [
      "UPDATE sync_era SET last_seq = 260 WHERE last_seq = 250",
      "DELETE FROM sync_era",
      "TRUNCATE sync_era",
    ])
      await assert.rejects(pool.query(change), /add-only/i);
  });

  it("writing the same identity back ends none, and a new one does, with ordinary triggers on or off", async (t) => {
    const { pool, close } = await freshDatabase();
    const connection = await pool.connect();
    t.after(() => {
      connection.release();
      return close();
    });
    for (const [role, first] of [
      ["origin", 100],
      ["replica", 200],
    ] as const) {
      await connection.query(`SET session_replication_role = ${role}`);
      await connection.query("SELECT setval('hum_sync_seq', $1)", [first]);
      await restore(connection);
      const was = await eras(pool);
      assert.equal(was.at(-1), first);
      await connection.query("SELECT setval('hum_sync_seq', $1)", [first + 50]);
      await connection.query("UPDATE sync_epoch SET id = id");
      await connection.query(
        "UPDATE sync_epoch SET id = id, base_seq = base_seq + 1",
      );
      assert.deepEqual(await eras(pool), was);
      await restore(connection);
      assert.deepEqual(await eras(pool), [...was, first + 50]);
    }
  });

  it("a restore in one transaction ends the era of the rows it loaded, before its own audit entry", async (t) => {
    const { pool, close } = await freshDatabase();
    t.after(close);
    const site = await addPlace(pool);
    const [loaded, own] = await withActor(
      pool,
      "system:restore",
      async (tx) => {
        await setAuditContext(tx, { quiet: true });
        const add = (name: string) =>
          createRecord(tx, "location", { site_id: site, name });
        const before = await add("Line 1");
        await restore(tx.client);
        return [before, await add("Line 2")];
      },
    );
    assert.equal(loaded?.sync_txid, own?.sync_txid);
    assert.ok(
      (await eraOf(pool, Number(loaded?.sync_seq))) <
        (await eraOf(pool, Number(own?.sync_seq))),
    );
    const { rowCount } = await pool.query("SELECT 1 FROM hum_event");
    await withActor(pool, ACTOR, (tx) =>
      updateRecord(tx, "location", loaded?.id ?? "", { name: "Line 3" }),
    );
    const { rows } = await pool.query<{ kind: string }>(
      "SELECT kind FROM hum_event WHERE record_id = $1",
      [loaded?.id],
    );
    assert.deepEqual(rows, [{ kind: "location_changed" }]);
    assert.equal(
      (await pool.query("SELECT 1 FROM hum_event")).rowCount,
      (rowCount ?? 0) + 1,
    );
  });
});
