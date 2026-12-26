// Shared by the evidence stages. Disposable clusters and invented data only.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const REPO = process.env.HUM_REPO ?? "/home/user/hum";
/** This run's folder, from `mktemp -d`. Later stages are given the first one's. */
export const ROOT = process.env.HUM_EVIDENCE_ROOT ?? freshFolder("/srv/hum-1487-run");
function freshFolder(prefix) {
  const dir = execFileSync("mktemp", ["-d", `${prefix}.XXXXXX`], { encoding: "utf8" }).trim();
  execFileSync("chown", ["postgres", dir]);
  return dir;
}
const BIN = "/usr/lib/postgresql/16/bin";
const load = (p) => import(pathToFileURL(path.join(REPO, p)).href);
export const pg = (await load("packages/db/node_modules/pg/lib/index.js")).default;
export const sync = await load("packages/sync/src/index.ts");

export const say = (text = "") => console.log(text);
export const step = (text) => say(`\n=== ${text}`);
export const check = (ok, text) => {
  say(`${ok ? "PASS" : "FAIL"} ${text}`);
  if (!ok) process.exitCode = 1;
};

const asPostgres = (args) =>
  execFileSync("runuser", ["-u", "postgres", "--", ...args], {
    encoding: "utf8",
    cwd: "/",
    stdio: ["ignore", "pipe", "pipe"],
  });

/** What deploy/self-host/compose.yml runs when its PostgreSQL first starts. */
const ROLES = `
CREATE ROLE hum_owner LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD 'owner';
CREATE ROLE hum_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD 'app';
CREATE DATABASE hum OWNER hum_owner;
\\connect hum
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO hum_owner;
GRANT USAGE ON SCHEMA public TO hum_app;
ALTER DEFAULT PRIVILEGES FOR ROLE hum_owner IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE ON TABLES TO hum_app;
ALTER DEFAULT PRIVILEGES FOR ROLE hum_owner IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO hum_app;
`;

export function cluster(name, port) {
  let data = null;
  const env = { ...process.env, PGHOST: "127.0.0.1", PGPORT: String(port) };
  delete env.DATABASE_URL;
  const launch = () =>
    asPostgres([`${BIN}/pg_ctl`, "-D", data, "-w", "-l", `${data}/server.log`, "-o", `-p ${port} -c listen_addresses=127.0.0.1 -c unix_socket_directories=''`, "start"]);
  const url = (role) => `postgres://${role}:x@127.0.0.1:${port}/hum`;
  /** Runs a PostgreSQL client and prints the command and its raw output. */
  const run = (tool, args, { stdin, stdout, quiet } = {}) => {
    if (!quiet)
      say(
        `[${name}:${port}] $ ${[tool, ...args].join(" ")}${stdin ? ` < ${path.basename(stdin)}` : ""}${stdout ? ` > ${path.basename(stdout)}` : ""}`,
      );
    const input = stdin ? fs.openSync(stdin) : "ignore";
    const output = stdout ? fs.openSync(stdout, "w") : "pipe";
    const res = spawnSync(path.join(BIN, tool), args, {
      env,
      stdio: [input, output, "pipe"],
      maxBuffer: 1 << 30,
    });
    if (stdin) fs.closeSync(input);
    if (stdout) fs.closeSync(output);
    const err = res.stderr.toString().trim();
    if (err) say(err);
    if (!quiet) say(`exit ${res.status}`);
    return { status: res.status, out: res.stdout?.toString() ?? "", err };
  };
  return {
    name,
    port,
    url,
    run,
    start() {
      if (data) stopCluster(data);
      // A new folder each time; the old one stays where it is.
      data = freshFolder(path.join(ROOT, name));
      fs.writeFileSync(path.join(ROOT, `${name}.path`), data);
      asPostgres([`${BIN}/initdb`, "-D", data, "-U", "postgres", "-A", "trust", "--locale=C", "-E", "UTF8"]);
      launch();
      execFileSync(`${BIN}/psql`, ["-Xq", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "postgres"], { env, input: ROLES });
      const id = run("psql", ["-XAt", "-U", "postgres", "-d", "hum", "-c", "SELECT 'system identifier '||system_identifier||', '||version() FROM pg_control_system()"], { quiet: true });
      say(`[${name}:${port}] new cluster, ${id.out.trim()}`);
    },
    stop: () => stopCluster(data),
    /** Starts a cluster an earlier stage left stopped. */
    resume() {
      data = fs.readFileSync(path.join(ROOT, `${name}.path`), "utf8");
      launch();
      say(`[${name}:${port}] started again: ${data}`);
    },
    /** Hum's own migrate command, as hum_owner. */
    migrate() {
      say(`[${name}:${port}] $ DATABASE_URL=hum_owner@... node packages/db/src/cli.ts migrate`);
      const res = spawnSync("node", ["packages/db/src/cli.ts", "migrate"], {
        cwd: REPO,
        env: { ...process.env, DATABASE_URL: url("hum_owner") },
        encoding: "utf8",
      });
      const text = (res.stdout + res.stderr).trim();
      const files = text.match(/\S+\.sql/g) ?? [];
      say(files.length > 5 ? `Applied ${files.length} migrations, the last ${files.at(-1)}` : text);
      if (res.status !== 0) throw new Error("migrate failed");
    },
    async query(sql, params, role = "postgres") {
      const client = new pg.Client({ connectionString: url(role) });
      await client.connect();
      try {
        return await client.query(sql, params);
      } finally {
        await client.end();
      }
    },
    connect: async (role = "postgres") => {
      const client = new pg.Client({ connectionString: url(role) });
      await client.connect();
      return client;
    },
  };
}

