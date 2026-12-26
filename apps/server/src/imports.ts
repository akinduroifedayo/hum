import { createHash } from "node:crypto";
import {
  type ActorTx,
  createRecord,
  setAuditContext,
  withActor,
} from "@hum/db";
import { recordText } from "@hum/i18n/session";
import {
  binKey,
  countImport,
  holdsEmail,
  type ImportBatch,
  type ImportBatchOutcome,
  type ImportBinChoice,
  type ImportCounts,
  type ImportError,
  type ImportKept,
  type ImportKind,
  type ImportPreview,
  type ImportRefusal,
  type ImportReport,
  type ImportUndo,
  importDependencies,
  importFileNames,
  siteToday,
} from "@hum/session";
import pg, { type Pool, type PoolClient } from "pg";
import {
  actingRole,
  type HeldRoles,
  mayDo,
  rolesAt,
  siteVisibleTo,
} from "./access.ts";
import { assetCreateValues, assetRefusal, writeNewAsset } from "./assets.ts";
import {
  editMatches,
  MatchesTaken,
  readSaves,
  savedMatches,
  saveMatches,
} from "./import-matches.ts";
import type { PartSite, PlannedPart, SitePart } from "./import-parts.ts";
import { BadMerge, readPeople, refOf } from "./import-people-plan.ts";
import {
  lockImportedPeople,
  lockPeople,
  PeopleRefusedError,
  peopleAt,
  personIds,
  storeReviewedPeople,
} from "./import-person-store.ts";
import {
  binWordsIn,
  type ImportPlan,
  type ManualLocation,
  originKey,
  type PlannedRecord,
  type PlanSource,
  planImportSet,
  rowsIn,
  type SiteAsset,
  type SiteRecord,
  type SiteRecords,
} from "./import-plan.ts";
import {
  type PmSite,
  plannedId,
  type SiteMeter,
  type SitePm,
} from "./import-pm-plan.ts";
import {
  wasReset,
  writeImportedMeter,
  writeImportedPm,
} from "./import-pm-writes.ts";
import { type ReadSet, readRequest, readSources } from "./import-sources.ts";
import {
  lockCreated,
  lockStock,
  needsAssets,
  newestBatch,
  planUndo,
  removeUpkeep,
  UndoRefused,
  upkeepOf,
  writeUndo,
} from "./import-undo.ts";
import { treeRefusal, writeNewLocation } from "./locations.ts";
import { type Meter, readMeterHistory } from "./meter-history.ts";
import { processNameplateProofs } from "./nameplate.ts";
import {
  bookOpeningRows,
  type OpeningBalanceRowInput,
} from "./opening-balances.ts";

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

const SOURCES = `ARRAY(SELECT r.source_id FROM import_batch_row r
    JOIN import_batch b ON b.id = r.batch_id
    WHERE r.record_id = t.id AND r.result = 'new' AND r.source_id IS NOT NULL
      AND coalesce(r.kind,b.kind) = $2) AS source_ids`;

/** The kinds the files hold, and every kind those can name. */
function kindsOf(files: readonly PlanSource[]): Set<ImportKind> {
  const kinds = new Set<ImportKind>();
  const add = (kind: ImportKind) => {
    kinds.add(kind);
    importDependencies[kind].forEach(add);
  };
  for (const { mapping } of files) add(mapping.kind);
  return kinds;
}

