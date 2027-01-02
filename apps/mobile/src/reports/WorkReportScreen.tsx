import { t } from "@hum/i18n/mobile";
import { t as sessionText } from "@hum/i18n/session";
import { type BacklogFilters, backlogCopy, spokenText } from "@hum/session";
import type { WorkMovementKind } from "@hum/session/work-movement";
import {
  type DatedWorkReport,
  dayCount,
  NO_WORK_FILTERS,
  WORK_ROWS,
  type WorkReportRead,
  workDays,
  workRowSize,
} from "@hum/session/work-report";
import {
  type WorkDaysAt,
  type WorkNowKind,
  workDatesName,
  workDatesText,
  workDaysAt,
  workHeadline,
  workNote,
  workShowAllText,
  workUnitText,
  workWhy,
} from "@hum/session/work-report-words";
import { disabledOpacity, phoneSizes, spacing } from "@hum/tokens";
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AccessibilityInfo,
  type HostInstance,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { SkeletonRows } from "../asset-types/ui";
import { Note } from "../auth/ui";
import { axisText } from "../charts/plot.ts";
import {
  LoadFailed,
  OfflineLines,
  useComplianceStore,
} from "../pm-compliance/PmComplianceScreens";
import { PmPicker } from "../pm-compliance/PmPageParts";
import { Layer, PushedPage, usePad } from "../pms/PmPages";
import { Icon, type IconName } from "../shell/icons";
import { largeTextScale, touchTarget } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { FilterChips, RemoveChip } from "./ReportParts";
import {
  type JobsPlace,
  useSaid,
  WorkDatesSheet,
  WorkFiltersSheet,
  WorkJobsSheet,
} from "./WorkReportSheets";
import {
  chartText,
  type FiguresFor,
  type FilterName,
  figuresFor,
  filtersOn,
  nowRows,
  periodRows,
  sumRows,
  type WorkFilterChoices,
} from "./work-report-model.ts";
import { type PlotWord, workPlot } from "./work-report-plot.ts";
import {
  chosenRow,
  type RowChoice,
  type WorkReportStore,
} from "./work-report-store.ts";

export type NowOpening = WorkNowKind | "plan";

interface WorkReportProps {
  store: WorkReportStore;
  timeZone: string;
  online: boolean;
  /** Another page is over it. */
  covered: boolean;
  /** The work orders this phone holds. */
  openable: ReadonlySet<string> | null;
  onOpenOrder: (id: string) => void;
  /** An asset, place, priority or person as this phone names it. */
  nameOf: FilterName;
  choices: WorkFilterChoices;
  /** What a `Right now` row opens; null where the phone has no such list. */
  nowOpener: (
    what: NowOpening,
    asOf: string,
    filters: BacklogFilters,
  ) => (() => void) | null;
}

/** The Work report, day by day (DESIGN.md › *Work report, day by day*). */
export function WorkReportScreen({
  siteName,
  backLabel,
  onClose,
  ...view
}: WorkReportProps & {
  siteName: string;
  backLabel: string;
  onClose: () => void;
}) {
  const heading = useRef<HostInstance>(null);
  const scrollY = useRef(0);
  return (
    <Layer covered={view.covered}>
      <PushedPage
        title={sessionText("session.work-report.title")}
        titleRef={heading}
        scrollY={scrollY}
        detail={siteName}
        back={{ label: backLabel, onPress: onClose }}
      >
        <WorkReportBody {...view} heading={heading} scrollY={scrollY} />
      </PushedPage>
    </Layer>
  );
}

