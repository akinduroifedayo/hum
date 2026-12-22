import {
  discardHandoverSummary,
  type ReportHandoverDecision,
  type ReportHandoverDraft,
  type ReportHandoverEntry,
  type ReportRun,
  type ReportRunSource,
  type SavedReportHandover,
} from "@hum/session";
import type { createReportHandoverApi } from "../../report-handover-api.ts";
import {
  createFollower,
  followRun,
  isSignedOut,
  type RunApi,
  type RunProgress,
  sourceKey,
  type Wait,
} from "./follow.ts";

export type HandoverApi = ReturnType<typeof createReportHandoverApi>;

export type HandoverProblem =
  | "busy"
  | "failed"
  | "gone"
  | "stale"
  | "changed"
  | "unsupported"
  | "offline"
  | "server_error";

export interface HandoverState {
  readonly phase: "closed" | "preparing" | "ready" | "cancelled" | "problem";
  readonly source: ReportRunSource | null;
  /** The run every line is checked against. */
  readonly run: ReportRun | null;
  readonly progress: RunProgress | null;
  readonly cancelling: boolean;
  readonly offline: boolean;
  readonly saved: SavedReportHandover | null;
  /** The person's other handovers of this report, the latest first. */
  readonly earlier: readonly ReportHandoverEntry[];
  /** The commentary as typed. */
  readonly words: string;
  readonly busy: "saving" | "drafting" | "discarding" | null;
  readonly problem: HandoverProblem | null;
  readonly noDraft:
    | Extract<ReportHandoverDraft, { handover: null }>["reason"]
    | null;
}

/** Words not saved yet, and what they are about; none of the report's figures. */
export interface HandoverLeft {
  readonly source: ReportRunSource;
  readonly words: string;
  /** The saved handover they belong to, if any. */
  readonly id: string | null;
  readonly unsavedId: string | null;
}

const CLOSED: HandoverState = {
  phase: "closed",
  source: null,
  run: null,
  progress: null,
  cancelling: false,
  offline: false,
  saved: null,
  earlier: [],
  words: "",
  busy: null,
  problem: null,
  noDraft: null,
};

export const hasUnsavedWords = ({
  words,
  saved,
}: Pick<HandoverState, "words" | "saved">) =>
  words.trim() !== (saved?.commentary ?? "").trim();

/** Which report a source is about, whatever its filters or view. */
function reportOf(source: ReportRunSource): string {
  switch (source.kind) {
    case "report":
    case "filtered":
    case "version":
      return source.report_id;
    case "draft":
      return source.draft_id;
    case "run":
      return source.run_id;
    case "definition":
    case "home":
      return source.kind;
  }
}

const problemOf = (error: string): HandoverProblem => {
  switch (error) {
    case "run_active":
      return "busy";
    case "not_found":
    case "access_refused":
      return "gone";
    case "run_not_ready":
      return "stale";
    case "unsupported_figure":
      return "unsupported";
    case "no_connection":
      return "offline";
    default:
      return "server_error";
  }
};

/**
 * One person's shift handover for a report: their commentary, and the lines
 * Hum drafted, checked against the figures on screen. Commentary needs no AI.
 */
