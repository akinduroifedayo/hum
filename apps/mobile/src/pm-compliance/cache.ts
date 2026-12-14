import {
  type PmComplianceAnswer,
  type PmComplianceCyclesAnswer,
  parsePmComplianceAnswer,
  parsePmComplianceCyclesAnswer,
} from "@hum/session";
import type { CacheScope, KeyValue, Saved } from "../asset-types/cache.ts";
import { storeFileName } from "../sync/person-store.ts";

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
}

export function complianceFileName(server: string, personId: string): string {
  return storeFileName(server, personId).replace(
    /^hum-sync-/,
    "hum-compliance-",
  );
}

export function complianceCache(
  kv: KeyValue,
  scope: CacheScope,
): ComplianceCache {
  const prefix = `pm-compliance:${scope.siteId}`;
  const read = <T>(key: string, parse: (value: unknown) => T) => {
    try {
      const body: unknown = JSON.parse(kv.get(key) ?? "null");
      if (typeof body !== "object" || body === null) return null;
      const entry = body as Record<string, unknown>;
      if (
        entry.server !== scope.server ||
        entry.personId !== scope.personId ||
        entry.siteId !== scope.siteId ||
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
  };
}

export const noComplianceCache: ComplianceCache = {
  summary: () => null,
  saveSummary: () => {},
  cycles: () => null,
  saveCycles: () => {},
};
