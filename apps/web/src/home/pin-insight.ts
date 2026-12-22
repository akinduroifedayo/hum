import {
  type AskScope,
  filterReportChart,
  type MonitorPinCard,
  newReportChart,
  type PmComplianceViewSettings,
  type ReportRunSource,
} from "@hum/session";
import { chartAskScope } from "../ask/ask-model.ts";
import type { ChartInsightsApi } from "../chart-insights-api.ts";
import type { InsightSource } from "../reports/chart-insight.ts";
import {
  createFollower,
  followRun,
  type RunApi,
  type Wait,
} from "../reports/delivery/follow.ts";

const RUN_TRIES = 3;
const RUN_AGAIN_MS = 1000;

export interface PinExplained {
  /** Changes with the pin's settings, never with a refresh of its figures. */
  key: string;
  /** Changes with each refresh, and with what this person may see in it. */
  reading: string;
  from:
    | { kind: "run"; chart: string; source: ReportRunSource }
    | { kind: "pm"; view: PmComplianceViewSettings };
  /** Null where Ask Hum can't take on all of the pin's filters and dates. */
  ask: AskScope | null;
}

/** How to explain what a pin showed at `as_of`; null while it shows no figure. */
export function pinExplained(
  card: MonitorPinCard,
  as_of: string,
): PinExplained | null {
  if (card.state !== "shown") return null;
  if ("answer" in card)
    return {
      key: JSON.stringify([card.view.range, card.view.filters]),
      reading: JSON.stringify([as_of, card.answer]),
      from: { kind: "pm", view: card.view },
      ask: null,
    };
  const { id } = card;
  if ("figures" in card)
    return {
      key: JSON.stringify(card.chart),
      reading: JSON.stringify([as_of, card.figures]),
      from: {
        kind: "run",
        chart: id,
        source: { kind: "home", widgets: [id] },
      },
      ask: chartAskScope("home", card.result),
    };
  const { filters, measure } = card.view;
  const chart = filterReportChart(
    newReportChart(id, measure === "hours" ? "backlog_hours" : "backlog_count"),
    filters,
  );
  return {
    key: JSON.stringify(chart),
    reading: JSON.stringify([as_of, card.measures]),
    from: {
      kind: "run",
      chart: id,
      source: {
        kind: "definition",
        name: card.name,
        definition: { charts: [chart] },
      },
    },
    ask: { source: "home", filters, from: null },
  };
}

/** Home's figures carry no run, so each explanation prepares the pin's own. */
export function pinRunInsight({
  runs,
  insights,
  site,
  chart,
  source,
  newId = () => crypto.randomUUID(),
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}: {
  runs: RunApi;
  insights: Pick<ChartInsightsApi, "explainRun" | "dismissRun">;
  site: string;
  chart: string;
  source: ReportRunSource;
  newId?: () => string;
  wait?: Wait;
}): InsightSource {
  const follower = createFollower(wait);
  let going: string | null = null;
  let ready: string | null = null;
  const no = (error: string) => ({ ok: false, error: { error } }) as const;

  async function prepare(mine: number, id: string) {
    for (let tries = 0; ; tries += 1) {
      const outcome = await followRun(follower, mine, {
        api: runs,
        site,
        id,
        source,
        seen: () => {},
      });
      if (
        outcome.kind !== "refused" ||
        outcome.error !== "run_active" ||
        tries >= RUN_TRIES
      )
        return outcome;
      await wait(RUN_AGAIN_MS);
      if (!follower.live(mine)) return { kind: "dropped" } as const;
    }
  }

  return {
    async explain() {
      const mine = follower.begin();
      const id = newId();
      going = id;
      const outcome = await prepare(mine, id);
      if (outcome.kind === "dropped") return no("dropped");
      going = null;
      if (outcome.kind === "refused") return no(outcome.error);
      if (outcome.kind === "cancelled" || outcome.value.state !== "ready")
        return no("run_ended");
      ready = id;
      return insights.explainRun(site, id, chart);
    },
    dismiss: async () =>
      ready ? insights.dismissRun(site, ready, chart) : no("not_found"),
    stop() {
      follower.stop();
      if (going) void runs.cancel(site, going);
      going = null;
    },
  };
}
