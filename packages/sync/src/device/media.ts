import { sha256Hex } from "../sha256.ts";
import type { DeviceStore, MediaFile } from "./store.ts";
import { TransportError } from "./transport.ts";

/** What Hum holds of a file: the parts it has, and when it verified the whole. */
export interface MediaParts {
  received: number[];
  verified_at: string | null;
}

/** The media parts route (#160). Any failure is thrown as a `TransportError`. */
export interface MediaTransport {
  mediaParts(mediaId: string, signal?: AbortSignal): Promise<MediaParts>;
  putMediaPart(
    mediaId: string,
    index: number,
    bytes: Uint8Array,
    sha256: string,
    signal?: AbortSignal,
  ): Promise<MediaParts>;
}

/** Reads `length` bytes of a file on the device from `offset`. */
export type ReadPart = (
  path: string,
  offset: number,
  length: number,
) => Promise<Uint8Array>;

/** Deletes a file on the device; a file already gone is fine. */
export type DeleteFile = (path: string) => Promise<void>;

/** Answers that end a file's upload with Needs review: its bytes can't make the file it described. */
const FAILED = new Set([
  "media_digest_mismatch",
  "part_mismatch",
  "part_size_wrong",
  "part_hash_wrong",
  "part_out_of_range",
]);

type Step = "next_file" | "stop";

async function uploadOne(
  store: DeviceStore,
  transport: MediaTransport,
  readPart: ReadPart,
  file: MediaFile,
  signal?: AbortSignal,
): Promise<Step> {
  const answered = (parts: MediaParts) =>
    store.mediaAnswered(file.media_id, {
      received: parts.received.length,
      verified: parts.verified_at !== null,
    });
  const held = await transport.mediaParts(file.media_id, signal);
  answered(held);
  if (held.verified_at) return "next_file";
  const have = new Set(held.received);
  const missing = Array.from({ length: file.part_count }, (_, i) => i).filter(
    (i) => !have.has(i),
  );
  // Every part is in but the file isn't verified: sending the last part
  // again makes Hum check the whole file.
  for (const index of missing.length > 0 ? missing : [file.part_count - 1]) {
    if (signal?.aborted) return "stop";
    const offset = index * file.part_size;
    const length = Math.min(file.part_size, file.byte_size - offset);
    let bytes: Uint8Array;
    try {
      bytes = await readPart(file.path, offset, length);
    } catch {
      store.mediaEnded(file.media_id, "failed", "file_missing");
      return "next_file";
    }
    if (bytes.length !== length) {
      store.mediaEnded(file.media_id, "failed", "file_changed");
      return "next_file";
    }
    const parts = await transport.putMediaPart(
      file.media_id,
      index,
      bytes,
      sha256Hex(bytes),
      signal,
    );
    answered(parts);
    if (parts.verified_at) return "next_file";
  }
  return "next_file";
}

/**
 * Sends every file Hum holds the details of, part by part, until Hum
 * verifies it. Each round starts from what Hum says it holds, so a restart,
 * a lost reply or a part cut off midway costs at most that part again.
 * False when the connection failed; the rest waits for the next round.
 */
export async function uploadMedia(
  store: DeviceStore,
  transport: MediaTransport,
  readPart: ReadPart,
  signal?: AbortSignal,
): Promise<boolean> {
  for (const file of store.mediaToUpload()) {
    if (signal?.aborted) return false;
    try {
      if (
        (await uploadOne(store, transport, readPart, file, signal)) === "stop"
      )
        return false;
    } catch (err) {
      if (signal?.aborted || !(err instanceof TransportError)) throw err;
      if (err.status !== undefined) store.heardFromHum();
      if (err.status === 410)
        store.mediaEnded(file.media_id, "gone", "media_gone");
      else if (err.error && FAILED.has(err.error))
        store.mediaEnded(file.media_id, "failed", err.error);
      // Hum doesn't have its details yet, or this person can't reach it now.
      else if (err.status === 404 || err.error === "media_unknown") continue;
      else return false;
    }
  }
  return true;
}

/**
 * Deletes this device's copy of each file Hum verified (#282): from then on
 * it reads from Hum. The copy goes before its path, so a rerun after a stop
 * at any point finishes the job. A copy that won't delete waits for the next
 * round.
 */
export async function pruneVerifiedFiles(
  store: DeviceStore,
  deleteFile: DeleteFile,
): Promise<void> {
  for (const { media_id, path } of store.verifiedCopies()) {
    try {
      await deleteFile(path);
    } catch {
      continue;
    }
    store.copyDeleted(media_id);
  }
}
