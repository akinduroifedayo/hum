import { t } from "@hum/i18n/web";
import {
  duplicateReport,
  MAX_REPORT_NAME,
  type ReportFolder,
  type ReportLibraryItem,
  type ReportSnapshot,
  reportMeasureLabel,
  reportTemplateOf,
  type SavedReportDraft,
  type SavedReportView,
  type SiteCrew,
  type SitePerson,
} from "@hum/session";
import { useCallback, useState } from "react";
import { createHomePinsApi } from "../../home-pins-api.ts";
import { usePmRead } from "../../pms/usePms.ts";
import { createReportBuilderApi } from "../../report-builder-api.ts";
import { createReportLibraryApi } from "../../report-library-api.ts";
import { useSender } from "../../shell/useSender.ts";
import { CombinedLeftOut } from "../combined/CombinedLeftOut.tsx";
import {
  ActionNotice,
  Choice,
  Disclosure,
  Loaded,
  ManagedRow,
  NameForm,
} from "./pieces.tsx";
import { ReportActivity } from "./ReportActivity.tsx";
import { OrganizeReport } from "./ReportFolders.tsx";
import { ReportSnapshots, ReportVersions } from "./ReportHistory.tsx";
import { ReportSharing } from "./ReportSharing.tsx";
import { DeleteReport } from "./ReportTrash.tsx";
import {
  type CurrentReport,
  copyName,
  isStale,
  type NewReport,
  sameName,
  templateLeavesOut,
} from "./report-library-model.ts";
import { both, useLibraryAction, useRequestIds } from "./useLibrary.ts";

const library = createReportLibraryApi();
const reports = createReportBuilderApi();
const pins = createHomePinsApi();

export interface ReportDetailProps {
  siteId: string;
  timeZone: string;
  online: boolean;
  onSignedOut: () => void;
  report: ReportLibraryItem;
  folders: readonly ReportFolder[];
  people: readonly SitePerson[];
  crews: readonly SiteCrew[];
  current: CurrentReport | null;
  admin: boolean;
  onChanged: () => void;
  onDeleted: () => void;
  onOpenReport: (reportId: string, view: SavedReportView | null) => void;
  onStartReport: (report: NewReport) => void;
  onOpenDraft: (draft: SavedReportDraft) => void;
  onOpenSnapshot: (snapshot: ReportSnapshot) => void;
}

export function ReportDetail({
  siteId,
  timeZone,
  online,
  onSignedOut,
  report,
  folders,
  people,
  crews,
  current,
  admin,
  onChanged,
  onDeleted,
  onOpenReport,
  onStartReport,
  onOpenDraft,
  onOpenSnapshot,
}: ReportDetailProps) {
  const action = useLibraryAction(onSignedOut);
  const reportId = report.report_id;
  const shown =
    current?.kind === "report" && current.report.id === reportId
      ? current
      : null;
  const place = { siteId, reportId, online, onSignedOut };
  return (
    <div className="rl-stack">
      <p className="rl-help">
        {report.access === "owner"
          ? t("web.report-library.report.yours")
          : report.access === "editor"
            ? t("web.report-library.report.canEdit", {
                name: report.owner.name,
              })
            : t("web.report-library.report.canView", {
                name: report.owner.name,
              })}
      </p>
      <div className="rl-actions is-start">
        <button
          type="button"
          className="hum-btn hum-btn--primary"
          onClick={() => onOpenReport(reportId, null)}
        >
          {t("web.report-library.report.open")}
        </button>
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          aria-pressed={report.favorite}
          disabled={!online || action.busy}
          onClick={() =>
            void action.run(
              () =>
                library.change(siteId, reportId, {
                  favorite: !report.favorite,
                }),
              () => {
                onChanged();
                return null;
              },
            )
          }
        >
          {t("web.report-library.favorite")}
        </button>
      </div>
      <ActionNotice action={action} />

      <div className="rl-sections">
        <Disclosure title={t("web.report-library.report.views")}>
          <NamedViews
            {...place}
            current={shown?.view ?? null}
            onOpen={(view) => onOpenReport(reportId, view)}
          />
        </Disclosure>
        <Disclosure title={t("web.report-library.report.organize")}>
          <OrganizeReport
            siteId={siteId}
            online={online}
            onSignedOut={onSignedOut}
            onChanged={onChanged}
            report={report}
            folders={folders}
          />
        </Disclosure>
        <Disclosure title={t("web.report-library.report.reuse")}>
          <ReuseReport {...place} onStart={onStartReport} />
        </Disclosure>
        {report.access === "owner" ? (
          <Disclosure title={t("web.report-library.report.sharing")}>
            <ReportSharing
              {...place}
              ownerId={report.owner.person_id}
              people={people}
              crews={crews}
            />
          </Disclosure>
        ) : null}
        {report.access === "viewer" ? null : (
          <Disclosure title={t("web.report-library.report.versions")}>
            <ReportVersions
              {...place}
              timeZone={timeZone}
              onOpenDraft={onOpenDraft}
            />
          </Disclosure>
        )}
        <Disclosure title={t("web.report-library.report.snapshots")}>
          <ReportSnapshots
            {...place}
            timeZone={timeZone}
            runId={shown?.run_id ?? null}
            combined={shown?.report.definition.combined?.length ?? 0}
            people={people}
            onOpenSnapshot={onOpenSnapshot}
          />
        </Disclosure>
        {admin ? (
          <Disclosure title={t("web.report-library.activity.title")}>
            <ReportActivity
              {...place}
              timeZone={timeZone}
              people={people}
              reports={[]}
            />
          </Disclosure>
        ) : null}
        {report.access === "owner" ? (
          <Disclosure title={t("web.report-library.report.delete")}>
            <DeleteReport {...place} onDeleted={onDeleted} />
          </Disclosure>
        ) : null}
      </div>
    </div>
  );
}

