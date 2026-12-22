import {
  type CsvFormat,
  type ExportEnd,
  type ExportSource,
  type ExportStep,
  exportReport,
} from "./export-report.ts";
import type { ReportRunsApi } from "./overview-api.ts";

export type ExportState =
  | { readonly kind: "idle" }
  | { readonly kind: "running"; readonly step: ExportStep }
  | { readonly kind: "ready"; readonly name: string; readonly csv: string }
  | { readonly kind: "busy" | "gone" | "failed" };

/** One CSV export at a site. It outlives the Reports tab, never the session. */
export interface ExportStore {
  state(): ExportState;
  /** Replaces any export under way, once Hum has stopped it. */
  start(report: ExportSource, format: CsvFormat, name: string): Promise<void>;
  /** Hands a ready file to the phone's share sheet, once. */
  share(): Promise<void>;
  /** Stops an export, or drops what the last one left. */
  cancel(): void;
  subscribe(listener: () => void): () => void;
  version(): number;
  close(): void;
}

const IDLE: ExportState = { kind: "idle" };

/** Ends early when the export is cancelled. */
const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((done) => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      done();
    };
    const timer = setTimeout(finish, ms);
    signal.addEventListener("abort", finish);
  });

export function exportStore({
  api,
  newId,
  share,
  onLost,
  wait = pause,
}: {
  api: ReportRunsApi;
  newId: () => string;
  share: (csv: string, name: string, current: () => boolean) => Promise<void>;
  onLost: (error: "signed_out" | "session_ended") => void;
  wait?: (ms: number, signal: AbortSignal) => Promise<void>;
}): ExportStore {
  const listeners = new Set<() => void>();
  let state: ExportState = IDLE;
  let running: AbortController | null = null;
  let last: Promise<unknown> = Promise.resolve();
  let version = 0;
  let closed = false;
  const set = (next: ExportState) => {
    state = next;
    version += 1;
    for (const listener of listeners) listener();
  };
  const stop = () => {
    running?.abort();
    running = null;
  };
  return {
    state: () => state,
    start: async (report, format, name) => {
      if (closed) return;
      stop();
      const control = new AbortController();
      const { signal } = control;
      running = control;
      set({
        kind: "running",
        step: { kind: "report", done: 0, total: report.charts.length },
      });
      const ended = last.then((): ExportEnd | Promise<ExportEnd> =>
        signal.aborted
          ? { kind: "cancelled" }
          : exportReport({
              api,
              report,
              format,
              newId,
              wait: (ms) => wait(ms, signal),
              signal,
              onStep: (step) => {
                if (!signal.aborted) set({ kind: "running", step });
              },
            }),
      );
      last = ended;
      const end = await ended;
      if (running !== control) return;
      running = null;
      switch (end.kind) {
        case "ready":
          return set({ kind: "ready", name, csv: end.csv });
        case "signed_out":
          set(IDLE);
          return onLost(end.error);
        case "cancelled":
          return set(IDLE);
        default:
          return set({ kind: end.kind });
      }
    },
    share: async () => {
      if (state.kind !== "ready") return;
      const { csv, name } = state;
      set(IDLE);
      const mine = version;
      try {
        await share(csv, name, () => !closed && version === mine);
      } catch {
        if (!closed && version === mine) set({ kind: "failed" });
      }
    },
    cancel: () => {
      stop();
      if (closed || state === IDLE) return;
      set(IDLE);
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
      stop();
      state = IDLE;
      listeners.clear();
    },
  };
}
