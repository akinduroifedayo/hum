import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  after,
  afterEach,
  before,
  beforeEach,
  describe,
  it,
  type TestContext,
  test,
} from "node:test";
import {
  createRecord,
  migrationFiles,
  migrationsDir,
  type NamedSource,
  removeRecord,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type AddAgentRequest,
  AGENT_KEY_PREFIX,
  AGENT_WRITES_HEADER,
  type ApprovalRuleInput,
  type ApprovalRulesView,
  agentWrites,
  COMMENT_EDIT_MS,
  type FullExportContents,
  type FullExportPage,
  type ImportField,
  type ImportKind,
  type ImportPreview,
  type ImportReport,
  importKinds,
  parseAgentWithKey,
  parseApprovalRules,
  parseImportPreview,
  parseImportReport,
  parseImportUndo,
  type Role,
  titleFromRequest,
} from "@hum/session";
import type { Receipt } from "@hum/sync";
import pg from "pg";
import sharp from "sharp";
import { createApp } from "../src/app.ts";
import { emitEvent } from "../src/events.ts";
import { EXPORT_RECORDS, SECRET_KEYS } from "../src/full-export-records.ts";
import { createFullExports } from "../src/full-exports.ts";
import { createMailDispatcher } from "../src/mail-dispatch.ts";
import { createMailSetup } from "../src/mail-setup.ts";
import { MCP_TOOL_NAMES } from "../src/mcp.ts";
import { mayEmail } from "../src/notification-mail.ts";
import { hashPassword } from "../src/passwords.ts";
import { loadRestore } from "../src/restore-load.ts";
import { checkRestore } from "../src/restore-reader.ts";
import { createSmtpSender, createSmtpTestSender } from "../src/smtp-test.ts";
import { REVIEW_UNDO_GRACE_MS } from "../src/undo-time.ts";
import { createWebhookSetup } from "../src/webhook-setup.ts";
import { automationSteps } from "./automation-steps.ts";
import { sha256, unpack } from "./full-export-package.ts";
import { takingSuggestions } from "./import-answers.ts";
import { csv, importRunner, onlyId, upload } from "./import-runner.ts";
import {
  LIKE_A_KEY,
  type ProgramComments,
  programComments,
} from "./program-comments.ts";
import { restoreDatabase } from "./restore-db.ts";
import { limits, server } from "./restore-fixture.ts";
import { smtpStub } from "./smtp-stub.ts";
import {
  callHeaders,
  noCloseOutRequired,
  PASSWORD,
  readyToSchedule,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

// Full export (#1466, Import, export and restore rules 29 and 30), against the
// real app with the app's own database role. Packages are unpacked with
// `unzip`. Invented data: Example Foods Ltd and its people.

const PART = 65_536;
const PUBLIC_URL = "https://hum.example.test";

async function call(
  h: SyncHarness,
  app: { request: SyncHarness["app"]["request"] },
  token: string | null,
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<Response> {
  return app.request(`http://hum.test${path}`, {
    method,
    headers: callHeaders({ ...(token ? h.bearer(token) : {}), ...headers }),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function pageOf(h: SyncHarness, token: string): Promise<FullExportPage> {
  const res = await call(h, h.app, token, "GET", "/api/full-exports");
  assert.equal(res.status, 200);
  return (await res.json()) as FullExportPage;
}

/** Asks for the export that follows `after`, and answers with the page. */
async function start(
  h: SyncHarness,
  token: string,
  after: string | null,
): Promise<FullExportPage> {
  const res = await call(h, h.app, token, "POST", "/api/full-exports", {
    site_id: null,
    after,
  });
  assert.equal(res.status, 202);
  return (await res.json()) as FullExportPage;
}

/** Starts a new export from the page as it is now, and waits for its end. */
async function make(h: SyncHarness, token: string): Promise<FullExportPage> {
  await start(h, token, (await pageOf(h, token)).latest?.id ?? null);
  await h.fullExports.idle();
  return pageOf(h, token);
}

async function downloaded(h: SyncHarness, token: string, id: string) {
  const res = await call(
    h,
    h.app,
    token,
    "GET",
    `/api/full-exports/${id}/file`,
  );
  assert.equal(res.status, 200);
  const bytes = new Uint8Array(await res.arrayBuffer());
  return { res, bytes };
}

/** Bytes stored in parts, as phones and browsers upload them. */
function parts(bytes: Buffer) {
  const list = [];
  for (let from = 0; from < bytes.length; from += PART)
    list.push(bytes.subarray(from, from + PART));
  return list;
}

/** A stored file's digest: the hash of its pieces' hashes. */
const digest = (bytes: Buffer) =>
  sha256(Buffer.concat(parts(bytes).map((p) => Buffer.from(sha256(p), "hex"))));

/** One CSV record, with every cell quoted as RFC 4180 has it. */
const csvLine = (cells: readonly string[]) =>
  cells.map((cell) => `"${cell.replaceAll('"', '""')}"`).join(",");

/** Cells a careless reader or writer of CSV and JSON would break. */
const AWKWARD = 'Said "stop",\nthen left – Überholung 泵';

/** What a program asks for: a cell a spreadsheet would run, with a title of its own. */
const RAISED = '=Pump "loud", at the outfeed. Worse since 07:40';
const DIRECT = "Oil under the gearbox";

/** Imports invented files the way the web app does: a preview, then its digest. */
async function importCsv(
  h: SyncHarness,
  token: string,
  site: string,
  kind: ImportKind,
  file_name: string,
  heads: readonly (readonly [string, ImportField | null])[],
  rows: readonly (readonly string[])[],
): Promise<{ preview: ImportPreview; report: ImportReport }> {
  const send = {
    file_name,
    file: Buffer.from(
      [heads.map(([head]) => head), ...rows].map(csvLine).join("\r\n"),
    ).toString("base64"),
    mapping: { kind, columns: heads.map(([, field]) => field), identify: 0 },
  };
  return importFiles(h, token, site, send);
}

async function importFiles(
  h: SyncHarness,
  token: string,
  site: string,
  send: Record<string, unknown>,
) {
  const at = `/api/sites/${site}/imports`;
  const answers = takingSuggestions(async (body) => {
    const seen = await call(h, h.app, token, "POST", `${at}/preview`, body);
    return { status: seen.status, body: await seen.json() };
  });
  const seen = await answers.preview(send);
  assert.equal(seen.status, 200, JSON.stringify(seen.body));
  const preview = parseImportPreview(seen.body);
  const ran = await call(h, h.app, token, "POST", at, {
    ...answers.sent(send),
    id: randomUUID(),
    digest: preview.digest,
  });
  assert.equal(ran.status, 201);
  return { preview, report: parseImportReport(await ran.json()) };
}

/** Uploads a picture to an asset and makes it the main one, as the web app does. */
async function addMainPhoto(
  h: SyncHarness,
  token: string,
  asset: string,
  bytes: Buffer,
): Promise<string> {
  const version_id = randomUUID();
  const pieces = parts(bytes);
  const made = await call(h, h.app, token, "POST", "/api/documents", {
    owner: { kind: "asset", id: asset },
    title: "Nameplate",
    file: {
      version_id,
      file_name: "nameplate.jpg",
      mime_type: "image/jpeg",
      byte_size: bytes.length,
      part_size: PART,
      part_count: pieces.length,
      digest: digest(bytes),
    },
  });
  assert.equal(made.status, 201);
  for (const [index, piece] of pieces.entries()) {
    const put = await h.app.request(
      `http://hum.test/api/document-versions/${version_id}/parts/${index}`,
      {
        method: "PUT",
        headers: {
          ...h.bearer(token),
          "content-type": "application/octet-stream",
          "x-hum-part-sha256": sha256(piece),
        },
        body: new Uint8Array(piece),
      },
    );
    assert.equal(put.status, 200);
  }
  const chosen = await call(h, h.app, token, "PATCH", `/api/assets/${asset}`, {
    main_photo: { kind: "document_version", id: version_id },
  });
  assert.equal(chosen.status, 200);
  return version_id;
}

/** Sends one change to a site's approval rules, as the web app does. */
async function changeRules(
  h: SyncHarness,
  token: string,
  site: string,
  method: string,
  path: string,
  body?: unknown,
): Promise<ApprovalRulesView> {
  const at = `/api/sites/${site}/approval-rules${path}`;
  const res = await call(h, h.app, token, method, at, body);
  assert.equal(res.status, 200);
  return parseApprovalRules(await res.json());
}

/** Runs `work` while every build waits at its first stored piece, its moment fixed. */
async function whileBuilding<T>(
  h: SyncHarness,
  work: () => Promise<T>,
): Promise<T> {
  const gate = await h.pool.connect();
  try {
    await gate.query("BEGIN");
    await gate.query("LOCK TABLE full_export_part IN SHARE MODE");
    return await work();
  } finally {
    await gate.query("COMMIT");
    gate.release();
    await h.fullExports.idle();
  }
}

/** What each row of `What's in it` should say of a package: its own records, counted. */
function countsIn(made: ReturnType<typeof unpack>): FullExportContents {
  const kept = (...types: string[]) =>
    types
      .flatMap((type) => made.records(type))
      .filter((row) => row.deleted_at === null).length;
  const stored = (type: string) =>
    made.records(type).filter((row) => row.verified_at !== null);
  return {
    people: kept("person", "site_crew"),
    assets: kept("asset", "location"),
    work: kept("work_order", "request"),
    pms: kept("pm"),
    parts: kept("part", "purchase_order", "purchase_allocated_order"),
    files:
      stored("media").filter((row) => row.purged_at === null).length +
      stored("document_version").length +
      made.records("equipment_flag_photo").length,
    audit: made.records("audit_entry").length,
  };
}

/** Compares a table with its records, column by column in key order, and answers with them. */
async function sameAsStored(
  h: SyncHarness,
  made: ReturnType<typeof unpack>,
  table: string,
  key = "id",
  /** Columns the package holds more of than the row. */
  but: readonly string[] = [],
) {
  const { rows: columns } = await h.pool.query<{
    name: string;
    type: string;
  }>(
    `SELECT column_name AS name, data_type AS type FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position`,
    [table],
  );
  const { rows: stored } = await h.pool.query<Record<string, string | null>>(
    `SELECT ${columns
      .map(({ name, type }) =>
        type === "timestamp with time zone"
          ? `to_char("${name}" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US') AS "${name}"`
          : type === "ARRAY"
            ? `to_json("${name}")::text AS "${name}"`
            : `"${name}"::text`,
      )
      .join(", ")} FROM "${table}" t ORDER BY t."${key}"`,
  );
  const written = made.records(table);
  assert.equal(written.length, stored.length, table);
  assert.equal(made.about.records[table]?.count, stored.length, table);
  for (const [index, row] of written.entries()) {
    assert.deepEqual(
      Object.keys(row),
      columns.map(({ name }) => name),
    );
    for (const { name, type } of columns) {
      const text = stored[index]?.[name] ?? null;
      const value = row[name];
      const where = `${table}.${name}`;
      if (but.includes(name)) continue;
      if (text === null || value === null) assert.equal(value, text, where);
      else if (type === "jsonb" || type === "ARRAY")
        assert.deepEqual(value, JSON.parse(text), where);
      else if (type === "timestamp with time zone") {
        const [, second, micro = ""] =
          /^(.{19})(?:\.(\d+))?\+00:00$/.exec(value) ?? [];
        assert.equal(`${second}.${micro.padEnd(6, "0")}`, text, where);
      } else assert.equal(String(value), text, where);
    }
  }
  return written;
}

/** Where any of `secrets` turns up in a package: raw, in hex or in base64. */
function foundIn(
  made: ReturnType<typeof unpack>,
  secrets: Record<string, string | Buffer>,
): string[] {
  const forms = Object.entries(secrets).map(([where, secret]) => {
    const raw = Buffer.from(secret);
    const digits = String(secret).replaceAll("-", "");
    const bytes = /^([0-9a-f]{32}|[0-9a-f]{64})$/.test(digits)
      ? Buffer.from(digits, "hex")
      : null;
    return {
      where,
      forms: [
        raw,
        Buffer.from(raw.toString("base64")),
        Buffer.from(raw.toString("hex")),
        ...(bytes
          ? [bytes, Buffer.from(digits), Buffer.from(bytes.toString("base64"))]
          : []),
      ],
    };
  });
  return made.paths.flatMap((file) => {
    const bytes = made.read(file);
    return forms
      .filter((secret) => secret.forms.some((form) => bytes.includes(form)))
      .map(({ where }) => `${where} in ${file}`);
  });
}

/** Rows no service writes here, past their triggers and links. */
async function plant(
  pool: pg.Pool,
  sql: string,
  values: unknown[] = [],
): Promise<void> {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    await db.query(
      "SET LOCAL session_replication_role = replica; SET LOCAL hum.actor = 'test'",
    );
    await db.query(sql, values);
    await db.query("COMMIT");
  } catch (err) {
    await db.query("ROLLBACK");
    throw err;
  } finally {
    db.release();
  }
}

/** What an automation rule and an import leave on the changes they make. */
const namedSources = (personId: string): NamedSource[] => [
  {
    kind: "automation_rule",
    id: "0b6f1c52-7a3e-4d5b-9c21-5f0e8a7d1101",
    name: 'Hot bearing → "inspect"',
    by: { personId, role: { role: "Planner", company: false } },
  },
  {
    kind: "import",
    id: "0b6f1c52-7a3e-4d5b-9c21-5f0e8a7d1102",
    name: "locations, June.csv",
    by: { personId, role: { role: "Admin", company: true } },
  },
];

const madeBy = (e: Record<string, unknown>) => [
  e.source,
  e.source_id,
  e.source_name,
  e.source_by_id,
  e.source_by_name,
  e.source_by_role,
  e.source_by_company_role,
];
const unnamed = [null, null, null, null, null, null];

const ORDINARY_BODY = "Pump body, cast iron: 1.10";

describe("a full export's package", () => {
  let h: SyncHarness;
  let token = "";
  let siteA = "";
  let siteB = "";
  let made: ReturnType<typeof unpack>;
  let page: FullExportPage;
  let zipBytes: Uint8Array;
  let response: Response;
  const ids: Record<string, string> = {};
  const imports: { preview: ImportPreview; report: ImportReport }[] = [];
  let nameplate: Buffer;
  const photo = randomBytes(PART * 2 + 17);
  const manual = randomBytes(PART * 3 + 1);
  const partial = randomBytes(PART * 2);
  const flagPhoto = Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
    randomBytes(302),
  ]);

  /** A credential nothing else holds, by where it was put. */
  const canaries: Record<string, string | Buffer> = {};
  const hex = (name: string) => {
    const value = randomBytes(32).toString("hex");
    canaries[name] = value;
    return value;
  };
  const word = (name: string) => {
    const value = `canary-${randomBytes(12).toString("hex")}`;
    canaries[name] = value;
    return value;
  };

  async function storeMedia(
    kind: "photo" | "recording",
    bytes: Buffer,
    order: string,
    { whole = true } = {},
  ) {
    return withActor(h.pool, h.admin, async (tx) => {
      const pieces = parts(bytes);
      const media = await createRecord(tx, "media", {
        id: randomUUID(),
        site_id: siteA,
        work_order_id: order,
        kind,
        mime_type: kind === "photo" ? "image/jpeg" : "audio/mp4",
        byte_size: bytes.length,
        part_size: PART,
        part_count: pieces.length,
        ...(kind === "recording" ? { duration_ms: 1200 } : {}),
        digest: digest(bytes),
      });
      for (const [part_index, data] of pieces.entries())
        if (whole || part_index === 1)
          await createRecord(tx, "media_part", {
            site_id: siteA,
            media_id: media.id,
            part_index,
            byte_size: data.length,
            sha256: sha256(data),
            data,
          });
      if (whole)
        await updateRecord(tx, "media", media.id, { verified_at: new Date() });
      return media.id;
    });
  }

  before(async () => {
    h = await startSyncHarness();
    const planner = await h.person("Priya Nair");
    ids.planner = planner;
    siteA = (await h.createSite("Dallas Plant 02", [planner], ["Planner"])).id;
    siteB = (await h.createSite("Fort Worth Plant 05", [])).id;
    token = (await h.signIn(h.admin)).token;
    const organisation = (
      await h.pool.query<{ id: string }>("SELECT id::text FROM organisation")
    ).rows[0]?.id as string;

    await withActor(h.pool, h.admin, async (tx) => {
      for (const [name, site] of [
        ["hallA", siteA],
        ["hallB", siteB],
      ] as const)
        ids[name] = (
          await createRecord(tx, "location", {
            site_id: site,
            name: `Hall ${name}`,
            code: name.toUpperCase(),
          })
        ).id;
      ids.pump = (
        await createRecord(tx, "asset", {
          site_id: siteA,
          location_id: ids.hallA,
          name: '=HYPERLINK("https://example.test","Pump")',
          code: "PMP-1",
          make: "Müller, Söhne",
          model: 'A "quoted"\nname 泵 🛠',
          serial_number: null,
        })
      ).id;
      await createRecord(tx, "asset", {
        site_id: siteB,
        location_id: ids.hallB,
        name: "Oven",
        code: "OVN-1",
      });
      ids.order = (
        await createRecord(tx, "work_order", {
          site_id: siteA,
          location_id: ids.hallA,
          asset_id: ids.pump,
          title: "+1 leaking seal",
          work_type: "corrective",
          urgency: "normal",
          priority: 3,
          estimated_hours: "1.50",
          target_from: new Date(),
          finish_by: new Date(),
        })
      ).id;
      for (const [name, estimated_cost] of [
        ["free", "0"],
        ["dearest", "9999999999.99"],
      ] as const)
        ids[name] = (
          await createRecord(tx, "work_order", {
            site_id: siteA,
            location_id: ids.hallA,
            title: `The ${name} job`,
            work_type: "corrective",
            urgency: "normal",
            priority: 3,
            target_from: new Date(),
            finish_by: new Date(),
            estimated_cost,
          })
        ).id;
      ids.part = (
        await createRecord(tx, "part", {
          organisation_id: organisation,
          name: "-Seal kit",
          stock_unit: "each",
        })
      ).id;
      ids.document = (
        await createRecord(tx, "document", {
          id: randomUUID(),
          organisation_id: organisation,
          site_id: siteA,
          asset_id: ids.pump,
          title: "Pump manual",
        })
      ).id;
      const pieces = parts(manual);
      ids.version = (
        await createRecord(tx, "document_version", {
          id: randomUUID(),
          organisation_id: organisation,
          site_id: siteA,
          document_id: ids.document,
          file_name: "../../etc/manual.PDF",
          mime_type: "application/pdf",
          byte_size: manual.length,
          part_size: PART,
          part_count: pieces.length,
          digest: digest(manual),
        })
      ).id;
      for (const [part_index, data] of pieces.entries())
        await createRecord(tx, "document_part", {
          organisation_id: organisation,
          site_id: siteA,
          version_id: ids.version,
          part_index,
          byte_size: data.length,
          sha256: sha256(data),
          data,
        });
      await updateRecord(tx, "document_version", ids.version, {
        verified_at: new Date(),
        number: 1,
      });
      ids.flagPhoto = (
        await createRecord(tx, "equipment_flag_photo", {
          site_id: siteA,
          data: flagPhoto.toString("base64"),
        })
      ).id;
    });
    ids.photo = await storeMedia("photo", photo, ids.order as string);
    ids.partial = await storeMedia("photo", partial, ids.order as string, {
      whole: false,
    });
    ids.recording = await storeMedia(
      "recording",
      randomBytes(900),
      ids.order as string,
    );
    // An admin deletes a recording: its row stays and its bytes go.
    await withActor(h.pool, h.admin, async (tx) => {
      await updateRecord(tx, "media", ids.recording as string, {
        purged_at: new Date(),
        purge_reason: "deleted",
      });
      await tx.client.query(
        "UPDATE media_part SET data = NULL WHERE media_id = $1",
        [ids.recording],
      );
      await removeRecord(tx, "media", ids.recording as string);
    });

    // Exact numbers no double holds, and a time to the microsecond.
    await plant(
      h.pool,
      `INSERT INTO part_site_cost (site_id, part_id, currency, stock_value, average_cost, created_at)
       VALUES ($1, $2, 'EUR', 900719925474.0990, 0.1, '2026-03-04T05:06:07.123456Z')`,
      [siteA, ids.part],
    );

    // Every credential Hum keeps, each with a value of its own.
    await withActor(h.pool, h.admin, (tx) =>
      tx.client.query(
        `UPDATE login SET password_hash = $1, link_hash = $2, link_kind = 'reset',
           link_expires_at = now() + interval '1 day' WHERE person_id = $3`,
        [
          `scrypt$${word("login.password_hash")}`,
          hex("login.link_hash"),
          h.admin,
        ],
      ),
    );
    canaries["auth_session.token"] = token;
    const session = await h.pool.query<{ id: string; token_hash: string }>(
      "SELECT id, token_hash FROM auth_session LIMIT 1",
    );
    canaries["auth_session.token_hash"] = session.rows[0]?.token_hash as string;
    canaries["sync_epoch.id"] = (
      await h.pool.query<{ id: string }>("SELECT id::text FROM sync_epoch")
    ).rows[0]?.id as string;
    ids.agent = randomUUID();
    await plant(
      h.pool,
      `INSERT INTO person (id, organisation_id, name) VALUES ($1, $2, 'Line agent')`,
      [ids.agent, organisation],
    );
    await plant(
      h.pool,
      "INSERT INTO agent (id, organisation_id) VALUES ($1, $2)",
      [ids.agent, organisation],
    );
    await plant(
      h.pool,
      "INSERT INTO agent_key (organisation_id, agent_id, key_hash, last_four) VALUES ($1, $2, $3, 'Q7X2')",
      [organisation, ids.agent, hex("agent_key.key_hash")],
    );
    await plant(
      h.pool,
      `INSERT INTO agent_grant (site_id, agent_id, action) VALUES ($1, $2, 'planWorkOrders')`,
      [siteA, ids.agent],
    );
    await plant(
      h.pool,
      `INSERT INTO site_ai_setting (site_id, mode, slot_mode, profile_id, profile_label, secret, secret_last4)
       VALUES ($1, 'own_key', 'own_key', 'own-model', 'Own model', $2, $3)`,
      [siteA, word("site_ai_setting.secret"), "zq9%"],
    );
    canaries["site_ai_setting.secret_last4"] = "zq9%";
    await plant(
      h.pool,
      `INSERT INTO site_mail_setting (site_id, host, port, security, username, password_ciphertext, password_generation, from_name, from_address)
       VALUES ($1, 'smtp.example.test', 587, 'starttls', 'mailer', $2, 1, 'Example Foods', 'maintenance@example.test')`,
      [siteA, word("site_mail_setting.password_ciphertext")],
    );
    await plant(
      h.pool,
      `INSERT INTO mail_queue (delivery_id, setting_id, payload_ciphertext, link_hash)
       VALUES (gen_random_uuid(), gen_random_uuid(), $1, $2)`,
      [word("mail_queue.payload_ciphertext"), hex("mail_queue.link_hash")],
    );
    const sealedKey = randomBytes(65).toString("base64url");
    canaries["push_device.sealed_key"] = sealedKey;
    await plant(
      h.pool,
      `INSERT INTO push_device (organisation_id, person_id, auth_session_id, platform, token, sealed_key)
       VALUES ($1, $2, $3, 'ios', $4, $5)`,
      [
        organisation,
        h.admin,
        session.rows[0]?.id,
        word("push_device.token"),
        sealedKey,
      ],
    );
    await plant(
      h.pool,
      `INSERT INTO request (id, site_id, location_id, description, state, token_hash, device_hash, ip_hash)
       VALUES ($1, $2, $3, 'Water on the floor', 'sent', $4, $5, $6)`,
      [
        randomUUID(),
        siteA,
        ids.hallA,
        hex("request.token_hash"),
        hex("request.device_hash"),
        hex("request.ip_hash"),
      ],
    );
    await plant(
      h.pool,
      `INSERT INTO sign_in_failure (organisation_id, email, reason) VALUES ($1, $2, 'wrong_details')`,
      [organisation, word("sign_in_failure.email of nobody")],
    );

    // Copies an older Hum could have written before it knew a column was
    // secret: unredacted in the audit trail, and nested in other JSON.
    const entry = (table: string, before: unknown, value: unknown) =>
      plant(
        h.pool,
        `INSERT INTO audit_entry (organisation_id, site_id, table_name, record_id, action,
           before_value, after_value, sync_seq, created_at, created_by, actor_name)
         VALUES ($1, $2, $3, gen_random_uuid(), 'update', $4, $5, 1, now(), $6, 'Ada Admin')`,
        [
          organisation,
          // The trail shows an Admin webhook changes column by column, and in a
          // test refuses one no Hum wrote. Site A's trail is read below.
          table === "webhook" ? siteB : siteA,
          table,
          JSON.stringify(before),
          JSON.stringify(value),
          h.admin,
        ],
      );
    for (const [table, { withheld = {} }] of Object.entries(EXPORT_RECORDS))
      for (const column of Object.keys(withheld))
        await entry(
          table,
          {
            id: "x",
            note: "kept",
            [column]: word(`audit before ${table}.${column}`),
          },
          {
            id: "x",
            note: "kept",
            deep: [{ [column]: word(`audit nested ${table}.${column}`) }, 1.1],
          },
        );
    await entry(
      "auth_session",
      {
        token_hash: hex("audit before auth_session"),
        device_id: word("audit session device"),
      },
      { token_hash: hex("audit after auth_session") },
    );
    await entry("push_device", null, { token: word("audit push_device") });
    await entry("sign_in_failure", null, {
      person_id: null,
      email: word("audit sign_in_failure.email"),
    });
    await plant(
      h.pool,
      `INSERT INTO sync_change (change_id, site_id, device_id, person_id, table_name, record_id, outcome, response, payload)
       VALUES ('c-1', $1, 'phone-1', $2, 'request', gen_random_uuid(), 'refused', $3, $4)`,
      [
        siteA,
        h.admin,
        JSON.stringify({ record: { ip_hash: hex("sync_change.response") } }),
        JSON.stringify({
          fields: { token_hash: hex("sync_change.payload"), n: 0.1 },
        }),
      ],
    );
    await plant(
      h.pool,
      `INSERT INTO sync_conflict (site_id, table_name, record_id, field, base_value, server_value, client_value,
         base_field_version, server_field_version, server_updated_by, client_person_id, client_device_id, change_id)
       VALUES ($1, 'request', gen_random_uuid(), 'token_hash', $2, $3, '"[redacted]"', 1, 2, $4, $4, 'phone-1', 'c-1')`,
      [
        siteA,
        JSON.stringify(hex("sync_conflict.base_value")),
        JSON.stringify(hex("sync_conflict.server_value")),
        h.admin,
      ],
    );
    // A key's receipt and the list it is paging (#1456), left out whole.
    await plant(
      h.pool,
      `INSERT INTO api_request (agent_id, request_id, content_hash, status, headers, body)
       VALUES ($1, $2, decode($3, 'hex'), 200, $4, $5)`,
      [
        ids.agent,
        word("api_request.request_id"),
        hex("api_request.content_hash"),
        JSON.stringify({ location: word("api_request.headers") }),
        Buffer.from(JSON.stringify({ name: word("api_request.body") })),
      ],
    );
    await plant(
      h.pool,
      `INSERT INTO api_page (agent_id, id, list_hash, items)
       VALUES ($1, $2, decode($3, 'hex'), $4)`,
      [
        ids.agent,
        word("api_page.id"),
        hex("api_page.list_hash"),
        JSON.stringify([word("api_page.items")]),
      ],
    );
    await entry("asset", null, { body: ORDINARY_BODY });
    // An estimate a planner sets, as the web app sends it (#1610).
    const plannerToken = (await h.signIn(planner)).token;
    const order = await call(
      h,
      h.app,
      plannerToken,
      "POST",
      `/api/sites/${siteA}/work-orders`,
      {
        title: "Replace the pump seal",
        asset_id: ids.pump,
        location_id: null,
        work_type: "corrective",
        urgency: "normal",
      },
    );
    assert.equal(order.status, 201);
    ids.priced = (
      (await order.json()) as { work_order: { id: string } }
    ).work_order.id;
    for (const estimated_cost of [9999999999.99, 438.27]) {
      const saved = await call(
        h,
        h.app,
        plannerToken,
        "PATCH",
        `/api/work-orders/${ids.priced}`,
        { estimated_cost },
      );
      assert.equal(saved.status, 200);
    }
    // A real integration and the key it was issued, which makes one change (#1464).
    const joined = await call(h, h.app, token, "POST", "/api/agents", {
      kind: "integration",
      name: "Line gateway",
      acts_for_id: null,
      sites: [{ site_id: siteA, roles: ["Planner"] }],
      company_role: null,
    } satisfies AddAgentRequest);
    assert.equal(joined.status, 201);
    const issued = parseAgentWithKey(await joined.json());
    ids.gateway = issued.agent.id;
    const key = issued.key.key;
    const random = key.slice(AGENT_KEY_PREFIX.length);
    canaries["integration key"] = key;
    canaries["integration key's secret part"] = random;
    canaries["integration key's secret bytes"] = Buffer.from(
      random,
      "base64url",
    );
    canaries["integration key's hash"] = (
      await h.pool.query<{ key_hash: string }>(
        "SELECT key_hash FROM agent_key WHERE agent_id = $1",
        [ids.gateway],
      )
    ).rows[0]?.key_hash as string;
    const granted = await call(
      h,
      h.app,
      token,
      "PUT",
      `/api/agents/${ids.gateway}/grants`,
      { site_id: siteA, action: "editAssetsAndLocations", on: true },
    );
    assert.equal(granted.status, 200);
    const changed = await call(
      h,
      h.app,
      key,
      "POST",
      `/api/sites/${siteA}/locations`,
      { name: "Bay 7", parent_id: null, reason: "Added to the line map" },
    );
    assert.equal(changed.status, 200);
    const receipt = (
      await h.pool.query<{ request_id: string; content_hash: Buffer }>(
        "SELECT request_id::text, content_hash FROM api_request WHERE agent_id = $1",
        [ids.gateway],
      )
    ).rows[0];
    canaries["the change's request ID"] = receipt?.request_id as string;
    canaries["the change's receipt"] = receipt?.content_hash.toString(
      "hex",
    ) as string;
    // Its meter readings (#1472): one a person confirms, one saved under its
    // grant and one still waiting.
    const meterMade = await call(
      h,
      h.app,
      plannerToken,
      "POST",
      `/api/sites/${siteA}/assets/${ids.pump}/meters`,
      {
        name: "Run hours",
        kind: "hours",
        unit: "hr",
        starting_reading: {
          id: randomUUID(),
          value: 1000,
          source: "typed",
          recorded_at: new Date(Date.now() - 86_400_000).toISOString(),
        },
      },
    );
    assert.equal(meterMade.status, 200);
    ids.meter = (
      (await meterMade.json()) as { meter: { id: string } }
    ).meter.id;
    const readBy = (value: number, minutesAgo: number) =>
      call(
        h,
        h.app,
        key,
        "POST",
        `/api/sites/${siteA}/meters/${ids.meter}/readings`,
        {
          value,
          recorded_at: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
          reason: "Read from the line controller",
        },
      );
    const proposed = async (res: Response) => {
      assert.equal(res.status, 202);
      return ((await res.json()) as { proposal: { id: string } }).proposal.id;
    };
    ids.confirmedReading = await proposed(await readBy(1010, 30));
    const asWeb = { [AGENT_WRITES_HEADER]: agentWrites.join(",") };
    const shown = await call(
      h,
      h.app,
      plannerToken,
      "GET",
      `/api/agent-proposals/${ids.confirmedReading}`,
      undefined,
      asWeb,
    );
    assert.equal(shown.status, 200);
    const { proposal } = (await shown.json()) as { proposal: { seen: string } };
    const confirmed = await call(
      h,
      h.app,
      plannerToken,
      "POST",
      `/api/agent-proposals/${ids.confirmedReading}/confirm`,
      { seen: proposal.seen },
      asWeb,
    );
    assert.equal(confirmed.status, 200);
    await services(
      h.appPool,
      undefined,
      undefined,
      () => Date.now() + REVIEW_UNDO_GRACE_MS + 1,
    ).agentProposals.finalizeDue();
    ids.waitingReading = await proposed(await readBy(1015, 20));
    const readingGrant = await call(
      h,
      h.app,
      token,
      "PUT",
      `/api/agents/${ids.gateway}/grants`,
      { site_id: siteA, action: "recordMeterReading", on: true },
    );
    assert.equal(readingGrant.status, 200);
    assert.ok((await readBy(1020, 10)).ok);
    // Its requests (#1475): one a person confirms, one sent under its grant and
    // one still waiting. A planner approves the first as it is and the second
    // with a title of their own.
    const raise = (description: string) =>
      call(h, h.app, key, "POST", `/api/sites/${siteA}/requests`, {
        asset_id: ids.pump,
        description,
        reason: "Vibration over its limit",
      });
    ids.confirmedRequest = await proposed(await raise(RAISED));
    const sent = await call(
      h,
      h.app,
      plannerToken,
      "POST",
      `/api/agent-proposals/${ids.confirmedRequest}/confirm`,
      { seen: {} },
      asWeb,
    );
    assert.equal(sent.status, 200);
    ids.waitingRequest = await proposed(await raise("Guard rattles"));
    const requestGrant = await call(
      h,
      h.app,
      token,
      "PUT",
      `/api/agents/${ids.gateway}/grants`,
      { site_id: siteA, action: "sendAppRequest", on: true },
    );
    assert.equal(requestGrant.status, 200);
    const directly = await raise(DIRECT);
    assert.equal(directly.status, 200);
    ids.directRequest = (
      (await directly.json()) as { written: { record_id: string } }
    ).written.record_id;
    const { rows: hashes } = await h.pool.query<{ token_hash: string }>(
      "SELECT token_hash FROM request WHERE id = ANY($1::uuid[])",
      [[ids.confirmedRequest, ids.directRequest]],
    );
    assert.equal(hashes.length, 2);
    for (const [i, { token_hash }] of hashes.entries())
      canaries[`a program's request.token_hash ${i}`] = token_hash;
    for (const [order, request, title] of [
      ["quotedOrder", ids.confirmedRequest, titleFromRequest(RAISED)],
      ["retitledOrder", ids.directRequest, titleFromRequest(DIRECT)],
    ] as const) {
      ids[order] = randomUUID();
      const approved = await call(
        h,
        h.app,
        plannerToken,
        "POST",
        `/api/requests/${request}/decision`,
        {
          kind: "approve",
          work_order_id: ids[order],
          title,
          work_type: "corrective",
          urgency: "normal",
        },
      );
      assert.equal(approved.status, 200);
    }
    const retitled = await call(
      h,
      h.app,
      plannerToken,
      "PATCH",
      `/api/work-orders/${ids.retitledOrder}`,
      { title: "Swap the gearbox seal" },
    );
    assert.equal(retitled.status, 200);
    for (const source of namedSources(planner))
      await withActor(h.pool, h.admin, async (tx) => {
        await setAuditContext(tx, { source });
        await updateRecord(tx, "location", ids.hallA as string, {
          name: `Hall by ${source.kind}`,
        });
      });

    // An event's own copy of what changed (#1454).
    await plant(
      h.pool,
      `INSERT INTO hum_event (organisation_id, site_id, kind, record_table, record_id, actor, source, made_at, changes)
       VALUES ($1, $2, 'agent_key_changed', 'agent_key', gen_random_uuid(), $3, 'person', '2026-12-01T00:00:00.123456Z', $4)`,
      [
        organisation,
        siteA,
        h.admin,
        JSON.stringify([
          {
            table: "agent_key",
            fields: {
              key_hash: { before: null, after: hex("hum_event.changes") },
              revoked_at: { before: null, after: "2026-12-01T00:00:00Z" },
            },
          },
        ]),
      ],
    );
    await plant(h.pool, "UPDATE asset SET field_values = $2 WHERE id = $1", [
      ids.pump,
      JSON.stringify({ power: 7.5, secret: word("asset.field_values") }),
    ]);

    // Four files an Admin imports, the second of each kind sent after a change (#1471).
    const locationHeads = [
      ["ID", null],
      ["Name", "name"],
      ["Under", "parent"],
      ['Old "note", ø\nline 2', null],
    ] as const;
    const bad = ["L3", 'Crane, "Øst"', "Nowhere", AWKWARD];
    const assetHeads = [
      ["ID", null],
      ["Name", "name"],
      ["Place", "location"],
      ["Make", "make"],
      ["Remark", null],
    ] as const;
    const badAsset = [
      "A2",
      'Fan, "großer"',
      "No such hall",
      "Ødegård",
      AWKWARD,
    ];
    for (const [kind, name, heads, rows] of [
      [
        "location",
        'places, "June" – ø.csv',
        locationHeads,
        [
          ["L1", 'Kiln Hall, "Süd"', "", AWKWARD],
          ["L2", "Coil Bay", "L1", ""],
          bad,
        ],
      ],
      [
        "location",
        "places, July.csv",
        locationHeads,
        [
          ["L1", 'Kiln Hall, "Süd"', "", ""],
          ["L2", "Coil Bay renamed", "L1", ""],
          ["L4", "Dock Ä", "L1", ""],
          bad,
        ],
      ],
      [
        "asset",
        "machines.csv",
        assetHeads,
        [["A1", 'Mixer, "Größe 2"', "L2", "Müller, Söhne", AWKWARD], badAsset],
      ],
      [
        "asset",
        "machines, July.csv",
        assetHeads,
        [
          ["A1", 'Mixer, "Größe 2"', "L2", "Müller, Söhne", ""],
          ["A3", "Conveyor", "L4", "", ""],
          badAsset,
        ],
      ],
    ] as const)
      imports.push(await importCsv(h, token, siteB, kind, name, heads, rows));
    ids.mixer = imports[2]?.report.outcomes[0]?.record_id as string;
    nameplate = await sharp({
      create: { width: 48, height: 32, channels: 3, background: "#3a6ea5" },
    })
      .jpeg()
      .toBuffer();
    ids.nameplate = await addMainPhoto(h, token, ids.mixer, nameplate);

    // Approval rules at one site: two on, one off and one removed (#1476).
    await changeRules(h, token, siteA, "PATCH", "", { on: true });
    const rule: Omit<ApprovalRuleInput, "name"> = {
      work_type: null,
      cost_over: null,
      location_id: null,
      asset_id: null,
      approver_person_id: planner,
      approver_role: null,
      backup_person_id: h.admin,
      forbid_own_request: false,
    };
    const added: Record<string, ApprovalRuleInput> = {
      limit: {
        ...rule,
        name: 'Big jobs, "größer" than most',
        cost_over: 2500.5,
        location_id: ids.hallA as string,
      },
      role: {
        ...rule,
        name: "Pump work",
        work_type: "safety",
        asset_id: ids.pump as string,
        approver_person_id: null,
        approver_role: "Manager",
        backup_person_id: planner,
        forbid_own_request: true,
      },
      off: { ...rule, name: "Dearest jobs", cost_over: 9999999999.99 },
      gone: { ...rule, name: "No longer used" },
    };
    for (const [key, body] of Object.entries(added)) {
      ids[key] = randomUUID();
      const sent = { ...body, id: ids[key] };
      await changeRules(h, token, siteA, "POST", "", sent);
    }
    const { limit, role, off, gone } = ids;
    await changeRules(h, token, siteA, "PUT", "/order", {
      from: [limit, role, off, gone],
      to: [role, gone, limit, off],
    });
    await changeRules(h, token, siteA, "PATCH", `/${off}`, { enabled: false });
    await changeRules(h, token, siteA, "DELETE", `/${gone}`);

    page = await make(h, token);
    assert.equal(page.latest?.state, "ready");
    ({ res: response, bytes: zipBytes } = await downloaded(
      h,
      token,
      page.latest?.id as string,
    ));
    made = unpack(zipBytes);
  });
  after(async () => {
    made?.remove();
    await h?.close();
  });

  it("downloads as one ZIP that names itself and is never cached", () => {
    assert.equal(response.headers.get("content-type"), "application/zip");
    assert.equal(
      response.headers.get("content-length"),
      String(zipBytes.length),
    );
    assert.equal(page.latest?.byte_size, zipBytes.length);
    assert.match(
      response.headers.get("content-disposition") ?? "",
      /^attachment; filename="hum-full-export-\d{4}-\d\d-\d\d\.zip"$/,
    );
    assert.equal(response.headers.get("cache-control"), "no-store");
  });

  it("lists every file with its size and checksum, and every record type with its count", async () => {
    const { about } = made;
    assert.equal(about.format, "hum-full-export");
    assert.equal(about.format_version, 1);
    assert.deepEqual(
      about.hum.migrations,
      fs
        .readdirSync(migrationsDir)
        .filter((name) => name.endsWith(".sql"))
        .sort(),
    );
    assert.equal(about.made_at, page.latest?.snapshot_at);
    assert.equal(about.organisation.name, "Example Foods Ltd");
    assert.deepEqual(about.made_by, { id: h.admin, name: "Ada Admin" });
    assert.deepEqual(
      about.files.map((f) => f.path).sort(),
      made.paths.filter((p) => p !== "about.json"),
    );
    for (const file of about.files) {
      const bytes = made.read(file.path);
      assert.equal(bytes.length, file.bytes, file.path);
      assert.equal(sha256(bytes), file.sha256, file.path);
    }
    assert.deepEqual(
      Object.keys(about.records).sort(),
      Object.keys(EXPORT_RECORDS).sort(),
    );
    for (const [type, { count }] of Object.entries(about.records))
      assert.equal(made.lines(type).length, count, type);
  });

  it("holds each record exactly: reading its rows back gives the stored rows", async () => {
    for (const [type, rule] of Object.entries(EXPORT_RECORDS)) {
      const absent = [
        ...Object.keys(rule.withheld ?? {}),
        ...Object.keys(rule.inFiles ?? {}),
      ];
      // These hold planted credentials on purpose; the next tests read them.
      if (
        ["audit_entry", "sync_change", "sync_conflict", "hum_event"].includes(
          type,
        ) ||
        type === "sign_in_failure"
      )
        continue;
      const stored = await h.pool.query<{ row: string }>(
        `SELECT (to_jsonb(t) - $1::text[])::text AS row FROM "${type}" t ORDER BY 1`,
        [absent],
      );
      const back = await h.pool.query<{ row: string }>(
        `SELECT (to_jsonb(jsonb_populate_record(NULL::"${type}", line::jsonb)) - $1::text[])::text AS row
         FROM unnest($2::text[]) line ORDER BY 1`,
        [absent, made.lines(type)],
      );
      const secret = canaries["asset.field_values"] as string;
      assert.deepEqual(
        back.rows,
        stored.rows.map(({ row }) => ({
          row: row.replace(secret, "[redacted]"),
        })),
        type,
      );
      for (const row of made.records(type))
        for (const column of absent)
          assert.ok(!(column in row), `${type}.${column}`);
    }
    const cost = made.lines("part_site_cost")[0] ?? "";
    assert.match(cost, /"stock_value":"900719925474\.0990"/);
    assert.match(cost, /"average_cost":"0\.1000"/);
    assert.match(cost, /"created_at":"2026-03-04T05:06:07\.123456\+00:00"/);
  });

  it("holds an estimated cost exactly, in its record, its history and the CSV", () => {
    const orders = made.records("work_order");
    for (const [id, stored] of [
      [ids.priced, "438.27"],
      [ids.free, "0"],
      [ids.dearest, "9999999999.99"],
      [ids.order, null],
    ])
      assert.equal(orders.find((o) => o.id === id)?.estimated_cost, stored);
    const changes = made
      .lines("audit_entry")
      .filter(
        (line) =>
          line.includes(`"record_id":"${ids.priced}"`) &&
          line.includes('"action":"update"'),
      );
    assert.deepEqual(
      changes
        .map((line) => JSON.parse(line))
        .map((e) => [
          e.before_value.estimated_cost,
          e.after_value.estimated_cost,
        ]),
      [
        [null, 9999999999.99],
        [9999999999.99, 438.27],
      ],
    );
    assert.match(changes[0] ?? "", /"estimated_cost": 9999999999\.99[,}]/);
    assert.match(changes[1] ?? "", /"estimated_cost": 438\.27[,}]/);

    const [heading = "", ...rows] = made
      .read("csv/work-orders.csv")
      .toString("utf8")
      .split("\r\n");
    assert.match(heading, /"estimated_hours","estimated_cost","scheduled_day"/);
    const place = heading.split(",").indexOf('"estimated_cost"');
    for (const [id, cell] of [
      [ids.priced, "438.27"],
      [ids.free, "0"],
      [ids.dearest, "9999999999.99"],
      [ids.order, ""],
    ] as const) {
      const row = rows.find((text) => text.startsWith(`"${id}"`)) ?? "";
      assert.equal(row.split(",")[place]?.replaceAll('"', ""), cell);
    }
  });

  it("says what made each change: an integration, a rule, an import or a person", async () => {
    const kinds = Object.fromEntries(
      made.records("agent").map((a) => [a.id, a.kind]),
    );
    assert.deepEqual(kinds, {
      [ids.agent as string]: "agent",
      [ids.gateway as string]: "integration",
    });
    const key = made
      .records("agent_key")
      .find((k) => k.agent_id === ids.gateway);
    assert.equal(key?.last_four, canaries["integration key"]?.slice(-4));
    assert.ok(!("key_hash" in key));

    const trail = made.records("audit_entry");
    const bay = trail.find(
      (e) => e.table_name === "location" && e.after_value.name === "Bay 7",
    );
    assert.deepEqual(madeBy(bay), ["integration", ...unnamed]);
    assert.deepEqual(
      [bay.created_by, bay.actor_name],
      [ids.gateway, "Line gateway"],
    );
    const hall = trail.filter(
      (e) => e.record_id === ids.hallA && e.action === "update",
    );
    assert.deepEqual(hall.map(madeBy), [
      [
        "automation_rule",
        "0b6f1c52-7a3e-4d5b-9c21-5f0e8a7d1101",
        'Hot bearing → "inspect"',
        ids.planner,
        "Priya Nair",
        "Planner",
        false,
      ],
      [
        "import",
        "0b6f1c52-7a3e-4d5b-9c21-5f0e8a7d1102",
        "locations, June.csv",
        ids.planner,
        "Priya Nair",
        "Admin",
        true,
      ],
    ]);
    const byHand = trail.find(
      (e) => e.record_id === ids.priced && e.action === "update",
    );
    assert.deepEqual(madeBy(byHand), ["person", ...unnamed]);
  });

  it("holds a program's meter readings as that program's, with the proposals behind them", async () => {
    const readings = (await sameAsStored(h, made, "meter_reading"))
      .filter((r) => r.meter_id === ids.meter)
      .sort((a, b) => Number(a.value) - Number(b.value));
    assert.deepEqual(
      readings.map((r) => [Number(r.value), r.source, r.created_by]),
      [
        [1000, "typed", ids.planner],
        [1010, "api", ids.gateway],
        [1020, "api", ids.gateway],
      ],
    );
    assert.equal(readings[1]?.id, ids.confirmedReading);
    const program = made.records("person").find((p) => p.id === ids.gateway);
    assert.equal(program?.name, "Line gateway");

    const proposals = await sameAsStored(h, made, "agent_proposal");
    assert.deepEqual(
      [ids.confirmedReading, ids.waitingReading].map((id) => {
        const p = proposals.find((row) => row.id === id);
        return [p?.kind, p?.agent_id, p?.meter_id, p?.status, p?.decided_by];
      }),
      [
        ["meter_reading", ids.gateway, ids.meter, "confirmed", ids.planner],
        ["meter_reading", ids.gateway, ids.meter, "waiting", null],
      ],
    );
    assert.equal(made.about.records.agent_proposal?.withheld, undefined);

    const trail = made
      .records("audit_entry")
      .filter((e) => e.table_name === "meter_reading");
    const [confirmed, direct] = readings
      .slice(1)
      .map((r) => trail.find((e) => e.record_id === r.id));
    for (const entry of [confirmed, direct])
      assert.deepEqual(
        [entry?.created_by, entry?.actor_name, entry?.source],
        [ids.gateway, "Line gateway", "integration"],
      );
    assert.equal(confirmed?.grant_actions, null);
    assert.deepEqual(direct?.grant_actions, ["recordMeterReading"]);
  });

  it("holds a program's requests as that program's, with who confirmed one and the grant behind the other", async () => {
    const requests = made.records("request");
    const raised = [ids.confirmedRequest, ids.directRequest].map((id) =>
      requests.find((r) => r.id === id),
    );
    assert.deepEqual(
      raised.map((r) => [r?.description, r?.created_by, r?.work_order_id]),
      [
        [RAISED, ids.gateway, ids.quotedOrder],
        [DIRECT, ids.gateway, ids.retitledOrder],
      ],
    );
    for (const request of raised)
      for (const column of [
        "token_hash",
        "device_hash",
        "ip_hash",
        "raised_by",
      ])
        assert.ok(request && !(column in request), column);
    assert.ok(!requests.some((r) => r.id === ids.waitingRequest));
    const named = (type: string, id: string | undefined) =>
      made.records(type).find((row) => row.id === id);
    assert.equal(named("person", ids.gateway)?.name, "Line gateway");
    assert.equal(named("agent", ids.gateway)?.kind, "integration");

    const proposals = (await sameAsStored(h, made, "agent_proposal")).filter(
      (p) => p.kind === "request_create",
    );
    assert.equal(proposals.length, 2, "none for the one sent under a grant");
    assert.deepEqual(
      [ids.confirmedRequest, ids.waitingRequest].map((id) => {
        const p = proposals.find((row) => row.id === id);
        return [p?.agent_id, p?.status, p?.decided_by, p?.request_id];
      }),
      [
        [ids.gateway, "confirmed", ids.planner, ids.confirmedRequest],
        [ids.gateway, "waiting", null, null],
      ],
    );

    const trail = made.records("audit_entry");
    for (const [id, grants] of [
      [ids.confirmedRequest, null],
      [ids.directRequest, ["sendAppRequest"]],
    ] as const) {
      const entry = trail.find(
        (e) =>
          e.table_name === "request" &&
          e.record_id === id &&
          e.action === "create",
      );
      assert.deepEqual(
        [
          entry?.created_by,
          entry?.actor_name,
          entry?.source,
          entry?.grant_actions,
        ],
        [ids.gateway, "Line gateway", "integration", grants],
      );
    }

    // The exact words, credited nowhere in the records.
    const orders = made.records("work_order");
    assert.deepEqual(
      [ids.quotedOrder, ids.retitledOrder].map((id) => {
        const order = orders.find((o) => o.id === id);
        return [order?.title, order?.description];
      }),
      [
        [titleFromRequest(RAISED), RAISED],
        ["Swap the gearbox seal", DIRECT],
      ],
    );
  });

  it("names the program after its words in the work orders' CSV, and nobody after a person's", () => {
    const rows = made
      .read("csv/work-orders.csv")
      .toString("utf8")
      .split("\r\n");
    assert.match(
      rows[0] ?? "",
      /^\uFEFF"id","site","code","title","description","work_type",/,
    );
    const siteCode = made.records("site").find((r) => r.id === siteA)?.code;
    const cells = (id: string | undefined) => {
      const { code } = made.records("work_order").find((o) => o.id === id);
      const start = `"${id}","${siteCode}","${code}",`;
      const row = rows.find((text) => text.startsWith(start)) ?? "";
      return row.slice(start.length, row.indexOf(',"corrective",'));
    };
    assert.equal(
      cells(ids.quotedOrder),
      `"'=Pump ""loud"", at the outfeed. · by Integration Line gateway","'=Pump ""loud"", at the outfeed. Worse since 07:40 · by Integration Line gateway"`,
    );
    assert.equal(
      cells(ids.retitledOrder),
      '"Swap the gearbox seal","Oil under the gearbox · by Integration Line gateway"',
    );
    assert.equal(cells(ids.priced), '"Replace the pump seal",""');
  });

  it("holds each import whole, column by column, with what became of every row", async () => {
    assert.deepEqual(
      imports.map(({ report }) => report.counts),
      [
        {
          new: 2,
          refreshed: 0,
          no_change: 0,
          skipped: 0,
          left_out: 0,
          error: 1,
        },
        {
          new: 1,
          refreshed: 1,
          no_change: 1,
          skipped: 0,
          left_out: 0,
          error: 1,
        },
        {
          new: 1,
          refreshed: 0,
          no_change: 0,
          skipped: 0,
          left_out: 0,
          error: 1,
        },
        {
          new: 1,
          refreshed: 0,
          no_change: 1,
          skipped: 0,
          left_out: 0,
          error: 1,
        },
      ],
    );
    for (const [table, rows] of [
      ["import_batch", 4],
      ["import_batch_row", 12],
    ] as const) {
      const written = await sameAsStored(h, made, table);
      assert.equal(written.length, rows, table);
    }
    const refreshed = await sameAsStored(
      h,
      made,
      "import_batch_refresh",
      "record_id",
    );
    assert.equal(refreshed.length, 1);
    const batches = new Map(
      made.records("import_batch").map((b) => [b.id, b] as const),
    );
    for (const { preview, report } of imports) {
      const batch = batches.get(report.id);
      assert.match(preview.digest, /^[0-9a-f]{64}$/);
      assert.equal(batch?.digest, preview.digest);
      assert.equal(batch?.file_name, report.file_name);
    }
    assert.deepEqual(batches.get(imports[0]?.report.id)?.headers, [
      "ID",
      "Name",
      "Under",
      'Old "note", ø\nline 2',
    ]);
    assert.deepEqual(batches.get(imports[0]?.report.id)?.columns, [
      null,
      "name",
      "parent",
      null,
    ]);
    const errors = made
      .records("import_batch_row")
      .filter((r) => r.batch_id === imports[0]?.report.id && r.cells);
    assert.deepEqual(
      errors.map((r) => [
        r.source_id,
        r.name,
        r.rows.length,
        r.reason,
        r.cells,
      ]),
      [
        [
          "L3",
          'Crane, "Øst"',
          1,
          { code: "unknown", field: "parent", value: "Nowhere" },
          [["L3", 'Crane, "Øst"', "Nowhere", AWKWARD]],
        ],
      ],
    );
    assert.ok(made.about.hum.migrations.includes("0166_import_batches.sql"));
  });

  it("links what an import made to it: the record, its copy, its history and its photo", async () => {
    const batches = new Map(
      made.records("import_batch").map((b) => [b.id, b] as const),
    );
    const trail = made
      .records("audit_entry")
      .filter((e) => batches.has(e.source_id));
    const own = made
      .records("audit_entry")
      .filter((e) => e.table_name === "import_batch");
    assert.equal(own.length, 4);
    for (const e of [...trail, ...own]) {
      const batch = batches.get(e.source_id);
      assert.deepEqual(
        [e.source, e.source_name, e.source_by_id, e.created_by],
        ["import", batch?.file_name, h.admin, h.admin],
      );
    }
    for (const e of own) {
      assert.equal(e.record_id, e.source_id);
      assert.equal(e.after_value.digest, batches.get(e.record_id)?.digest);
    }
    const fresh = made
      .records("import_batch_row")
      .filter((r) => r.result === "new");
    assert.equal(fresh.length, 5);
    const refreshed = made
      .records("import_batch_row")
      .filter((r) => r.result === "refreshed");
    const [before] = made.records("import_batch_refresh");
    assert.deepEqual(
      [before?.record_id, before?.batch_id, before?.before],
      [refreshed[0]?.record_id, refreshed[0]?.batch_id, { name: "Coil Bay" }],
    );
    for (const row of fresh) {
      const later = refreshed.filter((r) => r.record_id === row.record_id);
      const kind = (row.kind ?? batches.get(row.batch_id)?.kind) as ImportKind;
      const record = made.records(kind).find((r) => r.id === row.record_id);
      assert.equal(record?.name, later[0]?.name ?? row.name);
      assert.equal(record?.site_id, siteB);
      assert.ok(
        made.read(`csv/${kind}s.csv`).includes(`\r\n"${row.record_id}",`),
        `${row.name} in csv/${kind}s.csv`,
      );
      assert.deepEqual(
        trail
          .filter((e) => e.record_id === row.record_id)
          .map((e) => [e.table_name, e.action, e.source_id]),
        [
          [kind, "create", row.batch_id],
          ...later.map((r) => [kind, "update", r.batch_id]),
        ],
      );
    }
    assert.equal(trail.length, own.length + fresh.length + refreshed.length);

    const path = `files/documents/${ids.nameplate}.jpg`;
    const listed = made.about.files.find((f) => f.path === path);
    assert.deepEqual(listed, {
      path,
      bytes: nameplate.length,
      sha256: sha256(nameplate),
      record: { type: "document_version", id: ids.nameplate },
    });
    assert.deepEqual(made.read(path), nameplate);
    assert.equal(
      made.records("document_version").find((v) => v.id === ids.nameplate)
        ?.digest,
      digest(nameplate),
    );
    assert.deepEqual(
      made.records("asset").find((a) => a.id === ids.mixer)?.main_photo,
      { kind: "document_version", id: ids.nameplate },
    );
  });

  it("holds a site's approval rules whole: on or off, their order and a removed one", async () => {
    const rules = await sameAsStored(h, made, "approval_rule");
    const byId = new Map(rules.map((r) => [r.id, r] as const));
    assert.deepEqual(
      [ids.role, ids.limit, ids.off, ids.gone].map((id) => {
        const r = byId.get(id);
        return [r?.name, r?.position, r?.cost_over, r?.enabled, r?.site_id];
      }),
      [
        ["Pump work", 1, null, true, siteA],
        ['Big jobs, "größer" than most', 2, "2500.5", true, siteA],
        ["Dearest jobs", 3, "9999999999.99", false, siteA],
        ["No longer used", 2, null, true, siteA],
      ],
    );
    assert.equal(rules.length, 4);
    assert.deepEqual(
      rules.filter((r) => r.deleted_at !== null).map((r) => r.id),
      [ids.gone],
    );
    const limit = byId.get(ids.limit);
    assert.deepEqual(
      [limit?.approver_person_id, limit?.approver_role, limit?.location_id],
      [ids.planner, null, ids.hallA],
    );
    const role = byId.get(ids.role);
    assert.deepEqual(
      [role?.approver_person_id, role?.approver_role, role?.asset_id],
      [null, "Manager", ids.pump],
    );

    const sites = await sameAsStored(h, made, "site");
    assert.ok(sites.some((s) => s.id === siteB));
    for (const { id, approval_rules_on } of sites)
      assert.equal(approval_rules_on, id === siteA, id);
    for (const name of ["0167_approval_rules.sql", "0178_sync_epoch_base.sql"])
      assert.ok(made.about.hum.migrations.includes(name), name);
  });

  it("holds the history of each approval rule, and of the switch", () => {
    const trail = made.records("audit_entry");
    const history = (id: string | undefined) =>
      trail
        .filter((e) => e.table_name === "approval_rule" && e.record_id === id)
        .map((e) => [e.action, e.after_value.position, e.after_value.enabled]);
    assert.deepEqual(history(ids.limit), [
      ["create", 1, true],
      ["update", 3, true],
      ["update", 2, true],
    ]);
    assert.deepEqual(history(ids.role), [
      ["create", 2, true],
      ["update", 1, true],
    ]);
    assert.deepEqual(history(ids.off), [
      ["create", 3, true],
      ["update", 4, true],
      ["update", 4, false],
      ["update", 3, false],
    ]);
    assert.deepEqual(history(ids.gone), [
      ["create", 4, true],
      ["update", 2, true],
      ["remove", 2, true],
    ]);
    assert.deepEqual(
      trail
        .filter(
          (e) =>
            e.table_name === "site" &&
            e.before_value &&
            e.before_value.approval_rules_on !==
              e.after_value.approval_rules_on,
        )
        .map((e) => [e.record_id, e.after_value.approval_rules_on]),
      [[siteA, true]],
    );
  });

  it("holds every site's records, linked by Hum's own ids", () => {
    const assets = made.records("asset");
    assert.deepEqual(
      new Set(assets.map((a) => a.site_id)),
      new Set([siteA, siteB]),
    );
    const locations = new Set(made.records("location").map((l) => l.id));
    assert.ok(assets.every((a) => locations.has(a.location_id)));
  });

  it("holds photos and documents byte for byte, and what has arrived of one still uploading", () => {
    const of = (type: string, id = "") =>
      made.about.files.filter(
        (f) => f.record?.type === type && f.record.id === id,
      );
    assert.deepEqual(
      of("media", ids.photo).map((f) => f.path),
      [`files/photos/${ids.photo}.jpg`],
    );
    assert.deepEqual(made.read(`files/photos/${ids.photo}.jpg`), photo);
    assert.deepEqual(
      of("document_version", ids.version).map((f) => f.path),
      [`files/documents/${ids.version}.pdf`],
    );
    assert.deepEqual(made.read(`files/documents/${ids.version}.pdf`), manual);
    assert.deepEqual(
      made.read(`files/flag-photos/${ids.flagPhoto}.jpg`),
      flagPhoto,
    );
    const [arrived, ...more] = of("media", ids.partial);
    assert.equal(more.length, 0);
    assert.equal(arrived?.record?.part_index, 1);
    assert.deepEqual(
      made.read(arrived?.path ?? ""),
      partial.subarray(PART, PART * 2),
    );
  });

  it("holds a deleted recording as deleted", () => {
    const row = made.records("media").find((m) => m.id === ids.recording);
    assert.equal(row?.purge_reason, "deleted");
    assert.ok(row?.purged_at && row.deleted_at);
    assert.ok(made.about.files.every((f) => f.record?.id !== ids.recording));
    assert.equal(
      made.records("media_part").filter((p) => p.media_id === ids.recording)
        .length,
      1,
    );
  });

  it("never holds a key, secret, password or sign-in session, in any file or copy", async () => {
    assert.ok(Object.keys(canaries).length > 35);
    assert.deepEqual(foundIn(made, canaries), []);
    assert.ok(
      made.read("records/asset.jsonl").includes(Buffer.from('"name":"Oven"')),
    );
    for (const table of Object.keys(made.about.left_out))
      assert.ok(!made.paths.includes(`records/${table}.jsonl`), table);
    assert.match(made.about.left_out.api_request ?? "", /saved answers/);
    assert.match(made.about.left_out.api_page ?? "", /paging/);
    assert.match(made.about.left_out.sync_epoch ?? "", /base_seq/);
    for (const type of Object.keys(EXPORT_RECORDS))
      for (const line of made.lines(type))
        for (const [, name, value] of line.matchAll(
          new RegExp(`"(${SECRET_KEYS.join("|")})": ?("[^"]*"|[^,}]+)`, "g"),
        ))
          assert.ok(
            value === '"[redacted]"' || /^(null|\d+)$/.test(value ?? ""),
            `${type}: ${name}`,
          );
  });

  it("keeps the audit trail whole, and every value in it that is no credential", async () => {
    const stored = await h.pool.query<{ row: string }>(
      `SELECT (to_jsonb(e) - 'before_value' - 'after_value')::text AS row FROM audit_entry e
       WHERE table_name <> 'full_export' ORDER BY id`,
    );
    const back = await h.pool.query<{ row: string }>(
      `SELECT (to_jsonb(jsonb_populate_record(NULL::audit_entry, line::jsonb)) - 'before_value' - 'after_value')::text AS row
       FROM unnest($1::text[]) WITH ORDINALITY l (line, place) ORDER BY place`,
      [made.lines("audit_entry")],
    );
    assert.deepEqual(back.rows, stored.rows);

    const plain = await h.pool.query<{
      id: string;
      before: string;
      after: string;
    }>(
      `SELECT id::text, before_value::text AS before, after_value::text AS after FROM audit_entry
       WHERE table_name IN ('asset', 'location', 'work_order', 'person', 'media', 'site', 'approval_rule') ORDER BY id`,
    );
    assert.ok(plain.rows.length > 10);
    const entries = new Map(made.records("audit_entry").map((e) => [e.id, e]));
    for (const row of plain.rows) {
      assert.deepEqual(entries.get(row.id)?.after_value, JSON.parse(row.after));
      assert.deepEqual(
        entries.get(row.id)?.before_value,
        JSON.parse(row.before),
      );
    }

    const planted = made
      .records("audit_entry")
      .filter((e) => e.after_value.note === "kept");
    assert.ok(planted.length >= 10);
    for (const { before_value, after_value } of planted) {
      assert.equal(before_value.note, "kept");
      assert.equal(after_value.deep[1], 1.1);
      assert.deepEqual(Object.values(after_value.deep[0]), ["[redacted]"]);
    }
    // `api_request.body` is left out with its table, not hidden by its name.
    assert.equal(
      made
        .records("audit_entry")
        .filter((e) => e.after_value.body === ORDINARY_BODY).length,
      1,
    );
    const sessions = made
      .records("audit_entry")
      .filter((e) => e.table_name === "auth_session");
    assert.ok(sessions.length >= 2);
    for (const e of sessions) {
      assert.deepEqual(e.after_value, {});
      assert.ok(e.id && e.action && e.created_by && e.created_at);
    }
  });

  it("keeps the settings around a credential, so restore can bring them back switched off", () => {
    const [mail] = made.records("site_mail_setting");
    assert.deepEqual(
      [mail.host, mail.port, mail.username, mail.from_address],
      ["smtp.example.test", 587, "mailer", "maintenance@example.test"],
    );
    const [ai] = made.records("site_ai_setting");
    assert.deepEqual([ai.mode, ai.profile_id], ["own_key", "own-model"]);
    const key = made.records("agent_key").find((k) => k.agent_id === ids.agent);
    assert.deepEqual([key.agent_id, key.last_four], [ids.agent, "Q7X2"]);
    const grant = made
      .records("agent_grant")
      .find((g) => g.agent_id === ids.agent);
    assert.equal(grant?.action, "planWorkOrders");
    const [event] = made
      .records("hum_event")
      .filter((e) => e.kind === "agent_key_changed");
    assert.equal(event.made_at, "2026-12-01T00:00:00.123456+00:00");
    assert.deepEqual(event.changes, [
      {
        table: "agent_key",
        fields: {
          key_hash: "[redacted]",
          revoked_at: { before: null, after: "2026-12-01T00:00:00Z" },
        },
      },
    ]);
  });

  it("copies records to CSV that Excel opens, with no cell read as a formula", async () => {
    assert.deepEqual(
      made.about.copies.map((c) => c.path),
      [
        "people",
        "locations",
        "assets",
        "meters",
        "pms",
        "parts",
        "work-orders",
      ].map((name) => `csv/${name}.csv`),
    );
    const assets = made.read("csv/assets.csv").toString("utf8");
    assert.ok(assets.startsWith('\uFEFF"id","site","code","name"'));
    assert.ok(
      assets.includes('"\'=HYPERLINK(""https://example.test"",""Pump"")"'),
    );
    assert.ok(assets.includes('"Müller, Söhne","A ""quoted""\nname 泵 🛠"'));
    assert.ok(made.read("csv/work-orders.csv").includes('"\'+1 leaking seal"'));
    assert.ok(made.read("csv/parts.csv").includes('"\'-Seal kit"'));
    assert.match(
      made.lines("asset").join("\n"),
      /"name":"=HYPERLINK\(\\"https:\/\/example\.test\\",\\"Pump\\"\)"/,
    );
    for (const { path, record, rows } of made.about.copies)
      assert.equal(rows, made.about.records[record]?.count, path);
  });

  it("says what the file holds, however Hum changes after it", async () => {
    const holds = countsIn(made);
    assert.ok(Object.values(holds).filter((n) => n > 0).length >= 5);
    const visit = async (path: string) => {
      const res = await call(h, h.app, token, "GET", path);
      assert.equal(res.status, 200);
      return res.json();
    };
    const asset = randomUUID();
    const added = await call(
      h,
      h.app,
      token,
      "POST",
      `/api/sites/${siteA}/assets`,
      { id: asset, name: "Late Mixer", location_id: ids.hallA },
    );
    assert.ok(added.ok, `${added.status}`);
    const printed = await call(
      h,
      h.app,
      token,
      "POST",
      `/api/sites/${siteA}/labels`,
      {
        entries: [{ kind: "asset", id: asset, copies: 1 }],
        options: { size: "sheet", stock: "avery_5163", cut_guides: false },
        handoff: "print",
      },
    );
    assert.equal(printed.status, 200);
    await printed.arrayBuffer();

    const live = (await visit(
      "/api/full-exports/contents",
    )) as FullExportContents;
    assert.equal(live.assets, holds.assets + 1);
    assert.ok(live.audit > holds.audit + 1);
    const { latest } = (await visit("/api/full-exports")) as FullExportPage;
    assert.equal(latest?.id, page.latest?.id);
    assert.equal(latest?.state, "ready");
    assert.deepEqual(latest?.contents, holds);
  });

  it("changes nothing but its own rows, and says in the audit trail that it was made", async () => {
    const fingerprint = async () => {
      const tables = Object.keys(EXPORT_RECORDS).filter(
        (t) => t !== "audit_entry",
      );
      const hashes: Record<string, string> = {};
      for (const t of tables)
        hashes[t] = (
          await h.pool.query<{ hash: string }>(
            `SELECT count(*) || md5(coalesce(string_agg(md5(t::text), '' ORDER BY md5(t::text)), '')) AS hash FROM "${t}" t`,
          )
        ).rows[0]?.hash as string;
      return hashes;
    };
    const entries = async () =>
      Number(
        (await h.pool.query("SELECT count(*) AS n FROM audit_entry")).rows[0].n,
      );
    const was = await fingerprint();
    const trail = await entries();
    const again = await make(h, token);
    assert.equal(again.latest?.state, "ready");
    assert.deepEqual(await fingerprint(), was);
    assert.equal(await entries(), trail + 1);
    // A package is written before its own entry, so the next one holds it.
    const file = await downloaded(h, token, again.latest?.id as string);
    const next = unpack(file.bytes);
    const own = next
      .records("audit_entry")
      .find((e) => e.record_id === page.latest?.id);
    next.remove();
    assert.deepEqual(madeBy(own), ["person", ...unnamed]);
    assert.deepEqual([own.created_by, own.actor_name], [h.admin, "Ada Admin"]);

    const res = await call(
      h,
      h.app,
      token,
      "GET",
      `/api/sites/${siteA}/audit?kind=Settings`,
    );
    assert.equal(res.status, 200);
    const { entries: shown } = (await res.json()) as {
      // biome-ignore lint/suspicious/noExplicitAny: the trail's own shape is audit.test.ts's
      entries: any[];
    };
    const made = shown.find((e) => e.action === "Full export made");
    assert.equal(made?.actorName, "Ada Admin");
    assert.equal(made?.companyWide, true);
    assert.deepEqual(
      made?.fields.map((f: { name: string }) => f.name),
      ["Size"],
    );
  });
});

