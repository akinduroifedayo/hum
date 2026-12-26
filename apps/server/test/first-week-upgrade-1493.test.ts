import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
  createRecord,
  migrate,
  migrationsDir,
  updateRecord,
  withActor,
} from "@hum/db";
import { dropDatabase, freshDatabase, schemaShape } from "@hum/db/testing";
import { newReportChart } from "@hum/session";
import pg from "pg";
import { findPostgresBin } from "../../../scripts/postgres.mjs";
import { createFirstWeekService } from "../src/first-week.ts";
import {
  callHeaders,
  PASSWORD,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// 0181 was published with four texts before it reached main, and migrate()
// never runs a file it has already run. 0218 brings each to the same end.
const FIRST_WEEK = "0181_first_week.sql";
const OWN_REPORTS = "0218_first_week_own_reports.sql";
const ORIGINAL = "5a3aa24d2282b392d821f43f86e30a75d79cc5d0";
const LATER = fileURLToPath(
  new URL("./fixtures/first-week-0181/", import.meta.url),
);

/** Each published 0181, and which of today's older migrations its branch lacked. */
const TEXTS = [
  {
    name: "the original",
    blob: ORIGINAL,
    file: path.join(migrationsDir, FIRST_WEEK),
    lacked: [
      "0163_full_export.sql",
      "0166_import_batches.sql",
      "0167_approval_rules.sql",
      "0172_meter_readings_from_keys.sql",
      "0176_next_code_lookup.sql",
      "0178_sync_epoch_base.sql",
      "0185_sync_era.sql",
      "0195_checks_survive_restore.sql",
    ],
    namesReports: false,
  },
  {
    name: "a search path on two functions",
    blob: "690b45c9ee23fe485e2fbf11b777546ec1128bd8",
    file: path.join(LATER, "690b45c9.sql"),
    lacked: [
      "0172_meter_readings_from_keys.sql",
      "0195_checks_survive_restore.sql",
    ],
    namesReports: false,
  },
  {
    name: "a search path on all three",
    blob: "7497387d10503a64f51d667812ec09e977c1f9de",
    file: path.join(LATER, "7497387d.sql"),
    lacked: ["0172_meter_readings_from_keys.sql"],
    namesReports: false,
  },
  {
    name: "own_report allowed",
    blob: "aff16fdca0bd5aea948029a649657fbe4db93f13",
    file: path.join(LATER, "aff16fdc.sql"),
    lacked: ["0172_meter_readings_from_keys.sql"],
    namesReports: true,
  },
];

const gitBlob = (file: string): string => {
  const text = fs.readFileSync(file);
  return createHash("sha1")
    .update(`blob ${text.length}\0`)
    .update(text)
    .digest("hex");
};

/** Today's migrations with this 0181, without 0218 or `lacked`. */
function migrationsWith(
  t: Pick<TestContext, "after">,
  text: string,
  lacked: readonly string[] = [],
): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-migrations-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const file of fs.readdirSync(migrationsDir))
    if (file.endsWith(".sql") && file < OWN_REPORTS && !lacked.includes(file))
      fs.copyFileSync(path.join(migrationsDir, file), path.join(dir, file));
  fs.copyFileSync(text, path.join(dir, FIRST_WEEK));
  return dir;
}

/** The migrations `dir` doesn't have yet, in the order they run. */
const newerThan = (dir: string) =>
  fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql") && !fs.existsSync(path.join(dir, f)))
    .sort();

/** Every list as stored, and where: a row that was only rewritten moves. */
const listRows = async (pool: pg.Pool) =>
  (
    await pool.query(
      `SELECT to_jsonb(l) AS row, l.xmin::text, l.ctid::text
       FROM first_week_list l ORDER BY id`,
    )
  ).rows;

const auditTrail = async (pool: pg.Pool) =>
  (
    await pool.query(
      "SELECT to_jsonb(e) AS entry FROM audit_entry e ORDER BY id",
    )
  ).rows;

/** Each table's rows as stored, as one hash, but the migrations' own list. */
async function everyRow(pool: pg.Pool): Promise<Record<string, string>> {
  const { rows } = await pool.query<{ name: string }>(
    `SELECT relname AS name FROM pg_class
     WHERE relnamespace = 'public'::regnamespace AND relkind = 'r'
       AND relname <> 'schema_migration' ORDER BY 1`,
  );
  const all: Record<string, string> = {};
  for (const { name } of rows)
    all[name] = (
      await pool.query(
        `SELECT count(*) || ' ' || coalesce(md5(string_agg(
           t::text || t.xmin || t.ctid, '|' ORDER BY t.ctid)), '') AS hash
         FROM ${pg.escapeIdentifier(name)} t`,
      )
    ).rows[0].hash;
  return all;
}

