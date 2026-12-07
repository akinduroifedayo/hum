import { t } from "@hum/i18n/mobile";
import {
  type DocumentGroup,
  type DocumentSummary,
  type InstructionRow,
  type KeptDocumentFile,
  type PhoneDocuments,
  partCountOf,
} from "@hum/session";
import { mediaDigest, sha256 } from "@hum/sync";
import { useSyncExternalStore } from "react";
import type { Fetch } from "../auth/api.ts";
import { parsePhoneDocuments } from "./api.ts";

/**
 * Doc rule 7 on the phone (#173): copies of the instructions and technical
 * documents of the person's assigned work, so they open with no signal.
 * Hum's `GET /api/phone-documents` decides what to keep; the phone stores
 * that answer and one file per version id, and never works out roles itself.
 */

/** What a document row says about this phone's copy of the version it opens. */
export type PhoneCopy =
  | { kind: "on_phone" }
  | { kind: "saving"; percent: number }
  | { kind: "failed" }
  | { kind: "device_full" }
  | { kind: "connection_needed" };

const ON_PHONE: PhoneCopy = { kind: "on_phone" };
const FAILED: PhoneCopy = { kind: "failed" };
const DEVICE_FULL: PhoneCopy = { kind: "device_full" };
const CONNECTION_NEEDED: PhoneCopy = { kind: "connection_needed" };

/** A file being written beside its place: `keep` moves it in whole, `discard` removes it. */
export interface CopyWriter {
  append(bytes: Uint8Array): Promise<void>;
  keep(): void;
  discard(): void;
}

/** One person's folder of copies. `write` puts a whole file in place. */
export interface DocumentShelf {
  names(): string[];
  text(name: string): string | null;
  write(name: string, bytes: Uint8Array): Promise<void>;
  open(name: string): CopyWriter;
  remove(name: string): void;
  uri(name: string): string | null;
}

export const MANIFEST = "manifest.json";

/** The files to download, and the names (old versions, leftovers of a cut-off run) to delete. */
export function planCopies(
  keep: readonly KeptDocumentFile[],
  names: readonly string[],
): { fetch: KeptDocumentFile[]; drop: string[] } {
  const wanted = new Set(keep.map((file) => file.version_id));
  const held = new Set(names);
  return {
    fetch: keep.filter((file) => !held.has(file.version_id)),
    drop: names.filter((name) => name !== MANIFEST && !wanted.has(name)),
  };
}

/** A write the phone refused for want of space (POSIX `ENOSPC`, iOS's out-of-space error). */
export function isDeviceFull(err: unknown): boolean {
  const text =
    err instanceof Error
      ? `${(err as { code?: unknown }).code ?? ""} ${err.message}`
      : String(err);
  return /ENOSPC|no space left|not enough space|out of space/i.test(text);
}

export type OfflineInstruction = InstructionRow & { copy: PhoneCopy };
export type OfflineDocument = DocumentSummary & { copy: PhoneCopy };
export interface OfflineWorkOrderDocuments {
  instructions: OfflineInstruction[];
  groups: Array<
    Omit<DocumentGroup, "documents"> & { documents: OfflineDocument[] }
  >;
}

function storedManifest(shelf: DocumentShelf): PhoneDocuments | null {
  const text = shelf.text(MANIFEST);
  if (text === null) return null;
  try {
    return parsePhoneDocuments(JSON.parse(text));
  } catch {
    return null;
  }
}

/**
 * A person's copies: the stored manifest, which versions are whole on the
 * phone, and what the current run is doing to the rest. A version is On this
 * phone only once its own file is whole and matched its digest; a newer copy
 * never stands in for it.
 */
