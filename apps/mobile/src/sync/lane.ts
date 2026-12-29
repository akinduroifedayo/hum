import {
  type DeleteFile,
  type DeviceStore,
  type MediaParts,
  type MediaTransport,
  type ReadPart,
  SyncEngine,
  type Transport,
  TransportError,
} from "@hum/sync/device";
import type { Connection } from "../shell/sync.ts";
import { type TokenLoss, watchCall, watchSession } from "./person-store.ts";

export const RETRY_MS = 5_000;

export const REQUEST_MS = 8_000;

/** A media part is up to 1 MiB, which a weak signal can take well over 8 s to send (#160). */
export const MEDIA_PART_MS = 60_000;

export const SAVED_MS = 4_000;

export interface LaneStatus {
  pending: number;
  saved: number;

  uploading: { done: number; total: number } | null;
  connection: Connection;

  failureId: number | null;
}

export type Trigger = "sync" | "try-again";

type SyncFinished = (
  synced: boolean,
  kind: Outcome["kind"] | "skipped",
) => void;

export interface SyncLane {
  /** Reports the run requested here, including a run queued behind another. */
  sync(trigger?: Trigger, finished?: SyncFinished): void;
  setLink(up: boolean): void;
  setActive(active: boolean): void;

  serverAnswered(): void;

  retire(): void;
}

type Outcome =
  | { kind: "synced" }
  | { kind: "no-answer" }
  | { kind: "failed"; cause: string; retry: boolean }
  | { kind: "lost" };

function outcomeOf(err: unknown): Outcome {
  if (!(err instanceof TransportError))
    return { kind: "failed", cause: "device", retry: false };
  if (err.status === undefined) return { kind: "no-answer" };
  if (err.status === 401) return { kind: "lost" };
  return {
    kind: "failed",
    cause: `${err.status} ${err.error ?? ""}`,
    retry: err.status >= 500,
  };
}

/**
 * Files on their way whose details already left the outbox, so a photo
 * counts once in Queued and Uploading (#160).
 */
function filesOf(store: DeviceStore): number {
  return Math.max(
    0,
    store.mediaInFlight() -
      store
        .outbox()
        .filter((e) => e.change.table === "media" && e.state !== "sent").length,
  );
}

/** Unsent changes and files Hum hasn't verified: what the header counts. */
export function pendingOf(store: DeviceStore): number {
  return store.pendingCount() + filesOf(store);
}

