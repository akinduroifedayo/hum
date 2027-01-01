import {
  MAX_CHANGES_PER_PUSH,
  type PushRequest,
  type PushResponse,
} from "../protocol.ts";
import {
  type DeleteFile,
  type MediaTransport,
  pruneVerifiedFiles,
  type ReadPart,
  uploadMedia,
} from "./media.ts";
import type { DeviceStore } from "./store.ts";
import { type Transport, TransportError } from "./transport.ts";

const MAX_FLAG_PHOTOS_PER_PUSH = 2;

interface EngineMedia {
  transport: MediaTransport;
  readPart: ReadPart;
  deleteFile?: DeleteFile;
}

/**
 * Hands a guest's unanswered changes to Hum once their access ended (#177,
 * Roles rule 8), through the session that end closed. Hum keeps the queued
 * assigned work as review entries and answers only those, each with a
 * receipt that names the entry; every other change stays on the phone, and
 * so do the bytes of every photo and recording. False when Hum couldn't be
 * reached or refused the token: nothing changes on the phone.
 */
export async function keepForReview(
  store: DeviceStore,
  send: (request: PushRequest) => Promise<PushResponse>,
): Promise<boolean> {
  const changes = store.unansweredChanges(MAX_CHANGES_PER_PUSH);
  if (changes.length === 0) return true;
  let answer: PushResponse;
  try {
    answer = await send({ changes });
  } catch (err) {
    if (err instanceof TransportError) return false;
    throw err;
  }
  store.applyReceipts(answer.receipts.filter((r) => r.outcome === "late"));
  return true;
}

/**
 * Moves changes between the device store and the server. Every step is safe
 * to cut off at any point: an unanswered change stays in the outbox and is
 * sent again, and the server applies each change_id once.
 */
export class SyncEngine {
  private readonly store: DeviceStore;
  private readonly transport: Transport;
  private readonly batchSize: number;
  private readonly media: EngineMedia | undefined;

  /**
   * With `media`, it also uploads the files of photos and recordings (#160),
   * and with its `deleteFile`, deletes each copy Hum verified (#282).
   */
  constructor(
    store: DeviceStore,
    transport: Transport,
    batchSize = 50,
    media?: EngineMedia,
  ) {
    this.store = store;
    this.transport = transport;
    this.batchSize = batchSize;
    this.media = media;
  }

  /**
   * Sends the files of photos and recordings whose details Hum holds, after
   * a push, then deletes the copies Hum verified. False when the connection
   * failed.
   */
  async uploadMedia(signal?: AbortSignal): Promise<boolean> {
    if (!this.media || signal?.aborted) return !signal?.aborted;
    if (this.store.restorePending()) return false;
    const sent = await uploadMedia(
      this.store,
      this.media.transport,
      this.media.readPart,
      signal,
    );
    if (this.media.deleteFile && !signal?.aborted)
      await pruneVerifiedFiles(this.store, this.media.deleteFile);
    return sent;
  }

  /**
   * Sends the outbox in order. False when the connection failed; the rest
   * waits. Queued work shows Uploading during a try while `answering` (Hum
   * answered the last one); a save shows it only once Hum answers in this
   * push, so nothing steps back to Saved on device (#263).
   */
  async push(signal?: AbortSignal, answering = true): Promise<boolean> {
    if (signal?.aborted) return false;
    if (this.store.restorePending() && !(await this.pull(signal))) return false;
    if (signal?.aborted) return false;
    let shown: ("saved_on_device" | "queued")[] = answering ? ["queued"] : [];
    for (;;) {
      const queued = this.store.oldestQueuedPerRecord(this.batchSize);
      let photos = 0;
      const firstDeferred = queued.findIndex(
        (change) =>
          change.table === "equipment_flag_photo" &&
          ++photos > MAX_FLAG_PHOTOS_PER_PUSH,
      );
      const batch = firstDeferred < 0 ? queued : queued.slice(0, firstDeferred);
      if (batch.length === 0) return true;
      const ids = batch.map((c) => c.change_id);
      this.store.markUploading(ids, shown);
      let receipts: Awaited<ReturnType<Transport["push"]>>["receipts"];
      try {
        // A later pull cannot supply the missing origin of an inherited edit.
        const changes = batch.map((change) => ({
          queued_install: null,
          ...change,
        }));
        ({ receipts } = await this.transport.push({ changes }, signal));
      } catch (err) {
        if (!signal?.aborted) {
          const offline =
            err instanceof TransportError && err.status === undefined;
          if (err instanceof TransportError && !offline)
            this.store.heardFromHum();
          this.store.markQueued(
            ids,
            offline ? "offline-on-first-attempt" : "retry",
          );
        }
        return false;
      }
      if (signal?.aborted) return false;
      shown = ["saved_on_device", "queued"];
      this.store.applyReceipts(receipts);
      this.store.markQueued(ids, "retry");
      const answered = new Set(receipts.map((r) => r.change_id));
      if (!ids.some((id) => answered.has(id))) return false;
    }
  }

  /**
   * Pulls every site until no page has more. False when the connection
   * failed. A site whose cursor the server refuses is downloaded again from
   * the start; refused again after that, the error is thrown.
   */
  async pull(signal?: AbortSignal): Promise<boolean> {
    if (signal?.aborted) return false;
    const restarted = new Set<string>();
    for (;;) {
      const pending = this.store.readablePmStatuses();
      const unavailable = this.store.refusedRecordsNow();
      let response: Awaited<ReturnType<Transport["pull"]>>;
      try {
        response = await this.transport.pull(
          { cursors: this.store.cursors() },
          signal,
        );
      } catch (err) {
        if (signal?.aborted) return false;
        if (err instanceof TransportError && err.status !== undefined)
          this.store.heardFromHum();
        const refused =
          err instanceof TransportError ? err.refusedCursors : undefined;
        if (!refused) return false;
        if (refused.some((site) => restarted.has(site))) throw err;
        for (const site of refused) {
          this.store.startRedownload(site);
          restarted.add(site);
        }
        continue;
      }
      if (signal?.aborted) return false;
      if (
        this.store.restorePending() &&
        !response.sites.every((site) =>
          response.pages.some((page) => page.site_id === site),
        )
      )
        return false;
      this.store.applyPull(response, pending, unavailable);
      if (!response.pages.some((p) => p.more)) return true;
    }
  }

  async syncUntilDrained(maxRounds = 25): Promise<void> {
    for (let round = 0; round < maxRounds; round++) {
      const pushed = await this.push();
      const uploaded = pushed && (await this.uploadMedia());
      const pulled = uploaded && (await this.pull());
      if (
        pulled &&
        this.store.pendingCount() === 0 &&
        this.store.mediaInFlight() === 0
      )
        return;
    }
    throw new Error(
      `sync did not drain in ${maxRounds} rounds; ${this.store.pendingCount()} changes and ${this.store.mediaInFlight()} files still waiting`,
    );
  }
}
