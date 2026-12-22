import {
  type BacklogChange,
  type BacklogChangeAnswer,
  createMonitorSlot,
  MONITOR_REFRESH_MS,
  type Monitor,
  type MonitorLoss,
  type MonitorRead,
  type MonitorReading,
  monitorRefusal,
  monitorView,
  openingBacklogView,
} from "@hum/session";
import type { BacklogChangeApi, BacklogRange } from "../backlog/api.ts";

export interface InsightJobsState {
  lost: MonitorLoss | null;
  /** Hum has answered, or failed to, since the page opened. */
  checked: boolean;
  shown: MonitorReading<BacklogChangeAnswer> | null;
  stale: boolean;
  /** The two dated sets in `shown`, or null without a recorded earlier one. */
  evidence: BacklogChange | null;
}

export type InsightJobs = ReturnType<typeof createInsightJobs>;

const isFor = (
  { before, after }: BacklogChangeAnswer,
  { from, to }: BacklogRange,
): boolean => before.as_of === from && after.as_of === to;

/**
 * The jobs behind one observation. Home's own Backlog moves to today on each
 * refresh; this keeps the observation's dates and reads who may see it again.
 */
export function createInsightJobs({
  api,
  monitor,
  dates,
  onLost,
  refreshes,
}: {
  api: Pick<BacklogChangeApi, "change">;
  monitor: Pick<Monitor, "current" | "subscribe">;
  dates: BacklogRange;
  onLost: (loss: MonitorLoss) => void;
  /** Announces that Home is refreshing or that this phone changed something. */
  refreshes: (listener: () => void) => () => void;
}) {
  const home = () => monitor.current().widgets.backlog;
  const held = home().value;
  const seen = held && isFor(held.data, dates) ? held : null;
  const listeners = new Set<() => void>();
  let lost: MonitorLoss | null = null;
  let stop = () => {};

  const changed = () => {
    for (const listener of listeners) listener();
  };
  const slot = createMonitorSlot<BacklogChangeAnswer>({
    read,
    live: () => lost === null,
    changed,
    lost: (loss) => {
      lost = loss;
      onLost(loss);
    },
  });

  async function read(): Promise<MonitorRead<BacklogChangeAnswer>> {
    const as_of = new Date().toISOString();
    const answer = await api.change(dates);
    if (answer.kind === "unreachable") return monitorRefusal("no_connection");
    if (answer.kind === "refused") return monitorRefusal(answer.error.error);
    const { value: data } = answer;
    if (!isFor(data, dates)) return monitorRefusal("server_error");
    const { filters } = openingBacklogView;
    return {
      kind: "ok",
      value: { site_id: data.after.site_id, as_of, filters, data },
    };
  }

  function reading(): Omit<InsightJobsState, "evidence"> {
    const own = slot.current();
    const before = home();
    const gone = lost ?? monitor.current().lost;
    // What Home showed stands in only until Home or this page reads again.
    const standIn =
      own.value === null && !own.expired && before.value === seen ? seen : null;
    return {
      lost: gone,
      checked: own.value !== null || own.failure !== null || own.expired,
      shown: gone === null ? (own.value ?? standIn) : null,
      stale: standIn ? own.failure !== null || before.stale : own.stale,
    };
  }

  const withEvidence = (
    now: Omit<InsightJobsState, "evidence">,
  ): InsightJobsState => ({
    ...now,
    evidence: monitorView(now.shown?.data ?? null).evidence,
  });
  let state = withEvidence(reading());

  function start() {
    const again = () => void slot.refresh();
    const timer = setInterval(again, MONITOR_REFRESH_MS);
    const ends = [monitor.subscribe(changed), refreshes(again)];
    stop = () => {
      clearInterval(timer);
      for (const end of ends) end();
    };
  }

  return {
    dates,
    /** The same object until what it shows changes. */
    current(): InsightJobsState {
      const now = reading();
      if (
        now.lost !== state.lost ||
        now.checked !== state.checked ||
        now.shown !== state.shown ||
        now.stale !== state.stale
      )
        state = withEvidence(now);
      return state;
    },
    /** Keeps itself current only while someone is listening. */
    subscribe(listener: () => void): () => void {
      if (listeners.size === 0) start();
      listeners.add(listener);
      return () => {
        if (listeners.delete(listener) && listeners.size === 0) stop();
      };
    },
    refresh: slot.refresh,
  };
}
