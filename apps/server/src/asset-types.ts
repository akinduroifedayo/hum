import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  type ActorTx,
  createRecord,
  type RecordFields,
  removeRecord,
  restoreRecord,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type AssetFieldValue,
  type AssetType,
  type AssetTypeActivity,
  type AssetTypeActivityAction,
  type AssetTypeCommand,
  type AssetTypeDetail,
  type AssetTypeError,
  type AssetTypeField,
  type AssetTypeFieldInput,
  type AssetTypePatch,
  type AssetTypesView,
  assetTypeNameProblem,
  type CreateAssetType,
  type CriticalityAnswers,
  carriesFrequentCheck,
  type DefaultPm,
  type DefaultPmInput,
  defaultPmInputProblems,
  type FieldKind,
  fieldInputProblem,
  formatAssetValue,
  isAssetTypeDrawingId,
  isCriticalityAnswers,
  isFieldKind,
  MAX_DEFAULT_PMS,
  MAX_FIELDS,
  normaliseDefaultPmInput,
  normaliseFieldInput,
  type RemovedAssetTypeField,
} from "@hum/session";
import pg, { type Pool, type PoolClient } from "pg";
import {
  actAs,
  mayDo,
  mayEditAssetTypes,
  rolesAt,
  siteVisibleTo,
} from "./access.ts";

/**
 * Asset types (#69): organisation-wide, read at any site the person can see,
 * changed only by a company-level Manager or Admin, online (Foundation rule
 * 12). The database keeps field and option ids for good, locks a used
 * field's kind and refuses archiving a starter type or one with assets; this
 * service checks the same rules first so it can answer in plain words.
 */
export interface AssetTypesService {
  list(
    personId: string,
    siteId: string,
    options?: { archived?: boolean },
  ): Promise<AssetTypesView | AssetTypeError>;
  detail(
    personId: string,
    siteId: string,
    id: string,
  ): Promise<AssetTypeDetail | AssetTypeError>;
  create(
    personId: string,
    siteId: string,
    input: CreateAssetType,
  ): Promise<AssetTypeDetail | AssetTypeError>;
  change(
    personId: string,
    siteId: string,
    id: string,
    patch: AssetTypePatch,
  ): Promise<AssetTypeDetail | AssetTypeError>;
}

type Db = Pool | PoolClient;

interface StoredOption {
  id: string;
  label: string;
  removedAt: string | null;
}

/** One entry of asset_type.fields. */
interface StoredField {
  id: string;
  name: string;
  kind: FieldKind;
  required: boolean;
  unit: string | null;
  options: StoredOption[];
  removedAt: string | null;
  removedBy: string | null;
}

