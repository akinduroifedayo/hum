import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const here = path.dirname(fileURLToPath(import.meta.url));
export const root = process.env.HUM_ROOT ?? path.resolve(here, "../..");
/** The commit the web branch started from, for the Before pictures. */
export const BASE = "c2cd18691c3b3a5b7ecd7c65896c78c6b8331d9c";
export const PASSWORD = "sample dev password 155";

const run = (command, args, options = {}) => {
  const done = spawnSync(command, args, { encoding: "utf8", ...options });
  if (done.status !== 0)
    throw new Error(
      `${command} ${args.join(" ")}\n${done.stdout}${done.stderr}`,
    );
  return done.stdout;
};

/** Builds the web app of this checkout, and of the base in a folder of its own. */
export function builds(out) {
  const web = path.join(out, "web-after");
  const vite = (cwd, to) =>
    run(
      "node",
      [
        path.join(root, "apps/web/node_modules/vite/bin/vite.js"),
        "build",
        "--outDir",
        to,
        "--emptyOutDir",
      ],
      { cwd },
    );
  vite(path.join(root, "apps/web"), web);
  const base = path.join(out, "base");
  if (!fs.existsSync(path.join(base, "web-before/index.html"))) {
    fs.mkdirSync(base, { recursive: true });
    const tar = path.join(out, "base.tar");
    run("git", ["archive", "-o", tar, BASE], { cwd: root });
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
    vite(path.join(base, "apps/web"), path.join(base, "web-before"));
  }
  return { before: path.join(base, "web-before"), after: web };
}

/** A new database with the sample company, and a server for each web build on it. */
export async function start(out, { before, after }) {
  const { freshDatabase } = await import(
    `file://${root}/packages/db/src/testing.ts`
  );
  const db = await freshDatabase();
  const urlOf = (pool) => pool.options.connectionString;
  const calls = path.join(out, `provider-calls-${Date.now()}.jsonl`);
  fs.writeFileSync(calls, "");
  // The settings page reads this config, not the fake's, so it says the same:
  // Hum Cloud with the development fake. count-hook.mjs answers for its address.
  const ai = path.join(out, "ai.json");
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
  const serve = async (port, dir) => {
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
    for (let i = 0; i < 100; i += 1) {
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
  const afterUrl = await serve(4471, after);
  run("node", [path.join(root, "scripts/dev-fixture.mjs")], {
    cwd: root,
    env: { ...process.env, HUM_URL: afterUrl, DATABASE_URL: urlOf(db.pool) },
  });
  const beforeUrl = await serve(4472, before);
  return {
    db,
    after: afterUrl,
    before: beforeUrl,
    /** The provider calls made so far, as {feature, sends}. */
    calls: () =>
      fs
        .readFileSync(calls, "utf8")
        .trim()
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l)),
    stop: async () => {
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
