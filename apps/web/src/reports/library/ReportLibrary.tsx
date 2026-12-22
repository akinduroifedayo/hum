import { t } from "@hum/i18n/web";
import type {
  BacklogView,
  PmComplianceViewSettings,
  ReportSnapshot,
  SavedReportDraft,
  SavedReportView,
} from "@hum/session";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { useModalDialog } from "../../modal-dialog.ts";
import { usePmRead } from "../../pms/usePms.ts";
import { createReportLibraryApi } from "../../report-library-api.ts";
import { createScheduleApi } from "../../schedule-api.ts";
import { onChoice } from "../../segments.ts";
import { Icon } from "../../shell/Icon.tsx";
import { TryAgain } from "../../shell/States.tsx";
import { OwnerTransfers } from "./OwnerTransfers.tsx";
import { Disclosure, Loaded } from "./pieces.tsx";
import { ReportActivity } from "./ReportActivity.tsx";
import { ReportDetail } from "./ReportDetail.tsx";
import { ReportList } from "./ReportList.tsx";
import { type RecordOptions, ReportTemplates } from "./ReportTemplates.tsx";
import { ReportTrash } from "./ReportTrash.tsx";
import {
  type CurrentReport,
  type NewReport,
  peopleToChoose,
} from "./report-library-model.ts";
import { SavedViews } from "./SavedViews.tsx";
import "./report-library.css";

const libraryApi = createReportLibraryApi();
const schedule = createScheduleApi();

export type LibraryTab = "views" | "reports" | "templates";

export interface ReportLibraryProps {
  siteId: string;
  siteName: string;
  timeZone: string;
  personId: string;
  /** Whether the person is an Admin here, who gives reports a new owner. */
  admin: boolean;
  online: boolean;
  onSignedOut: () => void;
  onClose: () => void;
  /** What the page behind shows now; null when it shows nothing to save. */
  current: CurrentReport | null;
  /** The part to open on. */
  tab?: LibraryTab;
  /** Records a template can be filled with. The site's people and crews are read here. */
  records?: RecordOptions;
  onOpenBacklogView: (view: BacklogView) => void;
  onOpenPmView: (settings: PmComplianceViewSettings) => void;
  onOpenReport: (reportId: string, view: SavedReportView | null) => void;
  /** Opens the builder on content that isn't saved yet. */
  onStartReport: (report: NewReport) => void;
  onOpenDraft: (draft: SavedReportDraft) => void;
  onOpenSnapshot: (snapshot: ReportSnapshot) => void;
}

type Step =
  | { kind: "home" }
  | { kind: "report"; id: string }
  | { kind: "trash" }
  | { kind: "owners" };

/** Views, reports and templates for one site, over the page that opened it. */
export function ReportLibrary(props: ReportLibraryProps) {
  return <LibraryDialog key={props.siteId} {...props} />;
}

function StepTitle({ text }: { text: string }) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus({ preventScroll: true }), []);
  return (
    <h2
      id="rl-title"
      ref={title}
      tabIndex={-1}
      className="hum-type-title-section"
    >
      {text}
    </h2>
  );
}

