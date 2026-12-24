import {
  type DocumentFile,
  type DocumentFileInput,
  type DocumentPowers,
  type DocumentSource,
  type DocumentSummary,
  type DocumentUpload,
  documentViewOf,
  MEDIA_PART_BYTES,
  type MediaParts,
  type OwnerDocuments,
  partCountOf,
} from "@hum/session";
import { words } from "./documents-copy.ts";
import { reconnectWatch } from "./shell/reconnect.ts";

/**
 * Technical documents on the web (#172): the pure parts of picking,
 * hashing and uploading a file, and of showing a list that refreshes.
 */

/**
 * A form's send action (Upload, Send note) needs a connection, so offline it
 * is hidden, not greyed (DESIGN.md), and what was typed or picked stays. A
 * send already under way keeps its button until it settles.
 */
export function showsSend(online: boolean, sending: boolean): boolean {
  return online || sending;
}

export type FilledAction = "note" | "approve" | "download";

/**
 * The one filled button in a document (DESIGN.md › Document, web): Send note
 * while the note form offers it, else Approve vN while that version waits for
 * this person, else Download where Hum can't show the file. Any other of the
 * three is outlined.
 */
export function filledAction(shown: {
  note: boolean;
  approve: boolean;
  download: boolean;
}): FilledAction | null {
  if (shown.note) return "note";
  if (shown.approve) return "approve";
  return shown.download ? "download" : null;
}

/** Lower-case hex of some bytes. */
export function hexOf(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(
    await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>),
  );
}

/** One part of a file: where it starts and how long it is. */
export interface PartRange {
  index: number;
  start: number;
  end: number;
}

export function partRanges(size: number, partSize: number): PartRange[] {
  return Array.from({ length: partCountOf(size, partSize) }, (_, index) => ({
    index,
    start: index * partSize,
    end: Math.min(size, (index + 1) * partSize),
  }));
}

/**
 * The digest Hum keeps for a file whose parts are `partSize` long: the
 * SHA-256 of the parts' raw SHA-256s, in order (the media upload contract).
 */
export async function hashFile(bytes: Uint8Array, partSize: number) {
  const parts: PreparedFile["parts"] = [];
  const hashes = new Uint8Array(partCountOf(bytes.length, partSize) * 32);
  for (const range of partRanges(bytes.length, partSize)) {
    const part = bytes.subarray(range.start, range.end);
    const hash = await sha256(part);
    parts.push({ bytes: part, sha256: hexOf(hash) });
    hashes.set(hash, range.index * 32);
  }
  return { digest: hexOf(await sha256(hashes)), parts };
}

/** A picked file, read and hashed once, ready to describe and upload. */
export interface PreparedFile {
  meta: DocumentFileInput;
  /** Each part's bytes and lower-case hex SHA-256. */
  parts: Array<{ bytes: Uint8Array; sha256: string }>;
}

/**
 * Reads and hashes a file the way Hum checks it: the digest is the SHA-256
 * of the parts' raw SHA-256s, in order (the media upload contract).
 */
export async function prepareFile(
  file: { name: string; type: string; size: number; bytes: Uint8Array },
  versionId: string,
  partSize = MEDIA_PART_BYTES,
): Promise<PreparedFile> {
  const { parts, digest } = await hashFile(file.bytes, partSize);
  return {
    meta: {
      version_id: versionId,
      file_name: file.name,
      mime_type: file.type || "application/octet-stream",
      byte_size: file.size,
      part_size: partSize,
      part_count: parts.length,
      digest,
    },
    parts,
  };
}

export type UploadStep<E> =
  | { ok: true; value: MediaParts }
  | { ok: false; error: E };

/** What an upload needs from Hum, so it can run against a fake in tests. */
export interface UploadPorts<E> {
  start(
    meta: DocumentFileInput,
  ): Promise<{ ok: true; value: DocumentUpload } | { ok: false; error: E }>;
  parts(versionId: string): Promise<UploadStep<E>>;
  put(
    versionId: string,
    index: number,
    bytes: Uint8Array,
    sha256: string,
  ): Promise<UploadStep<E>>;
}

/**
 * Starts the version (the same version id again answers the same one),
 * asks what Hum holds, then sends each missing part. A retry after a
 * failure therefore sends only what is still missing.
 */
export async function uploadFile<E>(
  file: PreparedFile,
  ports: UploadPorts<E>,
  onProgress: (sentBytes: number) => void = () => {},
): Promise<{ ok: true; value: DocumentUpload } | { ok: false; error: E }> {
  const started = await ports.start(file.meta);
  if (!started.ok) return started;
  const id = started.value.version_id;
  const held = await ports.parts(id);
  if (!held.ok) return held;
  if (held.value.verified_at) {
    onProgress(file.meta.byte_size);
    return started;
  }
  const have = new Set(held.value.received);
  let sent = file.parts
    .filter((_, i) => have.has(i))
    .reduce((n, p) => n + p.bytes.length, 0);
  onProgress(sent);
  for (const [index, part] of file.parts.entries()) {
    if (have.has(index)) continue;
    const put = await ports.put(id, index, part.bytes, part.sha256);
    if (!put.ok) return put;
    sent += part.bytes.length;
    onProgress(sent);
  }
  return started;
}

/** Doc rule 9: the site's cap, judged before any byte is sent. */
export function isTooLarge(size: number, maxBytes: number): boolean {
  return size > maxBytes;
}

