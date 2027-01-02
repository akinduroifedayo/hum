import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createRecord, removeRecord, updateRecord, withActor } from "@hum/db";
import {
  Uint8ArrayReader,
  Uint8ArrayWriter,
  ZipReader,
  ZipWriter,
} from "@zip.js/zip.js";
import { writePackage } from "../src/full-export-build.ts";
import {
  CSV_COPIES,
  EXPORT_RECORDS,
  LEFT_OUT,
} from "../src/full-export-records.ts";
import { checkRestore } from "../src/restore-reader.ts";
import { type About, sha256 } from "./full-export-package.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";
export const server = { version: "v1.10.0", migrations: [] as string[] };
export const limits = {
  metadataBytes: 8 * 1024 ** 2,
  entries: 10000,
  expandedBytes: 128 * 1024 ** 2,
  indexedRows: 10000,
  lineBytes: 2 * 1024 ** 2,
};
export const part = 65536;
export const manual = randomBytes(part * 3 + 13);
export const flagPhoto = Buffer.concat([
  Buffer.from([255, 216, 255]),
  randomBytes(61),
]);
export const photo = randomBytes(part * 10 + 13);
export const partial = randomBytes(part);

export async function fixture(
  path: string,
  seed?: (
    pool: import("pg").Pool,
    admin: string,
    site: string,
    local: string,
    h: SyncHarness,
  ) => Promise<void>,
) {
  let admin: string;
  const h = await startSyncHarness();
  try {
    admin = h.admin;
    const ended = await h.person("Ena Past", "Admin");
    const local = await h.person("Ivo West");
    const site_id = (await h.createSite("Tinmill", [local], ["Admin"])).id;
    const { organisation_id } =
      (
        await h.pool.query<{ organisation_id: string }>(
          "SELECT organisation_id FROM site WHERE id=$1",
          [site_id],
        )
      ).rows[0] ?? {};
    assert.ok(organisation_id);
    await withActor(h.pool, h.admin, async (tx) => {
      await updateRecord(tx, "person", ended, {
        access_ended_at: new Date(),
        access_ended_by: admin,
      });
      const location = await createRecord(tx, "location", {
        site_id,
        name: 'Room "B"\nwest',
        code: "B",
      });
      const doc = await createRecord(tx, "document", {
        id: randomUUID(),
        organisation_id,
        site_id,
        location_id: location.id,
        title: "Room manual",
      });
      const chunks = Array.from(
        { length: Math.ceil(manual.length / part) },
        (_, i) => manual.subarray(i * part, (i + 1) * part),
      );
      const version = await createRecord(tx, "document_version", {
        id: randomUUID(),
        organisation_id,
        site_id,
        document_id: doc.id,
        file_name: "Room.PDF",
        mime_type: "application/pdf",
        byte_size: manual.length,
        part_size: part,
        part_count: chunks.length,
        digest: sha256(
          Buffer.concat(chunks.map((b) => Buffer.from(sha256(b), "hex"))),
        ),
      });
      for (const [part_index, data] of chunks.entries())
        await createRecord(tx, "document_part", {
          organisation_id,
          site_id,
          version_id: version.id,
          part_index,
          byte_size: data.length,
          sha256: sha256(data),
          data,
        });
      await updateRecord(tx, "document_version", version.id, {
        verified_at: new Date(),
        number: 1,
      });
      await createRecord(tx, "equipment_flag_photo", {
        site_id,
        data: flagPhoto.toString("base64"),
      });
      const order = await createRecord(tx, "work_order", {
        site_id,
        location_id: location.id,
        title: "Check pin",
        work_type: "inspection",
        urgency: "normal",
        priority: 3,
        target_from: new Date(),
        finish_by: new Date(),
      });
      for (const kind of ["photo", "partial", "deleted"]) {
        const data =
          kind === "photo"
            ? photo
            : kind === "partial"
              ? Buffer.concat([randomBytes(part), partial])
              : randomBytes(700);
        const pieces = Array.from(
          { length: Math.ceil(data.length / part) },
          (_, i) => data.subarray(i * part, (i + 1) * part),
        );
        const recording = kind === "deleted";
        const media = await createRecord(tx, "media", {
          id: randomUUID(),
          site_id,
          work_order_id: order.id,
          kind: recording ? "recording" : "photo",
          mime_type: recording ? "audio/mp4" : "image/jpeg",
          byte_size: data.length,
          part_size: part,
          part_count: pieces.length,
          digest: sha256(
            Buffer.concat(pieces.map((b) => Buffer.from(sha256(b), "hex"))),
          ),
          ...(recording && { duration_ms: 1200 }),
        });
        for (const [part_index, data] of pieces.entries()) {
          if (kind === "partial" && part_index === 0) continue;
          await createRecord(tx, "media_part", {
            site_id,
            media_id: media.id,
            part_index,
            byte_size: data.length,
            sha256: sha256(data),
            data,
          });
        }
        if (kind !== "partial")
          await updateRecord(tx, "media", media.id, {
            verified_at: new Date(),
          });
        if (recording) {
          await updateRecord(tx, "media", media.id, {
            purged_at: new Date(),
            purge_reason: "deleted",
          });
          await tx.client.query(
            "UPDATE media_part SET data = NULL WHERE media_id = $1",
            [media.id],
          );
          await removeRecord(tx, "media", media.id);
        }
      }
    });
    await seed?.(h.pool, admin, site_id, local, h);
    server.migrations = (
      await h.pool.query<{ name: string }>("SELECT name FROM schema_migration")
    ).rows.map((r) => r.name);
    await writeArchive(h.pool, admin, path);
  } finally {
    await h.close();
  }
  return admin;
}

