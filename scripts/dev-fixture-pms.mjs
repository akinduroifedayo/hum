#!/usr/bin/env node
/**
 * Time-based asset PMs (#518) on top of the base fixture, at Dallas Plant 02,
 * for the PM list, PM page, setup and a work order made by a PM. Every name
 * is made up.
 *
 *   HUM_FIXTURE=pms pnpm dev:fixture
 *   node scripts/dev-fixture-pms.mjs        (again later; safe to repeat)
 *
 * Dates count from today, so each run shows the same states:
 * - two PMs on Drive Motor M-304 due the same week; the bearing one has
 *   opened its work order
 * - a floating filter change on Cooling Fan F-304 with work defaults, not due yet
 * - a weekly guard check on Palletizer PZ-1 with a 20% tolerance of its own
 *   and one skipped cycle in its history
 * - a hinge check on Dock Leveller DL-1, paused because DL-1 is Out of service
 * and adds Hana Kowalczyk, a Viewer at D02.
 */

import fs from "node:fs";
import { fileURLToPath } from "node:url";
import pg from "pg";

const { createRecord, withActor } = await import("../packages/db/src/index.ts");
const { hashPassword } = await import("../apps/server/src/passwords.ts");

const server = process.env.HUM_URL ?? "http://localhost:4000";
const databaseUrl =
  process.env.DATABASE_URL ?? "postgres://hum@127.0.0.1:54329/hum_dev";

const password = /const password = "([^"]+)"/.exec(
  fs.readFileSync(new URL("./dev-fixture.mjs", import.meta.url), "utf8"),
)?.[1];

const viewer = ["Hana Kowalczyk", "hana.kowalczyk@example.test"];

