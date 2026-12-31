import { t } from "@hum/i18n/session";
import { t as web } from "@hum/i18n/web";
import { t as part } from "@hum/i18n/web-ui";
import { backlogCopy } from "@hum/session";
import type { ReportDays } from "@hum/session/report-period";
import {
  dayCount,
  type WorkDates,
  type WorkEnd,
  workDays,
  workRowSize,
} from "@hum/session/work-report";
import {
  type WorkNowKind,
  workDaysAt,
  workFileName,
  workFileRows,
  workJobsTitle,
} from "@hum/session/work-report-words";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Drawer } from "@/drawer.tsx";
import { saveFile } from "../../audit/useAuditExport.ts";
import { pmComplianceOfflineText } from "../../pm-compliance-copy.ts";
import { Icon } from "../../shell/Icon.tsx";
import { EmptyView, LoadFailed, TryAgain } from "../../shell/States.tsx";
import { overviewCsv } from "../overview/overview-file.ts";
import {
  openerPlace,
  recordPlace,
  returnToOpener,
  useRecordReturn,
} from "../record-place.ts";
import type { WorkReportControl } from "./useWorkReport.ts";
import { WorkChartPanel } from "./WorkChartPanel.tsx";
import { type WorkChoices, WorkControls } from "./WorkControls.tsx";
import { WorkAnswer, WorkRightNow, WorkTable } from "./WorkFigures.tsx";
import { WorkJobs } from "./WorkJobs.tsx";
import { type WorkPlace, withWorkDates } from "./work-place.ts";
import "../../pm-compliance.css";
import "./work-report.css";

/** The drawer shows this many jobs before `Show more`. */
const DRAWER_ROOM = 0;

