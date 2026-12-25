#!/usr/bin/env node
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import path from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const SCHEMA = "hum-verify-run/1";
const CHECKOUT = path.resolve(
  path.dirname(fs.realpathSync(fileURLToPath(import.meta.url))),
  "../../../..",
);
const PG_DATA = path.join(CHECKOUT, ".hum", "pgdata");
const DEV_SCRIPT = "scripts/dev.mjs"; // The package.json dev entry; no extra pnpm parent to signal.
const PORT_NAMES = ["web", "server", "postgres"];
const FIXTURE = {
  organisation: "Northfield Foods",
  site: "Dallas Plant 02",
  siteCode: "D02",
  locations: ["Packaging Hall", "Line 3", "Dock 1"],
  assets: [
    "Drive Motor M-304",
    "Cooling Fan F-304",
    "Palletizer PZ-1",
    "Dock Leveller DL-1",
  ],
  people: 5,
  subTypes: 8,
  passwordSource: "scripts/dev-fixture.mjs (const password)",
};

try {
  const [command, ...args] = process.argv.slice(2);
  const options = {
    evidence: { type: "string" },
    ...(command === "start"
      ? {
          "web-port": { type: "string" },
          "server-port": { type: "string" },
          "pg-port": { type: "string" },
        }
      : { ios: { type: "boolean" }, android: { type: "boolean" } }),
  };
  if (command !== "start" && command !== "doctor")
    throw new Error(
      "usage: hum-verify.mjs <start|doctor> --evidence <dir> [options]; see SKILL.md",
    );
  const { values } = parseArgs({ args, options });
  const evidence = evidenceOf(values.evidence);
  if (command === "start") await start(evidence, values);
  else await doctor(evidence, values);
} catch (error) {
  console.error(`[verify] ${error.message}`);
  process.exitCode = 1;
}

