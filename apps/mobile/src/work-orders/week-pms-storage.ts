import { SQLiteStorage } from "expo-sqlite/kv-store";
import { approvalsShelf } from "./approvals-saved.ts";
import { type WeekPmsFile, weekPmsShelf } from "./week-pms-saved.ts";

const files = new Map<string, SQLiteStorage>();

const fileOf =
  (what: string) =>
  (name: string): WeekPmsFile | null => {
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
            console.error(`${what} failed to read:`, err);
            return null;
          }
        },
        set: (key, value) => {
          try {
            kv.setItemSync(key, value);
          } catch (err) {
            console.error(`${what} failed to save:`, err);
          }
        },
        clear: () => {
          try {
            kv.clearSync();
          } catch (err) {
            console.error(`${what} failed to clear:`, err);
          }
        },
      };
    } catch (err) {
      console.error(`${what} failed to open:`, err);
      return null;
    }
  };

/** The week answers this phone saved, one SQLite file per server and person. */
// i18n-ignore: names the file in a console error
export const phoneWeekPms = weekPmsShelf(fileOf("week PM answers"));

/** The approvals this phone last read, in a file of their own by the same rule. */
export const phoneApprovals = approvalsShelf(fileOf("approvals"));
