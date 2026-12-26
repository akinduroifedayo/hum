import { SQLiteStorage } from "expo-sqlite/kv-store";
import { summaryShelf } from "./similar-summary.ts";

const files = new Map<string, SQLiteStorage>();

/** The AI lines this phone fetched, one SQLite file per server and person. */
export const phoneSummaries = summaryShelf((name) => {
  const file = files.get(name) ?? new SQLiteStorage(name);
  files.set(name, file);
  return file;
});
