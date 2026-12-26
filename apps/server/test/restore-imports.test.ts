import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { migrationFiles } from "@hum/db";
import { hashPassword } from "../src/passwords.ts";
import { loadRestore } from "../src/restore-load.ts";
import { restoreDatabase } from "./restore-db.ts";
import { exported, server } from "./restore-fixture.ts";
import { importsAt, startImports } from "./restore-imports.ts";

const password = "New test phrase 987!";
const passwordHash = await hashPassword(password);
server.migrations = migrationFiles();
async function database(t: TestContext) {
  const h = await restoreDatabase();
  t.after(() => h.close());
  return h;
}
async function load(
  t: TestContext,
  check: Awaited<ReturnType<typeof exported>>,
  personId: string,
) {
  const h = await database(t);
  const client = await h.owner.connect();
  try {
    const result = await loadRestore({
      client,
      check,
      restoreId: randomUUID(),
      admin: { personId, passwordHash },
    });
    assert.ok(result.ok, JSON.stringify(result));
  } finally {
    client.release();
  }
  return h;
}
test("the report and both Undo routes respect the receiving install's receipt", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "hum-undo-"));
  const source = await database(t);
  const { site, admin } = await startImports(source.app);
  const api = await importsAt(source.app, site);
  const first = await api.run("ID,Name\nL1,Mill Hall\n");
  const assets = await api.run(
    "ID,Name,Location,Parent\nA1,Press,Mill Hall,\nA2,Pump,Mill Hall,Press\nA3,Fan,Mill Hall,\n",
    "asset",
  );
  const pump = assets.outcomes[1]?.record_id;
  assert.ok(pump);
  await api.call(`/api/assets/${pump}/retire`, {
    reason: "Scrapped",
    children: "move_up",
    child_ids: [],
  });
  const undone = await api.undo(assets.id);
  assert.deepEqual(undone.kept.map((k) => k.reason).sort(), [
    "linked",
    "retired",
  ]);
  const latest = await api.run("ID,Name\nL2,East Yard\n");
  const stale = await api.ready(latest.id);
  const zip = await exported(source.app, admin, join(dir, "first.zip"));
  const h = await load(t, zip, admin);
  const restored = await importsAt(h.app, site, password);
  assert.deepEqual(await restored.post(latest.id, stale, 409), {
    error: "undo_changed",
    undo: { state: "restored" },
  });
  assert.deepEqual(await restored.look(first.id), { state: "restored" });
});