const siteOf = async (h: SyncHarness): Promise<string> =>
  (await h.pool.query("SELECT id FROM site ORDER BY created_at LIMIT 1"))
    .rows[0].id;

async function callAs(h: SyncHarness) {
  const signed = await h.auth.signIn({
    email: "ada@example.test",
    password: PASSWORD,
    client: "web",
    device_id: randomUUID(),
  });
  assert.ok(signed.ok);
  const who = h.bearer(signed.token);
  return async (method: string, at: string, body: unknown, status = 200) => {
    const res = await h.app.request(`http://hum.test${at}`, {
      method,
      headers: callHeaders(who),
      body: JSON.stringify(body),
    });
    const text = await res.text();
    assert.equal(res.status, status, `${method} ${at}: ${text}`);
    return JSON.parse(text);
  };
}

type Report = "none" | "unnamed" | "named" | "saved";

/** Fills a list through Hum's own calls: three steps done, and a report. */
async function useHum(h: SyncHarness, report: Report) {
  const service = createFirstWeekService({ pool: h.appPool });
  const site = await siteOf(h);
  const call = await callAs(h);
  const place = await withActor(h.pool, h.admin, (tx) =>
    createRecord(tx, "location", { site_id: site, name: "Pump room" }),
  );
  const { asset } = await call(
    "POST",
    `/api/sites/${site}/assets`,
    { name: "Feed pump", location_id: place.id },
    201,
  );
  await call(
    "POST",
    "/api/people",
    {
      name: "Sam Sample",
      email: "sam.sample@example.test",
      sites: [{ site_id: site, roles: ["Technician"] }],
      company_role: null,
    },
    201,
  );
  await call(
    "POST",
    `/api/sites/${site}/pms`,
    {
      asset_id: asset.id,
      title: "Inspect seals",
      interval_days: 30,
      start_on: "2099-01-05",
      lead_days: 2,
    },
    201,
  );
  const install = (await service.read(h.admin))?.install ?? "";
  assert.deepEqual(await service.skip(h.admin, install, "labels"), SAVED);
  assert.deepEqual(await service.hide(h.admin, install), SAVED);
  if (report === "saved") {
    const id = randomUUID();
    await call("PUT", `/api/sites/${site}/reports/${id}`, {
      name: "Shift backlog",
      revision: 0,
      definition: { charts: [newReportChart(randomUUID(), "backlog_count")] },
    });
    await call("PATCH", `/api/sites/${site}/report-library/${id}`, {
      opened: true,
    });
  } else if (report !== "none")
    assert.deepEqual(
      await service.recordReportOpened(h.admin, install, site, {
        own: report === "named" ? "pm-compliance" : null,
      }),
      SAVED,
    );
  await service.read(h.admin);
}
const SAVED = { saved: true };

const doneIn = async (pool: pg.Pool) =>
  (await pool.query("SELECT done FROM first_week_list")).rows[0].done;

/** What each step's fact says now, by the real service. */
async function readBack(pool: pg.Pool, person: string) {
  const list = await createFirstWeekService({ pool }).read(person);
  assert.ok(list);
  const { install, ...rest } = list;
  return { install, rest };
}

/** Opens one of Hum's own reports through the service, and what was kept. */
async function openOverview(h: SyncHarness) {
  const service = createFirstWeekService({ pool: h.appPool });
  const list = await service.read(h.admin);
  assert.ok(list);
  assert.deepEqual(
    await service.recordReportOpened(h.admin, list.install, list.site_id, {
      own: "overview",
    }),
    SAVED,
  );
  return (await doneIn(h.pool)).report;
}

const AT = "2026-12-21T09:30:00.000Z";
const entry = (more: object = {}) => ({
  at: AT,
  by_name: "Ada Admin",
  record_id: randomUUID(),
  ...more,
});

