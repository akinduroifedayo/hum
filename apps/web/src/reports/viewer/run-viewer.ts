import {
  type ReportDefinition,
  type ReportPages,
  type ReportRun,
  reportEvidencePage,
  startReportPages,
} from "@hum/session";
import type { createReportBuilderApi } from "../../report-builder-api.ts";
import type { DeliverableReport } from "../delivery/delivery-session.ts";
import {
  createFollower,
  followRun,
  isSignedOut,
  type RunApi,
  type RunProgress,
  type Wait,
} from "../delivery/follow.ts";
import {
  createRecordsReader,
  isRefused,
  type RecordsAsk,
} from "./records-reader.ts";
import type { ViewerProblem, ViewerState } from "./report-viewer.ts";

export type RunViewerApi = RunApi &
  Pick<ReturnType<typeof createReportBuilderApi>, "opened" | "evidence">;

export interface OpenRun {
  readonly kind: "open";
  /** The run on show; while `running`, the one being prepared again. */
  readonly run: ReportRun;
  readonly definition: ReportDefinition;
  readonly pages: ReportPages;
  readonly tab: string | null;
  readonly running: boolean;
  readonly progress: RunProgress | null;
  readonly cancelling: boolean;
  readonly offline: boolean;
  readonly problem: ViewerProblem | null;
}

export type RunViewerState =
  | Exclude<ViewerState, { readonly kind: "open" }>
  | OpenRun;

interface Wanted {
  id: string;
  /** What was on show, to come back to. */
  held: OpenRun | null;
  records: RecordsAsk | null;
}

const LONG_MS = 4000;

const IDLE = {
  running: false,
  progress: null,
  cancelling: false,
  offline: false,
} as const;

const problemOf = ({ state }: ReportRun): ViewerProblem | null =>
  state === "ready" || state === "running" ? null : state;

export const runDeliverable = (
  state: RunViewerState,
): DeliverableReport | null =>
  state.kind === "open"
    ? {
        name: state.run.name,
        source: { kind: "run", run_id: state.run.id },
        run: !state.running && state.run.state === "ready" ? state.run : null,
        saved: null,
      }
    : null;

/**
 * One of a person's own runs, opened by its id, whatever it was prepared from.
 * Access is checked again each time they come back. Preparing it again starts
 * a new run on the server with the same settings and the same limits on access.
 */
export function createRunViewer({
  site,
  api,
  onSignedOut,
  announce,
  newId = () => crypto.randomUUID(),
  now = () => Date.now(),
  wait,
}: {
  site: string;
  api: RunViewerApi;
  onSignedOut: () => void;
  /** A long run is ready: the person may be anywhere in Hum by now. */
  announce: (report: string) => void;
  newId?: () => string;
  now?: () => number;
  wait?: Wait;
}) {
  const follower = createFollower(wait);
  const listeners = new Set<() => void>();
  let state: RunViewerState = { kind: "closed" };
  let wanted: Wanted | null = null;

  function set(next: RunViewerState) {
    state = next;
    for (const listener of listeners) listener();
  }
  function patch(change: Partial<OpenRun>) {
    if (state.kind === "open") set({ ...state, ...change });
  }

  const records = createRecordsReader({
    read: async (chart, ask) => {
      const result =
        state.kind === "open"
          ? state.run.results?.find((each) => each.chart.id === chart)
          : undefined;
      if (state.kind !== "open" || !result)
        return { ok: false, error: { error: "not_found" } };
      return result.source === "unavailable" || !result.page
        ? { ok: true, value: reportEvidencePage(result, ask) }
        : api.evidence(site, state.run.id, chart, ask);
    },
    refused: (error) => {
      if (isSignedOut(error)) onSignedOut();
      else void recheck();
    },
  });

  function refuse(error: string) {
    records.close();
    if (isSignedOut(error)) onSignedOut();
    if (isRefused(error)) {
      wanted = null;
      set({ kind: "gone" });
    } else set({ kind: "failed", offline: error === "no_connection" });
  }

  async function load(want: Wanted): Promise<void> {
    const mine = follower.begin();
    wanted = want;
    records.close();
    set({ kind: "opening" });
    const answer = await api.opened(site, want.id);
    if (!follower.live(mine)) return;
    if (!answer.ok) {
      refuse(answer.error.error);
      return;
    }
    const { run, definition } = answer.value;
    const pages =
      want.held?.pages ??
      definition.pages ??
      startReportPages(definition.charts, newId);
    set({
      kind: "open",
      run,
      definition,
      pages,
      tab: want.held?.tab ?? pages.tabs[0]?.id ?? null,
      ...IDLE,
      problem: problemOf(run),
    });
    if (run.state === "running") await prepare(run.id, run.id);
    else if (want.records && run.results) await records.open(want.records);
  }

  /** Follows run `id`, starting it from run `from` unless it is already there. */
  async function prepare(id: string, from: string): Promise<void> {
    const mine = follower.begin();
    const startedAt = now();
    records.close();
    patch({ ...IDLE, running: true, problem: null });
    const outcome = await followRun(follower, mine, {
      api,
      site,
      id,
      source: { kind: "run", run_id: from },
      seen: (progress, offline) => {
        if (state.kind === "open")
          patch({ progress: progress ?? state.progress, offline });
      },
    });
    switch (outcome.kind) {
      case "dropped":
        return;
      case "cancelled":
        patch({ ...IDLE, problem: "cancelled" });
        return;
      case "refused": {
        const { error } = outcome;
        if (isRefused(error)) {
          refuse(error);
          return;
        }
        patch({
          ...IDLE,
          problem: error === "run_active" ? "busy" : "server_error",
        });
        if (isSignedOut(error)) onSignedOut();
        return;
      }
      case "ended": {
        const { value } = outcome;
        patch({ ...IDLE, run: value, problem: problemOf(value) });
        if (value.state === "ready" && now() - startedAt >= LONG_MS)
          announce(value.name);
      }
    }
  }

  async function recheck(): Promise<void> {
    if (state.kind === "open" && !state.running)
      await load({
        id: state.run.id,
        held: state,
        records: records.current()?.ask ?? null,
      });
  }

  return {
    current: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    records,
    open: (id: string) => load({ id, held: null, records: null }),
    /** Asks again whether the person may see it, and keeps their place. */
    recheck,
    async retry() {
      if (state.kind === "failed" && wanted) await load(wanted);
    },
    /** Prepares the same settings again, with new figures. */
    async refresh() {
      if (state.kind === "open" && !state.running)
        await prepare(newId(), state.run.id);
    },
    cancel() {
      if (state.kind !== "open" || !state.running) return;
      patch({ cancelling: true });
      follower.cancel();
    },
    showTab: (tab: string) => patch({ tab }),
    close() {
      follower.stop();
      records.close();
      wanted = null;
      set({ kind: "closed" });
    },
  };
}

export type RunViewer = ReturnType<typeof createRunViewer>;
