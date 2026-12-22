import type { BacklogChange, Monitor, MonitorState } from "@hum/session";
import type { Answer } from "../auth/api.ts";
import type { BacklogChangeApi, BacklogError } from "../backlog/api.ts";
import type { ArrangeLoss } from "./arrange.ts";

export type HomeInsightApi = Pick<BacklogChangeApi, "dismiss" | "setInsights">;

export interface HomeInsightState {
  work: "busy" | "failed" | null;
  /** A choice Hum saved, until a later reading of Backlog carries it. */
  settled: { as_of: string; hidden: boolean | null } | null;
}

export interface HomeInsightView {
  /** The observation to offer, or null when there is none. */
  change: BacklogChange | null;
  /** This person hid Insights at a site where they would otherwise show. */
  hidden: boolean;
  /** When it was read, only while it can't be refreshed. */
  staleSince: string | null;
}

export function homeInsightView(
  { lost, widgets, view }: MonitorState,
  { settled }: HomeInsightState,
): HomeInsightView {
  const { value, stale } = widgets.backlog;
  if (lost !== null || value === null)
    return { change: null, hidden: false, staleSince: null };
  const { after, insight } = value.data;
  const chosen = settled?.as_of === after.as_of ? settled : null;
  return {
    change: chosen ? null : view.insight,
    hidden: insight.ai && (chosen?.hidden ?? insight.hidden),
    staleSince: stale ? value.as_of : null,
  };
}

/** Saves what one person decides about Home's Insight, for all their devices. */
export function createHomeInsight({
  api,
  monitor,
  onLost,
}: {
  api: HomeInsightApi;
  monitor: Pick<Monitor, "current" | "retry">;
  onLost: (error: ArrangeLoss) => void;
}) {
  let state: HomeInsightState = { work: null, settled: null };
  let closed = false;
  const listeners = new Set<() => void>();

  function show(next: Partial<HomeInsightState>) {
    state = { ...state, ...next };
    for (const listener of listeners) listener();
  }

  async function save(
    ask: () => Promise<Answer<null, BacklogError>>,
    hidden: boolean | null,
  ): Promise<void> {
    if (closed || state.work === "busy") return;
    show({ work: "busy" });
    const answer = await ask();
    if (closed) return;
    if (answer.kind === "ok") {
      const reading = monitor.current().widgets.backlog.value;
      show({
        work: null,
        settled: reading && { as_of: reading.data.after.as_of, hidden },
      });
    } else {
      show({ work: "failed" });
      if (answer.kind === "unreachable") return;
      const { error } = answer.error;
      if (error === "signed_out" || error === "session_ended") {
        onLost(error);
        return;
      }
    }
    await monitor.retry("backlog");
  }

  return {
    state: () => state,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** Dismisses the observation the person saw at `as_of`, not a later one. */
    dismiss: (as_of: string) => save(() => api.dismiss(as_of), null),
    setHidden: (hidden: boolean) => save(() => api.setInsights(hidden), hidden),
    close() {
      closed = true;
      listeners.clear();
    },
  };
}
