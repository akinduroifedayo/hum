import type { ImportProposalsRequest } from "@hum/session";
import { hexOf } from "./documents-model.ts";

const KEY = "hum.import.asked";

export type AskedStore = Pick<Storage, "getItem" | "setItem">;

export function askedStore(): AskedStore | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.sessionStorage;
  } catch {
    return undefined;
  }
}

/**
 * The id to ask with. This tab keeps the last one with a hash of what it asked
 * about, so the same files chosen again after a reload get the stored answer
 * and aren't sent twice. Nothing readable from the files is kept.
 */
export async function askedId(
  store: AskedStore | undefined,
  siteId: string,
  sends: string,
  { id, files }: Pick<ImportProposalsRequest, "id" | "files">,
  fresh = false,
): Promise<string> {
  if (!store) return id;
  try {
    const bytes = new TextEncoder().encode(
      JSON.stringify([siteId, sends, files]),
    );
    const about = hexOf(
      new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    );
    const [last, lastId] = (store.getItem(KEY) ?? "").split(" ");
    if (!fresh && lastId && last === about) return lastId;
    store.setItem(KEY, `${about} ${id}`);
  } catch {
    // Without storage or a hash, a reload asks again.
  }
  return id;
}