describe("a program's comments in a full export (#1473)", () => {
  let h: SyncHarness;
  let ids: ProgramComments;
  let made: ReturnType<typeof unpack>;
  const canaries: Record<string, string | Buffer> = {};
  const time = { now: Date.now() };

  before(async () => {
    h = await startSyncHarness({ now: () => time.now });
    ids = await programComments(h, time);
    const token = (await h.signIn(h.admin)).token;

    canaries["the saved answer"] = ids.answer;
    canaries["the request ID sent twice"] = ids.requestId;
    for (const [name, { secret }] of Object.entries(ids.callers))
      canaries[`${name}'s key or session`] = secret;
    const secrets = await h.pool.query<{ name: string; secret: string }>(
      `SELECT 'key hash ' || id AS name, key_hash AS secret FROM agent_key
       UNION ALL SELECT 'session hash ' || id, token_hash FROM auth_session
       UNION ALL SELECT 'password hash ' || id, password_hash FROM login
       UNION ALL SELECT 'receipt ' || request_id, encode(content_hash, 'hex') FROM api_request
       UNION ALL SELECT 'request ' || request_id, request_id::text FROM api_request
       UNION ALL SELECT 'answer to ' || request_id, convert_from(body, 'UTF8') FROM api_request WHERE body IS NOT NULL`,
    );
    for (const { name, secret } of secrets.rows) canaries[name] = secret;

    const page = await make(h, token);
    assert.equal(page.latest?.state, "ready");
    made = unpack(
      (await downloaded(h, token, page.latest?.id as string)).bytes,
    );
  });
  after(async () => {
    made?.remove();
    await h?.close();
  });

  /**
   * Who wrote a comment, who confirmed it and under which grant, from the
   * package's own records alone, as `docs/full-export.md` says to read them.
   */
  function told(comment: string) {
    const people = new Map(made.records("person").map((p) => [p.id, p.name]));
    const kinds = new Map(made.records("agent").map((a) => [a.id, a.kind]));
    const proposals = new Map(
      made.records("agent_proposal").map((p) => [p.id, p]),
    );
    const trail = made.records("audit_entry");
    return made
      .records("comment_version")
      .filter((v) => v.comment_id === comment)
      .sort((a, b) => a.number - b.number)
      .map((v) => {
        const proposal = proposals.get(v.id);
        const entry = trail.find(
          (e) => e.table_name === "comment_version" && e.record_id === v.id,
        );
        assert.deepEqual(
          [entry?.created_by, entry?.actor_name],
          [v.created_by, people.get(v.created_by)],
        );
        return {
          did: v.kind,
          says: v.body,
          by: v.author_name,
          name: people.get(v.created_by),
          kind: kinds.get(v.created_by) ?? "person",
          confirmed: proposal ? people.get(proposal.decided_by) : null,
          changed: proposal
            ? proposal.decision.outcomes.comment === "edited"
            : null,
          grant: entry?.grant_actions,
        };
      });
  }

  it("says whose each comment is, who confirmed it and under which grant, from its own records", () => {
    const program = {
      by: "Line Watch",
      name: "Line Watch",
      kind: "integration",
    };
    const direct = {
      ...program,
      confirmed: null,
      changed: null,
      grant: ["commentOnWorkOrders"],
    };
    const confirmed = {
      ...program,
      confirmed: "Tess Sample",
      changed: false,
      grant: null,
    };
    assert.deepEqual(told(ids.granted), [
      { ...direct, did: "post", says: "Belt slips again. @Owen Sample" },
      {
        ...direct,
        did: "edit",
        says: "Belt slips again at 60 Hz. @Owen Sample",
      },
    ]);
    assert.deepEqual(told(ids.asProposed), [
      { ...confirmed, did: "post", says: "Belt looks worn. @Owen Sample" },
    ]);
    assert.deepEqual(told(ids.reworded), [
      { ...confirmed, did: "post", says: ids.better, changed: true },
    ]);
    assert.deepEqual(told(ids.edited), [
      { ...direct, did: "post", says: "Tension is low" },
      {
        ...confirmed,
        did: "edit",
        says: "Tension is 40 N, too low. @Owen Sample",
      },
    ]);
    // A withdrawal is the program's own, and needs neither a grant nor a person.
    assert.deepEqual(told(ids.withdrawn), [
      { ...direct, did: "post", says: "Wrong line, sorry" },
      { ...direct, did: "withdraw", says: null, grant: null },
    ]);
    const person = { by: "Tess Sample", name: "Tess Sample", kind: "person" };
    assert.deepEqual(told(ids.byPerson), [
      {
        ...person,
        did: "post",
        says: LIKE_A_KEY,
        confirmed: null,
        changed: null,
        grant: null,
      },
    ]);
  });

  it("holds the comments and versions as stored, the program's never as a person's", async () => {
    const comments = await sameAsStored(h, made, "comment");
    const versions = await sameAsStored(h, made, "comment_version");
    for (const table of ["comment", "comment_version", "agent_proposal"])
      assert.equal(made.about.records[table]?.withheld, undefined, table);
    const own = comments.filter((c) => c.id !== ids.byPerson);
    assert.ok(own.length > 10);
    for (const row of [
      ...own,
      ...versions.filter((v) => v.comment_id !== ids.byPerson),
    ])
      assert.equal(row.created_by, ids.program);
    // What a person changed is the comment's words; the proposal keeps the program's.
    const [reworded] = versions.filter((v) => v.id === ids.reworded);
    const proposal = made
      .records("agent_proposal")
      .find((p) => p.id === ids.reworded);
    assert.deepEqual(proposal?.decision.values, {
      comment: reworded.body,
      mentions: reworded.mentions,
    });
    assert.equal(
      proposal?.proposed.comment,
      "Belt slipped thrice. @Lena Sample",
    );
    const named = (list: { label: string }[]) => list.map((m) => m.label);
    assert.deepEqual(named(proposal?.proposed.mentions), ["Lena Sample"]);
    assert.deepEqual(named(reworded.mentions), ["Owen Sample"]);
  });

  it("holds a proposal in every state, with the comment it edits and when its confirm reached Hum", async () => {
    const rows = new Map(
      (await sameAsStored(h, made, "agent_proposal")).map((p) => [p.id, p]),
    );
    const { id: tess } = ids.callers.Tess as { id: string };
    const state = (id: string) => {
      const p = rows.get(id);
      return [
        p?.kind,
        p?.status,
        p?.pending,
        p?.returned_as,
        p?.closed_as,
        p?.decided_by,
        p?.decision !== null,
        p?.confirm_reached_at !== null,
      ];
    };
    const expected: [string, unknown[]][] = [
      [
        ids.waiting,
        ["comment", "waiting", null, null, null, null, false, false],
      ],
      [
        ids.waitingEdit,
        ["comment_edit", "waiting", null, null, null, null, false, false],
      ],
      [
        ids.inUndo,
        ["comment", "waiting", "confirm", null, null, tess, true, false],
      ],
      [
        ids.inUndoEdit,
        ["comment_edit", "waiting", "confirm", null, null, tess, true, true],
      ],
      [
        ids.asProposed,
        ["comment", "confirmed", null, null, null, tess, true, false],
      ],
      [
        ids.confirmedEdit,
        ["comment_edit", "confirmed", null, null, null, tess, true, true],
      ],
      [
        ids.rejected,
        ["comment", "rejected", null, null, null, tess, false, false],
      ],
      [
        ids.rejectedEdit,
        ["comment_edit", "rejected", null, null, null, tess, false, false],
      ],
      [
        ids.backMention,
        [
          "comment",
          "waiting",
          null,
          "mention_refused",
          null,
          null,
          false,
          false,
        ],
      ],
      [
        ids.backRole,
        ["comment", "waiting", null, "role_refused", null, null, false, false],
      ],
      // Nobody decided a closed one: `decided_by` is the program itself.
      ...Object.entries(ids.closed).map(([why, id]): [string, unknown[]] => [
        id,
        ["comment_edit", "closed", null, null, why, ids.program, false, false],
      ]),
    ];
    for (const [id, want] of expected) assert.deepEqual(state(id), want);
    assert.deepEqual(Object.keys(ids.closed).sort(), [
      "comment_changed",
      "comment_edit_window",
      "comment_withdrawn",
      "mention_refused",
      "not_saved",
      "role_refused",
    ]);

    const comments = new Map(made.records("comment").map((c) => [c.id, c]));
    for (const p of rows.values()) {
      const about = comments.get(p.comment_id);
      assert.equal(about !== undefined, p.kind === "comment_edit");
      if (about) assert.equal(about.created_by, p.agent_id);
      if (p.confirm_reached_at === null) continue;
      const after =
        Date.parse(p.confirm_reached_at) - Date.parse(about.created_at);
      assert.ok(after > 0 && after <= COMMENT_EDIT_MS, String(after));
    }
    const undo = rows.get(ids.inUndoEdit);
    assert.equal(undo?.comment_id, ids.undoFirst);
    assert.deepEqual(undo?.decision, {
      values: { comment: "Noise at both ends", mentions: [] },
      outcomes: { comment: "unchanged" },
      versions: { comment: 1 },
    });
  });

  it("holds both stored entries of each post, though Hum's trail shows one line", () => {
    const trail = made.records("audit_entry");
    for (const id of [ids.granted, ids.asProposed, ids.byPerson]) {
      const halves = trail.filter(
        (e) => e.record_id === id && /^comment/.test(e.table_name),
      );
      assert.deepEqual(halves.map((e) => [e.table_name, e.action]).sort(), [
        ["comment", "create"],
        ["comment_version", "create"],
      ]);
      const [one, two] = halves;
      assert.equal(one.sync_txid, two.sync_txid);
      assert.equal(one.created_by, two.created_by);
      assert.deepEqual(one.grant_actions, two.grant_actions);
    }
  });

  it("holds no key, session or saved answer, and a person's words as they typed them", () => {
    assert.ok(Object.keys(canaries).length > 50);
    assert.deepEqual(foundIn(made, canaries), []);
    assert.ok(!made.paths.includes("records/api_request.jsonl"));
    const [key] = made.records("agent_key");
    for (const p of made.records("agent_proposal"))
      assert.equal(p.agent_key_id, key.id);
    const typed = made
      .records("audit_entry")
      .filter((e) => JSON.stringify(e).includes(LIKE_A_KEY));
    assert.equal(typed.length, 1);
    assert.equal(typed[0].after_value.body, LIKE_A_KEY);
  });
});

