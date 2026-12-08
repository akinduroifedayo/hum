import { Directory, File, Paths } from "expo-file-system";
import { notificationsFolderName } from "../sync/person-store.ts";
import {
  parseSaved,
  type SavedNotifications,
  savedText,
} from "./notifications.ts";

/** Where a person's notification list waits for the next time Hum can't be reached. */
export interface NotificationShelf {
  read(): SavedNotifications | null;
  write(saved: SavedNotifications): Promise<void>;
}

/** Before each site kept its own copy, one file held every site's rows. */
const LEGACY_NAME = "notifications.json";

/**
 * One site's list in the person's own folder (Foundation rule 8), one file per
 * site, written beside its place and moved in whole, like the document copies.
 * A phone that can't keep it shows the live list only.
 */
export function phoneNotificationShelf(
  server: string,
  personId: string,
  siteId: string,
): NotificationShelf {
  const NAME = `notifications-${siteId.replace(/[^A-Za-z0-9-]/g, "")}.json`;
  let folder: Directory | null = null;
  try {
    folder = new Directory(
      Paths.document,
      notificationsFolderName(server, personId),
    );
    folder.create({ idempotent: true, intermediates: true });
    const legacy = new File(folder, LEGACY_NAME);
    if (legacy.exists) legacy.delete();
  } catch (err) {
    console.warn("notification list not kept:", err);
    folder = null;
  }
  return {
    read() {
      if (!folder) return null;
      try {
        const file = new File(folder, NAME);
        return file.exists ? parseSaved(file.textSync(), siteId) : null;
      } catch {
        return null;
      }
    },
    async write(saved) {
      if (!folder) return;
      try {
        const part = new File(folder, `${NAME}.part`);
        if (part.exists) part.delete();
        await part.write(savedText(saved));
        part.moveSync(new File(folder, NAME), { overwrite: true });
      } catch (err) {
        console.warn("notification list not kept:", err);
      }
    },
  };
}
