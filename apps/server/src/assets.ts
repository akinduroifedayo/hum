import { isDeepStrictEqual } from "node:util";
import {
  type ActorTx,
  createRecord,
  type RecordFields,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  ASSET_REFUSALS,
  type AssetChanges,
  type AssetDetail,
  type AssetError,
  type AssetFieldValue,
  type AssetRefusal,
  type AssetRow,
  type AssetState,
  type AssetsView,
  type AssetTypeField,
  type AssetValueProblem,
  type AssetValues,
  assetNameProblem,
  assetValueProblem,
  creatableAssetStates,
  isAssetState,
  type NameplateField,
  type NewAsset,
  nameplateFields,
  nameplateProblem,
  nameplateValue,
} from "@hum/session";
import pg, { type Pool, type PoolClient } from "pg";
import { mayDo, mayEditAssets, rolesAt, siteVisibleTo } from "./access.ts";

/**
 * Assets in the trees (#70): every live asset of a site, one asset's page,
 * and creating and editing an asset's own fields. Location, parent and state
 * are set when the asset is made; moves and state changes are later tickets.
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
  /** `created` is false when a retried request found its own asset. */
  create(
    personId: string,
    siteId: string,
    input: NewAsset,
  ): Promise<{ asset: AssetDetail; created: boolean } | AssetError>;
  update(
    personId: string,
    id: string,
    changes: AssetChanges,
  ): Promise<{ asset: AssetDetail } | AssetError>;
}

type Db = Pool | PoolClient;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ROW_COLUMNS =
  "a.id, a.site_id, a.location_id, a.parent_id, a.name, a.code, a.state, a.asset_type_id, a.version";

const DETAIL_COLUMNS = `${ROW_COLUMNS}, a.make, a.model, a.serial_number,
  a.installed_on::text AS installed_on, a.field_values, a.created_at, a.updated_at,
  coalesce(p.name, a.created_by) AS created_by`;

type DbDetail = Omit<
  AssetDetail,
  "created_at" | "updated_at" | "may_edit" | "field_values"
> & {
  created_at: Date;
  updated_at: Date;
  field_values: AssetValues;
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
  };
}

