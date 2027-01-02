import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { migrate, migrationsDir } from "../src/migrate.ts";
import { createRecord, removeRecord, withActor } from "../src/records.ts";
import { freshDatabase } from "../src/testing.ts";

const BACK = "0231_reimport_cancelled_work_orders.sql";

test("0171 preserves live, undone and kept batches and allows an unlinked left-out row", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-import-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const name of fs.readdirSync(migrationsDir))
    if (name < "0171_")
      fs.copyFileSync(path.join(migrationsDir, name), path.join(dir, name));
  const { pool, close } = await freshDatabase(dir);
  t.after(close);
  const insert = async (result: string, position: number) => {
    await withActor(pool, "system:test-setup", async (tx) => {
      await tx.client.query(
        `INSERT INTO import_batch_row(site_id,batch_id,position,rows,name,result,reason,record_id)
 SELECT site_id,id,$2,'[2]','Dock',$1,CASE WHEN $1='left_out' THEN '{"code":"left_out"}'::jsonb END,CASE WHEN $1='new' THEN gen_random_uuid() END FROM import_batch`,
        [result, position],
      );
    });
  };
  await withActor(pool, "system:test-setup", async (tx) => {
    const org = await createRecord(tx, "organisation", { name: "Quay" });
    const site = await createRecord(tx, "site", {
      organisation_id: org.id,
      name: "Yard",
      code: "Q1",
      time_zone: "UTC",
      currency: "EUR",
    });
    for (const number of [1, 2, 3])
      await createRecord(tx, "import_batch", {
        site_id: site.id,
        number,
        ...(number > 1 && {
          undone_at: new Date(),
          undone_by: "system:test-setup",
        }),
        kind: "asset",
        file_name: "dock.csv",
        headers: '["Name"]',
        columns: '["name"]',
        digest: "0".repeat(64),
      });
  });
  await insert("new", 0);
  await withActor(pool, "system:test-setup", async (tx) => {
    await tx.client.query(
      "INSERT INTO import_batch_kept(site_id,batch_id,record_id,reason) SELECT r.site_id,b.id,r.record_id,'retired' FROM import_batch_row r JOIN import_batch b ON b.id=r.batch_id WHERE b.number=3",
    );
  });
  const rows = async () =>
    (
      await pool.query(
        "SELECT r.*, b.undone_at,k.reason AS kept FROM import_batch_row r JOIN import_batch b ON b.id=r.batch_id LEFT JOIN import_batch_kept k ON k.batch_id=b.id ORDER BY b.number",
      )
    ).rows;
  const old = await rows();
  assert.deepEqual(
    old.map((r) => [!!r.undone_at, r.kept]),
    [
      [false, null],
      [true, null],
      [true, "retired"],
    ],
  );
  await migrate(pool);
  assert.deepEqual(
    await rows(),
    old.map((r) => ({ ...r, kind: null, origins: null })),
  );
  await insert("left_out", 1);
  await assert.rejects(insert("other", 2), { code: "23514" });
});

