import type { ApprovalBrief, ApprovalItem, SimilarWork } from "@hum/session";
import type { ApprovalApi } from "./api.ts";

/** How long the brief's place is held before the page reads on without it. */
const BRIEF_WAIT_MS = 3_000;

export type FetchedBrief = NonNullable<ApprovalBrief["brief"]> & {
  fetched_at: string;
};

/** What an approver goes by beside the facts: similar work, and the AI brief over it. */
export interface EvidenceView {
  /** `missing` with no signal, when this phone never fetched any. */
  similar: "loading" | "failed" | "missing" | readonly SimilarWork[];
  fetched_at: string | null;
  /** Null whenever there is none to show, whatever the reason. */
  brief: "awaited" | FetchedBrief | null;
}

const LOADING: EvidenceView = {
  similar: "loading",
  fetched_at: null,
  brief: null,
};

/** What Hum last said this person may see here, whichever approval it was about. */
export interface EvidenceAccess {
  ai_on: boolean;
  labour_hidden: boolean;
}

/** A view with no labour cost in it, or null when its similar work has some. */
export function withoutLabour(view: EvidenceView): EvidenceView | null {
  const { similar, brief } = view;
  if (
    typeof similar !== "string" &&
    similar.some((work) => !work.cost.excludes_labour)
  )
    return null;
  // Its words don't say whether labour is in the cost they name.
  return brief &&
    brief !== "awaited" &&
    brief.lines.some((line) => line.fact === "similar_cost")
    ? { ...view, brief: null }
    : view;
}

/** A kept view without what its reader may no longer see. */
export function stillSeen(
  view: EvidenceView,
  { ai_on, labour_hidden }: EvidenceAccess,
): EvidenceView | null {
  const { similar } = view;
  // A brief beside work that already leaves labour out was written without it.
  const plain =
    typeof similar !== "string" &&
    similar.length > 0 &&
    similar.every((work) => work.cost.excludes_labour);
  const seen = labour_hidden && !plain ? withoutLabour(view) : view;
  return seen && !ai_on ? { ...seen, brief: null } : seen;
}

/** What can be read with no signal: only what this phone fetched. */
const withoutSignal = (view: EvidenceView): EvidenceView => ({
  ...view,
  similar: typeof view.similar === "string" ? "missing" : view.similar,
  brief: view.brief === "awaited" ? null : view.brief,
});

type Target = Pick<ApprovalItem, "approval_id" | "facts_version" | "state">;

/**
 * Reads the evidence for the item on screen, then the brief over it. The item
 * never waits for either, and both leave with the facts they were read for.
 */
