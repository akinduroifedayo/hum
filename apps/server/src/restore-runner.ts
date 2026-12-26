import { setTimeout as sleep } from "node:timers/promises";
import { MIGRATE_LOCK } from "@hum/db";
import { FULL_EXPORT_GROUPS, type FullExportGroup } from "@hum/session";
import pg from "pg";
import { SETUP_LOCK } from "./auth.ts";
import { EXPORT_RECORDS } from "./full-export-records.ts";
import type { RestoreJobProgress } from "./restore-jobs.ts";
import {
  loadRestore,
  RestoreCommitUnknown,
  type RestoreInput,
} from "./restore-load.ts";
import type { HumBuild, RestoreManifest } from "./restore-manifest.ts";
import {
  checkRestore,
  type RestoreLimits,
  type RestoreSource,
} from "./restore-reader.ts";
import {
  claimedUploadSource,
  finishClaimedUpload,
  releaseClaimedUpload,
  UploadUnavailable,
} from "./restore-upload.ts";

/** Held by the one runner that may restore. Others wait for it. */
const RUNNER_LOCK = 6_400_199;
/** `restore_staging.runner_alive()` in 0199 looks for this one. */
const TAKES_ORDERS = 6_400_200;
/** One each for the restore, the parts of the file and the progress. */
export const RUNNER_CONNECTIONS = 3;
const PROGRESS_EVERY_MS = 500;
/** Loads for one order, when another connection's write was in the way. */
const LOADS = 4;
const LOAD_AGAIN_MS = 1000;

type Checked = RestoreInput["check"];
type Stopped = Pick<
  Extract<RestoreJobProgress, { state: "stopped" }>,
  "reason" | "neededBytes"
>;
interface Job {
  restore_id: string;
  upload_id: string;
  claim_id: string;
  person_id: string;
  password_hash: string;
}

/** Only kinds and codes: a message could quote the export or the order. */
function report(what: string, err: unknown) {
  const { name, code } = err as { name?: string; code?: string };
  console.error(what, name, code ?? "");
}

/**
 * Counts the records and files handed to the restore, which writes them in
 * batches, and keeps the count where the app can read it.
 */
function meter(owner: pg.Pool, restoreId: string, check: Checked) {
  const { records, files, organisation } = check.manifest;
  const groupOf = (table: string) => EXPORT_RECORDS[table]?.group;
  const groups = new Map(
    FULL_EXPORT_GROUPS.map((name) => [name, { completed: 0, total: 0 }]),
  );
  const all = { completed: 0, total: 0 };
  const add = (
    group: FullExportGroup | null | undefined,
    what: "completed" | "total",
    n = 1,
  ) => {
    all[what] += n;
    const its = group && groups.get(group);
    if (its) its[what] += n;
  };
  // The `files` group counts stored files, and not the records about them.
  const ofRecord = (table: string) => {
    const group = groupOf(table);
    return group === "files" ? null : group;
  };
  for (const [table, { count }] of Object.entries(records))
    add(ofRecord(table), "total", count);
  add("files", "total", files.filter((f) => f.record).length);

  let writing: Promise<void> | undefined;
  let written = 0;
  let closing: Promise<void> | undefined;
  function write() {
    written = Date.now();
    const progress = {
      ...all,
      groups: Array.from(groups, ([name, its]) => ({ name, ...its })),
    };
    writing = owner
      .query(
        // A load that began again never shows less than the one before it.
        `UPDATE restore_staging.job SET organisation = $2, progress = $3
         WHERE restore_id = $1 AND state = 'running'
           AND coalesce((progress ->> 'completed')::bigint, 0) <= ($3::jsonb ->> 'completed')::bigint`,
        [restoreId, organisation.name, progress],
      )
      .then(
        () => {},
        (err) => report("restore progress not kept:", err),
      )
      .finally(() => {
        writing = undefined;
      });
    return writing;
  }
  function moved(group: FullExportGroup | null | undefined) {
    add(group, "completed");
    if (!closing && !writing && Date.now() - written >= PROGRESS_EVERY_MS)
      write();
  }

  return {
    write,
    /**
     * Keeps the last count, then no more. The restore's own transaction locks
     * the job when it ends, and a count written on another connection after
     * that would wait for it, and it for the count, for ever.
     */
    close() {
      closing ??= (async () => {
        await writing;
        await write();
      })();
      return closing;
    },
    check: {
      ...check,
      replay(consumer) {
        let left = 0;
        let path: string | undefined;
        return check.replay({
          async record(table, line) {
            await consumer.record(table, line);
            moved(ofRecord(table));
          },
          async file(file, chunk) {
            await consumer.file(file, chunk);
            if (path !== file.path) left = file.bytes;
            path = file.path;
            left -= chunk.length;
            if (chunk.length && left === 0) moved("files");
          },
        });
      },
    } satisfies Checked,
  };
}