async function start(evidence, options) {
  const ports = {
    web: Number(options["web-port"]),
    server: Number(options["server-port"]),
    postgres: Number(options["pg-port"]),
  };
  validatePorts(ports);
  const source = sourceOf(CHECKOUT);
  const pnpm = pnpmVersion(CHECKOUT);
  const problems = toolingProblems(CHECKOUT, pnpm);
  const humDir = path.dirname(PG_DATA);
  if (fs.lstatSync(humDir, { throwIfNoEntry: false }))
    problems.push(`${humDir} already exists. Use a fresh scratch checkout.`);
  if (fs.lstatSync(evidence, { throwIfNoEntry: false }))
    problems.push(
      `--evidence ${evidence} already exists. Choose a new directory.`,
    );
  for (const [name, port] of Object.entries(ports)) {
    if (await portBusy(port)) problems.push(`${name} port ${port} is in use`);
  }
  if (process.getuid?.() === 0)
    problems.push(
      "PostgreSQL won't start as root. Run as a user that owns the checkout.",
    );
  if (problems.length) throw new Error(problems.join("\n"));

  const launcher = processInfo(process.pid);
  if (!launcher)
    throw new Error("cannot identify the foreground launcher via ps");
  const fixtureSecret = fixturePassword(CHECKOUT);
  if (!fixtureSecret)
    throw new Error(
      `cannot identify fixture password for log redaction in ${FIXTURE.passwordSource}`,
    );

  fs.mkdirSync(path.dirname(evidence), { recursive: true });
  fs.mkdirSync(evidence);
  fs.mkdirSync(humDir);
  const logs = path.join(evidence, "logs");
  fs.mkdirSync(logs);
  const receiptPath = path.join(evidence, "run.json");
  const endpoints = endpointsFor(ports);
  const receipt = {
    schema: SCHEMA,
    state: "starting",
    source,
    launcher: { ...launcher, node: process.version, pnpm },
    dev: null,
    endpoints,
    owned: null,
    fixture: { ready: false },
    evidence: {
      dir: evidence,
      receipt: receiptPath,
      logs: Object.fromEntries(
        ["install", "dev", "fixture"].map((name) => [
          name,
          path.join(logs, `${name}.log`),
        ]),
      ),
    },
    stopped: null,
    error: null,
  };
  const save = () => {
    const temporary = `${receiptPath}.tmp`;
    fs.writeFileSync(temporary, `${JSON.stringify(receipt, null, 2)}\n`, {
      flag: "wx",
    });
    fs.renameSync(temporary, receiptPath);
  };
  save();

  const env = { ...process.env };
  for (const key of [
    "DATABASE_URL",
    "PORT",
    "HOST",
    "HUM_URL",
    "HUM_DEV_EXIT_AFTER_READY",
  ])
    delete env[key];
  Object.assign(env, {
    HUM_WEB_PORT: String(ports.web),
    HUM_SERVER_PORT: String(ports.server),
    HUM_PG_PORT: String(ports.postgres),
  });

  let dev;
  let devClosed;
  let postgresRegistered = false;
  let stopReason;
  const interrupted = new AbortController();
  function stop(signal) {
    stopReason ??= signal;
    interrupted.abort();
  }
  const onInt = () => stop("SIGINT");
  const onTerm = () => stop("SIGTERM");
  process.on("SIGINT", onInt);
  process.on("SIGTERM", onTerm);
  try {
    console.log("[verify] pnpm install --frozen-lockfile");
    await runPnpm(
      ["install", "--frozen-lockfile"],
      env,
      receipt.evidence.logs.install,
      interrupted.signal,
      600_000,
    );
    if (stopReason) return;

    console.log(
      `[verify] starting pnpm dev (logs: ${receipt.evidence.logs.dev})`,
    );
    const log = fs.createWriteStream(receipt.evidence.logs.dev);
    log.on("error", (err) => {
      receipt.error ??= `cannot write dev log: ${err.message}`;
    });
    // dev.mjs stops when this launcher's end of its stdin closes, so killing
    // the launcher leaves nothing running.
    dev = spawn(process.execPath, [DEV_SCRIPT], {
      cwd: CHECKOUT,
      env: { ...env, HUM_DEV_STOP_WITH_STDIN: "1" },
      stdio: ["pipe", "pipe", "pipe"],
      detached: true,
    });
    dev.on("error", (err) => {
      receipt.error ??= `cannot start pnpm dev: ${err.message}`;
    });
    devClosed = new Promise((resolve) =>
      dev.once("close", (code, signal) => {
        log.end();
        resolve(signal ?? code);
      }),
    );
    dev.stdout.pipe(log, { end: false });
    dev.stderr.pipe(log, { end: false });
    createInterface({ input: dev.stdout }).on("line", (line) => {
      if (line.startsWith("[dev] postgres (local) at "))
        postgresRegistered = true;
    });

    receipt.owned = await waitUntil(
      async () => {
        const owned = ownedProcesses(ports, dev.pid);
        if (
          owned &&
          (await healthOf(endpoints.api)).ok &&
          (await statusOf(endpoints.web)) === 200
        )
          return owned;
      },
      300_000,
      () => stopReason || !running(dev) || receipt.error,
    );
    if (stopReason) return;
    if (receipt.error) throw new Error(receipt.error);
    if (!running(dev)) throw new Error(`pnpm dev exited (${await devClosed})`);
    if (!receipt.owned)
      throw new Error(
        "owned PostgreSQL, API or web did not become ready within 300s",
      );
    receipt.dev = processInfo(dev.pid);
    if (!receipt.dev)
      throw new Error("cannot identify the live dev child via ps");
    if ((await getJson(`${endpoints.api}/api/setup`))?.state !== "new")
      throw new Error(
        "expected a fresh database at /api/setup; nothing was seeded",
      );
    if (stopReason) return;
    if (
      !running(dev) ||
      !sameOwned(receipt.owned, ownedProcesses(ports, dev.pid))
    )
      throw new Error("process ownership changed before fixture setup");

    console.log("[verify] pnpm dev:fixture");
    await runPnpm(
      ["dev:fixture"],
      { ...env, HUM_URL: endpoints.api, DATABASE_URL: endpoints.database },
      receipt.evidence.logs.fixture,
      interrupted.signal,
      120_000,
      fixtureSecret,
    );
    if (stopReason) return;
    if (!sameOwned(receipt.owned, ownedProcesses(ports, dev.pid)))
      throw new Error("process ownership changed during fixture setup");
    const check = await readiness(CHECKOUT, endpoints);
    if (stopReason) return;
    if (!check.ok) throw new Error(`not ready: ${check.problems.join("; ")}`);
    if (!sameSource(source, sourceOf(CHECKOUT)))
      throw new Error("checkout changed during launch");
    receipt.fixture = check.fixture;
    receipt.state = "ready";
    save();
    console.log(`[verify] Web ${endpoints.web}; API ${endpoints.api}; revision ${source.revision}
[verify] Ctrl+C in this terminal to stop the run.
HUM_VERIFY_READY ${receiptPath}`);
    await waitUntil(
      () => false,
      Infinity,
      () => stopReason || !running(dev) || receipt.error,
    );
    if (!stopReason && !receipt.error)
      throw new Error(`pnpm dev exited (${await devClosed})`);
  } catch (error) {
    receipt.error ??= error.message;
  } finally {
    const reason = stopReason ?? receipt.error ?? "launcher ended";
    receipt.state = "stopping";
    try {
      save();
    } catch (error) {
      receipt.error ??= `cannot update the receipt: ${error.message}`;
    }
    // dev.mjs assigns its Postgres stop callback before printing this line.
    // Let it register that callback if interrupted during local cluster startup.
    if (running(dev)) {
      await waitUntil(
        () => postgresRegistered,
        40_000,
        () => !running(dev),
      );
      if (running(dev)) dev.kill("SIGTERM");
    }
    await waitUntil(() => !running(dev), 75_000);
    const cleanup = cleanupResults(ports, dev, receipt.owned);
    if (cleanup.some((line) => /^(REMAINS|UNVERIFIED):/.test(line)))
      receipt.error ??= "could not confirm clean dev teardown; see cleanup.txt";
    if (running(dev)) {
      dev.unref();
      dev.stdin.destroy();
      dev.stdout.destroy();
      dev.stderr.destroy();
    }
    receipt.state = receipt.error ? "failed" : "stopped";
    receipt.stopped = { at: new Date().toISOString(), reason, cleanup };
    fs.writeFileSync(
      path.join(evidence, "cleanup.txt"),
      `${receipt.stopped.at} ${reason}\n${cleanup.join("\n")}\n`,
    );
    save();
    console.log(`[verify] ${receipt.state}: ${receipt.error ?? reason}`);
    for (const line of cleanup) console.log(`[verify]   ${line}`);
    process.exitCode = receipt.error ? 1 : 0;
    process.removeListener("SIGINT", onInt);
    process.removeListener("SIGTERM", onTerm);
  }
}

