import type {
  PmComplianceAnswer,
  PmComplianceCyclesAnswer,
} from "@hum/session";
import type { Saved } from "../asset-types/cache.ts";
import type { Answer } from "../auth/api.ts";
import { readStatus } from "../pms/contents.ts";
import type { ComplianceApi, ComplianceError } from "./api.ts";
import type { ComplianceCache } from "./cache.ts";
import {
  type LoadStatus,
  type PmComplianceRange,
  type PmComplianceScope,
  rangeKey,
  scopeKey,
} from "./model.ts";

export interface Slot<T> {
  saved: Saved<T> | null;
  status: LoadStatus;
}

export interface ComplianceStore {
  summary(range: PmComplianceRange): Slot<PmComplianceAnswer>;
  cycles(
    range: PmComplianceRange,
    scope: PmComplianceScope,
  ): Slot<PmComplianceCyclesAnswer>;
  loadSummary(range: PmComplianceRange): Promise<LoadStatus>;
  loadCycles(
    range: PmComplianceRange,
    scope: PmComplianceScope,
  ): Promise<LoadStatus>;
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
  const set = (key: string, slot: Slot<unknown>) => {
    slots.set(key, slot);
    version += 1;
    for (const listener of listeners) listener();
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
    gone: () => void = () => {},
  ): Promise<LoadStatus> => {
    const already = running.get(key);
    if (already) return already;
    const before = read();
    if (before.status === "idle" || before.status === "failed")
      set(key, { ...before, status: "loading" });
    const done = ask().then((answer): LoadStatus => {
      running.delete(key);
      if (closed) return "idle";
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
        gone();
        set(key, { saved: null, status: "gone" });
        return "gone";
      }
      set(key, { saved: read().saved, status: "failed" });
      return "failed";
    });
    running.set(key, done);
    return done;
  };
  // Hum refused the report, so every copy read before that goes too.
  const reportGone = () => {
    cache.forget();
    for (const key of slots.keys())
      slots.set(key, { saved: null, status: "gone" });
  };
  const summaryKey = (range: PmComplianceRange) => `summary:${rangeKey(range)}`;
  const cyclesKey = (range: PmComplianceRange, scope: PmComplianceScope) =>
    `cycles:${rangeKey(range)}:${scopeKey(scope)}`;
  const summary = (range: PmComplianceRange) =>
    slot(summaryKey(range), () => cache.summary(rangeKey(range)));
  const cycles = (range: PmComplianceRange, scope: PmComplianceScope) =>
    slot(cyclesKey(range, scope), () =>
      cache.cycles(rangeKey(range), scopeKey(scope)),
    );
  const loadSummary = (range: PmComplianceRange) =>
    load(
      summaryKey(range),
      () => summary(range),
      () => api.summary(range),
      (value, at) => cache.saveSummary(rangeKey(range), value, at),
      reportGone,
    );
  return {
    summary,
    cycles,
    loadSummary,
    loadCycles: (range, scope) =>
      load(
        cyclesKey(range, scope),
        () => cycles(range, scope),
        () => api.cycles(range, scope),
        (value, at) =>
          cache.saveCycles(rangeKey(range), scopeKey(scope), value, at),
        // The report has the same access, so ask whether it is refused too.
        () => void loadSummary(range),
      ),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    version: () => version,
    close: () => {
      closed = true;
      listeners.clear();
    },
  };
}