/** What the rule refuses at every version, and still must. */
const REFUSED: Record<string, unknown> = {
  "an unknown report key": {
    report: entry({ record_id: null, own_report: "work-closed" }),
  },
  "no report key at all": {
    report: entry({ record_id: null, own_report: null }),
  },
  "own_report on another step": { data: entry({ own_report: "overview" }) },
  "own_report on another step with no record": {
    data: entry({ record_id: null, own_report: "overview" }),
  },
  "own_report beside a record": {
    report: entry({ own_report: "overview" }),
  },
  "an extra field": { report: entry({ record_id: null, title: "Backlog" }) },
  "an extra field beside own_report": {
    report: entry({ record_id: null, own_report: "backlog", title: "Backlog" }),
  },
  "another step with no record": { close: entry({ record_id: null }) },
  "an unknown step": { photos: entry() },
  "a missing time": { data: { by_name: null, record_id: randomUUID() } },
  "a time in another format": { data: entry({ at: "2026-12-21 09:30" }) },
  "a list": [],
};
const ALLOWED_BEFORE: Record<string, unknown> = {
  nothing: {},
  "several steps": {
    data: entry(),
    labels: entry(),
    people: entry({ by_name: null }),
    close: entry(),
  },
  "a report with no record": { report: entry({ record_id: null }) },
  "a saved report": { report: entry() },
};
const ALLOWED_NOW: Record<string, unknown> = Object.fromEntries(
  ["overview", "pm-compliance", "backlog"].map((own_report) => [
    own_report,
    { data: entry(), report: entry({ record_id: null, own_report }) },
  ]),
);

const fits = async (pool: pg.Pool, values: Record<string, unknown>) => {
  const said: Record<string, boolean> = {};
  for (const [name, value] of Object.entries(values))
    said[name] = (
      await pool.query("SELECT hum_first_week_done_fits($1::jsonb) AS fits", [
        JSON.stringify(value),
      ])
    ).rows[0].fits;
  return said;
};
const all = (values: Record<string, unknown>, is: boolean) =>
  Object.fromEntries(Object.keys(values).map((name) => [name, is]));

/** The stored rule, not just its function, refuses each, and nothing changes. */
async function stillRefuses(h: SyncHarness) {
  const was = await listRows(h.pool);
  for (const [name, value] of Object.entries(REFUSED))
    await assert.rejects(
      withActor(h.pool, h.admin, async (tx) => {
        await tx.client.query("SET LOCAL session_replication_role = replica");
        await tx.client.query("UPDATE first_week_list SET done = $1", [
          JSON.stringify(value),
        ]);
      }),
      { code: "23514", constraint: "first_week_list_done" },
      name,
    );
  assert.deepEqual(await listRows(h.pool), was);
}

