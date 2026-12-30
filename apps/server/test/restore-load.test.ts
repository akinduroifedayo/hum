import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import { copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it, type TestContext, test } from "node:test";
import { isDeepStrictEqual } from "node:util";
import {
  createRecord,
  migrate,
  migrationFiles,
  migrationsDir,
  setAuditContext,
  withActor,
} from "@hum/db";
import type { Pool } from "pg";
import pg from "pg";
import { createAuditService } from "../src/audit.ts";
import { createAuthService } from "../src/auth.ts";
import { databaseLoginProblem } from "../src/database-login.ts";

import { hashPassword } from "../src/passwords.ts";
import {
  loadRestore,
  RestoreCommitUnknown,
  type RestoreInput,
  restoreCompleted,
} from "../src/restore-load.ts";
import { checkRestore } from "../src/restore-reader.ts";
import { documentedChanges } from "./restore-changes.ts";
import { restoreDatabase } from "./restore-db.ts";
import {
  before0181,
  before0200,
  editArchive,
  exported,
  fixture,
  limits,
  readArchive,
  replace,
  server,
  standInFirstWeek,
  standInRestoreOff,
  WEBHOOK_MIGRATIONS,
  withoutWebhooks,
} from "./restore-fixture.ts";
import { assertQuiet, seedQuiet } from "./restore-quiet.ts";
import { PASSWORD } from "./sync-harness.ts";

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

