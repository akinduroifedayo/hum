import type { FullExportGroup } from "@hum/session";

/**
 * Every kind of record Hum stores, and whether a full export holds it (#1466,
 * Import, export and restore rule 29). The package holds everything except
 * what is written down here. A new table fails `test/full-export-records.test.ts`
 * until it is in `EXPORT_RECORDS` or `LEFT_OUT`, and so does a column that
 * looks like a credential until it is withheld or in `NOT_CREDENTIALS`.
 * What is withheld from a live row is hidden in every copy of it too: the
 * audit trail, sync, events and any other JSON, at any depth.
 * `docs/full-export.md` describes the package for someone outside the project.
 */
export interface ExportRecord {
  /** The part of the package it counts toward on screen; null for settings and the like. */
  group: FullExportGroup | null;
  /** For queue history, only these fields are records. Leases and scheduling stay local. */
  history?: readonly string[];
  /** Columns the package never holds, each with why. */
  withheld?: Readonly<Record<string, string>>;
  /** Columns whose bytes are files in the package, each with where. */
  inFiles?: Readonly<Record<string, string>>;
}

const record = (
  group: ExportRecord["group"],
  ...tables: string[]
): Record<string, ExportRecord> =>
  Object.fromEntries(tables.map((table) => [table, { group }]));

// i18n-ignore: written into about.json, which is in one language like its field names
const INSTALL_HASH =
  "a hash made with this install's own key, which is never exported";
// i18n-ignore: written into about.json, which is in one language like its field names
const SECRET = "a secret";

