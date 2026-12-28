#!/usr/bin/env node
/**
 * Automation rules (#1494, #1504) in every state their page and the Inbox
 * show, at Dallas Plant 02. Every name and email is made up.
 *
 *   HUM_FIXTURE=automation pnpm dev:fixture    (`seed`, after the base fixture)
 *   node scripts/dev-fixture-automation.mjs [step]
 *
 * Steps, against a running Hum whose engine does the work:
 *   seed      (default) the rules, what started them, and the notices they and
 *             Hum raised; refuses a site that already has rules
 *   restored  what a restore leaves: a new sync identity and its date, so
 *             every rule is off and every phone downloads its sites again.
 *             It can't be undone, so check everything else first
 *
 * .agents/skills/verify-hum/features/automation-rules.md says who sees what.
 */

import { randomUUID } from "node:crypto";
import fs from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import pg from "pg";

const { createRecord, withActor } = await import("../packages/db/src/index.ts");
const { siteToday } = await import("../packages/session/src/index.ts");

const server = process.env.HUM_URL ?? "http://localhost:4000";
const databaseUrl =
  process.env.DATABASE_URL ?? "postgres://hum@127.0.0.1:54329/hum_dev";

/** The base fixture's shared synthetic password, read where it is kept. */
const password = /const password = "([^"]+)"/.exec(
  fs.readFileSync(new URL("./dev-fixture.mjs", import.meta.url), "utf8"),
)?.[1];

/** The longest name a rule can have, 100 characters. */
const LONG =
  "Tell the technician about every breakdown on the dock leveller and the loading bay doors at weekends";

