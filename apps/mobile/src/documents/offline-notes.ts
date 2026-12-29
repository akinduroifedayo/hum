import { t } from "@hum/i18n/mobile";
import type {
  AssetDocuments,
  DocumentDetail,
  DocumentError,
  DocumentOwner,
  OwnerDocuments,
  TechnicalOwnerKind,
} from "@hum/session";
import { useSyncExternalStore } from "react";
import type { Answer } from "../auth/api.ts";

/**
 * Durable offline "Needs update" notes and per-person cached document metadata
 * (#1104, Doc rule 7, WO rule 18, Foundation rule 8).
 *
 * Each signed-in person on a server has their own shelf folder, detached at
 * sign-out. Queued notes carry a stable client-generated `noteId` UUID so
 * reconnect retries replay at most once on Hum. Refused notes stay in
 * `needs_review` with their exact note text and refusal reason until the
 * author edits and retries or discards them.
 */

export type OfflineDocumentNoteState =
  | "saved_on_device"
  | "queued"
  | "uploading"
  | "needs_review";

export interface OfflineDocumentNoteRefusal {
  error: DocumentError["error"];
  reason: string;
  at: string;
}

export interface OfflineDocumentNote {
  noteId: string;
  documentId: string;
  documentTitle: string;
  owner: DocumentOwner;
  versionId: string;
  versionNumber: number;
  note: string;
  siteCode: string;
  personId: string;
  authorName: string;
  madeAt: string;
  access?: number;
  state: OfflineDocumentNoteState;
  refusal: OfflineDocumentNoteRefusal | null;
}

export interface NewOfflineDocumentNote {
  noteId: string;
  documentId: string;
  documentTitle: string;
  owner: DocumentOwner;
  versionId: string;
  versionNumber: number;
  note: string;
  siteCode: string;
  authorName: string;
}

export type DocumentNoteStamp = Pick<OfflineDocumentNote, "madeAt" | "access">;

export interface NoteShelf {
  text(name: string): string | null;
  write(name: string, bytes: Uint8Array): Promise<void>;
  remove(name: string): void;
}

export type SendDocumentNote = (
  documentId: string,
  versionId: string,
  note: string,
  noteId: string,
  origin: DocumentNoteStamp & { siteCode: string },
) => Promise<Answer<DocumentDetail, DocumentError>>;

export type CachedOwnerList =
  | AssetDocuments
  | OwnerDocuments<"location" | "asset_type" | "part">;

interface CachedSnapshot {
  owners: Record<string, CachedOwnerList>;
  details: Record<string, DocumentDetail>;
}

const NOTES_FILE = "notes.json";
const CACHE_FILE = "cache.json";
const EMPTY_NOTES: readonly OfflineDocumentNote[] = [];

export const offlineNoteCopy = {
  saved: t("mobile.documents.offlineNoteSaved"),
  queued: t("mobile.documents.offlineNoteQueued"),
  uploading: t("mobile.documents.offlineNoteUploading"),
  needsReview: t("mobile.documents.offlineNoteNeedsReview"),
  hint: t("mobile.documents.offlineNoteHint"),
  savedAlert: t("mobile.documents.offlineNoteSavedAlert"),
  saveAction: t("mobile.documents.offlineNoteSaveAction"),
  editRetry: t("mobile.documents.offlineNoteEditRetry"),
  discard: t("mobile.documents.offlineNoteDiscard"),
  pendingHeading: t("mobile.documents.offlineNotePendingHeading"),
  cachedOfflineBanner: t("mobile.documents.cachedOfflineBanner"),
  keepOnPhonesError: t("mobile.documents.keepOnPhonesError"),
};

export function noteRefusalReason(error: DocumentError): string {
  switch (error.error) {
    case "document_archived":
      return t("mobile.documents.offlineNoteRefusedArchived");
    case "not_allowed":
      return t("mobile.documents.offlineNoteRefusedNotAllowed");
    case "not_found":
    case "document_unknown":
    case "document_version_unknown":
      return t("mobile.documents.offlineNoteRefusedMissing");
    case "invalid":
      return t("mobile.documents.offlineNoteRefusedInvalid");
    case "note_taken":
      return t("mobile.documents.offlineNoteRefusedTaken");
    default:
      return t("mobile.documents.offlineNoteRefusedOther");
  }
}

