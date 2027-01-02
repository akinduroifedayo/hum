import { createHash } from "node:crypto";
import {
  type ActorTx,
  type RecordFields,
  removeRecord,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  isMediaRefusal,
  type Media,
  type MediaError,
  type MediaKind,
  type MediaParts,
  markMissingRole,
  mayDeleteRecording,
  mayMarkMediaMissing,
  mayPlayRecording,
  mediaOf,
  moveReasonProblem,
  partLengthOf,
} from "@hum/session";
import pg, { type Pool, type PoolClient } from "pg";
import {
  guestAssigned,
  heldList,
  mayDo,
  rolesAt,
  rolesOnWorkOrder,
  siteVisibleTo,
} from "./access.ts";
import {
  type CloseOutDrafting,
  closeIfAutomatic,
  NO_DRAFTING,
} from "./close-out.ts";
import type { PurchaseOrderRead } from "./purchasing.ts";

/** The actor that clears recordings the site no longer keeps (AI rule 9). */
export const RETENTION_ACTOR = "system:retention";

/** Most bytes one content answer carries; a longer range is answered in part. */
export const MAX_RANGE_BYTES = 8 * 1024 * 1024;

export interface MediaFile {
  id: string;
  kind: MediaKind;
  mime_type: string;
  byte_size: number;
  digest: string;
  verified_at: string;
}

export interface MediaService {
  /** The parts Hum holds of a file, for its author or anyone who may read it. */
  parts(personId: string, id: string): Promise<MediaParts | MediaError>;
  /**
   * Stores one part from the file's author. The same part again is a no-op;
   * the last missing one verifies the whole file in the same transaction.
   */
  putPart(
    personId: string,
    id: string,
    index: number,
    bytes: Uint8Array,
    sha256: string,
  ): Promise<MediaParts | MediaError>;
  /** A verified file someone may open: a photo for its site's readers, a recording for AI rule 9's few. */
  content(personId: string, id: string): Promise<MediaFile | MediaError>;
  /**
   * A recording's waveform (#282): its 48 peaks, or null when it has none,
   * for exactly the people `content` plays it to (AI rule 9).
   */
  peaks(
    personId: string,
    id: string,
  ): Promise<{ peaks: number[] | null } | MediaError>;
  /** Bytes `start` to `end` inclusive of a file `content` answered. */
  read(id: string, start: number, end: number): Promise<Uint8Array>;
  /**
   * WO rule 20: a Supervisor, Manager or Admin marks a file that can never
   * arrive Missing, so Close is allowed. Nothing is deleted; the same mark
   * again from the same person answers the file as it is.
   */
  markMissing(
    personId: string,
    id: string,
    reason: string,
  ): Promise<{ media: Media } | MediaError>;
  /** An Admin deletes a recording: its bytes go, the delete stays in the audit trail. */
  remove(personId: string, id: string): Promise<{ ok: true } | MediaError>;
  /** Clears recordings past the time their site keeps them; answers how many. */
  sweep(): Promise<number>;
}

interface MediaRow {
  id: string;
  site_id: string;
  own_request: boolean;
  comment_id: string | null;
  work_order_id: string | null;
  purchase_order_id: string | null;
  kind: MediaKind;
  mime_type: string;
  byte_size: string;
  part_size: number;
  part_count: number;
  digest: string;
  verified_at: Date | null;
  purged_at: Date | null;
  deleted_at: Date | null;
  missing_at: Date | null;
  missing_by: string | null;
  missing_reason: string | null;
  created_by: string;
}

type Db = Pool | PoolClient;

const SWEEP_BATCH = 100;

function refusal(err: unknown): MediaError | null {
  if (!(err instanceof pg.DatabaseError) || err.code !== "P0001") return null;
  if (err.message === "work_order_locked") return { error: err.message };
  return isMediaRefusal(err.message) ? { error: err.message } : null;
}

/**
 * The file, if the person may see its site's records, or it is on a work
 * order assigned to them as a guest (#176), or on their own request (#304). A guest holds no role, so what
 * the file lets roles do (play anyone's recording, mark Missing, delete)
 * stays closed to them.
 */
