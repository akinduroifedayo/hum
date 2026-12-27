import {
  type ActorTx,
  createRecord,
  removeRecord,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  companyMapping,
  type ImportError,
  type ImportSourceInfo,
  joinChoices,
  type MatchChoices,
  type SavedMatches,
  type SaveMatches,
  savesNobody,
  updateChoices,
} from "@hum/session";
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
    `SELECT m.id,m.name,m.updated_at,m.version,m.headers,m.mappings,m.split FROM import_matches m
 JOIN site s ON s.organisation_id=m.organisation_id
 WHERE s.id=$1 AND m.deleted_at IS NULL ORDER BY m.updated_at DESC,m.id`,
    [site],
  );
  return result.rows;
}

function nameTaken(err: unknown) {
  return (
    err instanceof Error &&
    "constraint" in err &&
    err.constraint === "import_matches_name"
  );
}

/** Thrown to put the whole import back: its message is the name that was refused. */
export class MatchesTaken extends Error {}

/** Thrown to put the whole import back: its message is the id of the set that isn't as it was read. */
export class MatchesChanged extends Error {}

interface Save {
  name: string;
  update: SaveMatches["update"];
  choices: MatchChoices;
}

/** The sets an import asks to save, holding what it confirmed for their sources, or null when they don't fit it. */
export function readSaves(
  raw: unknown,
  sources: readonly ImportSourceInfo[],
): Save[] | null {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) return null;
  const saves: Save[] = [];
  const seen = new Set<unknown>();
  for (const save of raw) {
    if (typeof save !== "object" || !save) return null;
    const { sources: names, name, update, ...rest } = save;
    if (
      Object.keys(rest).length > 0 ||
      !validName(name) ||
      !Array.isArray(names) ||
      (update !== undefined &&
        (typeof update !== "object" ||
          !update ||
          Object.keys(update).length !== 2 ||
          typeof update.id !== "string" ||
          !idPattern.test(update.id) ||
          !Number.isSafeInteger(update.version)))
    )
      return null;
    let choices: MatchChoices | null = null;
    for (const source of names) {
      const own = sources.filter((s) => s.name === source);
      const mappings = own.flatMap((s) =>
        s.mapping ? companyMapping(s.mapping) : [],
      );
      if (seen.has(source) || !own[0] || mappings.length === 0) return null;
      seen.add(source);
      const { headers, split } = own[0];
      const next = { headers, mappings, ...(split ? { split } : {}) };
      choices = choices ? joinChoices(choices, next) : next;
      if (!choices) return null;
    }
    if (!choices || !savesNobody(choices)) return null;
    saves.push({ name: name.trim(), update, choices });
  }
  return saves;
}

const columnsOf = ({ headers, mappings, split }: MatchChoices) => ({
  headers: JSON.stringify(headers),
  mappings: JSON.stringify(mappings),
  split: split ? JSON.stringify(split) : null,
});

export async function saveMatches(
  tx: ActorTx,
  organisation: string,
  saves: readonly Save[],
): Promise<void> {
  for (const { name, update, choices } of saves) {
    if (!update) {
      const values = { organisation_id: organisation, name };
      await createRecord(tx, table, {
        ...values,
        ...columnsOf(choices),
      }).catch(refuse(name));
      continue;
    }
    const { id, version } = update;
    // The lock waits for another update, then reads the version that one left.
    const found = await tx.client.query<MatchChoices & { version: number }>(
      `SELECT version,headers,mappings,split FROM import_matches
 WHERE organisation_id=$1 AND id=$2 AND headers=$3::jsonb AND deleted_at IS NULL FOR UPDATE`,
      [organisation, id, JSON.stringify(choices.headers)],
    );
    const was = found.rows[0];
    if (!was || was.version !== version)
      throw new MatchesChanged(id.toLowerCase());
    await updateRecord(tx, table, id, {
      name,
      ...columnsOf(updateChoices(was, choices)),
    }).catch(refuse(name));
  }
}

const refuse = (name: string) => (err: unknown) => {
  throw nameTaken(err) ? new MatchesTaken(name) : err;
};

export async function editMatches(
  pool: Pool,
  actor: string,
  site: string,
  body: unknown,
): Promise<ImportError | SavedMatches[]> {
  if (
    !body ||
    typeof body !== "object" ||
    !("id" in body) ||
    !("name" in body) ||
    !("version" in body)
  )
    return { error: "bad_request" };
  const { id, name, version } = body;
  if (
    typeof id !== "string" ||
    !idPattern.test(id) ||
    typeof version !== "number" ||
    !Number.isInteger(version) ||
    version < 1 ||
    version > 2_147_483_647 ||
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
        const found = await tx.client.query<SavedMatches>(
          `SELECT m.id,m.name,m.updated_at,m.version,m.headers,m.mappings,m.split
 FROM import_matches m JOIN site s ON s.organisation_id=m.organisation_id
 WHERE s.id=$2 AND ${siteVisibleTo("$1")} AND m.id=$3 AND m.deleted_at IS NULL FOR UPDATE OF m`,
          [actor, site, id],
        );
        const set = found.rows[0];
        if (set?.version !== version)
          return {
            error: "matches_changed",
            id: id.toLowerCase(),
            set: set ?? null,
          };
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
