import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it, type TestContext } from "node:test";
import type pg from "pg";
import { migrate, migrationsDir } from "../src/migrate.ts";
import { freshDatabase } from "../src/testing.ts";

// Pull requests land in any order, so an install can have 0165 before 0163
// exists, or 0195 before 0191. The next start applies the late one by itself.
// A migration that builds on the late one waits with it.
// Main had every other file up to 0224 before it had these three (#1484).
const PM_IMPORTS = [
  "0191_imported_pm_procedures.sql",
  "0214_import_meters_and_pms.sql",
  "0225_imported_pm_replacements.sql",
] as const;
/** A rule calls a webhook (#1503): it needs the rules and the webhooks both. */
const RULE_CALLS = "0233_automation_rule_webhook.sql";
/** Automation rules (#1494), readings that start one (#1502), their reader (#1504) and decisions on drafted ones (#1505), which landed after 0224. */
const AUTOMATION = [
  "0189_automation_rules.sql",
  "0190_automation_rule_runs.sql",
  "0193_automation_rule_state_seq.sql",
  "0204_reading_confirmed.sql",
  "0205_automation_reader.sql",
  "0221_automation_rule_draft_decisions.sql",
  "0229_automation_rule_events.sql",
  RULE_CALLS,
];

/** A rule's planning actions (#1501), whose first file has a lower number than 0205. */
const PLANNING = ["0203_rule_readiness.sql", "0216_rule_planning.sql"];

// The webhooks landed after every file above them on main (#1490, #1499), and
// replace functions 0182 makes, so an install without that lacks these too.
const WEBHOOKS = "0183_webhooks.sql";
const WEBHOOK_DELIVERY = "0194_webhook_delivery.sql";
const WEBHOOK_ADMIN = "0196_webhook_admin.sql";
const WEBHOOK_RESTORE = "0206_webhook_restore.sql";
const WEBHOOK_DISPATCH = "0235_webhook_dispatch.sql";
const WEBHOOK_CLAIMS = "0237_webhook_claims.sql";
const LATE = [
  ["0163_full_export.sql"],
  [
    "0182_import_person.sql",
    WEBHOOKS,
    WEBHOOK_DELIVERY,
    WEBHOOK_ADMIN,
    WEBHOOK_RESTORE,
    RULE_CALLS,
    WEBHOOK_DISPATCH,
    WEBHOOK_CLAIMS,
  ],
  // Reached an automation install that already had 0229 and 0232 (#1505).
  ["0221_automation_rule_draft_decisions.sql"],
  PM_IMPORTS,
] as const;

/** Everything migrations make, by name and text, and who may use it. */
async function shape(pool: pg.Pool) {
  const { rows } = await pool.query<{ what: string }>(
    `WITH spaces AS (SELECT oid FROM pg_namespace WHERE nspname IN ('public', 'restore_staging')),
       relations AS (SELECT * FROM pg_class WHERE relnamespace IN (SELECT oid FROM spaces)),
       functions AS (SELECT * FROM pg_proc WHERE pronamespace IN (SELECT oid FROM spaces) AND prokind = 'f'),
       grants AS (
         SELECT 'relation ' || oid::regclass AS what, relacl AS acl FROM relations
         UNION ALL SELECT 'function ' || oid::regprocedure, proacl FROM functions
         UNION ALL SELECT 'column ' || attrelid::regclass || '.' || attname, attacl
           FROM pg_attribute WHERE attrelid IN (SELECT oid FROM relations)
         UNION ALL SELECT 'schema ' || nspname, nspacl FROM pg_namespace WHERE oid IN (SELECT oid FROM spaces))
     SELECT 'relation ' || oid::regclass || ' ' || relkind::text || ' ' || relrowsecurity || ' ' || relforcerowsecurity AS what
       FROM relations
     UNION ALL SELECT 'column ' || c.oid::regclass || '.' || a.attname || ' ' ||
         format_type(a.atttypid, a.atttypmod) || ' ' || a.attnotnull || ' ' ||
         coalesce(pg_get_expr(d.adbin, d.adrelid), '')
       FROM pg_attribute a JOIN relations c ON c.oid = a.attrelid
       LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
       WHERE a.attnum > 0 AND NOT a.attisdropped
     UNION ALL SELECT 'constraint ' || conrelid::regclass || ' ' || conname || ' ' || pg_get_constraintdef(oid)
       FROM pg_constraint WHERE connamespace IN (SELECT oid FROM spaces) AND conrelid <> 0
     UNION ALL SELECT 'index ' || pg_get_indexdef(indexrelid) || ' ' || indisvalid
       FROM pg_index WHERE indrelid IN (SELECT oid FROM relations)
     UNION ALL SELECT 'trigger ' || pg_get_triggerdef(t.oid) || ' ' || t.tgenabled::text
       FROM pg_trigger t JOIN relations c ON c.oid = t.tgrelid WHERE NOT t.tgisinternal
     UNION ALL SELECT 'function ' || pg_get_functiondef(oid) FROM functions
     UNION ALL SELECT 'policy ' || to_jsonb(p)::text FROM pg_policies p
       WHERE schemaname IN ('public', 'restore_staging')
     UNION ALL SELECT 'grant ' || what || ' ' || coalesce(
         -- Each test database has an app login of its own.
         regexp_replace(grantee::regrole::text, '^hum_app_.*', 'app'), '') || ' ' || privilege_type || ' ' || is_grantable
       FROM grants CROSS JOIN LATERAL aclexplode(acl)
     UNION ALL SELECT 'migration ' || name FROM schema_migration
     ORDER BY 1`,
  );
  return rows.map(({ what }) => what);
}

