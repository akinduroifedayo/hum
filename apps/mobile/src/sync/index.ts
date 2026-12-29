import { DeviceStore } from "@hum/sync/device";
import { Directory, File, Paths } from "expo-file-system";
import { openDatabaseSync } from "expo-sqlite";
import { expoSqliteDriver } from "./expo-sqlite-driver.ts";
import { movedMediaUri } from "./moved-media.ts";
import { mediaFolderName, storeFileName } from "./person-store.ts";

/**
 * A person's sync store on this phone, in its own SQLite file
 * (`storeFileName`), with its queued files found again after an app update.
 */
export function openPhoneStore(
  server: string,
  personId: string,
  isOffline?: () => boolean,
): DeviceStore {
  const store = DeviceStore.open(
    expoSqliteDriver(openDatabaseSync(storeFileName(server, personId))),
    isOffline,
  );
  const folder = new Directory(
    Paths.document,
    mediaFolderName(server, personId),
  );
  store.relocateMedia((path) => {
    const moved = movedMediaUri(path, folder.uri);
    return moved && new File(moved).exists ? moved : null;
  });
  return store;
}
