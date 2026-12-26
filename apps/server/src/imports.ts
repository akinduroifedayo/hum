import { createHash } from "node:crypto";
import {
  type ActorTx,
  createRecord,
  setAuditContext,
  withActor,
} from "@hum/db";
import { recordText } from "@hum/i18n/session";
import {
  countImport,
  type ImportBatch,
  type ImportBatchOutcome,
  type ImportCounts,
  type ImportError,
  type ImportKept,
  type ImportKind,
  type ImportMapping,
  type ImportPreview,
  type ImportRefusal,
  type ImportReport,
  type ImportTable,
  type ImportUndo,
  MAX_IMPORT_FILE_NAME,
  readImportCsv,
  readImportMapping,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import {
  actingRole,
  type HeldRoles,
  mayDo,
  rolesAt,
  siteVisibleTo,
} from "./access.ts";
import { assetCreateValues, assetRefusal, writeNewAsset } from "./assets.ts";
import {
  type ImportPlan,
  type PlannedRecord,
  planImport,
  type SiteAsset,
  type SiteRecord,
  type SiteRecords,
} from "./import-plan.ts";
import {
  lockCreated,
  newestBatch,
  planUndo,
  RESTORED_BATCH,
  writeUndo,
} from "./import-undo.ts";
import { treeRefusal, writeNewLocation } from "./locations.ts";
import { processNameplateProofs } from "./nameplate.ts";

type Db = Pool | PoolClient;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export interface ImportsService {
  /** What importing the file would do. Saves nothing. */
  preview(siteId: string, body: unknown): Promise<ImportPreview | ImportError>;
  /** Imports the file exactly as the preview its digest names, or saves nothing. */
  run(
    personId: string,
    siteId: string,
    body: unknown,
  ): Promise<ImportReport | ImportError>;
  list(siteId: string): Promise<{ imports: ImportBatch[] }>;
  report(siteId: string, id: string): Promise<ImportReport | null>;
  /** What undoing it now would do. Changes nothing. */
  undoPlan(siteId: string, id: string): Promise<ImportUndo | null>;
  /** Undoes the import exactly as its digest names, or changes nothing. */
  undo(
    personId: string,
    siteId: string,
    id: string,
    body: unknown,
  ): Promise<ImportReport | ImportError>;
}

interface ReadFile {
  file_name: string;
  sha256: string;
  table: ImportTable;
  mapping: ImportMapping;
}

/** The file and mapping of a request, read again here: what a client says of them is never taken. */
function readRequest(
  body: unknown,
  keys: readonly string[],
): ReadFile | ImportError {
  const bad = { error: "bad_request" } as const;
  if (!isObject(body) || Object.keys(body).some((k) => !keys.includes(k)))
    return bad;
  const { file, file_name, mapping } = body;
  if (typeof file !== "string" || typeof file_name !== "string") return bad;
  const name = file_name.trim();
  if (
    name === "" ||
    [...name].length > MAX_IMPORT_FILE_NAME ||
    /\p{Cc}/u.test(name)
  )
    return bad;
  const bytes = Buffer.from(file, "base64");
  if (bytes.toString("base64") !== file) return bad;
  const table = readImportCsv(bytes);
  if ("problem" in table) return { error: "file", ...table };
  const read = readImportMapping(mapping, table.headers.length);
  if (!read) return bad;
  return {
    file_name: name,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    table,
    mapping: read,
  };
}

const SOURCES = `ARRAY(SELECT r.source_id FROM import_batch_row r
    JOIN import_batch b ON b.id = r.batch_id
    WHERE r.record_id = t.id AND r.result = 'new' AND r.source_id IS NOT NULL
      AND b.kind = $2) AS source_ids`;

async function siteRecords(
  db: Db,
  siteId: string,
  kind: ImportKind,
): Promise<SiteRecords> {
  const locations = await db.query<
    SiteRecord & { name_message_key: string | null }
  >(
    `SELECT t.id, t.code, t.name, t.name_message_key, t.parent_id, ${SOURCES}
     FROM location t WHERE t.site_id = $1 AND t.deleted_at IS NULL
     ORDER BY t.code, t.id`,
    [siteId, "location" satisfies ImportKind],
  );
  const assets =
    kind === "asset"
      ? await db.query<SiteAsset>(
          `SELECT t.id, t.code, t.name, t.parent_id, t.location_id,
                  t.state = 'retired' AS retired, t.serial_number, t.make,
                  t.model, t.installed_on::text AS installed_on, ${SOURCES}
           FROM asset t WHERE t.site_id = $1 AND t.deleted_at IS NULL
             AND t.undone_at IS NULL
           ORDER BY t.code, t.id`,
          [siteId, kind],
        )
      : { rows: [] };
  const undone =
    kind === "asset"
      ? await db.query<NonNullable<SiteRecords["undone"]>[number]>(
          `SELECT t.code, ${SOURCES} FROM asset t
           WHERE t.site_id = $1 AND t.deleted_at IS NULL
             AND t.undone_at IS NOT NULL
           ORDER BY t.code, t.id`,
          [siteId, kind],
        )
      : { rows: [] };
  return {
    locations: locations.rows.map(({ name_message_key, ...row }) => ({
      ...row,
      name: recordText(name_message_key, row.name),
    })),
    assets: assets.rows,
    undone: undone.rows,
  };
}

/**
 * Why this file can't come in here at all, judged from the imports of its
 * kind before it. One undone with nothing kept left nothing to match, so the
 * file can come in again with other columns (rule 27).
 */
async function refusalOf(
  db: Db,
  siteId: string,
  { table, mapping }: ReadFile,
): Promise<ImportRefusal | null> {
  const earlier = await db.query<{
    number: number;
    identify: number | null;
    same: boolean;
  }>(
    `SELECT number, identify, headers = $3::jsonb AS same FROM import_batch
     WHERE site_id = $1 AND kind = $2 AND (undone_at IS NULL
       OR EXISTS (SELECT 1 FROM import_batch_kept k WHERE k.batch_id = import_batch.id))
     ORDER BY number DESC`,
    [siteId, mapping.kind, JSON.stringify(table.headers)],
  );
  if (mapping.identify === null)
    return earlier.rows.length > 0
      ? { error: "needs_identifying_column" }
      : null;
  const other = earlier.rows.find(
    (b) => b.same && b.identify !== mapping.identify,
  );
  if (!other) return null;
  return other.identify === null
    ? { error: "imported_without_ids", batch: other.number }
    : {
        error: "identified_by_other_column",
        batch: other.number,
        column: other.identify,
      };
}

interface Planned {
  plan: ImportPlan;
  preview: ImportPreview;
}

async function planFor(
  db: Db,
  siteId: string,
  file: ReadFile,
): Promise<Planned | ImportRefusal> {
  const refusal = await refusalOf(db, siteId, file);
  if (refusal) return refusal;
  const plan = planImport(
    file.table,
    file.mapping,
    await siteRecords(db, siteId, file.mapping.kind),
  );
  const digest = createHash("sha256")
    .update(JSON.stringify([siteId, file.sha256, file.mapping, plan]))
    .digest("hex");
  return {
    plan,
    preview: {
      outcomes: plan.outcomes,
      counts: countImport(plan.outcomes),
      digest,
    },
  };
}

const BATCH_COLUMNS = `b.id, b.number, b.kind, b.file_name, b.created_at,
  p.name AS created_by, b.headers, b.digest, b.created_by AS person_id,
  b.undone_at, u.name AS undone_by`;
// i18n-ignore: SQL syntax
const BATCHES = `import_batch b JOIN person p ON p.id::text = b.created_by
  LEFT JOIN person u ON u.id::text = b.undone_by`;

interface DbBatch {
  id: string;
  number: number;
  kind: ImportKind;
  file_name: string;
  created_at: Date;
  created_by: string;
  headers: string[];
  digest: string;
  person_id: string;
  undone_at: Date | null;
  undone_by: string | null;
}

const toBatch = (row: DbBatch, counts: ImportCounts): ImportBatch => ({
  id: row.id,
  number: row.number,
  kind: row.kind,
  file_name: row.file_name,
  created_at: row.created_at.toISOString(),
  created_by: row.created_by,
  counts,
  undone: row.undone_at && {
    at: row.undone_at.toISOString(),
    by: row.undone_by ?? "",
  },
});

async function readReport(
  db: Db,
  siteId: string,
  id: string,
): Promise<ImportReport | null> {
  const found = await db.query<DbBatch & { restored: boolean }>(
    `SELECT ${BATCH_COLUMNS}, ${RESTORED_BATCH} AS restored FROM ${BATCHES} WHERE b.id = $1 AND b.site_id = $2`,
    [id, siteId],
  );
  const batch = found.rows[0];
  if (!batch) return null;
  const outcomes = await db.query<ImportBatchOutcome>(
    `SELECT r.rows, r.source_id, r.name, r.result, r.reason, r.parent,
            r.location, r.record_id, r.cells, coalesce(a.code, l.code) AS code
     FROM import_batch_row r
     LEFT JOIN asset a ON a.id = r.record_id
     LEFT JOIN location l ON l.id = r.record_id
     WHERE r.batch_id = $1 ORDER BY r.position`,
    [id],
  );
  const kept = await db.query<ImportKept>(
    `SELECT a.id, a.code, a.name, k.reason FROM import_batch_kept k
     JOIN asset a ON a.id = k.record_id WHERE k.batch_id = $1
     ORDER BY k.reason DESC, length(a.code), a.code`,
    [id],
  );
  const newest =
    batch.undone_at || batch.restored ? null : await newestBatch(db, siteId);
  return {
    ...toBatch(batch, countImport(outcomes.rows)),
    headers: batch.headers,
    outcomes: outcomes.rows,
    kept: kept.rows,
    restored: batch.restored,
    undo_first: newest?.id === id ? null : newest,
  };
}

/** Names the batch and the person on every record this transaction writes (rule 17). */
const nameSource = (
  tx: ActorTx,
  role: { role: string; company: boolean },
  id: string,
  name: string,
) =>
  setAuditContext(tx, {
    role,
    source: { kind: "import", id, name, by: { personId: tx.actor, role } },
  });

/** Thrown to put everything back when the database refuses a planned record. */
class PlanRefused extends Error {}

async function writeRecord(
  tx: ActorTx,
  held: HeldRoles,
  site: { id: string; organisation_id: string },
  kind: ImportKind,
  record: PlannedRecord,
  parent_id: string | null,
): Promise<string> {
  const { name, location_id } = record;
  if (kind === "location")
    return (await writeNewLocation(tx, held, site.id, { name, parent_id })).id;
  if (location_id === null) throw new PlanRefused();
  const stored = assetCreateValues(site.id, {
    name,
    parent_id,
    location_id,
    asset_type_id: null,
    field_values: {},
    serial_number: record.serial_number,
    make: record.make,
    model: record.model,
    installed_on: record.installed_on,
  });
  if ("error" in stored) throw new PlanRefused();
  const made = await writeNewAsset(
    tx,
    tx.actor,
    held,
    site.organisation_id,
    stored,
    processNameplateProofs,
  );
  if ("error" in made) throw new PlanRefused();
  return String(made.id);
}

async function writeImport(
  tx: ActorTx,
  held: HeldRoles,
  site: { id: string; organisation_id: string },
  id: string,
  file: ReadFile,
  { plan, preview }: Planned,
): Promise<void> {
  const role = actingRole(held, "importRecords");
  if (!role) throw new PlanRefused();
  // The Admin role is what let them import, whatever else they hold.
  const acting: HeldRoles = role.company
    ? { company: role.role, site: [] }
    : { company: null, site: [role.role] };
  const { kind, columns, identify } = file.mapping;
  await nameSource(tx, role, id, file.file_name);
  const last = await tx.client.query<{ number: number }>(
    "SELECT coalesce(max(number), 0) AS number FROM import_batch WHERE site_id = $1",
    [site.id],
  );
  await createRecord(tx, "import_batch", {
    id,
    site_id: site.id,
    number: (last.rows[0]?.number ?? 0) + 1,
    kind,
    file_name: file.file_name,
    headers: JSON.stringify(file.table.headers),
    columns: JSON.stringify(columns),
    identify,
    digest: preview.digest,
  });
  const ids = [...plan.existing];
  for (const record of plan.records) {
    const { parent } = record;
    const parentId =
      parent && ("id" in parent ? parent.id : (ids[parent.outcome] ?? null));
    if (parent && parentId === null) throw new PlanRefused();
    ids[record.outcome] = await writeRecord(
      tx,
      acting,
      site,
      kind,
      record,
      parentId,
    );
  }
  const cellsOf = new Map(
    file.table.rows.map(({ row, cells }) => [row, cells]),
  );
  await tx.client.query(
    `INSERT INTO import_batch_row (site_id, batch_id, position, rows, source_id,
       name, result, reason, parent, location, record_id, cells)
     SELECT $1, $2, r.position, r.rows, r.source_id, r.name, r.result,
            nullif(r.reason, 'null'::jsonb), r.parent, r.location, r.record_id,
            nullif(r.cells, 'null'::jsonb)
     FROM jsonb_to_recordset($3::jsonb) AS r (position integer, rows jsonb,
       source_id text, name text, result text, reason jsonb, parent text,
       location text, record_id uuid, cells jsonb)
     ORDER BY r.position`,
    [
      site.id,
      id,
      JSON.stringify(
        plan.outcomes.map((outcome, position) => ({
          ...outcome,
          position,
          record_id: ids[position],
          cells:
            outcome.result === "error"
              ? outcome.rows.map((row) => cellsOf.get(row) ?? [])
              : null,
        })),
      ),
    ],
  );
}

/** One import or undo at a time at a site: a second sees all the first did. */
async function importingAt(
  tx: ActorTx,
  siteId: string,
): Promise<
  | { site: { id: string; organisation_id: string }; held: HeldRoles }
  | { error: "not_found" | "role_refused" }
> {
  await tx.client.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('import:' || $1::text, 0))",
    [siteId],
  );
  const found = await tx.client.query<{ id: string; organisation_id: string }>(
    `SELECT s.id, s.organisation_id FROM site s
     WHERE s.id = $2::uuid AND ${siteVisibleTo("$1")}`,
    [tx.actor, siteId],
  );
  const site = found.rows[0];
  if (!site) return { error: "not_found" };
  const held = await rolesAt(tx.client, tx.actor, siteId);
  return mayDo(held, "importRecords")
    ? { site, held }
    : { error: "role_refused" };
}

