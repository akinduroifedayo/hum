import { SQLiteStorage } from "expo-sqlite/kv-store";

let file: SQLiteStorage | null = null;

/** One person's section order and dates at one site, on this phone. It holds no records. */
export function phoneArrangement(scope: {
  server: string;
  personId: string;
  siteId: string;
}) {
  const key = JSON.stringify([scope.server, scope.personId, scope.siteId]);
  const open = () => {
    file ??= new SQLiteStorage("hum-report-arrangement");
    return file;
  };
  return {
    get: (): string | null => {
      try {
        return open().getItemSync(key);
      } catch (err) {
        console.error("Report arrangement failed to read:", err);
        return null;
      }
    },
    set: (value: string): void => {
      try {
        open().setItemSync(key, value);
      } catch (err) {
        console.error("Report arrangement failed to save:", err);
      }
    },
  };
}
