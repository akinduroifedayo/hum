import { isDeepStrictEqual } from "node:util";
import { type ActorTx, createRecord, updateRecord, withActor } from "@hum/db";
import {
  type AssetFlagsView,
  type Flag,
  type FlagCommand,
  type FlagError,
  type FlagsView,
  flagCommandAction,
  flagCommandProblem,
  flagNameProblem,
  flagNoteProblem,
  flagNoteValue,
  flagOf,
  flagPhotoProblem,
  isFlagRefusal,
  type NewFlag,
  waitingCount,
} from "@hum/session";
import pg, { type Pool, type PoolClient } from "pg";
import {
  actAs,
  type HeldRoles,
  mayDo,
  rolesAt,
  siteVisibleTo,
} from "./access.ts";
import { emitEvent } from "./events.ts";

/**
 * Equipment flags (#98, Foundation rule 9). The flags API for the web, and
 * `applyFlagCommand`, the one authority for every change after a flag is
 * raised, which sync uses too. Who may see a flag: its raiser, and anyone at
 * the site who may handle flags. The database checks places, links and
 * transitions again, and stamps who handled a flag.
 */
export interface FlagsService {
  list(personId: string, siteId: string): Promise<FlagsView | FlagError>;
  /** `created` is false when a retried request found its own flag. */
  create(
    personId: string,
    siteId: string,
    input: FlagInput,
  ): Promise<{ flag: Flag; created: boolean } | FlagError>;
  command(
    personId: string,
    id: string,
    command: FlagCommand,
    photo?: string | null,
  ): Promise<{ flag: Flag } | FlagError>;
  /** The JPEG bytes, for someone who may see a flag holding it. */
  photo(personId: string, id: string): Promise<{ jpeg: Buffer } | FlagError>;
  /** The current photo when a handler explicitly reads an open flag. */
  nameplatePhoto(
    personId: string,
    siteId: string,
    flagId: string,
  ): Promise<{ photo: string } | { error: "not_found" | "role_refused" }>;
  /**
   * For anyone who reads the asset: the flags added as or attached to it
   * that they may see, and the photos kept on it.
   */
  forAsset(
    personId: string,
    assetId: string,
  ): Promise<AssetFlagsView | FlagError>;
}

/** What the web sends to raise a flag; a photo comes as base64 JPEG. */
export interface FlagInput {
  id?: string;
  name: string;
  location_id: string;
  near_asset_id: string | null;
  note: string | null;
  photo: string | null;
}

export type FlagCommandError = FlagError | { error: "wrong_site" };

type Db = Pool | PoolClient;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Flag columns without the photo's bytes, which live in their own row. */
const FLAG_COLUMNS = `f.id, f.site_id, f.name, f.location_id, f.near_asset_id,
  f.note, f.photo_id, f.status, f.asset_id, f.added_new, f.photo_on_asset,
  f.reason, f.withdrawn, f.created_by AS raised_by, f.raised_by_name,
  f.created_at AS raised_at, f.handled_by, f.handled_by_name, f.handled_role,
  f.handled_at, f.version`;

function toFlag(row: unknown): Flag {
  const flag = flagOf(row);
  if (!flag) throw new Error("equipment_flag row does not read as a flag");
  return flag;
}

function isIdTaken(err: unknown): boolean {
  return (
    err instanceof pg.DatabaseError && err.constraint === "equipment_flag_pkey"
  );
}

/** The rule the database refused, when that is what `err` is. */
function flagRefusal(err: unknown): FlagError | null {
  if (!(err instanceof pg.DatabaseError) || err.code !== "P0001") return null;
  return isFlagRefusal(err.message) ? { error: err.message } : null;
}

/** The SQL condition: the flag is the person's own, or they may handle flags here. */
export function flagVisibleTo(person: string, handles: string): string {
  return `(${handles} OR f.created_by = ${person})`;
}