function toDetail(row: DbDetail, mayEdit: boolean): AssetDetail {
  return {
    ...toRow(row),
    make: row.make,
    model: row.model,
    serial_number: row.serial_number,
    installed_on: row.installed_on,
    field_values: row.field_values,
    created_at: row.created_at.toISOString(),
    created_by: row.created_by,
    updated_at: row.updated_at.toISOString(),
    may_edit: mayEdit && row.state !== "retired",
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
function assetRefusal(err: unknown): AssetRefusal | null {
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

export function createAssetsService({ pool }: { pool: Pool }): AssetsService {
  async function write<T>(
    personId: string,
    fn: (tx: ActorTx) => Promise<T | AssetError>,
  ): Promise<T | AssetError> {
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
    return { asset: toDetail(row, mayEditAssets(held)), created: false };
  }

  return {
    async list(personId, siteId) {
      if (!(await visibleSiteOrganisation(pool, personId, siteId)))
        return { error: "not_found" };
      const held = await rolesAt(pool, personId, siteId);
      if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };
      // Codes are AST- and a zero-padded number that grows past four
      // digits, so shorter codes sort first.
      const res = await pool.query<AssetRow>(
        `SELECT ${ROW_COLUMNS} FROM asset a
         WHERE a.site_id = $1 AND a.deleted_at IS NULL
         ORDER BY length(a.code), a.code, a.id`,
        [siteId],
      );
      return {
        assets: res.rows,
        may_edit: mayEditAssets(held),
      };
    },

    async detail(personId, id) {
      const res = await pool.query<DbDetail>(
        `SELECT ${DETAIL_COLUMNS} FROM asset a
         JOIN site s ON s.id = a.site_id
         LEFT JOIN person p ON p.id::text = a.created_by
         WHERE a.id = $2::uuid AND a.deleted_at IS NULL AND ${siteVisibleTo("$1")}`,
        [personId, id],
      );
      const row = res.rows[0];
      if (!row) return { error: "not_found" };
      const held = await rolesAt(pool, personId, row.site_id);
      if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };
      return { asset: toDetail(row, mayEditAssets(held)) };
    },

    async create(personId, siteId, input) {
      const organisationId = await visibleSiteOrganisation(
        pool,
        personId,
        siteId,
      );
      if (!organisationId) return { error: "not_found" };
      if (!mayEditAssets(await rolesAt(pool, personId, siteId)))
        return { error: "role_refused" };
      const own = readOwnFields(input);
      if ("error" in own) return own;
      const state: AssetState = input.state ?? "in_service";
      if (!creatableAssetStates.includes(state))
        return { error: "invalid", field: "state", problem: "not_allowed" };
      const stored = {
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
      if (input.id) {
        const taken = await pool.query("SELECT 1 FROM asset WHERE id = $1", [
          input.id,
        ]);
        if ((taken.rowCount ?? 0) > 0)
          return earlierCreate(personId, { id: input.id, ...stored });
      }
      if (input.asset_type_id) {
        const type = await readType(pool, organisationId, input.asset_type_id);
        if ("error" in type) return type;
        const problems = valueProblems(type.live, input.field_values);
        if (problems)
          return { error: "invalid", field: "field_values", problems };
      }
      try {
        return await write(personId, async (tx) => {
          const made = await createRecord<RecordFields>(tx, "asset", {
            ...(input.id ? { id: input.id } : {}),
            ...stored,
            field_values: JSON.stringify(input.field_values),
          });
          return {
            asset: toDetail(await readDetail(tx.client, made.id), true),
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
        // NO KEY UPDATE, the lock the UPDATE itself takes: a child asset's
        // create holds a share lock on its parent until it commits.
        const found = await tx.client.query<
          DbDetail & { organisation_id: string }
        >(
          `SELECT ${DETAIL_COLUMNS}, s.organisation_id FROM asset a
           JOIN site s ON s.id = a.site_id
           LEFT JOIN person p ON p.id::text = a.created_by
           WHERE a.id = $2::uuid AND a.deleted_at IS NULL AND ${siteVisibleTo("$1")}
           FOR NO KEY UPDATE OF a`,
          [personId, id],
        );
        const current = found.rows[0];
        if (!current) return { error: "not_found" };
        const held = await rolesAt(tx.client, personId, current.site_id);
        if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };
        if (!mayEditAssets(held)) return { error: "role_refused" };
        if (current.state === "retired") return { error: "asset_retired" };

        const own = readOwnFields(changes);
        if ("error" in own) return own;
        const next: Record<string, unknown> = {};
        if (own.name !== undefined && own.name !== current.name)
          next.name = own.name;
        for (const [field, value] of Object.entries(own.nameplate))
          if (value !== current[field as NameplateField]) next[field] = value;

        const typeId =
          changes.asset_type_id === undefined
            ? current.asset_type_id
            : changes.asset_type_id;
        if (typeId !== current.asset_type_id) {
          const values = changes.field_values ?? {};
          if (typeId) {
            const type = await readType(
              tx.client,
              current.organisation_id,
              typeId,
            );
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
            const type = await readType(
              tx.client,
              current.organisation_id,
              typeId,
            );
            if ("error" in type) return type;
            const problems = valueProblems(
              type.live,
              changes.field_values,
              saved,
            );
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

        if (Object.keys(next).length === 0)
          return { asset: toDetail(current, true) };
        await updateRecord(tx, "asset", id, next);
        return { asset: toDetail(await readDetail(tx.client, id), true) };
      });
    },
  };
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
  "asset_type_id",
  ...nameplateFields,
  "field_values",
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
  if ("code" in body)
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
  return out;
}

/** `POST /api/sites/:siteId/assets`: a `NewAsset`; name and location required. */
export function readNewAsset(body: unknown): NewAsset | AssetError {
  const input = readAssetBody(body, CREATE_FIELDS);
  if ("error" in input) return input;
  if (input.location_id === undefined) return { error: "bad_request" };
  return {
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
