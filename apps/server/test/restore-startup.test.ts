import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it, type TestContext } from "node:test";
import { MIGRATE_LOCK, migrate } from "@hum/db";
import pg from "pg";
import {
  ensureDevDatabase,
  startEphemeralPostgres,
} from "../../../scripts/postgres.mjs";
import { fixture } from "./restore-fixture.ts";
import {
  address,
  type Browser,
  browser,
  type Cluster,
  cluster,
  type Entry,
  OWNER_PASSWORD,
  PASSWORD,
  type Running,
  start,
} from "./restore-stack.ts";

const ready = /ready to restore an export/;
const limit = { HUM_RESTORE_DATABASE_LIMIT: "50GB" };
const stopped = { state: "stopped", reason: "interrupted", can_retry: true };

/** The one field a test reads of an answer, which must be there. */
function field(answer: unknown, ...path: string[]): unknown {
  return path.reduce((at: unknown, name) => {
    assert.ok(typeof at === "object" && at !== null, name);
    const found = Object.entries(at).find(([key]) => key === name);
    assert.ok(found, name);
    return found[1];
  }, answer);
}

describe("restoring at first run with the server and the owner's process", {
  timeout: 170_000,
  concurrency: 3,
}, () => {
  let dir: string;
  let zip: Buffer;
  let personId: string;
  before(async () => {
    dir = await mkdtemp(join(tmpdir(), "hum-restore-startup-"));
    const path = join(dir, "export.zip");
    personId = await fixture(path);
    zip = await readFile(path);
  });
  after(() => rm(dir, { recursive: true, force: true }));

  async function stack(t: TestContext, disk?: string) {
    const c = await cluster(disk);
    const running: Running[] = [];
    t.after(async () => {
      for (const r of running) await r.stop("SIGKILL");
      await c.close();
    });
    const run = (entry: Entry, env: Record<string, string> = limit) => {
      const url = entry === "index" ? c.appUrl : c.ownerUrl;
      const process = start(entry, url, env);
      running.push(process);
      return process;
    };
    return { c, run };
  }
  const confirm = (b: Browser) =>
    b.restore("POST", "confirm", { person_id: personId, password: PASSWORD });
  const progress = async (b: Browser) =>
    (await b.restore("GET", "progress")).body;
  async function reaches(b: Browser, state: string) {
    for (let tries = 0; tries < 600; tries++) {
      const now = await progress(b);
      if (field(now, "state") === state) return now;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return assert.fail(`never ${state}`);
  }
  async function underWay(c: Cluster) {
    for (let tries = 0; tries < 1000; tries++) {
      const held = await c.admin.query(
        "SELECT FROM pg_locks WHERE locktype = 'advisory' AND objid = $1 AND granted",
        [MIGRATE_LOCK],
      );
      if (held.rowCount) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.fail("the restore never began");
  }

  it("brings an export back, and the server goes on without a restart", async (t) => {
    const { c, run } = await stack(t);
    const owner = run("restore-owner", { HUM_RESTORE_DISK: tmpdir() });
    await owner.says(/waiting for the migrations/);
    await new Promise((resolve) => setTimeout(resolve, 5000));
    assert.equal(owner.output().match(/\n/g)?.length, 1, owner.output());
    await c.migrate();
    await owner.says(ready);
    const epoch = async () =>
      (await c.admin.query("SELECT id FROM sync_epoch")).rows[0].id;
    const before = await epoch();

    const api = run("index", { HUM_RESTORE_DISK: tmpdir() });
    const url = await address(api);
    const [mine, other] = [browser(() => url), browser(() => url)];
    await mine.upload(zip);
    const found = await mine.restore("POST", "check");
    assert.equal(found.status, 200, JSON.stringify(found.body));
    assert.deepEqual((await confirm(mine)).body, { state: "restoring" });
    await reaches(mine, "complete");
    assert.equal((await other.restore("POST", "finish")).status, 404);
    assert.equal((await mine.restore("POST", "finish")).status, 200);
    const session = await mine.send("GET", "session");
    assert.equal(field(session.body, "person", "id"), personId);
    assert.notEqual(await epoch(), before);
    await owner.says(/nothing left to restore here; idle/);

    const { rows } = await c.admin.query(
      "SELECT email FROM login WHERE person_id = $1",
      [personId],
    );
    const waiting = await c.admin.query(
      "SELECT FROM hum_event WHERE dispatched_at IS NULL UNION ALL SELECT FROM mail_delivery WHERE outcome IS NULL",
    );
    assert.equal(waiting.rowCount, 0);
    assert.equal((await other.signIn(rows[0].email)).status, 200);
    const site = await c.admin.query("SELECT id FROM site LIMIT 1");
    const siteId = site.rows[0].id;
    const made = await other.send("POST", `sites/${siteId}/locations`, {
      id: randomUUID(),
      name: "Boiler room",
    });
    assert.equal(made.status, 201, JSON.stringify(made.body));

    const pull = await other.send("POST", "sync/pull", { cursors: {} });
    assert.equal(pull.status, 200, JSON.stringify(pull.body));
    assert.ok(JSON.stringify(pull.body).includes("Boiler room"));

    // The owner's login is in one process only, and in no log or answer.
    const environment = await readFile(
      `/proc/${api.child.pid}/environ`,
      "latin1",
    ).catch(() => "");
    const words = [environment, api.output(), owner.output()].join();
    assert.ok(!words.includes(OWNER_PASSWORD));
    assert.ok(!words.includes(PASSWORD));
    assert.equal(await owner.stop(), 0);
  });

  it("goes on after either process is killed, and starts nothing by itself", async (t) => {
    const { c, run } = await stack(t);
    await c.migrate();
    const first = run("restore-owner");
    await first.says(ready);
    const api = run("index");
    let url = await address(api);
    const [mine, other] = [browser(() => url), browser(() => url)];
    await mine.upload(zip);
    assert.equal((await confirm(mine)).status, 200);
    await underWay(c);
    await first.stop("SIGKILL");
    assert.deepEqual(await reaches(mine, "stopped"), stopped);
    // A new file has nobody to restore it. The one that is here may stay.
    assert.equal((await other.restore("POST", "prepare")).status, 503);
    assert.equal((await mine.restore("POST", "prepare")).status, 200);
    assert.equal((await confirm(mine)).status, 503);

    const second = run("restore-owner");
    await second.says(ready);
    for (let tries = 0; tries < 15; tries++) {
      assert.deepEqual(await progress(mine), stopped);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.equal((await other.restore("POST", "prepare")).status, 200);
    assert.equal((await confirm(mine)).status, 200);
    await underWay(c);
    await api.stop("SIGKILL");
    url = await address(run("index"));
    await reaches(mine, "complete");
    assert.equal((await mine.restore("POST", "finish")).status, 200);
    assert.equal((await mine.send("GET", "session")).status, 200);
  });

  it("offers nothing that can't work, and says why once", async (t) => {
    const { c, run } = await stack(t, "/proc");
    await c.migrate();
    // Nobody could say how much room there is: the folder isn't on that disk.
    const unknown = run("index", { HUM_RESTORE_DISK: tmpdir() });
    await unknown.says(/Restore from an export is off/);
    const mute = browser(() => url);
    let url = await address(unknown);
    const unavailable = { status: 503, body: { error: "unavailable" } };
    assert.deepEqual(await mute.restore("POST", "prepare"), unavailable);
    assert.deepEqual((await mute.restore("GET", "progress")).body, {
      state: "idle",
    });
    const idle = run("restore-owner", { HUM_RESTORE_DISK: tmpdir() });
    await idle.says(/Restore from an export is off[\s\S]*idle/);

    // The room is known, and nobody is there to restore.
    url = await address(run("index"));
    assert.deepEqual(await mute.restore("POST", "prepare"), unavailable);
    // The wrong login is no owner, and the process says so.
    const wrong = start("restore-owner", c.appUrl, limit);
    await wrong.says(/must be the login that owns the database/);
    assert.equal(await wrong.stop(), 0);

    // Too little room, in numbers that explain it.
    await run("restore-owner").says(ready);
    url = await address(run("index", { HUM_RESTORE_DATABASE_LIMIT: "60MB" }));
    const small = browser(() => url);
    assert.equal((await small.restore("POST", "prepare")).status, 200);
    const refused = await small.restore("POST", "start", { size: 100e6 });
    assert.equal(refused.status, 507);
    assert.equal(field(refused.body, "error"), "no_room");
    const needed = Number(field(refused.body, "needed_bytes"));
    const free = Number(field(refused.body, "free_bytes"));
    assert.ok(needed > 4 * 100e6 && free === 60e6);
    // The number it gave is the one to set.
    const enough = {
      HUM_RESTORE_DATABASE_LIMIT: `${Math.ceil(needed / 1e6)}MB`,
    };
    url = await address(run("index", enough));
    assert.equal((await small.restore("POST", "prepare")).status, 200);
    const taken = await small.restore("POST", "start", { size: 100e6 });
    assert.equal(taken.status, 200, JSON.stringify(taken.body));

    const malformed: Record<string, string>[] = [
      { HUM_RESTORE_DATABASE_LIMIT: "lots" },
      { HUM_RESTORE_DISK: "/no/such/folder" },
    ];
    for (const env of malformed)
      for (const entry of ["index", "restore-owner"] as const) {
        const bad = run(entry, env);
        assert.equal(await bad.exited, 1);
        assert.match(bad.output(), /^HUM_RESTORE_\w+ must be [^\n]+\n$/);
      }
  });

  it("leaves a fresh start alone, and then does nothing", async (t) => {
    const { c, run } = await stack(t);
    await c.migrate();
    const owner = run("restore-owner");
    await owner.says(ready);
    const url = await address(run("index"));
    const made = await browser(() => url).send("POST", "setup", {
      organisation: { name: "Fresh Mill", units: "metric" },
      admin: {
        name: "Ember West",
        email: "e@example.test",
        password: PASSWORD,
      },
      site: {
        name: "Mill",
        code: "MILL",
        time_zone: "Europe/Berlin",
        currency: "EUR",
      },
      client: "web",
      device_id: randomUUID(),
    });
    assert.ok(made.status < 300, JSON.stringify(made.body));
    await owner.says(/nothing left to restore here; idle/);
    const again = run("restore-owner");
    await again.says(/nothing left to restore here; idle/);
    const logins = await c.admin.query(
      "SELECT FROM pg_stat_activity WHERE usename = 'hum_owner'",
    );
    assert.equal(logins.rowCount, 0);
    assert.equal(await again.stop("SIGINT"), 0);
  });
});

it("records the database's disk only when the folder is on it", async (t) => {
  const recorded = async (disk: string) => {
    const c = await cluster(disk);
    t.after(() => c.close());
    const { rows } = await c.admin.query(
      "SELECT current_setting('hum.restore_disk', true) AS device",
    );
    return { device: rows[0].device, data: String((await stat(c.data)).dev) };
  };
  const [same, other, missing] = await Promise.all(
    [tmpdir(), "/proc", "/no/such/folder"].map(recorded),
  );
  assert.ok(same && other && missing);
  assert.equal(same.device, same.data);
  assert.ok(!other.device && !missing.device);
});

/** Neither login reads the server's own files, and the app no staging. */
async function keepsToItself(appUrl: string, ownerUrl: string) {
  const app = new pg.Pool({ connectionString: appUrl });
  const owner = new pg.Pool({ connectionString: ownerUrl });
  const { rows } = await owner.query(
    `SELECT rolname AS login,
       has_function_privilege(oid, 'pg_ls_waldir()', 'EXECUTE') AS log,
       ARRAY(SELECT r.rolname::text FROM pg_roles r
             WHERE pg_has_role(login.oid, r.oid, 'MEMBER')
               AND r.oid NOT IN (login.oid, 'pg_database_owner'::regrole)) AS memberships
     FROM pg_roles login WHERE rolname IN ('hum_app', 'hum_owner') ORDER BY 1`,
  );
  assert.deepEqual(rows, [
    { login: "hum_app", log: false, memberships: [] },
    { login: "hum_owner", log: false, memberships: [] },
  ]);
  const staging = await owner.query(
    `SELECT has_schema_privilege('hum_app', n.oid, 'USAGE') AS schema,
       (SELECT count(*)::int FROM pg_class c WHERE relnamespace = n.oid AND relkind = 'r'
          AND has_table_privilege('hum_app', c.oid, 'SELECT, INSERT, UPDATE, DELETE')) AS tables,
       (SELECT count(*)::int FROM pg_proc p WHERE pronamespace = n.oid
          AND has_function_privilege('hum_app', p.oid, 'EXECUTE')) AS functions
     FROM pg_namespace n WHERE nspname = 'restore_staging'`,
  );
  assert.deepEqual(staging.rows, [{ schema: false, tables: 0, functions: 0 }]);
  for (const sql of [
    "SELECT * FROM pg_ls_waldir()",
    "SELECT * FROM restore_staging.upload",
    "SELECT restore_staging.runner_alive()",
  ])
    await assert.rejects(app.query(sql), { code: "42501" }, sql);
  await Promise.all([app.end(), owner.end()]);
}

it("gives neither login more than Hum needs, in self-host's database", async (t) => {
  const c = await cluster();
  t.after(() => c.close());
  await c.migrate();
  await keepsToItself(c.appUrl, c.ownerUrl);
});

it("gives neither login more than Hum needs, in the one of pnpm dev", async (t) => {
  const made = await startEphemeralPostgres();
  t.after(() => made.stop());
  const as = (user: string) => {
    const url = new URL(made.databaseUrl);
    url.username = user;
    url.pathname = "/hum_dev";
    return url.href;
  };
  const root = new pg.Client({ connectionString: made.databaseUrl });
  await root.connect();
  const { rows } = await root.query("SHOW data_directory");
  await root.end();
  assert.ok(await ensureDevDatabase(as("postgres"), rows[0].data_directory));
  const owner = new pg.Pool({ connectionString: as("hum_owner") });
  await migrate(owner);
  await owner.end();
  await keepsToItself(as("hum_app"), as("hum_owner"));
});
