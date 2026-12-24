import { t } from "@hum/i18n/web";
import {
  MAX_REPORT_CHARTS,
  MAX_REPORT_COMBINATIONS,
  MAX_REPORT_NAME,
  MAX_REPORT_TABS,
  newReportChart,
  type SavedReport,
} from "@hum/session";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { createReportBuilderApi } from "../../report-builder-api.ts";
import { onChoice } from "../../segments.ts";
import { Icon } from "../../shell/Icon.tsx";
import { LoadFailed, SkeletonLines } from "../../shell/States.tsx";
import { CombinedPanel } from "../combined/CombinedPanel.tsx";
import { CombinedSection } from "../combined/CombinedSection.tsx";
import {
  addCombination,
  changeCombination,
  combinationsOf,
  newCombination,
  removeCombination,
} from "../combined/combined-edits.ts";
import "./report-builder.css";
import { AskPanel } from "./AskPanel.tsx";
import {
  DiscardDialog,
  type DiscardOf,
  PreviewNotice,
  SaveNotice,
  saveStatusText,
} from "./AuthorNotices.tsx";
import {
  addChart,
  addTab,
  addWords,
  findChart,
  moveTab,
  pagesOf,
  type ReportEdit,
  removeTab,
  renameReport,
  renameTab,
  withPages,
} from "./builder-edits.ts";
import { ChartPanel } from "./ChartPanel.tsx";
import { StepButtons } from "./ChartSettings.tsx";
import { TextField } from "./fields.tsx";
import { useFormulaLibrary } from "./formula-library.ts";
import { useLinkTargets } from "./link-targets.ts";
import { ReportCanvas, tabName } from "./ReportCanvas.tsx";
import { ReportSettings } from "./ReportSettings.tsx";
import type { ReportAuthorApi, ReportAuthorTarget } from "./report-author.ts";
import { type RecordLoaders, useReportRecords } from "./report-records.ts";
import {
  type OpenReportAuthor,
  type ReportAuthorView,
  useReportAuthor,
} from "./useReportAuthor.ts";
import { type ReportLeaveGuard, useReportLeave } from "./useReportLeave.ts";

export type ReportBuilderApi = ReportAuthorApi &
  Pick<ReturnType<typeof createReportBuilderApi>, "list">;

const PANELS = ["chart", "report", "ask"] as const;
type Panel = (typeof PANELS)[number];

const makeId = () => crypto.randomUUID();

interface BuilderProps {
  site: string;
  /** The site's time zone, for the days in every date setting. */
  timeZone: string;
  onClose: () => void;
  /** Opens the report just published. */
  onOpenReport?: (report: SavedReport) => void;
  /** Filled while a report is open, so the Shell's own moves wait for its save. */
  leaveGuard?: ReportLeaveGuard;
}

