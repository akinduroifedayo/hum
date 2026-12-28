import { DeviceStore } from "@hum/sync/device";
import { openDatabaseSync } from "expo-sqlite";
import { expoSqliteDriver } from "./expo-sqlite-driver.ts";
import { storeFileName } from "./person-store.ts";

/** A person's sync store on this phone, in its own SQLite file (`storeFileName`). */
export function openPhoneStore(
  server: string,
  personId: string,
  isOffline?: () => boolean,
): DeviceStore {
  return DeviceStore.open(
    expoSqliteDriver(openDatabaseSync(storeFileName(server, personId))),
    isOffline,
  );
}
