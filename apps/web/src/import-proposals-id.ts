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

/** A hash of what is asked. Null where this tab can't keep an id. */
async function aboutOf(
  siteId: string,
  sends: string,
  files: ImportProposalsRequest["files"],
): Promise<string | null> {
  try {
    const bytes = new TextEncoder().encode(
      JSON.stringify([siteId, sends, files]),
    );
    return hexOf(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));
  } catch {
    return null;
  }
}

function idKept(store: AskedStore, about: string): string | null {
  const [last, lastId] = (store.getItem(KEY) ?? "").split(" ");
  return (last === about && lastId) || null;
}

/** The id this tab kept for these files, which may have been asked with before. */
export async function keptId(
  store: AskedStore | undefined,
  siteId: string,
  sends: string,
  files: ImportProposalsRequest["files"],
): Promise<string | null> {
  const about = store && (await aboutOf(siteId, sends, files));
  try {
    return about ? idKept(store, about) : null;
  } catch {
    return null;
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
  const about = store && (await aboutOf(siteId, sends, files));
  if (!about) return id;
  try {
    const kept = fresh ? null : idKept(store, about);
    if (kept) return kept;
    store.setItem(KEY, `${about} ${id}`);
  } catch {
    // Without storage or a hash, a reload asks again.
  }
  return id;
}