function Workspace({
  open,
  api,
  loaders,
  site,
  timeZone,
  onClose,
  onOpenReport,
  leaveGuard,
}: BuilderProps & {
  open: OpenReportAuthor;
  api: ReportBuilderApi;
  loaders?: RecordLoaders;
}) {
  const { author, now, edit } = open;
  const { session } = author;
  const { edits, selected } = now.draft;
  const content = edits.present;
  const { charts, pages: ownPages } = content.definition;
  const pages = useMemo(
    () => ownPages ?? pagesOf({ name: "", definition: { charts } }, makeId),
    [charts, ownPages],
  );
  const [tabId, setTabId] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel>("chart");
  const [combining, setCombining] = useState<string | null>(null);
  const combinations = combinationsOf(content);
  const combination = combinations.find(({ id }) => id === combining);
  const [asking, setAsking] = useState<Exclude<DiscardOf, "leave"> | null>(
    null,
  );
  const leaving = useReportLeave(author, leaveGuard);
  const [done, setDone] = useState<SavedReport | null>(null);
  const records = useReportRecords(site, loaders);
  const formulas = useFormulaLibrary(site);
  const targets = useLinkTargets(site, now.published?.id ?? null, api.list);

  const tabAt = Math.max(
    0,
    pages.tabs.findIndex(({ id }) => id === tabId),
  );
  const tab = pages.tabs[tabAt];
  const chart = findChart(content, selected);
  const disabled = now.publishing;
  const pageEdit = useCallback<ReportEdit>(
    (change) => edit((latest) => change(withPages(latest, pages))),
    [edit, pages],
  );

  useEffect(() => {
    if (now.changed) setDone(null);
  }, [now.changed]);

  const pick = (id: string) => {
    session.select(id);
    setPanel("chart");
    setCombining(null);
  };
  const combine = () => {
    const made = newCombination(makeId());
    edit((latest) => addCombination(latest, made));
    setCombining(made.id);
  };
  const add = () => {
    const made = newReportChart(makeId(), "backlog_count");
    pageEdit((latest) =>
      addChart(latest, made, { tab: tab?.id ?? null, newId: makeId }),
    );
    pick(made.id);
  };
  const write = (kind: "heading" | "text") =>
    pageEdit((latest) =>
      addWords(latest, {
        kind,
        text: t(`web.report-builder.words.new.${kind}`),
        tab: tab?.id ?? null,
        newId: makeId,
      }),
    );
  const publish = async () => {
    const report = await author.publish();
    if (report) setDone(report);
  };
  const discard = async () => {
    setAsking(null);
    if (!(await author.discard())) onClose();
  };
  const nothingToDiscard = !now.changed && now.published !== null;

  return (
    <div className="rb-builder">
      <header className="rb-builder-head">
        <button
          type="button"
          className="rb-text-btn"
          onClick={() => leaving.leave(onClose)}
        >
          {t("web.report-builder.back")}
        </button>
        <h1 className="sr-only">
          {t("web.report-builder.heading", {
            report: content.name || t("web.report-builder.untitled"),
          })}
        </h1>
        <div className="rb-name">
          <TextField
            label={t("web.report-builder.name")}
            hideLabel
            value={content.name}
            placeholder={t("web.report-builder.untitled")}
            maxLength={MAX_REPORT_NAME}
            disabled={disabled || now.published?.access === "editor"}
            onCommit={(name) => edit((latest) => renameReport(latest, name))}
          />
        </div>
        <p className="rb-status" role="status">
          {saveStatusText(now)}
        </p>
        <div className="rb-actions">
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={disabled || edits.past.length === 0}
            onClick={() => session.undo()}
          >
            {t("web.report-builder.undo")}
          </button>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={disabled || edits.future.length === 0}
            onClick={() => session.redo()}
          >
            {t("web.report-builder.redo")}
          </button>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={disabled || nothingToDiscard}
            onClick={() => setAsking(now.published ? "changes" : "report")}
          >
            {t("web.report-builder.discard")}
          </button>
          <button
            type="button"
            className="hum-btn"
            disabled={disabled || !now.changed || now.incomplete !== null}
            aria-busy={now.publishing || undefined}
            onClick={() => void publish()}
          >
            {now.publishing
              ? t("web.report-builder.status.publishing")
              : t("web.report-builder.publish")}
          </button>
        </div>
      </header>

      {done ? (
        <div className="rb-notice" role="status">
          <p>{t("web.report-builder.published.body", { report: done.name })}</p>
          {onOpenReport ? (
            <button
              type="button"
              className="rb-text-btn"
              onClick={() => leaving.leave(() => onOpenReport(done))}
            >
              {t("web.report-builder.published.open")}
            </button>
          ) : null}
        </div>
      ) : null}
      {now.recovered && now.changed ? (
        <p className="rb-notice" role="status">
          {t("web.report-builder.recovered")}
        </p>
      ) : null}
      <SaveNotice {...open} />
      <PreviewNotice {...open} />

      <nav className="rb-tabs" aria-label={t("web.report-builder.pages")}>
        {pages.tabs.map((each, at) => (
          <button
            key={each.id}
            type="button"
            className="rb-tab"
            aria-current={at === tabAt ? "page" : undefined}
            onClick={() => setTabId(each.id)}
          >
            {tabName(each, at)}
          </button>
        ))}
        <button
          type="button"
          className="rb-text-btn"
          disabled={disabled || pages.tabs.length >= MAX_REPORT_TABS}
          onClick={() =>
            pageEdit((latest) => {
              const added = addTab(latest, makeId);
              if (added) setTabId(added.tab);
              return added?.content ?? null;
            })
          }
        >
          <Icon id="plus" size={16} />
          {t("web.report-builder.page.add")}
        </button>
      </nav>

      <div className="rb-work">
        <div className="rb-main">
          {tab && pages.tabs.length > 1 ? (
            <div className="rb-group-head">
              <TextField
                key={tab.id}
                label={t("web.report-builder.page.title")}
                hideLabel
                value={tab.title ?? ""}
                placeholder={tabName({ title: null }, tabAt)}
                maxLength={MAX_REPORT_NAME}
                disabled={disabled}
                onCommit={(title) =>
                  pageEdit((latest) =>
                    renameTab(latest, tab.id, title || null, makeId),
                  )
                }
              />
              <StepButtons
                name={tabName(tab, tabAt)}
                first={tabAt === 0}
                last={tabAt === pages.tabs.length - 1}
                disabled={disabled}
                onStep={(by) => {
                  setTabId(tab.id);
                  pageEdit((latest) => moveTab(latest, tab.id, by, makeId));
                }}
              />
              <button
                type="button"
                className="rb-text-btn"
                disabled={disabled}
                onClick={() =>
                  pageEdit((latest) => removeTab(latest, tab.id, makeId))
                }
              >
                {t("web.report-builder.page.remove")}
              </button>
            </div>
          ) : null}
          <div className="rb-actions">
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={disabled || charts.length >= MAX_REPORT_CHARTS}
              onClick={add}
            >
              <Icon id="plus" size={16} />
              {t("web.report-builder.chart.add")}
            </button>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={
                disabled || combinations.length >= MAX_REPORT_COMBINATIONS
              }
              onClick={combine}
            >
              <Icon id="plus" size={16} />
              {t("web.report-combined.add")}
            </button>
            <button
              type="button"
              className="rb-text-btn"
              disabled={disabled}
              onClick={() => write("heading")}
            >
              {t("web.report-builder.words.add.heading")}
            </button>
            <button
              type="button"
              className="rb-text-btn"
              disabled={disabled}
              onClick={() => write("text")}
            >
              {t("web.report-builder.words.add.text")}
            </button>
          </div>
          {charts.length === 0 ? (
            <p className="rb-note">{t("web.report-builder.start")}</p>
          ) : null}
          {tab ? (
            <ReportCanvas
              content={content}
              pages={pages}
              tab={tab}
              preview={now.preview}
              selected={selected}
              timeZone={timeZone}
              disabled={disabled}
              edit={pageEdit}
              newId={makeId}
              onSelect={pick}
            />
          ) : null}
          <CombinedSection
            site={site}
            timeZone={timeZone}
            items={combinations}
            selected={combination?.id ?? null}
            disabled={disabled}
            onEdit={setCombining}
          />
        </div>
        <aside
          className="rb-side"
          aria-label={t("web.report-builder.settings")}
        >
          <SegmentedControl
            aria-label={t("web.report-builder.settings")}
            selectedKeys={combination ? [] : [panel]}
            onSelectionChange={onChoice<Panel>((chosen) => {
              setCombining(null);
              setPanel(chosen);
            })}
          >
            {PANELS.map((each) => (
              <SegmentedControlItem key={each} id={each} fitLabel>
                {t(`web.report-builder.panel.${each}`)}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
          {combination ? (
            <CombinedPanel
              key={combination.id}
              site={site}
              item={combination}
              timeZone={timeZone}
              disabled={disabled}
              onChange={(change) =>
                edit((latest) =>
                  changeCombination(latest, combination.id, change),
                )
              }
              onRemove={() => {
                setCombining(null);
                edit((latest) => removeCombination(latest, combination.id));
              }}
            />
          ) : panel === "ask" ? (
            <AskPanel open={open} formulas={formulas} timeZone={timeZone} />
          ) : panel === "report" ? (
            <ReportSettings
              content={content}
              edit={pageEdit}
              records={records}
              timeZone={timeZone}
              newId={makeId}
              disabled={disabled}
            />
          ) : chart ? (
            <ChartPanel
              key={chart.id}
              content={content}
              chart={chart}
              edit={pageEdit}
              records={records}
              targets={targets}
              formulas={formulas}
              timeZone={timeZone}
              newId={makeId}
              disabled={disabled}
            />
          ) : (
            <p className="rb-note">{t("web.report-builder.chart.pick")}</p>
          )}
        </aside>
      </div>
      {leaving.asking ? (
        <DiscardDialog
          about="leave"
          onKeep={leaving.keep}
          onDiscard={leaving.discard}
        />
      ) : asking ? (
        <DiscardDialog
          about={asking}
          onKeep={() => setAsking(null)}
          onDiscard={() => void discard()}
        />
      ) : null}
    </div>
  );
}

/** The builder for a session its caller already holds. */
export function ReportBuilderView({
  view,
  ...props
}: BuilderProps & {
  view: ReportAuthorView;
  api: ReportBuilderApi;
  loaders?: RecordLoaders;
}) {
  const back = (
    <button
      type="button"
      className="hum-btn hum-btn--secondary"
      onClick={props.onClose}
    >
      {t("web.report-builder.back")}
    </button>
  );
  if (view.state === "opening")
    return <SkeletonLines rows={8} label={t("web.report-builder.opening")} />;
  if (view.state === "failed") {
    const gone = view.error === "not_found" || view.error === "access_refused";
    return (
      <LoadFailed
        level={1}
        title={t("web.report-builder.failed.title")}
        body={
          gone
            ? t("web.report-builder.failed.gone")
            : t("web.report-builder.failed.body")
        }
        offline={view.error === "no_connection"}
        actions={back}
        onRetry={gone ? undefined : view.retry}
      />
    );
  }
  if (view.now.closed)
    return (
      <LoadFailed
        level={1}
        title={t("web.report-builder.closed.title")}
        body={t("web.report-builder.closed.body")}
        actions={back}
      />
    );
  return <Workspace {...props} open={view} />;
}

/**
 * Builds a new report, or edits one with this person's own unpublished changes.
 * Every change is kept in a private draft; readers see it once it's published.
 */
export function ReportBuilder({
  target,
  api: given,
  loaders,
  onUnsaved,
  ...props
}: BuilderProps & {
  target: ReportAuthorTarget;
  api?: ReportBuilderApi;
  loaders?: RecordLoaders;
  /** The builder went away before its last change could be saved, and it is lost. */
  onUnsaved?: () => void;
}) {
  const api = useMemo(() => given ?? createReportBuilderApi(), [given]);
  const view = useReportAuthor({ site: props.site, target, api, onUnsaved });
  return view ? (
    <ReportBuilderView {...props} view={view} api={api} loaders={loaders} />
  ) : null;
}