describe("where each earlier restore happened (#1487)", () => {
  /** One past the last whole number a double holds. */
  const PAST_DOUBLE = "9007199254740993";
  let h: SyncHarness;
  let copy: SyncHarness;
  let token = "";
  /** Every identity either install has had. */
  const identities: Record<string, string> = {};
  const packages: {
    id: string;
    bytes: Uint8Array;
    made: ReturnType<typeof unpack>;
  }[] = [];

  async function exported(from: SyncHarness, as: string) {
    const id = (await make(from, as)).latest?.id as string;
    const { bytes } = await downloaded(from, as, id);
    const made = unpack(bytes);
    packages.push({ id, bytes, made });
    return { id, bytes, made };
  }

  async function noteIdentity(of: SyncHarness): Promise<string> {
    const { rows } = await of.pool.query<{ id: string; base_seq: string }>(
      "SELECT id::text, base_seq FROM sync_epoch",
    );
    identities[`identity ${Object.keys(identities).length}`] = rows[0]
      ?.id as string;
    return rows[0]?.base_seq as string;
  }

  /** What a restore does last; answers with the boundary it leaves. */
  async function newIdentity(of: SyncHarness, last?: string): Promise<string> {
    if (last)
      await of.pool.query("SELECT setval('hum_sync_seq', $1::bigint)", [last]);
    await of.pool.query("UPDATE sync_epoch SET id = gen_random_uuid()");
    return noteIdentity(of);
  }

  const boundaries = async (
    of: SyncHarness,
    made: ReturnType<typeof unpack>,
  ): Promise<string[]> =>
    (await sameAsStored(of, made, "sync_era", "last_seq")).map(
      (row) => row.last_seq,
    );

  before(async () => {
    [h, copy] = await Promise.all([startSyncHarness(), startSyncHarness()]);
    token = (await h.signIn(h.admin)).token;
    await noteIdentity(h);
    await noteIdentity(copy);
  });
  after(async () => {
    for (const { made } of packages) made.remove();
    await h?.close();
    await copy?.close();
  });

  it("is an empty list on an install never restored", async () => {
    const { made } = await exported(h, token);
    assert.deepEqual(await boundaries(h, made), []);
    assert.equal(made.read("records/sync_era.jsonl").length, 0);
  });

  it("is each one exactly, in number order, and a later export adds to it", async () => {
    const early = ["9", "10", "100", PAST_DOUBLE];
    for (const last of early) assert.equal(await newIdentity(h, last), last);
    await h.createSite("Lakeside Plant 07", []);
    const first = await exported(h, token);
    assert.deepEqual(await boundaries(h, first.made), early);
    assert.deepEqual(
      first.made.lines("sync_era").at(-1),
      `{"last_seq":"${PAST_DOUBLE}"}`,
    );

    const next = await newIdentity(h);
    assert.ok(BigInt(next) > BigInt(PAST_DOUBLE));
    const second = await exported(h, token);
    assert.deepEqual(await boundaries(h, second.made), [...early, next]);
    assert.deepEqual((await downloaded(h, token, first.id)).bytes, first.bytes);
  });

  it("goes on in a copy, which tells the package's rows apart the same way", async () => {
    const { made } = packages[1] as (typeof packages)[number];
    const older = made.records("sync_era").map((row) => row.last_seq);
    const given = Object.keys(EXPORT_RECORDS)
      .flatMap((type) => made.records(type))
      .flatMap((row) => (row.sync_seq ? [row.sync_seq] : []));
    await copy.pool.query(
      `INSERT INTO sync_era SELECT (line::jsonb ->> 'last_seq')::bigint FROM unnest($1::text[]) line`,
      [made.lines("sync_era")],
    );
    const highest = [...given, ...older]
      .map(BigInt)
      .sort((a, b) => Number(a - b))
      .at(-1) as bigint;
    const own = await newIdentity(copy, String(highest + 1n));
    const next = await exported(copy, (await copy.signIn(copy.admin)).token);
    assert.deepEqual(await boundaries(copy, next.made), [...older, own]);

    const eras = async (of: SyncHarness) =>
      (
        await of.pool.query<{ seq: string; era: string }>(
          `SELECT DISTINCT seq::text, hum_sync_era(seq)::text AS era
           FROM unnest($1::bigint[]) seq ORDER BY 1`,
          [given],
        )
      ).rows;
    const there = await eras(copy);
    assert.deepEqual(there, await eras(h));
    assert.deepEqual([...new Set(there.map((row) => row.era))].sort(), [
      "0",
      "10",
      "9",
      PAST_DOUBLE,
    ]);
  });

  it("comes without either install's identity, in any file", () => {
    assert.equal(packages.length, 4);
    assert.equal(new Set(Object.values(identities)).size, 8);
    for (const { made } of packages) {
      assert.deepEqual(foundIn(made, identities), []);
      assert.ok(!made.paths.includes("records/sync_epoch.jsonl"));
      assert.match(made.about.left_out.sync_epoch ?? "", /base_seq.*sync_era/);
      assert.ok(made.about.hum.migrations.includes("0185_sync_era.sql"));
    }
  });
});

