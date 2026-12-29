import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import pg from "pg";
import { EXPORT_RECORDS } from "../../src/full-export-records.ts";

/**
 * Compares a restored install with the one its package came from, record by
 * record, straight from both databases (#1507, Import, export and restore
 * rule 32). Every column of every row must match by primary key, except the
 * changes a restore must make, which are all written down here. Nothing but
 * the list of tables comes from the export or restore code, so a mistake in
 * their rules shows as a difference.
 *
 * Run it on the source as it was at the package's moment, and on the restored
 * install before Hum starts there: a running Hum adds sessions.
 */

export type Row = Record<string, string | null>;
type MemoryFault = (table: string, rows: Map<string, Row>) => void;
interface Column {
  name: string;
  type: string;
}
interface Table {
  columns: Column[];
  key: string[];
}

/** Not in a package, and empty until Hum runs on the restored install. */
const EMPTY = [
  "api_page",
  "api_request",
  "auth_session",
  "full_export",
  "full_export_part",
  "hum_event_read",
  "mail_queue",
  "push_device",
  "push_wake",
  // A request for import proposals while it is being asked (#1486).
  ...("import_proposal_set" in EXPORT_RECORDS ? ["import_proposal_claim"] : []),
  // Reservations and replies to an Admin's webhook commands stay here (#1508).
  "webhook_command",
  // A restored webhook gets a new signing secret when it is switched on.
  "webhook_secret",
];
/** Which parts of Hum read events: the receiving install keeps its own. */
const READERS = "hum_event_reader";
/** Which webhooks an event was for: a restore makes these again from the deliveries. */
const WEBHOOK_EVENTS = "webhook_event";
/** Not in a package: the receiving install has its own. */
const OWN = [
  READERS,
  "restore_completion",
  "schema_migration",
  "sync_epoch",
  WEBHOOK_EVENTS,
];

/** Not in a package, but the audit trail's copies of them are, as written. */
const KEPT_IN_TRAIL = ["full_export", "restore_completion"];

/** Hidden in any JSON, at any depth. */
const SECRET_KEYS = [
  "address_host",
  "device_hash",
  "ip_hash",
  "key_hash",
  "link_hash",
  "password_ciphertext",
  "password_hash",
  "payload_ciphertext",
  "sealed_key",
  "secret",
  "secret_ciphertext",
  "secret_last4",
  "token",
  "token_hash",
];
const REDACTED = '"[redacted]"';
/** Every credential is text, so null and numbers under those names stay. */
const NEVER_SECRET = /^(null$|-?\d)/;

/** Expected of a time the restore took from its clock, between its start and its receipt. */
const DURING = "during the restore";

// The newest ten wrong tries within 15 minutes, the last under 15 minutes ago.
const LOCKED = `(r.person_id = x.admin AND r.deleted_at IS NULL AND EXISTS (
  SELECT FROM (SELECT f.created_at, lag(f.created_at, 9) OVER (ORDER BY f.created_at) AS tenth
      FROM sign_in_failure f
      WHERE f.organisation_id = r.organisation_id AND f.email = r.email
        AND f.reason = 'wrong_details'
        AND (r.failures_cleared_at IS NULL OR f.created_at > r.failures_cleared_at)
      ORDER BY f.created_at DESC LIMIT 1) newest
  WHERE newest.created_at - newest.tenth <= interval '15 minutes'
    AND newest.created_at > x.at - interval '15 minutes'))`;

const when = (condition: string, values: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(values).map(([column, value]) => [
      column,
      `CASE WHEN ${condition} THEN ${value} ELSE r.${column} END`,
    ]),
  );
/** The agent `r` has a key that works. */
const LIVE_KEY = `EXISTS (SELECT FROM agent_key k
  WHERE k.agent_id = r.id AND k.revoked_at IS NULL AND k.deleted_at IS NULL)`;

/** The epoch of webhook history from another install. */
const NO_EPOCH = "'00000000-0000-0000-0000-000000000000'::uuid";
/** Webhook history this old when the package was made isn't in it. */
const KEPT = "> x.packaged - interval '720 hours'";
/** The webhook delivery `r` had still to be sent. */
const UNSENT = "r.state IN ('waiting', 'retry')";

const nulls = (...columns: string[]) =>
  Object.fromEntries(columns.map((column) => [column, "NULL"]));

/**
 * What a restore changes, as SQL over the original row `r`. `x.at` is when the
 * restore began, `x.done` its receipt, `x.admin` the Admin who ran it and
 * `x.packaged` the moment the package holds.
 */