async function siteRecords(
  db: Db,
  siteId: string,
  files: readonly PlanSource[],
  now: Date,
): Promise<SiteRecords> {
  const kinds = kindsOf(files);
  const locations = await db.query<
    SiteRecord & { name_message_key: string | null }
  >(
    `SELECT t.id, t.code, t.name, t.name_message_key, t.parent_id, ${SOURCES}
     FROM location t WHERE t.site_id = $1 AND t.deleted_at IS NULL AND t.undone_at IS NULL
     ORDER BY t.code, t.id`,
    [siteId, "location" satisfies ImportKind],
  );
  const assets = kinds.has("asset")
    ? await db.query<SiteAsset>(
        `SELECT t.id, t.code, t.name, t.parent_id, t.location_id,
                  t.state = 'retired' AS retired, t.serial_number, t.make,
                  t.model, t.installed_on::text AS installed_on, ${SOURCES}
           FROM asset t WHERE t.site_id = $1 AND t.deleted_at IS NULL
             AND t.undone_at IS NULL
           ORDER BY t.code, t.id`,
        [siteId, "asset" satisfies ImportKind],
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
    ...(kinds.has("part") ? { stock: await partSite(db, siteId) } : {}),
    ...(kinds.has("meter")
      ? { upkeep: await pmSite(db, siteId, files, now) }
      : {}),
    undone: undone.rows,
  };
}

/**
 * The site's meters and PMs. A meter's readings are read only when the files
 * name it, by its name or its old number.
 */
async function pmSite(
  db: Db,
  siteId: string,
  files: readonly PlanSource[],
  now: Date,
): Promise<PmSite> {
  const { rows } = await db.query<{ time_zone: string; share: number }>(
    "SELECT time_zone, pm_tolerance_share::float8 AS share FROM site WHERE id = $1",
    [siteId],
  );
  const site = rows[0];
  if (!site) throw new Error(`site ${siteId} is gone`);
  const found = await db.query<Meter & { source_ids: string[] }>(
    `SELECT t.id, t.site_id, t.asset_id, t.name, t.unit, t.kind, t.flag_multiple,
            t.created_at, ${SOURCES}
     FROM meter t WHERE t.site_id = $1 AND t.deleted_at IS NULL
     ORDER BY t.name, t.id`,
    [siteId, "meter" satisfies ImportKind],
  );
  const named = new Set(
    files.flatMap((file) =>
      file.mapping.kind === "pm"
        ? rowsIn(file).map(({ values }) => values.meter)
        : file.mapping.kind === "meter"
          ? rowsIn(file).map(({ source_id }) => source_id)
          : [],
    ),
  );
  const meters: SiteMeter[] = [];
  for (const { source_ids, ...meter } of found.rows) {
    const { id, name, asset_id, kind, unit } = meter;
    const history = [name, ...source_ids].some((n) => named.has(n))
      ? await readMeterHistory(db, meter, now)
      : null;
    meters.push({
      id,
      name,
      asset_id,
      kind,
      unit,
      code: name,
      source_ids,
      history: history && {
        last: history.last_confirmed?.value ?? null,
        reset: wasReset(history),
        adjustment: history.rollover_adjustment,
      },
    });
  }
  const pms = await db.query<SitePm>(
    `SELECT t.id, t.code, t.title, t.asset_id, t.mode, t.interval_days,
            t.start_on::text AS start_on, t.meter_id, t.meter_interval::float8 AS meter_interval,
            t.start_reading::float8 AS start_reading, ${SOURCES},
            coalesce((
              SELECT jsonb_object_agg(regexp_replace(v.after_value ->> 'file_name', '\\.txt$', ''),
                                      v.after_value ->> 'digest')
              FROM audit_entry d JOIN audit_entry v
                ON v.table_name = 'document_version' AND v.action = 'create' AND v.source = 'import'
                AND v.after_value ->> 'document_id' = d.record_id::text
              WHERE d.table_name = 'document' AND d.action = 'create' AND d.source = 'import'
                AND d.after_value ->> 'pm_id' = t.id::text), '{}'::jsonb) AS safety
     FROM pm t WHERE t.site_id = $1 AND t.deleted_at IS NULL AND t.kind <> 'route'
       AND EXISTS (SELECT 1 FROM import_batch_row r WHERE r.record_id = t.id)
     ORDER BY t.code, t.id`,
    [siteId, "pm" satisfies ImportKind],
  );
  return {
    ...site,
    today: siteToday(now, site.time_zone),
    meters,
    pms: pms.rows,
  };
}

