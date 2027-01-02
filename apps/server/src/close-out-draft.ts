import {
  type ActorTx,
  createRecord,
  type RecordFields,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type CloseOutAiField,
  type CloseOutDraft,
  closeOutAiFieldOf,
  closeOutDraftOf,
  type DraftFailure,
  draftHoldsClose,
  livePicks,
  MAX_DRAFT_PHOTO_BYTES,
  MAX_DRAFT_RECORDING_BYTES,
  parseDraftAnswer,
  pickLists,
  type WorkOrderError,
} from "@hum/session";
import pg, { type Pool, type PoolClient } from "pg";
import { type AiGateway, type AiSendResult, stillUsable } from "./ai.ts";
import {
  asSystem,
  type CloseOutDrafting,
  closeIfAutomatic,
  closeOutValuesFor,
  lockForDraft,
  readCloseOutSetting,
} from "./close-out.ts";
import { workCommentSources } from "./comments.ts";

// Drafting a close-out from a recording (#165; WO rule 11; AI rules 1, 4,
// 9, 10). When a work order's recording is verified (its draft set drafting
// in the verify's own transaction), or a person asks to try again, Hum
// sends the recording, a close-out photo, the work type, the
// asset, the site's lists and language and anything already typed to the
// site's AI destination through the gateway, outside any transaction of its
// own, and keeps the answer as the work order's draft, written as
// `system:ai`. A failure keeps its reason; typed fields are never touched.
// One draft per work order, drafted once per recording digest.

export const DRAFT_ACTOR = "system:ai";
const FEATURE = "structured_close_out";
/** A draft left drafting this long was cut off (a restart mid-call): the sweep sends it again. */
export const DRAFT_STALE_MS = 2 * 60 * 1000;

type Db = Pool | PoolClient;

export interface CloseOutDraftsService {
  /** Whether the site drafts close-outs now: AI ready and the feature on. */
  drafting: CloseOutDrafting;
  /**
   * In the transaction that verifies a recording, before anything there may
   * close its work order: when the site drafts close-outs, sets the draft
   * drafting from it, so Close and automatic Close wait for the draft (WO
   * rules 10 and 11). Nothing is sent until `recordingVerified`.
   */
  claim(tx: ActorTx, mediaId: string): Promise<void>;
  /** Once that transaction has committed: sends the draft it set drafting. Never throws. */
  recordingVerified(mediaId: string): Promise<void>;
  /** Try again (`POST …/close-out/draft/retry`): the technician or a Q8 stand-in. */
  retry(
    personId: string,
    workOrderId: string,
  ): Promise<{ ok: true } | WorkOrderError>;
  /** Sends drafts left drafting again; the hourly sweep runs it. */
  sweep(): Promise<number>;
  /** Resolves once every draft this process sent has its answer kept (tests). */
  idle(): Promise<void>;
}

/**
 * SQL on a `closeout_draft` row: undecided, though its work was Closed since.
 * Only a hidden draft lets go of Close, so someone finished the work by hand
 * without it. It is never offered again, not even when the work is reopened:
 * it was drafted for a close-out that someone has written since (#1800).
 */
const outlivedSql = (draft: string) =>
  `(${draft}.state IN ('drafting', 'ready') AND EXISTS (
    SELECT 1 FROM work_order_event e WHERE e.work_order_id = ${draft}.id
      AND e.kind = 'closed' AND e.sync_seq > ${draft}.sync_seq))`;

/** Whether the work order's draft is such a one. To act on it, lock the work order first. */
async function outlived(db: Db, workOrderId: string): Promise<boolean> {
  const found = await db.query(
    `SELECT 1 FROM closeout_draft d WHERE d.id = $1 AND ${outlivedSql("d")}`,
    [workOrderId],
  );
  return (found.rowCount ?? 0) > 0;
}

/**
 * Why a draft is hidden, or null: nobody has decided it, and AI or Structured
 * close-out is off at its site, or its work was Closed without it. A hidden
 * draft is kept as it is. It is shown to no one, holds nothing and can't be
 * confirmed. To act on the answer, hold the site's AI settings first.
 */
export async function draftHidden(
  db: Db,
  draft: CloseOutDraft | null,
  drafting: CloseOutDrafting,
): Promise<"ai_off" | "outlived" | null> {
  if (!draft || !draftHoldsClose(draft.state)) return null;
  if (!(await drafting(draft.site_id, db))) return "ai_off";
  return (await outlived(db, draft.id)) ? "outlived" : null;
}