async function doctor(evidence, options) {
  const receiptPath = path.join(evidence, "run.json");
  const file = fs.lstatSync(receiptPath, { throwIfNoEntry: false });
  if (!file?.isFile())
    throw new Error(`cannot read ${receiptPath}; use a run created by start`);
  const receipt = JSON.parse(fs.readFileSync(receiptPath, "utf8"));
  if (
    receipt?.schema !== SCHEMA ||
    receipt.evidence?.dir !== evidence ||
    receipt.evidence?.receipt !== receiptPath ||
    receipt.source?.checkout !== CHECKOUT
  )
    throw new Error(
      "receipt does not describe this checkout and evidence directory",
    );
  if (receipt.state !== "ready")
    throw new Error(
      `run state is ${receipt.state}. Start a fresh run before driving.`,
    );

  const ports = receipt.endpoints?.ports;
  validatePorts(ports);
  const endpoints = endpointsFor(ports);
  for (const key of ["web", "api", "database"]) {
    if (receipt.endpoints[key] !== endpoints[key])
      throw new Error(
        `receipt ${key} endpoint differs from the expected loopback address`,
      );
  }

  assertLiveRun(receipt, ports);

  const pnpm = pnpmVersion(CHECKOUT);
  const problems = toolingProblems(CHECKOUT, pnpm);
  if (
    process.version !== receipt.launcher.node ||
    pnpm !== receipt.launcher.pnpm
  )
    problems.push("use the same Node and pnpm versions as the launcher");
  if (problems.length) throw new Error(problems.join("\n"));

  const check = await readiness(CHECKOUT, endpoints);
  for (const line of check.problems)
    console.error(
      `FAIL readiness: ${line}\n     -> See logs/dev.log and logs/fixture.log`,
    );
  const platform = [
    ...(options.ios ? iosTooling() : []),
    ...(options.android ? androidTooling() : []),
  ];
  for (const [ok, name, detail, fix] of platform)
    console.log(
      `${ok ? "ok  " : "FAIL"} ${name}: ${detail}${ok ? "" : `\n     -> ${fix}`}`,
    );
  const ready = check.ok && platform.every(([ok]) => ok);
  if (ready) assertLiveRun(receipt, ports);
  console.log(
    ready
      ? `doctor: ready to drive ${endpoints.web} (source, ownership, health and fixture checked)`
      : "doctor: do not drive this run",
  );
  process.exitCode = ready ? 0 : 1;
}