export function phoneCopies(shelf: DocumentShelf) {
  let manifest = storedManifest(shelf);
  const held = new Set(shelf.names());
  const attempts = new Map<string, PhoneCopy>();
  const listeners = new Set<() => void>();
  let stopped = false;
  const changed = () => {
    for (const listener of listeners) listener();
  };

  const copyOf = (versionId: string): PhoneCopy =>
    held.has(versionId)
      ? ON_PHONE
      : (attempts.get(versionId) ?? CONNECTION_NEEDED);

  return {
    copyOf,

    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    /** The work order's documents as Hum last answered, each row with its copy; null when the phone keeps none for it. */
    workOrder(workOrderId: string): OfflineWorkOrderDocuments | null {
      const entry = manifest?.work_orders.find(
        (order) => order.work_order_id === workOrderId,
      );
      if (!entry) return null;
      return {
        instructions: entry.view.instructions.map((row) => ({
          ...row,
          copy: copyOf(row.open.id),
        })),
        groups: entry.view.groups.map((group) => ({
          ...group,
          documents: group.documents.map((document) => ({
            ...document,
            copy: copyOf(document.newest.id),
          })),
        })),
      };
    },

    /** Ends this person's runs at sign-out: a download in flight stops before its next part and keeps nothing. */
    stop(): void {
      stopped = true;
    },

    /** The whole, checked file of this exact version, or null. */
    fileFor(versionId: string): string | null {
      return held.has(versionId) ? shelf.uri(versionId) : null;
    },

    /**
     * Brings the shelf to Hum's answer: stores it, deletes what it no longer
     * keeps, then downloads each missing version part by part. A failed
     * answer keeps the old manifest and files. A 404 skips that file and a
     * lost connection ends the run; the next run tries them again.
     */
    async keep(options: {
      server: string;
      token: string;
      send: Fetch;
    }): Promise<void> {
      if (stopped) return;
      const headers = {
        authorization: t(
          "mobile.documents.phone-copies.phoneCopies.keep.headers.authorization",
          { token: options.token },
        ),
      };
      let next: PhoneDocuments;
      try {
        const res = await options.send(
          `${options.server}/api/phone-documents`,
          { headers },
        );
        if (!res.ok) return;
        next = parsePhoneDocuments(await res.json());
        await shelf.write(
          MANIFEST,
          new TextEncoder().encode(JSON.stringify(next)),
        );
      } catch {
        return;
      }
      if (stopped) return;
      manifest = next;
      const names = shelf.names();
      const plan = planCopies(next.keep, names);
      for (const name of plan.drop) shelf.remove(name);
      held.clear();
      const onShelf = new Set(names);
      for (const file of next.keep)
        if (onShelf.has(file.version_id)) held.add(file.version_id);
      attempts.clear();
      for (const file of plan.fetch)
        attempts.set(file.version_id, { kind: "saving", percent: 0 });
      changed();

      for (const [i, file] of plan.fetch.entries()) {
        const copy = await save(file);
        if (copy === "lost") {
          for (const rest of plan.fetch.slice(i))
            attempts.set(rest.version_id, CONNECTION_NEEDED);
          changed();
          return;
        }
        if (copy === ON_PHONE) {
          held.add(file.version_id);
          attempts.delete(file.version_id);
        } else attempts.set(file.version_id, copy);
        changed();
      }

      async function save(file: KeptDocumentFile): Promise<PhoneCopy | "lost"> {
        const url = `${options.server}/api/document-versions/${encodeURIComponent(file.version_id)}/content`;
        const parts = partCountOf(file.byte_size, file.part_size);
        const hashes: Uint8Array[] = [];
        let writer: CopyWriter | null = null;
        let kept = false;
        try {
          writer = shelf.open(file.version_id);
          for (let index = 0; index < parts; index++) {
            if (stopped) return "lost";
            const start = index * file.part_size;
            const end = Math.min(file.byte_size, start + file.part_size);
            let bytes: Uint8Array;
            try {
              const res = await options.send(url, {
                headers: { ...headers, range: `bytes=${start}-${end - 1}` },
              });
              if (res.status === 404) return CONNECTION_NEEDED;
              if (!res.ok) return FAILED;
              bytes = new Uint8Array(await res.arrayBuffer());
            } catch {
              return "lost";
            }
            if (bytes.byteLength !== end - start) return FAILED;
            hashes.push(sha256(bytes));
            await writer.append(bytes);
            attempts.set(file.version_id, {
              kind: "saving",
              percent: Math.floor((end * 100) / file.byte_size),
            });
            changed();
          }
          if (mediaDigest(hashes) !== file.digest) return FAILED;
          if (stopped) return "lost";
          writer.keep();
          kept = true;
          return ON_PHONE;
        } catch (err) {
          return isDeviceFull(err) ? DEVICE_FULL : FAILED;
        } finally {
          if (!kept) writer?.discard();
        }
      }
    },
  };
}

export type PhoneCopies = ReturnType<typeof phoneCopies>;

let active: { copies: PhoneCopies; retry: () => void } | null = null;
const activeListeners = new Set<() => void>();
const activeChanged = () => {
  for (const listener of activeListeners) listener();
};

/**
 * Makes these the signed-in person's copies until the returned function
 * runs, at sign-out; after it, nothing reads them.
 */
export function showPhoneCopies(
  copies: PhoneCopies,
  retry: () => void,
): () => void {
  const shown = { copies, retry };
  active = shown;
  const unsubscribe = copies.subscribe(activeChanged);
  activeChanged();
  return () => {
    unsubscribe();
    if (active !== shown) return;
    active = null;
    activeChanged();
  };
}

export function phoneCopyOf(versionId: string): PhoneCopy {
  return active?.copies.copyOf(versionId) ?? CONNECTION_NEEDED;
}

export function offlineWorkOrderDocuments(
  workOrderId: string,
): OfflineWorkOrderDocuments | null {
  return active?.copies.workOrder(workOrderId) ?? null;
}

export function localFileFor(versionId: string): string | null {
  return active?.copies.fileFor(versionId) ?? null;
}

/** `Try again` on a copy: runs the keeper again now. */
export function retryPhoneCopies(): void {
  active?.retry();
}

export function subscribePhoneCopies(listener: () => void): () => void {
  activeListeners.add(listener);
  return () => activeListeners.delete(listener);
}

export function usePhoneCopy(versionId: string): PhoneCopy {
  return useSyncExternalStore(subscribePhoneCopies, () =>
    phoneCopyOf(versionId),
  );
}