export function noteStateLabel(state: OfflineDocumentNoteState): string {
  switch (state) {
    case "saved_on_device":
      return offlineNoteCopy.saved;
    case "queued":
      return offlineNoteCopy.queued;
    case "uploading":
      return offlineNoteCopy.uploading;
    case "needs_review":
      return offlineNoteCopy.needsReview;
  }
}

function ownerCacheKey(
  siteCode: string,
  ownerKind: TechnicalOwnerKind,
  ownerId: string,
): string {
  return `${siteCode}:${ownerKind}:${ownerId}`;
}

function detailCacheKey(siteCode: string, documentId: string): string {
  return `${siteCode}:${documentId}`;
}

function readStoredNotes(
  shelf: NoteShelf,
  personId: string,
): OfflineDocumentNote[] {
  const raw = shelf.text(NOTES_FILE);
  if (raw === null) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const items: OfflineDocumentNote[] = [];
    for (const entry of parsed) {
      if (
        entry &&
        typeof entry === "object" &&
        typeof (entry as OfflineDocumentNote).noteId === "string" &&
        typeof (entry as OfflineDocumentNote).documentId === "string" &&
        typeof (entry as OfflineDocumentNote).versionId === "string" &&
        typeof (entry as OfflineDocumentNote).note === "string" &&
        (entry as OfflineDocumentNote).personId === personId
      ) {
        const note = entry as OfflineDocumentNote;
        items.push({
          ...note,
          // An interrupted upload from a previous run resumes as queued with the same noteId.
          state: note.state === "uploading" ? "queued" : note.state,
        });
      }
    }
    return items;
  } catch {
    return [];
  }
}

function readStoredCache(shelf: NoteShelf): CachedSnapshot {
  const raw = shelf.text(CACHE_FILE);
  if (raw === null) return { owners: {}, details: {} };
  try {
    const parsed = JSON.parse(raw) as Partial<CachedSnapshot>;
    return {
      owners:
        parsed && typeof parsed.owners === "object" && parsed.owners !== null
          ? parsed.owners
          : {},
      details:
        parsed && typeof parsed.details === "object" && parsed.details !== null
          ? parsed.details
          : {},
    };
  } catch {
    return { owners: {}, details: {} };
  }
}