interface Place {
  siteId: string;
  reportId: string;
  online: boolean;
  onSignedOut: () => void;
}

/** This person's own named settings for one report. */
function NamedViews({
  siteId,
  reportId,
  online,
  onSignedOut,
  current,
  onOpen,
}: Place & {
  current: SavedReportView["definition"] | null;
  onOpen: (view: SavedReportView) => void;
}) {
  const read = usePmRead(
    `report-views:${siteId}:${reportId}`,
    true,
    online,
    useCallback(() => reports.views(siteId, reportId), [siteId, reportId]),
    onSignedOut,
  );
  const action = useLibraryAction(onSignedOut);
  const ids = useRequestIds();
  return (
    <div className="rl-stack">
      <Loaded
        read={read}
        online={online}
        title={t("web.report-library.views.failed")}
      >
        {(views) => (
          <>
            {views.length === 0 ? (
              <p className="rl-empty">
                {t("web.report-library.report.noViews")}
              </p>
            ) : (
              <ul className="rl-list">
                {views.map((view) => {
                  const keep = (
                    changes: Partial<
                      Pick<SavedReportView, "name" | "definition">
                    >,
                    done: string,
                  ) =>
                    void action.run(
                      () =>
                        reports.saveView(siteId, reportId, view.id, {
                          name: view.name,
                          definition: view.definition,
                          ...changes,
                          revision: view.revision,
                        }),
                      () => {
                        read.reload();
                        return done;
                      },
                      (error) => {
                        if (isStale(error)) read.reload();
                      },
                    );
                  return (
                    <ManagedRow
                      key={view.id}
                      name={view.name}
                      onOpen={() => onOpen(view)}
                    >
                      <NameForm
                        key={view.name}
                        label={t("web.report-library.rename")}
                        submit={t("web.report-library.renameSave")}
                        initial={view.name}
                        max={MAX_REPORT_NAME}
                        busy={action.busy}
                        disabled={!online || action.busy}
                        taken={(name) =>
                          views.some(
                            (other) =>
                              other.id !== view.id &&
                              sameName(other.name, name),
                          )
                        }
                        onSubmit={(name) =>
                          keep({ name }, t("web.report-library.views.renamed"))
                        }
                      />
                      {current ? (
                        <div className="rl-actions">
                          <button
                            type="button"
                            className="hum-btn hum-btn--secondary"
                            disabled={!online || action.busy}
                            onClick={() =>
                              keep(
                                { definition: current },
                                t("web.report-library.views.updated"),
                              )
                            }
                          >
                            {t("web.report-library.views.update")}
                          </button>
                        </div>
                      ) : null}
                    </ManagedRow>
                  );
                })}
              </ul>
            )}
            {current ? (
              <NameForm
                label={t("web.report-library.views.saveCurrent")}
                submit={t("web.report-library.views.save")}
                max={MAX_REPORT_NAME}
                busy={action.busy}
                disabled={!online || action.busy}
                taken={(name) =>
                  views.some((view) => sameName(view.name, name))
                }
                onSubmit={(name, clear) =>
                  void action.run(
                    () =>
                      reports.saveView(siteId, reportId, ids.idFor("view"), {
                        name,
                        revision: 0,
                        definition: current,
                      }),
                    () => {
                      ids.settle("view");
                      clear();
                      read.reload();
                      return t("web.report-library.views.saved");
                    },
                    (error) => {
                      if (!isStale(error)) return;
                      ids.settle("view");
                      read.reload();
                    },
                  )
                }
              />
            ) : (
              <p className="rl-help">
                {t("web.report-library.report.viewsHelp")}
              </p>
            )}
          </>
        )}
      </Loaded>
      <ActionNotice action={action} />
    </div>
  );
}

