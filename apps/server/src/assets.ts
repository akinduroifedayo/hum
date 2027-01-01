import { isDeepStrictEqual } from "node:util";
import {
  type ActorTx,
  createRecord,
  type RecordFields,
  updateRecord,
  withActor,
} from "@hum/db";
import { recordText, t as sessionText } from "@hum/i18n/session";
import {
  type ActivityName,
  ASSET_REFUSALS,
  type AssetActivity,
  type AssetChanges,
  type AssetCommand,
  type AssetDetail,
  type AssetError,
  type AssetEvent,
  type AssetEventKind,
  type AssetFieldValue,
  type AssetPhotos,
  type AssetRefusal,
  type AssetRow,
  type AssetState,
  type AssetsView,
  type AssetTypeField,
  type AssetValueProblem,
  type AssetValues,
  assetCommandAction,
  assetDowntimeOf,
  assetNameProblem,
  assetPlaceFields,
  assetReasonProblem,
  assetReasonValue,
  assetValueProblem,
  type CriticalityBy,
  type CriticalitySource,
  codeProblem,
  commandReason,
  creatableAssetStates,
  isAssetState,
  isMainPhoto,
  linkedDowntimeOf,
  type MainPhotoKind,
  MOVED_OUT_MS,
  mainPhotoOf,
  type NameplateField,
  type NameplateFinal,
  type NameplateInput,
  type NameplateLedger,
  type NewAsset,
  type NewAssetRequest,
  nameplateFields,
  nameplateLedger,
  nameplateProblem,
  nameplateValue,
  normaliseCode,
  type PlaceRef,
  parseNameplateInput,
  sameAnswers,
  scoredBy,
} from "@hum/session";
import pg, { type Pool, type PoolClient } from "pg";
import {
  actAs,
  actingRole,
  type HeldRoles,
  mayDo,
  mayEditAssets,
  openStopOrder,
  rolesAt,
  siteVisibleTo,
} from "./access.ts";
import {
  agentFieldsOf,
  agentGrantFieldsOf,
  withTitleBy,
} from "./agent-fields.ts";
import { copyDefaultPms } from "./default-pm-copies.ts";
import {
  type MainPhotoFile,
  mainPhotoFile,
  readMainPhoto,
  workPhotoNumber,
} from "./main-photo.ts";
import {
  type createNameplateProofs,
  processNameplateProofs,
} from "./nameplate.ts";
import { applyAssetStateToPms, lockPmsBeforeAssets } from "./pms.ts";

/**
 * Assets in the trees (#70): every live asset of a site, one asset's page,
 * and creating and editing an asset's own fields. Location, parent and state
 * change only through an `AssetCommand` (#71), which `applyAssetCommand`
 * judges whole for the API and for sync alike.
 * The database assigns the code and checks where an asset sits; this service
 * checks names, nameplate and extra-field values first so it can answer with
 * the field and problem.
 */
export interface AssetsService {
  list(personId: string, siteId: string): Promise<AssetsView | AssetError>;
  detail(
    personId: string,
    id: string,
  ): Promise<{ asset: AssetDetail } | AssetError>;
  /**
   * `created` is false when a retried request found its own asset. With a
   * `nameplate`, Hum works out each field's decision from its own reading.
   */
  create(
    personId: string,
    siteId: string,
    input: NewAssetRequest,
  ): Promise<{ asset: AssetDetail; created: boolean } | AssetError>;
  update(
    personId: string,
    id: string,
    changes: AssetChanges,
  ): Promise<{ asset: AssetDetail } | AssetError>;
  command(
    personId: string,
    id: string,
    command: AssetCommand,
  ): Promise<{ asset: AssetDetail } | AssetError>;
  /** State and place events on an asset, or moves in and out of a place. */
  activity(
    personId: string,
    place: PlaceRef,
  ): Promise<AssetActivity | AssetError>;
  /** The photos its editors may pick as the main photo (#298). */
  photos(personId: string, id: string): Promise<AssetPhotos | AssetError>;
  /** The asset's main photo, for its readers, while `photoId` is still it. */
  mainPhoto(
    personId: string,
    id: string,
    photoId: string,
  ): Promise<MainPhotoFile | null>;
  /** The bytes of a file `mainPhoto` answered, or null when they are gone. */
  readPhoto(file: MainPhotoFile): Promise<Uint8Array | null>;
}

type Db = Pool | PoolClient;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** SQL: the running stop of asset `a`, or its latest, among those `which` keeps. */
const latestStop = (which: string) =>
  // i18n-ignore: SQL syntax
  `(SELECT jsonb_build_object('id', d.id, 'site_id', d.site_id,
      'asset_id', d.asset_id, 'work_order_id', ${openStopOrder("d")},
      'stopped_at', d.stopped_at, 'restarted_at', d.restarted_at,
      'planned', d.planned, 'start_uncertain', d.start_uncertain,
      'stop_reason', d.stop_reason, 'failed', d.failed, 'component', d.component,
      'version', d.version)
    FROM asset_downtime d WHERE d.asset_id = a.id AND d.site_id = a.site_id AND ${which}
    ORDER BY (d.restarted_at IS NULL) DESC, d.stopped_at DESC, d.id LIMIT 1)`;

const ROW_COLUMNS = `a.id, a.site_id, a.location_id, a.parent_id, a.name, a.code,
  a.state, a.asset_type_id, a.version, a.criticality, a.main_photo,
${latestStop("true")} AS latest_stop,
  ${latestStop(`${openStopOrder("d")} IS NOT NULL`)} AS downtime`;

const DETAIL_COLUMNS = `${ROW_COLUMNS}, a.make, a.model, a.serial_number,
  a.installed_on::text AS installed_on, a.field_values, a.field_versions,
  a.criticality_source, a.criticality_by, a.nameplate_ai, a.created_at, a.updated_at, coalesce(p.name, a.created_by) AS created_by`;

type DbDetail = Omit<
  AssetDetail,
  | "created_at"
  | "updated_at"
  | "may_edit"
  | "may_move"
  | "may_retire"
  | "may_score"
  | "field_values"
  | "criticality_source"
  | "criticality_by"
