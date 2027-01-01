import { t } from "@hum/i18n/web";
import type {
  ReportExportFormat,
  ReportExportHandoff,
  ReportFigureRef,
  ReportPerson,
} from "@hum/session";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Checkbox, CheckboxGroup } from "@/checkbox.tsx";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { saveFile } from "../../audit/useAuditExport.ts";
import { WeekSheet } from "../../planner/WeekSheet.tsx";
import { createReportBuilderApi } from "../../report-builder-api.ts";
import { createReportExportApi } from "../../report-export-api.ts";
import { createReportHandoverApi } from "../../report-handover-api.ts";
import { createReportSharingApi } from "../../report-sharing-api.ts";
import { onChoice } from "../../segments.ts";
import { Icon } from "../../shell/Icon.tsx";
import { SectionLoadFailed, SkeletonLines } from "../../shell/States.tsx";
import type { ToastAction } from "../../shell/Toast.tsx";
import { statesCopy } from "../../states-copy.ts";
import { chartName } from "../builder/builder-words.ts";
import { CombinedLeftOut } from "../combined/CombinedLeftOut.tsx";
import { RecordsSheet } from "../viewer/RecordsSheet.tsx";
import { DeliveryStatus, formatName } from "./DeliveryStatus.tsx";
import {
  createDeliverySession,
  type DeliverableReport,
  type DeliveryAsk,
  type DeliverySession,
  type DeliveryState,
  deliverableCharts,
} from "./delivery-session.ts";
import { isSignedOut, sourceKey } from "./follow.ts";
import { HandoverPanel } from "./HandoverPanel.tsx";
import {
  createHandoverRecords,
  type HandoverRecordsPlace,
} from "./handover-records.ts";
import {
  createHandoverSession,
  type HandoverSession,
} from "./handover-session.ts";
import { createReportScheduleApi } from "./report-schedule-api.ts";
import { SchedulePanel } from "./SchedulePanel.tsx";
import {
  createScheduleSession,
  type ScheduleSession,
} from "./schedule-session.ts";
import "./report-delivery.css";

export type { DeliverableReport } from "./delivery-session.ts";

type DeliveryTab = "export" | "handover" | "schedule";
/** `file` shows one export by itself, whichever page or report is open. */
export type DeliveryView = DeliveryTab | "file";

function useStore<T>(store: {
  current: () => T;
  subscribe: (listener: () => void) => () => void;
}): T {
  return useSyncExternalStore(store.subscribe, store.current, store.current);
}

/**
 * One person's report files, handover and schedules at a site. Mount it above
 * the report pages to keep a long file going while the person works elsewhere.
 * A change of `access` starts all of it again, with only the person's own
 * unsaved words and form.
 */