test("0212 lets parts in and changes no batch, row, kept record or saved match", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-import-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const name of fs.readdirSync(migrationsDir))
    if (name < "0212_")
      fs.copyFileSync(path.join(migrationsDir, name), path.join(dir, name));
  const { pool, close } = await freshDatabase(dir);
  t.after(close);
  const batchOf = (site: string, number: number, kind: string) => ({
    site_id: site,
    number,
    kind,
    file_name: "dock.csv",
    headers: '["Name"]',
    columns: '["name"]',
    digest: "0".repeat(64),
  });
  const addRow = (batch: string, kind: string | null, result = "new") =>
    withActor(pool, "system:test-setup", (tx) =>
      tx.client.query(
        `INSERT INTO import_batch_row (site_id, batch_id, position, kind, rows, name, result, reason, record_id)
         SELECT site_id, id, (SELECT count(*) FROM import_batch_row WHERE batch_id = $1), $2, '[2]', 'Dock', $3,
                CASE WHEN $3 = 'left_out' THEN '{"code":"left_out"}'::jsonb END,
                CASE WHEN $3 = 'new' THEN gen_random_uuid() END
         FROM import_batch WHERE id = $1`,
        [batch, kind, result],
      ),
    );
  const site = await withActor(pool, "system:test-setup", async (tx) => {
    const org = await createRecord(tx, "organisation", { name: "Quay" });
    for (const name of ["Dock files", "Old files"]) {
      const saved = await createRecord(tx, "import_matches", {
        organisation_id: org.id,
        name,
        headers: '["Name"]',
        mappings: '[{"kind":"asset","columns":["name"],"identify":null}]',
      });
      if (name === "Old files")
        await removeRecord(tx, "import_matches", saved.id);
    }
    return createRecord(tx, "site", {
      organisation_id: org.id,
      name: "Yard",
      code: "Q1",
      time_zone: "UTC",
      currency: "EUR",
    });
  });
  // Live, undone, and undone with a kept record, in both row shapes.
  for (const [index, kind] of [null, "asset", "location"].entries()) {
    const id = await withActor(pool, "system:test-setup", async (tx) => {
      const batch = await createRecord(tx, "import_batch", {
        ...batchOf(site.id, index + 1, kind ?? "asset"),
        ...(index > 0 && {
          undone_at: new Date(),
          undone_by: "system:test-setup",
        }),
        ...(kind && { sources: '[{"name":"dock.csv"}]' }),
      });
      return batch.id;
    });
    await addRow(id, kind);
    await addRow(id, kind, "left_out");
    if (index === 2)
      await withActor(pool, "system:test-setup", (tx) =>
        tx.client.query(
          "INSERT INTO import_batch_kept (site_id, batch_id, record_id, reason) SELECT site_id, batch_id, record_id, 'linked' FROM import_batch_row WHERE batch_id = $1 AND result = 'new'",
          [id],
        ),
      );
  }
  const held = async () => {
    const all = await pool.query<{
      name: string;
      row: Record<string, unknown>;
    }>(
      [
        "import_batch",
        "import_batch_row",
        "import_batch_kept",
        "import_matches",
      ]
        .map(
          (name) =>
            `SELECT '${name}' AS name, to_jsonb(x) AS row FROM ${name} x`,
        )
        .join(" UNION ALL ") + " ORDER BY 1, 2",
    );
    return all.rows;
  };
  const before = await held();
  assert.equal(before.length, 3 + 6 + 1 + 2);
  const part = () =>
    withActor(pool, "system:test-setup", (tx) =>
      createRecord(tx, "import_batch", batchOf(site.id, 4, "part")),
    );
  await assert.rejects(part(), { code: "23514" });

  await migrate(pool);
  assert.deepEqual(
    await held(),
    before.map(({ name, row }) => ({
      name,
      row:
        name === "import_batch"
          ? { ...row, continues: null, attachments: null }
          : row,
    })),
  );
  const { id } = await part();
  await addRow(id, "part");
  await assert.rejects(addRow(id, "other"), { code: "23514" });
});

