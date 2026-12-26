import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { migrationFiles, updateRecord, withActor } from "@hum/db";
import pg from "pg";
import { EXPORT_RECORDS } from "../src/full-export-records.ts";
import { createFullExports } from "../src/full-exports.ts";
import { hashPassword } from "../src/passwords.ts";
import { loadRestore } from "../src/restore-load.ts";
import { checkRestore } from "../src/restore-reader.ts";
import { restoreDatabase } from "./restore-db.ts";
import { fixture, limits } from "./restore-fixture.ts";
import { assertPlantCoverage, comparePlant } from "./restore-proof/compare.ts";
import { seedQuiet } from "./restore-quiet.ts";

// The comparison behind the self-host proof (#1507), on a real export and
// restore of a small invented plant. The plant here is partial on purpose.

const PUMP = randomUUID();
const FAN = randomUUID();
const PRIVATE = "invented private words";

/** Values a careless copy would round, and the states `seedQuiet` leaves out. */
async function seedExact(pool: pg.Pool, admin: string, site: string) {
  const db = await pool.connect();
  try {
    await db.query(
      "BEGIN; SET LOCAL session_replication_role = replica; SET LOCAL hum.actor = 'system:test'",
    );
    await db.query(
      `INSERT INTO asset (id, site_id, location_id, name, code)
       SELECT a.id, l.site_id, l.id, a.name, a.name FROM location l,
         unnest($1::uuid[], $2::text[]) a (id, name)`,
      [
        [PUMP, FAN],
        ["Pump", "Fan"],
      ],
    );
    await db.query(
      `UPDATE work_order SET asset_id = $1, estimated_cost = 9007199254.10,
         created_at = '2026-01-02 03:04:05.123456+00'`,
      [PUMP],
    );
    await db.query(
      `WITH seal AS (INSERT INTO part (organisation_id, code, name, stock_unit)
         SELECT organisation_id, 'SEAL', 'Seal', 'each' FROM site WHERE id = $1 RETURNING id)
       INSERT INTO part_site_cost (site_id, part_id, currency, on_hand, stock_value)
       SELECT $1, id, 'EUR', 3.1400, 900719925474.0990 FROM seal`,
      [site],
    );
    await db.query("UPDATE site SET pm_tolerance_share = 0.1::float8 + 0.2");
    await db.query(
      `UPDATE hum_event SET payload = $1 WHERE id = (SELECT min(id::text)::uuid FROM hum_event)`,
      [
        `{"total": 12345678901234567890.120, "token": "${PRIVATE}", "2": [], "1": {},
          "steps": [{"secret": 7, "link_hash": null}, {"secret": {"a": 1}, "note": "a \\"token\\": {b}"}]}`,
      ],
    );
    // Ten wrong tries lock the Admin who restores; the last is nobody's email.
    await db.query(
      `INSERT INTO sign_in_failure (organisation_id, email, person_id, reason, starts_lock, created_at)
       SELECT organisation_id, CASE WHEN n > 0 THEN email ELSE $2 END,
         CASE WHEN n > 0 THEN person_id END, 'wrong_details', false, now() - n * interval '1 second'
       FROM login, generate_series(0, 10) n WHERE person_id = $1`,
      [admin, PRIVATE],
    );
    await db.query(
      `INSERT INTO audit_entry (organisation_id, table_name, record_id, action, after_value, sync_seq, created_at, created_by)
       SELECT id, v.name, gen_random_uuid(), 'create', v.after::jsonb, 1, now(), 'system:test'
       FROM organisation, (VALUES
         ('sign_in_failure', '{"email": "${PRIVATE}", "person_id": null}'),
         ('auth_session', '{"device_id": "${PRIVATE}"}'),
         ('audit_export', '{"content": "${PRIVATE}", "entry_count": 1}')) v (name, after)`,
    );
    await db.query(
      `WITH batch AS (
         INSERT INTO import_batch (site_id, number, kind, file_name, headers, columns, identify, digest, created_at)
         VALUES ($1, 1, 'location', 'lines.csv', '["Line"]', '["name"]', 0, repeat('a', 64), now())
         RETURNING id, site_id)
       INSERT INTO import_batch_row (site_id, batch_id, position, rows, name, result, reason, cells, created_at)
       SELECT site_id, id, 0, '[2]', 'Line', 'error', '{}', '["000123", "Line"]', now() FROM batch`,
      [site],
    );
    // PMs whose AI look is due: a first one, a stale one and a retry.
    await db.query(
      `WITH plans AS (
         INSERT INTO pm (site_id, asset_id, code, title, interval_days, start_on, lead_days)
         SELECT $1, $2, 'PM-' || n, 'Check ' || n, 7, '2026-01-01', 1 FROM generate_series(1, 4) n
         RETURNING id, site_id, right(title, 1)::int AS n),
       ended AS (
         INSERT INTO pm_cycle_outcome (site_id, pm_id, cycle_index, due_on, ended_on, outcome)
         SELECT site_id, id, 2, '2026-01-08', '2026-01-08', 'on_time' FROM plans)
       INSERT INTO pm_interval_look (pm_id, site_id, cycle_index, tries, retry_at, looked_at)
       SELECT id, site_id, CASE n WHEN 2 THEN 1 ELSE 2 END, 3,
         CASE n WHEN 4 THEN '2100-01-01'::timestamptz ELSE '2026-01-09' END, '2026-01-09'
       FROM plans WHERE n > 1`,
      [site, PUMP],
    );
    await db.query("COMMIT");
  } finally {
    db.release(true);
  }
}

