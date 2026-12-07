import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type pg from "pg";
import {
  type ActorTx,
  createRecord,
  type Organisation,
  type RecordFields,
  type Site,
  setAuditContext,
  updateRecord,
  withActor,
} from "../src/records.ts";
import { freshDatabase } from "../src/testing.ts";

const SETUP = "system:test-setup";
const PAT = "00000000-0000-4000-8000-0000000000a1";
const TIA = "00000000-0000-4000-8000-0000000000a2";
const CHECKS = [
  "parts_kitted",
  "machine_available",
  "permit_or_lockout",
  "tools_or_contractor_booked",
] as const;

const roles = [
  "Requester",
  "Viewer",
  "Technician",
  "Team lead",
  "Planner",
  "Storekeeper",
  "Supervisor",
  "Manager",
  "Admin",
] as const;
type Role = (typeof roles)[number];

/** The role table's readiness rows (`packages/session/src/roles.ts`, #159). */
const MARKERS: Record<(typeof CHECKS)[number], readonly Role[]> = {
  parts_kitted: ["Planner", "Storekeeper", "Supervisor"],
  machine_available: ["Planner", "Supervisor"],
  permit_or_lockout: ["Technician", "Team lead", "Planner", "Supervisor"],
  tools_or_contractor_booked: ["Planner", "Supervisor"],
};

interface WorkOrder extends RecordFields {
  status: string;
  readiness: Record<string, Record<string, unknown>>;
}

async function setReason(tx: ActorTx, reason: string) {
  await tx.client.query("SELECT set_config('hum.reason', $1, true)", [reason]);
}