// i18n-ignore: written into about.json, which is in one language like its field names
export const EXPORT_RECORDS: Readonly<Record<string, ExportRecord>> = {
  ...record(
    null,
    "agent",
    "agent_grant",
    "approval_rule",
    "automation_rule",
    "automation_rule_draft_decision",
    "automation_rule_run",
    "backlog_insight_dismissal",
    "backlog_view",
    "chart_insight_dismissal",
    "fixed_reading_approval",
    "fixed_reading_event",
    "first_week_list",
    "home_default",
    "home_filter",
    "home_layout",
    "home_layout_name",
    "home_pin",
    "home_start_choice",
    "home_starting_layout",
    "hum_event",
    "import_batch",
    "import_batch_kept",
    "import_batch_missing",
    "import_batch_refresh",
    "import_batch_row",
    "import_matches",
    "import_proposal_decision",
    "import_proposal_set",
    "label_print",
    "labour_rate",
    "machine_event",
    "machine_event_repeat",
    "machine_feed",
    "machine_heartbeat",
    "machine_heartbeat_sent",
    "machine_mapping",
    "machine_period",
    "machine_signal",
    "mail_delivery",
    "notification",
    "notification_item",
    "organisation",
    "person_insight_setting",
    "person_notification_setting",
    "pm_compliance_view",
    "pm_coverage_exception",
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
    "restore_off",
    "site",
    "site_closeout_setting",
    "site_hold_reasons",
    "site_labour_setting",
    "site_notification_setting",
    "site_other_cost_setting",
    "site_priority_setting",
    "site_stop_reasons",
    "sync_change",
    "sync_conflict",
    "sync_era",
    "time_category_multiplier",
    "time_sheet_export",
    "work_sub_type",
  ),
  webhook_delivery: {
    group: null,
    history: [
      "id",
      "webhook_id",
      "event_id",
      "created_at",
      "attempts",
      "state",
      "skipped",
      "stopped_by",
    ],
  },
  webhook_try: {
    group: null,
    history: [
      "delivery_id",
      "attempt",
      "tried_at",
      "manual",
      "outcome",
      "status",
      "person_id",
      "refusal",
    ],
  },
  agent_key: { group: null, withheld: { key_hash: SECRET } },
  site_ai_setting: {
    group: null,
    withheld: { secret: SECRET, secret_last4: SECRET },
  },
  site_webhook_setting: { group: null },
  // Either can hold a token: the host in one of its labels.
  webhook: { group: null, withheld: { address: SECRET, address_host: SECRET } },
  site_mail_setting: { group: null, withheld: { password_ciphertext: SECRET } },
  ...record(
    "people",
    "import_person",
    "person",
    "site_crew",
    "site_guest",
    "site_member",
    "site_shift",
    "sign_in_failure",
  ),
  login: {
    group: "people",
    withheld: {
      password_hash: "a password",
      link_hash: "an invite or reset link",
    },
  },
  ...record(
    "assets",
    "asset",
    "asset_downtime",
    "asset_event",
    "asset_part",
    "asset_type",
    "asset_type_part",
    "equipment_flag",
    "location",
    "meter",
    "meter_decision",
    "meter_reading",
    "stop_answer",
    "stop_observation",
  ),
  ...record(
    "work",
    "agent_proposal",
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
    "planner_week",
    "planner_week_baseline",
    "planner_week_change",
    "planner_week_event",
    "request_email",
    "request_suggestion",
    "temporary_fix_record",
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
  ),
  request: {
    group: "work",
    withheld: {
      token_hash: "the requester's own link",
      device_hash: INSTALL_HASH,
      ip_hash: INSTALL_HASH,
    },
  },
  ...record(
    "pms",
    "pm",
    "pm_ai_draft",
    "pm_ai_field",
    "pm_cycle_outcome",
    "pm_interval_look",
    "pm_interval_proposal",
    "pm_procedure",
    "pm_version",
  ),
  ...record(
    "parts",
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
    "part_stock_target",
    "part_transfer",
    "part_transfer_site",
    "part_vendor",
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
    "serial_spare_action",
    "serial_spare_repair_cycle",
    "storeroom",
    "storeroom_bin",
    "vendor",
  ),
  ...record("files", "document", "document_note", "document_version", "media"),
  document_part: {
    group: "files",
    inFiles: { data: "files/documents" },
  },
  media_part: {
    group: "files",
    inFiles: { data: "files/photos and files/recordings" },
  },
  equipment_flag_photo: {
    group: "files",
    inFiles: { data: "files/flag-photos" },
  },
  ...record("audit", "audit_entry"),
  audit_export: {
    group: "audit",
    withheld: {
      content:
        "the audit trail again as a file, kept 7 days; it can hold what someone typed as an email when a sign-in failed",
    },
  },
};

export interface LeftOut {
  why: string;
  /** Its columns that are credentials, hidden wherever a copy of one turns up. */
  secrets?: readonly string[];
  /**
   * Its audit entries always stay, so the trail has no gaps. Their before and
   * after values go, unless this says the values are safe.
   */
  snapshots?: "kept";
}

