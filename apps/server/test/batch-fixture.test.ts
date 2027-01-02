import assert from "node:assert/strict";
import { type ChildProcess, execFile, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { freshDatabase } from "@hum/db/testing";
import { DeviceStore, httpTransport, SyncEngine } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";

/**
 * The device check seeds (Batch 10b): `HUM_FIXTURE=batch pnpm dev:fixture`
 * and the `scripts/dev-fixture-batch.mjs` steps, run against a real server
 * on a fresh database the way the verify-hum launcher runs them.
 */

const run = promisify(execFile);
const root = fileURLToPath(new URL("../../../", import.meta.url));
const fixturePassword = /const password = "([^"]+)"/.exec(
  fs.readFileSync(path.join(root, "scripts/dev-fixture.mjs"), "utf8"),
)?.[1] as string;

const freePort = () =>
  new Promise<number>((done, fail) => {
    const probe = net.createServer();
    probe.once("error", fail);
    probe.listen(0, "127.0.0.1", () => {
      const port = (probe.address() as net.AddressInfo).port;
      probe.close(() => done(port));
    });
  });

describe("batch device check seeds", () => {
  let db: Awaited<ReturnType<typeof freshDatabase>>;
  let server: ChildProcess | undefined;
  let url = "";
  let site = "";
  let env: NodeJS.ProcessEnv = {};
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hum-batch-fixture-"));
  // The steps run from a checkout path with a space in it, through a link.
  const checkout = path.join(tmp, "hum checkout");
  fs.symlinkSync(root, checkout);

  const script = (file: string, args: string[] = [], extra = {}) =>
    run("node", [path.join(checkout, "scripts", file), ...args], {
      cwd: checkout,
      env: { ...env, ...extra },
      timeout: 120_000,
    });
  const signIn = async (email: string) => {
    const res = await fetch(`${url}/api/auth/sign-in`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email,
        password: fixturePassword,
        client: "phone",
        device_id: crypto.randomUUID(),
      }),
    });
    assert.equal(res.status, 200, `sign-in ${email}`);
    return ((await res.json()) as { token: string }).token;
  };
  const get = async (token: string, route: string) => {
    const res = await fetch(`${url}${route}`, {
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(res.status, 200, route);
    return res.json();
  };
  const workOrder = async (title: string) =>
    (
      await db.pool.query<{ id: string }>(
        "SELECT id FROM work_order WHERE title = $1",
        [title],
      )
    ).rows[0]?.id;

  before(async () => {
    db = await freshDatabase();
    const port = await freePort();
    url = `http://127.0.0.1:${port}`;
    const superUrl = (db.pool.options as { connectionString: string })
      .connectionString;
    const appUrl = (db.appPool.options as { connectionString: string })
      .connectionString;
    const base = { ...process.env };
    delete base.NODE_TEST_CONTEXT;
    server = spawn("node", ["src/index.ts"], {
      cwd: path.join(root, "apps/server"),
      env: {
        ...base,
        DATABASE_URL: appUrl,
        PORT: String(port),
        HOST: "127.0.0.1",
        HUM_DEV_FAKE_AI: "1",
        HUM_DEV_FAKE_AI_DELAY_MS: "0",
      },
      stdio: "ignore",
    });
    for (let i = 0; ; i++) {
      const ok = await fetch(`${url}/health`).then(
        (r) => r.ok,
        () => false,
      );
      if (ok) break;
      if (i > 150) throw new Error("server did not start");
      await new Promise((r) => setTimeout(r, 200));
    }
    env = { ...base, HUM_URL: url, DATABASE_URL: superUrl };
    await script("dev-fixture.mjs", [], { HUM_FIXTURE: "batch" });
    site = (
      await db.pool.query<{ id: string }>(
        "SELECT id FROM site WHERE code = 'D02'",
      )
    ).rows[0]?.id as string;
  });

  after(async () => {
    server?.kill("SIGTERM");
    await db?.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it("HUM_FIXTURE=batch seeds the batch records at D02", async () => {
    const late = await workOrder("Checklist arrives later");
    assert.ok(late, "Checklist arrives later");
    assert.ok(await workOrder("Documents first open"));
    const steps = await db.pool.query(
      "SELECT 1 FROM checklist_step WHERE work_order_id = $1",
      [late],
    );
    assert.equal(steps.rowCount, 0, "no checklist until late-checklist");

    const states = await db.pool.query<{ name: string; state: string }>(
      `SELECT name, state FROM asset WHERE name IN
         ('Glycol Pump GP-401', 'Case Erector CE-402',
          'Spare Gearbox SG-403', 'Old Labeller LB-404') ORDER BY name`,
    );
    assert.deepEqual(states.rows.map((r) => r.state).sort(), [
      "in_service",
      "in_storage",
      "out_of_service",
      "retired",
    ]);

    const long = await db.pool.query<{ title: string; name: string }>(
      `SELECT w.title, a.name FROM work_order w JOIN asset a ON a.id = w.asset_id
       WHERE length(w.title) > 100`,
    );
    assert.equal(long.rowCount, 1, "one long work order");
    assert.ok((long.rows[0]?.name.length ?? 0) > 100, "on a long asset");

    const weeks = await db.pool.query<{ week: string; locked: boolean }>(
      "SELECT week_start::text AS week, locked FROM planner_week WHERE site_id = $1",
      [site],
    );
    assert.deepEqual(
      weeks.rows.map((w) => w.locked),
      [true],
      "one locked week",
    );
    const draft = await db.pool.query<{ day: string }>(
      `SELECT scheduled_day::text AS day FROM work_order
       WHERE title = 'Planner draft week sample' AND status = 'scheduled'`,
    );
    const lockedMonday = new Date(`${weeks.rows[0]?.week}T00:00:00Z`);
    const draftDay = new Date(`${draft.rows[0]?.day}T00:00:00Z`);
    const days = (draftDay.getTime() - lockedMonday.getTime()) / 86_400_000;
    assert.ok(days >= 7 && days < 14, "the draft order is in the next week");

    const rosa = await db.pool.query(
      "SELECT 1 FROM login WHERE email = 'rosa.lindqvist@example.test'",
    );
    assert.equal(rosa.rowCount, 1);
  });

  it("an empty or unknown HUM_FIXTURE fails instead of seeding nothing", async () => {
    for (const mode of ["", "batches"])
      await assert.rejects(
        script("dev-fixture.mjs", [], { HUM_FIXTURE: mode }),
        /use batch, empty-audit, demo, pms, meter-pms, automation or late-fixes/,
        `HUM_FIXTURE=${JSON.stringify(mode)}`,
      );
  });

  it("the draft week offers Draft week to Priya under HUM_DEV_FAKE_AI=1, with a proposal", async () => {
    const draft = await db.pool.query<{ monday: string }>(
      `SELECT date_trunc('week', scheduled_day)::date::text AS monday
       FROM work_order WHERE title = 'Planner draft week sample'`,
    );
    const monday = draft.rows[0]?.monday as string;
    const priya = await signIn("priya.nair@example.test");
    const route = `/api/sites/${site}/weeks/${monday}/draft`;
    assert.deepEqual(await get(priya, route), { available: true });
    const res = await fetch(`${url}${route}`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${priya}`,
        "content-type": "application/json",
      },
      body: "{}",
    });
    assert.equal(res.status, 200, await res.clone().text());
    const { proposal } = (await res.json()) as {
      proposal: { rows: unknown[] } | null;
    };
    assert.ok(proposal && proposal.rows.length > 0, "the fake places work");
  });

  it("late-checklist: a phone shows the order without its checklist until the redownload lands", async () => {
    const token = await signIn("dana.reyes@example.test");
    let failRedownload = false;
    const transport = httpTransport({
      baseUrl: url,
      token: () => token,
      // The proxy rule a device check uses: refuse the pull that downloads
      // the site again (the one without its cursor).
      fetch: async (target, init) => {
        if (
          failRedownload &&
          String(target).endsWith("/api/sync/pull") &&
          !(site in JSON.parse(String(init?.body)).cursors)
        )
          return new Response("unavailable", { status: 503 });
        return fetch(target, init);
      },
    });
    const store = DeviceStore.open(
      nodeSqliteDriver(path.join(tmp, "dana.sqlite")),
    );
    const engine = new SyncEngine(store, transport);
    assert.equal(await engine.pull(), true);
    const late = (await workOrder("Checklist arrives later")) as string;
    const stepsOnPhone = () =>
      store
        .records("checklist_step")
        .filter((r) => r.data.work_order_id === late);
    assert.ok(site in store.cursors());
    assert.equal(stepsOnPhone().length, 0);

    await script("dev-fixture-batch.mjs", ["late-checklist"]);
    failRedownload = true;
    assert.equal(await engine.pull(), false, "the redownload pull fails");
    // What the phone's checklist reads as "not saved yet": the order is
    // still shown, the site has no cursor and the order has no steps.
    assert.ok(store.records("work_order").some((r) => r.id === late));
    assert.equal(site in store.cursors(), false);
    assert.equal(stepsOnPhone().length, 0);

    failRedownload = false;
    assert.equal(await engine.pull(), true);
    assert.ok(site in store.cursors());
    assert.equal(stepsOnPhone().length, 3, "the checklist fills in");
  });

  it("lock: People & roles shows Rosa locked", async () => {
    await script("dev-fixture-batch.mjs", ["lock"]);
    const ada = await signIn("ada.admin@example.test");
    const { people } = (await get(ada, `/api/people?site=${site}`)) as {
      people: { name: string; locked_until: string | null }[];
    };
    const rosa = people.find((p) => p.name === "Rosa Lindqvist");
    assert.ok(rosa?.locked_until, "Rosa is locked");
  });

  it("empty-audit: the Audit trail and Flags are empty", async () => {
    await script("dev-fixture-batch.mjs", ["empty-audit"]);
    const ada = await signIn("ada.admin@example.test");
    const trail = (await get(ada, `/api/sites/${site}/audit`)) as {
      entries: unknown[];
      total: number;
    };
    assert.equal(trail.total, 0);
    assert.deepEqual(trail.entries, []);
    const { flags } = (await get(ada, `/api/sites/${site}/flags`)) as {
      flags: unknown[];
    };
    assert.deepEqual(flags, []);
  });
});