/** The work order's draft as people may see it: null for a hidden one. */
export async function shownDraft(
  db: Db,
  workOrderId: string,
  drafting: CloseOutDrafting,
): Promise<CloseOutDraft | null> {
  const draft = await readDraft(db, workOrderId);
  return (await draftHidden(db, draft, drafting)) ? null : draft;
}

/** The hidden drafts at a site, by id, in order. */
export async function hiddenDraftsAt(
  db: Db,
  siteId: string,
  drafts: boolean,
): Promise<string[]> {
  const res = await db.query<{ id: string }>(
    `SELECT d.id FROM closeout_draft d
     WHERE d.site_id = $1 AND d.state IN ('drafting', 'ready')
       AND (NOT $2::boolean OR ${outlivedSql("d")})
     ORDER BY d.id`,
    [siteId, drafts],
  );
  return res.rows.map(({ id }) => id);
}

/** The draft as stored, hidden or not. What people get is `shownDraft`. */
export async function readDraft(
  db: Db,
  workOrderId: string,
): Promise<CloseOutDraft | null> {
  const res = await db.query("SELECT * FROM closeout_draft WHERE id = $1", [
    workOrderId,
  ]);
  return res.rows[0] ? closeOutDraftOf(res.rows[0]) : null;
}

/** Every decision on the work order's drafted fields, oldest first (AI rule 6). */
export async function aiFieldsOf(
  db: Db,
  workOrderId: string,
): Promise<CloseOutAiField[]> {
  const res = await db.query(
    "SELECT * FROM closeout_ai_field WHERE work_order_id = $1 ORDER BY sync_seq",
    [workOrderId],
  );
  return res.rows
    .map(closeOutAiFieldOf)
    .filter((f): f is CloseOutAiField => f !== null);
}

interface Job {
  workOrderId: string;
  siteId: string;
  mediaId: string;
  /** The draft's version after Hum set it drafting: an answer for an older one is dropped. */
  version: number;
}

/** Whether to set the draft drafting, given the draft now and the recording's digest. */
type Decide = (draft: CloseOutDraft | null, digest: string) => boolean;

/**
 * A newly verified recording drafts unless a draft is waiting, decided, or
 * already failed on this same note (Try again is the person's).
 */
const fromNewRecording: Decide = (draft, digest) =>
  draft === null ||
  (draft.state === "failed" && draft.source_digest !== digest);

/**
 * In `tx`, written as Hum: sets the work order's draft drafting from
 * `mediaId` under the work order's row lock, when the work order is neither
 * Closed nor Cancelled and `decide` says so. Null when there is nothing to send.
 */
async function setDrafting(
  tx: ActorTx,
  workOrderId: string,
  mediaId: string,
  decide: Decide,
): Promise<Job | null> {
  const order = await tx.client.query<{ site_id: string; status: string }>(
    "SELECT site_id, status FROM work_order WHERE id = $1 FOR NO KEY UPDATE",
    [workOrderId],
  );
  const o = order.rows[0];
  if (!o || o.status === "closed" || o.status === "cancelled") return null;
  const media = await tx.client.query<{ digest: string }>(
    "SELECT digest FROM media WHERE id = $1",
    [mediaId],
  );
  const digest = media.rows[0]?.digest;
  if (!digest) return null;
  const draft = await readDraft(tx.client, workOrderId);
  if (!decide(draft, digest)) return null;
  // Closed without it since it was picked: a write would make it look newer
  // than that Close, and bring it back.
  if (await outlived(tx.client, workOrderId)) return null;
  const written = draft
    ? await updateRecord<RecordFields>(tx, "closeout_draft", workOrderId, {
        state: "drafting",
        source_media_id: mediaId,
        failed_reason: null,
      })
    : await createRecord<RecordFields>(tx, "closeout_draft", {
        id: workOrderId,
        site_id: o.site_id,
        state: "drafting",
        source_media_id: mediaId,
        source_digest: digest,
        language: "en",
      });
  return {
    workOrderId,
    siteId: o.site_id,
    mediaId,
    version: written.version,
  };
}

/**
 * Whether the draft is still the one this job was claimed for, on work nobody
 * has finished without it. Asked as the recording is about to leave, with the
 * AI settings held: work can be closed by hand and reopened since the claim,
 * while AI was off. The work order is locked before its draft, as every other
 * writer locks them, so a Close is saved before this or after.
 */