async function partSite(db: Db, siteId: string): Promise<PartSite> {
  const parts = await db.query<SitePart>(
    `SELECT t.id, t.code, t.name, t.description, t.manufacturer,
            t.manufacturer_part_number, t.stock_unit, ${SOURCES}
     FROM part t WHERE t.site_id = $1 AND t.deleted_at IS NULL
     ORDER BY t.code, t.id`,
    [siteId, "part" satisfies ImportKind],
  );
  const bins = await db.query<PartSite["bins"][number]>(
    `SELECT b.id, b.name, r.name AS storeroom FROM storeroom_bin b
     JOIN storeroom r ON r.id = b.storeroom_id AND r.deleted_at IS NULL
     WHERE b.site_id = $1 AND b.deleted_at IS NULL
     ORDER BY r.name, b.name, b.id`,
    [siteId],
  );
  const booked = await db.query<PartSite["booked"][number]>(
    `SELECT o.source_ref AS source_id, p.id, p.code FROM part_opening_balance o
     JOIN part p ON p.id = o.part_id
     WHERE o.site_id = $1 AND o.source_ref IS NOT NULL AND o.deleted_at IS NULL
     ORDER BY o.source_ref, p.code`,
    [siteId],
  );
  return { parts: parts.rows, bins: bins.rows, booked: booked.rows };
}

/**
 * The Admin's bin for each storeroom and bin a file names, or null when a
 * choice repeats, names no stock in the files or a bin this site never had.
 * One removed since is asked about again.
 */
async function binChoices(
  db: Db,
  siteId: string,
  file: ReadSet,
): Promise<Map<string, ImportBinChoice["target"]> | null> {
  const choices = new Map<string, ImportBinChoice["target"]>();
  for (const { bins = [] } of file.sources ?? [])
    for (const { target, ...words } of bins) {
      const key = binKey(words);
      if (choices.has(key)) return null;
      choices.set(key, target);
    }
  if (choices.size === 0) return choices;
  const named = new Set(
    file.files.flatMap((source) =>
      source.mapping.kind === "part" ? binWordsIn(source).map(binKey) : [],
    ),
  );
  if ([...choices.keys()].some((key) => !named.has(key))) return null;
  const ids = [...choices.values()].flatMap((t) =>
    t === "left_out" ? [] : [t.id.toLowerCase()],
  );
  const known = await db.query<{ id: string }>(
    "SELECT id FROM storeroom_bin WHERE site_id = $1 AND id = ANY ($2::uuid[])",
    [siteId, ids],
  );
  return known.rows.length === new Set(ids).size ? choices : null;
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

const peopleChoice = (file: ReadSet) =>
  file.sources?.find((s) => s.people)?.people;

async function planFor(
  db: Db,
  siteId: string,
  file: ReadSet,
  now: Date,
): Promise<Planned | ImportRefusal | { error: "bad_request" }> {
  for (const source of file.files) {
    const { kind, identify } = source.mapping;
    // People are matched by email or name, so they never need an old number.
    if (kind === "person") continue;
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
  const site = await siteRecords(db, siteId, file.files, now);
  const bins = await binChoices(db, siteId, file);
  if (!bins) return { error: "bad_request" };
  const read = readPeople(file.files);
  if (read.mentions.length > 0)
    site.people = await peopleAt(db, siteId, read.mentions);
  const people = { read, merges: peopleChoice(file)?.merges };
  let plan: ImportPlan;
  try {
    plan = planImportSet(file.files, site, undefined, bins, people, now);
  } catch (err) {
    if (err instanceof BadMerge) return { error: "bad_request" };
    throw err;
  }
  const placements = resolvePlacements(file, site, plan);
  if (!placements) return { error: "bad_request" };
  if (placements.size)
    plan = planImportSet(file.files, site, placements, bins, people, now);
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
        ...(site.upkeep ? [upkeepFacts(plan, site.upkeep)] : []),
      ]),
    )
    .digest("hex");
  return {
    plan,
    preview: {
      ...(plan.places.length > 0 || plan.no_unit > 0
        ? {
            parts: {
              places: plan.places,
              bins: [...(site.stock?.bins ?? [])],
              no_unit: plan.no_unit,
            },
          }
        : {}),
      ...(plan.outcomes.some((o) => o.reason?.code === "location_missing")
        ? {
            locations: site.locations.map(({ id, name, code }) => ({
              id,
              name,
              code,
            })),
          }
        : {}),
      ...(plan.upkeep?.no_kind
        ? { meters: { no_kind: plan.upkeep.no_kind } }
        : {}),
      outcomes: plan.outcomes,
      counts: countImport(plan.outcomes),
      digest,
    },
  };
}

