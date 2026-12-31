import { t } from "@hum/i18n/mobile";
import {
  type ConnectedReportChart,
  explainedChoice,
  projectReportChart,
  type ReportBlock,
  reportChartChoice,
  sitePhotoTime,
  stopStart,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  AppState,
  findNodeHandle,
  type HostInstance,
  type ScrollViewInstance,
  StyleSheet,
  View,
} from "react-native";
import type { AskParts } from "../ask/AskHum";
import { type AskedChart, askOpenChart } from "../ask/chart-scope.ts";
import {
  FormSheet,
  InfoRow,
  OptionSheet,
  Section,
  Segments,
  SkeletonRows,
  TextAction,
} from "../asset-types/ui";
import { Note } from "../auth/ui";
import {
  LoadFailed,
  useComplianceStore,
} from "../pm-compliance/PmComplianceScreens";
import { Layer, PushedPage, usePad } from "../pms/PmPages";
import { largeTextScale } from "../shell/layout.ts";
import { HumText, useShell } from "../shell/ui";
import { ChartInsight } from "./ChartInsight";
import { CombinedReports } from "./CombinedReports";
import { CustomReportChart, ReportCard } from "./CustomReportChart";
import { CustomReportControls } from "./CustomReportControls";
import { mayAskAboutChart, shownInsight } from "./chart-insight-model.ts";
import type { CombinedReportSource } from "./combined-report-api.ts";
import {
  chartName,
  groupText,
  type RecordStop,
  recordRows,
  recordsCurrency,
} from "./custom-report-model.ts";
import {
  type CustomReportStore,
  type OpenReport,
  type RecordsState,
  shownCharts,
} from "./custom-report-store.ts";

const PUBLISHED = "";
const ALL = "all";

interface ScreenProps {
  store: CustomReportStore;
  /** Reads the report's combined records, which its runs leave out. */
  combined?: CombinedReportSource | null;
  siteName: string;
  timeZone: string;
  online: boolean;
  covered: boolean;
  /** The tab it opened over, which Back returns to. */
  backLabel: string;
  /** The work orders this phone holds. */
  openable: ReadonlySet<string> | null;
  ask?: AskParts | null;
  /** Starts a new Ask Hum conversation from one chart. */
  onAskChart?: ((asked: AskedChart) => void) | undefined;
  /** `fromRecords`: the sheet leaves, on an iPhone to show the job under it. */
  onOpenOrder: (id: string, fromRecords?: true) => void;
  stops?: StopSource | undefined;
  onPinned: () => void;
  onClose: () => void;
}

/** The stops this phone holds, for a record with no work order to open (#1734). */
export interface StopSource {
  holds: (assetId: string, id: string) => boolean;
  /** The stop, over the records. A work order it opens goes through them. */
  sheet: (
    assetId: string,
    id: string,
    onClose: () => void,
    onOpenOrder: (id: string) => void,
  ) => ReactNode;
}

/** A published custom report, read and filtered here and written on the web. */
export function CustomReportScreen({
  store,
  combined = null,
  siteName,
  timeZone,
  online,
  covered,
  backLabel,
  openable,
  ask,
  onAskChart,
  onOpenOrder,
  stops,
  onPinned,
  onClose,
}: ScreenProps) {
  useComplianceStore(store);
  const state = store.state();
  const reading = online && !covered;
  useEffect(() => {
    if (!reading) return;
    const check = () => {
      if (store.state().kind === "failed") void store.retry();
      else void store.recheck();
    };
    check();
    const foreground = AppState.addEventListener("change", (now) => {
      if (now === "active") check();
    });
    return () => foreground.remove();
  }, [store, reading]);
  const ready = store.ready();
  useEffect(() => {
    if (ready !== null && !covered) store.told();
  }, [store, ready, covered]);

  const open = state.kind === "open" ? state : null;
  const linkedFrom = open?.back ?? null;
  const left = useRef<RecordsPlace | null>(null);
  const time = open?.run?.finished_at;
  return (
    <Layer covered={covered}>
      <PushedPage
        key={open?.report.id ?? state.kind}
        title={open?.report.name ?? t("mobile.customReport.library.title")}
        detail={
          time
            ? t("mobile.customReport.facts", {
                site: siteName,
                time: sitePhotoTime(time, timeZone),
              })
            : siteName
        }
        back={{
          label: linkedFrom ?? backLabel,
          onPress: linkedFrom === null ? onClose : () => void store.goBack(),
        }}
        trailing={ask?.trigger(true)}
        underBar={ask?.strip}
      >
        {open ? (
          <OpenPage
            store={store}
            combined={combined}
            state={open}
            timeZone={timeZone}
            online={online}
            covered={covered}
            openable={openable}
            onAskChart={onAskChart}
            onOpenOrder={(id) => onOpenOrder(id)}
            onPinned={onPinned}
          />
        ) : (
          <NotOpen store={store} online={online} />
        )}
      </PushedPage>
      {open && !covered ? (
        <RecordsSheet
          store={store}
          state={open}
          timeZone={timeZone}
          openable={openable}
          left={left}
          onOpenOrder={onOpenOrder}
          stops={stops}
        />
      ) : null}
    </Layer>
  );
}

