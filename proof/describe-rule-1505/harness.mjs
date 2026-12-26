import { execFile, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

export const here = path.dirname(fileURLToPath(import.meta.url));
export const root = process.env.HUM_ROOT ?? path.resolve(here, "../..");
/** Before `Describe a rule` was there at all: Before of the list and the editor. */
export const BASE = "c2cd18691c3b3a5b7ecd7c65896c78c6b8331d9c";
/** Before one draft at a time and neutral hints: Before of everything else. */
export const WAS = "36c4a58f8542731365807a8ca167fdd1f340d2cf";
export const PASSWORD = "sample dev password 155";

const run = (command, args, options = {}) => {
  const done = spawnSync(command, args, { encoding: "utf8", ...options });
  if (done.status !== 0)
    throw new Error(
      `${command} ${args.join(" ")}\n${done.stdout}${done.stderr}`,
    );
  return done.stdout;
};

const vite = (cwd, to) =>
  promisify(execFile)(
    "node",
    [
      path.join(root, "apps/web/node_modules/vite/bin/vite.js"),
      "build",
      "--outDir",
      to,
      "--emptyOutDir",
    ],
    { cwd, maxBuffer: 1e8 },
  );

/** Builds the web app of this checkout, and of both old commits in folders of their own. */
export async function builds(out) {
  const after = path.join(out, "web-after");
  const [base, was] = await Promise.all([
    old(out, "base", BASE),
    old(out, "was", WAS),
    vite(path.join(root, "apps/web"), after),
  ]);
  return { base, was, after };
}

async function old(out, name, commit) {
  const base = path.join(out, name);
  if (!fs.existsSync(path.join(base, "web-before/index.html"))) {
    fs.mkdirSync(base, { recursive: true });
    const tar = path.join(out, `${name}.tar`);
    run("git", ["archive", "-o", tar, commit], { cwd: root });
    run("tar", ["-xf", tar, "-C", base]);
    // The same packages as this checkout, except Hum's own, which are the base's.
    fs.symlinkSync(
      path.join(root, "node_modules"),
      path.join(base, "node_modules"),
    );
    const ours = Object.fromEntries(
      fs.readdirSync(path.join(base, "packages")).flatMap((dir) => {
        const file = path.join(base, "packages", dir, "package.json");
        return fs.existsSync(file)
          ? [
              [
                JSON.parse(fs.readFileSync(file, "utf8")).name,
                path.dirname(file),
              ],
            ]
          : [];
      }),
    );
    for (const dir of [
      "apps/web",
      ...fs
        .readdirSync(path.join(base, "packages"))
        .map((d) => `packages/${d}`),
    ]) {
      const from = path.join(root, dir, "node_modules");
      if (!fs.existsSync(from)) continue;
      const to = path.join(base, dir, "node_modules");
      const link = (name) => {
        fs.mkdirSync(path.dirname(path.join(to, name)), { recursive: true });
        fs.symlinkSync(
          ours[name] ?? path.join(from, name),
          path.join(to, name),
        );
      };
      for (const name of fs.readdirSync(from))
        if (name.startsWith("@"))
          for (const inner of fs.readdirSync(path.join(from, name)))
            link(`${name}/${inner}`);
        else if (!name.startsWith(".")) link(name);
    }
    await vite(path.join(base, "apps/web"), path.join(base, "web-before"));
  }
  return path.join(base, "web-before");
}

const freePort = () =>
  new Promise((resolve, reject) => {
    const probe = net.createServer().once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

const TYPES = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
};
/** An old web build in front of the same Hum server, so both show one database. */
async function oldWeb(dir, hum, closing) {
  const { port: to } = new URL(hum);
  const server = http.createServer((req, res) => {
    const { pathname } = new URL(req.url, hum);
    const file = path.join(dir, path.normalize(pathname));
    if (!pathname.startsWith("/api/")) {
      const found = pathname !== "/" && fs.existsSync(file);
      const send = found ? file : path.join(dir, "index.html");
      const type = TYPES[path.extname(send)] ?? "application/octet-stream";
      res.writeHead(200, { "content-type": type });
      fs.createReadStream(send).pipe(res);
      return;
    }
    const { method, headers, url } = req;
    const ask = http.request(
      { host: "127.0.0.1", port: to, method, headers, path: url },
      (answer) => {
        res.writeHead(answer.statusCode, answer.headers);
        answer.pipe(res);
      },
    );
    ask.on("error", () => res.destroy());
    res.on("close", () => ask.destroy());
    req.pipe(ask);
  });
  closing.push(server);
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  return `http://127.0.0.1:${server.address().port}`;
}

/** A new database with the sample company, a server on it, and any old web in front. */
export async function start(out, built, lane, needs) {
  const { freshDatabase } = await import(
    `file://${root}/packages/db/src/testing.ts`
  );
  const db = await freshDatabase();
  const urlOf = (pool) => pool.options.connectionString;
  const calls = path.join(out, `provider-calls-${lane}-${Date.now()}.jsonl`);
  fs.writeFileSync(calls, "");
  // The settings page reads this config, not the fake's, so it says the same:
  // Hum Cloud with the development fake. count-hook.mjs answers for its address.
  const ai = path.join(out, `ai-${lane}.json`);
  fs.writeFileSync(
    ai,
    JSON.stringify({
      install: "cloud",
      managed: {
        id: "dev-fake",
        label: "Development fake",
        base_url: "https://fake-ai.invalid",
        check_path: "/check",
        request_path: "/run",
        no_training: true,
      },
    }),
  );
  const running = [];
  // Nothing outlives a run that breaks off.
  process.once("exit", () => {
    for (const child of running) child.kill();
  });
  const serve = async (dir) => {
    const port = await freePort();
    const log = fs.openSync(path.join(out, `server-${port}.log`), "a");
    const child = spawn(
      "node",
      [
        "--import",
        path.join(here, "count-hook.mjs"),
        path.join(root, "apps/server/src/index.ts"),
      ],
      {
        cwd: root,
        stdio: ["ignore", log, log],
        env: {
          ...process.env,
          DATABASE_URL: urlOf(db.appPool),
          PORT: String(port),
          HUM_WEB_DIR: dir,
          HUM_AI_CONFIG: ai,
          HUM_AI_MANAGED_KEY: "dev-only",
          HUM_DEV_FAKE_AI: "1",
          HUM_DEV_FAKE_AI_DELAY_MS: "900",
          PROOF_ROOT: root,
          PROOF_CALLS: calls,
        },
      },
    );
    running.push(child);
    const url = `http://127.0.0.1:${port}`;
    for (let i = 0; i < 300; i += 1) {
      if (
        await fetch(`${url}/health`).then(
          (r) => r.ok,
          () => false,
        )
      )
        return url;
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error(`no answer on ${port}; see server-${port}.log`);
  };
  const afterUrl = await serve(built.after);
  await promisify(execFile)(
    "node",
    [path.join(root, "scripts/dev-fixture.mjs")],
    {
      cwd: root,
      env: { ...process.env, HUM_URL: afterUrl, DATABASE_URL: urlOf(db.pool) },
    },
  );
  const old = {};
  const closing = [];
  for (const name of needs) {
    old[name] = await oldWeb(built[name], afterUrl, closing);
  }
  return {
    db,
    after: afterUrl,
    ...old,
    /** The provider calls made so far, as {feature, sends}. */
    calls: () =>
      fs
        .readFileSync(calls, "utf8")
        .trim()
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l)),
    stop: async () => {
      for (const server of closing) {
        server.closeAllConnections();
        server.close();
      }
      await Promise.all(
        running.map((child) =>
          child.exitCode === null
            ? new Promise((r) => {
                child.once("exit", r);
                child.kill("SIGTERM");
              })
            : null,
        ),
      );
      await db.close();
    },
  };
}