export function useReportDelivery({
  site,
  access,
  person,
  timeZone,
  online,
  notify,
  onSignedOut,
}: {
  site: string;
  /** The person, site and roles these answers are for (`siteVisitKey`). */
  access: string;
  /** The person signed in, who a new schedule starts with. */
  person: ReportPerson;
  timeZone: string;
  online: boolean;
  notify: (
    text: string,
    done?: boolean,
    action?: ToastAction,
    access?: string,
  ) => void;
  onSignedOut: () => void;
}) {
  const latest = useRef({ access, notify, onSignedOut });
  latest.current = { access, notify, onSignedOut };
  const { person_id } = person;
  const [opened, setOpened] = useState<{
    access: string;
    view: DeliveryView;
  } | null>(null);
  const view = opened?.access === access ? opened.view : null;
  const open = useCallback(
    (next: DeliveryView) => setOpened({ access, view: next }),
    [access],
  );
  const mounted = useRef<{
    site: string;
    person_id: string;
    handover: HandoverSession;
    schedules: ScheduleSession;
  } | null>(null);

  const sessions = useMemo(() => {
    const before =
      mounted.current?.site === site && mounted.current.person_id === person_id
        ? mounted.current
        : null;
    const runs = createReportBuilderApi();
    const signedOut = () => latest.current.onSignedOut();
    const files: DeliverySession = createDeliverySession({
      site,
      runs,
      files: createReportExportApi(),
      save: saveFile,
      onSignedOut: signedOut,
      announce: (outcome, ask) => {
        if (latest.current.access !== access) return;
        const format = formatName(ask.format);
        if (outcome === "failed") {
          latest.current.notify(t("web.report-delivery.failedToast"));
          return;
        }
        latest.current.notify(
          t("web.report-delivery.ready", { format }),
          true,
          files.recoveryPending()
            ? undefined
            : ask.handoff === "download"
              ? {
                  label: t("web.report-delivery.download"),
                  run: () => void files.download(),
                }
              : {
                  label: t("web.report-delivery.openPreview"),
                  run: () => {
                    open("file");
                    void files.show();
                  },
                },
          access,
        );
      },
    });
    const handover = createHandoverSession({
      site,
      runs,
      api: createReportHandoverApi(),
      left: before?.handover.left(),
      onSignedOut: signedOut,
    });
    return {
      files,
      handover,
      records: createHandoverRecords({
        site,
        evidence: runs.evidence,
        refused: (error) => {
          if (isSignedOut(error)) {
            signedOut();
            return;
          }
          open("handover");
          void handover.again();
        },
      }),
      schedules: createScheduleSession({
        site,
        api: createReportScheduleApi(),
        sharing: createReportSharingApi(),
        left: before?.schedules.left(),
        onSignedOut: signedOut,
      }),
    };
  }, [site, access, person_id, open]);

  useEffect(() => {
    const { files, handover, records, schedules } = sessions;
    mounted.current = { site, person_id, handover, schedules };
    return () => {
      files.close();
      handover.close();
      records.reader.close();
      schedules.close();
      setOpened(null);
    };
  }, [sessions, site, person_id]);

  return {
    ...sessions,
    person,
    timeZone,
    online,
    view,
    open,
    /** Opens the export a notification is about, as Hum has it now. */
    openRun: (run: string) => {
      open("file");
      void sessions.files.recover(run);
    },
    close: () => {
      if (view === "file") sessions.files.dismissRecovery();
      void sessions.handover.keep();
      setOpened(null);
    },
    /** The records behind a handover's figure, from the run that supports it. */
    showRecords: (figure: ReportFigureRef) => {
      const { run } = sessions.handover.current();
      if (run) void sessions.records.open({ run: run.id, ask: figure });
    },
  };
}

export type ReportDeliveryControl = ReturnType<typeof useReportDelivery>;

/** The report header's one Export CSV action. The sheet holds every other way. */
export function ReportExportAction({
  delivery,
  report,
}: {
  delivery: ReportDeliveryControl;
  /** Null while the report on screen can't be sent, such as one with no charts. */
  report: DeliverableReport | null;
}) {
  const state = useStore(delivery.files);
  const working = state.kind === "working";
  return (
    <button
      type="button"
      className="hum-btn hum-btn--secondary rdel-action"
      disabled={!report}
      aria-haspopup="dialog"
      aria-busy={working || undefined}
      onClick={() => delivery.open("export")}
    >
      <Icon id="download" size={14} />
      {t("web.report-delivery.exportCsv")}
    </button>
  );
}

export const chartsAsk = (
  { source, run }: DeliverableReport,
  format: ReportExportFormat,
  handoff: ReportExportHandoff = "download",
  leftOut: readonly string[] = [],
): DeliveryAsk => ({
  source,
  run,
  format,
  handoff,
  handover: null,
  leftOut,
  exact: false,
});

/** Progress, cancel and download under the header, while the sheet is closed. */
export function ReportDeliveryStatus({
  delivery,
  report,
}: {
  delivery: ReportDeliveryControl;
  /** Null on a page other than the report's. */
  report: DeliverableReport | null;
}) {
  const state = useStore(delivery.files);
  if (delivery.view !== null) return null;
  return (
    <DeliveryStatus
      state={state}
      session={delivery.files}
      source={report?.source ?? null}
      timeZone={delivery.timeZone}
      online={delivery.online}
      onOpenPreview={() => {
        delivery.open("file");
        void delivery.files.show();
      }}
    />
  );
}

function formatHelp(format: ReportExportFormat): string {
  switch (format) {
    case "pdf":
      return t("web.report-delivery.pdfContents");
    case "summary_csv":
      return t("web.report-delivery.summaryHelp");
    case "detail_csv":
      return t("web.report-delivery.detailHelp");
  }
}

