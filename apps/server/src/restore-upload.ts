import { randomBytes } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { hashToken } from "./auth.ts";
import type { RestoreSource } from "./restore-reader.ts";

const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** The server's budgets for staged exports; nothing here has a default. */
export interface UploadLimits {
  /** The most that staging may take on the database's disk, every file included. */
  quotaBytes: number;
  /**
   * The room staging may still use on the database's disk, measured now, less
   * what the write-ahead log and the restore itself need. It is asked while
   * first run and other uploads wait, so it must answer at once.
   */
  freeBytes(): Promise<number>;
  /** The most uploads Hum remembers, ones that ended in the last day included. */
  uploads: number;
  /** The size of every part but the last: 64 KiB to 1 MiB. */
  partBytes: number;
}

export type UploadRefusal =
  /** Hum has an organisation: a restore goes only into a clean install. */
  | "already_set_up"
  /** A restore has a claimed file, so no other upload can go on. */
  | "restoring"
  | "no_room"
  /** No upload has this token. */
  | "unknown"
  | "stopped"
  | "expired"
  /** This token or part was sent before with another size or other bytes. */
  | "conflict"
  /** A part is missing before this one; `received` is where to go on. */
  | "offset"
  /** The size isn't a file's, or the part isn't the one that starts there. */
  | "invalid"
  | "incomplete";

export interface UploadStatus {
  state: "accepting" | "finalized" | "claimed";
  size: number;
  partBytes: number;
  /** Bytes stored, and so the offset of the next part. */
  received: number;
  /** When a file nobody goes on with is deleted. */
  expiresAt: string;
}

type Refused = { ok: false; error: UploadRefusal; received?: number };
export type UploadResult<T = UploadStatus> = ({ ok: true } & T) | Refused;

type Answer =
  | { refused: UploadRefusal; received?: number }
  | {
      refused?: undefined;
      id: string;
      state: UploadStatus["state"];
      size: number;
      part_bytes: number;
      received: number;
      expires_at: string;
      claim_id: string | null;
    };

/** A source's upload stopped, expired or was never finished. */
export class UploadUnavailable extends Error {
  readonly reason: UploadRefusal;
  constructor(reason: UploadRefusal) {
    super(reason);
    this.reason = reason;
  }
}

/** The one thing that opens an upload. Only the browser that sends the file holds it. */
export const newUploadToken = () => randomBytes(32).toString("base64url");

function refusal({ refused, received }: Answer & { refused: UploadRefusal }) {
  const result: Refused = { ok: false, error: refused };
  if (received !== undefined) result.received = received;
  return result;
}

function shown(answer: Answer): UploadResult {
  if (answer.refused) return refusal(answer);
  return {
    ok: true,
    state: answer.state,
    size: answer.size,
    partBytes: answer.part_bytes,
    received: answer.received,
    expiresAt: answer.expires_at,
  };
}

/** Reads a part at a time, so a range never costs more than its own length. */
function rangeSource(
  size: number,
  identity: () => Promise<string>,
  piece: (at: number, most: number) => Promise<Uint8Array | null | undefined>,
): RestoreSource {
  return {
    size,
    identity,
    async read(offset, length) {
      if (
        !Number.isSafeInteger(offset) ||
        !Number.isSafeInteger(length) ||
        offset < 0 ||
        length < 0 ||
        offset + length > size
      )
        throw new RangeError("outside the upload");
      const bytes = new Uint8Array(length);
      for (let at = 0; at < length; ) {
        const data = await piece(offset + at, length - at);
        if (!data?.length) {
          await identity();
          throw new Error("a part of the upload is missing");
        }
        bytes.set(data, at);
        at += data.length;
      }
      return bytes;
    },
  };
}

export type RestoreUploads = ReturnType<typeof createRestoreUploads>;

