#!/usr/bin/env node
/**
 * Extra synthetic records for device check batches (Batch 10b). Run it after
 * `pnpm dev:fixture`, against the same disposable install. Every name and
 * email is made up.
 *
 *   node scripts/dev-fixture-batch.mjs [step]
 *
 * Steps:
 *   seed            (default) the batch records at Dallas Plant 02; run once,
 *                   safe to run again
 *   late-checklist  give "Checklist arrives later" its checklist on Hum and
 *                   start a new sync epoch, so every phone downloads its
 *                   sites again (the restore path, Restore rule 8)
 *   lock            ten wrong sign-ins for Rosa Lindqvist, so People & roles
 *                   shows her Locked for the next 15 minutes
 *   empty-audit     empty this install's Audit trail (the company's history
 *                   before Hum kept one). Read-only checks only: offline
 *                   edits read past roles from the trail, so they may be
 *                   refused here
 *
 * `HUM_FIXTURE=batch` or `HUM_FIXTURE=empty-audit` on `pnpm dev:fixture`
 * (and so on the verify-hum launcher) runs `seed` or `empty-audit` straight
 * after the base fixture.
 */

import fs from "node:fs";
import { fileURLToPath } from "node:url";
import pg from "pg";

const { createRecord, updateRecord, withActor } = await import(
  "../packages/db/src/index.ts"
);

const server = process.env.HUM_URL ?? "http://localhost:4000";
const databaseUrl =
  process.env.DATABASE_URL ?? "postgres://hum@127.0.0.1:54329/hum_dev";

/** The base fixture's shared synthetic password, read where it is kept. */
const password = /const password = "([^"]+)"/.exec(
  fs.readFileSync(new URL("./dev-fixture.mjs", import.meta.url), "utf8"),
)?.[1];

export const BATCH = {
  lateChecklist: "Checklist arrives later",
  documentsFirstOpen: "Documents first open",
  longWorkOrder:
    "Replace the worn drive coupling and realign the infeed conveyor gearbox on the north upper deck before the Monday sanitation shift starts",
  longAsset:
    "Spiral Freezer Infeed Conveyor Drive Gearbox, North Upper Deck, Line 3 (replacement unit awaiting supplier inspection)",
  draftWeek: "Planner draft week sample",
  states: [
    ["Glycol Pump GP-401", "in_service"],
    ["Case Erector CE-402", "out_of_service"],
    ["Spare Gearbox SG-403", "in_storage"],
    ["Old Labeller LB-404", "retired"],
  ],
  locked: ["Rosa Lindqvist", "rosa.lindqvist@example.test", ["Technician"]],
  checklist: [
    ["pass_fail", "Isolate and lock out the conveyor drive"],
    ["reading", "Gearbox oil temperature"],
    ["note", "Note anything unusual about the coupling"],
  ],
};

/** The Monday of the week holding `day` (`YYYY-MM-DD`). */
export const mondayOf = (day) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
};

const addDays = (day, n) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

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

async function signIn(email, typed = password) {
  return api("/api/auth/sign-in", {
    body: {
      email,
      password: typed,
      client: "phone",
      device_id: "0b0a7c4e-5eed-4ba7-8c0d-10b000000001",
    },
  });
}

async function tokenFor(email) {
  const res = await signIn(email);
  if (res.status !== 200 || !res.json?.token)
    throw new Error(`sign-in for ${email} failed: ${res.status}`);
  return res.json.token;
}

/** The base fixture's company Admin and Dallas Plant 02. */
async function base(pool) {
  const found = await pool.query(
    `SELECT p.id AS admin, p.organisation_id, s.id AS site
     FROM person p JOIN site s ON s.organisation_id = p.organisation_id
     WHERE p.company_role = 'Admin' AND s.code = 'D02' AND s.deleted_at IS NULL
     ORDER BY p.created_at LIMIT 1`,
  );
  const row = found.rows[0];
  if (!row) throw new Error("run pnpm dev:fixture first (no D02 site)");
  return {
    admin: row.admin,
    organisation: row.organisation_id,
    site: row.site,
  };
}

