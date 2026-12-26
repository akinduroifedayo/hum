import { stat, statfs } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { getHeapStatistics } from "node:v8";
import { migrationFiles } from "@hum/db";
import type { Pool } from "pg";
import type { HumBuild } from "./restore-manifest.ts";
import type { RestoreLimits } from "./restore-reader.ts";
import { type LogRules, logRoom } from "./restore-room.ts";

/**
 * The server and the owner's process both take these, so that one doesn't
 * refuse what the other checked: they run from one image on one machine.
 *
 * A ZIP's names stay in memory while it is read, some 9 KB for each file, and
 * so do the rows that belong together, some 1 KB each. A photo has two or three.
 * More than the memory holds would end the process instead of the check.
 */
const heap = getHeapStatistics().heap_size_limit;
const entries = Math.floor(heap / 16_000);
export const RESTORE_LIMITS: RestoreLimits = {
  expandedBytes: 100_000_000_000,
  // `about.json` has some 300 bytes for each file.
  metadataBytes: Math.floor(heap / 32),
  entries,
  indexedRows: 4 * entries,
  lineBytes: 16 * 1024 ** 2,
};

export const restoreBuild = (): HumBuild => ({
  // The exporter's own word for a build that isn't a release (full-exports.ts).
  version: process.env.HUM_VERSION || "0.0.0",
  migrations: migrationFiles(),
});

/** A setting that isn't one. The message is for the person who runs Hum. */
export class RestoreConfigError extends Error {}

export interface DiskSettings {
  /** A folder on the database's disk, which only shows how much is free. */
  folder?: string;
  /** The most that the database and its log may take, in bytes. */
  limit?: number;
}

const UNITS = { MB: 1e6, GB: 1e9, TB: 1e12 };

export async function restoreDiskSettings(
  env: Readonly<Record<string, string | undefined>>,
): Promise<DiskSettings> {
  const settings: DiskSettings = {};
  const folder = env.HUM_RESTORE_DISK?.trim();
  if (folder) {
    const there = await stat(folder).catch(() => undefined);
    if (!isAbsolute(folder) || !there?.isDirectory())
      throw new RestoreConfigError(
        "HUM_RESTORE_DISK must be the absolute path of a folder that exists, on the database's disk",
      );
    settings.folder = folder;
  }
  const limit = env.HUM_RESTORE_DATABASE_LIMIT?.trim();
  if (limit) {
    const [, number, unit] =
      /^([1-9][0-9]{0,5}) ?(MB|GB|TB)$/.exec(limit) ?? [];
    if (!number || !unit)
      throw new RestoreConfigError(
        "HUM_RESTORE_DATABASE_LIMIT must be a whole number of MB, GB or TB, such as 80GB",
      );
    settings.limit = Number(number) * UNITS[unit as keyof typeof UNITS];
  }
  return settings;
}

export interface DatabaseDisk {
  /** Asked while first run waits, so it is two short queries and a look at the disk. */
  look(): Promise<{ free: number; log: LogRules }>;
}

/**
 * The room on the database's disk, or null when nobody can say. The folder
 * counts only if it is on the device that whoever made the cluster found its
 * files and its log on, and wrote down as `hum.restore_disk`
 * (`deploy/self-host/compose.yml`, `scripts/dev.mjs`). A container's own disk
 * says nothing about the database's.
 */
export async function databaseDisk(
  db: Pool,
  { folder, limit }: DiskSettings,
): Promise<DatabaseDisk | null> {
  async function measured(log: LogRules, device: string | null) {
    if (!folder || !device) return null;
    const { dev } = await stat(folder, { bigint: true });
    if (String(dev) !== device) return null;
    const { bavail, bsize } = await statfs(folder);
    const free = bavail * bsize;
    if (log.keepsAll) return free;
    // The log that is there already is used again, not added to.
    const { rows } = await db.query<{ size: number }>(
      "SELECT coalesce(sum(size), 0)::float8 AS size FROM pg_ls_waldir()",
    );
    return free + Math.min(rows[0]?.size ?? 0, logRoom(Infinity, log));
  }

  async function look() {
    const { rows } = await db.query<{
      most: number;
      kept: number;
      slot_most: number | null;
      slots: boolean;
      archives: boolean;
      device: string | null;
      size: number;
    }>(
      `SELECT pg_size_bytes(current_setting('max_wal_size'))::float8 AS most,
         pg_size_bytes(current_setting('wal_keep_size'))::float8 AS kept,
         CASE WHEN current_setting('max_slot_wal_keep_size') <> '-1'
           THEN pg_size_bytes(current_setting('max_slot_wal_keep_size'))::float8 END AS slot_most,
         EXISTS (SELECT FROM pg_replication_slots) AS slots,
         current_setting('archive_mode') <> 'off' AS archives,
         nullif(current_setting('hum.restore_disk', true), '') AS device,
         pg_database_size(current_database())::float8 AS size`,
    );
    const [now] = rows;
    if (!now) throw new Error("no answer about the database's disk");
    const log: LogRules = {
      most: now.most,
      kept: Math.max(now.kept, now.slots ? (now.slot_most ?? 0) : 0),
      keepsAll: now.archives || (now.slots && now.slot_most === null),
    };
    const found = [
      await measured(log, now.device),
      limit === undefined ? null : limit - now.size,
    ].filter((free) => free !== null);
    return found.length
      ? { free: Math.max(0, Math.floor(Math.min(...found))), log }
      : null;
  }

  if (!(await look())) return null;
  return {
    async look() {
      const now = await look();
      if (!now) throw new Error("the database's disk is no longer known");
      return now;
    },
  };
}

export const NO_DISK =
  // i18n-ignore: a log line for whoever runs the server
  "Restore from an export is off: Hum can't tell how much room the database's disk has. README.md, \"Restore from an export at first run\", says how to set it.";
