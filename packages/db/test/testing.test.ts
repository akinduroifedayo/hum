import assert from "node:assert/strict";
import { test } from "node:test";
import { migrate } from "../src/migrate.ts";
import { freshDatabase } from "../src/testing.ts";

test("test databases made at the same time are migrated, and share no identity or rows", async (t) => {
  const databases = await Promise.all([
    freshDatabase(),
    freshDatabase(),
    freshDatabase(),
  ]);
  t.after(() => Promise.all(databases.map((db) => db.close())));

  const epochs = new Set<string>();
  for (const { pool, appPool } of databases) {
    assert.deepEqual(await migrate(pool), []);
    const { rows } = await appPool.query<{ id: string }>(
      "SELECT id FROM sync_epoch",
    );
    assert.equal(rows.length, 1);
    epochs.add(rows[0]?.id ?? "");
  }
  assert.equal(epochs.size, databases.length);

  const [first, ...others] = databases;
  await first?.pool.query("CREATE TABLE only_here ()");
  for (const { pool } of others) {
    const { rows } = await pool.query(
      "SELECT to_regclass('only_here') AS found",
    );
    assert.equal(rows[0].found, null);
  }
});