> & {
  created_at: Date;
  updated_at: Date;
  field_values: AssetValues;
  field_versions: Record<string, number>;
  criticality_source: CriticalitySource;
  criticality_by: CriticalityBy;
};

interface StoredField {
  id: string;
  name: string;
  kind: AssetTypeField["kind"];
  required: boolean;
  options: Array<{ id: string; label: string; removedAt: string | null }>;
  removedAt: string | null;
}

type LiveField = Pick<AssetTypeField, "id" | "kind" | "required" | "options">;

function toRow(row: AssetRow): AssetRow {
  return {
    id: row.id,
    site_id: row.site_id,
    location_id: row.location_id,
    parent_id: row.parent_id,
    name: row.name,
    code: row.code,
    state: row.state,
    asset_type_id: row.asset_type_id,
    version: row.version,
    criticality: row.criticality,
    downtime: linkedDowntimeOf(row.downtime),
    latest_stop: assetDowntimeOf(row.latest_stop),
    main_photo: mainPhotoOf(row.main_photo),
  };
}

function toDetail(row: DbDetail, held: HeldRoles): AssetDetail {
  const live = row.state !== "retired";
  return {
    ...toRow(row),
    make: row.make,
    model: row.model,
    serial_number: row.serial_number,
    installed_on: row.installed_on,
    field_values: row.field_values,
    criticality_source: row.criticality_source,
    criticality_by: row.criticality_by,
    nameplate_ai: row.nameplate_ai ?? null,
    created_at: row.created_at.toISOString(),
    created_by: row.created_by,
    updated_at: row.updated_at.toISOString(),
    may_edit: live && mayEditAssets(held),
    may_move: live && mayDo(held, "moveAsset"),
    may_retire: mayDo(held, "retireAsset"),
    may_score: live && mayDo(held, "scoreCriticality"),
  };
}

async function readDetail(db: Db, id: string): Promise<DbDetail> {
  const res = await db.query<DbDetail>(
    `SELECT ${DETAIL_COLUMNS} FROM asset a
     LEFT JOIN person p ON p.id::text = a.created_by
     WHERE a.id = $1`,
    [id],
  );
  const row = res.rows[0];
  if (!row) throw new Error(`asset ${id} is gone`);
  return row;
}

async function visibleSiteOrganisation(
  db: Db,
  personId: string,
  siteId: string,
): Promise<string | null> {
  const res = await db.query<{ organisation_id: string }>(
    `SELECT s.organisation_id FROM site s WHERE s.id = $2::uuid AND ${siteVisibleTo("$1")}`,
    [personId, siteId],
  );
  return res.rows[0]?.organisation_id ?? null;
}

/** The place rule the database trigger refused, when that is what `err` is. */
export function assetRefusal(err: unknown): AssetRefusal | null {
  if (!(err instanceof pg.DatabaseError) || err.code !== "P0001") return null;
  return ASSET_REFUSALS.find((refusal) => refusal === err.message) ?? null;
}

function isIdTaken(err: unknown): boolean {
  return err instanceof pg.DatabaseError && err.constraint === "asset_pkey";
}

async function readType(
  db: Db,
  organisationId: string,
  typeId: string,
): Promise<
  | { live: LiveField[]; removed: Set<string> }
  | { error: "asset_type_other_organisation" | "asset_type_archived" }
> {
  const res = await db.query<{ fields: StoredField[]; archived: boolean }>(
    `SELECT fields, deleted_at IS NOT NULL AS archived FROM asset_type
     WHERE id = $1 AND organisation_id = $2`,
    [typeId, organisationId],
  );
  const type = res.rows[0];
  if (!type) return { error: "asset_type_other_organisation" };
  if (type.archived) return { error: "asset_type_archived" };
  return {
    live: type.fields
      .filter((f) => f.removedAt === null)
      .map((f) => ({
        id: f.id,
        kind: f.kind,
        required: f.required,
        options: f.options.map((o) => ({
          id: o.id,
          label: o.label,
          removed: o.removedAt !== null,
        })),
      })),
    removed: new Set(
      type.fields.filter((f) => f.removedAt !== null).map((f) => f.id),
    ),
  };
}

/**
 * Each live field the values don't fit. A value equal to the saved one
 * stands as it is, even when its option has since been removed (#69).
 */
function valueProblems(
  fields: readonly LiveField[],
  values: AssetValues,
  saved: AssetValues = {},
): Record<string, AssetValueProblem> | null {
  const problems: Record<string, AssetValueProblem> = {};
  for (const field of fields) {
    const value: AssetFieldValue | undefined = values[field.id];
    if (value !== undefined && saved[field.id] === value) continue;
    const problem = assetValueProblem(field, value);
    if (problem) problems[field.id] = problem;
  }
  return Object.keys(problems).length > 0 ? problems : null;
}

function readOwnFields(
  input: Partial<NewAsset>,
):
  | { name?: string; nameplate: Partial<Record<NameplateField, string | null>> }
  | AssetError {
  const out: {
    name?: string;
    nameplate: Partial<Record<NameplateField, string | null>>;
  } = { nameplate: {} };
  if (input.name !== undefined) {
    const problem = assetNameProblem(input.name);
    if (problem) return { error: "invalid", field: "name", problem };
    out.name = input.name.trim();
  }
  for (const field of nameplateFields) {
    const value = input[field];
    if (value === undefined) continue;
    const text = value ?? "";
    const problem = nameplateProblem(field, text);
    if (problem) return { error: "invalid", field, problem };
    out.nameplate[field] = nameplateValue(text);
  }
  return out;
}

const CREATE_KEYS = [
  "site_id",
  "location_id",
  "parent_id",
  "asset_type_id",
  "name",
  "state",
  "make",
  "model",
  "serial_number",
  "installed_on",
  "field_values",
] as const;

/**
 * The ledger an add from a nameplate photo keeps (#178): the decision for
 * each field, worked out from Hum's signed draft and the values saved.
 */
function readLedger(
  proofs: ReturnType<typeof createNameplateProofs>,
  personId: string,
  nameplate: NameplateInput,
  stored: NameplateFinal & { site_id: string },
): NameplateLedger | { error: "nameplate_read_not_found" } {
  const reading = proofs.open(nameplate.reading_id, personId, stored.site_id);
  if (!reading) return { error: "nameplate_read_not_found" };
  return {
    reading_id: reading.id,
    fields: nameplateLedger(reading.result, stored, nameplate.cleared),
  };
}