test("0213 lets people in and changes no batch, row, kept record or pending person", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-import-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const name of fs.readdirSync(migrationsDir))
    if (name < "0213_")
      fs.copyFileSync(path.join(migrationsDir, name), path.join(dir, name));
  const { pool, close } = await freshDatabase(dir);
  t.after(close);
  const as = <T>(fn: Parameters<typeof withActor<T>>[2]) =>
    withActor(pool, "system:test-setup", fn);
  const { org, site } = await as(async (tx) => {
    const org = await createRecord(tx, "organisation", { name: "Quay" });
    const site = await createRecord(tx, "site", {
      organisation_id: org.id,
      name: "Yard",
      code: "Q1",
      time_zone: "UTC",
      currency: "EUR",
    });
    return { org: org.id, site: site.id };
  });
  let number = 0;
  const batch = (kind: string, undone = false) =>
    as((tx) =>
      createRecord(tx, "import_batch", {
        site_id: site,
        number: ++number,
        kind,
        file_name: "dock.csv",
        headers: '["Name"]',
        columns: '["name"]',
        digest: "0".repeat(64),
        ...(undone && {
          undone_at: new Date(),
          undone_by: "system:test-setup",
        }),
      }),
    );
  const addRow = (id: string, kind: string) =>
    as((tx) =>
      tx.client.query(
        `INSERT INTO import_batch_row (site_id, batch_id, position, kind, rows, name, result, record_id)
         VALUES ($1, $2, 0, $3, '[2]', 'Dock', 'new', gen_random_uuid())`,
        [site, id, kind],
      ),
    );
  const keep = (id: string, reason: string) =>
    as((tx) =>
      tx.client.query(
        `INSERT INTO import_batch_kept (site_id, batch_id, record_id, reason)
         VALUES ($1, $2, gen_random_uuid(), $3)`,
        [site, id, reason],
      ),
    );
  const live = await batch("part");
  await addRow(live.id, "part");
  const undone = await batch("asset", true);
  await addRow(undone.id, "asset");
  await keep(undone.id, "retired");
  await as(async (tx) => {
    const person = await createRecord(tx, "person", {
      organisation_id: org,
      name: "Teasel",
    });
    await createRecord(tx, "import_person", {
      id: person.id,
      organisation_id: org,
      site_id: site,
      batch_id: live.id,
      email: "teasel@example.test",
      rate: "12.50",
    });
  });
  const held = async () =>
    (
      await pool.query(
        [
          "import_batch",
          "import_batch_row",
          "import_batch_kept",
          "import_person",
          "person",
          "audit_entry",
        ]
          .map(
            (name) =>
              `SELECT '${name}' AS name, to_jsonb(x) AS row FROM ${name} x`,
          )
          .join(" UNION ALL ") + " ORDER BY 1, 2",
      )
    ).rows;
  const before = await held();
  await assert.rejects(batch("person"), { code: "23514" });
  await assert.rejects(keep(undone.id, "invited"), { code: "23514" });

  await migrate(pool);
  assert.deepEqual(
    await held(),
    before.map(({ name, row }) => ({
      name,
      row:
        name === "import_batch"
          ? { ...row, continues: null, attachments: null }
          : row,
    })),
  );
  const { id } = await batch("person");
  await addRow(id, "person");
  await keep(id, "invited");
  await assert.rejects(addRow(id, "other"), { code: "23514" });
  await assert.rejects(keep(id, "other"), { code: "23514" });
});

for (const held of [false, true])
  test(`0228 adds work orders and keeps the kinds another import added first, ${held ? "with their rows" : "with no rows"}`, async (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-import-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    for (const name of fs.readdirSync(migrationsDir))
      if (name < "0226_")
        fs.copyFileSync(path.join(migrationsDir, name), path.join(dir, name));
    const { pool, close } = await freshDatabase(dir);
    t.after(close);
    const old = ["asset", "location", "meter", "part", "person", "pm"];
    // What the meter and PM import (#1484) leaves when it lands first.
    for (const table of ["import_batch", "import_batch_row"])
      await pool.query(
        `ALTER TABLE ${table} DROP CONSTRAINT ${table}_kind_check,
           ADD CONSTRAINT ${table}_kind_check
             CHECK (kind IN (${old.map((kind) => `'${kind}'`).join(", ")}))`,
      );
    const as = <T>(fn: Parameters<typeof withActor<T>>[2]) =>
      withActor(pool, "system:test-setup", fn);
    const site = await as(async (tx) => {
      const org = await createRecord(tx, "organisation", { name: "Quay" });
      return createRecord(tx, "site", {
        organisation_id: org.id,
        name: "Yard",
        code: "Q1",
        time_zone: "UTC",
        currency: "EUR",
      });
    });
    let number = 0;
    const batch = (kind: string) =>
      as((tx) =>
        createRecord(tx, "import_batch", {
          site_id: site.id,
          number: ++number,
          kind,
          file_name: "dock.csv",
          headers: '["Name"]',
          columns: '["name"]',
          digest: "0".repeat(64),
        }),
      );
    const addRow = (id: string, kind: string) =>
      as((tx) =>
        tx.client.query(
          `INSERT INTO import_batch_row (site_id, batch_id, position, kind, rows, name, result, record_id)
           VALUES ($1, $2, 0, $3, '[2]', 'Dock', 'new', gen_random_uuid())`,
          [site.id, id, kind],
        ),
      );
    const keep = (id: string, reason: string) =>
      as((tx) =>
        tx.client.query(
          `INSERT INTO import_batch_kept (site_id, batch_id, record_id, reason)
           VALUES ($1, $2, gen_random_uuid(), $3)`,
          [site.id, id, reason],
        ),
      );
    const bringIn = async (kind: string) => {
      const { id } = await batch(kind);
      await addRow(id, kind);
      return id;
    };
    const reasons = ["retired", "linked", "invited"];
    if (held)
      for (const [index, kind] of old.entries()) {
        const id = await bringIn(kind);
        const reason = reasons[index];
        if (reason) await keep(id, reason);
      }
    const rows = async () =>
      (
        await pool.query(
          ["import_batch", "import_batch_row", "import_batch_kept"]
            .map(
              (name) =>
                `SELECT '${name}' AS name, to_jsonb(x) AS row FROM ${name} x`,
            )
            .join(" UNION ALL ") + " ORDER BY 1, 2",
        )
      ).rows;
    const before = await rows();
    assert.equal(before.length, held ? 6 + 6 + 3 : 0);

    await migrate(pool);
    assert.deepEqual(await rows(), before);
    for (const kind of [...old, "work_order"]) await bringIn(kind);
    const { id } = await batch("work_order");
    for (const reason of [...reasons, "cancelled"]) await keep(id, reason);
    await assert.rejects(batch("other"), { code: "23514" });
    await assert.rejects(addRow(id, "other"), { code: "23514" });
    await assert.rejects(keep(id, "other"), { code: "23514" });
  });

