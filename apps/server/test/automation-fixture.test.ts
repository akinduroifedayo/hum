import assert from "node:assert/strict";
import { type ChildProcess, execFile, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { freshDatabase } from "@hum/db/testing";
import {
  parseAutomationRules,
  parseRulePreview,
  parseWorkOrderDetail,
} from "@hum/session";

/**
 * `HUM_FIXTURE=automation pnpm dev:fixture` against a real server on a fresh
 * database: the states a visual review looks at, twice over, and what it
 * refuses.
 */

const run = promisify(execFile);
const root = fileURLToPath(new URL("../../../", import.meta.url));
const password = /const password = "([^"]+)"/.exec(
  fs.readFileSync(path.join(root, "scripts/dev-fixture.mjs"), "utf8"),
)?.[1];

const freePort = () =>
  new Promise<number>((done, fail) => {
    const probe = net.createServer();
    probe.once("error", fail);
    probe.listen(0, "127.0.0.1", () => {
      const port = (probe.address() as net.AddressInfo).port;
      probe.close(() => done(port));
    });
  });

const base = { ...process.env };
delete base.NODE_TEST_CONTEXT;
const fixture = (
  env: NodeJS.ProcessEnv,
  script = "dev-fixture.mjs",
  step: string[] = [],
) =>
  run("node", [path.join(root, "scripts", script), ...step], {
    cwd: root,
    env: { ...base, HUM_FIXTURE: "automation", ...env },
    timeout: 170_000,
  });

