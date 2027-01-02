import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it, type TestContext } from "node:test";
import {
  createRecord,
  migrate,
  migrationsDir,
  updateRecord,
  withActor,
} from "@hum/db";
import { freshDatabase } from "@hum/db/testing";
import {
  AGENT_WRITES_HEADER,
  agentWrites,
  parseAgentProposalAnswer,
  parseAgentWithKey,
  parseAgentWrittenAnswer,
  parseWorkOrderDetail,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { REVIEW_UNDO_GRACE_MS } from "../src/undo-time.ts";
import { type ProgramComments, programComments } from "./program-comments.ts";
import {
  callHeaders,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

// 0210 on an install that took none, one or both of the files it follows
// (#1475), with a row of every grant and proposal kind that install could
// hold, in every state. Invented data.

const COMMENTS = "0173_work_order_comments_from_keys.sql";
const MOVES = "0209_work_order_status_from_keys.sql";
const REQUESTS = "0210_requests_from_keys.sql";
const LAST = "0195_checks_survive_restore.sql";
const FAR = "2099-01-01T00:00:00Z";
/** No row has this id, so nothing reads the rows that only stand for a state. */
const NONE = "00000000-0000-4000-8000-0000000000a1";

const SCHEMA = `
  SELECT 'column ' || table_name || '.' || column_name AS name,
      concat_ws(' ', data_type, is_nullable, column_default) AS made
    FROM information_schema.columns WHERE table_schema = 'public'
  UNION ALL SELECT 'function ' || p.oid::regprocedure, pg_get_functiondef(p.oid)
    FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
    WHERE p.pronamespace = 'public'::regnamespace AND l.lanname IN ('sql', 'plpgsql')
  UNION ALL SELECT 'trigger ' || tgrelid::regclass || '.' || tgname,
      pg_get_triggerdef(oid) || ' ' || tgenabled::text
    FROM pg_trigger WHERE NOT tgisinternal
  UNION ALL SELECT 'constraint ' || conrelid::regclass || '.' || conname,
      pg_get_constraintdef(oid) || ' ' || convalidated
    FROM pg_constraint WHERE connamespace = 'public'::regnamespace
  UNION ALL SELECT 'index ' || indexname, indexdef FROM pg_indexes WHERE schemaname = 'public'`;

async function schemaOf(pool: Pool): Promise<Record<string, string>> {
  const { rows } = await pool.query<{ name: string; made: string }>(SCHEMA);
  return Object.fromEntries(rows.map((r) => [r.name, r.made]));
}

/** The values a check lists. */
const listed = (schema: Record<string, string>, check: string) =>
  [...(schema[`constraint ${check}`] ?? "").matchAll(/'([^']+)'/g)].map(
    ([, value]) => value as string,
  );

const LINKS: Record<string, string[]> = {
  change: ["work_order_id"],
  priority: ["work_order_id"],
  asset_change: ["asset_id"],
  location_change: ["location_id"],
  triage: ["request_id"],
  meter_reading: ["meter_id", "asset_id"],
  comment: ["work_order_id"],
  comment_edit: ["work_order_id", "comment_id"],
  status_move: ["work_order_id"],
};
const MADE: Record<string, string> = {
  create: "work_order_id",
  asset_create: "asset_id",
  location_create: "location_id",
};

const insert = (
  db: Pool | PoolClient,
  table: string,
  row: Record<string, unknown>,
) =>
  db.query(
    `INSERT INTO ${table} (${Object.keys(row).join()})
     VALUES (${Object.keys(row).map((_, i) => `$${i + 1}`)})`,
    Object.values(row),
  );

/** A row for every grant, and for every proposal kind waiting, returned, in Undo and decided. */
async function everyState(pool: Pool): Promise<number> {
  const schema = await schemaOf(pool);
  const db = await pool.connect();
  let made = 0;
  const add = async (table: string, row: Record<string, unknown>) => {
    await insert(db, table, row);
    made++;
  };
  try {
    await db.query("BEGIN");
    await db.query("SET LOCAL session_replication_role = replica");
    for (const action of listed(schema, "agent_grant.agent_grant_action_check"))
      await add("agent_grant", { site_id: NONE, agent_id: NONE, action });
    const decided = { decided_by: NONE, decided_at: FAR };
    const kinds = listed(schema, "agent_proposal.agent_proposal_kind_check");
    for (const kind of kinds) {
      const reached = kind === "comment_edit" && { confirm_reached_at: FAR };
      const confirm = { ...decided, decision: "{}", ...reached };
      for (const state of [
        {},
        { returned_as: "role_refused" },
        { ...confirm, pending: "confirm", undo_until: FAR },
        {
          ...decided,
          pending: "reject",
          undo_until: FAR,
          decision_reason: "No",
        },
        {
          ...confirm,
          status: "confirmed",
          ...(MADE[kind] && { [MADE[kind]]: NONE }),
        },
        { ...decided, status: "rejected", decision_reason: "No" },
      ])
        await add("agent_proposal", {
          site_id: NONE,
          agent_id: NONE,
          agent_key_id: NONE,
          acting_role: "Planner",
          acting_company: false,
          kind,
          proposed: "{}",
          reason: "The belt squeals",
          ...Object.fromEntries((LINKS[kind] ?? []).map((l) => [l, NONE])),
          ...state,
        });
    }
    for (const closed_as of listed(
      schema,
      "agent_proposal.agent_proposal_closed_as_check",
    ))
      await add("agent_proposal", {
        site_id: NONE,
        agent_id: NONE,
        agent_key_id: NONE,
        acting_role: "Planner",
        acting_company: false,
        kind: "change",
        work_order_id: NONE,
        proposed: "{}",
        reason: "The belt squeals",
        ...decided,
        status: "closed",
        closed_as,
      });
    await db.query("COMMIT");
  } finally {
    db.release();
  }
  return made;
}

const rowsOf = async (pool: Pool) =>
  (
    await pool.query<{ row: Record<string, unknown> }>(
      `SELECT to_jsonb(p) - 'comment_id' - 'confirm_reached_at' AS row FROM agent_proposal p
       UNION ALL SELECT to_jsonb(g) FROM agent_grant g ORDER BY 1`,
    )
  ).rows.map(({ row }) => row);
/** The two columns 0173 adds, where it had run. */
const commentColumns = async (pool: Pool) =>
  (
    await pool.query(
      "SELECT id, comment_id, confirm_reached_at FROM agent_proposal ORDER BY id",
    )
  ).rows;

/** A plant with a meter, an order and a program that may do every kind, made at the install's own version. */
async function plant(h: SyncHarness, time: { now: number }) {
  const { pool } = h;
  const admin = h.bearer((await h.signIn(h.admin)).token);
  const send = async (
    headers: Record<string, string>,
    method: string,
    url: string,
    body?: object,
  ) => {
    const res = await h.app.request(`http://hum.test${url}`, {
      method,
      headers: callHeaders({
        ...headers,
        [AGENT_WRITES_HEADER]: agentWrites.join(),
      }),
      ...(body && { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    assert.ok(res.status < 300, `${method} ${url}: ${text}`);
    const answer: unknown = JSON.parse(text);
    return answer;
  };
  const { id: site } = await h.createSite("North Hall", []);
  const person = await h.person("Nadia Sample");
  const nadia = h.bearer((await h.signIn(person)).token);
  const ids = await withActor(pool, h.admin, async (tx) => {
    await createRecord(tx, "site_member", {
      site_id: site,
      person_id: person,
      roles: ["Planner", "Technician"],
    });
    const bay = await createRecord(tx, "location", {
      site_id: site,
      name: "Bay",
    });
    const asset = await createRecord(tx, "asset", {
      site_id: site,
      location_id: bay.id,
      name: "Compressor",
    });
    const meter = await createRecord(tx, "meter", {
      site_id: site,
      asset_id: asset.id,
      name: "Run hours",
      kind: "hours",
      unit: "hr",
    });
    return { asset: asset.id, meter: meter.id };
  });
  const added = parseAgentWithKey(
    await send(admin, "POST", "/api/agents", {
      kind: "integration",
      name: "Shift Log",
      acts_for_id: null,
      sites: [{ site_id: site, roles: ["Planner", "Technician"] }],
      company_role: null,
    }),
  );
  const agent = added.agent.id;
  const key = { authorization: `Bearer ${added.key.key}` };
  const reading = (value: number, hoursAgo: number) =>
    withActor(pool, agent, (tx) =>
      createRecord(tx, "agent_proposal", {
        agent_id: agent,
        agent_key_id: added.key.id,
        site_id: site,
        acting_role: "Technician",
        acting_company: false,
        kind: "meter_reading",
        asset_id: ids.asset,
        meter_id: ids.meter,
        proposed: JSON.stringify({
          meter_id: ids.meter,
          value,
          recorded_at: new Date(time.now - hoursAgo * 3_600_000),
        }),
        reason: "Shift log",
      }),
    );
  const waiting = (await reading(12, 4)).id;
  const returned = (await reading(14, 1)).id;
  await withActor(pool, h.admin, (tx) =>
    updateRecord(tx, "agent_proposal", returned, {
      pending: "confirm",
      decided_by: h.admin,
      decided_at: new Date(time.now),
      decision: "{}",
      undo_until: new Date(time.now),
    }),
  );
  await withActor(pool, h.admin, (tx) =>
    updateRecord(tx, "agent_proposal", returned, {
      pending: null,
      decided_by: null,
      decided_at: null,
      decision: null,
      undo_until: null,
      returned_as: "role_refused",
    }),
  );
  const move = async () => {
    const made = parseWorkOrderDetail(
      await send(nadia, "POST", `/api/sites/${site}/work-orders`, {
        asset_id: ids.asset,
        location_id: null,
        title: "Check the guard",
        work_type: "corrective",
        sub_type_id: null,
        description: null,
        estimated_hours: 2,
        urgency: "normal",
      }),
    )?.work_order;
    assert.ok(made);
    const order = made.id;
    const answer = parseAgentProposalAnswer(
      await send(key, "POST", `/api/work-orders/${order}/plan`, {
        from: "to_plan",
        reason: "Shift handover",
      }),
    );
    return { order, id: answer.proposal.id };
  };
  const confirm = async (id: string) => {
    const at = `/api/agent-proposals/${id}`;
    const { proposal } = (await send(nadia, "GET", at)) as {
      proposal: { seen: unknown };
    };
    await send(nadia, "POST", `${at}/confirm`, { seen: proposal.seen });
  };
  const grant = (action: string) =>
    send(admin, "PUT", `/api/agents/${agent}/grants`, {
      site_id: site,
      action,
      on: true,
    });
  const request = (description: string) =>
    send(key, "POST", `/api/sites/${site}/requests`, {
      asset_id: ids.asset,
      description,
      reason: "Bearing at 92 °C",
    });
  return { site, agent, waiting, returned, move, confirm, grant, request };
}

/** Upgrades an install that has only `had`, and proves what each step kept. */
async function upgrades(t: TestContext, had: string[]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-requests-"));
  const include = (file: string) =>
    fs.copyFileSync(path.join(migrationsDir, file), path.join(dir, file));
  for (const file of fs.readdirSync(migrationsDir))
    if (file.endsWith(".sql") && file <= LAST && file !== COMMENTS)
      include(file);
  // The starting install has the approval answers and every import migration.
  // The restore's three change nothing a key does (#1487).
  // Fresh installs apply the imports after 0210.
  include("0196_webhook_admin.sql");
  include("0197_work_order_approval_answers.sql");
  include("0199_restore_jobs.sql");
  include("0200_after_restore.sql");
  include("0203_rule_readiness.sql");
  include("0204_reading_confirmed.sql");
  include("0205_automation_reader.sql");
  include("0206_webhook_restore.sql");
  include("0211_restore_job_runner.sql");
  include("0212_import_parts.sql");
  include("0213_import_people.sql");
  include("0214_import_meters_and_pms.sql");
  include("0215_import_attachments.sql");
  include("0216_rule_planning.sql");
  include("0217_import_refresh.sql");
  include("0218_first_week_own_reports.sql");
  include("0221_automation_rule_draft_decisions.sql");
  include("0224_import_refresh_undo.sql");
  // Builds on 0191, which is below LAST.
  include("0225_imported_pm_replacements.sql");
  // Every read of a work order now looks for one an import's undo kept (#1489).
  include("0226_work_order_import.sql");
  include("0227_work_order_import_undo.sql");
  include("0228_import_work_orders.sql");
  include("0229_automation_rule_events.sql");
  include("0230_import_proposals.sql");
  include("0231_reimport_cancelled_work_orders.sql");
  include("0232_meter_reading_recorded_owed.sql");
  include("0233_automation_rule_webhook.sql");
  include("0234_import_ai_values_types_parents.sql");
  include("0235_webhook_dispatch.sql");
  include("0236_import_part_refresh.sql");
  include("0237_webhook_claims.sql");
  include("0238_import_equipment_refresh.sql");
  include("0239_import_work_order_refresh.sql");
  include("0240_report_overview_period.sql");
  include("0245_failed_component.sql");
  include("0256_part_shortage_fill.sql");
  include("0257_checklist_findings.sql");
  include("0258_stop_without_work_order.sql");
  include("0259_machine_feeds.sql");
  include("0260_checklist_first_answer.sql");
  include("0261_pm_coverage_exceptions.sql");
  include("0263_machine_feed_gaps.sql");
  include("0264_checklist_recheck.sql");
  include("0265_temporary_fixes.sql");
  include("0266_checklist_recheck_chronology.sql");
  include("0267_work_under_way_lock.sql");
  include("0268_hidden_draft_lets_go.sql");
  include("0269_fixed_reading_approval.sql");
  include("0270_machine_heartbeat_memory.sql");
  include("0276_checklist_recheck_later_repair.sql");
  include("0280_checklist_repeat_repair.sql");
  had.forEach(include);
  const time = { now: Date.now() };
  const h = await startSyncHarness({
    migrationDirectory: dir,
    now: () => time.now,
  });
  t.after(() => h.close());
  const fresh = await freshDatabase();
  t.after(() => fresh.close());
  const { pool } = h;

  const at = await plant(h, time);
  const moved = had.includes(MOVES) ? await at.move() : null;
  const said: ProgramComments | null = had.includes(COMMENTS)
    ? await programComments(h, time)
    : null;
  const made = await everyState(pool);
  const before = await rowsOf(pool);
  const comments = had.includes(COMMENTS) ? await commentColumns(pool) : null;
  assert.ok(before.length > made, "the real rows are beside the rest");
  const grants = new Set(before.map((r) => r.action).filter(Boolean));
  assert.equal(grants.size, 6 + had.length);

  const pending = [COMMENTS, MOVES, REQUESTS].filter((f) => !had.includes(f));
  let was = await schemaOf(pool);
  for (const file of pending) {
    if (file === REQUESTS) was = await schemaOf(pool);
    include(file);
    assert.deepEqual(await migrate(pool, dir), [file]);
  }
  assert.deepEqual(await migrate(pool, dir), []);
  const now = await schemaOf(pool);
  assert.deepEqual(await migrate(pool), [
    "0274_review_outside_comment_withdrawals.sql",
    "0275_withdrawal_confirmation_clock.sql",
  ]);
  assert.deepEqual(await migrate(pool), [], "nothing else is due");
  assert.deepEqual(await rowsOf(pool), before);
  if (comments) assert.deepEqual(await commentColumns(pool), comments);
  assert.deepEqual(await schemaOf(pool), await schemaOf(fresh.pool));
  assert.deepEqual(
    Object.entries(now).filter(
      ([name, def]) => name.startsWith("constraint ") && def.endsWith(" f"),
    ),
    [],
    "every check is validated",
  );

  // And the install still works, on what waited and on what is new.
  if (said) {
    const words = async () =>
      (
        await pool.query<{ body: string }>(
          "SELECT body FROM comment_version WHERE id = $1",
          [said.inUndoEdit],
        )
      ).rows.map((r) => r.body);
    assert.deepEqual(await words(), []);
    time.now += REVIEW_UNDO_GRACE_MS + 1;
    await finalize(h, time);
    assert.deepEqual(await words(), ["Noise at both ends"]);
  }
  const status = async (id: string) =>
    (await pool.query("SELECT status FROM agent_proposal WHERE id = $1", [id]))
      .rows[0].status;
  const { order, id: move } = moved ?? (await at.move());
  for (const id of [at.waiting, at.returned, move]) {
    await at.confirm(id);
    time.now += REVIEW_UNDO_GRACE_MS + 1;
    await finalize(h, time);
    assert.equal(await status(id), "confirmed");
  }
  assert.equal(
    (await pool.query("SELECT status FROM work_order WHERE id = $1", [order]))
      .rows[0].status,
    "planned",
  );
  const values = await pool.query(
    "SELECT value::float8 AS value FROM meter_reading WHERE id = ANY($1) ORDER BY value",
    [[at.waiting, at.returned]],
  );
  assert.deepEqual(
    values.rows.map((r) => r.value),
    [12, 14],
  );

  const asked = parseAgentProposalAnswer(await at.request("Bearing is hot"));
  await at.confirm(asked.proposal.id);
  assert.equal(await status(asked.proposal.id), "confirmed");
  await at.grant("sendAppRequest");
  const direct = parseAgentWrittenAnswer(await at.request("Guard is loose"));
  const sent = await pool.query(
    "SELECT description, state, created_by FROM request WHERE id = ANY($1) ORDER BY description",
    [[asked.proposal.id, direct.written.record_id]],
  );
  assert.deepEqual(
    sent.rows,
    ["Bearing is hot", "Guard is loose"].map((description) => ({
      description,
      state: "sent",
      created_by: at.agent,
    })),
  );
  return { was, now };
}

const finalize = (h: SyncHarness, time: { now: number }) =>
  services(
    h.appPool,
    undefined,
    undefined,
    () => time.now,
  ).agentProposals.finalizeDue();

/** What 0210 may touch. */
const TOUCHED = [
  "constraint agent_grant.agent_grant_action_check",
  "constraint agent_proposal.agent_proposal_kind_check",
  "constraint agent_proposal.agent_proposal_request_create",
  "function hum_agent_proposal_rules()",
];

it("upgrades an install without keys' comments or status moves (#1475)", async (t) => {
  await upgrades(t, []);
});

it("upgrades an install that has keys' comments (#1475)", async (t) => {
  await upgrades(t, [COMMENTS]);
});

it("upgrades an install through 0217, and changes nothing but its own two lists, check and rule (#1475)", async (t) => {
  const { was, now } = await upgrades(t, [COMMENTS, MOVES]);
  assert.deepEqual(
    Object.keys({ ...was, ...now })
      .filter((name) => was[name] !== now[name])
      .sort(),
    TOUCHED,
  );
  for (const [check, value] of [
    ["agent_grant.agent_grant_action_check", "sendAppRequest"],
    ["agent_proposal.agent_proposal_kind_check", "request_create"],
  ] as const)
    assert.deepEqual(listed(now, check), [...listed(was, check), value]);
  // Whatever body was in force, only the request's own rule differs in it.
  const rules = "function hum_agent_proposal_rules()";
  const fixed = "OR NEW.request_id IS DISTINCT FROM OLD.request_id\n";
  assert.equal(was[rules]?.split(fixed).length, 2);
  assert.equal(
    now[rules],
    was[rules]?.replace(
      fixed,
      `OR (NEW.request_id IS DISTINCT FROM OLD.request_id
           AND (NEW.kind <> 'request_create' OR OLD.request_id IS NOT NULL))\n`,
    ),
  );
});
