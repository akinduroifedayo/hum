#!/usr/bin/env node
// Invented sample data for trying Hum locally: an organisation and site if
// the database is fresh, a Planner, Supervisor, Technician and Storekeeper
// with passwords, a few locations and assets, and work order sub-types
// beneath the six work types (WO rule 5). Run it while `pnpm dev` is up.
// Running it again adds only what is missing.

import { randomUUID } from "node:crypto";
import pg from "pg";

const { createRecord, withActor } = await import("../packages/db/src/index.ts");
const { hashPassword } = await import("../apps/server/src/passwords.ts");

const server = process.env.HUM_URL ?? "http://localhost:4000";
const databaseUrl =
  process.env.DATABASE_URL ?? "postgres://hum@127.0.0.1:54329/hum_dev";
const password = "sample dev password 155";

const people = [
  ["Priya Nair", "priya.nair@example.test", ["Planner"]],
  ["Sam Kim", "sam.kim@example.test", ["Supervisor"]],
  ["Dana Reyes", "dana.reyes@example.test", ["Technician"]],
  ["Luis Ortega", "luis.ortega@example.test", ["Storekeeper"]],
];

const subTypes = [
  ["breakdown", "Electrical fault"],
  ["breakdown", "Mechanical failure"],
  ["corrective", "Belts and drives"],
  ["corrective", "Lubrication"],
  ["preventive", "Filter change"],
  ["inspection", "Thermal survey"],
  ["safety", "Guards and interlocks"],
  ["improvement", "Energy saving"],
];

const setup = await fetch(`${server}/api/setup`).then((r) => r.json());
if (setup.state === "new") {
  const res = await fetch(`${server}/api/setup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      organisation: { name: "Northfield Foods", units: "us" },
      admin: {
        name: "Ada Admin",
        email: "ada.admin@example.test",
        password,
      },
      site: {
        name: "Dallas Plant 02",
        code: "D02",
        time_zone: "America/Chicago",
        currency: "USD",
      },
      client: "phone",
      device_id: randomUUID(),
    }),
  });
  if (!res.ok) throw new Error(`first run failed: ${await res.text()}`);
  console.log("First run: Northfield Foods, Dallas Plant 02 (D02).");
}

const pool = new pg.Pool({ connectionString: databaseUrl });
try {
  const found = await pool.query(
    `SELECT p.id AS admin, p.organisation_id, s.id AS site
     FROM person p JOIN site s ON s.organisation_id = p.organisation_id
     WHERE p.company_role = 'Admin' AND s.deleted_at IS NULL
     ORDER BY p.created_at, s.created_at LIMIT 1`,
  );
  const { admin, organisation_id: organisation, site } = found.rows[0] ?? {};
  if (!admin) throw new Error("no organisation with a company Admin yet");
  const hash = await hashPassword(password);

  await withActor(pool, admin, async (tx) => {
    const exists = async (sql, params) =>
      (await tx.client.query(sql, params)).rowCount > 0;
    for (const [name, email, roles] of people) {
      if (await exists("SELECT 1 FROM login WHERE email = $1", [email]))
        continue;
      const person = await createRecord(tx, "person", {
        organisation_id: organisation,
        name,
      });
      await createRecord(tx, "login", {
        organisation_id: organisation,
        person_id: person.id,
        email,
        password_hash: hash,
      });
      await createRecord(tx, "site_member", {
        site_id: site,
        person_id: person.id,
        roles,
      });
      console.log(`Added ${name} (${roles.join(", ")}): ${email}`);
    }

    const place = async (name, parentId) => {
      const row = await tx.client.query(
        "SELECT id FROM location WHERE site_id = $1 AND name = $2",
        [site, name],
      );
      return (
        row.rows[0]?.id ??
        (
          await createRecord(tx, "location", {
            site_id: site,
            name,
            parent_id: parentId,
          })
        ).id
      );
    };
    const hall = await place("Packaging Hall", null);
    const line = await place("Line 3", hall);
    const dock = await place("Dock 1", null);
    const asset = async (name, locationId, parentId) => {
      const row = await tx.client.query(
        "SELECT id FROM asset WHERE site_id = $1 AND name = $2",
        [site, name],
      );
      return (
        row.rows[0]?.id ??
        (
          await createRecord(tx, "asset", {
            site_id: site,
            name,
            location_id: locationId,
            parent_id: parentId,
          })
        ).id
      );
    };
    const motor = await asset("Drive Motor M-304", line, null);
    await asset("Cooling Fan F-304", line, motor);
    await asset("Palletizer PZ-1", line, null);
    await asset("Dock Leveller DL-1", dock, null);

    for (const [workType, name] of subTypes) {
      if (
        await exists(
          `SELECT 1 FROM work_sub_type
           WHERE organisation_id = $1 AND work_type = $2 AND name = $3`,
          [organisation, workType, name],
        )
      )
        continue;
      await createRecord(tx, "work_sub_type", {
        organisation_id: organisation,
        work_type: workType,
        name,
      });
    }
  });
  console.log(`Sample people sign in with the password "${password}".`);
} finally {
  await pool.end();
}