function NotOpen({
  store,
  online,
}: {
  store: CustomReportStore;
  online: boolean;
}) {
  const pad = usePad();
  const state = store.state();
  if (state.kind === "opening") return <SkeletonRows rows={5} />;
  return (
    <View style={pad}>
      {state.kind === "failed" ? (
        <LoadFailed
          title={t("mobile.customReport.failed")}
          body={
            state.offline || !online
              ? t("mobile.customReport.failedOffline")
              : t("mobile.customReport.failedBody")
          }
          onRetry={online ? () => void store.retry() : undefined}
        />
      ) : (
        <Note
          tone="redline"
          icon="alert"
          title={t("mobile.customReport.gone")}
          body={t("mobile.customReport.goneBody")}
        />
      )}
    </View>
  );
}

function OpenPage({
  store,
  combined,
  state,
  timeZone,
  online,
  covered,
  openable,
  onAskChart,
  onOpenOrder,
  onPinned,
}: Pick<
  ScreenProps,
  | "store"
  | "timeZone"
  | "online"
  | "covered"
  | "openable"
  | "onAskChart"
  | "onOpenOrder"
  | "onPinned"
> & {
  combined: CombinedReportSource | null;
  state: OpenReport;
}) {
  const { colors } = useShell();
  const pad = usePad();
  const [picking, setPicking] = useState<string | null>(null);
  const { pages, definition, running } = state;
  const tab = pages.tabs.find(({ id }) => id === state.tab) ?? pages.tabs[0];
  const charts = new Map(
    shownCharts(state).map((chart) => [chart.result.chart.id, chart]),
  );
  const views = store.views();
  const saved = views.state === "ready" ? views.rows : [];
  const pinnable = definition.charts.some(({ id }) =>
    ["off", "failed"].includes(store.pin(id)),
  );
  const block = (each: ReportBlock): ReactNode => {
    if (each.kind !== "chart")
      return (
        <View key={each.id} style={pad}>
          <HumText
            type={each.kind === "heading" ? "title-section" : "body"}
            color={colors.textPrimary}
            accessibilityRole={each.kind === "heading" ? "header" : undefined}
          >
            {each.text}
          </HumText>
        </View>
      );
    const chart = charts.get(each.chart);
    if (chart)
      return (
        <OpenChart
          key={each.chart}
          store={store}
          state={state}
          chart={chart}
          timeZone={timeZone}
          live={online && !covered && !state.unchecked}
          onAskChart={onAskChart}
        >
          <ChartActions
            store={store}
            state={state}
            chart={chart}
            online={online}
            picking={picking === each.chart}
            onPicking={(open) => setPicking(open ? each.chart : null)}
            onPinned={onPinned}
          />
        </OpenChart>
      );
    const settings = definition.charts.find(({ id }) => id === each.chart);
    return settings ? (
      <ReportCard key={each.chart} title={chartName(settings)}>
        <View style={styles.waiting}>
          <HumText type="body" color={colors.textSecondary}>
            {running
              ? t("mobile.customReport.preparing")
              : t("mobile.customReport.noFigures")}
          </HumText>
        </View>
      </ReportCard>
    ) : null;
  };
  return (
    <>
      <View style={[pad, styles.actions]}>
        {online && !running ? (
          <TextAction
            label={t("mobile.customReport.refresh")}
            onPress={() => void store.refresh()}
          />
        ) : null}
        {online && state.back === null && saved.length > 0 ? (
          <TextAction
            label={
              state.savedView
                ? t("mobile.customReport.view", { view: state.savedView.name })
                : t("mobile.customReport.views")
            }
            icon="chevron-down"
            onPress={() => setPicking("views")}
          />
        ) : null}
        {online && views.state === "failed" ? (
          <TextAction
            label={t("mobile.customReport.viewsFailed")}
            onPress={() => void store.loadViews()}
          />
        ) : null}
      </View>
      <RunStatus store={store} state={state} online={online} />
      <CustomReportControls
        store={store}
        state={state}
        timeZone={timeZone}
        online={online}
      />
      {state.selection || state.arrived ? (
        <View style={[pad, styles.actions]}>
          <TextAction
            label={t("mobile.customReport.clearChoice")}
            icon="close"
            onPress={() => void store.select("", null)}
          />
        </View>
      ) : null}
      {pages.tabs.length > 1 && tab ? (
        <View style={pad}>
          <Segments
            label={t("mobile.customReport.pages")}
            choices={pages.tabs.map(({ id, title }, at) => ({
              value: id,
              label: title || t("mobile.customReport.page", { place: at + 1 }),
            }))}
            value={tab.id}
            onChange={store.showTab}
            stackLarge
          />
        </View>
      ) : null}
      {tab?.groups.map(({ id, title, blocks }) => (
        <View key={id} style={styles.group}>
          {title ? (
            <View style={pad}>
              <HumText
                type="title-section"
                color={colors.textPrimary}
                accessibilityRole="header"
              >
                {title}
              </HumText>
            </View>
          ) : null}
          {blocks.map(block)}
        </View>
      ))}
      {pinnable ? (
        <View style={pad}>
          <HumText type="meta" color={colors.textSecondary}>
            {t("mobile.customReport.pinBasis")}
          </HumText>
        </View>
      ) : null}
      {combined && state.report.definition.combined ? (
        <CombinedReports
          source={combined}
          items={state.report.definition.combined}
          live={online && !state.unchecked}
          covered={covered}
          timeZone={timeZone}
          openable={openable}
          onOpenOrder={onOpenOrder}
        />
      ) : null}
      {online && picking === "views" ? (
        <OptionSheet
          title={t("mobile.customReport.views")}
          selected={state.savedView?.id ?? PUBLISHED}
          options={[
            { id: PUBLISHED, label: t("mobile.customReport.asPublished") },
            ...saved.map(({ id, name }) => ({ id, label: name })),
          ]}
          onPick={(id) => {
            setPicking(null);
            void store.open(
              state.report.id,
              saved.find((view) => view.id === id) ?? null,
            );
          }}
          onClose={() => setPicking(null)}
        />
      ) : null}
    </>
  );
}

