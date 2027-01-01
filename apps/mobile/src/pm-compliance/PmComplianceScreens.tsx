import { t } from "@hum/i18n/mobile";
import {
  judgePmCompliance,
  PM_COUNTED_OUTCOMES,
  type PmComplianceAnswer,
  type PmComplianceBreakdownKind,
  type PmComplianceCycle,
  type PmComplianceCyclesAnswer,
  type PmComplianceFilterField,
  type PmComplianceFilters,
  type PmCompliancePresentation,
  type PmComplianceState,
  type PmComplianceSubset,
  type PmComplianceSwitchedOff,
  type PmComplianceTotals,
  type PmComplianceViewSettings,
  type PmCoverageAnswer,
  type PmCycleOutcome,
  type PmRecoveryRow,
  pmComplianceBreakdown,
  pmComplianceCycleId,
  pmComplianceCycleLine,
  pmComplianceGroupCode,
  pmComplianceGroupTotals,
  pmComplianceLead,
  pmCompliancePresentations,
  pmComplianceScopeCycles,
  pmCoverageIn,
  pmCoverageRows,
  pmExceptionText,
  pmPageRange,
  pmPageText,
  pmRecoveryChooseText,
  pmRecoveryPlanCopy,
  pmRecoverySelectedText,
  pmScopeChoices,
  pmScopeText,
  siteToday,
  spokenText,
} from "@hum/session";
import { iconSize, phoneSizes, spacing } from "@hum/tokens";
import {
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  AccessibilityInfo,
  type HostInstance,
  type ScrollViewInstance,
  StyleSheet,
  View,
} from "react-native";
import type { AskParts } from "../ask/AskHum";
import {
  FormSheet,
  InfoRow,
  OptionSheet,
  SecondaryAction,
  Section,
  Segments,
  type SheetOption,
  SkeletonRows,
  TextAction,
} from "../asset-types/ui";
import { DateField } from "../auth/DateField";
import { fieldBox } from "../auth/look.ts";
import {
  ChoiceField,
  FieldGroup,
  Note,
  PrimaryButton,
  SearchField,
} from "../auth/ui";
import { chartCard } from "../charts/plot.ts";
import { EmptyBlock, Layer, PushedPage, usePad } from "../pms/PmPages";
import { NothingRow } from "../reports/ReportParts";
import { ActionButton } from "../shell/action-button";
import { useBottomInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import { largeTextScale, touchTarget } from "../shell/layout.ts";
import type { PmsOpen } from "../shell/pm-trail.ts";
import { TickBox } from "../shell/SiteSheet";
import { LoadFailedNote, SkeletonBars } from "../shell/states";
import { HumText, Press, useShell } from "../shell/ui";
import { MoreControl } from "../sites/ui";
import { MetaLine } from "../work-orders/MetaLine";
import { CycleTimeline } from "./CycleTimeline";
import {
  breakdownText,
  complianceCopy,
  countedNote,
  cycleMeta,
  cyclesNote,
  cyclesSub,
  cyclesText,
  cyclesTitle,
  datesText,
  filterChoices,
  filterFieldText,
  filterLines,
  floatsText,
  groupName,
  groupRowText,
  leftOutNote,
  loadedText,
  moreText,
  offMeta,
  offNote,
  offPeriodText,
  outcomeText,
  presentationText,
  quoteText,
  rangeText,
  rateText,
  recoveryCopy,
  recoveryMeta,
  recoveryMissingText,
  recoveryStatusText,
  routeText,
  siteText,
  stateText,
  statusText,
} from "./copy.ts";
import type { CoverageStore } from "./coverage-store.ts";
import {
  assetRows,
  type CompliancePage,
  closePage,
  datesProblem,
  look,
  openPage,
  opens,
  outcomeIcons,
  PHONE_ASSETS_SHOWN,
  PM_COMPLIANCE_MENU,
  type PmComplianceGroup,
  type PmComplianceRange,
  type PmComplianceScope,
  pageBelow,
  partOfSite,
  pickRange,
  type RangePick,
  rangeAnswered,
  rangeKey,
  recoveryIcons,
} from "./model.ts";
import { PeriodComparison } from "./PeriodComparison";
import { PmExceptionSheet } from "./PmExceptionSheet";
import { PmCoverCard, PmDueCard } from "./PmPageCards";
import {
  PmDueWorkCard,
  type PmExceptionAct,
  PmMachinesCard,
} from "./PmPageLists";
import { PmCard, PmPicker, PmQuiet } from "./PmPageParts";
import {
  ALL_CYCLES,
  bothRead,
  openingPmPlace,
  type PhonePmPage,
  PM_MORE,
  type PmJump,
  type PmMore,
  type PmPagePlace,
  pmMoreIcons,
  pmMoreText,
  pmPageFacts,
  pmPageShowing,
} from "./page-model.ts";
import { type RecoveryPlanning, RecoveryPlanSheet } from "./RecoveryPlanSheet";
import { SaveViewSheet, type SaveViewSheetProps } from "./SaveViewSheet";
import type { ComplianceStore, Slot } from "./store.ts";

const noStore = { subscribe: () => () => {}, version: () => 0 };

export function useComplianceStore(
  store: Pick<ComplianceStore, "subscribe" | "version"> | null,
) {
  const { subscribe, version } = store ?? noStore;
  useSyncExternalStore(subscribe, version);
}

const LEFT_OUT = ["paused", "switched_off"] as const;

export function StateLine({
  state,
  tone,
}: {
  state: PmComplianceState;
  tone: "amber" | "clear" | null;
}) {
  const { colors, type } = useShell();
  const words = stateText(state);
  if (words === null) return null;
  const color =
    tone === "amber"
      ? colors.amberText
      : tone === "clear"
        ? colors.clearText
        : colors.textSecondary;
  const icon =
    state === "below_target"
      ? "warning"
      : state === "on_target"
        ? "check"
        : null;
  return (
    <View style={styles.inline}>
      {icon ? <Icon name={icon} size={iconSize.small} color={color} /> : null}
      <HumText
        type="body"
        text={type.rowMeta}
        color={color}
        style={[styles.strong, styles.shrink]}
      >
        {words}
      </HumText>
    </View>
  );
}

export function OfflineLines({
  savedAt,
  timeZone,
}: {
  savedAt: number | null;
  timeZone: string;
}) {
  const { colors, scheme } = useShell();
  return (
    <View style={styles.inline} accessibilityLiveRegion="polite">
      {/* Only the icon is amber, and only in light (#820, #161). */}
      <Icon
        name="no-connection"
        size={18}
        color={scheme === "dark" ? colors.textSecondary : colors.amberText}
      />
      <View style={styles.fill}>
        <HumText type="body" color={colors.textPrimary}>
          {complianceCopy.offline}
        </HumText>
        {savedAt === null ? null : (
          <HumText type="body" color={colors.textSecondary}>
            {loadedText(savedAt, timeZone)}
          </HumText>
        )}
      </View>
    </View>
  );
}

/**
 * What didn't load: `Load failed`, what Hum kept and `Try again`. With no
 * `onRetry` there is no connection: the offline glyph and what comes back,
 * since trying again could only fail (#722). `refused` is as final, but it
 * isn't the connection: `body` says who can help.
 */
export function LoadFailed({
  inside = false,
  refused = false,
  busy = false,
  title,
  body,
  onRetry,
}: {
  /** It stands in its section's card, under the section's name. */
  inside?: boolean;
  refused?: boolean;
  /** `Try again` is reading, and stays. */
  busy?: boolean;
  title: string;
  body: string;
  onRetry?: () => void;
}) {
  const { colors, scheme, type } = useShell();
  return (
    <View
      accessibilityLiveRegion="polite"
      style={
        inside
          ? styles.failed
          : [
              styles.card,
              { backgroundColor: colors.surface, borderColor: colors.hairline },
            ]
      }
    >
      {onRetry || refused ? (
        <View style={styles.failedLine}>
          <Icon name="alert" size={iconSize.small} color={colors.redlineText} />
          <HumText type="body" text={type.rowMeta} color={colors.redlineText}>
            {complianceCopy.loadFailedPill}
          </HumText>
        </View>
      ) : (
        <Icon
          name="no-connection"
          size={20}
          color={scheme === "dark" ? colors.textSecondary : colors.amberText}
        />
      )}
      <HumText
        type="title-section"
        text={type.rowTitle}
        color={colors.textPrimary}
        accessibilityRole="header"
      >
        {title}
      </HumText>
      <HumText type="body-large" text={type.fact} color={colors.textSecondary}>
        {body}
      </HumText>
      {onRetry ? (
        <ActionButton
          tone="secondary"
          size="list"
          icon="sync"
          busy={busy}
          label={complianceCopy.tryAgain}
          style={styles.retry}
          onPress={onRetry}
        />
      ) : null}
    </View>
  );
}

/** Android says a refresh failed in the Snackbar, over the numbers it kept. */
export function RefreshFailed({
  title,
  body,
  onRetry,
}: {
  title: string;
  body: string;
  onRetry: () => void;
}) {
  const bottom = useBottomInset() + spacing.sm;
  return (
    <LoadFailedNote
      title={title}
      body={body}
      action={{ label: complianceCopy.tryAgain, onPress: onRetry }}
      snackbarBottom={bottom}
    />
  );
}

export interface ComplianceReportProps {
  orderLinks?: {
    visible: ReadonlySet<string>;
    open: (id: string, source: string) => void;
  } | null;
  /** The suggested plan, under the work needing attention (#1265), given how many changes were made there by hand. */
  recoveryPlan?: ((changes: number) => ReactNode) | undefined;
  store: ComplianceStore;
  /** Which machines have no active PM, always read live (#1709). */
  coverage?: CoverageStore | null;
  /** How the page was left for a machine, when this is the way back. */
  place?: PmPagePlace | null;
  /** The machines this phone holds, and how to open one. */
  machines?: {
    holds: (id: string) => boolean;
    open: (id: string, place: PmPagePlace) => void;
  } | null;
  /** Says what was saved, over the page. */
  onMessage?: (text: string) => void;
  /** The view to open with, saved or carried over from Reports. */
  opening?: PmComplianceViewSettings | null;
  /** Where the person's own views are saved. */
  views?: SaveViewSheetProps["views"] | null;
  /** Told the filters in use, on opening and at each change. */
  onFilters?: (filters: PmComplianceFilters) => void;
  /** Told the range on show, on opening and at each change. */
  onRange?: (range: PmComplianceRange) => void;
  ask?: AskParts | null;
  siteName: string;
  timeZone: string;
  online: boolean;
  covered: boolean;
  /** Given to a Planner, who may change the work in the recovery list. */
  planning?: RecoveryPlanning | null;
  backLabel: string;
  onClose: () => void;
  onOpenPm:
    | ((pmId: string, back: string, reportBack?: PmsOpen["reportBack"]) => void)
    | null;
}

export function PmComplianceReport({
  store,
  coverage = null,
  opening = null,
  place = null,
  views = null,
  onFilters,
  onRange,
  onMessage,
  ask,
  siteName,
  timeZone,
  online,
  covered,
  planning = null,
  backLabel,
  onClose,
  onOpenPm,
  machines = null,
  orderLinks,
  recoveryPlan,
}: ComplianceReportProps) {
  useComplianceStore(store);
  const [start] = useState(() => openingPmPlace(place, opening));
  const [pick, setPick] = useState(start.pick);
  const [filters, setFilters] = useState(start.filters);
  const [presentation, setPresentation] = useState(start.presentation);
  const [page, setPage] = useState(start.page);
  // A view that leads with a chart opens where the charts are.
  const [trail, setTrail] = useState<CompliancePage[]>(() =>
    place === null && start.presentation !== "headline"
      ? [{ kind: "more", more: "cycles" }]
      : [],
  );
  const shown = useRef(pick.shown);
  shown.current = pick.shown;
  const read = useRef(filters);
  read.current = filters;

  // Saved cycles wait until Hum has answered for them, so nobody reads the
  // rows of a site they no longer see. Back from a machine, it just has.
  const [checked, setChecked] = useState<readonly string[]>(() =>
    place ? [dueKey(pick.shown, filters)] : [],
  );
  /** The report and every cycle behind it, so a count is always its rows. */
  const loadDue = async (
    range: PmComplianceRange,
    filters: PmComplianceFilters,
  ) => {
    const [summary, work] = await Promise.all([
      store.loadSummary(range, filters),
      store.loadCycles(range, ALL_CYCLES, filters),
    ]);
    setChecked((was) => [...was, dueKey(range, filters)]);
    return bothRead(summary, work);
  };
  useEffect(() => {
    if (online) void loadDue(shown.current, filters);
    else setChecked([]);
  }, [store, online, filters]);
  useEffect(() => {
    onFilters?.(filters);
  }, [onFilters, filters]);
  useEffect(() => {
    onRange?.(pick.shown);
  }, [onRange, pick.shown]);

  const choose = (range: PmComplianceRange) => {
    const next = pickRange(pick, range);
    setPick(next);
    if (!next.asked) return;
    void loadDue(range, filters).then((status) => {
      if (read.current !== filters) return;
      setPick((was) => rangeAnswered(was, range, status === "ok"));
      if (status !== "ok") return;
      setPage((was) => ({ ...was, due: { ...was.due, back: 0 } }));
      const rate = store.summary(range, filters).saved?.value.site.rate ?? null;
      AccessibilityInfo.announceForAccessibility(
        complianceCopy.announce(rangeText(range), rate),
      );
    });
  };
  const showFilters = (next: PmComplianceFilters) => {
    setFilters(next);
    setPick((was) => ({ ...was, asked: null, failed: null }));
  };

  const summary = store.summary(pick.shown, filters);
  const copy = summary.saved?.value ?? null;
  const work = store.cycles(pick.shown, ALL_CYCLES, filters);
  const open = (page: CompliancePage) => setTrail((was) => openPage(was, page));
  const titleOf = (page: CompliancePage | null) =>
    page?.kind === "cycles"
      ? cyclesTitle(page.scope.number)
      : page?.kind === "recovery"
        ? recoveryCopy.title
        : page?.kind === "more"
          ? pmMoreText(page.more)
          : page?.kind === "marks"
            ? page.machine
            : page?.kind === "list" && copy
              ? groupName(page.group)
              : complianceCopy.title;
  const openPm = (page: CompliancePage) =>
    onOpenPm &&
    ((pm: PmComplianceCycle["pm"]) =>
      onOpenPm(
        pm.id,
        titleOf(page),
        pm.kind === "route"
          ? { label: complianceCopy.title, onPress: () => setTrail([]) }
          : undefined,
      ));

  return (
    <>
      <Layer covered={covered || trail.length > 0}>
        <ReportPage
          ask={ask}
          store={store}
          coverage={coverage}
          siteName={siteName}
          pick={pick}
          filters={filters}
          onFilters={showFilters}
          presentation={presentation}
          page={page}
          setPage={setPage}
          place={place}
          views={views}
          timeZone={timeZone}
          online={online}
          checking={online && !checked.includes(dueKey(pick.shown, filters))}
          covered={covered}
          onChoose={choose}
          onRetry={() => void loadDue(pick.shown, filters)}
          onMessage={onMessage}
          machines={
            machines && {
              holds: machines.holds,
              open: (machine, y) =>
                machines.open(machine, {
                  pick,
                  filters,
                  presentation,
                  page,
                  y,
                  machine,
                }),
            }
          }
          back={{ label: backLabel, onPress: onClose }}
          onOpen={open}
        />
      </Layer>
      {trail.map((page, at) => {
        const back = {
          label: titleOf(pageBelow(trail, at)),
          onPress: () => setTrail((was) => closePage(was, at)),
        };
        return (
          <Layer
            key={`${at}:${page.kind}`}
            covered={covered || at < trail.length - 1}
          >
            {page.kind === "list" ? (
              <ListPage
                ask={ask}
                group={page.group}
                slot={summary}
                timeZone={timeZone}
                online={online}
                back={back}
                onOpen={open}
              />
            ) : page.kind === "more" ? (
              <MorePage
                ask={ask}
                more={page.more}
                slot={summary}
                presentation={presentation}
                onPresentation={setPresentation}
                timeZone={timeZone}
                online={online}
                back={back}
                onOpen={open}
              />
            ) : page.kind === "marks" ? (
              <MarksPage
                ask={ask}
                page={page}
                slot={work}
                orderLinks={orderLinks}
                timeZone={timeZone}
                online={online}
                back={back}
                onOpenPm={openPm(page)}
              />
            ) : page.kind === "recovery" ? (
              <RecoveryPage
                ask={ask}
                planning={planning}
                orderLinks={orderLinks}
                plan={recoveryPlan}
                store={store}
                timeZone={timeZone}
                online={online}
                covered={covered}
                back={back}
                onOpenPm={onOpenPm && ((id) => onOpenPm(id, titleOf(page)))}
              />
            ) : (
              <CyclesPage
                ask={ask}
                orderLinks={orderLinks}
                store={store}
                range={pick.shown}
                filters={filters}
                scope={page.scope}
                metric={copy?.definition.metric ?? ""}
                timeZone={timeZone}
                online={online}
                back={back}
                onOpenPm={openPm(page)}
              />
            )}
          </Layer>
        );
      })}
    </>
  );
}

const dueKey = (range: PmComplianceRange, filters: PmComplianceFilters) =>
  JSON.stringify([range, filters]);

function AccessEnded() {
  const pad = usePad();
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
}

type PmSheet =
  | { kind: "menu" | "dates" | "save" | "more" | "scope" | "within" }
  | { kind: "filter"; field: PmComplianceFilterField };

const PM_SCOPE = ["asset", "location"] as const;
const PM_WITHIN = ["crew", "plan"] as const;

function ReportPage({
  ask,
  store,
  coverage,
  siteName,
  pick,
  filters,
  onFilters,
  presentation,
  page,
  setPage,
  place,
  views,
  timeZone,
  online,
  checking,
  covered,
  onChoose,
  onRetry,
  onMessage,
  machines,
  back,
  onOpen,
}: {
  ask: ComplianceReportProps["ask"];
  store: ComplianceStore;
  coverage: CoverageStore | null;
  siteName: string;
  pick: RangePick;
  filters: PmComplianceFilters;
  onFilters: (filters: PmComplianceFilters) => void;
  presentation: PmCompliancePresentation;
  page: PhonePmPage;
  setPage: (next: (was: PhonePmPage) => PhonePmPage) => void;
  place: PmPagePlace | null;
  views: SaveViewSheetProps["views"] | null;
  timeZone: string;
  online: boolean;
  /** Hum hasn't answered yet for the due work it would show. */
  checking: boolean;
  covered: boolean;
  onChoose: (range: PmComplianceRange) => void;
  onRetry: () => void;
  onMessage: ((text: string) => void) | undefined;
  machines: {
    holds: (id: string) => boolean;
    open: (id: string, y: number) => void;
  } | null;
  back: { label: string; onPress: () => void };
  onOpen: (page: CompliancePage) => void;
}) {
  const { platform, reduceMotion, fontScale } = useShell();
  const large = fontScale >= largeTextScale;
  const pad = usePad();
  useComplianceStore(coverage);
  const [sheet, setSheet] = useState<PmSheet | null>(null);
  const [excepting, setExcepting] = useState<
    | (PmExceptionAct & {
        as_of: PmCoverageAnswer["as_of"];
        opening: number;
        reader: object | undefined;
        right: object | undefined;
        /** Its save was refused for the role: it only says so, until closed. */
        refused?: true;
      })
    | null
  >(null);
  const openings = useRef(0);
  // As drawn: a press on rows that have just been denied opens with the old one.
  const right = coverage?.right();
  // None of these work without a connection, so an open sheet closes too. An
  // exception being written stays, with its words.
  useEffect(() => {
    if (!online) setSheet(null);
  }, [online]);
  const fresh = useRef(place === null);
  useEffect(() => {
    if (!coverage) return;
    if (!online) return coverage.forget();
    if (covered) return;
    if (fresh.current) coverage.forget();
    fresh.current = false;
    void coverage.load();
  }, [coverage, online, covered]);

  const summary = store.summary(pick.shown, filters);
  const work = store.cycles(pick.shown, ALL_CYCLES, filters);
  const status = bothRead(summary.status, work.status);
  const gone = status === "gone";
  // A right that is lost takes the form with it, so no draft waits for it to
  // return. Other roles that keep it, a lost connection, a failed read or a
  // refused save don't, and a form that says why it was refused stays to say it.
  if (
    excepting &&
    (gone ||
      excepting.reader !== coverage?.reader ||
      (!excepting.refused && excepting.right !== right) ||
      coverage?.status() === "gone")
  )
    setExcepting(null);
  const found = gone || checking ? null : pmPageFacts(summary, work, online);
  const copy = summary.saved?.value ?? null;
  const range = work.saved?.value.range ?? copy?.range ?? null;
  const part = partOfSite(filters);
  const failedRange = pick.failed;
  const failed =
    online &&
    !gone &&
    !checking &&
    (failedRange !== null || status === "failed");
  const snackbar = platform === "android" && found !== null;
  const retry = () => (failedRange ? onChoose(failedRange) : onRetry());
  const site = online ? (coverage?.view() ?? null) : null;
  const shown = site && pmCoverageIn(site, filters);

  const scroll = useRef<ScrollViewInstance>(null);
  const y = useRef(place?.y ?? 0);
  const target = useRef<HostInstance>(null);
  const [jump, setJump] = useState<{
    /** The row it goes to: a machine, or the first due cycle. */
    row: string;
    to: PmJump | null;
    turn: number;
  } | null>(place && { row: place.machine, to: null, turn: 0 });
  const [marked, setMarked] = useState<PmJump | null>(null);
  const arrived = useRef(-1);
  const ready = jump?.row === "due" ? found !== null : shown !== null;
  useEffect(() => {
    if (!jump || !ready || arrived.current === jump.turn) return;
    arrived.current = jump.turn;
    const row = target.current;
    const content = scroll.current?.getInnerViewRef();
    if (!row || !content) return;
    row.measureLayout(content, (_x, top) => {
      // Back from a machine, the page is where it was left.
      scroll.current?.scrollTo(
        jump.to === null
          ? { y: y.current, animated: false }
          : {
              y: Math.max(0, top - spacing["3xl"] * 3),
              animated: !reduceMotion,
            },
      );
      row.focus();
      AccessibilityInfo.sendAccessibilityEvent(row, "focus");
    });
    setMarked(jump.to);
  }, [jump, ready, reduceMotion]);
  useEffect(() => {
    if (!marked) return;
    const timer = setTimeout(() => setMarked(null), 2000);
    return () => clearTimeout(timer);
  }, [marked, jump]);
  const show = (to: PmJump, row: string) => {
    setPage((was) => pmPageShowing(was, to));
    setJump((was) => ({ row, to, turn: (was?.turn ?? 0) + 1 }));
  };

  const whole = store.summary(pick.shown);
  const lines = filterLines(filters, copy ?? whole.saved?.value ?? null);
  const everything = pmScopeChoices(
    site,
    {
      asset: scopeOf("asset", whole.saved?.value ?? copy),
      location: scopeOf("location", whole.saved?.value ?? copy),
    },
    pmPageText.noLocation(),
  );
  /** What a filter is set to, by name; null while it keeps everything. */
  const chosen = (field: PmComplianceFilterField): string | null => {
    const id = filters[field];
    if (id === null) return null;
    const known =
      field === "asset" || field === "location"
        ? everything[field].find((choice) => choice.id === id)?.name
        : undefined;
    return known ?? lines.find((line) => line.field === field)?.value ?? id;
  };
  const optionsOf = (field: PmComplianceFilterField): SheetOption[] => {
    const choices =
      field === "asset" || field === "location"
        ? everything[field].map(({ id, name, code }) => ({
            id,
            label: name,
            ...(code ? { detail: code } : {}),
          }))
        : filterChoices(field, whole.saved?.value ?? copy);
    const id = filters[field];
    return [
      { id: "", label: filterFieldText(field).all },
      ...choices,
      ...(id !== null && !choices.some((choice) => choice.id === id)
        ? [{ id, label: chosen(field) ?? id }]
        : []),
    ];
  };
  const openFilters = (kind: "scope" | "within") => {
    if (whole.status !== "ok") void store.loadSummary(pick.shown);
    setSheet({ kind });
  };
  const within = PM_WITHIN.flatMap((field) => {
    const value = chosen(field);
    const { label: name } = filterFieldText(field);
    return value === null
      ? []
      : [t("mobile.customReport.fact", { name, value })];
  });
  const dates = range ? pmPageRange(range) : "";
  const more = [
    { id: "attention", label: recoveryCopy.title },
    ...(online && views && copy
      ? [{ id: "save", label: complianceCopy.saveView }]
      : []),
  ];

  return (
    <>
      <PushedPage
        title={complianceCopy.title}
        detail={siteText(siteName, part)}
        back={back}
        trailing={
          <View style={styles.inline}>
            {ask?.trigger(true)}
            {gone ? null : (
              <MoreControl
                label={pmPageText.moreActions()}
                onPress={() => setSheet({ kind: "more" })}
              />
            )}
          </View>
        }
        underBar={ask?.strip}
        hasField
        scroll={scroll}
        scrollY={y}
      >
        {gone ? (
          <AccessEnded />
        ) : (
          <>
            <View style={[pad, styles.section]}>
              <View style={large ? styles.section : styles.inline}>
                <View style={styles.field}>
                  <SearchField
                    label={pmPageText.search()}
                    value={page.query}
                    onChangeText={(query) =>
                      setPage((was) => ({ ...was, query }))
                    }
                  />
                </View>
                {online ? (
                  <PmPicker
                    icon="sliders"
                    menu={false}
                    label={pmPageText.scope()}
                    spoken={`${pmPageText.scope()}, ${pmPageText.scopeLine(chosen("asset"), chosen("location"))}`}
                    onPress={() => openFilters("scope")}
                  />
                ) : null}
              </View>
              <PmQuiet>
                {pmPageText.scopeLine(chosen("asset"), chosen("location"))}
              </PmQuiet>
            </View>
            {failed && !snackbar ? (
              <View style={pad}>
                <LoadFailed
                  title={
                    found ? complianceCopy.loadFailed : pmPageText.workFailed()
                  }
                  body={complianceCopy.errorBody(rangeText(pick.shown))}
                  onRetry={retry}
                />
              </View>
            ) : null}
            {found && range ? (
              <PmDueCard
                facts={found.facts}
                range={range}
                part={part}
                fresh={online && status === "ok"}
                dates={dates}
                notice={
                  online ? null : (
                    <OfflineLines savedAt={found.savedAt} timeZone={timeZone} />
                  )
                }
                controls={
                  online ? (
                    <>
                      <PmPicker
                        grow
                        icon="sliders"
                        menu={false}
                        label={pmPageText.crewAndPm()}
                        spoken={[pmPageText.crewAndPm(), ...within].join(", ")}
                        onPress={() => openFilters("within")}
                      />
                      <PmPicker
                        grow
                        icon="calendar"
                        label={rangeText(pick.shown)}
                        spoken={complianceCopy.rangeLabel(
                          `${rangeText(pick.shown)}, ${dates}`,
                        )}
                        onPress={() => setSheet({ kind: "menu" })}
                      />
                      {within.length > 0 ? (
                        <View style={styles.whole}>
                          <PmQuiet>{within.join(" · ")}</PmQuiet>
                        </View>
                      ) : null}
                    </>
                  ) : within.length > 0 ? (
                    <PmQuiet>{within.join(" · ")}</PmQuiet>
                  ) : null
                }
                onShow={found.rows ? () => show("missed", "due") : null}
              />
            ) : online ? (
              failed ? null : (
                <PmCard title={pmPageText.dueTitle()}>
                  <PmWaiting label={pmPageText.workLoading()} />
                </PmCard>
              )
            ) : (
              <View style={pad}>
                <LoadFailed
                  title={complianceCopy.loadFailed}
                  body={complianceCopy.offlineNothing}
                />
              </View>
            )}
            {!online ? (
              <PmCard title={pmPageText.coverTitle()}>
                <View style={styles.block}>
                  <PmQuiet>{pmPageText.needsConnection()}</PmQuiet>
                </View>
              </PmCard>
            ) : site && shown ? (
              <>
                <PmCoverCard
                  shown={shown}
                  site={site}
                  onShow={() => {
                    const [first] = pmCoverageRows(shown, {
                      tab: "gap",
                      query: "",
                    });
                    if (first) show("gaps", first.asset.id);
                  }}
                />
                <PmMachinesCard
                  shown={shown}
                  page={page}
                  setPage={setPage}
                  marked={marked === "gaps"}
                  rowRef={(id) => (id === jump?.row ? target : undefined)}
                  onOpen={(id) =>
                    machines?.holds(id)
                      ? () => machines.open(id, y.current)
                      : null
                  }
                  onExcept={(act) => {
                    openings.current += 1;
                    setExcepting({
                      ...act,
                      opening: openings.current,
                      as_of: shown.as_of,
                      reader: coverage?.reader,
                      right,
                    });
                  }}
                />
              </>
            ) : coverage?.status() === "gone" ? (
              <View style={pad}>
                <LoadFailed
                  refused
                  title={pmPageText.coverFailed()}
                  body={complianceCopy.accessBody}
                />
              </View>
            ) : coverage?.status() === "failed" ? (
              <View style={pad}>
                <LoadFailed
                  title={pmPageText.coverFailed()}
                  body={pmPageText.coverFailedBody()}
                  onRetry={() => void coverage.load()}
                />
              </View>
            ) : coverage ? (
              <PmCard title={pmPageText.coverTitle()}>
                <PmWaiting label={pmPageText.coverLoading()} />
              </PmCard>
            ) : null}
            {found?.rows && work.saved ? (
              <PmDueWorkCard
                work={work.saved.value}
                facts={found.facts}
                dates={dates}
                page={page}
                setPage={setPage}
                marked={marked === "missed"}
                rowRef={(key) => (key === jump?.row ? target : undefined)}
                onOpen={(cycles) => {
                  const [first] = cycles;
                  if (!first) return;
                  onOpen({
                    kind: "marks",
                    machine: first.asset.name,
                    code: first.asset.code,
                    cycles: cycles.map(pmComplianceCycleId),
                  });
                }}
              />
            ) : found ? (
              <PmCard title={pmPageText.dueWorkTitle()}>
                <View style={styles.block}>
                  <PmQuiet>{complianceCopy.cyclesOffline}</PmQuiet>
                </View>
              </PmCard>
            ) : null}
            {copy ? (
              <PmCard title={pmPageText.more()} note={dates} raised>
                {PM_MORE.map((more, at) => (
                  <MoreRow
                    key={more}
                    more={more}
                    first={at === 0}
                    onPress={() => onOpen({ kind: "more", more })}
                  />
                ))}
              </PmCard>
            ) : null}
          </>
        )}
        {sheet?.kind === "more" ? (
          <OptionSheet
            title={pmPageText.moreActions()}
            options={more}
            onPick={(id) => {
              setSheet(id === "save" ? { kind: "save" } : null);
              if (id === "attention") onOpen({ kind: "recovery" });
            }}
            onClose={() => setSheet(null)}
          />
        ) : null}
        {sheet?.kind === "scope" || sheet?.kind === "within" ? (
          <PmFilterSheet
            title={
              sheet.kind === "scope"
                ? pmPageText.scope()
                : pmPageText.crewAndPm()
            }
            fields={sheet.kind === "scope" ? PM_SCOPE : PM_WITHIN}
            chosen={chosen}
            onField={(field) => setSheet({ kind: "filter", field })}
            onClear={(fields) => {
              setSheet(null);
              onFilters(
                fields.reduce<PmComplianceFilters>(
                  (was, field) => ({ ...was, [field]: null }),
                  filters,
                ),
              );
            }}
            onClose={() => setSheet(null)}
          />
        ) : null}
        {sheet?.kind === "filter" ? (
          <OptionSheet
            title={filterFieldText(sheet.field).label}
            selected={filters[sheet.field] ?? ""}
            options={optionsOf(sheet.field)}
            onPick={(id) => {
              setSheet(null);
              onFilters({ ...filters, [sheet.field]: id === "" ? null : id });
            }}
            onClose={() => setSheet(null)}
          />
        ) : null}
        {sheet?.kind === "menu" ? (
          <OptionSheet
            title={complianceCopy.rangeTitle}
            options={[
              ...PM_COMPLIANCE_MENU.map((days) => ({
                id: rangeKey({ kind: "days", days }),
                label: rangeText({ kind: "days", days }),
              })),
              { id: "dates", label: complianceCopy.chooseDates },
            ]}
            selected={
              pick.shown.kind === "days" ? rangeKey(pick.shown) : "dates"
            }
            onPick={(id) => {
              const days = PM_COMPLIANCE_MENU.find(
                (d) => rangeKey({ kind: "days", days: d }) === id,
              );
              if (days === undefined) return setSheet({ kind: "dates" });
              setSheet(null);
              onChoose({ kind: "days", days });
            }}
            onClose={() => setSheet(null)}
          />
        ) : null}
        {sheet?.kind === "dates" ? (
          <DatesSheet
            start={
              pick.shown.kind === "dates"
                ? pick.shown
                : range && { from: range.from, to: range.to }
            }
            today={range?.today ?? siteToday(new Date(), timeZone)}
            onClose={() => setSheet(null)}
            onApply={(from, to) => {
              setSheet(null);
              onChoose({ kind: "dates", from, to });
            }}
          />
        ) : null}
        {sheet?.kind === "save" && views && copy ? (
          <SaveViewSheet
            views={views}
            settings={{ range: pick.shown, filters, presentation }}
            onClose={() => setSheet(null)}
          />
        ) : null}
        {excepting && coverage ? (
          <PmExceptionSheet
            key={excepting.opening}
            machine={excepting.machine}
            withdrawing={excepting.kind === "withdraw"}
            as_of={excepting.as_of}
            coverage={coverage}
            right={excepting.right}
            waiting={coverage.waiting()}
            online={online}
            onRefused={() =>
              setExcepting((was) =>
                was?.opening === excepting.opening
                  ? { ...was, refused: true }
                  : was,
              )
            }
            onDone={(said) => {
              setExcepting((was) =>
                was?.opening === excepting.opening ? null : was,
              );
              if (said !== null) onMessage?.(said);
            }}
            onClose={() => setExcepting(null)}
          />
        ) : null}
      </PushedPage>
      {failed && snackbar ? (
        <RefreshFailed
          title={complianceCopy.loadFailed}
          body={complianceCopy.errorBody(rangeText(pick.shown))}
          onRetry={retry}
        />
      ) : null}
    </>
  );
}

/** What due work already offers to choose from, as coverage's own lists do. */
const scopeOf = (
  field: "asset" | "location",
  answer: PmComplianceAnswer | null,
) =>
  filterChoices(field, answer).map(({ id, label, detail }) => ({
    id,
    name: label,
    code: detail ?? null,
  }));

/** A card's shape while it loads. */
function PmWaiting({ label }: { label: string }) {
  return (
    <View style={styles.block}>
      <SkeletonBars shape="lines" label={label} />
    </View>
  );
}

/** The filters that go together, each with its own list. */
function PmFilterSheet({
  title,
  fields,
  chosen,
  onField,
  onClear,
  onClose,
}: {
  title: string;
  fields: readonly PmComplianceFilterField[];
  chosen: (field: PmComplianceFilterField) => string | null;
  onField: (field: PmComplianceFilterField) => void;
  onClear: (fields: readonly PmComplianceFilterField[]) => void;
  onClose: () => void;
}) {
  const label = {
    asset: pmScopeText.assets,
    location: pmScopeText.locations,
    crew: pmScopeText.crew,
    plan: pmScopeText.pm,
  };
  return (
    <FormSheet
      title={title}
      dismiss={{ label: pmExceptionText.close() }}
      onClose={onClose}
    >
      <FieldGroup>
        {fields.map((field) => (
          <ChoiceField
            key={field}
            label={label[field]()}
            value={chosen(field) ?? pmScopeText.all()}
            onPress={() => onField(field)}
          />
        ))}
      </FieldGroup>
      {fields.some((field) => chosen(field) !== null) ? (
        <TextAction
          label={pmScopeText.clear()}
          onPress={() => onClear(fields)}
        />
      ) : null}
    </FormSheet>
  );
}

function MoreRow({
  more,
  first,
  onPress,
}: {
  more: PmMore;
  first: boolean;
  onPress: () => void;
}) {
  const { colors, type } = useShell();
  return (
    <Press
      label={pmMoreText(more)}
      onPress={onPress}
      style={[
        styles.moreRow,
        first ? null : { borderTopWidth: 1, borderTopColor: colors.hairline },
      ]}
      pressedStyle={{ backgroundColor: colors.surfaceElevated }}
    >
      <Icon name={pmMoreIcons[more]} size={18} color={colors.textSecondary} />
      <HumText
        type="body-large"
        text={type.status}
        color={colors.textPrimary}
        style={[styles.fill, styles.medium]}
      >
        {pmMoreText(more)}
      </HumText>
      <Icon name="chevron-right" size={18} color={colors.textSecondary} />
    </Press>
  );
}

/** One of `More on due work`. */
function MorePage({
  ask,
  more,
  slot,
  presentation,
  onPresentation,
  timeZone,
  online,
  back,
  onOpen,
}: {
  ask: ComplianceReportProps["ask"];
  more: PmMore;
  slot: Slot<PmComplianceAnswer>;
  presentation: PmCompliancePresentation;
  onPresentation: (presentation: PmCompliancePresentation) => void;
  timeZone: string;
  online: boolean;
  back: { label: string; onPress: () => void };
  onOpen: (page: CompliancePage) => void;
}) {
  const pad = usePad();
  const copy = slot.saved?.value ?? null;
  const openGroup = (group: PmComplianceSubset) =>
    onOpen({ kind: "list", group });
  return (
    <PushedPage
      title={pmMoreText(more)}
      detail={copy ? datesText(copy.range.from, copy.range.to) : undefined}
      back={back}
      trailing={ask?.trigger(true)}
      underBar={ask?.strip}
    >
      {!online && copy ? (
        <View style={pad}>
          <OfflineLines
            savedAt={slot.saved?.savedAt ?? null}
            timeZone={timeZone}
          />
        </View>
      ) : null}
      {slot.status === "gone" ? (
        <AccessEnded />
      ) : copy === null ? (
        online && slot.status !== "failed" ? (
          <SkeletonRows rows={4} />
        ) : (
          <View style={pad}>
            <LoadFailed
              title={complianceCopy.loadFailed}
              body={complianceCopy.offlineNothing}
            />
          </View>
        )
      ) : more === "how" ? (
        <HowCounted definition={copy.definition} />
      ) : more === "cycles" ? (
        <CyclesInRange
          copy={copy}
          presentation={presentation}
          onPresentation={onPresentation}
          fresh={online && slot.status === "ok"}
          onOpen={(scope) => onOpen({ kind: "cycles", scope })}
        />
      ) : more === "crew" ? (
        copy.crews.length > 0 ? (
          <Section foot={complianceCopy.crewNote}>
            {copy.crews.map((row) => (
              <GroupRow
                key={row.crew?.id ?? "none"}
                group={{ kind: "crew", crew: row.crew }}
                totals={row}
                onOpen={openGroup}
              />
            ))}
          </Section>
        ) : (
          <NothingRow text={pmPageText.noneHere()} />
        )
      ) : more === "asset" ? (
        copy.assets.length > 0 ? (
          <>
            <Breakdown kind="asset" copy={copy} onOpen={openGroup} />
            {copy.locations?.length ? (
              <Breakdown kind="location" copy={copy} onOpen={openGroup} />
            ) : null}
            {copy.plans?.length ? (
              <Breakdown kind="plan" copy={copy} onOpen={openGroup} />
            ) : null}
          </>
        ) : (
          <NothingRow text={pmPageText.noneHere()} />
        )
      ) : copy.switched_off.list.length > 0 ? (
        <Section
          foot={offNote(copy.switched_off.pms, copy.switched_off.cycles)}
        >
          {copy.switched_off.list.map((row) => (
            <SwitchedOffRow key={row.pm.id} row={row} timeZone={timeZone} />
          ))}
        </Section>
      ) : (
        <NothingRow text={pmPageText.noneHere()} />
      )}
    </PushedPage>
  );
}

function HowCounted({
  definition: { metric, target, route },
}: {
  definition: PmComplianceAnswer["definition"];
}) {
  const { colors, type } = useShell();
  return (
    <View style={[usePad(), styles.section]}>
      {[metric, target, route].map((text) =>
        text ? (
          <HumText
            key={text}
            type="body-large"
            text={type.fact}
            color={colors.textPrimary}
          >
            {text}
          </HumText>
        ) : null,
      )}
    </View>
  );
}

/** Every outcome and its count, the history and the period before. */
function CyclesInRange({
  copy,
  presentation,
  onPresentation,
  fresh,
  onOpen,
}: {
  copy: PmComplianceAnswer;
  presentation: PmCompliancePresentation;
  onPresentation: (presentation: PmCompliancePresentation) => void;
  fresh: boolean;
  onOpen: (scope: PmComplianceScope) => void;
}) {
  const { colors } = useShell();
  const pad = usePad();
  const { site } = copy;
  const judged = judgePmCompliance(copy);
  const group: PmComplianceGroup =
    judged === null ? { kind: "site", part: true } : { kind: "site" };
  const shows = look(judged?.state ?? "no_target_set", fresh);
  const lead = pmComplianceLead(presentation, copy);
  const key = copy.range.from + copy.range.to;
  const timeline =
    copy.periods?.length && site.due > 0 ? (
      <View key="timeline" style={pad}>
        <View
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.hairline },
          ]}
        >
          <CycleTimeline
            key={key}
            periods={copy.periods}
            today={copy.range.today}
            open={(period) => onOpen({ number: "due", group, period })}
          />
        </View>
      </View>
    ) : null;
  const comparison = copy.comparison ? (
    <PeriodComparison
      key={key}
      value={copy}
      comparison={copy.comparison}
      target={judged?.target ?? null}
      onOpen={(period) => onOpen({ number: "due", group, period })}
    />
  ) : null;
  return (
    <>
      <View style={[pad, styles.section]}>
        <HumText type="body" color={colors.textSecondary}>
          {complianceCopy.showFirst}
        </HumText>
        <Segments
          label={complianceCopy.showFirst}
          choices={pmCompliancePresentations.map((value) => ({
            value,
            label: presentationText(value),
          }))}
          value={presentation}
          onChange={onPresentation}
          stackLarge
        />
      </View>
      {lead === "timeline" ? timeline : null}
      {lead === "comparison" ? comparison : null}
      <GroupNumbers
        totals={site}
        group={group}
        foot={
          shows.showMore && site.more_on_time_needed !== null
            ? moreText(site.more_on_time_needed)
            : undefined
        }
        onOpen={onOpen}
      />
      {lead === "timeline" ? null : timeline}
      {lead === "comparison" ? null : comparison}
    </>
  );
}

