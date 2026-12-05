import { SQLiteStorage } from "expo-sqlite/kv-store";
import { flagTipMemory, type TipMemory, tipFileName } from "./tip.ts";

const files = new Map<string, SQLiteStorage>();

const unknown: TipMemory = { seen: () => true, markSeen: () => {} };

/** The person's flag tip memory, in their own kv-store file on this phone. */
export function phoneFlagTip(server: string, personId: string): TipMemory {
  const name = tipFileName(server, personId);
  try {
    let file = files.get(name);
    if (!file) {
      file = new SQLiteStorage(name);
      files.set(name, file);
    }
    const kv = file;
    return flagTipMemory(
      {
        get: (key) => {
          try {
            return kv.getItemSync(key);
          } catch (err) {
            console.error("flag tip memory failed to read:", err);
            // Unreadable: treat as seen, so the tip never nags.
            return JSON.stringify({ server, personId });
          }
        },
        set: (key, value) => {
          try {
            kv.setItemSync(key, value);
          } catch (err) {
            console.error("flag tip memory failed to save:", err);
          }
        },
      },
      { server, personId },
    );
  } catch (err) {
    console.error("flag tip memory failed to open:", err);
    return unknown;
  }
}