function LibraryDialog({
  siteId,
  siteName,
  timeZone,
  personId,
  admin,
  online,
  onSignedOut,
  onClose,
  current,
  tab: openingTab = "views",
  records,
  onOpenBacklogView,
  onOpenPmView,
  onOpenReport,
  onStartReport,
  onOpenDraft,
  onOpenSnapshot,
}: ReportLibraryProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const header = useModalDialog(dialog);
  const [tab, setTab] = useState<LibraryTab>(openingTab);
  const [step, setStep] = useState<Step>({ kind: "home" });
  const stepKey = step.kind === "report" ? step.id : step.kind;

  const library = usePmRead(
    `library:${siteId}`,
    true,
    online,
    useCallback(() => libraryApi.read(siteId), [siteId]),
    onSignedOut,
  );
  const setup = usePmRead(
    `setup:${siteId}`,
    true,
    online,
    useCallback(() => schedule.setup(siteId), [siteId]),
    onSignedOut,
  );
  const people = setup.saved?.value.people ?? [];
  const crews = setup.saved?.value.crews ?? [];
  const options = useMemo<RecordOptions>(
    () => ({
      assignee: peopleToChoose(setup.saved?.value.people ?? [], []),
      crew: (setup.saved?.value.crews ?? []).filter(
        ({ archived_at }) => archived_at === null,
      ),
      ...records,
    }),
    [setup.saved, records],
  );
  const report =
    step.kind === "report"
      ? library.saved?.value.reports.find(
          ({ report_id }) => report_id === step.id,
        )
      : undefined;

  const openReport = (id: string, view: SavedReportView | null) => {
    if (online) void libraryApi.change(siteId, id, { opened: true });
    onOpenReport(id, view);
    onClose();
  };
  const leave =
    <T,>(open: (value: T) => void) =>
    (value: T) => {
      open(value);
      onClose();
    };
  const home = () => setStep({ kind: "home" });

  const heading =
    step.kind === "home"
      ? t("web.report-library.title")
      : step.kind === "trash"
        ? t("web.report-library.trash.title")
        : step.kind === "owners"
          ? t("web.report-library.owners.title")
          : (report?.name ?? t("web.report-library.report.gone"));

  return (
    <dialog
      ref={dialog}
      className="rl-dialog"
      aria-labelledby="rl-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header ref={header} className="rl-head">
        <div className="rl-titles">
          {step.kind === "home" ? null : (
            <button type="button" className="rl-back" onClick={home}>
              <Icon id="chevron-right" size={16} />
              {t("web.report-library.back")}
            </button>
          )}
          <StepTitle key={stepKey} text={heading} />
          <p>{siteName}</p>
        </div>
        <button
          type="button"
          className="site-form-close rl-close"
          aria-label={t("web.report-library.close")}
          onClick={onClose}
        >
          <Icon id="close" size={16} />
        </button>
      </header>
      <div className="rl-body" key={stepKey}>
        {setup.failed && !setup.saved && online ? (
          <div className="rl-stale">
            <p>{t("web.report-library.peopleFailed")}</p>
            <TryAgain onClick={setup.reload} busy={setup.busy} />
          </div>
        ) : null}
        {step.kind === "home" ? (
          <>
            <SegmentedControl
              aria-label={t("web.report-library.parts")}
              selectedKeys={[tab]}
              onSelectionChange={onChoice<LibraryTab>(setTab)}
            >
              <SegmentedControlItem id="views" fitLabel>
                {t("web.report-library.tab.views")}
              </SegmentedControlItem>
              <SegmentedControlItem id="reports" fitLabel>
                {t("web.report-library.tab.reports")}
              </SegmentedControlItem>
              <SegmentedControlItem id="templates" fitLabel>
                {t("web.report-library.tab.templates")}
              </SegmentedControlItem>
            </SegmentedControl>
            {tab === "views" ? (
              <SavedViews
                siteId={siteId}
                online={online}
                onSignedOut={onSignedOut}
                current={current}
                onOpenBacklogView={leave(onOpenBacklogView)}
                onOpenPmView={leave(onOpenPmView)}
              />
            ) : tab === "templates" ? (
              <ReportTemplates
                siteId={siteId}
                online={online}
                onSignedOut={onSignedOut}
                records={options}
                onStart={leave(onStartReport)}
              />
            ) : (
              <>
                <Loaded
                  read={library}
                  online={online}
                  title={t("web.report-library.reports.failed")}
                >
                  {(value) => (
                    <ReportList
                      siteId={siteId}
                      online={online}
                      onSignedOut={onSignedOut}
                      personId={personId}
                      people={people}
                      library={value}
                      onChanged={library.reload}
                      onOpen={(id) => openReport(id, null)}
                      onDetails={(id) => setStep({ kind: "report", id })}
                      onOpenDraft={leave(onOpenDraft)}
                    />
                  )}
                </Loaded>
                <div className="rl-actions is-start">
                  <button
                    type="button"
                    className="hum-btn hum-btn--secondary"
                    onClick={() => setStep({ kind: "trash" })}
                  >
                    <Icon id="archive" size={16} />
                    {t("web.report-library.trash.title")}
                  </button>
                  {admin ? (
                    <button
                      type="button"
                      className="hum-btn hum-btn--secondary"
                      onClick={() => setStep({ kind: "owners" })}
                    >
                      <Icon id="person" size={16} />
                      {t("web.report-library.owners.title")}
                    </button>
                  ) : null}
                </div>
                {admin ? (
                  <Disclosure title={t("web.report-library.activity.title")}>
                    <ReportActivity
                      siteId={siteId}
                      timeZone={timeZone}
                      online={online}
                      onSignedOut={onSignedOut}
                      people={people}
                      reports={(library.saved?.value.reports ?? []).map(
                        ({ report_id, name }) => ({ id: report_id, name }),
                      )}
                    />
                  </Disclosure>
                ) : null}
              </>
            )}
          </>
        ) : step.kind === "trash" ? (
          <ReportTrash
            siteId={siteId}
            timeZone={timeZone}
            online={online}
            onSignedOut={onSignedOut}
            onChanged={library.reload}
          />
        ) : step.kind === "owners" ? (
          <OwnerTransfers
            siteId={siteId}
            online={online}
            onSignedOut={onSignedOut}
            onChanged={library.reload}
            people={people}
          />
        ) : report ? (
          <ReportDetail
            siteId={siteId}
            timeZone={timeZone}
            online={online}
            onSignedOut={onSignedOut}
            report={report}
            folders={library.saved?.value.folders ?? []}
            people={people}
            crews={crews}
            current={current}
            onChanged={library.reload}
            onDeleted={() => {
              library.reload();
              setStep({ kind: "trash" });
            }}
            admin={admin}
            onOpenReport={openReport}
            onStartReport={leave(onStartReport)}
            onOpenDraft={leave(onOpenDraft)}
            onOpenSnapshot={leave(onOpenSnapshot)}
          />
        ) : (
          <p className="rl-empty">{t("web.report-library.error.notFound")}</p>
        )}
      </div>
    </dialog>
  );
}
