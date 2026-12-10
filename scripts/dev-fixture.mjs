#!/usr/bin/env node

import { randomUUID } from "node:crypto";
import pg from "pg";

const { createRecord, updateRecord, withActor } = await import(
  "../packages/db/src/index.ts"
);
const { hashPassword } = await import("../apps/server/src/passwords.ts");

const server = process.env.HUM_URL ?? "http://localhost:4000";
const databaseUrl =
  process.env.DATABASE_URL ?? "postgres://hum@127.0.0.1:54329/hum_dev";
const password = "sample dev password 155";

const people = [
  ["Priya Nair", "priya.nair@example.test", ["Planner"]],
  ["Sam Kim", "sam.kim@example.test", ["Supervisor"]],
  ["Dana Reyes", "dana.reyes@example.test", ["Technician"]],
  ["Marco Vélez", "marco.velez@example.test", ["Team lead"]],
  ["Ahmed Siddiqui", "ahmed.siddiqui@example.test", ["Technician"]],
  ["Luis Ortega", "luis.ortega@example.test", ["Storekeeper"]],
];

/** The next Monday to Friday on or after `from`, as `YYYY-MM-DD`. */
const nextWeekday = (from) => {
  const day = new Date(from);
  while (day.getUTCDay() === 0 || day.getUTCDay() === 6)
    day.setUTCDate(day.getUTCDate() + 1);
  return day.toISOString().slice(0, 10);
};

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

    // Crews and shifts (#157): a Mon–Fri day shift and a 4 on / 4 off night.
    const personId = async (email) =>
      (
        await tx.client.query("SELECT person_id FROM login WHERE email = $1", [
          email,
        ])
      ).rows[0].person_id;
    const dana = await personId("dana.reyes@example.test");
    const marco = await personId("marco.velez@example.test");
    const ahmed = await personId("ahmed.siddiqui@example.test");
    const today = new Date().toISOString().slice(0, 10);
    const shift = async (name, fields) =>
      (
        await tx.client.query(
          "SELECT id FROM site_shift WHERE site_id = $1 AND name = $2",
          [site, name],
        )
      ).rows[0]?.id ??
      (await createRecord(tx, "site_shift", { site_id: site, name, ...fields }))
        .id;
    const dayShift = await shift("Day shift", {
      start_time: "06:00",
      end_time: "14:00",
      rotation_kind: "weekly",
      days_of_week: [1, 2, 3, 4, 5],
      effective_on: "2026-11-30",
    });
    const nightShift = await shift("Night shift", {
      start_time: "18:00",
      end_time: "06:00",
      rotation_kind: "cycle",
      cycle_pattern: [true, true, true, true, false, false, false, false],
      effective_on: "2026-12-01",
    });
    const crew = async (name, shiftId, members) =>
      (
        await tx.client.query(
          "SELECT id FROM site_crew WHERE site_id = $1 AND name = $2",
          [site, name],
        )
      ).rows[0]?.id ??
      (
        await createRecord(tx, "site_crew", {
          site_id: site,
          name,
          shift_id: shiftId,
          member_ids: JSON.stringify(members),
        })
      ).id;
    const crewA = await crew("Crew A", dayShift, [dana, marco]);
    await crew("Crew B", nightShift, [ahmed]);

    const work = async (title, plan) => {
      if (
        await exists(
          "SELECT 1 FROM work_order WHERE site_id = $1 AND title = $2",
          [site, title],
        )
      )
        return;
      const now = new Date();
      const made = await createRecord(tx, "work_order", {
        site_id: site,
        asset_id: motor,
        location_id: line,
        title,
        work_type: "corrective",
        estimated_hours: 2.5,
        status: "approved",
        urgency: "normal",
        priority: 3,
        target_from: now,
        finish_by: new Date(now.getTime() + 7 * 86_400_000),
      });
      await updateRecord(tx, "work_order", made.id, { status: "planned" });
      await updateRecord(tx, "work_order", made.id, plan);
      // Scheduled needs a day and a shift (WO rule 7).
      if (plan.scheduled_day)
        await updateRecord(tx, "work_order", made.id, { status: "scheduled" });
      console.log(`${plan.scheduled_day ? "Scheduled" : "Planned"} ${title}`);
    };
    await work("Replace bearing on M-304", {
      lead_id: dana,
      assignee_ids: JSON.stringify([marco, ahmed]),
      crew_id: crewA,
      scheduled_day: nextWeekday(today),
      scheduled_shift_id: dayShift,
    });
    await work("Check cooling fan F-304 vibration", { lead_id: marco });
  });
  console.log(`Sample people sign in with the password "${password}".`);
} finally {
  await pool.end();
}

// HUM_FIXTURE=batch or empty-audit: the Batch 10b device check seeds
// (scripts/dev-fixture-batch.mjs); HUM_FIXTURE=demo: the #179 work check
// demo (scripts/dev-fixture-demo.mjs). Each runs after the base fixture.
const extra = process.env.HUM_FIXTURE;
if (extra === "demo") {
  const { runDemo } = await import("./dev-fixture-demo.mjs");
  await runDemo();
} else if (extra !== undefined) {
  const step = { batch: "seed", "empty-audit": "empty-audit" }[extra];
  if (!step)
    throw new Error(`HUM_FIXTURE=${extra}: use batch, empty-audit or demo`);
  const { runStep } = await import("./dev-fixture-batch.mjs");
  await runStep(step);
}