/** Which of the report's charts go in its PDF. */
export function PdfCharts({
  session,
  report,
  file,
}: {
  session: Pick<DeliverySession, "subscribe" | "leftOut" | "choose">;
  report: DeliverableReport;
  file: DeliveryState;
}) {
  const leftOut = useSyncExternalStore(
    session.subscribe,
    session.leftOut,
    session.leftOut,
  );
  const charts = deliverableCharts(report);
  const offered = charts.map(({ id }) => id);
  const chosen = offered.filter((id) => !leftOut.includes(id));
  if (offered.length < 2 && chosen.length === offered.length) return null;
  const behind =
    file.kind === "ready" &&
    file.file.format === "pdf" &&
    file.ask.handover === null &&
    file.ask.source !== null &&
    sourceKey(file.ask.source) === sourceKey(report.source) &&
    offered.some(
      (id) => leftOut.includes(id) !== file.ask.leftOut.includes(id),
    );
  return (
    <>
      <CheckboxGroup
        label={t("web.report-delivery.charts")}
        value={chosen}
        onChange={(next) => session.choose(offered, next)}
        isInvalid={chosen.length === 0}
        errorMessage={
          chosen.length === 0 ? t("web.report-delivery.chooseChart") : undefined
        }
      >
        {charts.map((chart) => (
          <Checkbox key={chart.id} value={chart.id}>
            {chartName(chart)}
          </Checkbox>
        ))}
      </CheckboxGroup>
      <div role="status">
        <p className="hum-type-meta rdel-quiet">
          {t("web.report-delivery.chartsChosen", {
            chosen: chosen.length,
            total: offered.length,
          })}
        </p>
        {behind ? (
          <p className="hum-type-meta rdel-quiet">
            {t("web.report-delivery.choiceBehind")}
          </p>
        ) : null}
      </div>
    </>
  );
}

function ExportPanel({
  delivery,
  report,
  file,
}: {
  delivery: ReportDeliveryControl;
  report: DeliverableReport;
  file: DeliveryState;
}) {
  const [format, setFormat] = useState<ReportExportFormat>("summary_csv");
  const { files } = delivery;
  const leftOut = useSyncExternalStore(
    files.subscribe,
    files.leftOut,
    files.leftOut,
  );
  const charts = deliverableCharts(report);
  const noneChosen =
    format === "pdf" &&
    charts.length > 0 &&
    charts.every(({ id }) => leftOut.includes(id));
  const locked = file.kind === "working" || !delivery.online || noneChosen;
  const start = (handoff: ReportExportHandoff) =>
    void files.start(
      chartsAsk(report, format, handoff, format === "pdf" ? leftOut : []),
    );
  return (
    <section
      className="rdel-form"
      aria-label={t("web.report-delivery.exportTab")}
    >
      <SegmentedControl
        aria-label={t("web.report-delivery.formatLabel")}
        selectedKeys={[format]}
        onSelectionChange={onChoice<ReportExportFormat>(setFormat)}
      >
        <SegmentedControlItem id="summary_csv" fitLabel>
          {formatName("summary_csv")}
        </SegmentedControlItem>
        <SegmentedControlItem id="detail_csv" fitLabel>
          {formatName("detail_csv")}
        </SegmentedControlItem>
        <SegmentedControlItem id="pdf">
          {formatName("pdf")}
        </SegmentedControlItem>
      </SegmentedControl>
      <p className="hum-type-body rdel-quiet">{formatHelp(format)}</p>
      {format === "pdf" ? (
        <PdfCharts session={files} report={report} file={file} />
      ) : null}
      <div className="wk-row-actions">
        {format === "pdf" ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={locked}
            onClick={() => start("preview")}
          >
            <Icon id="eye" size={14} />
            {t("web.report-delivery.previewPdf")}
          </button>
        ) : null}
        <button
          type="button"
          className="hum-btn hum-btn--primary"
          disabled={locked}
          onClick={() => start("download")}
        >
          <Icon id="download" size={14} />
          {t("web.report-delivery.download")}
        </button>
      </div>
    </section>
  );
}

/** One export by itself: from a notification, or a preview opened elsewhere. */
export function ReportFile({
  state,
  waiting = false,
  session,
  timeZone,
  online,
}: {
  state: DeliveryState;
  waiting?: boolean;
  session: DeliverySession;
  timeZone: string;
  online: boolean;
}) {
  if (waiting)
    return <p role="status">{t("web.report-delivery.waitingForFile")}</p>;
  if (state.kind !== "finding")
    return (
      <DeliveryStatus
        state={state}
        session={session}
        source={null}
        timeZone={timeZone}
        online={online}
        inSheet
        onOpenPreview={() => void session.show()}
      />
    );
  if (state.problem === null)
    return <SkeletonLines label={t("web.report-delivery.finding")} />;
  return (
    <SectionLoadFailed
      title={t("web.report-delivery.findFailed")}
      body={statesCopy.serverBody}
      offlineBody={t("web.report-delivery.findOffline")}
      offline={!online}
      onRetry={() => void session.recover(state.run)}
    />
  );
}