type AssetCreateValues = Omit<NewAsset, "id" | "state"> & {
  site_id: string;
  state: AssetState;
};

export function assetCreateValues(
  siteId: string,
  input: NewAsset,
): AssetCreateValues | AssetError {
  const own = readOwnFields(input);
  if ("error" in own) return own;
  const state: AssetState = input.state ?? "in_service";
  if (!creatableAssetStates.includes(state))
    return {
      error: "invalid",
      field: "state",
      problem: "not_allowed",
    } as const;
  return {
    site_id: siteId,
    location_id: input.location_id,
    parent_id: input.parent_id,
    asset_type_id: input.asset_type_id,
    name: own.name ?? "",
    state,
    make: own.nameplate.make ?? null,
    model: own.nameplate.model ?? null,
    serial_number: own.nameplate.serial_number ?? null,
    installed_on: own.nameplate.installed_on ?? null,
    field_values: input.field_values,
  };
}

/** Both API and sync creates attach the server-derived ledger in the insert. */
export async function insertAsset(
  tx: ActorTx,
  personId: string,
  id: string | undefined,
  stored: AssetCreateValues,
  proofs: ReturnType<typeof createNameplateProofs>,
  nameplate?: NameplateInput,
) {
  const ledger = nameplate
    ? readLedger(proofs, personId, nameplate, stored)
    : null;
  if (ledger && "error" in ledger) return ledger;
  const made = await createRecord<RecordFields>(tx, "asset", {
    ...(id ? { id } : {}),
    ...stored,
    field_values: JSON.stringify(stored.field_values),
    ...(ledger ? { nameplate_ai: JSON.stringify(ledger) } : {}),
  });
  await copyDefaultPms(tx, made.id);
  return made;
}

/**
 * Writes a new asset as `personId` in the caller's transaction, after its
 * extra fields are checked against its type: a person's create, and an
 * agent's dry run, granted write and confirmed create (#575). Copies the
 * type's default PMs.
 */
export async function writeNewAsset(
  tx: ActorTx,
  personId: string,
  held: HeldRoles,
  organisationId: string,
  stored: AssetCreateValues,
  proofs: ReturnType<typeof createNameplateProofs>,
  id?: string,
  nameplate?: NameplateInput,
): Promise<RecordFields | AssetError> {
  if (stored.asset_type_id) {
    const type = await readType(
      tx.client,
      organisationId,
      stored.asset_type_id,
    );
    if ("error" in type) return type;
    const problems = valueProblems(type.live, stored.field_values);
    if (problems) return { error: "invalid", field: "field_values", problems };
  }
  await actAs(tx, held, "editAssetsAndLocations");
  return insertAsset(tx, personId, id, stored, proofs, nameplate);
}

/**
 * Edits an asset's own fields as `personId` in the caller's transaction:
 * a person's edit, and an agent's dry run, granted write and confirmed
 * change (#575). The asset as saved, and the columns written.
 */
export async function applyAssetUpdate(
  tx: ActorTx,
  personId: string,
  id: string,
  changes: AssetChanges,
): Promise<{ row: DbDetail; held: HeldRoles; changed: string[] } | AssetError> {
  // NO KEY UPDATE, the lock the UPDATE itself takes: a child asset's
  // create holds a share lock on its parent until it commits.
  const found = await tx.client.query<DbDetail & { organisation_id: string }>(
    `SELECT ${DETAIL_COLUMNS}, s.organisation_id FROM asset a
     JOIN site s ON s.id = a.site_id
     LEFT JOIN person p ON p.id::text = a.created_by
     WHERE a.id = $2::uuid AND a.deleted_at IS NULL AND a.undone_at IS NULL
       AND ${siteVisibleTo("$1")}
     FOR NO KEY UPDATE OF a`,
    [personId, id],
  );
  const current = found.rows[0];
  if (!current) return { error: "not_found" };
  const held = await rolesAt(tx.client, personId, current.site_id);
  if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };
  if (!mayEditAssets(held)) return { error: "role_refused" };
  if (current.state === "retired") return { error: "asset_retired" };
  await actAs(tx, held, "editAssetsAndLocations");

  const own = readOwnFields(changes);
  if ("error" in own) return own;
  const next: Record<string, unknown> = {};
  if (own.name !== undefined && own.name !== current.name) next.name = own.name;
  if (changes.code !== undefined) {
    const code = normaliseCode(changes.code);
    const problem = codeProblem("asset", code);
    if (problem) return { error: "invalid", field: "code", problem };
    if (code !== current.code) next.code = code;
  }
  for (const [field, value] of Object.entries(own.nameplate))
    if (value !== current[field as NameplateField]) next[field] = value;

  const typeId =
    changes.asset_type_id === undefined
      ? current.asset_type_id
      : changes.asset_type_id;
  if (typeId !== current.asset_type_id) {
    const values = changes.field_values ?? {};
    if (typeId) {
      const type = await readType(tx.client, current.organisation_id, typeId);
      if ("error" in type) return type;
      const problems = valueProblems(type.live, values);
      if (problems)
        return { error: "invalid", field: "field_values", problems };
    }
    next.asset_type_id = typeId;
    next.field_values = JSON.stringify(values);
  } else if (changes.field_values !== undefined) {
    const saved = current.field_values;
    let kept: AssetValues = {};
    if (typeId) {
      const type = await readType(tx.client, current.organisation_id, typeId);
      if ("error" in type) return type;
      const problems = valueProblems(type.live, changes.field_values, saved);
      if (problems)
        return { error: "invalid", field: "field_values", problems };
      kept = Object.fromEntries(
        Object.entries(saved).filter(([k]) => type.removed.has(k)),
      );
    }
    // The database keeps removed fields' values; only a real change is written.
    if (!isDeepStrictEqual({ ...kept, ...changes.field_values }, saved))
      next.field_values = JSON.stringify(changes.field_values);
  }

  const photo = changes.main_photo;
  const shown = mainPhotoOf(current.main_photo);
  if (photo !== undefined && !isDeepStrictEqual(photo, shown))
    next.main_photo = photo ? JSON.stringify(photo) : null;

  if (Object.keys(next).length === 0)
    return { row: current, held, changed: [] };
  await updateRecord(tx, "asset", id, next);
  return {
    row: await readDetail(tx.client, id),
    held,
    changed: Object.keys(next),
  };
}