export async function readArchive(path: string) {
  const original = new Map<string, Uint8Array>();
  const zip = new ZipReader(new Uint8ArrayReader(await readFile(path)), {
    useWebWorkers: false,
  });
  for (const e of await zip.getEntries()) {
    assert.ok(!e.directory);
    original.set(e.filename, await e.getData(new Uint8ArrayWriter()));
  }
  await zip.close();
  return original;
}
export async function editArchive(
  original: Map<string, Uint8Array>,
  dir: string,
  edit: (m: About, files: Map<string, Uint8Array>) => void,
) {
  const files = new Map(original);
  const about = JSON.parse(
    new TextDecoder().decode(files.get("about.json")),
  ) as About;
  edit(about, files);
  files.set("about.json", Buffer.from(JSON.stringify(about)));
  const zip = new ZipWriter(new Uint8ArrayWriter(), {
    useWebWorkers: false,
    zip64: true,
    level: 0,
  });
  for (const [name, data] of files)
    await zip.add(name, new Uint8ArrayReader(data));
  const other = join(dir, "variant.zip");
  await writeFile(other, await zip.close());
  return other;
}
/** Leaves an empty table out, as a package from before the table does. */
export function omitEmpty(
  m: About,
  files: Map<string, Uint8Array>,
  table: string,
) {
  const record = m.records[table];
  assert.ok(record && record.count === 0);
  files.delete(record.path);
  m.files = m.files.filter((f) => f.path !== record.path);
  delete m.records[table];
}
export function replace(
  m: About,
  files: Map<string, Uint8Array>,
  path: string,
  text: string,
) {
  const data = Buffer.from(text);
  files.set(path, data);
  const f = m.files.find((f) => f.path === path);
  assert.ok(f);
  f.bytes = data.length;
  f.sha256 = sha256(data);
}

/** An archive from before 0221 has no decisions about rules AI drafted. */
export function before0221(m: About, files: Map<string, Uint8Array>) {
  omitEmpty(m, files, "automation_rule_draft_decision");
}

/** What feed gaps added to machine feeds (#1737). */
export const FEED_GAP_TABLES = [
  "machine_heartbeat",
  "machine_heartbeat_sent",
  "machine_period",
];
/** What machine feeds added (#1735), each after what it names. */
export const MACHINE_TABLES = [
  ...FEED_GAP_TABLES,
  "machine_event_repeat",
  "machine_event",
  "machine_mapping",
  "machine_signal",
  "machine_feed",
];
const MACHINE_MIGRATIONS = [
  "0259_machine_feeds.sql",
  "0263_machine_feed_gaps.sql",
  "0270_machine_heartbeat_memory.sql",
];
export const FIXED_READING_APPROVAL = "0269_fixed_reading_approval.sql";
export const FIXED_READING_TABLES = [
  "fixed_reading_approval",
  "fixed_reading_event",
];

