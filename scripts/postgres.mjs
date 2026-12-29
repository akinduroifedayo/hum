import { execFileSync, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { teardownCluster } from "./postgres-teardown.mjs";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const devDataDir = path.join(repoRoot, ".hum", "pgdata");
const devLogFile = path.join(repoRoot, ".hum", "postgres.log");
const devDatabase = "hum_dev";
const devOwner = "hum_owner";
const pgEnv = { ...process.env, LC_ALL: "C", LANG: "C" };

/** @typedef {{ binDir: string, dataDir: string }} Cluster */

/**
 * @typedef {object} RunningPostgres
 * @property {string} databaseUrl
 * @property {"env" | "local" | "docker" | "ephemeral"} source
 * @property {() => void} stop Stops Postgres only if this process started it.
 * @property {string} [ownerUrl] The database's owner, in a cluster this checkout made for restores.
 * @property {string} [diskDir] A folder on the disk of that cluster.
 */

/**
 * @param {boolean} [throwaway] Search Ubuntu's versioned install for restore
 * tests that need isolated clusters even when CI provides DATABASE_URL.
 * Keep dev's choice of a local cluster or Docker unchanged.
 * @returns {string | null}
 */
export function findPostgresBin(throwaway = false) {
  const candidates = [
    process.env.HUM_PG_BIN,
    "/opt/homebrew/opt/postgresql@16/bin",
    "/opt/homebrew/opt/postgresql@17/bin",
    "/opt/homebrew/bin",
    "/usr/local/bin",
    "/usr/bin",
    ...(throwaway
      ? ["/usr/lib/postgresql/16/bin", "/usr/lib/postgresql/17/bin"]
      : []),
  ];
  for (const dir of candidates) {
    if (
      dir &&
      fs.existsSync(path.join(dir, "initdb")) &&
      fs.existsSync(path.join(dir, "pg_ctl"))
    ) {
      return dir;
    }
  }
  return null;
}

/** @param {string} databaseUrl */
export async function isReachable(databaseUrl) {
  const client = new pg.Client({
    connectionString: databaseUrl,
    connectionTimeoutMillis: 2000,
  });
  try {
    await client.connect();
    await client.query("SELECT 1");
    return true;
  } catch {
    return false;
  } finally {
    await client.end().catch(() => {});
  }
}

/**
 * Database for `pnpm dev`: DATABASE_URL if reachable, else a repo-local
 * cluster in .hum/pgdata, else the docker compose service.
 * @param {(cluster: Cluster, stop: () => void) => void} onStart Called just before a repo-local cluster starts.
 * @returns {Promise<RunningPostgres>}
 */
export async function ensureDevPostgres(onStart) {
  const envUrl = process.env.DATABASE_URL;
  if (envUrl) {
    if (await isReachable(envUrl)) {
      return { databaseUrl: envUrl, source: "env", stop: () => {} };
    }
    console.warn(
      "DATABASE_URL is set but unreachable; starting a local cluster instead.",
    );
  }

  const port = Number(process.env.HUM_PG_PORT ?? 54329);
  const binDir = findPostgresBin();
  if (binDir) return startLocalDevCluster(binDir, port, onStart);
  if (dockerAvailable()) return startDockerPostgres(port);

  throw new Error(
    "No PostgreSQL found. Install it (brew install postgresql@16), start Docker, or set DATABASE_URL.",
  );
}

/**
 * Throwaway cluster in a temp dir on a free port, removed on stop.
 * @returns {Promise<RunningPostgres>}
 */
export async function startEphemeralPostgres() {
  const binDir = findPostgresBin(true);
  if (!binDir) {
    throw new Error(
      "PostgreSQL binaries (initdb, pg_ctl) not found. Install postgresql@16 or set DATABASE_URL.",
    );
  }
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-pg-"));
  const dataDir = path.join(rootDir, "data");
  const port = await getFreePort();

  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    process.removeListener("exit", stop);
    teardownCluster(binDir, rootDir);
  };
  process.once("exit", stop);
  spawn(
    process.execPath,
    [
      path.join(repoRoot, "scripts", "postgres-watchdog.mjs"),
      "--detach",
      String(process.pid),
      binDir,
      rootDir,
    ],
    { detached: true, stdio: "ignore" },
  ).unref();

  try {
    initCluster(binDir, dataDir, "postgres");
    startCluster(binDir, dataDir, port, path.join(rootDir, "postgres.log"));
    await ensureDatabase(
      `postgres://postgres@127.0.0.1:${port}/postgres`,
      "hum_test",
    );
  } catch (err) {
    stop();
    throw err;
  }
  return {
    databaseUrl: `postgres://postgres@127.0.0.1:${port}/hum_test`,
    source: "ephemeral",
    stop,
  };
}

