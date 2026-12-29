import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { before, describe, it, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import {
  createRecord,
  migrate,
  migrationFiles,
  migrationsDir,
  withActor,
} from "@hum/db";
import pg from "pg";
import { createAuthService } from "../src/auth.ts";
import { createFirstWeekService } from "../src/first-week.ts";
import { hashPassword } from "../src/passwords.ts";
import { loadRestore } from "../src/restore-load.ts";
import { checkRestore } from "../src/restore-reader.ts";
import {
  copyDatabase,
  grantAccess,
  restoreDatabase,
  restoreUtility,
} from "./restore-db.ts";
import { exported, limits, server } from "./restore-fixture.ts";
import { PASSWORD } from "./sync-harness.ts";

// 0181 was published with four texts before it reached main, and migrate()
// never runs a file it has already run. 0218 brings each to the same end.
// Invented data only.
const FIRST_WEEK = "0181_first_week.sql";
const CHECKS = "0218_first_week_own_reports.sql";
const later = (name: string) =>
  fileURLToPath(
    new URL(`./fixtures/first-week-0181/${name}.sql`, import.meta.url),
  );
const TEXTS = [
  {
    name: "the first text",
    file: join(migrationsDir, FIRST_WEEK),
    blob: "5a3aa24d2282b392d821f43f86e30a75d79cc5d0",
  },
  {
    name: "a search path on two functions",
    file: later("690b45c9"),
    blob: "690b45c9ee23fe485e2fbf11b777546ec1128bd8",
  },
  {
    name: "a search path on all three",
    file: later("7497387d"),
    blob: "7497387d10503a64f51d667812ec09e977c1f9de",
  },
  {
    name: "own_report allowed",
    file: later("aff16fdc"),
    blob: "aff16fdca0bd5aea948029a649657fbe4db93f13",
    namesReport: true,
  },
];
const [ORIGINAL] = TEXTS;
assert.ok(ORIGINAL);

const passwordHash = await hashPassword("New test phrase 987!");
const root = mkdtempSync(join(tmpdir(), "hum-first-week-upgrade-"));

/** Today's migrations with this text of 0181, before 0218. */
function migrationsWith(text: string): string {
  const dir = join(root, randomUUID());
  mkdirSync(dir);
  for (const file of migrationFiles())
    if (file !== CHECKS)
      copyFileSync(join(migrationsDir, file), join(dir, file));
  copyFileSync(text, join(dir, FIRST_WEEK));
  return dir;
}

/** A Hum set up on those migrations, with a step done, one skipped and the list hidden. */
async function humWith(t: TestContext, text: string, namesReport = false) {
  const h = await restoreDatabase(migrationsWith(text));
  t.after(() => h.close());
  const initial = await createAuthService({ pool: h.app }).setup({
    organisation: { name: "Sample Works", units: "metric" },
    admin: { name: "Ada Admin", email: "ada@example.test", password: PASSWORD },
    site: {
      name: "Tinmill",
      code: "TIN",
      time_zone: "Etc/UTC",
      currency: "EUR",
    },
    client: "web",
    device_id: randomUUID(),
  });
  assert.ok(initial.ok, JSON.stringify(initial));
  const admin = initial.view.person.id;
  const { rows } = await h.app.query("SELECT site_id FROM first_week_list");
  const site_id = rows[0].site_id;
  await withActor(h.app, admin, async (tx) => {
    const place = await createRecord(tx, "location", {
      site_id,
      name: "Pump room",
    });
    await createRecord(tx, "asset", {
      site_id,
      location_id: place.id,
      name: "Feed pump",
    });
  });
  const service = createFirstWeekService({ pool: h.app });
  const install = (await service.read(admin))?.install ?? "";
  assert.deepEqual(await service.skip(admin, install, "labels"), SAVED);
  assert.deepEqual(await service.hide(admin, install), SAVED);
  if (namesReport)
    await withActor(h.app, "system:first-week", (tx) =>
      tx.client.query("UPDATE first_week_list SET done = done || $1", [
        JSON.stringify({ report: entry({ own_report: "backlog" }) }),
      ]),
    );
  assert.ok((await stored(h.app))[0].list.done.data);
  return { h, admin };
}
const SAVED = { saved: true };
const entry = (more: object) => ({
  at: "2026-12-21T09:30:00.000Z",
  by_name: "Ada Admin",
  record_id: null,
  ...more,
});

const stored = async (pool: pg.Pool) =>
  (await pool.query("SELECT to_jsonb(l) AS list FROM first_week_list l")).rows;
/** The rows and where they are: one that was only rewritten moves. */
const placed = async (pool: pg.Pool) =>
  (
    await pool.query(
      `SELECT to_jsonb(l) AS list, l.xmin::text, l.ctid::text,
         (SELECT count(*)::int FROM audit_entry) AS audited,
         (SELECT count(*)::int FROM hum_event) AS events,
         (SELECT count(*)::int FROM notification) AS notifications,
         (SELECT count(*)::int FROM mail_queue) AS mail
       FROM first_week_list l`,
    )
  ).rows;
const functions = async (pool: pg.Pool) =>
  (
    await pool.query(
      `SELECT pg_get_functiondef(oid) AS text FROM pg_proc
       WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'hum_first_week%'
       ORDER BY proname`,
    )
  ).rows;

async function reading(pool: pg.Pool, person: string) {
  const list = await createFirstWeekService({ pool }).read(person);
  assert.ok(list);
  const { install: _, ...rest } = list;
  return rest;
}

/** Restores a full export into a new Hum. */
async function restored(t: TestContext, zip: string, personId: string) {
  const check = await checkRestore(zip, server, limits);
  assert.ok(check.ok, JSON.stringify(check));
  const h = await restoreDatabase();
  t.after(() => h.close());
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
  assert.deepEqual(await migrate(h.owner), []);
  return h;
}

describe("a Hum that ran any published 0181 (#1493)", () => {
  let fresh: { text: string }[];
  before(async () => {
    server.version = "1.9";
    server.migrations = migrationFiles();
    const h = await restoreDatabase();
    fresh = await functions(h.owner);
    await h.close();
    assert.equal(fresh.length, 4);
  });

  it("keeps every published text as it was", () => {
    for (const { file, blob } of TEXTS) {
      const text = readFileSync(file);
      assert.equal(
        createHash("sha1")
          .update(`blob ${text.length}\0`)
          .update(text)
          .digest("hex"),
        blob,
        `${basename(file)} is published: put it back, and add a new migration.`,
      );
    }
  });

  for (const { name, file, namesReport } of TEXTS)
    it(`upgrades ${name}, touches no row, and survives a backup and a full export`, async (t) => {
      const { h, admin } = await humWith(t, file, namesReport);
      const was = await placed(h.owner);
      const list = await reading(h.app, admin);
      assert.deepEqual(await migrate(h.owner), [CHECKS]);
      assert.deepEqual(await placed(h.owner), was);
      assert.deepEqual(await functions(h.owner), fresh);
      assert.deepEqual(await reading(h.app, admin), list);

      const copy = await copyDatabase(t, h, join(root, `${randomUUID()}.dump`));
      assert.deepEqual(await stored(copy), await stored(h.owner));
      assert.deepEqual(await reading(copy, admin), list);

      const zip = join(root, `${randomUUID()}.zip`);
      await exported(h.app, admin, zip);
      const back = await restored(t, zip, admin);
      assert.deepEqual(await stored(back.owner), await stored(h.owner));
      assert.deepEqual(await reading(back.app, admin), list);
    });

  it("restores a full export made on the first text, before 0218", async (t) => {
    const { h, admin } = await humWith(t, ORIGINAL.file);
    const zip = join(root, `${randomUUID()}.zip`);
    const check = await exported(h.app, admin, zip);
    assert.ok(check.older);
    assert.ok(!check.manifest.hum.migrations.includes(CHECKS));
    const back = await restored(t, zip, admin);
    assert.deepEqual(await functions(back.owner), fresh);
    assert.deepEqual(await stored(back.owner), await stored(h.owner));
    // The restored Hum's own backup restores too.
    await copyDatabase(t, back, join(root, `${randomUUID()}.dump`));
  });

  it("restores a backup made before 0218 the way the README says", async (t) => {
    const { h, admin } = await humWith(t, ORIGINAL.file);
    const url = new URL(h.url);
    url.username = "postgres";
    const file = join(root, `${randomUUID()}.dump`);
    restoreUtility("pg_dump", "-Fc", "-f", file, "-d", url.href);
    await h.admin.query("CREATE DATABASE repaired OWNER hum_owner");
    url.pathname = "/repaired";
    const pool = (username: string) => {
      url.username = username;
      const p = new pg.Pool({ connectionString: url.href });
      t.after(() => p.end());
      return p;
    };
    const copy = pool("postgres");
    const at = url.href;
    await grantAccess(copy, "compose");
    const restore = (...how: string[]) =>
      restoreUtility("pg_restore", "--exit-on-error", ...how, "-d", at, file);
    restore("--section=pre-data");
    // In one transaction, so the refused rows leave nothing behind.
    assert.throws(
      () => restore("--single-transaction", "--section=data"),
      /hum_first_week_steps\(\) does not exist/,
    );
    const readme = readFileSync(
      new URL("../../../README.md", import.meta.url),
      "utf8",
    );
    const [, repair] =
      /(SELECT format\('ALTER FUNCTION[\s\S]*?)\\gexec/.exec(readme) ?? [];
    assert.ok(repair);
    for (const { format } of (await copy.query<{ format: string }>(repair))
      .rows)
      await copy.query(format);
    restore("--section=data", "--section=post-data");
    assert.deepEqual(await migrate(pool("hum_owner")), [CHECKS]);
    assert.deepEqual(await functions(copy), fresh);
    assert.deepEqual(await stored(copy), await stored(h.owner));
    assert.deepEqual(
      await reading(pool("hum_app"), admin),
      await reading(h.app, admin),
    );
  });
});