async function exportAfterUndo(
  h: SyncHarness,
  token: string,
  site: string,
  report: ImportReport,
  asset: string,
) {
  const sent = async (method: string, path: string, body?: unknown) => {
    const res = await call(h, h.app, token, method, path, body);
    assert.equal(res.status, 200);
    return res.json();
  };
  await sent("POST", `/api/assets/${asset}/retire`, {
    reason: "Scrapped",
    children: "move_up",
    child_ids: [],
  });
  const undo = `/api/sites/${site}/imports/${report.id}/undo`;
  const ready = parseImportUndo(await sent("GET", undo));
  assert.ok(ready.state === "ready");
  await sent("POST", undo, { digest: ready.digest });

  const page = await make(h, token);
  const { bytes } = await downloaded(h, token, page.latest?.id as string);
  return unpack(bytes);
}

async function checkCsvMarks(
  h: SyncHarness,
  made: ReturnType<typeof unpack>,
  kind: ImportKind,
) {
  const [heading = [], ...rows] = made
    .read(`csv/${kind}s.csv`)
    .toString("utf8")
    .slice(1)
    .trimEnd()
    .split("\r\n")
    .map((line) => line.slice(1, -1).split('","'));
  const cell = (row: readonly string[], name: string) =>
    row[heading.indexOf(name)];
  const marks = await h.pool.query<{ row: string[] }>(
    `SELECT ARRAY[id::text, coalesce((deleted_at AT TIME ZONE 'UTC')::text || '+00', ''),
       coalesce((undone_at AT TIME ZONE 'UTC')::text || '+00', '')] AS row
     FROM ${kind} ORDER BY id`,
  );
  assert.deepEqual(
    rows.map((row) =>
      ["id", "removed_at", "undone_at"].map((name) => cell(row, name)),
    ),
    marks.rows.map(({ row }) => row),
  );
}

