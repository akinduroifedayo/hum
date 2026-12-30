import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import type pg from "pg";
import {
  type ActorTx,
  createRecord,
  type Organisation,
  type RecordFields,
  removeRecord,
  restoreRecord,
  type Site,
  setAuditContext,
  updateRecord,
  withActor,
} from "../src/records.ts";
import { freshDatabase } from "../src/testing.ts";

// Checklists in the database (#171, WO rule 22): steps freeze at the first
// result but take new steps; results and sign-offs are add-only and stamped
// from the actor; the sign-off waits for every required step; Complete
// waits too; Closed and Cancelled work orders take none of it.

const SETUP = "system:test-setup";
const DANA = "00000000-0000-4000-8000-0000000000da";

async function setReason(tx: ActorTx, reason: string) {
  await tx.client.query("SELECT set_config('hum.reason', $1, true)", [reason]);
}

describe("checklists in the database (#171)", () => {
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
      await createRecord(tx, "person", {
        id: DANA,
        organisation_id: org.id,
        name: "Dana Reyes",
      });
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
      // Nothing but the checklist holds Complete back here.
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

  async function workOrder(): Promise<string> {
    return withActor(pool, SETUP, async (tx) => {
      await setAuditContext(tx, { role: { role: "Planner", company: false } });
      const made = await createRecord<RecordFields>(tx, "work_order", {
        site_id: siteId,
        location_id: lineId,
        title: "Inspect Line 3 drive motor",
        work_type: "inspection",
        status: "approved",
        urgency: "normal",
        priority: 3,
        target_from: new Date(),
        finish_by: new Date(),
      });
      return made.id;
    });
  }

  const move = (id: string, status: string, reason = "") =>
    withActor(pool, SETUP, async (tx) => {
      await setAuditContext(tx, { role: { role: "Planner", company: false } });
      if (reason) await setReason(tx, reason);
      return updateRecord<RecordFields & { status: string }>(
        tx,
        "work_order",
        id,
        {
          status,
          ...(status === "scheduled"
            ? { scheduled_day: "2026-12-07", scheduled_shift_id: shiftId }
            : {}),
        },
      );
    });

  const addStep = (order: string, extra: Record<string, unknown> = {}) =>
    withActor(pool, SETUP, (tx) =>
      createRecord<RecordFields>(tx, "checklist_step", {
        site_id: siteId,
        work_order_id: order,
        position: 1,
        kind: "pass_fail",
        title: "Guard in place",
        required: true,
        ...extra,
      }),
    );

  const record = (
    order: string,
    step: string,
    value: Record<string, unknown> = { outcome: "pass" },
    id = randomUUID(),
  ) =>
    withActor(pool, DANA, async (tx) => {
      const res = await tx.client.query(
        `INSERT INTO checklist_result (id, site_id, work_order_id, step_id, outcome,
           reading, note, recorded_at, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'someone else') RETURNING *`,
        [
          id,
          siteId,
          order,
          step,
          value.outcome ?? null,
          value.reading ?? null,
          value.note ?? null,
          new Date(Date.now() + 3_600_000).toISOString(),
        ],
      );
      return res.rows[0];
    });

  const signOff = (order: string) =>
    withActor(pool, DANA, async (tx) => {
      const res = await tx.client.query(
        `INSERT INTO checklist_signoff (site_id, work_order_id, signed_at)
         VALUES ($1, $2, now()) RETURNING *`,
        [siteId, order],
      );
      return res.rows[0];
    });

  it("lets steps change before the first result, freezes them after, and still takes new ones", async () => {
    const order = await workOrder();
    const guard = await addStep(order);
    const spare = await addStep(order, { position: 2, title: "Spare" });
    await withActor(pool, SETUP, (tx) =>
      updateRecord(tx, "checklist_step", guard.id, { title: "Guard fitted" }),
    );
    await withActor(pool, SETUP, (tx) =>
      removeRecord(tx, "checklist_step", spare.id),
    );
    await record(order, guard.id);
    await assert.rejects(
      withActor(pool, SETUP, (tx) =>
        updateRecord(tx, "checklist_step", guard.id, { required: false }),
      ),
      /checklist_frozen/,
    );
    const late = await addStep(order, { position: 3, title: "Added after" });
    await assert.rejects(
      withActor(pool, SETUP, (tx) =>
        removeRecord(tx, "checklist_step", late.id),
      ),
      /checklist_frozen/,
    );
    await assert.rejects(
      withActor(pool, SETUP, (tx) =>
        restoreRecord(tx, "checklist_step", spare.id),
      ),
      /checklist_step_removed/,
    );
  });

  it("keeps results and sign-offs add-only, stamped from the actor, never later than now", async () => {
    const order = await workOrder();
    const guard = await addStep(order);
    const made = await record(order, guard.id);
    assert.equal(made.created_by, DANA);
    assert.equal(made.recorded_by_name, "Dana Reyes");
    assert.ok(new Date(made.recorded_at).getTime() <= Date.now() + 1000);
    await assert.rejects(
      pool.query("UPDATE checklist_result SET outcome = 'fail' WHERE id = $1", [
        made.id,
      ]),
    );
    await assert.rejects(
      pool.query("DELETE FROM checklist_result WHERE id = $1", [made.id]),
    );
    const audit = await pool.query(
      "SELECT action, created_by FROM audit_entry WHERE table_name = 'checklist_result' AND record_id = $1",
      [made.id],
    );
    assert.deepEqual(audit.rows, [{ action: "create", created_by: DANA }]);
  });

  it("takes two results for one step and keeps both", async () => {
    const order = await workOrder();
    const guard = await addStep(order);
    await record(order, guard.id, { outcome: "fail" });
    await record(order, guard.id, { outcome: "pass" });
    const kept = await pool.query(
      "SELECT outcome FROM checklist_result WHERE step_id = $1 ORDER BY sync_seq",
      [guard.id],
    );
    assert.deepEqual(
      kept.rows.map((r) => r.outcome),
      ["fail", "pass"],
    );
  });

  it("takes only the value a step's kind takes: Pass or Fail, a number, a note", async () => {
    const order = await workOrder();
    const guard = await addStep(order);
    const vib = await addStep(order, {
      position: 2,
      kind: "reading",
      title: "Vibration",
      reading_min: 2,
      reading_max: 11,
      reading_unit: "mm/s",
    });
    await assert.rejects(
      record(order, guard.id, { reading: 3 }),
      /checklist_result_invalid/,
    );
    await assert.rejects(
      record(order, vib.id, { outcome: "pass" }),
      /checklist_result_invalid/,
    );
    await assert.rejects(record(order, vib.id, { reading: "NaN" }));
    await record(order, vib.id, { reading: 99 });
    await assert.rejects(
      addStep(order, { position: 3, reading_min: 1 }),
      /check/,
    );
    await assert.rejects(
      addStep(order, {
        position: 3,
        kind: "reading",
        reading_min: 12,
        reading_max: 11,
      }),
      /check/,
    );
  });

  it("signs off once, only with steps and no blank required step", async () => {
    const order = await workOrder();
    await assert.rejects(signOff(order), /checklist_empty/);
    const guard = await addStep(order);
    await addStep(order, { position: 2, required: false, title: "Optional" });
    await assert.rejects(signOff(order), /checklist_incomplete/);
    await record(order, guard.id, { outcome: "fail" });
    const signed = await signOff(order);
    assert.equal(signed.signed_by_name, "Dana Reyes");
    assert.equal(signed.created_by, DANA);
    await assert.rejects(signOff(order), /checklist_signed_off/);
    await assert.rejects(
      addStep(order, { position: 3, title: "Check the belt" }),
      /checklist_signed_off/,
    );
  });

  it("holds Complete for a blank required step, whatever the close-out fields; a Fail lets it go", async () => {
    const order = await workOrder();
    const guard = await addStep(order);
    await addStep(order, { position: 2, required: false, title: "Optional" });
    await move(order, "planned");
    await move(order, "scheduled");
    await move(order, "in_progress");
    await assert.rejects(
      move(order, "complete"),
      (err: Error) => err.message === "work_order_closeout_incomplete",
    );
    await record(order, guard.id, { outcome: "fail" });
    assert.equal((await move(order, "complete")).status, "complete");
  });

  it("holds Complete and Close for a missing checklist when the work type's Checklist box is on (#400)", async () => {
    const rules = (inspection: string[]) =>
      withActor(pool, SETUP, async (tx) => {
        const row = await tx.client.query<{ id: string; rules: object }>(
          "SELECT id, rules FROM site_closeout_setting WHERE site_id = $1",
          [siteId],
        );
        const found = row.rows[0] as { id: string; rules: object };
        await updateRecord(tx, "site_closeout_setting", found.id, {
          rules: JSON.stringify({
            ...found.rules,
            inspection: { required: inspection, close_automatically: false },
          }),
        });
      });
    const refusal = async (order: string) =>
      (
        await pool.query<{ refusal: string | null }>(
          "SELECT hum_closeout_refusal(w) AS refusal FROM work_order w WHERE id = $1",
          [order],
        )
      ).rows[0]?.refusal ?? null;
    const started = async () => {
      const order = await workOrder();
      await move(order, "planned");
      await move(order, "scheduled");
      await move(order, "in_progress");
      return order;
    };
    try {
      // Box off: no checklist completes and closes.
      const free = await started();
      assert.equal(await refusal(free), null);
      assert.equal((await move(free, "complete")).status, "complete");

      await rules(["checklist"]);
      // Box on: a work order with no checklist is held at Complete and Close.
      assert.equal(await refusal(free), "work_order_closeout_no_checklist");
      await assert.rejects(
        move(free, "closed"),
        (err: Error) => err.message === "work_order_closeout_no_checklist",
      );
      const order = await started();
      assert.equal(await refusal(order), "work_order_closeout_no_checklist");
      await assert.rejects(
        move(order, "complete"),
        (err: Error) => err.message === "work_order_closeout_no_checklist",
      );
      // A removed step is no checklist.
      const gone = await addStep(order, { title: "Belt tension" });
      await withActor(pool, SETUP, (tx) =>
        removeRecord(tx, "checklist_step", gone.id),
      );
      assert.equal(await refusal(order), "work_order_closeout_no_checklist");
      // A live step with a blank required step is the other gap.
      const guard = await addStep(order, { position: 2 });
      assert.equal(await refusal(order), "work_order_closeout_incomplete");
      await record(order, guard.id);
      assert.equal(await refusal(order), null);
      assert.equal((await move(order, "complete")).status, "complete");
      assert.equal((await move(order, "closed")).status, "closed");

      // Only optional steps is a checklist attached.
      const optional = await started();
      await addStep(optional, { required: false, title: "Optional" });
      assert.equal(await refusal(optional), null);
    } finally {
      await rules([]);
    }
  });

  it("locks the checklist with a Cancelled work order", async () => {
    const order = await workOrder();
    const guard = await addStep(order);
    await withActor(pool, SETUP, async (tx) => {
      await setReason(tx, "Raised twice");
      await updateRecord(tx, "work_order", order, { status: "cancelled" });
    });
    await assert.rejects(addStep(order, { position: 2 }), /work_order_locked/);
    await assert.rejects(record(order, guard.id), /work_order_locked/);
    await assert.rejects(signOff(order), /work_order_locked/);
  });

  it("links a follow-up only to a step of the work order it follows, and never moves the link", async () => {
    const order = await workOrder();
    const other = await workOrder();
    const guard = await addStep(order);
    const base = {
      site_id: siteId,
      location_id: lineId,
      title: "Failed: Guard in place",
      work_type: "corrective",
      status: "approved",
      urgency: "normal",
      priority: 3,
      target_from: new Date().toISOString(),
      finish_by: new Date(Date.now() + 86_400_000).toISOString(),
    };
    await assert.rejects(
      withActor(pool, SETUP, (tx) =>
        createRecord(tx, "work_order", {
          ...base,
          follow_up_of: other,
          follow_up_step_id: guard.id,
        }),
      ),
      /work_order_follow_up_missing/,
    );
    const made = await withActor(pool, SETUP, (tx) =>
      createRecord<RecordFields>(tx, "work_order", {
        ...base,
        follow_up_of: order,
        follow_up_step_id: guard.id,
      }),
    );
    await assert.rejects(
      withActor(pool, SETUP, (tx) =>
        updateRecord(tx, "work_order", made.id, { follow_up_step_id: null }),
      ),
      /work_order_follow_up_fixed/,
    );
  });

  it("keeps templates: never removed, a retire stamped from the actor, the name once among live ones", async () => {
    const steps = JSON.stringify([
      {
        section: "Before start",
        kind: "pass_fail",
        title: "Guard in place",
        required: true,
        reading_min: null,
        reading_max: null,
        reading_unit: null,
      },
    ]);
    const made = await withActor(pool, SETUP, (tx) =>
      createRecord<RecordFields>(tx, "checklist_template", {
        site_id: siteId,
        name: "Drive motor inspection",
        steps,
      }),
    );
    await assert.rejects(
      withActor(pool, SETUP, (tx) =>
        createRecord(tx, "checklist_template", {
          site_id: siteId,
          name: "drive motor INSPECTION",
          steps,
        }),
      ),
      /checklist_template_name_once/,
    );
    await assert.rejects(
      withActor(pool, SETUP, (tx) =>
        createRecord(tx, "checklist_template", {
          site_id: siteId,
          name: "Bad",
          steps: JSON.stringify([{ title: "No kind" }]),
        }),
      ),
      /check/,
    );
    const retired = await withActor(pool, DANA, (tx) =>
      updateRecord<RecordFields & { retired_by: string }>(
        tx,
        "checklist_template",
        made.id,
        { retired_at: new Date("2000-01-01") },
      ),
    );
    assert.equal(retired.retired_by, DANA);
    await assert.rejects(
      withActor(pool, SETUP, (tx) =>
        removeRecord(tx, "checklist_template", made.id),
      ),
      /checklist_template_kept/,
    );
  });

  it("holds every writer to the rules for an answer to a finding (#1701)", async () => {
    const order = await workOrder();
    const guard = await addStep(order);
    const pressure = await addStep(order, {
      position: 2,
      kind: "reading",
      title: "Discharge pressure",
      reading_max: 6,
    });
    const passed = await addStep(order, { position: 3, title: "Belt" });
    const failed = await record(order, guard.id, { outcome: "fail" });
    const high = await record(order, pressure.id, { reading: 7.4 });
    const fine = await record(order, passed.id);
    const [repair, other] = [await workOrder(), await workOrder()];
    const answer = (
      result: { id: string },
      {
        work = null,
        reason = null,
      }: { work?: string | null; reason?: string | null },
    ) =>
      withActor(pool, DANA, async (tx) => {
        const res = await tx.client.query(
          `INSERT INTO checklist_finding_response (site_id, work_order_id, result_id,
             step_id, kind, linked_work_order_id, reason, decided_at, decided_by_name, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'someone else', 'someone else') RETURNING *`,
          [
            siteId,
            order,
            result.id,
            // Hum stamps the result's own step.
            passed.id,
            work === null ? "no_action" : "link",
            work,
            reason,
            new Date(Date.now() + 3_600_000).toISOString(),
          ],
        );
        return res.rows[0];
      });
    await assert.rejects(
      answer(fine, { reason: "Fine" }),
      /checklist_finding_invalid/,
    );
    await assert.rejects(
      answer(high, { reason: "Fine" }),
      /checklist_finding_needs_recheck/,
    );
    await assert.rejects(
      answer(high, { work: order }),
      /checklist_finding_work_missing/,
    );
    await assert.rejects(answer(failed, { reason: " padded " }), /check/);
    await assert.rejects(
      answer(failed, { work: repair, reason: "Both" }),
      /shape/,
    );
    const made = await answer(high, { work: repair });
    assert.equal(made.step_id, pressure.id);
    assert.equal(made.created_by, DANA);
    assert.equal(made.decided_by_name, "Dana Reyes");
    assert.ok(new Date(made.decided_at).getTime() <= Date.now() + 1000);
    await assert.rejects(
      answer(high, { work: other }),
      /checklist_finding_linked/,
    );
    await assert.rejects(
      pool.query(
        "UPDATE checklist_finding_response SET linked_work_order_id = $2 WHERE id = $1",
        [made.id, other],
      ),
    );
    await assert.rejects(
      pool.query("DELETE FROM checklist_finding_response WHERE id = $1", [
        made.id,
      ]),
    );
    await move(repair, "cancelled", "Raised twice");
    await assert.rejects(
      answer(high, { work: repair }),
      /checklist_finding_work_missing/,
    );
    assert.ok(
      await answer(high, { work: other }),
      "cancelled work answers nothing",
    );
    // A reason stands until something newer answers the step.
    const [spare, closed] = [await workOrder(), await workOrder()];
    const client = await pool.connect();
    await client.query("SET session_replication_role = replica");
    await client.query(
      "UPDATE work_order SET status = 'closed' WHERE id = $1",
      [closed],
    );
    await client.query("RESET session_replication_role");
    client.release();
    await assert.rejects(
      answer(failed, { work: closed }),
      /checklist_finding_work_missing/,
    );
    assert.ok(await answer(failed, { reason: "Cleaned and refitted" }));
    for (const second of [{ work: spare }, { reason: "Fine" }])
      await assert.rejects(answer(failed, second), /checklist_finding_decided/);
  });
});