/** One machine's marks in words, each with its PM and its work order. */
function MarksPage({
  ask,
  page,
  slot,
  orderLinks,
  timeZone,
  online,
  back,
  onOpenPm,
}: {
  ask: ComplianceReportProps["ask"];
  page: Extract<CompliancePage, { kind: "marks" }>;
  slot: Slot<PmComplianceCyclesAnswer>;
  orderLinks: ComplianceReportProps["orderLinks"];
  timeZone: string;
  online: boolean;
  back: { label: string; onPress: () => void };
  onOpenPm: ((pm: PmComplianceCycle["pm"]) => void) | null;
}) {
  const pad = usePad();
  const cycles = (slot.saved?.value.cycles ?? []).filter((c) =>
    page.cycles.includes(pmComplianceCycleId(c)),
  );
  return (
    <PushedPage
      title={page.machine}
      detail={[page.code, cyclesText(cycles.length)]
        .filter(Boolean)
        .join(" · ")}
      back={back}
      trailing={ask?.trigger(true)}
      underBar={ask?.strip}
    >
      {!online && slot.saved ? (
        <View style={pad}>
          <OfflineLines savedAt={slot.saved.savedAt} timeZone={timeZone} />
        </View>
      ) : null}
      {slot.status === "gone" ? (
        <AccessEnded />
      ) : cycles.length === 0 ? (
        <EmptyBlock title={page.machine} body={complianceCopy.cyclesNone} />
      ) : (
        <Section>
          {cycles.map((c) => (
            <CycleRow
              key={pmComplianceCycleId(c)}
              cycle={c}
              timeZone={timeZone}
              onOpen={onOpenPm ? () => onOpenPm(c.pm) : null}
              onOrder={
                c.work_order && orderLinks?.visible.has(c.work_order.id)
                  ? (id) => orderLinks.open(id, page.machine)
                  : null
              }
            />
          ))}
        </Section>
      )}
    </PushedPage>
  );
}