test("a full export preserves a split workbook, left-out rows, kept locations and legacy identities", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const token = (await h.signIn(h.admin)).token;
  const site = (await h.createSite("Quay Yard", [])).id;
  const { report: legacy } = await importCsv(
    h,
    token,
    site,
    "location",
    "dock.csv",
    [
      ["ID", null],
      ["Name", "name"],
    ],
    [["L1", "Dock"]],
  );
  const source = "plant-review.xlsx › Mixed";
  const { report } = await importFiles(h, token, site, {
    files: [
      {
        file_name: "plant-review.xlsx",
        file: fs
          .readFileSync(
            new URL("./import-fixtures/plant-review.xlsx", import.meta.url),
          )
          .toString("base64"),
        sources: [
          {
            sheet: "Mixed",
            header_row: 1,
            split: {
              column: 0,
              choices: [
                { value: "Location", kind: "location" },
                { value: "Asset", kind: "asset" },
                { value: "Meter", kind: "left_out" },
                { value: "PM", kind: "left_out" },
              ],
            },
            mappings: ["location", "asset"].map((kind) => ({
              kind,
              identify: 1,
              columns: [null, "name", null, null, null],
            })),
            placements: [{ row: 3, target: { source, row: 2 } }],
            continues: null,
          },
        ],
      },
    ],
  });
  const asset = report.outcomes.find((o) => o.kind === "asset")?.record_id;
  const place = report.outcomes.find((o) => o.kind === "location")?.record_id;
  assert.ok(asset && place);
  const made = await exportAfterUndo(h, token, site, report, asset);
  t.after(made.remove);
  const batches = await sameAsStored(h, made, "import_batch");
  const batch = batches.find((b) => b.id === report.id);
  assert.ok(batch?.undone_at);
  assert.deepEqual(batch.sources, report.sources);
  const rows = await sameAsStored(h, made, "import_batch_row");
  const old = rows.find((r) => r.batch_id === legacy.id);
  assert.equal(old?.kind, null);
  assert.equal(old?.origins, null);
  const omitted = rows
    .filter((r) => r.result === "left_out")
    .sort((a, b) => a.position - b.position);
  assert.deepEqual(
    omitted.map((r) => [r.name, r.kind, r.record_id, r.origins]),
    [
      ["Meter", null, null, [{ source, row: 4 }]],
      ["PM", null, null, [{ source, row: 5 }]],
    ],
  );
  const kept = await sameAsStored(h, made, "import_batch_kept", "record_id");
  assert.deepEqual(
    new Map(kept.map((k) => [k.record_id, k.reason])),
    new Map([
      [asset, "retired"],
      [place, "linked"],
    ]),
  );
  for (const [kind, id] of [
    ["location", place],
    ["asset", asset],
  ] as const) {
    assert.equal(rows.find((r) => r.record_id === id)?.kind, kind);
    assert.equal(
      (await sameAsStored(h, made, kind)).find((r) => r.id === id)?.undone_at,
      batch.undone_at,
    );
  }
  await checkCsvMarks(h, made, "location");
});

test("a full export holds a parts import's unit and bin answers, and its stock after undo (#1482)", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const token = (await h.signIn(h.admin)).token;
  const site = (await h.createSite("Quay Yard", [])).id;
  const bin = await withActor(h.pool, h.admin, async (tx) => {
    const store = await createRecord(tx, "storeroom", {
      site_id: site,
      name: "Main store",
    });
    return (
      await createRecord(tx, "storeroom_bin", {
        site_id: site,
        storeroom_id: store.id,
        name: "A-01",
      })
    ).id;
  });
  const { report } = await importFiles(h, token, site, {
    files: [
      {
        file_name: "atlas-part.csv",
        file: Buffer.from("ID,Name,Cost,Held\nP1,Coil seal,2.50,8\n").toString(
          "base64",
        ),
        sources: [
          {
            sheet: null,
            header_row: 1,
            mappings: [
              {
                kind: "part",
                identify: 0,
                columns: [null, "name", "unit_cost", "quantity"],
                stock_unit: "each",
              },
            ],
            bins: [{ storeroom: "", bin: "", target: { id: bin } }],
          },
        ],
      },
    ],
  });
  const part = report.outcomes[0]?.record_id;
  assert.ok(part);
  const undo = `/api/sites/${site}/imports/${report.id}/undo`;
  const plan = await call(h, h.app, token, "GET", undo);
  const ready = parseImportUndo(await plan.json());
  assert.ok(ready.state === "ready");
  const done = await call(h, h.app, token, "POST", undo, {
    digest: ready.digest,
  });
  assert.equal(done.status, 200);

  const page = await make(h, token);
  const { bytes } = await downloaded(h, token, page.latest?.id as string);
  const made = unpack(bytes);
  t.after(made.remove);
  const [batch] = await sameAsStored(h, made, "import_batch");
  assert.deepEqual(batch?.sources, report.sources);
  assert.match(JSON.stringify(batch?.sources), new RegExp(bin));
  assert.match(JSON.stringify(batch?.sources), /"stock_unit":"each"/);
  const [row] = await sameAsStored(h, made, "import_batch_row");
  assert.deepEqual([row?.kind, row?.record_id], ["part", part]);
  for (const table of [
    "part",
    "part_opening_balance",
    "part_bin",
    "part_site_cost",
  ]) {
    const kept = await sameAsStored(h, made, table);
    assert.equal(kept.length, 1, table);
    assert.ok(kept[0]?.deleted_at, table);
  }
  const [opening] = made.records("part_opening_balance");
  assert.deepEqual(
    [opening?.quantity, opening?.total_value].map(Number),
    [8, 20],
  );
});

