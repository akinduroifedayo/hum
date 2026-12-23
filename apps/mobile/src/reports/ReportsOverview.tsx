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
import { radius, spacing } from "@hum/tokens";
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
  SearchEmpty,
  Section,
  Segments,
  SkeletonRows,
  TextAction,
} from "../asset-types/ui";
import { newDeviceId } from "../auth/device-id.ts";
import { Note } from "../auth/ui";
import type { BacklogStore } from "../backlog/store.ts";
import type { BacklogViewsApi } from "../backlog/views-api.ts";
import { chartCard } from "../charts/plot.ts";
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
import { buttonLook } from "../primitives.ts";
import { Icon, type IconName } from "../shell/icons";
import { largeTextScale, touchTarget } from "../shell/layout.ts";
import { QuietLine } from "../shell/parts";
import { HumText, NextLook, Press, useShell } from "../shell/ui";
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
  return (
    <NextLook>
      <Overview {...props} />
    </NextLook>
  );
}

function Overview(props: ReportsOverviewProps) {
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
  const { colors, look } = useShell();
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
          <Card
            title={sectionNames.trend}
            detail={trendRangeText(start?.day ?? period.from, period.to)}
            foot={[
              overviewCopy.trendBasis,
              ...(missing ? [overviewCopy.trendGaps] : []),
              ...(filtered ? [backlogReportCopy.targetSubset] : []),
            ].join(" ")}
          >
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
                    overview.show({ since: point.at, tab: "work", all: false })
                  }
                />
              </View>
            ) : null}
            {lost && online ? (
              <InfoRow
                label={overviewCopy.trendFailed}
                detail={complianceCopy.tryAgain}
                onPress={() =>
                  overview.want(readingsFor(period, shown.compare))
                }
              />
            ) : null}
            {look === "next" ? (
              <TrendFigures
                current={current}
                previous={previous}
                measure={measure}
                onOpen={({ at }) =>
                  overview.show({ since: at, tab: "work", all: false })
                }
              />
            ) : null}
          </Card>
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
        <Card
          title={sectionNames.priority}
          detail={shown.compare && start ? comparedText(start.day) : undefined}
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
        </Card>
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
                  onPress={() => setSheet("sort")}
                />
                {shown.priority === null ? null : (
                  <Chip
                    remove
                    label={backlogPriorityText(shown.priority)}
                    onPress={() => overview.show({ priority: null })}
                  />
                )}
                {since && then?.state === "known" ? (
                  <Chip
                    remove
                    label={sinceText(since.day)}
                    onPress={() => overview.show({ since: null })}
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
  const filterChip = (each: BacklogFilterField, wide = false) => {
    const chosen = choices[each].find(({ id }) => id === filters[each]);
    return (
      <Chip
        key={each}
        wide={wide}
        on={chosen !== undefined}
        label={
          chosen
            ? filterText(
                backlogReportCopy.fields[each],
                backlogChoiceText(chosen),
              )
            : backlogReportCopy.all[each]
        }
        onPress={() => setSheet(each)}
      />
    );
  };
  return (
    <>
      <View style={[pad, styles.actions]}>
        {online ? (
          <Action
            label={overviewCopy.views}
            onPress={() => setSheet("views")}
          />
        ) : null}
        {online && exporter.state().kind !== "running" ? (
          <Action
            label={overviewCopy.exportCsv}
            onPress={() => setSheet("export")}
          />
        ) : null}
        <Action
          primary
          icon="sliders"
          label={overviewCopy.edit}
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
        {filterChip("priority", true)}
        <View style={styles.chips}>
          {backlogFilterFields
            .filter((each) => each !== "priority")
            .map((each) => filterChip(each))}
          {filtered ? (
            <TextAction
              label={backlogReportCopy.clearFilters}
              onPress={() => show(clearBacklogFilters(view))}
            />
          ) : null}
        </View>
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
  const { colors } = useShell();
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
  return (
    <View
      style={[
        styles.card,
        styles.grid,
        { backgroundColor: colors.surface, borderColor: colors.hairline },
      ]}
    >
      <Measure
        at={0}
        icon="layers"
        tint={colors.focus}
        label={overviewCopy.openBacklog}
        value={measureText(orders.length, "count")}
        note={change("count")}
        lines={[]}
        state={target("count")}
        onPress={onOpenBacklog}
      />
      <Measure
        at={1}
        icon="flag"
        tint={colors.redlineText}
        label={overviewCopy.topPriority}
        value={measureText(urgent.length, "count")}
        note={ofOpenText(orders.length)}
        lines={labour ? [labour] : []}
      />
      {pm ? (
        <Measure
          at={2}
          icon="calendar"
          tint={colors.clearText}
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
            answer && answer.site.rate !== null
              ? pmCountText(answer)
              : undefined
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
      ) : null}
      <Measure
        at={pm ? 3 : 2}
        wide={!pm}
        icon="clock"
        tint={colors.focus}
        label={overviewCopy.labour}
        value={backlogHoursText(orders)}
        plain={noHours}
        note={noHours ? undefined : change("hours")}
        lines={[...(average ? [average] : []), backlogMissingText(orders)]}
        state={target("hours")}
      />
    </View>
  );
}

interface MeasureState {
  text: string;
  amber: boolean;
}

function Measure({
  at,
  wide = false,
  icon,
  tint,
  label,
  value,
  note,
  lines,
  state,
  plain = false,
  onPress,
}: {
  /** Its place in the two-column card, which sets the lines around it. */
  at: number;
  wide?: boolean;
  icon: IconName;
  tint: string;
  label: string;
  value: string;
  /** A few words beside the number. */
  note?: string;
  lines: readonly string[];
  state?: MeasureState;
  /** Words in place of a number. */
  plain?: boolean;
  onPress?: () => void;
}) {
  const { colors, fontScale } = useShell();
  const large = fontScale >= largeTextScale;
  const cell = [
    styles.cell,
    { borderColor: colors.hairline },
    at >= (large ? 1 : 2) && styles.cellBelow,
    !large && at % 2 === 1 && styles.cellBeside,
    (large || wide) && styles.cellWide,
  ];
  const spoken = [label, value, note, ...lines, state?.text]
    .filter(Boolean)
    .join(", ");
  const body = (
    <>
      <View style={styles.cellHead}>
        <Icon name={icon} size={16} color={tint} />
        <HumText
          type="meta"
          color={colors.textSecondary}
          style={styles.cellLabel}
        >
          {label}
        </HumText>
      </View>
      <View style={styles.reading}>
        <HumText
          type={plain ? "row-title" : "title-page"}
          color={colors.textPrimary}
          style={styles.number}
        >
          {value}
        </HumText>
        {note ? (
          <HumText
            type="meta"
            color={colors.textPrimary}
            style={styles.cellLabel}
          >
            {note}
          </HumText>
        ) : null}
      </View>
      {lines.map((line) => (
        <HumText key={line} type="meta" color={colors.textSecondary}>
          {line}
        </HumText>
      ))}
      {state?.text ? (
        <View style={styles.state}>
          {state.amber ? (
            <Icon name="warning" size={14} color={colors.amberText} />
          ) : null}
          <HumText
            type="meta"
            color={state.amber ? colors.amberText : colors.textSecondary}
            style={styles.cellLabel}
          >
            {state.text}
          </HumText>
        </View>
      ) : null}
    </>
  );
  return onPress ? (
    <Press label={spoken} onPress={onPress} style={cell}>
      {body}
    </Press>
  ) : (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={spokenText(spoken)}
      style={cell}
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
  const { colors, platform, look } = useShell();
  const mark = look === "next" ? styles.square : styles.mark;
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
        <HumText type="body-large" color={colors.textPrimary}>
          {priority}
        </HumText>
        <HumText type="body" color={colors.textPrimary} style={styles.barValue}>
          {filterText(overviewCopy.now, nowText)}
        </HumText>
      </View>
      {beforeText === null ? null : (
        <HumText type="meta" color={colors.textSecondary}>
          {filterText(dayText(day), beforeText)}
        </HumText>
      )}
      {before ? (
        <View
          style={[
            mark,
            { width: width(before), backgroundColor: colors.dataLastPeriod },
          ]}
        />
      ) : null}
      {now ? (
        <View
          style={[
            mark,
            {
              width: width(now),
              backgroundColor:
                look === "next" ? colors.dataSeries1 : colors.focus,
            },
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
      style={[row, open && { backgroundColor: colors.tabCurrentBg }]}
      pressedStyle={{ backgroundColor: colors.surfaceSubtle }}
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
  const pad = usePad();
  if (rows.length === 0)
    return (
      <View style={pad}>
        {clear ? (
          <QuietLine text={backlogCopy.clear} spaceAbove={0} />
        ) : (
          <SearchEmpty
            title={backlogReportCopy.noMatches}
            body={backlogReportCopy.noMatchesBody}
            reset={{ label: backlogReportCopy.clearFilters, onPress: onReset }}
          />
        )}
      </View>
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
            detail={facts.join(" · ")}
            spoken={[order.title, ...facts].join(", ")}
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
  if (online && answered !== check) return <SkeletonRows rows={5} />;
  const rows =
    summary.saved && cycles.saved
      ? pmDueCycles(cycles.saved.value, summary.saved.value, filters)
      : null;
  const failed =
    online && (summary.status === "failed" || cycles.status === "failed");
  const failure =
    failed || !rows ? (
      <View style={pad}>
        <LoadFailed
          title={complianceCopy.cyclesFailed}
          body={
            online
              ? complianceCopy.cyclesFailedBody
              : complianceCopy.cyclesOffline
          }
          onRetry={online ? () => setAttempt((n) => n + 1) : undefined}
        />
      </View>
    ) : null;
  if (!rows) return failure;
  const basis = [
    datesText(from, to),
    ...(pmIgnores(filters) ? [overviewCopy.pmIgnores] : []),
  ].join(" · ");
  return (
    <>
      {failure}
      {!online && cycles.saved ? (
        <View style={pad}>
          <OfflineLines savedAt={cycles.saved.savedAt} timeZone={timeZone} />
        </View>
      ) : null}
      <Section
        title={overviewCopy.pmsDue}
        action={{ label: overviewCopy.fullPms, onPress: onOpenCompliance }}
        foot={cycles.saved?.value.definition.metric}
      >
        {shownRows(rows, all).map((row) => (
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
    </>
  );
}

/** A titled chart card, as the approved report draws it on both platforms. */
function Card({
  title,
  detail,
  foot,
  children,
}: {
  title: string;
  detail?: string;
  foot?: string;
  children: ReactNode;
}) {
  const { colors, look } = useShell();
  const pad = usePad();
  return (
    <View style={pad}>
      <View
        style={[
          styles.card,
          look === "next" && chartCard,
          { backgroundColor: colors.surface, borderColor: colors.hairline },
        ]}
      >
        <View style={styles.cardHead}>
          <HumText
            type="title-section"
            color={colors.textPrimary}
            accessibilityRole="header"
          >
            {title}
          </HumText>
          {detail ? (
            <HumText type="body" color={colors.textSecondary}>
              {detail}
            </HumText>
          ) : null}
        </View>
        {children}
        {foot ? (
          <HumText
            type="meta"
            color={colors.textSecondary}
            style={styles.cardFoot}
          >
            {foot}
          </HumText>
        ) : null}
      </View>
    </View>
  );
}

/** One of the header's buttons, which share the row and wrap at large text. */
function Action({
  label,
  icon,
  primary = false,
  onPress,
}: {
  label: string;
  icon?: IconName;
  primary?: boolean;
  onPress: () => void;
}) {
  const { colors, platform, scheme, motion } = useShell();
  const look = buttonLook(
    colors,
    scheme,
    primary ? "primary" : "secondary",
    "default",
    motion,
  );
  return (
    <Press
      label={label}
      onPress={onPress}
      style={[
        styles.action,
        {
          minHeight: touchTarget[platform].size,
          backgroundColor: look.backgroundColor,
          borderColor: look.borderColor,
        },
      ]}
    >
      {icon ? <Icon name={icon} size={16} color={look.color} /> : null}
      <HumText type="body" color={look.color} style={styles.actionText}>
        {label}
      </HumText>
    </Press>
  );
}

function Chip({
  label,
  on = false,
  remove = false,
  wide = false,
  onPress,
}: {
  label: string;
  on?: boolean;
  remove?: boolean;
  /** Fills its row, as a select does. */
  wide?: boolean;
  onPress: () => void;
}) {
  const { colors, platform } = useShell();
  const active = on || remove;
  return (
    <Press
      label={remove ? removeText(label) : label}
      onPress={onPress}
      style={[
        styles.chip,
        wide && styles.chipWide,
        {
          minHeight: touchTarget[platform].size,
          borderColor: active ? colors.focus : colors.hairlineStrong,
          backgroundColor: active ? colors.focusBg : colors.surface,
        },
      ]}
    >
      <HumText
        type={wide ? "body-large" : "body"}
        color={active ? colors.focus : colors.textPrimary}
        style={styles.chipText}
      >
        {label}
      </HumText>
      <Icon
        name={remove ? "close" : "chevron-down"}
        size={14}
        color={active ? colors.focus : colors.textSecondary}
      />
    </Press>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  action: {
    flexGrow: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.unit,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  actionText: { flexShrink: 1, fontWeight: "600" },
  controls: { gap: spacing.sm },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.unit,
    maxWidth: "100%",
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  chipWide: { width: "100%", justifyContent: "space-between" },
  chipText: { flexShrink: 1 },
  progress: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.sm,
  },
  progressText: { flexGrow: 1, flexShrink: 1 },
  measures: { gap: spacing.sm },
  card: {
    overflow: "hidden",
    borderRadius: radius.sheet,
    borderWidth: StyleSheet.hairlineWidth,
  },
  cardHead: {
    gap: spacing.unit,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
  },
  cardAction: { flexDirection: "row", paddingHorizontal: spacing.sm },
  cardFoot: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg },
  grid: { flexDirection: "row", flexWrap: "wrap" },
  cell: { width: "50%", gap: spacing.unit, padding: spacing.md },
  cellWide: { width: "100%" },
  cellBelow: { borderTopWidth: StyleSheet.hairlineWidth },
  cellBeside: { borderLeftWidth: StyleSheet.hairlineWidth },
  reading: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "baseline",
    columnGap: spacing.sm,
  },
  cellHead: { flexDirection: "row", alignItems: "center", gap: spacing.unit },
  cellLabel: { flexShrink: 1 },
  number: { fontVariant: ["tabular-nums"] },
  state: { flexDirection: "row", alignItems: "center", gap: spacing.unit },
  measure: { paddingHorizontal: spacing.lg, paddingTop: spacing.md },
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
  barValue: { fontVariant: ["tabular-nums"] },
  mark: { height: 8, borderRadius: radius.xs },
  square: { height: 8 },
});