/** The dates a report covers. A tap changes them. */
export function RangeButton({
  label,
  detail,
  onPress,
}: {
  label: string;
  detail: string | null;
  onPress: () => void;
}) {
  const { colors, platform, type } = useShell();
  const pad = usePad();
  return (
    <Press
      label={complianceCopy.rangeLabel(detail ? `${label}, ${detail}` : label)}
      onPress={onPress}
      style={[styles.range, pad, fieldBox(colors, platform, {})]}
    >
      <View style={styles.fill}>
        <HumText type="body-large" text={type.fact} color={colors.textPrimary}>
          {label}
        </HumText>
        {detail ? (
          <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
            {detail}
          </HumText>
        ) : null}
      </View>
      <Icon
        name={platform === "ios" ? "chevron-up-down" : "chevron-down"}
        size={16}
        color={colors.textSecondary}
      />
    </Press>
  );
}

export function DatesSheet({
  start,
  today,
  onClose,
  onApply,
}: {
  start: { from: string; to: string } | null;
  today: string;
  onClose: () => void;
  onApply: (from: string, to: string) => void;
}) {
  const [from, setFrom] = useState(start?.from ?? "");
  const [to, setTo] = useState(start?.to ?? "");
  const [tried, setTried] = useState(false);
  const problem = datesProblem(from, to, today);
  const ends = {
    empty: complianceCopy.useDate,
    today,
    maximum: today,
  };
  return (
    <FormSheet
      title={complianceCopy.chooseDates}
      confirm={{
        label: complianceCopy.apply,
        disabled: false,
        busy: false,
        onPress: () => {
          setTried(true);
          if (problem === null) onApply(from, to);
        },
      }}
      onClose={onClose}
    >
      <DateField
        {...ends}
        label={complianceCopy.first}
        value={from}
        onChange={setFrom}
      />
      <DateField
        {...ends}
        label={complianceCopy.last}
        value={to}
        onChange={setTo}
      />
      {tried && problem ? (
        <Note
          tone="redline"
          icon="alert"
          body={complianceCopy.datesProblem[problem]}
        />
      ) : null}
    </FormSheet>
  );
}

