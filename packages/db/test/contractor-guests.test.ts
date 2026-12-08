import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
  type ActorTx,
  createRecord,
  type Organisation,
  type RecordFields,
  type Site,
  updateRecord,
  withActor,
} from "../src/records.ts";
import { freshDatabase } from "../src/testing.ts";

// Contractor guests (#176; Assets rule 8): a kind of login, never a role.
// Sample: Kai Brandt of Northside Mechanical is a guest at Lakeside Plant.

const ADMIN = "person:ada-admin";
const HASH = "scrypt$sample";

async function place(tx: ActorTx) {
  const org = await createRecord<Organisation>(tx, "organisation", {
    name: "Lakeside Foods",
  });
  const site = await createRecord<Site>(tx, "site", {
    organisation_id: org.id,
    name: "Lakeside Plant",
    code: "LAK",
    time_zone: "America/Chicago",
    currency: "USD",
  });
  const hall = await createRecord<RecordFields>(tx, "location", {
    site_id: site.id,
    name: "Packaging Hall",
  });
  return { org, site, hall };
}

async function login(
  tx: ActorTx,
  org: string,
  name: string,
  kind: "staff" | "guest",
) {
  const p = await createRecord<RecordFields>(tx, "person", {
    organisation_id: org,
    name,
  });
  await createRecord(tx, "login", {
    organisation_id: org,
    person_id: p.id,
    email: `${name.split(" ")[0]?.toLowerCase()}@example.test`,
    password_hash: HASH,
    kind,
  });
  return p.id;
}

describe("contractor guests in the database", () => {
  let db: Awaited<ReturnType<typeof freshDatabase>>;
  let org: string;
  let site: string;
  let hall: string;
  let tech: string;
  let guest: string;

  before(async () => {
    db = await freshDatabase();
    await withActor(db.pool, ADMIN, async (tx) => {
      const made = await place(tx);
      org = made.org.id;
      site = made.site.id;
      hall = made.hall.id;
      tech = await login(tx, org, "Dana Reyes", "staff");
      await createRecord(tx, "site_member", {
        site_id: site,
        person_id: tech,
        roles: ["Technician"],
      });
      guest = await login(tx, org, "Kai Brandt", "guest");
      await createRecord(tx, "site_guest", {
        site_id: site,
        person_id: guest,
        ends_on: "2099-12-31",
      });
    });
  });
  after(() => db.close());

  const write = <T>(fn: (tx: ActorTx) => Promise<T>, actor = ADMIN) =>
    withActor(db.pool, actor, fn);

  it("never gives a guest a role or turns a login into another kind", async () => {
    await assert.rejects(
      write((tx) =>
        createRecord(tx, "site_member", {
          site_id: site,
          person_id: guest,
          roles: ["Technician"],
        }),
      ),
      /guest_has_roles/,
    );
    await assert.rejects(
      write((tx) =>
        createRecord(tx, "site_member", {
          site_id: site,
          person_id: guest,
          roles: [],
        }),
      ),
      /guest_has_roles/,
    );
    await assert.rejects(
      write((tx) =>
        updateRecord(tx, "person", guest, { company_role: "Viewer" }),
      ),
      /guest_has_roles/,
    );
    const staffLogin = await db.pool.query<{ id: string }>(
      "SELECT id FROM login WHERE person_id = $1",
      [tech],
    );
    await assert.rejects(
      write((tx) =>
        updateRecord(tx, "login", staffLogin.rows[0]?.id as string, {
          kind: "guest",
        }),
      ),
      /login_kind_fixed/,
    );
    await assert.rejects(
      write((tx) =>
        createRecord(tx, "site_guest", {
          site_id: site,
          person_id: tech,
          ends_on: "2099-12-31",
        }),
      ),
      /site_guest_not_guest/,
    );
  });

  it("assigns a guest as another person on the work, never as its lead", async () => {
    const wo = await write((tx) =>
      createRecord<RecordFields>(tx, "work_order", {
        site_id: site,
        location_id: hall,
        title: "Realign conveyor drive",
        work_type: "corrective",
        urgency: "normal",
        priority: 3,
        target_from: new Date().toISOString(),
        finish_by: new Date(Date.now() + 86_400_000).toISOString(),
      }),
    );
    await assert.rejects(
      write((tx) => updateRecord(tx, "work_order", wo.id, { lead_id: guest })),
      /work_order_person_invalid/,
    );
    await write((tx) =>
      updateRecord(tx, "work_order", wo.id, {
        lead_id: tech,
        assignee_ids: JSON.stringify([guest]),
      }),
    );
    // A guest logs their own time only on work assigned to them.
    const other = await write((tx) =>
      createRecord<RecordFields>(tx, "work_order", {
        site_id: site,
        location_id: hall,
        title: "Check guard interlock",
        work_type: "corrective",
        urgency: "normal",
        priority: 3,
        target_from: new Date().toISOString(),
        finish_by: new Date(Date.now() + 86_400_000).toISOString(),
      }),
    );
    const start = (workOrder: string) =>
      write(
        (tx) =>
          createRecord(tx, "work_order_time", {
            site_id: site,
            work_order_id: workOrder,
            person_id: guest,
            kind: "start",
            started_at: new Date().toISOString(),
          }),
        guest,
      );
    await assert.rejects(start(other.id), /work_order_not_assigned/);
    await start(wo.id);
  });

  it("ends a guest's access by date only once the date has passed, as Hum", async () => {
    const end = (reason: string) =>
      write(
        async (tx) =>
          (
            await tx.client.query<{ ended: boolean }>(
              "SELECT hum_end_guest_access($1, $2) AS ended",
              [guest, reason],
            )
          ).rows[0]?.ended,
        "system:guest-access",
      );
    assert.equal(await end("end_date"), false);
    assert.equal(await end("last_work_closed"), false);
    await write((tx) =>
      tx.client.query(
        "UPDATE site_guest SET ends_on = current_date - 2 WHERE person_id = $1",
        [guest],
      ),
    );
    // Past the date, the guest can't be given new work even before the sweep.
    const res = await db.pool.query<{ ok: boolean }>(
      "SELECT hum_site_guest($1, $2) AS ok",
      [site, guest],
    );
    assert.equal(res.rows[0]?.ok, false);
    assert.equal(await end("end_date"), true);
    assert.equal(await end("end_date"), false);
    const person = await db.pool.query(
      `SELECT p.access_ended_by, p.access_generation, g.ended_reason,
              p.access_ended_at = hum_guest_ends_at(g) AS at_cutoff
       FROM person p JOIN site_guest g ON g.person_id = p.id WHERE p.id = $1`,
      [guest],
    );
    // Access ended at the date's cutoff, not when Hum noticed (#176).
    assert.deepEqual(person.rows[0], {
      access_ended_by: "system:guest-access",
      access_generation: 1,
      ended_reason: "end_date",
      at_cutoff: true,
    });
    const audit = await db.pool.query(
      "SELECT created_by FROM audit_entry WHERE table_name = 'person' AND record_id = $1 ORDER BY created_at DESC LIMIT 1",
      [guest],
    );
    assert.equal(audit.rows[0]?.created_by, "system:guest-access");
  });
});
