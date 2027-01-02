import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import pg from "pg";
import { EXPORT_RECORDS } from "../src/full-export-records.ts";
import { replacements } from "../src/restore-content.ts";
import { settle } from "../src/restore-finish.ts";
import { documentedChanges } from "./restore-changes.ts";
import { restoreDatabase } from "./restore-db.ts";

// Isolate the UPDATE predicates with one row per state. Use the actual column
// types but omit unrelated fields and constraints. The round trip checks those.
test("settlement only changes pending work and active credentials", async (t) => {
  const h = await restoreDatabase();
  const c = await h.owner.connect();
  t.after(async () => {
    c.release(true);
    await h.close();
  });
  const admin = randomUUID();
  const past = "2020-01-01";
  const cases: Record<string, [string, unknown[], unknown[]]> = {
    audit_export: ["state", ["preparing", "ready"], ["failed"]],
    report_export: [
      "state",
      ["preparing"],
      ["cancelled", "ready", "expired", "failed"],
    ],
    report_run: [
      "state",
      ["running"],
      ["cancelled", "ready", "expired", "failed"],
    ],
    time_sheet_export: [
      "state",
      ["counting", "preparing"],
      [null, "empty", "ready", "expired", "failed"],
    ],
    closeout_draft: [
      "state",
      ["drafting"],
      ["ready", "failed", "dismissed", "confirmed"],
    ],
    agent: ["read_only_at", [], [null, past]],
    agent_key: ["revoked_at", [null], [past]],
    fixed_reading_approval: ["revoked_at", [null], [past]],
    hum_event: ["dispatched_at", [null], [past]],
    mail_delivery: [
      "outcome",
      [null, "sent"],
      ["delivered", "failed", "not_sent"],
    ],
    agent_proposal: ["pending", ["confirm", "reject"], [null]],
    report_schedule: [
      "paused",
      [null],
      ["person", "report_deleted", "owner_lost"],
    ],
    login: ["person_id", [admin], [randomUUID()]],
    sync_conflict: ["route", ["review_queue"], ["conflict_inbox"]],
  };
  await c.query("BEGIN");
  for (const [name, [field, active, done]] of Object.entries(cases)) {
    const table = pg.escapeIdentifier(name);
    await c.query(
      `CREATE TEMP TABLE ${table} AS SELECT *,false AS expect_change,NULL::jsonb AS original FROM public.${table} WITH NO DATA`,
    );
    for (const v of [...active, ...done])
      await c.query(
        `INSERT INTO ${table}(${pg.escapeIdentifier(field)},expect_change) VALUES ($1,$2)`,
        [v, active.includes(v)],
      );
  }
  await c.query(`
 UPDATE audit_export SET finished_at='2020-01-01',expires_at=CASE WHEN state='ready' THEN '2100-01-01'::date END WHERE state<>'preparing';
 INSERT INTO audit_export(state,expires_at,finished_at,expect_change) VALUES ('ready','2020-01-08','2020-01-01',false);
 UPDATE report_schedule SET next_run_at='2020-01-01' WHERE paused IS NULL;
 INSERT INTO report_schedule(next_run_at,deleted_at,expect_change) VALUES ('2100-01-01',NULL,false),('2020-01-01','2019-01-01',false);
 UPDATE agent_proposal SET status='waiting',undo_until=CASE WHEN pending='confirm' THEN '2100-01-01'::date ELSE '2020-01-01'::date END WHERE pending IS NOT NULL;
 INSERT INTO agent_proposal(status,expect_change) SELECT unnest(ARRAY['waiting','closed','confirmed','rejected']),false;
 UPDATE sync_conflict SET status='resolved',undo_until='2020-01-01';
 INSERT INTO sync_conflict(status,route,undo_until,expect_change) VALUES ('resolved','review_queue','2100-01-01',true),('resolved','review_queue',NULL,false),('open','review_queue',NULL,false);
 INSERT INTO agent(id,read_only_at,expect_change) VALUES
   ('00000000-0000-4000-8000-000000000001',NULL,true),
   ('00000000-0000-4000-8000-000000000002','2020-01-01',false),
   ('00000000-0000-4000-8000-000000000003',NULL,false),
   ('00000000-0000-4000-8000-000000000004',NULL,false);
 INSERT INTO agent_key(agent_id,revoked_at,deleted_at,expect_change) VALUES
   ('00000000-0000-4000-8000-000000000001','2020-01-01',NULL,false),
   ('00000000-0000-4000-8000-000000000001',NULL,NULL,true),
   ('00000000-0000-4000-8000-000000000002',NULL,NULL,true),
   ('00000000-0000-4000-8000-000000000003','2020-01-01',NULL,false),
   ('00000000-0000-4000-8000-000000000004',NULL,'2020-01-01',true);
 CREATE TEMP TABLE sign_in_failure AS SELECT * FROM public.sign_in_failure WITH NO DATA;
 UPDATE login SET organisation_id=gen_random_uuid(),email='paused@example.test' WHERE expect_change;
 INSERT INTO sign_in_failure(organisation_id,email,reason,created_at) SELECT organisation_id,email,'wrong_details',now() FROM login,generate_series(1,10) WHERE expect_change;
 INSERT INTO login(person_id,deleted_at,expect_change) SELECT person_id,now(),false FROM login WHERE expect_change;
 CREATE TEMP TABLE pm_interval_look (LIKE public.pm_interval_look INCLUDING INDEXES);
 CREATE TEMP TABLE site AS SELECT gen_random_uuid() id,NULL::timestamptz deleted_at;
 CREATE TEMP TABLE asset AS SELECT gen_random_uuid() id,NULL::timestamptz deleted_at,'active' state;
 CREATE TEMP TABLE pm AS SELECT gen_random_uuid() id,s.id site_id,a.id asset_id,n, n=2 switched_off, CASE WHEN n=3 THEN now() END deleted_at, jsonb_build_object('ended',n=4) schedule FROM site s,asset a,generate_series(1,10) n;
 CREATE TEMP TABLE pm_cycle_outcome AS SELECT id pm_id,site_id,2 cycle_index,CASE WHEN n=5 THEN 'skipped' ELSE 'early' END outcome FROM pm;
 INSERT INTO pm_interval_look SELECT id,site_id,CASE WHEN n=9 THEN 1 ELSE 2 END,CASE WHEN n=8 THEN 4 ELSE 1 END, CASE WHEN n=7 THEN '2100-01-01'::date WHEN n<>10 THEN '2020-01-01'::date END,'2020-01-01' FROM pm WHERE n>=6;
 CREATE TEMP TABLE look_before AS SELECT * FROM pm_interval_look;
 `);
  for (const name of Object.keys(cases))
    await c.query(
      `UPDATE ${pg.escapeIdentifier(name)} x SET original=to_jsonb(x)-'original'`,
    );
  const sent = t.mock.method(c, "query");
  await settle(c, admin, "invented");
  const set = sent.mock.calls.flatMap(({ arguments: [text] }) =>
    [
      ...String(text).matchAll(
        /UPDATE (\w+)(?: \w+)? SET ([^;]*?)(?:\sWHERE\s|;)/g,
      ),
    ].flatMap(([, table, columns]) =>
      [...`,${columns}`.matchAll(/,\s*(\w+)\s*=/g)].map(
        ([, column]) => `${table}.${column}`,
      ),
    ),
  );
  sent.mock.restore();
  const documented = (step: string) =>
    documentedChanges()[step]?.filter(
      (name) => !/^(pm_interval_look|restore_off)/.test(name),
    );
  assert.deepEqual(documented("Settled"), [...new Set(set)].sort());
  assert.deepEqual(
    documented("Loaded"),
    [
      ...new Set(
        [
          ...Object.entries(replacements),
          ...Object.entries(EXPORT_RECORDS).map(
            ([table, rule]) => [table, rule.withheld ?? {}] as const,
          ),
        ].flatMap(([table, columns]) =>
          Object.keys(columns).map((column) => `${table}.${column}`),
        ),
      ),
    ].sort(),
  );
  assert.equal(
    (
      await c.query(
        "SELECT FROM login WHERE failures_cleared_reason='new_password' AND failures_cleared_at IS NOT NULL",
      )
    ).rowCount,
    1,
  );
  const wrong: string[] = [];
  for (const name of Object.keys(cases)) {
    const mismatch = await c.query(
      `SELECT FROM ${pg.escapeIdentifier(name)} x WHERE (original IS DISTINCT FROM (to_jsonb(x)-'original'))<>expect_change`,
    );
    if (mismatch.rowCount) wrong.push(name);
  }

  const mail = await c.query(
    `SELECT original->>'outcome' AS was, jsonb_object_agg(now.key, now.value) AS became
     FROM mail_delivery m, jsonb_each(to_jsonb(m)-'original') now
     WHERE now.value IS DISTINCT FROM original->now.key GROUP BY 1 ORDER BY 1`,
  );
  assert.deepEqual(mail.rows, [
    {
      was: "sent",
      became: {
        outcome: "failed",
        failure_reason: "interrupted",
        may_have_left: true,
      },
    },
    { was: null, became: { outcome: "not_sent" } },
  ]);
  const updated = await c.query(
    `SELECT n FROM pm p LEFT JOIN pm_interval_look l ON p.id=l.pm_id LEFT JOIN look_before b ON p.id=b.pm_id WHERE to_jsonb(l) IS DISTINCT FROM to_jsonb(b) ORDER BY n`,
  );
  assert.deepEqual(
    { wrong, pm: updated.rows.map((r) => r.n) },
    { wrong: [], pm: [1, 6, 9] },
  );
  assert.equal(
    (
      await c.query(
        "SELECT FROM pm_interval_look l JOIN pm p ON p.id=l.pm_id WHERE n IN (1,6,9) AND cycle_index=2 AND retry_at IS NULL",
      )
    ).rowCount,
    3,
  );
});