function Breakdown({
  kind,
  copy,
  onOpen,
}: {
  kind: PmComplianceBreakdownKind;
  copy: PmComplianceAnswer;
  onOpen: (group: PmComplianceSubset) => void;
}) {
  const pad = usePad();
  const [all, setAll] = useState(false);
  const [finding, setFinding] = useState(false);
  const every = pmComplianceBreakdown(copy, kind);
  const rows = assetRows(every, all);
  const words = breakdownText(kind, rows.length, every.length);
  return (
    <>
      {every.length > 7 ? (
        <View style={pad}>
          <SecondaryAction
            label={words.find}
            onPress={() => setFinding(true)}
          />
          {finding ? (
            <OptionSheet
              title={words.title}
              options={every.map((row) => ({
                id: row.id,
                label: groupName(row.group),
                ...(row.code ? { detail: row.code } : {}),
              }))}
              onClose={() => setFinding(false)}
              onPick={(id) => {
                setFinding(false);
                const found = every.find((row) => row.id === id);
                if (found) onOpen(found.group);
              }}
            />
          ) : null}
        </View>
      ) : null}
      <Section foldable title={words.title} foot={words.note}>
        {rows.map((row) => (
          <GroupRow
            key={row.id}
            group={row.group}
            totals={row}
            onOpen={onOpen}
          />
        ))}
      </Section>
      {!all && every.length > PHONE_ASSETS_SHOWN ? (
        <View style={pad}>
          <SecondaryAction label={words.showAll} onPress={() => setAll(true)} />
        </View>
      ) : null}
    </>
  );
}