interface StoredType extends RecordFields {
  organisation_id: string;
  name: string;
  starter_key: string | null;
  drawing: string | null;
  defaults: CriticalityAnswers | null;
  fields: StoredField[];
  default_pms: DefaultPm[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAMPLES = 3;

/** The organisation of a site whose records the person may read, or null. */
async function visibleSiteOrganisation(
  db: Db,
  personId: string,
  siteId: string,
): Promise<string | null> {
  const res = await db.query<{ organisation_id: string }>(
    `SELECT s.organisation_id FROM site s WHERE s.id = $2::uuid AND ${siteVisibleTo("$1")}`,
    [personId, siteId],
  );
  const organisationId = res.rows[0]?.organisation_id;
  if (!organisationId) return null;
  return mayDo(await rolesAt(db, personId, siteId), "readSiteRecords")
    ? organisationId
    : null;
}

/** Names for actors: a person's name, or the system actor as written. */
async function actorNames(
  db: Db,
  actors: Iterable<string>,
): Promise<Map<string, string>> {
  const ids = [...new Set(actors)];
  const names = new Map(ids.map((a) => [a, a]));
  const people = ids.filter((a) => UUID.test(a));
  if (people.length > 0) {
    const res = await db.query<{ id: string; name: string }>(
      "SELECT id::text, name FROM person WHERE id = ANY($1::uuid[])",
      [people],
    );
    for (const row of res.rows) names.set(row.id, row.name);
  }
  return names;
}

interface Usage {
  used: number;
  samples: Array<{ code: string; value: AssetFieldValue }>;
}

/**
 * Per type and field id: every asset with a saved value (any site, any
 * state, removed ones too, since they lock the kind), and a few live ones
 * from sites the person can see.
 */
async function readUsage(
  db: Db,
  personId: string,
  typeIds: string[],
): Promise<Map<string, Usage>> {
  const res = await db.query<{
    asset_type_id: string;
    key: string;
    used: number;
    samples: Array<{ code: string; value: AssetFieldValue }> | null;
  }>(
    `SELECT a.asset_type_id, v.key, count(*)::int AS used,
            (array_agg(jsonb_build_object('code', a.code, 'value', v.value) ORDER BY a.code)
               FILTER (WHERE a.deleted_at IS NULL AND ${siteVisibleTo("$1")}))[1:${SAMPLES}] AS samples
     FROM asset a
     JOIN site s ON s.id = a.site_id
     CROSS JOIN LATERAL jsonb_each(a.field_values) AS v
     WHERE a.asset_type_id = ANY($2::uuid[])
     GROUP BY a.asset_type_id, v.key`,
    [personId, typeIds],
  );
  return new Map(
    res.rows.map((r) => [
      `${r.asset_type_id}/${r.key}`,
      { used: r.used, samples: r.samples ?? [] },
    ]),
  );
}

function toField(f: StoredField, usage: Usage | undefined): AssetTypeField {
  const field: AssetTypeField = {
    id: f.id,
    name: f.name,
    kind: f.kind,
    required: f.required,
    usedOn: usage?.used ?? 0,
    samples: [],
  };
  if (f.kind === "number" && f.unit) field.unit = f.unit;
  if (f.kind === "choice")
    field.options = f.options.map((o) => ({
      id: o.id,
      label: o.label,
      removed: o.removedAt !== null,
    }));
  field.samples = (usage?.samples ?? []).map((s) => ({
    code: s.code,
    value: formatAssetValue(field, s.value),
  }));
  return field;
}

type TypeRow = StoredType & { site_count: number; total_count: number };

async function readTypes(
  db: Db,
  personId: string,
  siteId: string,
  organisationId: string,
  filter: { id?: string; archived: boolean },
): Promise<AssetType[]> {
  const res = await db.query<TypeRow>(
    `SELECT t.*,
            (SELECT count(*)::int FROM asset a WHERE a.asset_type_id = t.id
               AND a.deleted_at IS NULL AND a.site_id = $2) AS site_count,
            (SELECT count(*)::int FROM asset a WHERE a.asset_type_id = t.id
               AND a.deleted_at IS NULL) AS total_count
     FROM asset_type t
     WHERE t.organisation_id = $1
       AND ($3::uuid IS NULL OR t.id = $3::uuid)
       AND ($4 OR t.deleted_at IS NULL)
     ORDER BY lower(t.name), t.id`,
    [organisationId, siteId, filter.id ?? null, filter.archived],
  );
  const usage = await readUsage(
    db,
    personId,
    res.rows.map((t) => t.id),
  );
  const names = await actorNames(
    db,
    res.rows.flatMap((t) => t.fields.flatMap((f) => f.removedBy ?? [])),
  );
  return res.rows.map((t) => {
    const fieldOf = (f: StoredField) =>
      toField(f, usage.get(`${t.id}/${f.id}`));
    return {
      id: t.id,
      version: t.version,
      name: t.name,
      starter: t.starter_key !== null,
      drawing: t.drawing,
      archivedAt: t.deleted_at?.toISOString() ?? null,
      updatedAt: t.updated_at.toISOString(),
      siteCount: t.site_count,
      totalCount: t.total_count,
      fields: t.fields.filter((f) => f.removedAt === null).map(fieldOf),
      removedFields: t.fields
        .filter((f) => f.removedAt !== null)
        .map(
          (f): RemovedAssetTypeField => ({
            ...fieldOf(f),
            removedAt: f.removedAt as string,
            removedBy: names.get(f.removedBy ?? "") ?? f.removedBy ?? "",
          }),
        )
        .sort((a, b) => b.removedAt.localeCompare(a.removedAt)),
      defaults: t.defaults,
      defaultPms: t.default_pms,
      frequentCheck: carriesFrequentCheck(t.starter_key),
    };
  });
}

const ACTIVITY_COLUMNS = [
  "name",
  "drawing",
  "defaults",
  "fields",
  "default_pms",
] as const;

function pick(row: Record<string, unknown>, keys: readonly string[]) {
  return Object.fromEntries(keys.map((k) => [k, row[k]]));
}

/** What an update to `fields` did, and the field it did it to. */
function fieldChange(
  before: StoredField[],
  after: StoredField[],
): { action: AssetTypeActivityAction; before: unknown; after: unknown } {
  const old = new Map(before.map((f) => [f.id, f]));
  const added = after.find((f) => !old.has(f.id));
  if (added) return { action: "add-field", before: null, after: added };
  const removed = after.find(
    (f) => f.removedAt !== null && old.get(f.id)?.removedAt === null,
  );
  if (removed)
    return {
      action: "remove-field",
      before: old.get(removed.id),
      after: removed,
    };
  const edited = after.find((f) => !isDeepStrictEqual(f, old.get(f.id)));
  if (edited)
    return { action: "edit-field", before: old.get(edited.id), after: edited };
  const order = (fields: StoredField[]) =>
    fields.filter((f) => f.removedAt === null).map((f) => f.name);
  return { action: "move-field", before: order(before), after: order(after) };
}

/**
 * What an update to `default_pms` did. A move swaps two neighbours; it reads
 * as the one that went up, which is true whichever button was pressed.
 */
export function defaultPmChange(
  before: DefaultPm[],
  after: DefaultPm[],
): { action: AssetTypeActivityAction; before: unknown; after: unknown } {
  const old = new Map(before.map((p) => [p.id, p]));
  const added = after.find((p) => !old.has(p.id));
  if (added) return { action: "add-default-pm", before: null, after: added };
  const kept = new Set(after.map((p) => p.id));
  const removed = before.find((p) => !kept.has(p.id));
  if (removed)
    return { action: "remove-default-pm", before: removed, after: null };
  const edited = after.find((p) => !isDeepStrictEqual(p, old.get(p.id)));
  if (edited)
    return {
      action: "edit-default-pm",
      before: old.get(edited.id),
      after: edited,
    };
  const at = Math.max(
    0,
    after.findIndex((p, i) => p.id !== before[i]?.id),
  );
  const moved = after[at] as DefaultPm;
  const place = { id: moved.id, title: moved.title };
  return {
    action: "move-default-pm",
    before: {
      ...place,
      position: before.findIndex((p) => p.id === moved.id) + 1,
    },
    after: { ...place, position: at + 1 },
  };
}

async function readActivity(db: Db, id: string): Promise<AssetTypeActivity[]> {
  const res = await db.query<{
    id: string;
    action: "create" | "update" | "remove" | "restore";
    before_value: Record<string, unknown> | null;
    after_value: Record<string, unknown>;
    created_at: Date;
    created_by: string;
  }>(
    `SELECT id::text, action, before_value, after_value, created_at, created_by
     FROM audit_entry WHERE table_name = 'asset_type' AND record_id = $1
     ORDER BY id DESC`,
    [id],
  );
  const names = await actorNames(
    db,
    res.rows.map((r) => r.created_by),
  );
  return res.rows.map((r) => {
    const base = {
      id: r.id,
      at: r.created_at.toISOString(),
      actor: names.get(r.created_by) ?? r.created_by,
    };
    const after = r.after_value;
    const before = r.before_value ?? {};
    if (r.action === "create")
      return {
        ...base,
        action: "create",
        before: null,
        after: pick(after, ACTIVITY_COLUMNS),
      };
    if (r.action === "remove" || r.action === "restore")
      return {
        ...base,
        action: r.action === "remove" ? "archive" : "restore",
        before: null,
        after: null,
      };
    const changed = ACTIVITY_COLUMNS.filter(
      (k) => !isDeepStrictEqual(before[k], after[k]),
    );
    if (changed.includes("default_pms"))
      return {
        ...base,
        ...defaultPmChange(
          (before.default_pms ?? []) as DefaultPm[],
          after.default_pms as DefaultPm[],
        ),
      };
    if (changed.includes("fields"))
      return {
        ...base,
        ...fieldChange(
          before.fields as StoredField[],
          after.fields as StoredField[],
        ),
      };
    return {
      ...base,
      action: changed.includes("defaults")
        ? "set-defaults"
        : changed.length > 0
          ? "edit-type"
          : "update",
      before: pick(before, changed),
      after: pick(after, changed),
    };
  });
}

async function readDetail(
  db: Db,
  personId: string,
  siteId: string,
  organisationId: string,
  id: string,
): Promise<AssetTypeDetail | null> {
  const [type] = await readTypes(db, personId, siteId, organisationId, {
    id,
    archived: true,
  });
  if (!type) return null;
  return {
    type,
    activity: await readActivity(db, id),
    mayEdit: mayEditAssetTypes(await rolesAt(db, personId, siteId)),
    defaultPmsChanged: await readDefaultPmsChanged(db, id),
  };
}

/** The last change a person, not Hum or a migration, made to the list. */
async function readDefaultPmsChanged(
  db: Db,
  id: string,
): Promise<AssetTypeDetail["defaultPmsChanged"]> {
  const res = await db.query<{ created_at: Date; created_by: string }>(
    `SELECT created_at, created_by FROM audit_entry
     WHERE table_name = 'asset_type' AND record_id = $1 AND action = 'update'
       AND created_by ~* $2
       AND before_value -> 'default_pms' IS DISTINCT FROM after_value -> 'default_pms'
     ORDER BY id DESC LIMIT 1`,
    [id, UUID.source],
  );
  const row = res.rows[0];
  if (!row) return null;
  const names = await actorNames(db, [row.created_by]);
  return {
    at: row.created_at.toISOString(),
    by: names.get(row.created_by) ?? row.created_by,
  };
}

/** The database rule an asset type write broke, as the API's answer. */
function refusal(err: unknown, assets: number): AssetTypeError | null {
  if (!(err instanceof pg.DatabaseError)) return null;
  if (err.constraint === "asset_type_name_once")
    return { error: "invalid", field: "name", problem: "taken" };
  if (err.code !== "P0001") return null;
  switch (err.message) {
    case "asset_type_kind_locked":
      return { error: "invalid", field: "field.kind", problem: "kind_locked" };
    case "asset_type_in_use":
      return { error: "type_in_use", assets };
    case "asset_type_starter":
      return { error: "starter_locked" };
    case "asset_type_archived":
      return { error: "archived" };
    default:
      return null;
  }
}

/** taken, or taken_archived when the type holding the name is archived. */
async function nameTaken(
  db: Db,
  organisationId: string,
  name: string,
): Promise<AssetTypeError> {
  const res = await db.query<{ archived: boolean }>(
    `SELECT deleted_at IS NOT NULL AS archived FROM asset_type
     WHERE organisation_id = $1 AND lower(name) = lower($2)`,
    [organisationId, name],
  );
  return {
    error: "invalid",
    field: "name",
    problem: res.rows[0]?.archived ? "taken_archived" : "taken",
  };
}

function newField(input: AssetTypeFieldInput): StoredField {
  return {
    id: randomUUID(),
    name: input.name,
    kind: input.kind,
    required: input.required,
    unit: input.unit ?? null,
    options: (input.options ?? []).map((o) => ({
      id: randomUUID(),
      label: o.label,
      removedAt: null,
    })),
    removedAt: null,
    removedBy: null,
  };
}

/**
 * The field as edited: the offered options in the order sent (kept ids keep
 * their saved values), then every option no longer sent, kept as removed.
 */
function editedField(
  current: StoredField,
  input: AssetTypeFieldInput,
  now: string,
): StoredField {
  const sent = input.options ?? [];
  const keptIds = new Set(sent.flatMap((o) => o.id ?? []));
  return {
    ...current,
    name: input.name,
    kind: input.kind,
    required: input.required,
    unit: input.unit ?? null,
    options: [
      ...sent.map((o) => ({
        id: o.id ?? randomUUID(),
        label: o.label,
        removedAt: null,
      })),
      ...current.options
        .filter((o) => !keptIds.has(o.id))
        .map((o) => ({ ...o, removedAt: o.removedAt ?? now })),
    ],
  };
}

async function usedOn(db: Db, typeId: string, fieldId: string) {
  const res = await db.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM asset WHERE asset_type_id = $1 AND field_values ? $2",
    [typeId, fieldId],
  );
  return res.rows[0]?.n ?? 0;
}

async function assetsOf(db: Db, typeId: string) {
  const res = await db.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM asset WHERE asset_type_id = $1",
    [typeId],
  );
  return res.rows[0]?.n ?? 0;
}

