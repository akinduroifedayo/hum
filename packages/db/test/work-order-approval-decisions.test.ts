import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import pg from "pg";
import { migrate, migrationsDir } from "../src/migrate.ts";
import {
  type ActorTx,
  createRecord,
  type Organisation,
  type RecordFields,
  readAuditTrail,
  type Site,
  setAuditContext,
  updateRecord,
  withActor,
} from "../src/records.ts";
import { freshDatabase } from "../src/testing.ts";

// What the database holds to, whoever writes (#1488, Approval rules 8, 12 and
// 13): one decision for each approval, by a person, kept as it was made.

const SETUP = "system:test-setup";
const refusedWith = (code: string) => (err: unknown) =>
  err instanceof pg.DatabaseError && err.message === code;

describe("work order approval decisions in the database (#1488)", () => {
  let pool: pg.Pool;
  let close = async () => {};
  let site = "";
  let line = "";
  let rule = "";
  let shift = "";
  const people = { approver: "", backup: "", other: "", agent: "" };

  before(async () => {
    ({ pool, close } = await freshDatabase());
    await withActor(pool, SETUP, async (tx) => {
      const org = await createRecord<Organisation>(tx, "organisation", {
        name: "Example Foods",
      });
      site = (
        await createRecord<Site>(tx, "site", {
          organisation_id: org.id,
          name: "Example Mill",
          code: "EXM",
          time_zone: "UTC",
          currency: "USD",
        })
      ).id;
      line = (
        await createRecord<RecordFields>(tx, "location", {
          site_id: site,
          name: "Example Line",
        })
      ).id;
      shift = (
        await createRecord<RecordFields>(tx, "site_shift", {
          site_id: site,
          name: "Every day",
          start_time: "06:00",
          end_time: "14:00",
          rotation_kind: "weekly",
          days_of_week: [1, 2, 3, 4, 5, 6, 7],
          effective_on: "2000-01-01",
        })
      ).id;
      for (const who of Object.keys(people) as (keyof typeof people)[])
        people[who] = (
          await createRecord<RecordFields>(tx, "person", {
            organisation_id: org.id,
            name: `Sample ${who}`,
          })
        ).id;
      await createRecord(tx, "agent", {
        id: people.agent,
        organisation_id: org.id,
      });
      rule = (
        await createRecord<RecordFields>(tx, "approval_rule", {
          site_id: site,
          position: 1,
          name: "Big jobs",
          approver_person_id: people.approver,
          backup_person_id: people.backup,
        })
      ).id;
    });
  });
  after(() => close());

  const as = <T>(who: string, fn: (tx: ActorTx) => Promise<T>) =>
    withActor(pool, who, fn);

  /** A waiting approval on a new work order. */
  const asked = (over: object = {}) =>
    as(SETUP, async (tx) => {
      const order = await createRecord<RecordFields>(tx, "work_order", {
        site_id: site,
        location_id: line,
        title: "Replace press seal",
        work_type: "corrective",
        urgency: "normal",
        priority: 3,
        target_from: new Date("2026-12-03T06:00:00Z"),
        finish_by: new Date("2026-12-04T06:00:00Z"),
        estimated_cost: 4850,
      });
      const approval = await createRecord<RecordFields>(
        tx,
        "work_order_approval",
        {
          site_id: site,
          work_order_id: order.id,
          rule_id: rule,
          rule_name: "Big jobs",
          approver_person_id: people.approver,
          backup_person_id: people.backup,
          forbid_own_request: false,
          ...over,
        },
      );
      return approval.id;
    });
  const decide = (tx: ActorTx, approval: string, over: object = {}) =>
    createRecord<RecordFields>(tx, "work_order_approval_decision", {
      approval_id: approval,
      decision: "approved",
      decided_as: "approver",
      own_request: false,
      ...over,
    });
  const change = (approval: string, changes: Record<string, unknown>) =>
    as(people.other, (tx) =>
      updateRecord(tx, "work_order_approval", approval, changes),
    );
  const stateOf = async (approval: string) =>
    (
      await pool.query<{ state: string }>(
        "SELECT state FROM work_order_approval WHERE id = $1",
        [approval],
      )
    ).rows[0]?.state;

  /** Starts the approval's work order, and gives the event of that start. */
  const started = (approval: string) =>
    as(people.other, async (tx) => {
      const { rows } = await tx.client.query<{ order: string }>(
        `SELECT work_order_id AS "order" FROM work_order_approval WHERE id = $1`,
        [approval],
      );
      const order = rows[0]?.order ?? "";
      for (const changes of [
        { status: "planned" },
        {
          status: "scheduled",
          scheduled_day: "2026-12-03",
          scheduled_shift_id: shift,
        },
        { status: "in_progress" },
      ])
        await updateRecord(tx, "work_order", order, changes);
      const events = await tx.client.query<{ id: string }>(
        `SELECT id FROM work_order_event
         WHERE work_order_id = $1 AND to_status = 'in_progress'`,
        [order],
      );
      return events.rows[0]?.id ?? "";
    });

  it("moves the approval and audits who, when, the rule and the cost", async () => {
    const approval = await asked();
    const made = await as(people.approver, async (tx) => {
      await setAuditContext(tx, { role: { role: "Manager", company: false } });
      return decide(tx, approval, { estimated_cost: 1, rule_name: "Forged" });
    });
    assert.equal(await stateOf(approval), "approved");
    const [entry, ...more] = await readAuditTrail(
      pool,
      "work_order_approval_decision",
      made.id,
    );
    assert.equal(more.length, 0);
    assert.equal(entry?.created_by, people.approver);
    assert.equal(entry?.actor_name, "Sample approver");
    assert.equal(entry?.actor_role, "Manager");
    assert.equal(entry?.source, "person");
    assert.deepEqual(entry?.created_at, made.created_at);
    assert.equal(entry?.after_value.rule_id, rule);
    assert.equal(entry?.after_value.rule_name, "Big jobs");
    assert.equal(entry?.after_value.estimated_cost, 4850);
  });

  it("takes one decision, and never changes it", async () => {
    const approval = await asked();
    const made = await as(people.approver, (tx) => decide(tx, approval));
    await assert.rejects(
      as(people.backup, (tx) =>
        decide(tx, approval, { decision: "rejected", reason: "Too dear" }),
      ),
      refusedWith("work_order_approval_over"),
    );
    await assert.rejects(
      pool.query(
        "UPDATE work_order_approval_decision SET decision = 'rejected' WHERE id = $1",
        [made.id],
      ),
      /add-only/,
    );
    for (const changes of [
      { state: "waiting" },
      { state: "ended", end_cause: "rule_off" },
      { approver_person_id: people.other },
    ])
      await assert.rejects(
        change(approval, changes),
        refusedWith("work_order_approval_over"),
      );
  });

  it("refuses Hum, an agent, and anything written as an agent or import", async () => {
    const approval = await asked();
    const refused = refusedWith("work_order_approval_needs_person");
    for (const who of [SETUP, people.agent])
      await assert.rejects(
        as(who, (tx) => decide(tx, approval)),
        refused,
      );
    for (const source of ["agent", "import", "sensor_feed"] as const)
      await assert.rejects(
        as(people.approver, async (tx) => {
          await setAuditContext(tx, { source });
          await decide(tx, approval);
        }),
        refused,
      );
    await assert.rejects(
      as(people.agent, (tx) =>
        updateRecord(tx, "work_order_approval", approval, {
          approver_person_id: people.other,
        }),
      ),
      refused,
    );
    assert.equal(await stateOf(approval), "waiting");
  });

  it("asks a reason of a rejection only, and a decision of every decided state", async () => {
    const approval = await asked();
    for (const over of [
      { decision: "rejected" },
      { decision: "rejected", reason: " " },
      { decision: "approved", reason: "Fine" },
    ])
      await assert.rejects(
        as(people.approver, (tx) => decide(tx, approval, over)),
        /violates check constraint/,
      );
    for (const state of ["approved", "rejected"])
      await assert.rejects(
        change(approval, { state }),
        refusedWith("work_order_approval_undecided"),
      );
  });

  it("reassigns to a person who isn't the backup, and changes nothing else it asked", async () => {
    const approval = await asked();
    await change(approval, { approver_person_id: people.other });
    for (const changes of [
      { approver_person_id: people.backup },
      { approver_person_id: null, approver_role: "Manager" },
      { backup_person_id: people.approver },
      { forbid_own_request: true },
      { rule_name: "Other" },
    ])
      await assert.rejects(
        change(approval, changes),
        refusedWith("work_order_approval_fixed"),
      );
  });

  it("lets a rejected approval end, and keeps its decision", async () => {
    const approval = await asked();
    const made = await as(people.approver, (tx) =>
      decide(tx, approval, { decision: "rejected", reason: "Too dear" }),
    );
    await change(approval, { state: "ended", end_cause: "cancelled" });
    const { rows } = await pool.query(
      "SELECT decision, reason FROM work_order_approval_decision WHERE id = $1",
      [made.id],
    );
    assert.deepEqual(rows, [{ decision: "rejected", reason: "Too dear" }]);
  });

  for (const decision of ["approved", "rejected"])
    it(`takes one late start on ${decision} work, and nothing else`, async () => {
      const approval = await asked();
      const made = await as(people.approver, (tx) =>
        decide(tx, approval, {
          decision,
          reason: decision === "rejected" ? "Too dear" : null,
        }),
      );
      const start = await started(approval);
      const elsewhere = await started(await asked());
      const over = refusedWith("work_order_approval_over");
      for (const [changes, refused] of [
        [
          { started_event_id: elsewhere },
          refusedWith("work_order_approval_not_a_start"),
        ],
        [{ started_event_id: null }, over],
        [{ started_event_id: start, rule_name: "Other" }, over],
        [{ started_event_id: start, approver_person_id: people.other }, over],
        [
          { started_event_id: start, state: "ended", end_cause: "cancelled" },
          over,
        ],
      ] as const)
        await assert.rejects(change(approval, changes), refused);

      await change(approval, { started_event_id: start });
      assert.equal(await stateOf(approval), decision);
      for (const again of [start, elsewhere, null])
        await assert.rejects(
          change(approval, { started_event_id: again }),
          over,
        );
      const { rows } = await pool.query(
        `SELECT a.started_event_id, d.id, d.decision FROM work_order_approval a
         JOIN work_order_approval_decision d ON d.approval_id = a.id WHERE a.id = $1`,
        [approval],
      );
      assert.deepEqual(rows, [
        { started_event_id: start, id: made.id, decision },
      ]);
    });

  it("takes no start on an approval that ended", async () => {
    const approval = await asked();
    await as(people.approver, (tx) =>
      decide(tx, approval, { decision: "rejected", reason: "Too dear" }),
    );
    const start = await started(approval);
    await change(approval, { state: "ended", end_cause: "cancelled" });
    await assert.rejects(
      change(approval, { started_event_id: start }),
      refusedWith("work_order_approval_over"),
    );
  });

  const orderOf = async (approval: string) =>
    (
      await pool.query<{ id: string }>(
        "SELECT work_order_id AS id FROM work_order_approval WHERE id = $1",
        [approval],
      )
    ).rows[0]?.id ?? "";
  const askAgain = (order: string, from: string) =>
    as(people.other, (tx) =>
      createRecord<RecordFields>(tx, "work_order_approval", {
        site_id: site,
        work_order_id: order,
        rule_id: rule,
        rule_name: "Big jobs",
        approver_person_id: people.approver,
        backup_person_id: people.backup,
        forbid_own_request: false,
        resubmitted_from: from,
      }),
    );

  it("submits a rejection again once, on its own work order, and never moves it", async () => {
    const approval = await asked();
    const order = await orderOf(approval);
    await assert.rejects(
      askAgain(order, approval),
      refusedWith("work_order_approval_not_rejected"),
    );
    await as(people.approver, (tx) =>
      decide(tx, approval, { decision: "rejected", reason: "Too dear" }),
    );
    await assert.rejects(
      askAgain(await orderOf(await asked()), approval),
      refusedWith("work_order_approval_not_rejected"),
    );
    const next = await askAgain(order, approval);
    await as(people.approver, (tx) => decide(tx, next.id));
    await assert.rejects(askAgain(order, approval), /resubmitted_from/);
    for (const changes of [{ asked_order: 1 }, { resubmitted_from: null }]) {
      const waiting = await asked();
      await assert.rejects(
        change(waiting, { ...changes, resubmitted_from: approval }),
        refusedWith("work_order_approval_fixed"),
      );
    }
  });

  it("never changes why it asked", async () => {
    for (const [kept, matched] of [
      [null, '{"cost_over": 9000}'],
      ['{"cost_over": 2500}', '{"cost_over": 9000}'],
      ['{"cost_over": 2500}', null],
    ])
      await assert.rejects(
        change(await asked({ matched: kept }), { matched }),
        refusedWith("work_order_approval_fixed"),
      );
  });

  it("keeps what each decision was made on, whatever the writer says", async () => {
    const approval = await asked();
    const order = await orderOf(approval);
    const made = await as(people.approver, (tx) =>
      decide(tx, approval, { decided_on: {} }),
    );
    const same = async () =>
      (
        await pool.query<{ same: boolean }>(
          `SELECT decided_on = hum_work_order_decided_on($1) AS same
           FROM work_order_approval_decision WHERE id = $2`,
          [order, made.id],
        )
      ).rows[0]?.same;
    const edit = (changes: Record<string, unknown>) =>
      as(people.other, (tx) => updateRecord(tx, "work_order", order, changes));
    assert.equal(await same(), true);
    await edit({ estimated_hours: 3 });
    assert.equal(await same(), true, "hours aren't one of them");
    await edit({ title: "Refit press seal" });
    assert.equal(await same(), false);
    await edit({ title: "Replace press seal" });
    assert.equal(await same(), true);
  });
});