export function WorkReportBody({
  store,
  timeZone,
  online,
  covered,
  openable,
  onOpenOrder,
  nameOf,
  choices,
  nowOpener,
  heading,
  scrollY,
}: WorkReportProps & {
  /** The page's own title. */
  heading?: RefObject<HostInstance | null>;
  /** How far down the page is. */
  scrollY?: RefObject<number>;
}) {
  useComplianceStore(store);
  const pad = usePad();
  const [dating, setDating] = useState(false);
  /** The filter sheet that is up, each opening its own. */
  const [filtering, setFiltering] = useState<object | null>(null);
  const filterButton = useRef<HostInstance>(null);
  const datesButton = useRef<HostInstance>(null);
  /** What opened the list, to go back to as it closes. */
  const opener = useRef<HostInstance | null>(null);
  /** Where the list was left for a job, to go back to. */
  const left = useRef<JobsPlace | null>(null);
  /** That sheet and the connection as they are now, for a press held from before. */
  const filterSheet = useRef<object | null>(null);
  const connected = useRef(online);
  const reading = online && !covered;
  useEffect(() => store.follow(reading), [store, reading]);
  useEffect(() => () => store.leave(), [store]);

  const answer = store.answer();
  const status = store.status();
  // With no connection only the report for these dates is shown, never
  // another's figures under them.
  const shown = answer && (online || store.current()) ? answer : null;
  const read = shown?.read ?? null;
  const today = store.today();
  const at = useMemo<WorkDaysAt>(
    () =>
      read ? workDaysAt(read) : { today, recorded: null, movedBefore: [] },
    [read, today],
  );
  const report = read?.report ?? null;
  const jobs = store.jobs();
  const from = store.row();
  const trying = store.retrying();
  const failed = online && (status === "failed" || trying);
  const chosen = store.choice();
  /** Whose figures these are, while they aren't the chosen ones. */
  const old = useMemo(
    () =>
      shown && shown.choice !== chosen && !store.current()
        ? figuresFor(
            shown.choice,
            chosen,
            shown.read.report ?? workDays(shown.choice.dates, today),
            today,
            nameOf,
          )
        : null,
    [shown, chosen, store, today, nameOf],
  );
  const on = filtersOn(chosen.filters, nameOf);
  const filterBy = (filters: BacklogFilters) => store.choose({ filters });
  const oldFor = old?.all.spoken ?? null;
  const loading = sessionText("session.work-report.loading");
  const waiting = oldFor && !failed ? `${oldFor}, ${loading}` : null;
  useEffect(() => {
    if (waiting) AccessibilityInfo.announceForAccessibility(waiting);
    // Said once for each choice, whatever else is drawn again.
  }, [chosen, waiting]);

  const focus = (to: HostInstance | null | (() => HostInstance | null)) => {
    // The sheet's window goes first, or its going would take the focus.
    setTimeout(() => {
      const node = typeof to === "function" ? to() : to;
      if (node) AccessibilityInfo.sendAccessibilityEvent(node, "focus");
    }, 100);
  };
  /** `Filter`, or the dates where the connection has gone and it with it. */
  const focusFilter = () =>
    focus(() => filterButton.current ?? datesButton.current);
  const showFilters = (next: object | null) => {
    filterSheet.current = next;
    setFiltering(next);
  };
  // Filters need a connection, so an open sheet closes with it.
  useLayoutEffect(() => {
    connected.current = online;
    if (online || !filterSheet.current) return;
    showFilters(null);
    focusFilter();
  }, [online]);
  // The shell draws again far more often than these figures change, and a
  // slow phone would lose a press while it drew them all.
  /** Where the page was as `Try again` was pressed. */
  const tried = useRef<number | null>(null);
  const failures = store.failures();
  useSaid(
    sessionText("session.work-report.failed"),
    online && (status === "failed" || trying) ? failures : 0,
  );
  const elsewhere = dating || filtering !== null || jobs !== null || covered;
  useEffect(() => {
    if (tried.current === null || trying) return;
    const at = tried.current;
    tried.current = null;
    // The button has gone with its answer. Where the person has gone on by
    // then, focus is theirs.
    if (answer && status === "idle" && !elsewhere)
      if (heading?.current && at === (scrollY?.current ?? 0))
        AccessibilityInfo.sendAccessibilityEvent(heading.current, "focus");
  }, [trying, answer, status, elsewhere, heading, scrollY]);
  /** The `Right now` row that opened what is over the page. */
  const counted = useRef<HostInstance | null>(null);
  useEffect(() => {
    if (covered || !counted.current) return;
    focus(counted.current);
    counted.current = null;
  }, [covered]);
  const closed = jobs === null && !covered;
  useEffect(() => {
    // The list went with its row, and so did what had opened it.
    if (!closed || !opener.current) return;
    opener.current = null;
    if (answer) focus(heading?.current ?? null);
  }, [closed, answer, heading]);
  const rowsStand = shown !== null && store.rowsStand(shown);
  const figures = useMemo(() => {
    if (!shown || !read || !report) return null;
    const row = chosenRow(report, from);
    const open = (
      opened: RowChoice | null,
      kind: WorkMovementKind | null,
      node: HostInstance | null,
    ) => {
      store.openJobs({ row: opened, kind }, shown);
      // A press on figures that have gone opens nothing to come back from.
      if (store.jobs()) opener.current = node;
    };
    return (
      <>
        <Card>
          <WorkHeadline report={report} at={at} old={oldFor} />
          <MovementChart
            read={read}
            report={report}
            at={at}
            row={row}
            old={oldFor}
          />
          <Periods
            // Not by the last day, which moves on at midnight.
            key={`${report.from}:${workRowSize(dayCount(report))}`}
            report={report}
            at={at}
            chosen={row?.from ?? null}
            old={oldFor}
            stands={rowsStand}
            onOpen={(row, node) => open(row, null, node)}
          />
        </Card>
        <Sum
          report={report}
          at={at}
          old={old?.all ?? null}
          stands={rowsStand}
          onOpen={(kind, node) => open(null, kind, node)}
        />
      </>
    );
  }, [shown, read, report, at, from, store, old, oldFor, rowsStand]);

  if (status === "gone")
    return (
      <View style={pad}>
        <Note
          tone="redline"
          icon="alert"
          title={sessionText("session.work-report.refused")}
          body={backlogCopy.accessBody}
        />
      </View>
    );
  return (
    <View style={[styles.page, pad]}>
      <DatesControl
        store={store}
        buttonRef={datesButton}
        onChoose={() => setDating(true)}
      />
      {online ? (
        <View style={styles.filters}>
          <PmPicker
            ref={filterButton}
            icon="sliders"
            menu={false}
            label={
              on.length > 0
                ? t("mobile.workReport.filterOn", { count: on.length })
                : t("mobile.workReport.filter")
            }
            spoken={
              on.length > 0
                ? t("mobile.workReport.filterOnSpoken", { count: on.length })
                : t("mobile.workReport.filter")
            }
            onPress={() => {
              if (connected.current) showFilters({});
            }}
          />
          {on.map(({ field, text }) => (
            <RemoveChip
              key={field}
              name={text}
              onRemove={() => {
                if (!connected.current) return;
                filterBy({ ...store.choice().filters, [field]: null });
                focusFilter();
              }}
            />
          ))}
        </View>
      ) : on.length > 0 ? (
        <FilterChips
          chips={on.map(({ field, text }) => ({
            key: field,
            label: text,
            chosen: true,
          }))}
        />
      ) : null}
      {shown && !online ? (
        <OfflineLines savedAt={shown.savedAt} timeZone={timeZone} />
      ) : null}
      {old ? (
        <OldFigures words={old.all} status={failed ? null : loading} />
      ) : null}
      {failed ? (
        <LoadFailed
          title={sessionText("session.work-report.failed")}
          body={backlogCopy.errorBody}
          busy={trying}
          onRetry={() => {
            tried.current = scrollY?.current ?? 0;
            store.reload();
          }}
        />
      ) : null}
      {!shown && !online ? (
        <LoadFailed
          title={sessionText("session.work-report.connect")}
          body=""
        />
      ) : null}
      {!shown && online && !failed ? (
        <SkeletonRows rows={6} flush label={loading} />
      ) : null}
      {shown && !report ? (
        <Card>
          <Line>{sessionText("session.work-report.notStarted")}</Line>
        </Card>
      ) : null}
      {figures}
      {shown ? (
        <RightNow
          read={shown.read}
          filters={shown.choice.filters}
          old={old?.now ?? null}
          stands={store.countsStand(shown)}
          timeZone={timeZone}
          opener={(what) => {
            const open = nowOpener(
              what,
              shown.read.now.as_of,
              shown.choice.filters,
            );
            return (
              open &&
              ((node: HostInstance | null) => {
                if (!store.countsStand(shown)) return;
                counted.current = node;
                open();
              })
            );
          }}
        />
      ) : null}
      {filtering ? (
        <WorkFiltersSheet
          filters={chosen.filters}
          choices={choices}
          nameOf={nameOf}
          onFilters={(filters) => {
            if (filterSheet.current === filtering) filterBy(filters);
          }}
          onClear={() => {
            if (filterSheet.current !== filtering) return;
            showFilters(null);
            filterBy(NO_WORK_FILTERS);
            focusFilter();
          }}
          onClose={() => {
            if (filterSheet.current !== filtering) return;
            showFilters(null);
            focusFilter();
          }}
        />
      ) : null}
      {dating ? (
        <WorkDatesSheet
          dates={store.choice().dates}
          at={at}
          onShow={(dates) => store.choose({ dates })}
          onClose={() => {
            setDating(false);
            focus(datesButton.current);
          }}
        />
      ) : null}
      {jobs && shown && report && !covered ? (
        <WorkJobsSheet
          store={store}
          answer={shown}
          jobs={jobs}
          report={report}
          row={chosenRow(report, jobs.row)}
          at={at}
          timeZone={timeZone}
          online={online}
          openable={openable}
          left={left}
          onOpenOrder={onOpenOrder}
          onClose={() => {
            store.closeJobs();
            focus(opener.current);
            opener.current = null;
          }}
        />
      ) : null}
    </View>
  );
}

