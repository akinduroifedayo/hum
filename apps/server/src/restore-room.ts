import type { RestoreManifest } from "./restore-manifest.ts";

/**
 * What a restore takes of the database's disk, in bytes. These are estimates.
 * The factors sit above what was measured on invented exports, which
 * `restore-room.test.ts` lists, and PostgreSQL promises none of them.
 */

const MB = 1_000_000;
/** The empty tables of the new schema, beside the old ones: 15 MB measured. */
const EMPTY_SCHEMA = 32 * MB;
/** Rows on their way in: twice the longest line was measured. */
const TEMPORARY = 64 * MB;
/** Of a stored file's bytes, with pages and index: 1.05 measured. */
const STORED = 1.1;
/** A flag's photo is kept as base64 text: 1.38 measured. */
const FLAG_PHOTO = 1.45;
/**
 * Of the bytes of `records/*.jsonl`, with indexes: 0.71 to 0.76 measured, and
 * 1.06 for events that the restore marks as sent, which writes each row twice.
 */
const RECORDS = 1.5;
/** Log written for each byte that the tables grow: 1.04 to 1.58 measured. */
const LOG = 1.6;
/** PostgreSQL may pass max_wal_size for a while: 1.18 times measured. */
const LOG_OVERSHOOT = 1.5;
/** Log written for each byte uploaded: 1.071 measured. */
const UPLOAD_LOG = 1.1;
/** The log grows by whole files of 16 MiB, and the next one is made early. */
const LOG_FILES = 32 * 1024 ** 2;

/** Room for Hum's database, in bytes. */
export interface Room {
  /** On its disk, or left of `limit`. Never the log that is on the disk already. */
  free: number;
  /** The most that the database and its log may take, where someone said so. */
  limit?: number;
}

/** How much of its write-ahead log this server keeps. */
export interface LogRules {
  /** `max_wal_size`. */
  most: number;
  /** Kept besides, for standbys: `wal_keep_size`, and a slot's own limit. */
  kept: number;
  /** Archiving, or a slot without a limit, can keep all that is written. */
  keepsAll: boolean;
}

/** The log on the disk at once, for this much written. */
export function logRoom(written: number, { most, kept, keepsAll }: LogRules) {
  return Math.ceil(
    keepsAll ? written : Math.min(written, most * LOG_OVERSHOOT + kept),
  );
}

/** `restore_staging.room()` in 0180: what an upload of this size takes. */
export function stagingRoom(size: number) {
  return size + Math.ceil(size / 16) + 1048576;
}

/** What the tables take on their way in, with their log. */
const loadRoom = (tables: number, log: LogRules) =>
  Math.ceil(tables) + TEMPORARY + logRoom(tables * LOG, log);

/**
 * The least that a file of this size needs before its upload: the upload, and
 * what `restoreRoom` asks for the cheapest thing it can hold. That is photos
 * and little else, since records shrink to a twentieth in a ZIP. On a disk the
 * log that the upload leaves counts as well: nobody can tell it from other use
 * afterwards. A limit has only one log to hold, whoever wrote it.
 */
export function leastRoom(size: number, log: LogRules, limit?: number) {
  const left =
    limit === undefined ? logRoom(size * UPLOAD_LOG + LOG_FILES, log) : 0;
  return stagingRoom(size) + left + loadRoom(EMPTY_SCHEMA + size * STORED, log);
}

/**
 * What staging may use, for `hum_start_restore_upload()`. It takes a file of at
 * most `largest` bytes exactly when each room has `leastRoom` of it free.
 */
export function stagingFree(
  rooms: readonly Room[],
  log: LogRules,
  largest: number,
) {
  let fits = 0;
  let above = largest + 1;
  while (above - fits > 1) {
    const size = Math.floor((fits + above) / 2);
    if (rooms.every((r) => leastRoom(size, log, r.limit) <= r.free))
      fits = size;
    else above = size;
  }
  return fits && stagingRoom(fits);
}

/**
 * The room that is shortest of what it `needs`. A limit is told whole, with
 * what the database takes already: the number needed is one to set it to.
 */
export function shortest(
  rooms: readonly Room[],
  needs: (room: Room) => number,
): { needed: number; free: number } {
  const [first] = rooms
    .map((room) => ({ ...room, needed: needs(room) }))
    .sort((a, b) => a.free - a.needed - (b.free - b.needed));
  if (!first) throw new Error("no room to look at");
  const { needed, free, limit = free } = first;
  return { needed: needed + limit - free, free: limit };
}

/**
 * What the restore of a checked package needs beside its stored file, which
 * stays until the restore is in. The CSV copies are never loaded. Other
 * uploads can't grow while a restore has its file.
 */
export function restoreRoom({ files }: RestoreManifest, log: LogRules) {
  let tables = EMPTY_SCHEMA;
  for (const { path, bytes, record } of files)
    if (record)
      tables +=
        bytes * (record.type === "equipment_flag_photo" ? FLAG_PHOTO : STORED);
    else if (path.startsWith("records/")) tables += bytes * RECORDS;
  return loadRoom(tables, log);
}