/** What a package never holds, by table. */
// i18n-ignore: written into about.json, which is in one language like its field names
export const LEFT_OUT: Readonly<Record<string, LeftOut>> = {
  webhook_secret: {
    why: "a restored webhook needs a new signing secret",
    secrets: ["secret_ciphertext"],
  },
  machine_test: {
    why: "machine events sent as tests, which never reach a machine's records and are deleted after 7 days",
  },
  auth_session: {
    why: "sign-in sessions; the audit trail keeps when each began and ended, and whose it was",
    secrets: ["token_hash"],
  },
  sync_epoch: {
    why: "this install's identity, which also signs its requesters' links, and base_seq, the last change a phone downloads only once; a restored install makes its own, and sync_era has where each earlier restore happened",
  },
  push_device: {
    why: "the keys that reach people's phones",
    secrets: ["token", "sealed_key"],
  },
  push_wake: { why: "pushes sent with those keys, deleted after 90 days" },
  hum_event_reader: {
    why: "which parts of this install read events; Hum adds its own",
  },
  hum_event_read: {
    why: "how far each part has read; hum_event has every event, and a restore sends none again",
  },
  webhook_command: {
    why: "local reservations and replies to webhook commands",
  },
  webhook_event: {
    why: "local subscriber snapshots and install identity for the webhook queue",
  },
  mail_queue: {
    why: "emails waiting to go, sealed with a key; mail_delivery has what became of each",
    secrets: ["payload_ciphertext", "link_hash"],
  },
  api_request: {
    why: "receipts for calls made with a key, so the same request sent again changes nothing; they hold saved answers, belong to this install's keys and are deleted after 24 hours; the changes themselves are in the records and the audit trail",
  },
  api_page: {
    why: "the order of a list a key is paging through, a passing snapshot deleted after an hour",
  },
  import_proposal_claim: {
    why: "a request for import proposals while it is being asked, deleted with its answer; import_proposal_set has the answer",
  },
  full_export: { why: "full exports themselves", snapshots: "kept" },
  full_export_part: { why: "full exports themselves" },
  restore_completion: {
    why: "the receipt and import Undo cutoff belong to the receiving install",
    snapshots: "kept",
  },
  schema_migration: {
    why: "when this install applied each migration; about.json names them all as hum.migrations",
  },
};

/** Columns a name makes look like a credential that hold none, each with what they hold. */
// i18n-ignore: written into about.json, which is in one language like its field names
export const NOT_CREDENTIALS: Readonly<Record<string, string>> = {
  "agent_key.fixed_reading_only":
    "whether the key is scoped to a fixed reading",
  "agent_key.last_four": "the four characters the audit trail shows",
  "agent_proposal.agent_key_id": "an id",
  "fixed_reading_approval.key_id": "the id of the dedicated credential",
  "fixed_reading_approval.public_key": "the device public verification key",
  "fixed_reading_event.signature": "the public proof over a recorded reading",
  "push_device.auth_session_id": "an id",
  "push_wake.sealed": "whether the push was sealed",
  "push_wake.sealed_key_missing": "whether the phone had no key",
  "api_page.list_hash":
    "a checksum of the list asked for, in a table that is left out",
  "api_request.body": "the saved answer, in a table that is left out",
  "api_request.content_hash":
    "a checksum of the request, in a table that is left out",
  "asset_type.starter_key": "the name of a starter type",
  "chart_insight_dismissal.observation": "what a dismissed insight said",
  "closeout_draft.source_digest": "a checksum of the recording",
  "document.title_message_key": "the name of Hum's own words",
  "document_part.sha256": "a checksum",
  "document_version.digest": "a checksum",
  "import_batch.digest":
    "a checksum of the preview the person confirmed; it opens nothing",
  "import_person.email":
    "the email an import gave someone not invited yet, as login has it",
  "import_person.rate":
    "an hourly rate waiting for the invite, as labour_rate has it",
  "import_proposal_claim.request_digest":
    "a checksum of the files asked about, in a table that is left out",
  "import_proposal_set.request_digest": "a checksum of the files asked about",
  "import_proposal_set.sent_digest": "a checksum of what the AI was sent",
  "location.name_message_key": "the name of Hum's own words",
  "media.digest": "a checksum",
  "media.peaks": "a recording's loudness",
  "media_part.sha256": "a checksum",
  "part_transfer.dispatch_key": "the id of the change that sent it",
  "part_transfer.receipt_key": "the id of the change that received it",
  "purchase_allocated_order.batch_fingerprint": "a checksum of the batch",
  "report_draft.definition": "a report someone is writing",
  "report_draft.name": "a report someone is writing",
  "report_export.content": "a file made from a report",
  "report_export.handover_digest": "a checksum of the handover",
  "report_handover.commentary": "a handover's words",
  "report_handover_line.figure": "a handover's figure",
  "report_handover_line.note": "a handover's words",
  "report_run.content": "a report's results",
  "request_email.address": "a requester's address",
  "request_suggestion.duplicate_reason_key": "the name of Hum's own words",
  "site_ai_setting.secret_replaced_at": "a date",
  "site_closeout_setting.name_keys": "the names of Hum's own words",
  "site_hold_reasons.name_keys": "the names of Hum's own words",
  "site_labour_setting.name_keys": "the names of Hum's own words",
  "site_webhook_setting.private_addresses":
    "which private destinations the site permits",
  "site_mail_setting.password_generation": "a count",
  "site_other_cost_setting.name_keys": "the names of Hum's own words",
  "time_category_multiplier.category_key": "the name of a category",
  "time_sheet_export.content": "a file made from the time records",
  "work_order_closeout.pick_message_keys": "the names of Hum's own words",
  "work_order_event.reason_message_key": "the name of Hum's own words",
  "work_order_hold.reason_key": "the name of a reason",
  "work_order_hold.reason_message_key": "the name of Hum's own words",
  "work_order_other_cost.category_key": "the name of a category",
  "work_order_other_cost.category_message_key": "the name of Hum's own words",
  "work_order_time_cost.category_key": "the name of a category",
};

