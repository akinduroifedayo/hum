import type { KitJournal } from "@hum/session";
import { SQLiteStorage } from "expo-sqlite/kv-store";

let file: SQLiteStorage | undefined;

/** Pending HTTP sends survive an app restart and remain scoped to the server and actor. */
export function phoneKitJournal(server: string): KitJournal {
  const local = () => (file ??= new SQLiteStorage("hum-part-kit.db"));
  const scoped = (key: string) => JSON.stringify([server, key]);
  return {
    getItem: (key) => local().getItemSync(scoped(key)),
    setItem: (key, value) => local().setItemSync(scoped(key), value),
    removeItem: (key) => local().removeItemSync(scoped(key)),
  };
}