function assertLiveRun(receipt, ports) {
  const source = sourceOf(CHECKOUT);
  if (!sameSource(source, receipt.source))
    throw new Error(
      "checkout revision or tracked changes differ. Start a fresh run from the source under test.",
    );
  const launcher = processInfo(receipt.launcher?.pid);
  const dev = processInfo(receipt.dev?.pid);
  if (
    !sameProcess(receipt.launcher, launcher) ||
    !launcher.command.includes("hum-verify.mjs start")
  )
    throw new Error(
      "foreground launcher is gone or differs from the receipt. Start a fresh run.",
    );
  if (
    !sameProcess(receipt.dev, dev) ||
    dev.parent !== launcher.pid ||
    !dev.command.endsWith(` ${DEV_SCRIPT}`) ||
    cwdOf(dev.pid) !== CHECKOUT
  )
    throw new Error(
      "dev child is gone or differs from the receipt. See logs/dev.log.",
    );
  const owned = ownedProcesses(ports, dev.pid);
  if (!sameOwned(receipt.owned, owned))
    throw new Error(
      "API, web or PostgreSQL listeners do not belong to this run. See logs/dev.log.",
    );
}

async function readiness(checkout, endpoints) {
  const problems = [];
  const health = await healthOf(endpoints.api);
  if (!health.ok)
    problems.push(
      `API /health: ${JSON.stringify(health.body ?? health.error)}`,
    );
  const web = await statusOf(endpoints.web);
  if (web !== 200) problems.push(`web / answered ${web}`);
  const proxied = await healthOf(endpoints.web, "/api/health");
  if (!proxied.ok) problems.push("web /api/health proxy is not healthy");
  const setup = await getJson(`${endpoints.api}/api/setup`);
  if (setup?.state !== "ready")
    problems.push(`/api/setup state ${setup?.state ?? "unreachable"}`);
  let fixture = { ready: false };
  try {
    const q = await readOnly(checkout, endpoints.database, async (c) => {
      const one = async (sql, params = []) => (await c.query(sql, params)).rows;
      const [site] = await one(
        `SELECT s.id, s.name, s.code, o.name AS organisation
         FROM site s JOIN organisation o ON o.id = s.organisation_id
         WHERE s.code = $1 AND s.deleted_at IS NULL`,
        [FIXTURE.siteCode],
      );
      const people = await one(
        `SELECT p.name, l.email, coalesce(m.roles, ARRAY[]::text[]) AS roles, p.company_role
         FROM login l JOIN person p ON p.id = l.person_id
         LEFT JOIN site_member m ON m.person_id = p.id::text AND m.deleted_at IS NULL
         WHERE l.email LIKE '%@example.test' ORDER BY p.created_at`,
      );
      const locations = await one(
        "SELECT name, code FROM location WHERE site_id = $1 AND deleted_at IS NULL ORDER BY name",
        [site?.id],
      );
      const assets = await one(
        "SELECT name, code FROM asset WHERE site_id = $1 AND deleted_at IS NULL ORDER BY name",
        [site?.id],
      );
      const [{ n: subTypes }] = await one(
        "SELECT count(*)::int AS n FROM work_sub_type WHERE deleted_at IS NULL",
      );
      return { site, people, locations, assets, subTypes };
    });
    const names = (rows) => new Set(rows.map((r) => r.name));
    const missing = [
      ...FIXTURE.locations.filter((n) => !names(q.locations).has(n)),
      ...FIXTURE.assets.filter((n) => !names(q.assets).has(n)),
    ];
    if (
      !q.site ||
      q.site.organisation !== FIXTURE.organisation ||
      q.site.name !== FIXTURE.site
    )
      problems.push(
        `fixture site ${FIXTURE.siteCode} of ${FIXTURE.organisation} missing`,
      );
    if (missing.length) problems.push(`fixture records missing: ${missing}`);
    if (q.people.length < FIXTURE.people)
      problems.push(`fixture people ${q.people.length} < ${FIXTURE.people}`);
    if (q.subTypes < FIXTURE.subTypes)
      problems.push(`work sub-types ${q.subTypes} < ${FIXTURE.subTypes}`);
    fixture = {
      ready: problems.length === 0,
      organisation: q.site?.organisation,
      site: q.site?.name,
      site_code: q.site?.code,
      people: q.people.map((p) => ({
        name: p.name,
        email: p.email,
        roles: p.company_role ? [`${p.company_role} (company)`] : p.roles,
      })),
      locations: q.locations,
      assets: q.assets,
      password_source: FIXTURE.passwordSource,
      checked_at: new Date().toISOString(),
    };
  } catch (err) {
    problems.push(`database read failed: ${err.message}`);
  }
  return { ok: problems.length === 0, problems, fixture };
}