// Every newly exported table must explicitly opt in to history-only replay
// or decide how to disable credentials, automation and outbound activity.
test("every exported kind has a restore decision", () => {
  const settled = `webhook webhook_delivery machine_feed agent agent_key fixed_reading_approval agent_proposal audit_export closeout_draft hum_event login mail_delivery
 pm_interval_look report_export report_run report_schedule request restore_off site_ai_setting site_mail_setting sync_conflict time_sheet_export`;
  const history = `site_webhook_setting webhook_try agent_grant approval_rule asset asset_downtime asset_event asset_part asset_type asset_type_part
audit_entry automation_rule automation_rule_draft_decision automation_rule_run backlog_insight_dismissal backlog_view chart_insight_dismissal
checklist_finding_response checklist_result checklist_signoff checklist_step checklist_template checkpoint_result
closeout_ai_field comment comment_version document document_note document_part
document_version equipment_flag equipment_flag_photo first_week_list fixed_reading_event home_default home_filter home_layout
home_layout_name home_pin home_start_choice home_starting_layout import_batch import_batch_kept import_batch_missing import_batch_refresh import_batch_row import_matches import_person import_proposal_decision import_proposal_set label_print labour_rate
location machine_event machine_event_repeat machine_heartbeat machine_heartbeat_sent machine_mapping machine_period machine_signal media media_part meter meter_decision meter_reading notification
notification_item organisation part part_bin part_bin_count part_bin_count_movement
part_bin_count_reversal part_issue_hole part_movement part_opening_balance part_site_cost
part_stock_alert part_stock_target part_transfer part_transfer_site part_vendor person
person_insight_setting person_notification_setting planner_week planner_week_baseline
planner_week_change planner_week_event pm pm_ai_draft pm_ai_field pm_compliance_view
pm_coverage_exception pm_cycle_outcome pm_interval_proposal pm_procedure pm_version purchase_allocated_order
purchase_authority purchase_balance_closure purchase_held_amendment purchase_held_return
purchase_history purchase_order purchase_order_allocation purchase_order_allocation_job
purchase_receipt purchase_request purchase_request_job purchase_service_date
purchase_terms report report_audience report_block report_delivery report_draft
report_folder report_folder_share report_formula report_grant report_handover
report_handover_line report_library_entry report_overview_view report_snapshot
report_snapshot_reader report_template report_view request_email request_suggestion
serial_spare_action serial_spare_repair_cycle sign_in_failure site site_closeout_setting
site_crew site_guest site_hold_reasons site_labour_setting site_member
site_notification_setting site_other_cost_setting site_priority_setting site_shift site_stop_reasons
stop_answer stop_observation storeroom storeroom_bin sync_change sync_era temporary_fix_record time_category_multiplier vendor work_order
work_order_approval work_order_approval_decision work_order_approval_told
work_order_bin_count_assignment work_order_checkpoint work_order_closeout
work_order_event work_order_hold work_order_import work_order_import_undo work_order_other_cost work_order_part_fill work_order_part_pick
work_order_part_reservation work_order_time work_order_time_cost work_sub_type`;
  assert.deepEqual(
    [...settled.split(/\s+/), ...history.split(/\s+/)].sort(),
    Object.keys(EXPORT_RECORDS).sort(),
  );
});

