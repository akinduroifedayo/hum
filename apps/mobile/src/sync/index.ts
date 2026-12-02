import { DeviceStore } from "@hum/sync/device";
import { openDatabaseSync } from "expo-sqlite";
import { expoSqliteDriver } from "./expo-sqlite-driver";

/** The phone's sync store, in the app's own SQLite file. Open it once at start. */
export function openPhoneStore(): DeviceStore {
  return DeviceStore.open(expoSqliteDriver(openDatabaseSync("hum-sync.db")));
}
