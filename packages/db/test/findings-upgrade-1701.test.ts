import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import type pg from "pg";
import { migrate, migrationsDir } from "../src/migrate.ts";
import {
  createRecord,
  type Organisation,
  type RecordFields,
  type Site,
  setAuditContext,
  updateRecord,
  withActor,
} from "../src/records.ts";
import { freshDatabase } from "../src/testing.ts";

// 0257 was edited once after a database could have run it (#1701), and Hum
// never runs a file name twice. 0260 brings both kinds, and a new install, to
// the same rules. Sample: Dallas Plant 02, an inspection with failed steps.

const FINDINGS = "0257_checklist_findings.sql";
const FIRST_ANSWER = "0260_checklist_first_answer.sql";
/** Migrations after both findings files. */
const LATER = [
  "0261_pm_coverage_exceptions.sql",
  "0263_machine_feed_gaps.sql",
  "0264_checklist_recheck.sql",
  "0265_temporary_fixes.sql",
  "0266_checklist_recheck_chronology.sql",
  "0267_work_under_way_lock.sql",
  "0268_hidden_draft_lets_go.sql",
  "0269_fixed_reading_approval.sql",
  "0270_machine_heartbeat_memory.sql",
  "0274_review_outside_comment_withdrawals.sql",
  "0275_withdrawal_confirmation_clock.sql",
  "0276_checklist_recheck_later_repair.sql",
  "0280_checklist_repeat_repair.sql",
];
const EDITED = fileURLToPath(
  new URL("./fixtures/0257_checklist_findings.edited.sql", import.meta.url),
);
const SETUP = "system:test-setup";
const DANA = "00000000-0000-4000-8000-0000000000da";

/** What 0257 and 0260 make: every function about findings, and the table's triggers. */
const madeIn = async (pool: pg.Pool) =>
  (
    await pool.query<{ what: string }>(
      `SELECT pg_get_functiondef(oid) || coalesce(proacl::text, '') AS what FROM pg_proc
         WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'hum_checklist_finding%'
       UNION ALL SELECT pg_get_triggerdef(oid) || tgenabled::text FROM pg_trigger
         WHERE tgrelid = 'checklist_finding_response'::regclass AND NOT tgisinternal
       ORDER BY 1`,
    )
  ).rows.map((r) => r.what);

async function plant(pool: pg.Pool) {
  const setup = <T>(work: Parameters<typeof withActor<T>>[2]): Promise<T> =>
    withActor(pool, SETUP, work);
  const { site, line } = await setup(async (tx) => {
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
    const line = await createRecord<RecordFields>(tx, "location", {
      site_id: site.id,
      name: "Line 3",
    });
    return { site: site.id, line: line.id };
  });
  const order = (more: Record<string, unknown> = {}) =>
    setup(async (tx) => {
      await setAuditContext(tx, { role: { role: "Planner", company: false } });
      const made = await createRecord<RecordFields>(tx, "work_order", {
        site_id: site,
        location_id: line,
        title: "Inspect Line 3 drive motor",
        work_type: "inspection",
        status: "approved",
        urgency: "normal",
        priority: 3,
        target_from: new Date(),
        finish_by: new Date(),
        ...more,
      });
      return made.id;
    });
  const cancel = (id: string) =>
    setup(async (tx) => {
      await setAuditContext(tx, { role: { role: "Planner", company: false } });
      await tx.client.query(
        "SELECT set_config('hum.reason', 'Raised twice', true)",
      );
      await updateRecord(tx, "work_order", id, { status: "cancelled" });
    });
  const close = async (id: string) => {
    const client = await pool.connect();
    try {
      await client.query("SET session_replication_role = replica");
      await client.query(
        "UPDATE work_order SET status = 'closed' WHERE id = $1",
        [id],
      );
    } finally {
      await client.query("RESET session_replication_role");
      client.release();
    }
  };
  const inspection = await order();
  let position = 0;
  const steps: string[] = [];
  for (const title of ["Guard", "Belt", "Hose", "Lamp", "Drain", "Panel"])
    steps.push(
      await setup(async (tx) => {
        position += 1;
        return (
          await createRecord<RecordFields>(tx, "checklist_step", {
            site_id: site,
            work_order_id: inspection,
            position,
            kind: "pass_fail",
            title,
            required: true,
          })
        ).id;
      }),
    );
  /** Fails each step in turn. */
  const failed: { step: string; result: string }[] = [];
  for (const step of steps) {
    const result = randomUUID();
    await withActor(pool, DANA, (tx) =>
      tx.client.query(
        `INSERT INTO checklist_result (id, site_id, work_order_id, step_id, outcome, recorded_at)
         VALUES ($1, $2, $3, $4, 'fail', now())`,
        [result, site, inspection, step],
      ),
    );
    failed.push({ step, result });
  }
  const answer = (at: number, to: { work: string } | { reason: string }) => {
    const work = "work" in to ? to.work : null;
    return withActor(pool, DANA, async (tx) => {
      const { rows } = await tx.client.query<{ id: string }>(
        `INSERT INTO checklist_finding_response (site_id, work_order_id, result_id,
           step_id, kind, linked_work_order_id, reason, decided_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, now()) RETURNING id`,
        [
          site,
          inspection,
          failed[at]?.result,
          failed[at]?.step,
          work ? "link" : "no_action",
          work,
          "reason" in to ? to.reason : null,
        ],
      );
      return rows[0]?.id as string;
    });
  };
  const standing = async (at: number) =>
    (
      await pool.query<{ work: string | null; decision: string | null }>(
        `SELECT hum_checklist_finding_work($1) AS work,
                hum_checklist_finding_decision($1) AS decision`,
        [failed[at]?.step],
      )
    ).rows[0];
  const followUp = (at: number) =>
    order({ follow_up_of: inspection, follow_up_step_id: failed[at]?.step });
  return { order, cancel, close, answer, standing, followUp };
}