export function createAssetsService({
  pool,
  now = () => new Date(),
  proofs = processNameplateProofs,
}: {
  pool: Pool;
  /** The clock the 7 days of `recent_moves` count from. */
  now?: () => Date;
  proofs?: ReturnType<typeof createNameplateProofs>;
}): AssetsService {
  async function write<T>(
    personId: string,
    fn: (tx: ActorTx) => Promise<T>,
  ): Promise<T | { error: AssetRefusal }> {
    try {
      return await withActor(pool, personId, fn);
    } catch (err) {
      const refusal = assetRefusal(err);
      if (refusal) return { error: refusal };
      throw err;
    }
  }

  /**
   * A create sent again with the same id: the asset this person made with
   * these fields, or id_taken.
   */
  async function earlierCreate(
    personId: string,
    stored: Record<(typeof CREATE_KEYS)[number], unknown> & { id: string },
  ): Promise<{ asset: AssetDetail; created: false } | AssetError> {
    const res = await pool.query<{
      after_value: Record<string, unknown>;
      created_by: string;
    }>(
      `SELECT after_value, created_by FROM audit_entry
       WHERE table_name = 'asset' AND record_id = $1 AND action = 'create'`,
      [stored.id],
    );
    const made = res.rows[0];
    if (
      !made ||
      made.created_by !== personId ||
      !isDeepStrictEqual(
        CREATE_KEYS.map((k) => made.after_value[k] ?? null),
        CREATE_KEYS.map((k) => stored[k]),
      )
    )
      return { error: "id_taken" };
    const row = await readDetail(pool, stored.id);
    const held = await rolesAt(pool, personId, row.site_id);
    return { asset: toDetail(row, held), created: false };
  }

  return {
    async list(personId, siteId) {
      if (!(await visibleSiteOrganisation(pool, personId, siteId)))
        return { error: "not_found" };
      const held = await rolesAt(pool, personId, siteId);
      if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };
      // Codes are AST- and a zero-padded number that grows past four
      // digits, so shorter codes sort first.
      // A decision supersedes the original flag. A release from review can flag a held reading.
      const res = await pool.query<
        AssetRow & { has_reading_to_check: boolean; open_work_count: number }
      >(
        `SELECT ${ROW_COLUMNS}, COALESCE(jobs.open_work_count, 0) AS open_work_count, EXISTS (
           SELECT 1 FROM meter m
           JOIN meter_reading r ON r.site_id = m.site_id AND r.meter_id = m.id
           WHERE m.site_id = a.site_id AND m.asset_id = a.id AND m.deleted_at IS NULL
             AND (r.flag IS NOT NULL OR r.held)
             AND coalesce((
               SELECT d.kind = 'release' AND d.flag IS NOT NULL
               FROM meter_decision d
               WHERE d.site_id = r.site_id AND d.meter_id = r.meter_id AND d.reading_id = r.id
               ORDER BY d.sync_seq DESC LIMIT 1
             ), NOT r.held AND r.flag IS NOT NULL)
         ) AS has_reading_to_check FROM asset a
         LEFT JOIN (
          SELECT asset_id, count(*)::int AS open_work_count
          FROM work_order
          WHERE site_id = $1 AND asset_id IS NOT NULL AND deleted_at IS NULL
            AND status NOT IN ('closed', 'cancelled')
          GROUP BY asset_id
         ) jobs ON jobs.asset_id = a.id
         WHERE a.site_id = $1 AND a.deleted_at IS NULL AND a.undone_at IS NULL
         ORDER BY length(a.code), a.code, a.id`,
        [siteId],
      );
      const moves = await pool.query<DbEvent>(
        `SELECT ${EVENT_COLUMNS} FROM asset_event e
         WHERE e.site_id = $1
           AND e.kind IN ('move', 'moved_up', 'moved_with_parent')
           AND e.created_at > $2 AND ${SHOWN_ASSET}
         ORDER BY e.created_at DESC, e.id`,
        [siteId, new Date(now().getTime() - MOVED_OUT_MS)],
      );
      return {
        assets: res.rows.map((row) => ({
          ...toRow(row),
          has_reading_to_check: row.has_reading_to_check,
          open_work_count: row.open_work_count,
        })),
        may_edit: mayEditAssets(held),
        may_move: mayDo(held, "moveAsset"),
        may_retire: mayDo(held, "retireAsset"),
        may_score: mayDo(held, "scoreCriticality"),
        recent_moves: moves.rows.map(toEvent),
      };
    },

    async detail(personId, id) {
      const res = await pool.query<DbDetail>(
        `SELECT ${DETAIL_COLUMNS} FROM asset a
         JOIN site s ON s.id = a.site_id
         LEFT JOIN person p ON p.id::text = a.created_by
         WHERE a.id = $2::uuid AND a.deleted_at IS NULL AND a.undone_at IS NULL
           AND ${siteVisibleTo("$1")}`,
        [personId, id],
      );
      const row = res.rows[0];
      if (!row) return { error: "not_found" };
      const held = await rolesAt(pool, personId, row.site_id);
      if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };
      return {
        asset: {
          ...toDetail(row, held),
          agent_fields: await agentFieldsOf(pool, id, "asset"),
          agent_grant_fields: await agentGrantFieldsOf(pool, id, "asset"),
        },
      };
    },

    async create(personId, siteId, input) {
      const organisationId = await visibleSiteOrganisation(
        pool,
        personId,
        siteId,
      );
      if (!organisationId) return { error: "not_found" };
      const held = await rolesAt(pool, personId, siteId);
      if (!mayEditAssets(held)) return { error: "role_refused" };
      const stored = assetCreateValues(siteId, input);
      if ("error" in stored) return stored;
      if (input.id) {
        const taken = await pool.query("SELECT 1 FROM asset WHERE id = $1", [
          input.id,
        ]);
        if ((taken.rowCount ?? 0) > 0)
          return earlierCreate(personId, { id: input.id, ...stored });
      }
      try {
        return await write(personId, async (tx) => {
          const made = await writeNewAsset(
            tx,
            personId,
            held,
            organisationId,
            stored,
            proofs,
            input.id,
            input.nameplate,
          );
          if ("error" in made) return made;
          return {
            asset: toDetail(await readDetail(tx.client, made.id), held),
            created: true,
          };
        });
      } catch (err) {
        if (input.id && isIdTaken(err))
          return earlierCreate(personId, { id: input.id, ...stored });
        throw err;
      }
    },

    async update(personId, id, changes) {
      return write(personId, async (tx) => {
        const done = await applyAssetUpdate(tx, personId, id, changes);
        if ("error" in done) return done;
        // A person's edit ends the marks on what it changed (#575).
        return {
          asset: {
            ...toDetail(done.row, done.held),
            agent_fields: await agentFieldsOf(tx.client, id, "asset"),
            agent_grant_fields: await agentGrantFieldsOf(
              tx.client,
              id,
              "asset",
            ),
          },
        };
      });
    },

    async command(personId, id, command) {
      const result = await write(personId, (tx) =>
        applyAssetCommand(tx, personId, id, command, undefined, null, now()),
      );
      if ("error" in result)
        return result.error === "wrong_site" ? { error: "not_found" } : result;
      return { asset: toDetail(result.row, result.held) };
    },

    async photos(personId, id) {
      const found = await pool.query<{
        site_id: string;
        state: AssetState;
        main_photo: unknown;
      }>(
        `SELECT a.site_id, a.state, a.main_photo FROM asset a
         JOIN site s ON s.id = a.site_id
         WHERE a.id = $2::uuid AND a.deleted_at IS NULL AND a.undone_at IS NULL
           AND ${siteVisibleTo("$1")}`,
        [personId, id],
      );
      const asset = found.rows[0];
      if (!asset) return { error: "not_found" };
      const held = await rolesAt(pool, personId, asset.site_id);
      if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };
      const main_photo = mainPhotoOf(asset.main_photo);
      const may_edit = asset.state !== "retired" && mayEditAssets(held);
      if (!may_edit) return { main_photo, photos: [], may_edit };
      const res = await pool.query<{
        kind: MainPhotoKind;
        id: string;
        added_at: Date;
        code: string | null;
        order_id: string | null;
        title: string;
        title_message_key: string | null;
        number: number | null;
      }>(
        `SELECT s.kind, s.id::text, s.added_at, w.code, w.id::text AS order_id,
                coalesce(w.title, d.title) AS title, d.title_message_key,
                CASE WHEN m.id IS NULL THEN v.number ELSE ${workPhotoNumber("m")} END AS number
         FROM hum_asset_photo_sources($1::uuid) s
         LEFT JOIN media m ON s.kind = 'media' AND m.id = s.id
         LEFT JOIN work_order w ON w.id = m.work_order_id
         LEFT JOIN document_version v ON s.kind = 'document_version' AND v.id = s.id
         LEFT JOIN document d ON d.id = v.document_id
         ORDER BY s.added_at DESC, s.id`,
        [id],
      );
      return {
        main_photo,
        photos: (await withTitleBy(pool, res.rows, (r) => r.order_id)).map(
          (r) => ({
            photo: { kind: r.kind, id: r.id },
            title: recordText(r.title_message_key, r.title),
            ...(r.title_by && { title_by: r.title_by }),
            code: r.code,
            number: r.number,
            added_at: r.added_at.toISOString(),
          }),
        ),
        may_edit,
      };
    },

    async mainPhoto(personId, id, photoId) {
      const found = await pool.query<{ site_id: string }>(
        `SELECT a.site_id FROM asset a JOIN site s ON s.id = a.site_id
         WHERE a.id = $2::uuid AND a.deleted_at IS NULL AND a.undone_at IS NULL
           AND ${siteVisibleTo("$1")}`,
        [personId, id],
      );
      const asset = found.rows[0];
      if (!asset) return null;
      const held = await rolesAt(pool, personId, asset.site_id);
      if (!mayDo(held, "readSiteRecords")) return null;
      return mainPhotoFile(pool, id, photoId);
    },

    readPhoto: (file) => readMainPhoto(pool, file),

    async activity(personId, place) {
      const table = place.kind === "asset" ? "asset" : "location";
      const found = await pool.query<{ site_id: string }>(
        `SELECT x.site_id FROM ${table} x JOIN site s ON s.id = x.site_id
         WHERE x.id = $2::uuid AND x.deleted_at IS NULL
           AND x.undone_at IS NULL
           AND ${siteVisibleTo("$1")}`,
        [personId, place.id],
      );
      const siteId = found.rows[0]?.site_id;
      if (!siteId) return { error: "not_found" };
      if (!mayDo(await rolesAt(pool, personId, siteId), "readSiteRecords"))
        return { error: "not_found" };
      // An asset's own events, and moves in and out of it as a place; a
      // location's moves in and out. What an undone import kept isn't in them.
      const res = await pool.query<DbEvent>(
        place.kind === "asset"
          ? `SELECT ${EVENT_COLUMNS} FROM asset_event e
             WHERE e.asset_id = $1
                OR ((e.from_parent_id = $1 OR e.to_parent_id = $1)
                    AND e.kind IN ('move', 'moved_up')
                    AND e.from_parent_id IS DISTINCT FROM e.to_parent_id
                    AND ${SHOWN_ASSET})
             ORDER BY e.created_at DESC, e.id`
          : `SELECT ${EVENT_COLUMNS} FROM asset_event e
             WHERE (e.from_location_id = $1 OR e.to_location_id = $1)
               AND e.kind IN ('move', 'moved_up')
               AND (e.from_location_id <> e.to_location_id
                    OR (e.from_parent_id IS NULL) <> (e.to_parent_id IS NULL))
               AND ${SHOWN_ASSET}
             ORDER BY e.created_at DESC, e.id`,
        [place.id],
      );
      const events = res.rows.map(toEvent);
      const ids = [
        ...new Set(
          events.flatMap((e) =>
            [
              e.asset_id,
              e.cause_asset_id,
              e.from_location_id,
              e.from_parent_id,
              e.to_location_id,
              e.to_parent_id,
            ].filter((x): x is string => x !== null),
          ),
        ),
      ];
      const named = await pool.query<ActivityName & { id: string }>(
        `SELECT id::text, name, code FROM asset WHERE id = ANY($1::uuid[]) AND site_id = $2
         UNION ALL
         SELECT id::text, hum_location_name(location,$3) AS name, code FROM location WHERE id = ANY($1::uuid[]) AND site_id = $2`,
        [ids, siteId, sessionText("session.records.unplacedAssets")],
      );
      return {
        events,
        names: Object.fromEntries(
          named.rows.map((r) => [r.id, { name: r.name, code: r.code }]),
        ),
      };
    },
  };
}