async function visibleSite(
  db: Db,
  personId: string,
  siteId: string,
): Promise<HeldRoles | null> {
  const res = await db.query(
    `SELECT 1 FROM site s WHERE s.id = $2::uuid AND ${siteVisibleTo("$1")}`,
    [personId, siteId],
  );
  if (res.rowCount === 0) return null;
  const held = await rolesAt(db, personId, siteId);
  return mayDo(held, "readSiteRecords") ? held : null;
}

/**
 * The one authority for a `FlagCommand`, inside the caller's transaction: the
 * API's own, or a sync push's (with `siteId`, the site the phone named). The
 * flag's row lock orders handlers, so the first action to reach Hum stands
 * and a later one is refused `flag_handled`. A refusal comes back before
 * anything is written.
 */
export async function applyFlagCommand(
  tx: ActorTx,
  personId: string,
  id: string,
  command: FlagCommand,
  siteId?: string,
  madeAt: Date | null = null,
): Promise<{ flag: Flag } | FlagCommandError> {
  const found = await tx.client.query<{
    site_id: string;
    created_by: string;
    status: Flag["status"];
    withdrawn: boolean;
    photo_id: string | null;
    asset_id: string | null;
    added_new: boolean;
    photo_on_asset: boolean;
    handled_by: string | null;
  }>(
    `SELECT f.site_id, f.created_by, f.status, f.withdrawn, f.photo_id,
            f.asset_id, f.added_new, f.photo_on_asset, f.handled_by
     FROM equipment_flag f JOIN site s ON s.id = f.site_id
     WHERE f.id = $2::uuid AND ${siteVisibleTo("$1")}
     FOR UPDATE OF f`,
    [personId, id],
  );
  const flag = found.rows[0];
  if (!flag) return { error: "not_found" };
  if (siteId !== undefined && siteId !== flag.site_id)
    return { error: "wrong_site" };
  const held = await rolesAt(tx.client, personId, flag.site_id);
  const own = flag.created_by === personId;
  if (!own && !mayDo(held, "handleEquipmentFlag"))
    return { error: "not_found" };
  const action = flagCommandAction[command.kind];
  if (!mayDo(held, action)) return { error: "role_refused" };
  if ((command.kind === "edit" || command.kind === "withdraw") && !own)
    return { error: "flag_not_raiser" };
  const problem = flagCommandProblem(command);
  if (problem) return { error: "invalid", ...problem };

  if (
    command.kind === "add" &&
    flag.status === "added" &&
    flag.added_new &&
    flag.asset_id === command.asset_id &&
    flag.handled_by === personId &&
    flag.photo_on_asset === (command.keep_photo && flag.photo_id !== null)
  ) {
    return { flag: await readFlag(tx.client, id) };
  }

  if (command.kind === "attach" && command.from === "dismissed") {
    if (flag.withdrawn) return { error: "flag_withdrawn" };
    if (flag.status !== "dismissed") return { error: "flag_not_dismissed" };
  } else if (flag.status !== "waiting") return { error: "flag_handled" };

  if (command.kind === "add" || command.kind === "attach") {
    const asset = await tx.client.query(
      "SELECT 1 FROM asset WHERE id = $1 AND site_id = $2 AND deleted_at IS NULL AND undone_at IS NULL",
      [command.asset_id, flag.site_id],
    );
    if (asset.rowCount === 0) return { error: "flag_asset_missing" };
  }

  await actAs(tx, held, action, { siteId: flag.site_id, madeAt });
  const changes: Record<string, unknown> = (() => {
    switch (command.kind) {
      case "edit": {
        const { name, note, ...links } = command.changes;
        return {
          ...links,
          ...(name === undefined ? {} : { name: name.trim() }),
          ...(note === undefined ? {} : { note: flagNoteValue(note) }),
        };
      }
      case "withdraw":
        return { status: "dismissed", withdrawn: true };
      case "add":
        return {
          status: "added",
          asset_id: command.asset_id,
          added_new: true,
          photo_on_asset: command.keep_photo && flag.photo_id !== null,
        };
      case "attach":
        return {
          status: "added",
          asset_id: command.asset_id,
          added_new: false,
          reason: null,
        };
      case "dismiss":
        return { status: "dismissed", reason: command.reason.trim() };
    }
  })();
  await updateRecord(tx, "equipment_flag", id, changes);
  if (
    command.kind === "add" ||
    command.kind === "attach" ||
    command.kind === "dismiss"
  )
    await emitEvent(tx, {
      kind: "flag_handled",
      siteId: flag.site_id,
      recordId: id,
      payload: { status: String(changes.status) },
    });
  return { flag: await readFlag(tx.client, id) };
}

