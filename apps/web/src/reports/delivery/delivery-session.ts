import type {
  ReportAccess,
  ReportChart,
  ReportExport,
  ReportExportEntry,
  ReportExportFormat,
  ReportExportHandoff,
  ReportRun,
  ReportRunSource,
} from "@hum/session";
import type { createReportExportApi } from "../../report-export-api.ts";
import {
  createFollower,
  followRun,
  isSignedOut,
  type RunApi,
  type RunProgress,
  type Wait,
} from "./follow.ts";

export type ExportApi = ReturnType<typeof createReportExportApi>;

/** The report on screen, from the overview or the builder. */
export interface DeliverableReport {
  readonly name: string;
  /** With the filters, period or draft the person is looking at now. */
  readonly source: ReportRunSource;
  /** The ready run on screen for exactly this source, else null. */
  readonly run: ReportRun | null;
  /** The published report, if there is one; only its owner schedules it. */
  readonly saved: { readonly id: string; readonly access: ReportAccess } | null;
  /** How many combined cards the report has. No file, handover or email holds them. */
  readonly combined?: number;
}

/** The charts a person can choose from; none while Hum hasn't said what they are. */
export const deliverableCharts = ({
  source,
  run,
}: Pick<DeliverableReport, "source" | "run">): readonly ReportChart[] =>
  run?.results?.map(({ chart }) => chart) ??
  (source.kind === "definition" ? source.definition.charts : []);

export interface DeliveryAsk {
  /** Null for an export found again later, which only has its run. */
  readonly source: ReportRunSource | null;
  /** The ready run on screen for this source; null prepares one. */
  readonly run: ReportRun | null;
  readonly format: ReportExportFormat;
  readonly handoff: ReportExportHandoff;
  /** The saved handover to make a PDF of, in place of the report's charts. */
  readonly handover: string | null;
  /** Charts to keep out of the file; every other chart of the run is in it. */
  readonly leftOut: readonly string[];
  /** The person has seen or checked this run, so no other may stand in for it. */
  readonly exact: boolean;
}

export type DeliveryProblem =
  /** Hum is already preparing something else for this person. */
  | "busy"
  | "empty"
  | "failed"
  /** The figures expired, or the report changed since they were prepared. */
  | "stale"
  | "server_error";

export type DeliveryState =
  | { readonly kind: "idle" }
  | {
      readonly kind: "working";
      readonly ask: DeliveryAsk;
      readonly step: "figures" | "file";
      readonly progress: RunProgress | null;
      readonly cancelling: boolean;
      readonly offline: boolean;
    }
  | {
      readonly kind: "ready";
      readonly ask: DeliveryAsk;
      readonly run: ReportRun;
      readonly file: ReportExport;
      readonly preview: Blob | null;
      readonly saved: boolean;
      readonly fetching: boolean;
      readonly fetchProblem: "offline" | "server" | null;
    }
  | { readonly kind: "cancelled"; readonly ask: DeliveryAsk }
  | {
      readonly kind: "problem";
      readonly ask: DeliveryAsk;
      readonly problem: DeliveryProblem;
    }
  /** Asking Hum about an export from an earlier visit. */
  | {
      readonly kind: "finding";
      readonly run: string;
      readonly problem: "offline" | "server" | null;
    }
  /** The run is open to the person, but Hum has no export of it to show them. */
  | { readonly kind: "unknown" }
  /** The report or site isn't open to the person now; nothing of it is kept. */
  | { readonly kind: "gone" };

/** Longer than this and the person has likely moved on, so Hum tells them. */
const LONG_MS = 4000;

const FILE_NAMES: Record<ReportExportFormat, string> = {
  pdf: "hum-report.pdf",
  summary_csv: "hum-report-summary.csv",
  detail_csv: "hum-report-detail.csv",
};

const IDLE: DeliveryState = { kind: "idle" };