/**
 * @param {string} binDir
 * @param {number} requestedPort
 * @param {(cluster: Cluster, stop: () => void) => void} onStart
 * @returns {Promise<RunningPostgres>}
 */
async function startLocalDevCluster(binDir, requestedPort, onStart) {
  if (!fs.existsSync(path.join(devDataDir, "PG_VERSION"))) {
    // initdb into a scratch dir and rename, so an interrupted init never
    // leaves a half-built cluster where the next run would try to use it.
    const scratch = `${devDataDir}.init-${process.pid}`;
    fs.rmSync(devDataDir, { recursive: true, force: true });
    fs.rmSync(scratch, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(devDataDir), { recursive: true });
    initCluster(binDir, scratch, "hum");
    fs.renameSync(scratch, devDataDir);
  }

  const alreadyRunning = clusterRunning(binDir, devDataDir);
  const port = alreadyRunning ? runningClusterPort(devDataDir) : requestedPort;
  const stop = alreadyRunning
    ? () => {}
    : () => {
        stopCluster(binDir, devDataDir, "fast");
      };
  if (!alreadyRunning) {
    onStart({ binDir, dataDir: devDataDir }, stop);
    startCluster(binDir, devDataDir, port, devLogFile);
  }
  const databaseUrl = `postgres://hum@127.0.0.1:${port}/${devDatabase}`;
  let owned;
  try {
    owned = await ensureDevDatabase(databaseUrl, devDataDir);
  } catch (err) {
    stop();
    throw err;
  }
  return {
    databaseUrl,
    source: "local",
    stop,
    ...(owned && {
      ownerUrl: `postgres://${devOwner}@127.0.0.1:${port}/${devDatabase}`,
      diskDir: path.dirname(devDataDir),
    }),
  };
}

/**
 * Makes the database and its two logins as `deploy/self-host/compose.yml` does,
 * since a restore (`apps/server/src/restore-stage.ts`) runs in no other kind.
 * One that an older checkout made keeps its owner, and has no restore.
 * @param {string} databaseUrl
 * @param {string} dataDir
 * @returns {Promise<boolean>} Whether the database can take a restore.
 */
export async function ensureDevDatabase(databaseUrl, dataDir) {
  const adminUrl = new URL(databaseUrl);
  adminUrl.pathname = "/postgres";
  const admin = new pg.Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  try {
    const { rows } = await admin.query(
      "SELECT pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname = $1",
      [devDatabase],
    );
    if (rows[0] && rows[0].owner !== devOwner) return false;
    for (const role of [devOwner, "hum_app"])
      if (
        !(await admin.query("SELECT FROM pg_roles WHERE rolname = $1", [role]))
          .rowCount
      )
        await admin.query(
          `CREATE ROLE ${role} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE`,
        );
    if (!rows[0])
      await admin.query(`CREATE DATABASE ${devDatabase} OWNER ${devOwner}`);
  } finally {
    await admin.end();
  }
  const devices = [dataDir, path.join(dataDir, "pg_wal")].map(
    (dir) => fs.statSync(dir, { bigint: true }).dev,
  );
  const db = new pg.Client({ connectionString: databaseUrl });
  await db.connect();
  try {
    await db.query(`
      REVOKE CREATE ON SCHEMA public FROM PUBLIC;
      GRANT USAGE, CREATE ON SCHEMA public TO ${devOwner};
      GRANT USAGE ON SCHEMA public TO hum_app;
      ALTER DEFAULT PRIVILEGES FOR ROLE ${devOwner} IN SCHEMA public
        GRANT SELECT, INSERT, UPDATE ON TABLES TO hum_app;
      ALTER DEFAULT PRIVILEGES FOR ROLE ${devOwner} IN SCHEMA public
        GRANT USAGE, SELECT ON SEQUENCES TO hum_app;
      ALTER DATABASE ${devDatabase}
        SET hum.restore_disk = '${devices[0] === devices[1] ? devices[0] : ""}';
    `);
  } finally {
    await db.end();
  }
  return true;
}

/**
 * @param {number} port
 * @returns {RunningPostgres}
 */
