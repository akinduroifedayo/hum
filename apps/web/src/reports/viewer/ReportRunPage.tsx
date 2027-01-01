import { t } from "@hum/i18n/web";
import { connectReportCharts, projectReportChart } from "@hum/session";
import { type ReactNode, useEffect, useRef } from "react";
import { type AskedChart, chartAskScope } from "../../ask/ask-model.ts";
import { momentText } from "../../audit-model.ts";
import { chartName } from "../builder/builder-words.ts";
import { RunChartInsight } from "../ChartInsight.tsx";
import { RecordsSheet } from "./RecordsSheet.tsx";
import { ReportBody } from "./ReportBody.tsx";
import { BackButton, ReportNotOpen, RunStatus } from "./ReportPage.tsx";
import type { OpenRun, RunViewer } from "./run-viewer.ts";
import type { RunViewerControl } from "./useRunViewer.ts";

interface PageProps {
  site: string;
  siteName: string;
  timeZone: string;
  online: boolean;
  /** Views and Export CSV, as the other reports have them. */
  headerActions: ReactNode;
  /** The report file being made, while its sheet is closed. */
  fileStatus: ReactNode;
  onBack: () => void;
  onOpenOrder?: (id: string) => void;
  /** Asks in the shell's Ask Hum panel about one chart's jobs. */
  onAsk?: ((asked: AskedChart) => void) | undefined;
}

/** The exact figures a notification is about, or a way to prepare them again. */
export function ReportRunPage({
  control: { viewer, state },
  ...props
}: PageProps & { control: RunViewerControl }) {
  return state.kind === "open" ? (
    <OpenRunPage {...props} viewer={viewer} state={state} />
  ) : (
    <ReportNotOpen
      state={state}
      online={props.online}
      onBack={props.onBack}
      onRetry={() => void viewer.retry()}
    />
  );
}

function OpenRunPage({
  site,
  siteName,
  timeZone,
  online,
  headerActions,
  fileStatus,
  onBack,
  onOpenOrder,
  onAsk,
  viewer,
  state,
}: PageProps & { viewer: RunViewer; state: OpenRun }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);
  const { run, definition, pages, running } = state;
  const results = running ? [] : (run.results ?? []);
  return (
    <main className="shell-sheet pmc-sheet is-washed rvw" aria-busy={running}>
      <header className="pmc-head rvw-head">
        <div className="pmc-head-titles">
          <BackButton
            label={t("web.report-viewer.overview")}
            onClick={onBack}
          />
          <h1 className="hum-type-title-page" tabIndex={-1} ref={heading}>
            {run.name}
          </h1>
          <p className="pmc-facts">
            {results.length > 0 && run.finished_at
              ? t("web.report-viewer.facts", {
                  site: siteName,
                  time: momentText(run.finished_at, timeZone),
                })
              : siteName}
          </p>
        </div>
        <div className="rvw-actions">{headerActions}</div>
      </header>
      <div className="pmc-body rvw-body">
        <div className="rvw-main">
          {fileStatus}
          <RunStatus
            state={{ ...state, notice: null }}
            viewer={viewer}
            disabled={!online}
          />
          <ReportBody
            definition={definition}
            pages={pages}
            charts={connectReportCharts(pages, results, null)}
            tab={state.tab}
            timeZone={timeZone}
            waiting={running}
            onTab={viewer.showTab}
            actions={({ result }, name) => {
              const scope = chartAskScope("reports", result);
              return (
                <>
                  {projectReportChart(result).total.records ? (
                    <button
                      type="button"
                      className="hum-btn hum-btn--secondary rvw-start"
                      aria-label={t("web.report-viewer.records.showFor", {
                        chart: name,
                      })}
                      onClick={() =>
                        void viewer.records.open({
                          chart: result.chart.id,
                          group: null,
                        })
                      }
                    >
                      {t("web.report-viewer.records.show")}
                    </button>
                  ) : null}
                  <RunChartInsight
                    site={site}
                    run={run.id}
                    chart={result.chart.id}
                    name={name}
                    timeZone={timeZone}
                    online={online}
                    onAsk={
                      onAsk && scope
                        ? () =>
                            onAsk({
                              origin: {
                                kind: "run",
                                run: run.id,
                                chart: result.chart.id,
                              },
                              scope,
                            })
                        : undefined
                    }
                    onRefused={() => void viewer.recheck()}
                  />
                </>
              );
            }}
          />
        </div>
      </div>
      <RecordsSheet
        records={viewer.records}
        title={(id) => {
          const chart = definition.charts.find((each) => each.id === id);
          return chart ? chartName(chart) : run.name;
        }}
        results={results}
        timeZone={timeZone}
        onOpenOrder={onOpenOrder}
      />
    </main>
  );
}
