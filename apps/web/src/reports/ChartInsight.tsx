import { t } from "@hum/i18n/web";
import {
  backlogChangeCopy,
  chartExplanationFacts,
  chartObservationText,
  type ReportChartChoice,
} from "@hum/session";
import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { createChartInsightsApi } from "../chart-insights-api.ts";
import { useController } from "../home/useHome.ts";
import { TryAgain } from "../shell/States.tsx";
import {
  CLOSED_INSIGHT,
  createInsightReader,
  type InsightSource,
  type InsightState,
  runInsight,
} from "./chart-insight.ts";
import "./chart-insight.css";

const insights = createChartInsightsApi();
const never = () => () => {};

interface Shown {
  /** The chart's name, for its buttons. */
  name: string;
  timeZone: string;
  online: boolean;
  /** Left out where Ask Hum can't take on everything the chart shows. */
  onAsk?: (() => void) | undefined;
  /** Whether the site's AI is known to be on before the chart's own answer. */
  aiOn?: boolean;
}

/** Explain, the observation and Ask Hum under one chart. */
export function ChartInsight({
  source,
  auto = false,
  reading = "",
  onRefused,
  ...shown
}: Shown & {
  /** Read once; give the component a new key for another chart. */
  source: () => InsightSource;
  auto?: boolean;
  reading?: string;
  onRefused: () => void;
}) {
  const told = useRef(onRefused);
  told.current = onRefused;
  const reader = useController(() =>
    createInsightReader({
      source: source(),
      auto,
      refused: () => told.current(),
    }),
  );
  const read = () => reader?.current() ?? CLOSED_INSIGHT;
  const state = useSyncExternalStore(reader?.subscribe ?? never, read, read);
  const { online } = shown;
  // Before paint, so old facts never show beside new figures.
  useLayoutEffect(
    () => reader?.follow({ online, reading }),
    [reader, online, reading],
  );
  return (
    <ChartInsightView
      {...shown}
      state={state}
      onShow={() => void reader?.show()}
      onHide={() => reader?.hide()}
      onDismiss={async () => (await reader?.dismiss()) ?? false}
    />
  );
}

/** The same for a chart of a run already on screen. */
export function RunChartInsight({
  site,
  run,
  chart,
  choice = null,
  ...shown
}: Omit<Shown, "aiOn"> & {
  site: string;
  run: string;
  chart: string;
  /** The reader's choice in another chart, when it narrows this one. */
  choice?: ReportChartChoice | null;
  onRefused: () => void;
}) {
  return (
    <ChartInsight
      key={JSON.stringify([run, chart, choice])}
      {...shown}
      auto
      source={() => runInsight(insights, site, run, chart, choice)}
    />
  );
}

const problemText = (
  problem: Exclude<InsightState["problem"], null>,
): string => {
  switch (problem) {
    case "busy":
      return t("web.chart-insight.busy");
    case "gone":
      return t("web.chart-insight.gone");
    case "failed":
      return t("web.chart-insight.failed");
    case "not_dismissed":
      return backlogChangeCopy.requestFailed;
  }
};

export function ChartInsightView({
  state,
  name,
  timeZone,
  online,
  onAsk,
  aiOn = false,
  onShow,
  onHide,
  onDismiss,
}: Shown & {
  state: InsightState;
  onShow: () => void;
  onHide: () => void;
  onDismiss: () => Promise<boolean>;
}) {
  const explain = useRef<HTMLButtonElement>(null);
  const { open, work, problem } = state;
  const answer = online ? state.answer : null;
  const observation = answer?.insight.observation ?? null;
  const asks = answer ? answer.insight.ai : aiOn;
  const facts =
    open && answer && work !== "reading"
      ? [...new Set(chartExplanationFacts(answer.explanation, timeZone))]
      : null;
  return (
    <div className="chart-insight">
      {answer && observation ? (
        <p className="hum-type-row-title">
          {chartObservationText(answer.explanation, observation)}
        </p>
      ) : null}
      <div className="chart-insight-actions">
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          ref={explain}
          aria-expanded={open}
          aria-label={t("web.chart-insight.explain", { chart: name })}
          disabled={(!online && !open) || work === "dismissing"}
          onClick={open ? onHide : onShow}
        >
          {backlogChangeCopy.explain}
        </button>
        {onAsk && asks ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            aria-label={t("web.chart-insight.ask", { chart: name })}
            disabled={!online}
            onClick={onAsk}
          >
            {backlogChangeCopy.askHum}
          </button>
        ) : null}
        {observation ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            aria-label={t("web.chart-insight.dismiss", { chart: name })}
            disabled={work !== null}
            onClick={() =>
              void onDismiss().then((saved) => {
                if (saved) explain.current?.focus();
              })
            }
          >
            {backlogChangeCopy.dismiss}
          </button>
        ) : null}
      </div>
      {open && !online ? (
        <p role="status">{t("web.chart-insight.offline")}</p>
      ) : open && work === "reading" ? (
        <p role="status">{t("web.chart-insight.reading")}</p>
      ) : null}
      {online && problem ? (
        <div className="chart-insight-actions" role="alert">
          <p>{problemText(problem)}</p>
          {problem === "not_dismissed" ? null : <TryAgain onClick={onShow} />}
        </div>
      ) : null}
      {facts ? (
        <ul aria-label={t("web.chart-insight.facts", { chart: name })}>
          {facts.map((fact) => (
            <li key={fact}>{fact}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
