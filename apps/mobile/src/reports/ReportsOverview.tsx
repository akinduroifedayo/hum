import {
  type Backlog,
  type BacklogFilterField,
  type BacklogFilters,
  type BacklogMeasure,
  type BacklogOrder,
  type BacklogView,
  backlogChoices,
  backlogChoiceText,
  backlogCopy,
  backlogCountText,
  backlogFilterFields,
  backlogHoursText,
  backlogLabourText,
  backlogMissingText,
  backlogOrderFacts,
  backlogPriorityText,
  backlogRefreshedText,
  backlogReportCopy,
  backlogSelectionDefinition,
  backlogSortFields,
  backlogTargetLine,
  backlogTargetText,
  clearBacklogFilters,
  creditedWords,
  filterBacklog,
  judgeBacklogSelection,
  judgePmCompliance,
  measureBacklogBy,
  openingPmComplianceView,
  type PmComplianceAnswer,
  pmComplianceCycleId,
  pmComplianceCycleLine,
  spokenText,
} from "@hum/session";
import { iconSize, phoneSizes, spacing } from "@hum/tokens";
import {
  Fragment,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { StyleSheet, View } from "react-native";
import {
  InfoRow,
  OptionSheet,
  Section,
  Segments,
  SkeletonRows,
  TextAction,
} from "../asset-types/ui";
import { Chip } from "../audit/ui";
import { newDeviceId } from "../auth/device-id.ts";
import { Note } from "../auth/ui";
import type { BacklogStore } from "../backlog/store.ts";
import type { BacklogViewsApi } from "../backlog/views-api.ts";
import {
  complianceCopy,
  cycleMeta,
  cyclesText,
  datesText,
  dayText,
  rateText,
  stateText,
  statusText,
  targetText,
} from "../pm-compliance/copy.ts";
import {
  LoadFailed,
  OfflineLines,
  useComplianceStore,
} from "../pm-compliance/PmComplianceScreens";
import type { ComplianceStore, Slot } from "../pm-compliance/store.ts";
import type { ComplianceViewsApi } from "../pm-compliance/views-api.ts";
import { usePad } from "../pms/PmPages";
import { ActionButton } from "../shell/action-button";
import { Icon } from "../shell/icons";
import { largeTextScale, touchTarget } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { Panel } from "../work-orders/blocks";
import { codeOf } from "../work-orders/model.ts";
import { ArrangeSheet } from "./ArrangeSheet";
import { exportsPms, overviewReport } from "./export-report.ts";
import type { ExportStore } from "./export-store.ts";
import type { ReportLibraryApi } from "./library-api.ts";
import {
  averageText,
  changeText,
  comparedText,
  daysOpenText,
  exportEndText,
  exportOptions,
  filterText,
  labourText,
  measureText,
  ofOpenText,
  overviewCopy,
  pmChangeText,
  pmCountText,
  priorityText,
  removeText,
  sectionNames,
  showAllText,
  sinceText,
  sortFieldText,
  sortText,
  stepText,
  trendRangeText,
  weeksText,
} from "./overview-copy.ts";
import {
  daysOpen,
  matchingOrders,
  measuredValue,
  narrowRecords,
  type OverviewPeriod,
  type OverviewSection,
  overviewLead,
  overviewPeriod,
  overviewWeeks,
  type PriorityPair,
  pmDueCycles,
  pmFiltersOf,
  pmIgnores,
  pmScopeOf,
  priorityPairs,
  type Reading,
  readingOf,
  readingsFor,
  readingsShown,
  type TrendMoment,
  trendPoints,
} from "./overview-model.ts";
import { type OverviewStore, openingOverviewView } from "./overview-store.ts";
import { ReportLibrarySection } from "./ReportLibrarySection";
import { FilterChips, NothingRow, ReportFigure } from "./ReportParts";
import { TrendChart, TrendFigures } from "./TrendChart";
import { ViewsSheet, type ViewsSheetProps } from "./ViewsSheet";

export interface ReportsOverviewProps {
  overview: OverviewStore;
  backlog: BacklogStore;
  /** Null when the person can't read PM compliance here. */
  compliance: ComplianceStore | null;
  views: BacklogViewsApi;
  pmViews: ComplianceViewsApi;
  pins: ViewsSheetProps["pins"];
  library?: ReportLibraryApi;
  exporter: ExportStore;
  timeZone: string;
  online: boolean;
  covered: boolean;
  /** The work orders this phone holds. */
  openable: ReadonlySet<string> | null;
  /** What changed in Backlog, under the trend. */
  change?: ReactNode;
  onOpenOrder: (id: string) => void;
  onOpenBacklog: () => void;
  onOpenCompliance: () => void;
  onOpenComplianceView: ViewsSheetProps["onOpenCompliance"];
  onHomeChanged: () => void;
  onOpenPm: ((id: string) => void) | null;
  /** Opens a published custom report from the library. */
  onOpenReport?: (report: string) => void;
  onLost: (error: "signed_out" | "session_ended") => void;
}

type Sheet = "views" | "export" | "arrange" | "sort" | BacklogFilterField;

/** Reports on the phone: the overview itself, under the tab's own title. */
export function ReportsOverview(props: ReportsOverviewProps) {
  const { overview, backlog, compliance, exporter, timeZone, online, covered } =
    props;
  useComplianceStore(overview);
  useComplianceStore(exporter);
  useComplianceStore(backlog);
  useComplianceStore(compliance);
  const { colors, platform } = useShell();
  const pad = usePad();
  const { weeks, compare } = overview.view();
  const period = overviewPeriod(weeks, new Date(overview.now()), timeZone);
  const wanted = readingsShown(
    period,
    compare,
    !overview.arrangement().hidden.includes("trend"),
  ).join(" ");
  const { asset, location } = backlog.view().filters;
  const asks = online && !covered;

  useEffect(() => {
    if (asks) void backlog.load();
  }, [backlog, asks]);
  const { saved, status } = backlog.read();
  const refused = status === "gone";
  useEffect(() => {
    if (asks && !refused) overview.want(wanted ? wanted.split(" ") : []);
  }, [overview, asks, refused, wanted]);
  // Under another page or gone, the report stops the requests it had running.
  useEffect(() => {
    if (!asks) return;
    return () => overview.want([]);
  }, [overview, asks]);
  const { from, to } = period;
  useEffect(() => {
    if (!asks || !compliance) return;
    const filters = pmFiltersOf({
      asset,
      location,
      priority: null,
      assignee: null,
    });
    void compliance.loadSummary({ kind: "dates", from, to }, filters);
  }, [compliance, asks, from, to, asset, location]);

  const gone = overview.gone();
  useEffect(() => {
    if (refused) overview.forget();
  }, [overview, refused]);
  useEffect(() => {
    if (gone) void backlog.load(true);
  }, [backlog, gone]);
  useEffect(() => {
    if (refused || gone) exporter.cancel();
  }, [exporter, refused, gone]);

  const failed = online && status === "failed";
  if (refused || gone)
    return (
      <View style={pad}>
        <Note
          tone="redline"
          icon="alert"
          title={backlogCopy.accessTitle}
          body={backlogCopy.accessBody}
        />
      </View>
    );
  return (
    <>
      <View style={pad}>
        <HumText type="body" color={colors.textSecondary}>
          {dayText(period.to)}
        </HumText>
      </View>
      {!online && saved ? (
        <View style={pad}>
          <OfflineLines savedAt={saved.savedAt} timeZone={timeZone} />
        </View>
      ) : null}
      {(failed && !(platform === "android" && saved)) || (!online && !saved) ? (
        <View style={pad}>
          <LoadFailed
            title={backlogCopy.loadFailed}
            body={online ? backlogCopy.errorBody : backlogCopy.offlineNothing}
            onRetry={online ? () => void backlog.load() : undefined}
          />
        </View>
      ) : null}
      {saved ? (
        <Report {...props} live={saved.value} period={period} />
      ) : online && !failed ? (
        <SkeletonRows rows={5} />
      ) : null}
    </>
  );
}

/** An export's progress, its file or why there is none. */
function ExportStatus({
  exporter,
  covered,
}: {
  exporter: ExportStore;
  covered: boolean;
}) {
  const { colors } = useShell();
  const pad = usePad();
  const state = exporter.state();
  const { kind } = state;
  // The share sheet opens itself only for someone who watched the export run.
  const watched = useRef(false);
  useEffect(() => {
    if (kind === "running") watched.current = true;
    else if (kind !== "ready") watched.current = false;
    else if (watched.current && !covered) {
      watched.current = false;
      void exporter.share();
    }
  }, [exporter, kind, covered]);
  const end = exportEndText(kind);
  if (end !== null && kind !== "ready")
    return (
      <View style={pad}>
        <Note
          tone="redline"
          icon="alert"
          body={end}
          close={{
            label: overviewCopy.exportDismiss,
            onPress: exporter.cancel,
          }}
        />
      </View>
    );
  return (
    <View style={pad}>
      <View style={styles.progress} accessibilityLiveRegion="polite">
        <HumText
          type="body"
          color={colors.textPrimary}
          style={styles.progressText}
        >
          {state.kind === "running" ? stepText(state.step) : end}
        </HumText>
        {kind === "ready" ? (
          <TextAction
            label={overviewCopy.exportShare}
            onPress={() => void exporter.share()}
          />
        ) : null}
        <TextAction
          label={
            kind === "ready"
              ? overviewCopy.exportDismiss
              : overviewCopy.exportCancel
          }
          onPress={exporter.cancel}
        />
      </View>
    </View>
  );
}

function Report({
  overview,
  backlog,
  compliance: complianceStore,
  views,
  pmViews,
  pins,
  library,
  exporter,
  timeZone,
  online,
  covered,
  openable,
  change,
  onOpenOrder,
  onOpenBacklog,
  onOpenCompliance,
  onOpenComplianceView,
  onHomeChanged,
  onOpenPm,
  onOpenReport,
  onLost,
  live,
  period,
}: ReportsOverviewProps & { live: Backlog; period: OverviewPeriod }) {
  const { colors } = useShell();
  const pad = usePad();
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const shown = overview.view();
  const view = backlog.view();
  const { filters, measure } = view;
  const pm =
    complianceStore?.summary(
      { kind: "dates", from: period.from, to: period.to },
      pmFiltersOf(filters),
    ) ?? null;
  // Hum can refuse PM compliance to someone who still reads Backlog.
  const compliance = pm?.status === "gone" ? null : complianceStore;
  const filtered = backlogFilterFields.some((field) => filters[field] !== null);
  const scope = filtered ? "subset" : "site";
  const orders = matchingOrders(live.orders, view);
  const limit = filtered ? null : live.limits[measure];
  const withPms = compliance !== null && exportsPms(filters);
  const mounted = useRef(true);
  const access = useRef({ online, withPms });
  access.current = { online, withPms };
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!online && (sheet === "views" || sheet === "export")) setSheet(null);
  }, [online, sheet]);
  const mayExport = () =>
    mounted.current &&
    access.current.online &&
    backlog.read().status !== "gone" &&
    !overview.gone();

  const readAt = ({ at }: TrendMoment): Reading => {
    const reading: Reading =
      at === null
        ? { state: "known", orders: live.orders }
        : readingOf(overview.reading(at), online);
    return reading.state === "known"
      ? { state: "known", orders: matchingOrders(reading.orders, view) }
      : reading;
  };
  const start = period.current[0];
  const startReading: Reading = start ? readAt(start) : { state: "missing" };
  const startOrders =
    startReading.state === "known" ? startReading.orders : null;
  const amountOf = (each: readonly BacklogOrder[]) =>
    measuredValue(each, measure);

  const show = (next: BacklogView) => backlog.show(next);
  const sections: Record<OverviewSection, () => ReactNode> = {
    measures: () => (
      <View style={[pad, styles.measures]}>
        <Measures
          orders={orders}
          live={live}
          scope={scope}
          start={shown.compare ? startReading : null}
          pm={compliance ? pm : null}
          pmPartial={pmIgnores(filters)}
          online={online}
          onOpenBacklog={onOpenBacklog}
          onOpenCompliance={() =>
            onOpenComplianceView({
              ...openingPmComplianceView,
              range: { kind: "dates", from: period.from, to: period.to },
              filters: pmFiltersOf(filters) ?? openingPmComplianceView.filters,
            })
          }
        />
        {shown.compare && start ? (
          <HumText type="meta" color={colors.textSecondary}>
            {comparedText(start.day)}
          </HumText>
        ) : null}
      </View>
    ),
    trend: () => {
      const current = trendPoints(period.current, readAt, amountOf);
      const previous = shown.compare
        ? trendPoints(period.previous, readAt, amountOf)
        : null;
      const points = [...current, ...(previous ?? [])];
      const found = current.findIndex(({ day }) => day === shown.day);
      const picked = found < 0 ? current.length - 1 : found;
      const point = current[picked];
      const missing = points.some(({ state }) => state === "missing");
      const lost = points.some(({ state }) => state === "failed");
      return (
        <>
          <Section
            title={sectionNames.trend}
            note={trendRangeText(start?.day ?? period.from, period.to)}
            foot={[
              overviewCopy.trendBasis,
              ...(missing ? [overviewCopy.trendGaps] : []),
              ...(filtered ? [backlogReportCopy.targetSubset] : []),
            ].join(" ")}
          >
            <View>
              <View style={styles.measure}>
                <Segments
                  label={backlogCopy.measure}
                  choices={[
                    { value: "count", label: backlogCopy.measureCount },
                    { value: "hours", label: backlogCopy.measureHours },
                  ]}
                  value={measure}
                  onChange={(next: BacklogMeasure) =>
                    show(measureBacklogBy(view, next))
                  }
                  stackLarge
                />
              </View>
              <TrendChart
                current={current}
                previous={previous}
                weeks={shown.weeks}
                limit={limit}
                measure={measure}
                picked={picked}
                onPick={(index) =>
                  overview.show({ day: current[index]?.day ?? null })
                }
              />
              {point && point.at !== null && point.state === "known" ? (
                <View style={styles.cardAction}>
                  <TextAction
                    label={overviewCopy.openThen}
                    onPress={() =>
                      overview.show({
                        since: point.at,
                        tab: "work",
                        all: false,
                      })
                    }
                  />
                </View>
              ) : null}
            </View>
            {lost && online ? (
              <InfoRow
                label={overviewCopy.trendFailed}
                detail={complianceCopy.tryAgain}
                onPress={() =>
                  overview.want(readingsFor(period, shown.compare))
                }
              />
            ) : null}
            <TrendFigures
              current={current}
              previous={previous}
              measure={measure}
              picked={picked}
              onOpen={({ at }) =>
                overview.show({ since: at, tab: "work", all: false })
              }
            />
          </Section>
          {change}
        </>
      );
    },
    priority: () => {
      const pairs = priorityPairs(orders, shown.compare ? startOrders : null);
      const max = Math.max(
        1,
        ...pairs.flatMap((pair) => [
          amountOf(pair.orders) ?? 0,
          pair.before ? (amountOf(pair.before) ?? 0) : 0,
        ]),
      );
      return (
        <Section
          title={sectionNames.priority}
          note={shown.compare && start ? comparedText(start.day) : undefined}
        >
          {pairs.map((pair) => (
            <PriorityRow
              key={pair.priority}
              pair={pair}
              day={start?.day ?? period.from}
              max={max}
              measure={measure}
              open={shown.priority === pair.priority}
              onToggle={() =>
                overview.show({
                  priority:
                    shown.priority === pair.priority ? null : pair.priority,
                  tab: "work",
                  all: false,
                })
              }
            />
          ))}
        </Section>
      );
    },
    records: () => {
      const since = period.current.find(
        ({ at }) => at !== null && at === shown.since,
      );
      const then = since ? readAt(since) : null;
      const rows = narrowRecords(
        orders,
        shown.priority,
        then?.state === "known" ? then.orders : null,
      );
      return (
        <>
          {compliance ? (
            <View style={pad}>
              <Segments
                label={sectionNames.records}
                choices={[
                  { value: "work", label: overviewCopy.openWork },
                  { value: "pms", label: overviewCopy.pmsDue },
                ]}
                value={shown.tab}
                onChange={(next: "work" | "pms") =>
                  overview.show({ tab: next, all: false })
                }
                stackLarge
              />
            </View>
          ) : null}
          {compliance && shown.tab === "pms" ? (
            <PmRecords
              store={compliance}
              period={period}
              filters={filters}
              timeZone={timeZone}
              online={online}
              covered={covered}
              all={shown.all}
              onAll={(all) => overview.show({ all })}
              onOpenPm={onOpenPm}
              onOpenCompliance={onOpenCompliance}
            />
          ) : (
            <>
              <View style={[pad, styles.chips]}>
                <Chip
                  label={filterText(overviewCopy.sort, sortText(view.sort))}
                  chosen={false}
                  menu
                  wrap
                  onPress={() => setSheet("sort")}
                />
                {shown.priority === null ? null : (
                  <RemoveChip
                    name={backlogPriorityText(shown.priority)}
                    onRemove={() => overview.show({ priority: null })}
                  />
                )}
                {since && then?.state === "known" ? (
                  <RemoveChip
                    name={sinceText(since.day)}
                    onRemove={() => overview.show({ since: null })}
                  />
                ) : null}
              </View>
              <WorkRecords
                rows={rows}
                now={overview.now()}
                timeZone={timeZone}
                clear={live.orders.length === 0}
                all={shown.all}
                openable={openable}
                foot={[
                  backlogSelectionDefinition(live, scope),
                  backlogRefreshedText(live, timeZone),
                ].join(" ")}
                onAll={(all) => overview.show({ all })}
                onReset={() => {
                  show(clearBacklogFilters(view));
                  overview.show({ priority: null, since: null });
                }}
                onOpenOrder={onOpenOrder}
                onOpenBacklog={onOpenBacklog}
              />
            </>
          )}
        </>
      );
    },
  };

  const choices = backlogChoices(live.orders, filters);
  const arrangement = overview.arrangement();
  const field = backlogFilterFields.find((each) => each === sheet);
  const every = "";
  const fields: readonly BacklogFilterField[] = [
    "priority",
    ...backlogFilterFields.filter((each) => each !== "priority"),
  ];
  const chips = fields.map((each) => {
    const chosen = choices[each].find(({ id }) => id === filters[each]);
    return {
      key: each,
      label: chosen
        ? filterText(backlogReportCopy.fields[each], backlogChoiceText(chosen))
        : backlogReportCopy.all[each],
      chosen: chosen !== undefined,
      onPress: () => setSheet(each),
    };
  });
  return (
    <>
      <View style={[pad, styles.actions]}>
        {online ? (
          <ActionButton
            tone="secondary"
            size="list"
            label={overviewCopy.views}
            style={styles.action}
            onPress={() => setSheet("views")}
          />
        ) : null}
        {online && exporter.state().kind !== "running" ? (
          <ActionButton
            tone="secondary"
            size="list"
            label={overviewCopy.exportCsv}
            style={styles.action}
            onPress={() => setSheet("export")}
          />
        ) : null}
        <ActionButton
          size="list"
          icon="sliders"
          label={overviewCopy.edit}
          style={styles.action}
          onPress={() => setSheet("arrange")}
        />
      </View>
      {exporter.state().kind === "idle" ? null : (
        <ExportStatus exporter={exporter} covered={covered} />
      )}
      <View style={[pad, styles.controls]}>
        <Segments
          label={overviewCopy.period}
          choices={overviewWeeks.map((value) => ({
            value,
            label: weeksText(value),
          }))}
          value={shown.weeks}
          onChange={(weeks) =>
            overview.show({
              weeks,
              day: openingOverviewView.day,
              since: openingOverviewView.since,
            })
          }
          stackLarge
        />
        <FilterChips
          chips={chips}
          clear={
            filtered
              ? {
                  label: backlogReportCopy.clearFilters,
                  onPress: () => show(clearBacklogFilters(view)),
                }
              : null
          }
        />
      </View>
      {arrangement.order
        .filter((id) => !arrangement.hidden.includes(id))
        .map((id) => (
          <Fragment key={id}>{sections[id]()}</Fragment>
        ))}
      {field ? (
        <OptionSheet
          title={backlogReportCopy.fields[field]}
          selected={filters[field] ?? every}
          options={[
            { id: every, label: backlogReportCopy.all[field] },
            ...choices[field].map((choice) => ({
              id: choice.id,
              label: backlogChoiceText(choice),
              detail: choice.detail,
            })),
          ]}
          onPick={(id) => {
            show(filterBacklog(view, field, id === every ? null : id));
            setSheet(null);
          }}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {sheet === "sort" ? (
        <OptionSheet
          title={overviewCopy.sort}
          selected={view.sort.field}
          options={backlogSortFields.map((id) => ({
            id,
            label: sortFieldText(id),
            detail: id === view.sort.field ? sortText(view.sort) : undefined,
          }))}
          onPick={(id) => {
            const by = backlogSortFields.find((each) => each === id);
            if (by)
              show({
                ...view,
                sort: {
                  field: by,
                  direction:
                    by === view.sort.field && view.sort.direction === "asc"
                      ? "desc"
                      : "asc",
                },
              });
            setSheet(null);
          }}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {online && sheet === "export" ? (
        <OptionSheet
          title={overviewCopy.exportTitle}
          options={exportOptions(withPms)}
          onPick={(id) => {
            const format = id === "detail_csv" ? "detail_csv" : "summary_csv";
            setSheet(null);
            if (!mayExport()) return;
            void exporter.start(
              overviewReport({
                name: overviewCopy.name,
                filters,
                period,
                pms: access.current.withPms,
                newId: newDeviceId,
              }),
              format,
              `hum-report-${format === "detail_csv" ? "records" : "summary"}-${period.to}.csv`,
            );
          }}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {sheet === "arrange" ? (
        <ArrangeSheet
          arrangement={arrangement}
          weeks={shown.weeks}
          compare={shown.compare}
          onCompare={(compare) => overview.show({ compare })}
          onChange={overview.arrange}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {online && sheet === "views" ? (
        <ViewsSheet
          api={views}
          pmViews={compliance ? pmViews : null}
          pins={pins}
          view={view}
          library={
            library && onOpenReport ? (
              <ReportLibrarySection
                api={library}
                onOpen={(report) => {
                  setSheet(null);
                  onOpenReport(report);
                }}
                onLost={onLost}
              />
            ) : undefined
          }
          onOpen={show}
          onOpenCompliance={onOpenComplianceView}
          onHomeChanged={onHomeChanged}
          onClose={() => setSheet(null)}
          onLost={onLost}
        />
      ) : null}
    </>
  );
}

function Measures({
  orders,
  live,
  scope,
  start,
  pm,
  pmPartial,
  online,
  onOpenBacklog,
  onOpenCompliance,
}: {
  orders: readonly BacklogOrder[];
  live: Backlog;
  scope: "site" | "subset";
  /** Null while nothing is compared. */
  start: Reading | null;
  pm: Slot<PmComplianceAnswer> | null;
  pmPartial: boolean;
  online: boolean;
  onOpenBacklog: () => void;
  onOpenCompliance: () => void;
}) {
  const { colors, fontScale } = useShell();
  const judgement = judgeBacklogSelection({ scope, orders }, live.limits);
  const answer = pm?.saved?.value ?? null;
  const lead = overviewLead(judgement && live, answer);
  const target = (measure: BacklogMeasure): MeasureState => {
    if (!judgement)
      return { text: backlogReportCopy.targetSubset, amber: false };
    const line = backlogTargetLine(measure, judgement[measure]);
    return { text: backlogTargetText(line), amber: lead === measure };
  };
  const change = (measure: BacklogMeasure) =>
    start ? changeText(orders, start, measure) : undefined;
  const urgent = orders.filter((order) => order.priority === 1);
  const labour = labourText(measuredValue(urgent, "hours"));
  const average = averageText(orders);
  const noHours = measuredValue(orders, "hours") === null;
  const judged = answer && judgePmCompliance(answer);
  const pmState = judged ? stateText(judged.state) : null;
  const cells = [
    <Measure
      key="backlog"
      label={overviewCopy.openBacklog}
      value={measureText(orders.length, "count")}
      note={change("count")}
      lines={[]}
      state={target("count")}
      onPress={onOpenBacklog}
    />,
    <Measure
      key="priority"
      label={overviewCopy.topPriority}
      value={measureText(urgent.length, "count")}
      note={ofOpenText(orders.length)}
      lines={labour ? [labour] : []}
    />,
    pm ? (
      <Measure
        key="pm"
        label={complianceCopy.title}
        value={
          !answer
            ? pm.status === "failed" || !online
              ? overviewCopy.pmFailed
              : overviewCopy.loading
            : answer.site.rate === null
              ? complianceCopy.nothingDue
              : rateText(answer.site.rate)
        }
        plain={!answer || answer.site.rate === null}
        note={
          answer && answer.site.rate !== null ? pmCountText(answer) : undefined
        }
        lines={
          answer
            ? [
                ...(start ? [pmChangeText(answer)] : []),
                ...(pmPartial ? [overviewCopy.pmIgnores] : []),
              ]
            : []
        }
        state={
          answer
            ? judged
              ? {
                  text: [
                    judged.target === null ? null : targetText(judged.target),
                    pmState,
                  ]
                    .filter((part) => part !== null)
                    .join(" · "),
                  amber: lead === "pm",
                }
              : { text: backlogReportCopy.targetSubset, amber: false }
            : undefined
        }
        onPress={onOpenCompliance}
      />
    ) : null,
    <Measure
      key="labour"
      label={overviewCopy.labour}
      value={backlogHoursText(orders)}
      plain={noHours}
      note={noHours ? undefined : change("hours")}
      lines={[...(average ? [average] : []), backlogMissingText(orders)]}
      state={target("hours")}
    />,
  ].filter((cell) => cell !== null);
  const across = fontScale >= largeTextScale ? 1 : 2;
  return (
    <Panel>
      {cells
        .filter((_, at) => at % across === 0)
        .map((cell, row) => (
          <View key={cell.key} style={styles.cells}>
            {cells.slice(row * across, (row + 1) * across).map((each, at) => (
              <Fragment key={each.key}>
                {at > 0 ? (
                  <View
                    style={[
                      styles.beside,
                      { backgroundColor: colors.hairline },
                    ]}
                  />
                ) : null}
                {each}
              </Fragment>
            ))}
          </View>
        ))}
    </Panel>
  );
}

interface MeasureState {
  text: string;
  amber: boolean;
}

function Measure({
  label,
  value,
  note,
  lines,
  state,
  plain = false,
  onPress,
}: {
  label: string;
  value: string;
  /** What it is of, or how it changed. */
  note?: string;
  lines: readonly string[];
  state?: MeasureState;
  /** Words in place of a number. */
  plain?: boolean;
  onPress?: () => void;
}) {
  const { colors, type } = useShell();
  const spoken = [label, value, note, ...lines, state?.text]
    .filter(Boolean)
    .join(", ");
  const quiet = (words: string) => (
    <HumText
      key={words}
      type="body"
      text={type.rowMeta}
      color={colors.textSecondary}
    >
      {words}
    </HumText>
  );
  const body = (
    <>
      {quiet(label)}
      <ReportFigure value={value} words={plain} />
      {note ? (
        <HumText type="body" text={type.rowMeta} color={colors.textPrimary}>
          {note}
        </HumText>
      ) : null}
      {lines.map(quiet)}
      {state?.text ? (
        state.amber ? (
          <View style={styles.state}>
            <Icon
              name="warning"
              size={iconSize.small}
              color={colors.amberText}
            />
            <HumText
              type="body"
              text={type.rowMeta}
              color={colors.amberText}
              style={styles.shrink}
            >
              {state.text}
            </HumText>
          </View>
        ) : (
          quiet(state.text)
        )
      ) : null}
    </>
  );
  return onPress ? (
    <Press
      label={spoken}
      onPress={onPress}
      style={styles.cell}
      pressedStyle={{ backgroundColor: colors.surfaceElevated }}
    >
      {body}
    </Press>
  ) : (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={spokenText(spoken)}
      style={styles.cell}
    >
      {body}
    </View>
  );
}

function PriorityRow({
  pair,
  day,
  max,
  measure,
  open,
  onToggle,
}: {
  pair: PriorityPair;
  day: string;
  max: number;
  measure: BacklogMeasure;
  open: boolean;
  onToggle: () => void;
}) {
  const { colors, type, platform } = useShell();
  const now = measuredValue(pair.orders, measure);
  const before = pair.before && measuredValue(pair.before, measure);
  const priority = backlogPriorityText(pair.priority);
  const nowText = measureText(now, measure);
  const beforeText = pair.before ? measureText(before, measure) : null;
  const row = [styles.bar, { minHeight: touchTarget[platform].size }];
  const spoken = priorityText(
    priority,
    nowText,
    beforeText === null ? null : { day, value: beforeText },
  );
  const width = (value: number) =>
    `${Math.max(1, Math.round((100 * value) / max))}%` as const;
  const body = (
    <>
      <View style={styles.barText}>
        {/* The chosen group's line, held as room while it isn't chosen. */}
        <View
          style={[
            styles.barName,
            { borderBottomColor: open ? colors.dataSeries1 : "transparent" },
          ]}
        >
          <HumText
            type="body"
            text={type.fact}
            color={colors.textPrimary}
            style={open && styles.chosen}
          >
            {priority}
          </HumText>
        </View>
        <HumText
          type="body"
          text={type.fact}
          tabular
          color={colors.textPrimary}
          style={styles.shrink}
        >
          {filterText(overviewCopy.now, nowText)}
        </HumText>
      </View>
      {beforeText === null ? null : (
        <HumText
          type="body"
          text={type.rowMeta}
          tabular
          color={colors.textSecondary}
        >
          {filterText(dayText(day), beforeText)}
        </HumText>
      )}
      {before ? (
        <View
          style={[
            styles.mark,
            { width: width(before), backgroundColor: colors.dataLastPeriod },
          ]}
        />
      ) : null}
      {now ? (
        <View
          style={[
            styles.mark,
            { width: width(now), backgroundColor: colors.dataSeries1 },
          ]}
        />
      ) : null}
    </>
  );
  return pair.orders.length > 0 || open ? (
    <Press
      label={spoken}
      state={{ selected: open }}
      onPress={onToggle}
      style={row}
      pressedStyle={{ backgroundColor: colors.surfaceElevated }}
    >
      {body}
    </Press>
  ) : (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={spokenText(spoken)}
      style={row}
    >
      {body}
    </View>
  );
}

function shownRows<T>(rows: readonly T[], all: boolean): readonly T[] {
  return all ? rows : rows.slice(0, 10);
}

function WorkRecords({
  rows,
  now,
  timeZone,
  clear,
  all,
  openable,
  foot,
  onAll,
  onReset,
  onOpenOrder,
  onOpenBacklog,
}: {
  rows: readonly BacklogOrder[];
  now: number;
  timeZone: string;
  /** The whole site has no Backlog. */
  clear: boolean;
  all: boolean;
  openable: ReadonlySet<string> | null;
  foot: string;
  onAll: (all: boolean) => void;
  onReset: () => void;
  onOpenOrder: (id: string) => void;
  onOpenBacklog: () => void;
}) {
  if (rows.length === 0)
    return (
      <Section title={overviewCopy.openWork}>
        {clear ? (
          <NothingRow text={backlogCopy.clear} />
        ) : (
          <NothingRow
            text={backlogReportCopy.noMatches}
            action={{ label: backlogReportCopy.clearFilters, onPress: onReset }}
          />
        )}
      </Section>
    );
  return (
    <Section
      title={overviewCopy.openWork}
      action={{ label: overviewCopy.fullBacklog, onPress: onOpenBacklog }}
      foot={foot}
    >
      {shownRows(rows, all).map((order) => {
        const opens = openable?.has(order.id) ?? false;
        const days = daysOpen(order, new Date(now), timeZone);
        const facts = [
          codeOf(order),
          ...(days === null ? [] : [daysOpenText(days)]),
          ...backlogOrderFacts(order),
        ];
        return (
          <InfoRow
            key={order.id}
            plain={!opens}
            label={order.title}
            by={order.title_by}
            detail={facts.join(" · ")}
            spoken={[creditedWords(order.title, order.title_by), ...facts].join(
              ", ",
            )}
            onPress={opens ? () => onOpenOrder(order.id) : undefined}
          />
        );
      })}
      <InfoRow
        plain
        label={backlogCountText({ orders: rows })}
        detail={backlogLabourText(rows)}
      />
      {rows.length > shownRows(rows, false).length ? (
        <TextAction
          label={all ? overviewCopy.showFewer : showAllText(rows.length)}
          onPress={() => onAll(!all)}
        />
      ) : null}
    </Section>
  );
}

function PmRecords({
  store,
  period: { from, to },
  filters,
  timeZone,
  online,
  covered,
  all,
  onAll,
  onOpenPm,
  onOpenCompliance,
}: {
  store: ComplianceStore;
  period: OverviewPeriod;
  filters: BacklogFilters;
  timeZone: string;
  online: boolean;
  covered: boolean;
  all: boolean;
  onAll: (all: boolean) => void;
  onOpenPm: ((id: string) => void) | null;
  onOpenCompliance: () => void;
}) {
  const pad = usePad();
  const { asset, location } = filters;
  const [attempt, setAttempt] = useState(0);
  const asks = online && !covered;
  const check = useMemo(
    () => ({ store, asks, from, to, asset, location, attempt }),
    [store, asks, from, to, asset, location, attempt],
  );
  const [answered, setAnswered] = useState<typeof check | null>(null);
  // The rows wait until Hum answers again. Meanwhile the list stays as long as
  // it was, so the way back from a PM keeps its place on the page.
  const left = useRef({ rows: 5, height: 0 });
  useEffect(() => {
    if (!check.asks) return;
    const { store, from, to, asset, location } = check;
    const range = { kind: "dates", from, to } as const;
    const kept = { asset, location, priority: null, assignee: null };
    let current = true;
    void Promise.all([
      store.loadSummary(range, pmFiltersOf(kept)),
      store.loadCycles(range, pmScopeOf(kept)),
    ]).then(() => {
      if (current) setAnswered(check);
    });
    return () => {
      current = false;
    };
  }, [check]);

  const range = { kind: "dates", from, to } as const;
  const summary = store.summary(range, pmFiltersOf(filters));
  const cycles = store.cycles(range, pmScopeOf(filters));
  if (summary.status === "gone" || cycles.status === "gone")
    return (
      <View style={pad}>
        <Note
          tone="redline"
          icon="alert"
          title={complianceCopy.accessTitle}
          body={complianceCopy.accessBody}
        />
      </View>
    );
  if (online && answered !== check)
    return (
      <View style={[styles.headed, { minHeight: left.current.height }]}>
        <Section title={overviewCopy.pmsDue} />
        <SkeletonRows rows={left.current.rows} />
      </View>
    );
  const rows =
    summary.saved && cycles.saved
      ? pmDueCycles(cycles.saved.value, summary.saved.value, filters)
      : null;
  const failed =
    online && (summary.status === "failed" || cycles.status === "failed");
  const failure =
    failed || !rows ? (
      <LoadFailed
        inside
        title={complianceCopy.cyclesFailed}
        body={
          online
            ? complianceCopy.cyclesFailedBody
            : complianceCopy.cyclesOffline
        }
        onRetry={online ? () => setAttempt((n) => n + 1) : undefined}
      />
    ) : null;
  if (!rows) return <Section title={overviewCopy.pmsDue}>{failure}</Section>;
  const basis = [
    datesText(from, to),
    ...(pmIgnores(filters) ? [overviewCopy.pmIgnores] : []),
  ].join(" · ");
  const drawn = shownRows(rows, all);
  return (
    <>
      {!online && cycles.saved ? (
        <View style={pad}>
          <OfflineLines savedAt={cycles.saved.savedAt} timeZone={timeZone} />
        </View>
      ) : null}
      <View
        onLayout={({ nativeEvent }) => {
          left.current = {
            rows: Math.max(5, drawn.length),
            height: nativeEvent.layout.height,
          };
        }}
      >
        <Section
          title={overviewCopy.pmsDue}
          action={{ label: overviewCopy.fullPms, onPress: onOpenCompliance }}
          foot={cycles.saved?.value.definition.metric}
        >
          {failure}
          {drawn.map((row) => (
            <InfoRow
              key={pmComplianceCycleId(row)}
              plain={!onOpenPm}
              label={row.pm.name}
              detail={[
                statusText(pmComplianceCycleLine(row).status, timeZone),
                ...cycleMeta(row),
              ].join(" · ")}
              onPress={onOpenPm ? () => onOpenPm(row.pm.id) : undefined}
            />
          ))}
          <InfoRow
            plain
            label={
              rows.length === 0
                ? complianceCopy.nothingDue
                : cyclesText(rows.length)
            }
            detail={basis}
          />
          {rows.length > shownRows(rows, false).length ? (
            <TextAction
              label={all ? overviewCopy.showFewer : showAllText(rows.length)}
              onPress={() => onAll(!all)}
            />
          ) : null}
        </Section>
      </View>
    </>
  );
}

/** What narrows the list from the page itself. A tap takes it off. */
function RemoveChip({
  name,
  onRemove,
}: {
  name: string;
  onRemove: () => void;
}) {
  return (
    <Chip
      label={removeText(name)}
      shown={name}
      icon="close"
      chosen
      wrap
      onPress={onRemove}
    />
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  // The three share one line at normal text on the narrowest phone.
  action: { flexGrow: 1, paddingHorizontal: spacing.sm },
  controls: { gap: spacing.sm },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  progress: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.sm,
  },
  progressText: { flexGrow: 1, flexShrink: 1 },
  measures: { gap: spacing.sm },
  cardAction: { flexDirection: "row", paddingHorizontal: spacing.sm },
  cells: { flexDirection: "row" },
  beside: { width: 1 },
  cell: {
    flex: 1,
    paddingHorizontal: spacing.lg,
    paddingVertical: phoneSizes.row.paddingVertical,
  },
  shrink: { flexShrink: 1 },
  state: { flexDirection: "row", alignItems: "center", gap: spacing.unit },
  measure: { paddingHorizontal: spacing.lg, paddingTop: spacing.md },
  headed: { gap: spacing.sm },
  bar: {
    justifyContent: "center",
    gap: spacing.unit,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  barText: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  barName: { borderBottomWidth: 2 },
  chosen: { fontWeight: "600" },
  mark: { height: 8 },
});