export function offlineDocumentNotes(
  shelf: NoteShelf,
  personId: string,
  readAccess?: () => { access?: number },
  restorePending?: () => boolean,
) {
  const stamp = (): DocumentNoteStamp => ({
    ...readAccess?.(),
    madeAt: new Date().toISOString(),
  });
  let items: OfflineDocumentNote[] = readStoredNotes(shelf, personId);
  let snapshot: readonly OfflineDocumentNote[] = items;
  const cache: CachedSnapshot = readStoredCache(shelf);
  const listeners = new Set<() => void>();
  let stopped = false;
  let running = false;
  let replayAgain = false;

  const notify = () => {
    snapshot = [...items];
    for (const listener of listeners) listener();
  };

  // Publish a change only after the complete queue has reached disk. A slow
  // replay must never overwrite a note saved while its request was in flight.
  let writes = Promise.resolve();
  function update(
    change: (old: OfflineDocumentNote[]) => OfflineDocumentNote[],
  ) {
    const run = writes.then(async () => {
      if (stopped) throw new Error("Document shelf closed");
      const next = change(items);
      await shelf.write(
        NOTES_FILE,
        new TextEncoder().encode(JSON.stringify(next)),
      );
      items = next;
      notify();
    });
    writes = run.catch(() => {});
    return run;
  }

  let metadata = Promise.resolve();
  const persistCache = () => {
    const encoded = new TextEncoder().encode(JSON.stringify(cache));
    metadata = metadata
      .then(() => shelf.write(CACHE_FILE, encoded))
      .catch(() => shelf.remove(CACHE_FILE));
    return metadata;
  };

  return {
    personId,
    stamp,

    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    all(): readonly OfflineDocumentNote[] {
      return snapshot;
    },

    forDocument(
      documentId: string,
      siteCode?: string,
    ): readonly OfflineDocumentNote[] {
      return snapshot.filter(
        (item) =>
          item.documentId === documentId &&
          (siteCode === undefined || item.siteCode === siteCode),
      );
    },

    refused(siteCode?: string): readonly OfflineDocumentNote[] {
      return snapshot.filter(
        (item) =>
          item.state === "needs_review" &&
          (siteCode === undefined || item.siteCode === siteCode),
      );
    },

    pendingCount(): number {
      return snapshot.filter((item) => item.state !== "needs_review").length;
    },

    async enqueue(
      input: NewOfflineDocumentNote,
      origin = stamp(),
    ): Promise<OfflineDocumentNote> {
      const existing = items.find((item) => item.noteId === input.noteId);
      if (existing) return existing;
      const entry: OfflineDocumentNote = {
        noteId: input.noteId,
        documentId: input.documentId,
        documentTitle: input.documentTitle,
        owner: input.owner,
        versionId: input.versionId,
        versionNumber: input.versionNumber,
        note: input.note.trim(),
        siteCode: input.siteCode,
        personId,
        authorName: input.authorName,
        ...origin,
        state: "saved_on_device",
        refusal: null,
      };
      await update((old) =>
        old.some((n) => n.noteId === entry.noteId) ? old : [...old, entry],
      );
      return items.find((n) => n.noteId === entry.noteId) ?? entry;
    },

    async markQueued(): Promise<void> {
      await update((old) =>
        old.map((item) =>
          item.state === "saved_on_device"
            ? { ...item, state: "queued" }
            : item,
        ),
      );
    },

    async discard(noteId: string): Promise<boolean> {
      const present = items.some((item) => item.noteId === noteId);
      if (present)
        await update((old) => old.filter((item) => item.noteId !== noteId));
      return present;
    },

    async replaceRefused(
      oldNoteId: string,
      nextNote: string,
      nextNoteId: string,
      madeAt?: string,
    ): Promise<OfflineDocumentNote | null> {
      const found = items.find((item) => item.noteId === oldNoteId);
      if (found?.state !== "needs_review") return null;
      const updated: OfflineDocumentNote = {
        ...found,
        noteId: nextNoteId,
        note: nextNote.trim(),
        madeAt: madeAt ?? new Date().toISOString(),
        state: "queued",
        refusal: null,
      };
      await update((old) =>
        old.map((item) => (item === found ? updated : item)),
      );
      return items.includes(updated) ? updated : null;
    },

    async replay(
      send: SendDocumentNote,
      onSyncedDocument?: (detail: DocumentDetail) => void,
    ): Promise<void> {
      if (stopped || restorePending?.()) return;
      if (running) {
        replayAgain = true;
        return;
      }
      running = true;
      try {
        do {
          replayAgain = false;
          const queue = items
            .filter(
              (item) =>
                item.state === "saved_on_device" || item.state === "queued",
            )
            .map((item) => item.noteId);
          for (const noteId of queue) {
            if (stopped) return;
            const current = items.find((item) => item.noteId === noteId);
            if (!current || current.state === "needs_review") continue;
            await update((old) =>
              old.map((item) =>
                item.noteId === noteId ? { ...item, state: "uploading" } : item,
              ),
            );
            if (stopped) return;
            const answer = await Promise.resolve()
              .then(() =>
                send(
                  current.documentId,
                  current.versionId,
                  current.note,
                  current.noteId,
                  current,
                ),
              )
              .catch(() => ({ kind: "unreachable" as const }));
            if (stopped) return;
            if (answer.kind === "ok") {
              await update((old) =>
                old.filter((item) => item.noteId !== noteId),
              );
              cache.details[
                detailCacheKey(current.siteCode, current.documentId)
              ] = answer.value;
              await persistCache();
              onSyncedDocument?.(answer.value);
            } else if (answer.kind === "unreachable") {
              await update((old) =>
                old.map((item) =>
                  item.noteId === noteId ? { ...item, state: "queued" } : item,
                ),
              );
              return;
            } else {
              if (
                answer.error.error === "not_allowed" ||
                answer.error.error === "not_found"
              ) {
                delete cache.details[
                  detailCacheKey(current.siteCode, current.documentId)
                ];
                if (
                  current.owner.kind !== "work_order" &&
                  current.owner.kind !== "pm"
                )
                  delete cache.owners[
                    ownerCacheKey(
                      current.siteCode,
                      current.owner.kind,
                      current.owner.id,
                    )
                  ];
                await persistCache();
              }
              await update((old) =>
                old.map((item) =>
                  item.noteId === noteId
                    ? {
                        ...item,
                        state: "needs_review",
                        refusal: {
                          error: answer.error.error,
                          reason: noteRefusalReason(answer.error),
                          at: new Date().toISOString(),
                        },
                      }
                    : item,
                ),
              );
            }
          }
        } while (replayAgain && !stopped);
      } finally {
        // A disk error after sending leaves the same idempotency key retryable.
        if (items.some((item) => item.state === "uploading")) {
          items = items.map((item) =>
            item.state === "uploading" ? { ...item, state: "queued" } : item,
          );
          notify();
        }
        running = false;
      }
    },

    saveOwnerCache(
      siteCode: string,
      ownerKind: TechnicalOwnerKind,
      ownerId: string,
      value: CachedOwnerList,
    ): void {
      cache.owners[ownerCacheKey(siteCode, ownerKind, ownerId)] = value;
      void persistCache();
    },

    readOwnerCache(
      siteCode: string,
      ownerKind: TechnicalOwnerKind,
      ownerId: string,
    ): CachedOwnerList | null {
      return cache.owners[ownerCacheKey(siteCode, ownerKind, ownerId)] ?? null;
    },

    clearOwnerCache(
      siteCode: string,
      ownerKind: TechnicalOwnerKind,
      ownerId: string,
    ): void {
      const key = ownerCacheKey(siteCode, ownerKind, ownerId);
      for (const [id, detail] of Object.entries(cache.details)) {
        if (
          id.startsWith(`${siteCode}:`) &&
          detail.owner.kind === ownerKind &&
          detail.owner.id === ownerId
        )
          delete cache.details[id];
      }
      delete cache.owners[key];
      void persistCache();
    },

    saveDetailCache(siteCode: string, detail: DocumentDetail): void {
      cache.details[detailCacheKey(siteCode, detail.id)] = detail;
      void persistCache();
    },

    readDetailCache(
      siteCode: string,
      documentId: string,
    ): DocumentDetail | null {
      return cache.details[detailCacheKey(siteCode, documentId)] ?? null;
    },

    clearDetailCache(siteCode: string, documentId: string): void {
      const key = detailCacheKey(siteCode, documentId);
      if (!(key in cache.details)) return;
      delete cache.details[key];
      void persistCache();
    },

    stop(): void {
      stopped = true;
    },
  };
}

