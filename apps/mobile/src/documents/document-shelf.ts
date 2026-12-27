import { Directory, File, FileMode, Paths } from "expo-file-system";
import type { Fetch } from "../auth/api.ts";
import {
  documentNotesFolderName,
  documentsFolderName,
} from "../sync/person-store.ts";
import { documentsApi } from "./api.ts";
import {
  type NoteShelf,
  type OfflineDocumentNotes,
  offlineDocumentNotes,
  showOfflineDocumentNotes,
} from "./offline-notes.ts";
import {
  type DocumentShelf,
  type PhoneCopies,
  phoneCopies,
  showPhoneCopies,
} from "./phone-copies.ts";

/**
 * A person's document copies, in their own folder (Foundation rule 8). Each
 * file is written beside its place and moved in whole, so a restart never
 * leaves part of one under a version's name.
 */
export function phoneDocumentShelf(
  server: string,
  personId: string,
): DocumentShelf {
  const folder = new Directory(
    Paths.document,
    documentsFolderName(server, personId),
  );
  folder.create({ idempotent: true, intermediates: true });
  const file = (name: string) => new File(folder, name);
  const remove = (name: string) => {
    const f = file(name);
    if (f.exists) f.delete();
  };
  return {
    names: () => folder.list().map((entry) => entry.name),
    text: (name) => (file(name).exists ? file(name).textSync() : null),
    async write(name, bytes) {
      const part = file(`${name}.part`);
      if (part.exists) part.delete();
      await part.write(bytes);
      part.moveSync(file(name), { overwrite: true });
    },
    open(name) {
      const part = file(`${name}.part`);
      if (!part.exists) part.create();
      const handle = part.open(FileMode.Truncate);
      return {
        append: (bytes) => handle.writeBytes(bytes),
        keep() {
          handle.close();
          part.moveSync(file(name), { overwrite: true });
        },
        discard() {
          if (handle.offset !== null) handle.close();
          remove(`${name}.part`);
        },
      };
    },
    remove,
    uri: (name) => (file(name).exists ? file(name).uri : null),
  };
}

/**
 * A person's offline document notes and cached document metadata, in their
 * own folder (Foundation rule 8). Atomic write-then-move keeps the queue
 * intact across crashes.
 */
export function phoneDocumentNotesShelf(
  server: string,
  personId: string,
): NoteShelf {
  const folder = new Directory(
    Paths.document,
    documentNotesFolderName(server, personId),
  );
  folder.create({ idempotent: true, intermediates: true });
  const file = (name: string) => new File(folder, name);
  const remove = (name: string) => {
    const f = file(name);
    if (f.exists) f.delete();
  };
  return {
    text: (name) => (file(name).exists ? file(name).textSync() : null),
    async write(name, bytes) {
      const part = file(`${name}.part`);
      if (part.exists) part.delete();
      await part.write(bytes);
      part.moveSync(file(name), { overwrite: true });
    },
    remove,
  };
}

/**
 * Refreshes the person's document copies and replays any queued offline
 * "Needs update" notes after a sync, one run at a time; a sync that ends
 * during a run is caught up by the next one. `stop`, at sign out, hides
 * both copies and queued notes from every screen.
 */
export function documentKeeper(options: {
  server: string;
  personId: string;
  token: string;
  send: Fetch;
  readAccess: () => { access?: number };
  restorePending: () => boolean;
  syncIdentity?: string | undefined;
}): { refresh: () => void; stop: () => void } {
  let copies: PhoneCopies;
  let notes: OfflineDocumentNotes;
  try {
    copies = phoneCopies(phoneDocumentShelf(options.server, options.personId));
    notes = offlineDocumentNotes(
      phoneDocumentNotesShelf(options.server, options.personId),
      options.personId,
      options.readAccess,
      options.restorePending,
    );
  } catch (err) {
    console.warn("document copies unavailable:", err);
    return { refresh: () => {}, stop: () => {} };
  }
  const api = documentsApi(options.server, options.token, {
    fetch: options.send,
    syncIdentity: options.syncIdentity,
  });
  const replayNotes = () => {
    void notes
      .replay(api.note)
      .catch((err) => console.warn("document notes not replayed:", err));
  };
  let running = false;
  let requested = false;
  const refresh = () => {
    replayNotes();
    requested = true;
    if (running) return;
    running = true;
    void (async () => {
      try {
        while (requested) {
          requested = false;
          await copies.keep(options);
        }
      } catch (err) {
        console.warn("document copies not refreshed:", err);
      } finally {
        running = false;
      }
    })();
  };
  const hideCopies = showPhoneCopies(copies, refresh);
  const hideNotes = showOfflineDocumentNotes(notes, replayNotes);
  return {
    refresh,
    stop() {
      copies.stop();
      notes.stop();
      hideCopies();
      hideNotes();
    },
  };
}