const SETTLED: Record<string, Record<string, string>> = {
  // Passwords, invitations and reset links go; a locked-out Admin may sign in.
  login: {
    ...nulls("link_hash", "link_kind", "link_expires_at", "link_emailed_at"),
    failures_cleared_at: `CASE WHEN ${LOCKED} THEN '${DURING}' ELSE r.failures_cleared_at::text END`,
    failures_cleared_reason: `CASE WHEN ${LOCKED} THEN 'new_password' ELSE r.failures_cleared_reason END`,
  },
  // Agents, their keys and connected services come back switched off.
  // An agent with no live key can't act, so it stays as it was.
  agent: when(`r.read_only_at IS NULL AND ${LIVE_KEY}`, {
    read_only_at: "x.at",
    read_only_by: "x.admin",
  }),
  agent_key: when("r.revoked_at IS NULL", {
    revoked_at: "x.at",
    revoked_by: "x.admin::text",
  }),
  // A site on its own key or agent goes off; any other keeps its mode, even
  // where a key it doesn't use shares the row.
  site_ai_setting: {
    ...nulls("secret", "secret_last4"),
    ...when("r.mode IN ('own_key', 'own_agent')", {
      mode: "'off'",
      resume_mode: "r.mode",
    }),
    ...when(
      "r.slot_mode IN ('own_key', 'own_agent')",
      nulls("slot_mode", "profile_id", "profile_label", "secret_replaced_at"),
    ),
  },
  // Mail that signs in with a password goes off. Mail without one stays on.
  site_mail_setting: when("r.username IS NOT NULL", {
    ...nulls(
      "host",
      "port",
      "security",
      "username",
      "password_ciphertext",
      "password_generation",
      "from_name",
      "from_address",
    ),
    deleted_at: "coalesce(r.deleted_at, x.at)",
  }),
  // Work that was under way stops, and nothing is sent.
  hum_event: { dispatched_at: "coalesce(r.dispatched_at, x.at)" },
  // An email cut off mid-send may have arrived, so it ends as interrupted.
  mail_delivery: {
    ...when("r.outcome = 'sent'", {
      failure_reason: "'interrupted'",
      may_have_left: "true",
    }),
    outcome:
      "CASE WHEN r.outcome = 'sent' THEN 'failed' ELSE coalesce(r.outcome, 'not_sent') END",
  },
  audit_export: {
    content: "NULL",
    ...when("r.state = 'preparing'", { state: "'ready'", finished_at: "x.at" }),
    ...when("r.state IN ('preparing', 'ready')", {
      expires_at: "least(r.expires_at, x.at)",
    }),
  },
  report_export: when("r.state = 'preparing'", {
    state: "'cancelled'",
    finished_at: "x.at",
  }),
  report_run: when("r.state = 'running'", {
    state: "'cancelled'",
    finished_at: "x.at",
  }),
  time_sheet_export: when("r.state IN ('counting', 'preparing')", {
    state: "'failed'",
    finished_at: "x.at",
  }),
  report_schedule: when("r.deleted_at IS NULL AND r.next_run_at <= x.done", {
    paused: "'person'",
    next_run_at: "NULL",
  }),
  closeout_draft: when("r.state = 'drafting'", {
    state: "'failed'",
    failed_reason: "'unreachable'",
  }),
  // Decisions still inside their Undo time are taken again.
  agent_proposal: when(
    "r.pending IS NOT NULL",
    nulls(
      "pending",
      "decided_by",
      "decided_at",
      "decision",
      "decision_reason",
      "undo_until",
      "undo_held_until",
      // Only an edit of a comment has one, and it goes with the decision (0173).
      "confirm_reached_at",
    ),
  ),
  sync_conflict: when("r.route = 'review_queue' AND r.undo_until IS NOT NULL", {
    status: "'open'",
    ...nulls(
      "resolution",
      "resolved_value",
      "resolved_by",
      "resolved_at",
      "resolved_change_id",
      "reject_reason",
      "undo_until",
      "undo_held_until",
    ),
  }),
  // An address can hold a token, so a webhook comes back off and without one.
  webhook: {
    ...nulls("address", "address_host"),
    ...when("r.deleted_at IS NULL", {
      off_reason: "'restore'",
      off_since: "x.at",
    }),
  },
  // Nothing old is sent. A run that says it called a webhook is listed while
  // no try is written down, so that Hum corrects what the run says.
  webhook_delivery: {
    // Leases and local evidence of possible dispatch are absent from history.
    ...nulls(
      "due_at",
      "claim",
      "claimed_until",
      "dispatch_started_at",
      "claimed_at_upgrade",
      "unconfirmed_before_resend",
    ),
    ...when(UNSENT, {
      state: "'skipped'",
      skipped: "'off'",
      stopped_by: "'restore'",
    }),
    test_epoch: `CASE WHEN r.event_id IS NULL THEN ${NO_EPOCH} END`,
    by_rule: "false",
    rule_runs: `CASE WHEN r.attempts = 0 AND r.state <> 'accepted' THEN ARRAY(
      SELECT run.id FROM automation_rule_run run
      WHERE run.event_id = r.event_id AND EXISTS (
        SELECT FROM jsonb_array_elements(run.did) AS a (did)
        WHERE a.did ->> 'kind' = 'webhook' AND a.did ->> 'webhook' = r.webhook_id::text
          AND a.did -> 'skipped' = 'null')
      ORDER BY run.id) ELSE '{}' END`,
  },
  // An email nobody has may be a password typed in the wrong box.
  sign_in_failure: when("r.person_id IS NULL", { email: "'[redacted]'" }),
};