export function evidenceVisit({
  api,
  reread,
  show,
  told,
}: {
  api: Pick<ApprovalApi, "evidence" | "brief">;
  /** Reads the item again. If that finds it, `follow` is called before this settles. */
  reread: () => Promise<void>;
  show: (view: EvidenceView) => void;
  told: (access: EvidenceAccess) => void;
}) {
  let target: Target | null = null;
  let view = LOADING;
  let asking: AbortController | null = null;
  let writing: AbortController | null = null;
  /** The evidence on screen, and the one a brief was last asked for, as text. */
  let read: string | null = null;
  let briefed: string | null = null;
  // One read of the item for each time it comes from elsewhere, so an answer
  // that never fits can't go round.
  let rereading = false;
  let mayReread = true;

  function put(change: Partial<EvidenceView>) {
    view = { ...view, ...change };
    show(view);
  }
  function stopBrief() {
    writing?.abort();
    writing = null;
    briefed = null;
  }
  function stop() {
    asking?.abort();
    asking = null;
    read = null;
    stopBrief();
  }

  /** Takes both away at once, and reads the item again if that is still owed. */
  async function drop() {
    const on = target;
    const asked = briefed;
    stop();
    briefed = asked;
    put({ ...LOADING, similar: mayReread ? "loading" : "failed" });
    if (!mayReread) return;
    mayReread = false;
    rereading = true;
    await reread();
    if (!rereading || target !== on) return;
    rereading = false;
    put({ similar: "failed" });
  }

  async function askBrief(on: Target, over: string, automatic: boolean) {
    briefed = over;
    const control = new AbortController();
    writing = control;
    put({ brief: "awaited" });
    const limit = setTimeout(() => {
      if (writing !== control) return;
      control.abort();
      writing = null;
      put({ brief: null });
    }, BRIEF_WAIT_MS);
    const answer = await api.brief(
      on.approval_id,
      on.facts_version,
      automatic,
      control.signal,
    );
    clearTimeout(limit);
    if (control.signal.aborted) return;
    writing = null;
    if (answer.kind === "unreachable") return put({ brief: null });
    if (answer.kind === "ok" && !answer.value.ai_on)
      told({ ai_on: false, labour_hidden: false });
    const brief = answer.kind === "ok" ? answer.value.brief : null;
    if (
      answer.kind === "refused" ||
      (brief && brief.facts_version !== on.facts_version)
    )
      return drop();
    put({ brief: brief && { ...brief, fetched_at: new Date().toISOString() } });
  }

  async function ask(on: Target, automatic: boolean) {
    const control = new AbortController();
    asking = control;
    const answer = await api.evidence(
      on.approval_id,
      automatic,
      control.signal,
    );
    if (control.signal.aborted) return;
    asking = null;
    if (answer.kind === "unreachable") {
      if (read === null) put({ similar: "failed" });
      return;
    }
    if (
      answer.kind === "refused" ||
      answer.value.approval_id !== on.approval_id ||
      answer.value.facts_version !== on.facts_version
    )
      return drop();
    const { similar, ai_on } = answer.value;
    told({
      ai_on,
      labour_hidden: similar.some((work) => work.cost.excludes_labour),
    });
    const now = JSON.stringify([similar, ai_on]);
    const fetched_at = new Date().toISOString();
    if (now === read) put({ fetched_at });
    else {
      if (now !== briefed) stopBrief();
      read = now;
      put({ similar, fetched_at, brief: null });
    }
    if (ai_on && target?.state === "waiting" && now !== briefed)
      await askBrief(on, now, automatic);
  }

  const same = (item: Target) =>
    item.approval_id === target?.approval_id &&
    item.facts_version === target.facts_version;

  return {
    /**
     * The item was read, `automatic` when nobody pressed for it: what to draw
     * beside it now, while this asks again.
     */
    follow(item: Target, automatic: boolean): EvidenceView {
      mayReread = !rereading;
      rereading = false;
      if (!same(item)) {
        stop();
        view = LOADING;
      } else if (view.similar === "missing")
        view = { ...view, similar: "loading" };
      target = item;
      if (!asking) void ask(item, automatic);
      return view;
    },
    /** The item was opened with no signal, beside what was kept of it. */
    keep(item: Target, kept: EvidenceView | null): EvidenceView {
      stop();
      target = item;
      view = withoutSignal(kept ?? LOADING);
      return view;
    },
    /** The signal went: what was on its way won't come. */
    pause(): EvidenceView {
      asking?.abort();
      asking = null;
      if (writing) stopBrief();
      rereading = false;
      view = withoutSignal(view);
      return view;
    },
    /**
     * Labour cost closed to this person. What has it goes, with every answer
     * asked for before, and with signal both are asked for again.
     */
    closeLabour(online: boolean) {
      if (!target) return;
      asking?.abort();
      asking = null;
      const seen = withoutLabour(view);
      if (!seen) stop();
      else if (writing || seen.brief !== view.brief) stopBrief();
      view = seen ?? LOADING;
      if (view.brief === "awaited") view = { ...view, brief: null };
      if (!online) view = withoutSignal(view);
      show(view);
      // An item being read again asks for its own.
      if (online && !rereading) void ask(target, true);
    },
    /** The item left the screen. */
    leave() {
      stop();
      target = null;
      view = LOADING;
      rereading = false;
      mayReread = true;
    },
    /** A person asked again. */
    retry() {
      if (!target || asking) return;
      mayReread = true;
      put({ similar: "loading" });
      void ask(target, false);
    },
  };
}