async function signedIn(email) {
  let token;
  const call = async (method, path, body) => {
    const res = await fetch(`${server}/api${path}`, {
      method,
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text}`);
    return text ? JSON.parse(text) : null;
  };
  const device = { client: "phone", device_id: randomUUID() };
  ({ token } = await call("POST", "/auth/sign-in", {
    email,
    password,
    ...device,
  }));
  return call;
}

const one = async (db, sql, params) => (await db.query(sql, params)).rows[0];

async function seed(pool) {
  const site = await one(
    pool,
    "SELECT id, organisation_id, time_zone FROM site WHERE code = 'D02' AND deleted_at IS NULL",
  );
  if (!site) throw new Error("run pnpm dev:fixture first (no D02 site)");
  if (await one(pool, "SELECT 1 FROM automation_rule LIMIT 1"))
    throw new Error("this install already has automation rules");
  const at = `/sites/${site.id}`;
  const named = async (table, name) =>
    (
      await one(
        pool,
        `SELECT id FROM ${table} WHERE site_id = $1 AND name = $2`,
        [site.id, name],
      )
    ).id;
  const [line, motor, leveller] = [
    await named("location", "Line 3"),
    await named("asset", "Drive Motor M-304"),
    await named("asset", "Dock Leveller DL-1"),
  ];
  const { person_id: dana, password_hash } = await one(
    pool,
    "SELECT person_id, password_hash FROM login WHERE email = 'dana.reyes@example.test'",
  );
  const ada = await signedIn("ada.admin@example.test");
  const priya = await signedIn("priya.nair@example.test");

  // Lena builds a rule as a Planner, then becomes a Viewer.
  const { person_id: admin } = await one(
    pool,
    "SELECT person_id FROM login WHERE email = 'ada.admin@example.test'",
  );
  const lena = await withActor(pool, admin, async (tx) => {
    const person = await createRecord(tx, "person", {
      organisation_id: site.organisation_id,
      name: "Lena Okafor",
    });
    await createRecord(tx, "login", {
      organisation_id: site.organisation_id,
      person_id: person.id,
      email: "lena.okafor@example.test",
      password_hash,
    });
    await createRecord(tx, "site_member", {
      site_id: site.id,
      person_id: person.id,
      roles: ["Planner"],
    });
    return person.id;
  });
  const byLena = await signedIn("lena.okafor@example.test");

  const rules = `${at}/automation-rules`;
  const ruleNow = async (id) =>
    (await priya("GET", rules)).rules.find((rule) => rule.id === id);
  const tell = (whom) => [
    { kind: "notify", people: [], roles: [], crews: [], ...whom },
  ];
  /** Adds a rule and, unless it stays new, switches it on after its preview. */
  const add = async (as, name, event, conditions, actions, on = true) => {
    const id = randomUUID();
    await as("POST", rules, { id, name, event, conditions, actions });
    if (!on) return id;
    const { key } = await as("POST", `${rules}/preview`, { event, conditions });
    const { version } = await ruleNow(id);
    await as("POST", `${rules}/${id}/switch-on`, { version, preview_key: key });
    return id;
  };
  const place = async (name) =>
    (await priya("POST", `${at}/locations`, { id: randomUUID(), name })).id ??
    named("location", name);
  const rename = (id, name) => priya("PATCH", `/locations/${id}`, { name });
  const [bay, yard] = [await place("Paint Bay"), await place("Wash Yard")];
  const breakdown = { kind: "work_type", value: "breakdown" };
  const toDana = tell({ people: [dana] });

  await add(
    priya,
    "Line 3 breakdowns",
    "work_order_created",
    [breakdown, { kind: "location", value: line }],
    toDana,
  );
  await add(
    priya,
    LONG,
    "work_order_created",
    [
      breakdown,
      { kind: "asset", value: leveller },
      { kind: "title_words", value: "leveller stuck halfway hydraulic" },
    ],
    toDana,
  );
  await add(priya, "New machines", "asset_created", [], toDana);
  await add(
    priya,
    "Paint Bay changes",
    "location_changed",
    [{ kind: "location", value: bay }],
    toDana,
  );
  await add(priya, "New PMs", "pm_created", [], toDana);
  await add(
    priya,
    "Emergencies",
    "work_order_created",
    [{ kind: "urgency", value: "emergency" }],
    tell({ roles: ["Supervisor"] }),
    false,
  );
  const paused = await add(
    priya,
    "Finished work",
    "work_order_status_moved",
    [],
    tell({ roles: ["Supervisor"] }),
  );
  await priya("POST", `${rules}/${paused}/pause`, {
    version: (await ruleNow(paused)).version,
  });
  // Nobody is a Viewer yet, so its 100 runs tell nobody.
  const busy = await add(
    priya,
    "Wash Yard changes",
    "location_changed",
    [{ kind: "location", value: yard }],
    tell({ roles: ["Viewer"] }),
  );
  const orphan = await add(
    byLena,
    "Seal watch",
    "work_order_created",
    [{ kind: "title_words", value: "seal" }],
    tell({ roles: ["Storekeeper"] }),
  );
  const crew = await ada("POST", `${at}/crews`, { name: "Crew C" });
  await add(
    priya,
    "Night cover",
    "work_order_created",
    [{ kind: "work_type", value: "inspection" }],
    tell({ crews: [crew.id] }),
  );
  await ada("PATCH", `${at}/crews/${crew.id}`, {
    version: crew.version,
    archived: true,
  });

  const raise = (asset_id, title) =>
    priya("POST", `${at}/work-orders`, {
      asset_id,
      title,
      work_type: "breakdown",
      urgency: "high",
    });
  await raise(motor, "Drive motor tripped on overload");
  await raise(motor, "Drive motor coupling failed");
  await raise(leveller, "Dock leveller stuck halfway, hydraulic hose burst");
  await priya("POST", `${at}/assets`, {
    id: randomUUID(),
    name: "Air Handler AH-7",
    location_id: bay,
  });
  await rename(bay, "Paint Bay North");
  await priya("POST", `${at}/pms`, {
    asset_id: motor,
    title: "Check drive motor bearings",
    interval_days: 30,
    start_on: siteToday(new Date(), site.time_zone),
    lead_days: 7,
  });
  // The 101st change in the hour is one more than a rule may run.
  for (let i = 1; i <= 101; i++)
    await rename(yard, i === 101 ? "Wash Yard" : `Wash Yard ${i}`);
  await ada("PATCH", `/people/${lena}/roles`, {
    scope: "site",
    site_id: site.id,
    roles: ["Viewer"],
    from: ["Planner"],
  });

  const byDana = await signedIn("dana.reyes@example.test");
  const inbox = async (as, kind) =>
    (await as("GET", `/notifications?site=${site.id}`)).notifications.filter(
      ({ what }) => what.kind === kind,
    ).length;
  for (const until = Date.now() + 60_000; ; await delay(500)) {
    const got = [
      await inbox(byDana, "automation_rule_notice"),
      await inbox(ada, "automation_rule_paused"),
      (await ruleNow(busy)).state.reason,
      (await ruleNow(orphan)).state.reason,
    ].join();
    if (got === "6,2,too_many_runs,author_gone") break;
    if (Date.now() > until)
      throw new Error(`the automation engine didn't catch up: ${got}`);
  }
  console.log(
    "Automation rules at D02: 10 rules; 6 rule notices for Dana Reyes, 2 pause notices for Ada Admin, 1 for Priya Nair.",
  );
}

async function restored(pool) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL hum.actor = 'system:restore'");
    await client.query(
      `INSERT INTO audit_entry (organisation_id, table_name, record_id, action,
         after_value, sync_seq, created_at, created_by)
       SELECT id, 'restore_completion', gen_random_uuid(), 'restore',
         '{"version": "0.0.0"}', nextval('hum_sync_seq'), now(), 'system:restore'
       FROM organisation`,
    );
    await client.query("UPDATE sync_epoch SET id = gen_random_uuid()");
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
  console.log("Every automation rule is off, as after a restore today.");
}

const steps = { seed, restored };

/** Runs `step` against DATABASE_URL and HUM_URL. */
export async function runAutomation(step = "seed") {
  const run = steps[step];
  if (!run)
    throw new Error(`unknown step ${step}; one of ${Object.keys(steps)}`);
  if (!password) throw new Error("cannot read the fixture password");
  const pool = new pg.Pool({ connectionString: databaseUrl });
  try {
    await run(pool);
  } finally {
    await pool.end();
  }
}

// Run as a command (not imported), from any path, spaces and links included.
if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])
)
  await runAutomation(process.argv[2]);
