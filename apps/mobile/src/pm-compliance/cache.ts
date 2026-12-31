import {
  type PmComplianceAnswer,
  type PmComplianceCyclesAnswer,
  parsePmComplianceAnswer,
  parsePmComplianceCyclesAnswer,
} from "@hum/session";
import type { CacheScope, KeyValue, Saved } from "../asset-types/cache.ts";
import { storeFileName } from "../sync/person-store.ts";

export interface ComplianceFile extends KeyValue {
  clear(): void;
}

export interface ComplianceScope extends CacheScope {
  /** The roles a copy was read under; another set never reads it back. */
  access?: string;
}

export interface ComplianceCache {
  summary(range: string): Saved<PmComplianceAnswer> | null;
  saveSummary(range: string, answer: PmComplianceAnswer, at: number): void;
  cycles(range: string, scope: string): Saved<PmComplianceCyclesAnswer> | null;
  saveCycles(
    range: string,
    scope: string,
    answer: PmComplianceCyclesAnswer,
    at: number,
  ): void;
  /** The Work report last loaded, as Hum sent it with what was asked. */
  work<T>(parse: (value: unknown) => T): Saved<T> | null;
  saveWork(value: unknown, at: number): void;
  /** Empties the person's file: Hum refused them a report it holds. */
  forget(): void;
}

export function complianceFileName(server: string, personId: string): string {
  return storeFileName(server, personId).replace(
    /^hum-sync-/,
    "hum-compliance-",
  );
}

export function complianceCache(
  kv: ComplianceFile,
  scope: ComplianceScope,
): ComplianceCache {
  const prefix = `pm-compliance:${scope.siteId}`;
  const work = `work-report:${scope.siteId}`;
  const read = <T>(key: string, parse: (value: unknown) => T) => {
    try {
      const body: unknown = JSON.parse(kv.get(key) ?? "null");
      if (typeof body !== "object" || body === null) return null;
      const entry = body as Record<string, unknown>;
      if (
        entry.server !== scope.server ||
        entry.personId !== scope.personId ||
        entry.siteId !== scope.siteId ||
        entry.access !== scope.access ||
        typeof entry.savedAt !== "number"
      )
        return null;
      return { value: parse(entry.value), savedAt: entry.savedAt };
    } catch {
      return null;
    }
  };
  const write = (key: string, value: unknown, savedAt: number) =>
    kv.set(key, JSON.stringify({ ...scope, savedAt, value }));
  return {
    summary: (range) =>
      read(`${prefix}:summary:${range}`, parsePmComplianceAnswer),
    saveSummary: (range, answer, at) =>
      write(`${prefix}:summary:${range}`, answer, at),
    cycles: (range, key) =>
      read(`${prefix}:cycles:${range}:${key}`, parsePmComplianceCyclesAnswer),
    saveCycles: (range, key, answer, at) =>
      write(`${prefix}:cycles:${range}:${key}`, answer, at),
    work: (parse) => read(work, parse),
    saveWork: (value, at) => write(work, value, at),
    forget: () => kv.clear(),
  };
}

/**
 * One saved file per server and person. `clear` empties it when the session
 * ends; a cache made before that saves nothing more, so a late answer can't
 * bring the numbers back.
 */
export function complianceShelf(open: (name: string) => ComplianceFile | null) {
  const cleared = new Map<string, number>();
  return {
    cache(scope: ComplianceScope): ComplianceCache {
      const name = complianceFileName(scope.server, scope.personId);
      const since = cleared.get(name);
      return complianceCache(
        {
          get: (key) => open(name)?.get(key) ?? null,
          set: (key, value) => {
            if (cleared.get(name) === since) open(name)?.set(key, value);
          },
          clear: () => {
            if (cleared.get(name) === since) open(name)?.clear();
          },
        },
        scope,
      );
    },
    clear(server: string, personId: string) {
      const name = complianceFileName(server, personId);
      cleared.set(name, (cleared.get(name) ?? 0) + 1);
      open(name)?.clear();
    },
  };
}