/**
 * Records a restore adds to, leaves out or advances as a whole. An AI look at a PM's
 * interval that was due counts as taken, so a PM can gain its first one.
 */
const ROWS: Record<string, string> = {
  webhook_delivery: `SELECT * FROM webhook_delivery WHERE created_at ${KEPT}`,
  // A try goes by its delivery's age, never its own.
  webhook_try: `
    SELECT t.* FROM webhook_try t JOIN webhook_delivery d ON d.id = t.delivery_id
    WHERE d.created_at ${KEPT}`,
  [WEBHOOK_EVENTS]: `
    SELECT event_id, ${NO_EPOCH} AS epoch, min(created_at) AS captured_at,
      '{}'::uuid[] AS subscribed, '{}'::uuid[] AS switched_off,
      '{}'::uuid[] AS paused, '{}'::uuid[] AS called
    FROM webhook_delivery WHERE event_id IS NOT NULL AND created_at ${KEPT}
    GROUP BY event_id`,
  // What the restore switched off (rule 31), over what an earlier one left open.
  restore_off: `
    WITH off AS (
      SELECT 'agent' AS kind, r.id AS record_id, CASE WHEN r.read_only_at IS NULL
        THEN jsonb_build_object('read_only_at', x.at) ELSE '{}' END AS kept
      FROM agent r WHERE ${LIVE_KEY}
      UNION ALL SELECT 'mail', site_id, jsonb_build_object('host', host, 'port', port,
        'security', security, 'username', username, 'from_name', from_name,
        'from_address', from_address)
      FROM site_mail_setting WHERE deleted_at IS NULL AND username IS NOT NULL
      UNION ALL SELECT 'ai', site_id, jsonb_build_object('mode', mode, 'provider',
        jsonb_build_object('id', profile_id, 'label', profile_label))
      FROM site_ai_setting WHERE deleted_at IS NULL AND mode = slot_mode
        AND (slot_mode <> 'local' OR secret_replaced_at IS NOT NULL)),
    open AS (
      SELECT o.kind, o.record_id, o.kept FROM restore_off o
      WHERE o.settled_at IS NULL AND o.kind <> 'password' AND o.record_id <> x.admin
        AND NOT EXISTS (SELECT FROM off WHERE (off.kind, off.record_id) = (o.kind, o.record_id))
      UNION ALL SELECT * FROM off),
    invited AS (
      SELECT 'invitation' AS kind, l.person_id AS record_id, '{}'::jsonb AS kept FROM login l
      WHERE l.link_kind = 'invite' AND l.deleted_at IS NULL AND NOT EXISTS (
        SELECT FROM open WHERE open.kind = 'invitation' AND open.record_id = l.person_id))
    SELECT s.*, NULL::timestamptz AS settled_at FROM (
      SELECT * FROM open UNION ALL SELECT * FROM invited
      UNION ALL SELECT 'password', p.id, '{}' FROM person p
      JOIN login l ON l.person_id = p.id AND l.deleted_at IS NULL
      WHERE p.id <> x.admin AND p.deleted_at IS NULL AND p.access_ended_at IS NULL
        AND NOT EXISTS (SELECT FROM (SELECT * FROM open UNION ALL SELECT * FROM invited) i
          WHERE i.kind = 'invitation' AND i.record_id = p.id)) s`,
  pm_interval_look: `
    SELECT coalesce(l.pm_id, due.pm_id) AS pm_id, coalesce(l.site_id, due.site_id) AS site_id,
      coalesce(due.cycle_index, l.cycle_index) AS cycle_index,
      CASE WHEN due.cycle_index IS DISTINCT FROM l.cycle_index AND due.pm_id IS NOT NULL
        THEN 1 ELSE l.tries END AS tries,
      CASE WHEN due.pm_id IS NULL THEN l.retry_at END AS retry_at,
      CASE WHEN due.cycle_index IS DISTINCT FROM l.cycle_index AND due.pm_id IS NOT NULL
        THEN x.at ELSE l.looked_at END AS looked_at
    FROM pm_interval_look l FULL JOIN (
      SELECT p.id AS pm_id, p.site_id, max(o.cycle_index) AS cycle_index
      FROM pm p JOIN pm_cycle_outcome o ON o.pm_id = p.id
      JOIN asset a ON a.id = p.asset_id JOIN site s ON s.id = p.site_id
      LEFT JOIN pm_interval_look k ON k.pm_id = p.id
      WHERE o.outcome IN ('on_time', 'early', 'late') AND NOT p.switched_off
        AND (p.schedule ->> 'ended') IS DISTINCT FROM 'true' AND a.state <> 'retired'
        AND num_nonnulls(p.deleted_at, a.deleted_at, s.deleted_at) = 0
      GROUP BY p.id, k.pm_id
      HAVING k.pm_id IS NULL OR k.cycle_index < max(o.cycle_index)
        OR (k.cycle_index = max(o.cycle_index) AND k.retry_at <= x.done AND k.tries < 4)
    ) due ON due.pm_id = l.pm_id`,
};

