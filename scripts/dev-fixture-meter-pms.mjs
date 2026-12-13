#!/usr/bin/env node
/**
 * Meter and whichever-comes-first asset PMs (#519) on top of the base
 * fixture, at Dallas Plant 02. Six assets, each with one meter and one PM.
 * Every name is made up.
 *
 *   HUM_FIXTURE=meter-pms pnpm dev:fixture
 *   node scripts/dev-fixture-meter-pms.mjs   (again later; safe to repeat)
 *
 * Readings count back from now, so each run shows the same states:
 * - Air Compressor AC-7: meter-only, fixed, every 500 hr from 13,400; last
 *   confirmed 14,280, so next due 14,400 and the order opens at 14,350
 * - Boiler Feed Pump BP-2: every 90 days or 1,000 hr, with a forecast
 * - Glycol Chiller CH-1: meter-only with one reading, so no forecast
 * - Hydraulic Press HP-3: a stroke counter past its lead point, order open
 * - Conveyor Gearbox GB-5: a lower reading waits to be checked
 * - Vacuum Pump VP-4: meter-only, its order open and past the due reading
 */

import { randomUUID } from "node:crypto";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import pg from "pg";

const { createRecord, withActor } = await import("../packages/db/src/index.ts");

const server = process.env.HUM_URL ?? "http://localhost:4000";
const databaseUrl =
  process.env.DATABASE_URL ?? "postgres://hum@127.0.0.1:54329/hum_dev";

const password = /const password = "([^"]+)"/.exec(
  fs.readFileSync(new URL("./dev-fixture.mjs", import.meta.url), "utf8"),
)?.[1];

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
      device_id: "0b0a7c4e-5eed-4ba7-8c0d-17900000d519",
    },
  });
  if (res.status !== 200 || !res.json?.token)
    throw new Error(`sign-in for ${email} failed: ${res.status}`);
  return res.json.token;
}

const dayFrom = (days) =>
  new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const timeFrom = (days) =>
  new Date(Date.now() + days * 86_400_000).toISOString();

const one = async (client, sql, params) =>
  (await client.query(sql, params)).rows[0];

/**
 * Each asset's meter, its PM and its readings, in the order made: a PM made
 * before its readings counts them, so the order opens and can fall overdue.
 * `start` is the meter's starting reading, `days` ago.
 */
const scenarios = [
  {
    asset: "Air Compressor AC-7",
    meter: { name: "Run hours", kind: "hours", unit: "hr" },
    start: [14_000, -20],
    before: [
      [14_140, -12],
      [14_280, -4],
    ],
    pm: {
      title: "Change air compressor oil",
      meter_interval: 500,
      start_reading: 13_400,
    },
    after: [],
  },
  {
    asset: "Boiler Feed Pump BP-2",
    meter: { name: "Pump hours", kind: "hours", unit: "hr" },
    start: [2_100, -20],
    before: [
      [2_300, -10],
      [2_500, -1],
    ],
    pm: {
      title: "Service boiler feed pump seals",
      interval_days: 90,
      start_on: dayFrom(-30),
      lead_days: 7,
      meter_interval: 1_000,
      start_reading: 2_000,
    },
    after: [],
  },
  {
    asset: "Glycol Chiller CH-1",
    meter: { name: "Compressor hours", kind: "hours", unit: "hr" },
    start: [5_000, -2],
    before: [],
    pm: {
      title: "Inspect glycol chiller compressor",
      meter_interval: 2_000,
      start_reading: 4_000,
    },
    after: [],
  },
  {
    asset: "Hydraulic Press HP-3",
    meter: { name: "Press strokes", kind: "counter", unit: "strokes" },
    start: [8_000, -20],
    before: [],
    pm: {
      title: "Check hydraulic press platen guides",
      meter_interval: 10_000,
      start_reading: 0,
    },
    after: [
      [9_200, -6],
      [9_500, -1],
    ],
  },
  {
    asset: "Conveyor Gearbox GB-5",
    meter: { name: "Gearbox hours", kind: "hours", unit: "hr" },
    start: [1_000, -10],
    before: [[1_150, -3]],
    pm: {
      title: "Change conveyor gearbox oil",
      meter_interval: 500,
      start_reading: 1_000,
    },
    // Lower than the last confirmed reading, so it waits to be checked.
    after: [[1_100, -1]],
  },
  {
    asset: "Vacuum Pump VP-4",
    meter: { name: "Vacuum pump hours", kind: "hours", unit: "hr" },
    start: [100, -20],
    before: [],
    pm: {
      title: "Replace vacuum pump vanes",
      meter_interval: 250,
      start_reading: 0,
    },
    after: [[300, -8]],
  },
];