function Card({ children }: { children: ReactNode }) {
  const { colors } = useShell();
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.surface, borderColor: colors.hairline },
      ]}
    >
      {children}
    </View>
  );
}

function Line({ children }: { children: string }) {
  const { colors, type } = useShell();
  return (
    <HumText
      type="body"
      text={type.fact}
      color={colors.textPrimary}
      style={styles.line}
    >
      {children}
    </HumText>
  );
}

/** Earlier, the dates and Later. The ends move by as many days as are shown. */
function DatesControl({
  store,
  buttonRef,
  onChoose,
}: {
  store: WorkReportStore;
  buttonRef: React.Ref<HostInstance>;
  onChoose: () => void;
}) {
  const { colors, type, platform, fontScale } = useShell();
  const large = fontScale >= largeTextScale;
  const today = store.today();
  const words = workDatesText(store.days(), today);
  const target = touchTarget[platform].size;
  const end = (way: "earlier" | "later", icon: IconName) => {
    const to = store.shifted(way);
    const name =
      way === "earlier"
        ? t("mobile.workReport.earlier")
        : t("mobile.workReport.later");
    return (
      <Press
        label={
          to
            ? t("mobile.workReport.step", {
                way: name,
                dates: workDatesText(to, today),
              })
            : name
        }
        largeContentTitle={name}
        state={to ? undefined : { disabled: true }}
        onPress={to ? () => store.shift(way) : undefined}
        style={[styles.end, { width: large ? 48 : target }]}
      >
        <Icon
          name={icon}
          size={large ? 26 : 20}
          color={to ? colors.textPrimary : colors.controlLine}
        />
      </Press>
    );
  };
  const rule = { width: 1, backgroundColor: colors.hairline };
  return (
    <View
      style={[
        styles.dates,
        {
          minHeight: large ? 60 : target,
          borderColor: colors.controlLine,
          backgroundColor: colors.surface,
        },
      ]}
    >
      {end("earlier", "chevron-left")}
      <View style={rule} />
      <Press
        ref={buttonRef}
        label={t("mobile.workReport.chooseDates", {
          dates: words,
          name: workDatesName(store.choice().dates),
        })}
        onPress={onChoose}
        style={styles.choose}
      >
        {large ? null : (
          <Icon name="calendar" size={18} color={colors.textSecondary} />
        )}
        <HumText
          type="body-large"
          text={type.rowTitle}
          color={colors.textPrimary}
          style={styles.datesText}
        >
          {words}
        </HumText>
      </Press>
      <View style={rule} />
      {end("later", "chevron-right")}
    </View>
  );
}

