import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { migrationFiles } from "@hum/db";
import { hashPassword } from "../src/passwords.ts";
import { signedInPurchasing } from "../src/purchasing.ts";
import { loadRestore } from "../src/restore-load.ts";
import { checkRestore } from "../src/restore-reader.ts";
import { seedAutomation } from "./restore-automation.ts";
import { restoreDatabase } from "./restore-db.ts";
import { exported, limits, server } from "./restore-fixture.ts";
import { readersOf } from "./restore-proof/compare.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

let dir: string;
let h: SyncHarness;
let target: Awaited<ReturnType<typeof restoreDatabase>>;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "hum-automation-restore-"));
  h = await startSyncHarness({ purchasing: { policy: signedInPurchasing } });
  target = await restoreDatabase();
});
after(async () => {
  await target?.close();
  await h?.close();
  await rm(dir, { recursive: true, force: true });
});

test("rules, approvals and webhooks come back as they were, and nothing old runs or is sent", async () => {
  const checkAutomation = await seedAutomation(h);
  server.migrations = migrationFiles();
  const path = join(dir, "plant.zip");
  await exported(h.pool, h.admin, path);
  const readers = await readersOf(target.app);
  const check = await checkRestore(path, server, limits);
  assert.ok(check.ok, JSON.stringify(check));
  const client = await target.owner.connect();
  const loaded = await loadRestore({
    client,
    check,
    restoreId: randomUUID(),
    admin: {
      personId: h.admin,
      passwordHash: await hashPassword("Glintmill red pin 2026!"),
    },
  });
  client.release(true);
  assert.ok(loaded.ok, JSON.stringify(loaded));

  await checkAutomation(target, readers);
});