const EVENT_COLUMNS = `e.id, e.site_id, e.asset_id, e.kind, e.cause_asset_id,
  e.from_state, e.to_state, e.from_location_id, e.from_parent_id,
  e.to_location_id, e.to_parent_id, e.reason, e.children, e.child_count,
  e.role, e.company_role, e.actor_name, e.created_at`;

/** SQL: event `e` isn't about an asset an undone import kept, which nobody is shown. */
const SHOWN_ASSET = `NOT EXISTS (
  SELECT 1 FROM asset x WHERE x.id = e.asset_id AND x.undone_at IS NOT NULL)`;

type DbEvent = Omit<AssetEvent, "created_at"> & { created_at: Date };

function toEvent(row: DbEvent): AssetEvent {
  return { ...row, created_at: row.created_at.toISOString() };
}

interface TreeRow {
  id: string;
  parent_id: string | null;
  location_id: string;
  state: AssetState;
}

/** `undone` is one an undone import kept, which nobody is shown. */
type ChildRow = TreeRow & { undone: boolean };

/** Every live asset below `id`, parents before their children. */
async function liveBelow(db: Db, id: string): Promise<ChildRow[]> {
  const res = await db.query<ChildRow>(
    `WITH RECURSIVE below AS (
       SELECT a.id, a.parent_id, a.location_id, a.state,
              a.undone_at IS NOT NULL AS undone, 1 AS depth
       FROM asset a WHERE a.parent_id = $1 AND a.deleted_at IS NULL
       UNION ALL
       SELECT a.id, a.parent_id, a.location_id, a.state,
              a.undone_at IS NOT NULL, below.depth + 1
       FROM asset a JOIN below ON a.parent_id = below.id
       WHERE a.deleted_at IS NULL)
     SELECT id, parent_id, location_id, state, undone FROM below
     ORDER BY depth, id`,
    [id],
  );
  return res.rows;
}

