#!/usr/bin/env node

import { createHash, randomUUID } from "node:crypto";
import pg from "pg";

const { createRecord, updateRecord, withActor } = await import(
  "../packages/db/src/index.ts"
);
const { hashPassword } = await import("../apps/server/src/passwords.ts");
const { applyTriageDecision } = await import("../apps/server/src/triage.ts");

const server = process.env.HUM_URL ?? "http://localhost:4000";
const databaseUrl =
  process.env.DATABASE_URL ?? "postgres://hum@127.0.0.1:54329/hum_dev";
const password = "sample dev password 155";
// `--empty-company`: a first run and nothing else, with its Audit trail left
// empty, for the empty Audit trail and Flags states. Needs a new database.
// `--add-checklist`: also gives the PZ-1 guards order its checklist, after
// a phone has synced it without one, for the not-yet-synced checklist states.
const flags = new Set(process.argv.slice(2));
const emptyCompany = flags.has("--empty-company");
const addChecklist = flags.has("--add-checklist");

const people = [
  ["Priya Nair", "priya.nair@example.test", ["Planner"]],
  ["Sam Kim", "sam.kim@example.test", ["Supervisor"]],
  ["Dana Reyes", "dana.reyes@example.test", ["Technician"]],
  ["Marco Vélez", "marco.velez@example.test", ["Team lead"]],
  ["Ahmed Siddiqui", "ahmed.siddiqui@example.test", ["Technician"]],
  ["Luis Ortega", "luis.ortega@example.test", ["Storekeeper"]],
  // Today by role (#861): a Manager and a Requester with requests of their own.
  ["Mei Tanaka", "mei.tanaka@example.test", ["Manager"]],
  ["Owen Clarke", "owen.clarke@example.test", ["Requester"]],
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

if (process.env.HUM_FIXTURE === "automation")
  (await import("./dev-fixture-automation.mjs")).refuseUnlessLocal();

const setup = await fetch(`${server}/api/setup`).then((r) => r.json());
if (emptyCompany && setup.state !== "new")
  throw new Error(
    "--empty-company needs a new database, and this one has had its first run",
  );
// This run's own device id: the first run stores it on the Admin's session, so
// it ties the database to this run's POST.
const deviceId = randomUUID();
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
      device_id: deviceId,
    }),
  });
  if (!res.ok) throw new Error(`first run failed: ${await res.text()}`);
  console.log("First run: Northfield Foods, Dallas Plant 02 (D02).");
}

