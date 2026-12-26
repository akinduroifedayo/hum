import {
  type ActorTx,
  createRecord,
  removeRecord,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import type { ImportError, ImportMapping, SavedMatches } from "@hum/session";
import type { Pool } from "pg";
import { actingRole, rolesAt, siteVisibleTo } from "./access.ts";

const table = "import_matches";
const idPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validName = (name: unknown): name is string =>
  typeof name === "string" &&
  !!name.trim() &&
  [...name.trim()].length <= 200 &&
  !/\p{Cc}/u.test(name);

export async function savedMatches(pool: Pool, site: string) {
  const result = await pool.query<SavedMatches>(
    `SELECT m.id,m.name,m.updated_at,m.headers,m.mapping FROM import_matches m
 JOIN site s ON s.organisation_id=m.organisation_id
 WHERE s.id=$1 AND m.deleted_at IS NULL ORDER BY m.updated_at DESC,m.id`,
    [site],
  );
  return result.rows;
}

export function nameTaken(err: unknown) {
  return (
    err instanceof Error &&
    "constraint" in err &&
    err.constraint === "import_matches_name"
  );
}

export async function saveMatches(
  tx: ActorTx,
  organisation: string,
  save: unknown,
  headers: string[],
  mapping: ImportMapping,
): Promise<ImportError | null> {
  if (
    typeof save !== "object" ||
    !save ||
    !("name" in save) ||
    !validName(save.name)
  )
    return { error: "bad_request" };
  const values = {
    name: save.name.trim(),
    headers: JSON.stringify(headers),
    mapping: JSON.stringify(mapping),
  };
  if ("update" in save) {
    const id = save.update;
    if (typeof id !== "string" || !idPattern.test(id))
      return { error: "bad_request" };
    const found = await tx.client.query(
      `SELECT id FROM import_matches WHERE organisation_id=$1 AND id=$2 AND headers=$3::jsonb
    AND mapping->>'kind'=$4 AND deleted_at IS NULL FOR UPDATE`,
      [organisation, id, values.headers, mapping.kind],
    );
    if (!found.rowCount) return { error: "matches_taken" };
    await updateRecord(tx, table, id, values);
  } else
    await createRecord(tx, table, { organisation_id: organisation, ...values });
  return null;
}

export async function editMatches(
  pool: Pool,
  actor: string,
  site: string,
  body: unknown,
): Promise<ImportError | SavedMatches[]> {
  if (!body || typeof body !== "object" || !("id" in body) || !("name" in body))
    return { error: "bad_request" };
  const { id, name } = body;
  if (
    typeof id !== "string" ||
    !idPattern.test(id) ||
    (name !== null && !validName(name))
  )
    return { error: "bad_request" };
  try {
    const error = await withActor(
      pool,
      actor,
      async (tx): Promise<ImportError | null> => {
        const role = actingRole(
          await rolesAt(tx.client, actor, site),
          "importRecords",
        );
        if (!role) return { error: "role_refused" };
        const found = await tx.client.query(
          `SELECT m.id FROM import_matches m JOIN site s ON s.organisation_id=m.organisation_id
 WHERE s.id=$2 AND ${siteVisibleTo("$1")} AND m.id=$3 AND m.deleted_at IS NULL FOR UPDATE OF m`,
          [actor, site, id],
        );
        if (!found.rowCount) return { error: "not_found" };
        await setAuditContext(tx, { role });
        if (name === null) await removeRecord(tx, table, id);
        else await updateRecord(tx, table, id, { name: name.trim() });
        return null;
      },
    );
    return error ?? savedMatches(pool, site);
  } catch (err) {
    if (nameTaken(err)) return { error: "matches_taken" };
    throw err;
  }
}
