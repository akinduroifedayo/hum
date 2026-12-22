import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type pg from "pg";
import {
  type ActorTx,
  createRecord,
  type Organisation,
  type RecordFields,
  removeRecord,
  type Site,
  updateRecord,
  withActor,
} from "../src/records.ts";
import { freshDatabase } from "../src/testing.ts";

const ADMIN = "person:ada-admin";

interface Shift extends RecordFields {
  site_id: string;
}
interface WorkOrder extends RecordFields {
  scheduled_day: string | null;
}

async function place(tx: ActorTx, name: string) {
  const org = await createRecord<Organisation>(tx, "organisation", {
    name: `${name} Foods`,
  });
  const site = await createRecord<Site>(tx, "site", {
    organisation_id: org.id,
    name,
    code: name.slice(0, 3).toUpperCase(),
    time_zone: "UTC",
    currency: "USD",
  });
  const hall = await createRecord<RecordFields>(tx, "location", {
    site_id: site.id,
    name: "Packaging Hall",
  });
  const person = async (who: string, roles: string[]) => {
    const p = await createRecord<RecordFields>(tx, "person", {
      organisation_id: org.id,
      name: who,
    });
    await createRecord(tx, "site_member", {
      site_id: site.id,
      person_id: p.id,
      roles,
    });
    return p.id;
  };
  return { org, site, hall, person };
}

const day = (site: string, extra: Record<string, unknown> = {}) => ({
  site_id: site,
  name: "Day shift",
  start_time: "06:00",
  end_time: "14:00",
  rotation_kind: "weekly",
  days_of_week: [1, 2, 3, 4, 5],
  effective_on: "2026-11-30",
  ...extra,
});

const night = (site: string) => ({
  site_id: site,
  name: "Night shift",
  start_time: "18:00",
  end_time: "06:00",
  rotation_kind: "cycle",
  days_of_week: null,
  cycle_pattern: [true, true, true, true, false, false, false, false],
  effective_on: "2026-12-01",
});

const order = (site: string, hall: string, extra: Record<string, unknown>) => ({
  site_id: site,
  location_id: hall,
  title: "Replace drive belt",
  work_type: "corrective",
  status: "approved",
  urgency: "normal",
  priority: 3,
  target_from: new Date(),
  finish_by: new Date(Date.now() + 7 * 86_400_000),
  ...extra,
});

async function refused(pool: pg.Pool, fn: (tx: ActorTx) => Promise<unknown>) {
  try {
    await withActor(pool, ADMIN, fn);
  } catch (err) {
    return (err as Error).message;
  }
  return "applied";
}