function startDockerPostgres(port) {
  const compose = (/** @type {string[]} */ ...args) =>
    execFileSync("docker", ["compose", ...args], {
      cwd: repoRoot,
      env: { ...process.env, HUM_PG_PORT: String(port) },
      encoding: "utf8",
    });
  const alreadyRunning =
    compose("ps", "--status", "running", "-q", "postgres").trim() !== "";
  if (!alreadyRunning) compose("up", "-d", "--wait", "postgres");
  return {
    databaseUrl: `postgres://hum:hum@127.0.0.1:${port}/${devDatabase}`,
    source: "docker",
    stop: alreadyRunning ? () => {} : () => compose("stop", "postgres"),
  };
}

function dockerAvailable() {
  return spawnSync("docker", ["info"], { stdio: "ignore" }).status === 0;
}

/**
 * @param {string} binDir
 * @param {string} dataDir
 * @param {string} superuser
 */
function initCluster(binDir, dataDir, superuser) {
  execFileSync(
    path.join(binDir, "initdb"),
    [
      "-D",
      dataDir,
      "-U",
      superuser,
      "--auth=trust",
      "--no-locale",
      "-E",
      "UTF8",
    ],
    { stdio: "pipe", env: pgEnv },
  );
}

/**
 * Listens on 127.0.0.1 only. Unix sockets are off because a socket path
 * inside a deep checkout can exceed the OS path limit.
 * @param {string} binDir
 * @param {string} dataDir
 * @param {number} port
 * @param {string} logFile
 */
function startCluster(binDir, dataDir, port, logFile) {
  execFileSync(
    path.join(binDir, "pg_ctl"),
    [
      "-D",
      dataDir,
      "-l",
      logFile,
      "-w",
      "-t",
      "30",
      "-o",
      `-p ${port} -h 127.0.0.1 -k ''`,
      "start",
    ],
    { stdio: "pipe", env: pgEnv },
  );
}

/**
 * @param {string} binDir
 * @param {string} dataDir
 * @param {"fast" | "immediate"} mode
 * @returns {boolean} False if there was nothing to stop.
 */
export function stopCluster(binDir, dataDir, mode) {
  try {
    execFileSync(
      path.join(binDir, "pg_ctl"),
      ["-D", dataDir, "-m", mode, "-w", "stop"],
      {
        stdio: "pipe",
        env: pgEnv,
      },
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * @param {string} binDir
 * @param {string} dataDir
 */
function clusterRunning(binDir, dataDir) {
  return (
    spawnSync(path.join(binDir, "pg_ctl"), ["-D", dataDir, "status"], {
      stdio: "ignore",
      env: pgEnv,
    }).status === 0
  );
}

/** @param {string} dataDir */
function runningClusterPort(dataDir) {
  // Line 4 of postmaster.pid is the port the running server listens on.
  const lines = fs
    .readFileSync(path.join(dataDir, "postmaster.pid"), "utf8")
    .split("\n");
  return Number(lines[3]);
}

/**
 * @param {string} adminUrl
 * @param {string} name
 */
async function ensureDatabase(adminUrl, name) {
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    const existing = await client.query(
      "SELECT 1 FROM pg_database WHERE datname = $1",
      [name],
    );
    if (existing.rowCount === 0)
      await client.query(`CREATE DATABASE "${name}"`);
  } finally {
    await client.end();
  }
}

/**
 * Creates or updates `role` as the login the server runs as: no superuser,
 * owns nothing, SELECT, INSERT and UPDATE on every table and USAGE on every
 * sequence in the migrated database at `adminUrl`. Safe to run again after
 * each migration, so new tables get their grants.
 * @param {string} adminUrl
 * @param {string} role
 * @param {string} password
 */
export async function ensureAppLogin(adminUrl, role, password) {
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    const name = client.escapeIdentifier(role);
    const existing = await client.query(
      "SELECT 1 FROM pg_roles WHERE rolname = $1",
      [role],
    );
    await client.query(
      `${existing.rowCount === 0 ? "CREATE" : "ALTER"} ROLE ${name}
         LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
         PASSWORD ${client.escapeLiteral(password)}`,
    );
    await client.query(`
      GRANT USAGE ON SCHEMA public TO ${name};
      GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO ${name};
      GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${name};
      ALTER DEFAULT PRIVILEGES IN SCHEMA public
        GRANT SELECT, INSERT, UPDATE ON TABLES TO ${name};
      ALTER DEFAULT PRIVILEGES IN SCHEMA public
        GRANT USAGE, SELECT ON SEQUENCES TO ${name};
    `);
  } finally {
    await client.end();
  }
}

/** @returns {Promise<number>} */
function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      srv.close(() => {
        if (addr && typeof addr === "object") resolve(addr.port);
        else reject(new Error("Could not allocate a free port"));
      });
    });
  });
}