/** An install without `late` applies just those next, and ends as a new one. */
async function landsLate(t: TestContext, late: readonly string[]) {
  const before = fs.mkdtempSync(path.join(os.tmpdir(), "hum-migrations-"));
  t.after(() => fs.rmSync(before, { recursive: true, force: true }));
  for (const file of fs.readdirSync(migrationsDir))
    if (!late.includes(file))
      fs.copyFileSync(path.join(migrationsDir, file), path.join(before, file));
  const [older, fresh] = await Promise.all([
    freshDatabase(before),
    freshDatabase(),
  ]);
  t.after(() => Promise.all([older.close(), fresh.close()]));
  const applied = await older.pool.query<{ last: string }>(
    "SELECT max(name) AS last FROM schema_migration",
  );
  assert.ok((applied.rows[0]?.last ?? "") > (late[0] ?? ""));

  assert.deepEqual(await migrate(older.pool), late);
  assert.deepEqual(await shape(older.pool), await shape(fresh.pool));
  assert.deepEqual(await migrate(older.pool), []);
  return older.pool;
}

for (const files of LATE)
  it(`applies ${files[0]} when it lands after a higher number, and ends the same`, async (t) => {
    await landsLate(t, files);
  });

it("applies the automation migrations to an install that has 0224, and the engine's reader with them", async (t) => {
  const pool = await landsLate(t, AUTOMATION);
  const { rows } = await pool.query("SELECT name FROM hum_event_reader");
  assert.deepEqual(rows, [{ name: "automation_rules" }]);
});