test("0228 stops at a kind check it doesn't know, and changes nothing", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-import-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const name of fs.readdirSync(migrationsDir))
    if (name < "0228_")
      fs.copyFileSync(path.join(migrationsDir, name), path.join(dir, name));
  const { pool, close } = await freshDatabase(dir);
  t.after(close);
  const checks = async () =>
    (
      await pool.query<{ name: string; check: string }>(
        `SELECT conname AS name, pg_get_constraintdef(oid) AS check FROM pg_constraint
         WHERE conname IN ('import_batch_kind_check', 'import_batch_row_kind_check', 'import_batch_kept_reason_check')
         ORDER BY 1`,
      )
    ).rows;
  const known =
    "kind IN ('asset', 'location', 'meter', 'part', 'person', 'pm')";
  const set = async (table: string, check: string | null) => {
    await pool.query(
      `ALTER TABLE ${table} DROP CONSTRAINT IF EXISTS ${table}_kind_check`,
    );
    if (check)
      await pool.query(
        `ALTER TABLE ${table} ADD CONSTRAINT ${table}_kind_check CHECK ${check}`,
      );
  };
  const start = await checks();
  for (const table of ["import_batch", "import_batch_row"])
    for (const check of [
      "(length(kind) > 0)",
      `(${known} AND length(kind) > 4)`,
      "(kind <> 'asset')",
      `(${known}) NOT VALID`,
      null,
    ])
      await t.test(`${table}: ${check ?? "no check"}`, async () => {
        await set(table, check);
        try {
          const before = await checks();
          await assert.rejects(
            migrate(pool),
            new RegExp(
              `0228_import_work_orders.sql failed: ${table}_kind_check `,
            ),
          );
          assert.deepEqual(await checks(), before);
          const { rowCount } = await pool.query(
            "SELECT 1 FROM schema_migration WHERE name = '0228_import_work_orders.sql'",
          );
          assert.equal(rowCount, 0);
        } finally {
          // So a case that wrongly applies doesn't hide the next one.
          await pool.query(
            "DELETE FROM schema_migration WHERE name = '0228_import_work_orders.sql'",
          );
          await set(table, `(${known})`);
        }
      });
  assert.deepEqual(await checks(), start);
  assert.deepEqual(await migrate(pool), [
    "0228_import_work_orders.sql",
    "0229_automation_rule_events.sql",
    "0230_import_proposals.sql",
    BACK,
    "0232_meter_reading_recorded_owed.sql",
    "0233_automation_rule_webhook.sql",
    "0234_import_ai_values_types_parents.sql",
    "0235_webhook_dispatch.sql",
    "0236_import_part_refresh.sql",
    "0237_webhook_claims.sql",
    "0238_import_equipment_refresh.sql",
    "0239_import_work_order_refresh.sql",
    "0240_report_overview_period.sql",
    "0245_failed_component.sql",
    "0256_part_shortage_fill.sql",
    "0257_checklist_findings.sql",
    "0258_stop_without_work_order.sql",
    "0259_machine_feeds.sql",
    "0260_checklist_first_answer.sql",
    "0261_pm_coverage_exceptions.sql",
    "0263_machine_feed_gaps.sql",
    "0264_checklist_recheck.sql",
    "0265_temporary_fixes.sql",
    "0266_checklist_recheck_chronology.sql",
    "0267_work_under_way_lock.sql",
    "0268_hidden_draft_lets_go.sql",
    "0269_fixed_reading_approval.sql",
    "0270_machine_heartbeat_memory.sql",
    "0274_review_outside_comment_withdrawals.sql",
    "0275_withdrawal_confirmation_clock.sql",
    "0276_checklist_recheck_later_repair.sql",
    "0280_checklist_repeat_repair.sql",
  ]);
});

