import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, type TestContext, test } from "node:test";
import {
  createRecord,
  migrate,
  migrationFiles,
  migrationsDir,
  updateRecord,
  withActor,
} from "@hum/db";
import type { PullPage, PullResponse, PushResponse } from "@hum/sync";
import pg from "pg";
import { createApp } from "../src/app.ts";
import { databaseLoginProblem } from "../src/database-login.ts";
import {
  CSV_COPIES,
  EXPORT_RECORDS,
  LEFT_OUT,
} from "../src/full-export-records.ts";
import { hashPassword } from "../src/passwords.ts";
import { loadRestore } from "../src/restore-load.ts";
import { checkRestore } from "../src/restore-reader.ts";
import {
  claimedUploadSource,
  finishClaimedUpload,
} from "../src/restore-upload.ts";
import { PHOTO_PAGE_LIMIT } from "../src/sync.ts";
import {
  dropStopPermission,
  standInStopPermission,
} from "./before-stop-permission.ts";
import { sendExport } from "./restore-claimed.ts";
import { grantAccess, restoreDatabase, restoreUtility } from "./restore-db.ts";
import {
  before0181,
  before0182,
  before0189,
  before0200,
  before0217,
  before0221,
  before0226,
  before0258,
  beforeWebhooks,
  editArchive,
  exported,
  exportsBefore0226,
  FIXED_READING_TABLES,
  limits,
  MACHINE_TABLES,
  omitEmpty,
  readArchive,
  replace,
  server,
  standInFirstWeek,
  standInImportPerson,
  standInRestoreOff,
  WEBHOOK_MIGRATIONS,
  WEBHOOK_TABLES,
  withoutWebhooks,
} from "./restore-fixture.ts";
import { PASSWORD, services } from "./sync-harness.ts";

const dir = await mkdtemp(join(tmpdir(), "restore-pulls-"));
const roles = ["Planner", "Technician", "Requester", "Guest"] as const;
type Role = (typeof roles)[number];
type Db = Awaited<ReturnType<typeof restoreDatabase>>;
const pageSize = PHOTO_PAGE_LIMIT + 4;
const main = join(dir, "main");
/** No release has these yet, and each needs the ones before it. */
const RESTORES = [
  "0179_restore_completion.sql",
  "0180_restore_upload.sql",
  "0199_restore_jobs.sql",
  "0200_after_restore.sql",
  "0211_restore_job_runner.sql",
];
const ORDER_TABLES = ["work_order_import", "work_order_import_undo"];
const LATER_TABLES = [
  "import_batch_missing",
  "import_batch_refresh",
  "import_proposal_decision",
  "import_proposal_set",
];
const LATER_IMPORTS = [
  "0191_imported_pm_procedures.sql",
  "0212_import_parts.sql",
  "0213_import_people.sql",
  "0214_import_meters_and_pms.sql",
  "0217_import_refresh.sql",
  "0224_import_refresh_undo.sql",
  "0225_imported_pm_replacements.sql",
  "0226_work_order_import.sql",
  "0227_work_order_import_undo.sql",
  "0228_import_work_orders.sql",
  "0230_import_proposals.sql",
  "0231_reimport_cancelled_work_orders.sql",
  "0234_import_ai_values_types_parents.sql",
  "0236_import_part_refresh.sql",
  "0238_import_equipment_refresh.sql",
  "0239_import_work_order_refresh.sql",
  // Guards its table with a function 0227 makes.
  "0256_part_shortage_fill.sql",
  // Reads what 0227 adds to a work order.
  "0257_checklist_findings.sql",
  "0260_checklist_first_answer.sql",
];
/** It guards a link with a function 0169 makes, and landed after every import. */
const FAILED_COMPONENT = "0245_failed_component.sql";
const STOPS = "0258_stop_without_work_order.sql";
/** It adds to what both make (#1736). */
const STOP_ANSWERS = [
  "0262_stop_classification.sql",
  "0277_stop_answer_reports.sql",
  "0278_stop_rulings.sql",
  "0279_stop_correction_version.sql",
];
/** It changes a function 0169 makes, so no release has it without that one. */
const SOURCES = "0171_import_sources.sql";
const undoZip = join(dir, "undo.zip");
const mainZip = join(dir, "main.zip");
const old = join(dir, "old");
const current = join(dir, "current.zip");
const epochPackage = join(dir, "0178.zip");
const password = "New sample access 42!";
const hash = await hashPassword(password);
let admin: string, site: string, earlier: string, source: Db;
const email = (role: Role) => `${role.toLowerCase()}@mill.example`;
const originals = new Map<Role, { ids: string[]; cursor: string }>();