function GroupRow({
  group,
  totals,
  onOpen,
}: {
  group: PmComplianceSubset;
  totals: PmComplianceTotals;
  onOpen: (group: PmComplianceSubset) => void;
}) {
  const detail = [
    pmComplianceGroupCode(group),
    totals.rate === null ? complianceCopy.nothingDue : groupRowText(totals),
  ].filter((part): part is string => part !== null);
  return (
    <InfoRow
      label={groupName(group)}
      detail={detail.join(" · ")}
      value={totals.rate === null ? undefined : rateText(totals.rate)}
      onPress={() => onOpen(group)}
    />
  );
}

function GroupNumbers({
  totals,
  group,
  foot,
  onOpen,
}: {
  totals: PmComplianceTotals;
  group: PmComplianceGroup;
  /** How many more were needed on time to reach the target. */
  foot?: string | undefined;
  onOpen: (scope: PmComplianceScope) => void;
}) {
  return (
    <>
      {opens(totals.due) ? (
        <Section>
          <InfoRow
            label={cyclesTitle("due")}
            value={totals.rate === null ? undefined : rateText(totals.rate)}
            detail={countedNote(totals.due)}
            onPress={() => onOpen({ number: "due", group })}
          />
        </Section>
      ) : null}
      <CountedList totals={totals} group={group} foot={foot} onOpen={onOpen} />
    </>
  );
}