/** How the figures are going, and what the person can do about it. */
function RunStatus({
  store,
  state,
  online,
}: {
  store: CustomReportStore;
  state: OpenReport;
  online: boolean;
}) {
  const { colors, fontScale } = useShell();
  const pad = usePad();
  const { notice, problem, progress } = state;
  const large = fontScale >= largeTextScale;
  return (
    <View style={[pad, styles.status]} accessibilityLiveRegion="polite">
      {notice ? (
        <Note
          tone="neutral"
          icon="info"
          body={t(`mobile.customReport.notice.${notice}`)}
        />
      ) : null}
      {state.unchecked || (!online && !state.running) ? (
        <Note
          tone="neutral"
          icon="no-connection"
          body={t("mobile.customReport.unchecked")}
        />
      ) : null}
      {state.running ? (
        <View style={large ? styles.runningLarge : styles.running}>
          <View style={large ? undefined : styles.fill}>
            <HumText type="row-title" color={colors.textPrimary}>
              {t("mobile.customReport.preparing")}
            </HumText>
            <HumText type="body" color={colors.textSecondary}>
              {state.offline
                ? t("mobile.customReport.offline")
                : progress && progress.total > 0
                  ? t("mobile.customReport.progress", {
                      done: progress.done,
                      total: progress.total,
                    })
                  : t("mobile.customReport.keepWorking")}
            </HumText>
          </View>
          {state.cancelling ? (
            <HumText type="body" color={colors.textSecondary}>
              {t("mobile.customReport.cancelling")}
            </HumText>
          ) : (
            <TextAction
              label={t("mobile.customReport.cancel")}
              onPress={store.cancel}
            />
          )}
        </View>
      ) : problem ? (
        <Note
          tone="redline"
          icon="alert"
          body={t(`mobile.customReport.problem.${problem}`)}
          action={
            online ? (
              <TextAction
                label={t("mobile.customReport.tryAgain")}
                onPress={() => void store.refresh()}
              />
            ) : undefined
          }
        />
      ) : null}
    </View>
  );
}

