import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { MIGRATE_LOCK } from "@hum/db";
import pg from "pg";
import {
  findPostgresBin,
  startEphemeralPostgres,
} from "../../../scripts/postgres.mjs";

const run = promisify(execFile);
const server = fileURLToPath(new URL("..", import.meta.url));
const repo = fileURLToPath(new URL("../../..", import.meta.url));

export const PASSWORD = "Glintmill red pin 2026!";
export const OWNER_PASSWORD = "owner-login-proof-3141";
const APP_PASSWORD = "app-login-proof-2718";
/** The owner's process says so once a restore can begin. */
export const READY = /ready to restore an export/;
export const ROOM = { HUM_RESTORE_DATABASE_LIMIT: "50GB" };

/** The script that makes the logins, as Compose hands it to PostgreSQL's image. */
async function initScript() {
  const compose = await readFile(
    join(repo, "deploy/self-host/compose.yml"),
    "utf8",
  );
  const found =
    /^ {2}postgres_init_roles:\n {4}content: \|\n((?: {6}.*\n|\n)+)/m.exec(
      compose,
    )?.[1];
  assert.ok(found);
  return found.replace(/^ {6}/gm, "").replaceAll("$$", "$");
}

/** A cluster made by the self-host stack's own script, with nothing in it yet. */
export async function cluster(disk = tmpdir()) {
  const made = await startEphemeralPostgres();
  const dir = await mkdtemp(join(tmpdir(), "hum-restore-stack-"));
  const url = (user: string, password: string, database = "hum") => {
    const to = new URL(made.databaseUrl);
    to.username = user;
    to.password = password;
    to.pathname = `/${database}`;
    return to.href;
  };
  const root = new pg.Pool({ connectionString: made.databaseUrl });
  const { rows } = await root.query("SHOW data_directory");
  await root.end();
  const { hostname, port } = new URL(made.databaseUrl);
  await run("sh", ["-c", await initScript()], {
    env: {
      ...process.env,
      PATH: `${findPostgresBin(true)}:${process.env.PATH}`,
      PGHOST: hostname,
      PGPORT: port,
      PGDATA: rows[0].data_directory,
      POSTGRES_USER: "postgres",
      POSTGRES_DB: "postgres",
      HUM_DB_NAME: "hum",
      HUM_OWNER_PASSWORD: OWNER_PASSWORD,
      HUM_APP_PASSWORD: APP_PASSWORD,
      HUM_RESTORE_DISK: disk,
    },
  });
  const admin = new pg.Pool({ connectionString: url("postgres", "") });
  admin.on("error", () => {});
  return {
    admin,
    dir,
    data: rows[0].data_directory as string,
    appUrl: url("hum_app", APP_PASSWORD),
    ownerUrl: url("hum_owner", OWNER_PASSWORD),
    async migrate() {
      await run(
        process.execPath,
        [join(repo, "packages/db/src/cli.ts"), "migrate"],
        {
          env: {
            ...process.env,
            DATABASE_URL: url("hum_owner", OWNER_PASSWORD),
          },
        },
      );
    },
    async close() {
      await admin.end();
      made.stop();
      await rm(dir, { recursive: true, force: true });
    },
  };
}
export type Cluster = Awaited<ReturnType<typeof cluster>>;

export type Entry = "index" | "restore-owner";

