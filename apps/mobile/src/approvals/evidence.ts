import type {
  ApprovalBrief,
  ApprovalItem,
  ApprovalPastWork,
} from "@hum/session";
import type { ApprovalApi } from "./api.ts";

export type FetchedBrief = NonNullable<ApprovalBrief["brief"]> & {
  fetched_at: string;
};
export interface EvidenceView {
  past: "loading" | "failed" | "missing" | ApprovalPastWork;
  fetched_at: string | null;
  brief: "awaited" | FetchedBrief | null;
}

const LOADING: EvidenceView = {
  past: "loading",
  fetched_at: null,
  brief: null,
};

export function withoutLabour(view: EvidenceView): EvidenceView | null {
  return typeof view.past !== "string" && !view.past.excludes_labour
    ? null
    : view;
}

function offline(view: EvidenceView): EvidenceView {
  return {
    ...view,
    past: typeof view.past === "string" ? "missing" : view.past,
    brief: view.brief === "awaited" ? null : view.brief,
  };
}

type Target = Pick<
  ApprovalItem,
  "approval_id" | "facts_version" | "state" | "version"
>;

/** One visit owns its reads. Neither request participates in deciding. */
export function evidenceVisit({
  api,
  show,
  denied,
  told,
}: {
  api: Pick<ApprovalApi, "pastWork" | "brief">;
  show: (view: EvidenceView) => void;
  denied: () => void;
  told: (change: "labour" | "ai") => void;
}) {
  let target: Target | null = null;
  let view = LOADING;
  let asking: AbortController | null = null;
  let writing: AbortController | null = null;
  // Poll a displayed brief to catch the feature being turned off. A slow or
  // unavailable provider gets only one attempt per visit and set of facts.
  let tried = false;

  function put(change: Partial<EvidenceView>) {
    view = { ...view, ...change };
    show(view);
  }
  function stop() {
    asking?.abort();
    writing?.abort();
    asking = writing = null;
    tried = false;
  }
  async function followBrief(on: Target, past: ApprovalPastWork) {
    if (writing || (tried && !view.brief)) return;
    const control = new AbortController();
    writing = control;
    const timer = setTimeout(() => {
      tried = true;
      control.abort();
      writing = null;
      put({ brief: null });
    }, 3000);

    control.signal.addEventListener("abort", () => clearTimeout(timer), {
      once: true,
    });
    try {
      let answer = await api.brief(on.approval_id, control.signal);
      if (control.signal.aborted) return;
      if (
        !tried &&
        answer.kind === "ok" &&
        answer.value.ready &&
        !answer.value.brief
      ) {
        put({ brief: "awaited" });
        answer = await api.brief(on.approval_id, control.signal, true);
        if (control.signal.aborted) return;
      }
      if (answer.kind === "refused") return denied();
      if (answer.kind !== "ok") return put({ brief: null });
      if (!answer.value.ai_on) told("ai");
      const brief = answer.value.brief;
      if (brief?.past.excludes_labour && !past.excludes_labour) {
        told("labour");
        return put({ ...LOADING, past: "failed" });
      }
      put({
        brief:
          brief &&
          brief.facts_version === on.facts_version &&
          JSON.stringify(brief.past) === JSON.stringify(past)
            ? { ...brief, fetched_at: new Date().toISOString() }
            : null,
      });
    } finally {
      clearTimeout(timer);
      if (writing === control) writing = null;
      if (!control.signal.aborted) tried = true;
    }
  }
  async function ask(on: Target) {
    if (asking) return;
    const control = new AbortController();
    asking = control;
    const answer = await api.pastWork(on.approval_id, control.signal);
    if (control.signal.aborted) return;
    asking = null;
    if (answer.kind === "refused") return denied();
    if (answer.kind !== "ok") {
      if (typeof view.past === "string") put({ past: "failed" });
      return;
    }
    const past = answer.value;
    if (past.excludes_labour) told("labour");
    if (JSON.stringify(view.past) !== JSON.stringify(past)) {
      stop();
      put({ past, brief: null, fetched_at: new Date().toISOString() });
    } else put({ fetched_at: new Date().toISOString() });
    if (on.state === "waiting") void followBrief(on, past);
  }

  return {
    follow(item: Target) {
      if (
        item.approval_id !== target?.approval_id ||
        item.facts_version !== target.facts_version ||
        item.version !== target.version ||
        item.state !== target.state
      ) {
        stop();
        view = LOADING;
      } else if (view.past === "missing") view = LOADING;
      target = item;
      void ask(item);
      return view;
    },
    keep(item: Target, kept: EvidenceView | null) {
      stop();
      target = item;
      view = offline(kept ?? LOADING);
      return view;
    },
    pause() {
      stop();
      view = offline(view);
      return view;
    },
    closeLabour(online: boolean) {
      if (!target) return;
      stop();
      const seen = withoutLabour(view);
      view = seen ?? LOADING;
      if (view.brief === "awaited") view = { ...view, brief: null };
      if (!online) view = offline(view);
      show(view);
      if (online) void ask(target);
    },
    decided(state: "approved" | "rejected") {
      stop();
      if (!target) return null;
      target = { ...target, state };
      view = { ...view, brief: null };
      if (view.past === "loading") void ask(target);
      return view;
    },
    leave() {
      stop();
      target = null;
      view = LOADING;
    },
    retry() {
      if (!target || asking) return;
      put(LOADING);
      void ask(target);
    },
  };
}
