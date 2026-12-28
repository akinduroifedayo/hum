import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { TestContext } from "node:test";
import pg from "pg";
import { createApp } from "../src/app.ts";
import { createAuthService, hashToken } from "../src/auth.ts";
import type { RestoreJobs } from "../src/restore-jobs.ts";
import { createRestoreJobs } from "../src/restore-orders.ts";
import {
  createRestoreRunner,
  RUNNER_CONNECTIONS,
} from "../src/restore-runner.ts";
import { createRestoreSetup } from "../src/restore-setup.ts";
import { createRestoreUploads, newUploadToken } from "../src/restore-upload.ts";
import { restoreDatabase } from "./restore-db.ts";
import { limits, server } from "./restore-fixture.ts";

export const PASSWORD = "Glintmill red pin 2026!";
/** TAKES_ORDERS in restore-runner.ts. */
export const JOB_LOCK = 6_400_200;
const PART = 65536;
const MB = 1024 ** 2;
export const build = () => ({ ...server, version: "1.9" });
export { limits };

type Query = (sql: string) => Promise<unknown>;
/** What a test does around each statement of the restore's own connection. */
export type Around = (
  sql: string,
  run: () => Promise<unknown>,
  loader: { query: Query; pid: number },
) => Promise<unknown>;

export async function until(ready: () => Promise<unknown>, what: string) {
  for (let tries = 0; tries < 1500; tries++) {
    if (await ready()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(`never: ${what}`);
}

/** A clean self-host install: the app's login on one side, the owner's on the other. */
export async function install(t: TestContext, migrations?: string) {
  const h = await restoreDatabase(migrations);
  const app = new pg.Pool({
    connectionString: h.url,
    statement_timeout: 2000,
  });
  const ownerUrl = h.url.replace("//hum_app", "//hum_owner");
  const running: { stop(): Promise<void> }[] = [];
  const pools: pg.Pool[] = [app];
  t.after(async () => {
    for (const r of running) await r.stop();
    await Promise.all(pools.map((p) => p.end()));
    await h.close();
  });
  const uploads = createRestoreUploads({
    pool: app,
    limits: {
      quotaBytes: 64 * MB,
      freeBytes: async () => 64 * MB,
      uploads: 20,
      partBytes: PART,
    },
  });
  const jobs: RestoreJobs = createRestoreJobs(app);
  const auth = createAuthService({ pool: app });
  const setup = createRestoreSetup({
    pool: app,
    uploads,
    jobs,
    build: build(),
    limits,
  });
  const unused = {} as never;
  const web = createApp({
    checkDatabase: async () => ({ version: "test" }),
    trustedProxy: true,
    services: {
      access: app,
      auth,
      sync: unused,
      sites: unused,
      locations: unused,
      people: unused,
      restoreSetup: setup,
    },
  });

  /** An owner's pool as small as the runner allows, watched on its way out. */
  function ownerPool(around?: Around, progress?: Around) {
    const pool = new pg.Pool({
      connectionString: ownerUrl,
      max: RUNNER_CONNECTIONS,
    });
    pool.on("error", () => {});
    pools.push(pool);
    const connect = pool.connect.bind(pool);
    const wrap = (c: pg.PoolClient, by: Around) => {
      const query = c.query.bind(c) as (...args: unknown[]) => unknown;
      const { processID: pid } = c as unknown as { processID: number };
      Object.assign(c, {
        query: (...args: unknown[]) =>
          by(String(args[0]), async () => query(...args), {
            query: async (sql) => query(sql),
            pid,
          }),
      });
      return c;
    };
    if (around)
      Object.assign(pool, {
        // Only the restore's connection is taken this way. Pool.query passes a callback.
        connect: (callback?: never) =>
          callback ? connect(callback) : connect().then((c) => wrap(c, around)),
      });
    if (progress) {
      const query = pool.query.bind(pool) as (...args: unknown[]) => unknown;
      Object.assign(pool, {
        query: (...args: unknown[]) => {
          const run = async () => query(...args);
          return /SET organisation = \$2, progress/.test(String(args[0]))
            ? progress(String(args[0]), run, { query: h.owner.query, pid: 0 })
            : run();
        },
      });
    }
    return pool;
  }

  function runner(
    options: {
      around?: Around;
      progress?: Around;
      room?: Parameters<typeof createRestoreRunner>[0]["room"];
    } = {},
  ) {
    const abort = new AbortController();
    let over = false;
    const done = createRestoreRunner({
      owner: ownerPool(options.around, options.progress),
      build: build(),
      limits,
      room: options.room,
      pollMs: 20,
    })
      .run(abort.signal)
      .finally(() => {
        over = true;
      });
    const its = {
      done,
      over: () => over,
      async stop() {
        abort.abort();
        await done;
      },
    };
    running.push(its);
    return its;
  }
  const runnerAlive = async () =>
    (
      await h.admin.query(
        "SELECT FROM pg_locks WHERE locktype = 'advisory' AND objid = $1 AND granted",
        [JOB_LOCK],
      )
    ).rowCount;

  /** Holds the runner's place, so that an order stays queued. */
  async function idleRunner() {
    const client = new pg.Client({ connectionString: ownerUrl });
    await client.connect();
    await client.query("SELECT pg_advisory_lock($1)", [JOB_LOCK]);
    let ended = false;
    const leave = async () => {
      if (!ended) await client.end();
      ended = true;
    };
    running.push({ stop: leave });
    return { leave };
  }

  async function sent(zip: Buffer) {
    const token = newUploadToken();
    assert.ok((await uploads.start(token, zip.length)).ok);
    for (let at = 0; at < zip.length; at += PART)
      assert.ok(
        (await uploads.append(token, at, zip.subarray(at, at + PART))).ok,
      );
    return token;
  }
  const uploadId = async (token: string) =>
    (await uploads.source(token)).identity();
  const progress = (token: string | null) =>
    jobs.progress(token && hashToken(token));
  const settled = async (token: string) => {
    await until(
      async () => (await progress(token)).state !== "restoring",
      "the restore ends",
    );
    return progress(token);
  };
  const job = async () =>
    (await h.owner.query("SELECT * FROM restore_staging.job")).rows;
  const staged = async () =>
    (
      await h.owner.query<{ state: string }>(
        "SELECT state FROM restore_staging.upload ORDER BY 1",
      )
    ).rows.map((r) => r.state);
  const organisations = async () =>
    (await h.owner.query("SELECT name FROM organisation")).rows.map(
      (r) => r.name,
    );

  function browser() {
    const jar = new Map<string, string>();
    async function send(method: string, path: string, body?: unknown) {
      const raw = body instanceof Uint8Array;
      const res = await web.request(`http://hum.test/api/${path}`, {
        method,
        headers: {
          origin: "http://hum.test",
          "x-forwarded-for": "192.0.2.1",
          "content-type": raw ? "application/octet-stream" : "application/json",
          cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; "),
        },
        ...(method !== "GET" && {
          body: raw ? new Uint8Array(body) : JSON.stringify(body ?? {}),
        }),
      });
      for (const cookie of res.headers.getSetCookie()) {
        const [, name = "", value] = /^([^=]+)=([^;]*)/.exec(cookie) ?? [];
        if (value) jar.set(name, value);
        else jar.delete(name);
      }
      // biome-ignore lint/suspicious/noExplicitAny: each test asserts what it reads
      const answer: any = await res.json();
      return { status: res.status, body: answer };
    }
    const restore = (method: string, path: string, body?: unknown) =>
      send(method, `setup/restore/${path}`, body);
    return {
      jar,
      send,
      post: (path: string, body?: unknown) => restore("POST", path, body),
      get: (path: string) => restore("GET", path),
      async upload(zip: Buffer) {
        assert.equal((await restore("POST", "prepare")).status, 200);
        await restore("POST", "start", { size: zip.length });
        for (let at = 0; at < zip.length; at += PART)
          await restore(
            "PUT",
            `part?offset=${at}`,
            zip.subarray(at, at + PART),
          );
      },
    };
  }

  return {
    h,
    app,
    ownerUrl,
    ownerPool,
    uploads,
    jobs,
    auth,
    setup,
    runner,
    runnerAlive,
    idleRunner,
    sent,
    uploadId,
    progress,
    settled,
    job,
    staged,
    organisations,
    browser,
  };
}
export type Install = Awaited<ReturnType<typeof install>>;

export const freshSetup = (auth: Install["auth"]) =>
  auth.setup({
    organisation: { name: "Fresh Mill", units: "metric" },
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
    client: "web",
    device_id: randomUUID(),
  });