const ident = (name: string) => `"${name.replace(/"/g, '""')}"`;
const literal = (text: string) => `'${text.replace(/'/g, "''")}'`;
const literals = (texts: readonly string[]) =>
  `ARRAY[${texts.map(literal).join(", ")}]::text[]`;

/** These names are sensitive only on their own tables; every other withheld name is one anywhere. */
const ONLY_THERE: ReadonlySet<string> = new Set(["content", "address"]);

const withheld = Object.entries(EXPORT_RECORDS).flatMap(([table, rule]) =>
  Object.keys(rule.withheld ?? {}).map((column) => ({ table, column })),
);

/** Names hidden in any JSON, at any depth. */
export const SECRET_KEYS: readonly string[] = [
  ...new Set([
    ...withheld
      .map(({ column }) => column)
      .filter((column) => !ONLY_THERE.has(column)),
    ...Object.values(LEFT_OUT).flatMap(({ secrets }) => secrets ?? []),
  ]),
].sort();

const tablesWhere = (match: (rule: LeftOut) => boolean) =>
  Object.entries(LEFT_OUT).flatMap(([table, rule]) =>
    match(rule) ? [table] : [],
  );

/**
 * A jsonb value with every credential in it replaced by `[redacted]`, as the
 * audit trail writes it. `hum_hide_keys` (0163) looks at any depth; most
 * values name no such key and pass untouched. It stays in SQL so no number
 * passes through JavaScript.
 */
function hidden(value: string): string {
  // i18n-ignore: SQL syntax
  return `CASE WHEN ${value}::text ~ ${literal(`"(${SECRET_KEYS.join("|")})": `)}
    THEN hum_hide_keys(${value}, ${literals(SECRET_KEYS)}) ELSE ${value} END`;
}

/**
 * `value`, a copy of a row of table `table`, by the same rules as the live
 * row: a left-out table's copy is emptied and a withheld column is hidden.
 */
function hiddenCopy(value: string, table: string): string {
  const own = withheld.filter(({ column }) => ONLY_THERE.has(column));
  // i18n-ignore: SQL syntax
  return `CASE WHEN ${value} IS NULL THEN NULL
    WHEN ${table} = ANY(${literals(tablesWhere((rule) => rule.snapshots !== "kept"))}) THEN '{}'::jsonb
    ${own
      .map(
        ({ table: t, column }) =>
          `WHEN ${table} = ${literal(t)} THEN hum_hide_keys(${value}, ${literals([...SECRET_KEYS, column])})`,
      )
      .join("\n    ")}
    WHEN ${table} = 'sign_in_failure' AND ${value} ->> 'person_id' IS NULL
      THEN hum_hide_keys(${value}, ${literals([...SECRET_KEYS, "email"])})
    ELSE ${hidden(value)} END`;
}