async function stillWanted(db: Db, job: Job): Promise<boolean> {
  const order = await db.query<{ status: string }>(
    "SELECT status FROM work_order WHERE id = $1 FOR NO KEY UPDATE",
    [job.workOrderId],
  );
  const status = order.rows[0]?.status;
  if (!status || status === "closed" || status === "cancelled") return false;
  const draft = await db.query(
    `SELECT 1 FROM closeout_draft d
     WHERE d.id = $1 AND d.state = 'drafting' AND d.version = $2
       AND NOT ${outlivedSql("d")}`,
    [job.workOrderId, job.version],
  );
  return (draft.rowCount ?? 0) > 0;
}

/** The newest live, verified recording on the work order. */
async function newestRecording(db: Db, workOrderId: string) {
  const res = await db.query<{ id: string; digest: string }>(
    `SELECT id, digest FROM media
     WHERE work_order_id = $1 AND kind = 'recording' AND verified_at IS NOT NULL
       AND deleted_at IS NULL AND purged_at IS NULL
     ORDER BY created_at DESC, id DESC LIMIT 1`,
    [workOrderId],
  );
  return res.rows[0] ?? null;
}

async function bytesOf(db: Db, mediaId: string): Promise<Buffer | null> {
  const res = await db.query<{ data: Buffer | null }>(
    "SELECT data FROM media_part WHERE media_id = $1 ORDER BY part_index",
    [mediaId],
  );
  if (res.rows.length === 0 || res.rows.some((r) => r.data === null))
    return null;
  return Buffer.concat(res.rows.map((r) => r.data as Buffer));
}

/** What the gateway sends: only the fields `AI_FEATURES` lists. README's "Connect AI" documents them. */
async function payloadFor(
  db: Db,
  job: Job,
): Promise<Record<string, unknown> | null> {
  const media = await db.query<{ byte_size: string; purged_at: Date | null }>(
    "SELECT byte_size, purged_at FROM media WHERE id = $1",
    [job.mediaId],
  );
  const row = media.rows[0];
  if (
    !row ||
    row.purged_at ||
    Number(row.byte_size) > MAX_DRAFT_RECORDING_BYTES
  )
    return null;
  const recording = await bytesOf(db, job.mediaId);
  if (!recording) return null;
  const photo = await db.query<{ id: string }>(
    `SELECT id FROM media
     WHERE work_order_id = $1 AND comment_id IS NULL AND kind = 'photo' AND verified_at IS NOT NULL
       AND deleted_at IS NULL AND purged_at IS NULL AND byte_size <= $2
     ORDER BY created_at DESC, id DESC LIMIT 1`,
    [job.workOrderId, MAX_DRAFT_PHOTO_BYTES],
  );
  const photoId = photo.rows[0]?.id;
  const photoBytes = photoId ? await bytesOf(db, photoId) : null;
  const order = await db.query<{
    work_type: string;
    asset: string | null;
    asset_type: string | null;
    location: string;
    language: string;
  }>(
    `SELECT w.work_type, a.name AS asset, t.name AS asset_type, l.name AS location, s.language
     FROM work_order w JOIN site s ON s.id = w.site_id
     JOIN location l ON l.id = w.location_id
     LEFT JOIN asset a ON a.id = w.asset_id
     LEFT JOIN asset_type t ON t.id = a.asset_type_id
     WHERE w.id = $1`,
    [job.workOrderId],
  );
  const o = order.rows[0];
  if (!o) return null;
  const { lists } = await readCloseOutSetting(db, job.siteId);
  const typeLists =
    lists[o.work_type as keyof typeof lists] ?? lists.corrective;
  const offered = Object.fromEntries(
    pickLists.map((which) => [
      which,
      livePicks(typeLists[which]).map((e) => ({ key: e.key, name: e.name })),
    ]),
  );
  return {
    recording: recording.toString("base64"),
    ...(photoBytes ? { photos: [photoBytes.toString("base64")] } : {}),
    work_type: o.work_type,
    asset: [o.asset, o.asset_type ?? o.location].filter(Boolean).join(" · "),
    pick_lists: JSON.stringify(offered),
    language: o.language,
    typed: JSON.stringify(await closeOutValuesFor(db, job.workOrderId)),
    comments: (await workCommentSources(db, job.workOrderId)).map((comment) =>
      JSON.stringify(comment),
    ),
  };
}

const failureOf = ({
  reason,
}: Exclude<AiSendResult, { sent: true }>): DraftFailure =>
  reason === "site_off" || reason === "feature_off" ? "ai_off" : "unreachable";

