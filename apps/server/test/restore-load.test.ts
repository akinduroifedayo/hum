import assert from "node:assert/strict";
import { test } from "node:test";
import { restoreDatabase } from "./restore-db.ts";

test("the self-host login can read but cannot forge a restore marker", async (t) => {
  const h = await restoreDatabase();
  t.after(() => h.close());
  assert.equal(
    (await h.app.query("SELECT * FROM restore_completion")).rowCount,
    0,
  );
  await assert.rejects(
    h.app.query("INSERT INTO restore_completion DEFAULT VALUES"),
    { code: "42501" },
  );
  await assert.rejects(h.owner.query("SET session_replication_role=replica"), {
    code: "42501",
  });
  await assert.rejects(
    h.owner.query("ALTER TABLE person DISABLE TRIGGER ALL"),
    { code: "42501" },
  );
});
