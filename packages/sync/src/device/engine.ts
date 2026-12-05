import type { DeviceStore } from "./store.ts";
import { type Transport, TransportError } from "./transport.ts";

const MAX_FLAG_PHOTOS_PER_PUSH = 2;

/**
 * Moves changes between the device store and the server. Every step is safe
 * to cut off at any point: an unanswered change stays in the outbox and is
 * sent again, and the server applies each change_id once.
 */
export class SyncEngine {
  private readonly store: DeviceStore;
  private readonly transport: Transport;
  private readonly batchSize: number;

  constructor(store: DeviceStore, transport: Transport, batchSize = 50) {
    this.store = store;
    this.transport = transport;
    this.batchSize = batchSize;
  }

  /**
   * Sends the outbox in order. False when the connection failed; the rest
   * waits. Queued work shows Uploading during a try while `answering` (Hum
   * answered the last one); a save shows it only once Hum answers in this
   * push, so nothing steps back to Saved on device (#263).
   */
  async push(signal?: AbortSignal, answering = true): Promise<boolean> {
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
        ({ receipts } = await this.transport.push({ changes: batch }, signal));
      } catch (err) {
        if (!signal?.aborted) {
          const reason =
            err instanceof TransportError && err.status === undefined
              ? "offline-on-first-attempt"
              : "retry";
          this.store.markQueued(ids, reason);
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
      let response: Awaited<ReturnType<Transport["pull"]>>;
      try {
        response = await this.transport.pull(
          { cursors: this.store.cursors() },
          signal,
        );
      } catch (err) {
        if (signal?.aborted) return false;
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
      this.store.applyPull(response);
      if (!response.pages.some((p) => p.more)) return true;
    }
  }

  async syncUntilDrained(maxRounds = 25): Promise<void> {
    for (let round = 0; round < maxRounds; round++) {
      const pushed = await this.push();
      const pulled = pushed && (await this.pull());
      if (pulled && this.store.pendingCount() === 0) return;
    }
    throw new Error(
      `sync did not drain in ${maxRounds} rounds; ${this.store.pendingCount()} changes still waiting`,
    );
  }
}