function evidenceOf(value) {
  if (typeof value !== "string" || !path.isAbsolute(value))
    throw new Error("--evidence requires an absolute directory path");
  let existing = path.resolve(value);
  const tail = [];
  while (!fs.lstatSync(existing, { throwIfNoEntry: false })) {
    tail.unshift(path.basename(existing));
    existing = path.dirname(existing);
  }
  const evidence = path.join(fs.realpathSync(existing), ...tail);
  if (evidence === CHECKOUT || evidence.startsWith(CHECKOUT + path.sep))
    throw new Error("--evidence must be outside the checkout");
  return evidence;
}

function validatePorts(ports) {
  const values = PORT_NAMES.map((name) => ports?.[name]);
  if (
    values.some(
      (port) => !Number.isInteger(port) || port < 1024 || port > 65535,
    ) ||
    new Set(values).size !== PORT_NAMES.length
  )
    throw new Error(
      "choose three distinct ports in 1024–65535 (--web-port, --server-port and --pg-port)",
    );
}

function endpointsFor(ports) {
  return {
    web: `http://127.0.0.1:${ports.web}`,
    api: `http://127.0.0.1:${ports.server}`,
    database: `postgres://hum@127.0.0.1:${ports.postgres}/hum_dev`,
    ports,
  };
}

function sourceOf(checkout) {
  const git = (...args) =>
    execFileSync("git", args, {
      cwd: checkout,
      env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
      maxBuffer: 32 * 1024 * 1024,
    });
  if (git("rev-parse", "--show-toplevel").toString().trim() !== checkout)
    throw new Error("the verification skill must be in its own checkout");
  const diff = git(
    "diff",
    "--binary",
    "--no-ext-diff",
    "--no-textconv",
    "HEAD",
    "--",
  );
  return {
    checkout,
    revision: git("rev-parse", "HEAD").toString().trim(),
    tracked_changes: diff.length !== 0,
    tracked_diff_sha256: createHash("sha256").update(diff).digest("hex"),
  };
}

function sameSource(a, b) {
  return (
    a.revision === b.revision && a.tracked_diff_sha256 === b.tracked_diff_sha256
  );
}

function pnpmVersion(checkout) {
  const r = spawnSync("pnpm", ["--version"], {
    cwd: checkout,
    encoding: "utf8",
    timeout: 5000,
    env: {
      ...process.env,
      COREPACK_ENABLE_NETWORK: "0",
      npm_config_manage_package_manager_versions: "false",
    },
  });
  return r.status === 0 ? r.stdout.trim() : null;
}