function CountedList({
  totals,
  group,
  foot,
  onOpen,
}: {
  totals: PmComplianceTotals;
  group: PmComplianceGroup;
  foot?: string | undefined;
  onOpen: (scope: PmComplianceScope) => void;
}) {
  return (
    <>
      <Section
        foldable
        title={`${complianceCopy.counted} · ${countedNote(totals.due)}`}
        foot={foot}
      >
        {PM_COUNTED_OUTCOMES.map((outcome) => (
          <OutcomeRow
            key={outcome}
            outcome={outcome}
            count={totals.counts[outcome]}
            share={totals.shares[outcome]}
            onOpen={() => onOpen({ number: outcome, group })}
          />
        ))}
      </Section>
      <Section
        foldable
        title={`${complianceCopy.leftOut} · ${leftOutNote(totals.left_out, totals.due)}`}
      >
        {LEFT_OUT.map((outcome) => (
          <OutcomeRow
            key={outcome}
            outcome={outcome}
            count={totals.counts[outcome]}
            share={null}
            onOpen={() => onOpen({ number: outcome, group })}
          />
        ))}
      </Section>
    </>
  );
}

function OutcomeRow({
  outcome,
  count,
  share,
  onOpen,
}: {
  outcome: PmCycleOutcome;
  count: number;
  share: number | null;
  onOpen: () => void;
}) {
  const { colors, platform, type } = useShell();
  const live = opens(count);
  const ink = live ? colors.textPrimary : colors.textMuted;
  const value = [share === null ? null : rateText(share), String(count)]
    .filter((part): part is string => part !== null)
    .join(" · ");
  const body = (
    <>
      <Icon name={outcomeIcons[outcome]} size={18} color={ink} />
      <HumText
        type="body-large"
        text={type.fact}
        color={ink}
        style={styles.fill}
      >
        {outcomeText(outcome)}
      </HumText>
      <HumText
        type="body-large"
        text={type.fact}
        color={live ? colors.textSecondary : colors.textMuted}
        style={styles.tabular}
      >
        {value}
      </HumText>
      {live && platform === "ios" ? (
        <Icon name="chevron-right" size={14} color={colors.textMuted} />
      ) : null}
    </>
  );
  const row = [
    styles.outcome,
    { minHeight: phoneSizes.fact.tappable[platform] },
  ];
  const spoken = `${outcomeText(outcome)}, ${value}`;
  return live ? (
    <Press label={spoken} onPress={onOpen} style={row}>
      {body}
    </Press>
  ) : (
    <View
      accessible
      accessibilityLabel={spokenText(spoken)}
      accessibilityRole="text"
      style={row}
    >
      {body}
    </View>
  );
}

function SwitchedOffRow({
  row,
  timeZone,
}: {
  row: PmComplianceSwitchedOff;
  timeZone: string;
}) {
  const { colors, type } = useShell();
  return (
    <View accessible style={styles.block}>
      <HumText type="row-title" text={type.rowTitle} color={colors.textPrimary}>
        {row.pm.name}
      </HumText>
      <MetaLine
        parts={offMeta(row)}
        type="meta"
        color={colors.textSecondary}
        style={type.rowMeta}
      />
      {row.periods.map((period) => (
        <View key={period.at} style={styles.lines}>
          {period.reason ? (
            <HumText type="body" text={type.rowMeta} color={colors.textPrimary}>
              {quoteText(period.reason)}
            </HumText>
          ) : null}
          <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
            {offPeriodText(period, timeZone)}
          </HumText>
        </View>
      ))}
    </View>
  );
}

