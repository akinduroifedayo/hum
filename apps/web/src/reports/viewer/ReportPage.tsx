import { t } from "@hum/i18n/web";
import {
  type ConnectedReportChart,
  connectReportCharts,
  projectReportChart,
  reportChartChoice,
  resolveReportDefinition,
  startReportPages,
} from "@hum/session";
import {
  type ComponentProps,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { type AskedChart, chartAskScope } from "../../ask/ask-model.ts";
import { momentText } from "../../audit-model.ts";
import { createReportBuilderApi } from "../../report-builder-api.ts";
import { Icon } from "../../shell/Icon.tsx";
import { LoadFailed, SkeletonLines, TryAgain } from "../../shell/States.tsx";
import { DiscardDialog } from "../builder/AuthorNotices.tsx";
import { chartName } from "../builder/builder-words.ts";
import { SelectField } from "../builder/fields.tsx";
import { ReportInspector } from "../builder/ReportInspector.tsx";
import { useReportAuthor } from "../builder/useReportAuthor.ts";
import {
  type ReportLeaveGuard,
  useReportLeave,
} from "../builder/useReportLeave.ts";
import { RunChartInsight } from "../ChartInsight.tsx";
import { CombinedSection } from "../combined/CombinedSection.tsx";
import { RecordsSheet } from "./RecordsSheet.tsx";
import { ReportBody } from "./ReportBody.tsx";
import { ReportControls } from "./ReportControls.tsx";
import {
  type OpenViewer,
  type ReportViewer,
  type ViewerState,
  viewerCharts,
} from "./report-viewer.ts";
import type { ReportViewerControl } from "./useReportViewer.ts";

const reports = createReportBuilderApi();
const ALL = "all";

interface PageProps {
  site: string;
  siteName: string;
  timeZone: string;
  online: boolean;
  /** Views and Export CSV, as the other reports have them. */
  headerActions: ReactNode;
  /** The report file being made, while its sheet is closed. */
  fileStatus: ReactNode;
  /** Where the page was scrolled to when a record was opened from it. */
  scroll: { current: number | null };
  /** Filled while the quick settings are open, so moves away wait for their save. */
  leaveGuard: ReportLeaveGuard;
  /** The page went away before its last change could be saved. */
  onUnsaved: () => void;
  /** Only when Reports was opened from Home. */
  onHome?: (() => void) | undefined;
  onBack: () => void;
  /** Runs once leaving is settled, so it asks nothing more. */
  onOpenBuilder: (reportId: string) => void;
  onOpenOrder?: (id: string) => void;
  /** Asks in the shell's Ask Hum panel about one chart's jobs. */
  onAsk?: ((asked: AskedChart) => void) | undefined;
}

export function BackButton({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}) {
  return (
    <button type="button" className="pmc-back" onClick={onClick}>
      <Icon id="chevron-right" size={16} />
      {label}
    </button>
  );
}

/** A custom report as its readers see it, with its editor's quick settings. */
export function ReportPage({
  control: { viewer, state },
  ...props
}: PageProps & { control: ReportViewerControl }) {
  return state.kind === "open" ? (
    <OpenReport
      key={state.report.id}
      {...props}
      viewer={viewer}
      state={state}
    />
  ) : (
    <ReportNotOpen
      state={state}
      online={props.online}
      onHome={props.onHome}
      onBack={props.onBack}
      onRetry={() => void viewer.retry()}
    />
  );
}

/** A report on its way, one that didn't load, or one the person can't open. */
export function ReportNotOpen({
  state,
  online,
  onHome,
  onBack,
  onRetry,
}: {
  state: Exclude<ViewerState, OpenViewer>;
  online: boolean;
  onHome?: (() => void) | undefined;
  onBack: () => void;
  onRetry: () => void;
}) {
  const back = (
    <>
      {onHome ? (
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={onHome}
        >
          {t("web.home.back")}
        </button>
      ) : null}
      <button
        type="button"
        className="hum-btn hum-btn--secondary"
        onClick={onBack}
      >
        {t("web.report-viewer.overview")}
      </button>
    </>
  );
  return (
    <main
      className="shell-sheet pmc-sheet is-washed"
      aria-busy={state.kind === "opening"}
    >
      <div className="pmc-body rvw-state">
        {state.kind === "opening" ? (
          <div className="pmc-card wash-card">
            <SkeletonLines rows={4} label={t("web.report-viewer.opening")} />
          </div>
        ) : state.kind === "failed" ? (
          <LoadFailed
            className="wash-card pmc-failed"
            level={1}
            title={t("web.report-viewer.failed")}
            body={
              state.offline
                ? t("web.report-viewer.failedOffline")
                : t("web.report-viewer.failedBody")
            }
            offline={state.offline && !online}
            actions={back}
            onRetry={onRetry}
          />
        ) : (
          <LoadFailed
            className="wash-card pmc-failed"
            level={1}
            title={t("web.report-viewer.gone")}
            body={t("web.report-viewer.goneBody")}
            actions={back}
          />
        )}
      </div>
    </main>
  );
}

function EditPanel({
  leaveGuard,
  onClose,
  onOpenBuilder,
  ...props
}: ComponentProps<typeof ReportInspector> & {
  leaveGuard: ReportLeaveGuard;
  onOpenBuilder: () => void;
}) {
  const leaving = useReportLeave(props.open.author, leaveGuard);
  return (
    <>
      <ReportInspector
        {...props}
        onClose={() => leaving.leave(onClose)}
        onOpenBuilder={() => leaving.leave(onOpenBuilder)}
      />
      {leaving.asking ? (
        <DiscardDialog
          about="leave"
          onKeep={leaving.keep}
          onDiscard={leaving.discard}
        />
      ) : null}
    </>
  );
}

function OpenReport({
  site,
  siteName,
  timeZone,
  online,
  headerActions,
  fileStatus,
  scroll,
  leaveGuard,
  onUnsaved,
  onHome,
  onBack,
  onOpenBuilder,
  onOpenOrder,
  onAsk,
  viewer,
  state,
}: PageProps & { viewer: ReportViewer; state: OpenViewer }) {
  const page = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const { report, run } = state;
  const author = useReportAuthor({
    site,
    target: editing === null ? null : { kind: "report", id: report.id },
    api: reports,
    onUnsaved,
  });
  const open = author?.state === "open" ? author : null;

  useEffect(() => heading.current?.focus({ preventScroll: true }), []);
  const ready = state.results !== null;
  useLayoutEffect(() => {
    if (!ready || scroll.current === null || !page.current) return;
    page.current.scrollTop = scroll.current;
    scroll.current = null;
  }, [ready, scroll]);

  const draft = open && !open.now.closed ? open.now : null;
  const draftDefinition = draft?.draft.edits.present.definition;
  const draftPages = useMemo(
    () =>
      draftDefinition &&
      (draftDefinition.pages ??
        startReportPages(draftDefinition.charts, () => crypto.randomUUID())),
    [draftDefinition],
  );
  const pages = draftPages ?? state.pages;
  const charts =
    draft && draftPages
      ? connectReportCharts(draftPages, draft.preview.results ?? [], null)
      : viewerCharts(state);
  const waiting = draft ? draft.preview.running : state.running;

  const edit = () => {
    const [first] = resolveReportDefinition(state.definition).charts;
    if (first) setEditing(first.id);
    else onOpenBuilder(report.id);
  };
  const backToReport = () => {
    const go = () => void viewer.goBack();
    if (leaveGuard.current) leaveGuard.current(go);
    else go();
  };
  const openOrder =
    onOpenOrder &&
    ((id: string) => {
      scroll.current = page.current?.scrollTop ?? null;
      onOpenOrder(id);
    });
  const nameOf = (id: string) => {
    const chart = state.definition.charts.find((each) => each.id === id);
    return chart ? chartName(chart) : report.name;
  };

  const actions = (chart: ConnectedReportChart, name: string) => {
    const { id, group } = chart.result.chart;
    if (draft)
      return (
        <button
          type="button"
          className="hum-btn hum-btn--secondary rvw-start"
          aria-pressed={editing === id}
          onClick={() => setEditing(id)}
        >
          {t("web.report-viewer.editChart", { chart: name })}
        </button>
      );
    const whole = state.results?.find((each) => each.chart.id === id);
    if (!whole) return null;
    const { groups, total } = projectReportChart(whole);
    const own = state.selection?.chart === id ? state.selection : null;
    const at = own ? groups.findIndex(({ key }) => key === own.key) : -1;
    const linked = pages.links.some(({ from }) => from === id);
    const choice = reportChartChoice(chart.effect, state);
    const scope = chartAskScope("reports", chart.result, choice ?? own);
    const row = (
      <div className="rvw-row">
        {group !== null && groups.length > 0 ? (
          <SelectField
            label={t("web.report-viewer.pick", { chart: name })}
            hideLabel
            value={at < 0 ? ALL : String(at)}
            choices={[
              { value: ALL, label: t("web.report-viewer.pickAll") },
              ...groups.map(({ label }, index) => ({
                value: String(index),
                label: label ?? t("web.report-viewer.noGroup"),
              })),
            ]}
            onChange={(choice) => {
              const picked = choice === ALL ? null : groups[Number(choice)];
              void viewer.select(id, picked ? { key: picked.key } : null);
            }}
          />
        ) : null}
        {total.records ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            aria-label={t("web.report-viewer.records.showFor", { chart: name })}
            onClick={() =>
              void viewer.openRecords({
                chart: id,
                group: own ? { key: own.key } : null,
              })
            }
          >
            {t("web.report-viewer.records.show")}
          </button>
        ) : null}
        {linked && own ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={() => void viewer.followLink()}
          >
            {t("web.report-viewer.openLink")}
          </button>
        ) : null}
      </div>
    );
    return (
      <>
        {row}
        {run && choice !== undefined ? (
          <RunChartInsight
            site={site}
            run={run.id}
            chart={id}
            choice={choice}
            name={name}
            timeZone={timeZone}
            online={online}
            onAsk={
              onAsk && scope
                ? () =>
                    onAsk({
                      origin: { kind: "report", report: report.id, chart: id },
                      scope,
                    })
                : undefined
            }
            onRefused={() => void viewer.recheck()}
          />
        ) : null}
      </>
    );
  };

  return (
    <main
      className="shell-sheet pmc-sheet is-washed rvw"
      aria-busy={waiting}
      ref={page}
    >
      <header className="pmc-head rvw-head">
        <div className="pmc-head-titles">
          {onHome ? (
            <BackButton label={t("web.home.back")} onClick={onHome} />
          ) : null}
          {state.back === null ? (
            <BackButton
              label={t("web.report-viewer.overview")}
              onClick={onBack}
            />
          ) : (
            <BackButton
              label={t("web.report-viewer.backTo", { report: state.back })}
              onClick={backToReport}
            />
          )}
          <h1 className="hum-type-title-page" tabIndex={-1} ref={heading}>
            {report.name}
          </h1>
          <p className="pmc-facts">
            {run?.finished_at
              ? t("web.report-viewer.facts", {
                  site: siteName,
                  time: momentText(run.finished_at, timeZone),
                })
              : siteName}
          </p>
          {state.savedView ? (
            <p className="pmc-facts">
              {t("web.report-viewer.view", { view: state.savedView.name })}
            </p>
          ) : null}
        </div>
        {editing === null ? (
          <div className="rvw-actions">
            {headerActions}
            <TryAgain
              label={t("web.report-viewer.refresh")}
              disabled={!online || state.running}
              onClick={() => void viewer.refresh()}
            />
            {report.access === "viewer" ? null : (
              <button
                type="button"
                className="hum-btn"
                disabled={!online}
                onClick={edit}
              >
                {t("web.report-viewer.edit")}
              </button>
            )}
          </div>
        ) : null}
      </header>
      <div
        className="pmc-body rvw-body"
        data-editing={open && editing ? "true" : undefined}
      >
        <div className="rvw-main">
          {editing === null ? fileStatus : null}
          {author?.state === "opening" ? (
            <SkeletonLines
              rows={1}
              label={t("web.report-viewer.editOpening")}
            />
          ) : author?.state === "failed" ? (
            <div className="rvw-notice" role="alert">
              <p>
                {author.error === "access_refused" ||
                author.error === "not_found"
                  ? t("web.report-viewer.editRefused")
                  : t("web.report-viewer.editFailed")}
              </p>
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={() => {
                  setEditing(null);
                  void viewer.recheck();
                }}
              >
                {t("web.report-viewer.cancel")}
              </button>
              <TryAgain onClick={author.retry} />
            </div>
          ) : null}
          {editing === null ? (
            <>
              <ReportControls
                site={site}
                state={state}
                viewer={viewer}
                timeZone={timeZone}
                disabled={!online}
              />
              <RunStatus state={state} viewer={viewer} />
              {state.selection || state.arrived ? (
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary rvw-start"
                  onClick={() => void viewer.select("", null)}
                >
                  {t("web.report-viewer.clearChoice")}
                </button>
              ) : null}
            </>
          ) : null}
          <ReportBody
            definition={draftDefinition ?? state.definition}
            pages={pages}
            charts={charts}
            tab={state.tab}
            timeZone={timeZone}
            waiting={waiting}
            selected={open ? editing : null}
            onTab={viewer.showTab}
            actions={actions}
          />
          <CombinedSection
            site={site}
            timeZone={timeZone}
            items={(draftDefinition ?? state.definition).combined ?? []}
            refresh={run?.id ?? ""}
            onOpenOrder={openOrder}
          />
        </div>
        {open && editing ? (
          <EditPanel
            open={open}
            chart={editing}
            leaveGuard={leaveGuard}
            onClose={() => {
              setEditing(null);
              if (open.author.current().closed) void viewer.recheck();
            }}
            onSaved={() => void viewer.refresh()}
            onOpenBuilder={() => onOpenBuilder(report.id)}
          />
        ) : null}
      </div>
      <RecordsSheet
        records={viewer.records}
        title={nameOf}
        results={state.results}
        timeZone={timeZone}
        onOpenOrder={openOrder}
      />
    </main>
  );
}