function phone(pool: pg.Pool) {
  const api = services(pool, undefined, pageSize);
  const app = createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: api,
  });
  async function login(role: Role, pass: string) {
    const result = await api.auth.signIn({
      email: email(role),
      password: pass,
      client: "phone",
      device_id: randomUUID(),
    });
    assert.ok(result.ok, role);
    return result.token;
  }
  async function post<T>(
    token: string,
    path: string,
    body: unknown,
    status = 200,
  ) {
    const res = await app.request(`http://hum.test/api/${path}`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    });
    assert.equal(res.status, status, path);
    return (await res.json()) as T;
  }
  async function pull(token: string, cursor?: string) {
    const pages: PullPage[] = [];
    do {
      const result = await post<PullResponse>(token, "sync/pull", {
        cursors: cursor ? { [site]: cursor } : {},
      });
      const page = result.pages.find((p) => p.site_id === site);
      assert.ok(page);
      pages.push(page);
      cursor = page.cursor;
      assert.ok(pages.length < 100);
    } while (pages.at(-1)?.more);
    return {
      cursor,
      ids: pages
        .flatMap((p) => p.rows.map((r) => `${r.table} ${r.row.id}`))
        .sort(),
      pages,
    };
  }
  return { login, post, pull, auth: api.auth };
}

async function seed(h: Db) {
  const api = phone(h.app);
  const first = await api.auth.setup({
    organisation: { name: "Mill", units: "metric" },
    admin: { name: "Ena West", email: "ena@mill.example", password: PASSWORD },
    site: {
      name: "Mill",
      code: "MILL",
      currency: "EUR",
      time_zone: "Europe/Berlin",
    },
    client: "phone",
    device_id: randomUUID(),
  });
  assert.ok(first.ok);
  admin = first.view.person.id;
  const organisation_id = first.view.organisation.id;
  site = (await h.app.query("SELECT id FROM site")).rows[0].id;
  let requester = "";
  const password_hash = await hashPassword(PASSWORD);
  await withActor(h.app, admin, async (tx) => {
    for (const role of roles) {
      if (role === "Guest") continue;
      const person = await createRecord(tx, "person", {
        organisation_id,
        name: `${role} Miller`,
      });
      if (role === "Requester") requester = person.id;
      await createRecord(tx, "login", {
        person_id: person.id,
        organisation_id,
        email: email(role),
        password_hash,
      });
      await createRecord(tx, "site_member", {
        site_id: site,
        person_id: person.id,
        roles: [role],
      });
    }
    for (let i = 0; i < pageSize + PHOTO_PAGE_LIMIT; i++)
      await createRecord(tx, "equipment_flag_photo", {
        site_id: site,
        data: "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP////8=",
      });
  });
  const planner = await api.login("Planner", PASSWORD);
  const invite = await api.post<{
    guest: { id: string };
    link: { token: string };
  }>(
    planner,
    `sites/${site}/guests`,
    { name: "Lee Field", email: email("Guest"), ends_on: "2099-12-31" },
    201,
  );
  await api.post("", `links/${invite.link.token}`, {
    password: PASSWORD,
    client: "phone",
    device_id: randomUUID(),
  });
  // Give even the restricted roles more than a page of their own records.
  const location = await withActor(h.app, admin, async (tx) => {
    const place = await createRecord(tx, "location", {
      site_id: site,
      name: "Line A",
    });
    for (let i = 0; i < pageSize + 1; i++) {
      const order = await createRecord(tx, "work_order", {
        site_id: site,
        location_id: place.id,
        title: `Inspect drive ${i}`,
        work_type: "inspection",
        urgency: "normal",
        priority: 3,
        target_from: new Date(),
        finish_by: new Date(),
      });
      await updateRecord(tx, "work_order", order.id, {
        assignee_ids: JSON.stringify([invite.guest.id]),
      });
    }
    return place;
  });
  await withActor(h.app, requester, async (tx) => {
    for (let i = 0; i < pageSize + 1; i++)
      await createRecord(tx, "request", {
        id: randomUUID(),
        site_id: site,
        location_id: location.id,
        description: `Loose belt ${i}`,
        token_hash: randomBytes(32).toString("hex"),
        device_hash: "b".repeat(64),
        ip_hash: "c".repeat(64),
      });
  });
  const c = await h.admin.connect();
  try {
    await c.query("BEGIN; SET LOCAL session_replication_role=replica");
    for (const { name } of (
      await c.query<{ name: string }>(
        "SELECT table_name AS name FROM information_schema.columns WHERE table_schema='public' AND column_name='sync_txid'",
      )
    ).rows)
      await c.query(
        `UPDATE ${pg.escapeIdentifier(name)} SET sync_txid=(sync_txid::text::bigint+1000000000000)::text::xid8`,
      );
    await c.query("COMMIT");
  } finally {
    c.release(true);
  }
}

