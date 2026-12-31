import pg, { type Pool } from "pg";
import type { RestoreJobProgress, RestoreJobs } from "./restore-jobs.ts";
import { uuid } from "./restore-manifest.ts";

type Answer =
  | { state: "idle" | "complete" }
  | {
      state: "restoring";
      mine: boolean;
      organisation: string | null;
      completed: number;
      total: number;
      groups: { name: string; completed: number; total: number }[] | null;
    }
  | {
      state: "stopped";
      reason: "no_room" | "interrupted" | "failed";
      can_retry: boolean;
      needed_bytes: number | null;
    };

function shown(answer: Answer): RestoreJobProgress {
  switch (answer.state) {
    case "restoring":
      return {
        ...answer,
        organisation: answer.organisation ?? "",
        groups: answer.groups ?? [],
      };
    case "stopped": {
      const { state, reason, can_retry, needed_bytes } = answer;
      return {
        state,
        reason,
        canRetry: can_retry,
        ...(needed_bytes !== null && { neededBytes: needed_bytes }),
      };
    }
    default:
      return answer;
  }
}

/**
 * The app's side of a restore, through its own login: it can order one, follow
 * it and take its browser's login. `createRestoreRunner` in the owner's process
 * does the work. Orders are `unavailable` while that isn't running.
 */
export function createRestoreJobs(pool: Pool): RestoreJobs {
  return {
    async available() {
      const { rows } = await pool.query<{ available: boolean }>(
        "SELECT hum_restore_available() AS available",
      );
      return rows[0]?.available === true;
    },

    async enqueue({ browserHash, uploadId, admin }) {
      if (!uuid(admin.personId))
        return { ok: false, error: "admin_not_eligible" };
      const { rows } = await pool.query(
        "SELECT hum_enqueue_restore_job($1, $2, $3, $4) AS refused",
        [browserHash, uploadId, admin.personId, admin.passwordHash],
      );
      const { refused } = rows[0];
      return refused === null ? { ok: true } : { ok: false, error: refused };
    },

    async progress(browserHash) {
      const read = () =>
        pool.query<{ answer: Answer }>(
          "SELECT hum_restore_job_progress($1) AS answer",
          [browserHash],
        );
      // A poll can miss the function as the restore commits a new public schema.
      const { rows } = await read().catch((error: unknown) => {
        if (
          error instanceof pg.DatabaseError &&
          error.code === "42883" &&
          error.message ===
            "function hum_restore_job_progress(unknown) does not exist"
        )
          return read();
        throw error;
      });
      if (!rows[0]) throw new Error("no restore progress");
      return shown(rows[0].answer);
    },

    async takeLogin(browserHash) {
      const { rows } = await pool.query<{ person: string | null }>(
        "SELECT hum_take_restore_login($1) AS person",
        [browserHash],
      );
      const personId = rows[0]?.person;
      return personId ? { personId } : null;
    },
  };
}
