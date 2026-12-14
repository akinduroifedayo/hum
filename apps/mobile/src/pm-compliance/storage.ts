import { SQLiteStorage } from "expo-sqlite/kv-store";
import type { CacheScope } from "../asset-types/cache.ts";
import {
  complianceCache,
  complianceFileName,
  noComplianceCache,
} from "./cache.ts";

const files = new Map<string, SQLiteStorage>();

export function phoneComplianceCache(scope: CacheScope) {
  const name = complianceFileName(scope.server, scope.personId);
  try {
    let file = files.get(name);
    if (!file) {
      file = new SQLiteStorage(name);
      files.set(name, file);
    }
    const kv = file;
    return complianceCache(
      {
        get: (key) => {
          try {
            return kv.getItemSync(key);
          } catch (err) {
            console.error("PM compliance cache failed to read:", err);
            return null;
          }
        },
        set: (key, value) => {
          try {
            kv.setItemSync(key, value);
          } catch (err) {
            console.error("PM compliance cache failed to save:", err);
          }
        },
      },
      scope,
    );
  } catch (err) {
    console.error("PM compliance cache failed to open:", err);
    return noComplianceCache;
  }
}
