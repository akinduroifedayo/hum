import { type Transport, TransportError } from "@hum/sync/device";

/** 32-bit FNV-1a, as 8 hex digits: short, stable, and plain enough for a file name. */
function shortHash(text: string): string {
  let hash = 0x811c9dc5;
  for (const char of new TextEncoder().encode(text)) {
    hash ^= char;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/**
 * One sync store per server and person (Foundation rule 8): a person's queued
 * changes stay in their own file, so another person on this phone neither
 * sees nor sends them, and they upload when that person signs in again.
 */
export function storeFileName(server: string, personId: string): string {
  return `hum-sync-${shortHash(server)}-${personId.replace(/[^A-Za-z0-9-]/g, "")}.db`;
}

/** The folder a person's photos and recordings wait in until Hum verifies them, by the same rule (#160). */
export function mediaFolderName(server: string, personId: string): string {
  return `hum-media-${shortHash(server)}-${personId.replace(/[^A-Za-z0-9-]/g, "")}`;
}

/** The folder of main photos kept for a person's assigned work, by the same rule (#298). */
export function picturesFolderName(server: string, personId: string): string {
  return `hum-pictures-${shortHash(server)}-${personId.replace(/[^A-Za-z0-9-]/g, "")}`;
}

/** The folder of document copies kept for a person's assigned work, by the same rule (#173). */
export function documentsFolderName(server: string, personId: string): string {
  return `hum-documents-${shortHash(server)}-${personId.replace(/[^A-Za-z0-9-]/g, "")}`;
}

/** The folder a person's offline document notes and cached metadata live in, by the same rule (#1104). */
export function documentNotesFolderName(
  server: string,
  personId: string,
): string {
  return `hum-doc-notes-${shortHash(server)}-${personId.replace(/[^A-Za-z0-9-]/g, "")}`;
}

/** The folder a person's saved notification list lives in, by the same rule (#413). */
export function notificationsFolderName(
  server: string,
  personId: string,
): string {
  return `hum-notifications-${shortHash(server)}-${personId.replace(/[^A-Za-z0-9-]/g, "")}`;
}

/**
 * How a 401 ended the token: the session ended, a guest's access ended
 * (#176; the app asks Hum why), or any other 401, signed out.
 */
export type TokenLoss =
  | "restored"
  | "signed_out"
  | "session_ended"
  | "guest_access_ended";

/**
 * Tells the app when the server refuses the token. A dropped connection is
 * passed on unchanged (the engine retries later).
 */
export function watchSession(
  transport: Transport,
  onLost: (error: TokenLoss) => void,
): Transport {
  const watch = <A, R>(call: (request: A) => Promise<R>) =>
    watchCall(call, onLost);
  return {
    push: watch((r) => transport.push(r)),
    pull: watch((r) => transport.pull(r)),
  };
}

/** One call watched the way `watchSession` watches push and pull (the media routes, #160). */
export function watchCall<A, R>(
  call: (request: A) => Promise<R>,
  onLost: (error: TokenLoss) => void,
): (request: A) => Promise<R> {
  return async (request) => {
    try {
      return await call(request);
    } catch (err) {
      if (err instanceof TransportError && err.status === 401)
        onLost(
          err.error === "restored" ||
            err.error === "session_ended" ||
            err.error === "guest_access_ended"
            ? err.error
            : "signed_out",
        );
      throw err;
    }
  };
}