/** The Work report (#1707): what came in, what went out and what is left. */
export function WorkReportPage({
  report,
  timeZone,
  choices,
  onFilterOpen,
  onBack,
  onOpenOrder,
  onOpenNow,
}: {
  report: WorkReportControl;
  timeZone: string;
  choices: WorkChoices;
  onFilterOpen: () => void;
  onBack: () => void;
  onOpenOrder: ((id: string) => void) | undefined;
  onOpenNow: ((what: WorkNowKind | "plan") => void) | undefined;
}) {
  const { place, show, read, today, online, failed, busy } = report;
  const page = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const fields = useRef<HTMLDivElement>(null);
  useRecordReturn(page, heading, report.recordPlace);
  // Where an end is while it moves. Every figure waits until it is let go.
  const [moving, setMoving] = useState<ReportDays | null>(null);
  const asked = workDays(place.dates, today);
  const days = moving ?? asked;

  const chooseDates = (dates: WorkDates) => {
    setMoving(null);
    if (
      typeof dates !== "string" &&
      dates.from === asked.from &&
      dates.to === asked.to
    )
      return;
    show(withWorkDates(place, dates));
  };
  const chooseDay = (end: WorkEnd) =>
    // After the menu has given its focus back.
    requestAnimationFrame(() =>
      fields.current
        ?.querySelector<HTMLElement>(`[data-end="${end}"] button`)
        ?.click(),
    );

  const opener = useRef<ReturnType<typeof openerPlace>>(null);
  const openJobs = (choice: Pick<WorkPlace, "kind" | "row">) => {
    show({ ...place, ...choice });
    if (report.beside) return;
    const from = document.activeElement;
    opener.current = openerPlace(
      page.current,
      `work-${[choice.row, choice.kind].filter(Boolean).join("-")}`,
      from instanceof HTMLElement ? from : null,
    );
    report.setDrawer(true);
  };
  const { beside, drawer, setDrawer } = report;
  useEffect(() => {
    if (beside) setDrawer(false);
  }, [beside, setDrawer]);

  const [left, setLeft] = useState<HTMLElement | null>(null);
  const [room, setRoom] = useState(0);
  useEffect(() => {
    if (!left) return;
    const measure = () => {
      const head = page.current?.querySelector(".wkr-jobs-head");
      setRoom(left.offsetHeight - (head?.clientHeight ?? 0) - 44);
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(left);
    return () => watch.disconnect();
  }, [left]);

  const shown = report.report;
  const at = read && workDaysAt(read);
  const size = shown && workRowSize(dayCount(shown));

  const head = (actions?: ReactNode) => (
    <header className="wkr-head">
      <button
        type="button"
        className="hum-btn hum-btn--secondary wkr-back"
        aria-label={web("web.workReport.back")}
        onClick={onBack}
      >
        <Icon id="chevron-right" size={16} />
      </button>
      <h1 className="hum-type-title-page" tabIndex={-1} ref={heading}>
        {t("session.work-report.title")}
      </h1>
      {actions}
    </header>
  );

  if (!report.may)
    return (
      <main className="shell-sheet pmc-sheet is-washed wkr" ref={page}>
        {head()}
        <EmptyView
          className="pm-empty"
          title={t("session.work-report.refused")}
          body={backlogCopy.accessBody}
        />
      </main>
    );

  const openOrder =
    onOpenOrder &&
    ((record: string, id: string) => {
      report.recordPlace.current = recordPlace(page.current, record);
      onOpenOrder(id);
    });
  const jobs = (close?: ReactNode) =>
    shown && at && size ? (
      <WorkJobs
        report={report}
        title={workJobsTitle(shown, report.row, size, at)}
        now={report.row ? report.row.running : !shown.ended}
        timeZone={timeZone}
        room={beside ? room : DRAWER_ROOM}
        close={close}
        onOpenOrder={openOrder}
      />
    ) : null;

  return (
    <main
      className="shell-sheet pmc-sheet is-washed wkr"
      aria-busy={busy}
      ref={page}
    >
      {head(
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          disabled={!shown || !report.settled}
          onClick={() => {
            if (!shown || !size || !at) return;
            saveFile({
              blob: new Blob([overviewCsv(workFileRows(shown, size, at))], {
                type: "text/csv;charset=utf-8",
              }),
              name: workFileName(shown),
            });
          }}
        >
          <Icon id="download" size={16} />
          {web("web.reports-overview.export")}
        </button>,
      )}
      <WorkControls
        dates={moving ? moving : place.dates}
        days={days}
        today={today}
        filters={place.filters}
        choices={choices}
        fields={fields}
        onDates={chooseDates}
        onFilters={(filters) => show({ ...place, filters })}
        onFilterOpen={onFilterOpen}
      />
      {read && !online ? (
        <p className="pmc-offline" role="status">
          <Icon id="wifi-off" size={16} />
          {pmComplianceOfflineText(read.as_of, timeZone)}
        </p>
      ) : null}
      {read && failed ? (
        <div className="wkr-failed" role="alert">
          <p>{t("session.work-report.failed")}</p>
          <TryAgain onClick={report.reload} busy={busy} />
        </div>
      ) : null}
      {!read && (failed || !online) ? (
        <LoadFailed
          className="wash-card pmc-failed"
          title={
            online
              ? t("session.work-report.failed")
              : t("session.work-report.connect")
          }
          body=""
          offline={!online}
          onRetry={report.reload}
          busy={busy}
        />
      ) : null}
      {!read && !failed && online ? <Waiting /> : null}
      {read && !shown ? (
        <div className="wkr-panel">
          <p className="wkr-later">{t("session.work-report.notStarted")}</p>
        </div>
      ) : null}
      {read && shown && at ? (
        <div className="wkr-panel">
          <div className="wkr-report" ref={setLeft}>
            <WorkAnswer
              report={shown}
              at={at}
              place={place}
              onOpen={openJobs}
            />
            <WorkChartPanel
              read={read}
              report={shown}
              row={report.row}
              at={at}
              dates={days}
              moving={moving !== null}
              onMove={setMoving}
              onDates={chooseDates}
              onChoose={chooseDay}
            />
            <WorkTable
              key={`${shown.from}:${shown.to}`}
              report={shown}
              at={at}
              place={place}
              onOpen={openJobs}
            />
          </div>
          {beside ? jobs() : null}
        </div>
      ) : null}
      {read ? (
        <WorkRightNow now={read.now} timeZone={timeZone} onOpen={onOpenNow} />
      ) : null}
      {!beside && shown && at && size ? (
        <Drawer
          isOpen={drawer}
          onOpenChange={(open) => {
            setDrawer(open);
            if (!open)
              requestAnimationFrame(() =>
                returnToOpener(page.current, opener.current)?.focus({
                  preventScroll: true,
                }),
              );
          }}
          isDismissable
          aria-label={workJobsTitle(shown, report.row, size, at)}
          className="wkr-drawer"
          overlayClassName="wkr-drawer-over"
        >
          {({ close }) => (
            <div className="wkr-drawer-body">
              {jobs(
                <button
                  type="button"
                  className="wkr-close"
                  aria-label={part("web-ui.close-button.close")}
                  onClick={close}
                >
                  <Icon id="close" size={20} />
                </button>,
              )}
            </div>
          )}
        </Drawer>
      ) : null}
    </main>
  );
}

/** Grey shapes at the size of what is coming. */
function Waiting() {
  return (
    <div className="wkr-panel is-waiting" role="status" aria-busy="true">
      <span className="sr-only">{t("session.work-report.loading")}</span>
      <div className="wkr-report" aria-hidden="true">
        <div className="wkr-answer">
          <span className="hum-skeleton" style={{ width: 330, height: 38 }} />
          <span className="hum-skeleton" style={{ width: 360, height: 20 }} />
          <span className="hum-skeleton" style={{ width: 560, height: 24 }} />
          <span className="hum-skeleton" style={{ width: 400, height: 16 }} />
        </div>
        <span className="hum-skeleton" style={{ height: 326 }} />
        <span className="hum-skeleton" style={{ height: 192 }} />
      </div>
      <div className="wkr-jobs" aria-hidden="true">
        <header className="wkr-jobs-head">
          <span className="hum-skeleton" style={{ width: 200, height: 26 }} />
          <span className="hum-skeleton" style={{ width: 240, height: 40 }} />
          <span className="hum-skeleton" style={{ height: 32 }} />
        </header>
        <span className="hum-skeleton" style={{ height: 440, margin: 20 }} />
      </div>
    </div>
  );
}