async function lockRows(tx: ActorTx, ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  await tx.client.query(
    "SELECT 1 FROM asset WHERE id = ANY($1::uuid[]) ORDER BY id FOR NO KEY UPDATE",
    [ids],
  );
}

/** What a phone held when it queued a command: per field, the version it saw. */
export interface SeenOnDevice {
  deviceId: string;
  versions: Readonly<Record<string, number>>;
  sameInstall?: (tx: ActorTx, held: HeldRoles) => Promise<boolean>;
}

/**
 * Whether anyone else changed the asset's place since the phone saw it. It
 * counts when the place was changed back too (WO rule 19), as an import and
 * its undo do. The phone's own changes went out before this one, so it saw
 * them. With neither versions nor an origin only the place can be checked.
 */
async function placeChangedSince(
  tx: ActorTx,
  asset: Pick<DbDetail, "id" | "field_versions">,
  { deviceId, versions, sameInstall }: SeenOnDevice,
  held: HeldRoles,
): Promise<boolean> {
  // Both copies still have the original placement. There is no move in
  // either history, even if another field (or the install) has changed.
  if (
    assetPlaceFields.every(
      (field) =>
        versions[field] === 0 && (asset.field_versions[field] ?? 0) === 0,
    )
  )
    return false;
  if (sameInstall && !(await sameInstall(tx, held))) return true;
  for (const field of assetPlaceFields) {
    const seen = versions[field];
    const current = asset.field_versions[field] ?? 0;
    if (seen === undefined || current === seen) continue;
    if (seen > current) return true;
    const { rowCount } = await tx.client.query(
      `SELECT 1 FROM audit_entry
       WHERE table_name = 'asset' AND record_id = $1 AND action = 'update'
         AND (after_value ->> 'version')::int > $2
         AND before_value -> $3 IS DISTINCT FROM after_value -> $3
         AND device_id IS DISTINCT FROM $4
       LIMIT 1`,
      [asset.id, seen, field, deviceId],
    );
    if (rowCount) return true;
  }
  return false;
}

export type AssetCommandError = AssetError | { error: "wrong_site" };

/**
 * The one authority for an `AssetCommand`, inside the caller's transaction:
 * the API's own, or a sync push's (with `siteId`, the site the phone named).
 * It takes the site's asset tree lock (the lock every asset create takes for
 * its code) before any row lock, judges the whole command against the rows
 * as they are then, writes every row it touches with one `asset_event`
 * each, and has the database check the tree before it returns. A refusal
 * comes back before anything is written.
 */
