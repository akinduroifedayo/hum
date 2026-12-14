import { SQLiteStorage } from "expo-sqlite/kv-store";
import { complianceShelf } from "./cache.ts";

const files = new Map<string, SQLiteStorage>();

export const phoneCompliance = complianceShelf((name) => {
  try {
    let file = files.get(name);
    if (!file) {
      file = new SQLiteStorage(name);
      files.set(name, file);
    }
    const kv = file;
    return {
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
      clear: () => {
        try {
          kv.clearSync();
        } catch (err) {
          console.error("PM compliance cache failed to clear:", err);
        }
      },
    };
  } catch (err) {
    console.error("PM compliance cache failed to open:", err);
    return null;
  }
});
