import type { BacklogChange, Monitor, MonitorState } from "@hum/session";
import {
  type InsightChoice,
  type InsightChoiceApi,
  type SettledInsight,
  sendInsightChoice,
  settledFor,
  settleInsight,
} from "../backlog/insight-choice.ts";
import type { ArrangeLoss } from "./arrange.ts";

export type HomeInsightApi = InsightChoiceApi;

export interface HomeInsightState {
  work: "busy" | "failed" | null;
  /** A choice Hum saved, until a later reading of Backlog carries it. */
  settled: SettledInsight | null;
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
  const { insight } = value.data;
  const chosen = settledFor(settled, value.data);
  return {
    change: chosen ? null : view.insight,
    hidden: insight.ai && (chosen?.insight.hidden ?? insight.hidden),
    staleSince: stale ? value.as_of : null,
  };
}

/** Saves what one person decides about Home's Insight, for all their devices. */
export function createHomeInsight({
  api,
  monitor,
  onLost,
  onSaved,
}: {
  api: HomeInsightApi;
  monitor: Pick<Monitor, "current" | "reread">;
  onLost: (error: ArrangeLoss) => void;
  /** Tells the phone's other copy of the Insight. */
  onSaved?: ((choice: InsightChoice) => void) | undefined;
}) {
  let state: HomeInsightState = { work: null, settled: null };
  let closed = false;
  const listeners = new Set<() => void>();

  function show(next: Partial<HomeInsightState>) {
    state = { ...state, ...next };
    for (const listener of listeners) listener();
  }

  async function settle(choice: InsightChoice): Promise<void> {
    if (closed) return;
    const reading = monitor.current().widgets.backlog.value;
    show({
      settled: settleInsight(state.settled, reading?.data ?? null, choice),
    });
    await monitor.reread("backlog");
  }

  async function save(choice: InsightChoice): Promise<void> {
    if (closed || state.work === "busy") return;
    show({ work: "busy" });
    const answer = await sendInsightChoice(api, choice);
    if (closed) return;
    if (answer.kind === "ok") {
      const settling = settle(choice);
      show({ work: null });
      onSaved?.(choice);
      await settling;
      return;
    }
    show({ work: "failed" });
    if (answer.kind === "unreachable") return;
    const { error } = answer.error;
    if (error === "signed_out" || error === "session_ended") {
      onLost(error);
      return;
    }
    await monitor.reread("backlog");
  }

  return {
    state: () => state,
    /** Takes a choice Hum saved from the phone's other copy of the Insight. */
    settle,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    dismiss: (as_of: string) => save({ kind: "dismiss", as_of }),
    setHidden: (hidden: boolean) => save({ kind: "hide", hidden }),
    close() {
      closed = true;
      listeners.clear();
    },
  };
}