/** The side sheet to export a report, hand it over, or email it on a schedule. */
export function ReportDeliverySheet({
  delivery,
  report,
  onOpenFigure,
}: {
  delivery: ReportDeliveryControl;
  report: DeliverableReport | null;
  /** Opens the records behind a handover's figure, where the page can. */
  onOpenFigure?: (figure: ReportFigureRef) => void;
}) {
  const { files, handover, schedules, view, timeZone, online } = delivery;
  const file = useStore(files);
  const waiting = useSyncExternalStore(
    files.subscribe,
    files.recoveryPending,
    files.recoveryPending,
  );
  const handoverState = useStore(handover);
  const scheduleState = useStore(schedules);
  if (view === "file")
    return file.kind === "idle" ? null : (
      <WeekSheet
        labelledBy="report-delivery-title"
        title={t("web.report-delivery.fileTitle")}
        onClose={delivery.close}
      >
        <ReportFile
          state={file}
          waiting={waiting}
          session={files}
          timeZone={timeZone}
          online={online}
        />
      </WeekSheet>
    );
  if (view === null || !report) return null;
  const busy = file.kind === "working";
  return (
    <WeekSheet
      labelledBy="report-delivery-title"
      title={t("web.report-delivery.sheetTitle")}
      subtitle={report.name}
      onClose={delivery.close}
    >
      <SegmentedControl
        aria-label={t("web.report-delivery.tabs")}
        selectedKeys={[view]}
        onSelectionChange={onChoice<DeliveryTab>(delivery.open)}
      >
        <SegmentedControlItem id="export">
          {t("web.report-delivery.exportTab")}
        </SegmentedControlItem>
        <SegmentedControlItem id="handover">
          {t("web.report-delivery.handoverTab")}
        </SegmentedControlItem>
        <SegmentedControlItem id="schedule">
          {t("web.report-delivery.scheduleTab")}
        </SegmentedControlItem>
      </SegmentedControl>
      <CombinedLeftOut from="delivery" count={report.combined ?? 0} />
      {view === "export" ? (
        <ExportPanel delivery={delivery} report={report} file={file} />
      ) : null}
      {view === "handover" ? (
        <HandoverPanel
          state={handoverState}
          session={handover}
          report={report}
          timeZone={timeZone}
          online={online}
          fileBusy={busy}
          onOpenFigure={
            onOpenFigure &&
            ((figure) => {
              delivery.close();
              onOpenFigure(figure);
            })
          }
          onPdf={(id) =>
            void files.start({
              source: handoverState.source ?? report.source,
              run: handoverState.run,
              format: "pdf",
              handoff: "preview",
              handover: id,
              leftOut: [],
              exact: true,
            })
          }
        />
      ) : null}
      {view === "schedule" ? (
        <SchedulePanel
          state={scheduleState}
          session={schedules}
          report={report}
          person={delivery.person}
          online={online}
        />
      ) : null}
      {view === "schedule" ? null : (
        <DeliveryStatus
          state={file}
          session={files}
          source={report.source}
          timeZone={timeZone}
          online={online}
          inSheet
          onOpenPreview={() => void files.show()}
        />
      )}
    </WeekSheet>
  );
}

/** A handover figure's records, on a page with no records of its own to open. */
export function HandoverRecordsSheet({
  delivery,
  report,
  onOpenOrder,
}: {
  delivery: ReportDeliveryControl;
  report: DeliverableReport;
  onOpenOrder?: (orderId: string, place: HandoverRecordsPlace) => void;
}) {
  const { records, timeZone } = delivery;
  return (
    <RecordsSheet
      records={records.reader}
      title={() => report.name}
      results={null}
      timeZone={timeZone}
      onOpenOrder={
        onOpenOrder &&
        ((orderId) => {
          const place = records.place();
          if (!place) return;
          records.reader.close();
          onOpenOrder(orderId, place);
        })
      }
    />
  );
}

/** Everything at once, for a page with no layout of its own for the parts. */
export function ReportDelivery({
  delivery,
  report,
  onOpenFigure,
}: {
  delivery: ReportDeliveryControl;
  report: DeliverableReport | null;
  onOpenFigure?: (figure: ReportFigureRef) => void;
}) {
  return (
    <div className="rdel">
      <div className="wk-row-actions rdel-actions">
        <ReportExportAction delivery={delivery} report={report} />
      </div>
      <ReportDeliveryStatus delivery={delivery} report={report} />
      <ReportDeliverySheet
        delivery={delivery}
        report={report}
        onOpenFigure={onOpenFigure}
      />
    </div>
  );
}