/** A chart with what Hum can add to it. Without AI, the chart is all there is. */
function OpenChart({
  store,
  state,
  chart,
  timeZone,
  live,
  onAskChart,
  children,
}: Pick<ScreenProps, "store" | "timeZone" | "onAskChart"> & {
  state: OpenReport;
  chart: ConnectedReportChart;
  live: boolean;
  children: ReactNode;
}) {
  const { result } = chart;
  const { id } = result.chart;
  const { run } = state;
  const insightKey = store.insightKey(id);
  useEffect(() => {
    if (live && run && insightKey !== null) void store.loadInsight(id);
  }, [store, id, run, live, insightKey]);
  const read = store.insight(id);
  const insight = shownInsight(chart, read, live);
  const name = chartName(result.chart);
  const choice = reportChartChoice(chart.effect, state);
  return (
    <CustomReportChart
      chart={chart}
      timeZone={timeZone}
      choice={
        choice
          ? explainedChoice(
              choice.run === null ? (state.results ?? []) : [],
              choice,
            )
          : null
      }
      insight={
        insight ? (
          <ChartInsight
            insight={insight}
            chart={name}
            onRetry={() => void store.loadInsight(id)}
            onRecords={(group) => void store.openRecords({ chart: id, group })}
            onDismiss={() => void store.dismissInsight(id)}
          />
        ) : null
      }
    >
      {children}
      {onAskChart && mayAskAboutChart(read, live) ? (
        <TextAction
          label={t("mobile.ask.chart.ask")}
          spoken={t("mobile.ask.chart.askNamed", { chart: name })}
          onPress={() => {
            const asked = askOpenChart(state, id);
            if (asked) onAskChart(asked);
          }}
        />
      ) : null}
    </CustomReportChart>
  );
}

function ChartActions({
  store,
  state,
  chart,
  online,
  picking,
  onPicking,
  onPinned,
}: {
  store: CustomReportStore;
  state: OpenReport;
  chart: ConnectedReportChart;
  online: boolean;
  picking: boolean;
  onPicking: (open: boolean) => void;
  onPinned: () => void;
}) {
  const { colors } = useShell();
  const { id, group } = chart.result.chart;
  const name = chartName(chart.result.chart);
  const whole = state.results?.find((each) => each.chart.id === id);
  if (!whole) return null;
  const { groups, total } = projectReportChart(whole);
  const own = state.selection?.chart === id ? state.selection : null;
  const at = own ? groups.findIndex(({ key }) => key === own.key) : -1;
  const linked = state.pages.links.some(({ from }) => from === id);
  const pin = store.pin(id);
  return (
    <>
      {group !== null && groups.length > 0 ? (
        <TextAction
          label={
            at < 0
              ? t("mobile.customReport.pickAll")
              : groupText(groups[at]?.label ?? null)
          }
          spoken={t("mobile.customReport.pick", { chart: name })}
          icon="chevron-down"
          onPress={() => onPicking(true)}
        />
      ) : null}
      {total.records ? (
        <TextAction
          label={t("mobile.customReport.records.show")}
          spoken={t("mobile.customReport.records.showFor", { chart: name })}
          onPress={() =>
            void store.openRecords({
              chart: id,
              group: own ? { key: own.key } : null,
            })
          }
        />
      ) : null}
      {linked && own && online ? (
        <TextAction
          label={t("mobile.customReport.openLink")}
          icon="arrow-up-right"
          onPress={() => void store.followLink()}
        />
      ) : null}
      {pin === "on" || pin === "saving" ? (
        <View style={styles.pinned}>
          <HumText type="body" color={colors.textSecondary}>
            {pin === "on"
              ? t("mobile.customReport.pinned")
              : t("mobile.customReport.pinSaving")}
          </HumText>
        </View>
      ) : pin !== "checking" && online ? (
        <TextAction
          label={
            pin === "failed"
              ? t("mobile.customReport.pinFailed")
              : t("mobile.customReport.pin")
          }
          spoken={
            pin === "failed"
              ? undefined
              : t("mobile.customReport.pinNamed", { chart: name })
          }
          onPress={() =>
            void store.addPin(id).then((done) => {
              if (done) onPinned();
            })
          }
        />
      ) : null}
      {picking ? (
        <OptionSheet
          title={t("mobile.customReport.pick", { chart: name })}
          selected={at < 0 ? ALL : String(at)}
          options={[
            { id: ALL, label: t("mobile.customReport.pickAll") },
            ...groups.map(({ label }, index) => ({
              id: String(index),
              label: groupText(label),
            })),
          ]}
          onPick={(choice) => {
            const picked = choice === ALL ? null : groups[Number(choice)];
            onPicking(false);
            void store.select(id, picked ? { key: picked.key } : null);
          }}
          onClose={() => onPicking(false)}
        />
      ) : null}
    </>
  );
}