/** One field's value in a conflict, whose name is in `r.field`. */
const hiddenField = (value: string) =>
  // i18n-ignore: SQL syntax
  `CASE WHEN r.field = ANY(${literals(SECRET_KEYS)}) AND jsonb_typeof(${value}) NOT IN ('null', 'number')
    THEN '"[redacted]"'::jsonb ELSE ${hidden(value)} END`;

/**
 * Columns written another way than their own value. An email nobody has may be
 * a password typed in the wrong box, so a failed sign-in keeps one only when
 * it is a person's.
 */
const WRITTEN: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  audit_entry: {
    before_value: hiddenCopy("r.before_value", "r.table_name"),
    after_value: hiddenCopy("r.after_value", "r.table_name"),
  },
  sync_change: {
    // The enqueue origin is the raw sync_epoch id. A stored command already
    // has its receipt, and an explicit late decision uses its reviewer's base.
    payload: hiddenCopy(
      // i18n-ignore: SQL for the exported receipt
      "(CASE WHEN jsonb_typeof(r.payload) = 'object' THEN r.payload - 'move_origin' ELSE r.payload END)",
      "r.table_name",
    ),
    response: hiddenCopy("r.response", "r.table_name"),
  },
  sync_conflict: {
    base_value: hiddenField("r.base_value"),
    server_value: hiddenField("r.server_value"),
    client_value: hiddenField("r.client_value"),
    resolved_value: hiddenField("r.resolved_value"),
  },
  sign_in_failure: {
    email: "CASE WHEN r.person_id IS NULL THEN '[redacted]' ELSE r.email END",
  },
};

/** Types JSON readers round or don't know, written as text. */
const AS_TEXT: ReadonlySet<string> = new Set(["numeric", "bigint", "xid8"]);

export interface ExportColumn {
  name: string;
  /** As `information_schema.columns.data_type` names it. */
  type: string;
}

/** Counts and files share the same snapshot cutoff, even if pruning is overdue. */
export function exportFrom(table: string, snapshotAt: Date): string {
  const source = `FROM ${ident(table)} r`;
  const cutoff = `${literal(snapshotAt.toISOString())}::timestamptz - interval '720 hours'`;
  if (table === "webhook_delivery")
    return `${source} WHERE r.created_at > ${cutoff}`;
  if (table === "webhook_try")
    return `${source} JOIN webhook_delivery d ON d.id = r.delivery_id WHERE d.created_at > ${cutoff}`;
  return source;
}

/**
 * One JSON object per row, every column exact, in primary key order. `worked`
 * has SQL for the columns this package works out for itself.
 */
export function exportQuery(
  table: string,
  columns: readonly ExportColumn[],
  key: readonly string[],
  snapshotAt: Date,
  worked: Readonly<Record<string, string>> = {},
): string {
  const rule: ExportRecord = EXPORT_RECORDS[table] ?? { group: null };
  const shown = columns.filter(
    ({ name }) =>
      (!rule.history || rule.history.includes(name)) &&
      !(name in (rule.withheld ?? {})) &&
      !(name in (rule.inFiles ?? {})),
  );
  const values = shown.map(({ name, type }) => {
    const column = `r.${ident(name)}`;
    // i18n-ignore: SQL
    const value =
      worked[name] ??
      WRITTEN[table]?.[name] ??
      (type === "bytea"
        ? `translate(encode(${column}, 'base64'), E'\\n', '')`
        : AS_TEXT.has(type)
          ? `${column}::text`
          : type === "jsonb"
            ? hidden(column)
            : column);
    // i18n-ignore: SQL
    return `${value} AS ${ident(name)}`;
  });
  // i18n-ignore: SQL syntax
  return `SELECT row_to_json(j)::text AS line
    FROM (SELECT ${values.join(", ")} ${exportFrom(table, snapshotAt)}
          ORDER BY ${key.map((k) => `r.${ident(k)}`).join(", ")}) j`;
}