before(async () => {
  server.version = "1.9";
  server.migrations = migrationFiles();
  await mkdir(old);
  for (const n of server.migrations.filter(
    (n) => n < "0164" || n.startsWith("0165"),
  ))
    await copyFile(join(migrationsDir, n), join(old, n));
  source = await restoreDatabase(old);
  await standInRestoreOff(source.owner);
  await standInImportPerson(source.owner);
  await standInFirstWeek(source.owner);
  await standInStopPermission(source.owner);
  await seed(source);
  await dropStopPermission(source.owner);
  await source.owner.query(
    "DROP TABLE restore_off, import_person, first_week_list",
  );
  dump(source, join(dir, "early.dump"));
  await mkdir(main);
  for (const name of server.migrations.filter(
    (n) =>
      !n.startsWith("0169_") &&
      n !== SOURCES &&
      !LATER_IMPORTS.includes(n) &&
      n !== FAILED_COMPONENT &&
      n !== STOPS &&
      !STOP_ANSWERS.includes(n) &&
      !WEBHOOK_MIGRATIONS.includes(n) &&
      !RESTORES.includes(n),
  ))
    await copyFile(join(migrationsDir, name), join(main, name));
  await migrate(source.owner, main);
  await standInRestoreOff(source.owner);
  // Match each release's registry while using the same writer and real SQL.
  const columns = CSV_COPIES.find((c) => c.table === "asset")?.columns;
  const places = CSV_COPIES.find((c) => c.table === "location")?.columns;
  assert.ok(columns && places);
  const receipt = Object.getOwnPropertyDescriptor(
    LEFT_OUT,
    "restore_completion",
  );
  const kept = Object.getOwnPropertyDescriptor(
    EXPORT_RECORDS,
    "import_batch_kept",
  );
  const refresh = [
    ...LATER_TABLES,
    "stop_answer",
    "stop_observation",
    "site_stop_reasons",
  ].map((name) => {
    const descriptor = Object.getOwnPropertyDescriptor(EXPORT_RECORDS, name);
    assert.ok(descriptor);
    Reflect.deleteProperty(EXPORT_RECORDS, name);
    return () => Object.defineProperty(EXPORT_RECORDS, name, descriptor);
  });
  const undone = Object.getOwnPropertyDescriptor(columns, "undone_at");
  const place = Object.getOwnPropertyDescriptor(places, "undone_at");
  assert.ok(receipt && kept && undone && place);
  Reflect.deleteProperty(LEFT_OUT, "restore_completion");
  const orders = exportsBefore0226();
  const putWebhooksBack = withoutWebhooks();
  Reflect.deleteProperty(places, "undone_at");
  try {
    Reflect.deleteProperty(EXPORT_RECORDS, "import_batch_kept");
    Reflect.deleteProperty(columns, "undone_at");
    try {
      const check = await exported(source.app, admin, mainZip);
      assert.ok(!check.manifest.records.import_batch_kept);
      assert.ok(
        check.manifest.hum.migrations.includes(
          "0195_checks_survive_restore.sql",
        ),
      );
    } finally {
      Object.defineProperty(EXPORT_RECORDS, "import_batch_kept", kept);
      Object.defineProperty(columns, "undone_at", undone);
    }
    const undo = "0169_import_undo.sql";
    await copyFile(join(migrationsDir, undo), join(main, undo));
    assert.deepEqual(await migrate(source.owner, main), [undo]);
    const check = await exported(source.app, admin, undoZip);
    assert.ok(check.older && !check.manifest.left_out.restore_completion);
    for (const zip of [mainZip, undoZip])
      await copyFile(
        await editArchive(await readArchive(zip), dir, before0200),
        zip,
      );
  } finally {
    for (const put of refresh) put();
    orders();
    putWebhooksBack();
    Object.defineProperty(LEFT_OUT, "restore_completion", receipt);
    Object.defineProperty(places, "undone_at", place);
  }
  await source.owner.query("DROP TABLE restore_off");
  assert.deepEqual(
    await migrate(source.owner),
    [
      SOURCES,
      ...RESTORES,
      ...LATER_IMPORTS,
      ...WEBHOOK_MIGRATIONS,
      FAILED_COMPONENT,
      STOPS,
      ...STOP_ANSWERS,
    ].sort(),
  );
  await exported(source.app, admin, current);
  const api = phone(source.app);
  for (const role of roles) {
    const token = await api.login(role, PASSWORD);
    const first = await api.pull(token);
    originals.set(role, first);
    // With the default zero baseline, the next pull repeats old transaction IDs.
    const repeat = await api.pull(token, first.cursor);
    assert.equal(repeat.ids.length, first.ids.length, role);
  }
  const archive = await readArchive(current);
  await copyFile(
    await editArchive(archive, dir, (m, files) => {
      omitEmpty(m, files, "sync_era");
      omitEmpty(m, files, "restore_off");
      before0181(m, files);
      before0182(m, files);
      before0189(m, files);
      before0217(m, files);
      before0221(m, files);
      before0226(m, files);
      beforeWebhooks(m, files);
      m.hum.migrations = m.hum.migrations.filter((name) => name < "0179");
      delete m.left_out.restore_completion;
    }),
    epochPackage,
  );
  earlier = await editArchive(archive, dir, (m, files) => {
    m.hum.migrations = m.hum.migrations.filter((n) => existsSync(join(old, n)));
    delete m.left_out.restore_completion;
    before0181(m, files);
    beforeWebhooks(m, files);
    before0189(m, files);
    before0221(m, files);
    before0258(m, files);
    for (const table of [
      "import_batch",
      "import_matches",
      ...LATER_TABLES,
      "import_batch_row",
      "import_batch_kept",
      "sync_era",
      "restore_off",
      "approval_rule",
      "import_person",
      "work_order_approval",
      "work_order_approval_decision",
      "work_order_approval_told",
    ])
      omitEmpty(m, files, table);
    before0226(m, files);
    const csv = "csv/assets.csv";
    const heading = Buffer.from(files.get(csv) ?? []).toString();
    assert.ok(heading.endsWith(',"undone_at"\r\n'));
    replace(m, files, csv, heading.replace(',"undone_at"', ""));
    // Its one location was never undone, so the last column 0171 added is empty.
    const places = "csv/locations.csv";
    const placeRows = Buffer.from(files.get(places) ?? []).toString();
    assert.match(placeRows, /,"undone_at"\r\n(?:.*,""\r\n)+$/);
    replace(
      m,
      files,
      places,
      placeRows.replace(/,"(?:undone_at)?"\r\n/g, "\r\n"),
    );
    const location = "records/location.jsonl";
    const stored = new TextDecoder().decode(files.get(location));
    const without = stored.replace(/,\s*"undone_at"\s*:\s*null/g, "");
    assert.notEqual(without, stored);
    replace(m, files, location, without);
    const path = "records/site.jsonl";
    const siteRows = new TextDecoder().decode(files.get(path));
    const oldRows = siteRows.replace(
      /,\s*"approval_rules_on"\s*:\s*false/g,
      "",
    );
    assert.notEqual(oldRows, siteRows);
    replace(m, files, path, oldRows);
  });
});
after(async () => {
  await source?.close();
  await rm(dir, { recursive: true, force: true });
});

