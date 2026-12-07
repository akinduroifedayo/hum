import type { MainPhoto } from "@hum/session";
import { Directory, File, Paths } from "expo-file-system";
import { picturesFolderName } from "../sync/person-store.ts";
import {
  keepPictures,
  type NativeSlot,
  type PictureShelf,
  pictureFileName,
} from "./pictures.ts";

const folderOf = (server: string, personId: string) =>
  new Directory(Paths.document, picturesFolderName(server, personId));

/**
 * A person's kept main photos, in their own folder (Foundation rule 8). A
 * file is written beside its place and moved in whole, so a restart never
 * leaves part of one under a picture's name.
 */
export function phonePictureShelf(
  server: string,
  personId: string,
): PictureShelf {
  const folder = folderOf(server, personId);
  folder.create({ idempotent: true, intermediates: true });
  return {
    names: () => folder.list().map((entry) => entry.name),
    async write(name, bytes) {
      const part = new File(folder, `${name}.part`);
      if (part.exists) part.delete();
      await part.write(bytes);
      part.moveSync(new File(folder, name));
    },
    remove(name) {
      const file = new File(folder, name);
      if (file.exists) file.delete();
    },
  };
}

/**
 * The kept file of an asset's main photo, or of its square for `slot`, or
 * null until it is downloaded.
 */
export function keptPictureUri(
  server: string,
  personId: string,
  assetId: string,
  photo: MainPhoto,
  slot: NativeSlot | null = null,
): string | null {
  const file = new File(
    folderOf(server, personId),
    pictureFileName(assetId, photo, slot),
  );
  return file.exists ? file.uri : null;
}

/**
 * Refreshes the person's kept pictures after a sync, one run at a time; a
 * sync that ends during a run is caught up by the next one.
 */
export function pictureKeeper(
  options: Omit<Parameters<typeof keepPictures>[0], "shelf">,
): () => void {
  let running = false;
  let requested = false;
  const refresh = () => {
    requested = true;
    if (running) return;
    running = true;
    void (async () => {
      try {
        const shelf = phonePictureShelf(options.server, options.personId);
        while (requested) {
          requested = false;
          await keepPictures({ ...options, shelf });
        }
      } catch (err) {
        console.warn("kept pictures not refreshed:", err);
      } finally {
        running = false;
      }
    })();
  };
  return refresh;
}