/** One person's report files at one site: prepare, follow, cancel and hand over. */
export function createDeliverySession({
  site,
  runs,
  files,
  save,
  announce,
  onSignedOut,
  newId = () => crypto.randomUUID(),
  now = () => Date.now(),
  wait,
}: {
  site: string;
  runs: RunApi;
  files: ExportApi;
  save: (file: { name: string; blob: Blob }) => void;
  /** A long one ended: the person may be anywhere in Hum by now. */
  announce: (outcome: "ready" | "failed", ask: DeliveryAsk) => void;
  onSignedOut: () => void;
  newId?: () => string;
  now?: () => number;
  wait?: Wait;
}) {
  const follower = createFollower(wait);
  const listeners = new Set<() => void>();
  let state: DeliveryState = IDLE;
  /** The ids of an attempt whose outcome is unknown, for a safe repeat. */
  let unsettled: { run: string; file: string } | null = null;
  let leftOut: readonly string[] = [];
  let active: symbol | null = null;
  let queuedRun: string | null = null;

  function tell() {
    for (const listener of listeners) listener();
  }

  function set(next: DeliveryState) {
    state = next;
    tell();
  }

  function clear() {
    follower.stop();
    active = null;
    queuedRun = null;
    unsettled = null;
    set(IDLE);
  }

  function close() {
    leftOut = [];
    clear();
  }

  function refuse(error: string, ask: DeliveryAsk): void {
    if (isSignedOut(error)) {
      close();
      onSignedOut();
      return;
    }
    switch (error) {
      case "not_found":
      case "access_refused":
        set({ kind: "gone" });
        return;
      case "run_active":
      case "export_active":
        set({ kind: "problem", ask, problem: "busy" });
        return;
      case "run_not_ready":
      case "export_not_ready":
      case "changed":
        set({ kind: "problem", ask, problem: "stale" });
        return;
      default:
        set({ kind: "problem", ask, problem: "server_error" });
        return;
    }
  }

  async function fetchFile(use: (blob: Blob) => void): Promise<void> {
    if (state.kind !== "ready" || state.fetching) return;
    const ready = state;
    const mine = follower.current();
    set({ ...ready, fetching: true, fetchProblem: null });
    const answer = await files.file(site, ready.run.id, ready.file.id);
    if (!follower.live(mine)) return;
    if (answer.ok) {
      set({ ...ready, fetching: false, fetchProblem: null });
      use(answer.value);
      return;
    }
    const { error } = answer.error;
    if (error === "no_connection")
      set({ ...ready, fetching: false, fetchProblem: "offline" });
    else if (error === "server_error")
      set({ ...ready, fetching: false, fetchProblem: "server" });
    else refuse(error, ready.ask);
  }

  const saveIt = () =>
    fetchFile((blob) => {
      if (state.kind !== "ready") return;
      save({ name: FILE_NAMES[state.file.format], blob });
      set({ ...state, saved: true });
    });
  const showIt = () =>
    fetchFile((preview) => {
      if (state.kind === "ready") set({ ...state, preview });
    });

  /** Keep the current attempt, including its automatic handoff, until it settles. */
  async function finishBeforeRecovery(
    work: () => Promise<void>,
  ): Promise<void> {
    const task = Symbol();
    active = task;
    try {
      await work();
    } finally {
      if (active === task) {
        active = null;
        const next = queuedRun;
        queuedRun = null;
        if (next !== null) await recover(next);
      }
    }
  }

  const go = (
    ask: DeliveryAsk,
    repeated?: { run: string; file: string },
  ): Promise<void> =>
    active === null
      ? finishBeforeRecovery(() => prepare(ask, repeated))
      : Promise.resolve();

  async function prepare(
    ask: DeliveryAsk,
    repeated?: { run: string; file: string },
  ): Promise<void> {
    let ids = repeated ?? { run: newId(), file: newId() };
    const mine = follower.begin();
    const began = now();
    const isLong = () => now() - began > LONG_MS;
    unsettled = null;
    let { run } = ask;
    let mayRenew = run !== null && !ask.exact;

    const working = (
      step: "figures" | "file",
      progress: RunProgress | null = null,
      offline = false,
    ) =>
      set({
        kind: "working",
        ask,
        step,
        progress,
        offline,
        cancelling: follower.cancelling(),
      });
    const fail = (error: string) => {
      if (error === "server_error") unsettled = ids;
      refuse(error, ask);
      if (state.kind === "problem" && isLong()) announce("failed", ask);
    };

    for (;;) {
      if (!run) {
        const { source } = ask;
        if (!source) return fail("run_not_ready");
        working("figures");
        const got = await followRun(follower, mine, {
          api: runs,
          site,
          id: ids.run,
          source,
          seen: (progress, offline) => working("figures", progress, offline),
        });
        if (got.kind === "dropped") return;
        if (got.kind === "refused") return fail(got.error);
        if (
          got.kind === "cancelled" ||
          got.value.state === "cancelled" ||
          follower.cancelling()
        )
          return set({ kind: "cancelled", ask });
        if (got.value.state !== "ready") {
          set({ kind: "problem", ask, problem: "failed" });
          if (isLong()) announce("failed", ask);
          return;
        }
        run = got.value;
      }

      const from: ReportRun = run;
      const charts = (from.results ?? [])
        .map(({ chart }) => chart.id)
        .filter((id) => !ask.leftOut.includes(id));
      if (ask.handover === null && charts.length === 0)
        return set({ kind: "problem", ask, problem: "empty" });
      const { handoff } = ask;
      const file = ids.file;
      working("file");
      const made = await follower.follow<ReportExport>(mine, {
        start: () =>
          files.start(
            site,
            from.id,
            ask.handover === null
              ? { id: file, format: ask.format, handoff, charts }
              : { id: file, format: "pdf", handoff, handover: ask.handover },
          ),
        read: () => files.read(site, from.id, file),
        cancel: () => files.cancel(site, from.id, file),
        going: (each) => each.state === "preparing",
        seen: (each) => working("file", null, each === null),
      });
      switch (made.kind) {
        case "dropped":
          return;
        case "cancelled":
          return set({ kind: "cancelled", ask });
        case "refused":
          if (
            mayRenew &&
            (made.error === "run_not_ready" || made.error === "changed")
          ) {
            mayRenew = false;
            run = null;
            ids = { run: newId(), file: newId() };
            continue;
          }
          return fail(made.error);
      }
      switch (made.value.state) {
        case "cancelled":
          return set({ kind: "cancelled", ask });
        case "expired":
          return fail("export_not_ready");
        case "preparing":
        case "failed":
          set({ kind: "problem", ask, problem: "failed" });
          if (isLong()) announce("failed", ask);
          return;
      }
      const wanted = !follower.cancelling();
      set(readyWith(ask, from, made.value));
      if (!wanted) return;
      if (isLong()) announce("ready", ask);
      else await (handoff === "download" ? saveIt() : showIt());
      return;
    }
  }

  const readyWith = (
    ask: DeliveryAsk,
    run: ReportRun,
    file: ReportExport,
  ): DeliveryState => ({
    kind: "ready",
    ask,
    run,
    file,
    preview: null,
    saved: false,
    fetching: false,
    fetchProblem: null,
  });

  /** Follows one export from an earlier visit. False when it can't be shown. */
  async function reopen(
    mine: number,
    run: ReportRun,
    { id, format, handoff, handover, left_out }: ReportExportEntry,
  ): Promise<boolean> {
    const ask: DeliveryAsk = {
      source: null,
      run,
      format,
      handoff,
      handover,
      leftOut: left_out,
      exact: true,
    };
    const read = () => files.read(site, run.id, id);
    const found = await read();
    if (!follower.live(mine)) return true;
    if (!found.ok) {
      const { error } = found.error;
      if (error === "not_found") return false;
      lose(run.id, error, ask);
      return true;
    }
    let file = found.value;
    if (file.state === "preparing") {
      const working = (offline: boolean) =>
        set({
          kind: "working",
          ask,
          step: "file",
          progress: null,
          cancelling: follower.cancelling(),
          offline,
        });
      working(false);
      const ended = await follower.follow<ReportExport>(mine, {
        start: read,
        read,
        cancel: () => files.cancel(site, run.id, id),
        going: ({ state }) => state === "preparing",
        seen: (each) => working(each === null),
      });
      if (ended.kind === "dropped") return true;
      if (ended.kind === "refused") {
        refuse(ended.error, ask);
        return true;
      }
      if (ended.kind === "cancelled" || ended.value.state === "cancelled") {
        set({ kind: "cancelled", ask });
        return true;
      }
      file = ended.value;
    }
    switch (file.state) {
      case "preparing":
      case "cancelled":
        return false;
      case "ready":
        set(readyWith(ask, run, file));
        return true;
      case "failed":
        set({
          kind: "problem",
          ask,
          problem: run.state === "ready" ? "failed" : "stale",
        });
        return true;
      case "expired":
        set({ kind: "problem", ask, problem: "stale" });
        return true;
    }
  }

  /** Access was lost, or the answer never came; says which. */
  function lose(run: string, error: string, ask: DeliveryAsk | null): void {
    if (error === "no_connection")
      set({ kind: "finding", run, problem: "offline" });
    else if (error === "not_found" || error === "access_refused")
      set({ kind: "gone" });
    else if (ask && error !== "server_error") refuse(error, ask);
    else if (isSignedOut(error)) {
      close();
      onSignedOut();
    } else set({ kind: "finding", run, problem: "server" });
  }

  /**
   * Finds the person's newest export of a run, whichever browser started it.
   * Hum checks their access to the run and the export before either is shown.
   */
  async function recover(id: string): Promise<void> {
    if (active !== null) {
      queuedRun = id;
      tell();
      return;
    }
    await finishBeforeRecovery(() => findExport(id));
  }

  async function findExport(id: string): Promise<void> {
    const mine = follower.begin();
    unsettled = null;
    set({ kind: "finding", run: id, problem: null });
    const opened = await runs.run(site, id);
    if (!follower.live(mine)) return;
    if (!opened.ok) return lose(id, opened.error.error, null);
    const listed = await files.list(site, id);
    if (!follower.live(mine)) return;
    if (!listed.ok) return lose(id, listed.error.error, null);
    for (const made of listed.value) {
      if (await reopen(mine, opened.value, made)) return;
      if (!follower.live(mine)) return;
    }
    set({ kind: "unknown" });
  }

  return {
    current: () => state,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    start: (ask: DeliveryAsk) => go(ask),

    leftOut: () => leftOut,
    /** Keeps the choice among the charts offered, and any made on other reports. */
    choose(offered: readonly string[], chosen: readonly string[]) {
      leftOut = [
        ...leftOut.filter((id) => !offered.includes(id)),
        ...offered.filter((id) => !chosen.includes(id)),
      ];
      tell();
    },

    /** Hum may have finished already; its answer decides, not the press. */
    cancel() {
      if (state.kind !== "working" || state.cancelling) return;
      set({ ...state, cancelling: true });
      follower.cancel();
    },

    /** The same request again; an attempt with no answer keeps its ids. */
    async retry(): Promise<void> {
      if (state.kind !== "problem" && state.kind !== "cancelled") return;
      await go(state.ask, unsettled ?? undefined);
    },

    /** New figures for the source as it is now. A handover is checked first. */
    async renew(source: ReportRunSource): Promise<void> {
      if (state.kind !== "ready" && state.kind !== "problem") return;
      const { ask } = state;
      if (ask.handover !== null) return;
      await go({ ...ask, source, run: null, exact: false });
    },

    /** Opens the export a notification is about, by the run it names. */
    recover,
    recoveryPending: () => queuedRun !== null,
    dismissRecovery() {
      if (queuedRun === null) return;
      queuedRun = null;
      tell();
    },

    show: showIt,

    /** A preview is saved as its own download, so the log says which it was. */
    async download(): Promise<void> {
      if (state.kind !== "ready") return;
      const { ask, run } = state;
      if (ask.handoff === "download") await saveIt();
      else await go({ ...ask, run, handoff: "download", exact: true });
    },

    dismiss() {
      if (state.kind !== "working") clear();
    },

    /** Forgets everything, for a sign-out or a change of site. */
    close,
  };
}

export type DeliverySession = ReturnType<typeof createDeliverySession>;