const newHash = (was: string | null, now: string | null) =>
  now !== null && /^[0-9a-f]{64}$/.test(now) && now !== was;

/** Columns whose new value can't be known beforehand, or needs the new identity. */
const RENEWED: Record<
  string,
  (now: string | null, was: Row, restore: Restore) => boolean
> = {
  "login.password_hash": (now, was, { admin }) =>
    was.person_id === admin && was.deleted_at === null
      ? now !== null &&
        /^scrypt(\$\d+){3}(\$[A-Za-z0-9+/]+=*){2}$/.test(now) &&
        now !== was.password_hash
      : now === null,
  "agent_key.key_hash": (now, was) => newHash(was.key_hash ?? null, now),
  "request.device_hash": (now, was) => newHash(was.device_hash ?? null, now),
  "request.ip_hash": (now, was) => newHash(was.ip_hash ?? null, now),
  "request.token_hash": (now, was, { epoch }) => {
    const link = createHmac("sha256", epoch)
      .update(`request-link:${was.id}`)
      .digest()
      .subarray(0, 16)
      .toString("base64url");
    return now === createHash("sha256").update(link).digest("hex");
  },
};

/** The column each sequence numbers. The sync sequence last closed an era. */
const SEQUENCES: Record<string, readonly [table: string, column: string]> = {
  audit_entry_id_seq: ["audit_entry", "id"],
  hum_sync_seq: ["sync_era", "last_seq"],
  part_issue_hole_position_seq: ["part_issue_hole", "position"],
  part_reservation_queue_position: [
    "work_order_part_reservation",
    "queue_position",
  ],
  work_order_approval_asked_order: ["work_order_approval", "asked_order"],
  time_sheet_export_admitted_seq: ["time_sheet_export", "admitted"],
};

interface Restore {
  id: string;
  /** When its transaction began, which its substitutions carry. */
  at: string;
  done: string;
  admin: string;
  adminName: string;
  epoch: string;
  baseSeq: string;
  syncSeq: string;
  auditId: string;
  packageAt: string;
  said: string;
}

const ident = pg.escapeIdentifier;

async function snapshot<T>(
  pool: pg.Pool,
  read: (db: pg.PoolClient) => Promise<T>,
): Promise<T> {
  const db = await pool.connect();
  try {
    await db.query(`BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
      SET LOCAL search_path = public, pg_temp; SET LOCAL TIME ZONE 'UTC';
      SET LOCAL DateStyle = 'ISO, YMD'; SET LOCAL extra_float_digits = 1`);
    return await read(db);
  } finally {
    await db.query("ROLLBACK").catch(() => {});
    db.release();
  }
}

async function tablesOf(db: pg.PoolClient): Promise<Map<string, Table>> {
  const { rows } = await db.query<Table & { name: string }>(`
    SELECT c.relname AS name,
      (SELECT json_agg(json_build_object('name', a.attname,
          'type', format_type(a.atttypid, a.atttypmod)) ORDER BY a.attname)
        FROM pg_attribute a
        WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped) AS columns,
      (SELECT json_agg(a.attname ORDER BY a.attname)
        FROM pg_index i JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = ANY (i.indkey)
        WHERE i.indrelid = c.oid AND i.indisprimary) AS key
    FROM pg_class c
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p', 'm')
    ORDER BY c.relname`);
  return new Map(
    rows.map(({ name, columns, key }) => [name, { columns, key }]),
  );
}