const pool = new pg.Pool({ connectionString: databaseUrl });
if (emptyCompany) {
  // The first run writes the company, site, Admin and starter asset types to
  // the add-only audit_entry. This throwaway database drops them, so the
  // trail starts with nothing, company-wide entries included.
  // HUM_URL and DATABASE_URL are set apart, so neither the API saying "new" nor
  // a database that looks like a first run proves DATABASE_URL is the database
  // this run's POST wrote to. Only this run's device id does: the first run
  // stores it on the Admin's session. Before anything is deleted, DATABASE_URL
  // must hold exactly one session with it, and that company must hold the
  // first run and nothing else: only its Admin, no work.
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // ALTER TABLE locks audit_entry; take it first so no entry lands between
    // the check and the delete.
    await client.query(
      "ALTER TABLE audit_entry DISABLE TRIGGER hum_add_only_no_change",
    );
    const { rows } = await client.query(
      `WITH mine AS (
         SELECT organisation_id FROM auth_session WHERE device_id = $1
       )
       SELECT (SELECT count(*) FROM mine)::int AS sessions,
              (SELECT organisation_id FROM mine LIMIT 1) AS company,
              (SELECT count(*) FROM organisation)::int AS companies,
              (SELECT count(*) FROM organisation
                WHERE id IN (SELECT organisation_id FROM mine)
                  AND name = 'Northfield Foods')::int AS named,
              (SELECT count(*) FROM person)::int AS people,
              (SELECT count(*) FROM login WHERE email = 'ada.admin@example.test')::int AS admins,
              (SELECT count(*) FROM work_order)::int AS orders,
              (SELECT count(*) FROM audit_entry
                WHERE organisation_id IS DISTINCT FROM
                  (SELECT organisation_id FROM mine LIMIT 1))::int AS foreign_entries`,
      [deviceId],
    );
    const db = rows[0];
    if (
      db.sessions !== 1 ||
      !db.company ||
      db.named !== 1 ||
      db.companies !== 1 ||
      db.people !== 1 ||
      db.admins !== 1 ||
      db.orders !== 0 ||
      db.foreign_entries !== 0
    )
      throw new Error(
        `--empty-company: DATABASE_URL isn't the database that just had its first run (${JSON.stringify(db)}); nothing was deleted`,
      );
    const gone = await client.query(
      "DELETE FROM audit_entry WHERE organisation_id = $1",
      [db.company],
    );
    await client.query(
      "ALTER TABLE audit_entry ENABLE TRIGGER hum_add_only_no_change",
    );
    await client.query("COMMIT");
    console.log(
      `Empty Audit trail: removed ${gone.rowCount} first-run entries.`,
    );
    console.log(`Sign in as ada.admin@example.test, password "${password}".`);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
  process.exit(0);
}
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
    const palletizer = await asset("Palletizer PZ-1", line, null);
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
    // Sam (Supervisor) works on Crew A, so their Today has a crew strip (#861).
    const sam = await personId("sam.kim@example.test");
    const crewA = await crew("Crew A", dayShift, [dana, marco, sam]);
    const crewAMembers = (
      await tx.client.query("SELECT member_ids FROM site_crew WHERE id = $1", [
        crewA,
      ])
    ).rows[0].member_ids;
    if (!crewAMembers.includes(sam))
      await updateRecord(tx, "site_crew", crewA, {
        member_ids: JSON.stringify([...crewAMembers, sam]),
      });
    await crew("Crew B", nightShift, [ahmed]);

    const work = async (title, plan, assetId = motor) => {
      const found = await tx.client.query(
        "SELECT id FROM work_order WHERE site_id = $1 AND title = $2",
        [site, title],
      );
      if (found.rowCount > 0) return found.rows[0].id;
      const now = new Date();
      const made = await createRecord(tx, "work_order", {
        site_id: site,
        asset_id: assetId,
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
      return made.id;
    };
    await work("Replace bearing on M-304", {
      lead_id: dana,
      assignee_ids: JSON.stringify([marco, ahmed]),
      crew_id: crewA,
      scheduled_day: nextWeekday(today),
      scheduled_shift_id: dayShift,
    });
    await work("Check cooling fan F-304 vibration", { lead_id: marco });

    // Dana's order with no checklist until `--add-checklist`: sync a phone,
    // add the checklist, then have the phone's next pull refused or failed.
    const guards = await work(
      "Inspect palletizer PZ-1 guards",
      { lead_id: dana },
      palletizer,
    );
    if (
      addChecklist &&
      !(await exists("SELECT 1 FROM checklist_step WHERE work_order_id = $1", [
        guards,
      ]))
    ) {
      const steps = [
        { kind: "pass_fail", title: "Guard panels fitted and undamaged" },
        { kind: "pass_fail", title: "Light curtain stops the infeed" },
        {
          kind: "reading",
          title: "Interlock stop time",
          reading_min: 0,
          reading_max: 0.5,
          reading_unit: "s",
        },
      ];
      for (const [i, step] of steps.entries())
        await createRecord(tx, "checklist_step", {
          site_id: site,
          work_order_id: guards,
          position: i + 1,
          required: true,
          ...step,
        });
      console.log("Added the checklist to Inspect palletizer PZ-1 guards");
    }
  });

  // Owen's requests (#861): one in each state, decided by Priya as triage
  // decides them, so his Today shows Sent, Approved, Merged and Rejected.
  const who = async (email) =>
    (await pool.query("SELECT person_id FROM login WHERE email = $1", [email]))
      .rows[0].person_id;
  const owen = await who("owen.clarke@example.test");
  const priya = await who("priya.nair@example.test");
  const sent = await pool.query(
    "SELECT 1 FROM request WHERE site_id = $1 AND created_by = $2",
    [site, owen],
  );
  if (sent.rowCount === 0) {
    const hash = () => createHash("sha256").update(randomUUID()).digest("hex");
    const assetId = async (name) =>
      (
        await pool.query(
          "SELECT id, location_id FROM asset WHERE site_id = $1 AND name = $2",
          [site, name],
        )
      ).rows[0];
    const ask = async (assetName, description) => {
      const thing = await assetId(assetName);
      return withActor(
        pool,
        owen,
        async (tx) =>
          (
            await createRecord(tx, "request", {
              id: randomUUID(),
              site_id: site,
              asset_id: thing.id,
              location_id: thing.location_id,
              description,
              token_hash: hash(),
              device_hash: hash(),
              ip_hash: hash(),
            })
          ).id,
      );
    };
    const decide = (requestId, decision) =>
      withActor(pool, priya, async (tx) => {
        const done = await applyTriageDecision(tx, priya, requestId, decision);
        if ("error" in done)
          throw new Error(`triage ${decision.kind}: ${done.error}`);
      });
    const bearing = (
      await pool.query(
        "SELECT id FROM work_order WHERE site_id = $1 AND title = $2",
        [site, "Replace bearing on M-304"],
      )
    ).rows[0].id;
    await ask("Dock Leveller DL-1", "Dock leveller stops halfway up");
    await decide(
      await ask("Cooling Fan F-304", "Fan guard rattles at full speed"),
      {
        kind: "approve",
        work_order_id: randomUUID(),
        title: "Secure fan guard on F-304",
        work_type: "corrective",
        urgency: "normal",
      },
    );
    await decide(await ask("Drive Motor M-304", "Drive motor M-304 runs hot"), {
      kind: "merge",
      work_order_id: bearing,
    });
    await decide(
      await ask("Palletizer PZ-1", "Palletizer light curtain beeps"),
      { kind: "reject", reason: "The beep is the normal start warning." },
    );
    console.log("Added Owen's requests: Sent, Approved, Merged, Rejected");
  }
  console.log(`Sample people sign in with the password "${password}".`);
} finally {
  await pool.end();
}