export async function seedMeterPms(pool) {
  const found = await one(
    pool,
    `SELECT p.id AS admin, s.id AS site,
       (SELECT location_id FROM asset WHERE site_id = s.id AND name = 'Drive Motor M-304') AS line
     FROM person p JOIN site s ON s.organisation_id = p.organisation_id
     WHERE p.company_role = 'Admin' AND s.code = 'D02' AND s.deleted_at IS NULL
     ORDER BY p.created_at LIMIT 1`,
  );
  if (!found?.line) throw new Error("run pnpm dev:fixture first (no D02 site)");
  const { admin, site, line } = found;

  const priya = await tokenFor("priya.nair@example.test");
  const dana = await tokenFor("dana.reyes@example.test");
  const must = async (what, path, token, body, method = "POST", ok = 200) => {
    const res = await api(path, { token, body, method });
    if (res.status !== ok)
      throw new Error(`${what}: ${res.status} ${JSON.stringify(res.json)}`);
    return res.json;
  };
  const pmPath = `/api/sites/${site}/pms`;
  const listed = await must("listing PMs", pmPath, priya, undefined, "GET");
  const have = new Set(listed.pms.map((pm) => pm.title));

  const assetFor = (name) =>
    withActor(pool, admin, async (tx) => {
      const row = await one(
        tx.client,
        "SELECT id FROM asset WHERE site_id = $1 AND name = $2 AND deleted_at IS NULL",
        [site, name],
      );
      if (row) return row.id;
      return (
        await createRecord(tx, "asset", {
          site_id: site,
          name,
          location_id: line,
          parent_id: null,
        })
      ).id;
    });
  const read = (meter, [value, days]) =>
    must(
      `reading ${value} on ${meter}`,
      `/api/sites/${site}/meters/${meter}/readings`,
      dana,
      { id: randomUUID(), value, source: "typed", recorded_at: timeFrom(days) },
    );

  let added = 0;
  for (const s of scenarios) {
    if (have.has(s.pm.title)) continue;
    const asset = await assetFor(s.asset);
    const existing = await one(
      pool,
      "SELECT id FROM meter WHERE site_id = $1 AND asset_id = $2 AND name = $3 AND deleted_at IS NULL",
      [site, asset, s.meter.name],
    );
    const meter =
      existing?.id ??
      (
        await must(
          `adding ${s.meter.name} on ${s.asset}`,
          `/api/sites/${site}/assets/${asset}/meters`,
          priya,
          {
            ...s.meter,
            starting_reading: {
              id: randomUUID(),
              value: s.start[0],
              source: "typed",
              recorded_at: timeFrom(s.start[1]),
            },
          },
        )
      ).meter.id;
    if (!existing) for (const reading of s.before) await read(meter, reading);
    await must(
      `adding ${s.pm.title}`,
      pmPath,
      priya,
      {
        asset_id: asset,
        mode: "fixed",
        sub_type_id: null,
        estimated_hours: null,
        default_crew_id: null,
        urgency: "normal",
        meter_id: meter,
        ...s.pm,
      },
      "POST",
      201,
    );
    if (!existing) for (const reading of s.after) await read(meter, reading);
    added += 1;
  }

  console.log(
    `Meter PMs at D02: added ${added} of six. One meter-only, one combined ` +
      `with a forecast, one with no forecast, one order open, one reading ` +
      `to check, one overdue.`,
  );
}

export async function runMeterPms() {
  if (!password) throw new Error("cannot read the fixture password");
  const pool = new pg.Pool({ connectionString: databaseUrl });
  try {
    await seedMeterPms(pool);
  } finally {
    await pool.end();
  }
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])
)
  await runMeterPms();