/** One of the two processes, as its own command. */
export function start(
  entry: Entry,
  databaseUrl: string,
  env: Record<string, string> = {},
) {
  const base = { ...process.env };
  delete base.NODE_TEST_CONTEXT;
  // Set by hand after `pnpm build`, to try what the image runs.
  const built = process.env.HUM_TEST_BUILT === "1";
  const child = spawn(
    process.execPath,
    [built ? `dist/${entry}.js` : `src/${entry}.ts`],
    {
      cwd: server,
      env: { ...base, PORT: "0", ...env, DATABASE_URL: databaseUrl },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let output = "";
  for (const stream of [child.stdout, child.stderr])
    stream.on("data", (chunk) => {
      output += chunk;
    });
  const exited = once(child, "exit").then(
    ([code]) => (code ?? "killed") as number | "killed",
  );
  return {
    child,
    exited,
    output: () => output,
    /** Waits for a line, and fails at once if the process ends without it. */
    async says(line: RegExp) {
      for (let tries = 0; tries < 1500; tries++) {
        const found = line.exec(output);
        if (found) return found;
        assert.ok(child.exitCode === null && !child.killed, output);
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      return assert.fail(`never said ${line}: ${output}`);
    },
    async stop(signal: NodeJS.Signals = "SIGTERM") {
      if (child.exitCode === null && child.signalCode === null)
        child.kill(signal);
      return exited;
    },
  };
}
export type Running = ReturnType<typeof start>;

export async function address(api: Running) {
  return (await api.says(/listening on (http:\S+)/))[1] ?? "";
}

/** A browser on Hum's own page: its cookies, and the origin it sends. */
export function browser(url: () => string) {
  const jar = new Map<string, string>();
  async function send(method: string, path: string, body?: unknown) {
    const raw = body instanceof Uint8Array;
    const res = await fetch(`${url()}/api/${path}`, {
      method,
      headers: {
        origin: new URL(url()).origin,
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
    const answer: unknown = await res.json();
    return { status: res.status, body: answer };
  }
  const restore = (method: string, path: string, body?: unknown) =>
    send(method, `setup/restore/${path}`, body);
  return {
    jar,
    send,
    restore,
    async upload(zip: Uint8Array) {
      assert.equal((await restore("POST", "prepare")).status, 200);
      const started = await restore("POST", "start", { size: zip.length });
      assert.equal(started.status, 200, JSON.stringify(started.body));
      for (let at = 0; at < zip.length; at += 1024 ** 2) {
        const part = zip.subarray(at, at + 1024 ** 2);
        const put = await restore("PUT", `part?offset=${at}`, part);
        assert.equal(put.status, 200);
      }
    },
    signIn: (email: string) =>
      send("POST", "auth/sign-in", {
        email,
        password: PASSWORD,
        client: "web",
        device_id: randomUUID(),
      }),
  };
}
export type Browser = ReturnType<typeof browser>;

/** The one field a test reads of an answer, which must be there. */
export function field(answer: unknown, ...path: string[]): unknown {
  return path.reduce((at: unknown, name) => {
    assert.ok(typeof at === "object" && at !== null, name);
    const found = Object.entries(at).find(([key]) => key === name);
    assert.ok(found, name);
    return found[1];
  }, answer);
}

/** A cluster with the processes a test starts on it. */
export async function stack(t: Pick<TestContext, "after">, disk?: string) {
  const c = await cluster(disk);
  const running: Running[] = [];
  t.after(async () => {
    for (const r of running) await r.stop("SIGKILL");
    await c.close();
  });
  const run = (entry: Entry, env: Record<string, string> = ROOM) => {
    const url = entry === "index" ? c.appUrl : c.ownerUrl;
    const process = start(entry, url, env);
    running.push(process);
    return process;
  };
  return { c, run };
}

export const progress = async (b: Browser) =>
  (await b.restore("GET", "progress")).body;

export async function reaches(b: Browser, state: string) {
  for (let tries = 0; tries < 600; tries++) {
    const now = await progress(b);
    if (field(now, "state") === state) return now;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return assert.fail(`never ${state}`);
}

/** Waits until a restore has begun to load. */
export async function underWay(c: Cluster) {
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

/** A server that got `zip` back through first run, and the Admin's browser. */
export async function restored(
  t: Pick<TestContext, "after">,
  zip: Uint8Array,
  personId: string,
  watch: {
    empty?: (url: string) => Promise<void>;
    loading?: (url: string) => Promise<void>;
  } = {},
) {
  const { c, run } = await stack(t);
  await c.migrate();
  await run("restore-owner").says(READY);
  const url = await address(run("index"));
  await watch.empty?.(url);
  const admin = browser(() => url);
  await admin.upload(zip);
  const check = await admin.restore("POST", "check");
  assert.equal(check.status, 200, JSON.stringify(check.body));
  const confirmed = await admin.restore("POST", "confirm", {
    person_id: personId,
    password: PASSWORD,
  });
  assert.deepEqual(confirmed.body, { state: "restoring" });
  await underWay(c);
  await watch.loading?.(url);
  await reaches(admin, "complete");
  assert.equal((await admin.restore("POST", "finish")).status, 200);
  return { c, url, admin };
}
export type Restored = Awaited<ReturnType<typeof restored>>;