async function api(path, { token, body, method = "POST" } = {}) {
  const res = await fetch(`${server}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null };
}

async function tokenFor(email) {
  const res = await api("/api/auth/sign-in", {
    body: {
      email,
      password,
      client: "phone",
      device_id: "0b0a7c4e-5eed-4ba7-8c0d-17900000d518",
    },
  });
  if (res.status !== 200 || !res.json?.token)
    throw new Error(`sign-in for ${email} failed: ${res.status}`);
  return res.json.token;
}

/** Today plus `days`, as `YYYY-MM-DD`. */
const dayFrom = (days) =>
  new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

const one = async (client, sql, params) =>
  (await client.query(sql, params)).rows[0];

export async function seedPms(pool) {
  const found = await one(
    pool,
    `SELECT p.id AS admin, p.organisation_id, s.id AS site
     FROM person p JOIN site s ON s.organisation_id = p.organisation_id
     WHERE p.company_role = 'Admin' AND s.code = 'D02' AND s.deleted_at IS NULL
     ORDER BY p.created_at LIMIT 1`,
  );
  if (!found) throw new Error("run pnpm dev:fixture first (no D02 site)");
  const { admin, organisation_id: organisation, site } = found;

  await withActor(pool, admin, async (tx) => {
    const there = await one(tx.client, "SELECT 1 FROM login WHERE email = $1", [
      viewer[1],
    ]);
    if (there) return;
    const person = await createRecord(tx, "person", {
      organisation_id: organisation,
      name: viewer[0],
    });
    await createRecord(tx, "login", {
      organisation_id: organisation,
      person_id: person.id,
      email: viewer[1],
      password_hash: await hashPassword(password),
    });
    await createRecord(tx, "site_member", {
      site_id: site,
      person_id: person.id,
      roles: ["Viewer"],
    });
  });

  const assetId = async (name) => {
    const row = await one(
      pool,
      "SELECT id, state FROM asset WHERE site_id = $1 AND name = $2",
      [site, name],
    );
    if (!row) throw new Error(`run pnpm dev:fixture first (no ${name})`);
    return row;
  };
  const refs = await one(
    pool,
    `SELECT (SELECT id FROM site_crew WHERE site_id = $1 AND name = 'Crew A') AS crew,
            (SELECT t.id FROM work_sub_type t JOIN site s ON s.organisation_id = t.organisation_id
              WHERE s.id = $1 AND t.work_type = 'preventive' AND t.name = 'Filter change') AS filter`,
    [site],
  );

  const priya = await tokenFor("priya.nair@example.test");
  const ada = await tokenFor("ada.admin@example.test");
  const pmPath = `/api/sites/${site}/pms`;
  const listed = await api(pmPath, { method: "GET", token: priya });
  if (listed.status !== 200)
    throw new Error(
      `listing PMs: ${listed.status} ${JSON.stringify(listed.json)}`,
    );
  const have = new Set(listed.json.pms.map((pm) => pm.title));

  const add = async (token, asset, fields) => {
    if (have.has(fields.title)) return null;
    const made = await api(pmPath, {
      token,
      body: {
        asset_id: (await assetId(asset)).id,
        mode: "fixed",
        lead_days: 0,
        sub_type_id: null,
        estimated_hours: null,
        default_crew_id: null,
        urgency: "normal",
        ...fields,
      },
    });
    if (made.status !== 201)
      throw new Error(
        `adding ${fields.title}: ${made.status} ${JSON.stringify(made.json)}`,
      );
    return made.json;
  };

  await add(priya, "Drive Motor M-304", {
    title: "Inspect drive motor bearings",
    interval_days: 28,
    start_on: dayFrom(-20),
    lead_days: 10,
    estimated_hours: 1,
    default_crew_id: refs.crew,
  });
  await add(priya, "Drive Motor M-304", {
    title: "Check drive motor terminal box",
    interval_days: 28,
    start_on: dayFrom(-19),
    lead_days: 3,
  });
  await add(priya, "Cooling Fan F-304", {
    title: "Change cooling fan filter",
    mode: "floating",
    interval_days: 90,
    start_on: dayFrom(30),
    lead_days: 7,
    sub_type_id: refs.filter,
    estimated_hours: 1.5,
    default_crew_id: refs.crew,
    urgency: "high",
  });
  const guards = await add(ada, "Palletizer PZ-1", {
    title: "Check palletizer guards and interlocks",
    interval_days: 7,
    start_on: dayFrom(-1),
    lead_days: 2,
    tolerance_share: 0.2,
  });
  if (guards) {
    const skipped = await api(`${pmPath}/${guards.pm.id}/skip`, {
      token: priya,
      body: {
        cycle_index: guards.pm.cycle_index,
        reason: "Line 3 stopped all week for the conveyor refit.",
      },
    });
    if (skipped.status !== 200)
      throw new Error(
        `skipping a guards cycle: ${skipped.status} ${JSON.stringify(skipped.json)}`,
      );
  }
  await add(priya, "Dock Leveller DL-1", {
    title: "Lubricate dock leveller hinges",
    interval_days: 60,
    start_on: dayFrom(10),
    lead_days: 5,
  });
  const leveller = await assetId("Dock Leveller DL-1");
  if (leveller.state === "in_service") {
    const paused = await api(`/api/assets/${leveller.id}/state`, {
      token: priya,
      body: {
        from: "in_service",
        to: "out_of_service",
        reason: "Hydraulic pump sent out for repair.",
      },
    });
    if (paused.status !== 200)
      throw new Error(
        `taking DL-1 out of service: ${paused.status} ${JSON.stringify(paused.json)}`,
      );
  }

  console.log(
    `PMs at D02: five on four assets, one work order made by a PM, one ` +
      `skipped cycle, one paused. ${viewer[0]} (${viewer[1]}) is a Viewer.`,
  );
}

export async function runPms() {
  if (!password) throw new Error("cannot read the fixture password");
  const pool = new pg.Pool({ connectionString: databaseUrl });
  try {
    await seedPms(pool);
  } finally {
    await pool.end();
  }
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])
)
  await runPms();
