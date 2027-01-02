// Adapted from BoardUI (dashboard page, stat-cards, data-table) for Hum.
// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see ./BOARDUI-LICENSE

import { t } from "@hum/i18n/web";
import {
  type BacklogOrder,
  type BacklogView,
  backlogAssetText,
  backlogCopy,
  backlogCountText,
  backlogHoursText,
  backlogOrderCells,
  backlogPriorityText,
  backlogReport,
  backlogReportCopy,
  filterBacklog,
  isBacklogClear,
  judgeBacklogSelection,
  judgePmCompliance,
  labourEstimateText,
  labourTotal,
  type PmComplianceCycle,
  type PmComplianceFilters,
  type PmComplianceRange,
  pmComplianceCycleId,
  pmComplianceCycleLine,
  priorities,
  type ReportOverviewSettings,
  siteToday,
} from "@hum/session";
import {
  overviewPmReportRange,
  overviewPmUnfollowed,
} from "@hum/session/report-overview-dates";
import { Bookmark, Layers, SlidersHorizontal } from "lucide-react";
import {
  type FC,
  type KeyboardEvent,
  lazy,
  type ReactNode,
  type Ref,
  Suspense,
  useCallback,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { Select } from "@/select.tsx";
import { WordsBy } from "../../people/WordsBy.tsx";
import {
  pmComplianceAtText,
  pmComplianceGroupLine,
  pmComplianceOfflineText,
  pmComplianceRateText,
  pmComplianceStatusText,
} from "../../pm-compliance-copy.ts";
import { pmDayText } from "../../pms-model.ts";
import { onChoice } from "../../segments.ts";
import { Icon } from "../../shell/Icon.tsx";
import {
  EmptyView,
  LoadFailed,
  LoadFailedPill,
  QuietLine,
  TryAgain,
} from "../../shell/States.tsx";
import { codeOf } from "../../work-orders-model.ts";
import { recordPlace, useRecordReturn } from "../record-place.ts";
import { OverviewPeriodMenu } from "./OverviewPeriodMenu.tsx";
import type { BreakdownPlotProps, TrendPlotProps } from "./OverviewPlots.tsx";
import {
  overviewAgeText,
  overviewBreakdownTitle,
  overviewChangeText,
  overviewComparedText,
  overviewDatesText,
  overviewDaysOpenText,
  overviewDueText,
  overviewFilterChips,
  overviewGroupMark,
  overviewGroupName,
  overviewGroupSpoken,
  overviewLabourText,
  overviewLimitText,
  overviewOpenedDayText,
  overviewOpenedLineText,
  overviewPmChangeText,
  overviewPmText,
  overviewReadingText,
  overviewSharedTarget,
  overviewTrendTitle,
  overviewUnfollowedText,
} from "./overview-copy.ts";
import {
  chooseOverviewOpenedBy,
  clearOverviewFilters,
  nextPmSort,
  type OverviewExport,
  type OverviewOpenedLookup,
  type OverviewPmSort,
  type OverviewPoint,
  type OverviewReading,
  type OverviewRecords,
  type OverviewSort,
  type OverviewSource,
  type OverviewView,
  overviewChosen,
  overviewCycles,
  overviewEarlier,
  overviewGap,
  overviewGroups,
  overviewLead,
  overviewNarrowed,
  overviewOpenedOn,
  overviewOpenRecords,
  overviewSort,
  overviewTrend,
  sortOverview,
  toggleOverviewFilter,
} from "./overview-model.ts";
import type { ReportsOverviewRead } from "./useReportsOverview.ts";
import "../../pm-compliance.css";
import "./reports-overview.css";

const NoPlot = () => null;
const TrendPlot = lazy<FC<TrendPlotProps>>(() =>
  import("./OverviewPlots.tsx")
    .then((plots) => ({ default: plots.OverviewTrendPlot }))
    .catch(() => ({ default: NoPlot })),
);
const BreakdownPlot = lazy<FC<BreakdownPlotProps>>(() =>
  import("./OverviewPlots.tsx")
    .then((plots) => ({ default: plots.OverviewBreakdownPlot }))
    .catch(() => ({ default: NoPlot })),
);

export interface ReportsOverviewProps {
  report: ReportsOverviewRead;
  siteName: string;
  timeZone: string;
  /** The saved layout, or the inspector's draft while it is open. */
  settings?: ReportOverviewSettings;
  /** The switch to the PM compliance and Backlog reports, under the title. */
  views?: ReactNode;
  /** The inspector, beside the report. It draws its own sheet when narrow. */
  inspector?: ReactNode;
  editButton?: Ref<HTMLButtonElement>;
  onOpenViews?: () => void;
  onExport?: (rows: OverviewExport) => void;
  onEdit?: () => void;
  onOpenBacklog?: (view: BacklogView) => void;
  onOpenPmCompliance?: (
    range: PmComplianceRange,
    filters: PmComplianceFilters | undefined,
  ) => void;
  onOpenOrder?: (id: string) => void;
  onOpenWork?: () => void;
}

export function ReportsOverview({
  report,
  siteName,
  timeZone,
  settings = report.settings,
  views,
  inspector,
  editButton,
  onOpenViews,
  onExport,
  onEdit,
  onOpenBacklog,
  onOpenPmCompliance,
  onOpenWork,
  onOpenOrder,
}: ReportsOverviewProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  const page = useRef<HTMLElement>(null);
  const { backlog, layout, online, place, view } = report;

  useRecordReturn(page, heading, place);

  const { dates } = report;
  const { opened } = report;
  const { readings } = report.history;
  const source = useMemo<OverviewSource | null>(
    () =>
      backlog && dates
        ? { backlog, dates, readings, opened, view, timeZone }
        : null,
    [backlog, dates, readings, opened, view, timeZone],
  );
  if (!report.may)
    return (
      <main className="shell-sheet pmc-sheet is-washed">
        <EmptyView
          className="pm-empty"
          title={backlogCopy.accessTitle}
          body={backlogCopy.accessBody}
        />
      </main>
    );

  const today = siteToday(
    backlog ? new Date(backlog.as_of) : new Date(),
    timeZone,
  );
  const rows =
    source && !layout.waiting ? exportRows(source, report, today) : null;
  const openFrom = (record: string, id: string) => {
    place.current = recordPlace(page.current, record);
    onOpenOrder?.(id);
  };

  return (
    <main
      className="shell-sheet pmc-sheet is-washed rov"
      aria-busy={report.loading || report.pm.waiting || report.cycles.waiting}
      ref={page}
    >
      <header className="pmc-head rov-head">
        <div className="pmc-head-titles">
          <h1 className="hum-type-title-page" tabIndex={-1} ref={heading}>
            {t("web.reports-overview.title")}
          </h1>
          <p className="pmc-facts">
            {t("web.reports-overview.facts", {
              site: siteName,
              date: pmDayText(today, undefined, true),
            })}
          </p>
          {views}
        </div>
        <div className="rov-actions">
          {onOpenViews ? (
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={onOpenViews}
            >
              <Bookmark size={15} aria-hidden="true" />
              {t("web.reports-overview.views")}
            </button>
          ) : null}
          {onExport ? (
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={rows === null}
              onClick={() => (rows ? onExport(rows) : undefined)}
            >
              <Icon id="download" size={16} />
              {t("web.reports-overview.export")}
            </button>
          ) : null}
          {onEdit ? (
            <button
              type="button"
              className={`hum-btn${inspector ? " hum-btn--secondary" : ""}`}
              ref={editButton}
              disabled={!layout.loaded}
              aria-expanded={Boolean(inspector)}
              onClick={onEdit}
            >
              <SlidersHorizontal size={16} aria-hidden="true" />
              {t("web.reports-overview.edit")}
            </button>
          ) : null}
        </div>
      </header>
      <div
        className="pmc-body rov-body"
        data-editing={inspector ? "true" : undefined}
      >
        <div className="rov-main">
          {backlog && !online ? (
            <p className="pmc-offline" role="status">
              <Icon id="wifi-off" size={16} />
              {pmComplianceOfflineText(backlog.as_of, timeZone)}
            </p>
          ) : null}
          {backlog && online && report.failed ? (
            <div className="pmc-range-failed wash-card" role="alert">
              <LoadFailedPill />
              <p className="hum-type-row-title">{backlogCopy.loadFailed}</p>
              <p className="hum-type-body">{backlogCopy.errorBody}</p>
              <TryAgain onClick={report.retry} busy={report.loading} />
            </div>
          ) : null}
          {source && !layout.loaded && !layout.waiting ? (
            <div className="rov-notice" role="status">
              <p>
                {online
                  ? t("web.reports-overview.layoutFailed")
                  : t("web.reports-overview.layoutOffline")}
              </p>
              {online ? <TryAgain onClick={layout.reload} /> : null}
            </div>
          ) : null}
          {!source && (report.failed || !online) ? (
            <LoadFailed
              className="wash-card pmc-failed"
              title={backlogCopy.loadFailed}
              body={online ? backlogCopy.errorBody : backlogCopy.offlineNothing}
              offline={!online}
              onRetry={report.retry}
              busy={report.loading}
            />
          ) : (
            <Filters
              source={source}
              report={report}
              settings={settings}
              today={today}
              timeZone={timeZone}
            />
          )}
          {source && report.datesUnsaved ? (
            <div className="rov-notice" role="status">
              <p>
                {report.datesUnsaved === "offline"
                  ? t("web.reports-overview.datesOffline")
                  : t("web.reports-overview.datesNotSaved")}
              </p>
              {report.datesUnsaved === "failed" ? (
                <TryAgain onClick={report.retryDates} />
              ) : null}
            </div>
          ) : null}
          {source && !layout.waiting ? (
            <Overview
              source={source}
              report={report}
              settings={settings}
              onOpenBacklog={onOpenBacklog}
              onOpenPmCompliance={onOpenPmCompliance}
              onOpenWork={onOpenWork}
              onOpenRecord={onOpenOrder ? openFrom : undefined}
            />
          ) : source || (online && !report.failed) ? (
            <OverviewLoading />
          ) : null}
        </div>
        {inspector}
      </div>
    </main>
  );
}

/** The period, what it is compared with and every active filter, in one row. */
function Filters({
  source,
  report: { view, show, chooseDates, layout },
  settings: { period, compare },
  today,
  timeZone,
}: {
  source: OverviewSource | null;
  report: ReportsOverviewRead;
  settings: ReportOverviewSettings;
  today: string;
  timeZone: string;
}) {
  const priority = useRef<HTMLButtonElement>(null);
  const lift = (next: OverviewView) => {
    priority.current?.focus();
    show(next);
  };
  const dates = source && !layout.waiting ? source.dates : null;
  return (
    <div className="rov-filters">
      <OverviewPeriodMenu
        // Saved dates still to come at this site leave the figures on another period.
        period={source?.dates.period ?? period}
        dates={source?.dates.current ?? null}
        today={today}
        onChoose={(chosen) => chooseDates({ period: chosen, compare })}
      />
      <Choice
        label={t("web.reports-overview.comparison")}
        value={compare ? "previous" : ""}
        onChange={(chosen) =>
          chooseDates({ period, compare: chosen === "previous" })
        }
      >
        <option value="previous">
          {t("web.reports-overview.comparePrevious")}
        </option>
        <option value="">{t("web.reports-overview.compareNothing")}</option>
      </Choice>
      <Choice
        label={backlogReportCopy.fields.priority}
        value={view.backlog.filters.priority ?? ""}
        field={priority}
        onChange={(level) =>
          show({
            ...view,
            records: "open",
            backlog: filterBacklog(view.backlog, "priority", level || null),
          })
        }
      >
        <option value="">{backlogReportCopy.all.priority}</option>
        {priorities.map((level) => (
          <option key={level} value={level}>
            {backlogPriorityText(level)}
          </option>
        ))}
      </Choice>
      <OpenedChoice source={source} view={view} onChange={show} />
      {source
        ? overviewFilterChips(view, source.backlog.orders).map(
            ({ key, text, without }) => (
              <button
                key={key}
                type="button"
                className="rov-chip"
                aria-label={t("web.reports-overview.removeFilter", {
                  filter: text,
                })}
                onClick={() => lift(without)}
              >
                <span>{text}</span>
                <Icon id="close" size={14} />
              </button>
            ),
          )
        : null}
      {overviewNarrowed(view) ? (
        <button
          type="button"
          className="rov-text"
          onClick={() => lift(clearOverviewFilters(view))}
        >
          {backlogReportCopy.clearFilters}
        </button>
      ) : null}
      {dates ? (
        <p className="rov-dates" role="status">
          {[
            overviewDatesText(dates),
            compare ? overviewComparedText(dates, timeZone) : null,
          ]
            .filter(Boolean)
            .join(". ")}
        </p>
      ) : null}
    </div>
  );
}

/** Narrows the open work by the days the trend shows. */
export function OpenedChoice({
  source,
  view,
  onChange,
}: {
  source: OverviewSource | null;
  view: OverviewView;
  onChange: (view: OverviewView) => void;
}) {
  const past = (source?.dates.points ?? [])
    .flatMap(({ current }) => (current.at === null ? [] : [current.day]))
    .reverse();
  return (
    <Choice
      label={t("web.reports-overview.opened")}
      value={view.openedBy ?? ""}
      onChange={(day) =>
        onChange({
          ...view,
          records: "open",
          openedBy: day === "" ? null : day,
        })
      }
    >
      <option value="">{t("web.reports-overview.openedAny")}</option>
      {past.map((day) => (
        <option key={day} value={day}>
          {t("web.reports-overview.openedBy", { date: pmDayText(day) })}
        </option>
      ))}
    </Choice>
  );
}

function Bars({ widths }: { widths: readonly string[] }) {
  return widths.map((width, row) => (
    <span key={row} className="hum-skeleton" style={{ width }} />
  ));
}

/** The first load: still bars, each panel at the size it will have. */
function OverviewLoading() {
  return (
    <div className="rov-loading" role="status" aria-busy="true">
      <span className="sr-only">{backlogCopy.loading}</span>
      <div className="rov-readings" aria-hidden="true">
        {[["backlog", "priority", "labour"], ["pm"]].map((figures) => (
          <div key={figures.join()}>
            <div className="rov-caption">
              <Bars widths={["40%"]} />
            </div>
            <div className="rov-stats wash-card">
              {figures.map((figure) => (
                <div key={figure} className="rov-stat">
                  <Bars widths={["56%", "32%", "72%"]} />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="rov-charts" aria-hidden="true">
        <div className="rov-card wash-card">
          <Bars widths={["32%", "48%"]} />
        </div>
        <div className="rov-card wash-card">
          <Bars widths={["56%", "72%"]} />
        </div>
      </div>
      <div className="rov-card wash-card is-records" aria-hidden="true">
        <Bars widths={["32%", "100%", "100%", "100%", "100%", "100%"]} />
      </div>
    </div>
  );
}

type OpenRecord = ((record: string, orderId: string) => void) | undefined;

function Overview({
  source,
  report,
  settings,
  onOpenBacklog,
  onOpenPmCompliance,
  onOpenWork,
  onOpenRecord,
}: {
  source: OverviewSource;
  report: ReportsOverviewRead;
  settings: ReportOverviewSettings;
  onOpenBacklog: ReportsOverviewProps["onOpenBacklog"];
  onOpenPmCompliance: ReportsOverviewProps["onOpenPmCompliance"];
  onOpenWork: ReportsOverviewProps["onOpenWork"];
  onOpenRecord: OpenRecord;
}) {
  const ledger = useRef<HTMLElement>(null);
  const { view, show, online } = report;
  const points = useMemo(() => overviewTrend(source), [source]);
  const apart = overviewPmUnfollowed(view.backlog.filters);
  const showRecords = (next: OverviewView) => {
    show(next);
    requestAnimationFrame(() =>
      ledger.current?.scrollIntoView({
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "auto"
          : "smooth",
        block: "start",
      }),
    );
  };
  const clear = () => {
    ledger.current?.focus({ preventScroll: true });
    show(clearOverviewFilters(view));
  };
  return (
    <>
      <Readings
        source={source}
        report={report}
        withPms={apart.length === 0}
        onClear={clear}
        onShowRecords={showRecords}
      />
      {online && report.pm.failed && apart.length === 0 ? (
        <PmFailed report={report} />
      ) : null}
      <div className="rov-charts">
        <TrendCard
          source={source}
          report={report}
          settings={settings}
          points={points}
          onOpenWork={onOpenWork}
        />
        <BreakdownCard source={source} settings={settings} show={show} />
      </div>
      <Ledger
        source={source}
        report={report}
        section={ledger}
        withPms={apart.length === 0}
        onClear={clear}
        onOpenBacklog={onOpenBacklog}
        onOpenPmCompliance={onOpenPmCompliance}
        onOpenRecord={onOpenRecord}
      />
      {apart.length > 0 ? (
        <Unfiltered
          title={overviewUnfollowedText(apart)}
          source={source}
          report={report}
          onOpenPmCompliance={onOpenPmCompliance}
          onOpenRecord={onOpenRecord}
        />
      ) : null}
    </>
  );
}

function PmFailed({ report }: { report: ReportsOverviewRead }) {
  return (
    <div className="rov-notice" role="alert">
      <p>{t("web.reports-overview.pmFailed")}</p>
      <TryAgain onClick={report.retry} busy={report.pm.busy} />
    </div>
  );
}

/** What the active filters can't narrow, below everything they do. */
function Unfiltered({
  title,
  source,
  report,
  onOpenPmCompliance,
  onOpenRecord,
}: {
  title: string;
  source: OverviewSource;
  report: ReportsOverviewRead;
  onOpenPmCompliance: ReportsOverviewProps["onOpenPmCompliance"];
  onOpenRecord: OpenRecord;
}) {
  const id = useId();
  const { view, show, online, pm } = report;
  const open = view.records === "pm";
  return (
    <section className="rov-apart" aria-labelledby={id}>
      <h2 className="hum-type-title-section" id={id}>
        {title}
      </h2>
      <p className="rov-caption">
        {t("web.reports-overview.pmDates", {
          dates: overviewDatesText(source.dates),
        })}
      </p>
      <div className="rov-stats wash-card" data-figures="1">
        <PmReading
          report={report}
          note={pm.value && overviewPmText(pm.value)}
          expanded={open}
          onClick={() => show({ ...view, records: open ? "open" : "pm" })}
        />
      </div>
      {online && pm.failed ? <PmFailed report={report} /> : null}
      {open ? (
        <div className="rov-ledger wash-card">
          <PmRecordList
            source={source}
            report={report}
            onOpenPmCompliance={onOpenPmCompliance}
            onOpenRecord={onOpenRecord}
          />
        </div>
      ) : null}
    </section>
  );
}

function PmReading({
  report: { pm, online },
  note,
  shared,
  amber,
  expanded,
  onClick,
}: {
  report: ReportsOverviewRead;
  note: string | null;
  shared?: boolean;
  amber?: boolean;
  expanded?: boolean;
  onClick: () => void;
}) {
  const site = pm.value?.site ?? null;
  return (
    <Reading
      icon={<Icon id="status-scheduled" size={16} />}
      label={t("web.reports-overview.pm")}
      value={
        site && site.rate !== null ? pmComplianceRateText(site.rate) : null
      }
      aside={
        site
          ? site.rate === null
            ? pmComplianceGroupLine(site)
            : t("web.reports-overview.pmOnTime", {
                onTime: site.counts.on_time,
                due: site.due,
              })
          : pm.failed || !online
            ? t("web.reports-overview.readFailed")
            : t("web.reports-overview.reading")
      }
      change={overviewPmChangeText(pm)}
      note={note}
      shared={shared}
      missed={
        pm.value !== null &&
        judgePmCompliance(pm.value)?.state === "below_target"
      }
      amber={amber}
      expanded={expanded}
      onClick={onClick}
    />
  );
}

function Readings({
  source,
  report,
  withPms,
  onClear,
  onShowRecords,
}: {
  source: OverviewSource;
  report: ReportsOverviewRead;
  /** Whether PM compliance follows every active filter. */
  withPms: boolean;
  onClear: () => void;
  onShowRecords: (view: OverviewView) => void;
}) {
  const id = useId();
  const { backlog, dates, timeZone, view } = source;
  const { online, show, pm } = report;
  const shown = backlogReport(backlog.orders, view.backlog);
  const judged = judgeBacklogSelection(shown, backlog.limits);
  const any = backlogReport(
    backlog.orders,
    filterBacklog(view.backlog, "priority", null),
  ).orders;
  const top = any.filter((order) => order.priority === 1);
  const judgedPm = pm.value && judgePmCompliance(pm.value);
  const lead = overviewLead(
    shown.orders,
    online && !report.failed ? judged : null,
    withPms && online && !pm.failed && judgedPm ? pm.value : null,
  );
  const targets = {
    count: overviewLimitText("count", shown.orders, judged?.count),
    pm: pm.value && overviewPmText(pm.value),
    hours: overviewLimitText("hours", shown.orders, judged?.hours),
  };
  const target = overviewSharedTarget(
    withPms ? Object.values(targets) : [targets.count, targets.hours],
  );
  const earlier = overviewEarlier(source);
  const targetLine =
    target === null ? null : (
      <p className="rov-stats-note" aria-hidden="true">
        {target}
      </p>
    );
  return (
    <div className="rov-readings" data-alone={withPms ? undefined : "true"}>
      <section aria-labelledby={`${id}-now`}>
        <h2 className="rov-caption" id={`${id}-now`}>
          {t("web.reports-overview.nowAt", {
            at: pmComplianceAtText(backlog.as_of, timeZone),
          })}
        </h2>
        <div className="rov-stats wash-card">
          <Reading
            icon={<Layers size={16} aria-hidden="true" />}
            label={t("web.reports-overview.backlog")}
            value={String(shown.orders.length)}
            aside={earlier && overviewChangeText(shown.orders.length, earlier)}
            note={targets.count}
            shared={target !== null}
            missed={judged?.count.state === "off_target"}
            amber={lead === "count"}
            onClick={onClear}
          />
          <Reading
            icon={<Icon id="flag" size={16} />}
            label={t("web.reports-overview.topPriority", { priority: 1 })}
            value={String(top.length)}
            aside={t("web.reports-overview.ofOpen", {
              count: any.length,
            })}
            note={t("web.reports-overview.labourOf", {
              hours: backlogHoursText(top),
            })}
            pressed={view.backlog.filters.priority === "1"}
            onClick={() => show(toggleOverviewFilter(view, "priority", "1"))}
          />
          <Reading
            icon={<Icon id="clock" size={16} />}
            label={t("web.reports-overview.labour")}
            value={backlogHoursText(shown.orders)}
            plain={
              shown.orders.length > 0 &&
              labourTotal(shown.orders).missing === shown.orders.length
            }
            aside={overviewLabourText(shown.orders)}
            note={targets.hours}
            shared={target !== null}
            missed={judged?.hours.state === "off_target"}
            amber={lead === "hours"}
            onClick={() =>
              onShowRecords({
                ...view,
                records: "open",
                openedSort: null,
                backlog: {
                  ...view.backlog,
                  sort: { field: "labour", direction: "desc" },
                },
              })
            }
          />
          {targetLine}
        </div>
      </section>
      {withPms ? (
        <section aria-labelledby={`${id}-period`}>
          <h2 className="rov-caption" id={`${id}-period`}>
            {t("web.reports-overview.pmDates", {
              dates: overviewDatesText(dates),
            })}
          </h2>
          <div className="rov-stats wash-card" data-figures="1">
            <PmReading
              report={report}
              note={targets.pm}
              shared={target !== null}
              amber={lead === "pm"}
              onClick={() => onShowRecords({ ...view, records: "pm" })}
            />
            {targetLine}
          </div>
        </section>
      ) : null}
    </div>
  );
}

function Reading({
  icon,
  label,
  value,
  plain = false,
  aside,
  change = null,
  note,
  shared = false,
  missed = false,
  amber = false,
  pressed,
  expanded,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  value: string | null;
  /** Words in place of a figure, drawn as text. */
  plain?: boolean;
  aside: string | null;
  change?: string | null;
  note: string | null;
  /** The panel says it once for every figure; the note is only read out. */
  shared?: boolean;
  missed?: boolean;
  amber?: boolean;
  pressed?: boolean;
  expanded?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="rov-stat"
      aria-pressed={pressed}
      aria-expanded={expanded}
      onClick={onClick}
    >
      <span className="rov-stat-label">
        {icon}
        {label}
      </span>{" "}
      <span className="rov-stat-value" data-plain={plain || undefined}>
        {value === null ? null : <strong>{value}</strong>}{" "}
        {aside === null ? null : <small>{aside}</small>}{" "}
        {change === null ? null : <small>{change}</small>}
      </span>{" "}
      {note === null ? null : (
        <span
          className={`rov-stat-note${amber ? " is-amber" : ""}${shared ? " sr-only" : ""}`}
        >
          {missed ? <Icon id="warning" size={14} /> : null}
          {note}
        </span>
      )}
    </button>
  );
}

/** One quiet choice in a report's filter row. */
export function Choice({
  label,
  value,
  field,
  onChange,
  children,
}: {
  label: string;
  value: string;
  field?: Ref<HTMLButtonElement>;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <span className="rov-select">
      <Select
        className="hum-input"
        aria-label={label}
        value={value}
        ref={field}
        onChange={(event) => onChange(event.target.value)}
      >
        {children}
      </Select>
    </span>
  );
}

function TrendCard({
  source,
  report,
  settings,
  points,
  onOpenWork,
}: {
  source: OverviewSource;
  report: ReportsOverviewRead;
  settings: ReportOverviewSettings;
  points: OverviewPoint[];
  onOpenWork: ReportsOverviewProps["onOpenWork"];
}) {
  const title = useId();
  const { view, backlog } = source;
  const { scope } = backlogReport(backlog.orders, view.backlog);
  const limit =
    settings.limit && scope === "site" ? backlog.limits.count : null;
  const { from, to } = source.dates.current;
  const dates = { from: pmDayText(from), to: pmDayText(to) };
  const { show } = report;
  const select = useCallback(
    (day: string) => show(chooseOverviewOpenedBy(view, day)),
    [show, view],
  );
  // Charts and tables are most of the page's work, so they wait for a real change.
  const plot = useMemo(
    () => (
      <TrendPlot
        points={points}
        settings={settings}
        limit={limit}
        selected={view.openedBy}
        onSelect={select}
      />
    ),
    [points, settings, limit, view.openedBy, select],
  );
  const table = useMemo(
    () => (
      <TrendTable
        points={points}
        settings={settings}
        selected={view.openedBy}
        onSelect={select}
      />
    ),
    [points, settings, view.openedBy, select],
  );
  return (
    <section
      className="rov-card wash-card"
      aria-labelledby={title}
      data-mark={settings.style === "bars" ? "columns" : undefined}
    >
      <header className="rov-card-head">
        <div>
          <h2 className="hum-type-title-section" id={title}>
            {overviewTrendTitle(settings)}
          </h2>
          <p>
            {scope === "site"
              ? t("web.reports-overview.trendFacts", dates)
              : t("web.reports-overview.trendFactsFiltered", dates)}
          </p>
        </div>
        <ul className="rov-legend">
          <li>
            <i className="rov-key" />
            {t("web.reports-overview.current")}
          </li>
          {settings.compare ? (
            <li>
              <i className="rov-key is-previous" />
              {t("web.reports-overview.previousPeriod")}
            </li>
          ) : null}
          {limit === null ? null : (
            <li>
              <i className="rov-key is-limit" />
              {t("web.reports-overview.limitKey", { limit })}
            </li>
          )}
        </ul>
      </header>
      <div className="rov-plot" data-height={settings.height}>
        <Suspense fallback={null}>{plot}</Suspense>
      </div>
      {table}
      <HistoryNote source={source} report={report} compare={settings.compare} />
      {onOpenWork ? (
        <ReportLink label={t("web.workReport.open")} onClick={onOpenWork} />
      ) : null}
    </section>
  );
}

/** The trend's exact figures, newest first. */
export function TrendTable({
  points,
  settings,
  selected,
  onSelect,
}: Pick<TrendPlotProps, "points" | "settings" | "selected"> & {
  onSelect: (day: string) => void;
}) {
  const figure = (reading: OverviewReading) =>
    reading.kind === "count" ? "is-number" : "is-number is-words";
  return (
    <table className="chart-figures">
      <caption className="sr-only">{overviewTrendTitle(settings)}</caption>
      <thead>
        <tr>
          <th scope="col">{t("web.reports-overview.date")}</th>
          <th scope="col" className="is-number">
            {t("web.reports-overview.current")}
          </th>
          {settings.compare ? (
            <th scope="col" className="is-number">
              {t("web.reports-overview.previousPeriod")}
            </th>
          ) : null}
        </tr>
      </thead>
      <tbody>
        {points.toReversed().map(({ current, previous }) => (
          <tr key={current.day}>
            <th scope="row">
              {current.now ? (
                t("web.reports-overview.nowOn", {
                  date: pmDayText(current.day),
                })
              ) : (
                <button
                  type="button"
                  aria-pressed={selected === current.day}
                  onClick={() => onSelect(current.day)}
                >
                  {pmDayText(current.day)}
                </button>
              )}
            </th>
            <td className={figure(current.reading)}>
              {overviewReadingText(current.reading)}
            </td>
            {settings.compare ? (
              previous ? (
                <td className={figure(previous.reading)}>
                  <small>{pmDayText(previous.day)}</small>{" "}
                  {overviewReadingText(previous.reading)}
                </td>
              ) : (
                <td className="is-number is-words">
                  {t("web.reports-overview.noMatchingDay")}
                </td>
              )
            ) : null}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function HistoryNote({
  source,
  report: { history, online },
  compare,
}: {
  source: OverviewSource;
  report: ReportsOverviewRead;
  compare: boolean;
}) {
  if (history.busy)
    return (
      <p className="rov-note" role="status">
        {t("web.reports-overview.historyLoading")}
      </p>
    );
  if (online && history.failed)
    return (
      <div className="rov-notice" role="alert">
        <p>{t("web.reports-overview.historyFailed")}</p>
        <TryAgain onClick={history.reload} />
      </div>
    );
  if (
    !online &&
    overviewTrend(source).some(
      ({ current, previous }) =>
        current.reading.kind === "unread" ||
        (compare && previous?.reading.kind === "unread"),
    )
  )
    return (
      <p className="rov-note">{t("web.reports-overview.historyOffline")}</p>
    );
  const gap = overviewGap(source, compare);
  if (!gap) return null;
  return (
    <p className="rov-note">
      {gap.recordedFrom
        ? t("web.reports-overview.historyStart", {
            date: pmDayText(gap.recordedFrom, undefined, true),
          })
        : t("web.reports-overview.historyGaps")}
    </p>
  );
}

function BreakdownCard({
  source,
  settings: { by, compare },
  show,
}: {
  source: OverviewSource;
  settings: ReportOverviewSettings;
  show: (view: OverviewView) => void;
}) {
  const title = useId();
  const { view } = source;
  const groups = useMemo(() => overviewGroups(source, by), [source, by]);
  const chosen = overviewChosen(view, by);
  const before = overviewEarlier(source)?.day;
  const compared =
    compare &&
    before !== undefined &&
    groups.some((group) => group.before !== null);
  const now = pmComplianceAtText(source.backlog.as_of, source.timeZone);
  const date = pmDayText(
    siteToday(new Date(source.backlog.as_of), source.timeZone),
  );
  const rows = useMemo(
    () =>
      groups.map((group) => ({
        key: group.id ?? "none",
        group,
        name: overviewGroupName(by, group),
        selectable:
          group.id !== null && (group.orders.length > 0 || group.id === chosen),
      })),
    [groups, by, chosen],
  );
  const choose = useCallback(
    (id: string) => show(toggleOverviewFilter(view, by, id)),
    [show, view, by],
  );
  const plot = useMemo(
    () => (
      <BreakdownPlot
        rows={rows.map(({ key, group, selectable }) => ({
          key,
          name: overviewGroupMark(by, group),
          count: group.orders.length,
          before: group.before,
          chosen: chosen === key,
          selectable,
        }))}
        compare={compared}
        onSelect={choose}
      />
    ),
    [rows, by, chosen, compared, choose],
  );
  return (
    <section
      className="rov-card wash-card"
      aria-labelledby={title}
      data-mark="columns"
    >
      <header className="rov-card-head">
        <div>
          <h2 className="hum-type-title-section" id={title}>
            {overviewBreakdownTitle(by)}
          </h2>
          <p>
            {compared
              ? t("web.reports-overview.nowCompared", {
                  at: now,
                  before: pmDayText(before),
                })
              : t("web.reports-overview.nowAt", { at: now })}
          </p>
        </div>
        {compared ? (
          <ul className="rov-legend">
            <li>
              <i className="rov-key is-previous" />
              {pmDayText(before)}
            </li>
            <li>
              <i className="rov-key" />
              {date}
            </li>
          </ul>
        ) : null}
      </header>
      <div className="rov-plot">
        <Suspense fallback={null}>{plot}</Suspense>
      </div>
      <ul className="rov-groups" onKeyDown={moveBetweenGroups}>
        {rows.map(({ key, group, name, selectable }) => {
          const body = (
            <>
              <span>{name}</span>
              <b>{group.orders.length}</b>
              <small>{backlogHoursText(group.orders)}</small>
            </>
          );
          return (
            <li key={key}>
              {selectable ? (
                <button
                  type="button"
                  className="rov-group"
                  aria-label={overviewGroupSpoken(
                    name,
                    { ...group, before: compared ? group.before : null },
                    before ?? "",
                  )}
                  aria-pressed={chosen === key}
                  onClick={() => choose(key)}
                >
                  {body}
                </button>
              ) : (
                <div className="rov-group">{body}</div>
              )}
            </li>
          );
        })}
      </ul>
      {by === "assignee" ? (
        <p className="rov-note">{t("web.reports-overview.sharedWork")}</p>
      ) : null}
    </section>
  );
}

const STEPS: Partial<Record<string, number>> = {
  ArrowRight: 1,
  ArrowDown: 1,
  ArrowLeft: -1,
  ArrowUp: -1,
};

function moveBetweenGroups(event: KeyboardEvent<HTMLUListElement>) {
  const step = STEPS[event.key];
  if (!step) return;
  const groups = [...event.currentTarget.querySelectorAll("button")];
  const at = groups.findIndex((group) => group === document.activeElement);
  event.preventDefault();
  groups[at + step]?.focus();
}

function Ledger({
  source,
  report,
  section,
  withPms,
  onClear,
  onOpenBacklog,
  onOpenPmCompliance,
  onOpenRecord,
}: {
  source: OverviewSource;
  report: ReportsOverviewRead;
  section: Ref<HTMLElement>;
  withPms: boolean;
  onClear: () => void;
  onOpenBacklog: ReportsOverviewProps["onOpenBacklog"];
  onOpenPmCompliance: ReportsOverviewProps["onOpenPmCompliance"];
  onOpenRecord: OpenRecord;
}) {
  const { view } = source;
  const { show } = report;
  const { orders, undated } = useMemo(
    () => overviewOpenRecords(source),
    [source],
  );
  const filtered = overviewNarrowed(view);
  const due = report.pm.value?.site.due;
  const open = !withPms || view.records === "open";
  const openName = t("web.reports-overview.openTab", { count: orders.length });
  // The shell makes a new way to open a record each time it draws.
  const opening = useRef(onOpenRecord);
  useLayoutEffect(() => {
    opening.current = onOpenRecord;
  }, [onOpenRecord]);
  const opens = onOpenRecord !== undefined;
  const table = useMemo(() => {
    const order = overviewSort(view);
    return (
      <OrdersTable
        orders={orders}
        openedOn={overviewOpenedOn(source)}
        sort={order}
        onSort={(field) => show(sortOverview(view, order, field))}
        onOpen={
          opens ? (record, id) => opening.current?.(record, id) : undefined
        }
      />
    );
  }, [orders, source, view, show, opens]);
  return (
    <section
      className="rov-ledger wash-card"
      aria-label={t("web.reports-overview.records")}
      tabIndex={-1}
      ref={section}
    >
      <div className="rov-ledger-head">
        {withPms ? (
          <SegmentedControl
            aria-label={t("web.reports-overview.records")}
            selectedKeys={[view.records]}
            onSelectionChange={onChoice((records: OverviewRecords) =>
              show({ ...view, records }),
            )}
          >
            <SegmentedControlItem id="open">{openName}</SegmentedControlItem>
            <SegmentedControlItem id="pm">
              {due === undefined
                ? t("web.reports-overview.pmTabPlain")
                : t("web.reports-overview.pmTab", { count: due })}
            </SegmentedControlItem>
          </SegmentedControl>
        ) : (
          <h2 className="hum-type-title-section">{openName}</h2>
        )}
      </div>
      {open ? (
        <>
          <RecordsNote source={source} undated={undated} />
          {orders.length > 0 ? (
            <>
              {table}
              <footer className="rov-foot">
                <span>{backlogCountText({ orders })}</span>
                <b>
                  {t("web.reports-overview.total", {
                    hours: backlogHoursText(orders),
                  })}
                </b>
              </footer>
            </>
          ) : isBacklogClear({
              scope: filtered ? "subset" : "site",
              orders,
            }) ? (
            <div className="rov-empty">
              <QuietLine text={backlogCopy.clear} />
            </div>
          ) : (
            <div className="rov-empty">
              <EmptyView
                title={backlogReportCopy.noMatches}
                body={backlogReportCopy.noMatchesBody}
                actions={
                  <button
                    type="button"
                    className="hum-btn hum-btn--secondary"
                    onClick={onClear}
                  >
                    {backlogReportCopy.clearFilters}
                  </button>
                }
              />
            </div>
          )}
          {onOpenBacklog ? (
            <ReportLink
              label={t("web.reports-overview.openBacklogReport")}
              onClick={() => onOpenBacklog(view.backlog)}
            />
          ) : null}
        </>
      ) : (
        <PmRecordList
          source={source}
          report={report}
          onOpenPmCompliance={onOpenPmCompliance}
          onOpenRecord={onOpenRecord}
        />
      )}
    </section>
  );
}

function PmRecordList({
  source: { dates, timeZone },
  report,
  onOpenPmCompliance,
  onOpenRecord,
}: {
  source: OverviewSource;
  report: ReportsOverviewRead;
  onOpenPmCompliance: ReportsOverviewProps["onOpenPmCompliance"];
  onOpenRecord: OpenRecord;
}) {
  return (
    <>
      <PmRecords report={report} timeZone={timeZone} onOpen={onOpenRecord} />
      {onOpenPmCompliance ? (
        <ReportLink
          label={t("web.reports-overview.openPmReport")}
          onClick={() =>
            onOpenPmCompliance(overviewPmReportRange(dates), report.pmFilters)
          }
        />
      ) : null}
    </>
  );
}

function RecordsNote({
  source,
  undated,
}: {
  source: OverviewSource;
  undated: number;
}) {
  const { view, backlog } = source;
  const { assignee } = view.backlog.filters;
  const person = backlog.orders
    .flatMap((order) => order.assigned)
    .find(({ id }) => id === assignee);
  const notes = [
    view.openedBy !== null
      ? t("web.reports-overview.openedNote", {
          date: pmDayText(view.openedBy),
        })
      : null,
    undated > 0 ? t("web.reports-overview.undated", { count: undated }) : null,
    view.age !== null
      ? t("web.reports-overview.ageNote", { age: overviewAgeText(view.age) })
      : null,
    person
      ? t("web.reports-overview.assigneeNote", { name: person.name })
      : null,
  ].filter((note): note is string => note !== null);
  return (
    <p className="rov-note is-ledger" role="status">
      {notes.join(" ")}
    </p>
  );
}

function ReportLink({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}) {
  return (
    <button type="button" className="rov-link" onClick={onClick}>
      {label}
      <Icon id="chevron-right" size={14} />
    </button>
  );
}

function SortHead<Field extends string>({
  field,
  label,
  sort,
  className,
  onSort,
}: {
  field: Field;
  label: string;
  sort: { readonly field: Field; readonly direction: "asc" | "desc" };
  className?: string;
  onSort: (field: Field) => void;
}) {
  const active = sort.field === field;
  const up = sort.direction === "asc";
  return (
    <th
      scope="col"
      className={className}
      aria-sort={active ? (up ? "ascending" : "descending") : undefined}
    >
      <button
        type="button"
        className="rov-sort"
        data-active={active || undefined}
        onClick={() => onSort(field)}
      >
        {label}
        <Icon id={active && up ? "arrow-up" : "arrow-down"} size={13} />
      </button>
    </th>
  );
}

function RecordTitle({
  title,
  onOpen,
}: {
  title: string;
  onOpen: (() => void) | undefined;
}) {
  return onOpen ? (
    <button type="button" className="rov-title" onClick={onOpen}>
      {title}
    </button>
  ) : (
    <span className="rov-title">{title}</span>
  );
}

export function OrdersTable({
  orders,
  openedOn,
  sort,
  onSort,
  onOpen,
}: {
  orders: readonly BacklogOrder[];
  openedOn: OverviewOpenedLookup;
  sort: OverviewSort;
  onSort: (field: OverviewSort["field"]) => void;
  onOpen: OpenRecord;
}) {
  const head = { sort, onSort };
  return (
    <table className="rov-table">
      <caption className="sr-only">{backlogCopy.orders}</caption>
      <thead>
        <tr>
          <SortHead
            {...head}
            field="workOrder"
            label={backlogReportCopy.workOrder}
          />
          <SortHead
            {...head}
            field="priority"
            label={backlogReportCopy.fields.priority}
            className="rov-wide"
          />
          <SortHead
            {...head}
            field="assignee"
            label={backlogReportCopy.fields.assignee}
            className="rov-wide"
          />
          <SortHead
            {...head}
            field="status"
            label={backlogReportCopy.status}
            className="rov-wide"
          />
          <SortHead
            {...head}
            field="opened"
            label={t("web.reports-overview.opened")}
            className="rov-wide"
          />
          <SortHead
            {...head}
            field="labour"
            label={t("web.reports-overview.labourColumn")}
            className="rov-num"
          />
        </tr>
      </thead>
      <tbody>
        {orders.map((order) => {
          const [priority, assignee, status] = backlogOrderCells(order, [
            "priority",
            "assignee",
            "status",
          ]).map(({ text }) => text);
          const opened = openedOn(order.id);
          const daysOpen = opened ? overviewDaysOpenText(opened) : null;
          return (
            <tr
              key={order.id}
              data-record={order.id}
              className={onOpen ? "is-open" : undefined}
            >
              <th scope="row">
                <div className="rov-order">
                  <span className="hum-tag-id">{codeOf(order)}</span>
                  <div>
                    <RecordTitle
                      title={order.title}
                      onOpen={
                        onOpen ? () => onOpen(order.id, order.id) : undefined
                      }
                    />
                    <WordsBy by={order.title_by} />
                    {order.asset ? (
                      <span className="rov-sub">
                        {backlogAssetText(order.asset)}
                      </span>
                    ) : null}
                    <span className="rov-sub rov-compact">
                      {[priority, assignee, status].filter(Boolean).join(", ")}
                      <span className="rov-opened">
                        , {overviewOpenedLineText(opened)}
                      </span>
                      {daysOpen ? `, ${daysOpen}` : null}
                    </span>
                  </div>
                </div>
              </th>
              <td className="rov-wide">{priority}</td>
              <td className="rov-wide">{assignee}</td>
              <td className="rov-wide">{status}</td>
              <td className="rov-wide">
                {overviewOpenedDayText(opened)}
                {daysOpen ? <span className="rov-sub">{daysOpen}</span> : null}
              </td>
              <td className="rov-num">{labourEstimateText(order)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function PmRecords({
  report,
  timeZone,
  onOpen,
}: {
  report: ReportsOverviewRead;
  timeZone: string;
  onOpen: OpenRecord;
}) {
  const { cycles, online, view, show } = report;
  if (!cycles.value) {
    if (online && cycles.failed)
      return (
        <div className="rov-notice is-ledger" role="alert">
          <p>{t("web.reports-overview.cyclesFailed")}</p>
          <TryAgain onClick={cycles.reload} busy={cycles.busy} />
        </div>
      );
    return (
      <p className="rov-note is-ledger" role="status">
        {online
          ? t("web.reports-overview.cyclesLoading")
          : t("web.reports-overview.cyclesOffline")}
      </p>
    );
  }
  const rows = overviewCycles(cycles.value.cycles, view.pmSort);
  return (
    <>
      {online && cycles.failed ? (
        <div className="rov-notice is-ledger" role="alert">
          <p>{t("web.reports-overview.cyclesFailed")}</p>
          <TryAgain onClick={cycles.reload} busy={cycles.busy} />
        </div>
      ) : null}
      {rows.length > 0 ? (
        <>
          <CyclesTable
            cycles={rows}
            sort={view.pmSort}
            timeZone={timeZone}
            onSort={(field) =>
              show({ ...view, pmSort: nextPmSort(view.pmSort, field) })
            }
            onOpen={onOpen}
          />
          <footer className="rov-foot">
            <span>
              {t("web.reports-overview.cycles", { count: rows.length })}
            </span>
          </footer>
        </>
      ) : (
        <p className="rov-note is-ledger">
          {pmComplianceGroupLine({
            due: 0,
            left_out: 0,
            counts: { on_time: 0 },
          })}
        </p>
      )}
    </>
  );
}

function CyclesTable({
  cycles,
  sort,
  timeZone,
  onSort,
  onOpen,
}: {
  cycles: readonly PmComplianceCycle[];
  sort: OverviewPmSort;
  timeZone: string;
  onSort: (field: OverviewPmSort["field"]) => void;
  onOpen: OpenRecord;
}) {
  const head = { sort, onSort };
  return (
    <table className="rov-table is-cycles">
      <caption className="sr-only">
        {t("web.reports-overview.pmTabPlain")}
      </caption>
      <thead>
        <tr>
          <SortHead
            {...head}
            field="pm"
            label={t("web.pm-compliance.col.pm")}
          />
          <SortHead
            {...head}
            field="due"
            label={t("web.reports-overview.due")}
          />
          <SortHead
            {...head}
            field="result"
            label={t("web.reports-overview.result")}
          />
        </tr>
      </thead>
      <tbody>
        {cycles.map((cycle) => {
          const id = pmComplianceCycleId(cycle);
          const order = cycle.work_order;
          const open = onOpen && order ? () => onOpen(id, order.id) : undefined;
          return (
            <tr
              key={id}
              data-record={id}
              className={open ? "is-open" : undefined}
            >
              <th scope="row">
                <RecordTitle title={cycle.pm.name} onOpen={open} />
                <span className="rov-sub">{backlogAssetText(cycle.asset)}</span>
              </th>
              <td>{overviewDueText(cycle)}</td>
              <td className={cycle.outcome === "on_time" ? "" : "is-strong"}>
                {pmComplianceStatusText(
                  pmComplianceCycleLine(cycle).status,
                  timeZone,
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function exportRows(
  source: OverviewSource,
  { cycles }: ReportsOverviewRead,
  day: string,
): OverviewExport | null {
  const { view } = source;
  if (
    view.records === "open" ||
    overviewPmUnfollowed(view.backlog.filters).length > 0
  )
    return {
      records: "open",
      orders: overviewOpenRecords(source).orders,
      openedOn: overviewOpenedOn(source),
      day,
    };
  return cycles.value
    ? {
        records: "pm",
        cycles: overviewCycles(cycles.value.cycles, view.pmSort),
        day,
      }
    : null;
}