function beforeFixedReadings(m: About, files: Map<string, Uint8Array>) {
  for (const table of FIXED_READING_TABLES)
    if (m.records[table]) omitEmpty(m, files, table);
  const path = m.records.agent_key?.path;
  if (!path) return;
  const rows = Buffer.from(files.get(path) ?? []).toString();
  const previous = rows.replace(/,\s*"fixed_reading_only"\s*:\s*false/g, "");
  if (previous !== rows) replace(m, files, path, previous);
  m.hum.migrations = m.hum.migrations.filter(
    (name) => name !== FIXED_READING_APPROVAL,
  );
}
/** An archive from before machine feeds. Safe to call again for an even older one. */
export function before0259(m: About, files: Map<string, Uint8Array>) {
  beforeFixedReadings(m, files);
  for (const table of MACHINE_TABLES)
    if (m.records[table]) omitEmpty(m, files, table);
  delete m.left_out.machine_test;
  m.hum.migrations = m.hum.migrations.filter(
    (name) => !MACHINE_MIGRATIONS.includes(name),
  );
}

/**
 * What webhooks added (#1490), which no release had before 0224, and the
 * coverage exceptions (#1709) and temporary fixes (#1726) that came after them.
 */
export const WEBHOOK_TABLES = [
  "site_webhook_setting",
  "webhook",
  "webhook_delivery",
  "webhook_try",
  "pm_coverage_exception",
  "temporary_fix_record",
];
const WEBHOOKS_LEFT_OUT = [
  "webhook_command",
  "webhook_event",
  "webhook_secret",
];
export const WEBHOOK_MIGRATIONS = [
  "0183_webhooks.sql",
  "0194_webhook_delivery.sql",
  "0196_webhook_admin.sql",
  "0206_webhook_restore.sql",
  "0233_automation_rule_webhook.sql",
  "0235_webhook_dispatch.sql",
  "0237_webhook_claims.sql",
  // Machine feeds came after webhooks, so a Hum before webhooks has neither.
  ...MACHINE_MIGRATIONS,
  "0261_pm_coverage_exceptions.sql",
  "0265_temporary_fixes.sql",
  "0267_work_under_way_lock.sql",
  "0268_hidden_draft_lets_go.sql",
  FIXED_READING_APPROVAL,
  "0274_review_outside_comment_withdrawals.sql",
  "0275_withdrawal_confirmation_clock.sql",
];
/** An archive from before webhooks, so from every release before 0224. */
export function beforeWebhooks(m: About, files: Map<string, Uint8Array>) {
  before0259(m, files);
  for (const table of WEBHOOK_TABLES)
    if (m.records[table]) omitEmpty(m, files, table);
  for (const table of WEBHOOKS_LEFT_OUT) delete m.left_out[table];
  m.hum.migrations = m.hum.migrations.filter(
    (name) => !WEBHOOK_MIGRATIONS.includes(name),
  );
}
/** Lets today's writer export a database from before webhooks. Call the result to put them back. */
export function withoutWebhooks(): () => void {
  const back = [
    ...[...WEBHOOK_TABLES, ...MACHINE_TABLES, ...FIXED_READING_TABLES].map(
      (table) => [EXPORT_RECORDS, table] as const,
    ),
    ...[...WEBHOOKS_LEFT_OUT, "machine_test"].map(
      (table) => [LEFT_OUT, table] as const,
    ),
  ].map(([registry, table]) => {
    const entry = Object.getOwnPropertyDescriptor(registry, table);
    assert.ok(entry, table);
    Reflect.deleteProperty(registry, table);
    return () => Object.defineProperty(registry, table, entry);
  });
  return () => {
    for (const put of back) put();
  };
}

/** An archive from before 0245 has no failed component and no site list of them. */
function before0245(m: About, files: Map<string, Uint8Array>) {
  for (const [table, added] of [
    ["work_order_closeout", /,\s*"component"\s*:\s*null/g],
    ["site_closeout_setting", /,\s*"components"\s*:\s*\[\]/g],
  ] as const) {
    const path = m.records[table]?.path;
    assert.ok(path);
    const stored = new TextDecoder().decode(files.get(path));
    const without = stored.replace(added, "");
    assert.ok(stored === "" || without !== stored);
    replace(m, files, path, without);
  }
}

