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

/**
 * From `200%` text (Android `2.0×`; iOS from AX2) the tip is a note in the
 * page (DESIGN.md › The tip at large text, #979).
 */
export const flagTipNoteScale = 2;

export type FlagTipLook = "measuring" | "bubble" | "note";

/**
 * Where the tip goes. From `flagTipNoteScale` it is the note. Below it the
 * bubble is drawn unseen first ("measuring") and stays a bubble only where
 * its top clears the safe area and the page's primary action (`lead`: null
 * when the page has none, undefined until measured); else it is the note.
 * Both frames are in the shell's space, from its top.
 */
export function flagTipLook(input: {
  fontScale: number;
  bubble: { top: number } | null;
  lead: { bottom: number } | null | undefined;
  safeTop: number;
}): FlagTipLook {
  if (input.fontScale >= flagTipNoteScale) return "note";
  if (input.bubble === null || input.lead === undefined) return "measuring";
  if (input.bubble.top < input.safeTop) return "note";
  if (input.lead !== null && input.bubble.top < input.lead.bottom)
    return "note";
  return "bubble";
}

/** A page's report of its primary action: which asset page (null: none open) and its frame (null: the page has none). */
export type LeadReport = {
  page: string | null;
  frame: { bottom: number } | null;
};

/**
 * The primary action of the page now showing, or undefined until that page
 * has reported, so another page's report never places the tip (#979).
 */
export function leadOn(
  report: LeadReport | undefined,
  page: string | null,
): { bottom: number } | null | undefined {
  return report !== undefined && report.page === page
    ? report.frame
    : undefined;
}
