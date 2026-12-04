import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import pg from "pg";
import { migrate, migrationsDir } from "../src/migrate.ts";
import {
  createRecord,
  type Organisation,
  type RecordFields,
  readAuditTrail,
  removeRecord,
  type Site,
  updateRecord,
  withActor,
} from "../src/records.ts";
import { freshDatabase } from "../src/testing.ts";

const PLANNER = "person:pat-planner";
const CRITICALITY_MIGRATION = "0013_asset_criticality.sql";

interface Asset extends RecordFields {
  name: string;
  state: string;
  criticality: Record<string, number> | null;
  criticality_source: { kind: string; id: string; name: string } | null;
  criticality_by: Record<string, unknown>;
}

const answers = (s: number, p: number, q: number, r: number) => ({
  safety: s,
  production: p,
  quality: q,
  repairCost: r,
});

describe("assets made before #72 get where their answers start", () => {
  let pool: pg.Pool;
  let close = async () => {};

  before(async () => {
    ({ pool, close } = await freshDatabase());
  });
  after(() => close());

  it("0013 starts each tree from its root's type defaults, top down, Retired and removed assets too, as Hum", async () => {
    const url = new URL(pool.options.connectionString as string);
    const name = `${url.pathname.slice(1)}_criticality`;
    await pool.query(`CREATE DATABASE ${name}`);
    url.pathname = `/${name}`;
    const old = new pg.Pool({ connectionString: url.toString() });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-migrations-"));
    try {
      for (const file of fs.readdirSync(migrationsDir))
        if (file.endsWith(".sql") && file !== CRITICALITY_MIGRATION)
          fs.copyFileSync(path.join(migrationsDir, file), path.join(dir, file));
      await migrate(old, dir);
      const made = await withActor(old, PLANNER, async (tx) => {
        const org = await createRecord<Organisation>(tx, "organisation", {
          name: "Older Works",
        });
        const site = await createRecord<Site>(tx, "site", {
          organisation_id: org.id,
          name: "West Plant",
          code: "W1",
          time_zone: "UTC",
          currency: "USD",
        });
        const type = (typeName: string, defaults: object | null) =>
          createRecord<RecordFields>(tx, "asset_type", {
            organisation_id: org.id,
            name: typeName,
            defaults: defaults === null ? null : JSON.stringify(defaults),
          });
        const press = await type("Old press", answers(4, 5, 2, 3));
        const sensor = await type("Old sensor", answers(1, 1, 1, 1));
        const blank = await type("Old blank", null);
        const hall = await createRecord<RecordFields>(tx, "location", {
          site_id: site.id,
          name: "Hall 1",
        });
        const asset = (
          assetName: string,
          typeId: string | null,
          parent: string | null = null,
        ) =>
          createRecord<Asset>(tx, "asset", {
            site_id: site.id,
            location_id: hall.id,
            parent_id: parent,
            asset_type_id: typeId,
            name: assetName,
          });
        const root = await asset("Press P-1", press.id);
        const child = await asset("Press sensor", sensor.id, root.id);
        const grandchild = await asset("Sensor cable", null, child.id);
        const bare = await asset("Loose tool", null);
        const noDefaults = await asset("Blank thing", blank.id);
        const retired = await asset("Old press P-0", press.id);
        await updateRecord(tx, "asset", retired.id, { state: "retired" });
        const removed = await asset("Removed press", press.id);
        await removeRecord(tx, "asset", removed.id);
        return {
          root,
          child,
          grandchild,
          bare,
          noDefaults,
          retired,
          removed,
          press,
        };
      });

      assert.deepEqual(await migrate(old), [CRITICALITY_MIGRATION]);
      const read = async (id: string) =>
        (await old.query<Asset>("SELECT * FROM asset WHERE id = $1", [id]))
          .rows[0] as Asset;
      const pressStart = {
        kind: "type",
        id: made.press.id,
        name: "Old press",
      };
      const root = await read(made.root.id);
      assert.deepEqual(root.criticality, answers(4, 5, 2, 3));
      assert.deepEqual(root.criticality_source, pressStart);
      const child = await read(made.child.id);
      assert.deepEqual(child.criticality, answers(4, 5, 2, 3));
      assert.deepEqual(child.criticality_source, {
        kind: "parent",
        id: made.root.id,
        name: "Press P-1",
      });
      const grandchild = await read(made.grandchild.id);
      assert.deepEqual(grandchild.criticality, answers(4, 5, 2, 3));
      assert.equal(grandchild.criticality_source?.name, "Press sensor");
      for (const id of [made.bare.id, made.noDefaults.id]) {
        const row = await read(id);
        assert.equal(row.criticality, null);
        assert.equal(row.criticality_source, null);
        assert.deepEqual(row.criticality_by, {});
      }
      for (const id of [made.retired.id, made.removed.id]) {
        const row = await read(id);
        assert.deepEqual(row.criticality, answers(4, 5, 2, 3));
        assert.deepEqual(row.criticality_source, pressStart);
      }
      assert.equal((await read(made.retired.id)).state, "retired");

      const trail = await readAuditTrail(old, "asset", made.child.id);
      const last = trail.at(-1);
      assert.equal(last?.created_by, "system:migration");
      assert.equal(last?.before_value?.criticality, null);
      assert.deepEqual(last?.after_value.criticality, answers(4, 5, 2, 3));
      const source = await old.query<{ source: string }>(
        "SELECT source FROM audit_entry WHERE record_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1",
        [made.child.id],
      );
      assert.equal(source.rows[0]?.source, "hum");
      assert.equal(
        (await readAuditTrail(old, "asset", made.bare.id)).at(-1)?.created_by,
        PLANNER,
      );

      await assert.rejects(
        withActor(old, PLANNER, (tx) =>
          updateRecord(tx, "asset", made.retired.id, {
            criticality: JSON.stringify(answers(1, 1, 1, 1)),
          }),
        ),
        /asset_retired/,
      );
    } finally {
      await old.end();
      fs.rmSync(dir, { recursive: true, force: true });
      await pool.query(`DROP DATABASE ${name} WITH (FORCE)`);
    }
  });
});