describe("an install that ran any published 0181 (#1493)", () => {
  let fresh: Awaited<ReturnType<typeof freshDatabase>>;
  let shape: string[];
  before(async () => {
    fresh = await freshDatabase();
    shape = await schemaShape(fresh.pool);
  });
  after(() => fresh?.close());

  it("has every published text as it was, and the first is 0181 itself", () => {
    for (const { file, blob } of TEXTS)
      assert.equal(
        gitBlob(file),
        blob,
        `${path.basename(file)} changed. It is published: put it back, and add a new migration.`,
      );
  });

  it("gets the checks a restore needs and own_report on a fresh install", async () => {
    const { rows } = await fresh.pool.query(
      `SELECT proname AS name, proconfig AS config FROM pg_proc
       WHERE proname IN ('hum_first_week_steps', 'hum_first_week_skipped_fits',
         'hum_first_week_done_fits') ORDER BY 1`,
    );
    const config = ["search_path=public, pg_temp"];
    assert.deepEqual(rows, [
      { name: "hum_first_week_done_fits", config },
      { name: "hum_first_week_skipped_fits", config },
      { name: "hum_first_week_steps", config },
    ]);
    assert.deepEqual(
      await fits(fresh.pool, ALLOWED_NOW),
      all(ALLOWED_NOW, true),
    );
  });

  for (const text of TEXTS)
    for (const report of [
      "none",
      "unnamed",
      ...(text.namesReports ? (["named"] as const) : []),
    ] as const)
      it(`upgrades ${text.name} (${text.blob.slice(0, 8)}), report opened: ${report}`, async (t) => {
        const dir = migrationsWith(t, text.file, text.lacked);
        const h = await startSyncHarness({ migrationDirectory: dir });
        t.after(() => h.close());
        const site = await siteOf(h);
        // Written as its own first run, screens and finder did.
        const { rows } = await h.pool.query("SELECT id FROM first_week_list");
        const list = rows[0].id as string;
        const save = (actor: string, values: Record<string, unknown>) =>
          withActor(h.pool, actor, (tx) =>
            updateRecord(tx, "first_week_list", list, values),
          );
        const place = await withActor(h.pool, h.admin, (tx) =>
          createRecord(tx, "location", { site_id: site, name: "Pump room" }),
        );
        const pump = await withActor(h.pool, h.admin, (tx) =>
          createRecord(tx, "asset", {
            site_id: site,
            location_id: place.id,
            name: "Feed pump",
          }),
        );
        const done: Record<string, object> = {
          data: entry({ record_id: pump.id }),
          people: entry({ by_name: null }),
          close: entry(),
        };
        await save("system:first-week", { done });
        await save(h.admin, { skipped: ["labels", "pms"] });
        await save(h.admin, { hidden: true });
        if (report !== "none") {
          const own = report === "named" && { own_report: "backlog" };
          done.report = entry({ record_id: null, ...own });
          await save("system:first-week", { done });
        }
        assert.deepEqual(await doneIn(h.pool), done);
        const allowed = {
          ...all(ALLOWED_BEFORE, true),
          ...all(ALLOWED_NOW, text.namesReports),
          ...all(REFUSED, false),
        };
        const values = { ...ALLOWED_BEFORE, ...ALLOWED_NOW, ...REFUSED };
        assert.deepEqual(await fits(h.pool, values), allowed);

        const was = [await listRows(h.pool), await auditTrail(h.pool)];
        const newer = newerThan(dir);
        assert.deepEqual(newer, [...text.lacked, OWN_REPORTS]);
        assert.deepEqual(await migrate(h.pool), newer);
        assert.deepEqual(
          [await listRows(h.pool), await auditTrail(h.pool)],
          was,
        );
        assert.deepEqual(await schemaShape(h.pool), shape);

        // Everything the older rule allowed still fits.
        assert.deepEqual(await fits(h.pool, values), {
          ...allowed,
          ...all(ALLOWED_NOW, true),
        });
        await stillRefuses(h);
        const { by_name, record_id, own_report } = await openOverview(h);
        assert.deepEqual(
          { by_name, record_id, own_report },
          {
            by_name: "Ada Admin",
            record_id: null,
            // The first open is the one that counts.
            own_report: {
              none: "overview",
              unnamed: undefined,
              named: "backlog",
            }[report],
          },
        );
        const { rest } = await readBack(h.appPool, h.admin);
        assert.deepEqual(
          rest.steps.filter((s) => s.known && s.done).map((s) => s.step),
          ["data", "people", "close", "report"],
        );
      });

  for (const report of ["none", "unnamed"] as const)
    it(`upgrades main's migrations with the original 0181, used through Hum, report opened: ${report}`, async (t) => {
      const dir = migrationsWith(t, path.join(migrationsDir, FIRST_WEEK));
      const h = await startSyncHarness({ migrationDirectory: dir });
      t.after(() => h.close());
      await useHum(h, report);
      const done = await doneIn(h.pool);
      assert.deepEqual(Object.keys(done).sort(), [
        "data",
        "people",
        "pms",
        ...(report === "none" ? [] : ["report"]),
      ]);
      const was = await everyRow(h.pool);
      assert.ok(Object.keys(was).length > 50);
      assert.deepEqual(await migrate(h.pool), [OWN_REPORTS]);
      assert.deepEqual(await everyRow(h.pool), was);
      assert.deepEqual(await schemaShape(h.pool), shape);

      // Again, by migrate() and by hand.
      assert.deepEqual(await migrate(h.pool), []);
      const sql = fs.readFileSync(
        path.join(migrationsDir, OWN_REPORTS),
        "utf8",
      );
      for (const _ of [1, 2]) await h.pool.query(sql);
      assert.deepEqual(await everyRow(h.pool), was);
      assert.deepEqual(await schemaShape(h.pool), shape);

      await stillRefuses(h);
      const kept = await openOverview(h);
      assert.equal(kept.own_report, report === "none" ? "overview" : undefined);
      assert.deepEqual(
        { ...(await doneIn(h.pool)), report: 0 },
        { ...done, report: 0 },
      );
    });
});

const run = promisify(execFile);
const bin = findPostgresBin(["pg_dump", "pg_restore"]);
const skip = bin
  ? false
  : "pg_dump and pg_restore not found. Install postgresql@16, or set HUM_PG_BIN to their folder.";