/** How a report's figures are going, and what the person can do about it. */
export function RunStatus({
  state,
  viewer,
  disabled,
}: {
  state: Pick<
    OpenViewer,
    "running" | "progress" | "problem" | "notice" | "cancelling" | "offline"
  >;
  viewer: Pick<ReportViewer, "cancel" | "refresh">;
  disabled?: boolean;
}) {
  const { progress, problem, notice } = state;
  return (
    <>
      {notice ? (
        <p className="rvw-notice" role="status">
          {t(`web.report-viewer.notice.${notice}`)}
        </p>
      ) : null}
      {state.running ? (
        <div className="rvw-notice" role="status">
          <p className="hum-type-row-title">
            {t("web.report-viewer.preparing")}
          </p>
          <p className="pmc-note">
            {state.offline
              ? t("web.report-viewer.offline")
              : progress && progress.total > 0
                ? t("web.report-viewer.progress", {
                    done: progress.done,
                    total: progress.total,
                  })
                : t("web.report-viewer.keepWorking")}
          </p>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={state.cancelling}
            onClick={viewer.cancel}
          >
            {state.cancelling
              ? t("web.report-viewer.cancelling")
              : t("web.report-viewer.cancel")}
          </button>
        </div>
      ) : problem ? (
        <div className="rvw-notice" role="alert">
          <p>{t(`web.report-viewer.problem.${problem}`)}</p>
          <TryAgain disabled={disabled} onClick={() => void viewer.refresh()} />
        </div>
      ) : null}
    </>
  );
}