// HUM_FIXTURE=batch or empty-audit: the Batch 10b device check seeds
// (scripts/dev-fixture-batch.mjs); HUM_FIXTURE=demo: the #179 work check
// demo (scripts/dev-fixture-demo.mjs); HUM_FIXTURE=pms: the #518 PMs
// (scripts/dev-fixture-pms.mjs); HUM_FIXTURE=meter-pms: the #519 meter PMs
// (scripts/dev-fixture-meter-pms.mjs); HUM_FIXTURE=automation: automation rules
// (scripts/dev-fixture-automation.mjs); HUM_FIXTURE=late-fixes: late evidence
// about temporary fixes (scripts/dev-fixture-late-fixes.mjs). Each runs after
// the base fixture.
const extra = process.env.HUM_FIXTURE;
if (extra === "demo") {
  const { runDemo } = await import("./dev-fixture-demo.mjs");
  await runDemo();
} else if (extra === "pms") {
  const { runPms } = await import("./dev-fixture-pms.mjs");
  await runPms();
} else if (extra === "meter-pms") {
  const { runMeterPms } = await import("./dev-fixture-meter-pms.mjs");
  await runMeterPms();
} else if (extra === "automation") {
  const { runAutomation } = await import("./dev-fixture-automation.mjs");
  await runAutomation();
} else if (extra === "late-fixes") {
  const { runLateFixes } = await import("./dev-fixture-late-fixes.mjs");
  await runLateFixes();
} else if (extra !== undefined) {
  const step = { batch: "seed", "empty-audit": "empty-audit" }[extra];
  if (!step)
    throw new Error(
      `HUM_FIXTURE=${extra}: use batch, empty-audit, demo, pms, meter-pms, automation or late-fixes`,
    );
  const { runStep } = await import("./dev-fixture-batch.mjs");
  await runStep(step);
}