/**
 * Ends every order an earlier runner left, waiting or half done: its browser
 * may have read that it stopped, so only a new order starts it again. The two
 * locks wait for a restore whose COMMIT got no answer, and for an order that is
 * being made. What is under way after them isn't in, and won't be.
 */
async function settle(client: pg.PoolClient) {
  await client.query("BEGIN");
  for (const key of [MIGRATE_LOCK, SETUP_LOCK])
    await client.query("SELECT pg_advisory_xact_lock($1)", [key]);
  const { rows } = await client.query<Job>(
    "SELECT restore_id, claim_id FROM restore_staging.job WHERE state IN ('queued', 'running')",
  );
  for (const job of rows) await end(client, job, { reason: "interrupted" });
  await client.query("COMMIT");
}

/** Gives the file back and says why, together. On an error the client must go. */
async function stop(client: pg.PoolClient, job: Job, stopped: Stopped) {
  await client.query("BEGIN");
  await end(client, job, stopped);
  await client.query("COMMIT");
}

async function end(
  client: pg.PoolClient,
  job: Pick<Job, "restore_id" | "claim_id">,
  { reason, neededBytes }: Stopped,
) {
  await releaseClaimedUpload(client, job.claim_id);
  await client.query(
    `UPDATE restore_staging.job
     SET state = 'stopped', reason = $2, needed_bytes = $3,
       password_hash = NULL, organisation = NULL, progress = NULL
     WHERE restore_id = $1 AND state IN ('queued', 'running')`,
    [job.restore_id, reason, neededBytes ?? null],
  );
}

async function complete(client: pg.PoolClient, job: Job) {
  await finishClaimedUpload(client, job.claim_id);
  await client.query("DELETE FROM restore_staging.job WHERE restore_id <> $1", [
    job.restore_id,
  ]);
  const { rowCount } = await client.query(
    `UPDATE restore_staging.job
     SET state = 'complete', completed_at = clock_timestamp(), organisation = NULL, progress = NULL
     WHERE restore_id = $1 AND state = 'running'`,
    [job.restore_id],
  );
  if (rowCount !== 1) throw new UploadUnavailable("unknown");
}

export type RestoreRunner = ReturnType<typeof createRestoreRunner>;

/**
 * Carries out the restores that `createRestoreJobs` orders. It belongs in a
 * process of its own that holds the owner's connection, listens on no port and
 * starts after the migrations. Two of them are safe: one waits for the other.
 */
