import { SQLiteStorage } from "expo-sqlite/kv-store";
import {
  type CacheScope,
  cacheFileName,
  noCache,
  typesCache,
} from "./cache.ts";

const files = new Map<string, SQLiteStorage>();

/** The scope's saved asset types, in the person's own SQLite file on this phone. */
export function phoneTypesCache(scope: CacheScope) {
  const name = cacheFileName(scope.server, scope.personId);
  try {
    let file = files.get(name);
    if (!file) {
      file = new SQLiteStorage(name);
      files.set(name, file);
    }
    const kv = file;
    return typesCache(
      {
        get: (key) => {
          try {
            return kv.getItemSync(key);
          } catch (err) {
            console.error("asset types cache failed to read:", err);
            return null;
          }
        },
        set: (key, value) => {
          try {
            kv.setItemSync(key, value);
          } catch (err) {
            console.error("asset types cache failed to save:", err);
          }
        },
      },
      scope,
    );
  } catch (err) {
    console.error("asset types cache failed to open:", err);
    return noCache;
  }
}
