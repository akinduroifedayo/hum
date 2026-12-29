import assert from "node:assert/strict";
import { copyFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import type { Pool } from "pg";
import { migrate, migrationFiles, migrationsDir } from "../src/migrate.ts";
import { createRecord, withActor } from "../src/records.ts";
import { freshDatabase } from "../src/testing.ts";

const equipment = "0238_import_equipment_refresh.sql";
const orders = "0239_import_work_order_refresh.sql";
const work = "0231_reimport_cancelled_work_orders.sql";
const part = "0236_import_part_refresh.sql";
async function copyMigration(dir: string, file: string) {
  await copyFile(join(migrationsDir, file), join(dir, file));
}

// The part-only candidate 9dd394dc already recorded this filename.
const original = join(migrationsDir, "../test/fixtures/0236-part-only.sql");

async function start(
  t: TestContext,
  missing: string[],
  old = false,
  withEquipment = false,
) {
  const dir = await mkdtemp(join(tmpdir(), "hum-kinds-"));
  for (const file of migrationFiles()) {
    if (missing.includes(file) || (!withEquipment && file === equipment))
      continue;
    if (old && file === part) await copyFile(original, join(dir, file));
    else await copyMigration(dir, file);
  }
  const db = await freshDatabase(dir);
  t.after(db.close);
  return db.pool;
}

async function kinds(pool: Pool, extra = false, current = false) {
  const { rows } = await pool.query(
    `SELECT conname,pg_get_constraintdef(oid) AS def FROM pg_constraint
     WHERE conname IN ('import_batch_refresh_kind_check','import_batch_missing_kind_check')
     ORDER BY conname`,
  );
  const check = (...names: string[]) =>
    `CHECK ((kind = ANY (ARRAY[${names.map((n) => `'${n}'::text`).join(", ")}])))`;
  assert.deepEqual(rows, [
    {
      conname: "import_batch_missing_kind_check",
      def: check(
        "location",
        "asset",
        "part",
        ...(current ? ["work_order"] : []),
      ),
    },
    {
      conname: "import_batch_refresh_kind_check",
      def: check(
        "location",
        "asset",
        ...(extra ? ["meter"] : []),
        "part",
        "work_order",
      ),
    },
  ]);
}

async function receipt(pool: Pool, kind: string, missing = false) {
  await withActor(pool, "system:test-setup", async (tx) => {
    const org = await createRecord(tx, "organisation", { name: "Reed Mill" });
    const site = await createRecord(tx, "site", {
      organisation_id: org.id,
      name: "Reed",
      code: "RD",
      time_zone: "UTC",
      currency: "EUR",
    });
    const batch = await createRecord(tx, "import_batch", {
      site_id: site.id,
      number: 1,
      kind: "asset",
      file_name: "reed.csv",
      headers: '["Name"]',
      columns: '["name"]',
      digest: "0".repeat(64),
    });
    await tx.client.query(
      `INSERT INTO import_batch_refresh(site_id,batch_id,record_id,kind,before,undone_at)
       VALUES ($1,$2,gen_random_uuid(),$3,CASE WHEN $3='work_order' THEN '{}'::jsonb ELSE '{"name":"Reed"}' END,
               CASE WHEN $3='work_order' THEN now() END)`,
      [site.id, batch.id, kind],
    );
    if (missing)
      await tx.client.query(
        `INSERT INTO import_batch_missing(site_id,batch_id,record_id,kind,source_id,name,hidden)
       VALUES ($1,$2,gen_random_uuid(),$3,'R1','Reed',false)`,
        [site.id, batch.id, kind],
      );
  });
}

async function apply(pool: Pool, ...files: string[]) {
  const dir = await mkdtemp(join(tmpdir(), "hum-both-"));
  for (const file of files) await copyMigration(dir, file);
  return migrate(pool, dir);
}

test("a pre-0236 install gains part receipts without enabling work orders early", async (t) => {
  const pool = await start(t, [work, part, orders]);
  assert.deepEqual(await apply(pool, part), [part]);
  await receipt(pool, "part");
  await assert.rejects(receipt(pool, "work_order"), {
    code: "23514",
    constraint: "import_batch_refresh_kind_check",
  });
});

test("a fresh combined install admits all refresh and missing receipts and rejects unknown kinds", async (t) => {
  const pool = await start(t, [], false, true);
  for (const kind of ["location", "asset", "part", "work_order", "meter", "pm"])
    await receipt(pool, kind, true);
  await assert.rejects(receipt(pool, "unknown"), {
    code: "23514",
    constraint: "import_batch_refresh_kind_check",
  });
});

for (const first of ["work_order", "part"]) {
  test(`0231 and 0236 preserve a populated ${first} receipt and converge`, async (t) => {
    const old = first === "part";
    const late = old ? work : part;
    const pool = await start(t, [late, orders], old);
    await receipt(pool, first);
    const rows = async () =>
      (
        await pool.query(
          "SELECT to_jsonb(r) AS receipt FROM import_batch_refresh r",
        )
      ).rows;
    const before = await rows();
    assert.equal(before.length, 1);
    assert.deepEqual(await apply(pool, work, part), [late]);
    assert.deepEqual(await rows(), before);
    await kinds(pool);
    assert.deepEqual(await apply(pool, orders), [orders]);
    await kinds(pool, false, true);
    assert.deepEqual(await rows(), before);
    await receipt(pool, old ? "work_order" : "part");
    assert.deepEqual(await apply(pool, work, part), []);
  });
}

for (const first of [work, part]) {
  test(`an extra kind survives ${first} first`, async (t) => {
    const pool = await start(t, [work, part, orders]);
    await pool.query(`ALTER TABLE import_batch_refresh DROP CONSTRAINT import_batch_refresh_kind_check,
      ADD CONSTRAINT import_batch_refresh_kind_check CHECK (kind IN ('location','asset','meter'))`);
    await receipt(pool, "meter");
    assert.deepEqual(await apply(pool, first), [first]);
    assert.deepEqual(await apply(pool, work, part), [
      first === work ? part : work,
    ]);
    await kinds(pool, true);
  });
}

test("0236 refuses an unfamiliar check without recording the migration", async (t) => {
  const pool = await start(t, [work, part, orders]);
  await pool.query(`ALTER TABLE import_batch_refresh DROP CONSTRAINT import_batch_refresh_kind_check,
    ADD CONSTRAINT import_batch_refresh_kind_check CHECK (kind <> 'other')`);
  await assert.rejects(
    apply(pool, part),
    /0236_import_part_refresh.sql failed: import_batch_refresh_kind_check is not/,
  );
  assert.equal(
    (await pool.query("SELECT FROM schema_migration WHERE name=$1", [part]))
      .rowCount,
    0,
  );
});

for (const first of ["equipment", "work_order"]) {
  test(`both receipt checks converge with ${first} first and an unknown kind`, async (t) => {
    const pool = await start(t, [work, equipment, orders]);
    const tables = ["import_batch_refresh", "import_batch_missing"];
    for (const table of tables)
      await pool.query(
        `ALTER TABLE ${table} DROP CONSTRAINT ${table}_kind_check,
       ADD CONSTRAINT ${table}_kind_check CHECK(kind IN ('custom','asset','part','location'))`,
      );
    await receipt(pool, "custom", true);
    await receipt(pool, "part", true);
    const addWork = async () => {
      assert.deepEqual(await apply(pool, work, orders), [work, orders]);
      await receipt(pool, "work_order", true);
    };
    const addEquipment = async () => {
      assert.deepEqual(await apply(pool, equipment), [equipment]);
      await receipt(pool, "meter", true);
      await receipt(pool, "pm", true);
    };
    const receipts = async () =>
      (
        await pool.query(
          tables
            .map((table) => `SELECT to_jsonb(r) AS receipt FROM ${table} r`)
            .join(" UNION ALL "),
        )
      ).rows;
    await (first === "equipment" ? addEquipment() : addWork());
    const before = await receipts();
    assert.equal(before.length, first === "equipment" ? 8 : 6);
    await (first === "equipment" ? addWork() : addEquipment());
    const after = await receipts();
    assert.equal(after.length, 10);
    for (const row of before)
      assert.ok(
        after.some(
          (r) =>
            r.receipt.record_id === row.receipt.record_id &&
            JSON.stringify(r) === JSON.stringify(row),
        ),
      );
    for (const table of tables) {
      const { rows } = await pool.query(
        "SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname=$1",
        [`${table}_kind_check`],
      );
      assert.deepEqual(
        [...rows[0].def.matchAll(/'([a-z_]+)'::text/g)].map((m) => m[1]),
        ["location", "asset", "part", "work_order", "meter", "pm", "custom"],
      );
    }
    await assert.rejects(receipt(pool, "unknown"), { code: "23514" });
  });
}

test("a fresh equipment install leaves missing work orders to their own migration", async (t) => {
  const pool = await start(t, [orders], false, true);
  await receipt(pool, "work_order");
  await receipt(pool, "meter", true);
  await receipt(pool, "pm", true);
  await assert.rejects(receipt(pool, "work_order", true), {
    code: "23514",
    constraint: "import_batch_missing_kind_check",
  });
});

for (const extra of [
  ["pm", "legacy", "meter", "legacy_2"],
  ["legacy_2", "meter", "pm", "legacy"],
]) {
  test(`0239 preserves receipts and orders both registries after ${extra}`, async (t) => {
    const pool = await start(t, [orders]);
    for (const table of ["import_batch_refresh", "import_batch_missing"]) {
      await pool.query(
        `ALTER TABLE ${table} DROP CONSTRAINT ${table}_kind_check, ADD CONSTRAINT ${table}_kind_check CHECK(kind IN ('location','asset','part','work_order','${extra.join("','")}'))`,
      );
    }
    await receipt(pool, "legacy");
    await withActor(pool, "system:test-setup", async (tx) => {
      await tx.client.query(`INSERT INTO import_batch_missing(site_id,batch_id,record_id,kind,source_id,name,hidden)
        SELECT site_id,batch_id,gen_random_uuid(),'legacy_2','L1','Earlier',false FROM import_batch_refresh`);
    });
    await apply(pool, orders);
    assert.equal(
      (
        await pool.query(
          "SELECT FROM import_batch_missing WHERE kind='legacy_2' AND name='Earlier'",
        )
      ).rowCount,
      1,
    );
    for (const table of ["import_batch_refresh", "import_batch_missing"]) {
      const { rows } = await pool.query(
        "SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname=$1",
        [`${table}_kind_check`],
      );
      assert.deepEqual(rows[0].def.match(/'[a-z_0-9]+'/g), [
        "'location'",
        "'asset'",
        "'part'",
        "'work_order'",
        "'meter'",
        "'pm'",
        "'legacy'",
        "'legacy_2'",
      ]);
    }
    assert.equal(
      (await pool.query("SELECT FROM import_batch_refresh WHERE kind='legacy'"))
        .rowCount,
      1,
    );
  });
}