it("orders the approvals an older database holds by when they were asked", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-migrations-"));
  const next = "0197_work_order_approval_answers.sql";
  for (const file of fs.readdirSync(migrationsDir))
    if (file < next)
      fs.copyFileSync(path.join(migrationsDir, file), path.join(dir, file));
  const old = await freshDatabase(dir);
  try {
    await old.pool.query(`
      SET session_replication_role = replica;
      INSERT INTO work_order_approval (id, site_id, work_order_id, rule_id, rule_name,
          approver_person_id, backup_person_id, forbid_own_request, state, created_at)
        SELECT ('00000000-0000-4000-8000-00000000000' || n)::uuid, gen_random_uuid(),
               '00000000-0000-4000-8000-0000000000aa', gen_random_uuid(), 'Big jobs',
               gen_random_uuid(), gen_random_uuid(), false, 'approved',
               '2026-12-10T08:00:00Z'::timestamptz - n * interval '1 day'
        FROM generate_series(1, 3) n;
      SET session_replication_role = DEFAULT;`);
    fs.copyFileSync(path.join(migrationsDir, next), path.join(dir, next));
    assert.deepEqual(await migrate(old.pool, dir), [next]);
    const { rows } = await old.pool.query<{ n: string; version: number }>(
      `SELECT right(id::text, 1) AS n, version FROM work_order_approval ORDER BY asked_order`,
    );
    assert.deepEqual(
      rows.map((row) => row.n),
      ["3", "2", "1"],
    );
    assert.ok(
      rows.every((row) => row.version === rows[0]?.version),
      "no record's version moved",
    );
    const { rows: seq } = await old.pool.query<{ next: string }>(
      "SELECT nextval('work_order_approval_asked_order') AS next",
    );
    assert.equal(seq[0]?.next, "4");
  } finally {
    await old.close();
    fs.rmSync(dir, { recursive: true });
  }
});