async function readFlag(db: Db, id: string): Promise<Flag> {
  const res = await db.query(
    `SELECT ${FLAG_COLUMNS} FROM equipment_flag f WHERE f.id = $1`,
    [id],
  );
  return toFlag(res.rows[0]);
}

function fieldProblem(input: FlagInput): FlagError | null {
  const name = flagNameProblem(input.name);
  if (name) return { error: "invalid", field: "name", problem: name };
  const note = flagNoteProblem(input.note);
  if (note) return { error: "invalid", field: "note", problem: note };
  const photo = input.photo === null ? null : flagPhotoProblem(input.photo);
  if (photo) return { error: "invalid", field: "photo", problem: photo };
  return null;
}

export function createFlagsService({ pool }: { pool: Pool }): FlagsService {
  async function write<T>(
    personId: string,
    fn: (tx: ActorTx) => Promise<T>,
  ): Promise<T | FlagError> {
    try {
      return await withActor(pool, personId, fn);
    } catch (err) {
      const refusal = flagRefusal(err);
      if (refusal) return refusal;
      throw err;
    }
  }

  async function savePhoto(
    tx: ActorTx,
    siteId: string,
    jpeg: string,
  ): Promise<string> {
    const made = await createRecord(tx, "equipment_flag_photo", {
      site_id: siteId,
      data: jpeg,
    });
    return made.id;
  }

  /**
   * A create sent again with the same id: the flag this person raised at
   * this site with these fields and photo, as Hum holds it now, or id_taken.
   */
  async function earlierCreate(
    personId: string,
    siteId: string,
    input: FlagInput,
  ): Promise<{ flag: Flag; created: false } | FlagError> {
    const res = await pool.query<{
      after_value: Record<string, unknown>;
      created_by: string;
      photo: string | null;
    }>(
      `SELECT e.after_value, e.created_by, p.data AS photo
       FROM audit_entry e
       LEFT JOIN equipment_flag_photo p
         ON p.id::text = e.after_value ->> 'photo_id'
       WHERE e.table_name = 'equipment_flag' AND e.record_id = $1
         AND e.action = 'create'`,
      [input.id],
    );
    const made = res.rows[0];
    const sent = {
      site_id: siteId,
      name: input.name.trim(),
      location_id: input.location_id,
      near_asset_id: input.near_asset_id,
      note: flagNoteValue(input.note),
    };
    if (
      !made ||
      made.created_by !== personId ||
      made.photo !== input.photo ||
      !isDeepStrictEqual(
        Object.keys(sent).map((k) => made.after_value[k] ?? null),
        Object.values(sent),
      )
    )
      return { error: "id_taken" };
    return { flag: await readFlag(pool, input.id as string), created: false };
  }

  return {
    async list(personId, siteId) {
      const held = await visibleSite(pool, personId, siteId);
      if (!held) return { error: "not_found" };
      const handles = mayDo(held, "handleEquipmentFlag");
      const res = await pool.query(
        `SELECT ${FLAG_COLUMNS} FROM equipment_flag f
         WHERE f.site_id = $1 AND ${flagVisibleTo("$2", "$3")}
         ORDER BY f.created_at DESC, f.id`,
        [siteId, personId, handles],
      );
      const flags = res.rows.map(toFlag);
      return {
        flags,
        waiting_count: handles ? waitingCount(flags) : 0,
        may_flag: mayDo(held, "flagEquipment"),
        may_handle: handles,
      };
    },

    async create(personId, siteId, input) {
      const held = await visibleSite(pool, personId, siteId);
      if (!held) return { error: "not_found" };
      if (!mayDo(held, "flagEquipment")) return { error: "role_refused" };
      const problem = fieldProblem(input);
      if (problem) return problem;
      if (input.id) {
        const taken = await pool.query(
          "SELECT 1 FROM equipment_flag WHERE id = $1",
          [input.id],
        );
        if ((taken.rowCount ?? 0) > 0)
          return earlierCreate(personId, siteId, input);
      }
      try {
        return await write(personId, async (tx) => {
          await actAs(tx, held, "flagEquipment");
          const photoId =
            input.photo === null
              ? null
              : await savePhoto(tx, siteId, input.photo);
          const fields: NewFlag = {
            name: input.name.trim(),
            location_id: input.location_id,
            near_asset_id: input.near_asset_id,
            note: flagNoteValue(input.note),
            photo_id: photoId,
          };
          const made = await createRecord(tx, "equipment_flag", {
            ...(input.id ? { id: input.id } : {}),
            site_id: siteId,
            ...fields,
          });
          await emitEvent(tx, {
            kind: "equipment_flagged",
            siteId,
            recordId: made.id,
          });
          return { flag: await readFlag(tx.client, made.id), created: true };
        });
      } catch (err) {
        // The same create raced in twice: the loser rolled back, its photo
        // with it, and answers with the flag that won.
        if (input.id && isIdTaken(err))
          return earlierCreate(personId, siteId, input);
        throw err;
      }
    },

    async command(personId, id, command, photo = null) {
      if (photo !== null) {
        if (command.kind !== "edit" || "photo_id" in command.changes)
          return { error: "bad_request" };
        const problem = flagPhotoProblem(photo);
        if (problem) return { error: "invalid", field: "photo", problem };
      }
      const result = await write(personId, async (tx) => {
        let sent = command;
        if (photo !== null && command.kind === "edit") {
          const site = await tx.client.query<{ site_id: string }>(
            "SELECT site_id FROM equipment_flag WHERE id = $1",
            [id],
          );
          const siteId = site.rows[0]?.site_id;
          if (!siteId) return { error: "not_found" as const };
          const photoId = await savePhoto(tx, siteId, photo);
          sent = {
            kind: "edit",
            changes: { ...command.changes, photo_id: photoId },
          };
        }
        const applied = await applyFlagCommand(tx, personId, id, sent);
        // A refusal must leave nothing behind, a new photo included.
        if ("error" in applied) throw new Refused(applied);
        return applied;
      }).catch((err) => {
        if (err instanceof Refused) return err.refusal;
        throw err;
      });
      if ("error" in result && result.error === "wrong_site")
        return { error: "not_found" };
      return result as { flag: Flag } | FlagError;
    },

    async photo(personId, id) {
      const res = await pool.query<{ data: string; site_id: string }>(
        `SELECT p.data, p.site_id FROM equipment_flag_photo p
         JOIN site s ON s.id = p.site_id
         WHERE p.id = $2::uuid AND ${siteVisibleTo("$1")}`,
        [personId, id],
      );
      const photo = res.rows[0];
      if (!photo) return { error: "not_found" };
      const held = await rolesAt(pool, personId, photo.site_id);
      if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };
      // Its taker, a handler, or anyone who reads the asset it was kept on.
      const allowed = await pool.query(
        `SELECT 1 FROM equipment_flag_photo p
         WHERE p.id = $1 AND (p.created_by = $2 OR $3
           OR EXISTS (SELECT 1 FROM equipment_flag f
                      WHERE f.photo_id = p.id AND f.photo_on_asset
                        AND f.status = 'added'))`,
        [id, personId, mayDo(held, "handleEquipmentFlag")],
      );
      if (allowed.rowCount === 0) return { error: "not_found" };
      return { jpeg: Buffer.from(photo.data, "base64") };
    },

    async nameplatePhoto(personId, siteId, flagId) {
      const held = await visibleSite(pool, personId, siteId);
      if (!held) return { error: "not_found" };
      if (!mayDo(held, "handleEquipmentFlag")) return { error: "role_refused" };
      const res = await pool.query<{ data: string }>(
        `SELECT p.data FROM equipment_flag f
         JOIN equipment_flag_photo p ON p.id = f.photo_id AND p.site_id = f.site_id
         WHERE f.id = $1 AND f.site_id = $2
           AND f.status = 'waiting' AND NOT f.withdrawn`,
        [flagId, siteId],
      );
      const row = res.rows[0];
      return row ? { photo: row.data } : { error: "not_found" };
    },

    async forAsset(personId, assetId) {
      const res = await pool.query<{ site_id: string }>(
        `SELECT a.site_id FROM asset a JOIN site s ON s.id = a.site_id
         WHERE a.id = $2::uuid AND a.deleted_at IS NULL AND a.undone_at IS NULL
           AND ${siteVisibleTo("$1")}`,
        [personId, assetId],
      );
      const site = res.rows[0]?.site_id;
      const held = site ? await visibleSite(pool, personId, site) : null;
      if (!held) return { error: "not_found" };
      // A flag's details stay with its raiser and handlers, even once added
      // (rule 9); a photo kept on the asset is the asset's, for every reader.
      const flags = await pool.query(
        `SELECT ${FLAG_COLUMNS} FROM equipment_flag f
         WHERE f.asset_id = $1 AND f.status = 'added'
           AND ${flagVisibleTo("$2", "$3")}
         ORDER BY f.handled_at, f.id`,
        [assetId, personId, mayDo(held, "handleEquipmentFlag")],
      );
      const kept = await pool.query<{ photo_id: string }>(
        `SELECT f.photo_id FROM equipment_flag f
         WHERE f.asset_id = $1 AND f.status = 'added' AND f.photo_on_asset
           AND f.photo_id IS NOT NULL
         ORDER BY f.handled_at, f.id`,
        [assetId],
      );
      return {
        flags: flags.rows.map(toFlag),
        kept_photos: kept.rows.map((r) => r.photo_id),
      };
    },
  };
}