describe("owner restore", () => {
  let dir: string, source: string;
  let args: Omit<RestoreInput, "client">;
  const password = "Glintmill red pin 2026!";
  before(async () => {
    dir = await mkdtemp(join(tmpdir(), "hum-load-"));
    source = join(dir, "export.zip");
    const personId = await fixture(source, async (pool, admin, site, local) => {
      await withActor(pool, admin, async (tx) => {
        const id = randomUUID();
        await setAuditContext(tx, {
          role: { role: "Admin", company: true },
          source: {
            kind: "import",
            id,
            name: "lines.csv",
            by: { personId: admin, role: { role: "Admin", company: true } },
          },
        });
        await createRecord(tx, "import_batch", {
          id,
          site_id: site,
          number: 1,
          kind: "location",
          file_name: "lines.csv",
          headers: '["Line"]',
          columns: '["name"]',
          identify: 0,
          digest: "a".repeat(64),
        });
        await tx.client.query(
          `INSERT INTO import_batch_row(site_id,batch_id,position,rows,source_id,name,result,reason,cells)
          VALUES($1,$2,0,'[2]','000123','Line','error','{}','["000123","Line"]')`,
          [site, id],
        );
      });
      await seedQuiet(pool, admin, site, local);
    });
    const check = await checkRestore(
      source,
      { ...server, version: "1.9" },
      limits,
    );
    assert.ok(check.ok && !check.older);
    args = {
      check,
      restoreId: randomUUID(),
      admin: { personId, passwordHash: await hashPassword(password) },
    };
  });
  after(async () => {
    await rm(dir, { recursive: true, force: true });
  });
  async function attribution(db: Pick<Pool, "query">) {
    const result =
      await db.query(`SELECT created_by,actor_name,actor_role,actor_company_role,source,source_id,source_name,source_by_id,source_by_name,source_by_role,source_by_company_role,grant_actions,device_id,change_id,made_at,made_offline,sync_txid::text,record_id,restore_id
    FROM audit_entry FULL JOIN restore_completion ON record_id=restore_id WHERE action='restore' OR restore_id IS NOT NULL`);
    assert.deepEqual(result.rows, [
      {
        created_by: args.admin.personId,
        actor_name: "Ada Admin",
        actor_role: "Admin",
        actor_company_role: true,
        source: "person",
        source_id: null,
        source_name: null,
        source_by_id: null,
        source_by_name: null,
        source_by_role: null,
        source_by_company_role: null,
        grant_actions: null,
        device_id: null,
        change_id: null,
        made_at: null,
        made_offline: null,
        sync_txid: "0",
        record_id: args.restoreId,
        restore_id: args.restoreId,
      },
    ]);
  }
  for (const kind of ["import", "agent", "integration"])
    it(`isolates the restore from a session carrying ${kind}`, async (t) => {
      const { client } = await target(t);
      await client.query(
        `SELECT set_config('hum.source',$1,false),set_config('hum.source_named',$2,false),
    set_config('hum.device_id','old-phone',false),set_config('hum.change_id','change',false),
    set_config('hum.made_at','2025-01-01',false),set_config('hum.made_offline','true',false),
    set_config('hum.reason','old reason',false),set_config('hum.review_accept','true',false),
    set_config('hum.grant_actions','editSites',false)`,
        [
          kind,
          JSON.stringify({
            kind,
            id: randomUUID(),
            name: "Old",
            by_id: args.admin.personId,
            by_role: "Admin",
            by_company_role: true,
          }),
        ],
      );
      const result = await loadRestore({ ...args, client });
      assert.ok(result.ok);
      await attribution(client);
    });
  it("hands the same app connection a quiet restore, including a named statement", async (t) => {
    const h = await restoreDatabase();
    const client = await h.owner.connect(),
      app = await h.app.connect();
    t.after(async () => {
      client.release();
      app.release();
      await h.close();
    });
    const epoch = async () =>
      (await app.query({ name: "epoch", text: "SELECT id FROM sync_epoch" }))
        .rows[0].id;
    const first = await epoch();
    const result = await loadRestore({
      ...args,
      client,
      beforeCommit: async (c) => {
        assert.equal(
          (await c.query("SELECT hum_is_quiet() AS quiet")).rows[0].quiet,
          true,
        );
        assert.equal(await epoch(), first);
        assert.equal((await app.query("SELECT FROM organisation")).rowCount, 0);
      },
    });
    assert.deepEqual(result, {
      ok: true,
      records: args.check.preview.records,
      files: 4,
    });
    await attribution(app);
    const visibleSite = (await app.query("SELECT id FROM site LIMIT 1")).rows[0]
      .id;
    const page = await createAuditService({ pool: h.app }).page(
      args.admin.personId,
      visibleSite,
      { record: args.restoreId },
    );
    assert.ok("entries" in page);
    assert.deepEqual(
      page.entries.map((e) => [e.action, e.actorId]),
      [["Restored from an export", args.admin.personId]],
    );
    assert.notEqual(await epoch(), first);
    assert.ok(await restoreCompleted(app, args.restoreId));
    await assert.rejects(app.query("SELECT FROM hum_before_restore.login"), {
      code: "42501",
    });
    assert.equal(
      (await app.query("UPDATE restore_completion SET undo_cutoff=now()"))
        .rowCount,
      0,
    );
    const receipt = (
      await app.query(`SELECT restored_sync_seq,restored_audit_id,
      e.sync_seq,e.id,e.created_by,e.after_value->>'version' version FROM restore_completion r
      JOIN audit_entry e ON e.record_id=r.restore_id WHERE e.action='restore'`)
    ).rows;
    assert.deepEqual(receipt, [
      {
        restored_sync_seq: "9007199254740994",
        restored_audit_id: "9007199254740993",
        id: "9007199254740994",
        sync_seq: "9007199254740995",
        created_by: args.admin.personId,
        version: "1.9",
      },
    ]);
    assert.equal(await databaseLoginProblem(h.app), null);
    assert.deepEqual(await migrate(h.owner), []);
    const again = await exported(
      h.app,
      args.admin.personId,
      join(dir, "again.zip"),
    );
    assert.equal(again.manifest.files.length, args.check.manifest.files.length);
    const differences = args.check.manifest.files.filter(
      (f) =>
        again.manifest.files.find((x) => x.path === f.path)?.sha256 !==
        f.sha256,
    );
    assert.deepEqual(differences.map((f) => f.path).sort(), [
      ...[
        "agent",
        "agent_key",
        "agent_proposal",
        "audit_entry",
        "audit_export",
        "closeout_draft",
        "hum_event",
        "login",
        "mail_delivery",
        "report_export",
        "report_run",
        "report_schedule",
        "restore_off",
        "site_ai_setting",
        "site_mail_setting",
        "sync_conflict",
        "sync_era",
        "time_sheet_export",
      ].map((table) => `records/${table}.jsonl`),
    ]);
    const { rowCount: markers } = await h.app.query("SELECT FROM restore_off");
    assert.ok(markers);
    assert.equal(
      again.preview.records,
      args.check.preview.records + 2 + markers,
    );
    const archive = await readArchive(source);
    const linesIn = (files: Map<string, Uint8Array>, table: string) =>
      Buffer.from(files.get(`records/${table}.jsonl`) ?? [])
        .toString()
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line));
    const lines = (table: string) => linesIn(archive, table);
    const { Loaded = [], Settled = [], Added = [] } = documentedChanges();
    const after = await readArchive(join(dir, "again.zip"));
    for (const table of Object.keys(args.check.manifest.records)) {
      const { rows: key } = await h.app.query<{ name: string }>(
        `SELECT attname AS name FROM pg_index JOIN pg_attribute ON attrelid=indrelid AND attnum=ANY(indkey)
         WHERE indrelid=$1::regclass AND indisprimary`,
        [table],
      );
      const byKey = (rows: Record<string, unknown>[]) =>
        new Map(
          rows.map((row) => [
            JSON.stringify(key.map(({ name }) => row[name])),
            row,
          ]),
        );
      const had = byKey(lines(table));
      const has = byKey(linesIn(after, table));
      const undocumented = new Set<string>();
      for (const [id, row] of has)
        for (const [column, value] of Object.entries(had.get(id) ?? {}))
          if (
            !isDeepStrictEqual(row[column], value) &&
            ![...Loaded, ...Settled].includes(`${table}.${column}`)
          )
            undocumented.add(column);
      assert.deepEqual([...undocumented], [], table);
      assert.ok(
        [...had.keys()].every((id) => has.has(id)),
        table,
      );
      if (has.size > had.size) assert.ok(Added.includes(table), table);
    }
    const batch = lines("import_batch")[0];
    const audit = (files: Map<string, Uint8Array>) =>
      Buffer.from(files.get("records/audit_entry.jsonl") ?? [])
        .toString()
        .split("\n")
        .filter((line) => line.includes(batch.id));
    const history = audit(archive);
    assert.ok(history.length);
    assert.deepEqual(audit(await readArchive(join(dir, "again.zip"))), history);
    assert.deepEqual(lines("import_batch_row")[0].cells, ["000123", "Line"]);
    assert.equal(
      (
        await app.query(
          "SELECT FROM audit_entry WHERE source='import' AND source_id=$1 AND record_id=$1",
          [batch.id],
        )
      ).rowCount,
      1,
    );
    const events = async () =>
      (await app.query("SELECT id FROM hum_event ORDER BY id")).rows.map(
        (r) => r.id,
      );
    const original = lines("hum_event")
      .map((r) => r.id)
      .sort();
    assert.deepEqual(await events(), original);
    const auth = createAuthService({ pool: h.app });
    const signIn = (email: string, password: string) =>
      auth.signIn({
        email,
        password,
        client: "phone",
        device_id: randomUUID(),
      });
    assert.ok(!(await signIn("ada@example.test", PASSWORD)).ok);
    assert.ok(!(await signIn("ivo.west@example.test", PASSWORD)).ok);
    assert.ok((await signIn("ada@example.test", password)).ok);
    const site = (await app.query("SELECT id FROM site LIMIT 1")).rows[0].id;
    const created = await withActor(h.app, args.admin.personId, (tx) =>
      createRecord(tx, "location", {
        site_id: site,
        name: "Cold Room",
        code: "CR",
      }),
    );
    assert.equal(
      (
        await app.query("SELECT FROM audit_entry WHERE record_id=$1", [
          created.id,
        ])
      ).rowCount,
      1,
    );
    assert.deepEqual(
      (
        await app.query(
          "SELECT kind,record_id,actor FROM hum_event WHERE NOT(id=ANY($1))",
          [original],
        )
      ).rows,
      [
        {
          kind: "location_created",
          record_id: created.id,
          actor: args.admin.personId,
        },
      ],
    );
    await assertQuiet(h.app);
    await assert.rejects(
      withActor(h.app, args.admin.personId, (tx) =>
        createRecord(tx, "location", {
          site_id: site,
          parent_id: randomUUID(),
          name: "No parent",
          code: "NP",
        }),
      ),
    );
  });
  it("reports only the identity trigger's concurrent writer as busy", async (t) => {
    const { client, h, unchanged } = await target(t);
    const other = await h.owner.connect();
    try {
      await other.query(
        "CREATE SCHEMA jobs; CREATE TABLE jobs.work(sync_seq bigint)",
      );
      await other.query("BEGIN; INSERT INTO jobs.work VALUES(1)");
      assert.deepEqual(await loadRestore({ ...args, client }), no("busy"));
      await other.query("ROLLBACK");
      await unchanged();
      assert.deepEqual(
        await loadRestore({
          ...args,
          client,
          beforeCommit: async (c) => {
            await c.query("DO $$ BEGIN RAISE EXCEPTION 'other'; END $$");
          },
        }),
        no("invalid_data"),
      );
      await unchanged();
    } finally {
      other.release(true);
    }
  });
  it("starts forward migration writes beyond the package maxima", async (t) => {
    const path = await editArchive(
      await readArchive(source),
      dir,
      (m, files) => {
        const era = m.records.sync_era;
        assert.ok(era);
        era.count = 1;
        replace(m, files, era.path, '{"last_seq":9007199254741194}\n');
        m.hum.migrations = m.hum.migrations.filter(
          (n) => !/^0(179|200)_/.test(n),
        );
        delete m.left_out.restore_completion;
        before0200(m, files);
      },
    );
    const check = await checkRestore(path, server, limits);
    assert.ok(check.ok && check.older);
    const { client } = await target(t);
    // Simulate a later data migration without adding a loader SQL input.
    const read = fs.readFileSync;
    t.mock.method(
      fs,
      "readFileSync",
      (file: string, encoding: BufferEncoding) => {
        const sql = read(file, encoding);
        if (file !== join(migrationsDir, "0179_restore_completion.sql"))
          return sql;
        return (
          sql +
          `
        SELECT set_config('hum.actor','system:migration',true),set_config('hum.source','hum',true);
        UPDATE location SET name='Migration bay';
        INSERT INTO location(site_id,name) SELECT id,'Migration room' FROM site LIMIT 1;`
        );
      },
    );
    const result = await loadRestore({ ...args, check, client });
    assert.ok(result.ok);
    assert.deepEqual(
      (
        await client.query(
          "SELECT restored_sync_seq,restored_audit_id FROM restore_completion",
        )
      ).rows,
      [
        {
          restored_sync_seq: "9007199254741194",
          restored_audit_id: "9007199254740993",
        },
      ],
    );
    await attribution(client);
    assert.equal(
      (
        await client.query(
          "SELECT FROM audit_entry WHERE id>9007199254740993 AND source='hum'",
        )
      ).rowCount,
      2,
    );
    const writes = await client.query(
      "SELECT action,id,sync_seq FROM audit_entry WHERE id>9007199254740993 ORDER BY id",
    );
    assert.deepEqual(
      writes.rows.map((r) => r.action),
      ["update", "create", "restore"],
    );
    assert.equal(
      (
        await client.query(
          "SELECT FROM audit_entry a JOIN audit_entry b ON b.sync_txid=a.sync_txid AND b.id<>a.id AND hum_sync_era(b.sync_seq)=hum_sync_era(a.sync_seq) WHERE a.action='restore'",
        )
      ).rowCount,
      0,
    );
    for (const r of writes.rows)
      assert.ok(BigInt(r.sync_seq) > 9007199254741194n);
    assert.equal(
      (
        await client.query(
          "SELECT FROM location WHERE sync_seq<=9007199254741194",
        )
      ).rowCount,
      0,
    );
  });
  it("stages a genuine pre-change-sources schema, then applies the remaining migrations", async (t) => {
    const old = join(dir, "old");
    await mkdir(old);
    for (const name of migrationFiles().filter(
      (n) =>
        !/^0(162|179|181|191|200|214|218|225)_/.test(n) &&
        !WEBHOOK_MIGRATIONS.includes(n),
    ))
      await copyFile(join(migrationsDir, name), join(old, name));
    const earlier = await restoreDatabase(old);
    t.after(() => earlier.close());
    await standInFirstWeek(earlier.owner);
    const initial = await setup(earlier.app);
    assert.ok(initial.ok);
    const id = initial.view.person.id;
    await earlier.owner.query("DELETE FROM first_week_list");
    await standInRestoreOff(earlier.owner);
    const packed = join(dir, "old.zip");
    const putBack = withoutWebhooks();
    try {
      await exported(earlier.app, id, packed);
    } finally {
      putBack();
    }
    const check = await checkRestore(
      await editArchive(await readArchive(packed), dir, (m, files) => {
        before0200(m, files);
        before0181(m, files);
      }),
      server,
      limits,
    );
    assert.ok(check.ok && check.older);
    assert.ok(!check.manifest.hum.migrations.some((n) => n.startsWith("0162")));
    const { client } = await target(t);
    const result = await loadRestore({
      ...args,
      client,
      check,
      admin: { ...args.admin, personId: id },
    });
    assert.ok(result.ok);
    await client.query("SELECT kind FROM agent");
    assert.ok(await restoreCompleted(client, args.restoreId));
  });

  it("rechecks a stale preview for ended, deleted, invited, guest and site-only people", async (t) => {
    const { client, unchanged } = await target(t);
    const original = await readArchive(source);
    const id = args.admin.personId;
    for (const [table, patch] of [
      [
        "person",
        { access_ended_at: new Date().toISOString(), access_ended_by: id },
      ],
      ["person", { deleted_at: new Date().toISOString() }],
      ["person", { company_role: null }],
      ["login", { kind: "guest" }],
      ["login", { link_kind: "invite" }],
    ] as const) {
      const path = await editArchive(original, dir, (m, files) => {
        const file = m.records[table];
        assert.ok(file);
        const rows = new TextDecoder()
          .decode(files.get(file.path))
          .trimEnd()
          .split("\n")
          .map((line) => {
            const row = JSON.parse(line);
            return (table === "login" ? row.person_id : row.id) === id
              ? JSON.stringify({ ...row, ...patch })
              : line;
          });
        replace(m, files, file.path, `${rows.join("\n")}\n`);
      });
      const check = await checkRestore(path, server, limits);
      assert.ok(check.ok);
      assert.equal(check.preview.admins.length, 0);
      assert.deepEqual(
        await loadRestore({
          ...args,
          client,
          check: { ...check, preview: args.check.preview },
        }),
        no("admin_not_eligible"),
      );
      await unchanged();
    }
  });
  it("rejects malformed shift rotations, asset fields and mismatched report owners", async (t) => {
    const { client, unchanged } = await target(t);
    for (const sql of [
      "INSERT INTO site_shift(site_id,name,start_time,end_time,effective_on) SELECT id,'Invalid','08:00','12:00',current_date FROM site LIMIT 1",
      "INSERT INTO asset_type(organisation_id,name,fields) SELECT id,'Invalid','[{}]' FROM organisation",
      "UPDATE report_export SET person_id=(SELECT id FROM person WHERE company_role IS NULL LIMIT 1)",
      "UPDATE report_schedule SET sender_id=(SELECT id FROM person WHERE company_role IS NULL LIMIT 1)",
    ]) {
      assert.deepEqual(
        await loadRestore({
          ...args,
          client,
          onProgress: async (step) => {
            if (step === "migrate") await client.query(sql);
          },
        }),
        no("invalid_data"),
        sql,
      );
      await unchanged();
    }
  });
  it("preserves the README schema ACL", async (t) => {
    const h = await restoreDatabase(undefined, "readme");
    const client = await h.owner.connect();
    t.after(async () => {
      client.release();
      await h.close();
    });
    const acl = async () =>
      (
        await client.query(
          "SELECT nspowner,nspacl::text FROM pg_namespace WHERE nspname='public'",
        )
      ).rows;
    const before = await acl();
    const result = await loadRestore({ ...args, client });
    assert.ok(result.ok);
    assert.deepEqual(await acl(), before);
    assert.equal(await databaseLoginProblem(h.app), null);
  });
  it("keeps waiting app writers out of every holding table", async (t) => {
    const { client, h } = await target(t);
    const writers = await Promise.all([
      h.app.connect(),
      h.app.connect(),
      h.app.connect(),
    ]);
    try {
      const [plain, inside, prior] = writers;
      assert.ok(plain && inside && prior);
      await inside.query(`CREATE FUNCTION pg_temp.write_reader() RETURNS void LANGUAGE plpgsql AS $$
        BEGIN INSERT INTO public.hum_event_reader(name) VALUES('nested'); END $$`);
      await prior.query("BEGIN; SELECT FROM public.hum_event_reader");
      const ids = await Promise.all(
        writers.map(
          async (c) =>
            (await c.query("SELECT pg_backend_pid() AS id")).rows[0].id,
        ),
      );
      let outcomes: Promise<PromiseSettledResult<unknown>[]> | undefined;
      const result = await loadRestore({
        ...args,
        client,
        beforeCommit: async () => {
          outcomes = Promise.allSettled([
            plain.query(
              "INSERT INTO public.hum_event_reader(name) VALUES('plain')",
            ),
            inside.query("SELECT pg_temp.write_reader()"),
            prior.query(
              "INSERT INTO public.hum_event_reader(name) VALUES('prior')",
            ),
          ]);
          for (let i = 0; i < 300; i++) {
            const locks = await client.query(
              "SELECT DISTINCT pid FROM pg_locks WHERE NOT granted AND pid=ANY($1) AND relation='hum_before_restore.hum_event_reader'::regclass",
              [ids],
            );
            if (locks.rowCount === 3) return;
            await new Promise((r) => setTimeout(r, 10));
          }
          assert.fail("writers did not block on the original table");
        },
      });
      assert.ok(result.ok);
      const settled = await outcomes;
      assert.ok(settled);
      await prior.query("COMMIT");
      const names = ["plain", "nested", "prior"];
      const current = (
        await client.query("SELECT name FROM public.hum_event_reader")
      ).rows.map((r) => r.name);
      for (const [i, o] of settled.entries()) {
        if (o.status === "rejected") assert.equal(o.reason.code, "42501");
        assert.equal(current.includes(names[i]), o.status === "fulfilled");
      }
      const tables = await client.query(
        "SELECT tablename FROM pg_tables WHERE schemaname='hum_before_restore'",
      );
      assert.ok(tables.rows.length > 100);
      for (const { tablename } of tables.rows) {
        const expected =
          tablename === "schema_migration"
            ? migrationFiles().length
            : ["sync_epoch", "hum_event_reader"].includes(tablename)
              ? 1
              : 0;
        assert.equal(
          (
            await client.query(
              `SELECT FROM hum_before_restore.${pg.escapeIdentifier(tablename)}`,
            )
          ).rowCount,
          expected,
          tablename,
        );
      }
    } finally {
      for (const writer of writers) writer.release(true);
    }
  });
  it("refuses non-owner, invalid credentials, nested transactions, grant drift and foreign objects", async (t) => {
    const { client, h, unchanged } = await target(t);
    const app = await h.app.connect();
    try {
      assert.deepEqual(
        await loadRestore({ ...args, client: app }),
        no("wrong_owner"),
      );
    } finally {
      app.release();
    }
    const blocker = await h.app.connect();
    try {
      await blocker.query("BEGIN; LOCK TABLE login IN ROW EXCLUSIVE MODE");
      assert.deepEqual(await loadRestore({ ...args, client }), no("busy"));
    } finally {
      blocker.release(true);
    }
    await client.query("BEGIN");
    assert.deepEqual(await loadRestore({ ...args, client }), no("busy"));
    assert.equal(client.getTransactionStatus(), "T");
    await client.query("ROLLBACK");
    assert.deepEqual(
      await loadRestore({
        ...args,
        client,
        admin: { ...args.admin, passwordHash: "scrypt$bogus" },
      }),
      no("invalid_data"),
    );
    assert.deepEqual(
      await loadRestore({
        ...args,
        client,
        admin: { ...args.admin, personId: randomUUID() },
      }),
      no("admin_not_eligible"),
    );
    for (const [sql, kind] of [
      ["CREATE SCHEMA hum_before_restore", "not_clean"],
      [
        "UPDATE schema_migration SET name='missing' WHERE name=(SELECT max(name) FROM schema_migration)",
        "not_migrated",
      ],
      ["CREATE TABLE unexpected(n int)", "not_clean"],
      ["GRANT DELETE ON person TO hum_app", "wrong_grants"],
      [
        "REVOKE EXECUTE ON FUNCTION hum_record_stamp() FROM PUBLIC",
        "wrong_grants",
      ],
      [
        "ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE UPDATE ON TABLES FROM hum_app",
        "wrong_grants",
      ],
      [
        "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO hum_app",
        "wrong_grants",
      ],
      ["CREATE VIEW unexpected AS SELECT 1", "not_clean"],
      [
        "CREATE FUNCTION unexpected() RETURNS int LANGUAGE sql AS 'SELECT 1'",
        "not_clean",
      ],
      ["ALTER TABLE person DISABLE TRIGGER hum_record_stamp", "not_clean"],
      [
        "CREATE TRIGGER unexpected BEFORE INSERT ON person FOR EACH ROW EXECUTE FUNCTION hum_record_stamp()",
        "not_clean",
      ],
    ] as const) {
      assert.deepEqual(
        await loadRestore({
          ...args,
          client,
          onProgress: async (step) => {
            assert.equal(step, "stage", sql);
            await client.query(sql);
          },
        }),
        no(kind),
      );
      await unchanged();
    }
  });

  it("a row under every public table name independently prevents staging", async (t) => {
    const { client, unchanged } = await target(t);
    const tables = await client.query(
      "SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename NOT IN ('sync_epoch','schema_migration','hum_event_reader')",
    );
    assert.ok(tables.rowCount && tables.rowCount > 100);
    for (const { tablename } of tables.rows) {
      // Shadow just one table inside this rollback. No foreign key graph or disabled constraints in the original.
      const name = pg.escapeIdentifier(tablename);
      const result = await loadRestore({
        ...args,
        client,
        onProgress: async (step) => {
          if (step === "stage")
            await client.query(
              `CREATE SCHEMA fixture; ALTER TABLE public.${name} SET SCHEMA fixture; CREATE TABLE public.${name} AS SELECT 1 AS n`,
            );
          else assert.fail(tablename);
        },
      });
      assert.deepEqual(result, no("not_clean"), tablename);
    }
    await unchanged();
  });

  it("serializes setup, migration and a competing loader during handoff", async (t) => {
    const { client, h } = await target(t);
    const other = await h.owner.connect();
    try {
      let waiting: Promise<unknown[]> | undefined;
      assert.ok(
        (
          await loadRestore({
            ...args,
            client,
            beforeCommit: async () => {
              waiting = Promise.all([
                setup(h.app),
                loadRestore({ ...args, client: other }),
                migrate(h.owner),
              ]);
              for (let n = 0; n < 300; n++) {
                const locks = await client.query(
                  "SELECT FROM pg_locks WHERE locktype='advisory' AND NOT granted",
                );
                if (locks.rowCount === 3) return;
                await new Promise((resolve) => setTimeout(resolve, 10));
              }
              assert.fail("missing waiter");
            },
          })
        ).ok,
      );
      const settled = await waiting;
      assert.deepEqual(settled, [
        { ok: false, error: "already_set_up" },
        no("not_clean"),
        [],
      ]);
    } finally {
      other.release();
    }
  });
  it("setup first leaves a nonempty installation", async (t) => {
    const { client, h } = await target(t);
    assert.ok((await setup(h.app)).ok);
    assert.deepEqual(await loadRestore({ ...args, client }), no("not_clean"));
  });
  it("rolls back on a late refusal, changed source, consumer error, hook drift or abort, then retries", async (t) => {
    const { client, unchanged } = await target(t);
    const copy = join(dir, "copy.zip");
    await copyFile(source, copy);
    const check = await checkRestore(copy, server, limits);
    assert.ok(check.ok);
    await writeFile(copy, "changed");
    assert.deepEqual(
      await loadRestore({ ...args, check, client }),
      no("invalid"),
    );
    await unchanged();
    const failure = {
      kind: "damaged",
      files: [
        {
          path: args.check.manifest.files.at(-1)?.path ?? "",
          problem: "changed",
        },
      ],
    } as const;
    assert.deepEqual(
      await loadRestore({
        ...args,
        client,
        check: {
          ...args.check,
          async replay(consumer) {
            assert.ok((await args.check.replay(consumer)).ok);
            return {
              ok: false,
              failure: { kind: failure.kind, files: [...failure.files] },
            };
          },
        },
      }),
      { ok: false, failure },
    );
    await unchanged();
    assert.deepEqual(
      await loadRestore({
        ...args,
        client,
        check: {
          ...args.check,
          replay(consumer) {
            return args.check.replay({
              ...consumer,
              record: (table, line) =>
                consumer.record(
                  table,
                  table === "location"
                    ? line.replace("{", '{"code":"duplicate",')
                    : line,
                ),
            });
          },
        },
      }),
      no("invalid_data"),
    );
    await unchanged();
    const disk = new Error("ENOSPC");
    await assert.rejects(
      loadRestore({
        ...args,
        client,
        check: {
          ...args.check,
          replay(consumer) {
            return args.check.replay({
              ...consumer,
              async file(file, b) {
                await consumer.file(file, b);
                throw disk;
              },
            });
          },
        },
      }),
      (error) => error === disk,
    );
    await unchanged();
    assert.deepEqual(
      await loadRestore({
        ...args,
        client,
        beforeCommit: async (c) => {
          await c.query("ALTER TABLE person DISABLE TRIGGER USER");
        },
      }),
      no("not_clean"),
    );
    await unchanged();
    const abort = new AbortController();
    await assert.rejects(
      loadRestore({
        ...args,
        client,
        signal: abort.signal,
        beforeCommit: async () => abort.abort(),
      }),
      { name: "AbortError" },
    );
    await unchanged();
    assert.ok((await loadRestore({ ...args, client })).ok);
  });
  it("survives a killed backend and resolves a lost COMMIT response on a fresh connection", async (t) => {
    const { client, h, unchanged } = await target(t);
    const doomed = await h.owner.connect();
    doomed.on("error", () => {});
    const pid = (await doomed.query("SELECT pg_backend_pid() pid")).rows[0].pid;
    try {
      await assert.rejects(
        loadRestore({
          ...args,
          client: doomed,
          onProgress: async (step) => {
            if (step === "load")
              await h.admin.query("SELECT pg_terminate_backend($1,2000)", [
                pid,
              ]);
          },
        }),
      );
    } finally {
      doomed.release(true);
    }
    await unchanged();
    const query = client.query.bind(client);
    t.mock.method(client, "query", async (sql: string, params?: unknown[]) => {
      const result = await query(sql, params);
      if (sql === "COMMIT") throw new Error("connection lost");
      return result;
    });
    await assert.rejects(
      loadRestore({ ...args, client }),
      RestoreCommitUnknown,
    );
    const fresh = await h.owner.connect();
    try {
      assert.ok(await restoreCompleted(fresh, args.restoreId));
      assert.ok(!(await restoreCompleted(fresh, randomUUID())));
    } finally {
      fresh.release();
    }
  });
  it("rejects checksummed hostile rows without disclosing data", async (t) => {
    const { client, unchanged } = await target(t);
    const original = await readArchive(source);
    for (const [table, edit] of [
      [
        "work_order",
        (row) => {
          row.location_id = randomUUID();
        },
      ],
      [
        "location",
        (row) => {
          row.parent_id = row.id;
        },
      ],
      [
        "location",
        (row) => {
          row.sync_seq = "9223372036854775807";
        },
      ],
      [
        "location",
        (row) => {
          delete row.code;
        },
      ],
      [
        "location",
        (row) => {
          row['"; SELECT 1; --'] = 42;
        },
      ],
      [
        "location",
        (row) => {
          row.parent_id = "private invented text";
        },
      ],
      ["organisation", () => {}],
    ] as const satisfies ReadonlyArray<
      readonly [string, (row: Record<string, unknown>) => void]
    >) {
      const path = await editArchive(original, dir, (m, files) => {
        const file = m.records[table];
        assert.ok(file);
        const row = JSON.parse(new TextDecoder().decode(files.get(file.path)));
        edit(row);
        let text = `${JSON.stringify(row)}\n`;
        if (table === "organisation") {
          text += `${JSON.stringify({ ...row, id: randomUUID() })}\n`;
          file.count++;
        }
        replace(m, files, file.path, text);
      });
      const check = await checkRestore(path, server, limits);
      assert.ok(check.ok);
      assert.deepEqual(
        await loadRestore({ ...args, client, check }),
        no("invalid_data"),
        table,
      );
      await unchanged();
    }
  });
});
function no(kind: string) {
  return { ok: false, failure: { kind } };
}
function setup(pool: Pool) {
  return createAuthService({ pool }).setup({
    organisation: { name: "Mill", units: "metric" },
    admin: {
      name: "Ember West",
      email: "ember@example.test",
      password: PASSWORD,
    },
    site: {
      name: "Mill",
      code: "MILL",
      time_zone: "Europe/Berlin",
      currency: "EUR",
    },
    client: "phone",
    device_id: randomUUID(),
  });
}
async function target(t: TestContext) {
  const h = await restoreDatabase();
  const client = await h.owner.connect();
  t.after(async () => {
    client.release();
    await h.close();
  });
  const state = async () =>
    (
      await h.app.query(`SELECT 'public'::regnamespace::oid AS schema, id,base_seq,
 to_regnamespace('hum_before_restore') AS holding,
 (SELECT count(*) FROM organisation) AS organisations,
 (SELECT count(*) FROM restore_completion) AS markers,
 (SELECT jsonb_agg(to_jsonb(s) ORDER BY sequencename) FROM pg_sequences s WHERE schemaname='public') AS sequences
 FROM sync_epoch`)
    ).rows;
  const before = await state();
  return {
    client,
    h,
    async unchanged() {
      assert.equal(client.getTransactionStatus(), "I");
      assert.deepEqual(await state(), before);
    },
  };
}
