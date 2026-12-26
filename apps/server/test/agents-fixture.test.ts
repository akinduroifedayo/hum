import assert from "node:assert/strict";
import { type ChildProcess, execFile, spawn } from "node:child_process";
import net from "node:net";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { freshDatabase } from "@hum/db/testing";
import { AGENT_KEY_PREFIX } from "@hum/session";
import { proposedThenMoved } from "../../../scripts/sample-days.mjs";

/**
 * `scripts/dev-fixture-agents.mjs` on top of `dev-fixture.mjs`, against a real
 * server on a fresh database. It writes with agent keys and only prints what
 * was refused, so a change to what a key must send shows here (#1456).
 */

const run = promisify(execFile);
const root = fileURLToPath(new URL("../../../", import.meta.url));

const freePort = () =>
  new Promise<number>((done, fail) => {
    const probe = net.createServer();
    probe.once("error", fail);
    probe.listen(0, "127.0.0.1", () => {
      const port = (probe.address() as net.AddressInfo).port;
      probe.close(() => done(port));
    });
  });

describe("the sample outside agents", () => {
  let db: Awaited<ReturnType<typeof freshDatabase>>;
  let server: ChildProcess | undefined;
  let env: NodeJS.ProcessEnv = {};
  let printed = "";

  const script = async (name: string) => {
    const { stdout, stderr } = await run(
      "node",
      [path.join(root, "scripts", name)],
      { cwd: root, env, timeout: 120_000 },
    );
    return stdout + stderr;
  };
  const rows = async <Row extends object>(sql: string) =>
    (await db.pool.query<Row>(sql)).rows;
  const stored = () =>
    rows<{ proposals: number; requests: number }>(
      `SELECT (SELECT count(*)::int FROM agent_proposal) AS proposals,
              (SELECT count(*)::int FROM api_request) AS requests`,
    );

  before(async () => {
    db = await freshDatabase();
    const port = await freePort();
    const url = `http://127.0.0.1:${port}`;
    const at = (pool: typeof db.pool) =>
      (pool.options as { connectionString: string }).connectionString;
    const base = { ...process.env };
    delete base.NODE_TEST_CONTEXT;
    server = spawn("node", ["src/index.ts"], {
      cwd: path.join(root, "apps/server"),
      env: {
        ...base,
        DATABASE_URL: at(db.appPool),
        PORT: String(port),
        HOST: "127.0.0.1",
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
    env = { ...base, HUM_URL: url, DATABASE_URL: at(db.pool) };
    await script("dev-fixture.mjs");
    printed = await script("dev-fixture-agents.mjs");
  });

  after(async () => {
    server?.kill("SIGTERM");
    await db?.close();
  });

  it("makes every proposal and direct write, each with its own request ID", async () => {
    assert.doesNotMatch(printed, /could not/);
    const made = printed.match(/^.+ (proposed .+|wrote .+ under grant)$/gm);
    assert.equal(made?.length, 20, printed);
    const [{ requests } = { requests: 0 }] = await stored();
    assert.equal(requests, 20);
  });

  it("leaves a proposal out of date once a person moves its work order", async () => {
    const found = await rows<{ proposed: string; now: string }>(
      `SELECT a.proposed ->> 'scheduled_day' AS proposed, w.scheduled_day::text AS now
       FROM agent_proposal a JOIN work_order w ON w.id = a.work_order_id
       WHERE a.status = 'waiting'
         AND a.reason = 'Fits the planned shutdown window next week.'`,
    );
    assert.equal(found.length, 1);
    assert.ok(found[0]?.proposed && found[0].now);
    assert.notEqual(found[0].proposed, found[0].now);
  });

  it("prints no key and leaves none it used working", async () => {
    assert.ok(!printed.includes(AGENT_KEY_PREFIX));
    assert.deepEqual(
      await rows(
        "SELECT id FROM agent_key WHERE last_used_at IS NOT NULL AND revoked_at IS NULL",
      ),
      [],
    );
  });

  it("can run again without adding anything twice", async () => {
    const before = await stored();
    await script("dev-fixture-agents.mjs");
    assert.deepEqual(await stored(), before);
  });
});

it("moves the sample work to a later workday, whichever day the script runs", () => {
  const days = [21, 22, 23, 24, 25, 26, 27].map((date) => {
    const { proposed, moved } = proposedThenMoved(
      new Date(Date.UTC(2026, 11, date, 23, 59)),
    );
    return [date, proposed, moved];
  });
  assert.deepEqual(days, [
    [21, "2026-12-28", "2026-12-29"],
    [22, "2026-12-29", "2026-12-30"],
    [23, "2026-12-30", "2026-12-31"],
    [24, "2026-12-31", "2027-01-01"],
    [25, "2027-01-01", "2027-01-04"],
    // A Saturday and a Sunday run both propose the Monday.
    [26, "2027-01-04", "2027-01-05"],
    [27, "2027-01-04", "2027-01-05"],
  ]);
});