/**
 * Every row by its key, each value as PostgreSQL's exact text and bytes as a
 * digest. With `restore`, the original's rows as that restore should leave them.
 */
async function rowsOf(
  db: pg.PoolClient,
  name: string,
  { columns, key }: Table,
  restore?: Restore,
): Promise<Map<string, Row>> {
  const settled = restore ? SETTLED[name] : undefined;
  const values = columns.map(({ name: column, type }) => {
    const value = settled?.[column] ?? `r.${ident(column)}`;
    return type === "bytea"
      ? `encode(sha256(${value}), 'hex') || '/' || octet_length(${value})`
      : `(${value})::text`;
  });
  const from = (restore && ROWS[name]) ?? `SELECT * FROM ${ident(name)}`;
  const { rows } = await db.query<(string | null)[]>({
    text: `SELECT ${values.join(", ")}
      FROM (SELECT $1::timestamptz AS at, $2::timestamptz AS done, $3::uuid AS admin,
        $4::timestamptz AS packaged) x
      CROSS JOIN LATERAL (${from}) r`,
    values: [restore?.at, restore?.done, restore?.admin, restore?.packageAt],
    rowMode: "array",
  });
  return new Map(
    rows.map((cells) => {
      const row: Row = Object.fromEntries(
        columns.map((column, i) => [column.name, cells[i] ?? null]),
      );
      if (restore)
        for (const { name: column, type } of columns)
          if (type === "jsonb" && name !== "first_week_list")
            row[column] = exportedJson(name, column, row);
      return [key.map((k) => `${k}=${row[k]}`).join(" "), row];
    }),
  );
}

/**
 * PostgreSQL's text of a jsonb value with what `keys` name hidden at any
 * depth. Numbers stay text, so no digit is lost here.
 */
function redact(json: string, keys: ReadonlySet<string>): string {
  const tokens = json.match(/"(?:[^"\\]|\\.)*"|[{}[\]]|[^\s"{}[\],:]+/g) ?? [];
  let at = 0;
  const value = (): string => {
    const token = tokens[at++] ?? "";
    if (token !== "{" && token !== "[") return token;
    const parts: string[] = [];
    while (tokens[at] !== "}" && tokens[at] !== "]") {
      if (token === "[") parts.push(value());
      else {
        const key = tokens[at++] ?? "";
        const inner = value();
        const hide = keys.has(JSON.parse(key)) && !NEVER_SECRET.test(inner);
        parts.push(`${key}: ${hide ? REDACTED : inner}`);
      }
    }
    at++;
    return token === "{" ? `{${parts.join(", ")}}` : `[${parts.join(", ")}]`;
  };
  return value();
}

/** A JSON value as the package must hold it. */
function exportedJson(table: string, column: string, row: Row): string | null {
  const value = row[column] ?? null;
  if (value === null) return null;
  const keys = new Set(SECRET_KEYS);
  if (
    table === "sync_conflict" &&
    /^(base|server|client|resolved)_value$/.test(column) &&
    keys.has(row.field ?? "")
  )
    return NEVER_SECRET.test(value) ? value : REDACTED;
  if (
    (table === "audit_entry" && /^(before|after)_value$/.test(column)) ||
    (table === "sync_change" && /^(payload|response)$/.test(column))
  ) {
    const copied = row.table_name ?? "";
    if (!KEPT_IN_TRAIL.includes(copied) && [...EMPTY, ...OWN].includes(copied))
      return "{}";
    if (copied === "audit_export") keys.add("content");
    if (copied === "webhook") keys.add("address");
    if (copied === "sign_in_failure" && JSON.parse(value).person_id == null)
      keys.add("email");
  }
  return redact(value, keys);
}

function matches(
  table: string,
  { name, type }: Column,
  was: Row,
  row: Row,
  restore: Restore,
): boolean {
  const now = row[name] ?? null;
  const renewed = RENEWED[`${table}.${name}`];
  if (renewed) return renewed(now, was, restore);
  const expected = was[name] ?? null;
  // The same zone and format on both sides, so times sort as text.
  if (expected === DURING && type.startsWith("timestamp"))
    return now !== null && now >= restore.at && now <= restore.done;
  return now === expected;
}