const kept = async (pool: pg.Pool) =>
  (
    await pool.query(
      "SELECT * FROM checklist_finding_response ORDER BY sync_seq",
    )
  ).rows;

/** Every rule 0260 brings, on steps nobody answered yet. */
async function followsTheRules(p: Awaited<ReturnType<typeof plant>>) {
  const [job, closed] = [await p.order(), await p.order()];
  await p.close(closed);
  await assert.rejects(p.answer(4, { work: closed }), /finding_work_missing/);
  const reason = await p.answer(4, { reason: "Drain is out of use" });
  assert.deepEqual(await p.standing(4), { work: null, decision: reason });
  for (const second of [{ work: job }, { reason: "Fine" }])
    await assert.rejects(p.answer(4, second), /checklist_finding_decided/);
  await p.answer(5, { work: job });
  await assert.rejects(p.answer(5, { reason: "Fine" }), /finding_linked/);
  await p.cancel(job);
  const again = await p.answer(5, { reason: "Panel is spare" });
  assert.deepEqual(await p.standing(5), { work: null, decision: again });
}

describe("0260 ends the same from every 0257 (#1701)", () => {
  let fresh: Awaited<ReturnType<typeof freshDatabase>>;
  before(async () => {
    fresh = await freshDatabase();
  });
  after(() => fresh?.close());

  it("on a new install", async () => {
    await followsTheRules(await plant(fresh.pool));
  });

  const upgraded = async (t: TestContext, findings: string) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-findings-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    for (const file of fs.readdirSync(migrationsDir))
      if (file < FIRST_ANSWER)
        fs.copyFileSync(path.join(migrationsDir, file), path.join(dir, file));
    fs.copyFileSync(findings, path.join(dir, FINDINGS));
    const older = await freshDatabase(dir);
    t.after(older.close);
    return older.pool;
  };

  it("on an install that ran the first 0257, with answers in it", async (t) => {
    const pool = await upgraded(t, path.join(migrationsDir, FINDINGS));
    const p = await plant(pool);
    // What a Hum with only that file says of a follow-up from a step.
    await assert.rejects(p.standing(0), { code: "42883" });
    const [job, other] = [await p.order(), await p.order()];
    const reason = await p.answer(0, { reason: "Guard was off for cleaning" });
    await p.answer(1, { work: job });
    // That file let a link and a follow-up take over from a reason.
    await p.answer(2, { reason: "Hose is on order" });
    await p.answer(2, { work: other });
    await p.answer(3, { reason: "Lamp is spare" });
    const raised = await p.followUp(3);
    const answers = await kept(pool);
    assert.deepEqual(await migrate(pool), [FIRST_ANSWER, ...LATER]);
    assert.deepEqual(await migrate(pool), []);
    assert.deepEqual(await madeIn(pool), await madeIn(fresh.pool));
    assert.deepEqual(await kept(pool), answers, "no answer changed");
    assert.deepEqual(await p.standing(0), { work: null, decision: reason });
    assert.deepEqual(await p.standing(1), { work: job, decision: null });
    assert.deepEqual(await p.standing(2), { work: other, decision: null });
    assert.deepEqual(await p.standing(3), { work: raised, decision: null });
    await p.cancel(other);
    await p.cancel(raised);
    for (const at of [2, 3])
      assert.deepEqual(await p.standing(at), { work: null, decision: null });
    await followsTheRules(p);
  });

  it("on an install that ran the edited 0257, with answers in it", async (t) => {
    const pool = await upgraded(t, EDITED);
    const p = await plant(pool);
    const job = await p.order();
    const reason = await p.answer(0, { reason: "Guard was off for cleaning" });
    await p.answer(1, { work: job });
    const answers = await kept(pool);
    assert.deepEqual(await migrate(pool), [FIRST_ANSWER, ...LATER]);
    assert.deepEqual(await migrate(pool), []);
    assert.deepEqual(await madeIn(pool), await madeIn(fresh.pool));
    assert.deepEqual(await kept(pool), answers, "no answer changed");
    assert.deepEqual(await p.standing(0), { work: null, decision: reason });
    assert.deepEqual(await p.standing(1), { work: job, decision: null });
    await followsTheRules(p);
  });
});