/** The columns a command changes, or an error. Runs under the type's row lock. */
async function apply(
  tx: ActorTx,
  current: StoredType,
  command: AssetTypeCommand,
): Promise<Record<string, unknown> | "archive" | "restore" | AssetTypeError> {
  const live = current.fields.filter((f) => f.removedAt === null);
  const liveField = (id: string) => live.find((f) => f.id === id);
  const now = new Date().toISOString();
  switch (command.kind) {
    case "edit-type": {
      const problem = assetTypeNameProblem(command.name);
      if (problem) return { error: "invalid", field: "name", problem };
      if (command.drawing !== null && !isAssetTypeDrawingId(command.drawing))
        return { error: "invalid", field: "drawing", problem: "bad_drawing" };
      return { name: command.name.trim(), drawing: command.drawing };
    }
    case "set-defaults":
      if (command.defaults !== null && !isCriticalityAnswers(command.defaults))
        return { error: "invalid", field: "defaults", problem: "bad_answers" };
      return { defaults: command.defaults };
    case "add-field": {
      const input = normaliseFieldInput(command.field);
      const problem = fieldInputProblem(input, live);
      if (problem) return { error: "invalid", ...problem };
      if (live.length >= MAX_FIELDS)
        return {
          error: "invalid",
          field: "field.name",
          problem: "too_many_fields",
        };
      return { fields: [...current.fields, newField(input)] };
    }
    case "edit-field": {
      const field = liveField(command.fieldId);
      if (!field) return { error: "field_not_found" };
      const input = normaliseFieldInput(command.field);
      const problem = fieldInputProblem(input, live, {
        id: field.id,
        kind: field.kind,
        usedOn: await usedOn(tx.client, current.id, field.id),
        options: toField(field, undefined).options,
      });
      if (problem) return { error: "invalid", ...problem };
      return {
        fields: current.fields.map((f) =>
          f.id === field.id ? editedField(f, input, now) : f,
        ),
      };
    }
    case "move-field": {
      const at = live.findIndex((f) => f.id === command.fieldId);
      if (at < 0) return { error: "field_not_found" };
      const other = live[command.direction === "up" ? at - 1 : at + 1];
      if (!other) return {};
      const moving = live[at] as StoredField;
      return {
        fields: current.fields.map((f) =>
          f.id === moving.id ? other : f.id === other.id ? moving : f,
        ),
      };
    }
    case "remove-field": {
      if (!liveField(command.fieldId)) return { error: "field_not_found" };
      return {
        fields: current.fields.map((f) =>
          f.id === command.fieldId
            ? { ...f, removedAt: now, removedBy: tx.actor }
            : f,
        ),
      };
    }
    case "add-default-pm": {
      const input = normaliseDefaultPmInput(command.pm);
      const [problem] = defaultPmInputProblems(input, current.default_pms);
      if (problem) return { error: "invalid", ...problem };
      if (current.default_pms.length >= MAX_DEFAULT_PMS)
        return {
          error: "invalid",
          field: "pm.title",
          problem: "too_many_default_pms",
        };
      return {
        default_pms: [...current.default_pms, { id: randomUUID(), ...input }],
      };
    }
    case "edit-default-pm": {
      const pm = current.default_pms.find((p) => p.id === command.defaultPmId);
      if (!pm) return { error: "default_pm_not_found" };
      const input = normaliseDefaultPmInput(command.pm);
      const [problem] = defaultPmInputProblems(
        input,
        current.default_pms,
        pm.id,
      );
      if (problem) return { error: "invalid", ...problem };
      return {
        default_pms: current.default_pms.map((p) =>
          p.id === pm.id ? { id: pm.id, ...input } : p,
        ),
      };
    }
    case "move-default-pm": {
      const list = current.default_pms;
      const at = list.findIndex((p) => p.id === command.defaultPmId);
      if (at < 0) return { error: "default_pm_not_found" };
      const to = command.direction === "up" ? at - 1 : at + 1;
      const other = list[to];
      if (!other) return {};
      const moved = [...list];
      moved[to] = list[at] as DefaultPm;
      moved[at] = other;
      return { default_pms: moved };
    }
    case "remove-default-pm":
      if (!current.default_pms.some((p) => p.id === command.defaultPmId))
        return { error: "default_pm_not_found" };
      return {
        default_pms: current.default_pms.filter(
          (p) => p.id !== command.defaultPmId,
        ),
      };
    case "archive": {
      if (current.starter_key !== null) return { error: "starter_locked" };
      const assets = await assetsOf(tx.client, current.id);
      if (assets > 0) return { error: "type_in_use", assets };
      return "archive";
    }
    case "restore":
      return "restore";
  }
}