function toolingProblems(checkout, have) {
  const problems = [];
  const pkg = JSON.parse(
    fs.readFileSync(path.join(checkout, "package.json"), "utf8"),
  );
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 22 || (major === 22 && minor < 18))
    problems.push(`Node ${process.version} is older than ${pkg.engines.node}`);
  const want = pkg.packageManager?.replace(/^pnpm@/, "");
  if (!have) problems.push("pnpm not on PATH");
  else if (want && have !== want)
    problems.push(`pnpm ${have}, repo declares ${want}`);
  if (!pgBin())
    problems.push(
      "PostgreSQL initdb/pg_ctl not found (install postgresql@16 or set HUM_PG_BIN)",
    );
  if (spawnSync("lsof", ["-v"], { stdio: "ignore" }).status !== 0)
    problems.push("lsof not on PATH");
  return problems;
}

/** Same search order as scripts/postgres.mjs findPostgresBin(). */
function pgBin() {
  for (const dir of [
    process.env.HUM_PG_BIN,
    "/opt/homebrew/opt/postgresql@16/bin",
    "/opt/homebrew/opt/postgresql@17/bin",
    "/opt/homebrew/bin",
    "/usr/local/bin",
    "/usr/bin",
  ])
    if (
      dir &&
      ["pg_ctl", "initdb"].every((file) => fs.existsSync(path.join(dir, file)))
    )
      return dir;
  return null;
}

function fixturePassword(checkout) {
  const src = fs.readFileSync(
    path.join(checkout, "scripts/dev-fixture.mjs"),
    "utf8",
  );
  return /^const password = "([^"]+)";/m.exec(src)?.[1] ?? null;
}

async function runPnpm(args, env, log, signal, timeoutMs, redact) {
  if (signal.aborted) return;
  let output = "";
  const error = await new Promise((resolve) => {
    const child = spawn("pnpm", args, {
      cwd: CHECKOUT,
      env,
      stdio: ["ignore", "pipe", "pipe"],
      detached: true,
    });
    let cancelled;
    let reapTimer;
    function finish(error) {
      clearTimeout(timeout);
      clearTimeout(reapTimer);
      signal.removeEventListener("abort", abort);
      resolve(error);
    }
    function cancel(reason) {
      if (cancelled) return;
      cancelled = reason;
      if (running(child)) {
        try {
          // Only this live pnpm child started a group. Its subprocesses share it.
          process.kill(-child.pid, "SIGKILL");
        } catch (error) {
          if (error.code !== "ESRCH")
            cancelled = `${reason}; cannot signal pnpm group: ${error.message}`;
        }
      }
      reapTimer = setTimeout(() => {
        child.unref();
        child.stdout.destroy();
        child.stderr.destroy();
        finish(
          `${cancelled}; pnpm or its output streams did not close after cancellation`,
        );
      }, 5000);
    }
    const abort = () => cancel("interrupted");
    const timeout = setTimeout(
      () => cancel(`timed out after ${timeoutMs / 1000}s`),
      timeoutMs,
    );
    child.once("error", (error) => finish(cancelled ?? error.message));
    child.once("close", (code, processSignal) =>
      finish(cancelled ?? (code === 0 ? null : (processSignal ?? code))),
    );
    for (const stream of [child.stdout, child.stderr])
      stream.setEncoding("utf8").on("data", (chunk) => {
        if (output.length + chunk.length > 16 * 1024 * 1024)
          cancel("output exceeds the log limit");
        else output += chunk;
      });
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
  });
  if (redact)
    output = output.replaceAll(redact, `[see ${FIXTURE.passwordSource}]`);
  fs.writeFileSync(log, output);
  if (error && error !== "interrupted")
    throw new Error(`pnpm ${args[0]} failed (${error}); see ${log}`);
}

async function portBusy(port) {
  const listeners = listenersOf(port);
  if (!listeners) throw new Error(`cannot verify port ${port} with lsof`);
  if (listeners.length) return true;
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", () => resolve(true));
    server.listen(port, "127.0.0.1", () => server.close(() => resolve(false)));
  });
}

function listenersOf(port) {
  const result = spawnSync(
    "lsof",
    ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"],
    { encoding: "utf8", timeout: 5000 },
  );
  if (result.error || result.signal || result.stderr?.trim()) return null;
  const output = result.stdout?.trim();
  if (result.status === 1 && !output) return [];
  if (result.status !== 0 || !output) return null;
  const pids = output.split(/\s+/).map(Number);
  return pids.every(validPid) ? pids : null;
}