/** An archive from before 0256 holds no receipt for a filled shortage. */
export function before0256(m: About, files: Map<string, Uint8Array>) {
  if (m.records[PART_FILL]) omitEmpty(m, files, PART_FILL);
}
const PART_FILL = "work_order_part_fill";

/** An archive from before 0277 doesn't say which report each answer was given under. */
export function before0277(m: About, files: Map<string, Uint8Array>) {
  omitEmpty(m, files, "stop_answer");
}

/** An archive from before 0262 says nothing of why a machine stopped or whether it failed. */
export function before0262(m: About, files: Map<string, Uint8Array>) {
  before0277(m, files);
  omitEmpty(m, files, "site_stop_reasons");
  without(m, files, "asset_downtime", [
    "stop_reason",
    "failed",
    "component",
    "answered",
  ]);
}

/** Takes columns an older database didn't have out of a table's records. */
function without(
  m: About,
  files: Map<string, Uint8Array>,
  table: string,
  columns: readonly string[],
) {
  const path = m.records[table]?.path;
  assert.ok(path);
  const rows = new TextDecoder().decode(files.get(path)).split("\n");
  const left = rows.map((line) => {
    if (!line) return line;
    const row = JSON.parse(line);
    for (const column of columns) {
      assert.ok(column in row, column);
      delete row[column];
    }
    return JSON.stringify(row);
  });
  replace(m, files, path, left.join("\n"));
}

/** An archive from before 0258 says nothing of who may record a stop, how one was planned or how sure its start is. */
export function before0258(m: About, files: Map<string, Uint8Array>) {
  before0262(m, files);
  omitEmpty(m, files, "stop_observation");
  without(m, files, "site_member", ["may_record_stops"]);
  without(m, files, "asset_downtime", ["planned", "start_uncertain"]);
}

/** An archive from before 0230 cannot contain what the AI proposed for an import. */
export function before0230(m: About, files: Map<string, Uint8Array>) {
  before0259(m, files);
  before0256(m, files);
  before0258(m, files);
  before0245(m, files);
  omitEmpty(m, files, "import_proposal_decision");
  omitEmpty(m, files, "import_proposal_set");
}

/** An archive from before 0217 cannot contain refresh history either. */
export function before0217(m: About, files: Map<string, Uint8Array>) {
  before0230(m, files);
  omitEmpty(m, files, "import_batch_missing");
  omitEmpty(m, files, "import_batch_refresh");
}

/** An archive from before 0189 and 0190 has no automation rules, and no event or change says a rule's part in it. */
export function before0189(m: About, files: Map<string, Uint8Array>) {
  omitEmpty(m, files, "automation_rule");
  omitEmpty(m, files, "automation_rule_run");
  for (const [table, columns] of [
    ["hum_event", ["caused_by_rule", "rules_on", "facts"]],
    ["audit_entry", ["caused_by_rule"]],
  ] as const) {
    const path = m.records[table]?.path;
    assert.ok(path);
    const rows = new TextDecoder().decode(files.get(path)).split("\n");
    const without = rows.map((line) => {
      if (!line) return line;
      const row = JSON.parse(line);
      for (const column of columns) {
        assert.ok(column in row, column);
        delete row[column];
      }
      return JSON.stringify(row);
    });
    replace(m, files, path, without.join("\n"));
  }
}

/** An archive from before 0257 has no answers to an inspection's findings. */
export function before0257(m: About, files: Map<string, Uint8Array>) {
  omitEmpty(m, files, FINDING_ANSWERS);
}
const FINDING_ANSWERS = "checklist_finding_response";

/** An archive from before 0226 and 0227 holds no work order an import brought, and no mark that one was undone. */
export function before0226(m: About, files: Map<string, Uint8Array>) {
  before0259(m, files);
  before0256(m, files);
  before0257(m, files);
  for (const table of WORK_ORDER_IMPORTS) omitEmpty(m, files, table);
  const path = m.records.work_order?.path;
  assert.ok(path);
  const stored = new TextDecoder().decode(files.get(path));
  const without = stored.replace(/,\s*"undone_at"\s*:\s*null/g, "");
  assert.ok(stored === "" || without !== stored);
  replace(m, files, path, without);
}