/** The export being uploaded to a clean install, through the app's login. */
export function createRestoreUploads({
  pool,
  limits,
}: {
  pool: Pool;
  limits: UploadLimits;
}) {
  async function ask(
    db: Pool | PoolClient,
    name: string,
    token: string,
    ...values: unknown[]
  ): Promise<Answer> {
    if (!TOKEN.test(token)) return { refused: "unknown" };
    const args = ["$1", ...values.map((_, i) => `$${i + 2}`)].join(", ");
    const { rows } = await db.query<{ answer: Answer }>(
      `SELECT ${name}(${args}) AS answer`,
      [hashToken(token), ...values],
    );
    if (!rows[0]) throw new Error(`${name} gave no answer`);
    return rows[0].answer;
  }

  const status = (token: string) =>
    ask(pool, "hum_restore_upload_status", token);

  async function finished(token: string) {
    const answer = await status(token);
    if (answer.refused) throw new UploadUnavailable(answer.refused);
    if (answer.state === "accepting") throw new UploadUnavailable("incomplete");
    return answer;
  }

  return {
    /**
     * Reserves room for the whole file. The caller gives the browser its token
     * first, so a start whose answer was lost can be sent again.
     */
    async start(token: string, size: number): Promise<UploadResult> {
      if (!Number.isSafeInteger(size) || size < 1)
        return { ok: false, error: "invalid" };
      const db = await pool.connect();
      let broken = false;
      try {
        await db.query("BEGIN");
        const { rows } = await db.query<{ refused: UploadRefusal | null }>(
          "SELECT hum_enter_restore_upload() AS refused",
        );
        const refused = rows[0]?.refused;
        const answer = refused
          ? { refused }
          : await ask(
              db,
              "hum_start_restore_upload",
              token,
              size,
              limits.partBytes,
              limits.quotaBytes,
              Math.floor(await limits.freeBytes()),
              limits.uploads,
            );
        await db.query("COMMIT");
        return shown(answer);
      } catch (err) {
        await db.query("ROLLBACK").catch(() => {
          broken = true;
        });
        throw err;
      } finally {
        db.release(broken);
      }
    },

    async status(token: string): Promise<UploadResult> {
      return shown(await status(token));
    },

    /** Stores one whole part, or answers as before when it is already stored. */
    async append(
      token: string,
      offset: number,
      part: Uint8Array,
    ): Promise<UploadResult> {
      if (!Number.isSafeInteger(offset)) return { ok: false, error: "invalid" };
      return shown(
        await ask(
          pool,
          "hum_append_restore_upload",
          token,
          offset,
          Buffer.from(part.buffer, part.byteOffset, part.byteLength),
        ),
      );
    },

    /** `Stop` and `Change`: deletes the file for good, unless a restore is running. */
    async stop(token: string): Promise<UploadResult<unknown>> {
      const answer = await ask(pool, "hum_stop_restore_upload", token);
      return answer.refused ? refusal(answer) : { ok: true };
    },

    /**
     * Gives the finished file to the restore job; again, the same answer, until
     * the claim ends. Pass the transaction that records the job, so one is never
     * kept without the other. It must be READ COMMITTED, PostgreSQL's default.
     */
    async claim(
      token: string,
      db: Pool | PoolClient = pool,
    ): Promise<UploadResult<{ claimId: string }>> {
      const answer = await ask(db, "hum_claim_restore_upload", token);
      if (answer.refused) return refusal(answer);
      if (!answer.claim_id) throw new Error("a claim has no id");
      return { ok: true, claimId: answer.claim_id };
    },

    /** A finished file for `checkRestore`. Throws `UploadUnavailable` without one. */
    async source(token: string): Promise<RestoreSource> {
      const { size } = await finished(token);
      const hash = hashToken(token);
      return rangeSource(
        size,
        async () => (await finished(token)).id,
        async (at, most) => {
          const { rows } = await pool.query<{ data: Buffer | null }>(
            "SELECT hum_read_restore_upload($1, $2, $3) AS data",
            [hash, at, most],
          );
          return rows[0]?.data;
        },
      );
    },

    /** Deletes abandoned files, never a claimed one. For a timer. */
    async sweep(): Promise<void> {
      await pool.query("SELECT hum_sweep_restore_uploads()");
    },
  };
}

/** The same file for the restore job, which runs as the owner of the tables. */
export async function claimedUploadSource(
  owner: Pool,
  claimId: string,
): Promise<RestoreSource> {
  async function claimed() {
    const { rows } = await owner.query<{ id: string; size: string }>(
      `SELECT id::text, byte_size::text AS size FROM restore_staging.upload
       WHERE claim_id = $1 AND state = 'claimed'`,
      [claimId],
    );
    if (!rows[0]) throw new UploadUnavailable("unknown");
    return rows[0];
  }
  const { id, size } = await claimed();
  return rangeSource(
    Number(size),
    async () => (await claimed()).id,
    async (at, most) => {
      const { rows } = await owner.query<{ data: Buffer | null }>(
        "SELECT restore_staging.piece($1, $2, $3) AS data",
        [id, at, most],
      );
      return rows[0]?.data;
    },
  );
}

/**
 * The restore worked. Call it in the restore's own transaction, on its client:
 * the file, and any that other browsers left, go when that commits. Throws
 * `UploadUnavailable` when the claim is over, so the restore must roll back.
 */
export async function finishClaimedUpload(
  client: PoolClient,
  claimId: string,
): Promise<void> {
  const { rows } = await client.query<{ done: boolean }>(
    "SELECT restore_staging.finish($1) AS done",
    [claimId],
  );
  if (!rows[0]?.done) throw new UploadUnavailable("unknown");
}

/**
 * The restore failed or its server stopped: the browser that sent the file can
 * claim it again or stop it. First waits for a restore still under way.
 * `gone` means there is no such claim, most likely because its restore did
 * commit; ask `restoreCompleted`. Either answer can be asked for again.
 */
export async function releaseClaimedUpload(
  owner: Pool | PoolClient,
  claimId: string,
): Promise<"released" | "gone"> {
  const { rows } = await owner.query<{ kept: boolean }>(
    "SELECT restore_staging.release($1) AS kept",
    [claimId],
  );
  return rows[0]?.kept ? "released" : "gone";
}
