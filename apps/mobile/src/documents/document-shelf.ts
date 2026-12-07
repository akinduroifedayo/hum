import { Directory, File, FileMode, Paths } from "expo-file-system";
import type { Fetch } from "../auth/api.ts";
import { documentsFolderName } from "../sync/person-store.ts";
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
 * Refreshes the person's document copies after a sync, one run at a time; a
 * sync that ends during a run is caught up by the next one. `stop`, at sign
 * out, hides the copies from every screen.
 */
export function documentKeeper(options: {
  server: string;
  personId: string;
  token: string;
  send: Fetch;
}): { refresh: () => void; stop: () => void } {
  let copies: PhoneCopies;
  try {
    copies = phoneCopies(phoneDocumentShelf(options.server, options.personId));
  } catch (err) {
    console.warn("document copies unavailable:", err);
    return { refresh: () => {}, stop: () => {} };
  }
  let running = false;
  let requested = false;
  const refresh = () => {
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
  const hide = showPhoneCopies(copies, refresh);
  return {
    refresh,
    stop() {
      copies.stop();
      hide();
    },
  };
}
