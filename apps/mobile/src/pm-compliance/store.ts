import type {
  PmComplianceAnswer,
  PmComplianceCyclesAnswer,
  PmComplianceFilters,
  PmRecoveryAnswer,
} from "@hum/session";
import type { Saved } from "../asset-types/cache.ts";
import type { Answer } from "../auth/api.ts";
import { readStatus } from "../pms/contents.ts";
import type { ComplianceApi, ComplianceError } from "./api.ts";
import type { ComplianceCache } from "./cache.ts";
import {
  cyclesFilters,
  type LoadStatus,
  type PmComplianceRange,
  type PmComplianceScope,
  scopeKey,
  summaryKey,
} from "./model.ts";

export interface Slot<T> {
  saved: Saved<T> | null;
  status: LoadStatus;
}

export interface ComplianceStore {
  summary(
    range: PmComplianceRange,
    filters?: PmComplianceFilters,
  ): Slot<PmComplianceAnswer>;
  cycles(
    range: PmComplianceRange,
    scope: PmComplianceScope,
    filters?: PmComplianceFilters,
  ): Slot<PmComplianceCyclesAnswer>;
  loadSummary(
    range: PmComplianceRange,
    filters?: PmComplianceFilters,
  ): Promise<LoadStatus>;
  loadCycles(
    range: PmComplianceRange,
    scope: PmComplianceScope,
    filters?: PmComplianceFilters,
  ): Promise<LoadStatus>;
  recovery(): Slot<PmRecoveryAnswer>;
  loadRecovery(): Promise<LoadStatus>;
  subscribe(listener: () => void): () => void;
  version(): number;
  close(): void;
}

export function complianceStore({
  api,
  cache,
  now,
  onLost,
}: {
  api: ComplianceApi;
  cache: ComplianceCache;
  now: () => number;
  onLost: (error: "signed_out" | "session_ended") => void;
}): ComplianceStore {
  const slots = new Map<string, Slot<unknown>>();
  const running = new Map<string, Promise<LoadStatus>>();
  const listeners = new Set<() => void>();
  let version = 0;
  let closed = false;
  const notify = () => {
    version += 1;
    for (const listener of listeners) listener();
  };
  const set = (key: string, slot: Slot<unknown>) => {
    slots.set(key, slot);
    notify();
  };
  // Hum refused the report, so every copy read before that goes too.
  const reportGone = () => {
    running.clear();
    cache.forget();
    for (const key of slots.keys())
      slots.set(key, { saved: null, status: "gone" });
    notify();
  };
  const slot = <T>(key: string, saved: () => Saved<T> | null): Slot<T> => {
    let found = slots.get(key);
    if (!found) {
      found = { saved: saved(), status: "idle" };
      slots.set(key, found);
    }
    return found as Slot<T>;
  };
  const load = <T>(
    key: string,
    read: () => Slot<T>,
    ask: () => Promise<Answer<T, ComplianceError>>,
    save: (value: T, at: number) => void,
  ): Promise<LoadStatus> => {
    const already = running.get(key);
    if (already) return already;
    const before = read();
    if (before.status === "idle" || before.status === "failed")
      set(key, { ...before, status: "loading" });
    const done = ask().then((answer): LoadStatus => {
      if (closed) return "idle";
      if (running.get(key) !== done) return "gone";
      running.delete(key);
      const status = readStatus(answer);
      if (answer.kind === "ok") {
        const savedAt = now();
        save(answer.value, savedAt);
        set(key, { saved: { value: answer.value, savedAt }, status: "ok" });
        return "ok";
      }
      if (status === "signed_out")
        onLost(
          answer.kind === "refused" && answer.error.error === "session_ended"
            ? "session_ended"
            : "signed_out",
        );
      if (status === "gone") {
        reportGone();
        return "gone";
      }
      set(key, { saved: read().saved, status: "failed" });
      return "failed";
    });
    running.set(key, done);
    return done;
  };
  const cyclesRange = (
    range: PmComplianceRange,
    scope: PmComplianceScope,
    filters?: PmComplianceFilters,
  ) => summaryKey(range, cyclesFilters(scope, filters));
  const summary = (range: PmComplianceRange, filters?: PmComplianceFilters) => {
    const key = summaryKey(range, filters);
    return slot(`summary:${key}`, () => cache.summary(key));
  };
  const cycles = (
    range: PmComplianceRange,
    scope: PmComplianceScope,
    filters?: PmComplianceFilters,
  ) => {
    const within = cyclesRange(range, scope, filters);
    return slot(`cycles:${within}:${scopeKey(scope)}`, () =>
      cache.cycles(within, scopeKey(scope)),
    );
  };
  const recovery = () => slot<PmRecoveryAnswer>("recovery", () => null);
  return {
    summary,
    cycles,
    recovery,
    loadRecovery: () =>
      load(
        "recovery",
        recovery,
        () => api.recovery(),
        () => {},
      ),
    loadSummary: (range, filters) => {
      const key = summaryKey(range, filters);
      return load(
        `summary:${key}`,
        () => summary(range, filters),
        () => api.summary(range, filters),
        (value, at) => cache.saveSummary(key, value, at),
      );
    },
    loadCycles: (range, scope, filters) => {
      const within = cyclesRange(range, scope, filters);
      return load(
        `cycles:${within}:${scopeKey(scope)}`,
        () => cycles(range, scope, filters),
        () => api.cycles(range, scope, filters),
        (value, at) => cache.saveCycles(within, scopeKey(scope), value, at),
      );
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    version: () => version,
    close: () => {
      closed = true;
      running.clear();
      listeners.clear();
    },
  };
}