async function visibleFile(
  db: Db,
  personId: string,
  id: string,
  purchaseOrderRead: PurchaseOrderRead | undefined,
  lock = "",
): Promise<{ row: MediaRow; roles: ReturnType<typeof heldList> } | null> {
  const found = await db.query<MediaRow>(
    `SELECT m.id, m.site_id, m.work_order_id, m.comment_id, m.kind, m.mime_type, m.byte_size, m.part_size,
            m.part_count, m.digest, m.verified_at, m.purged_at, m.deleted_at,
            m.missing_at, m.missing_by, m.missing_reason, m.created_by,
            c.purchase_order_id,
            EXISTS (SELECT 1 FROM request r WHERE r.id = m.request_id
                    AND r.created_by = $1::text AND r.deleted_at IS NULL) AS own_request
     FROM media m JOIN site s ON s.id = m.site_id
     LEFT JOIN comment c ON c.id = m.comment_id
     WHERE m.id = $2::uuid
       AND (${siteVisibleTo("$1")} OR EXISTS (
         SELECT 1 FROM work_order w
         WHERE w.id = m.work_order_id AND ${guestAssigned("w", "$1")})) ${lock}`,
    [personId, id],
  );
  const row = found.rows[0];
  if (!row) return null;
  if (
    row.purchase_order_id &&
    !(await purchaseOrderRead?.(db, personId, row.purchase_order_id))
  )
    return null;
  const held = row.work_order_id
    ? await rolesOnWorkOrder(db, personId, {
        id: row.work_order_id,
        site_id: row.site_id,
      })
    : await rolesAt(db, personId, row.site_id);
  return mayDo(held, "readSiteRecords") || row.own_request
    ? { row, roles: heldList(held) }
    : null;
}

async function received(db: Db, id: string): Promise<number[]> {
  const res = await db.query<{ part_index: number }>(
    "SELECT part_index FROM media_part WHERE media_id = $1 AND data IS NOT NULL ORDER BY part_index",
    [id],
  );
  return res.rows.map((r) => r.part_index);
}

async function partsOf(db: Db, row: MediaRow): Promise<MediaParts> {
  return {
    received: await received(db, row.id),
    verified_at: row.verified_at?.toISOString() ?? null,
  };
}

/** Clears a file's part bytes; quiet, so the file's own entry is the record. */
async function clearBytes(tx: ActorTx, id: string): Promise<void> {
  await tx.client.query(
    "UPDATE media_part SET data = NULL WHERE media_id = $1 AND data IS NOT NULL",
    [id],
  );
}

/**
 * Locks the file's work order, after the file, before a change that may
 * close it: taken up front, never raised from the share lock the file's
 * rules take, so two files on one work order can't deadlock.
 */
async function lockOrderOf(tx: ActorTx, row: MediaRow): Promise<void> {
  if (row.work_order_id)
    await tx.client.query(
      "SELECT 1 FROM work_order WHERE id = $1 FOR NO KEY UPDATE",
      [row.work_order_id],
    );
}

/**
 * A file that stops holding Close (verified, marked Missing or deleted) may
 * leave its Complete work order free to close automatically (WO rule 10).
 */
async function closeWhenFree(
  tx: ActorTx,
  row: MediaRow,
  drafting: CloseOutDrafting = NO_DRAFTING,
): Promise<void> {
  if (row.work_order_id && !row.comment_id)
    await closeIfAutomatic(tx, row.work_order_id, drafting);
}

/** Close-out drafting (#165), told of each recording Hum verifies. */
export interface RecordingDrafts {
  drafting: CloseOutDrafting;
  /** In the verify transaction, before anything there may close the work order. */
  claim(tx: ActorTx, mediaId: string): Promise<void>;
  /** Once that transaction has committed. It must not throw. */
  recordingVerified(mediaId: string): Promise<void>;
}