/** What else decides how the planned meters and PMs are written, or read later. */
function upkeepFacts(
  { upkeep }: ImportPlan,
  { today, time_zone, share, meters }: PmSite,
) {
  const used = new Set(upkeep?.pms.map(({ draft }) => draft.meter_id));
  return {
    today,
    time_zone,
    share,
    meters: meters.filter((m) => used.has(m.id)),
  };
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
  const found = await db.query<DbBatch>(
    `SELECT ${BATCH_COLUMNS} FROM ${BATCHES} WHERE b.id = $1 AND b.site_id = $2`,
    [id, siteId],
  );
  const batch = found.rows[0];
  if (!batch) return null;
  const outcomes = await db.query<ImportBatchOutcome>(
    `SELECT r.rows,r.origins,r.kind, r.source_id, r.name, r.result, r.reason, r.parent,
            r.location, r.record_id, r.cells, coalesce(a.code, l.code, p.code, m.code) AS code
     FROM import_batch_row r
     LEFT JOIN asset a ON a.id = r.record_id
     LEFT JOIN location l ON l.id = r.record_id
     LEFT JOIN part p ON p.id = r.record_id
     LEFT JOIN pm m ON m.id = r.record_id
     WHERE r.batch_id = $1 ORDER BY r.position`,
    [id],
  );
  const kept = await db.query<ImportKept>(
    `SELECT k.record_id AS id, coalesce(a.code,l.code) AS code, coalesce(a.name,l.name,person.name) AS name,
            k.reason, place.name AS location FROM import_batch_kept k
     LEFT JOIN asset a ON a.id=k.record_id LEFT JOIN location l ON l.id=k.record_id
     LEFT JOIN person ON person.id=k.record_id AND k.reason='invited'
     LEFT JOIN location place ON place.id=a.location_id AND place.site_id=k.site_id
       AND EXISTS (SELECT 1 FROM import_batch_kept p WHERE p.batch_id=k.batch_id AND p.record_id=place.id)
     WHERE k.batch_id = $1
     ORDER BY k.reason DESC, length(coalesce(a.code,l.code)), code, name`,
    [id],
  );
  const newest = batch.undone_at ? null : await newestBatch(db, siteId);
  return {
    ...toBatch(batch, countImport(outcomes.rows)),
    headers: batch.headers,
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

/**
 * Thrown to put everything back when a planned record can't be written. The
 * server's log shows it, so it names the record by its place, never its values.
 */
class PlanRefusedError extends Error {
  constructor(why: string, outcome?: number) {
    super(
      outcome === undefined
        ? `import refused: ${why}`
        : `import refused at record ${outcome + 1}: ${why}`,
    );
  }
}

/**
 * What names the rule a database error broke. PostgreSQL quotes the row it
 * refused, which can hold an email, wages or safety text, so the rest is dropped.
 */
const ruleOf = ({ code, constraint, table, message }: pg.DatabaseError) => [
  code,
  constraint ?? /^[a-z0-9_]+$/.exec(message)?.[0],
  table,
];

/** An error for the server's log, without the values PostgreSQL quotes. */
const loggable = (err: unknown): unknown =>
  err instanceof pg.DatabaseError
    ? new PlanRefusedError(
        ["database", ...ruleOf(err)].filter(Boolean).join(", "),
      )
    : err;

/** Names the meter or PM whose write the database refused, by its place. */
async function refusing<T>(
  what: string,
  outcome: number,
  write: () => Promise<T>,
): Promise<T> {
  try {
    return await write();
  } catch (err) {
    if (!(err instanceof pg.DatabaseError)) throw err;
    const [code, rule] = ruleOf(err);
    throw new PlanRefusedError(
      // i18n-ignore: the server log
      [`${what} not added`, code, rule].filter(Boolean).join(", "),
      outcome,
    );
  }
}

async function writeRecord(
  tx: ActorTx,
  held: HeldRoles,
  site: { id: string; organisation_id: string },
  kind: "location" | "asset",
  record: PlannedRecord,
  parent_id: string | null,
): Promise<string> {
  const { name, location_id, outcome } = record;
  if (kind === "location")
    return (await writeNewLocation(tx, held, site.id, { name, parent_id })).id;
  if (location_id === null) throw new PlanRefusedError("no location", outcome);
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
  if ("error" in stored)
    throw new PlanRefusedError(`asset values, ${stored.error}`, outcome);
  const made = await writeNewAsset(
    tx,
    tx.actor,
    held,
    site.organisation_id,
    stored,
    processNameplateProofs,
  );
  if ("error" in made)
    throw new PlanRefusedError(`asset not added, ${made.error}`, outcome);
  return String(made.id);
}

/** Creates one file's parts and books their opening stock. Gives each part's id by its outcome. */
async function writeParts(
  tx: ActorTx,
  held: HeldRoles,
  site: { id: string; organisation_id: string },
  batchId: string,
  parts: readonly PlannedPart[],
): Promise<Map<number, string>> {
  const ids = new Map<number, string>();
  const stocked: (OpeningBalanceRowInput & { outcome: number })[] = [];
  for (const { outcome, source_id, stock, ...details } of parts) {
    const { id } = await createRecord(tx, "part", {
      organisation_id: site.organisation_id,
      site_id: site.id,
      ...details,
    });
    ids.set(outcome, id);
    if (stock)
      stocked.push({ outcome, source_ref: source_id, part_id: id, ...stock });
  }
  if (stocked.length === 0) return ids;
  const booked = await bookOpeningRows(tx, held, site.id, {
    batchId,
    source: "import",
    sourceRefOptional: true,
    rows: stocked,
  });
  if ("error" in booked)
    throw new PlanRefusedError(`opening stock not booked, ${booked.error}`);
  for (const [i, { outcome, part_id }] of stocked.entries()) {
    const row = booked.rows[i];
    if (row?.status !== "posted" || row.part_id !== part_id)
      throw new PlanRefusedError(
        `opening stock ${row?.status}, ${row?.reason}`,
        outcome,
      );
  }
  return ids;
}

async function writeImport(
  tx: ActorTx,
  held: HeldRoles,
  site: { id: string; organisation_id: string },
  id: string,
  file: ReadSet,
  { plan, preview }: Planned,
  now: Date,
): Promise<void> {
  const role = actingRole(held, "importRecords");
  if (!role) throw new PlanRefusedError("no role to import");
  // The Admin role is what let them import, whatever else they hold.
  const acting: HeldRoles = role.company
    ? { company: role.role, site: [] }
    : { company: null, site: [role.role] };
  const first = file.files[0];
  if (!first) throw new PlanRefusedError("no file");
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
  // First, so a record that names someone finds them.
  if (plan.people.people.length > 0) {
    const personId = personIds(
      await storeReviewedPeople(
        tx,
        site.id,
        id,
        plan.people.people.map(({ match, rate, importable, outcome }) => ({
          match,
          rate,
          error: !importable,
          outcome,
        })),
        plan.people.merges,
      ),
    );
    for (const { match, outcome, importable } of plan.people.people) {
      const [first] = match.mentions;
      if (importable && first) ids[outcome] = personId(refOf(first));
    }
    // Storing people names their own file as the source.
    sourceName = "";
  }
  const sourceOf = (outcome: number) =>
    plan.outcomes[outcome]?.origins?.[0]?.source ?? file.file_name;
  const writeAs = async (source: string) => {
    if (source === sourceName) return;
    await auditAs(source);
    sourceName = source;
  };
  for (const record of plan.records) {
    await writeAs(sourceOf(record.outcome));
    const { parent } = record;
    const parentId =
      parent && ("id" in parent ? parent.id : (ids[parent.outcome] ?? null));
    if (parent && parentId === null)
      throw new PlanRefusedError("parent not written", record.outcome);
    const recordKind = plan.outcomes[record.outcome]?.kind ?? kind;
    if (recordKind !== "location" && recordKind !== "asset")
      throw new PlanRefusedError(
        `a ${recordKind} among the assets`,
        record.outcome,
      );
    ids[record.outcome] = await writeRecord(
      tx,
      acting,
      site,
      recordKind,
      record.locationOutcome === undefined
        ? record
        : { ...record, location_id: ids[record.locationOutcome] ?? null },
      parentId,
    );
  }
  for (const source of new Set(plan.parts.map((p) => sourceOf(p.outcome)))) {
    await writeAs(source);
    const parts = plan.parts.filter((p) => sourceOf(p.outcome) === source);
    const written = await writeParts(tx, acting, site, id, parts);
    for (const [outcome, partId] of written) ids[outcome] = partId;
  }
  // A planned id stands for the record its outcome became, by now written.
  const written = new Map(ids.map((made, i) => [plannedId(i), made]));
  const real = (planned: string, outcome: number) => {
    const made = written.has(planned) ? written.get(planned) : planned;
    if (!made) throw new PlanRefusedError("link not written", outcome);
    return made;
  };
  const settle = async (
    outcome: number,
    what: "meter" | "PM",
    write: () => Promise<{ id: string } | { field: string; code: string }>,
  ) => {
    await writeAs(sourceOf(outcome));
    const made = await refusing(what, outcome, write);
    if (!("id" in made))
      throw new PlanRefusedError(
        `${what} not added, ${made.field} ${made.code}`,
        outcome,
      );
    ids[outcome] = made.id;
    written.set(plannedId(outcome), made.id);
  };
  for (const { outcome, fields, ...meter } of plan.upkeep?.meters ?? []) {
    const asset_id = real(fields.asset_id, outcome);
    const planned = { ...meter, fields: { ...fields, asset_id } };
    await settle(outcome, "meter", () =>
      writeImportedMeter(tx, site.id, planned, now),
    );
  }
  for (const { outcome, draft, safety } of plan.upkeep?.pms ?? []) {
    const planned = {
      safety,
      draft: {
        ...draft,
        asset_id: real(draft.asset_id, outcome),
        ...(draft.meter_id && { meter_id: real(draft.meter_id, outcome) }),
      },
    };
    await settle(outcome, "PM", () =>
      writeImportedPm(tx, site.id, planned, now),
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
          ...(outcome.kind === "person" && {
            source_id: null,
            name: holdsEmail(outcome.name) ? "" : outcome.name,
          }),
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

export function createImportsService({
  pool,
  now = Date.now,
}: {
  pool: Pool;
  now?: () => number;
}): ImportsService {
  return {
    read: readSources,
    matches: (site) => savedMatches(pool, site),
    editMatches: (actor, site, body) => editMatches(pool, actor, site, body),
    async preview(siteId, body) {
      const file = await readRequest(body);
      if ("error" in file) return file;
      const planned = await planFor(pool, siteId, file, new Date(now()));
      return "error" in planned ? planned : planned.preview;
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
      try {
        return await withActor(pool, personId, async (tx) => {
          const importing = await importingAt(tx, siteId);
          if ("error" in importing) return importing;
          const { site, held } = importing;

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

          const { mentions } = readPeople(file.files);
          if (mentions.length > 0)
            await lockPeople(tx, site.organisation_id, siteId, mentions);
          const kinds = [...kindsOf(file.files)];
          if (kinds.some((k) => k === "part" || k === "meter" || k === "pm"))
            await lockStock(tx, siteId, kinds.some(needsAssets));
          if (kinds.includes("pm"))
            await tx.client.query(
              "SELECT 1 FROM meter WHERE site_id = $1 AND deleted_at IS NULL ORDER BY id FOR SHARE",
              [siteId],
            );
          const at = new Date(now());
          const planned = await planFor(tx.client, siteId, file, at);
          if ("error" in planned) return planned;
          if (planned.preview.digest !== digest)
            return { error: "preview_changed", preview: planned.preview };
          if (planned.preview.counts.new === 0) return { error: "nothing_new" };
          const arriving = planned.plan.people.people.some(
            (p) => p.importable && p.match.action === "new",
          );
          if (arriving && !peopleChoice(file)?.confirmed)
            return { error: "bad_request" };
          if (saves.length > 0) {
            const role = actingRole(held, "importRecords");
            if (!role) return { error: "role_refused" };
            await setAuditContext(tx, { role });
            await saveMatches(tx, site.organisation_id, saves);
          }
          await writeImport(tx, held, site, batchId, file, planned, at);
          const report = await readReport(tx.client, siteId, batchId);
          if (!report) throw new Error(`import ${batchId} is gone`);
          return report;
        });
      } catch (err) {
        if (err instanceof MatchesTaken)
          return { error: "matches_taken", name: err.message };
        if (
          !(
            err instanceof PlanRefusedError ||
            err instanceof PeopleRefusedError ||
            assetRefusal(err) ||
            treeRefusal(err)
          )
        )
          throw loggable(err);
        const planned = await planFor(pool, siteId, file, new Date(now()));
        if ("error" in planned) return planned;
        if (planned.preview.digest === digest) throw loggable(err);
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
      if (!UUID.test(id)) return null;
      const batchId = id.toLowerCase();
      const removing = await upkeepOf(pool, batchId);
      return (await planUndo(pool, siteId, batchId, removing))?.undo ?? null;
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
      try {
        return await withActor(pool, personId, async (tx) => {
          const at = await importingAt(tx, siteId);
          if ("error" in at) return at;
          const removing = await upkeepOf(tx.client, batchId);
          await lockImportedPeople(tx, siteId, batchId);
          await lockCreated(tx, siteId, batchId, removing);
          const plan = await planUndo(tx.client, siteId, batchId, removing);
          const before = await readReport(tx.client, siteId, batchId);
          if (!plan || !before) return { error: "not_found" };
          // Sent twice, or undone by someone else meanwhile: it is as asked.
          if (plan.undo.state === "undone") return before;
          if (plan.undo.state !== "ready" || plan.undo.digest !== digest)
            return { error: "undo_changed", undo: plan.undo };
          const role = actingRole(at.held, "importRecords");
          if (!role) return { error: "role_refused" };
          await nameSource(
            tx,
            role,
            batchId,
            importFileNames(before).join(", "),
          );
          await writeUndo(
            tx,
            siteId,
            batchId,
            plan,
            removing.length > 0
              ? () => removeUpkeep(tx, siteId, batchId)
              : undefined,
          );
          const report = await readReport(tx.client, siteId, batchId);
          if (!report) throw new Error(`import ${batchId} is gone`);
          return report;
        });
      } catch (err) {
        if (!(err instanceof UndoRefused || err instanceof PeopleRefusedError))
          throw loggable(err);
        const undo = await this.undoPlan(siteId, id);
        // The same undo is still on offer, so it failed: nothing has changed.
        if (undo?.state === "ready" && undo.digest === digest) throw err;
        return undo ? { error: "undo_changed", undo } : { error: "not_found" };
      }
    },
  };
}