export async function applyAssetCommand(
  tx: ActorTx,
  personId: string,
  id: string,
  command: AssetCommand,
  siteId?: string,
  madeAt: Date | null = null,
  now = new Date(),
  seen?: SeenOnDevice,
): Promise<{ row: DbDetail; held: HeldRoles } | AssetCommandError> {
  const found = await tx.client.query<{ site_id: string; actor: string }>(
    `SELECT a.site_id, (SELECT name FROM person WHERE id = $1::uuid) AS actor
     FROM asset a JOIN site s ON s.id = a.site_id
     WHERE a.id = $2::uuid AND a.deleted_at IS NULL AND a.undone_at IS NULL
       AND ${siteVisibleTo("$1")}`,
    [personId, id],
  );
  const site = found.rows[0]?.site_id;
  if (!site) return { error: "not_found" };
  if (siteId !== undefined && siteId !== site) return { error: "wrong_site" };
  const held = await rolesAt(tx.client, personId, site);
  if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };
  const acting = actingRole(held, assetCommandAction[command.kind]);
  if (!acting) return { error: "role_refused" };
  await actAs(tx, held, assetCommandAction[command.kind], {
    siteId: site,
    madeAt,
  });
  const actor = found.rows[0]?.actor ?? personId;

  let reason: string | null = null;
  const given = commandReason(command);
  if (given) {
    const problem = assetReasonProblem(given.text, given.required);
    if (problem) return { error: "invalid", field: "reason", problem };
    reason = assetReasonValue(given.text);
  }

  await tx.client.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('asset:' || $1::text, 0))",
    [site],
  );
  const moved: string[] = [];
  if (
    command.kind === "state" ||
    command.kind === "retire" ||
    command.kind === "restore"
  )
    moved.push(id);
  if (command.kind === "retire" && command.children !== "move_up")
    moved.push(...(await liveBelow(tx.client, id)).map((a) => a.id));
  if (moved.length > 0) await lockPmsBeforeAssets(tx, site, moved);
  const read = await tx.client.query<DbDetail>(
    `SELECT ${DETAIL_COLUMNS} FROM asset a
     LEFT JOIN person p ON p.id::text = a.created_by
     WHERE a.id = $1 AND a.deleted_at IS NULL AND a.undone_at IS NULL
     FOR NO KEY UPDATE OF a`,
    [id],
  );
  const current = read.rows[0];
  if (!current) return { error: "not_found" };

  const event = (
    asset: TreeRow,
    kind: AssetEventKind,
    to: Partial<Pick<TreeRow, "state" | "location_id" | "parent_id">>,
    extra: {
      reason?: string | null;
      children?: "moved_up" | "retired";
      child_count?: number;
    } = {},
  ) =>
    tx.client.query(
      `INSERT INTO asset_event (site_id, asset_id, kind, cause_asset_id,
         from_state, to_state, from_location_id, from_parent_id,
         to_location_id, to_parent_id, reason, children, child_count,
         role, company_role, actor_name)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
      [
        site,
        asset.id,
        kind,
        asset.id === id ? null : id,
        asset.state,
        to.state ?? asset.state,
        asset.location_id,
        asset.parent_id,
        to.location_id ?? asset.location_id,
        to.parent_id === undefined ? asset.parent_id : to.parent_id,
        extra.reason ?? null,
        extra.children ?? null,
        extra.child_count ?? null,
        acting.role,
        acting.company,
        actor,
      ],
    );

  switch (command.kind) {
    case "state": {
      if (current.state === "retired") return { error: "asset_retired" };
      if (current.state === command.to) break;
      if (current.state !== command.from)
        return { error: "asset_state_changed" };
      await updateRecord(tx, "asset", id, { state: command.to });
      await event(current, "state", { state: command.to }, { reason });
      break;
    }
    case "move": {
      if (current.state === "retired") return { error: "asset_retired" };
      const { from, to } = command;
      if (
        current.location_id === to.location_id &&
        current.parent_id === to.parent_id
      )
        break;
      if (
        current.location_id !== from.location_id ||
        current.parent_id !== from.parent_id ||
        (seen && (await placeChangedSince(tx, current, seen, held)))
      )
        return { error: "asset_moved" };
      // Another site's place answers as missing, never as somewhere else.
      const place = await tx.client.query(
        "SELECT 1 FROM location WHERE id = $1 AND site_id = $2 AND deleted_at IS NULL AND undone_at IS NULL",
        [to.location_id, site],
      );
      if (place.rows.length === 0) return { error: "asset_location_missing" };
      const carried = await liveBelow(tx.client, id);
      if (to.parent_id === id || carried.some((a) => a.id === to.parent_id))
        return { error: "asset_move_cycle" };
      if (to.parent_id !== null) {
        const parent = await tx.client.query<TreeRow>(
          `SELECT id, parent_id, location_id, state FROM asset
           WHERE id = $1 AND site_id = $2 AND deleted_at IS NULL
             AND undone_at IS NULL`,
          [to.parent_id, site],
        );
        const into = parent.rows[0];
        if (!into) return { error: "asset_parent_missing" };
        if (into.location_id !== to.location_id)
          return { error: "asset_parent_other_location" };
        if (into.state === "retired") return { error: "asset_parent_retired" };
      }
      await updateRecord(tx, "asset", id, {
        location_id: to.location_id,
        parent_id: to.parent_id,
      });
      await event(current, "move", to);
      if (to.location_id !== current.location_id) {
        await lockRows(
          tx,
          carried.map((a) => a.id),
        );
        for (const child of carried) {
          await updateRecord(tx, "asset", child.id, {
            location_id: to.location_id,
          });
          await event(child, "moved_with_parent", {
            location_id: to.location_id,
          });
        }
      }
      break;
    }
    case "retire": {
      if (current.state === "retired") return { error: "asset_retired" };
      const direct = await tx.client.query<ChildRow>(
        `SELECT id, parent_id, location_id, state, undone_at IS NOT NULL AS undone
         FROM asset WHERE parent_id = $1 AND deleted_at IS NULL AND state <> 'retired'
         ORDER BY id`,
        [id],
      );
      // What an undone import kept goes along, though nobody was shown it.
      const shown = direct.rows.filter((a) => !a.undone);
      const seen = new Set(command.child_ids);
      if (shown.length !== seen.size || shown.some((a) => !seen.has(a.id)))
        return { error: "asset_children_changed" };
      const changed =
        command.children === "move_up"
          ? direct.rows
          : (await liveBelow(tx.client, id)).filter(
              (a) => a.state !== "retired",
            );
      await lockRows(
        tx,
        changed.map((a) => a.id),
      );
      for (const child of changed)
        if (command.children === "move_up") {
          await updateRecord(tx, "asset", child.id, {
            parent_id: current.parent_id,
          });
          await event(child, "moved_up", { parent_id: current.parent_id });
        } else {
          await updateRecord(tx, "asset", child.id, { state: "retired" });
          await event(
            child,
            "retired_with_parent",
            { state: "retired" },
            { reason },
          );
        }
      await updateRecord(tx, "asset", id, { state: "retired" });
      const counted = changed.filter((a) => !a.undone).length;
      await event(
        current,
        "retire",
        { state: "retired" },
        counted > 0
          ? {
              reason,
              children: command.children === "move_up" ? "moved_up" : "retired",
              child_count: counted,
            }
          : { reason },
      );
      break;
    }
    case "restore": {
      if (current.state !== "retired") return { error: "asset_not_retired" };
      if (current.parent_id !== null) {
        const parent = await tx.client.query<{ state: AssetState }>(
          "SELECT state FROM asset WHERE id = $1",
          [current.parent_id],
        );
        if (parent.rows[0]?.state === "retired")
          return { error: "asset_parent_retired" };
      }
      await updateRecord(tx, "asset", id, { state: "in_storage" });
      await event(current, "restore", { state: "in_storage" }, { reason });
      break;
    }
    case "score": {
      if (current.state === "retired") return { error: "asset_retired" };
      if (sameAnswers(current.criticality, command.to)) break;
      if (!sameAnswers(current.criticality, command.from))
        return { error: "asset_criticality_changed" };
      const received = new Date();
      const changedAt = madeAt && madeAt < received ? madeAt : received;
      await updateRecord(tx, "asset", id, {
        criticality: JSON.stringify(command.to),
        criticality_by: JSON.stringify(
          scoredBy(current, command.to, {
            person_id: personId,
            name: actor,
            changed_at: changedAt.toISOString(),
          }),
        ),
      });
      break;
    }
  }
  if (moved.length > 0)
    await applyAssetStateToPms(tx, site, moved, madeAt, now);
  // The rows this command wrote, checked together (0011).
  await tx.client.query("SET CONSTRAINTS hum_asset_tree_check IMMEDIATE");
  return { row: await readDetail(tx.client, id), held };
}

const CREATE_FIELDS = [
  "id",
  "name",
  "location_id",
  "parent_id",
  "asset_type_id",
  "state",
  ...nameplateFields,
  "field_values",
] as const;

const CHANGE_FIELDS = [
  "name",
  "code",
  "asset_type_id",
  ...nameplateFields,
  "field_values",
  "main_photo",
] as const;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const isId = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
const isText = (v: unknown): v is string =>
  typeof v === "string" && !v.includes("\0");

function readValues(value: unknown): AssetValues | null {
  if (!isObject(value)) return null;
  const out: AssetValues = {};
  for (const [key, v] of Object.entries(value)) {
    if (!isId(key)) return null;
    if (
      !isText(v) &&
      typeof v !== "boolean" &&
      !(typeof v === "number" && Number.isFinite(v))
    )
      return null;
    out[key.toLowerCase()] = v;
  }
  return out;
}

function readAssetBody(
  body: unknown,
  keys: readonly string[],
): (Partial<NewAsset> & AssetChanges) | AssetError {
  const bad = { error: "bad_request" } as const;
  if (!isObject(body)) return bad;
  if ("code" in body && !keys.includes("code"))
    return { error: "invalid", field: "code", problem: "server_assigned" };
  if ("state" in body && !keys.includes("state"))
    return { error: "invalid", field: "state", problem: "not_allowed" };
  if (Object.keys(body).some((k) => !keys.includes(k))) return bad;
  const out: Partial<NewAsset> & AssetChanges = {};
  const { id, name, location_id, parent_id, asset_type_id, state } = body;
  if (id !== undefined) {
    if (!isId(id)) return bad;
    out.id = id.toLowerCase();
  }
  if (name !== undefined) {
    if (!isText(name)) return bad;
    out.name = name;
  }
  if (body.code !== undefined) {
    if (!isText(body.code)) return bad;
    out.code = body.code;
  }
  if (location_id !== undefined) {
    if (!isId(location_id)) return bad;
    out.location_id = location_id.toLowerCase();
  }
  for (const [key, value] of [
    ["parent_id", parent_id],
    ["asset_type_id", asset_type_id],
  ] as const) {
    if (value === undefined) continue;
    if (value !== null && !isId(value)) return bad;
    out[key] = value === null ? null : value.toLowerCase();
  }
  if (state !== undefined) {
    if (!isAssetState(state)) return bad;
    if (!creatableAssetStates.includes(state))
      return { error: "invalid", field: "state", problem: "not_allowed" };
    out.state = state;
  }
  for (const field of nameplateFields) {
    const value = body[field];
    if (value === undefined) continue;
    if (value !== null && !isText(value)) return bad;
    out[field] = value;
  }
  if (body.field_values !== undefined) {
    const values = readValues(body.field_values);
    if (!values) return bad;
    out.field_values = values;
  }
  if (body.main_photo !== undefined) {
    if (body.main_photo !== null && !isMainPhoto(body.main_photo)) return bad;
    out.main_photo = mainPhotoOf(body.main_photo);
  }
  return out;
}

/**
 * `POST /api/sites/:siteId/assets`: a `NewAsset`, name and location
 * required, and optionally the nameplate reading it was checked against.
 */
export function readNewAsset(body: unknown): NewAssetRequest | AssetError {
  const { nameplate, ...rest } = isObject(body) ? body : {};
  const reading =
    nameplate === undefined ? undefined : parseNameplateInput(nameplate);
  if (reading === null) return { error: "bad_request" };
  const input = readAssetBody(isObject(body) ? rest : body, CREATE_FIELDS);
  if ("error" in input) return input;
  if (input.location_id === undefined) return { error: "bad_request" };
  return {
    ...(reading ? { nameplate: reading } : {}),
    ...(input.id ? { id: input.id } : {}),
    name: input.name ?? "",
    location_id: input.location_id,
    parent_id: input.parent_id ?? null,
    asset_type_id: input.asset_type_id ?? null,
    ...(input.state ? { state: input.state } : {}),
    make: input.make ?? null,
    model: input.model ?? null,
    serial_number: input.serial_number ?? null,
    installed_on: input.installed_on ?? null,
    field_values: input.field_values ?? {},
  };
}

/** `PATCH /api/assets/:id`: the asset's own fields, each optional. */
export function readAssetChanges(body: unknown): AssetChanges | AssetError {
  return readAssetBody(body, CHANGE_FIELDS);
}