test("0231 adds work orders to what an import can bring back, keeps the kinds there, and stops at a check it doesn't know", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-import-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const name of fs.readdirSync(migrationsDir))
    if (name < "0231_")
      fs.copyFileSync(path.join(migrationsDir, name), path.join(dir, name));
  const { pool, close } = await freshDatabase(dir);
  t.after(close);
  const check = async () =>
    (
      await pool.query<{ check: string }>(
        `SELECT pg_get_constraintdef(oid) AS check FROM pg_constraint
         WHERE conname = 'import_batch_refresh_kind_check'`,
      )
    ).rows[0]?.check;
  const set = (to: string) =>
    pool.query(
      `ALTER TABLE import_batch_refresh DROP CONSTRAINT import_batch_refresh_kind_check,
         ADD CONSTRAINT import_batch_refresh_kind_check CHECK ${to}`,
    );
  for (const other of [
    "(kind <> 'person')",
    "(kind IN ('location', 'asset') AND length(kind) > 4)",
    "(kind IN ('location', 'asset')) NOT VALID",
  ]) {
    await set(other);
    const before = await check();
    await assert.rejects(
      migrate(pool),
      /import_batch_refresh_kind_check is not/,
    );
    assert.equal(await check(), before);
  }
  // As another kind of import could leave it.
  await set("(kind IN ('location', 'asset', 'meter'))");
  fs.copyFileSync(path.join(migrationsDir, BACK), path.join(dir, BACK));
  assert.deepEqual(await migrate(pool, dir), [BACK]);
  assert.equal(
    await check(),
    "CHECK ((kind = ANY (ARRAY['location'::text, 'asset'::text, 'meter'::text, 'work_order'::text])))",
  );
});