const one = async (client, sql, params) =>
  (await client.query(sql, params)).rows[0];

async function seed(pool) {
  const { admin, organisation, site } = await base(pool);
  const personOf = async (email) =>
    (await one(pool, "SELECT person_id FROM login WHERE email = $1", [email]))
      ?.person_id;
  const dana = await personOf("dana.reyes@example.test");
  if (!dana) throw new Error("run pnpm dev:fixture first (no Dana)");

  const made = await withActor(pool, admin, async (tx) => {
    const c = tx.client;
    const line = (
      await one(c, "SELECT id FROM location WHERE site_id = $1 AND name = $2", [
        site,
        "Line 3",
      ])
    ).id;
    const motor = (
      await one(c, "SELECT id FROM asset WHERE site_id = $1 AND name = $2", [
        site,
        "Drive Motor M-304",
      ])
    ).id;
    const dayShift = (
      await one(
        c,
        "SELECT id FROM site_shift WHERE site_id = $1 AND name = 'Day shift'",
        [site],
      )
    ).id;

    // Rosa: the person People & roles shows Locked after the `lock` step.
    const [name, email, roles] = BATCH.locked;
    if (!(await one(c, "SELECT 1 FROM login WHERE email = $1", [email]))) {
      const hash = (
        await one(c, "SELECT password_hash FROM login WHERE email = $1", [
          "dana.reyes@example.test",
        ])
      ).password_hash;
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
    }

    const asset = async (assetName) =>
      (
        await one(c, "SELECT id FROM asset WHERE site_id = $1 AND name = $2", [
          site,
          assetName,
        ])
      )?.id ??
      (
        await createRecord(tx, "asset", {
          site_id: site,
          name: assetName,
          location_id: line,
          parent_id: null,
        })
      ).id;
    const assets = {};
    for (const [assetName] of BATCH.states)
      assets[assetName] = await asset(assetName);
    const longAsset = await asset(BATCH.longAsset);

    const work = async (title, assetId, plan) => {
      const found = await one(
        c,
        "SELECT id FROM work_order WHERE site_id = $1 AND title = $2",
        [site, title],
      );
      if (found) return found.id;
      const now = new Date();
      const order = await createRecord(tx, "work_order", {
        site_id: site,
        asset_id: assetId,
        location_id: line,
        title,
        work_type: "corrective",
        estimated_hours: 1.5,
        status: "approved",
        urgency: "normal",
        priority: 3,
        target_from: now,
        finish_by: new Date(now.getTime() + 14 * 86_400_000),
      });
      await updateRecord(tx, "work_order", order.id, { status: "planned" });
      await updateRecord(tx, "work_order", order.id, plan);
      if (plan.scheduled_day)
        await updateRecord(tx, "work_order", order.id, { status: "scheduled" });
      return order.id;
    };
    await work(BATCH.lateChecklist, motor, { lead_id: dana });
    await work(BATCH.documentsFirstOpen, motor, { lead_id: dana });
    await work(BATCH.longWorkOrder, longAsset, { lead_id: dana });

    // Planner (#175): the week of the base fixture's scheduled order gets
    // locked below; the week after stays a draft with one order on it.
    const scheduled = await one(
      c,
      `SELECT scheduled_day::text AS day FROM work_order
       WHERE site_id = $1 AND scheduled_day IS NOT NULL
       ORDER BY created_at LIMIT 1`,
      [site],
    );
    const lockedWeek = mondayOf(scheduled.day);
    const draftWeek = addDays(lockedWeek, 7);
    await work(BATCH.draftWeek, motor, {
      lead_id: dana,
      scheduled_day: addDays(draftWeek, 1),
      scheduled_shift_id: dayShift,
    });
    return { assets, lockedWeek, draftWeek };
  });

  // Asset states and the week lock go through Hum's own routes, so their
  // events and audit entries are the ones a person's change writes.
  const ada = await tokenFor("ada.admin@example.test");
  for (const [assetName, state] of BATCH.states) {
    const id = made.assets[assetName];
    const now = await one(pool, "SELECT state FROM asset WHERE id = $1", [id]);
    if (now.state === state) continue;
    const res =
      state === "retired"
        ? await api(`/api/assets/${id}/retire`, {
            token: ada,
            body: {
              reason: "Replaced by the new labeller (synthetic)",
              children: "move_up",
              child_ids: [],
            },
          })
        : await api(`/api/assets/${id}/state`, {
            token: ada,
            body: {
              from: now.state,
              to: state,
              reason: "Batch check sample (synthetic)",
            },
          });
    if (res.status !== 200)
      throw new Error(`${assetName} to ${state}: ${res.status}`);
  }
  const priya = await tokenFor("priya.nair@example.test");
  const week = await one(
    pool,
    "SELECT locked FROM planner_week WHERE site_id = $1 AND week_start = $2",
    [site, made.lockedWeek],
  );
  if (!week?.locked) {
    const res = await api(`/api/sites/${site}/weeks/${made.lockedWeek}/lock`, {
      token: priya,
    });
    if (res.status !== 200)
      throw new Error(`locking week ${made.lockedWeek}: ${res.status}`);
  }
  console.log(
    `Batch records at D02: ${BATCH.lateChecklist}, ${BATCH.documentsFirstOpen}, ` +
      `the long work order and asset, assets in all four states, ` +
      `week of ${made.lockedWeek} locked and week of ${made.draftWeek} a draft, ` +
      `${BATCH.locked[0]} (${BATCH.locked[1]}).`,
  );
}

