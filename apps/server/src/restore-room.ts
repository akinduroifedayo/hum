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

/**
 * The least that a file of this size needs before its upload, when nothing else
 * is known of it: the upload, a copy no smaller, and the log. Records shrink to
 * a twentieth in a ZIP, so a restore can need far more. `restoreRoom` says how
 * much, once the file is read.
 */
export function leastRoom(size: number, log: LogRules) {
  return stagingRoom(size) + size + Math.min(size, log.most);
}

/**
 * What staging may use of `free`, for `hum_start_restore_upload()`. It takes a
 * file of at most `largest` bytes exactly when `leastRoom` of it is free.
 */
export function stagingFree(free: number, log: LogRules, largest: number) {
  let fits = 0;
  let above = largest + 1;
  while (above - fits > 1) {
    const size = Math.floor((fits + above) / 2);
    if (leastRoom(size, log) <= free) fits = size;
    else above = size;
  }
  return fits && stagingRoom(fits);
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
  return Math.ceil(tables) + TEMPORARY + logRoom(tables * LOG, log);
}
