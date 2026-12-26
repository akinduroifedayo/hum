import type { ApprovalBrief, SimilarWork } from "@hum/session";
import type { ApprovalFailure, ApprovalsApi } from "./approvals-api.ts";

/** How long the brief's place is held before the item reads on without it. */
const BRIEF_WAIT_MS = 3_000;
/** Shorter than the item's own refresh, so one lost answer never stops the next. */
const EVIDENCE_WAIT_MS = 12_000;

export type WrittenBrief = NonNullable<ApprovalBrief["brief"]>;

/** The item on screen. `key` also names the site, the reader and their access. */
export interface EvidenceTarget {
  key: string;
  approval: string;
  facts_version: string;
  waiting: boolean;
}

export interface EvidenceView {
  /** What it was read for. It is only ever drawn beside that. */
  key: string;
  similar: "loading" | "failed" | readonly SimilarWork[];
  /** Null whenever there is none to show, whatever the reason. */
  brief: "awaited" | WrittenBrief | null;
}

/** The facts or the reader's access aren't what the item on screen was read with. */
const outOfDate = ({ error }: ApprovalFailure) =>
  error === "approval_work_changed" ||
  error === "signed_out" ||
  error === "session_ended" ||
  error === "role_refused" ||
  error === "not_found";

interface Call {
  /** Ends it, so its answer is never taken in. */
  stop: () => void;
}

/**
 * What an approver goes by beside the item (#1492): similar work first, then
 * the brief over it. The item never waits for either. Both leave with the
 * facts and the access they were read for.
 */
export function createEvidenceVisit({
  api,
  reread,
  show,
}: {
  api: Pick<ApprovalsApi, "evidence" | "brief">;
  /** Reads the item again the usual way. False when that gave no item. */
  reread: (approval: string, automatic: boolean) => Promise<boolean>;
  show: (view: EvidenceView) => void;
}) {
  let target: EvidenceTarget | null = null;
  let view: EvidenceView | null = null;
  let asking: Call | null = null;
  let writing: Call | null = null;
  /** The evidence that shows, and the one a brief was last asked for, as text. */
  let read: string | null = null;
  let briefed: string | null = null;
  // One read of the item for each time it comes from elsewhere, so an answer
  // that never fits can't go round.
  let rereading = false;
  let mayReread = true;

  const put = (change: Partial<EvidenceView>) => {
    if (!view) return;
    view = { ...view, ...change };
    show(view);
  };

  /** One request with a time limit. `done` gets null when that ran out. */
  function call<T>(
    ms: number,
    ask: (signal: AbortSignal) => Promise<T>,
    done: (result: T | null) => void,
  ): Call {
    const abort = new AbortController();
    let open = true;
    const stop = () => {
      open = false;
      clearTimeout(timer);
      abort.abort();
    };
    const timer = setTimeout(() => {
      stop();
      done(null);
    }, ms);
    void ask(abort.signal).then((result) => {
      if (!open) return;
      open = false;
      clearTimeout(timer);
      done(result);
    });
    return { stop };
  }

  const stopBrief = () => {
    writing?.stop();
    writing = null;
    briefed = null;
  };
  const stopAll = () => {
    asking?.stop();
    asking = null;
    read = null;
    stopBrief();
  };

  /** Takes both away at once, and reads the item again if that is still owed. */
  function drop({ approval }: EvidenceTarget, automatic: boolean) {
    const asked = briefed;
    stopAll();
    briefed = asked;
    put({ similar: mayReread ? "loading" : "failed", brief: null });
    if (!mayReread) return;
    mayReread = false;
    rereading = true;
    void reread(approval, automatic).then((found) => {
      if (found || !rereading) return;
      rereading = false;
      put({ similar: "failed" });
    });
  }

  function askBrief(on: EvidenceTarget, over: string, automatic: boolean) {
    briefed = over;
    put({ brief: "awaited" });
    writing = call(
      BRIEF_WAIT_MS,
      (signal) => api.brief(on.approval, on.facts_version, automatic, signal),
      (result) => {
        writing = null;
        const brief = result?.ok ? result.value.brief : null;
        const moved = result?.ok
          ? brief !== null && brief.facts_version !== on.facts_version
          : result !== null && outOfDate(result.error);
        if (moved) drop(on, automatic);
        else put({ brief });
      },
    );
  }

  function ask(on: EvidenceTarget, automatic: boolean) {
    asking = call(
      EVIDENCE_WAIT_MS,
      (signal) => api.evidence(on.approval, automatic, signal),
      (result) => {
        asking = null;
        if (!result || (!result.ok && !outOfDate(result.error))) {
          if (read === null && view?.similar !== "failed")
            put({ similar: "failed" });
          return;
        }
        if (
          !result.ok ||
          result.value.approval_id !== on.approval ||
          result.value.facts_version !== on.facts_version
        )
          return drop(on, automatic);
        const { similar, ai_on } = result.value;
        const now = JSON.stringify(result.value);
        if (now !== read) {
          if (now !== briefed) stopBrief();
          read = now;
          put({ similar, brief: null });
        }
        if (ai_on && target?.waiting && now !== briefed)
          askBrief(on, now, automatic);
      },
    );
  }

  return {
    /** The item was read: `automatic` when a timer asked for it. */
    follow(next: EvidenceTarget, automatic: boolean) {
      mayReread = !rereading;
      rereading = false;
      if (next.key !== target?.key) {
        stopAll();
        view = { key: next.key, similar: "loading", brief: null };
        show(view);
      } else if (!next.waiting && target.waiting) {
        stopBrief();
        put({ brief: null });
      }
      target = next;
      if (!asking) ask(next, automatic);
    },
    /** The item left the screen. */
    leave() {
      stopAll();
      target = null;
      view = null;
      rereading = false;
      mayReread = true;
    },
    /** A person asked again. */
    retry() {
      if (!target) return;
      mayReread = true;
      put({ similar: "loading" });
      if (!asking) ask(target, false);
    },
  };
}
export type EvidenceVisit = ReturnType<typeof createEvidenceVisit>;