/** A spoken figure, with whose it is once other figures are chosen. */
const spokenFor = (words: string, old: string | null) =>
  old ? `${words}, ${old}` : words;

/** Whose the figures under it are, and what is happening to the chosen ones. */
function OldFigures({
  words,
  status = null,
  inside = false,
}: {
  words: FiguresFor;
  status?: string | null;
  /** At the top of a card, which a phone can show with nothing over it. */
  inside?: boolean;
}) {
  const { colors, type } = useShell();
  return (
    <View
      accessible
      accessibilityLabel={spokenText(
        [words.spoken, status].filter(Boolean).join(", "),
      )}
      style={inside && styles.old}
    >
      <HumText type="body" text={type.rowTitle} color={colors.textPrimary}>
        {words.text}
      </HumText>
      {status ? (
        <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
          {status}
        </HumText>
      ) : null}
    </View>
  );
}

function WorkHeadline({
  report,
  at,
  old,
}: {
  report: DatedWorkReport;
  at: WorkDaysAt;
  old: string | null;
}) {
  const { colors, type, platform } = useShell();
  const headline = workHeadline(report, at);
  const label = spokenFor(headline, old);
  const why = workWhy(report, at);
  return (
    <View style={styles.answer}>
      {platform === "ios" ? (
        // An iPhone reads a Text's label once for the words it draws, and this
        // one changes while they stay. It reads a View's each time.
        <View
          accessible
          accessibilityRole="header"
          accessibilityLabel={spokenText(label)}
        >
          <HumText
            type="title-page"
            text={type.recordTitle}
            color={colors.textPrimary}
            accessible={false}
          >
            {headline}
          </HumText>
        </View>
      ) : (
        <HumText
          type="title-page"
          text={type.recordTitle}
          color={colors.textPrimary}
          accessibilityRole="header"
          // Only a new answer is said by itself, not whose the old one is.
          accessibilityLiveRegion={old ? "none" : "polite"}
          accessibilityLabel={spokenText(label)}
        >
          {headline}
        </HumText>
      )}
      {why ? (
        <HumText type="body" text={type.fact} color={colors.textSecondary}>
          {why.map(({ text, strong }) =>
            strong ? (
              <HumText
                key={text}
                type="body"
                text={type.rowTitle}
                color={colors.textPrimary}
              >
                {text}
              </HumText>
            ) : (
              text
            ),
          )}
        </HumText>
      ) : null}
    </View>
  );
}