export function syncLane(options: {
  syncIdentity?: string;
  store: DeviceStore;

  transport: Transport & MediaTransport;
  /** Reads a photo's or recording's file; without it no files upload (#160). */
  readPart?: ReadPart;
  /** Deletes a file's copy once Hum verifies it; without it copies stay (#282). */
  deleteFile?: DeleteFile;
  linkUp: boolean;
  active: boolean;
  onStatus: (status: LaneStatus) => void;
  onSynced: () => void;
  onLost: (error: TokenLoss) => void;
}): SyncLane {
  const { store } = options;
  if (options.syncIdentity !== undefined)
    store.beginSession(options.syncIdentity);
  let { linkUp, active } = options;
  const lifetime = new AbortController();
  const { signal } = lifetime;
  let running = false;
  let again: Trigger | null = null;
  let queued: SyncFinished[] = [];
  let answered: Connection = "online";
  let uploading: LaneStatus["uploading"] = null;
  let heard = false;
  let sendingFiles = false;
  let failure: { id: number; cause: string } | null = null;
  let failures = 0;
  let lastError: unknown;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let savedTimer: ReturnType<typeof setTimeout> | undefined;
  let cancelRequest: (() => void) | undefined;

  // Their records read Uploading until a pull brings Hum's copy (#263).
  const awaitingCopy = () =>
    store.outbox().filter((e) => e.awaitingCopy).length;

  const files = () => filesOf(store);

  const emit = () => {
    if (signal.aborted) return;
    const waiting = awaitingCopy();
    const pending = pendingOf(store);
    options.onStatus({
      pending,
      saved: store.pendingCount("saved_on_device"),
      uploading:
        linkUp &&
        uploading &&
        (heard || sendingFiles || store.pendingCount("uploading") > 0)
          ? uploading
          : waiting > 0
            ? { done: waiting, total: waiting + pending }
            : null,
      connection: !linkUp ? "offline" : heard ? "online" : answered,
      failureId: failure?.id ?? null,
    });
  };

  const guard =
    <A, R>(
      call: (request: A, signal: AbortSignal) => Promise<R>,
      ms = REQUEST_MS,
    ) =>
    async (request: A): Promise<R> => {
      if (signal.aborted) throw new TransportError("session sync stopped");
      const attempt = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const deadline = new Promise<never>((_, reject) => {
        cancelRequest = () => {
          attempt.abort();
          reject(new TransportError("sync request stopped before an answer"));
        };
        timer = setTimeout(cancelRequest, ms);
      });
      try {
        return await Promise.race([call(request, attempt.signal), deadline]);
      } catch (error) {
        lastError = error;
        throw error;
      } finally {
        clearTimeout(timer);
        cancelRequest = undefined;
      }
    };

  const lostSession = (error: TokenLoss) => {
    if (signal.aborted) return;
    retire();
    options.onLost(error);
  };
  const guarded = watchSession(
    {
      push: guard((r, requestSignal) =>
        options.transport.push(r, requestSignal),
      ),
      pull: guard((r, requestSignal) =>
        options.transport.pull(r, requestSignal),
      ),
    },
    lostSession,
  );
  const mediaParts = watchCall(
    guard((id: string, requestSignal) =>
      options.transport.mediaParts(id, requestSignal),
    ),
    lostSession,
  );
  const putMediaPart = watchCall(
    guard(
      (
        part: { id: string; index: number; bytes: Uint8Array; sha256: string },
        requestSignal,
      ) =>
        options.transport.putMediaPart(
          part.id,
          part.index,
          part.bytes,
          part.sha256,
          requestSignal,
        ),
      MEDIA_PART_MS,
    ),
    lostSession,
  );
  // Files show Uploading the way queued work does: while Hum answered last.
  const sendingFile = () => {
    sendingFiles = answered === "online";
    const done = uploading?.done ?? awaitingCopy();
    uploading = {
      done,
      total: Math.max(
        uploading?.total ?? 0,
        done + store.pendingCount() + files(),
      ),
    };
    emit();
  };
  const fileAnswered = (parts: MediaParts) => {
    if (signal.aborted) return parts;
    heard = true;
    if (parts.verified_at && uploading)
      uploading = {
        total: uploading.total,
        done: Math.min(uploading.total, uploading.done + 1),
      };
    return parts;
  };
  const media = options.readPart
    ? {
        readPart: options.readPart,
        deleteFile: options.deleteFile,
        transport: {
          async mediaParts(id: string) {
            sendingFile();
            return fileAnswered(await mediaParts(id));
          },
          async putMediaPart(
            id: string,
            index: number,
            bytes: Uint8Array,
            sha256: string,
          ) {
            sendingFile();
            return fileAnswered(
              await putMediaPart({ id, index, bytes, sha256 }),
            );
          },
        },
      }
    : undefined;
  const engine = new SyncEngine(
    store,
    {
      async push(request) {
        const done = uploading?.done ?? awaitingCopy();
        uploading = { done, total: done + store.pendingCount() + files() };
        emit();
        const response = await guarded.push(request);
        if (signal.aborted) return response;
        heard = true;
        uploading = {
          total: uploading.total,
          done: Math.min(
            uploading.total,
            uploading.done + response.receipts.length,
          ),
        };
        return response;
      },
      pull(request) {
        emit();
        return guarded.pull(request);
      },
    },
    undefined,
    media,
  );

  const queueSavedSoon = () => {
    if (savedTimer !== undefined || store.pendingCount("saved_on_device") === 0)
      return;
    savedTimer = setTimeout(() => {
      savedTimer = undefined;
      if (signal.aborted) return;
      store.queueSaved();
      emit();
    }, SAVED_MS);
  };

  const run = async (trigger: Trigger, finished: SyncFinished[]) => {
    clearTimeout(retryTimer);
    queueSavedSoon();
    if (!linkUp || !active) {
      emit();
      for (const done of finished) done(false, "skipped");
      return;
    }
    running = true;
    lastError = undefined;
    let outcome: Outcome;
    try {
      const pulled =
        (await engine.push(signal, answered === "online")) &&
        (await engine.uploadMedia(signal)) &&
        (await engine.pull(signal)) &&
        (store.mediaToUpload().length === 0 ||
          (await engine.uploadMedia(signal)));
      outcome = pulled
        ? { kind: "synced" }
        : lastError
          ? outcomeOf(lastError)
          : { kind: "failed", cause: "unanswered", retry: true };
    } catch (err) {
      outcome = outcomeOf(err);
    }
    running = false;
    if (signal.aborted) {
      for (const done of finished) done(false, "skipped");
      return;
    }
    queueSavedSoon();
    uploading = null;
    heard = false;
    sendingFiles = false;
    if (outcome.kind === "synced") {
      answered = "online";
      failure = null;
    } else if (outcome.kind === "no-answer") answered = "offline";
    else if (outcome.kind === "failed") {
      answered = "online";
      if (failure?.cause !== outcome.cause || trigger === "try-again")
        failure = { id: ++failures, cause: outcome.cause };
    }
    emit();
    if (outcome.kind === "synced") options.onSynced();
    // Missing receipts keep the lane's retry policy, but confirm no refusal.
    const kind =
      outcome.kind === "failed" && outcome.cause === "unanswered"
        ? "no-answer"
        : outcome.kind;
    for (const done of finished) done(kind === "synced", kind);
    if (again) {
      const next = again;
      const waiting = queued;
      again = null;
      queued = [];
      run(next, waiting);
    } else if (
      linkUp &&
      active &&
      (outcome.kind === "no-answer" ||
        (outcome.kind === "failed" && outcome.retry))
    )
      retryTimer = setTimeout(() => sync(), RETRY_MS);
  };

  const sync = (trigger: Trigger = "sync", finished?: SyncFinished) => {
    if (signal.aborted) {
      finished?.(false, "skipped");
      return;
    }
    if (running) {
      again = again === "try-again" ? "try-again" : trigger;
      if (finished) queued.push(finished);
      emit();
    } else run(trigger, finished ? [finished] : []);
  };

  const retire = () => {
    lifetime.abort();
    clearTimeout(retryTimer);
    clearTimeout(savedTimer);
    cancelRequest?.();
    store.releaseInterruptedUploads();
    for (const done of queued) done(false, "skipped");
    queued = [];
  };

  return {
    sync,
    setLink(up) {
      if (signal.aborted || up === linkUp) return;
      linkUp = up;
      if (up) sync();
      else {
        clearTimeout(retryTimer);
        emit();
      }
    },
    setActive(now) {
      if (signal.aborted || now === active) return;
      active = now;
      if (now) sync();
      else clearTimeout(retryTimer);
    },
    serverAnswered() {
      if (answered === "offline") sync();
    },
    retire,
  };
}