function validPid(pid) {
  return Number.isSafeInteger(pid) && pid > 1 && pid <= 2 ** 31 - 1;
}

function processInfo(pid) {
  if (!validPid(pid)) return null;
  const result = spawnSync(
    "ps",
    ["-ww", "-o", "ppid=,lstart=,command=", "-p", String(pid)],
    {
      encoding: "utf8",
    },
  );
  const match = result.stdout
    ?.trim()
    .match(/^(\d+)\s+(\S+\s+\S+\s+\d+\s+\d+:\d+:\d+\s+\d{4})\s+(.+)$/);
  return match
    ? { pid, parent: Number(match[1]), started: match[2], command: match[3] }
    : null;
}

function sameProcess(recorded, current) {
  return Boolean(
    recorded &&
      current &&
      recorded.pid === current.pid &&
      recorded.started === current.started &&
      recorded.command === current.command,
  );
}

function descendsFrom(pid, ancestor) {
  while (validPid(pid)) {
    const parent = processInfo(pid)?.parent;
    if (parent === ancestor) return true;
    pid = parent;
  }
  return false;
}

function cwdOf(pid) {
  const result = spawnSync(
    "lsof",
    ["-nP", "-a", "-p", String(pid), "-d", "cwd", "-Fn"],
    {
      encoding: "utf8",
    },
  );
  return result.stdout
    ?.split("\n")
    .find((line) => line.startsWith("n"))
    ?.slice(1);
}

function postmaster() {
  try {
    if (fs.realpathSync(PG_DATA) !== PG_DATA) return null;
    const pidFile = path.join(PG_DATA, "postmaster.pid");
    if (!fs.lstatSync(pidFile).isFile()) return null;
    const [pid, data, , port] = fs.readFileSync(pidFile, "utf8").split("\n");
    return data === PG_DATA && validPid(Number(pid))
      ? { pid: Number(pid), port: Number(port) }
      : null;
  } catch {
    return null;
  }
}

function ownedProcesses(ports, devPid) {
  if (!validPid(devPid)) return null;
  const [server, web, postgres] = [ports.server, ports.web, ports.postgres].map(
    (port) => {
      const listeners = listenersOf(port);
      if (!listeners) throw new Error(`cannot verify port ${port} with lsof`);
      return listeners;
    },
  );
  if ([server, web, postgres].some((pids) => pids.length !== 1)) return null;
  const pg = postmaster();
  if (
    !pg ||
    pg.port !== ports.postgres ||
    pg.pid !== postgres[0] ||
    cwdOf(pg.pid) !== PG_DATA ||
    !descendsFrom(server[0], devPid) ||
    !descendsFrom(web[0], devPid)
  )
    return null;
  return {
    server_pid: server[0],
    web_pid: web[0],
    postgres_pid: pg.pid,
    postgres_data: PG_DATA,
  };
}

function sameOwned(recorded, current) {
  return Boolean(
    recorded &&
      current &&
      Object.keys(current).every((key) => current[key] === recorded[key]),
  );
}

function running(dev) {
  return Boolean(dev?.pid && dev.exitCode === null && dev.signalCode === null);
}

function cleanupResults(ports, dev, owned) {
  const lines = [
    running(dev)
      ? `REMAINS: dev child ${dev.pid}`
      : dev?.pid
        ? `dev child ${dev.pid} exited`
        : "dev child never started",
  ];
  for (const [name, port] of Object.entries(ports)) {
    const pids = listenersOf(port);
    if (!pids) lines.push(`UNVERIFIED: ${name} port ${port} (lsof failed)`);
    else if (pids.length)
      lines.push(
        `REMAINS: ${name} port ${port} held by pid ${pids.join(", ")}`,
      );
    else lines.push(`${name} port ${port} free`);
  }
  const pg = postmaster();
  if (pg && cwdOf(pg.pid) === PG_DATA)
    lines.push(`REMAINS: checkout PostgreSQL pid ${pg.pid}`);
  for (const [name, pid, dir] of [
    ["server", owned?.server_pid, "apps/server"],
    ["web", owned?.web_pid, "apps/web"],
  ]) {
    if (pid && cwdOf(pid) === path.join(CHECKOUT, dir))
      lines.push(`REMAINS: ${name} pid ${pid} in checkout`);
  }
  return lines;
}