test("0214 lets meters and PMs in on an upgrade, and keeps any kind another import added first", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-import-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const name of fs.readdirSync(migrationsDir))
    if (name < "0214_")
      fs.copyFileSync(path.join(migrationsDir, name), path.join(dir, name));
  const [older, fresh] = await Promise.all([
    freshDatabase(dir),
    freshDatabase(),
  ]);
  t.after(() => Promise.all([older.close(), fresh.close()]));
  const siteIn = (pool: typeof older.pool) =>
    withActor(pool, "system:test-setup", async (tx) => {
      const org = await createRecord(tx, "organisation", { name: "Quay" });
      return createRecord(tx, "site", {
        organisation_id: org.id,
        name: "Yard",
        code: "Q1",
        time_zone: "UTC",
        currency: "EUR",
      });
    });
  const bringIn = (
    pool: typeof older.pool,
    site: string,
    number: number,
    kind: string,
    rowKind = kind,
  ) =>
    withActor(pool, "system:test-setup", async (tx) => {
      const batch = await createRecord(tx, "import_batch", {
        site_id: site,
        number,
        kind,
        file_name: "dock.csv",
        headers: '["Name"]',
        columns: '["name"]',
        digest: "0".repeat(64),
      });
      await tx.client.query(
        `INSERT INTO import_batch_row (site_id, batch_id, position, kind, rows, name, result, record_id)
         VALUES ($1, $2, 0, $3, '[2]', 'Dock', 'new', gen_random_uuid())`,
        [site, batch.id, rowKind],
      );
    });
  const keepInvited = (pool: typeof older.pool, site: string) =>
    withActor(pool, "system:test-setup", (tx) =>
      tx.client.query(
        `INSERT INTO import_batch_kept (site_id, batch_id, record_id, reason)
         SELECT site_id, id, gen_random_uuid(), 'invited' FROM import_batch WHERE site_id = $1 AND number = 3`,
        [site],
      ),
    );
  const rows = async () =>
    (
      await older.pool.query<{ row: unknown }>(
        // 0215 and 0217 must leave both new columns null on old batches.
        `SELECT jsonb_build_object('attachments', null, 'continues', null) ||
                to_jsonb(b) || jsonb_build_object('line', to_jsonb(r)) AS row
         FROM import_batch b JOIN import_batch_row r ON r.batch_id = b.id ORDER BY b.number`,
      )
    ).rows;

  for (const table of ["import_batch", "import_batch_row"])
    await older.pool.query(
      `ALTER TABLE ${table} DROP CONSTRAINT ${table}_kind_check,
       ADD CONSTRAINT ${table}_kind_check CHECK (kind IN ('location', 'asset', 'part', 'person', 'crane'))`,
    );
  const old = await siteIn(older.pool);
  await bringIn(older.pool, old.id, 1, "part");
  await bringIn(older.pool, old.id, 2, "crane");
  await bringIn(older.pool, old.id, 3, "person");
  await keepInvited(older.pool, old.id);
  await assert.rejects(bringIn(older.pool, old.id, 4, "pm"), { code: "23514" });
  const before = await rows();
  const equipment = "0214_import_meters_and_pms.sql";
  fs.copyFileSync(
    path.join(migrationsDir, equipment),
    path.join(dir, equipment),
  );
  assert.deepEqual(await migrate(older.pool, dir), [equipment]);
  assert.deepEqual(await rows(), before);
  for (const [index, kind] of [
    "location",
    "asset",
    "part",
    "person",
    "crane",
    "meter",
    "pm",
  ].entries())
    await bringIn(older.pool, old.id, index + 4, kind);
  await keepInvited(older.pool, old.id);

  const made = await siteIn(fresh.pool);
  for (const [index, kind] of [
    "location",
    "asset",
    "part",
    "person",
    "meter",
    "pm",
  ].entries())
    await bringIn(fresh.pool, made.id, index + 1, kind);
  await keepInvited(fresh.pool, made.id);
  await assert.rejects(bringIn(fresh.pool, made.id, 9, "crane"), {
    code: "23514",
  });
  await assert.rejects(bringIn(fresh.pool, made.id, 9, "pm", "crane"), {
    code: "23514",
  });
});

test("0191, 0214 and 0225 land on an install that can already undo a refresh, and change none of its rows", async (t) => {
  const late = [
    "0191_imported_pm_procedures.sql",
    "0214_import_meters_and_pms.sql",
    "0225_imported_pm_replacements.sql",
  ];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-import-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const name of fs.readdirSync(migrationsDir))
    if (!late.includes(name))
      fs.copyFileSync(path.join(migrationsDir, name), path.join(dir, name));
  const { pool, close } = await freshDatabase(dir);
  t.after(close);
  const site = await withActor(pool, "system:test-setup", async (tx) => {
    const org = await createRecord(tx, "organisation", { name: "Quay" });
    return createRecord(tx, "site", {
      organisation_id: org.id,
      name: "Yard",
      code: "Q1",
      time_zone: "UTC",
      currency: "EUR",
    });
  });
  const line = (number: number, kind: string, result: string) =>
    withActor(pool, "system:test-setup", async (tx) => {
      const batch = await createRecord(tx, "import_batch", {
        site_id: site.id,
        number,
        kind,
        attachments: JSON.stringify({
          links: [],
          missing: [{ outcome: 0, name: "dock.pdf" }],
        }),
        file_name: "dock.csv",
        headers: '["Name"]',
        columns: '["name"]',
        digest: "0".repeat(64),
      });
      const { rows } = await tx.client.query<{ id: string }>(
        `INSERT INTO import_batch_row (site_id, batch_id, position, kind, rows, name, result, reason, record_id)
         VALUES ($1, $2, 0, $3, '[2]', 'Dock', $4,
           CASE WHEN $4 = 'refreshed' THEN '{"code": "refreshed"}'::jsonb END, gen_random_uuid()) RETURNING record_id AS id`,
        [site.id, batch.id, kind, result],
      );
      if (result === "refreshed")
        await tx.client.query(
          `INSERT INTO import_batch_refresh (site_id, batch_id, record_id, kind, before)
           VALUES ($1, $2, $3, $4, '{"name": "Old dock"}')`,
          [site.id, batch.id, rows[0]?.id, kind],
        );
    });
  const rows = async () =>
    (
      await pool.query<{ row: unknown }>(
        ["import_batch", "import_batch_row", "import_batch_refresh"]
          .map((table) => `SELECT to_jsonb(x) AS row FROM ${table} x`)
          .join(" UNION ALL ") + " ORDER BY 1",
      )
    ).rows;

  await line(1, "asset", "new");
  await line(2, "location", "refreshed");
  await assert.rejects(line(3, "pm", "new"), { code: "23514" });
  const before = await rows();
  assert.equal(before.length, 5);
  assert.deepEqual(await migrate(pool), late);
  assert.deepEqual(await rows(), before);
  await line(3, "pm", "new");
  await line(4, "meter", "new");
  await line(5, "asset", "refreshed");
});

