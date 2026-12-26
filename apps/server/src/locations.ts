import { isDeepStrictEqual } from "node:util";
import {
  type ActorTx,
  createRecord,
  type RecordFields,
  updateRecord,
  withActor,
} from "@hum/db";
import { recordText } from "@hum/i18n/session";
import {
  codeProblem,
  type LocationChanges,
  type LocationError,
  type LocationRow,
  type LocationsView,
  locationNameProblem,
  type NewLocation,
  normaliseCode,
  TREE_REFUSALS,
  type TreeRefusal,
} from "@hum/session";
import pg, { type Pool, type PoolClient } from "pg";
import {
  actAs,
  type HeldRoles,
  mayDo,
  mayEditLocations,
  rolesAt,
  siteVisibleTo,
} from "./access.ts";
import { agentFieldsFor, agentGrantFieldsFor } from "./agent-fields.ts";

export interface LocationsService {
  list(
    personId: string,
    siteId: string,
    id?: string,
  ): Promise<LocationsView | LocationError>;
  /** `created` is false when a retried request found its own location. */
  create(
    personId: string,
    siteId: string,
    input: NewLocation,
  ): Promise<{ location: LocationRow; created: boolean } | LocationError>;
  update(
    personId: string,
    id: string,
    changes: LocationChanges,
  ): Promise<{ location: LocationRow } | LocationError>;
}

type Db = Pool | PoolClient;

const COLUMNS =
  "l.id, l.site_id, l.parent_id, l.name, l.name_message_key, l.code, l.version, l.updated_at";

type DbRow = Omit<LocationRow, "updated_at"> & {
  updated_at: Date;
  name_message_key: string | null;
};
type Stored = RecordFields & DbRow;

function toRow(row: DbRow): LocationRow {
  return {
    id: row.id,
    site_id: row.site_id,
    parent_id: row.parent_id,
    name: recordText(row.name_message_key, row.name),
    code: row.code,
    version: row.version,
    updated_at: row.updated_at.toISOString(),
  };
}

async function readLocation(db: Db, id: string): Promise<LocationRow> {
  const res = await db.query<DbRow>(
    `SELECT ${COLUMNS} FROM location l WHERE l.id = $1`,
    [id],
  );
  const row = res.rows[0];
  if (!row) throw new Error(`location ${id} is gone`);
  return toRow(row);
}