// The restore's files were written on branches of their own, so an install can
// have any of these orders behind it (#1487). `missing` is what it still lacks.
const SOURCES = "0171_import_sources.sql";
const FROM_KEYS = [
  "0172_meter_readings_from_keys.sql",
  "0173_work_order_comments_from_keys.sql",
];
const COMPLETION = "0179_restore_completion.sql";
const UPLOAD = "0180_restore_upload.sql";
const JOBS = "0199_restore_jobs.sql";
const LIST = "0200_after_restore.sql";
const RUNNER = "0211_restore_job_runner.sql";
const STATUS = "0209_work_order_status_from_keys.sql";
const APPROVALS = "0177_work_order_approvals.sql";
const PEOPLE = "0182_import_person.sql";
const DECISIONS = "0186_work_order_approval_decisions.sql";
const ANSWERS = "0197_work_order_approval_answers.sql";
const REQUESTS = "0210_requests_from_keys.sql";
const COMMENT_WITHDRAWALS = "0274_review_outside_comment_withdrawals.sql";
const WITHDRAWAL_CLOCK = "0275_withdrawal_confirmation_clock.sql";
const PEOPLE_BATCH = "0213_import_people.sql";
// Replaces a function SOURCES makes, so an install without that lacks this too.
const REFRESH_UNDO = "0224_import_refresh_undo.sql";
// 0218 changes functions 0181 makes, so it never lands before it (#1493).
const FIRST_WEEK = "0181_first_week.sql";
const FIRST_WEEK_CHECKS = "0218_first_week_own_reports.sql";
// Guards every table that names a work order, the approval ones too.
const ORDERS_UNDO = "0227_work_order_import_undo.sql";
// A recheck of a finding's reading reads and extends the other two (#1703).
const RECHECKS = "0264_checklist_recheck.sql";
// Replaces functions of RECHECKS's, so it never lands before it.
const CHRONOLOGY = "0266_checklist_recheck_chronology.sql";
// Replaces functions of CHRONOLOGY's and RECHECKS's.
const LATER_REPAIR = "0276_checklist_recheck_later_repair.sql";
const REPEAT_REPAIR = "0280_checklist_repeat_repair.sql";
// Reads what ORDERS_UNDO adds to a work order (#1701).
const FINDINGS = [
  "0257_checklist_findings.sql",
  "0260_checklist_first_answer.sql",
  RECHECKS,
  CHRONOLOGY,
  LATER_REPAIR,
  REPEAT_REPAIR,
];
const MACHINE_FEEDS = "0259_machine_feeds.sql";
// Adds to the tables MACHINE_FEEDS makes, so an install without that lacks this too (#1737).
const FEED_GAPS = "0263_machine_feed_gaps.sql";
// Replaces a function of FEED_GAPS's (#1737).
const HEARTBEATS = "0270_machine_heartbeat_memory.sql";
// Uses 0169's link check (#1709).
const EXCEPTIONS = "0261_pm_coverage_exceptions.sql";
// Widens the kinds PEOPLE_BATCH sets.
const ORDERS_BATCH = "0228_import_work_orders.sql";
// Replaces a function of ORDERS_UNDO's.
const ORDERS_BACK = "0231_reimport_cancelled_work_orders.sql";
// Guards a link with a function 0169 makes, so an install without that lacks this too.
const FAILED_COMPONENT = "0245_failed_component.sql";
// Guards its links with functions 0169 and 0227 make, so an install without those lacks this too.
const STOPS = "0258_stop_without_work_order.sql";
// Uses functions 0227 makes (#1726).
const TEMPORARY_FIXES = "0265_temporary_fixes.sql";
// Calls only 0038's week key, and only as work is written (#1705). Main had it before 0265.
const WORK_TIME = "0267_work_under_way_lock.sql";
// In the order they run: 0258 comes between the other two.
const FINDINGS_AND_STOPS = [...FINDINGS, STOPS].sort();
const ORDERS = {
  // Not an order main had, but the files allow it: 0238 and 0239 widen what
  // 0236 sets, so they wait with it.
  "an install missing 0218 and everything from 0236 on": [
    FIRST_WEEK_CHECKS,
    "0236_import_part_refresh.sql",
    WEBHOOK_CLAIMS,
    "0238_import_equipment_refresh.sql",
    "0239_import_work_order_refresh.sql",
    "0240_report_overview_period.sql",
    "0256_part_shortage_fill.sql",
    ...FINDINGS_AND_STOPS,
    EXCEPTIONS,
    TEMPORARY_FIXES,
  ],
  // 0236 landed before every file of #1750's, so an install without it has none.
  "an install missing 0218, 0236 and 0237": [
    FIRST_WEEK_CHECKS,
    "0226_work_order_import.sql",
    ORDERS_UNDO,
    ORDERS_BATCH,
    ORDERS_BACK,
    "0236_import_part_refresh.sql",
    WEBHOOK_CLAIMS,
    "0238_import_equipment_refresh.sql",
    "0239_import_work_order_refresh.sql",
    "0256_part_shortage_fill.sql",
    ...FINDINGS_AND_STOPS,
    TEMPORARY_FIXES,
  ],
  "main before webhooks": [
    WEBHOOKS,
    WEBHOOK_DELIVERY,
    WEBHOOK_ADMIN,
    WEBHOOK_RESTORE,
    RULE_CALLS,
    WEBHOOK_DISPATCH,
    WEBHOOK_CLAIMS,
  ],
  "main before the first week list": [FIRST_WEEK, FIRST_WEEK_CHECKS],
  "a Hum with the first week list as first published": [FIRST_WEEK_CHECKS],
  "main before the restore": [COMPLETION, UPLOAD, JOBS, LIST, RUNNER],
  "the restore from before approvals and imported people": [
    APPROVALS,
    PEOPLE,
    WEBHOOKS,
    DECISIONS,
    WEBHOOK_DELIVERY,
    WEBHOOK_ADMIN,
    ANSWERS,
    WEBHOOK_RESTORE,
    REQUESTS,
    PEOPLE_BATCH,
    ORDERS_UNDO,
    ORDERS_BATCH,
    ORDERS_BACK,
    RULE_CALLS,
    WEBHOOK_DISPATCH,
    WEBHOOK_CLAIMS,
    "0239_import_work_order_refresh.sql",
    "0256_part_shortage_fill.sql",
    ...FINDINGS_AND_STOPS,
    TEMPORARY_FIXES,
  ],
  "a Hum with the first-run restore alone": [
    SOURCES,
    APPROVALS,
    PEOPLE,
    WEBHOOKS,
    DECISIONS,
    WEBHOOK_DELIVERY,
    WEBHOOK_ADMIN,
    ANSWERS,
    LIST,
    WEBHOOK_RESTORE,
    REQUESTS,
    "0212_import_parts.sql",
    PEOPLE_BATCH,
    "0217_import_refresh.sql",
    REFRESH_UNDO,
    ORDERS_UNDO,
    ORDERS_BATCH,
    ORDERS_BACK,
    RULE_CALLS,
    WEBHOOK_DISPATCH,
    "0236_import_part_refresh.sql",
    WEBHOOK_CLAIMS,
    "0238_import_equipment_refresh.sql",
    "0239_import_work_order_refresh.sql",
    "0256_part_shortage_fill.sql",
    ...FINDINGS_AND_STOPS,
    TEMPORARY_FIXES,
  ],
  "a Hum with the after-restore list alone": [
    SOURCES,
    ...FROM_KEYS,
    APPROVALS,
    PEOPLE,
    WEBHOOKS,
    DECISIONS,
    WEBHOOK_DELIVERY,
    WEBHOOK_ADMIN,
    ANSWERS,
    JOBS,
    WEBHOOK_RESTORE,
    STATUS,
    REQUESTS,
    RUNNER,
    "0212_import_parts.sql",
    PEOPLE_BATCH,
    "0217_import_refresh.sql",
    REFRESH_UNDO,
    ORDERS_UNDO,
    ORDERS_BATCH,
    ORDERS_BACK,
    RULE_CALLS,
    WEBHOOK_DISPATCH,
    "0236_import_part_refresh.sql",
    WEBHOOK_CLAIMS,
    "0238_import_equipment_refresh.sql",
    "0239_import_work_order_refresh.sql",
    "0256_part_shortage_fill.sql",
    ...FINDINGS_AND_STOPS,
    TEMPORARY_FIXES,
  ],
  "main from before 0185": [
    "0163_full_export.sql",
    "0169_import_undo.sql",
    SOURCES,
    ...FROM_KEYS,
    APPROVALS,
    COMPLETION,
    UPLOAD,
    PEOPLE,
    WEBHOOKS,
    "0185_sync_era.sql",
    DECISIONS,
    // 0185 makes a function that 0189 replaces, so these come after it.
    "0189_automation_rules.sql",
    "0190_automation_rule_runs.sql",
    "0193_automation_rule_state_seq.sql",
    WEBHOOK_DELIVERY,
    "0195_checks_survive_restore.sql",
    WEBHOOK_ADMIN,
    ANSWERS,
    JOBS,
    LIST,
    ...PLANNING.slice(0, 1),
    "0204_reading_confirmed.sql",
    "0205_automation_reader.sql",
    WEBHOOK_RESTORE,
    STATUS,
    REQUESTS,
    RUNNER,
    "0212_import_parts.sql",
    PEOPLE_BATCH,
    ...PLANNING.slice(1),
    "0217_import_refresh.sql",
    "0221_automation_rule_draft_decisions.sql",
    REFRESH_UNDO,
    ORDERS_UNDO,
    ORDERS_BATCH,
    "0229_automation_rule_events.sql",
    ORDERS_BACK,
    RULE_CALLS,
    WEBHOOK_DISPATCH,
    "0236_import_part_refresh.sql",
    WEBHOOK_CLAIMS,
    "0238_import_equipment_refresh.sql",
    "0239_import_work_order_refresh.sql",
    FAILED_COMPONENT,
    "0256_part_shortage_fill.sql",
    ...FINDINGS_AND_STOPS,
    TEMPORARY_FIXES,
    // Uses 0169's guard.
    MACHINE_FEEDS,
    EXCEPTIONS,
    FEED_GAPS,
    HEARTBEATS,
  ],
};

