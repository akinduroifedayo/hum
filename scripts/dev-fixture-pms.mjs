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
 * - two PMs on Drive Motor M-304: the bearing one has opened its work
 *   order; the terminal box one finished its first cycle early
 * - a floating filter change on Cooling Fan F-304 with work defaults, not due yet
 * - a weekly guard check on Palletizer PZ-1 with a 20% tolerance of its own
 *   and one skipped cycle in its history
 * - a hinge check on Dock Leveller DL-1, paused because DL-1 is Out of service
 * - a film carriage check on Stretch Wrapper SW-2, ended because SW-2 is retired
 * and adds Hana Kowalczyk, a Viewer at D02.
 */

import fs from "node:fs";
import { fileURLToPath } from "node:url";
import pg from "pg";

const { createRecord, updateRecord, withActor } = await import(
  "../packages/db/src/index.ts"
);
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

  const wrapper = "Stretch Wrapper SW-2";
  await withActor(pool, admin, async (tx) => {
    if (
      await one(
        tx.client,
        "SELECT 1 FROM asset WHERE site_id = $1 AND name = $2",
        [site, wrapper],
      )
    )
      return;
    const line = await one(
      tx.client,
      "SELECT location_id FROM asset WHERE site_id = $1 AND name = 'Drive Motor M-304'",
      [site],
    );
    await createRecord(tx, "asset", {
      site_id: site,
      name: wrapper,
      location_id: line.location_id,
      parent_id: null,
    });
  });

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
  const dana = await tokenFor("dana.reyes@example.test");
  const must = async (what, path, token, body, method = "POST") => {
    const res = await api(path, { token, body, method });
    if (res.status !== 200)
      throw new Error(`${what}: ${res.status} ${JSON.stringify(res.json)}`);
    return res.json;
  };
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
  const terminal = await add(priya, "Drive Motor M-304", {
    title: "Check drive motor terminal box",
    interval_days: 28,
    start_on: dayFrom(-19),
    lead_days: 10,
  });
  if (terminal) {
    // Through the work order's own steps, so the PM scores the cycle itself.
    const order = await one(
      pool,
      "SELECT id FROM work_order WHERE pm_id = $1 AND status = 'approved'",
      [terminal.pm.id],
    );
    const wo = `/api/work-orders/${order.id}`;
    await must("planning", `${wo}/plan`, priya, { from: "approved" });
    const priyaId = (
      await one(pool, "SELECT person_id FROM login WHERE email = $1", [
        "priya.nair@example.test",
      ])
    ).person_id;
    await withActor(pool, priyaId, async (tx) =>
      updateRecord(tx, "work_order", order.id, {
        // Day shift works Monday to Friday.
        scheduled_day: [0, 1, 2]
          .map(dayFrom)
          .find((day) => new Date(day).getUTCDay() % 6 !== 0),
        scheduled_shift_id: (
          await one(
            tx.client,
            "SELECT id FROM site_shift WHERE site_id = $1 AND name = 'Day shift'",
            [site],
          )
        ).id,
      }),
    );
    await must("scheduling", `${wo}/schedule`, priya, { from: "planned" });
    await must("starting", `${wo}/start`, dana, { from: "scheduled" });
    // Preventive close-out needs a checklist and fields this fixture doesn't
    // fill, so Ada lifts the site's rule for the one completion and puts it back.
    const settingPath = `/api/sites/${site}/close-out-settings`;
    const setting = await must(
      "reading close-out",
      settingPath,
      ada,
      undefined,
      "GET",
    );
    const lists = Object.fromEntries(
      Object.entries(setting.lists).map(([type, three]) => [
        type,
        Object.fromEntries(
          Object.entries(three).map(([list, entries]) => [
            list,
            entries.map((e) => ({
              key: e.key,
              name: e.name,
              retired: e.retired_at !== null,
            })),
          ]),
        ),
      ]),
    );
    const save = async (rules) =>
      await must(
        "saving close-out",
        settingPath,
        ada,
        {
          version: (
            await must("reading close-out", settingPath, ada, undefined, "GET")
          ).version,
          rules,
          lists,
        },
        "PUT",
      );
    await save({
      ...setting.rules,
      preventive: { required: [], close_automatically: false },
    });
    try {
      await must("completing", `${wo}/complete`, dana, {
        from: "in_progress",
      });
    } finally {
      await save(setting.rules);
    }
  }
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

  const ended = await add(priya, wrapper, {
    title: "Check stretch wrapper film carriage",
    interval_days: 14,
    start_on: dayFrom(-3),
    lead_days: 2,
  });
  if (ended)
    await must(
      `retiring ${wrapper}`,
      `/api/assets/${ended.pm.asset_id}/retire`,
      ada,
      {
        reason: "Replaced by the new wrapper on Line 3.",
        children: "move_up",
        child_ids: [],
      },
    );

  console.log(
    `PMs at D02: six on five assets, one open work order made by a PM, ` +
      `one cycle done early, one skipped, one paused, one ended. ` +
      `${viewer[0]} (${viewer[1]}) is a Viewer.`,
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