export function createAssetTypesService({
  pool,
}: {
  pool: Pool;
}): AssetTypesService {
  async function companyEditor(db: Db, personId: string, siteId: string) {
    return mayEditAssetTypes(await rolesAt(db, personId, siteId));
  }

  return {
    async list(personId, siteId, options = {}) {
      const organisationId = await visibleSiteOrganisation(
        pool,
        personId,
        siteId,
      );
      if (!organisationId) return { error: "not_found" };
      return {
        types: await readTypes(pool, personId, siteId, organisationId, {
          archived: options.archived ?? false,
        }),
        mayEdit: await companyEditor(pool, personId, siteId),
      };
    },

    async detail(personId, siteId, id) {
      const organisationId = await visibleSiteOrganisation(
        pool,
        personId,
        siteId,
      );
      if (!organisationId) return { error: "not_found" };
      return (
        (await readDetail(pool, personId, siteId, organisationId, id)) ?? {
          error: "not_found",
        }
      );
    },

    async create(personId, siteId, input) {
      const organisationId = await visibleSiteOrganisation(
        pool,
        personId,
        siteId,
      );
      if (!organisationId) return { error: "not_found" };
      if (!(await companyEditor(pool, personId, siteId)))
        return { error: "role_refused" };
      const problem = assetTypeNameProblem(input.name);
      if (problem) return { error: "invalid", field: "name", problem };
      if (input.drawing !== null && !isAssetTypeDrawingId(input.drawing))
        return { error: "invalid", field: "drawing", problem: "bad_drawing" };
      const name = input.name.trim();
      try {
        return await withActor(
          pool,
          personId,
          async (tx): Promise<AssetTypeDetail | AssetTypeError> => {
            // Only a company-level role changes types (Foundation rule 12).
            await actAs(
              tx,
              await rolesAt(tx.client, personId, null),
              "editAssetTypes",
            );
            let fields: StoredField[] = [];
            if (input.copyFromId !== undefined) {
              const source = await tx.client.query<StoredType>(
                `SELECT * FROM asset_type WHERE id = $1::uuid
                 AND organisation_id = $2 AND deleted_at IS NULL`,
                [input.copyFromId, organisationId],
              );
              const from = source.rows[0];
              if (!from)
                return {
                  error: "invalid",
                  field: "copyFromId",
                  problem: "copy_missing",
                };
              fields = from.fields
                .filter((f) => f.removedAt === null)
                .map((f) =>
                  newField({
                    name: f.name,
                    kind: f.kind,
                    required: f.required,
                    ...(f.unit ? { unit: f.unit } : {}),
                    options: f.options.filter((o) => o.removedAt === null),
                  }),
                );
            }
            const created = await createRecord<StoredType>(tx, "asset_type", {
              organisation_id: organisationId,
              name,
              drawing: input.drawing,
              fields: JSON.stringify(fields),
            });
            return (await readDetail(
              tx.client,
              personId,
              siteId,
              organisationId,
              created.id,
            )) as AssetTypeDetail;
          },
        );
      } catch (err) {
        const refused = refusal(err, 0);
        if (refused?.error === "invalid" && refused.problem === "taken")
          return nameTaken(pool, organisationId, name);
        if (refused) return refused;
        throw err;
      }
    },

    async change(personId, siteId, id, { version, command }) {
      const organisationId = await visibleSiteOrganisation(
        pool,
        personId,
        siteId,
      );
      if (!organisationId) return { error: "not_found" };
      let assets = 0;
      try {
        return await withActor(
          pool,
          personId,
          async (tx): Promise<AssetTypeDetail | AssetTypeError> => {
            const found = await tx.client.query<StoredType>(
              "SELECT * FROM asset_type WHERE id = $1 AND organisation_id = $2 FOR UPDATE",
              [id, organisationId],
            );
            const current = found.rows[0];
            if (!current) return { error: "not_found" };
            if (!(await companyEditor(tx.client, personId, siteId)))
              return { error: "role_refused" };
            await actAs(
              tx,
              await rolesAt(tx.client, personId, null),
              "editAssetTypes",
            );
            const detail = () =>
              readDetail(
                tx.client,
                personId,
                siteId,
                organisationId,
                id,
              ) as Promise<AssetTypeDetail>;
            if (current.version !== version)
              return { error: "version_conflict", current: await detail() };
            const archived = current.deleted_at !== null;
            if (archived !== (command.kind === "restore"))
              return archived ? { error: "archived" } : detail();
            const changes = await apply(tx, current, command);
            if (changes === "archive") {
              assets = await assetsOf(tx.client, id);
              await removeRecord(tx, "asset_type", id);
            } else if (changes === "restore") {
              await restoreRecord(tx, "asset_type", id);
            } else if ("error" in changes) {
              return changes as AssetTypeError;
            } else {
              const changed = Object.entries(changes).filter(
                ([k, v]) =>
                  !isDeepStrictEqual(v, current[k as keyof StoredType]),
              );
              if (changed.length > 0)
                await updateRecord(
                  tx,
                  "asset_type",
                  id,
                  Object.fromEntries(
                    // jsonb goes as JSON text; a null default stays SQL NULL.
                    changed.map(([k, v]) => [
                      k,
                      (k === "fields" ||
                        k === "defaults" ||
                        k === "default_pms") &&
                      v !== null
                        ? JSON.stringify(v)
                        : v,
                    ]),
                  ),
                );
            }
            return detail();
          },
        );
      } catch (err) {
        const refused = refusal(err, assets);
        if (
          refused?.error === "invalid" &&
          refused.problem === "taken" &&
          command.kind === "edit-type"
        )
          return nameTaken(pool, organisationId, command.name.trim());
        if (refused) return refused;
        throw err;
      }
    },
  };
}