export type OfflineDocumentNotes = ReturnType<typeof offlineDocumentNotes>;

let active: { store: OfflineDocumentNotes; replay: () => void } | null = null;
const activeListeners = new Set<() => void>();
const activeChanged = () => {
  for (const listener of activeListeners) listener();
};

/**
 * Binds the signed-in person's offline document notes until sign-out; after
 * the returned cleanup runs, nothing reads or replays their notes.
 */
export function showOfflineDocumentNotes(
  store: OfflineDocumentNotes,
  replay: () => void,
): () => void {
  const shown = { store, replay };
  active = shown;
  const unsubscribe = store.subscribe(activeChanged);
  activeChanged();
  return () => {
    unsubscribe();
    if (active !== shown) return;
    active = null;
    activeChanged();
  };
}

export function subscribeOfflineDocumentNotes(
  listener: () => void,
): () => void {
  activeListeners.add(listener);
  return () => activeListeners.delete(listener);
}

export function allOfflineDocumentNotes(): readonly OfflineDocumentNote[] {
  return active?.store.all() ?? EMPTY_NOTES;
}

export function pendingDocumentNotesCount(): number {
  return active?.store.pendingCount() ?? 0;
}

export function refusedDocumentNotes(
  siteCode?: string,
): readonly OfflineDocumentNote[] {
  return active?.store.refused(siteCode) ?? EMPTY_NOTES;
}