/** Drops a pool's idle connection: PostgreSQL copies only a database nobody is in. */
async function disconnect(pool: pg.Pool) {
  (await pool.connect()).release(true);
}

describe("comparing a restored plant", () => {
  let dir = "";
  let source: pg.Pool;
  let target: Awaited<ReturnType<typeof restoreDatabase>>;
  let admin = "";
  let release = () => {};
  let held: Promise<unknown> = Promise.resolve();
  let copies = 0;

  /** Makes, checks and restores a package the way the app does. */
  async function roundTrip(pool: pg.Pool) {
    const exports = createFullExports({ pool, humVersion: "1.9.0" });
    const role = { company: "Admin", site: [] } as const;
    await exports.start(admin, role, { siteId: null, after: null });
    await exports.idle();
    const made = (await exports.page(admin)).latest;
    assert.equal(made?.state, "ready");
    const file = await exports.download(admin, made.id);
    assert.ok(file);
    const zip = join(dir, "plant.zip");
    await writeFile(
      zip,
      Buffer.from(await new Response(file.body).arrayBuffer()),
    );
    const check = await checkRestore(
      zip,
      { version: "1.9.0", migrations: migrationFiles() },
      limits,
    );
    assert.ok(check.ok);
    const client = await target.owner.connect();
    const result = await loadRestore({
      client,
      check,
      restoreId: randomUUID(),
      admin: {
        personId: admin,
        passwordHash: await hashPassword("Glintmill red pin 2026!"),
      },
    });
    client.release(true);
    await disconnect(target.admin);
    assert.ok(result.ok, JSON.stringify(result));
  }

  before(async () => {
    dir = await mkdtemp(join(tmpdir(), "hum-compare-"));
    target = await restoreDatabase();
    // The fixture closes its plant when the seed returns, so the seed waits.
    await new Promise<void>((ready, failed) => {
      const done = new Promise<void>((resolve) => {
        release = resolve;
      });
      held = fixture(
        join(dir, "fixture.zip"),
        async (pool, person, site, local) => {
          source = pool;
          admin = person;
          await seedQuiet(pool, admin, site, local);
          await seedExact(pool, admin, site);
          await roundTrip(pool);
          ready();
          await done;
        },
      );
      held.catch(failed);
    });
  });
  after(async () => {
    release();
    await held.catch(() => {});
    await target.close();
    await rm(dir, { recursive: true, force: true });
  });

  /** What the comparison says of a copy of the restored install after `sql`. */
  async function problemsAfter(sql: string) {
    const url = new URL(target.admin.options.connectionString ?? "");
    const name = `copy_${++copies}`;
    url.pathname = "/postgres";
    const maker = new pg.Client({ connectionString: url.href });
    await maker.connect();
    await maker.query(`CREATE DATABASE ${name} TEMPLATE target`);
    await maker.end();
    url.pathname = `/${name}`;
    const editor = new pg.Client({ connectionString: url.href });
    await editor.connect();
    let named: Record<string, string> = {};
    try {
      await editor.query("SET session_replication_role = replica");
      const { rows = [] } = [await editor.query(sql)].flat().at(-1) ?? {};
      assert.equal(rows.length, 1, "the fault changes one record");
      named = rows[0] ?? {};
    } finally {
      await editor.end();
    }
    const copy = new pg.Pool({ connectionString: url.href });
    try {
      return { ...named, problems: await problemsOf(source, copy) };
    } finally {
      await copy.end();
    }
  }
  async function problemsOf(from: pg.Pool, to: pg.Pool) {
    try {
      await comparePlant(from, to);
    } catch (error) {
      assert.ok(error instanceof assert.AssertionError);
      assert.ok(!error.message.includes(PRIVATE));
      return error.message.split("\n").slice(1);
    }
    return [];
  }

  it("matches a real restore", async () => {
    await comparePlant(source, target.app);
    await disconnect(target.app);
  });

  it("names each kind of record the plant lacks, and nothing else", async () => {
    await assert.rejects(assertPlantCoverage(source), (error: Error) => {
      const lacking = error.message.split("\n").slice(1);
      assert.ok(lacking.includes("purchase_order"));
      assert.ok(lacking.includes("meter_reading"));
      for (const seeded of ["asset", "media_part", "agent_key", "audit_entry"])
        assert.ok(!lacking.includes(seeded));
      assert.ok(lacking.every((name) => name in EXPORT_RECORDS));
      assert.match(
        error.message,
        new RegExp(`no record of ${lacking.length} of `),
      );
      return true;
    });
  });

  // Each fault changes one record in its own copy of the restored install.
  // `$id` is that record's; every line the comparison may say is listed.
  const faults: [name: string, sql: string, problems: string[]][] = [
    [
      "a changed value",
      "UPDATE location SET name = 'Room C' RETURNING id",
      ["location id=$id: name"],
    ],
    [
      "a work order on another asset",
      `UPDATE work_order SET asset_id = '${FAN}' RETURNING id`,
      ["work_order id=$id: asset_id"],
    ],
    [
      "a missing record",
      `DELETE FROM asset WHERE id = '${FAN}' RETURNING id`,
      ["asset id=$id: missing after the restore"],
    ],
    [
      "a record under another id",
      `UPDATE asset SET id = 'aaaaaaaa-0000-4000-8000-000000000001' WHERE id = '${FAN}' RETURNING id`,
      [
        `asset id=${FAN}: missing after the restore`,
        "asset id=$id: not in the original",
      ],
    ],
    [
      "an extra record",
      "INSERT INTO person (organisation_id, name) SELECT id, 'Extra' FROM organisation RETURNING id",
      ["person id=$id: not in the original"],
    ],
    [
      "a time one microsecond off",
      "UPDATE work_order SET created_at = created_at + interval '1 microsecond' RETURNING id",
      ["work_order id=$id: created_at"],
    ],
    [
      "a 64-bit number one off",
      "UPDATE location SET sync_seq = sync_seq - 1 RETURNING id",
      ["location id=$id: sync_seq"],
    ],
    [
      "a decimal's last digit",
      "UPDATE part_site_cost SET stock_value = stock_value + 0.0001 RETURNING id",
      ["part_site_cost id=$id: stock_value"],
    ],
    [
      "a rounded fraction",
      "UPDATE site SET pm_tolerance_share = 0.3 WHERE pm_tolerance_share IS NOT NULL AND id = (SELECT site_id FROM work_order) RETURNING id",
      ["site id=$id: pm_tolerance_share"],
    ],
    [
      "a number inside JSON",
      `UPDATE hum_event SET payload = jsonb_set(payload, '{total}', '12345678901234567890.12')
       WHERE payload ? 'total' RETURNING id`,
      ["hum_event id=$id: payload"],
    ],
    [
      "a secret kept inside JSON",
      `UPDATE hum_event SET payload = jsonb_set(payload, '{token}', '"${PRIVATE}"')
       WHERE payload ? 'total' RETURNING id`,
      ["hum_event id=$id: payload"],
    ],
    [
      "a list in another order",
      `UPDATE import_batch_row SET cells = '["Line", "000123"]' RETURNING id`,
      ["import_batch_row id=$id: cells"],
    ],
    [
      "an array's members",
      "UPDATE report_schedule SET recipient_ids = recipient_ids || recipient_ids RETURNING id",
      ["report_schedule id=$id: recipient_ids"],
    ],
    [
      "a photo's bytes",
      `UPDATE media_part SET data = set_byte(data, 5, get_byte(data, 5) # 1),
         sha256 = encode(sha256(set_byte(data, 5, get_byte(data, 5) # 1)), 'hex')
       WHERE part_index = 10 RETURNING id, media_id AS owner`,
      [
        "media id=$owner: its file does not match its checksum",
        "media_part id=$id: data, sha256",
      ],
    ],
    [
      "a flag photo's bytes",
      "UPDATE equipment_flag_photo SET data = overlay(data PLACING 'AAAA' FROM 9) RETURNING id",
      ["equipment_flag_photo id=$id: data"],
    ],
    [
      "a document part that didn't arrive",
      "DELETE FROM document_part WHERE part_index = 1 RETURNING id, version_id AS owner",
      [
        "document_version id=$owner: its file does not match its checksum",
        "document_part id=$id: missing after the restore",
      ],
    ],
    [
      "a deleted recording that came back",
      `UPDATE media_part p SET data = decode(repeat('00', 700), 'hex'),
         sha256 = encode(sha256(decode(repeat('00', 700), 'hex')), 'hex')
       FROM media m WHERE m.id = p.media_id AND m.kind = 'recording' RETURNING p.id, m.id AS owner`,
      [
        "media id=$owner: its file does not match its checksum",
        "media_part id=$id: data, sha256",
      ],
    ],
    [
      "a changed audit entry",
      `UPDATE audit_entry SET after_value = after_value || '{"name": "Other"}'
       WHERE id = (SELECT min(id) FROM audit_entry WHERE table_name = 'location') RETURNING id`,
      ["audit_entry id=$id: after_value"],
    ],
    [
      "a missing audit entry",
      "DELETE FROM audit_entry WHERE id = (SELECT min(id) FROM audit_entry) RETURNING id",
      ["audit_entry id=$id: missing after the restore"],
    ],
    [
      "an audit entry for the wrong person",
      `UPDATE audit_entry SET actor_name = 'Other' WHERE action = 'restore' RETURNING id`,
      ["audit_entry id=$id: actor_name"],
    ],
    [
      "a left-out session's words in the audit trail",
      `UPDATE audit_entry SET after_value = '{"device_id": "${PRIVATE}"}'
       WHERE table_name = 'auth_session' AND created_by = 'system:test' RETURNING id`,
      ["audit_entry id=$id: after_value"],
    ],
    [
      "an agent key left on",
      "UPDATE agent_key SET revoked_at = NULL, revoked_by = NULL RETURNING id",
      ["agent_key id=$id: revoked_at, revoked_by"],
    ],
    [
      "an invitation left open",
      `UPDATE login SET link_kind = 'invite', link_hash = repeat('f', 64), link_expires_at = '2100-01-01'
       WHERE email = 'ivo.west@example.test' RETURNING id`,
      ["login id=$id: link_expires_at, link_hash, link_kind"],
    ],
    [
      "a password for someone else",
      `UPDATE login SET password_hash = 'scrypt$1$1$1$AA==$AA=='
       WHERE email = 'ivo.west@example.test' RETURNING id`,
      ["login id=$id: password_hash"],
    ],
    [
      "a request link under another identity",
      "UPDATE request SET token_hash = repeat('a', 64) RETURNING id",
      ["request id=$id: token_hash"],
    ],
    [
      "an event waiting to be sent",
      `UPDATE hum_event SET dispatched_at = NULL
       WHERE kind = 'agent_key_changed' RETURNING id`,
      ["hum_event id=$id: dispatched_at"],
    ],
    [
      "an AI look that would run",
      "UPDATE pm_interval_look SET retry_at = now() WHERE cycle_index = 2 AND tries = 3 AND retry_at IS NULL RETURNING pm_id AS id",
      ["pm_interval_look pm_id=$id: retry_at"],
    ],
    [
      "a session that came along",
      `INSERT INTO auth_session (organisation_id, person_id, device_id, client, token_hash)
       SELECT organisation_id, person_id, 'tablet', 'phone', repeat('1', 64) FROM login LIMIT 1 RETURNING id`,
      ["auth_session: a restored install starts with none"],
    ],
    [
      "a locked-out Admin",
      `UPDATE login SET failures_cleared_at = NULL, failures_cleared_reason = NULL
       WHERE failures_cleared_reason = 'new_password' RETURNING id`,
      ["login id=$id: failures_cleared_at, failures_cleared_reason"],
    ],
    [
      "import Undo still offered",
      `UPDATE restore_completion SET undo_cutoff = (SELECT created_at FROM import_batch)
       RETURNING (SELECT id FROM import_batch)`,
      [
        "restore_completion: its times are out of order",
        "import_batch id=$id: Undo is still offered",
      ],
    ],
    [
      "a sequence behind its records",
      "SELECT setval('hum_sync_seq', 5)",
      ["hum_sync_seq: does not go on after the last sync_era.last_seq"],
    ],
    [
      "a lost sync boundary",
      "DELETE FROM sync_era RETURNING last_seq AS id",
      [
        "hum_sync_seq: does not go on after the last sync_era.last_seq",
        "sync_era last_seq=$id: missing after the restore",
      ],
    ],
    [
      "a column one install lacks",
      "ALTER TABLE part DROP COLUMN description CASCADE; SELECT 1",
      [
        "part: not one table, exported or left out, with the same columns in both",
      ],
    ],
  ];
  for (const [name, sql, expected] of faults)
    it(`finds ${name}`, async () => {
      const { problems, ...named } = await problemsAfter(sql);
      const ids: Record<string, string> = named;
      assert.deepEqual(
        problems,
        expected.map((line) =>
          line.replace(/\$(\w+)/g, (_, key) => String(ids[key])),
        ),
      );
    });

  // Last, since it changes the plant the others compare with.
  it("names a record changed after the export", async () => {
    const { rows } = await source.query(
      "SELECT max(id)::text AS id FROM audit_entry",
    );
    await withActor(source, admin, (tx) =>
      updateRecord(tx, "asset", PUMP, { name: "Pump 2" }),
    );
    const { rows: added } = await source.query(
      "SELECT id FROM audit_entry WHERE id > $1",
      [rows[0].id],
    );
    const problems = await problemsOf(source, target.app);
    const fields = problems.find((p) => p.startsWith(`asset id=${PUMP}: `));
    assert.match(fields ?? "", /\bname\b/);
    for (const { id } of added)
      assert.ok(
        problems.includes(`audit_entry id=${id}: missing after the restore`),
      );
  });
});