describe("crews, shifts and scheduling in the database (#157)", () => {
  let pool: pg.Pool;
  let close = async () => {};

  before(async () => {
    ({ pool, close } = await freshDatabase());
  });
  after(() => close());

  it("keeps a shift's days or cycle in shape and never removes one", async () => {
    const { site } = await withActor(pool, ADMIN, (tx) => place(tx, "Shape"));
    const make = (extra: Record<string, unknown>) =>
      refused(pool, (tx) =>
        createRecord(tx, "site_shift", day(site.id, extra)),
      );
    assert.equal(await make({ days_of_week: [] }), "site_shift_days_invalid");
    assert.equal(
      await make({ days_of_week: [2, 1] }),
      "site_shift_days_invalid",
    );
    assert.equal(await make({ days_of_week: [0] }), "site_shift_days_invalid");
    assert.equal(
      await make({ rotation_kind: "cycle", days_of_week: null }),
      "site_shift_cycle_invalid",
    );
    assert.equal(
      await make({
        rotation_kind: "cycle",
        days_of_week: null,
        cycle_pattern: [false, false],
      }),
      "site_shift_cycle_invalid",
    );
    assert.match(await make({ end_time: "06:00" }), /check constraint/);
    assert.match(await make({ start_time: "6:00" }), /check constraint/);

    const shift = await withActor(pool, ADMIN, (tx) =>
      createRecord<Shift>(tx, "site_shift", day(site.id)),
    );
    assert.equal(
      await refused(pool, (tx) => removeRecord(tx, "site_shift", shift.id)),
      "site_shift_kept",
    );
    assert.match(
      await make({ name: "day SHIFT" }),
      /duplicate key value violates unique constraint "site_shift_name_idx"/,
    );
  });

  it("puts on a crew only people who can work at its site, and only a live shift there", async () => {
    const { site, person } = await withActor(pool, ADMIN, (tx) =>
      place(tx, "Crews"),
    );
    const other = await withActor(pool, ADMIN, (tx) => place(tx, "Elsewhere"));
    const dana = await withActor(pool, ADMIN, () =>
      person("Dana Reyes", ["Technician"]),
    );
    const viewer = await withActor(pool, ADMIN, () =>
      person("Vic Viewer", ["Viewer"]),
    );
    const theirs = await withActor(pool, ADMIN, (tx) =>
      createRecord<Shift>(tx, "site_shift", day(other.site.id)),
    );
    const crew = (extra: Record<string, unknown>) =>
      refused(pool, (tx) =>
        createRecord(tx, "site_crew", {
          site_id: site.id,
          name: "Crew A",
          ...extra,
        }),
      );
    assert.equal(
      await crew({ member_ids: JSON.stringify([viewer]) }),
      "site_crew_member_invalid",
    );
    assert.equal(
      await crew({ shift_id: theirs.id }),
      "site_crew_shift_invalid",
    );
    assert.match(
      await crew({ member_ids: JSON.stringify([dana, dana]) }),
      /check constraint/,
    );
    assert.equal(await crew({ member_ids: JSON.stringify([dana]) }), "applied");
  });

  it("lets only a crew's own Team leads be designated, and forgets one who leaves it", async () => {
    const { site, person } = await withActor(pool, ADMIN, (tx) =>
      place(tx, "Leads"),
    );
    const [marco, lena, dana, outsider] = await withActor(
      pool,
      ADMIN,
      async () => [
        await person("Marco Velez", ["Team lead"]),
        await person("Lena Ortiz", ["Team lead", "Technician"]),
        await person("Dana Reyes", ["Technician"]),
        await person("Omar Haddad", ["Team lead"]),
      ],
    );
    const list = (...ids: unknown[]) => JSON.stringify(ids);
    const crew = await withActor(pool, ADMIN, (tx) =>
      createRecord<RecordFields>(tx, "site_crew", {
        site_id: site.id,
        name: "Crew A",
        member_ids: list(marco, lena, dana),
      }),
    );
    const set = (fields: Record<string, unknown>) =>
      refused(pool, (tx) => updateRecord(tx, "site_crew", crew.id, fields));
    const leads = async () =>
      (
        await pool.query<{ lead_ids: string[] }>(
          "SELECT lead_ids FROM site_crew WHERE id = $1",
          [crew.id],
        )
      ).rows[0]?.lead_ids;
    assert.deepEqual(await leads(), [], "membership alone designates nobody");

    for (const who of [dana, outsider])
      assert.equal(
        await set({ lead_ids: list(who) }),
        "site_crew_lead_invalid",
      );
    assert.match(
      await set({ lead_ids: list(marco, marco) }),
      /check constraint/,
    );
    assert.equal(await set({ lead_ids: list(marco, lena) }), "applied");

    // Leaving clears it, and coming back doesn't restore it.
    assert.equal(await set({ member_ids: list(lena, dana) }), "applied");
    assert.deepEqual(await leads(), [lena]);
    assert.equal(await set({ member_ids: list(marco, lena, dana) }), "applied");
    assert.deepEqual(await leads(), [lena]);

    // A lead whose role went blocks no other edit, but isn't designated anew.
    const member = await pool.query<{ id: string }>(
      "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
      [site.id, lena],
    );
    await withActor(pool, ADMIN, (tx) =>
      updateRecord(tx, "site_member", member.rows[0]?.id ?? "", {
        roles: ["Technician"],
      }),
    );
    assert.equal(await set({ name: "Crew B" }), "applied");
    assert.equal(await set({ lead_ids: list(lena, marco) }), "applied");
    assert.equal(await set({ lead_ids: list(marco) }), "applied");
    assert.equal(
      await set({ lead_ids: list(marco, lena) }),
      "site_crew_lead_invalid",
    );

    assert.equal(
      await set({ lead_ids: list(), archived_at: new Date() }),
      "applied",
    );
    assert.equal(
      await set({ lead_ids: list(marco) }),
      "site_crew_lead_invalid",
    );
    assert.equal(
      await set({ lead_ids: list(marco), archived_at: null }),
      "applied",
    );
  });

  it("judges a work order's lead, others, crew, day and shift", async () => {
    const { site, hall, person } = await withActor(pool, ADMIN, (tx) =>
      place(tx, "Plan"),
    );
    const dana = await withActor(pool, ADMIN, () =>
      person("Dana Reyes", ["Technician"]),
    );
    const marco = await withActor(pool, ADMIN, () =>
      person("Marco Velez", ["Team lead"]),
    );
    const store = await withActor(pool, ADMIN, () =>
      person("Luis Ortega", ["Storekeeper"]),
    );
    const { dayShift, nightShift, wo } = await withActor(
      pool,
      ADMIN,
      async (tx) => ({
        dayShift: await createRecord<Shift>(tx, "site_shift", day(site.id)),
        nightShift: await createRecord<Shift>(tx, "site_shift", night(site.id)),
        wo: await createRecord<WorkOrder>(
          tx,
          "work_order",
          order(site.id, hall.id, {}),
        ),
      }),
    );
    const plan = (fields: Record<string, unknown>) =>
      refused(pool, (tx) => updateRecord(tx, "work_order", wo.id, fields));

    assert.equal(
      await plan({ scheduled_day: "2026-12-03" }),
      "work_order_schedule_incomplete",
    );
    assert.equal(
      await plan({ scheduled_start_time: "07:30" }),
      "work_order_schedule_incomplete",
    );
    // Sat 5 Dec is off for a Mon–Fri shift.
    assert.equal(
      await plan({
        scheduled_day: "2026-12-05",
        scheduled_shift_id: dayShift.id,
      }),
      "work_order_shift_off",
    );
    // The night cycle starts Tue 1 Dec: on 1–4, off 5–8, on again from 9.
    assert.equal(
      await plan({
        scheduled_day: "2026-12-06",
        scheduled_shift_id: nightShift.id,
      }),
      "work_order_shift_off",
    );
    assert.equal(
      await plan({
        scheduled_day: "2026-11-30",
        scheduled_shift_id: nightShift.id,
      }),
      "work_order_shift_off",
    );
    assert.equal(
      await plan({
        scheduled_day: "2026-12-09",
        scheduled_shift_id: nightShift.id,
      }),
      "applied",
    );
    assert.equal(await plan({ lead_id: store }), "work_order_person_invalid");
    assert.equal(
      await plan({ lead_id: dana, assignee_ids: JSON.stringify([dana]) }),
      "work_order_lead_twice",
    );
    assert.equal(
      await plan({ lead_id: dana, assignee_ids: JSON.stringify([marco]) }),
      "applied",
    );

    // Archiving the shift later leaves the plan alone and blocks new use.
    await withActor(pool, ADMIN, (tx) =>
      updateRecord(tx, "site_shift", nightShift.id, {
        archived_at: new Date(),
      }),
    );
    assert.equal(
      await plan({ title: "Replace drive belt and check" }),
      "applied",
    );
    assert.equal(
      await plan({ scheduled_day: "2026-12-10" }),
      "work_order_shift_invalid",
    );
  });

  it("locks the plan of Closed and Cancelled work", async () => {
    const { site, hall, person } = await withActor(pool, ADMIN, (tx) =>
      place(tx, "Locked"),
    );
    const dana = await withActor(pool, ADMIN, () =>
      person("Dana Reyes", ["Technician"]),
    );
    const wo = await withActor(pool, ADMIN, async (tx) => {
      const made = await createRecord<WorkOrder>(
        tx,
        "work_order",
        order(site.id, hall.id, {}),
      );
      await tx.client.query(
        "SELECT set_config('hum.reason', 'Not needed', true)",
      );
      await updateRecord(tx, "work_order", made.id, { status: "cancelled" });
      return made;
    });
    assert.equal(
      await refused(pool, (tx) =>
        updateRecord(tx, "work_order", wo.id, { lead_id: dana }),
      ),
      "work_order_locked",
    );
  });

  it("needs a day and shift to be Scheduled, and leaves work Scheduled before the rule alone until its next write (WO rule 7)", async () => {
    const { site, hall } = await withActor(pool, ADMIN, (tx) =>
      place(tx, "Rule7"),
    );
    const { shift, wo, legacy } = await withActor(pool, ADMIN, async (tx) => {
      const shift = await createRecord<Shift>(tx, "site_shift", day(site.id));
      const wo = await createRecord<WorkOrder>(
        tx,
        "work_order",
        order(site.id, hall.id, {}),
      );
      const legacy = await createRecord<WorkOrder>(
        tx,
        "work_order",
        order(site.id, hall.id, { title: "Scheduled before the rule" }),
      );
      await updateRecord(tx, "work_order", wo.id, { status: "planned" });
      await updateRecord(tx, "work_order", legacy.id, { status: "planned" });
      return { shift, wo, legacy };
    });
    assert.equal(
      await refused(pool, (tx) =>
        updateRecord(tx, "work_order", wo.id, { status: "scheduled" }),
      ),
      "work_order_needs_schedule",
    );
    assert.equal(
      await refused(pool, (tx) =>
        updateRecord(tx, "work_order", wo.id, {
          status: "scheduled",
          scheduled_day: "2026-12-03",
          scheduled_shift_id: shift.id,
        }),
      ),
      "applied",
    );

    // A row Scheduled with neither, as before the rule.
    await pool.query(
      "ALTER TABLE work_order DISABLE TRIGGER hum_b_work_order_plan_rules",
    );
    try {
      await withActor(pool, ADMIN, (tx) =>
        updateRecord(tx, "work_order", legacy.id, { status: "scheduled" }),
      );
    } finally {
      await pool.query(
        "ALTER TABLE work_order ENABLE TRIGGER hum_b_work_order_plan_rules",
      );
    }
    assert.equal(
      await refused(pool, (tx) =>
        updateRecord(tx, "work_order", legacy.id, { title: "Renamed" }),
      ),
      "work_order_needs_schedule",
    );
    assert.equal(
      await refused(pool, (tx) =>
        updateRecord(tx, "work_order", legacy.id, {
          scheduled_day: "2026-12-04",
          scheduled_shift_id: shift.id,
        }),
      ),
      "applied",
    );
  });
});