export async function queueOfflineDocumentNote(
  input: NewOfflineDocumentNote,
  stamp?: DocumentNoteStamp,
): Promise<OfflineDocumentNote | null> {
  if (!active) return null;
  return active.store.enqueue(input, stamp);
}

export function captureDocumentNoteStamp(): DocumentNoteStamp {
  return active?.store.stamp() ?? { madeAt: new Date().toISOString() };
}

export function replayOfflineDocumentNotes(): void {
  active?.replay();
}

export async function discardOfflineDocumentNote(
  noteId: string,
): Promise<boolean> {
  return (await active?.store.discard(noteId)) ?? false;
}

export async function replaceRefusedDocumentNote(
  oldNoteId: string,
  nextNote: string,
  nextNoteId: string,
): Promise<OfflineDocumentNote | null> {
  const target = active;
  if (!target) return null;
  const updated = await target.store.replaceRefused(
    oldNoteId,
    nextNote,
    nextNoteId,
  );
  if (updated && target === active) target.replay();
  return updated;
}

export function cacheOwnerDocuments(
  siteCode: string,
  ownerKind: TechnicalOwnerKind,
  ownerId: string,
  value: CachedOwnerList,
): void {
  active?.store.saveOwnerCache(siteCode, ownerKind, ownerId, value);
}

export function cachedOwnerDocuments(
  siteCode: string,
  ownerKind: TechnicalOwnerKind,
  ownerId: string,
): CachedOwnerList | null {
  return active?.store.readOwnerCache(siteCode, ownerKind, ownerId) ?? null;
}

export function clearCachedOwnerDocuments(
  siteCode: string,
  ownerKind: TechnicalOwnerKind,
  ownerId: string,
): void {
  active?.store.clearOwnerCache(siteCode, ownerKind, ownerId);
}

export function cacheDocumentDetail(
  siteCode: string,
  detail: DocumentDetail,
): void {
  active?.store.saveDetailCache(siteCode, detail);
}

export function cachedDocumentDetail(
  siteCode: string,
  documentId: string,
): DocumentDetail | null {
  return active?.store.readDetailCache(siteCode, documentId) ?? null;
}

export function clearCachedDocumentDetail(
  siteCode: string,
  documentId: string,
): void {
  active?.store.clearDetailCache(siteCode, documentId);
}

export function useOfflineDocumentNotes(
  documentId: string,
  siteCode?: string,
): readonly OfflineDocumentNote[] {
  const all = useSyncExternalStore(
    subscribeOfflineDocumentNotes,
    allOfflineDocumentNotes,
  );
  return all.filter(
    (item) =>
      item.documentId === documentId &&
      (siteCode === undefined || item.siteCode === siteCode),
  );
}

export function useRefusedDocumentNotes(
  siteCode?: string,
): readonly OfflineDocumentNote[] {
  const all = useSyncExternalStore(
    subscribeOfflineDocumentNotes,
    allOfflineDocumentNotes,
  );
  return all.filter(
    (item) =>
      item.state === "needs_review" &&
      (siteCode === undefined || item.siteCode === siteCode),
  );
}

export function usePendingDocumentNotesCount(): number {
  return useSyncExternalStore(
    subscribeOfflineDocumentNotes,
    pendingDocumentNotesCount,
  );
}