/** How far down which records were read when a job opened over them. */
interface RecordsPlace {
  ask: RecordsState["ask"];
  y: number;
  /** The row it was opened from, by its key. */
  row: string;
  /** It was gone back to, but a page that failed stood before it. */
  short?: true;
}

type RecordsProps = Pick<
  ScreenProps,
  "store" | "timeZone" | "openable" | "onOpenOrder" | "stops"
> & {
  state: OpenReport;
  left: { current: RecordsPlace | null };
};

/** The records behind one figure. A work order opens over the report. */
function RecordsSheet(props: RecordsProps) {
  const records = props.store.records();
  return records ? <Records {...props} records={records} /> : null;
}

function Records({
  store,
  state,
  timeZone,
  openable,
  left,
  records,
  onOpenOrder,
  stops: source,
}: RecordsProps & { records: RecordsState }) {
  const { ask, pages, next, loading, problem } = records;
  const scroll = useRef<ScrollViewInstance>(null);
  const y = useRef(0);
  const ios = useShell().platform === "ios";
  const opened = useRef(false);
  const row = useRef("");
  const openOrder = (id: string) => {
    if (opened.current) return;
    opened.current = true;
    left.current = { ask, y: y.current, row: row.current };
    onOpenOrder(id, true);
  };
  // Back from a job, VoiceOver goes to its row once the sheet is up and the
  // row in place: the sheet coming up moves it first.
  const [returned] = useState(() => left.current?.row);
  const fromRow = useRef<HostInstance>(null);
  const arrived = useRef({ up: false, inPlace: false });
  const focusRow = () => {
    const node = findNodeHandle(fromRow.current);
    if (!ios || !node || !arrived.current.up || !arrived.current.inPlace)
      return;
    arrived.current.inPlace = false;
    AccessibilityInfo.setAccessibilityFocus(node);
  };
  // Its rows are read again on the way back, so the place waits for them. Once
  // a page fails it goes as far as they reach, and on when the rest is there.
  const bottom = useRef(0);
  const restore = () => {
    const place = left.current;
    if (loading || !place || (problem && place.short)) return;
    const here = place.ask === ask;
    if (here) scroll.current?.scrollTo({ y: place.y, animated: false });
    left.current =
      here && problem && place.y > bottom.current
        ? { ...place, short: true }
        : null;
    if (!here || left.current) return;
    arrived.current.inPlace = true;
    focusRow();
  };
  const chart = state.definition.charts.find(({ id }) => id === ask.chart);
  const currency = recordsCurrency(state.results, ask.chart);
  const rows = pages.flatMap((page) => recordRows(page, timeZone, currency));
  const holds = (id: string) => openable?.has(id) ?? false;
  const holdsStop = (stop: RecordStop) =>
    source?.holds(stop.asset_id, stop.id) ?? false;
  const [stop, setStop] = useState<RecordStop | null>(null);
  const missing = rows.some(
    ({ orders, stops }) =>
      orders.some(({ id }) => !holds(id)) ||
      stops?.some((each) => !holdsStop(each)),
  );
  return (
    <FormSheet
      title={t("mobile.customReport.records.title")}
      dismiss={{ label: t("mobile.customReport.records.close") }}
      onClose={store.closeRecords}
      scroll={scroll}
      scrollY={y}
      modal={
        ios
          ? {
              visible: true,
              onShow: () => {
                arrived.current.up = true;
                focusRow();
              },
            }
          : undefined
      }
      androidSystemInsets
    >
      {rows.length > 0 ? (
        <View
          onLayout={({ nativeEvent: { layout } }) => {
            bottom.current = layout.y + layout.height;
            restore();
          }}
        >
          <Section
            title={chart ? chartName(chart) : undefined}
            foot={
              missing ? t("mobile.customReport.records.notHere") : undefined
            }
          >
            {rows.flatMap(({ key, title, facts, orders, stops = [] }) => {
              const [only] = orders;
              const several = orders.length + stops.length > 1;
              const opens = !several && only && holds(only.id) ? only : null;
              const [alone] = stops;
              const opensStop =
                !several && alone && holdsStop(alone) ? alone : null;
              const from = (at: string, open: () => void) => ({
                pressRef: at === returned ? fromRow : undefined,
                onPress: () => {
                  row.current = at;
                  open();
                },
              });
              return [
                <InfoRow
                  key={key}
                  plain={!opens && !opensStop}
                  label={title}
                  detail={[
                    ...facts,
                    ...(!several && only && !facts.includes(only.code)
                      ? [only.code]
                      : []),
                  ].join(" · ")}
                  {...(opens
                    ? from(key, () => openOrder(opens.id))
                    : opensStop
                      ? from(key, () => setStop(opensStop))
                      : null)}
                />,
                ...(several
                  ? orders.map(({ id, code }) => (
                      <InfoRow
                        key={`${key}/${id}`}
                        plain={!holds(id)}
                        label={
                          holds(id)
                            ? t("mobile.customReport.records.openOrder", {
                                code,
                              })
                            : code
                        }
                        {...(holds(id)
                          ? from(`${key}/${id}`, () => openOrder(id))
                          : null)}
                      />
                    ))
                  : []),
                ...(several
                  ? stops.map((each) => (
                      <InfoRow
                        key={`${key}/${each.id}`}
                        plain={!holdsStop(each)}
                        label={t("mobile.stops.from", {
                          start: stopStart(each, timeZone),
                        })}
                        {...(holdsStop(each)
                          ? from(`${key}/${each.id}`, () => setStop(each))
                          : null)}
                      />
                    ))
                  : []),
              ];
            })}
          </Section>
        </View>
      ) : loading || problem ? null : (
        <Section>
          <InfoRow plain label={t("mobile.customReport.records.none")} />
        </Section>
      )}
      {loading ? <SkeletonRows rows={rows.length > 0 ? 2 : 5} /> : null}
      {problem ? (
        <View onLayout={restore}>
          <LoadFailed
            title={t("mobile.customReport.records.failed")}
            body={
              problem === "offline"
                ? t("mobile.customReport.records.failedOffline")
                : t("mobile.customReport.records.failedBody")
            }
            onRetry={() => void store.moreRecords()}
          />
        </View>
      ) : next !== null && !loading ? (
        <TextAction
          label={t("mobile.customReport.records.more")}
          onPress={() => void store.moreRecords()}
        />
      ) : null}
      {stop
        ? source?.sheet(
            stop.asset_id,
            stop.id,
            () => setStop(null),
            (id) => {
              setStop(null);
              openOrder(id);
            },
          )
        : null}
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  actions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center" },
  status: { gap: spacing.sm },
  running: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.sm,
  },
  runningLarge: { alignItems: "flex-start", gap: spacing.sm },
  group: { gap: spacing.lg },
  waiting: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  pinned: { justifyContent: "center", paddingHorizontal: spacing.sm },
});
