import { randomUUID } from "node:crypto";
import { withActor } from "@hum/db";
import { normalisePassword, type SetupProblem } from "@hum/session";
import type { Pool } from "pg";
import { personRoles } from "./access.ts";
import { hashToken, openSession } from "./auth.ts";
import { hashPassword, newPasswordProblem } from "./passwords.ts";
import type { RestoreJobProgress, RestoreJobs } from "./restore-jobs.ts";
import {
  count,
  type DamagedFile,
  type HumBuild,
  type RestoreFailure,
  uuid,
} from "./restore-manifest.ts";
import {
  checkRestore,
  type RestoreLimits,
  type RestoreSource,
} from "./restore-reader.ts";
import {
  newUploadToken,
  type RestoreUploads,
  type UploadRefusal,
  type UploadStatus,
  UploadUnavailable,
} from "./restore-upload.ts";

/** What the browser reads of an export that passed its check. */
export interface CheckedExport {
  organisation: string;
  sites: string[];
  made_at: string;
  made_by: string;
  records: number;
  files: number;
  bytes: number;
  version: string;
  current_version: string;
  older: boolean;
  admins: { id: string; name: string; email: string }[];
}

export type RestoreProgress =
  | { state: "idle" }
  | {
      state: "restoring";
      completed: number;
      total: number;
      remaining_seconds?: number;
      /** Only for the browser that started it. */
      details?: {
        organisation: string;
        groups: { name: string; completed: number; total: number }[];
      };
    }
  | {
      state: "stopped";
      reason: "no_room" | "interrupted" | "failed";
      can_retry: boolean;
      needed_bytes?: number;
    }
  | { state: "complete" };

/** The JSON of every answer that isn't 2xx. */
export interface RestoreSetupError {
  error:
    | UploadRefusal
    | "invalid_password"
    | "admin_not_eligible"
    | "damaged"
    | "newer"
    | "limit"
    | "failed"
    | "unavailable";
  problem?: SetupProblem;
  files?: DamagedFile[];
  found?: string;
  supported?: string;
  needed_bytes?: number;
  free_bytes?: number;
  received?: number;
}

type Refused = { ok: false; refusal: RestoreSetupError };
type Outcome<T = unknown> = ({ ok: true } & T) | Refused;

const refuse = (
  error: RestoreSetupError["error"],
  detail: Omit<RestoreSetupError, "error"> = {},
): Refused => ({ ok: false, refusal: { error, ...detail } });

/** Tokens given to a browser that hasn't started its upload yet. */
const MOST_ISSUED = 1000;
/** Finished checks kept in memory. One that was dropped runs again. */
const MOST_CHECKED = 4;

/** Runs one at a time for each key, in order. */
function turns() {
  const last = new Map<string, Promise<unknown>>();
  return async <T>(key: string, run: () => Promise<T>): Promise<T> => {
    const turn = (last.get(key) ?? Promise.resolve()).then(run, run);
    last.set(key, turn);
    try {
      return await turn;
    } finally {
      if (last.get(key) === turn) last.delete(key);
    }
  };
}

/** Takes only the fields the browser may see, and only if they are sound. */
function shownProgress(job: RestoreJobProgress): RestoreProgress {
  const known = (ok: boolean) => {
    if (!ok) throw new Error("malformed restore progress");
  };
  switch (job.state) {
    case "idle":
    case "complete":
      return { state: job.state };
    case "stopped": {
      const { reason, canRetry, neededBytes } = job;
      known(["no_room", "interrupted", "failed"].includes(reason));
      known(neededBytes === undefined || count(neededBytes));
      return {
        state: "stopped",
        reason,
        can_retry: canRetry === true,
        ...(neededBytes !== undefined && { needed_bytes: neededBytes }),
      };
    }
    case "restoring": {
      const steps = ({ completed, total }: typeof job | (typeof groups)[0]) => {
        known(count(completed) && count(total) && completed <= total);
        return { completed, total };
      };
      const { remainingSeconds, groups } = job;
      known(remainingSeconds === undefined || count(remainingSeconds));
      const shared = {
        state: "restoring" as const,
        ...steps(job),
        ...(remainingSeconds !== undefined && {
          remaining_seconds: remainingSeconds,
        }),
      };
      if (job.mine !== true) return shared;
      const text = (value: string) => {
        known(typeof value === "string");
        return value;
      };
      return {
        ...shared,
        details: {
          organisation: text(job.organisation),
          groups: groups.map((g) => ({ name: text(g.name), ...steps(g) })),
        },
      };
    }
    default:
      throw new Error("malformed restore progress");
  }
}