/** Pins one of the report's charts to Home, copies it or keeps it as a template. */
function ReuseReport({
  siteId,
  reportId,
  online,
  onSignedOut,
  onStart,
}: Place & { onStart: (report: NewReport) => void }) {
  const read = usePmRead(
    `report:${siteId}:${reportId}`,
    true,
    online,
    useCallback(
      () => both(reports.open(siteId, reportId), pins.reportPins(siteId)),
      [siteId, reportId],
    ),
    onSignedOut,
  );
  const [chart, setChart] = useState("");
  const action = useLibraryAction(onSignedOut);
  const { sending, sends } = useSender(action.busy);
  const ids = useRequestIds();
  const locked = !online || action.busy;
  return (
    <div className="rl-stack">
      <Loaded
        read={read}
        online={online}
        title={t("web.report-library.report.failed")}
      >
        {([report, pinned]) => {
          const picked = report.definition.charts.find(
            ({ id }) => id === chart,
          );
          const pin = pinned.find(
            ({ report_id, chart_id }) =>
              report_id === reportId && chart_id === picked?.id,
          );
          return (
            <>
              <div className="rl-inline">
                <Choice
                  label={t("web.report-library.pin.chart")}
                  value={picked?.id ?? ""}
                  disabled={action.busy}
                  onChange={setChart}
                >
                  <option value="">
                    {t("web.report-library.chooseChart")}
                  </option>
                  {report.definition.charts.map(({ id, title, measure }) => (
                    <option key={id} value={id}>
                      {title ?? reportMeasureLabel(measure)}
                    </option>
                  ))}
                </Choice>
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  disabled={locked || !picked}
                  aria-busy={sending || undefined}
                  onClick={(event) => {
                    sends(event.currentTarget);
                    if (pin) {
                      void action.run(
                        () => pins.remove(siteId, pin.id),
                        () => {
                          read.reload();
                          return t("web.report-library.pin.removed");
                        },
                      );
                      return;
                    }
                    if (!picked) return;
                    const key = `pin:${picked.id}`;
                    void action.run(
                      () =>
                        pins.addReportPin(siteId, ids.idFor(key), {
                          report_id: reportId,
                          chart_id: picked.id,
                        }),
                      () => {
                        ids.settle(key);
                        read.reload();
                        return t("web.report-library.pin.added");
                      },
                      (error) => {
                        if (isStale(error)) ids.settle(key);
                      },
                    );
                  }}
                >
                  {pin
                    ? t("web.report-library.pin.remove")
                    : t("web.report-library.pin.linked")}
                </button>
              </div>
              <p className="rl-help">
                {t("web.report-library.pin.reportHelp")}
              </p>
              <CombinedLeftOut
                from="template"
                count={templateLeavesOut(report.definition)}
              />
              <NameForm
                label={t("web.report-library.templates.saveAs")}
                submit={t("web.report-library.templates.save")}
                initial={report.name}
                max={MAX_REPORT_NAME}
                busy={action.busy}
                disabled={locked}
                onSubmit={(name) =>
                  void action.run(
                    () =>
                      reports.saveTemplate(siteId, ids.idFor("template"), {
                        name,
                        revision: 0,
                        definition: reportTemplateOf(report.definition, () =>
                          crypto.randomUUID(),
                        ),
                      }),
                    () => {
                      ids.settle("template");
                      return t("web.report-library.templates.saved");
                    },
                    (error) => {
                      if (isStale(error)) ids.settle("template");
                    },
                  )
                }
              />
              <p className="rl-help">
                {t("web.report-library.templates.saveHelp")}
              </p>
              <div className="rl-actions is-start">
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  onClick={() =>
                    onStart({
                      name: copyName(report.name),
                      definition: duplicateReport(report.definition, () =>
                        crypto.randomUUID(),
                      ),
                    })
                  }
                >
                  {t("web.report-library.duplicate.start")}
                </button>
              </div>
              <p className="rl-help">
                {t("web.report-library.duplicate.help")}
              </p>
            </>
          );
        }}
      </Loaded>
      <ActionNotice action={action} />
    </div>
  );
}