function ListPage({
  ask,
  group,
  slot,
  timeZone,
  online,
  back,
  onOpen,
}: {
  ask: ComplianceReportProps["ask"];
  group: PmComplianceSubset;
  slot: Slot<PmComplianceAnswer>;
  timeZone: string;
  online: boolean;
  back: { label: string; onPress: () => void };
  onOpen: (page: CompliancePage) => void;
}) {
  const pad = usePad();
  const copy = slot.saved?.value ?? null;
  const totals = copy && pmComplianceGroupTotals(copy, group);
  return (
    <PushedPage
      title={copy ? groupName(group) : complianceCopy.title}
      detail={totals ? groupDetail(group, totals) : undefined}
      back={back}
      trailing={ask?.trigger(true)}
      underBar={ask?.strip}
    >
      {!online && copy ? (
        <View style={pad}>
          <OfflineLines
            savedAt={slot.saved?.savedAt ?? null}
            timeZone={timeZone}
          />
        </View>
      ) : null}
      {slot.status === "gone" ? (
        <AccessEnded />
      ) : totals ? (
        <GroupNumbers
          totals={totals}
          group={group}
          onOpen={(scope) => onOpen({ kind: "cycles", scope })}
        />
      ) : (
        <EmptyBlock
          title={complianceCopy.nothingDue}
          body={complianceCopy.cyclesNone}
        />
      )}
    </PushedPage>
  );
}

function groupDetail(
  group: PmComplianceSubset,
  totals: PmComplianceTotals,
): string {
  const line =
    totals.rate === null
      ? complianceCopy.nothingDue
      : `${groupRowText(totals)} · ${rateText(totals.rate)}`;
  const code = pmComplianceGroupCode(group);
  return code ? `${code} · ${line}` : line;
}

function CyclesPage({
  ask,
  orderLinks,
  store,
  range,
  filters,
  scope,
  metric,
  timeZone,
  online,
  back,
  onOpenPm,
}: {
  ask: ComplianceReportProps["ask"];
  store: ComplianceStore;
  range: PmComplianceRange;
  filters: PmComplianceFilters;
  scope: PmComplianceScope;
  metric: string;
  timeZone: string;
  online: boolean;
  back: { label: string; onPress: () => void };
  orderLinks: ComplianceReportProps["orderLinks"];
  onOpenPm: ((pm: PmComplianceCycle["pm"]) => void) | null;
}) {
  const { colors, platform } = useShell();
  const [explained, setExplained] = useState(false);
  const pad = usePad();
  const [attempt, setAttempt] = useState(0);
  const check = useMemo(
    () => ({ store, range, scope, filters, online, attempt }),
    [store, range, scope, filters, online, attempt],
  );
  const [answered, setAnswered] = useState<typeof check | null>(null);
  useEffect(() => {
    if (!check.online) return;
    const { store, range, scope, filters } = check;
    let current = true;
    void store.loadCycles(range, scope, filters).then(() => {
      if (current) setAnswered(check);
    });
    return () => {
      current = false;
    };
  }, [check]);
  const slot = store.cycles(range, scope, filters);
  const checking = online && answered !== check;
  const answer = checking ? null : (slot.saved?.value ?? null);
  const cycles = pmComplianceScopeCycles(answer?.cycles ?? [], scope.number);
  const retry = () => setAttempt((n) => n + 1);
  const failed = online && !checking && slot.status === "failed";
  const snackbar = platform === "android" && answer !== null;
  return (
    <>
      <PushedPage
        title={cyclesTitle(scope.number)}
        detail={
          answer
            ? cyclesSub(cycles.length, scope.group, answer.range)
            : undefined
        }
        back={back}
        trailing={ask?.trigger(true)}
        underBar={ask?.strip}
      >
        <View style={pad}>
          {scope.number === "due" || scope.number === "late" ? (
            <Press
              label={complianceCopy.howCounted}
              state={{ expanded: explained }}
              onPress={() => setExplained((shown) => !shown)}
              style={[styles.inline, { minHeight: touchTarget[platform].size }]}
            >
              <Icon name="info" size={16} color={colors.textSecondary} />
              <HumText
                type="body"
                color={colors.textPrimary}
                style={[styles.strong, styles.fill]}
              >
                {complianceCopy.howCounted}
              </HumText>
              <Icon
                name={explained ? "chevron-down" : "chevron-right"}
                size={16}
                color={colors.textSecondary}
              />
            </Press>
          ) : null}
          {explained || (scope.number !== "due" && scope.number !== "late") ? (
            <HumText type="body" color={colors.textSecondary}>
              {cyclesNote(scope.number, answer?.definition.metric ?? metric)}
            </HumText>
          ) : null}
        </View>
        {!online && answer ? (
          <View style={pad}>
            <OfflineLines
              savedAt={slot.saved?.savedAt ?? null}
              timeZone={timeZone}
            />
          </View>
        ) : null}
        {failed && !snackbar ? (
          <View style={pad}>
            <LoadFailed
              title={complianceCopy.cyclesFailed}
              body={complianceCopy.cyclesFailedBody}
              onRetry={retry}
            />
          </View>
        ) : null}
        {slot.status === "gone" ? (
          <AccessEnded />
        ) : answer === null ? (
          online ? (
            failed ? null : (
              <SkeletonRows rows={4} />
            )
          ) : (
            <View style={pad}>
              <LoadFailed
                title={complianceCopy.cyclesFailed}
                body={complianceCopy.cyclesOffline}
              />
            </View>
          )
        ) : cycles.length === 0 ? (
          <EmptyBlock
            title={cyclesTitle(scope.number)}
            body={complianceCopy.cyclesNone}
          />
        ) : (
          <Section>
            {cycles.map((c) => (
              <CycleRow
                key={`${c.pm.id}:${c.asset.id}:${c.cycle}`}
                cycle={c}
                timeZone={timeZone}
                onOpen={onOpenPm ? () => onOpenPm(c.pm) : null}
                onOrder={
                  c.work_order && orderLinks?.visible.has(c.work_order.id)
                    ? (id) => orderLinks.open(id, cyclesTitle(scope.number))
                    : null
                }
              />
            ))}
          </Section>
        )}
      </PushedPage>
      {failed && snackbar ? (
        <RefreshFailed
          title={complianceCopy.cyclesFailed}
          body={complianceCopy.cyclesFailedBody}
          onRetry={retry}
        />
      ) : null}
    </>
  );
}

function CycleRow({
  onOrder,
  cycle,
  timeZone,
  onOpen,
}: {
  onOrder: ((id: string) => void) | null;
  cycle: PmComplianceCycle;
  timeZone: string;
  onOpen: (() => void) | null;
}) {
  const { colors, type } = useShell();
  const line = pmComplianceCycleLine(cycle);
  const status = statusText(line.status, timeZone);
  const meta = cycleMeta(cycle);
  const extra = [
    line.status.kind === "act" && line.status.reason
      ? quoteText(line.status.reason)
      : null,
    line.status.kind === "late_open" && line.status.floats
      ? floatsText()
      : null,
    line.checkpoint ? routeText(line.checkpoint.name) : null,
  ].filter((part): part is string => part !== null);
  const body = (
    <>
      <View style={[styles.fill, styles.lines]}>
        <HumText
          type="row-title"
          text={type.rowTitle}
          color={colors.textPrimary}
        >
          {cycle.pm.name}
        </HumText>
        <View>
          <MetaLine
            parts={meta.slice(0, 2)}
            type="meta"
            color={colors.textSecondary}
            style={type.rowMeta}
          />
          <MetaLine
            parts={meta.slice(2)}
            type="meta"
            color={colors.textSecondary}
            style={type.rowMeta}
          />
        </View>
        <View style={styles.inline}>
          <Icon
            name={outcomeIcons[cycle.outcome]}
            size={16}
            color={colors.textPrimary}
          />
          <HumText
            type="body"
            text={type.rowMeta}
            color={colors.textPrimary}
            style={styles.fill}
          >
            {status}
          </HumText>
        </View>
        {extra.map((text) => (
          <HumText
            key={text}
            type="body"
            text={type.rowMeta}
            color={colors.textSecondary}
          >
            {text}
          </HumText>
        ))}
      </View>
      {onOpen ? (
        <Icon name="chevron-right" size={14} color={colors.textMuted} />
      ) : null}
    </>
  );
  const spoken = [cycle.pm.name, ...meta, status, ...extra].join(", ");
  const pm = onOpen ? (
    <Press label={spoken} onPress={onOpen} style={styles.cycle}>
      {body}
    </Press>
  ) : (
    <View
      accessible
      accessibilityLabel={spokenText(spoken)}
      style={styles.cycle}
    >
      {body}
    </View>
  );
  const order = cycle.work_order;
  if (!order || !onOrder) return pm;
  return (
    <View>
      {pm}
      <Press
        label={complianceCopy.openOrder(order.number)}
        onPress={() => onOrder(order.id)}
        style={[styles.inline, styles.orderLink]}
      >
        <Icon name="work" size={16} color={colors.textSecondary} />
        <HumText
          type="body"
          text={type.fact}
          color={colors.textPrimary}
          style={styles.strong}
        >
          {order.number}
        </HumText>
        <Icon name="chevron-right" size={15} color={colors.textSecondary} />
      </Press>
    </View>
  );
}

