import { SQLiteStorage } from "expo-sqlite/kv-store";
import { firstWeekShelf } from "./saved.ts";

const files = new Map<string, SQLiteStorage>();

/** The first week lists this phone keeps, one SQLite file per server and person. */
export const phoneFirstWeek = firstWeekShelf((name) => {
  try {
    const file = files.get(name) ?? new SQLiteStorage(name);
    files.set(name, file);
    return {
      get: (key) => {
        try {
          return file.getItemSync(key);
        } catch (err) {
          console.error("first week list failed to read:", err);
          return null;
        }
      },
      set: (key, value) => {
        try {
          file.setItemSync(key, value);
        } catch (err) {
          console.error("first week list failed to save:", err);
        }
      },
    };
  } catch (err) {
    console.error("first week list failed to open:", err);
    return null;
  }
});