/** What the restored install says of its own restore. */
async function restoreOf(
  db: pg.PoolClient,
  source: pg.PoolClient,
): Promise<Restore> {
  // The package names the install it came from by a digest of its identity only.
  const { rows: from } = await source.query<{ id: string }>(
    "SELECT id::text FROM sync_epoch",
  );
  const install = createHash("sha256")
    .update(String(from[0]?.id))
    .digest("hex");
  const { rows } = await db.query<Restore>(
    `SELECT c.restore_id::text AS id, c.restored_at::text AS done,
      (SELECT min(applied_at)::text FROM schema_migration) AS at,
      a.created_by AS admin,
      (SELECT p.name FROM person p WHERE p.id::text = a.created_by) AS "adminName",
      e.id::text AS epoch, e.base_seq::text AS "baseSeq",
      c.restored_sync_seq::text AS "syncSeq", c.restored_audit_id::text AS "auditId",
      c.package_at::text AS "packageAt",
      jsonb_build_object('version', c.package_version, 'package_at',
        to_char(c.package_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'source_install', $1::text, 'source_audit_id', c.restored_audit_id::text)::text AS said
    FROM restore_completion c CROSS JOIN sync_epoch e
    LEFT JOIN audit_entry a ON a.table_name = 'restore_completion' AND a.record_id = c.restore_id`,
    [install],
  );
  const restore = rows[0];
  assert.ok(
    restore && rows.length === 1 && restore.admin,
    "restore_completion: expected one receipt, with one audit entry by an Admin",
  );
  return restore;
}

/** Rules about the restored install as a whole, beyond matching a record. */
async function ownProblems(
  source: pg.PoolClient,
  restored: pg.PoolClient,
  restore: Restore,
): Promise<string[]> {
  const problems: string[] = [];
  const check = async (
    problem: string,
    sql: string,
    values: unknown[] = [],
  ) => {
    const { rows } = await restored.query<{ id?: string }>(sql, values);
    for (const { id } of rows)
      problems.push(id ? `${id}: ${problem}` : problem);
  };
  for (const table of EMPTY)
    await check(
      `${table}: a restored install starts with none`,
      `SELECT WHERE EXISTS (SELECT FROM ${ident(table)})`,
    );
  await check(
    "restore_completion: its times are out of order",
    `SELECT FROM restore_completion
     WHERE NOT ($1::timestamptz <= restored_at AND restored_at <= undo_cutoff)`,
    [restore.at],
  );
  // Every stored field (including skipped, hidden, completion_seen, done,
  // versions and stamps) stays exact. Only the API's install mark changes
  // with sync_epoch. Built-in reports have no stored record_id.
  await check(
    "person_id, site_id or done.report.record_id does not resolve",
    `SELECT 'first_week_list id=' || l.id AS id FROM first_week_list l
     LEFT JOIN person p ON p.id = l.person_id AND p.organisation_id = l.organisation_id
     LEFT JOIN site s ON s.id = l.site_id AND s.organisation_id = l.organisation_id
     LEFT JOIN report r ON r.id = (l.done #>> '{report,record_id}')::uuid AND r.site_id = s.id
     WHERE p.id IS NULL OR s.id IS NULL
       OR (l.done #>> '{report,record_id}' IS NOT NULL AND r.id IS NULL)`,
  );
  // Undo needs a batch made after the restore by both its clock and its number:
  // the original's clock may have run ahead.
  await check(
    "Undo is still offered",
    `SELECT 'import_batch id=' || b.id AS id FROM import_batch b, restore_completion c
     WHERE b.created_at > c.undo_cutoff AND b.sync_seq > c.restored_sync_seq`,
  );
  await check(
    "login: the Admin who restored it cannot sign in",
    `SELECT WHERE NOT EXISTS (SELECT FROM login JOIN person p ON p.id = person_id
       WHERE p.id = $1 AND p.company_role = 'Admin' AND p.deleted_at IS NULL
         AND p.access_ended_at IS NULL AND login.deleted_at IS NULL
         AND password_hash IS NOT NULL)`,
    [restore.admin],
  );
  await check(
    "schema_migration: applied outside the restore",
    "SELECT WHERE (SELECT count(DISTINCT applied_at) FROM schema_migration) <> 1",
  );
  const facts = `SELECT (SELECT id::text FROM sync_epoch) AS epoch,
    (SELECT json_agg(name ORDER BY name COLLATE "C") FROM schema_migration) AS migrations`;
  const [was, now] = [
    (await source.query(facts)).rows[0],
    (await restored.query(facts)).rows[0],
  ];
  if (was.epoch === now.epoch)
    problems.push("sync_epoch: the original identity came along");
  if (JSON.stringify(was.migrations) !== JSON.stringify(now.migrations))
    problems.push("schema_migration: the two installs differ");
  // Including the search_path a CHECK's function needs in a backup (0195).
  const functions = `SELECT p.oid::regprocedure::text AS name,
      CASE WHEN p.prokind <> 'a' THEN pg_get_functiondef(p.oid) END AS definition
    FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace ORDER BY 1`;
  const definitions = async (db: pg.PoolClient) =>
    new Map(
      (
        await db.query<{ name: string; definition: string | null }>(functions)
      ).rows.map((f) => [f.name, f.definition]),
    );
  const [made, remade] = [
    await definitions(source),
    await definitions(restored),
  ];
  for (const name of new Set([...made.keys(), ...remade.keys()]))
    if (!made.has(name) || made.get(name) !== remade.get(name))
      problems.push(`${name}: the two installs differ`);

  // A copied document version has its source's bytes: no parts of its own, and
  // a verified source that is no copy itself.
  for (const [kind, part, owner, held, purged, broken] of [
    ["media", "media_part", "media_id", "f.id", "f.purged_at IS NOT NULL", ""],
    [
      "document_version",
      "document_part",
      "version_id",
      "coalesce(f.copied_from_id, f.id)",
      "false",
      `WHEN f.copied_from_id IS NOT NULL AND (f.verified_at IS NULL
           OR EXISTS (SELECT FROM document_part own WHERE own.version_id = f.id)
           OR NOT EXISTS (SELECT FROM document_version s WHERE s.id = f.copied_from_id
             AND s.verified_at IS NOT NULL AND s.copied_from_id IS NULL)) THEN true`,
    ],
  ] as const)
    await check(
      "its file does not match its checksum",
      `SELECT '${kind} id=' || f.id AS id FROM ${kind} f LEFT JOIN ${part} p ON p.${owner} = ${held}
       GROUP BY f.id HAVING CASE ${broken} WHEN ${purged} THEN count(p.data) > 0
         WHEN f.verified_at IS NULL THEN count(p.id) <> count(p.data)
         ELSE count(p.data) <> f.part_count OR sum(octet_length(p.data)) <> f.byte_size
           OR encode(sha256(string_agg(sha256(p.data), ''::bytea ORDER BY p.part_index)), 'hex')
             <> f.digest END`,
    );

  const { rows: sequences } = await restored.query<{ name: string }>(
    `SELECT relname AS name FROM pg_class
     WHERE relnamespace = 'public'::regnamespace AND relkind = 'S' ORDER BY relname`,
  );
  for (const { name } of sequences) {
    const column = SEQUENCES[name];
    if (!column) problems.push(`${name}: say in SEQUENCES what it numbers`);
    else
      await check(
        `${name}: does not go on after the last ${column.join(".")}`,
        `SELECT FROM ${ident(name)}
         WHERE last_value + is_called::int <> (SELECT coalesce(max(${ident(column[1])}), 0) + 1
           FROM ${ident(column[0])})`,
      );
  }
  return problems;
}