export function createMediaService({
  pool,
  now = () => new Date(),
  drafts,
  purchaseOrderRead,
}: {
  pool: Pool;
  /** The server's clock, for retention. */
  now?: () => Date;
  drafts?: RecordingDrafts;
  purchaseOrderRead?: PurchaseOrderRead;
}): MediaService {
  const visible = (db: Db, personId: string, id: string, lock?: string) =>
    visibleFile(db, personId, id, purchaseOrderRead, lock);
  return {
    async parts(personId, id) {
      const found = await visible(pool, personId, id);
      if (!found) return { error: "not_found" };
      if (found.row.deleted_at || found.row.purged_at)
        return { error: "media_gone" };
      return partsOf(pool, found.row);
    },

    async putPart(personId, id, index, bytes, sha256) {
      let recordingVerified = false;
      try {
        const answer = await withActor(pool, personId, async (tx) => {
          // One part at a time per file, so the last one always sees the rest.
          const found = await visible(
            tx.client,
            personId,
            id,
            "FOR UPDATE OF m",
          );
          if (!found || found.row.created_by !== personId)
            return { error: "media_unknown" } as const;
          const { row } = found;
          if (row.deleted_at || row.purged_at)
            return { error: "media_gone" } as const;
          if (
            !Number.isSafeInteger(index) ||
            index < 0 ||
            index >= row.part_count
          )
            return { error: "part_out_of_range" } as const;
          if (
            bytes.length !==
            partLengthOf(index, Number(row.byte_size), row.part_size)
          )
            return { error: "part_size_wrong" } as const;
          if (createHash("sha256").update(bytes).digest("hex") !== sha256)
            return { error: "part_hash_wrong" } as const;
          const stored = await tx.client.query<{ sha256: string }>(
            "SELECT sha256 FROM media_part WHERE media_id = $1 AND part_index = $2",
            [id, index],
          );
          const held = stored.rows[0];
          if (held && held.sha256 !== sha256)
            return { error: "part_mismatch" } as const;
          if (!held && !row.verified_at)
            await tx.client.query(
              `INSERT INTO media_part (site_id, media_id, part_index, byte_size, sha256, data)
               VALUES ($1, $2, $3, $4, $5, $6)`,
              [row.site_id, id, index, bytes.length, sha256, bytes],
            );
          const parts = await partsOf(tx.client, row);
          if (row.verified_at || parts.received.length < row.part_count)
            return parts;
          await lockOrderOf(tx, row);
          // A file marked Missing attaches all the same, and its mark clears.
          const verified = await updateRecord<
            RecordFields & { verified_at: Date }
          >(tx, "media", id, {
            verified_at: new Date(),
            ...(row.missing_at && {
              missing_at: null,
              missing_by: null,
              missing_by_name: null,
              missing_by_role: null,
              missing_reason: null,
            }),
          });
          recordingVerified =
            row.kind === "recording" && row.work_order_id !== null;
          // Its draft is there before anything may close the work order.
          if (recordingVerified) await drafts?.claim(tx, id);
          await closeWhenFree(tx, row, drafts?.drafting);
          return { ...parts, verified_at: verified.verified_at.toISOString() };
        });
        if (recordingVerified) void drafts?.recordingVerified(id);
        return answer;
      } catch (err) {
        const refused = refusal(err);
        if (refused) return refused;
        throw err;
      }
    },

    async content(personId, id) {
      const found = await visible(pool, personId, id);
      if (!found) return { error: "not_found" };
      const { row, roles } = found;
      if (
        row.kind === "recording" &&
        !mayPlayRecording(roles, row.created_by, personId)
      )
        return { error: "not_allowed" };
      if (row.deleted_at || row.purged_at) return { error: "media_gone" };
      if (!row.verified_at) return { error: "media_not_verified" };
      return {
        id: row.id,
        kind: row.kind,
        mime_type: row.mime_type,
        byte_size: Number(row.byte_size),
        digest: row.digest,
        verified_at: row.verified_at.toISOString(),
      };
    },

    async peaks(personId, id) {
      const file = await this.content(personId, id);
      if ("error" in file) return file;
      if (file.kind !== "recording") return { error: "not_found" };
      const found = await pool.query<{ peaks: unknown }>(
        "SELECT peaks FROM media WHERE id = $1",
        [id],
      );
      const peaks = found.rows[0]?.peaks;
      return {
        peaks:
          Array.isArray(peaks) && peaks.every((p) => typeof p === "number")
            ? peaks
            : null,
      };
    },

    async read(id, start, end) {
      const res = await pool.query<{ part_index: number; chunk: Buffer }>(
        `SELECT p.part_index,
                substring(p.data
                  FROM (greatest($2::bigint - p.part_index::bigint * m.part_size, 0) + 1)::int
                  FOR ($3::bigint - greatest($2::bigint, p.part_index::bigint * m.part_size) + 1)::int) AS chunk
         FROM media_part p JOIN media m ON m.id = p.media_id
         WHERE p.media_id = $1 AND p.data IS NOT NULL
           AND p.part_index BETWEEN $2::bigint / m.part_size AND $3::bigint / m.part_size
         ORDER BY p.part_index`,
        [id, start, end],
      );
      return Buffer.concat(res.rows.map((r) => r.chunk));
    },

    async markMissing(personId, id, reason) {
      const problem = moveReasonProblem(reason);
      if (problem) return { error: "invalid", field: "reason", problem };
      const why = reason.trim();
      try {
        return await withActor(pool, personId, async (tx) => {
          const found = await visible(
            tx.client,
            personId,
            id,
            "FOR UPDATE OF m",
          );
          if (!found) return { error: "not_found" } as const;
          const { row, roles } = found;
          if (row.comment_id || !mayMarkMediaMissing(roles))
            return { error: "not_allowed" } as const;
          if (row.deleted_at || row.purged_at)
            return { error: "media_gone" } as const;
          if (row.verified_at) return { error: "media_verified" } as const;
          if (row.missing_at) {
            if (row.missing_by !== personId || row.missing_reason !== why)
              return { error: "media_already_missing" } as const;
          } else {
            const held = await rolesAt(tx.client, personId, row.site_id);
            const role = markMissingRole(heldList(held));
            // The trigger stamps this role on the mark for its row line.
            if (role)
              await setAuditContext(tx, {
                role: { role, company: !held.site.includes(role) },
              });
            await lockOrderOf(tx, row);
            await updateRecord(tx, "media", id, {
              missing_at: new Date(),
              missing_reason: why,
            });
            await closeWhenFree(tx, row, drafts?.drafting);
          }
          const now = await tx.client.query(
            "SELECT * FROM media WHERE id = $1",
            [id],
          );
          const media = mediaOf(now.rows[0]);
          if (!media) throw new Error("media row does not read as media");
          return { media };
        });
      } catch (err) {
        const refused = refusal(err);
        if (refused) return refused;
        throw err;
      }
    },

    async remove(personId, id) {
      return withActor(pool, personId, async (tx) => {
        const found = await visible(tx.client, personId, id, "FOR UPDATE OF m");
        if (!found) return { error: "not_found" } as const;
        const { row, roles } = found;
        if (row.kind !== "recording" || !mayDeleteRecording(roles))
          return { error: "not_allowed" } as const;
        if (row.deleted_at) return { ok: true } as const;
        const held = await rolesAt(tx.client, personId, row.site_id);
        await setAuditContext(tx, {
          role: { role: "Admin", company: !held.site.includes("Admin") },
        });
        await lockOrderOf(tx, row);
        await clearBytes(tx, id);
        await removeRecord(
          tx,
          "media",
          id,
          row.purged_at
            ? {}
            : { purged_at: new Date(), purge_reason: "deleted" },
        );
        await closeWhenFree(tx, row, drafts?.drafting);
        return { ok: true } as const;
      });
    },

    async sweep() {
      return withActor(pool, RETENTION_ACTOR, async (tx) => {
        // "Until the draft is confirmed" counts from the confirmed time of
        // the draft made from this recording (#165), set once and never
        // cleared, never the close-out's, which any later edit clears.
        const due = await tx.client.query<{ id: string }>(
          `SELECT m.id FROM media m JOIN site s ON s.id = m.site_id
           LEFT JOIN closeout_draft d ON d.source_media_id = m.id
           WHERE m.kind = 'recording' AND m.verified_at IS NOT NULL
             AND m.purged_at IS NULL AND m.deleted_at IS NULL
             AND hum_recording_purge_at(s.recording_keep, s.recording_keep_days,
                                        m.created_at, d.confirmed_at) <= $1
           ORDER BY m.created_at LIMIT ${SWEEP_BATCH}
           FOR UPDATE OF m SKIP LOCKED`,
          [now()],
        );
        for (const { id } of due.rows) {
          await clearBytes(tx, id);
          await updateRecord(tx, "media", id, {
            purged_at: now(),
            purge_reason: "retention",
          });
        }
        return due.rows.length;
      });
    },
  };
}