const chartWord = {
  axis: axisText,
  key: { ...axisText, fontSize: 13, lineHeight: 18, fontWeight: "500" },
  reading: { ...axisText, fontSize: 14, lineHeight: 20, fontWeight: "600" },
} as const;
/** Past this the chart's own words would leave its marks no room. */
const CHART_WORDS = 2;

/** Unfinished work over what came in and went out. The rows say every figure. */
function MovementChart({
  read,
  report,
  at,
  row,
  old,
}: {
  read: WorkReportRead;
  report: DatedWorkReport;
  at: WorkDaysAt;
  row: { from: string; to: string } | null;
  old: string | null;
}) {
  const { colors, fontScale } = useShell();
  const window = useWindowDimensions();
  const [width, setWidth] = useState(window.width - 2 * spacing.lg - 2);
  const scale = Math.min(Math.max(fontScale, 1), CHART_WORDS);
  const plot = useMemo(
    () =>
      workPlot({
        read,
        report,
        row,
        width,
        scale,
        large: fontScale >= largeTextScale,
        today: at.today,
      }),
    [read, report, row, width, scale, fontScale, at.today],
  );
  const word = (
    { id, text, left, right, top, strong }: PlotWord,
    look: "axis" | "reading",
  ) => (
    <HumText
      key={id}
      type="meta"
      text={look === "axis" ? chartWord.axis : chartWord.reading}
      maxScale={CHART_WORDS}
      color={strong ? colors.textPrimary : colors.textSecondary}
      // One figure or date on a mark. The rows below say the same whole.
      lines={{ normal: 1, large: 1 }}
      tabular
      style={[styles.word, { left, right, top }, strong && styles.strong]}
    >
      {text}
    </HumText>
  );
  const key = (text: string, color: string, top: number, square: boolean) => (
    <View key={text} style={[styles.key, { top }]}>
      <View
        style={{
          width: square ? 10 : 12,
          height: square ? 10 : 2,
          backgroundColor: color,
        }}
      />
      <HumText
        type="meta"
        text={chartWord.key}
        maxScale={CHART_WORDS}
        color={colors.textPrimary}
      >
        {text}
      </HumText>
    </View>
  );
  const { chosen, last } = plot;
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={spokenText(spokenFor(chartText(report, at), old))}
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
      style={{ height: plot.height }}
    >
      {chosen ? (
        <View
          style={[
            styles.chosen,
            {
              left: chosen.x,
              width: chosen.width,
              top: chosen.top,
              height: chosen.foot - chosen.top,
              backgroundColor: colors.focusBg,
            },
          ]}
        />
      ) : null}
      <Svg width={width} height={plot.height} style={styles.marks}>
        <Path
          d={plot.guides.map((y) => `M16 ${y}H${plot.right}`).join("")}
          stroke={colors.hairline}
          strokeWidth={1}
        />
        <Path
          d={`M16 ${plot.zero}H${plot.right}M16 ${plot.middle}H${plot.right}`}
          stroke={colors.controlLine}
          strokeWidth={1}
        />
        <Path d={plot.came} fill={colors.dataSeries1} />
        <Path d={plot.went} fill={colors.dataSeries2} />
        <Path
          d={plot.line}
          fill="none"
          stroke={colors.textPrimary}
          strokeWidth={1.75}
          strokeLinejoin="round"
        />
        {last ? (
          <Circle cx={last.x} cy={last.y} r={4} fill={colors.textPrimary} />
        ) : null}
        {chosen ? (
          <Path
            d={`M${chosen.x} ${plot.height - 3 * scale}h${chosen.width}`}
            stroke={colors.dataSeries1}
            strokeWidth={2}
          />
        ) : null}
      </Svg>
      {[...plot.scale, ...plot.labels, ...(plot.gap ? [plot.gap] : [])].map(
        (each) => word(each, "axis"),
      )}
      {plot.readings.map((each) => word(each, "reading"))}
      {key(
        sessionText("session.work-report.unfinished"),
        colors.textPrimary,
        plot.keys.unfinished,
        false,
      )}
      {key(
        sessionText("session.work-report.cameIn"),
        colors.dataSeries1,
        plot.keys.came,
        true,
      )}
      {key(
        sessionText("session.work-report.wentOut"),
        colors.dataSeries2,
        plot.keys.went,
        true,
      )}
    </View>
  );
}

