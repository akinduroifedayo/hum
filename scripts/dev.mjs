// One command for local development: Postgres, @hum/server and @hum/web, with
// the process that restores an export when the database here can take one.
// `--check` (or HUM_DEV_EXIT_AFTER_READY=1) verifies everything answers, then exits.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const checkOnly =
  process.argv.includes("--check") ||
  process.env.HUM_DEV_EXIT_AFTER_READY === "1";
const serverPort = process.env.HUM_SERVER_PORT ?? "4000";
const webPort = process.env.HUM_WEB_PORT ?? "5173";
const serverUrl = `http://127.0.0.1:${serverPort}`;
const webUrl = `http://127.0.0.1:${webPort}`;

if (!fs.existsSync(path.join(repoRoot, "node_modules"))) {
  console.log("[dev] node_modules missing, running pnpm install");
  const install = spawnSync("pnpm", ["install"], {
    cwd: repoRoot,
    stdio: "inherit",
  });
  if (install.status !== 0) process.exit(install.status ?? 1);
}

// postgres.mjs imports pg, which only exists after install.
const { ensureAppLogin, ensureDevPostgres } = await import("./postgres.mjs");
const { startDevWatchdog } = await import("./dev-watchdog.mjs");
const watchdog = startDevWatchdog();

const appLogin = "hum_app";
const devAppPassword = "hum_app_dev_only";

/** @type {{ name: string, child: import("node:child_process").ChildProcess }[]} */
const children = [];
/** @type {() => void} */
let stopPostgres = () => {};
let shuttingDown = false;

/** @param {number} code */
async function shutdown(code) {
  if (shuttingDown) return;
  shuttingDown = true;
  await Promise.all(children.map(({ child }) => stopChild(child)));
  stopPostgres();
  watchdog({ done: true });
  console.log("[dev] stopped");
  process.exit(code);
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));
// A launcher that sets this holds stdin open, so its death stops this too.
if (process.env.HUM_DEV_STOP_WITH_STDIN === "1") {
  process.stdout.on("error", () => {});
  process.stderr.on("error", () => {});
  process.stdin.on("end", () => shutdown(0)).resume();
}

try {
  const postgres = await ensureDevPostgres((cluster, stop) => {
    stopPostgres = stop;
    watchdog(cluster);
  });
  stopPostgres = postgres.stop;
  console.log(`[dev] postgres (${postgres.source}) at ${postgres.databaseUrl}`);

  // A fresh database lands on first run in the web app.
  const migrate = spawnSync("pnpm", ["db:migrate"], {
    cwd: repoRoot,
    env: {
      ...process.env,
      DATABASE_URL: postgres.ownerUrl ?? postgres.databaseUrl,
    },
    stdio: "inherit",
  });
  if (migrate.status !== 0) throw new Error("database migration failed");

  // One with an owner of its own came with this login and its grants.
  if (!postgres.ownerUrl)
    await ensureAppLogin(postgres.databaseUrl, appLogin, devAppPassword).catch(
      (err) => {
        throw new Error(
          `could not set up the ${appLogin} login the server runs as (${err.message}). DATABASE_URL must be a login that can create roles and grant on the tables.`,
        );
      },
    );
  const appUrl = new URL(postgres.databaseUrl);
  appUrl.username = appLogin;
  appUrl.password = devAppPassword;

  const disk = postgres.diskDir && { HUM_RESTORE_DISK: postgres.diskDir };
  start("server", ["--filter", "@hum/server", "dev"], {
    DATABASE_URL: appUrl.toString(),
    PORT: serverPort,
    ...disk,
  });
  if (postgres.ownerUrl)
    start(
      "restore",
      "--filter @hum/server exec node --watch src/restore-owner.ts".split(" "),
      { DATABASE_URL: postgres.ownerUrl, ...disk },
    );
  start("web", ["--filter", "@hum/web", "dev"], {
    HUM_SERVER_PORT: serverPort,
    HUM_WEB_PORT: webPort,
  });

  await Promise.all([waitFor(`${serverUrl}/health`), waitFor(webUrl)]);
  const health = await (await fetch(`${webUrl}/api/health`)).json();

  console.log(`
  Hum is running
    Web       ${webUrl}
    Server    ${serverUrl}/health
    Database  ${health.database}${health.postgresVersion ? ` (${health.postgresVersion.split(" ").slice(0, 2).join(" ")})` : ""}
  Phone app: pnpm dev:mobile in another terminal. Ctrl+C stops everything.
`);

  if (checkOnly) {
    const webRes = await fetch(webUrl);
    const healthy =
      health.ok === true &&
      health.database === "reachable" &&
      webRes.status === 200;
    console.log(
      `[dev] check ${healthy ? "passed" : "failed"}: web HTTP ${webRes.status}, /api/health ok=${health.ok}`,
    );
    await shutdown(healthy ? 0 : 1);
  }
} catch (err) {
  console.error(`[dev] ${err instanceof Error ? err.message : err}`);
  await shutdown(1);
}

/**
 * @param {string} name
 * @param {string[]} args
 * @param {Record<string, string>} env
 */
function start(name, args, env) {
  // Own process group, so shutdown reaches pnpm and the node process under it.
  const child = spawn("pnpm", args, {
    cwd: repoRoot,
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
  });
  const prefix = `[${name}] `;
  for (const stream of [child.stdout, child.stderr]) {
    let pending = "";
    stream.on("data", (chunk) => {
      // pnpm reports the SIGTERM we send as a failed run; that noise isn't news.
      if (shuttingDown) return;
      const lines = (pending + chunk).split("\n");
      pending = lines.pop() ?? "";
      for (const line of lines) console.log(prefix + line);
    });
  }
  child.on("exit", (code, signal) => {
    if (shuttingDown) return;
    console.error(`[dev] ${name} exited (${signal ?? code}), stopping`);
    shutdown(1);
  });
  children.push({ name, child });
  if (child.pid) watchdog({ group: child.pid });
}

/** @param {import("node:child_process").ChildProcess} child */
function stopChild(child) {
  if (child.exitCode !== null || child.signalCode !== null || !child.pid)
    return Promise.resolve();
  const pid = child.pid;
  return new Promise((resolve) => {
    const forceKill = setTimeout(() => signalGroup(pid, "SIGKILL"), 5000);
    child.once("exit", () => {
      clearTimeout(forceKill);
      resolve(undefined);
    });
    signalGroup(pid, "SIGTERM");
  });
}

/**
 * @param {number} pid
 * @param {NodeJS.Signals} signal
 */
function signalGroup(pid, signal) {
  try {
    process.kill(-pid, signal);
  } catch {
    // Group already gone.
  }
}

/** @param {string} url */
async function waitFor(url, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      await fetch(url);
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  throw new Error(`${url} did not answer within ${timeoutMs / 1000}s`);
}
