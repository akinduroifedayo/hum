import {
  type InboxShelf,
  parseSavedNotifications,
  savedNotificationsText,
} from "@hum/session";
import { Directory, File, Paths } from "expo-file-system";
import { notificationsFolderName } from "../sync/person-store.ts";

const fileName = (siteId: string) =>
  `notifications-${siteId.replace(/[^A-Za-z0-9-]/g, "")}.json`;

/**
 * Where a person's notification lists wait for the next time Hum can't be
 * reached: in the person's own folder (Foundation rule 8), one file per site,
 * written beside its place and moved in whole, like the document copies.
 * A phone that can't keep them shows the live list only.
 */
export function phoneNotificationShelf(
  server: string,
  personId: string,
): InboxShelf {
  let folder: Directory | null = null;
  try {
    folder = new Directory(
      Paths.document,
      notificationsFolderName(server, personId),
    );
    folder.create({ idempotent: true, intermediates: true });
  } catch (err) {
    console.warn("notification list not kept:", err);
    folder = null;
  }
  return {
    read(siteId) {
      if (!folder) return null;
      try {
        const file = new File(folder, fileName(siteId));
        return file.exists
          ? parseSavedNotifications(file.textSync(), siteId)
          : null;
      } catch {
        return null;
      }
    },
    write(saved) {
      if (!folder) return;
      const name = fileName(saved.siteId);
      try {
        const part = new File(folder, `${name}.part`);
        if (part.exists) part.delete();
        part.writeSync(savedNotificationsText(saved));
        part.moveSync(new File(folder, name), { overwrite: true });
      } catch (err) {
        console.warn("notification list not kept:", err);
      }
    },
  };
}