test("a full export says which renamed ID column the Admin confirmed, and leaves older imports as they were", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const token = (await h.signIn(h.admin)).token;
  const site = (await h.createSite("Kiln Yard", [])).id;
  const legacy = await importCsv(
    h,
    token,
    site,
    "location",
    "docks.csv",
    [
      ["ID", null],
      ["Name", "name"],
    ],
    [["L1", "Dock"]],
  );
  const send = (rows: readonly string[], choice: object) => ({
    files: [
      {
        file_name: "docks.csv",
        file: Buffer.from(rows.join("\n")).toString("base64"),
        sources: [
          {
            sheet: null,
            header_row: 1,
            mappings: [
              { kind: "location", columns: [null, "name"], identify: 0 },
            ],
            ...choice,
          },
        ],
      },
    ],
  });
  const older = await importFiles(
    h,
    token,
    site,
    send(["ID,Name", "L1,Dock", "L2,Yard"], {}),
  );
  const renamed = await importFiles(
    h,
    token,
    site,
    send(["Tag,Title", "L1,Dock", "L3,Annex"], {
      continues: legacy.report.id,
      confirmed_id_column: 0,
    }),
  );
  const page = await make(h, token);
  const { bytes } = await downloaded(h, token, page.latest?.id as string);
  const made = unpack(bytes);
  t.after(made.remove);
  const batches = new Map(
    (await sameAsStored(h, made, "import_batch")).map((b) => [b.id, b]),
  );
  const batch = batches.get(renamed.report.id);
  assert.deepEqual(batch?.sources, renamed.report.sources);
  assert.equal(batch?.sources[0].confirmed_id_column, 0);
  assert.equal(batch?.sources[0].continues, legacy.report.id);
  assert.equal(batch?.created_by, h.admin);
  assert.equal(batches.get(legacy.report.id)?.sources, null);
  const before = batches.get(older.report.id)?.sources;
  assert.deepEqual(before, older.report.sources);
  assert.doesNotMatch(JSON.stringify(before), /confirmed_id_column/);
});

test("a full export says which source each file of a joint import was from, and leaves older imports as they were", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const token = (await h.signIn(h.admin)).token;
  const site = (await h.createSite("Kiln Yard", [])).id;
  const docks = await importCsv(
    h,
    token,
    site,
    "location",
    "docks.csv",
    [
      ["ID", null],
      ["Name", "name"],
    ],
    [["L1", "Dock"]],
  );
  const file = (
    file_name: string,
    rows: readonly string[],
    choice: object,
  ) => ({
    file_name,
    file: Buffer.from(rows.join("\n")).toString("base64"),
    sources: [
      {
        sheet: null,
        header_row: 1,
        mappings: [{ kind: "location", columns: [null, "name"], identify: 0 }],
        ...choice,
      },
    ],
  });
  const gates = await importFiles(h, token, site, {
    files: [file("gates.csv", ["Key,Title", "L1,Gate"], { continues: null })],
  });
  const joint = await importFiles(h, token, site, {
    files: [
      file("gates.csv", ["Key,Title", "L1,Gate II", "L2,Lodge"], {
        continues: gates.report.id,
      }),
      file("docks.csv", ["ID,Name", "L1,Dock II", "L2,Yard"], {
        continues: docks.report.id,
      }),
    ],
  });
  const fresh = await importFiles(h, token, site, {
    files: [
      ...["sheds.csv", "bays.csv"].map((name) =>
        file(name, ["ID,Name", "L1,Dock"], { continues: null, system: name }),
      ),
      file("gates.csv", ["Key,Title", "L1,Gate III"], {
        continues: joint.report.id,
        continues_file: "gates.csv",
      }),
    ],
  });
  const page = await make(h, token);
  const { bytes } = await downloaded(h, token, page.latest?.id as string);
  const made = unpack(bytes);
  t.after(made.remove);
  const batches = new Map(
    (await sameAsStored(h, made, "import_batch")).map((b) => [b.id, b]),
  );
  const firsts = (id: string) =>
    batches
      .get(id)
      ?.sources?.map((s: Record<string, unknown>) => [s.name, s.first_import]);
  assert.equal(firsts(docks.report.id), undefined);
  assert.deepEqual(firsts(gates.report.id), [["gates.csv", null]]);
  assert.deepEqual(firsts(joint.report.id), [
    ["gates.csv", gates.report.id],
    ["docks.csv", docks.report.id],
  ]);
  assert.deepEqual(
    batches
      .get(fresh.report.id)
      ?.sources.map((s: Record<string, unknown>) => [
        s.name,
        s.system ?? null,
        s.continues,
        s.continues_file ?? null,
        s.first_import,
        s.first_system,
        s.first_file,
      ]),
    [
      ["sheds.csv", "sheds.csv", null, null, null, "sheds.csv", "sheds.csv"],
      ["bays.csv", "bays.csv", null, null, null, "bays.csv", "bays.csv"],
      [
        "gates.csv",
        null,
        joint.report.id,
        "gates.csv",
        gates.report.id,
        null,
        "gates.csv",
      ],
    ],
  );
  for (const { report } of [joint, fresh])
    assert.deepEqual(batches.get(report.id)?.sources, report.sources);
  assert.deepEqual(batches.get(joint.report.id)?.continues, {
    location: [docks.report.id, gates.report.id].sort(),
  });
  const rows = (await sameAsStored(h, made, "import_batch_row")).filter(
    (r) => r.batch_id === joint.report.id,
  );
  assert.deepEqual(
    rows
      .map((r) => [r.origins[0].source, r.source_id, r.result])
      .sort((a, b) => (`${a}` < `${b}` ? -1 : 1)),
    [
      ["docks.csv", "L1", "refreshed"],
      ["docks.csv", "L2", "new"],
      ["gates.csv", "L1", "refreshed"],
      ["gates.csv", "L2", "new"],
    ],
  );
  assert.equal(new Set(rows.map((r) => r.record_id)).size, 4);
});

test("an export after an import is undone holds what it removed, what it kept and why", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const token = (await h.signIn(h.admin)).token;
  const site = (await h.createSite("Dallas Plant 02", [])).id;
  await withActor(h.pool, h.admin, (tx) =>
    createRecord(tx, "location", { site_id: site, name: "Hall 1" }),
  );
  const { report } = await importCsv(
    h,
    token,
    site,
    "asset",
    "assets.csv",
    [
      ["ID", null],
      ["Name", "name"],
      ["Location", "location"],
      ["Under", "parent"],
    ],
    [
      ["A1", "Coil press", "Hall 1", ""],
      ["A2", "Coil pump", "Hall 1", "Coil press"],
      ["A3", "Quench fan", "Hall 1", ""],
    ],
  );
  const [press, pump, fan] = report.outcomes.map((o) => o.record_id as string);
  assert.ok(press && pump);
  const rules = automationSteps(h.appPool, h.pool);
  const rule = await rules.addOn(h.admin, site, {
    name: "Changed assets",
    event: "asset_changed",
    conditions: [{ kind: "asset", value: press }],
    actions: [{ kind: "notify", people: [], roles: ["Manager"], crews: [] }],
  });
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "asset", press, { name: "Coil press 2" }),
  );
  const { rows: changes } = await h.pool.query<{ id: string }>(
    "SELECT id FROM hum_event WHERE record_id = $1 AND kind = 'asset_changed'",
    [press],
  );
  await rules.deliver(changes.map((change) => change.id));
  const made = await exportAfterUndo(h, token, site, report, pump);
  t.after(made.remove);
  const [batch] = await sameAsStored(h, made, "import_batch");
  assert.ok(batch?.undone_at);
  assert.equal(batch.undone_by, h.admin);
  const kept = await sameAsStored(h, made, "import_batch_kept", "record_id");
  assert.deepEqual(
    new Map(kept.map((k) => [k.record_id, [k.batch_id, k.reason]])),
    new Map([
      [pump, [report.id, "retired"]],
      [press, [report.id, "linked"]],
    ]),
  );
  const assets = new Map(
    (await sameAsStored(h, made, "asset")).map((a) => [a.id, a]),
  );
  assert.equal(assets.size, 3);
  assert.ok(assets.get(fan)?.deleted_at);
  assert.equal(assets.get(fan)?.undone_at, null);
  for (const id of [press, pump]) {
    assert.equal(assets.get(id)?.deleted_at, null);
    assert.equal(assets.get(id)?.undone_at, batch.undone_at);
  }
  const [named] = await sameAsStored(h, made, "automation_rule");
  assert.deepEqual([named?.id, named?.name], [rule, "Changed assets"]);
  const runs = await sameAsStored(h, made, "automation_rule_run");
  assert.deepEqual(
    runs.map((run) => [run.rule_id, run.record_id]),
    [[rule, press]],
  );

  await checkCsvMarks(h, made, "asset");
});

test("an export holds the people an import brought in, before and after its undo", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const token = (await h.signIn(h.admin)).token;
  const site = (await h.createSite("Dallas Plant 02", [])).id;
  const csv =
    "Name,Email,Rate\nBirch Hale,birch@example.test,31.50\nFern Lowe,,0\nMoss Reed,moss.example,28\n";
  const { report } = await importFiles(h, token, site, {
    files: [
      {
        file_name: "crew.csv",
        file: Buffer.from(csv).toString("base64"),
        sources: [
          {
            sheet: null,
            header_row: 1,
            mappings: [
              {
                kind: "person",
                columns: ["name", "email", "rate"],
                identify: null,
              },
            ],
            people: { confirmed: true, merges: [] },
          },
        ],
      },
    ],
  });
  const [birch, fern, moss] = report.outcomes.map((o) => o.record_id);
  assert.ok(birch && fern && moss === null);
  const exported = async () => {
    const page = await make(h, token);
    const { bytes } = await downloaded(h, token, page.latest?.id as string);
    const made = unpack(bytes);
    t.after(made.remove);
    for (const table of ["person", "import_batch", "import_batch_row"])
      await sameAsStored(h, made, table);
    for (const { path: name } of made.about.copies)
      assert.doesNotMatch(
        made.read(name).toString("utf8"),
        /birch@example|moss\.example|31\.50/,
        name,
      );
    assert.doesNotMatch(
      JSON.stringify(made.records("audit_entry")),
      /birch@example|moss\.example|31\.50/,
    );
    return (await sameAsStored(h, made, "import_person")).map((p) => [
      p.id,
      p.email,
      p.rate,
      p.batch_id,
      !!p.deleted_at,
    ]);
  };
  const byId = (rows: unknown[][]) =>
    rows.sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  const held = (gone: boolean) =>
    byId([
      [birch, "birch@example.test", "31.50", report.id, gone],
      [fern, null, "0.00", report.id, gone],
    ]);
  assert.deepEqual(byId(await exported()), held(false));

  const undo = `/api/sites/${site}/imports/${report.id}/undo`;
  const ready = parseImportUndo(
    await (await call(h, h.app, token, "GET", undo)).json(),
  );
  assert.ok(ready.state === "ready");
  const undone = await call(h, h.app, token, "POST", undo, {
    digest: ready.digest,
  });
  assert.equal(undone.status, 200);
  assert.deepEqual(byId(await exported()), held(true));
});

test("an export holds what an import of every kind brought in, safety text to the byte, and what its undo took out", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const token = (await h.signIn(h.admin)).token;
  const site = (await h.createSite("Dallas Plant 02", [])).id;
  const steps = "  1. Isolate Ω\r\n\t2. Prove dead ";
  const imports = importRunner(h, token, site);
  const file = (
    kind: ImportKind,
    rows: Record<string, ImportField | null>,
    ...cells: string[]
  ) =>
    upload(csv(`${kind}.csv`, [Object.keys(rows), cells]), {
      kind,
      heads: Object.fromEntries(
        Object.entries(rows).flatMap(([head, field]) =>
          field ? [[head, field] as const] : [],
        ),
      ),
    });
  const report = await imports.load(
    file("location", { ID: null, Name: "name" }, "L1", "Bay 2"),
    file(
      "asset",
      { ID: null, Name: "name", Place: "location" },
      "A1",
      "Press",
      "L1",
    ),
    file(
      "part",
      { ID: null, Name: "name", Unit: "stock_unit" },
      "S1",
      "Belt",
      "each",
    ),
    file(
      "person",
      { Name: "name", Email: "email", Rate: "rate" },
      "Fern Lowe",
      "fern@example.test",
      "28",
    ),
    file(
      "meter",
      {
        ID: null,
        Name: "name",
        Asset: "asset",
        Kind: "meter_kind",
        Unit: "unit",
        Reads: "latest_reading",
      },
      "M1",
      "Strokes",
      "A1",
      "counter",
      "strokes",
      "40",
    ),
    file(
      "pm",
      {
        ID: null,
        Title: "title",
        Asset: "asset",
        Every: "interval_days",
        Steps: "steps",
      },
      "P1",
      "Check guards",
      "A1",
      "7",
      steps,
    ),
    upload(
      csv("orders.csv", [
        ["ID", "Title", "Asset", "Status", "Priority", "Type"],
        ["W1", "Inspect the drive", "A1", "Open", "Routine", "Fix"],
      ]),
      {
        kind: "work_order",
        heads: {
          Title: "name",
          Asset: "asset",
          Status: "status",
          Priority: "priority",
          Type: "work_type",
        },
        words: {
          Status: { Open: "approved" },
          Priority: { Routine: "normal" },
          Type: { Fix: "corrective" },
        },
      },
    ),
  );
  assert.equal(report.counts.new, 7);
  const order = onlyId(report, "work_order");
  const exported = async (gone: boolean) => {
    const page = await make(h, token);
    const { bytes } = await downloaded(h, token, page.latest?.id as string);
    const made = unpack(bytes);
    t.after(made.remove);
    for (const kind of importKinds) {
      const id = onlyId(report, kind);
      const row = (await sameAsStored(h, made, kind)).find((r) => r.id === id);
      assert.ok(row, kind);
      assert.equal(!!row?.deleted_at, gone, kind);
    }
    const [origin] = await sameAsStored(h, made, "work_order_import");
    assert.equal(origin?.work_order_id, order);
    assert.equal(origin.batch_id, report.id);
    assert.equal(origin.source_id, "W1");
    const undo = await sameAsStored(h, made, "work_order_import_undo");
    assert.deepEqual(
      undo.map((r) => [r.batch_id, r.removed]),
      gone ? [[report.id, [order]]] : [],
    );
    for (const table of [
      "import_batch",
      "import_batch_row",
      "import_person",
      "document",
      "document_version",
    ])
      await sameAsStored(h, made, table);
    const [part] = made.records("document_part");
    assert.deepEqual(
      made.read(`files/documents/${part?.version_id}.txt`),
      Buffer.from(steps),
    );
    return bytes;
  };
  await exported(false);
  await imports.undo(report.id);
  const bytes = await exported(true);
  // Restore the downloaded ZIP itself. Undo keeps the order and its origins as history.
  const path = join(fs.mkdtempSync(join(tmpdir(), "hum-kinds-")), "after.zip");
  fs.writeFileSync(path, bytes);
  const check = await checkRestore(
    path,
    { ...server, migrations: migrationFiles() },
    limits,
  );
  assert.ok(check.ok, JSON.stringify(check));
  const target = await restoreDatabase();
  t.after(() => target.close());
  const client = await target.owner.connect();
  try {
    const result = await loadRestore({
      client,
      check,
      restoreId: randomUUID(),
      admin: { personId: h.admin, passwordHash: await hashPassword(PASSWORD) },
    });
    assert.ok(result.ok, JSON.stringify(result));
  } finally {
    client.release();
  }
  assert.deepEqual(
    (
      await target.app.query(
        `SELECT w.id, w.asset_id, w.status, i.source_id, u.removed,
       w.deleted_at = u.created_at AND w.undone_at = u.created_at AS gone
     FROM work_order w JOIN work_order_import i ON i.work_order_id=w.id
     JOIN work_order_import_undo u ON u.batch_id=i.batch_id WHERE i.batch_id=$1`,
        [report.id],
      )
    ).rows,
    [
      {
        id: order,
        asset_id: onlyId(report, "asset"),
        status: "approved",
        source_id: "W1",
        removed: [order],
        gone: true,
      },
    ],
  );
});

test("a full export keeps saved value and kind choices and the retired asset kept by Undo", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const token = (await h.signIn(h.admin)).token;
  const site = (await h.createSite("Quay", [])).id;
  await importCsv(
    h,
    token,
    site,
    "location",
    "rooms.csv",
    [
      ["ID", null],
      ["Room", "name"],
    ],
    [["L1", "Dock"]],
  );

  const split = {
    column: 0,
    choices: [
      { value: "Machine", kind: "asset" },
      { value: "Dial", kind: "left_out" },
    ],
  };
  const mappings = [
    {
      kind: "asset",
      identify: 1,
      columns: [null, null, "name", "location"],
      rules: [
        {
          column: 3,
          matches: [
            { from: "D", to: "Dock" },
            { from: "Offsite", to: null },
          ],
        },
      ],
    },
  ];
  const file_name = "equipment.csv";
  const files = [
    {
      file_name,
      file: Buffer.from(
        "Kind,ID,Name,Area\nMachine,A1,Press,D\nMachine,A2,Saw,Offsite\nDial,M1,Gauge,D",
      ).toString("base64"),
      sources: [{ sheet: null, header_row: 1, split, mappings }],
    },
  ];
  const imports = `/api/sites/${site}/imports`;
  const post = (path: string, body: unknown) =>
    call(h, h.app, token, "POST", path, body);
  const answers = takingSuggestions(async (body) => {
    const seen = await post(`${imports}/preview`, body);
    return { status: seen.status, body: await seen.json() };
  });
  const preview = parseImportPreview((await answers.preview({ files })).body);
  assert.deepEqual([preview.counts.new, preview.counts.left_out], [1, 2]);
  const ran = await post(imports, {
    id: randomUUID(),
    digest: preview.digest,
    ...answers.sent({ files }),
    save: [{ sources: [file_name], name: "Equipment" }],
  });
  assert.equal(ran.status, 201);
  const batch = parseImportReport(await ran.json());
  const press = batch.outcomes.find((o) => o.source_id === "A1")?.record_id;
  assert.ok(press);
  const retired = await post(`/api/assets/${press}/retire`, {
    reason: "Scrapped",
    children: "move_up",
    child_ids: [],
  });
  assert.equal(retired.status, 200);
  const path = `${imports}/${batch.id}/undo`;
  const undo = parseImportUndo(
    await (await call(h, h.app, token, "GET", path)).json(),
  );
  assert.equal(undo.state, "ready");
  assert.equal((await post(path, { digest: undo.digest })).status, 200);

  const { latest } = await make(h, token);
  assert.ok(latest);
  const made = unpack((await downloaded(h, token, latest.id)).bytes);
  t.after(made.remove);
  const sets = await sameAsStored(h, made, "import_matches");
  assert.equal(sets.length, 1);
  assert.equal(sets[0]?.name, "Equipment");
  assert.deepEqual(sets[0]?.split, split);
  assert.deepEqual(sets[0]?.mappings, mappings);
  const kept = await sameAsStored(h, made, "import_batch_kept", "record_id");
  assert.deepEqual(
    kept.map((r) => [r.batch_id, r.record_id, r.reason]),
    [[batch.id, press, "retired"]],
  );
});