export function createCloseOutDrafts({
  pool,
  gateway,
  now = Date.now,
}: {
  pool: Pool;
  /** Without it, no site drafts. */
  gateway?: AiGateway;
  now?: () => number;
}): CloseOutDraftsService {
  const inFlight = new Map<string, Promise<void>>();
  /** Verified recordings still being looked at, before their draft is sent. */
  const starting = new Set<Promise<void>>();
  const drafting: CloseOutDrafting = (siteId, db) =>
    gateway ? gateway.ready(siteId, FEATURE, db) : Promise.resolve(false);

  /**
   * Sets the work order's draft drafting from `mediaId` as Hum, under the
   * work order's row lock: a new draft, a cut-off one again, or (`again`)
   * a failed one. Null when there is nothing to send.
   */
  async function begin(
    workOrderId: string,
    mediaId: string,
    decide: Decide,
  ): Promise<Job | null> {
    try {
      return await withActor(pool, DRAFT_ACTOR, (tx) =>
        setDrafting(tx, workOrderId, mediaId, decide),
      );
    } catch (err) {
      // Someone decided the draft, or the work order closed, meanwhile.
      if (err instanceof pg.DatabaseError && err.code === "P0001") return null;
      throw err;
    }
  }

  /**
   * Keeps the answer for the draft it was sent for, unless someone decided
   * it or Hum sent it again since. A failed draft no longer holds Close, so
   * Complete work of a type that closes automatically may close (WO rule 10).
   */
  async function finish(
    job: Job,
    result:
      | {
          state: "ready";
          transcript: string;
          spoken_language: string;
          proposal: unknown;
        }
      | { state: "failed"; failed_reason: DraftFailure },
    /** What a ready draft was read from. */
    answer?: AiSendResult,
  ): Promise<void> {
    try {
      await withActor(pool, DRAFT_ACTOR, async (tx) => {
        // Before any other lock, and held until the draft is kept.
        const usable = answer && (await stillUsable(answer, tx.client));
        if (usable && !usable.sent)
          result = { state: "failed", failed_reason: failureOf(usable) };
        // The work order before its draft, as every other writer locks them.
        await tx.client.query(
          "SELECT 1 FROM work_order WHERE id = $1 FOR NO KEY UPDATE",
          [job.workOrderId],
        );
        const current = await tx.client.query<{
          state: string;
          version: number;
        }>(
          "SELECT state, version FROM closeout_draft WHERE id = $1 FOR UPDATE",
          [job.workOrderId],
        );
        const row = current.rows[0];
        if (row?.state !== "drafting" || row.version !== job.version) return;
        // Closed without it meanwhile: it stays as it was, also once reopened.
        if (await outlived(tx.client, job.workOrderId)) return;
        await updateRecord(
          tx,
          "closeout_draft",
          job.workOrderId,
          result.state === "ready"
            ? { ...result, proposal: JSON.stringify(result.proposal) }
            : result,
        );
        if (result.state === "failed")
          await closeIfAutomatic(tx, job.workOrderId, drafting);
      });
    } catch (err) {
      if (err instanceof pg.DatabaseError && err.code === "P0001") return;
      throw err;
    }
  }

  async function send(job: Job): Promise<void> {
    const payload = await payloadFor(pool, job);
    if (!payload)
      return finish(job, {
        state: "failed",
        failed_reason: "recording_unavailable",
      });
    const sent = await gateway?.send(
      job.siteId,
      FEATURE,
      payload,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      (db) => stillWanted(db, job),
    );
    // Nobody wants it any more, and nothing was sent: the draft stays as it is.
    if (sent && !sent.sent && sent.reason === "changed") return;
    if (!sent?.sent) {
      if (sent?.reason === "refused_field")
        console.error(`close-out draft refused ${sent.field}`);
      return finish(job, {
        state: "failed",
        failed_reason: sent ? failureOf(sent) : "ai_off",
      });
    }
    if (sent.status < 200 || sent.status > 299)
      return finish(job, { state: "failed", failed_reason: "unreachable" });
    const { lists } = await readCloseOutSetting(pool, job.siteId);
    const order = await pool.query<{ work_type: string }>(
      "SELECT work_type FROM work_order WHERE id = $1",
      [job.workOrderId],
    );
    const workType = order.rows[0]?.work_type as keyof typeof lists;
    const answer = parseDraftAnswer(
      sent.body,
      lists[workType] ?? lists.corrective,
    );
    if (!answer)
      return finish(job, { state: "failed", failed_reason: "malformed" });
    return finish(job, { state: "ready", ...answer }, sent);
  }

  /** Sends the job once in this process; a second ask for the same work order waits on the first. */
  function run(job: Job): Promise<void> {
    const running = inFlight.get(job.workOrderId);
    if (running) return running;
    const done = send(job)
      .catch((err) => {
        console.error(`could not draft close-out ${job.workOrderId}:`, err);
        return finish(job, {
          state: "failed",
          failed_reason: "unreachable",
        }).catch(() => {});
      })
      .finally(() => inFlight.delete(job.workOrderId));
    inFlight.set(job.workOrderId, done);
    return done;
  }

  /** Sends the draft the verify transaction set drafting from this recording; never throws. */
  async function startFrom(mediaId: string): Promise<void> {
    try {
      const claimed = await pool.query<{
        id: string;
        site_id: string;
        version: number;
      }>(
        `SELECT d.id, d.site_id, d.version FROM media m
         JOIN closeout_draft d ON d.id = m.work_order_id
         WHERE m.id = $1 AND d.source_media_id = m.id AND d.state = 'drafting'`,
        [mediaId],
      );
      const draft = claimed.rows[0];
      if (draft)
        await run({
          workOrderId: draft.id,
          siteId: draft.site_id,
          mediaId,
          version: draft.version,
        });
    } catch (err) {
      console.error(`could not start a close-out draft for ${mediaId}:`, err);
    }
  }

  return {
    drafting,

    async claim(tx, mediaId) {
      const found = await tx.client.query<{
        work_order_id: string | null;
        site_id: string;
        kind: string;
      }>("SELECT work_order_id, site_id, kind FROM media WHERE id = $1", [
        mediaId,
      ]);
      const media = found.rows[0];
      const workOrderId = media?.work_order_id;
      if (!workOrderId || media.kind !== "recording") return;
      // AI off at the site: nothing is sent and nothing is kept.
      if (!(await drafting(media.site_id, tx.client))) return;
      try {
        await asSystem(tx, "draft_claim", [DRAFT_ACTOR], (system) =>
          setDrafting(system, workOrderId, mediaId, fromNewRecording),
        );
      } catch (err) {
        // The recording verifies all the same.
        if (err instanceof pg.DatabaseError && err.code === "P0001") return;
        throw err;
      }
    },

    recordingVerified(mediaId) {
      const started = startFrom(mediaId).finally(() =>
        starting.delete(started),
      );
      starting.add(started);
      return started;
    },

    async retry(personId, workOrderId) {
      const checked = await withActor(pool, personId, async (tx) => {
        const allowed = await lockForDraft(tx, personId, workOrderId);
        if ("error" in allowed)
          return allowed.error === "wrong_site"
            ? ({ error: "not_found" } as const)
            : allowed;
        const draft = await readDraft(tx.client, workOrderId);
        if (draft?.state === "dismissed" || draft?.state === "confirmed")
          return { error: "work_order_closeout_draft_decided" } as const;
        const hidden = await draftHidden(tx.client, draft, drafting);
        if (hidden)
          return {
            error:
              hidden === "ai_off"
                ? "work_order_closeout_draft_ai_off"
                : "work_order_closeout_draft_missing",
          } as const;
        const note = await newestRecording(tx.client, workOrderId);
        if (!note)
          return { error: "work_order_closeout_draft_missing" } as const;
        return { siteId: allowed.order.site_id, note, draft };
      });
      if ("error" in checked) return checked as WorkOrderError;
      // Drafting or ready already: nothing to try again.
      if (checked.draft && checked.draft.state !== "failed")
        return { ok: true };
      if (!(await drafting(checked.siteId)))
        return { error: "work_order_closeout_draft_ai_off" };
      const job = await begin(
        workOrderId,
        checked.note.id,
        (draft) => draft === null || draft.state === "failed",
      );
      if (job) void run(job);
      return { ok: true };
    },

    async sweep() {
      const stale = await pool.query<{ id: string; source_media_id: string }>(
        `SELECT d.id, d.source_media_id FROM closeout_draft d
         JOIN work_order w ON w.id = d.id
         WHERE d.state = 'drafting' AND d.updated_at < $1
           AND NOT ${outlivedSql("d")}
           AND w.status NOT IN ('closed', 'cancelled')
         ORDER BY d.updated_at LIMIT 50`,
        [new Date(now() - DRAFT_STALE_MS)],
      );
      let sent = 0;
      for (const { id, source_media_id } of stale.rows) {
        if (inFlight.has(id)) continue;
        const job = await begin(
          id,
          source_media_id,
          (draft) =>
            draft?.state === "drafting" &&
            draft.updated_at !== null &&
            Date.parse(draft.updated_at) < now() - DRAFT_STALE_MS,
        );
        if (!job) continue;
        sent += 1;
        void run(job);
      }
      return sent;
    },

    async idle() {
      while (starting.size > 0 || inFlight.size > 0)
        await Promise.all([...starting, ...inFlight.values()]);
    },
  };
}