class Refused extends Error {
  readonly refusal: FlagCommandError;
  constructor(refusal: FlagCommandError) {
    super(refusal.error);
    this.refusal = refusal;
  }
}

const CREATE_KEYS = [
  "id",
  "name",
  "location_id",
  "near_asset_id",
  "note",
  "photo",
];

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const optionalId = (v: unknown): v is string | null | undefined =>
  v === undefined || v === null || (typeof v === "string" && UUID.test(v));
const optionalText = (v: unknown): v is string | null | undefined =>
  v === undefined || v === null || (typeof v === "string" && !v.includes("\0"));

/** A flag the web raises, or bad_request. */
export function readNewFlag(body: unknown): FlagInput | FlagError {
  if (
    !isObject(body) ||
    Object.keys(body).some((k) => !CREATE_KEYS.includes(k))
  )
    return { error: "bad_request" };
  const { id, name, location_id, near_asset_id, note, photo } = body;
  if (
    !optionalId(id) ||
    typeof name !== "string" ||
    name.includes("\0") ||
    typeof location_id !== "string" ||
    !UUID.test(location_id) ||
    !optionalId(near_asset_id) ||
    !optionalText(note) ||
    !optionalText(photo)
  )
    return { error: "bad_request" };
  return {
    ...(id ? { id: id.toLowerCase() } : {}),
    name,
    location_id: location_id.toLowerCase(),
    near_asset_id: near_asset_id ? near_asset_id.toLowerCase() : null,
    note: note ?? null,
    photo: photo ?? null,
  };
}