/**
 * The CSV copies: one for each record type the importer accepts, for a person
 * to open in a spreadsheet. The exact values are in the records.
 */
export interface CsvCopy {
  /** `csv/<name>.csv`. */
  name: string;
  table: string;
  /** Column heading to SQL text; `r` is the record. */
  columns: Readonly<Record<string, string>>;
  joins?: string;
}

const SITE = "JOIN site s ON s.id = r.site_id";
const people = (ids: string) =>
  `(SELECT string_agg(p.name, '; ' ORDER BY p.name) FROM person p WHERE ${ids})`;

export const CSV_COPIES: readonly CsvCopy[] = [
  {
    name: "people",
    table: "person",
    columns: {
      id: "r.id",
      name: "r.name",
      email:
        "(SELECT l.email FROM login l WHERE l.person_id = r.id AND l.deleted_at IS NULL ORDER BY l.created_at DESC LIMIT 1)",
      company_role: "r.company_role",
      site_roles: `(SELECT string_agg(s.code || ': ' || array_to_string(m.roles, ', '), '; ' ORDER BY s.code)
        FROM site_member m JOIN site s ON s.id = m.site_id
        WHERE m.person_id = r.id::text AND m.deleted_at IS NULL)`,
      access_ended_at: "r.access_ended_at",
      removed_at: "r.deleted_at",
    },
  },
  {
    name: "locations",
    table: "location",
    joins: `${SITE} LEFT JOIN location up ON up.id = r.parent_id`,
    columns: {
      id: "r.id",
      site: "s.code",
      code: "r.code",
      name: "r.name",
      parent_id: "r.parent_id",
      parent_name: "up.name",
      removed_at: "r.deleted_at",
      undone_at: "r.undone_at",
    },
  },
  {
    name: "assets",
    table: "asset",
    joins: `${SITE} LEFT JOIN asset_type t ON t.id = r.asset_type_id
      LEFT JOIN location l ON l.id = r.location_id
      LEFT JOIN asset up ON up.id = r.parent_id`,
    columns: {
      id: "r.id",
      site: "s.code",
      code: "r.code",
      name: "r.name",
      asset_type: "t.name",
      state: "r.state",
      location_id: "r.location_id",
      location_name: "l.name",
      parent_id: "r.parent_id",
      parent_code: "up.code",
      make: "r.make",
      model: "r.model",
      serial_number: "r.serial_number",
      installed_on: "r.installed_on",
      details: hidden("r.field_values"),
      removed_at: "r.deleted_at",
      undone_at: "r.undone_at",
    },
  },
  {
    name: "meters",
    table: "meter",
    joins: `${SITE} JOIN asset a ON a.id = r.asset_id
      LEFT JOIN LATERAL (SELECT value, recorded_at FROM meter_reading m
        WHERE m.meter_id = r.id AND NOT m.held
        ORDER BY recorded_at DESC, id DESC LIMIT 1) last ON true`,
    columns: {
      id: "r.id",
      site: "s.code",
      asset_id: "r.asset_id",
      asset_code: "a.code",
      name: "r.name",
      kind: "r.kind",
      unit: "r.unit",
      last_reading: "last.value",
      last_read_at: "last.recorded_at",
      removed_at: "r.deleted_at",
    },
  },
  {
    name: "pms",
    table: "pm",
    joins: `${SITE} LEFT JOIN asset a ON a.id = r.asset_id
      LEFT JOIN location l ON l.id = r.location_id
      LEFT JOIN site_crew c ON c.id = r.default_crew_id
      LEFT JOIN meter m ON m.id = r.meter_id`,
    columns: {
      id: "r.id",
      site: "s.code",
      code: "r.code",
      title: "r.title",
      kind: "r.kind",
      asset_id: "r.asset_id",
      asset_code: "a.code",
      location_id: "r.location_id",
      location_name: "l.name",
      work_type: "r.work_type",
      mode: "r.mode",
      interval_days: "r.interval_days",
      meter_name: "m.name",
      meter_interval: "r.meter_interval",
      start_on: "r.start_on",
      next_due_on: "r.next_due_on",
      next_due_reading: "r.next_due_reading",
      estimated_hours: "r.estimated_hours",
      crew: "c.name",
      switched_off: "r.switched_off",
      checklist: hidden("r.checklist"),
      removed_at: "r.deleted_at",
    },
  },
  {
    name: "parts",
    table: "part",
    joins: `LEFT JOIN site s ON s.id = r.site_id
      LEFT JOIN LATERAL (SELECT sum(on_hand) AS on_hand, sum(stock_value) AS stock_value,
          string_agg(DISTINCT currency::text, '; ') AS currency, count(DISTINCT currency) AS currencies
        FROM part_site_cost c WHERE c.part_id = r.id AND c.deleted_at IS NULL) stock ON true`,
    columns: {
      id: "r.id",
      site: "s.code",
      code: "r.code",
      name: "r.name",
      description: "r.description",
      manufacturer: "r.manufacturer",
      manufacturer_part_number: "r.manufacturer_part_number",
      stock_unit: "r.stock_unit",
      on_hand: "stock.on_hand",
      stock_value: "CASE WHEN stock.currencies = 1 THEN stock.stock_value END",
      currency: "stock.currency",
      removed_at: "r.deleted_at",
    },
  },
  {
    name: "work-orders",
    table: "work_order",
    joins: `${SITE} LEFT JOIN asset a ON a.id = r.asset_id
      LEFT JOIN location l ON l.id = r.location_id
      LEFT JOIN work_sub_type st ON st.id = r.sub_type_id
      LEFT JOIN person lead ON lead.id = r.lead_id
      LEFT JOIN site_crew c ON c.id = r.crew_id
      LEFT JOIN pm ON pm.id = r.pm_id
      LEFT JOIN work_order_import old ON old.work_order_id = r.id
      LEFT JOIN work_order_closeout done ON done.id = r.id AND done.deleted_at IS NULL`,
    columns: {
      id: "r.id",
      site: "s.code",
      code: "r.code",
      title: "r.title",
      description: "r.description",
      work_type: "r.work_type",
      sub_type: "st.name",
      status: "r.status",
      status_since: "r.status_since",
      priority: "r.priority",
      urgency: "r.urgency",
      asset_id: "r.asset_id",
      asset_code: "a.code",
      location_id: "r.location_id",
      location_name: "l.name",
      pm_code: "pm.code",
      lead: "lead.name",
      assigned_to: people("r.assignee_ids ? p.id::text"),
      crew: "c.name",
      estimated_hours: "r.estimated_hours",
      estimated_cost: "r.estimated_cost",
      scheduled_day: "r.scheduled_day",
      finish_by: "r.finish_by",
      created_at: "r.created_at",
      completed_at: "done.confirmed_at",
      completed_by: "done.confirmed_by_name",
      problem: hidden("done.problem"),
      cause: hidden("done.cause"),
      remedy: hidden("done.remedy"),
      note: "done.note",
      imported_number: "old.source_id",
      imported_created_on: "old.created_on",
      imported_due: "old.due",
      imported_started_on: "old.started_on",
      imported_completed_on: "old.completed_on",
      imported_closed_on: "old.closed_on",
      imported_people: hidden("old.people"),
      imported_history: hidden("old.history"),
      removed_at: "r.deleted_at",
      undone_at: "r.undone_at",
    },
  },
];

export function csvQuery({ table, columns, joins = "" }: CsvCopy): string {
  const cells = Object.values(columns).map((sql) => `(${sql})::text`);
  // i18n-ignore: SQL syntax
  return `SELECT ARRAY[${cells.join(", ")}]::text[] AS cells
    FROM ${ident(table)} r ${joins} ORDER BY r.id`;
}