async function verify(t: TestContext, h: Db, restored: boolean) {
  assert.equal(await databaseLoginProblem(h.app), null);
  const epoch = async () =>
    (await h.app.query("SELECT id,base_seq FROM sync_epoch")).rows;
  const initial = await epoch();
  assert.equal(initial.length, 1);
  const tables = await h.owner.query<{ name: string }>(
    "SELECT table_name AS name FROM information_schema.columns WHERE table_schema='public' AND column_name='sync_seq'",
  );
  for (const { name } of tables.rows)
    assert.equal(
      (
        await h.owner.query(
          `SELECT FROM ${pg.escapeIdentifier(name)} WHERE sync_seq>$1 LIMIT 1`,
          [initial[0].base_seq],
        )
      ).rowCount,
      0,
      name,
    );
  assert.ok(
    (
      await h.app.query(
        "SELECT FROM equipment_flag_photo WHERE sync_txid::text::bigint>pg_current_xact_id()::text::bigint+900000000000",
      )
    ).rowCount,
  );
  if (restored) {
    await assert.rejects(h.app.query("SELECT FROM hum_before_restore.login"), {
      code: "42501",
    });
    assert.equal(
      (
        await h.app.query(
          "SELECT FROM login WHERE password_hash IS NOT NULL AND person_id<>$1",
          [admin],
        )
      ).rowCount,
      0,
    );
    await withActor(h.app, admin, async (tx) => {
      for (const { id } of (
        await tx.client.query("SELECT id FROM login WHERE person_id<>$1", [
          admin,
        ])
      ).rows)
        await updateRecord(tx, "login", id, { password_hash: hash });
    });
  }
  const api = phone(h.app);
  const phones: {
    role: Role;
    token: string;
    cursor: string;
    first: Awaited<ReturnType<typeof api.pull>>;
  }[] = [];
  for (const role of roles) {
    const original = originals.get(role);
    assert.ok(original);
    const token = await api.login(role, restored ? password : PASSWORD);
    const stale = await api.post(
      token,
      "sync/pull",
      { cursors: { [site]: original.cursor } },
      400,
    );
    assert.deepEqual(stale, { error: "cursor_refused", sites: [site] });
    const first = await api.pull(token);
    assert.ok(first.pages.length > 1, role);
    assert.deepEqual(first.ids, original.ids);
    if (role === "Planner")
      assert.ok(
        first.pages.some(
          (p) =>
            p.more &&
            p.rows.length < pageSize &&
            p.rows.filter((r) => r.table === "equipment_flag_photo").length ===
              PHOTO_PAGE_LIMIT,
        ),
      );
    const second = await api.pull(token, first.cursor);
    const third = await api.pull(token, second.cursor);
    assert.deepEqual([second.ids.length, third.ids.length], [0, 0], role);
    phones.push({ role, token, cursor: third.cursor, first });
  }
  await withActor(h.app, admin, (tx) =>
    updateRecord(tx, "site", site, { name: "New mill" }),
  );
  await h.owner.query("UPDATE sync_epoch SET id=id");
  assert.deepEqual(await epoch(), initial);
  for (const { role, token, cursor, first } of phones) {
    const edit = await api.pull(token, cursor);
    assert.deepEqual(edit.ids, [`site ${site}`], role);
    assert.deepEqual((await api.pull(token, edit.cursor)).ids, []);
    t.diagnostic(
      `${role}: ${first.ids.length} over ${first.pages.length} pages, 0, 0, 1, 0`,
    );
  }
  const change = {
    queued_install: initial[0].id,
    change_id: randomUUID(),
    record_id: randomUUID(),
    site_id: site,
    table: "location",
    op: "create",
    fields: { name: "Bay", parent_id: null },
    base: {},
    made_at: new Date().toISOString(),
  };
  const push = () =>
    api.post<PushResponse>(phones[0]?.token ?? "", "sync/push", {
      changes: [change],
    });
  const sent = await push();
  assert.equal(sent.receipts[0]?.outcome, "applied");
  assert.deepEqual((await push()).receipts, [
    { ...sent.receipts[0], replayed: true },
  ]);
  assert.equal(
    (
      await h.app.query("SELECT FROM audit_entry WHERE record_id=$1", [
        change.record_id,
      ])
    ).rowCount,
    1,
  );
}

