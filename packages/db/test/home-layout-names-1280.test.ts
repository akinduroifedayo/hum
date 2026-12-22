import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, it } from "node:test";
import pg from "pg";
import { migrate, migrationsDir } from "../src/migrate.ts";
import {
  createRecord,
  type Organisation,
  type Site,
  withActor,
} from "../src/records.ts";
import { dropDatabase, freshDatabase } from "../src/testing.ts";

const MIGRATION = "0144_home_layout_names.sql";

let pool: pg.Pool;
let close = async () => {};

before(async () => {
  ({ pool, close } = await freshDatabase());
});
after(() => close());

it("0144 keeps every layout and draft already saved, as the original Home", async () => {
  const url = new URL(pool.options.connectionString as string);
  const name = `${url.pathname.slice(1)}_home_layouts`;
  await pool.query(`CREATE DATABASE ${name}`);
  url.pathname = `/${name}`;
  const old = new pg.Pool({ connectionString: url.toString() });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-migrations-"));
  try {
    for (const file of fs.readdirSync(migrationsDir))
      if (file.endsWith(".sql") && file < MIGRATION)
        fs.copyFileSync(path.join(migrationsDir, file), path.join(dir, file));
    await migrate(old, dir);
    const site = await withActor(old, "person:ada-admin", async (tx) => {
      const org = await createRecord<Organisation>(tx, "organisation", {
        name: "Older Works",
      });
      return createRecord<Site>(tx, "site", {
        organisation_id: org.id,
        name: "Older",
        code: "OLD",
        time_zone: "UTC",
        currency: "USD",
      });
    });
    const person = await withActor(old, "person:ada-admin", (tx) =>
      createRecord(tx, "person", {
        organisation_id: site.organisation_id,
        name: "Sample Owner",
      }),
    );
    const placements = [
      { pin_id: "30000000-0000-4000-8000-000000000001", size: "large" },
    ];
    await withActor(old, person.id, async (tx) => {
      for (const surface of ["web", "phone"])
        await createRecord(tx, "home_layout", {
          site_id: site.id,
          person_id: person.id,
          surface,
          placements: JSON.stringify(placements),
          draft: JSON.stringify([]),
        });
    });

    await migrate(old, migrationsDir);

    const { rows } = await old.query(
      `SELECT surface, name_id, placements, design, draft, draft_design, version
       FROM home_layout ORDER BY surface`,
    );
    assert.deepEqual(
      rows,
      ["phone", "web"].map((surface) => ({
        surface,
        name_id: null,
        placements,
        design: null,
        draft: [],
        draft_design: null,
        version: 1,
      })),
    );
    await assert.rejects(
      withActor(old, person.id, (tx) =>
        createRecord(tx, "home_layout", {
          site_id: site.id,
          person_id: person.id,
          surface: "web",
        }),
      ),
      /home_layout_once/,
    );
  } finally {
    await old.end();
    fs.rmSync(dir, { recursive: true, force: true });
    await dropDatabase(pool, name);
  }
});
