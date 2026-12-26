import type { UploadRefusal } from "./restore-upload.ts";

/** What the web app asks of the process that holds the owner's connection. */
export interface RestoreOrder {
  /** `hashToken(cookie)`, `restore_staging.upload.token_hash`. The raw token never leaves the app. */
  browserHash: string;
  /** `RestoreSource.identity()` of the exact upload whose check passed. */
  uploadId: string;
  admin: { personId: string; passwordHash: string };
}

export type RestoreJobProgress =
  | { state: "idle" }
  | {
      state: "restoring";
      /** Whether the browser that asks started it. */
      mine: boolean;
      organisation: string;
      completed: number;
      total: number;
      remainingSeconds?: number;
      groups: { name: string; completed: number; total: number }[];
    }
  | {
      state: "stopped";
      reason: "no_room" | "interrupted" | "failed";
      /** Whether the server still has the file. */
      canRetry: boolean;
      neededBytes?: number;
    }
  | { state: "complete" };

export interface RestoreJobs {
  /**
   * Whether an order would find someone to carry it out. Asked before a file is
   * sent, as an upload can take hours. `enqueue` looks again for itself.
   */
  available(): Promise<boolean>;
  /**
   * Claims the upload and records the job in one transaction. While that job is
   * under way, the same browser and upload again answer ok and start nothing.
   * Compare those two alone: each try hashes the password with a new salt.
   */
  enqueue(
    order: RestoreOrder,
  ): Promise<
    | { ok: true }
    | { ok: false; error: UploadRefusal | "admin_not_eligible" | "unavailable" }
  >;
  /**
   * null is a browser with no cookie. "stopped" is only for the browser that
   * started it; others get "idle". It never waits for a restore under way.
   */
  progress(browserHash: string | null): Promise<RestoreJobProgress>;
  /** Once, after COMMIT, for the browser that started it. null every other time. */
  takeLogin(browserHash: string): Promise<{ personId: string } | null>;
}
