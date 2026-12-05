import { storeFileName } from "../sync/person-store.ts";

/**
 * The one-time flag tip on an asset page (DESIGN.md `53-24`, `53-33`): the
 * first time a person sees the flag button there, a tip anchored to it says
 * what it flags; it never shows again for that person on this phone.
 */

/** A key-value file: the person's kv-store on the phone, a Map in tests. */
export interface KeyValue {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

export interface TipMemory {
  seen(): boolean;
  markSeen(): void;
}

/** One file per server and person, next to their sync store (Foundation rule 8). */
export function tipFileName(server: string, personId: string): string {
  return storeFileName(server, personId).replace(/^hum-sync-/, "hum-tips-");
}

const KEY = "flag-tip";

/**
 * Whether this person saw the flag tip. The entry carries its server and
 * person and counts only when they match, so a copied file or another
 * person's entry never hides the tip for someone who hasn't seen it.
 */
export function flagTipMemory(
  kv: KeyValue,
  scope: { server: string; personId: string },
): TipMemory {
  return {
    seen: () => {
      try {
        const body = JSON.parse(kv.get(KEY) ?? "null") as unknown;
        return (
          typeof body === "object" &&
          body !== null &&
          (body as Record<string, unknown>).server === scope.server &&
          (body as Record<string, unknown>).personId === scope.personId
        );
      } catch {
        return false;
      }
    },
    markSeen: () =>
      kv.set(
        KEY,
        JSON.stringify({ server: scope.server, personId: scope.personId }),
      ),
  };
}

/**
 * The tip shows only on an asset page whose primary slot is the flag, while
 * nothing covers it, and only for a person who hasn't seen it.
 */
export function flagTipShows(input: {
  onAssetPage: boolean;
  slotIsFlag: boolean;
  covered: boolean;
  seen: boolean;
}): boolean {
  return input.onAssetPage && input.slotIsFlag && !input.covered && !input.seen;
}