/** Whole per cent, for a progress bar and its label. */
export function percentOf(sent: number, total: number): number {
  if (total <= 0) return 0;
  return Math.min(100, Math.floor((sent / total) * 100));
}

/** Where a version's bytes are; `download` saves the file instead of opening it. */
export function contentPath(versionId: string, download = false): string {
  return `/api/document-versions/${encodeURIComponent(versionId)}/content${
    download ? "?download=1" : ""
  }`;
}

export type DocumentIcon = "doc" | "image" | "table";

/** The icon lane: a picture, a spreadsheet, or a page for anything else. */
export function documentIconOf(
  fileName: string,
  mimeType: string,
): DocumentIcon {
  if (documentViewOf(mimeType) === "image") return "image";
  if (
    /\.(xlsx?|csv|ods)$/i.test(fileName) ||
    /spreadsheet|excel|csv/.test(mimeType)
  )
    return "table";
  return "doc";
}

/** A row's trailing lane: open inside Hum, or download (Doc rule 3). */
export function rowActionOf(row: DocumentSummary): "open" | "download" {
  return documentViewOf(row.newest.mime_type) === "download"
    ? "download"
    : "open";
}

/**
 * A list that loads, refreshes and fails: a failed refresh keeps the last
 * list it showed and offers Try again.
 */
export type ListState<T> =
  | { kind: "loading" }
  | { kind: "ready"; value: T; refreshing: boolean }
  | { kind: "failed"; last: T | null };

export type ListEvent<T> =
  | { kind: "refresh" }
  | { kind: "loaded"; value: T }
  | { kind: "failed" }
  | { kind: "denied" };

export function nextListState<T>(
  state: ListState<T>,
  event: ListEvent<T>,
): ListState<T> {
  switch (event.kind) {
    case "refresh":
      if (state.kind === "ready") return { ...state, refreshing: true };
      if (state.kind === "failed" && state.last !== null)
        return { kind: "ready", value: state.last, refreshing: true };
      return { kind: "loading" };
    case "loaded":
      return { kind: "ready", value: event.value, refreshing: false };
    case "denied":
      return { kind: "failed", last: null };
    case "failed":
      return {
        kind: "failed",
        last: state.kind === "ready" ? state.value : null,
      };
  }
}

/**
 * A section's documents reads (#776), where the latest one wins. Reads can
 * overlap (StrictMode mounts twice, Try again while busy), so an older read's
 * answer is dropped and never reads again. A read that fails after the
 * connection came back while it was pending failed only because it started
 * offline; SectionLoadFailed mounts after that failure already online and
 * can't see the reconnect, so it reads again, once per reconnect.
 */
export function latestRead(initialOnline: boolean) {
  const back = reconnectWatch(!initialOnline);
  let online = initialOnline;
  let reconnected = false;
  let latest = 0;
  return {
    online(next: boolean) {
      if (back(!next)) reconnected = true;
      online = next;
    },
    /** A newer answer (Use, Approve) is shown: drop the read under way. */
    supersede() {
      latest += 1;
    },
    async refresh<T>(
      load: () => Promise<{ ok: true; value: T } | { ok: false }>,
      dispatch: (event: ListEvent<T>) => void,
    ) {
      for (;;) {
        latest += 1;
        const id = latest;
        reconnected = false;
        dispatch({ kind: "refresh" });
        const result = await load();
        if (id !== latest) return;
        if (result.ok) return dispatch({ kind: "loaded", value: result.value });
        if (!(reconnected && online)) return dispatch({ kind: "failed" });
      }
    },
  };
}

/** The list a state shows, if any: the last one stays through a failed refresh. */
export function shownList<T>(state: ListState<T>): T | null {
  if (state.kind === "ready") return state.value;
  if (state.kind === "failed") return state.last;
  return null;
}

/** One owner's documents, or an asset's in source order. */
export interface DocumentsList {
  /** `source` null: an owner's own list, shown without source headings. */
  groups: Array<{
    source: DocumentSource | null;
    documents: DocumentSummary[];
  }>;
  count: number;
  powers: DocumentPowers;
  max_file_bytes: number;
}

/** Shapes a location, asset type or part's list for `DocumentsSection`. */
export function ownerDocumentsList(
  owner: OwnerDocuments<"location" | "asset_type" | "part">,
): DocumentsList {
  return {
    groups:
      owner.documents.length > 0
        ? [{ source: null, documents: owner.documents }]
        : [],
    count: owner.documents.length,
    powers: owner.powers,
    max_file_bytes: owner.max_file_bytes,
  };
}

/** A source subhead: names the one owner its rows come from, else the source's general name. */
export function groupTitle(group: {
  source: DocumentSource;
  documents: readonly DocumentSummary[];
}): string {
  const names = new Set(group.documents.map((row) => row.owner.name));
  const [name] = names;
  if (group.source === "asset" || names.size !== 1 || !name)
    return words.sources[group.source];
  return words.sourceNamed[group.source](name);
}

/** "Newest" tells versions apart; someone shown only the issued version has nothing to tell apart. */
export function showsNewestTag(
  versions: readonly DocumentFile[],
  issuedVersionId: string | null,
): boolean {
  return !(versions.length === 1 && versions[0]?.id === issuedVersionId);
}