export function createRestoreRunner({
  owner,
  build,
  limits,
  room,
  pollMs = 1000,
}: {
  /** At least `RUNNER_CONNECTIONS`. Give it an `error` listener, as every pool. */
  owner: pg.Pool;
  build: HumBuild;
  limits: RestoreLimits;
  /**
   * What the restore needs beside its stored file, and what is free. Asked
   * just before the restore, once the check has read what the file holds.
   */
  room?(manifest: RestoreManifest): Promise<{ needed: number; free: number }>;
  pollMs?: number;
}) {
  if ((owner.options.max ?? 10) < RUNNER_CONNECTIONS)
    throw new Error(`a restore needs ${RUNNER_CONNECTIONS} connections`);

  async function take(client: pg.PoolClient): Promise<Job | undefined> {
    const { rows } = await client.query<Job>(
      `WITH next AS (
         SELECT restore_id, password_hash FROM restore_staging.job
         WHERE state = 'queued' FOR UPDATE)
       UPDATE restore_staging.job j SET state = 'running', password_hash = NULL
       FROM next WHERE j.restore_id = next.restore_id
       RETURNING j.restore_id, j.upload_id, j.claim_id, j.person_id, next.password_hash`,
    );
    return rows[0];
  }

  /** Null when the restore is in. It checks all that the app checked again. */
  async function restore(
    client: pg.PoolClient,
    job: Job,
    signal?: AbortSignal,
  ): Promise<Stopped | null> {
    let needed: number | undefined;
    try {
      const upload = await claimedUploadSource(owner, job.claim_id);
      if ((await upload.identity()) !== job.upload_id)
        throw new UploadUnavailable("unknown");
      const source: RestoreSource = {
        ...upload,
        read(offset, length) {
          signal?.throwIfAborted();
          return upload.read(offset, length);
        },
      };
      const check = await checkRestore(source, build, limits);
      if (!check.ok) {
        console.error("restore refused:", check.failure.kind);
        return { reason: "failed" };
      }
      if (room) {
        const found = await room(check.manifest);
        needed = found.needed;
        if (needed > found.free)
          return { reason: "no_room", neededBytes: needed };
      }
      for (let load = 1; ; load++) {
        const progress = meter(owner, job.restore_id, check);
        await progress.write();
        const result = await loadRestore({
          client,
          check: progress.check,
          admin: { personId: job.person_id, passwordHash: job.password_hash },
          restoreId: job.restore_id,
          signal,
          async onProgress(step) {
            if (step === "migrate") await progress.close();
          },
          async beforeCommit(c) {
            await progress.close();
            await complete(c, job);
          },
        });
        if (result.ok) return null;
        const { kind } = result.failure;
        console.error("restore refused:", kind);
        // Someone else's write passes, and nothing is wrong with the file.
        if (kind !== "busy") return { reason: "failed" };
        if (load === LOADS) return { reason: "interrupted" };
        await sleep(LOAD_AGAIN_MS, undefined, { signal });
      }
    } catch (err) {
      if (err instanceof RestoreCommitUnknown) throw err;
      report("restore stopped:", err);
      if (signal?.aborted) return { reason: "interrupted" };
      if (err instanceof pg.DatabaseError && err.code === "53100")
        return { reason: "no_room", neededBytes: needed };
      return { reason: "failed" };
    }
  }

  const setUp = async (client: pg.PoolClient) =>
    (await client.query("SELECT FROM public.organisation LIMIT 1")).rowCount;

  return {
    /**
     * Until first run is over, by a restore or without one, or the signal
     * aborts. A restore under way then stops, and its file stays. An order
     * that nobody took stops when a runner starts again.
     */
    async run(signal?: AbortSignal): Promise<void> {
      const pause = () =>
        sleep(pollMs, undefined, { signal }).catch(() => undefined);
      let said: unknown;
      while (!signal?.aborted) {
        let client: pg.PoolClient | undefined;
        try {
          client = await owner.connect();
          // A lost connection fails its next query as well.
          client.on("error", () => {});
          const { rows } = await client.query<{ alone: boolean }>(
            "SELECT pg_try_advisory_lock($1) AS alone",
            [RUNNER_LOCK],
          );
          if (rows[0]?.alone) {
            await settle(client);
            await client.query("SELECT pg_advisory_lock($1)", [TAKES_ORDERS]);
            said = undefined;
            while (!signal?.aborted) {
              const job = await take(client);
              if (job) {
                const stopped = await restore(client, job, signal);
                if (stopped) await stop(client, job, stopped);
              } else {
                if (await setUp(client)) return;
                await pause();
              }
            }
          }
        } catch (err) {
          // Once for each reason, however long the database is away.
          const { code } = err as { code?: string };
          if (!said || said !== code)
            report("restore runner starts again:", err);
          said = code;
        } finally {
          client?.release(true);
        }
        await pause();
      }
    },
  };
}