async function siteVisible(
  db: Db,
  personId: string,
  siteId: string,
): Promise<boolean> {
  const res = await db.query(
    `SELECT 1 FROM site s WHERE s.id = $2::uuid AND ${siteVisibleTo("$1")}`,
    [personId, siteId],
  );
  return (res.rowCount ?? 0) > 0;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A location body: `id` (create only), `name`, `code` (edit only) and `parent_id`, each optional here. */
export function readLocationFields(
  body: unknown,
  keys: readonly string[],
): (LocationChanges & { id?: string }) | LocationError {
  const bad = { error: "bad_request" } as const;
  if (typeof body !== "object" || body === null || Array.isArray(body))
    return bad;
  if ("code" in body && !keys.includes("code"))
    return { error: "invalid", field: "code", problem: "server_assigned" };
  if (Object.keys(body).some((k) => !keys.includes(k))) return bad;
  const { id, name, code, parent_id } = body as Record<string, unknown>;
  const isId = (v: unknown): v is string =>
    typeof v === "string" && UUID.test(v);
  if (id !== undefined && !isId(id)) return bad;
  if (name !== undefined && (typeof name !== "string" || name.includes("\0")))
    return bad;
  if (code !== undefined && (typeof code !== "string" || code.includes("\0")))
    return bad;
  if (parent_id !== undefined && parent_id !== null && !isId(parent_id))
    return bad;
  return {
    ...(id === undefined ? {} : { id: id.toLowerCase() }),
    ...(name === undefined ? {} : { name }),
    ...(code === undefined ? {} : { code }),
    ...(parent_id === undefined
      ? {}
      : { parent_id: parent_id === null ? null : parent_id.toLowerCase() }),
  };
}

/** The tree rule the database trigger refused, when that is what `err` is. */
export function treeRefusal(err: unknown): TreeRefusal | null {
  if (!(err instanceof pg.DatabaseError) || err.code !== "P0001") return null;
  return TREE_REFUSALS.find((refusal) => refusal === err.message) ?? null;
}

function isIdTaken(err: unknown): boolean {
  return err instanceof pg.DatabaseError && err.constraint === "location_pkey";
}

/**
 * A create sent again with the same id: the location this person made with
 * these fields, or id_taken.
 */
async function earlierCreate(
  db: Db,
  personId: string,
  siteId: string,
  fields: { id: string; name: string; parent_id: string | null },
): Promise<{ location: LocationRow; created: false } | LocationError> {
  const res = await db.query<{
    id: string;
    after_value: Record<string, unknown>;
    created_by: string;
  }>(
    `SELECT record_id AS id, after_value, created_by FROM audit_entry
     WHERE table_name = 'location' AND record_id = $1 AND action = 'create'`,
    [fields.id],
  );
  const made = res.rows[0];
  if (
    !made ||
    made.created_by !== personId ||
    !isDeepStrictEqual(
      [
        made.after_value.site_id,
        made.after_value.name,
        made.after_value.parent_id,
      ],
      [siteId, fields.name, fields.parent_id],
    )
  )
    return { error: "id_taken" };
  return { location: await readLocation(db, made.id), created: false };
}

/**
 * Writes a new location in the caller's transaction, its name already
 * checked: a person's create, and an agent's dry run, granted write and
 * confirmed create (#575).
 */
export async function writeNewLocation(
  tx: ActorTx,
  held: HeldRoles,
  siteId: string,
  input: NewLocation,
): Promise<LocationRow> {
  await actAs(tx, held, "editAssetsAndLocations");
  const created = await createRecord<Stored>(tx, "location", {
    ...(input.id ? { id: input.id } : {}),
    site_id: siteId,
    name: input.name.trim(),
    parent_id: input.parent_id,
  });
  return toRow(created);
}

/**
 * Renames, recodes or moves a location as `personId` in the caller's
 * transaction: a person's edit, and an agent's dry run, granted write and
 * confirmed change (#575).
 */
export async function applyLocationUpdate(
  tx: ActorTx,
  personId: string,
  id: string,
  changes: LocationChanges,
): Promise<{ location: LocationRow } | LocationError> {
  // NO KEY UPDATE, not UPDATE: a write under this location holds a key
  // share on it while it waits for the site's tree lock.
  const found = await tx.client.query<DbRow>(
    `SELECT ${COLUMNS} FROM location l JOIN site s ON s.id = l.site_id
     WHERE l.id = $2::uuid AND l.deleted_at IS NULL AND l.undone_at IS NULL AND ${siteVisibleTo("$1")}
     FOR NO KEY UPDATE OF l`,
    [personId, id],
  );
  const current = found.rows[0];
  if (!current) return { error: "not_found" };
  const held = await rolesAt(tx.client, personId, current.site_id);
  if (!mayEditLocations(held)) return { error: "role_refused" };
  await actAs(tx, held, "editAssetsAndLocations");
  const next: Record<string, unknown> = {};
  if (changes.name !== undefined) {
    const problem = locationNameProblem(changes.name);
    if (problem) return { error: "invalid", field: "name", problem };
    if (
      changes.name.trim() !== recordText(current.name_message_key, current.name)
    )
      next.name = changes.name.trim();
  }
  if (changes.code !== undefined) {
    const code = normaliseCode(changes.code);
    const problem = codeProblem("location", code);
    if (problem) return { error: "invalid", field: "code", problem };
    if (code !== current.code) next.code = code;
  }
  if (
    changes.parent_id !== undefined &&
    changes.parent_id !== current.parent_id
  )
    next.parent_id = changes.parent_id;
  if (Object.keys(next).length === 0) return { location: toRow(current) };
  return {
    location: toRow(await updateRecord<Stored>(tx, "location", id, next)),
  };
}

export function createLocationsService({
  pool,
}: {
  pool: Pool;
}): LocationsService {
  /** Runs a write; a tree rule the database refuses becomes its error. */
  async function write<T>(
    personId: string,
    fn: (tx: ActorTx) => Promise<T | LocationError>,
  ): Promise<T | LocationError> {
    try {
      return await withActor(pool, personId, fn);
    } catch (err) {
      const refusal = treeRefusal(err);
      if (refusal) return { error: refusal };
      throw err;
    }
  }

  return {
    async list(personId, siteId, id) {
      if (!(await siteVisible(pool, personId, siteId)))
        return { error: "not_found" };
      const held = await rolesAt(pool, personId, siteId);
      if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };
      const res = await pool.query<DbRow>(
        `SELECT ${COLUMNS} FROM location l
         WHERE l.site_id = $1 AND l.deleted_at IS NULL AND l.undone_at IS NULL AND ($2::uuid IS NULL OR l.id = $2) ORDER BY l.name, l.id`,
        [siteId, id ?? null],
      );
      const ids = res.rows.map((r) => r.id);
      const confirmed = await agentFieldsFor(pool, "location", ids);
      const granted = await agentGrantFieldsFor(pool, "location", ids);
      // A row carries marks only when it has some, as its create answered it.
      const some = <T>(marks: T[] | undefined) =>
        marks && marks.length > 0 ? marks : undefined;
      return {
        locations: res.rows.map((row) => {
          const fields = some(confirmed.get(row.id));
          const grants = some(granted.get(row.id));
          return {
            ...toRow(row),
            ...(fields ? { agent_fields: fields } : {}),
            ...(grants ? { agent_grant_fields: grants } : {}),
          };
        }),
        may_edit: mayEditLocations(held),
      };
    },

    async create(personId, siteId, input) {
      if (!(await siteVisible(pool, personId, siteId)))
        return { error: "not_found" };
      const held = await rolesAt(pool, personId, siteId);
      if (!mayEditLocations(held)) return { error: "role_refused" };
      const problem = locationNameProblem(input.name);
      if (problem) return { error: "invalid", field: "name", problem };
      const fields = { name: input.name.trim(), parent_id: input.parent_id };
      try {
        return await write(personId, async (tx) => ({
          location: await writeNewLocation(tx, held, siteId, input),
          created: true,
        }));
      } catch (err) {
        if (input.id && isIdTaken(err))
          return earlierCreate(pool, personId, siteId, {
            id: input.id,
            ...fields,
          });
        throw err;
      }
    },

    async update(personId, id, changes) {
      return write(personId, (tx) =>
        applyLocationUpdate(tx, personId, id, changes),
      );
    },
  };
}