// Two branches brought these in, and an install may have run either first.
for (const [name, late] of [
  [
    "PM imports land after AI proposals (#1484, #1486)",
    [
      "0191_imported_pm_procedures.sql",
      "0214_import_meters_and_pms.sql",
      "0225_imported_pm_replacements.sql",
    ],
  ],
  [
    "AI proposals land after PM imports (#1486, #1484)",
    ["0230_import_proposals.sql", "0234_import_ai_values_types_parents.sql"],
  ],
] as const)
  test(`${name}, and both end as a fresh install`, async (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-import-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    for (const file of fs.readdirSync(migrationsDir))
      if (!late.some((held) => held === file))
        fs.copyFileSync(path.join(migrationsDir, file), path.join(dir, file));
    const [older, fresh] = await Promise.all([
      freshDatabase(dir),
      freshDatabase(),
    ]);
    t.after(() => Promise.all([older.close(), fresh.close()]));
    const { pool } = older;
    const proposalsFirst = !late.some((file) => file.startsWith("0230_"));
    const { site, batch } = await withActor(
      pool,
      "system:test-setup",
      async (tx) => {
        const org = await createRecord(tx, "organisation", { name: "Quay" });
        const { id: site } = await createRecord(tx, "site", {
          organisation_id: org.id,
          name: "Yard",
          code: "Q1",
          time_zone: "UTC",
          currency: "EUR",
        });
        const { id: batch } = await createRecord(tx, "import_batch", {
          site_id: site,
          number: 1,
          kind: proposalsFirst ? "asset" : "pm",
          file_name: "dock.csv",
          headers: '["Name"]',
          columns: '["name"]',
          digest: "0".repeat(64),
        });
        return { site, batch };
      },
    );
    const propose = () =>
      withActor(pool, "system:test-setup", async ({ client }) => {
        const set = await client.query(
          `INSERT INTO import_proposal_set (id, site_id, files, request_digest, profile_id, profile_label, sent_digest)
           VALUES (gen_random_uuid(), $1, '[]', repeat('a', 64), 'plant', 'Plant', repeat('b', 64)) RETURNING id`,
          [site],
        );
        await client.query(
          `INSERT INTO import_proposal_decision (site_id, set_id, batch_id, target, about, proposed, used, decision, row_count)
           VALUES ($1, $2, $3, 'f1s1', 'kinds', '["asset"]', '["asset"]', 'accepted', 1)`,
          [site, set.rows[0].id, batch],
        );
      });
    const rows = async () =>
      (
        await pool.query(
          `SELECT to_jsonb(b) AS batch, ${proposalsFirst ? "(SELECT jsonb_agg(d) FROM import_proposal_decision d)" : "NULL"} AS decided
           FROM import_batch b ORDER BY number`,
        )
      ).rows;
    if (proposalsFirst) await propose();
    const before = await rows();
    assert.deepEqual(await migrate(pool), [...late]);
    assert.deepEqual(await rows(), before);
    if (!proposalsFirst) await propose();
    await withActor(pool, "system:test-setup", (tx) =>
      createRecord(tx, "import_batch", {
        site_id: site,
        number: 2,
        kind: "meter",
        file_name: "dials.csv",
        headers: '["Name"]',
        columns: '["name"]',
        digest: "0".repeat(64),
      }),
    );
    const shape = async (db: typeof pool) =>
      (
        await db.query(
          `SELECT conrelid::regclass::text AS place, conname AS name, pg_get_constraintdef(oid) AS made
             FROM pg_constraint WHERE connamespace = 'public'::regnamespace
           UNION ALL SELECT tgrelid::regclass::text, tgname, pg_get_triggerdef(oid) FROM pg_trigger WHERE NOT tgisinternal
           UNION ALL SELECT 'function', p.oid::regprocedure::text, md5(p.prosrc) FROM pg_proc p WHERE pronamespace = 'public'::regnamespace
           UNION ALL SELECT tablename, indexname, indexdef FROM pg_indexes WHERE schemaname = 'public'
           ORDER BY 1, 2, 3`,
        )
      ).rows;
    assert.deepEqual(await shape(pool), await shape(fresh.pool));
    assert.deepEqual(await migrate(pool), []);
  });

