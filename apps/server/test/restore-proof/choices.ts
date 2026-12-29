import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { migrationFiles } from "@hum/db";
import { freshDatabase } from "@hum/db/testing";
import type { PushMode, Units } from "@hum/session";
import { hashPassword } from "../../src/passwords.ts";
import { loadRestore } from "../../src/restore-load.ts";
import { restoreDatabase } from "../restore-db.ts";
import { exported, server } from "../restore-fixture.ts";
import { services } from "../sync-harness.ts";
import { comparePlant, readersOf } from "./compare.ts";
import { allowedLists, storedStates } from "./states.ts";

/**
 * Sets up an install of its own with these choices, which one install has one
 * of, exports it to `path`, restores it and compares the two. Answers with the
 * choices the restored install stores.
 */
export async function restoreChoices(
  units: Units,
  push: PushMode,
  path: string,
): Promise<string[]> {
  const [source, target] = await Promise.all([
    freshDatabase(),
    restoreDatabase(),
  ]);
  try {
    const hum = services(source.appPool);
    const first = await hum.auth.setup({
      organisation: { name: "Larkmoor Joinery", units },
      admin: {
        name: "Orla Finch",
        email: "orla.finch@example.test",
        password: "Glintmill red pin 2026!",
      },
      site: {
        name: "Larkmoor",
        code: "LARK",
        time_zone: "America/Chicago",
        currency: "USD",
      },
      client: "web",
      device_id: randomUUID(),
    });
    assert.ok(first.ok);
    const personId = first.view.person.id;
    assert.deepEqual(await hum.push.setMode(personId, push), { mode: push });

    server.migrations = migrationFiles();
    const check = await exported(source.pool, personId, path);
    const readers = await readersOf(target.app);
    const client = await target.owner.connect();
    const result = await loadRestore({
      client,
      check,
      restoreId: randomUUID(),
      admin: { personId, passwordHash: await hashPassword(randomUUID()) },
    });
    client.release(true);
    assert.ok(result.ok, JSON.stringify(result));
    await comparePlant(source.pool, target.app, readers);
    const choices = (await allowedLists(target.app)).filter(
      ({ table }) => table === "organisation",
    );
    return [...(await storedStates(target.app, choices)).keys()];
  } finally {
    await Promise.all([source.close(), target.close()]);
  }
}
