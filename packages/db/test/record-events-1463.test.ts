import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { migrate } from "../src/migrate.ts";
import {
  createRecord,
  readAuditTrail,
  updateRecord,
  withActor,
} from "../src/records.ts";
import { freshDatabase } from "../src/testing.ts";

it("a migration that rewrites records is audited and raises no event (#1463)", async (t) => {
  const { pool, close } = await freshDatabase();
  t.after(close);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-migrations-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const location = await withActor(pool, "system:test", async (tx) => {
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
    return createRecord(tx, "location", { site_id: site.id, name: "Line 3" });
  });
  fs.writeFileSync(
    path.join(dir, "9999_rename.sql"),
    `SELECT set_config('hum.actor', 'system:migration', true);
     UPDATE location SET name = 'Line 4';`,
  );
  await migrate(pool, dir);
  const kinds = async () =>
    (
      await pool.query<{ kind: string }>(
        "SELECT kind FROM hum_event WHERE record_id = $1 ORDER BY created_at",
        [location.id],
      )
    ).rows.map((r) => r.kind);
  assert.equal((await readAuditTrail(pool, "location", location.id)).length, 2);
  assert.deepEqual(await kinds(), ["location_created"]);

  await withActor(pool, "system:test", (tx) =>
    updateRecord(tx, "location", location.id, { name: "Line 5" }),
  );
  assert.deepEqual(await kinds(), ["location_created", "location_changed"]);
});
