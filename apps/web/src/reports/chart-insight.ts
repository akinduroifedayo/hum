import type {
  ChartInsightAnswer,
  ChartObservation,
  PmComplianceViewSettings,
  ReportChartChoice,
} from "@hum/session";
import type { ChartInsightsApi } from "../chart-insights-api.ts";
import { type Answer, isSignedOut } from "./delivery/follow.ts";
import { isRefused } from "./viewer/records-reader.ts";

/** Where one chart's explanation comes from. */
export interface InsightSource {
  explain: () => Answer<ChartInsightAnswer>;
  dismiss: (seen: ChartObservation) => Answer<unknown>;
  /** Ends work still going for an explanation nobody is waiting for. */
  stop?: () => void;
}

export interface InsightState {
  readonly open: boolean;
  readonly online: boolean;
  /** The last checked answer. Null once access can't be confirmed. */
  readonly answer: ChartInsightAnswer | null;
  readonly work: "reading" | "dismissing" | null;
  readonly problem: "busy" | "gone" | "failed" | "not_dismissed" | null;
}

export interface InsightMoment {
  readonly online: boolean;
  /** Names the figures on screen, so newer ones are explained afresh. */
  readonly reading: string;
}

export const CLOSED_INSIGHT: InsightState = {
  open: false,
  online: false,
  answer: null,
  work: null,
  problem: null,
};

const accessEnded = (error: string) => isRefused(error) || isSignedOut(error);

/** One chart's explanation and observation. Every opening asks the server again. */
export function createInsightReader({
  source,
  auto,
  refused,
}: {
  source: InsightSource;
  /** Reads before Explain is pressed, so an observation can be offered. */
  auto: boolean;
  /** Something the person pressed was refused: check what is on screen. */
  refused: () => void;
}) {
  const listeners = new Set<() => void>();
  let state = CLOSED_INSIGHT;
  let moment: InsightMoment | null = null;
  let turn = 0;
  let saving: Promise<unknown> | null = null;

  function patch(change: Partial<InsightState>) {
    state = { ...state, ...change };
    for (const listener of listeners) listener();
  }

  function drop() {
    turn += 1;
    source.stop?.();
  }

  async function read(asked: boolean) {
    drop();
    const mine = turn;
    patch({ answer: null, work: "reading", problem: null });
    // Asked before a dismissal is kept, Hum would offer the same thing again.
    if (saving) await saving;
    if (mine !== turn) return;
    const answer = await source.explain();
    if (mine !== turn) return;
    if (answer.ok) {
      patch({ answer: answer.value, work: null });
      return;
    }
    const { error } = answer.error;
    const ended = accessEnded(error);
    patch({
      answer: null,
      work: null,
      problem: !state.open
        ? null
        : ended
          ? "gone"
          : error === "run_active"
            ? "busy"
            : "failed",
    });
    if (ended && asked) refused();
  }

  return {
    current: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /**
     * Nothing is kept from other figures, which this person may no longer see,
     * or offline, where nothing can be checked.
     */
    follow(next: InsightMoment) {
      if (moment?.online === next.online && moment.reading === next.reading)
        return;
      moment = next;
      drop();
      patch({ online: next.online, answer: null, work: null, problem: null });
      if (next.online && (auto || state.open)) void read(false);
    },
    async show() {
      if (!state.online || state.work === "dismissing") return;
      patch({ open: true });
      await read(true);
    },
    hide() {
      // A chart that reads by itself still needs its observation once closed.
      if (state.work === "reading" && !auto) {
        drop();
        patch({ work: null });
      }
      patch({ open: false, problem: null });
    },
    /** True once Hum kept it. */
    async dismiss(): Promise<boolean> {
      const shown = state.answer;
      const seen = shown?.insight.observation;
      if (!shown || !seen || !state.online || state.work) return false;
      turn += 1;
      const mine = turn;
      patch({ work: "dismissing", problem: null });
      const sending = source.dismiss(seen);
      saving = sending;
      const saved = await sending;
      saving = null;
      if (mine !== turn) return saved.ok;
      if (saved.ok) {
        const insight = { ...shown.insight, observation: null };
        patch({ work: null, answer: { ...shown, insight } });
        return true;
      }
      const { error } = saved.error;
      if (error === "changed") await read(false);
      else if (accessEnded(error)) {
        patch({ work: null, answer: null, problem: "gone" });
        refused();
      } else patch({ work: null, problem: "not_dismissed" });
      return false;
    },
    close: drop,
  };
}

export type InsightReader = ReturnType<typeof createInsightReader>;

export const runInsight = (
  api: Pick<ChartInsightsApi, "explainRun" | "dismissRun">,
  site: string,
  run: string,
  chart: string,
  choice: ReportChartChoice | null = null,
): InsightSource => ({
  explain: () => api.explainRun(site, run, chart, choice),
  dismiss: () => api.dismissRun(site, run, chart, choice),
});

export const pmInsight = (
  api: Pick<ChartInsightsApi, "explainPm" | "dismissPm">,
  site: string,
  { range, filters }: Pick<PmComplianceViewSettings, "range" | "filters">,
): InsightSource => ({
  explain: () => api.explainPm(site, range, filters),
  dismiss: (seen) => api.dismissPm(site, range, filters, seen),
});