function root(h: Db) {
  const url = new URL(h.url);
  url.username = "postgres";
  return url;
}
function dump(h: Db, path: string) {
  restoreUtility("pg_dump", "-Fc", "-d", root(h).href, "-f", path);
  restoreUtility("pg_restore", "--list", path);
}
async function grants(pool: pg.Pool) {
  return (
    await pool.query(`SELECT nspname,relname,pg_get_userbyid(relowner) AS owner,
    has_schema_privilege(n.oid,'USAGE') AS access,
    has_table_privilege(c.oid,'SELECT') AS read,
    has_table_privilege(c.oid,'INSERT') AS add,
    has_table_privilege(c.oid,'UPDATE') AS edit,
    has_table_privilege(c.oid,'DELETE,TRUNCATE,TRIGGER,REFERENCES') AS extra
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE nspname IN ('public','hum_before_restore') AND relkind='r'
    UNION ALL SELECT nspname,relname,pg_get_userbyid(relowner),
    has_schema_privilege(n.oid,'USAGE'),has_sequence_privilege(c.oid,'SELECT'),
    has_sequence_privilege(c.oid,'USAGE'),has_sequence_privilege(c.oid,'UPDATE'),false
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE nspname IN ('public','hum_before_restore') AND relkind='S' ORDER BY 1,2`)
  ).rows;
}