describe("every order the restore's files can land in ends the same", () => {
  let fresh: Awaited<ReturnType<typeof freshDatabase>>;
  before(async () => {
    fresh = await freshDatabase();
  });
  after(() => fresh?.close());

  const upgrades = [
    ...Object.entries(ORDERS).map(([name, files]) => ({
      name,
      missing: [
        ...files,
        ...PM_IMPORTS,
        ...(files.includes(REQUESTS)
          ? [COMMENT_WITHDRAWALS, WITHDRAWAL_CLOCK]
          : []),
      ].sort(),
    })),
    {
      name: "the inspection findings before the failed component",
      missing: [FAILED_COMPONENT],
    },
    {
      name: "the failed component before the inspection findings",
      missing: FINDINGS,
    },
    {
      name: "the inspection findings before the failed component and the shortage fills",
      missing: [FAILED_COMPONENT, "0256_part_shortage_fill.sql"],
    },
    {
      name: "the inspection findings before the failed component, the shortage fills, the stops, the machine feeds and the coverage exceptions",
      missing: [
        FAILED_COMPONENT,
        "0256_part_shortage_fill.sql",
        STOPS,
        MACHINE_FEEDS,
        EXCEPTIONS,
        FEED_GAPS,
        HEARTBEATS,
      ],
    },
    {
      // 0257 and 0260 ran on a findings install before main had 0240 (#1701), 0256, 0258 or 0261.
      name: "the inspection findings before the saved report dates",
      missing: [
        "0240_report_overview_period.sql",
        "0256_part_shortage_fill.sql",
        STOPS,
        EXCEPTIONS,
      ],
    },
    {
      // Main had 0257, 0260 and 0261 before 0256 (#1704).
      name: "main with the inspection findings, before the shortage fills",
      missing: ["0256_part_shortage_fill.sql"],
    },
    {
      name: "main with the inspection findings, before the shortage fills and the coverage exceptions",
      missing: ["0256_part_shortage_fill.sql", EXCEPTIONS],
    },
    {
      // Main had 0257, 0260 and 0261 before 0258 (#1734) as well.
      name: "main with the inspection findings and the coverage exceptions, before the shortage fills and the stops",
      missing: ["0256_part_shortage_fill.sql", STOPS],
    },
    {
      name: "main with the inspection findings, before the shortage fills, the stops and the coverage exceptions",
      missing: ["0256_part_shortage_fill.sql", STOPS, EXCEPTIONS],
    },
    {
      // Main from before 0259 (#1735) never had 0256 either.
      name: "main with everything but the shortage fills and the machine feeds",
      missing: [
        "0256_part_shortage_fill.sql",
        MACHINE_FEEDS,
        FEED_GAPS,
        HEARTBEATS,
      ],
    },
    {
      name: "main with the inspection findings and the coverage exceptions, before the shortage fills, the stops and the machine feeds",
      missing: [
        "0256_part_shortage_fill.sql",
        STOPS,
        MACHINE_FEEDS,
        FEED_GAPS,
        HEARTBEATS,
      ],
    },
    {
      name: "main with the inspection findings, before the shortage fills, the stops, the machine feeds and the coverage exceptions",
      missing: [
        "0256_part_shortage_fill.sql",
        STOPS,
        MACHINE_FEEDS,
        EXCEPTIONS,
        FEED_GAPS,
        HEARTBEATS,
      ],
    },
    {
      name: "the inspection findings before the machine feeds",
      missing: [MACHINE_FEEDS, EXCEPTIONS, FEED_GAPS, HEARTBEATS],
    },
    {
      name: "the machine feeds before the inspection findings",
      missing: [...FINDINGS],
    },
    {
      name: "neither the inspection findings nor the machine feeds",
      missing: [...FINDINGS, MACHINE_FEEDS, FEED_GAPS, HEARTBEATS].sort(),
    },
    {
      name: "main's findings, stops and coverage exceptions before the machine feeds",
      missing: [MACHINE_FEEDS, FEED_GAPS, HEARTBEATS],
    },
    {
      // Main had 0265 (#1726) and 0267 (#1705) before 0263 and 0270.
      name: "main before the feed gaps",
      missing: [FEED_GAPS, HEARTBEATS],
    },
    {
      name: "the feed gaps before what they remember of a heartbeat",
      missing: [HEARTBEATS],
    },
    {
      name: "main before the feed gaps and the lock of work under way",
      missing: [FEED_GAPS, WORK_TIME, HEARTBEATS],
    },
    {
      name: "the feed gaps before the lock of work under way and what they remember of a heartbeat",
      missing: [WORK_TIME, HEARTBEATS],
    },
    {
      name: "the feed gaps and what they remember of a heartbeat before the lock of work under way",
      missing: [WORK_TIME],
    },
    {
      name: "the machine feeds before main's findings, stops and coverage exceptions",
      missing: [...FINDINGS_AND_STOPS, EXCEPTIONS],
    },
    {
      name: "a Hum from before the findings, the stops, the machine feeds and the coverage exceptions",
      missing: [
        ...FINDINGS_AND_STOPS,
        MACHINE_FEEDS,
        EXCEPTIONS,
        FEED_GAPS,
        HEARTBEATS,
      ].sort(),
    },
    {
      // Main had 0265 and 0267 before any of these (#1703).
      name: "main with everything but the rechecks",
      missing: [RECHECKS, CHRONOLOGY, LATER_REPAIR, REPEAT_REPAIR],
    },
    {
      name: "a Hum with the rechecks as first made",
      missing: [CHRONOLOGY, LATER_REPAIR, REPEAT_REPAIR],
    },
    {
      name: "a Hum where a later repair left a finding verified",
      missing: [LATER_REPAIR, REPEAT_REPAIR],
    },
    {
      name: "the rechecks before the shortage fills and the coverage exceptions",
      missing: ["0256_part_shortage_fill.sql", EXCEPTIONS],
    },
    {
      name: "the coverage exceptions before the inspection findings",
      missing: FINDINGS,
    },
    {
      name: "the inspection findings before the coverage exceptions",
      missing: [EXCEPTIONS],
    },
    {
      name: "first week, proposals and part refresh before equipment and work orders",
      missing: [
        ...PM_IMPORTS,
        "0226_work_order_import.sql",
        ORDERS_UNDO,
        ORDERS_BATCH,
        ORDERS_BACK,
        "0238_import_equipment_refresh.sql",
        "0239_import_work_order_refresh.sql",
        "0256_part_shortage_fill.sql",
        ...FINDINGS_AND_STOPS,
        TEMPORARY_FIXES,
      ],
    },
    {
      name: "the inspection findings before the stops with no work order",
      missing: [STOPS],
    },
    {
      name: "the stops with no work order before the inspection findings",
      missing: [...FINDINGS],
    },
    {
      name: "the coverage exceptions before the stops without a work order",
      missing: [STOPS],
    },
    {
      name: "the stops without a work order before the coverage exceptions",
      missing: [EXCEPTIONS],
    },
    {
      name: "main with the work time lock, before the temporary fixes",
      missing: [TEMPORARY_FIXES],
    },
    {
      name: "the temporary fixes before the work time lock",
      missing: [WORK_TIME],
    },
    {
      name: "neither the temporary fixes nor the work time lock",
      missing: [TEMPORARY_FIXES, WORK_TIME],
    },
    {
      name: "main from before the rechecks and the temporary fixes",
      missing: [
        RECHECKS,
        CHRONOLOGY,
        LATER_REPAIR,
        REPEAT_REPAIR,
        TEMPORARY_FIXES,
      ],
    },
    {
      // Main had 0267 alone of these before 0265 and 0263 (#1737).
      name: "main with the work time lock, before the feed gaps and the temporary fixes",
      missing: [FEED_GAPS, TEMPORARY_FIXES, HEARTBEATS],
    },
    {
      name: "main before the feed gaps, the temporary fixes and the work time lock",
      missing: [FEED_GAPS, TEMPORARY_FIXES, WORK_TIME, HEARTBEATS],
    },
    {
      name: "the feed gaps and the work time lock before the temporary fixes and what the gaps remember of a heartbeat",
      missing: [TEMPORARY_FIXES, HEARTBEATS],
    },
    {
      name: "the feed gaps before the temporary fixes, the work time lock and what the gaps remember of a heartbeat",
      missing: [TEMPORARY_FIXES, WORK_TIME, HEARTBEATS],
    },
    {
      name: "equipment and work order refresh before first week and proposals",
      missing: [
        FIRST_WEEK,
        FIRST_WEEK_CHECKS,
        "0230_import_proposals.sql",
        "0234_import_ai_values_types_parents.sql",
      ],
    },
    {
      name: "six-kind refresh before value and equipment proposals",
      missing: ["0234_import_ai_values_types_parents.sql"],
    },
    {
      name: "value and equipment proposals before first week and six-kind refresh",
      missing: [
        FIRST_WEEK,
        FIRST_WEEK_CHECKS,
        "0226_work_order_import.sql",
        ORDERS_UNDO,
        ORDERS_BATCH,
        ORDERS_BACK,
        "0236_import_part_refresh.sql",
        "0238_import_equipment_refresh.sql",
        "0239_import_work_order_refresh.sql",
        "0256_part_shortage_fill.sql",
        ...FINDINGS_AND_STOPS,
        TEMPORARY_FIXES,
      ],
    },
    {
      name: "main with every import, before the automation rules",
      missing: [
        ...AUTOMATION,
        ...PLANNING,
        "0232_meter_reading_recorded_owed.sql",
        WEBHOOK_DISPATCH,
        WEBHOOK_CLAIMS,
      ].sort(),
    },
  ];
  for (const { name, missing } of upgrades) {
    it(name, async (t) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-orders-"));
      t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
      for (const file of fs.readdirSync(migrationsDir))
        if (!missing.includes(file))
          fs.copyFileSync(path.join(migrationsDir, file), path.join(dir, file));
      const older = await freshDatabase(dir);
      t.after(older.close);
      assert.deepEqual(await migrate(older.pool), [...missing].sort());
      assert.deepEqual(await shape(older.pool), await shape(fresh.pool));
      assert.deepEqual(await migrate(older.pool), []);
    });
  }
});

it("applies the planning migrations to an install that has 0205 already", async (t) => {
  await landsLate(t, PLANNING);
});

it("applies 0204 to an install that already has 0229, whose facts it adds to", async (t) => {
  await landsLate(t, ["0204_reading_confirmed.sql"]);
});

it("applies 0203, 0204 and 0205 to an install that already has 0216", async (t) => {
  await landsLate(t, [
    "0203_rule_readiness.sql",
    "0204_reading_confirmed.sql",
    "0205_automation_reader.sql",
  ]);
});

it("applies every automation, planning and held reading file to an install that has main's", async (t) => {
  await landsLate(
    t,
    [
      ...AUTOMATION,
      ...PLANNING,
      "0232_meter_reading_recorded_owed.sql",
      WEBHOOK_DISPATCH,
      WEBHOOK_CLAIMS,
    ].sort(),
  );
});