/** The entry that says this package was made, written after the moment it holds. */
async function ownExportEntry(db: pg.PoolClient, packageAt: string) {
  const { rows } = await db.query<{ id: string }>(
    `SELECT id::text FROM audit_entry WHERE table_name = 'full_export' AND action = 'create'
       AND (after_value ->> 'snapshot_at')::timestamptz = $1`,
    [packageAt],
  );
  return rows[0]?.id ?? null;
}

/** The highest sync number and audit id the package held. */
async function highest(
  db: pg.PoolClient,
  tables: ReadonlyMap<string, Table>,
  exportEntry: string | null,
) {
  const numbered = [...tables].filter(
    ([name, { columns }]) =>
      name in EXPORT_RECORDS && columns.some((c) => c.name === "sync_seq"),
  );
  const { rows } = await db.query<{ sync: string; audit: string }>(
    `SELECT (SELECT greatest(0, max(n))::text FROM (
        SELECT max(last_seq) AS n FROM sync_era UNION ALL ${numbered
          .map(
            ([name]) =>
              `SELECT max(sync_seq) FROM ${ident(name)}${name === "audit_entry" ? " WHERE id IS DISTINCT FROM $1" : ""}`,
          )
          .join(" UNION ALL ")}) s) AS sync,
      (SELECT coalesce(max(id), 0)::text FROM audit_entry WHERE id IS DISTINCT FROM $1) AS audit`,
    [exportEntry],
  );
  assert.ok(rows[0]);
  return rows[0];
}

const following = (n: string) => (BigInt(n) + 1n).toString();

/** An install's event readers by name, every column as stored. */
export type Readers = ReadonlyMap<string, Row>;

/** The readers an install has now. Take the receiving install's before its restore. */
export const readersOf = (pool: pg.Pool): Promise<Readers> =>
  snapshot(pool, async (db) => {
    const table = (await tablesOf(db)).get(READERS);
    assert.ok(table);
    return rowsOf(db, READERS, table);
  });