/** Runs `work` once, right before the next build fixes the moment it holds. */
function beforeTheMoment(t: TestContext, work: () => Promise<unknown>) {
  const { query } = pg.Client.prototype;
  let ran = false;
  t.mock.method(pg.Client.prototype, "query", function (
    this: pg.Client,
    ...args: Parameters<typeof query>
  ) {
    const next = () => query.apply(this, args);
    if (
      ran ||
      !String(args[0]).startsWith("SELECT statement_timestamp() AS at")
    )
      return next();
    ran = true;
    return work().then(next);
  } as typeof query);
  return { ran: () => ran };
}

describe("the first week list (#1493)", () => {
  interface Company {
    h: SyncHarness;
    site: string;
    lead: string;
    web: Record<string, string>;
    phone: Record<string, string>;
    phoneSession: string;
  }
  const DEVICES = { web: randomUUID(), phone: randomUUID() };
  const opened: SyncHarness[] = [];
  const made: { of: Company; package: ReturnType<typeof unpack> }[] = [];

  /** A company whose first Admin is signed in on the web and on a phone. */
  async function company(): Promise<Company> {
    const h = await startSyncHarness();
    opened.push(h);
    const site = (await h.pool.query("SELECT id FROM site")).rows[0].id;
    await noCloseOutRequired(h.pool, site);
    const lead = await h.person("Sam Sample");
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site,
        person_id: lead,
        roles: ["Technician"],
      }),
    );
    const signedIn = async (client: "web" | "phone") => {
      const signed = await h.auth.signIn({
        email: "ada@example.test",
        password: PASSWORD,
        client,
        device_id: DEVICES[client],
      });
      assert.ok(signed.ok);
      return signed.token;
    };
    const web = h.bearer(await signedIn("web"));
    const phoneSession = await signedIn("phone");
    const phone = h.bearer(phoneSession);
    return { h, site, lead, web, phone, phoneSession };
  }

  const list = async ({ h }: Company) =>
    (await h.pool.query("SELECT * FROM first_week_list")).rows[0];

  /** The package of the newest export, once it is ready. */
  async function packageOf(of: Company) {
    const { h, phoneSession } = of;
    const { latest } = await pageOf(h, phoneSession);
    assert.equal(latest?.state, "ready");
    const { bytes } = await downloaded(h, phoneSession, latest?.id as string);
    const next = unpack(bytes);
    made.push({ of, package: next });
    return next;
  }

  async function exported(of: Company) {
    await make(of.h, of.phoneSession);
    return packageOf(of);
  }

  /** The list in a package, which is the stored one but for the steps in `done`. */
  async function listIn(of: Company, from: ReturnType<typeof unpack>) {
    const [row] = await sameAsStored(of.h, from, "first_week_list", "id", [
      "done",
    ]);
    return row;
  }

  /** Everything an export must leave as it was: the row, its trail and its numbers. */
  const traces = async ({ h }: Company) => ({
    row: (await h.pool.query("SELECT t::text AS row FROM first_week_list t"))
      .rows,
    trail: (
      await h.pool.query(
        "SELECT e::text AS entry FROM audit_entry e WHERE table_name <> 'full_export' ORDER BY id",
      )
    ).rows,
  });

  async function finishedJob({ h, site, lead }: Company, title: string) {
    const { id } = await withActor(h.pool, h.admin, async (tx) => {
      const place = await createRecord(tx, "location", {
        site_id: site,
        name: `${title} bay`,
      });
      return createRecord(tx, "work_order", {
        site_id: site,
        location_id: place.id,
        title,
        work_type: "corrective",
        urgency: "normal",
        priority: 3,
        target_from: new Date(),
        finish_by: new Date(),
        lead_id: lead,
      });
    });
    const move = (status: string) =>
      withActor(h.pool, h.admin, (tx) =>
        updateRecord(tx, "work_order", id, { status }),
      );
    await move("approved");
    await move("planned");
    await readyToSchedule(h.pool, h.admin, id);
    for (const status of ["scheduled", "in_progress", "complete"])
      await move(status);
    return id;
  }

  /** Closes a finished job over sync, as each kind of client can. */
  async function close(
    { h, site }: Company,
    as: Record<string, string>,
    id: string,
  ) {
    const res = await h.app.request("http://hum.test/api/sync/push", {
      method: "POST",
      headers: callHeaders(as),
      body: JSON.stringify({
        changes: [
          {
            change_id: randomUUID(),
            site_id: site,
            table: "work_order",
            record_id: id,
            op: "command",
            fields: { kind: "close", from: "complete" },
            base: {},
            made_at: new Date().toISOString(),
          },
        ],
      }),
    });
    const { receipts } = (await res.json()) as { receipts: Receipt[] };
    assert.equal(receipts[0]?.outcome, "applied", JSON.stringify(receipts));
  }

  const statusIn = (from: ReturnType<typeof unpack>, id: string) =>
    from.records("work_order").find((order) => order.id === id)?.status;

  after(async () => {
    for (const each of made) each.package.remove();
    for (const each of opened) await each.close();
  });

  it("holds a phone's close that lands right before its moment, in the order and in the list", async (t) => {
    const one = await company();
    const order = await finishedJob(one, "Seal closed at the last moment");
    const pause = beforeTheMoment(t, () => close(one, one.phone, order));
    await make(one.h, one.phoneSession);
    assert.ok(pause.ran());
    const next = await packageOf(one);
    assert.equal(statusIn(next, order), "closed");
    const { done } = await listIn(one, next);
    assert.deepEqual(Object.keys(done), ["close"]);
    assert.equal(done.close.record_id, order);
  });

  describe("in one company, export after export", () => {
    let one: Company;
    let order = "";
    before(async () => {
      one = await company();
    });

    it("holds the list whole, with the person's own choices and no step a web close did", async () => {
      const id = await finishedJob(one, "Seal closed on the web");
      await close(one, one.web, id);
      const { h, phoneSession } = one;
      const { install } = (await (
        await call(h, h.app, phoneSession, "GET", "/api/first-week")
      ).json()) as { install: string };
      for (const [path, body] of [
        ["steps/labels", { install, skipped: true }],
        ["visibility", { install, hidden: true }],
      ] as const) {
        const at = `/api/first-week/${path}`;
        const res = await call(h, h.app, phoneSession, "PUT", at, body);
        assert.equal(res.status, 200);
      }
      const next = await exported(one);
      assert.equal(statusIn(next, id), "closed");
      const [row] = await sameAsStored(h, next, "first_week_list");
      assert.deepEqual(
        [row.person_id, row.site_id, row.skipped, row.hidden, row.done],
        [h.admin, one.site, ["labels"], true, {}],
      );
    });

    it("holds nothing of a phone's close that lands after its moment", async () => {
      order = await finishedJob(one, "Seal closed on a phone");
      await whileBuilding(one.h, async () => {
        const { latest } = await pageOf(one.h, one.phoneSession);
        await start(one.h, one.phoneSession, latest?.id ?? null);
        await close(one, one.phone, order);
      });
      const next = await packageOf(one);
      assert.equal(statusIn(next, order), "complete");
      assert.deepEqual((await listIn(one, next)).done, {});
    });

    it("holds a step nobody has read yet as done, and changes nothing itself", async () => {
      const was = await traces(one);
      const next = await exported(one);
      assert.deepEqual(await traces(one), was);
      assert.deepEqual((await list(one)).done, {});
      const row = await listIn(one, next);
      assert.deepEqual(Object.keys(row.done), ["close"]);
      assert.deepEqual(
        [row.done.close.record_id, row.done.close.by_name],
        [order, "Ada Admin"],
      );
      const { h, phoneSession } = one;
      await call(h, h.app, phoneSession, "GET", "/api/first-week");
      assert.deepEqual(row.done, (await list(one)).done);
    });

    it("keeps the first one the list already has over an earlier one in the trail", async () => {
      const { h, site } = one;
      await withActor(h.pool, h.admin, async (tx) => {
        const place = await createRecord(tx, "location", {
          site_id: site,
          name: "Pump room",
        });
        await createRecord(tx, "asset", {
          site_id: site,
          location_id: place.id,
          name: "Transfer pump",
        });
      });
      const kept = {
        at: "2026-01-05T08:00:00.000Z",
        by_name: "Bea Before",
        record_id: randomUUID(),
      };
      await withActor(h.pool, "system:test", (tx) =>
        tx.client.query(
          "UPDATE first_week_list SET done = done || jsonb_build_object('data', $1::jsonb)",
          [JSON.stringify(kept)],
        ),
      );
      const [row] = await sameAsStored(
        h,
        await exported(one),
        "first_week_list",
      );
      assert.deepEqual(row.done.data, kept);
    });

    it("makes no package while it can't read a step", async (t) => {
      t.mock.method(console, "error", () => {});
      const { query } = pg.Client.prototype;
      let refused = 0;
      t.mock.method(pg.Client.prototype, "query", function (
        this: pg.Client,
        ...args: Parameters<typeof query>
      ) {
        if (
          !/FROM audit_entry e WHERE [\s\S]*'label_print'/.test(String(args[0]))
        )
          return query.apply(this, args);
        refused += 1;
        return Promise.reject(new Error("stopped by the test"));
      } as typeof query);
      const { latest } = await make(one.h, one.phoneSession);
      assert.equal(refused, 1);
      assert.deepEqual([latest?.state, latest?.failure], ["failed", "unknown"]);
    });
  });

  it("holds neither a Hum's identity nor anything of a sign-in session, in any file", async () => {
    assert.equal(made.length, 5);
    for (const { of, package: each } of made) {
      const { rows: sessions } = await of.h.pool.query<{
        id: string;
        token_hash: string;
      }>("SELECT id::text, token_hash FROM auth_session");
      const { rows: epoch } = await of.h.pool.query<{ id: string }>(
        "SELECT id::text FROM sync_epoch",
      );
      const secrets = {
        identity: epoch[0]?.id as string,
        token: of.phoneSession,
        ...Object.fromEntries(
          sessions.map(({ token_hash }, at) => [`hash ${at}`, token_hash]),
        ),
      };
      assert.ok(sessions.length >= 2);
      assert.deepEqual(foundIn(each, secrets), []);
      assert.ok(!each.paths.includes("records/auth_session.jsonl"));
      // The trail names the session each of its emptied entries was about.
      const ids = Object.fromEntries(sessions.map(({ id }) => [id, id]));
      const trail = each
        .records("audit_entry")
        .map((entry) =>
          entry.table_name === "auth_session"
            ? { ...entry, record_id: null }
            : entry,
        );
      assert.ok(
        !Object.keys(ids).some((id) => JSON.stringify(trail).includes(id)),
      );
      assert.deepEqual(
        foundIn(each, ids).filter((at) => !at.endsWith("/audit_entry.jsonl")),
        [],
      );
      const copies = each
        .records("audit_entry")
        .filter((entry) => entry.table_name === "auth_session");
      assert.ok(copies.length >= 2);
      for (const { before_value, after_value } of copies)
        assert.deepEqual({ ...before_value, ...after_value }, {});
      const own = each.lines("first_week_list").join("");
      for (const device of Object.values(DEVICES))
        assert.ok(!own.includes(device));
    }
  });
});

test("an export holds one moment while people keep working, and blocks none of them", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const token = (await h.signIn(h.admin)).token;
  const site = (await h.createSite("Dallas Plant 02", [])).id;
  const place = (name: string) =>
    withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "location", { site_id: site, name, code: name }),
    );
  const before = await place("BEFORE");
  const building = await whileBuilding(h, async () => {
    const { latest } = await start(h, token, null);
    assert.equal(latest?.state, "building");

    await place("DURING");
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "asset", {
        site_id: site,
        name: "Asset DURING",
        location_id: before.id,
      }),
    );
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "location", before.id, { name: "RENAMED" }),
    );
    return latest;
  });

  const page = (await (
    await call(h, h.app, token, "GET", "/api/full-exports")
  ).json()) as FullExportPage;
  const { bytes } = await downloaded(h, token, page.latest?.id as string);
  const made = unpack(bytes);
  t.after(made.remove);
  const names = made.records("location").map((l) => l.name);
  assert.ok(names.includes("BEFORE"));
  assert.ok(!names.includes("RENAMED") && !names.includes("DURING"));
  const trail = JSON.stringify(made.records("audit_entry"));
  assert.ok(!trail.includes("DURING") && !trail.includes("RENAMED"));
  assert.ok(!made.read("csv/locations.csv").includes("DURING"));
  assert.deepEqual(made.records("asset"), []);
  assert.deepEqual(page.latest?.contents, countsIn(made));
  assert.deepEqual(building?.contents, page.latest?.contents);
});

test("only a company-level Admin starts, sees or downloads one, and only while they are one", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const other = await h.person("Bea Second", "Admin");
  const manager = await h.person("Cal Manager", "Manager");
  const siteAdmin = await h.person("Dee Site");
  const technician = await h.person("Eli Tech");
  const site = await h.createSite("Dallas Plant 02", [siteAdmin], ["Admin"]);
  await withActor(h.pool, h.admin, (tx) =>
    createRecord(tx, "site_member", {
      site_id: site.id,
      person_id: technician,
      roles: ["Technician"] satisfies Role[],
    }),
  );
  const tokens = {
    admin: (await h.signIn(h.admin)).token,
    other: (await h.signIn(other)).token,
    manager: (await h.signIn(manager)).token,
    siteAdmin: (await h.signIn(siteAdmin)).token,
    technician: (await h.signIn(technician)).token,
  };
  const page = await make(h, tokens.other);
  const id = page.latest?.id as string;
  const statuses = async (token: string | null) => {
    const results = [];
    for (const [method, path, body] of [
      ["POST", "/api/full-exports", { after: null }],
      ["GET", "/api/full-exports", undefined],
      ["GET", "/api/full-exports/contents", undefined],
      ["GET", `/api/full-exports/${id}/file`, undefined],
    ] as const) {
      const res = await call(h, h.app, token, method, path, body);
      results.push(res.status);
      await res.arrayBuffer();
      await h.fullExports.idle();
    }
    return results;
  };
  assert.deepEqual(await statuses(tokens.admin), [202, 200, 200, 200]);
  for (const role of ["manager", "siteAdmin", "technician"] as const)
    assert.deepEqual(await statuses(tokens[role]), [404, 404, 404, 404], role);
  assert.deepEqual(await statuses(null), [401, 401, 401, 401]);

  // HEAD answers as GET does, and sends no bytes.
  const reads = [
    "/api/full-exports",
    "/api/full-exports/contents",
    `/api/full-exports/${id}/file`,
  ];
  for (const [who, token, status] of [
    ["admin", tokens.admin, 200],
    ["manager", tokens.manager, 404],
    ["siteAdmin", tokens.siteAdmin, 404],
    ["technician", tokens.technician, 404],
    ["signed out", null, 401],
  ] as const)
    for (const path of reads) {
      const got = await call(h, h.app, token, "GET", path);
      const bytes = (await got.arrayBuffer()).byteLength;
      const head = await call(h, h.app, token, "HEAD", path);
      assert.deepEqual([head.status, got.status], [status, status], who);
      assert.equal((await head.arrayBuffer()).byteLength, 0, `${who} ${path}`);
      assert.ok(bytes > 0);
      if (status === 200 && path.endsWith("/file"))
        assert.equal(head.headers.get("content-length"), String(bytes));
    }

  // A key gets nothing, whatever it is and whatever its roles.
  const made = async () =>
    (
      await h.pool.query<{ exports: string; audit: string }>(
        `SELECT (SELECT count(*) FROM full_export) AS exports,
           (SELECT count(*) FROM audit_entry WHERE table_name = 'full_export') AS audit`,
      )
    ).rows[0];
  const newest = (await pageOf(h, tokens.admin)).latest?.id;
  for (const kind of ["agent", "integration"] as const)
    for (const [held, company_role, sites] of [
      ["site roles", null, [{ site_id: site.id, roles: ["Admin", "Manager"] }]],
      ["a company-level Admin", "Admin", []],
    ] satisfies [
      string,
      AddAgentRequest["company_role"],
      AddAgentRequest["sites"],
    ][]) {
      const who = `${kind} with ${held}`;
      const joined = await call(h, h.app, tokens.admin, "POST", "/api/agents", {
        kind,
        name: `Plant ${who}`,
        acts_for_id: null,
        company_role,
        sites,
      } satisfies AddAgentRequest);
      assert.equal(joined.status, 201, who);
      const { key } = parseAgentWithKey(await joined.json()).key;
      // The key works, so a refusal below is this rule's and no other's.
      const known = await call(h, h.app, key, "GET", "/api/sites");
      assert.equal(known.status, 200, who);
      const was = await made();
      for (const path of reads)
        for (const method of ["GET", "HEAD"]) {
          const res = await call(h, h.app, key, method, path);
          assert.equal(res.status, 403, `${who}: ${method} ${path}`);
          const text = await res.text();
          if (method === "HEAD") assert.equal(text, "");
          else assert.equal(JSON.parse(text).error, "person_only", who);
        }
      for (const after of [newest, null]) {
        const res = await call(h, h.app, key, "POST", "/api/full-exports", {
          site_id: null,
          after,
        });
        assert.equal(res.status, 403, who);
        assert.equal(JSON.parse(await res.text()).error, "person_only", who);
      }
      await h.fullExports.idle();
      assert.deepEqual(await made(), was, who);

      const list = await h.app.request("http://hum.test/api/mcp", {
        method: "POST",
        headers: {
          ...h.bearer(key),
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "mcp-protocol-version": "2025-11-25",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      });
      assert.equal(list.status, 200, who);
      const answer = await list.text();
      const names = MCP_TOOL_NAMES.filter((n) => answer.includes(`"${n}"`));
      assert.deepEqual(names, [...MCP_TOOL_NAMES], who);
      assert.doesNotMatch(answer, /full.?export/i, who);
    }

  // The Admin who made it loses the role: the finished file is closed to them.
  const { body } = await call(
    h,
    h.app,
    tokens.other,
    "GET",
    `/api/full-exports/${id}/file`,
  );
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "person", other, { company_role: null }),
  );
  await assert.rejects(new Response(body).arrayBuffer());
  assert.deepEqual(await statuses(tokens.other), [404, 404, 404, 404]);
  assert.deepEqual(await statuses(tokens.admin), [202, 200, 200, 200]);
});