async function roundTrip(
  t: TestContext,
  h: Db,
  path: string,
  restored: boolean,
) {
  const url = root(h);
  url.pathname = "/copy";
  await h.admin.query("CREATE DATABASE copy OWNER hum_owner");
  const rootPool = new pg.Pool({ connectionString: url.href });
  try {
    await grantAccess(rootPool, "compose");
    assert.equal(
      (
        await rootPool.query(
          "SELECT FROM pg_tables WHERE schemaname NOT IN ('pg_catalog','information_schema')",
        )
      ).rowCount,
      0,
    );
    restoreUtility("pg_restore", "--exit-on-error", "-d", url.href, path);
  } finally {
    await rootPool.end();
  }
  function pool(username: string) {
    url.username = username;
    return new pg.Pool({ connectionString: url.href });
  }
  const copy = { ...h, owner: pool("hum_owner"), app: pool("hum_app") };
  try {
    assert.deepEqual(
      await migrate(copy.owner),
      restored ? [] : migrationFiles().filter((n) => !existsSync(join(old, n))),
    );
    const before = restored
      ? await exported(h.app, admin, join(dir, "before.zip"))
      : await checkRestore(current, server, limits);
    assert.ok(before.ok);
    assert.deepEqual(await grants(copy.app), await grants(h.app));
    assert.equal(
      (await copy.owner.query("UPDATE sync_epoch SET id=gen_random_uuid()"))
        .rowCount,
      1,
    );
    const after = await exported(copy.app, admin, join(dir, "after.zip"));
    const history = (f: { path: string }) =>
      f.path !== "records/sync_era.jsonl";
    assert.deepEqual(
      after.manifest.files.filter(history),
      before.manifest.files.filter(history),
    );
    assert.equal(after.manifest.records.sync_era?.count, 1);
    if (restored) assert.deepEqual(after.manifest.files, before.manifest.files);
    await verify(t, copy, restored);
  } finally {
    await Promise.all([copy.app.end(), copy.owner.end()]);
  }
}