test("0234 keeps the decisions there are, and takes a value, a type rule and a hierarchy, each in its own shape (#1495)", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-import-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const file of fs.readdirSync(migrationsDir))
    if (file !== "0234_import_ai_values_types_parents.sql")
      fs.copyFileSync(path.join(migrationsDir, file), path.join(dir, file));
  const { pool, close } = await freshDatabase(dir);
  t.after(close);
  const { site, batch, set } = await withActor(
    pool,
    "system:test-setup",
    async (tx) => {
      const org = await createRecord(tx, "organisation", { name: "Quay" });
      const { id: site } = await createRecord(tx, "site", {
        organisation_id: org.id,
        name: "Yard",
        code: "Q1",
        time_zone: "UTC",
        currency: "EUR",
      });
      const { id: batch } = await createRecord(tx, "import_batch", {
        site_id: site,
        number: 1,
        kind: "asset",
        file_name: "dock.csv",
        headers: '["Name"]',
        columns: '["name"]',
        digest: "0".repeat(64),
      });
      const { rows } = await tx.client.query(
        `INSERT INTO import_proposal_set (id, site_id, files, request_digest, profile_id, profile_label, sent_digest)
         VALUES (gen_random_uuid(), $1, '[]', repeat('a', 64), 'plant', 'Plant', repeat('b', 64)) RETURNING id`,
        [site],
      );
      return { site, batch, set: rows[0].id };
    },
  );
  const decide = (
    target: string,
    about: string,
    heading: string | null,
    decision = "rejected",
    used: string | null = null,
  ) =>
    withActor(pool, "system:test-setup", ({ client }) =>
      client.query(
        `INSERT INTO import_proposal_decision (site_id, set_id, batch_id, target, about, heading, proposed, used, decision, row_count)
         VALUES ($1, $2, $3, $4, $5, $6, '["asset"]', $7, $8, 1)`,
        [site, set, batch, target, about, heading, used, decision],
      ),
    );
  await decide("f1s1", "kinds", null);
  await decide("f1s1c1", "field", "Name");
  await assert.rejects(decide("f1s1c1v1", "value", "Name"), /_check/);
  const all = async () =>
    (await pool.query("SELECT * FROM import_proposal_decision ORDER BY target"))
      .rows;
  const before = await all();
  await migrate(pool);
  assert.deepEqual(await all(), before);
  assert.deepEqual(
    (await pool.query("SELECT types FROM import_proposal_set")).rows,
    [{ types: [] }],
  );
  await decide("f1s1c1v2", "value", "Name");
  await decide("f1s1:heat exchanger", "type", null);
  await decide("f1s1", "parents", "Name");
  for (const [target, about, heading] of [
    ["f1s1:Pump", "type", null],
    ["f1s1:", "type", null],
    ["f1s1v1", "value", "Name"],
    ["f1s2", "rate", null],
    ["f1s2c1v1", "value", null],
    ["f1s2:pump", "type", "Name"],
    ["f1s2", "parents", null],
  ] as const)
    await assert.rejects(
      decide(target, about, heading),
      /(target|about|heading)_check/,
      `${target} ${about}`,
    );
  // What a decision used still has to match what it says was decided.
  await assert.rejects(decide("f1s3", "kinds", null, "rejected", '["part"]'));
  await assert.rejects(decide("f1s3", "kinds", null, "accepted", '["part"]'));
});