describe("work order readiness in the database (#159)", () => {
  let pool: pg.Pool;
  let close = async () => {};
  let siteId = "";
  let hallId = "";
  let orgId = "";
  let shiftId = "";

  before(async () => {
    ({ pool, close } = await freshDatabase());
    await withActor(pool, SETUP, async (tx) => {
      const org = await createRecord<Organisation>(tx, "organisation", {
        name: "Readiness Works",
      });
      for (const [id, name] of [
        [PAT, "Pat Planner"],
        [TIA, "Tia Tech"],
      ])
        await createRecord(tx, "person", {
          id,
          organisation_id: org.id,
          name,
        });
      const site = await createRecord<Site>(tx, "site", {
        organisation_id: org.id,
        name: "North",
        code: "NOR",
        time_zone: "UTC",
        currency: "USD",
      });
      const hall = await createRecord<RecordFields>(tx, "location", {
        site_id: site.id,
        name: "Hall 1",
      });
      siteId = site.id;
      orgId = org.id;
      // WO rule 7 (#157): Scheduled work has a day and a shift.
      const shift = await createRecord<RecordFields>(tx, "site_shift", {
        site_id: site.id,
        name: "Day shift",
        start_time: "06:00",
        end_time: "14:00",
        rotation_kind: "weekly",
        days_of_week: [1, 2, 3, 4, 5],
        effective_on: "2026-11-30",
      });
      // WO rule 11 (#162): this suite tests readiness, not close-out.
      const workTypes = [
        "breakdown",
        "corrective",
        "preventive",
        "inspection",
        "safety",
        "improvement",
      ];
      await createRecord(tx, "site_closeout_setting", {
        site_id: site.id,
        rules: JSON.stringify(
          Object.fromEntries(
            workTypes.map((t) => [
              t,
              { required: [], close_automatically: false },
            ]),
          ),
        ),
        lists: JSON.stringify(
          Object.fromEntries(
            workTypes.map((t) => [t, { problem: [], cause: [], remedy: [] }]),
          ),
        ),
      });
      shiftId = shift.id;
      hallId = hall.id;
    });
  });
  after(() => close());

  const as = <T>(
    actor: string,
    role: Role | null,
    fn: (tx: ActorTx) => Promise<T>,
    source?: "agent" | "import",
  ) =>
    withActor(pool, actor, async (tx) => {
      if (role) await setAuditContext(tx, { role: { role, company: false } });
      if (source) await setAuditContext(tx, { source });
      return fn(tx);
    });

  const newOrder = () =>
    as(PAT, "Planner", (tx) =>
      createRecord<WorkOrder>(tx, "work_order", {
        site_id: siteId,
        location_id: hallId,
        title: "Replace belt",
        work_type: "corrective",
        status: "approved",
        urgency: "normal",
        priority: 3,
        target_from: new Date(),
        finish_by: new Date(),
        readiness: JSON.stringify({ permit_or_lockout: { met: true } }),
      }),
    );

  const write = (
    actor: string,
    role: Role | null,
    id: string,
    readiness: Record<string, unknown>,
    source?: "agent" | "import",
  ) =>
    as(
      actor,
      role,
      (tx) =>
        updateRecord<WorkOrder>(tx, "work_order", id, {
          readiness: JSON.stringify(readiness),
        }),
      source,
    );

  const move = (id: string, status: string, reason = "") =>
    as(PAT, "Planner", async (tx) => {
      if (reason) await setReason(tx, reason);
      return updateRecord<WorkOrder>(tx, "work_order", id, {
        status,
        ...(status === "scheduled"
          ? { scheduled_day: "2026-12-07", scheduled_shift_id: shiftId }
          : {}),
      });
    });

  const refusal = async (p: Promise<unknown>, name: string) =>
    assert.rejects(p, (err: Error) => err.message === name);

  it("starts every work order with no checks, whatever its writer sends", async () => {
    const order = await newOrder();
    assert.deepEqual(order.readiness, {});
  });

  it("stamps a picked check not met with who picked it, and a mark with who marked it", async () => {
    const order = await newOrder();
    const picked = await write(PAT, "Planner", order.id, {
      permit_or_lockout: { met: true, marked_by: "AI" },
    });
    const permit = picked.readiness.permit_or_lockout;
    assert.equal(permit?.met, false);
    assert.equal(permit?.applied_by_name, "Pat Planner");
    assert.equal(permit?.applied_by_role, "Planner");
    assert.equal(permit?.marked_by, null);
    const met = await write(TIA, "Technician", order.id, {
      permit_or_lockout: { met: true, note: "  Lock 4 on  ", marked_by: PAT },
    });
    const marked = met.readiness.permit_or_lockout;
    assert.equal(marked?.met, true);
    assert.equal(marked?.note, "Lock 4 on");
    assert.equal(marked?.marked_by, TIA);
    assert.equal(marked?.marked_by_name, "Tia Tech");
    assert.equal(marked?.marked_by_role, "Technician");
    assert.equal(marked?.applied_by_name, "Pat Planner");
    const trail = await pool.query(
      `SELECT before_value -> 'readiness' AS was, after_value -> 'readiness' AS now, created_by
       FROM audit_entry WHERE table_name = 'work_order' AND record_id = $1
       ORDER BY id`,
      [order.id],
    );
    assert.equal(trail.rows.length, 3);
    assert.equal(trail.rows[2].created_by, TIA);
    assert.equal(trail.rows[2].now.permit_or_lockout.met, true);
    assert.equal(trail.rows[2].was.permit_or_lockout.met, false);
  });

  it("blocks starting while an applicable permit or lockout check is unmet, and nothing else", async () => {
    const order = await newOrder();
    await write(PAT, "Planner", order.id, {
      permit_or_lockout: { met: false },
      machine_available: { met: false },
    });
    await move(order.id, "planned");
    await move(order.id, "scheduled");
    await refusal(move(order.id, "in_progress"), "work_order_permit_not_met");
    await move(order.id, "planned", "Shift moved");
    await move(order.id, "scheduled");
    await write(TIA, "Technician", order.id, {
      permit_or_lockout: { met: true },
      machine_available: { met: false },
    });
    const started = await move(order.id, "in_progress");
    assert.equal(started.status, "in_progress");
    // Set back after the start: completing is never held back by readiness.
    await write(PAT, "Planner", order.id, {
      permit_or_lockout: { met: false },
      machine_available: { met: false },
    });
    assert.equal((await move(order.id, "complete")).status, "complete");
  });

  it("starts a Not ready work order whose permit or lockout check doesn't apply", async () => {
    const order = await newOrder();
    await write(PAT, "Planner", order.id, {
      machine_available: { met: false },
    });
    await move(order.id, "planned");
    await move(order.id, "scheduled");
    assert.equal((await move(order.id, "in_progress")).status, "in_progress");
  });

  it("changes which checks apply only before work starts, and only as a Planner or Supervisor", async () => {
    const order = await newOrder();
    await refusal(
      write(TIA, "Technician", order.id, { permit_or_lockout: { met: false } }),
      "work_order_readiness_role_refused",
    );
    await refusal(
      write(PAT, "Manager", order.id, { permit_or_lockout: { met: false } }),
      "work_order_readiness_role_refused",
    );
    await write(PAT, "Supervisor", order.id, {
      tools_or_contractor_booked: { met: false },
    });
    await move(order.id, "planned");
    await move(order.id, "scheduled");
    await move(order.id, "in_progress");
    await refusal(
      write(PAT, "Planner", order.id, {
        tools_or_contractor_booked: { met: false },
        parts_kitted: { met: false },
      }),
      "work_order_readiness_choice_status",
    );
    await refusal(
      write(PAT, "Planner", order.id, {}),
      "work_order_readiness_choice_status",
    );
    // A mark still goes on once work has started.
    const met = await write(PAT, "Planner", order.id, {
      tools_or_contractor_booked: { met: true },
    });
    assert.equal(met.readiness.tools_or_contractor_booked?.met, true);
  });

  it("lets only the role table's roles mark each check", async () => {
    const order = await newOrder();
    await write(PAT, "Planner", order.id, {
      parts_kitted: { met: false },
      machine_available: { met: false },
      permit_or_lockout: { met: false },
      tools_or_contractor_booked: { met: false },
    });
    for (const check of CHECKS)
      for (const role of roles) {
        const current = (
          await pool.query("SELECT readiness FROM work_order WHERE id = $1", [
            order.id,
          ])
        ).rows[0].readiness as Record<string, { met: boolean }>;
        const next = Object.fromEntries(
          CHECKS.map((c) => [
            c,
            { met: c === check ? !current[c]?.met : current[c]?.met },
          ]),
        );
        const allowed = MARKERS[check].includes(role);
        const result = write(TIA, role, order.id, next);
        if (allowed) await result;
        else
          await refusal(result, "work_order_readiness_role_refused").catch(
            (err) => {
              throw new Error(`${role} on ${check}: ${err.message}`);
            },
          );
      }
  });

  it("refuses a mark by Hum, an import, an agent or no role: a person meets a check (AI rule 5)", async () => {
    const order = await newOrder();
    await write(PAT, "Planner", order.id, {
      permit_or_lockout: { met: false },
    });
    await refusal(
      write("system:ai", "Supervisor", order.id, {
        permit_or_lockout: { met: true },
      }),
      "work_order_readiness_needs_person",
    );
    await refusal(
      write(
        PAT,
        "Supervisor",
        order.id,
        { permit_or_lockout: { met: true } },
        "agent",
      ),
      "work_order_readiness_needs_person",
    );
    await refusal(
      write(PAT, null, order.id, { permit_or_lockout: { met: true } }),
      "work_order_readiness_role_refused",
    );
  });

  it("refuses an unknown check, a bad shape, a long note and any change once Closed or Cancelled", async () => {
    const order = await newOrder();
    await refusal(
      write(PAT, "Planner", order.id, { permit: { met: false } }),
      "work_order_readiness_invalid",
    );
    await refusal(
      write(PAT, "Planner", order.id, { parts_kitted: { met: "no" } }),
      "work_order_readiness_invalid",
    );
    await write(PAT, "Planner", order.id, { parts_kitted: { met: false } });
    await refusal(
      write(PAT, "Planner", order.id, {
        parts_kitted: { met: true, note: "x".repeat(501) },
      }),
      "work_order_readiness_invalid",
    );
    await move(order.id, "cancelled", "Not needed");
    await refusal(
      write(PAT, "Planner", order.id, { parts_kitted: { met: true } }),
      "work_order_locked",
    );
  });

  it("lets a Technician mark Permit or lockout on assigned work only as its lead, others or crew (WO rule 8)", async () => {
    const worker = (name: string) =>
      as(SETUP, null, async (tx) => {
        const p = await createRecord<RecordFields>(tx, "person", {
          organisation_id: orgId,
          name,
        });
        await createRecord(tx, "site_member", {
          site_id: siteId,
          person_id: p.id,
          roles: ["Technician"],
        });
        return p.id;
      });
    const lead = await worker("Lee Lead");
    const crewie = await worker("Cam Crew");
    const other = await worker("Oli Other");
    const crew = await as(SETUP, null, (tx) =>
      createRecord<RecordFields>(tx, "site_crew", {
        site_id: siteId,
        name: "Belt crew",
        member_ids: JSON.stringify([crewie]),
      }),
    );
    const order = await newOrder();
    await write(PAT, "Planner", order.id, {
      permit_or_lockout: { met: false },
    });
    // Unassigned work: any Technician at the site.
    await write(other, "Technician", order.id, {
      permit_or_lockout: { met: true },
    });
    await as(PAT, "Planner", (tx) =>
      updateRecord(tx, "work_order", order.id, { lead_id: lead }),
    );
    await refusal(
      write(other, "Technician", order.id, {
        permit_or_lockout: { met: false },
      }),
      "work_order_readiness_not_assigned",
    );
    const back = await write(lead, "Technician", order.id, {
      permit_or_lockout: { met: false, note: "Lock moved" },
    });
    assert.equal(back.readiness.permit_or_lockout?.marked_by, lead);
    // Team leads, Planners and Supervisors keep the row on anyone's work.
    await write(other, "Team lead", order.id, {
      permit_or_lockout: { met: true },
    });
    await write(PAT, "Supervisor", order.id, {
      permit_or_lockout: { met: false },
    });
    await as(PAT, "Planner", (tx) =>
      updateRecord(tx, "work_order", order.id, { crew_id: crew.id }),
    );
    const byCrew = await write(crewie, "Technician", order.id, {
      permit_or_lockout: { met: true },
    });
    assert.equal(byCrew.readiness.permit_or_lockout?.marked_by, crewie);
  });
});
