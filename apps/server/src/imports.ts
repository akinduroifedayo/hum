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
  type ImportAttachments,
  type ImportBatch,
  type ImportBatchOutcome,
  type ImportCounts,
  type ImportError,
  type ImportKept,
  type ImportKind,
  type ImportPreview,
  type ImportRefusal,
  type ImportReport,
  type ImportUndo,
  importFileNames,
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
import { bindAttachments } from "./import-attachment-bind.ts";
import {
  AttachmentFailure,
  attachmentError,
  type MatchedFiles,
  releaseAttachments,
  withAttachments,
} from "./import-attachment-stage.ts";
import {
  editMatches,
  MatchesTaken,
  readSaves,
  savedMatches,
  saveMatches,
} from "./import-matches.ts";
import {
  type ImportPlan,
  type ManualLocation,
  originKey,
  type PlannedRecord,
  type PlanSource,
  planImportSet,
  type SiteAsset,
  type SiteRecord,
  type SiteRecords,
} from "./import-plan.ts";
import { type ReadSet, readRequest, readSources } from "./import-sources.ts";
import {
  lockCreated,
  newestBatch,
  planUndo,
  writeUndo,
} from "./import-undo.ts";
import { treeRefusal, writeNewLocation } from "./locations.ts";
import { processNameplateProofs } from "./nameplate.ts";