async function readOnly(checkout, databaseUrl, fn) {
  const pg = createRequire(path.join(checkout, "package.json"))("pg");
  const client = new pg.Client({
    connectionString: databaseUrl,
    ssl: false,
    options: "-c statement_timeout=4000",
    connectionTimeoutMillis: 3000,
    query_timeout: 5000,
  });
  await client.connect();
  try {
    await client.query("BEGIN READ ONLY");
    return await fn(client);
  } finally {
    await client.query("ROLLBACK").catch(() => {});
    await client.end().catch(() => {});
  }
}

function localGet(url) {
  return fetch(url, { redirect: "error", signal: AbortSignal.timeout(5000) });
}

async function getJson(url) {
  try {
    const response = await localGet(url);
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

async function healthOf(base, route = "/health") {
  const body = await getJson(`${base}${route}`);
  return { ok: body?.ok === true && body.database === "reachable", body };
}

async function statusOf(url) {
  try {
    const response = await localGet(url);
    await response.body?.cancel();
    return response.status;
  } catch {
    return null;
  }
}

async function waitUntil(predicate, timeoutMs, abort = () => false) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline && !abort()) {
    const value = await predicate();
    if (value) return value;
    await delay(500);
  }
  return null;
}

function iosTooling() {
  const out = [];
  const xcode = spawnSync("xcodebuild", ["-version"], { encoding: "utf8" });
  out.push([
    xcode.status === 0,
    "ios: xcodebuild",
    xcode.status === 0 ? xcode.stdout.split("\n")[0] : "not found",
    "install Xcode, or point DEVELOPER_DIR at it",
  ]);
  const types = spawnSync("xcrun", ["simctl", "list", "devicetypes"], {
    encoding: "utf8",
  });
  out.push([
    types.status === 0 && types.stdout.includes("iPhone 17 ("),
    "ios: iPhone 17 device type",
    types.status === 0 ? "simctl answers" : "simctl not found",
    "install an Xcode whose simulator runtimes include iPhone 17",
  ]);
  const pod = spawnSync("pod", ["--version"], { encoding: "utf8" });
  out.push([
    pod.status === 0,
    "ios: CocoaPods",
    pod.status === 0 ? pod.stdout.trim() : "pod not on PATH",
    "CocoaPods is needed for pod install after expo prebuild",
  ]);
  const axe = process.env.HUM_AXE;
  out.push([
    Boolean(axe && fs.existsSync(axe)),
    "ios: AX driver (HUM_AXE)",
    axe ?? "unset",
    "set HUM_AXE to an installed AXe binary (see references/ios.md)",
  ]);
  return out;
}

function androidTooling() {
  const out = [];
  const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT;
  const has = (rel) => Boolean(sdk && fs.existsSync(path.join(sdk, rel)));
  out.push([
    has("platform-tools/adb"),
    "android: adb",
    sdk ? `${sdk}/platform-tools/adb` : "ANDROID_HOME unset",
    "set ANDROID_HOME to an SDK with platform-tools",
  ]);
  out.push([
    has("emulator/emulator"),
    "android: emulator",
    sdk ? `${sdk}/emulator/emulator` : "ANDROID_HOME unset",
    "install the SDK emulator package",
  ]);
  const images = sdk ? path.join(sdk, "system-images") : null;
  out.push([
    Boolean(images && fs.existsSync(images)),
    "android: system image",
    images && fs.existsSync(images)
      ? fs.readdirSync(images).join(", ")
      : "none",
    "install a system image for the Pixel 7 AVD (see references/android.md)",
  ]);
  const java = spawnSync("java", ["-version"], { encoding: "utf8" });
  out.push([
    java.status === 0,
    "android: java (Gradle)",
    java.status === 0 ? java.stderr.split("\n")[0] : "not found",
    "set JAVA_HOME to a JDK Gradle supports",
  ]);
  return out;
}
