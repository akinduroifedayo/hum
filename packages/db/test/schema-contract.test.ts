import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import type pg from "pg";
import { migrate, migrationsDir } from "../src/migrate.ts";
import {
  checkSchemaContract,
  formatViolations,
} from "../src/schema-contract.ts";
import { freshDatabase } from "../src/testing.ts";

// This file is the check for "every table carries site, sync and audit
// fields": `pnpm check` runs it through `pnpm test`, against the real
// migrations, so a migration that adds a table without them fails it.

describe("schema contract", () => {
  let pool: pg.Pool;
  let close = async () => {};

  before(async () => {
    ({ pool, close } = await freshDatabase());
  });
  after(() => close());

  it("every table from the migrations carries site, sync and audit fields", async () => {
    const violations = await checkSchemaContract(pool);
    assert.deepEqual(violations, []);
  });

  it("migrating twice applies nothing the second time", async () => {
    assert.deepEqual(await migrate(pool), []);
  });

  it("covers the tables so far: organisation, site, the audit trail and its exports, sync, sign-in, locations, asset types, label prints, equipment flags, AI settings, work orders and their photos and recordings, priority settings, documents, requests, crews and shifts, holds, hold reasons and time, close-outs and their settings, AI close-out drafts and their ledger, AI PM drafts, their ledger and linked procedures, AI interval proposals and their look bookkeeping, route checkpoints and their results, locked weeks, checklists, stops others also reported, contractor guests, labour rates, time categories, time costs and time sheet exports, other costs and their categories, comments and their versions, the notifications class (events, notifications and their items, push devices and wakes) notification settings, outside agents, their grants, keys and proposals, a key's request IDs and pages, and imports with what they did; and webhooks with their secrets and private address setting", async () => {
    const res = await pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' ORDER BY table_name`,
    );
    assert.deepEqual(
      res.rows.map((r) => r.table_name),
      [
        "agent",
        "agent_grant",
        "agent_key",
        "agent_proposal",
        "api_page",
        "api_request",
        "approval_rule",
        "asset",
        "asset_downtime",
        "asset_event",
        "asset_part",
        "asset_type",
        "asset_type_part",
        "audit_entry",
        "audit_export",
        "auth_session",
        "automation_rule",
        "automation_rule_draft_decision",
        "automation_rule_run",
        "available_part_serial",
        "backlog_insight_dismissal",
        "backlog_view",
        "chart_insight_dismissal",
        "checklist_finding_response",
        "checklist_result",
        "checklist_signoff",
        "checklist_step",
        "checklist_template",
        "checkpoint_result",
        "closeout_ai_field",
        "closeout_draft",
        "comment",
        "comment_version",
        "document",
        "document_note",
        "document_part",
        "document_version",
        "equipment_flag",
        "equipment_flag_photo",
        "first_week_list",
        "fixed_reading_approval",
        "fixed_reading_event",
        "full_export",
        "full_export_part",
        "home_default",
        "home_filter",
        "home_layout",
        "home_layout_name",
        "home_pin",
        "home_start_choice",
        "home_starting_layout",
        "hum_event",
        "hum_event_read",
        "hum_event_reader",
        "import_batch",
        "import_batch_kept",
        "import_batch_missing",
        "import_batch_refresh",
        "import_batch_row",
        "import_matches",
        "import_person",
        "import_proposal_claim",
        "import_proposal_decision",
        "import_proposal_set",
        "label_print",
        "labour_rate",
        "location",
        "login",
        "machine_event",
        "machine_event_repeat",
        "machine_feed",
        "machine_heartbeat",
        "machine_heartbeat_sent",
        "machine_mapping",
        "machine_period",
        "machine_signal",
        "machine_test",
        "mail_delivery",
        "mail_queue",
        "media",
        "media_part",
        "meter",
        "meter_decision",
        "meter_reading",
        "notification",
        "notification_item",
        "organisation",
        "part",
        "part_bin",
        "part_bin_count",
        "part_bin_count_movement",
        "part_bin_count_reversal",
        "part_issue_hole",
        "part_movement",
        "part_opening_balance",
        "part_site_cost",
        "part_stock_alert",
        "part_stock_below_minimum",
        "part_stock_target",
        "part_transfer",
        "part_transfer_site",
        "part_vendor",
        "person",
        "person_insight_setting",
        "person_notification_setting",
        "planner_week",
        "planner_week_baseline",
        "planner_week_change",
        "planner_week_event",
        "pm",
        "pm_ai_draft",
        "pm_ai_field",
        "pm_compliance_view",
        "pm_coverage_exception",
        "pm_cycle_outcome",
        "pm_interval_look",
        "pm_interval_proposal",
        "pm_procedure",
        "pm_version",
        "purchase_allocated_order",
        "purchase_authority",
        "purchase_balance_closure",
        "purchase_held_amendment",
        "purchase_held_return",
        "purchase_history",
        "purchase_order",
        "purchase_order_allocation",
        "purchase_order_allocation_job",
        "purchase_receipt",
        "purchase_request",
        "purchase_request_job",
        "purchase_service_date",
        "purchase_terms",
        "push_device",
        "push_wake",
        "report",
        "report_audience",
        "report_block",
        "report_delivery",
        "report_draft",
        "report_export",
        "report_folder",
        "report_folder_share",
        "report_formula",
        "report_grant",
        "report_handover",
        "report_handover_line",
        "report_library_entry",
        "report_overview_view",
        "report_run",
        "report_schedule",
        "report_snapshot",
        "report_snapshot_reader",
        "report_template",
        "report_view",
        "request",
        "request_email",
        "request_suggestion",
        "restore_completion",
        "restore_off",
        "schema_migration",
        "serial_spare_action",
        "serial_spare_repair_cycle",
        "sign_in_failure",
        "site",
        "site_ai_setting",
        "site_closeout_setting",
        "site_crew",
        "site_guest",
        "site_hold_reasons",
        "site_labour_setting",
        "site_mail_setting",
        "site_member",
        "site_notification_setting",
        "site_other_cost_setting",
        "site_priority_setting",
        "site_shift",
        "site_stop_reasons",
        "site_webhook_setting",
        "stop_answer",
        "stop_observation",
        "storeroom",
        "storeroom_bin",
        "sync_change",
        "sync_conflict",
        "sync_epoch",
        "sync_era",
        "temporary_fix_record",
        "time_category_multiplier",
        "time_sheet_export",
        "vendor",
        "webhook",
        "webhook_command",
        "webhook_delivery",
        "webhook_event",
        "webhook_secret",
        "webhook_try",
        "work_order",
        "work_order_approval",
        "work_order_approval_decision",
        "work_order_approval_told",
        "work_order_bin_count_assignment",
        "work_order_checkpoint",
        "work_order_closeout",
        "work_order_event",
        "work_order_hold",
        "work_order_import",
        "work_order_import_undo",
        "work_order_other_cost",
        "work_order_part_fill",
        "work_order_part_pick",
        "work_order_part_reservation",
        "work_order_time",
        "work_order_time_cost",
        "work_sub_type",
      ],
    );
  });

  it("keeps every redacted column after the last migration replaces hum_redacted_columns", async () => {
    const redacted = async (table: string) =>
      (
        await pool.query<{ cols: string[] }>(
          "SELECT hum_redacted_columns($1) AS cols",
          [table],
        )
      ).rows[0]?.cols;
    assert.deepEqual(await redacted("site_mail_setting"), [
      "password_ciphertext",
    ]);
    assert.deepEqual(await redacted("time_sheet_export"), ["content"]);
    assert.deepEqual(await redacted("media_part"), ["data"]);
    assert.deepEqual(await redacted("document_part"), ["data"]);
    assert.deepEqual(await redacted("request"), [
      "token_hash",
      "device_hash",
      "ip_hash",
    ]);
    assert.deepEqual(await redacted("request_email"), ["address"]);
    assert.deepEqual(await redacted("import_person"), ["email", "rate"]);
    assert.deepEqual(await redacted("agent_key"), ["key_hash"]);
    assert.deepEqual(await redacted("report_run"), ["content"]);
    assert.deepEqual(await redacted("report_draft"), ["name", "definition"]);
    assert.deepEqual(await redacted("report_handover"), ["commentary"]);
    assert.deepEqual(await redacted("report_handover_line"), [
      "figure",
      "note",
    ]);
    assert.deepEqual(await redacted("report_export"), [
      "content",
      "handover_digest",
    ]);
    assert.deepEqual(await redacted("chart_insight_dismissal"), [
      "observation",
    ]);
    assert.deepEqual(await redacted("webhook"), ["address", "address_host"]);
    // Its table comes with 0182 (#1483).
    assert.deepEqual(await redacted("import_person"), ["email", "rate"]);
    // Each replacement starts over, so one written beside another drops its lines.
    for (const file of await readdir(migrationsDir)) {
      const text = await readFile(path.join(migrationsDir, file), "utf8");
      const [body = ""] =
        text.match(/FUNCTION hum_redacted_columns[\s\S]*?\n\$\$;/) ?? [];
      for (const [, table, list] of body.matchAll(
        /WHEN '(\w+)' THEN ARRAY\[(.*?)\]/g,
      )) {
        const kept = await redacted(table as string);
        for (const [, column] of (list as string).matchAll(/'(\w+)'/g))
          assert.ok(kept?.includes(column as string), `${file}: ${table}`);
      }
    }
    assert.deepEqual(await redacted("webhook_secret"), ["secret_ciphertext"]);
  });

  describe("a new table", () => {
    const fails = async (ddl: string, expected: RegExp[]) => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(ddl);
        const violations = (await checkSchemaContract(client)).filter(
          (v) => v.table === "contract_probe",
        );
        const problems = violations.map((v) => v.problem);
        assert.ok(problems.length > 0, "expected the check to fail");
        for (const re of expected)
          assert.ok(
            problems.some((p) => re.test(p)),
            `expected a problem matching ${re}, got:\n${problems.join("\n")}`,
          );
        return formatViolations(violations);
      } finally {
        await client.query("ROLLBACK");
        client.release();
      }
    };

    it("fails when it has none of the fields", async () => {
      await fails(
        "CREATE TABLE contract_probe (id uuid PRIMARY KEY, name text)",
        [
          /missing column version/,
          /missing column sync_seq/,
          /missing column sync_txid/,
          /missing column deleted_at/,
          /missing column created_by/,
          /missing column updated_by/,
          /missing trigger hum_record_audit/,
          /needs a NOT NULL site_id/,
        ],
      );
    });

    it("fails when it has the fields but no site or organisation", async () => {
      await fails(
        `CREATE TABLE contract_probe (
           id uuid PRIMARY KEY,
           version integer NOT NULL, field_versions jsonb NOT NULL,
           sync_seq bigint NOT NULL, deleted_at timestamptz,
           created_at timestamptz NOT NULL, created_by text NOT NULL,
           updated_at timestamptz NOT NULL, updated_by text NOT NULL);
         SELECT hum_attach_record_table('contract_probe');`,
        [/needs a NOT NULL site_id referencing site/],
      );
    });

    it("fails when it has the fields but skips the audit triggers", async () => {
      const message = await fails(
        `CREATE TABLE contract_probe (
           id uuid PRIMARY KEY, site_id uuid NOT NULL REFERENCES site (id),
           version integer NOT NULL, field_versions jsonb NOT NULL,
           sync_seq bigint NOT NULL, deleted_at timestamptz,
           created_at timestamptz NOT NULL, created_by text NOT NULL,
           updated_at timestamptz NOT NULL, updated_by text NOT NULL)`,
        [
          /missing trigger hum_record_stamp/,
          /missing trigger hum_record_audit/,
        ],
      );
      assert.ok(
        message.endsWith(
          "copy `site_member` in `0002_sync.sql` and end the migration with `SELECT hum_attach_record_table('<table>')`.",
        ),
        message,
      );
    });

    it("fails when it is add-only but takes created_by from the insert", async () => {
      const message = await fails(
        `CREATE TABLE contract_probe (
           id uuid PRIMARY KEY, site_id uuid NOT NULL REFERENCES site (id),
           sync_seq bigint NOT NULL, sync_txid xid8 NOT NULL,
           created_at timestamptz NOT NULL, created_by text NOT NULL);
         CREATE TRIGGER hum_add_only_no_change BEFORE UPDATE OR DELETE ON contract_probe
           FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change();
         CREATE TRIGGER hum_add_only_no_truncate BEFORE TRUNCATE ON contract_probe
           FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change();`,
        [/missing trigger hum_add_only_stamp/],
      );
      assert.ok(
        message.endsWith("copy `sync_change` in `0002_sync.sql`."),
        message,
      );
    });

    it("passes when it carries a site, the fields and the triggers", async () => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(
          `CREATE TABLE contract_probe (
             id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
             site_id uuid NOT NULL REFERENCES site (id),
             version integer NOT NULL DEFAULT 1, field_versions jsonb NOT NULL DEFAULT '{}',
             sync_seq bigint NOT NULL DEFAULT 0, sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
             deleted_at timestamptz,
             created_at timestamptz NOT NULL DEFAULT now(), created_by text NOT NULL DEFAULT '',
             updated_at timestamptz NOT NULL DEFAULT now(), updated_by text NOT NULL DEFAULT '');
           SELECT hum_attach_record_table('contract_probe');`,
        );
        assert.deepEqual(await checkSchemaContract(client), []);
      } finally {
        await client.query("ROLLBACK");
        client.release();
      }
    });
  });
});