describe("the automation fixture", () => {
  let db: Awaited<ReturnType<typeof freshDatabase>>;
  let server: ChildProcess | undefined;
  let url = "";
  let site = "";
  let env: NodeJS.ProcessEnv = {};
  const tokens = new Map<string, string>();

  const call = async (who: string, method: string, to: string, body?: object) =>
    fetch(`${url}${to}`, {
      method,
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${tokens.get(who) ?? ""}`,
      },
      ...(body && { body: JSON.stringify(body) }),
    });
  const answer = async (...given: Parameters<typeof call>) => {
    const res = await call(...given);
    assert.ok(res.ok, `${given[2]} ${res.status}`);
    return (await res.json()) as unknown;
  };
  const rules = async () =>
    parseAutomationRules(
      await answer("priya.nair", "GET", `/api/sites/${site}/automation-rules`),
    ).rules;
  const ruleCalled = async (name: string) =>
    (await rules()).find((rule) => rule.name === name) ?? assert.fail(name);
  const preview = async (name: string) => {
    const { id, event, conditions, actions } = await ruleCalled(name);
    return parseRulePreview(
      await answer(
        "priya.nair",
        "POST",
        `/api/sites/${site}/automation-rules/preview`,
        { id, event, conditions, actions },
      ),
    );
  };
  const raisedOn = async (asset: string) => {
    const { rows } = await db.pool.query<{ id: string }>(
      `SELECT w.id FROM work_order w JOIN asset a ON a.id = w.asset_id
       WHERE w.site_id = $1 AND a.name = $2 AND w.created_by = 'system:automation'`,
      [site, asset],
    );
    assert.equal(rows.length, 1, asset);
    // As a Technician reads it, who can't build rules.
    const detail = parseWorkOrderDetail(
      await answer("dana.reyes", "GET", `/api/work-orders/${rows[0]?.id}`),
    );
    return detail ?? assert.fail(asset);
  };
  /** How many rows each table the fixture writes to holds. */
  const counts = async () =>
    (
      await db.pool.query(
        `SELECT (SELECT count(*) FROM asset) AS assets, (SELECT count(*) FROM meter) AS meters,
           (SELECT count(*) FROM meter_reading) AS readings, (SELECT count(*) FROM meter_decision) AS decisions,
           (SELECT count(*) FROM automation_rule) AS rules, (SELECT sum(version) FROM automation_rule) AS versions,
           (SELECT count(*) FROM automation_rule_run) AS runs, (SELECT count(*) FROM work_order) AS orders,
           (SELECT count(*) FROM site) AS sites, (SELECT count(*) FROM import_batch) AS imports`,
      )
    ).rows[0] as Record<string, string>;

  before(async () => {
    db = await freshDatabase();
    const port = await freePort();
    url = `http://127.0.0.1:${port}`;
    const urlOf = (pool: typeof db.pool) =>
      (pool.options as { connectionString: string }).connectionString;
    server = spawn("node", ["src/index.ts"], {
      cwd: path.join(root, "apps/server"),
      env: {
        ...base,
        DATABASE_URL: urlOf(db.appPool),
        PORT: String(port),
        HOST: "127.0.0.1",
      },
      stdio: "ignore",
    });
    for (let i = 0; ; i++) {
      const up = await fetch(`${url}/health`).then(
        (r) => r.ok,
        () => false,
      );
      if (up) break;
      if (i > 150) throw new Error("server did not start");
      await new Promise((r) => setTimeout(r, 200));
    }
    env = { HUM_URL: url, DATABASE_URL: urlOf(db.pool) };
  });
  after(async () => {
    server?.kill("SIGTERM");
    await db?.close();
  });

  it("refuses another computer's Hum or database, and a database that isn't the fixture's, before it writes", async () => {
    const elsewhere = "postgres://hum@db.example.test:5432/hum";
    for (const wrong of [
      { DATABASE_URL: elsewhere },
      { HUM_URL: "https://hum.example.test" },
      { DATABASE_URL: `${env.DATABASE_URL}?host=db.example.test` },
    ])
      for (const script of ["dev-fixture.mjs", "dev-fixture-automation.mjs"])
        await assert.rejects(
          fixture({ ...env, ...wrong }, script),
          /runs only against Hum on this computer/,
        );
    await assert.rejects(
      fixture(env, "dev-fixture-automation.mjs"),
      /isn't the fixture company's database/,
    );
    const { rows } = await db.pool.query(
      "SELECT count(*)::int AS n FROM organisation",
    );
    assert.equal(rows[0]?.n, 0);
  });

  it("builds the states", async () => {
    await fixture(env);
    for (const who of ["priya.nair", "dana.reyes", "ada.admin"]) {
      const res = await fetch(`${url}/api/auth/sign-in`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: `${who}@example.test`,
          password,
          client: "phone",
          device_id: crypto.randomUUID(),
        }),
      });
      tokens.set(who, ((await res.json()) as { token: string }).token);
    }
    const { rows } = await db.pool.query<{ id: string }>(
      "SELECT id FROM site WHERE code = 'D02'",
    );
    site = rows[0]?.id ?? "";

    const states = Object.fromEntries(
      (await rules()).map(({ name, state }) => [
        name.slice(0, 30),
        state.kind === "paused_by_hum" ? state.reason : state.kind,
      ]),
    );
    assert.deepEqual(states, {
      "Hot bearing on M-304": "on",
      "Air pressure too high": "on",
      "Ammonia in the compressor room": "on",
      "Labeller breakdowns": "on",
      "Combustion air blower RTO-2 dr": "on",
      "Glue pot too cold": "on",
      "Conveyor vibration": "too_many_runs",
      "Warm motor, night shift": "paused",
      "Gearbox oil too hot": "on",
      "Mixer breakdowns": "on",
      "Mixer work to Crew A": "on",
      "Preview: no matches": "new",
      "Preview: a few, one voided sin": "new",
      "Preview: more than 100 in one ": "new",
      "Tray washer changed": "new",
      "Line 3 breakdowns": "on",
      "Tell the technician about ever": "on",
      "New machines": "on",
      "Paint Bay changes": "on",
      "New PMs": "on",
      Emergencies: "new",
      "Finished work": "paused",
      "Wash Yard changes": "too_many_runs",
      "Seal watch": "author_gone",
      "Night cover": "on",
    });
    const gone = async (name: string) =>
      (await ruleCalled(name)).refs.map((ref) => [ref.kind, ref.gone]);
    assert.deepEqual(await gone("Gearbox oil too hot"), [["meter", true]]);
    assert.deepEqual(await gone("Tray washer changed"), [["asset", true]]);

    for (const [asset, again] of [
      ["Case Erector CE-1", 0],
      ["Tray Sealer TS-4", 1],
      ["Bag Sealer BS-4", 3],
      ["Ribbon Mixer MX-2", 5],
    ] as const) {
      const { raised_by_rule: by } = await raisedOn(asset);
      assert.equal(by?.again, again, asset);
    }
    const edited = await raisedOn("Drive Motor M-304");
    assert.deepEqual(edited.raised_by_rule?.limits, [
      { is: "over", limit: 90, unit: "°C" },
    ]);
    assert.deepEqual((await ruleCalled("Hot bearing on M-304")).conditions, [
      {
        kind: "reading",
        value: {
          meter_id: (await ruleCalled("Hot bearing on M-304")).refs[0]?.id,
          is: "over",
          limit: 95,
          unit: "°C",
        },
      },
    ]);
    const { rows: others } = await db.pool.query(
      `SELECT a.name, w.urgency, w.title, c.name AS crew FROM work_order w JOIN asset a ON a.id = w.asset_id
       LEFT JOIN site_crew c ON c.id = w.crew_id
       WHERE w.site_id = $1 AND a.name IN ('Compressor Room Detector AD-1', 'Labeller LB-2') ORDER BY w.code`,
      [site],
    );
    assert.deepEqual(others, [
      {
        name: "Compressor Room Detector AD-1",
        urgency: "emergency",
        title: "Find and stop the ammonia leak",
        crew: null,
      },
      {
        name: "Labeller LB-2",
        urgency: "high",
        title: "Labeller stops between labels",
        crew: "Crew B",
      },
      {
        name: "Labeller LB-2",
        urgency: "normal",
        title: "Inspect the labeller after its breakdown",
        crew: null,
      },
    ]);
    const { rows: planned } = await db.pool.query(
      `SELECT p.name AS lead, c.name AS crew, t.name AS sub_type, w.readiness,
              (SELECT count(*)::int FROM checklist_step WHERE work_order_id = w.id) AS steps
       FROM work_order w JOIN person p ON p.id = w.lead_id JOIN site_crew c ON c.id = w.crew_id
       JOIN work_sub_type t ON t.id = w.sub_type_id
       WHERE w.title = 'Mixer paddle jams on start'`,
    );
    assert.deepEqual(
      planned.map(({ readiness, ...rest }) => ({
        ...rest,
        checks: Object.keys(readiness).sort(),
      })),
      [
        {
          lead: "Marco Vélez",
          crew: "Crew B",
          sub_type: "Mechanical failure",
          steps: 2,
          checks: ["machine_available", "parts_kitted"],
        },
      ],
    );
    const { rows: waiting } = await db.pool.query(
      `SELECT r.flag FROM meter_reading r JOIN meter m ON m.id = r.meter_id
       WHERE m.name = 'Glue temperature' AND r.flag IS NOT NULL`,
    );
    assert.deepEqual(waiting, [{ flag: "lower" }]);

    const none = await preview("Preview: no matches");
    assert.equal(none.matches.length, 0);
    const few = await preview("Preview: a few, one voided since");
    assert.deepEqual(
      few.matches.map((m) => [m.reading?.value, m.voided_since ?? false]),
      [
        [97, false],
        [94, false],
        [88, true],
        [82, false],
      ],
    );
    const many = await preview("Preview: more than 100 in one hour");
    assert.equal(many.matches.length, 130);

    const { rows: depot } = await db.pool.query<{ id: string; meters: number }>(
      "SELECT s.id, (SELECT count(*)::int FROM meter WHERE site_id = s.id) AS meters FROM site s WHERE s.code = 'WD1'",
    );
    assert.equal(depot[0]?.meters, 0);
    const { choices } = parseAutomationRules(
      await answer(
        "ada.admin",
        "GET",
        `/api/sites/${depot[0]?.id}/automation-rules`,
      ),
    );
    assert.deepEqual(choices?.meter, []);
    const reader = await call(
      "dana.reyes",
      "POST",
      `/api/sites/${site}/automation-rules`,
      {},
    );
    assert.equal(reader.status, 403);
  });

  it("run again, `readings` adds nothing, and `seed` refuses", async () => {
    const before = await counts();
    await assert.rejects(fixture(env), /already has automation rules/);
    await fixture(env, "dev-fixture-automation.mjs", ["readings"]);
    assert.deepEqual(await counts(), before);
  });
});