function readFieldInput(
  body: unknown,
): AssetTypeFieldInput | Extract<AssetTypeError, { error: "invalid" }> | null {
  if (!isObject(body)) return null;
  const { name, kind, required, unit, options } = body;
  if (!isText(name) || typeof required !== "boolean") return null;
  if (typeof kind !== "string") return null;
  if (!isFieldKind(kind))
    return { error: "invalid", field: "field.kind", problem: "bad_kind" };
  if (unit !== undefined && unit !== null && !isText(unit)) return null;
  if (options !== undefined && !Array.isArray(options)) return null;
  const read = (options ?? []).map((o: unknown) =>
    isObject(o) &&
    isText(o.label) &&
    (o.id === undefined || (typeof o.id === "string" && UUID.test(o.id)))
      ? {
          ...(o.id === undefined ? {} : { id: (o.id as string).toLowerCase() }),
          label: o.label,
        }
      : null,
  );
  if (read.includes(null)) return null;
  return {
    name,
    kind,
    required,
    ...(typeof unit === "string" ? { unit } : {}),
    ...(options === undefined
      ? {}
      : { options: read as NonNullable<AssetTypeFieldInput["options"]> }),
  };
}

function readDefaultPmInput(body: unknown): DefaultPmInput | null {
  if (
    !isObject(body) ||
    !onlyKeys(body, ["title", "interval_days", "lead_days", "steps"])
  )
    return null;
  const { title, interval_days, lead_days, steps } = body;
  const isNumber = (n: unknown): n is number =>
    typeof n === "number" && Number.isFinite(n);
  if (!isText(title) || !isNumber(interval_days) || !isNumber(lead_days))
    return null;
  if (!Array.isArray(steps) || steps.length > 10_000 || !steps.every(isText))
    return null;
  return { title, interval_days, lead_days, steps };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A string Postgres can store, short enough to judge. */
function isText(value: unknown): value is string {
  return (
    typeof value === "string" && value.length <= 10_000 && !value.includes("\0")
  );
}

function onlyKeys(body: Record<string, unknown>, keys: readonly string[]) {
  return Object.keys(body).every((k) => keys.includes(k));
}

/** `POST /api/sites/:siteId/asset-types`. */
export function readCreateAssetType(
  body: unknown,
): CreateAssetType | AssetTypeError {
  const bad = { error: "bad_request" } as const;
  if (!isObject(body) || !onlyKeys(body, ["name", "drawing", "copyFromId"]))
    return bad;
  const { name, drawing, copyFromId } = body;
  if (!isText(name)) return bad;
  if (drawing !== null && drawing !== undefined && typeof drawing !== "string")
    return bad;
  if (copyFromId !== undefined && copyFromId !== null) {
    if (typeof copyFromId !== "string") return bad;
    if (!UUID.test(copyFromId))
      return { error: "invalid", field: "copyFromId", problem: "copy_missing" };
  }
  return {
    name,
    drawing: drawing ?? null,
    ...(typeof copyFromId === "string"
      ? { copyFromId: copyFromId.toLowerCase() }
      : {}),
  };
}

/** `PATCH /api/sites/:siteId/asset-types/:id`: `{ version, command }`. */
export function readAssetTypePatch(
  body: unknown,
): AssetTypePatch | AssetTypeError {
  const bad = { error: "bad_request" } as const;
  if (!isObject(body) || !onlyKeys(body, ["version", "command"])) return bad;
  const { version, command: c } = body;
  if (!Number.isInteger(version) || (version as number) < 1) return bad;
  if (!isObject(c)) return bad;
  const fieldId = () =>
    typeof c.fieldId === "string" && UUID.test(c.fieldId)
      ? c.fieldId.toLowerCase()
      : null;
  const defaultPmId = () =>
    typeof c.defaultPmId === "string" && UUID.test(c.defaultPmId)
      ? c.defaultPmId.toLowerCase()
      : null;
  const v = version as number;
  switch (c.kind) {
    case "edit-type":
      if (!onlyKeys(c, ["kind", "name", "drawing"]) || !isText(c.name))
        return bad;
      if (c.drawing !== null && typeof c.drawing !== "string") return bad;
      return {
        version: v,
        command: { kind: c.kind, name: c.name, drawing: c.drawing },
      };
    case "set-defaults":
      if (!onlyKeys(c, ["kind", "defaults"]) || c.defaults === undefined)
        return bad;
      if (c.defaults !== null && !isCriticalityAnswers(c.defaults))
        return { error: "invalid", field: "defaults", problem: "bad_answers" };
      return { version: v, command: { kind: c.kind, defaults: c.defaults } };
    case "add-field": {
      const field = readFieldInput(c.field);
      if (!onlyKeys(c, ["kind", "field"]) || !field) return bad;
      if ("error" in field) return field;
      return { version: v, command: { kind: c.kind, field } };
    }
    case "edit-field": {
      const field = readFieldInput(c.field);
      const id = fieldId();
      if (!onlyKeys(c, ["kind", "fieldId", "field"]) || !field) return bad;
      if (!id) return { error: "field_not_found" };
      if ("error" in field) return field;
      return { version: v, command: { kind: c.kind, fieldId: id, field } };
    }
    case "move-field": {
      const id = fieldId();
      if (!onlyKeys(c, ["kind", "fieldId", "direction"])) return bad;
      if (c.direction !== "up" && c.direction !== "down") return bad;
      if (!id) return { error: "field_not_found" };
      return {
        version: v,
        command: { kind: c.kind, fieldId: id, direction: c.direction },
      };
    }
    case "remove-field": {
      const id = fieldId();
      if (!onlyKeys(c, ["kind", "fieldId"])) return bad;
      if (!id) return { error: "field_not_found" };
      return { version: v, command: { kind: c.kind, fieldId: id } };
    }
    case "add-default-pm": {
      const pm = readDefaultPmInput(c.pm);
      if (!onlyKeys(c, ["kind", "pm"]) || !pm) return bad;
      return { version: v, command: { kind: c.kind, pm } };
    }
    case "edit-default-pm": {
      const pm = readDefaultPmInput(c.pm);
      const id = defaultPmId();
      if (!onlyKeys(c, ["kind", "defaultPmId", "pm"]) || !pm) return bad;
      if (!id) return { error: "default_pm_not_found" };
      return { version: v, command: { kind: c.kind, defaultPmId: id, pm } };
    }
    case "move-default-pm": {
      const id = defaultPmId();
      if (!onlyKeys(c, ["kind", "defaultPmId", "direction"])) return bad;
      if (c.direction !== "up" && c.direction !== "down") return bad;
      if (!id) return { error: "default_pm_not_found" };
      return {
        version: v,
        command: { kind: c.kind, defaultPmId: id, direction: c.direction },
      };
    }
    case "remove-default-pm": {
      const id = defaultPmId();
      if (!onlyKeys(c, ["kind", "defaultPmId"])) return bad;
      if (!id) return { error: "default_pm_not_found" };
      return { version: v, command: { kind: c.kind, defaultPmId: id } };
    }
    case "archive":
    case "restore":
      if (!onlyKeys(c, ["kind"])) return bad;
      return { version: v, command: { kind: c.kind } };
    default:
      return bad;
  }
}