const WORK_ORDER_IMPORTS = ["work_order_import", "work_order_import_undo"];

/** Exports as a Hum before 0226 did, until the function it gives is called. */
export function exportsBefore0226() {
  const copy = CSV_COPIES.find((c) => c.table === "work_order");
  assert.ok(copy?.joins);
  const { columns, joins } = copy;
  const records = [...WORK_ORDER_IMPORTS, PART_FILL, FINDING_ANSWERS].map(
    (name) => {
      const entry = Object.getOwnPropertyDescriptor(EXPORT_RECORDS, name);
      assert.ok(entry);
      Reflect.deleteProperty(EXPORT_RECORDS, name);
      return () => Object.defineProperty(EXPORT_RECORDS, name, entry);
    },
  );
  copy.columns = Object.fromEntries(
    Object.entries(columns).filter(
      ([name]) => name !== "undone_at" && !name.startsWith("imported_"),
    ),
  );
  copy.joins = joins.replace(/^.*work_order_import old.*$/m, "");
  return () => {
    for (const put of records) put();
    return Object.assign(copy, { columns, joins });
  };
}

/** An archive from before 0182 holds no approval decided and no person waiting from an import. */
export function before0182(m: About, files: Map<string, Uint8Array>) {
  omitEmpty(m, files, "import_person");
  omitEmpty(m, files, "work_order_approval_decision");
  omitEmpty(m, files, "work_order_approval_told");
}

/** Takes out the table migration 0200 added, and webhooks, as a Hum before it packed one. */
export function before0200(m: About, files: Map<string, Uint8Array>) {
  beforeWebhooks(m, files);
  const file = m.records.restore_off;
  assert.ok(file);
  delete m.records.restore_off;
  m.files = m.files.filter((f) => f.path !== file.path);
  files.delete(file.path);
}

/** Takes out the table migration 0181 added, as a Hum before it packed one. */
export function before0181(m: About, files: Map<string, Uint8Array>) {
  const file = m.records.first_week_list;
  assert.ok(file);
  delete m.records.first_week_list;
  m.files = m.files.filter((f) => f.path !== file.path);
  files.delete(file.path);
}

/** Today's code needs the table to run or export a database from before 0200. */
export const standInRestoreOff = (owner: import("pg").Pool) =>
  owner.query(
    `CREATE TABLE restore_off (kind text, record_id uuid, kept jsonb,
       settled_at timestamptz, PRIMARY KEY (kind, record_id));
     GRANT SELECT, UPDATE ON restore_off TO PUBLIC`,
  );

/** The same for the table of 0182, which today's sign-ins and invitations read. */
export const standInImportPerson = (owner: import("pg").Pool) =>
  owner.query(
    `CREATE TABLE import_person (id uuid, organisation_id uuid, site_id uuid,
       batch_id uuid, email text, rate numeric, deleted_at timestamptz);
     GRANT SELECT, UPDATE ON import_person TO PUBLIC`,
  );

/** The same for the table of 0181, which today's first run writes. */
export const standInFirstWeek = (owner: import("pg").Pool) =>
  owner.query(
    `CREATE TABLE first_week_list (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
       organisation_id uuid, site_id uuid, person_id uuid, skipped text[],
       hidden boolean, completion_seen boolean, done jsonb);
     GRANT SELECT, INSERT ON first_week_list TO PUBLIC`,
  );

async function writeArchive(
  pool: import("pg").Pool,
  admin: string,
  path: string,
) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const chunks: Uint8Array[] = [];
    await writePackage(
      {
        db,
        snapshotAt: new Date(),
        madeBy: admin,
        humVersion: "1.9",
        async progress() {},
      },
      new WritableStream({
        write(b) {
          chunks.push(b);
        },
      }),
    );
    await writeFile(path, Buffer.concat(chunks));
  } finally {
    db.release(true);
  }
}

export async function exported(
  pool: import("pg").Pool,
  admin: string,
  path: string,
) {
  await writeArchive(pool, admin, path);
  const check = await checkRestore(path, server, limits);
  assert.ok(check.ok);
  return check;
}
