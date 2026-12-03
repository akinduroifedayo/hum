import type { AssetTypeDetail, AssetTypesView } from "@hum/session";
import { storeFileName } from "../sync/person-store.ts";

/**
 * Asset types the server last confirmed, kept on the phone so the screens
 * open with no connection (Foundation rule 12: offline, types are read-only).
 * Nothing here is ever sent: edits go straight to the server or not at all.
 */

/** Whose list this is: one server, one person, one site (counts are per site). */
export interface CacheScope {
  server: string;
  personId: string;
  siteId: string;
}

/** A key-value file; `hum-profile.db`'s kv-store in the app, a Map in tests. */
export interface KeyValue {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

export interface Saved<T> {
  value: T;
  /** When the server answered, in ms since the epoch. */
  savedAt: number;
}

export interface TypesCache {
  list(): Saved<AssetTypesView> | null;
  saveList(view: AssetTypesView, at: number): void;
  detail(id: string): Saved<AssetTypeDetail> | null;
  saveDetail(detail: AssetTypeDetail, at: number): void;
}

/** One file per server and person, next to their sync store (Foundation rule 8). */
export function cacheFileName(server: string, personId: string): string {
  return storeFileName(server, personId).replace(/^hum-sync-/, "hum-types-");
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Every entry carries its scope and is read back only when it matches, so a
 * key collision or a copied file never shows another person's or site's types.
 */
export function typesCache(kv: KeyValue, scope: CacheScope): TypesCache {
  const prefix = `asset-types:${scope.siteId}`;
  const read = <T>(key: string, valid: (value: unknown) => boolean) => {
    let body: unknown;
    try {
      body = JSON.parse(kv.get(key) ?? "null");
    } catch {
      return null;
    }
    if (
      !isObject(body) ||
      body.server !== scope.server ||
      body.personId !== scope.personId ||
      body.siteId !== scope.siteId ||
      typeof body.savedAt !== "number" ||
      !valid(body.value)
    )
      return null;
    return { value: body.value as T, savedAt: body.savedAt };
  };
  const write = (key: string, value: unknown, savedAt: number) =>
    kv.set(key, JSON.stringify({ ...scope, savedAt, value }));
  return {
    list: () =>
      read<AssetTypesView>(
        `${prefix}:list`,
        (v) => isObject(v) && Array.isArray(v.types),
      ),
    saveList: (view, at) => write(`${prefix}:list`, view, at),
    detail: (id) =>
      read<AssetTypeDetail>(
        `${prefix}:type:${id}`,
        (v) =>
          isObject(v) &&
          isObject(v.type) &&
          v.type.id === id &&
          Array.isArray(v.activity),
      ),
    saveDetail: (detail, at) =>
      write(`${prefix}:type:${detail.type.id}`, detail, at),
  };
}

/** A cache that keeps nothing, for when the phone's file won't open. */
export const noCache: TypesCache = {
  list: () => null,
  saveList: () => {},
  detail: () => null,
  saveDetail: () => {},
};
