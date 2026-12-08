import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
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

// Other cost in the database (#416; Labour and other cost rule 5): lines
// are only ever added, a Supervisor's correction is a new row replacing the
// newest one, both are refused on Closed or Cancelled work, and the trail
// keeps each with what it replaced.

const SETUP = "system:test-setup";
const DANA = "00000000-0000-4000-8000-0000000000da";
const SAM = "00000000-0000-4000-8000-0000000000bb";

describe("other cost in the database (#416)", () => {
  let pool: pg.Pool;
  let close = async () => {};
  let siteId = "";
  let lineId = "";
  let shiftId = "";

  before(async () => {
    ({ pool, close } = await freshDatabase());
    await withActor(pool, SETUP, async (tx) => {
      const org = await createRecord<Organisation>(tx, "organisation", {
        name: "Example Foods Ltd",
      });
      for (const [id, name] of [
        [DANA, "Dana Reyes"],
        [SAM, "Sam Okafor"],
      ])
        await createRecord(tx, "person", { id, organisation_id: org.id, name });
      const site = await createRecord<Site>(tx, "site", {
        organisation_id: org.id,
        name: "Dallas Plant 02",
        code: "DAL",
        time_zone: "America/Chicago",
        currency: "USD",
      });
      siteId = site.id;
      lineId = (
        await createRecord<RecordFields>(tx, "location", {
          site_id: site.id,
          name: "Line 3",
        })
      ).id;
      shiftId = (
        await createRecord<RecordFields>(tx, "site_shift", {
          site_id: site.id,
          name: "Day shift",
          start_time: "06:00",
          end_time: "14:00",
          rotation_kind: "weekly",
          days_of_week: [1, 2, 3, 4, 5],
          effective_on: "2026-11-30",
        })
      ).id;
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
    });
  });
  after(() => close());

  const workOrder = () =>
    withActor(pool, SETUP, async (tx) => {
      await setAuditContext(tx, { role: { role: "Planner", company: false } });
      const made = await createRecord<RecordFields>(tx, "work_order", {
        site_id: siteId,
        location_id: lineId,
        title: "Replace Line 3 guard",
        work_type: "corrective",
        status: "approved",
        urgency: "normal",
        priority: 3,
        target_from: new Date(),
        finish_by: new Date(),
      });
      return made.id;
    });

  const move = (id: string, status: string, reason = "") =>
    withActor(pool, SETUP, async (tx) => {
      await setAuditContext(tx, { role: { role: "Planner", company: false } });
      if (reason)
        await tx.client.query("SELECT set_config('hum.reason', $1, true)", [
          reason,
        ]);
      return updateRecord<RecordFields>(tx, "work_order", id, {
        status,
        ...(status === "scheduled"
          ? { scheduled_day: "2026-12-07", scheduled_shift_id: shiftId }
          : {}),
      });
    });

  const as = <T>(
    actor: string,
    role: string | null,
    fn: (tx: ActorTx) => Promise<T>,
  ) =>
    withActor(pool, actor, async (tx) => {
      if (role) await setAuditContext(tx, { role: { role, company: false } });
      return fn(tx);
    });

  const add = (
    tx: ActorTx,
    order: string,
    over: Record<string, unknown> = {},
  ) => {
    const line = {
      id: randomUUID(),
      description: "Scissor lift, one day",
      amount: "185.50",
      category_key: "equipment_hire",
      recorded_at: new Date().toISOString(),
      ...over,
    };
    return tx.client
      .query(
        `INSERT INTO work_order_other_cost (id, site_id, work_order_id, kind,
           description, amount, category_key, recorded_at)
         VALUES ($1, $2, $3, 'added', $4, $5, $6, $7)
         RETURNING id, category_name, actor_name, recorded_at`,
        [
          line.id,
          siteId,
          order,
          line.description,
          line.amount,
          line.category_key,
          line.recorded_at,
        ],
      )
      .then((r) => r.rows[0]);
  };

  const correct = (
    tx: ActorTx,
    replaces: string,
    over: Record<string, unknown> = {},
  ) => {
    const fix = {
      description: "Scissor lift, one day",
      amount: "158.50",
      category_key: "equipment_hire",
      reason: "Receipt said 158.50",
      ...over,
    };
    return tx.client
      .query(
        `INSERT INTO work_order_other_cost (id, site_id, work_order_id, kind,
           description, amount, category_key, replaces_id, reason, recorded_at)
         VALUES ($1, $2, $3, 'corrected', $4, $5, $6, $7, $8, now())
         RETURNING id, recorded_at`,
        [
          randomUUID(),
          siteId,
          // The trigger takes the work order from the replaced row.
          randomUUID(),
          fix.description,
          fix.amount,
          fix.category_key,
          replaces,
          fix.reason,
        ],
      )
      .then((r) => r.rows[0]);
  };

  it("adds a line stamped with the category's name and the actor, never in the future", async () => {
    const order = await workOrder();
    const later = new Date(Date.now() + 3_600_000).toISOString();
    const line = await as(DANA, "Technician", (tx) =>
      add(tx, order, { recorded_at: later }),
    );
    assert.equal(line.category_name, "Equipment hire");
    assert.equal(line.actor_name, "Dana Reyes");
    assert.ok(line.recorded_at.getTime() <= Date.now());
    await assert.rejects(
      as(DANA, "Technician", (tx) =>
        add(tx, order, { category_key: "catering" }),
      ),
      /other_cost_category_invalid/,
    );
    await assert.rejects(
      as(DANA, "Technician", (tx) =>
        add(tx, order, { description: " padded " }),
      ),
      /check constraint/,
    );
  });

  it("never changes or removes a line", async () => {
    const order = await workOrder();
    const line = await as(DANA, "Technician", (tx) => add(tx, order));
    await assert.rejects(
      as(DANA, null, (tx) =>
        tx.client.query(
          "UPDATE work_order_other_cost SET amount = 1 WHERE id = $1",
          [line.id],
        ),
      ),
    );
    await assert.rejects(
      as(DANA, null, (tx) =>
        tx.client.query("DELETE FROM work_order_other_cost WHERE id = $1", [
          line.id,
        ]),
      ),
    );
  });

  it("takes a correction only from a Supervisor, once per row, changing something", async () => {
    const order = await workOrder();
    const line = await as(DANA, "Technician", (tx) => add(tx, order));
    for (const [actor, role] of [
      [SAM, "Planner"],
      [SAM, null],
      ["system:test", "Supervisor"],
    ] as const)
      await assert.rejects(
        as(actor, role, (tx) => correct(tx, line.id)),
        /other_cost_role_refused/,
        `${actor} ${role}`,
      );
    await assert.rejects(
      as(SAM, "Supervisor", (tx) => correct(tx, line.id, { amount: "185.50" })),
      /other_cost_unchanged/,
    );
    await assert.rejects(
      as(SAM, "Supervisor", (tx) => correct(tx, line.id, { reason: null })),
      /check constraint/,
    );
    const fixed = await as(SAM, "Supervisor", (tx) => correct(tx, line.id));
    assert.equal(fixed.recorded_at.getTime(), line.recorded_at.getTime());
    await assert.rejects(
      as(SAM, "Supervisor", (tx) => correct(tx, line.id, { amount: "1.00" })),
      /other_cost_changed/,
    );
    await as(SAM, "Supervisor", (tx) =>
      correct(tx, fixed.id, { amount: "160.00", reason: "Fuel added" }),
    );
    const rows = await pool.query(
      `SELECT kind, amount::text, work_order_id FROM work_order_other_cost
       WHERE work_order_id = $1 ORDER BY sync_seq`,
      [order],
    );
    assert.deepEqual(
      rows.rows.map((r) => [r.kind, r.amount]),
      [
        ["added", "185.50"],
        ["corrected", "158.50"],
        ["corrected", "160.00"],
      ],
    );
  });

  it("refuses adds and corrections on Closed or Cancelled work", async () => {
    const closed = await workOrder();
    const line = await as(DANA, "Technician", (tx) => add(tx, closed));
    for (const status of ["planned", "scheduled", "in_progress", "complete"])
      await move(closed, status);
    await as(SAM, "Supervisor", (tx) => correct(tx, line.id));
    await move(closed, "closed");
    await assert.rejects(
      as(DANA, "Technician", (tx) => add(tx, closed)),
      /work_order_locked/,
    );
    const latest = await pool.query(
      `SELECT id FROM work_order_other_cost WHERE replaces_id = $1`,
      [line.id],
    );
    await assert.rejects(
      as(SAM, "Supervisor", (tx) =>
        correct(tx, latest.rows[0].id, { amount: "1.00" }),
      ),
      /work_order_locked/,
    );
    const cancelled = await workOrder();
    await move(cancelled, "cancelled", "Raised twice");
    await assert.rejects(
      as(DANA, "Technician", (tx) => add(tx, cancelled)),
      /work_order_locked/,
    );
  });

  it("keeps every category the list had", async () => {
    await assert.rejects(
      as(SETUP, null, (tx) =>
        createRecord(tx, "site_other_cost_setting", {
          site_id: siteId,
          categories: JSON.stringify([
            {
              key: "travel",
              name: "Travel",
              retired_at: null,
              retired_by: null,
            },
          ]),
        }),
      ),
      /other_cost_category_kept/,
    );
  });

  it("writes an audit entry for each add and correction, the correction's before the row it replaced", async () => {
    const order = await workOrder();
    const line = await as(DANA, "Technician", (tx) => add(tx, order));
    const fixed = await as(SAM, "Supervisor", (tx) => correct(tx, line.id));
    const trail = await pool.query(
      `SELECT record_id, created_by, actor_role, before_value ->> 'amount' AS was,
              after_value ->> 'amount' AS now
       FROM audit_entry WHERE table_name = 'work_order_other_cost'
         AND record_id = ANY($1::uuid[]) ORDER BY sync_seq`,
      [[line.id, fixed.id]],
    );
    assert.deepEqual(
      trail.rows.map((r) => [
        r.record_id,
        r.created_by,
        r.actor_role,
        r.was,
        r.now,
      ]),
      [
        [line.id, DANA, "Technician", null, "185.50"],
        [fixed.id, SAM, "Supervisor", "185.50", "158.50"],
      ],
    );
  });
});