test("names every migration, so one that landed late is missed", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const { token } = await h.signIn(h.admin);
  const hum = async () => {
    const page = await make(h, token);
    const { bytes } = await downloaded(h, token, page.latest?.id as string);
    const made = unpack(bytes);
    t.after(() => made.remove());
    return made.about.hum;
  };
  const all = await hum();
  const late = "0161_api_repeats_and_pages.sql";
  await h.pool.query("DELETE FROM schema_migration WHERE name = $1", [late]);
  const fewer = await hum();
  assert.notDeepEqual(fewer, all);
  assert.equal(fewer.migrations.at(-1), all.migrations.at(-1));
  assert.deepEqual(
    fewer.migrations,
    all.migrations.filter((name) => name !== late),
  );
});

test("one is built at a time, and everyone sees the same one", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const other = await h.person("Bea Second", "Admin");
  const tokens = [
    (await h.signIn(h.admin)).token,
    (await h.signIn(other)).token,
  ];
  const pages = await whileBuilding(h, () => {
    return Promise.all(tokens.map(async (token) => start(h, token, null)));
  });
  assert.equal(pages[0]?.latest?.id, pages[1]?.latest?.id);
  const { rows } = await h.pool.query("SELECT state FROM full_export");
  assert.deepEqual(rows, [{ state: "ready" }]);
});

describe("a start names the export it follows (#1466)", () => {
  let h: SyncHarness;
  let ada = "";
  let bea = "";
  /** How a test ends the newest export, so the next can follow it. */
  const become = (state: "failed" | "expired") =>
    h.pool.query(
      state === "failed"
        ? `UPDATE full_export SET state = 'failed', failure = 'unknown'
           WHERE id = (SELECT id FROM full_export ORDER BY started_at DESC, id LIMIT 1)`
        : `UPDATE full_export SET expires_at = now() - interval '1 second'
           WHERE id = (SELECT id FROM full_export ORDER BY started_at DESC, id LIMIT 1)`,
    );
  /** Exports, and entries in the audit trail that one was made. */
  const made = async () => {
    const { rows } = await h.pool.query<{ exports: number; audit: number }>(
      `SELECT (SELECT count(*)::integer FROM full_export) AS exports,
         (SELECT count(*)::integer FROM audit_entry WHERE table_name = 'full_export') AS audit`,
    );
    return [rows[0]?.exports, rows[0]?.audit];
  };
  const begin = async (token: string, after: string | null) => {
    const page = await start(h, token, after);
    await h.fullExports.idle();
    return page.latest?.id as string;
  };

  beforeEach(async () => {
    h = await startSyncHarness();
    ada = (await h.signIn(h.admin)).token;
    bea = (await h.signIn(await h.person("Bea Second", "Admin"))).token;
  });
  afterEach(() => h.close());

  it("starts nothing for the same request sent again, whatever became of the export", async () => {
    const first = await begin(ada, null);
    assert.deepEqual(await made(), [1, 1]);
    const again = await begin(ada, null);
    assert.deepEqual(await made(), [1, 1]);
    assert.equal(again, first);
    await become("failed");
    assert.equal(await begin(ada, null), first);
    assert.deepEqual(await made(), [1, 1]);
  });

  it("starts nothing from a page two exports old", async () => {
    const first = await begin(ada, null);
    await begin(ada, first);
    const third = await begin(bea, (await pageOf(h, bea)).latest?.id as string);
    assert.deepEqual(await made(), [3, 3]);
    assert.equal(await begin(ada, first), third);
    assert.equal(await begin(ada, null), third);
    assert.deepEqual(await made(), [3, 3]);
  });

  it("starts one after a ready, a failed or an expired one, from a page that shows it", async () => {
    let newest = await begin(ada, null);
    for (const state of ["ready", "failed", "expired"] as const) {
      if (state !== "ready") await become(state);
      const { latest } = await pageOf(h, bea);
      assert.deepEqual([latest?.id, latest?.state], [newest, state]);
      const next = await begin(bea, newest);
      assert.notEqual(next, newest);
      newest = next;
    }
    assert.deepEqual(await made(), [4, 4]);
  });

  it("starts one for two Admins on the same page, at once or one after the other's has ended", async () => {
    const together = await Promise.all([begin(ada, null), begin(bea, null)]);
    assert.equal(together[0], together[1]);
    assert.deepEqual(await made(), [1, 1]);

    const next = await begin(ada, together[0]);
    assert.equal((await pageOf(h, ada)).latest?.state, "ready");
    assert.equal(await begin(bea, together[0]), next);
    assert.deepEqual(await made(), [2, 2]);
  });

  it("compares only once no other start is under way", async () => {
    const other = await h.pool.connect();
    const lock = "hashtextextended('full_export_start', 0)";
    try {
      await other.query(`SELECT pg_advisory_lock(${lock})`);
      let answered = false;
      const waiting = start(h, ada, null).finally(() => {
        answered = true;
      });
      const waits = async () =>
        (
          await h.pool.query(
            "SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND NOT granted",
          )
        ).rowCount;
      while (!answered && !(await waits()))
        await new Promise((resolve) => setTimeout(resolve, 5));
      // Another one starts and ends while that request waits.
      const { rows } = await h.pool.query<{ id: string }>(
        `INSERT INTO full_export (organisation_id, person_id)
         SELECT organisation_id, id FROM person WHERE id = $1
         ON CONFLICT DO NOTHING RETURNING id::text`,
        [h.admin],
      );
      await h.pool.query(
        `UPDATE full_export SET state = 'failed', failure = 'unknown', finished_at = now()
         WHERE id = $1`,
        [rows[0]?.id],
      );
      await other.query(`SELECT pg_advisory_unlock(${lock})`);
      const { latest } = await waiting;
      await h.fullExports.idle();
      assert.deepEqual([latest?.id, latest?.state], [rows[0]?.id, "failed"]);
      assert.deepEqual(await made(), [1, 0]);
    } finally {
      other.release(true);
    }
  });

  it("puts a new one after the one it follows, even once the server's clock went back", async () => {
    const first = await begin(ada, null);
    await h.pool.query(
      "UPDATE full_export SET started_at = now() + interval '1 hour'",
    );
    const next = await begin(ada, first);
    assert.notEqual(next, first);
    assert.equal(await begin(ada, first), next);
    assert.deepEqual(await made(), [2, 2]);
  });

  it("refuses a start that doesn't say what it follows", async () => {
    for (const body of [
      {},
      { site_id: null },
      { after: "" },
      { after: "latest" },
      { after: 1 },
      { after: [randomUUID()] },
      { after: null, site_id: "here" },
      [],
    ]) {
      const res = await call(h, h.app, ada, "POST", "/api/full-exports", body);
      assert.equal(res.status, 400, JSON.stringify(body));
      assert.deepEqual(await res.json(), { error: "bad_request" });
    }
    assert.deepEqual(await made(), [0, 0]);
  });
});

test("a file is kept 7 days, then its bytes are deleted; a newer one doesn't shorten that", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const token = (await h.signIn(h.admin)).token;
  const first = (await make(h, token)).latest;
  const page = await make(h, token);
  assert.equal(page.earlier[0]?.id, first?.id);
  assert.equal(page.earlier[0]?.state, "ready");
  assert.equal(
    Date.parse(first?.expires_at ?? "") - Date.parse(first?.finished_at ?? ""),
    7 * 24 * 60 * 60 * 1000,
  );
  await downloaded(h, token, first?.id as string);

  await h.pool.query(
    "UPDATE full_export SET expires_at = now() - interval '1 second' WHERE id = $1",
    [first?.id],
  );
  // Refused from that moment, before the sweep has run.
  const late = await call(
    h,
    h.app,
    token,
    "GET",
    `/api/full-exports/${first?.id}/file`,
  );
  assert.equal(late.status, 404);
  await h.fullExports.sweep();
  const { rows } = await h.pool.query<{ export_id: string }>(
    "SELECT DISTINCT export_id::text FROM full_export_part",
  );
  assert.deepEqual(rows, [{ export_id: page.latest?.id }]);
  const after = (await (
    await call(h, h.app, token, "GET", "/api/full-exports")
  ).json()) as FullExportPage;
  assert.equal(after.earlier[0]?.state, "expired");
  assert.ok(after.earlier[0]?.file_deleted_at);
  await downloaded(h, token, page.latest?.id as string);
});

test("a build that can't finish leaves no bytes and says why", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const token = (await h.signIn(h.admin)).token;
  const other = await h.person("Bea Second", "Admin");
  const otherToken = (await h.signIn(other)).token;
  const bytes = async () =>
    Number(
      (await h.pool.query("SELECT count(*) AS n FROM full_export_part")).rows[0]
        .n,
    );

  const stopAt = async (code: string) => {
    await h.pool.query(`
      CREATE OR REPLACE FUNCTION test_stop() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'stopped by the test' USING ERRCODE = '${code}'; END $$`);
    await h.pool.query(
      "CREATE OR REPLACE TRIGGER test_stop AFTER INSERT ON full_export_part FOR EACH ROW EXECUTE FUNCTION test_stop()",
    );
  };
  t.mock.method(console, "error", () => {});
  await stopAt("53100");
  let page = await make(h, token);
  assert.equal(page.latest?.state, "failed");
  assert.equal(page.latest?.failure, "no_room");
  assert.ok((page.latest?.needed_bytes ?? 0) > 0);
  await stopAt("XX000");
  page = await make(h, token);
  assert.equal(page.latest?.failure, "unknown");
  await h.pool.query("DROP TRIGGER test_stop ON full_export_part");
  assert.equal(await bytes(), 0);
  assert.deepEqual(page.earlier, []);

  // Its server stopped: another one finds the lock free and settles it.
  await h.pool.query(
    `INSERT INTO full_export (organisation_id, person_id, started_at, snapshot_at)
     SELECT organisation_id, id, now() - interval '2 minutes', now() FROM person WHERE id = $1`,
    [h.admin],
  );
  await h.pool.query(
    "INSERT INTO full_export_part SELECT id, 0, 'left over' FROM full_export WHERE state = 'building'",
  );
  await h.fullExports.sweep();
  assert.equal(await bytes(), 0);
  const { rows } = await h.pool.query(
    "SELECT failure FROM full_export ORDER BY started_at LIMIT 1",
  );
  assert.deepEqual(rows, [{ failure: "unknown" }]);

  // The Admin who started it loses the role before it is done.
  await whileBuilding(h, async () => {
    await start(h, otherToken, page.latest?.id ?? null);
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "person", other, { company_role: null }),
    );
  });
  page = (await (
    await call(h, h.app, token, "GET", "/api/full-exports")
  ).json()) as FullExportPage;
  assert.equal(page.latest?.failure, "access");
  assert.equal(await bytes(), 0);
  const trail = await h.pool.query(
    "SELECT 1 FROM audit_entry WHERE table_name = 'full_export'",
  );
  assert.equal(trail.rowCount, 0);
});

test("the Admin who started it gets an email with a link to the page, unless they lost the role", async (t) => {
  const smtp = await smtpStub();
  t.after(() => smtp.close());
  const h = await startSyncHarness();
  t.after(() => h.close());
  // Started from a site with no mail: another site's service sends it.
  const quiet = await h.createSite("Austin Plant 09", []);
  const dallas = await h.createSite("Dallas Plant 02", []);
  const secretKey = Buffer.alloc(32, 43);
  const resolve = async () => "127.0.0.1";
  const saved = await createMailSetup({
    pool: h.appPool,
    secretKey,
    sendTest: createSmtpTestSender(resolve),
  }).save(h.admin, dallas.id, {
    host: "smtp.example.test",
    port: smtp.port,
    security: "none",
    from_name: "Example Foods Maintenance",
    from_address: "maintenance@example.test",
    username: "mailer",
    password: "fake-smtp-password",
  });
  assert.ok("status" in saved && saved.status === "on");
  const fullExports = createFullExports({
    pool: h.appPool,
    mail: { secretKey, publicUrl: PUBLIC_URL },
  });
  const app = createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: { ...services(h.appPool), fullExports },
  });
  const dispatcher = createMailDispatcher({
    pool: h.appPool,
    secretKey,
    maySend: mayEmail,
    send: createSmtpSender(resolve),
  });
  const other = await h.person("Bea Second", "Admin");
  const token = (await h.signIn(other)).token;
  const begin = async (after: string | null) => {
    const res = await call(h, app, token, "POST", "/api/full-exports", {
      site_id: quiet.id,
      after,
    });
    assert.equal(res.status, 202);
    const page = (await res.json()) as FullExportPage;
    assert.equal(page.emails, true);
    await fullExports.idle();
  };
  await begin(null);
  smtp.messages.length = 0;
  await dispatcher.dispatch();
  assert.equal(smtp.messages.length, 1);
  const text = (smtp.messages[0]?.raw ?? "")
    .replace(/=\n/g, "")
    .replaceAll("=3D", "=");
  assert.match(text, /The full export is ready/);
  assert.match(text, /https:\/\/hum\.example\.test\/\?page=full-export/);
  assert.doesNotMatch(text, /api\/full-exports|token|attachment/i);
  const { rows } = await h.pool.query<{ id: string }>(
    "SELECT id::text FROM full_export",
  );
  assert.ok(!text.includes(rows[0]?.id as string));

  await begin(rows[0]?.id as string);
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "person", other, { company_role: "Manager" }),
  );
  smtp.messages.length = 0;
  await dispatcher.dispatch();
  assert.equal(smtp.messages.length, 0);
});

test("webhook history exports results without queue authority and cannot replay across installs", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const token = (await h.signIn(h.admin)).token;
  const site = (await h.createSite("River Mill", [])).id;
  const pool = h.appPool;
  let sends = 0;
  let clock = Date.now();
  const setup = createWebhookSetup({
    pool,
    statement: { stated: "self_host" },
    secretKey: randomBytes(32),
    now: () => new Date(clock),
    check: async () => ({ outcome: "ok", needs: "nothing" }),
    delivery: {
      maySend: async () => true,
      webhookPayload: async () => ({ private: "canary-body" }),
      send: async () => {
        sends++;
        return { outcome: "not_accepted", status: 503 };
      },
    },
  });
  const created = await setup.create(h.admin, site, {
    intent: randomUUID(),
    name: "Kiln",
    address: "https://example.test/canary-address",
    events: ["work_reopened"],
    account: { role: "Planner" },
  });
  assert.ok("webhook" in created && created.secret);
  const id = created.webhook.id;
  await withActor(pool, h.admin, (tx) =>
    emitEvent(tx, {
      siteId: site,
      kind: "work_reopened",
      recordId: randomUUID(),
    }),
  );
  await setup.drain();
  await setup.test(h.admin, site, id, { intent: randomUUID(), version: 1 });
  assert.equal(sends, 2);
  const claim = randomUUID();
  await pool.query(
    "UPDATE webhook_delivery SET claim=$1,claimed_until=now()+interval '1 minute' WHERE webhook_id=$2 AND state='retry'",
    [claim, id],
  );
  // Pruning hasn't run. Even a recent try belongs to its expired delivery.
  const expired = randomUUID();
  await pool.query(
    `WITH old AS (
       INSERT INTO webhook_delivery (id, webhook_id, created_at, test_epoch, attempts, state)
       SELECT $1, $2, now() - interval '721 hours', id, 1, 'failed' FROM sync_epoch
       RETURNING id
     )
     INSERT INTO webhook_try (delivery_id, attempt, tried_at, manual, outcome, status)
     SELECT id, 1, now(), true, 'not_accepted', 503 FROM old`,
    [expired, id],
  );
  const epoch = (await pool.query("SELECT id FROM sync_epoch")).rows[0].id;
  const page = await make(h, token);
  assert.ok(page.latest?.state === "ready");
  const made = unpack((await downloaded(h, token, page.latest.id)).bytes);
  t.after(() => made.remove());
  for (const table of [
    "webhook_event",
    "webhook_command",
    "webhook_secret",
    "mail_queue",
  ])
    assert.ok(table in made.about.left_out);
  for (const path of made.paths) {
    const content = made.read(path).toString();
    for (const value of [
      epoch,
      claim,
      created.secret,
      "canary-body",
      "canary-address",
    ])
      assert.ok(!content.includes(value), path);
  }
  const deliveries = made.records("webhook_delivery");
  const tries = made.records("webhook_try");
  assert.deepEqual(
    [
      deliveries.length,
      tries.length,
      made.about.records.webhook_delivery?.count,
      made.about.records.webhook_try?.count,
    ],
    [2, 2, 2, 2],
  );
  assert.ok(deliveries.every((d) => d.id !== expired));
  assert.ok(
    tries.every((attempt) =>
      deliveries.some((d) => d.id === attempt.delivery_id),
    ),
  );
  const stored = await pool.query(
    `SELECT FROM webhook_delivery d JOIN webhook_try t ON t.delivery_id=d.id
     WHERE d.id=$1 AND d.created_at <= now()-interval '720 hours' AND t.tried_at > now()-interval '1 hour'`,
    [expired],
  );
  assert.equal(stored.rowCount, 1);
  assert.deepEqual(deliveries.map((d) => d.state).sort(), ["failed", "retry"]);
  for (const d of deliveries) {
    assert.equal(d.webhook_id, id);
    assert.deepEqual(Object.keys(d).sort(), [
      "attempts",
      "created_at",
      "event_id",
      "id",
      "skipped",
      "state",
      "stopped_by",
      "webhook_id",
    ]);
  }

  for (const attempt of tries) {
    assert.equal(attempt.outcome, "not_accepted");
    assert.equal(attempt.status, 503);
    assert.deepEqual(Object.keys(attempt).sort(), [
      "attempt",
      "delivery_id",
      "manual",
      "outcome",
      "person_id",
      "refusal",
      "status",
      "tried_at",
    ]);
  }
  // Even with the old queue intact and the receiver enabled, a new identity fences both paths.
  await h.pool.query("UPDATE sync_epoch SET id=gen_random_uuid()");
  clock += 3600000;
  await setup.drain();
  for (const d of deliveries)
    assert.deepEqual(
      await setup.resend(h.admin, site, { intent: randomUUID(), ids: [d.id] }),
      { error: "not_found" },
    );
  assert.equal(sends, 2);
});