for (const kind of [
  "current",
  "main",
  "undo",
  "0178",
  "earlier",
  "dump",
  "early dump",
]) {
  test(`phones after ${kind}`, async (t) => {
    if (kind === "early dump")
      return roundTrip(t, source, join(dir, "early.dump"), false);
    const h = await restoreDatabase();
    t.after(() => h.close());
    const upload = await sendExport(
      h.app,
      kind === "undo"
        ? undoZip
        : kind === "main"
          ? mainZip
          : kind === "earlier"
            ? earlier
            : kind === "0178"
              ? epochPackage
              : current,
    );
    const claimId = await upload.claim();
    const check = await checkRestore(
      await claimedUploadSource(h.owner, claimId),
      server,
      limits,
    );
    assert.ok(check.ok);
    assert.equal(
      check.older,
      kind === "undo" ||
        kind === "main" ||
        kind === "earlier" ||
        kind === "0178",
    );
    if (kind === "main")
      assert.deepEqual(check.missingTables, [
        "restore_off",
        "import_batch_kept",
        ...LATER_TABLES,
        "stop_answer",
        "stop_observation",
        "site_stop_reasons",
        ...ORDER_TABLES,
        "work_order_part_fill",
        "checklist_finding_response",
        ...WEBHOOK_TABLES,
        ...MACHINE_TABLES,
        ...FIXED_READING_TABLES,
      ]);
    if (kind === "undo")
      assert.deepEqual(check.missingTables, [
        "restore_off",
        ...LATER_TABLES,
        "stop_answer",
        "stop_observation",
        "site_stop_reasons",
        ...ORDER_TABLES,
        "work_order_part_fill",
        "checklist_finding_response",
        ...WEBHOOK_TABLES,
        ...MACHINE_TABLES,
        ...FIXED_READING_TABLES,
      ]);
    const client = await h.owner.connect();
    try {
      const result = await loadRestore({
        check,
        client,
        admin: { personId: admin, passwordHash: hash },
        restoreId: randomUUID(),
        beforeCommit: (c) => finishClaimedUpload(c, claimId),
      });
      assert.ok(result.ok);
    } finally {
      client.release(true);
    }
    const base = (await h.app.query("SELECT base_seq FROM sync_epoch")).rows[0]
      .base_seq;
    assert.deepEqual(
      (await h.app.query("SELECT last_seq FROM sync_era")).rows,
      [{ last_seq: base }],
    );
    if (kind !== "dump")
      assert.equal(
        (await h.app.query("SELECT nextval('hum_sync_seq') AS n")).rows[0].n,
        (BigInt(base) + 1n).toString(),
      );
    if (kind === "dump") {
      const path = join(dir, "current.dump");
      dump(h, path);
      return roundTrip(t, h, path, true);
    }
    await verify(t, h, true);
    if (kind === "current") {
      const first = phone(h.app);
      const cursor = (await first.pull(await first.login("Planner", password)))
        .cursor;
      const second = await restoreDatabase();
      t.after(() => second.close());
      const next = await exported(h.app, admin, join(dir, "second.zip"));
      const owner = await second.owner.connect();
      try {
        const result = await loadRestore({
          client: owner,
          check: next,
          admin: { personId: admin, passwordHash: hash },
          restoreId: randomUUID(),
        });
        assert.ok(result.ok);
      } finally {
        owner.release();
      }
      const planner = (
        await second.app.query("SELECT id FROM login WHERE email=$1", [
          email("Planner"),
        ])
      ).rows[0].id;
      await withActor(second.app, admin, (tx) =>
        updateRecord(tx, "login", planner, { password_hash: hash }),
      );
      const api = phone(second.app);
      const token = await api.login("Planner", password);
      assert.deepEqual(
        await api.post(
          token,
          "sync/pull",
          { cursors: { [site]: cursor } },
          400,
        ),
        { error: "cursor_refused", sites: [site] },
      );
    }
  });
}