function RecoveryPage({
  ask,
  planning,
  orderLinks,
  plan,
  store,
  timeZone,
  online,
  covered,
  back,
  onOpenPm,
}: {
  ask: ComplianceReportProps["ask"];
  planning: RecoveryPlanning | null;
  orderLinks: ComplianceReportProps["orderLinks"];
  plan: ComplianceReportProps["recoveryPlan"];
  store: ComplianceStore;
  timeZone: string;
  online: boolean;
  covered: boolean;
  back: { label: string; onPress: () => void };
  onOpenPm: ((id: string) => void) | null;
}) {
  const { platform } = useShell();
  const pad = usePad();
  const [picked, setPicked] = useState<readonly string[]>([]);
  const [changing, setChanging] = useState<readonly string[] | null>(null);
  const [changes, setChanges] = useState(0);
  useEffect(() => {
    if (online && !covered) void store.loadRecovery();
  }, [store, online, covered]);
  const slot = store.recovery();
  const rows = slot.saved?.value.rows ?? null;
  const retry = () => void store.loadRecovery();
  const failed = online && slot.status === "failed";
  const snackbar = platform === "android" && rows !== null;
  const listed = rows?.map((row) => row.work_order.id) ?? [];
  const chosen = listed.filter((id) => picked.includes(id));
  const choosing = planning !== null && online && listed.length > 0;
  const all = chosen.length === listed.length;
  return (
    <>
      <PushedPage
        title={recoveryCopy.title}
        detail={recoveryCopy.note}
        back={back}
        trailing={ask?.trigger(true)}
        underBar={ask?.strip}
      >
        {!online && rows ? (
          <View style={pad}>
            <OfflineLines
              savedAt={slot.saved?.savedAt ?? null}
              timeZone={timeZone}
            />
          </View>
        ) : null}
        {failed && !snackbar ? (
          <View style={pad}>
            <LoadFailed
              title={recoveryCopy.failed}
              body={recoveryCopy.failedBody}
              onRetry={retry}
            />
          </View>
        ) : null}
        {choosing ? (
          <View style={[pad, styles.section]}>
            <SecondaryAction
              label={
                all ? pmRecoveryPlanCopy.clear : pmRecoveryPlanCopy.chooseAll
              }
              onPress={() => setPicked(all ? [] : listed)}
            />
            <PrimaryButton
              label={
                chosen.length === 0
                  ? pmRecoveryPlanCopy.choose
                  : pmRecoverySelectedText(chosen.length)
              }
              disabled={chosen.length === 0}
              onPress={() => setChanging(chosen)}
            />
          </View>
        ) : null}
        {slot.status === "gone" ? (
          <AccessEnded />
        ) : rows === null ? (
          online ? (
            failed ? null : (
              <SkeletonRows rows={4} />
            )
          ) : (
            <View style={pad}>
              <LoadFailed
                title={recoveryCopy.failed}
                body={recoveryCopy.offlineBody}
              />
            </View>
          )
        ) : rows.length === 0 ? (
          <EmptyBlock title={recoveryCopy.noneTitle} body={recoveryCopy.none} />
        ) : (
          <Section>
            {rows.map((row) => (
              <RecoveryRow
                key={row.work_order.id}
                row={row}
                picked={choosing ? chosen.includes(row.work_order.id) : null}
                onPick={(on) =>
                  setPicked((was) => [
                    ...was.filter((id) => id !== row.work_order.id),
                    ...(on ? [row.work_order.id] : []),
                  ])
                }
                onOpen={onOpenPm ? () => onOpenPm(row.pm.id) : null}
                onOrder={
                  orderLinks?.visible.has(row.work_order.id)
                    ? (id) => orderLinks.open(id, recoveryCopy.title)
                    : null
                }
              />
            ))}
          </Section>
        )}
        {slot.status === "gone" ? null : plan?.(changes)}
      </PushedPage>
      {failed && snackbar ? (
        <RefreshFailed
          title={recoveryCopy.failed}
          body={recoveryCopy.failedBody}
          onRetry={retry}
        />
      ) : null}
      {planning && changing ? (
        <RecoveryPlanSheet
          planning={planning}
          ids={changing}
          timeZone={timeZone}
          online={online}
          onChanged={() => {
            retry();
            setChanges((n) => n + 1);
          }}
          onClose={(saved) => {
            setChanging(null);
            if (saved) setPicked([]);
          }}
        />
      ) : null}
    </>
  );
}

function RecoveryRow({
  row,
  picked,
  onPick,
  onOpen,
  onOrder,
}: {
  row: PmRecoveryRow;
  picked: boolean | null;
  onPick: (on: boolean) => void;
  onOpen: (() => void) | null;
  onOrder: ((id: string) => void) | null;
}) {
  const { colors, type } = useShell();
  const { pm, work_order: order } = row;
  const name = pm.name ?? pm.number ?? recoveryCopy.title;
  const meta = recoveryMeta(row);
  const status = recoveryStatusText(row);
  const missing = recoveryMissingText(row);
  const body = (
    <>
      <View style={[styles.fill, styles.lines]}>
        <HumText
          type="row-title"
          text={type.rowTitle}
          color={colors.textPrimary}
        >
          {name}
        </HumText>
        <MetaLine
          parts={meta}
          type="meta"
          color={colors.textSecondary}
          style={type.rowMeta}
        />
        <View style={styles.inline}>
          <Icon
            name={recoveryIcons[row.status ?? "unknown"]}
            size={16}
            color={colors.textPrimary}
          />
          <HumText
            type="body"
            text={type.rowMeta}
            color={colors.textPrimary}
            style={styles.fill}
          >
            {status}
          </HumText>
        </View>
        {missing ? (
          <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
            {missing}
          </HumText>
        ) : null}
      </View>
      {onOpen ? (
        <Icon name="chevron-right" size={14} color={colors.textMuted} />
      ) : null}
    </>
  );
  const spoken = [name, ...meta, status, ...(missing ? [missing] : [])].join(
    ", ",
  );
  const record = onOpen ? (
    <Press label={spoken} onPress={onOpen} style={styles.cycle}>
      {body}
    </Press>
  ) : (
    <View
      accessible
      accessibilityLabel={spokenText(spoken)}
      style={styles.cycle}
    >
      {body}
    </View>
  );
  const link =
    onOrder && order.number !== null ? (
      <Press
        label={complianceCopy.openOrder(order.number)}
        onPress={() => onOrder(order.id)}
        style={[styles.inline, styles.orderLink]}
      >
        <Icon name="work" size={16} color={colors.textSecondary} />
        <HumText
          type="body"
          text={type.fact}
          color={colors.textPrimary}
          style={styles.strong}
        >
          {order.number}
        </HumText>
        <Icon name="chevron-right" size={15} color={colors.textSecondary} />
      </Press>
    ) : null;
  if (picked === null && !link) return record;
  return (
    <View>
      {record}
      {link}
      {picked === null ? null : (
        <Press
          label={pmRecoveryChooseText(order.number)}
          role="checkbox"
          state={{ checked: picked }}
          onPress={() => onPick(!picked)}
          style={[styles.inline, styles.orderLink]}
        >
          <TickBox on={picked} />
          <HumText type="body" text={type.rowMeta} color={colors.textPrimary}>
            {pmRecoveryChooseText(order.number)}
          </HumText>
        </Press>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  strong: { fontWeight: "600" },
  medium: { fontWeight: "500" },
  tabular: { fontVariant: ["tabular-nums"] },
  inline: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  shrink: { flexShrink: 1 },
  section: { gap: spacing.sm },
  // The same at every text size, and no `flex: 1`: Yoga would keep its basis
  // from the other size (`pmLayoutKey`), and a new field would drop its words.
  field: { flexGrow: 1, flexShrink: 1 },
  whole: { width: "100%" },
  moreRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 48,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  lines: { gap: spacing.unit },
  failed: { padding: spacing.lg, gap: spacing.sm },
  failedLine: { flexDirection: "row", alignItems: "center", gap: spacing.unit },
  retry: { alignSelf: "flex-start", marginTop: spacing.unit },
  card: { ...chartCard, padding: spacing.lg, gap: spacing.md },
  range: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  outcome: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
  },
  block: {
    gap: spacing.unit,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  orderLink: {
    minHeight: 48,
    alignSelf: "flex-start",
    paddingHorizontal: spacing.lg,
    marginTop: -spacing.sm,
  },
  cycle: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
});