export function createImportsService({ pool }: { pool: Pool }): ImportsService {
  return {
    async preview(siteId, body) {
      const file = readRequest(body, ["file", "file_name", "mapping"]);
      if ("error" in file) return file;
      const planned = await planFor(pool, siteId, file);
      return "error" in planned ? planned : planned.preview;
    },

    async run(personId, siteId, body) {
      const file = readRequest(body, [
        "file",
        "file_name",
        "mapping",
        "id",
        "digest",
      ]);
      if ("error" in file) return file;
      const { id, digest } = body as Record<string, unknown>;
      if (
        typeof id !== "string" ||
        !UUID.test(id) ||
        typeof digest !== "string"
      )
        return { error: "bad_request" };
      const batchId = id.toLowerCase();
      try {
        return await withActor(pool, personId, async (tx) => {
          const at = await importingAt(tx, siteId);
          if ("error" in at) return at;
          const { site, held } = at;

          const sent = await tx.client.query<DbBatch & { site_id: string }>(
            "SELECT site_id, created_by AS person_id, digest FROM import_batch WHERE id = $1",
            [batchId],
          );
          const earlier = sent.rows[0];
          if (earlier) {
            const same =
              earlier.site_id === siteId &&
              earlier.person_id === personId &&
              earlier.digest === digest;
            const report = same
              ? await readReport(tx.client, siteId, batchId)
              : null;
            return report ?? { error: "id_taken" };
          }

          const planned = await planFor(tx.client, siteId, file);
          if ("error" in planned) return planned;
          if (planned.preview.digest !== digest)
            return { error: "preview_changed", preview: planned.preview };
          if (planned.plan.records.length === 0)
            return { error: "nothing_new" };
          await writeImport(tx, held, site, batchId, file, planned);
          const report = await readReport(tx.client, siteId, batchId);
          if (!report) throw new Error(`import ${batchId} is gone`);
          return report;
        });
      } catch (err) {
        if (
          !(err instanceof PlanRefused || assetRefusal(err) || treeRefusal(err))
        )
          throw err;
        const planned = await planFor(pool, siteId, file);
        if ("error" in planned) return planned;
        if (planned.preview.digest === digest) throw err;
        return { error: "preview_changed", preview: planned.preview };
      }
    },

    async list(siteId) {
      const res = await pool.query<DbBatch & ImportCounts>(
        `SELECT ${BATCH_COLUMNS}, n.* FROM ${BATCHES}
         CROSS JOIN LATERAL (
           SELECT count(*) FILTER (WHERE r.result = 'new')::int AS new,
                  count(*) FILTER (WHERE r.result = 'no_change')::int AS no_change,
                  count(*) FILTER (WHERE r.result = 'skipped')::int AS skipped,
                  count(*) FILTER (WHERE r.result = 'error')::int AS error
           FROM import_batch_row r WHERE r.batch_id = b.id
         ) n
         WHERE b.site_id = $1 ORDER BY b.number DESC`,
        [siteId],
      );
      return {
        imports: res.rows.map((row) =>
          toBatch(row, {
            new: row.new,
            no_change: row.no_change,
            skipped: row.skipped,
            error: row.error,
          }),
        ),
      };
    },

    report: (siteId, id) =>
      UUID.test(id)
        ? readReport(pool, siteId, id.toLowerCase())
        : Promise.resolve(null),

    async undoPlan(siteId, id) {
      const plan = UUID.test(id)
        ? await planUndo(pool, siteId, id.toLowerCase())
        : null;
      return plan && plan.undo;
    },

    async undo(personId, siteId, id, body) {
      if (!UUID.test(id)) return { error: "not_found" };
      const batchId = id.toLowerCase();
      if (
        !isObject(body) ||
        Object.keys(body).some((k) => k !== "digest") ||
        typeof body.digest !== "string"
      )
        return { error: "bad_request" };
      const { digest } = body;
      return withActor(pool, personId, async (tx) => {
        const at = await importingAt(tx, siteId);
        if ("error" in at) return at;
        await lockCreated(tx, siteId, batchId);
        const plan = await planUndo(tx.client, siteId, batchId);
        const before = await readReport(tx.client, siteId, batchId);
        if (!plan || !before) return { error: "not_found" };
        // Sent twice, or undone by someone else meanwhile: it is as asked.
        if (plan.undo.state === "undone") return before;
        if (plan.undo.state !== "ready" || plan.undo.digest !== digest)
          return { error: "undo_changed", undo: plan.undo };
        const role = actingRole(at.held, "importRecords");
        if (!role) return { error: "role_refused" };
        await nameSource(tx, role, batchId, before.file_name);
        await writeUndo(tx, siteId, batchId, plan);
        const report = await readReport(tx.client, siteId, batchId);
        if (!report) throw new Error(`import ${batchId} is gone`);
        return report;
      });
    },
  };
}