/** A row that opens something, and hands over its own node to come back to. */
function OpenRow({
  label,
  chosen = false,
  rule,
  stands = true,
  onOpen,
  style,
  children,
}: {
  label: string;
  chosen?: boolean;
  /** The line over it. */
  rule: string | null;
  /** Off, it looks and reads as disabled: what it would open has changed. */
  stands?: boolean;
  onOpen: ((node: HostInstance | null) => void) | null;
  style?: object;
  children: ReactNode;
}) {
  const { colors, platform } = useShell();
  const node = useRef<HostInstance>(null);
  const look = [
    styles.row,
    { minHeight: touchTarget[platform].size },
    rule !== null && { borderTopWidth: 1, borderTopColor: rule },
    chosen && { backgroundColor: colors.focusBg },
    style,
  ];
  return onOpen ? (
    <Press
      ref={node}
      label={label}
      state={
        chosen || !stands
          ? {
              ...(chosen && { selected: true }),
              ...(!stands && { disabled: true }),
            }
          : undefined
      }
      onPress={stands ? () => onOpen(node.current) : undefined}
      pressedStyle={{ backgroundColor: colors.surfaceSubtle }}
      style={[look, !stands && { opacity: disabledOpacity }]}
    >
      {children}
    </Press>
  ) : (
    <View accessible accessibilityLabel={spokenText(label)} style={look}>
      {children}
    </View>
  );
}

/** A sentence with its figure heavier. */
function Strong({ words, figure }: { words: string; figure: string }) {
  const { colors, type } = useShell();
  const at = words.indexOf(figure);
  return (
    <>
      {words.slice(0, at)}
      <HumText type="body" text={type.rowTitle} color={colors.textPrimary}>
        {figure}
      </HumText>
      {words.slice(at + figure.length)}
    </>
  );
}