type Db = Pool | PoolClient;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export interface ImportsService {
  read: typeof readSources;
  matches(site: string): ReturnType<typeof savedMatches>;
  editMatches(
    actor: string,
    site: string,
    body: unknown,
  ): ReturnType<typeof editMatches>;
  /** What importing the file would do. Saves nothing. */
  preview(
    personId: string,
    siteId: string,
    body: unknown,
  ): Promise<ImportPreview | ImportError>;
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

const SOURCES = `ARRAY(SELECT r.source_id FROM import_batch_row r
    JOIN import_batch b ON b.id = r.batch_id
    WHERE r.record_id = t.id AND r.result = 'new' AND r.source_id IS NOT NULL
      AND coalesce(r.kind,b.kind) = $2) AS source_ids`;

async function siteRecords(
  db: Db,
  siteId: string,
  kind: ImportKind,
): Promise<SiteRecords> {
  const locations = await db.query<
    SiteRecord & { name_message_key: string | null }
  >(
    `SELECT t.id, t.code, t.name, t.name_message_key, t.parent_id, ${SOURCES}
     FROM location t WHERE t.site_id = $1 AND t.deleted_at IS NULL AND t.undone_at IS NULL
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
  const undone = await db.query<NonNullable<SiteRecords["undone"]>[number]>(
    `SELECT coalesce(r.kind,b.kind) AS kind,coalesce(a.code,l.code) AS code, array_agg(r.source_id) AS source_ids
     FROM import_batch b JOIN import_batch_row r ON b.id=r.batch_id
     LEFT JOIN asset a ON a.id=r.record_id AND a.undone_at IS NOT NULL AND a.deleted_at IS NULL
     LEFT JOIN location l ON l.id=r.record_id AND l.undone_at IS NOT NULL AND l.deleted_at IS NULL
     WHERE b.site_id=$1 AND r.result='new' AND r.source_id IS NOT NULL AND (a.id IS NOT NULL OR l.id IS NOT NULL)
     GROUP BY 1,2`,
    [siteId],
  );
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
  { table, mapping }: PlanSource,
): Promise<ImportRefusal | null> {
  const earlier = await db.query<{
    number: number;
    identify: number | null;
    same: boolean;
  }>(
    `SELECT b.number,
       CASE WHEN b.sources IS NULL THEN b.identify ELSE (s->'mapping'->>'identify')::int END AS identify,
       coalesce(s->'headers', b.headers) = $3::jsonb AS same
     FROM import_batch b
     LEFT JOIN LATERAL jsonb_array_elements(b.sources) s ON true
     WHERE b.site_id = $1 AND coalesce(s->'mapping'->>'kind',b.kind) = $2
       AND EXISTS (
         SELECT 1 FROM import_batch_row r
         WHERE r.batch_id=b.id AND r.result='new' AND coalesce(r.kind,b.kind)=$2
           AND (b.sources IS NULL OR r.origins @> jsonb_build_array(jsonb_build_object('source',s->>'name')))
           AND (b.undone_at IS NULL OR EXISTS (
             SELECT 1 FROM import_batch_kept k WHERE k.batch_id=b.id AND k.record_id=r.record_id)))
     ORDER BY b.number DESC`,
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

// Check eligibility before applying any placement so one answer cannot
// change which other answers are valid.
function resolvePlacements(file: ReadSet, site: SiteRecords, plan: ImportPlan) {
  const answers = new Map<string, ManualLocation>();
  const sources = file.sources?.filter((s) => s.placements?.length);
  if (!sources?.length) return answers;
  const assets = new Map<string, { key: string; missing: boolean }>();
  const locations = new Map<string, ManualLocation>();
  const ids = new Set(site.locations.map((l) => l.id));
  for (const [i, o] of plan.outcomes.entries()) {
    const first = o.origins?.[0];
    if (!first) continue;
    for (const origin of o.origins ?? []) {
      if (o.kind === "asset")
        assets.set(originKey(origin), {
          key: originKey(first),
          missing: o.reason?.code === "location_missing",
        });
      if (o.kind === "location")
        locations.set(originKey(origin), { id: plan.existing[i] ?? `@${i}` });
    }
  }
  const omitted = new Set(
    file.omitted.flatMap((o) => o.origins?.map(originKey) ?? []),
  );
  for (const source of sources)
    for (const { row, target } of source.placements ?? []) {
      const asset = assets.get(originKey({ source: source.name, row }));
      if (!asset || answers.has(asset.key)) return null;
      let placement: ManualLocation;
      if (target === "left_out") placement = target;
      else if ("id" in target) {
        if (!ids.has(target.id)) continue;
        placement = target;
      } else {
        const where = originKey(target);
        const location = locations.get(where);
        if (!location && !omitted.has(where)) return null;
        placement = location ?? {
          error: {
            code: "parent_error",
            value: "",
            parent: { by: "row", source: target.source, value: target.row },
          },
        };
      }
      if (asset.missing) answers.set(asset.key, placement);
    }
  return answers;
}

async function planFor(
  db: Db,
  siteId: string,
  file: ReadSet,
): Promise<Planned | ImportRefusal | { error: "bad_request" }> {
  for (const source of file.files) {
    const { kind, identify } = source.mapping;
    if (
      identify === null &&
      file.files.some(
        (other) => other !== source && other.mapping.kind === kind,
      )
    )
      return { error: "needs_identifying_column", source: source.name, kind };
    const refusal = await refusalOf(db, siteId, source);
    if (refusal)
      return source.name
        ? { ...refusal, source: source.name, kind: source.mapping.kind }
        : refusal;
  }
  const site = await siteRecords(
    db,
    siteId,
    file.files.some((f) => f.mapping.kind === "asset") ? "asset" : "location",
  );
  const initial = planImportSet(file.files, site);
  const placements = resolvePlacements(file, site, initial);
  if (!placements) return { error: "bad_request" };
  const plan = placements.size
    ? planImportSet(file.files, site, placements)
    : initial;
  for (const o of file.omitted.sort((a, b) =>
    (a.origins?.[0]?.source ?? "").localeCompare(b.origins?.[0]?.source ?? ""),
  )) {
    plan.outcomes.push(o);
    plan.existing.push(null);
  }
  const digest = createHash("sha256")
    .update(
      JSON.stringify([
        siteId,
        file.file_name,
        file.hashes,
        file.sources ?? file.files[0]?.mapping,
        plan,
      ]),
    )
    .digest("hex");
  return {
    plan,
    preview: {
      ...(plan.outcomes.some((o) => o.reason?.code === "location_missing")
        ? {
            locations: site.locations.map(({ id, name, code }) => ({
              id,
              name,
              code,
            })),
          }
        : {}),
      outcomes: plan.outcomes,
      counts: countImport(plan.outcomes),
      digest,
    },
  };
}

/** The plan with what came of its files, or as it is when it has none. */
async function withFiles<T>(
  pool: Pool,
  on: { db: Db; lock: boolean },
  at: { actor: string; site: string },
  file: ReadSet,
  planned: Planned,
  work: (planned: Planned, files: MatchedFiles | null) => Promise<T>,
): Promise<T> {
  const { supply, files } = file;
  if (!supply && !files.some((f) => f.mapping.columns.includes("attachments")))
    return work(planned, null);
  const { plan, preview } = planned;
  return withAttachments(pool, on, at, plan.files, supply, (matched) =>
    work(
      {
        plan,
        preview: {
          ...preview,
          attachments: matched.report,
          digest: createHash("sha256")
            .update(preview.digest + matched.digest)
            .digest("hex"),
        },
      },
      matched,
    ),
  );
}

/** A supply Hum can't use is an answer, not a fault. */
async function answering<T>(work: () => Promise<T>): Promise<T | ImportError> {
  try {
    return await work();
  } catch (err) {
    if (err instanceof AttachmentFailure) return attachmentError(err);
    throw err;
  }
}

const BATCH_COLUMNS = `b.id, b.number, b.kind, b.sources, b.file_name, b.created_at,
  p.name AS created_by, b.headers, b.digest, b.created_by AS person_id,
  b.undone_at, u.name AS undone_by`;
// i18n-ignore: SQL syntax
const BATCHES = `import_batch b JOIN person p ON p.id::text = b.created_by
  LEFT JOIN person u ON u.id::text = b.undone_by`;

interface DbBatch {
  sources: ReadSet["sources"];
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
  ...(row.sources ? { sources: row.sources } : {}),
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
  const found = await db.query<
    DbBatch & { attachments: ImportAttachments | null }
  >(
    `SELECT ${BATCH_COLUMNS}, b.attachments->'report' AS attachments FROM ${BATCHES} WHERE b.id = $1 AND b.site_id = $2`,
    [id, siteId],
  );
  const batch = found.rows[0];
  if (!batch) return null;
  const outcomes = await db.query<ImportBatchOutcome>(
    `SELECT r.rows,r.origins,r.kind, r.source_id, r.name, r.result, r.reason, r.parent,
            r.location, r.record_id, r.cells, coalesce(a.code, l.code) AS code
     FROM import_batch_row r
     LEFT JOIN asset a ON a.id = r.record_id
     LEFT JOIN location l ON l.id = r.record_id
     WHERE r.batch_id = $1 ORDER BY r.position`,
    [id],
  );
  const kept = await db.query<ImportKept>(
    `SELECT k.record_id AS id, coalesce(a.code,l.code) AS code, coalesce(a.name,l.name) AS name,
            k.reason, place.name AS location FROM import_batch_kept k
     LEFT JOIN asset a ON a.id=k.record_id LEFT JOIN location l ON l.id=k.record_id
     LEFT JOIN location place ON place.id=a.location_id AND place.site_id=k.site_id
       AND EXISTS (SELECT 1 FROM import_batch_kept p WHERE p.batch_id=k.batch_id AND p.record_id=place.id)
     WHERE k.batch_id = $1
     ORDER BY k.reason DESC, length(coalesce(a.code,l.code)), code`,
    [id],
  );
  const newest = batch.undone_at ? null : await newestBatch(db, siteId);
  return {
    ...toBatch(batch, countImport(outcomes.rows)),
    headers: batch.headers,
    ...(batch.attachments && { attachments: batch.attachments }),
    outcomes: outcomes.rows,
    kept: kept.rows.map(({ location, ...row }) =>
      location ? { ...row, location } : row,
    ),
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
  file: ReadSet,
  { plan, preview }: Planned,
): Promise<void> {
  const role = actingRole(held, "importRecords");
  if (!role) throw new PlanRefused();
  // The Admin role is what let them import, whatever else they hold.
  const acting: HeldRoles = role.company
    ? { company: role.role, site: [] }
    : { company: null, site: [role.role] };
  const first = file.files[0];
  if (!first) throw new PlanRefused();
  const { kind, columns, identify } = first.mapping;
  const auditAs = (name: string) => nameSource(tx, role, id, name);
  let sourceName = importFileNames(file).join(", ");
  await auditAs(sourceName);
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
    headers: JSON.stringify(first.table.headers),
    sources: file.sources ? JSON.stringify(file.sources) : null,
    columns: JSON.stringify(columns),
    identify,
    digest: preview.digest,
  });
  const ids = [...plan.existing];
  for (const record of plan.records) {
    const outcome = plan.outcomes[record.outcome];
    const source = outcome?.origins?.[0]?.source ?? file.file_name;
    if (source !== sourceName) {
      await auditAs(source);
      sourceName = source;
    }
    const { parent } = record;
    const parentId =
      parent && ("id" in parent ? parent.id : (ids[parent.outcome] ?? null));
    if (parent && parentId === null) throw new PlanRefused();
    ids[record.outcome] = await writeRecord(
      tx,
      acting,
      site,
      outcome?.kind ?? kind,
      record.locationOutcome === undefined
        ? record
        : { ...record, location_id: ids[record.locationOutcome] ?? null },
      parentId,
    );
  }
  const cellsOf = new Map(
    file.files.map((f) => [
      JSON.stringify([f.name, f.mapping.kind]),
      new Map(f.table.rows.map((r) => [r.row, r.cells])),
    ]),
  );
  await tx.client.query(
    `INSERT INTO import_batch_row (site_id, batch_id, position, rows,kind,origins, source_id,
       name, result, reason, parent, location, record_id, cells)
     SELECT $1, $2, r.position, r.rows,r.kind,r.origins, r.source_id, r.name, r.result,
            nullif(r.reason, 'null'::jsonb), r.parent, r.location, r.record_id,
            nullif(r.cells, 'null'::jsonb)
     FROM jsonb_to_recordset($3::jsonb) AS r (position integer, rows jsonb,kind text,origins jsonb,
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
          record_id:
            outcome.result === "error" || outcome.result === "left_out"
              ? null
              : ids[position],
          cells:
            outcome.result === "error"
              ? outcome.rows.map(
                  (row, i) =>
                    cellsOf
                      .get(
                        JSON.stringify([
                          outcome.origins?.[i]?.source ?? "",
                          outcome.kind ?? kind,
                        ]),
                      )
                      ?.get(row) ?? [],
                )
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
    read: readSources,
    matches: (site) => savedMatches(pool, site),
    editMatches: (actor, site, body) => editMatches(pool, actor, site, body),
    async preview(personId, siteId, body) {
      const file = await readRequest(body);
      if ("error" in file) return file;
      const planned = await planFor(pool, siteId, file);
      if ("error" in planned) return planned;
      return answering(() =>
        withFiles(
          pool,
          { db: pool, lock: false },
          { actor: personId, site: siteId },
          file,
          planned,
          async ({ preview }) => preview,
        ),
      );
    },

    async run(personId, siteId, body) {
      const file = await readRequest(body, true);
      if ("error" in file) return file;
      const { id, digest, save } = body as Record<string, unknown>;
      if (
        typeof id !== "string" ||
        !UUID.test(id) ||
        typeof digest !== "string"
      )
        return { error: "bad_request" };
      const saves = readSaves(save, file.sources ?? []);
      if (!saves) return { error: "bad_request" };
      const batchId = id.toLowerCase();
      const who = { actor: personId, site: siteId };
      const write = () =>
        withActor(
          pool,
          personId,
          async (tx): Promise<ImportReport | ImportError> => {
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

            const plan = await planFor(tx.client, siteId, file);
            if ("error" in plan) return plan;
            return withFiles(
              pool,
              { db: tx.client, lock: true },
              who,
              file,
              plan,
              async (planned, files) => {
                if (planned.preview.digest !== digest)
                  return { error: "preview_changed", preview: planned.preview };
                if (planned.plan.records.length === 0)
                  return { error: "nothing_new" };
                const role = actingRole(held, "importRecords");
                if (!role) return { error: "role_refused" };
                if (saves.length > 0) {
                  await setAuditContext(tx, { role });
                  await saveMatches(tx, site.organisation_id, saves);
                }
                await writeImport(tx, held, site, batchId, file, planned);
                if (files) {
                  const names = importFileNames(file).join(", ");
                  await nameSource(tx, role, batchId, names);
                  await bindAttachments(
                    tx,
                    { site_id: siteId, organisation_id: site.organisation_id },
                    batchId,
                    files,
                  );
                }
                const report = await readReport(tx.client, siteId, batchId);
                if (!report) throw new Error(`import ${batchId} is gone`);
                return report;
              },
            );
          },
        );
      const replan = async () => {
        const planned = await planFor(pool, siteId, file);
        if ("error" in planned) return planned;
        return withFiles(
          pool,
          { db: pool, lock: false },
          who,
          file,
          planned,
          async ({ preview }) => preview,
        );
      };
      return answering(async (): Promise<ImportReport | ImportError> => {
        try {
          const result = await write();
          // Only after the commit: a rollback leaves them for another try.
          if (file.supply && !("error" in result))
            releaseAttachments(pool, personId, file.supply.id);
          return result;
        } catch (err) {
          if (err instanceof MatchesTaken)
            return { error: "matches_taken", name: err.message };
          if (
            !(
              err instanceof PlanRefused ||
              assetRefusal(err) ||
              treeRefusal(err)
            )
          )
            throw err;
          const preview = await replan();
          if ("error" in preview) return preview;
          if (preview.digest === digest) throw err;
          return { error: "preview_changed", preview };
        }
      });
    },

    async list(siteId) {
      const res = await pool.query<DbBatch & ImportCounts>(
        `SELECT ${BATCH_COLUMNS}, n.* FROM ${BATCHES}
         CROSS JOIN LATERAL (
           SELECT count(*) FILTER (WHERE r.result = 'new')::int AS new,
                  count(*) FILTER (WHERE r.result = 'no_change')::int AS no_change,
                  count(*) FILTER (WHERE r.result = 'skipped')::int AS skipped,
                  count(*) FILTER (WHERE r.result = 'left_out')::int AS left_out,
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
            left_out: row.left_out,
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
      return plan?.undo ?? null;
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
        await nameSource(tx, role, batchId, importFileNames(before).join(", "));
        await writeUndo(tx, siteId, batchId, plan);
        const report = await readReport(tx.client, siteId, batchId);
        if (!report) throw new Error(`import ${batchId} is gone`);
        return report;
      });
    },
  };
}