async function lateChecklist(pool) {
  const { admin, site } = await base(pool);
  await withActor(pool, admin, async (tx) => {
    const c = tx.client;
    const order = await one(
      c,
      "SELECT id FROM work_order WHERE site_id = $1 AND title = $2",
      [site, BATCH.lateChecklist],
    );
    if (!order) throw new Error("run the seed step first");
    const steps = await one(
      c,
      "SELECT count(*)::int AS n FROM checklist_step WHERE work_order_id = $1",
      [order.id],
    );
    if (steps.n === 0)
      for (const [i, [kind, title]] of BATCH.checklist.entries())
        await createRecord(tx, "checklist_step", {
          site_id: site,
          work_order_id: order.id,
          position: i + 1,
          kind,
          title,
          ...(kind === "reading"
            ? { reading_min: 20, reading_max: 80, reading_unit: "°C" }
            : {}),
        });
    // A new epoch refuses every phone's cursor: each phone keeps showing
    // its old copy and downloads its sites again from the start.
    await c.query("UPDATE sync_epoch SET id = gen_random_uuid()");
  });
  console.log(
    `${BATCH.lateChecklist} has its checklist on Hum; every phone downloads its sites again.`,
  );
}

async function lock() {
  const [, email] = BATCH.locked;
  let last = 0;
  for (let i = 0; i < 10; i++)
    last = (await signIn(email, "not the password (synthetic)")).status;
  const check = await signIn(email);
  if (check.status !== 429)
    throw new Error(
      `${email} is not locked (last ${last}, then ${check.status})`,
    );
  console.log(`${email} is locked for the next 15 minutes.`);
}

async function emptyAudit(pool) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      "ALTER TABLE audit_entry DISABLE TRIGGER hum_add_only_no_change",
    );
    await client.query("DELETE FROM audit_entry");
    await client.query(
      "ALTER TABLE audit_entry ENABLE TRIGGER hum_add_only_no_change",
    );
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
  console.log("The Audit trail of this install is empty.");
}

export const steps = {
  seed,
  "late-checklist": lateChecklist,
  lock,
  "empty-audit": emptyAudit,
};

/** Runs `step` against DATABASE_URL and HUM_URL. */
export async function runStep(step) {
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
  await runStep(process.argv[2] ?? "seed");