/**
 * Throws unless every record matches, and the restored install has exactly the
 * event `readers` it had before the restore, as `keepReaders` (restore-stage.ts)
 * puts them back: the same names, each registered at the same time. The message
 * names each record that doesn't match, never a value.
 */
export async function comparePlant(
  source: pg.Pool,
  restored: pg.Pool,
  readers: Readers,
  fault?: MemoryFault,
): Promise<void> {
  const problems = await snapshot(source, (from) =>
    snapshot(restored, (to) => differences(from, to, readers, fault)),
  );
  const shown = problems.slice(0, 200);
  if (problems.length > shown.length)
    shown.push(`and ${problems.length - shown.length} more`);
  if (problems.length > 0)
    assert.fail(`The restored plant differs:\n${shown.join("\n")}`);
}

async function differences(
  source: pg.PoolClient,
  restored: pg.PoolClient,
  readers: Readers,
  fault?: MemoryFault,
): Promise<string[]> {
  const tables = await tablesOf(source);
  const others = await tablesOf(restored);
  const known = [...Object.keys(EXPORT_RECORDS), ...EMPTY, ...OWN];
  const unlike = [...new Set([...tables.keys(), ...others.keys(), ...known])]
    .filter(
      (name) =>
        !tables.has(name) ||
        known.filter((k) => k === name).length !== 1 ||
        JSON.stringify(tables.get(name)) !== JSON.stringify(others.get(name)),
    )
    .map(
      (name) =>
        `${name}: not one table, exported or left out, with the same columns in both`,
    );
  if (unlike.length > 0) return unlike;

  const restore = await restoreOf(restored, source);
  const problems = await ownProblems(source, restored, restore);
  const exportEntry = await ownExportEntry(source, restore.packageAt);
  const high = await highest(source, tables, exportEntry);
  if (restore.syncSeq !== high.sync || restore.auditId !== high.audit)
    problems.push("restore_completion: not the package's last numbers");
  const boundary = following(high.sync);
  if (restore.baseSeq !== boundary)
    problems.push("sync_epoch id: base_seq is not the restore's last number");

  for (const [name, table] of tables) {
    const own = name === READERS;
    if (!own && name !== WEBHOOK_EVENTS && !(name in EXPORT_RECORDS)) continue;
    const before = own
      ? new Map(readers)
      : await rowsOf(source, name, table, restore);
    const after = await rowsOf(restored, name, table);
    fault?.(name, after);
    if (name === "sync_era")
      before.set(`last_seq=${boundary}`, { last_seq: boundary });
    if (name === "audit_entry") {
      const { organisation_id } = [...before.values()][0] ?? {};
      if (exportEntry) before.delete(`id=${exportEntry}`);
      const id = following(high.audit);
      before.set(`id=${id}`, {
        id,
        organisation_id: organisation_id ?? null,
        table_name: "restore_completion",
        record_id: restore.id,
        action: "restore",
        after_value: restore.said,
        sync_seq: boundary,
        sync_txid: "0",
        created_at: DURING,
        created_by: restore.admin,
        actor_name: restore.adminName,
        actor_role: "Admin",
        actor_company_role: "true",
        source: "person",
      });
    }
    for (const [key, was] of before) {
      const now = after.get(key);
      if (!now) {
        problems.push(`${name} ${key}: missing after the restore`);
        continue;
      }
      const fields = table.columns.filter(
        (column) => !matches(name, column, was, now, restore),
      );
      if (fields.length > 0)
        problems.push(
          `${name} ${key}: ${fields.map((f) => f.name).join(", ")}`,
        );
    }
    for (const key of after.keys())
      if (!before.has(key))
        problems.push(
          `${name} ${key}: ${own ? "not this install's own" : "not in the original"}`,
        );
  }
  return problems;
}

/** Throws unless the plant has a record of every kind a full export holds. */
export async function assertPlantCoverage(source: pg.Pool): Promise<void> {
  const names = Object.keys(EXPORT_RECORDS).sort();
  const { rows } = await source.query<{ name: string }>(
    names
      .map(
        (name) =>
          `SELECT ${pg.escapeLiteral(name)} AS name WHERE NOT EXISTS (SELECT FROM public.${ident(name)})`,
      )
      .join(" UNION ALL "),
  );
  if (rows.length > 0)
    assert.fail(
      `The invented plant has no record of ${rows.length} of ${names.length} kinds a full export holds. Add one of each:\n${rows.map((r) => r.name).join("\n")}`,
    );
}