function stopCluster(data) {
  if (fs.existsSync(path.join(data, "postmaster.pid")))
    asPostgres([`${BIN}/pg_ctl`, "-D", data, "-m", "fast", "-w", "stop"]);
}

/** Hum's server from source, as the restricted hum_app role. */
export async function startServer(db, port) {
  const child = spawn("node", ["apps/server/src/index.ts"], {
    cwd: REPO,
    env: {
      ...process.env,
      DATABASE_URL: db.url("hum_app"),
      PORT: String(port),
      HUM_DEV_FAKE_AI: "1",
      HUM_DEV_FAKE_AI_DELAY_MS: "10",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  child.stdout.on("data", (d) => (log += d));
  child.stderr.on("data", (d) => (log += d));
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; ; i++) {
    const ok = await fetch(`${base}/health`).then((r) => r.ok, () => false);
    if (ok) break;
    if (i > 100 || child.exitCode !== null) throw new Error(`server: ${log}`);
    await new Promise((r) => setTimeout(r, 100));
  }
  say(`Hum server on ${base}, database login hum_app`);
  const tokens = new Map();
  const send = async (method, at, body, token, headers = {}) => {
    const raw = body instanceof Uint8Array;
    const res = await fetch(base + at, {
      method,
      headers: {
        "content-type": raw ? "application/octet-stream" : "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
  return {
    base,
    log: () => log,
    /** One API call as a sample person; prints it, and throws if refused. */
    async api(who, method, at, body, headers) {
      if (!tokens.has(who)) {
        const res = await send("POST", "/api/auth/sign-in", {
          email: `${who}@example.test`,
          password: "sample dev password 155",
          client: "phone",
          device_id: crypto.randomUUID(),
        });
        if (!res.body?.token) throw new Error(`sign-in ${who}: ${JSON.stringify(res)}`);
        tokens.set(who, res.body.token);
      }
      const res = await send(method, at, body, tokens.get(who), headers);
      say(`${who}: ${method} ${at} -> ${res.status}`);
      if (res.status >= 300) throw new Error(JSON.stringify(res.body));
      return res.body;
    },
    async stop() {
      const gone = new Promise((r) => child.once("exit", r));
      child.kill("SIGTERM");
      await gone;
    },
  };
}

/** Every table's row count and a hash of all its rows; every sequence's value. */
export async function snapshot(db) {
  const client = await db.connect();
  const out = {};
  try {
    await client.query("SET TimeZone = 'UTC'");
    const { rows } = await client.query(
      `SELECT relname, relkind::text AS kind FROM pg_class
       WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'S') ORDER BY 1`,
    );
    for (const { relname, kind } of rows) {
      const res = await client.query(
        kind === "S"
          ? `SELECT last_value || ' ' || is_called AS row FROM public.${relname}`
          : `SELECT t::text AS row FROM public.${relname} t ORDER BY 1`,
      );
      const hash = createHash("sha256");
      for (const { row } of res.rows) hash.update(`${row}\n`);
      out[`${kind === "S" ? "sequence" : "table"} ${relname}`] = {
        rows: res.rowCount,
        sha256: hash.digest("hex").slice(0, 16),
        ...(relname === "schema_migration" ? { names: (await client.query("SELECT name FROM schema_migration ORDER BY 1")).rows.map((r) => r.name) } : {}),
      };
    }
  } finally {
    await client.end();
  }
  return out;
}

/** Compares two snapshots; `apart` names what may differ. */
export function compare(source, restored, apart) {
  const names = [...new Set([...Object.keys(source), ...Object.keys(restored)])];
  const differ = names.filter((n) => source[n]?.sha256 !== restored[n]?.sha256);
  const filled = names.filter((n) => n.startsWith("table") && source[n]?.rows > 0);
  const total = filled.reduce((sum, n) => sum + source[n].rows, 0);
  say(`${names.length} tables and sequences compared; ${filled.length} tables hold ${total} rows`);
  for (const n of filled) say(`  ${n}: ${source[n].rows} rows, ${source[n].sha256} -> ${restored[n]?.rows} rows, ${restored[n]?.sha256}`);
  check(
    JSON.stringify(differ.sort()) === JSON.stringify([...apart].sort()),
    `only these differ from the source: ${JSON.stringify(differ)}`,
  );
}

export const ROTATE = `DO $body$
BEGIN
  UPDATE sync_epoch SET id = gen_random_uuid();
  IF (SELECT count(*) FROM sync_epoch) <> 1 THEN
    RAISE EXCEPTION 'Expected one sync identity';
  END IF;
END;
$body$;`;

/** The README's guard: the target holds no tables. */
export function assertEmpty(db) {
  const res = db.run("psql", ["-XAt", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "hum", "-c",
    "SELECT count(*) FROM pg_tables WHERE schemaname NOT IN ('pg_catalog', 'information_schema')"], { quiet: true });
  check(res.out.trim() === "0", `[${db.name}] the target database has no tables`);
}

/**
 * The schema as pg_dump writes it, without its random per-run tokens. CHECK
 * lines are read without parentheses: PostgreSQL prints (a AND b) AND c as
 * a AND b AND c once a dump has been loaded, on any restore.
 */
export function schema(db) {
  const res = db.run("pg_dump", ["-U", "postgres", "--schema-only", "-d", "hum"], { quiet: true });
  if (res.status !== 0) throw new Error(res.err);
  return res.out.replace(/^\\(un)?restrict .*$/gm, "").replace(/^.*\bCHECK\b.*$/gm, (line) => line.replace(/[()]/g, ""));
}

/** README steps after the restore: migrate, then a new sync identity. Rows are compared after each. */
export async function finish(source, db, added) {
  db.migrate();
  const migrated = await snapshot(db);
  compare(source, migrated, added.length ? ["table schema_migration"] : []);
  const names = (s) => s["table schema_migration"].names;
  check(JSON.stringify(names(migrated).filter((n) => !names(source).includes(n))) === JSON.stringify(added), `migrations added after the restore: ${JSON.stringify(added)}`);
  const state = async () => ({
    epoch: (await db.query("SELECT id, base_seq FROM sync_epoch")).rows,
    era: (await db.query("SELECT last_seq FROM sync_era ORDER BY 1")).rows.map((r) => r.last_seq),
    seq: (await db.query("SELECT last_value FROM hum_sync_seq")).rows[0].last_value,
  });
  const before = await state();
  const res = db.run("psql", ["-X", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "hum", "-c", ROTATE]);
  if (res.status !== 0) throw new Error("rotate failed");
  const rotated = await state();
  const now = await snapshot(db);
  const differ = Object.keys(now).filter((n) => now[n].sha256 !== migrated[n].sha256);
  check(JSON.stringify(differ.sort()) === JSON.stringify(["table sync_epoch", "table sync_era"]), `the new sync identity changed only ${JSON.stringify(differ)}`);
  say(`  before: ${JSON.stringify(before)}\n  after:  ${JSON.stringify(rotated)}`);
  check(rotated.epoch[0].id !== before.epoch[0].id && rotated.epoch[0].base_seq === before.seq, "sync_epoch: new id, base_seq is the last sync_seq given out");
  check(JSON.stringify(rotated.era) === JSON.stringify([...before.era, before.seq]), "sync_era: every earlier row kept, one added for this restore");
}
