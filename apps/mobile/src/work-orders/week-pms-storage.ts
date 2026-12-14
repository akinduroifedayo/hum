import { SQLiteStorage } from "expo-sqlite/kv-store";
import { weekPmsShelf } from "./week-pms-saved.ts";

const files = new Map<string, SQLiteStorage>();

/** The week answers this phone saved, one SQLite file per server and person. */
export const phoneWeekPms = weekPmsShelf((name) => {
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
          console.error("week PM answers failed to read:", err);
          return null;
        }
      },
      set: (key, value) => {
        try {
          kv.setItemSync(key, value);
        } catch (err) {
          console.error("week PM answers failed to save:", err);
        }
      },
      clear: () => {
        try {
          kv.clearSync();
        } catch (err) {
          console.error("week PM answers failed to clear:", err);
        }
      },
    };
  } catch (err) {
    console.error("week PM answers failed to open:", err);
    return null;
  }
});
