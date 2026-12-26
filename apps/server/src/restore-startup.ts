import pg from "pg";
import {
  type DatabaseDisk,
  RESTORE_LIMITS,
  restoreBuild,
} from "./restore-config.ts";
import { createRestoreJobs } from "./restore-orders.ts";
import { leastRoom, stagingFree, stagingRoom } from "./restore-room.ts";
import { createRestoreSetup, type RestoreSetup } from "./restore-setup.ts";
import { createRestoreUploads } from "./restore-upload.ts";

/** A ZIP that holds as much as `expandedBytes`, with nothing made smaller. */
const LARGEST = RESTORE_LIMITS.expandedBytes;

/**
 * Takes no new upload while nobody could carry the restore out. A browser whose
 * upload is under way goes on: the owner's process may be back before its end.
 */
export function whileAvailable(
  setup: RestoreSetup,
  available: () => Promise<boolean>,
): RestoreSetup {
  const unavailable = {
    ok: false,
    refusal: { error: "unavailable" },
  } as const;
  return {
    ...setup,
    async prepare(token) {
      const result = await setup.prepare(token);
      const fresh = result.ok && result.token !== token;
      return fresh && !(await available()) ? unavailable : result;
    },
    async start(token, size) {
      const held = await setup.upload(token);
      const fresh = !held.ok && held.refusal.error === "unknown";
      return fresh && !(await available())
        ? unavailable
        : setup.start(token, size);
    },
  };
}

/**
 * First run's restore in the server's process, through the app's login. Its few
 * connections are its own: a restore can make everything else in Hum wait, and
 * its progress must still be read.
 */
export function startRestoreSetup(databaseUrl: string, disk: DatabaseDisk) {
  const pool = new pg.Pool({
    connectionString: databaseUrl,
    connectionTimeoutMillis: 2000,
    max: 4,
  });
  pool.on("error", (err) => console.error("postgres pool error:", err.message));
  const uploads = createRestoreUploads({
    pool,
    limits: {
      // The disk decides first. This leaves one more file for deleted parts.
      quotaBytes: 2 * stagingRoom(LARGEST),
      async freeBytes() {
        const { free, log } = await disk.look();
        return stagingFree(free, log, LARGEST);
      },
      uploads: 100,
      partBytes: 1024 ** 2,
    },
  });
  const jobs = createRestoreJobs(pool);
  const setup = createRestoreSetup({
    pool,
    uploads,
    jobs,
    build: restoreBuild(),
    limits: RESTORE_LIMITS,
    async room(size) {
      const { free, log } = await disk.look();
      return {
        needed: leastRoom(size, log),
        free: Math.min(free, leastRoom(LARGEST, log)),
      };
    },
  });
  return {
    setup: whileAvailable(setup, jobs.available),
    sweep: uploads.sweep,
    close: () => pool.end(),
  };
}
