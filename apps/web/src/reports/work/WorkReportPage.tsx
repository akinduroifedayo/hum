import { t } from "@hum/i18n/session";
import { t as web } from "@hum/i18n/web";
import { t as part } from "@hum/i18n/web-ui";
import { backlogCopy } from "@hum/session";
import {
  type DatedWorkReport,
  dayCount,
  WORK_ROWS,
  type WorkEnd,
  type WorkReportRead,
  workDays,
  workFilterCount,
  workRowSize,
} from "@hum/session/work-report";
import {
  type WorkDaysAt,
  type WorkNowKind,
  workDaysAt,
  workFileName,
  workFileRows,
  workJobsTitle,
} from "@hum/session/work-report-words";
import {
  type ReactNode,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { Drawer } from "@/drawer.tsx";
import { STOPS } from "../../activity-return-dom.ts";
import { saveFile } from "../../audit/useAuditExport.ts";
import { pmComplianceOfflineText } from "../../pm-compliance-copy.ts";
import { Icon } from "../../shell/Icon.tsx";
import { EmptyView, LoadFailed, TryAgain } from "../../shell/States.tsx";
import { overviewCsv } from "../overview/overview-file.ts";
import { openerNow, openerPlace, returnToOpener } from "../record-place.ts";
import {
  focusAfterRefusal,
  nothingHasFocus,
  ringHeading,
  scrollbarPressed,
  showWhole,
  tookFocus,
  useHadFocus,
  useNoticeEdge,
  useOneUpdate,
} from "../stay-put.ts";
import { Changing, useWholePresses } from "../whole-press.ts";
import { movesPage, roomFor } from "./moves-page.ts";
import type { WorkReportControl } from "./useWorkReport.ts";
import { WorkChartPanel } from "./WorkChartPanel.tsx";
import { type WorkChoices, WorkControls } from "./WorkControls.tsx";
import { WorkAnswer, WorkRightNow, WorkTable } from "./WorkFigures.tsx";
import { WorkJobs } from "./WorkJobs.tsx";
import type { WorkPlace } from "./work-place.ts";
import type { WorkReturn } from "./work-return.ts";
import "../../pm-compliance.css";
import "./work-report.css";

/** The drawer shows this many jobs before `Show more`. */
const DRAWER_ROOM = 0;
const rowsDrawn = (page: HTMLElement | null) =>
  page?.querySelectorAll(".wkr-table tbody tr").length ?? 0;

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
  const { place, show, today, online, failed, busy, moving, awaiting } = report;
  // What has been read shows once the row they left does, and not before.
  const read = awaiting ? null : report.read;
  const page = useRef<HTMLElement>(null);
  // While the drawer is open, nothing behind it can be pressed.
  const changes = useWholePresses(
    () => document.querySelector(".wkr-drawer") ?? page.current,
  );
  const heading = useRef<HTMLHeadingElement>(null);
  /** Null where no jobs show. */
  const jobsHeading = useRef<HTMLHeadingElement>(null);
  const fields = useRef<HTMLDivElement>(null);
  // Where an end is while it moves. Every figure waits until it is let go.
  const days = moving ?? workDays(place.dates, today);
  const chooseDay = (end: WorkEnd) =>
    // After the menu has given its focus back.
    requestAnimationFrame(() =>
      fields.current
        ?.querySelector<HTMLElement>(`[data-end="${end}"] button`)
        ?.click(),
    );

  const openJobs = (choice: Pick<WorkPlace, "kind" | "row">) => {
    report.recordPlace.current = null;
    show({ ...place, ...choice });
    if (report.beside) return;
    const from = document.activeElement;
    report.opener.current = openerPlace(
      page.current,
      `work-${[choice.row, choice.kind].filter(Boolean).join("-")}`,
      from instanceof HTMLElement ? from : null,
    );
    report.setDrawer(true);
  };
  const { beside, drawer, setDrawer } = report;
  const [waited] = useState(awaiting);
  // The jobs put a person back on the row they left. Without one it starts here.
  const start = useEffectEvent(() => {
    if (awaiting) return heading.current?.focus({ preventScroll: true });
    if (drawer) {
      const { restore } = report;
      const back = () => {
        restore.current = null;
        returnToOpener(page.current, report.opener.current);
      };
      restore.current = back;
      // Once the chart has its width, so the page behind is as tall as it was.
      requestAnimationFrame(() => {
        if (restore.current === back) back();
      });
    } else if (!waited && !document.activeElement?.closest("[data-record]"))
      heading.current?.focus({ preventScroll: true });
    if (!beside && !drawer) report.recordPlace.current = null;
  });
  useEffect(() => {
    // Again once there is a page to put back.
    void awaiting;
    start();
  }, [awaiting]);
  const { stopAwaiting } = report;
  useEffect(() => {
    if (!awaiting) return;
    const all = { capture: true, passive: true };
    const acts = [...STOPS, "scroll"];
    for (const type of acts) window.addEventListener(type, stopAwaiting, all);
    return () => {
      for (const type of acts)
        window.removeEventListener(type, stopAwaiting, all);
    };
  }, [awaiting, stopAwaiting]);
  const lost = !report.may || report.gone;
  const hadFocus = useHadFocus();
  /** What a refusal of the figures took focus from. */
  const taken = useRef<Element | null>(null);
  // The jobs went with the figures, so their heading isn't here to go to.
  const afterRefusal = useEffectEvent(() => {
    if (tookFocus(taken.current))
      focusAfterRefusal(page.current, null, heading.current);
  });
  useLayoutEffect(() => {
    taken.current = lost ? hadFocus.current : null;
    afterRefusal();
  }, [lost, hadFocus]);
  // A drawer that went keeps focus off the page until its own effects end.
  useEffect(() => afterRefusal(), [lost]);
  const again = useRef<Element | null>(null);
  useLayoutEffect(() => {
    const was = again.current;
    again.current =
      page.current?.querySelector(
        ":is(.wkr-failed, .state-failed-actions) > button",
      ) ?? null;
    // `Try again` has gone, with focus on it.
    if (!lost && was && was === hadFocus.current && tookFocus(was))
      ringHeading(heading.current, false);
  });
  /** The window got wide enough for the jobs, so the drawer goes by itself. */
  const widened = beside && drawer;
  const inDrawer = useRef<Element | null>(null);
  /** The page is finding its size after that, and only Hum may scroll it. */
  const [settling, setSettling] = useState(false);
  useLayoutEffect(() => {
    inDrawer.current = widened ? hadFocus.current : null;
  }, [widened, hadFocus]);
  // It takes focus a moment after it opens. Until then nothing may have it,
  // which is no one's choice unless they have pressed something since.
  const yetToFocus = useRef(false);
  useEffect(() => {
    if (!drawer || beside) return;
    yetToFocus.current = !document.activeElement?.closest(".wkr-drawer");
    const settled = () => {
      yetToFocus.current = false;
    };
    const all = { capture: true, passive: true };
    const heard = ["focusin", "pointerdown"];
    for (const type of heard) window.addEventListener(type, settled, all);
    return () => {
      for (const type of heard) window.removeEventListener(type, settled, all);
    };
  }, [drawer, beside]);
  const afterDrawer = useEffectEvent(() => {
    const opener = openerNow(page.current, report.opener.current);
    // Over the figures, and there at any width, as the jobs' heading isn't.
    const over = page.current?.querySelector<HTMLElement>(".wkr-headline");
    const to = opener ?? over ?? heading.current;
    if (!to) return;
    // What they let go of themselves is no longer known here. The drawer can
    // give focus back then, and what has it shows all the same.
    if (nothingHasFocus() && (inDrawer.current || yetToFocus.current)) {
      if (opener) opener.focus({ preventScroll: true });
      else ringHeading(to);
    }
    // In the same frame, once the chart has its new width too. After that the
    // page is the browser's to keep still again.
    setSettling(true);
    const settled = new ResizeObserver(() => {
      settled.disconnect();
      const show = () => {
        if (document.activeElement !== to) return false;
        showWhole(page.current, to);
        return true;
      };
      const shown = show();
      requestAnimationFrame(() => {
        // The drawer can give focus back a frame later than this looked.
        if (!shown) show();
        setSettling(false);
      });
    });
    settled.observe(to);
  });
  // Once its own effects have ended too, as after a refusal.
  useEffect(() => {
    if (!widened) return;
    setDrawer(false);
    afterDrawer();
  }, [widened, setDrawer]);
  useOneUpdate(hadFocus);

  /** In the drawer the page behind can't be reached, so it says so itself. */
  const waits = report.waits && !awaiting && (beside || !drawer);
  const refresh = useRef<HTMLButtonElement>(null);
  const edge = useNoticeEdge(waits, page, refresh);

  const [left, setLeft] = useState<HTMLElement | null>(null);
  const [room, setRoom] = useState(0);
  useEffect(() => {
    if (!left) return;
    const measure = () => {
      setRoom(roomFor(left.offsetHeight, page.current));
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(left);
    return () => watch.disconnect();
  }, [left]);

  /** The figures just read, laid out unseen to see what they would move. */
  const [coming, setComing] = useState<WorkReportRead | null>(null);
  const unseen = useRef<HTMLDivElement>(null);
  const mayShow = useEffectEvent((next: WorkReportRead) => {
    if (!page.current || !read) return true;
    flushSync(() => setComing(next));
    const moves = movesPage(page.current, unseen.current);
    setComing(null);
    return !moves;
  });
  const { mayShow: asks } = report;
  useLayoutEffect(() => {
    asks.current = (next) => mayShow(next);
    return () => {
      asks.current = () => true;
    };
  }, [asks]);

  const shown = awaiting ? null : report.report;
  const at = read && workDaysAt(read);
  const size = shown && workRowSize(dayCount(shown));
  const exports = report.settled && !lost;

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
      <Changing of={changes}>
        <main className="shell-sheet pmc-sheet is-washed wkr" ref={page}>
          <div className="wkr-page">
            {head()}
            <EmptyView
              className="pm-empty"
              title={t("session.work-report.refused")}
              body={backlogCopy.accessBody}
            />
          </div>
        </main>
      </Changing>
    );

  const openOrder =
    onOpenOrder &&
    ((place: WorkReturn, id: string) => {
      report.leave(place);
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
        name={jobsHeading}
        pageHeading={heading}
        hadFocus={hadFocus}
        changes={changes}
        onOpenOrder={openOrder}
      />
    ) : null;

  const figures = (
    read: WorkReportRead,
    shown: DatedWorkReport,
    at: WorkDaysAt,
    whole?: boolean,
  ) => (
    <>
      <WorkAnswer report={shown} at={at} place={place} onOpen={openJobs} />
      <WorkChartPanel
        read={read}
        report={shown}
        row={report.row}
        at={at}
        dates={days}
        moving={moving !== null}
        onMove={report.moveTo}
        onSettle={report.settle}
        onDates={report.chooseDates}
        onChoose={chooseDay}
      />
      <WorkTable
        report={shown}
        at={at}
        place={place}
        whole={whole}
        onOpen={openJobs}
      />
    </>
  );
  const rightNow = (read: WorkReportRead) => (
    <WorkRightNow
      now={read.now}
      timeZone={timeZone}
      filtered={workFilterCount(place.filters) > 0}
      onOpen={onOpenNow}
    />
  );
  return (
    <Changing of={changes}>
      <main
        className="shell-sheet pmc-sheet is-washed wkr"
        aria-busy={busy}
        data-still={drawer || settling || undefined}
        ref={page}
      >
        <div className="wkr-page">
          {head(
            <button
              type="button"
              // It waits without losing focus.
              className={`hum-btn hum-btn--secondary${shown && exports ? "" : " is-locked"}`}
              aria-disabled={!shown || !exports || undefined}
              onClick={() => {
                if (!exports || !shown || !size || !at) return;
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
            dates={moving ?? place.dates}
            choice={report.choice}
            moving={moving !== null}
            days={days}
            today={today}
            filters={place.filters}
            choices={choices}
            fields={fields}
            onDates={report.chooseDates}
            onTyping={() => report.moveTo(null)}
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
              {/* Each failure is said, though its words are the same. */}
              <p key={report.failures}>{t("session.work-report.failed")}</p>
              <TryAgain onClick={report.tryAgain} busy={busy} keepsFocus />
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
              failures={report.failures}
              onRetry={report.tryAgain}
              busy={busy}
              keepsFocus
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
                {figures(read, shown, at)}
              </div>
              {beside ? jobs() : null}
            </div>
          ) : null}
          {read ? rightNow(read) : null}
          {coming ? (
            <div
              className="wkr-coming"
              aria-hidden
              inert
              ref={unseen}
              style={{
                width: (
                  left?.parentElement ??
                  // i18n-ignore: a CSS selector
                  page.current?.querySelector<HTMLElement>(
                    ".wkr-page > .wkr-now",
                  )
                )?.offsetWidth,
              }}
            >
              {shown && coming.report ? (
                <div
                  className="wkr-report"
                  style={{ width: left?.getBoundingClientRect().width }}
                >
                  {figures(
                    coming,
                    coming.report,
                    workDaysAt(coming),
                    rowsDrawn(page.current) > WORK_ROWS,
                  )}
                </div>
              ) : null}
              {rightNow(coming)}
            </div>
          ) : null}
          <p className="sr-only" role="status">
            {waits ? t("session.work-report.listChanged") : null}
          </p>
          {waits ? (
            <div className="wkr-held" data-edge={edge}>
              <div className="wkr-changed">
                <p>{t("session.work-report.listChanged")}</p>
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  ref={refresh}
                  onClick={() => {
                    // This button goes with the notice.
                    (jobsHeading.current ?? heading.current)?.focus();
                    report.moves.refresh();
                  }}
                >
                  {t("session.work-report.refreshList")}
                </button>
              </div>
            </div>
          ) : null}
        </div>
        {!beside && shown && at && size ? (
          <Drawer
            isOpen={drawer}
            onOpenChange={(open) => {
              setDrawer(open);
              if (open) return;
              report.recordPlace.current = null;
              requestAnimationFrame(() =>
                (
                  returnToOpener(page.current, report.opener.current) ??
                  heading.current
                )?.focus({ preventScroll: true }),
              );
            }}
            isDismissable
            aria-label={workJobsTitle(shown, report.row, size, at)}
            className="wkr-drawer"
            overlayClassName="wkr-drawer-over"
          >
            {({ close }) => (
              // biome-ignore lint/a11y/noStaticElementInteractions: it only keeps focus where it is
              <div className="wkr-drawer-body" onMouseDown={scrollbarPressed}>
                {jobs(
                  <button
                    type="button"
                    className="wkr-close"
                    // It closes the drawer, whatever dates are in it.
                    data-of="close"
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
    </Changing>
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