export function createHandoverSession({
  site,
  runs,
  api,
  left = null,
  onSignedOut,
  newId = () => crypto.randomUUID(),
  wait,
}: {
  site: string;
  runs: RunApi;
  api: HandoverApi;
  /** What the person was typing when their access changed. */
  left?: HandoverLeft | null;
  onSignedOut: () => void;
  newId?: () => string;
  wait?: Wait;
}) {
  const follower = createFollower(wait);
  const listeners = new Set<() => void>();
  let state: HandoverState = left
    ? { ...CLOSED, source: left.source, words: left.words }
    : CLOSED;
  /** Kept until it is saved, so a repeat after a lost answer makes one. */
  let unsavedId = left?.unsavedId ?? null;
  let leftId = left?.id ?? null;
  let given: string | null = null;

  function set(change: Partial<HandoverState>) {
    state = { ...state, ...change };
    for (const listener of listeners) listener();
  }

  function close() {
    follower.stop();
    unsavedId = null;
    leftId = null;
    given = null;
    set(CLOSED);
  }

  function refuse(error: string) {
    if (isSignedOut(error)) {
      close();
      onSignedOut();
      return;
    }
    const problem = problemOf(error);
    if (problem === "gone") {
      // The figures go with the access. The person's own words stay to copy.
      const { source, words } = state;
      unsavedId = null;
      leftId = null;
      set({ ...CLOSED, source, words, phase: "problem", problem });
    } else set({ busy: null, problem });
  }

  /**
   * Opens handover `id` against the run now in `state`, or the latest one of
   * this report when there is no `id` and `fresh` isn't asked for.
   */
  async function load(
    mine: number,
    id: string | null,
    fresh = false,
  ): Promise<void> {
    const { run } = state;
    if (!run) return;
    const listed = await api.list(site);
    if (!follower.live(mine)) return;
    if (!listed.ok) {
      set({ phase: "problem" });
      return refuse(listed.error.error);
    }
    const earlier = listed.value.filter(
      ({ report_id }) => report_id === run.report_id,
    );
    // Two reports never saved can't be told apart, so none opens by itself.
    const opensLatest =
      !fresh && run.report_id !== null && state.words.trim() === "";
    const target = id ?? (opensLatest ? (earlier[0]?.id ?? null) : null);
    set({ earlier });
    if (target === null) return set({ phase: "ready", saved: null });
    const typed = hasUnsavedWords(state) ? state.words : null;
    const opened = await api.open(site, target, run.id);
    if (!follower.live(mine)) return;
    if (!opened.ok) {
      set({ phase: "problem" });
      return refuse(opened.error.error);
    }
    set({
      phase: "ready",
      saved: opened.value,
      words: typed ?? opened.value.commentary ?? "",
    });
  }

  async function prepare(
    source: ReportRunSource,
    run: ReportRun | null,
  ): Promise<void> {
    const mine = follower.begin();
    const id = state.saved?.id ?? leftId;
    const preparing = (progress: RunProgress | null, offline: boolean) =>
      set({ progress, offline, cancelling: follower.cancelling() });
    set({ phase: "preparing", source, run, busy: null, problem: null });
    preparing(null, false);
    if (!run) {
      const got = await followRun(follower, mine, {
        api: runs,
        site,
        id: newId(),
        source,
        seen: preparing,
      });
      if (got.kind === "dropped") return;
      if (got.kind === "refused") {
        set({ phase: "problem" });
        return refuse(got.error);
      }
      if (
        got.kind === "cancelled" ||
        got.value.state === "cancelled" ||
        follower.cancelling()
      )
        return set({ phase: "cancelled" });
      if (got.value.state !== "ready")
        return set({ phase: "problem", problem: "failed" });
      set({ run: got.value });
    }
    await load(mine, id);
  }

  async function save(
    decisions: readonly ReportHandoverDecision[] = [],
  ): Promise<boolean> {
    const { run, saved, busy, phase } = state;
    if (!run || busy || phase !== "ready") return false;
    const mine = follower.current();
    unsavedId ??= newId();
    const id = saved?.id ?? unsavedId;
    set({ busy: "saving", problem: null });
    const answer = await api.save(site, id, {
      report_id: run.report_id,
      run: run.id,
      revision: saved?.revision ?? 0,
      commentary: state.words.trim() || null,
      decisions,
    });
    if (!follower.live(mine)) return false;
    if (answer.ok) {
      set({ saved: answer.value, busy: null });
      return true;
    }
    if (answer.error.error !== "changed") {
      refuse(answer.error.error);
      return false;
    }
    const latest = await api.open(site, id, run.id);
    if (!follower.live(mine)) return false;
    if (latest.ok) set({ saved: latest.value, busy: null, problem: "changed" });
    else refuse(latest.error.error);
    return false;
  }

  const savedNow = async () =>
    (state.saved !== null && !hasUnsavedWords(state)) || (await save());

  return {
    current: () => state,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    /**
     * Checks the handover against the report as it is filtered now, keeping
     * what the person typed. The same report and run again does nothing.
     */
    async check(source: ReportRunSource, run: ReportRun | null) {
      const { source: was, phase } = state;
      if (was && reportOf(was) !== reportOf(source)) close();
      else if (
        phase !== "closed" &&
        was &&
        sourceKey(was) === sourceKey(source) &&
        (run === null || run.id === given || run.id === state.run?.id)
      )
        return;
      given = run?.id ?? null;
      await prepare(source, run);
    },

    /** New figures, for expired ones or after a problem. */
    async again() {
      if (state.source) await prepare(state.source, null);
    },

    cancel() {
      if (state.phase !== "preparing" || state.cancelling) return;
      set({ cancelling: true });
      follower.cancel();
    },

    type: (words: string) => set({ words }),
    save: () => save(),
    decide: (decision: ReportHandoverDecision) => save([decision]),
    discardSummary: async () =>
      state.saved ? save(discardHandoverSummary(state.saved)) : false,

    /** The saved handover's id once it holds every word typed; null if not. */
    async ready(): Promise<string | null> {
      return (await savedNow()) ? (state.saved?.id ?? null) : null;
    },

    async draft(): Promise<void> {
      if (state.busy || !(await savedNow())) return;
      const { saved, run } = state;
      if (!saved || !run) return;
      const mine = follower.current();
      set({ busy: "drafting", problem: null, noDraft: null });
      const answer = await api.draft(site, saved.id, run.id);
      if (!follower.live(mine)) return;
      if (!answer.ok) return refuse(answer.error.error);
      if (answer.value.handover)
        set({ busy: null, saved: answer.value.handover });
      else set({ busy: null, noDraft: answer.value.reason });
    },

    /** Another handover of this report, or a new one, once this one is safe. */
    async pick(id: string | null): Promise<void> {
      if (state.busy || state.phase !== "ready") return;
      if (hasUnsavedWords(state) && !(await save())) return;
      unsavedId = null;
      leftId = null;
      set({
        phase: "preparing",
        saved: null,
        words: "",
        problem: null,
        noDraft: null,
      });
      await load(follower.begin(), id, id === null);
    },

    async discard(): Promise<boolean> {
      const { saved, busy } = state;
      if (busy) return false;
      if (saved) {
        const mine = follower.current();
        set({ busy: "discarding", problem: null });
        const answer = await api.discard(site, saved.id);
        if (!follower.live(mine)) return false;
        if (!answer.ok) {
          refuse(answer.error.error);
          return false;
        }
      }
      unsavedId = null;
      leftId = null;
      set({
        saved: null,
        words: "",
        busy: null,
        problem: null,
        noDraft: null,
        earlier: state.earlier.filter(({ id }) => id !== saved?.id),
      });
      return true;
    },

    /** The words a new session goes on with; null when every word is saved. */
    left(): HandoverLeft | null {
      const { source, words, saved } = state;
      return source && words.trim() !== "" && hasUnsavedWords(state)
        ? { source, words, id: saved?.id ?? leftId, unsavedId }
        : null;
    },

    /** Saves words left behind when the person closes the sheet. */
    async keep(): Promise<void> {
      if (state.words.trim() !== "" && hasUnsavedWords(state)) await save();
    },

    close,
  };
}

export type HandoverSession = ReturnType<typeof createHandoverSession>;