test("imports are history, record events stay quiet and the receiving install owns the baseline", async (t) => {
  const h = await restoreDatabase();
  t.after(() => h.close());
  assert.deepEqual(
    (
      await h.owner.query(`SELECT count(*) AS triggers,count(DISTINCT tgrelid) AS tables
    FROM pg_trigger JOIN pg_class ON pg_class.oid=tgrelid
    WHERE relnamespace='public'::regnamespace AND NOT tgisinternal`)
    ).rows,
    [{ triggers: "1029", tables: "187" }],
  );
  const approvalTriggers = await h.owner.query<{ tgname: string }>(`
    SELECT tgname FROM pg_trigger WHERE NOT tgisinternal
      AND tgrelid = 'fixed_reading_approval'::regclass ORDER BY tgname`);
  assert.deepEqual(
    approvalTriggers.rows.map((r) => r.tgname),
    [
      "hum_a_fixed_reading_approval_rules",
      "hum_record_audit",
      "hum_record_no_delete",
      "hum_record_no_truncate",
      "hum_record_stamp",
    ],
  );
  const eventTriggers = await h.owner.query(`
    SELECT 1 FROM pg_trigger WHERE NOT tgisinternal AND tgrelid = 'fixed_reading_event'::regclass`);
  assert.equal(eventTriggers.rowCount, 0);
  for (const name of [
    "hum_undone_link()",
    "hum_agent_proposal_comment()",
    "hum_comment_program_scope()",
    "hum_location_tree()",
    "hum_asset_code()",
    "hum_sync_era(bigint)",
    "hum_request_rules()",
    "hum_work_order_time_rules()",
  ])
    assert.ok(
      (await h.owner.query("SELECT to_regprocedure($1) AS f", [name])).rows[0]
        .f,
      name,
    );
  const stored = {
    import_batch:
      "id site_id number kind file_name headers columns identify digest sources continues undone_at undone_by version field_versions sync_seq sync_txid deleted_at created_at created_by updated_at updated_by attachments",
    import_batch_kept:
      "site_id batch_id record_id reason sync_seq sync_txid created_at created_by",
    import_batch_missing:
      "site_id batch_id record_id kind source_id name hidden sync_seq sync_txid created_at created_by",
    import_batch_refresh:
      "site_id batch_id record_id kind before undone_at edited_by edited_at sync_seq sync_txid created_at created_by",
    import_matches:
      "id organisation_id name headers mappings split version field_versions sync_seq sync_txid deleted_at created_at created_by updated_at updated_by",
    import_batch_row:
      "id site_id batch_id position kind origins rows source_id name result reason parent location record_id cells sync_seq sync_txid created_at created_by",
    import_proposal_set:
      "id site_id files types request_digest profile_id profile_label sent_digest sync_seq sync_txid created_at created_by",
    import_proposal_decision:
      "id site_id set_id batch_id target about heading proposed used decision row_count sync_seq sync_txid created_at created_by",
    approval_rule:
      "id site_id position name enabled work_type cost_over location_id asset_id approver_person_id approver_role backup_person_id forbid_own_request version field_versions sync_seq sync_txid deleted_at created_at created_by updated_at updated_by",
    work_order_import:
      "id site_id work_order_id batch_id source_id status created_on due started_on completed_on closed_on origins people history sync_seq sync_txid created_at created_by",
    work_order_import_undo:
      "id site_id batch_id removed kept sync_seq sync_txid created_at created_by",
    sync_era: "last_seq",
    sync_epoch: "only_row id base_seq",
  };
  for (const [name, fields] of Object.entries(stored)) {
    const columns = await h.owner.query<{ column_name: string }>(
      "SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1",
      [name],
    );
    assert.deepEqual(
      columns.rows.map((r) => r.column_name).sort(),
      fields.split(" ").sort(),
    );
    const rule = EXPORT_RECORDS[name];
    if (name === "sync_epoch") assert.equal(rule, undefined);
    else assert.ok(rule && !rule.withheld && !rule.inFiles);
  }
  assert.equal(
    (
      await h.owner.query(
        "SELECT FROM information_schema.columns WHERE table_schema='public' AND table_name IN ('asset','location','work_order') AND column_name='undone_at' AND data_type='timestamp with time zone'",
      )
    ).rowCount,
    3,
  );
  const links = await h.owner.query(
    `SELECT tgrelid::regclass::text AS name FROM pg_trigger WHERE tgfoid='hum_undone_link()'::regprocedure AND tgname='hum_undone_link' AND tgenabled='O' ORDER BY 1`,
  );
  assert.deepEqual(
    links.rows.map((r) => r.name),
    "agent_proposal approval_rule asset asset_downtime asset_event asset_part comment document equipment_flag location machine_mapping machine_signal meter part_movement pm pm_ai_draft pm_coverage_exception request stop_answer stop_observation work_order work_order_checkpoint work_order_closeout".split(
      " ",
    ),
  );
  const triggers =
    await h.owner.query(`SELECT c.relname,t.tgname,t.tgenabled,t.tginitdeferred,p.proname
    FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_proc p ON p.oid=t.tgfoid
    WHERE c.relnamespace='public'::regnamespace AND NOT t.tgisinternal AND
    (c.relname IN ('import_batch','import_batch_kept','import_batch_row','sync_epoch','sync_era','approval_rule') OR t.tgname='hum_record_event') ORDER BY 1,2`);
  assert.deepEqual(
    triggers.rows.map((r) => Object.values(r)),
    [
      ...[
        "hum_a_approval_rule_site",
        "hum_record_audit",
        "hum_record_no_delete",
        "hum_record_no_truncate",
        "hum_record_stamp",
      ].map((name) => [
        "approval_rule",
        name,
        "O",
        false,
        name === "hum_a_approval_rule_site"
          ? "hum_approval_rule_site"
          : name.replace("no_truncate", "no_delete"),
      ]),
      ["approval_rule", "hum_undone_link", "O", false, "hum_undone_link"],
      ["audit_entry", "hum_record_event", "O", true, "hum_record_event"],
      ["import_batch", "hum_record_audit", "O", false, "hum_record_audit"],
      [
        "import_batch",
        "hum_record_no_delete",
        "O",
        false,
        "hum_record_no_delete",
      ],
      [
        "import_batch",
        "hum_record_no_truncate",
        "O",
        false,
        "hum_record_no_delete",
      ],
      ["import_batch", "hum_record_stamp", "O", false, "hum_record_stamp"],
      [
        "import_batch_kept",
        "hum_add_only_no_change",
        "O",
        false,
        "hum_add_only_no_change",
      ],
      [
        "import_batch_kept",
        "hum_add_only_no_truncate",
        "O",
        false,
        "hum_add_only_no_change",
      ],
      [
        "import_batch_kept",
        "hum_add_only_stamp",
        "O",
        false,
        "hum_add_only_stamp",
      ],
      [
        "import_batch_row",
        "hum_add_only_no_change",
        "O",
        false,
        "hum_add_only_no_change",
      ],
      [
        "import_batch_row",
        "hum_add_only_no_truncate",
        "O",
        false,
        "hum_add_only_no_change",
      ],
      [
        "import_batch_row",
        "hum_add_only_stamp",
        "O",
        false,
        "hum_add_only_stamp",
      ],
      ["sync_epoch", "hum_sync_epoch_base", "A", false, "hum_sync_epoch_base"],
      ["sync_epoch", "hum_sync_era_end", "A", false, "hum_sync_era_end"],
      [
        "sync_era",
        "hum_add_only_no_change",
        "O",
        false,
        "hum_add_only_no_change",
      ],
      [
        "sync_era",
        "hum_add_only_no_truncate",
        "O",
        false,
        "hum_add_only_no_change",
      ],
    ],
  );
  assert.equal(
    (await h.owner.query("SELECT hum_is_quiet() AS quiet")).rows[0].quiet,
    false,
  );
});