function checkRefusal(failure: RestoreFailure, build: HumBuild): Refused {
  switch (failure.kind) {
    case "damaged":
      return refuse("damaged", {
        files: failure.files.map(({ path, problem }) => ({ path, problem })),
      });
    case "newer":
      return refuse("newer", {
        // Only a version tells the reader what to update to.
        ...(failure.field === "version" && { found: failure.found }),
        supported: build.version,
      });
    default:
      return refuse(failure.kind);
  }
}

export type RestoreSetup = ReturnType<typeof createRestoreSetup>;

/**
 * First run's `Restore from an export` (#1487), for a browser known only by
 * the token in its cookie. Without `jobs` an export can be uploaded and
 * checked, but not restored.
 */
export function createRestoreSetup({
  pool,
  uploads,
  jobs,
  build,
  limits,
  room,
}: {
  pool: Pool;
  uploads: RestoreUploads;
  jobs?: RestoreJobs;
  build: HumBuild;
  limits: RestoreLimits;
  /** What a file of this size needs, and what is free, for the words of `no_room`. */
  room?(size: number): Promise<{ needed: number; free: number }>;
}) {
  const issued = new Set<string>();
  const turn = turns();
  const checking = turns();
  const running = new Map<string, Promise<Outcome<CheckedExport>>>();
  const checked = new Map<string, Outcome<CheckedExport>>();

  const hashOf = (token: string | null) => (token ? hashToken(token) : null);
  const progressOf = async (hash: string | null) =>
    jobs ? jobs.progress(hash) : ({ state: "idle" } as const);

  /**
   * Asked before anything reads the database. A restore holds locks on it for
   * as long as it runs, and a request must not wait for them.
   */
  const restoring = async () => (await progressOf(null)).state === "restoring";

  function check(
    id: string,
    source: RestoreSource,
  ): Promise<Outcome<CheckedExport>> {
    const known = checked.get(id);
    if (known) return Promise.resolve(known);
    const underWay = running.get(id);
    if (underWay) return underWay;
    // It reads the whole file, so one runs at a time whoever asks.
    const run = checking("", async () => {
      const result = await checkRestore(source, build, limits);
      const outcome: Outcome<CheckedExport> = result.ok
        ? {
            ok: true,
            organisation: result.manifest.organisation.name,
            sites: result.preview.sites,
            made_at: result.manifest.made_at,
            made_by: result.manifest.made_by.name,
            records: result.preview.records,
            files: result.preview.files,
            bytes: result.preview.bytes,
            version: result.manifest.hum.version,
            current_version: build.version,
            older: result.older,
            admins: result.preview.admins,
          }
        : checkRefusal(result.failure, build);
      checked.set(id, outcome);
      const [oldest] = checked.keys();
      if (checked.size > MOST_CHECKED && oldest) checked.delete(oldest);
      return outcome;
    }).finally(() => running.delete(id));
    running.set(id, run);
    return run;
  }

  /** The upload's id and its check, or why the browser has none to check. */
  async function checkedUpload(
    token: string | null,
  ): Promise<Outcome<{ uploadId: string; found: CheckedExport }>> {
    try {
      const source = await uploads.source(token ?? "");
      const uploadId = await source.identity();
      const result = await check(uploadId, source);
      if (!result.ok) return result;
      const { ok: _, ...found } = result;
      return { ok: true, uploadId, found };
    } catch (err) {
      if (err instanceof UploadUnavailable) return refuse(err.reason);
      throw err;
    }
  }

  const uploadAnswer = (
    result: Awaited<ReturnType<RestoreUploads["status"]>>,
  ): Outcome<{ upload: UploadStatus }> => {
    if (!result.ok)
      return refuse(
        result.error,
        result.received === undefined ? {} : { received: result.received },
      );
    const { ok: _, ...upload } = result;
    return { ok: true, upload };
  };

  return {
    restoring,

    async progress(token: string | null): Promise<RestoreProgress> {
      return shownProgress(await progressOf(hashOf(token)));
    },

    /**
     * The token for the browser's cookie: the one it has while its upload
     * lives, or else a new one. A token this server didn't make is never kept.
     */
    async prepare(token: string | null): Promise<Outcome<{ token: string }>> {
      return turn(hashOf(token) ?? randomUUID(), async () => {
        if (await restoring()) return refuse("restoring");
        const held = await uploads.status(token ?? "");
        if (token && held.ok) return { ok: true, token };
        const { rowCount } = await pool.query(
          "SELECT FROM organisation LIMIT 1",
        );
        if (rowCount) return refuse("already_set_up");
        // A start still on its way with the old token must not open an upload
        // that the browser, by then holding the new one, couldn't reach.
        if (token) issued.delete(hashToken(token));
        const made = newUploadToken();
        issued.add(hashToken(made));
        const [oldest] = issued;
        if (issued.size > MOST_ISSUED && oldest) issued.delete(oldest);
        return { ok: true, token: made };
      });
    },

    async start(
      token: string | null,
      size: number,
    ): Promise<Outcome<{ upload: UploadStatus }>> {
      const hash = hashOf(token);
      if (!token || !hash) return refuse("unknown");
      if (size > limits.expandedBytes) return refuse("limit");
      return turn(hash, async () => {
        if (await restoring()) return refuse("restoring");
        if (!issued.has(hash)) {
          const held = await uploads.status(token);
          if (!held.ok) return uploadAnswer(held);
        }
        const result = await uploads.start(token, size);
        if (result.ok) issued.delete(hash);
        else if (result.error === "no_room" && room) {
          const { needed, free } = await room(size);
          if (needed > free)
            return refuse("no_room", {
              needed_bytes: needed,
              free_bytes: free,
            });
        }
        return uploadAnswer(result);
      });
    },

    async upload(
      token: string | null,
    ): Promise<Outcome<{ upload: UploadStatus }>> {
      if (await restoring()) return refuse("restoring");
      return uploadAnswer(await uploads.status(token ?? ""));
    },

    async append(
      token: string | null,
      offset: number,
      part: Uint8Array,
    ): Promise<Outcome<{ upload: UploadStatus }>> {
      if (await restoring()) return refuse("restoring");
      return uploadAnswer(await uploads.append(token ?? "", offset, part));
    },

    async stop(token: string | null): Promise<Outcome> {
      if (await restoring()) return refuse("restoring");
      const result = await uploads.stop(token ?? "");
      return result.ok ? { ok: true } : refuse(result.error);
    },

    async check(
      token: string | null,
    ): Promise<Outcome<{ found: CheckedExport }>> {
      if (await restoring()) return refuse("restoring");
      return checkedUpload(token);
    },

    /** Orders the restore. Only the password's hash leaves this function. */
    async confirm(
      token: string | null,
      admin: { personId: string; password: string },
    ): Promise<Outcome> {
      if (!jobs) return refuse("unavailable");
      const browserHash = hashOf(token);
      const job = await jobs.progress(browserHash);
      // The answer to an earlier try was lost, or another tab was first.
      if (job.state === "restoring")
        return job.mine === true ? { ok: true } : refuse("restoring");
      if (!browserHash) return refuse("unknown");

      const password = normalisePassword(admin.password);
      const problem = password.includes("\0")
        ? "password_too_long"
        : newPasswordProblem(password);
      if (problem) return refuse("invalid_password", { problem });
      const upload = await checkedUpload(token);
      if (!upload.ok) return upload;
      const { personId } = admin;
      if (!upload.found.admins.some((a) => a.id === personId))
        return refuse("admin_not_eligible");
      const result = await jobs.enqueue({
        browserHash,
        uploadId: upload.uploadId,
        admin: { personId, passwordHash: await hashPassword(password) },
      });
      return result.ok === true ? { ok: true } : refuse(result.error);
    },

    /**
     * Signs in the browser that started the restore, once. The job alone says
     * whose login it is, and a lost answer isn't given again: the person signs
     * in with their new password.
     */
    async finish(token: string | null): Promise<Outcome<{ session: string }>> {
      if (!jobs) return refuse("unavailable");
      const hash = hashOf(token);
      if (!hash) return refuse("unknown");
      const { state } = await jobs.progress(hash);
      if (state === "restoring") return refuse("restoring");
      if (state !== "complete") return refuse("unknown");
      const login = await jobs.takeLogin(hash);
      if (!login) return refuse("already_set_up");
      const { personId } = login;
      if (!uuid(personId)) throw new Error("malformed restore login");
      const session = await withActor(pool, personId, async (tx) => {
        const roles = await personRoles(tx.client, personId);
        if (roles.ended || roles.guestSite || roles.company !== "Admin")
          return null;
        const { rows } = await tx.client.query<{ organisation_id: string }>(
          `SELECT organisation_id FROM login
           WHERE person_id = $1 AND kind = 'staff' AND deleted_at IS NULL
             AND password_hash IS NOT NULL`,
          [personId],
        );
        return rows[0]
          ? openSession(
              tx,
              rows[0].organisation_id,
              personId,
              "web",
              randomUUID(),
            )
          : null;
      });
      return session ? { ok: true, session } : refuse("admin_not_eligible");
    },
  };
}