/** The exact figures, newest first. Each row opens its jobs. */
function Periods({
  report,
  at,
  chosen,
  old,
  stands,
  onOpen,
}: {
  report: DatedWorkReport;
  at: WorkDaysAt;
  chosen: string | null;
  old: string | null;
  /** A press on these figures still opens their jobs. */
  stands: boolean;
  onOpen: (row: RowChoice, node: HostInstance | null) => void;
}) {
  const { colors, type, fontScale } = useShell();
  const large = fontScale >= largeTextScale;
  const [all, setAll] = useState(false);
  const size = workRowSize(dayCount(report));
  const rows = periodRows(report, at);
  const shown = all ? rows : rows.slice(0, WORK_ROWS);
  return (
    <View>
      {large ? null : (
        <View
          // Each row says both words itself.
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[styles.head, { borderTopColor: colors.headerRule }]}
        >
          <HumText
            type="meta"
            text={type.rowMeta}
            color={colors.textSecondary}
            style={styles.medium}
          >
            {workUnitText(size)}
          </HumText>
          <HumText
            type="meta"
            text={type.rowMeta}
            color={colors.textSecondary}
            style={[styles.medium, styles.atEnd]}
          >
            {sessionText("session.work-report.atEnd")}
          </HumText>
        </View>
      )}
      {shown.map((row, n) => (
        <OpenRow
          key={row.key}
          label={spokenFor(row.spoken, old)}
          chosen={row.key === chosen}
          rule={n === 0 ? colors.headerRule : colors.hairline}
          stands={stands}
          onOpen={(node) => onOpen(row.opens, node)}
          style={large ? styles.largeRow : styles.periodRow}
        >
          <View style={styles.fill}>
            <HumText
              type="body-large"
              text={type.rowTitle}
              color={colors.textPrimary}
            >
              {row.period}
            </HumText>
            <HumText
              type="body"
              text={type.rowMeta}
              color={colors.textSecondary}
            >
              {row.split}
            </HumText>
            {large ? (
              <HumText
                type="body"
                text={type.fact}
                color={row.known ? colors.textPrimary : colors.textSecondary}
              >
                {row.known ? (
                  <Strong words={row.end} figure={row.figure} />
                ) : (
                  row.end
                )}
              </HumText>
            ) : null}
          </View>
          {large ? null : (
            <HumText
              type="body-large"
              text={row.known ? type.rowTitle : type.fact}
              color={row.known ? colors.textPrimary : colors.textSecondary}
              tabular
            >
              {row.figure}
            </HumText>
          )}
          <Icon
            name="chevron-right"
            size={large ? 24 : 16}
            color={colors.textSecondary}
          />
        </OpenRow>
      ))}
      {shown.length < rows.length ? (
        <OpenRow
          label={workShowAllText(size, rows.length)}
          rule={colors.hairline}
          onOpen={() => setAll(true)}
        >
          <HumText type="body" text={type.rowTitle} color={colors.link}>
            {workShowAllText(size, rows.length)}
          </HumText>
        </OpenRow>
      ) : null}
    </View>
  );
}

/** One label and its figure, whose figure goes under it at large text. */
function FigureLine({
  label,
  figure,
  color,
  figureColor,
  strong = false,
  quiet = false,
}: {
  label: string;
  figure: string;
  color: string;
  figureColor: string;
  /** The label is as heavy as its figure. */
  strong?: boolean;
  /** Not known, in words. */
  quiet?: boolean;
}) {
  const { type, fontScale } = useShell();
  const large = fontScale >= largeTextScale;
  return (
    <View style={[styles.fill, large ? null : styles.across]}>
      <HumText
        type="body"
        text={strong ? type.rowTitle : type.fact}
        color={color}
        style={large ? null : styles.fill}
      >
        {label}
      </HumText>
      <HumText
        type="body"
        text={quiet ? type.fact : type.rowTitle}
        color={figureColor}
        tabular
      >
        {figure}
      </HumText>
    </View>
  );
}

function Chevron({ shown = true }: { shown?: boolean }) {
  const { colors } = useShell();
  return (
    <View style={styles.chevron}>
      {shown ? (
        <Icon name="chevron-right" size={16} color={colors.textSecondary} />
      ) : null}
    </View>
  );
}