describe("a first week list in a pg_dump archive (#1493, #1487)", {
  skip,
}, () => {
  /** Runs one of PostgreSQL's own programs. */
  const tool = (name: string, ...args: string[]) =>
    run(path.join(bin ?? "", name), args);

  async function archiveOf(t: TestContext, h: SyncHarness) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-archive-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const file = path.join(dir, "hum.dump");
    await tool(
      "pg_dump",
      "-Fc",
      "-f",
      file,
      h.pool.options.connectionString ?? "",
    );
    return file;
  }

  /** A second new, empty database beside `h`'s. */
  async function emptyDatabase(h: SyncHarness) {
    const name = `hum_db_test_${randomBytes(6).toString("hex")}`;
    await h.pool.query(`CREATE DATABASE ${name}`);
    const at = (from: pg.Pool) => {
      const url = new URL(from.options.connectionString ?? "");
      url.pathname = `/${name}`;
      return url.toString();
    };
    const pool = new pg.Pool({ connectionString: at(h.pool) });
    const appPool = new pg.Pool({ connectionString: at(h.appPool) });
    return {
      pool,
      appPool,
      url: at(h.pool),
      close: async () => {
        await Promise.all([pool.end(), appPool.end()]);
        await dropDatabase(h.pool, name);
      },
    };
  }

  /** Closes what the test opened, the last first. */
  function closing(t: TestContext) {
    const open: { close: () => Promise<void> }[] = [];
    t.after(async () => {
      for (const one of open.reverse()) await one.close();
    });
    return <T extends { close: () => Promise<void> }>(one: T): T => {
      open.push(one);
      return one;
    };
  }

  /** Every list and its reading are the same in the restored copy. */
  async function sameLists(
    h: SyncHarness,
    copy: { pool: pg.Pool; appPool: pg.Pool },
  ) {
    const rows = async (pool: pg.Pool) =>
      (await listRows(pool)).map(({ row }) => row);
    assert.deepEqual(await rows(copy.pool), await rows(h.pool));
    // A copy never keeps the install's identity.
    await copy.pool.query("UPDATE sync_epoch SET id = gen_random_uuid()");
    const [here, there] = [
      await readBack(h.appPool, h.admin),
      await readBack(copy.appPool, h.admin),
    ];
    assert.deepEqual(there.rest, here.rest);
    assert.notEqual(there.install, here.install);
    return there.rest.steps.at(-1);
  }

  for (const from of ["a fresh install", "an upgraded original"])
    for (const report of ["named", "saved"] as const)
      it(`restores from ${from}, report opened: ${report}`, async (t) => {
        const opened = closing(t);
        const h = opened(
          await startSyncHarness(
            from === "a fresh install"
              ? {}
              : {
                  migrationDirectory: migrationsWith(
                    t,
                    path.join(migrationsDir, FIRST_WEEK),
                  ),
                },
          ),
        );
        if (from === "a fresh install") await useHum(h, report);
        else {
          // All but a name for Hum's own report is from before the upgrade.
          await useHum(h, report === "saved" ? "saved" : "none");
          assert.deepEqual(await migrate(h.pool), [OWN_REPORTS]);
          if (report === "named") await openOverview(h);
        }
        assert.equal(Object.keys(await doneIn(h.pool)).length, 4);
        const archive = await archiveOf(t, h);
        const copy = opened(await emptyDatabase(h));
        await tool("pg_restore", "--exit-on-error", "-d", copy.url, archive);
        // A dump writes other tables' longer checks with fewer brackets.
        const ours = async (pool: pg.Pool) =>
          (await schemaShape(pool)).filter((line) => /first_week/.test(line));
        assert.ok((await ours(h.pool)).length > 20);
        assert.deepEqual(await ours(copy.pool), await ours(h.pool));
        const last = await sameLists(h, copy);
        assert.ok(last?.known && last.done);
        assert.deepEqual(
          [last.done.record, "own_report" in last.done && last.done.own_report],
          report === "saved"
            ? ["Shift backlog", false]
            : [null, from === "a fresh install" ? "pm-compliance" : "overview"],
        );
        assert.deepEqual(await migrate(copy.pool), []);
      });

  it("restores one made before 0218 the way the README says", async (t) => {
    const dir = migrationsWith(t, path.join(migrationsDir, FIRST_WEEK));
    const opened = closing(t);
    const h = opened(await startSyncHarness({ migrationDirectory: dir }));
    await useHum(h, "unnamed");
    const archive = await archiveOf(t, h);
    const copy = opened(await emptyDatabase(h));
    const restore = (...how: string[]) =>
      tool("pg_restore", "--exit-on-error", ...how, "-d", copy.url, archive);
    await restore("--section=pre-data");
    // In one transaction, so the refused rows leave nothing behind.
    await assert.rejects(
      restore("--single-transaction", "--section=data"),
      /hum_first_week_steps\(\) does not exist/,
    );

    const readme = fs.readFileSync(
      new URL("../../../README.md", import.meta.url),
      "utf8",
    );
    const [, repair] =
      /(SELECT format\('ALTER FUNCTION[\s\S]*?)\\gexec/.exec(readme) ?? [];
    assert.ok(repair);
    const { rows } = await copy.pool.query<{ format: string }>(repair);
    for (const { format } of rows) await copy.pool.query(format);
    await restore("--section=data", "--section=post-data");
    assert.deepEqual(await migrate(copy.pool), [OWN_REPORTS]);
    assert.ok((await sameLists(h, copy))?.known);
  });
});