test("0180 keeps staging private and exposes only the upload operations", async (t) => {
  const h = await restoreDatabase();
  t.after(() => h.close());
  const ops = await h.app.query<{
    name: string;
    private: boolean;
    definer: boolean;
    fixed: boolean;
  }>(`
    SELECT proname AS name,nspname='restore_staging' AS private,prosecdef AS definer,
      'search_path=pg_catalog, pg_temp'=ANY(proconfig) AS fixed
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE nspname='restore_staging' OR (nspname='public' AND proname LIKE 'hum%restore_upload%')`);
  const outside = ops.rows.filter((r) => !r.private);
  assert.deepEqual(outside.map((r) => r.name).sort(), [
    "hum_append_restore_upload",
    "hum_claim_restore_upload",
    "hum_enter_restore_upload",
    "hum_read_restore_upload",
    "hum_restore_upload_status",
    "hum_start_restore_upload",
    "hum_stop_restore_upload",
    "hum_sweep_restore_uploads",
  ]);
  assert.ok(outside.every((r) => r.definer && r.fixed));
  assert.deepEqual(
    ops.rows
      .filter((r) => r.private)
      .map((r) => r.name)
      .sort(),
    [
      "answer",
      "closed",
      "ended",
      "enter",
      "finish",
      "piece",
      "read",
      "release",
      "room",
      "runner_alive",
    ],
  );
  assert.equal(
    (
      await h.app.query(
        "SELECT has_schema_privilege('restore_staging','USAGE') AS access",
      )
    ).rows[0].access,
    false,
  );
});