function Sum({
  report,
  at,
  old,
  stands,
  onOpen,
}: {
  report: DatedWorkReport;
  at: WorkDaysAt;
  old: FiguresFor | null;
  /** A press on these figures still opens their jobs. */
  stands: boolean;
  onOpen: (kind: WorkMovementKind, node: HostInstance | null) => void;
}) {
  const { colors, type } = useShell();
  const rows = sumRows(report, at);
  const note = workNote(report, at);
  return (
    <Card>
      {old ? <OldFigures words={old} inside /> : null}
      {rows.map(({ kind, label, figure, known, spoken }, n) => (
        <OpenRow
          key={kind ?? label}
          label={spokenFor(spoken, old?.spoken ?? null)}
          rule={
            n === 0 && !old
              ? null
              : n === rows.length - 1
                ? colors.headerRule
                : colors.hairline
          }
          stands={stands}
          onOpen={kind ? (node) => onOpen(kind, node) : null}
        >
          <FigureLine
            label={label}
            figure={figure}
            strong={n === rows.length - 1}
            quiet={!known}
            color={kind ? colors.link : colors.textPrimary}
            figureColor={known ? colors.textPrimary : colors.textSecondary}
          />
          <Chevron shown={kind !== null} />
        </OpenRow>
      ))}
      {note ? (
        <View style={[styles.note, { borderTopColor: colors.hairline }]}>
          <HumText type="meta" text={type.rowMeta} color={colors.textSecondary}>
            {note}
          </HumText>
        </View>
      ) : null}
    </Card>
  );
}

/** What is true now, whatever dates are chosen. */
function RightNow({
  read,
  filters,
  old,
  stands,
  timeZone,
  opener,
}: {
  read: WorkReportRead;
  filters: BacklogFilters;
  /** The filters these were counted under, when others are chosen. */
  old: FiguresFor | null;
  /** A press on these counts still opens their work. */
  stands: boolean;
  timeZone: string;
  opener: (what: NowOpening) => ((node: HostInstance | null) => void) | null;
}) {
  const { colors, type } = useShell();
  const { time, rows } = nowRows(read.now, filters, timeZone);
  return (
    <Card>
      <View style={styles.nowHead}>
        <HumText
          type="body"
          text={type.rowTitle}
          color={colors.textPrimary}
          accessibilityRole="header"
        >
          {sessionText("session.work-report.rightNow")}
        </HumText>
        <HumText type="meta" text={type.rowMeta} color={colors.textSecondary}>
          {time}
        </HumText>
      </View>
      {old ? <OldFigures words={old} inside /> : null}
      {rows.map(({ what, label, figure, spoken, late }, n) => {
        const opens = opener(what);
        const ink = late ? colors.redlineText : colors.textPrimary;
        const icon = late ? "alert" : what === "plan" ? "lock" : null;
        return (
          <OpenRow
            key={what}
            label={spokenFor(spoken, old?.spoken ?? null)}
            rule={n === 0 ? colors.headerRule : colors.hairline}
            stands={stands}
            onOpen={opens}
          >
            {icon ? (
              <Icon
                name={icon}
                size={17}
                color={late ? colors.redlineText : colors.textSecondary}
              />
            ) : null}
            <FigureLine
              label={label}
              figure={figure}
              color={ink}
              figureColor={ink}
            />
            <Chevron shown={opens !== null} />
          </OpenRow>
        );
      })}
    </Card>
  );
}

const styles = StyleSheet.create({
  page: { gap: spacing.lg },
  fill: { flex: 1 },
  strong: { fontWeight: "600" },
  medium: { fontWeight: "500" },
  card: {
    borderWidth: 1,
    borderRadius: phoneSizes.card.radius,
    overflow: "hidden",
  },
  line: { padding: spacing.lg },
  filters: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.sm,
  },
  old: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  dates: {
    flexDirection: "row",
    borderWidth: 1,
    borderRadius: 12,
    overflow: "hidden",
  },
  end: { alignItems: "center", justifyContent: "center" },
  choose: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    paddingVertical: 10,
    paddingHorizontal: spacing.unit,
  },
  datesText: { flexShrink: 1, textAlign: "center" },
  answer: { gap: 4, paddingTop: 18, paddingHorizontal: 16, paddingBottom: 16 },
  marks: { position: "absolute", left: 0, top: 0 },
  chosen: { position: "absolute" },
  word: { position: "absolute" },
  key: {
    position: "absolute",
    left: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  head: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: spacing.sm,
    paddingHorizontal: 16,
    borderTopWidth: 1,
  },
  atEnd: { paddingRight: 24 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  periodRow: { minHeight: 60 },
  largeRow: { paddingVertical: 14 },
  across: { flexDirection: "row", alignItems: "center", gap: 8 },
  chevron: { width: 16 },
  note: {
    borderTopWidth: 1,
    paddingTop: 10,
    paddingHorizontal: 16,
    paddingBottom: 14,
  },
  nowHead: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "baseline",
    justifyContent: "space-between",
    columnGap: 8,
    paddingTop: 14,
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
});
