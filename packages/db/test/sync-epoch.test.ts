import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type pg from "pg";
import { createRecord, withActor } from "../src/records.ts";
import { freshDatabase } from "../src/testing.ts";

// A new sync identity records the last sync_seq given out before it (#1487).

const ROTATE = "UPDATE sync_epoch SET id = gen_random_uuid()";

describe("a new sync identity", () => {
  let pool: pg.Pool;
  let close = async () => {};

  const identity = async () =>
    (
      await pool.query<{ id: string; base_seq: string }>(
        "SELECT id, base_seq FROM sync_epoch",
      )
    ).rows[0];

  before(async () => {
    ({ pool, close } = await freshDatabase());
  });
  after(() => close());

  it("records the last sync_seq given out, not one the next write will take", async () => {
    await pool.query("SELECT setval('hum_sync_seq', 41, false)");
    await pool.query(ROTATE);
    assert.equal((await identity())?.base_seq, "40");
    await pool.query("SELECT nextval('hum_sync_seq')");
    await pool.query(ROTATE);
    assert.equal((await identity())?.base_seq, "41");
  });

  it("records it for a loader that turned ordinary triggers off", async () => {
    const loader = await pool.connect();
    try {
      await loader.query("BEGIN");
      await loader.query("SET LOCAL session_replication_role = replica");
      await loader.query("SELECT setval('hum_sync_seq', 90)");
      await loader.query(ROTATE);
      await loader.query("COMMIT");
    } finally {
      loader.release();
    }
    assert.equal((await identity())?.base_seq, "90");
  });

  it("keeps what it recorded when the same identity is written back", async () => {
    const was = await identity();
    await pool.query("SELECT nextval('hum_sync_seq')");
    await pool.query("UPDATE sync_epoch SET id = id");
    assert.deepEqual(await identity(), was);
  });

  it("is refused while another connection's write is open", async () => {
    const was = await identity();
    const made = await withActor(pool, "person:ada", async (tx) => {
      const organisation = await createRecord(tx, "organisation", {
        name: "Example Foods Ltd",
      });
      await assert.rejects(pool.query(ROTATE), /Stop Hum/);
      return organisation;
    });
    assert.deepEqual(await identity(), was);
    await pool.query(ROTATE);
    const now = await identity();
    assert.notEqual(now?.id, was?.id);
    assert.ok(BigInt(now?.base_seq ?? 0) >= BigInt(made.sync_seq));
  });
});
