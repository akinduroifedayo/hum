import {
  backlogReportCopy,
  judgePmCompliance,
  openingPmComplianceView,
  PM_COUNTED_OUTCOMES,
  type PmComplianceAnswer,
  type PmComplianceBreakdownKind,
  type PmComplianceCycle,
  type PmComplianceFilterField,
  type PmComplianceFilters,
  type PmCompliancePresentation,
  type PmComplianceState,
  type PmComplianceSubset,
  type PmComplianceSwitchedOff,
  type PmComplianceTotals,
  type PmComplianceViewSettings,
  type PmCycleOutcome,
  type PmRecoveryRow,
  pmComplianceBreakdown,
  pmComplianceCycleLine,
  pmComplianceFilterFields,
  pmComplianceGroupCode,
  pmComplianceGroupTotals,
  pmComplianceLead,
  pmCompliancePresentations,
  pmComplianceScopeCycles,
  pmRecoveryChooseText,
  pmRecoveryPlanCopy,
  pmRecoverySelectedText,
  siteToday,
  spokenText,
} from "@hum/session";
import { iconSize, nativeLift, radius, spacing } from "@hum/tokens";
import DateTimePicker, {
  DateTimePickerAndroid,
} from "@react-native-community/datetimepicker";
import {
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { AccessibilityInfo, StyleSheet, View } from "react-native";
import type { AskParts } from "../ask/AskHum";
import {
  FormSheet,
  InfoRow,
  OptionSheet,
  SecondaryAction,
  Section,
  Segments,
  SkeletonRows,
} from "../asset-types/ui";
import { ChoiceField, FieldGroup, Note, PrimaryButton } from "../auth/ui";
import { chartCard } from "../charts/plot.ts";
import { EmptyBlock, Layer, PushedPage, usePad } from "../pms/PmPages";
import { useBottomInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import { touchTarget } from "../shell/layout.ts";
import type { PmsOpen } from "../shell/pm-trail.ts";
import { LoadFailedNote, SkeletonBars } from "../shell/states";
import { HumText, NextLook, Press, useShell } from "../shell/ui";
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
  dayText,
  doneOnTimeText,
  filterChoices,
  filterFieldText,
  filterLines,
  floatsText,
  groupName,
  groupRowText,
  leftOutNote,
  loadedText,
  moreText,
  nothingDueText,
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
  spokenNumber,
  stateText,
  statusText,
  targetText,
} from "./copy.ts";
import {
  assetRows,
  type CompliancePage,
  calendarDay,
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
  pickFrom,
  pickRange,
  type RangePick,
  rangeAnswered,
  rangeKey,
  recoveryIcons,
  wholeSiteFilters,
} from "./model.ts";
import { PeriodComparison } from "./PeriodComparison";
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
  const { colors } = useShell();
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
      {icon ? <Icon name={icon} size={16} color={color} /> : null}
      <HumText type="body" color={color} style={styles.strong}>
        {words}
      </HumText>
    </View>
  );
}

export function NumberCard({
  site,
  part = false,
  history,
  historyFirst = false,
  onOpenOutcome,
  tone,
  lifted,
  sentence,
  more,
  children,
}: {
  site: PmComplianceAnswer["site"];
  /** Filtered to part of the site, which no target judges. */
  part?: boolean;
  history?: ReactNode;
  /** Draws the history above the number. */
  historyFirst?: boolean;
  onOpenOutcome?: (outcome: PmCycleOutcome) => void;
  tone: "amber" | "clear" | null;
  lifted: boolean;
  sentence: string;
  more: string | null;
  children?: ReactNode;
}) {
  const { colors, platform, scheme, look } = useShell();
  const target = part ? null : site.target;
  const subset = part ? (
    <HumText type="meta" color={colors.textSecondary}>
      {backlogReportCopy.targetSubset}
    </HumText>
  ) : null;
  return (
    <View
      style={[
        styles.card,
        lifted && look !== "next"
          ? nativeLift(platform, scheme)
          : {
              backgroundColor: colors.surface,
              borderColor: colors.hairline,
              borderWidth: StyleSheet.hairlineWidth,
            },
        look === "next" && chartCard,
      ]}
    >
      {historyFirst ? history : null}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          flexWrap: "wrap",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <View style={{ flexGrow: 1, width: 120, flexShrink: 1 }}>
          <HumText
            type="title-section"
            color={colors.textPrimary}
            accessibilityRole="header"
          >
            {site.rate === null
              ? complianceCopy.nothingDue
              : onOpenOutcome
                ? outcomeText("on_time")
                : complianceCopy.title}
          </HumText>
        </View>
        {onOpenOutcome ? null : children}
      </View>
      {site.rate === null ? (
        <>
          {target === null ? null : (
            <HumText type="body" color={colors.textSecondary}>
              {targetText(target)}
            </HumText>
          )}
          {subset ??
            (site.state === "no_target_set" ? (
              <StateLine state={site.state} tone={tone} />
            ) : null)}
        </>
      ) : (
        <View
          accessible
          accessibilityLabel={spokenText(
            spokenNumber(site.rate, target, site.state, part),
          )}
          style={styles.number}
        >
          <HumText
            type="readout-total"
            color={colors.textPrimary}
            style={[styles.tabular, styles.complianceRate]}
          >
            {rateText(site.rate)}
          </HumText>
          <View style={styles.target}>
            {target === null ? null : (
              <HumText type="meta" color={colors.textSecondary}>
                {targetText(target)}
              </HumText>
            )}
            {subset ?? <StateLine state={site.state} tone={tone} />}
          </View>
        </View>
      )}
      <View style={styles.lines}>
        <HumText type="body" color={colors.textPrimary} style={styles.tabular}>
          {sentence}
        </HumText>
        {more ? (
          <HumText
            type="meta"
            color={colors.textSecondary}
            style={styles.tabular}
          >
            {more}
          </HumText>
        ) : null}
      </View>
      {!history && site.due > 0 ? (
        <OutcomeBar totals={site} onOpen={onOpenOutcome} />
      ) : null}
      {historyFirst ? null : history}
      {onOpenOutcome ? children : null}
    </View>
  );
}

function OutcomeBar({
  totals,
  onOpen,
}: {
  totals: PmComplianceTotals;
  onOpen?: ((outcome: PmCycleOutcome) => void) | undefined;
}) {
  const { colors, platform } = useShell();
  const ink = {
    on_time: colors.clearText,
    early: colors.tabCurrentFg,
    late: colors.amberText,
    overdue: colors.redlineText,
    skipped: colors.textMuted,
  };
  const outcomes = PM_COUNTED_OUTCOMES.filter((key) => totals.counts[key] > 0);
  return (
    <View style={styles.section}>
      <View
        style={styles.outcomeBar}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {outcomes.map((key) => (
          <View
            key={key}
            style={{ flex: totals.counts[key], backgroundColor: ink[key] }}
          />
        ))}
      </View>
      <View style={styles.legend}>
        {outcomes.map((key) => {
          const items = (
            <>
              <View style={[styles.marker, { backgroundColor: ink[key] }]} />
              <HumText
                type="meta"
                color={colors.textPrimary}
                style={{ flexShrink: 1 }}
              >
                {outcomeText(key)}
              </HumText>
              <HumText type="meta" mono color={colors.textPrimary}>
                {totals.counts[key]}
              </HumText>
            </>
          );
          return onOpen ? (
            <Press
              key={key}
              label={`${outcomeText(key)}, ${cyclesText(totals.counts[key])}`}
              onPress={() => onOpen(key)}
              style={[
                styles.legendButton,
                { minHeight: touchTarget[platform].size },
              ]}
            >
              <View
                style={[
                  styles.legendValue,
                  { backgroundColor: colors.surfaceSubtle },
                ]}
              >
                {items}
                <Icon
                  name="chevron-right"
                  size={14}
                  color={colors.textSecondary}
                />
              </View>
            </Press>
          ) : (
            <View key={key} style={styles.inline}>
              {items}
            </View>
          );
        })}
      </View>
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

/** What didn't load: the `Load failed` pill, what Hum kept and `Try again`.
 * With no `onRetry` there is no connection: the offline glyph and what comes
 * back, since trying again could only fail (#722). */
export function LoadFailed({
  title,
  body,
  onRetry,
}: {
  title: string;
  body: string;
  onRetry?: () => void;
}) {
  const { colors, scheme } = useShell();
  return (
    <View
      accessibilityLiveRegion="polite"
      style={[
        styles.card,
        {
          backgroundColor: colors.surface,
          borderColor: colors.hairline,
          borderWidth: StyleSheet.hairlineWidth,
        },
      ]}
    >
      {onRetry ? (
        <View style={[styles.pill, { backgroundColor: colors.redlineBg }]}>
          <Icon name="alert" size={iconSize.small} color={colors.redlineText} />
          <HumText type="meta" color={colors.redlineText}>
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
        color={colors.textPrimary}
        accessibilityRole="header"
      >
        {title}
      </HumText>
      <HumText type="body" color={colors.textSecondary}>
        {body}
      </HumText>
      {onRetry ? (
        <PrimaryButton
          tone="secondary"
          label={complianceCopy.tryAgain}
          leading={
            <Icon
              name="sync"
              size={iconSize.small}
              color={colors.textPrimary}
            />
          }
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

/** The report's shape while it first loads: its card, then its rows. */
function ReportSkeleton() {
  const { colors } = useShell();
  const pad = usePad();
  return (
    <>
      <View style={pad}>
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.surface,
              borderColor: colors.hairline,
              borderWidth: StyleSheet.hairlineWidth,
            },
          ]}
        >
          <SkeletonBars shape="lines" label={complianceCopy.loading} />
        </View>
      </View>
      <SkeletonRows rows={5} />
    </>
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
  /** The view to open with, saved or carried over from Reports. */
  opening?: PmComplianceViewSettings | null;
  /** Where the person's own views are saved. */
  views?: SaveViewSheetProps["views"] | null;
  /** Told the filters in use, on opening and at each change. */
  onFilters?: (filters: PmComplianceFilters) => void;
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

export function PmComplianceReport(props: ComplianceReportProps) {
  return (
    <NextLook>
      <ComplianceReport {...props} />
    </NextLook>
  );
}

function ComplianceReport({
  store,
  opening = null,
  views = null,
  onFilters,
  ask,
  siteName,
  timeZone,
  online,
  covered,
  planning = null,
  backLabel,
  onClose,
  onOpenPm,
  orderLinks,
  recoveryPlan,
}: ComplianceReportProps) {
  useComplianceStore(store);
  const [pick, setPick] = useState(() => pickFrom(opening?.range));
  const [filters, setFilters] = useState(opening?.filters ?? wholeSiteFilters);
  const [presentation, setPresentation] = useState(
    opening?.presentation ?? openingPmComplianceView.presentation,
  );
  const [trail, setTrail] = useState<CompliancePage[]>([]);
  const shown = useRef(pick.shown);
  shown.current = pick.shown;
  const read = useRef(filters);
  read.current = filters;

  useEffect(() => {
    if (online) void store.loadSummary(shown.current, filters);
  }, [store, online, filters]);
  useEffect(() => {
    onFilters?.(filters);
  }, [onFilters, filters]);

  const choose = (range: PmComplianceRange) => {
    const next = pickRange(pick, range);
    setPick(next);
    if (!next.asked) return;
    void store.loadSummary(range, filters).then((status) => {
      if (read.current !== filters) return;
      setPick((was) => rangeAnswered(was, range, status === "ok"));
      if (status !== "ok") return;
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
  const open = (page: CompliancePage) => setTrail((was) => openPage(was, page));
  const titleOf = (page: CompliancePage | null) =>
    page?.kind === "cycles"
      ? cyclesTitle(page.scope.number)
      : page?.kind === "recovery"
        ? recoveryCopy.title
        : page?.kind === "list" && copy
          ? groupName(page.group)
          : complianceCopy.title;

  return (
    <>
      <Layer covered={covered || trail.length > 0}>
        <ReportPage
          ask={ask}
          store={store}
          siteName={siteName}
          pick={pick}
          filters={filters}
          onFilters={showFilters}
          presentation={presentation}
          onPresentation={setPresentation}
          views={views}
          timeZone={timeZone}
          online={online}
          onChoose={choose}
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
                onOpenPm={
                  onOpenPm &&
                  ((pm) =>
                    onOpenPm(
                      pm.id,
                      titleOf(page),
                      pm.kind === "route"
                        ? {
                            label: complianceCopy.title,
                            onPress: () => setTrail([]),
                          }
                        : undefined,
                    ))
                }
              />
            )}
          </Layer>
        );
      })}
    </>
  );
}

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

function ReportPage({
  ask,
  store,
  siteName,
  pick,
  filters,
  onFilters,
  presentation,
  onPresentation,
  views,
  timeZone,
  online,
  onChoose,
  back,
  onOpen,
}: {
  ask: ComplianceReportProps["ask"];
  store: ComplianceStore;
  siteName: string;
  pick: RangePick;
  filters: PmComplianceFilters;
  onFilters: (filters: PmComplianceFilters) => void;
  presentation: PmCompliancePresentation;
  onPresentation: (presentation: PmCompliancePresentation) => void;
  views: SaveViewSheetProps["views"] | null;
  timeZone: string;
  online: boolean;
  onChoose: (range: PmComplianceRange) => void;
  back: { label: string; onPress: () => void };
  onOpen: (page: CompliancePage) => void;
}) {
  const { colors, platform } = useShell();
  const pad = usePad();
  const [sheet, setSheet] = useState<"menu" | "dates" | "save" | null>(null);
  // None of these work without a connection, so an open sheet closes too.
  useEffect(() => {
    if (!online) setSheet(null);
  }, [online]);
  const slot = store.summary(pick.shown, filters);
  const copy = slot.saved?.value ?? null;
  const part = partOfSite(filters);
  const fresh = online && slot.status === "ok";
  const failedRange = pick.failed;
  const failed =
    slot.status !== "gone" &&
    (failedRange !== null || slot.status === "failed");
  const snackbar = platform === "android" && copy !== null;
  const retry = () =>
    failedRange
      ? onChoose(failedRange)
      : void store.loadSummary(pick.shown, filters);
  const openCycles = (scope: PmComplianceScope) =>
    onOpen({ kind: "cycles", scope });

  return (
    <>
      <PushedPage
        title={complianceCopy.title}
        detail={siteText(siteName, part)}
        back={back}
        trailing={ask?.trigger(true)}
        underBar={ask?.strip}
      >
        {slot.status === "gone" ? null : (
          <Section>
            <InfoRow
              label={recoveryCopy.title}
              detail={recoveryCopy.note}
              onPress={() => onOpen({ kind: "recovery" })}
            />
          </Section>
        )}
        {online && slot.status !== "gone" ? (
          <RangeButton
            range={pick.shown}
            dates={copy?.range ?? null}
            onPress={() => setSheet("menu")}
          />
        ) : null}
        {(online || part) && slot.status !== "gone" ? (
          <ReportFilters
            store={store}
            range={pick.shown}
            filters={filters}
            copy={copy}
            online={online}
            onChange={onFilters}
          />
        ) : null}
        {copy && slot.status !== "gone" ? (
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
            {online && views ? (
              <SecondaryAction
                label={complianceCopy.saveView}
                onPress={() => setSheet("save")}
              />
            ) : null}
          </View>
        ) : null}
        {!online && copy ? (
          <View style={pad}>
            <OfflineLines
              savedAt={slot.saved?.savedAt ?? null}
              timeZone={timeZone}
            />
          </View>
        ) : null}
        {failed && online && !snackbar ? (
          <View style={pad}>
            <LoadFailed
              title={complianceCopy.loadFailed}
              body={complianceCopy.errorBody(rangeText(pick.shown))}
              onRetry={retry}
            />
          </View>
        ) : null}
        {slot.status === "gone" ? (
          <AccessEnded />
        ) : copy === null ? (
          online ? (
            failed ? null : (
              <ReportSkeleton />
            )
          ) : (
            <View style={pad}>
              <LoadFailed
                title={complianceCopy.loadFailed}
                body={complianceCopy.offlineNothing}
              />
            </View>
          )
        ) : (
          <ReportBody
            copy={copy}
            presentation={presentation}
            fresh={fresh}
            online={online}
            timeZone={timeZone}
            onChangeRange={() => setSheet("menu")}
            onOpenCycles={openCycles}
            onOpenGroup={(group) => onOpen({ kind: "list", group })}
          />
        )}
        {sheet === "menu" ? (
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
              if (days === undefined) return setSheet("dates");
              setSheet(null);
              onChoose({ kind: "days", days });
            }}
            onClose={() => setSheet(null)}
          />
        ) : null}
        {sheet === "dates" ? (
          <DatesSheet
            start={
              pick.shown.kind === "dates"
                ? pick.shown
                : copy
                  ? { from: copy.range.from, to: copy.range.to }
                  : null
            }
            today={copy?.range.today ?? siteToday(new Date(), timeZone)}
            onClose={() => setSheet(null)}
            onApply={(from, to) => {
              setSheet(null);
              onChoose({ kind: "dates", from, to });
            }}
          />
        ) : null}
        {sheet === "save" && views && copy ? (
          <SaveViewSheet
            views={views}
            settings={{ range: pick.shown, filters, presentation }}
            onClose={() => setSheet(null)}
          />
        ) : null}
      </PushedPage>
      {failed && online && snackbar ? (
        <RefreshFailed
          title={complianceCopy.loadFailed}
          body={complianceCopy.errorBody(rangeText(pick.shown))}
          onRetry={retry}
        />
      ) : null}
    </>
  );
}

function ReportFilters({
  store,
  range,
  filters,
  copy,
  online,
  onChange,
}: {
  store: ComplianceStore;
  range: PmComplianceRange;
  filters: PmComplianceFilters;
  copy: PmComplianceAnswer | null;
  online: boolean;
  onChange: (filters: PmComplianceFilters) => void;
}) {
  const every = "";
  const [picking, setPicking] = useState<PmComplianceFilterField | null>(null);
  useEffect(() => {
    if (!online) setPicking(null);
  }, [online]);
  // A filtered report lists only its own groups, so choices come from the site.
  const site = store.summary(range);
  const lines = filterLines(filters, copy ?? site.saved?.value ?? null);
  const fields = online
    ? pmComplianceFilterFields
    : lines.map(({ field }) => field);
  const lineOf = (field: PmComplianceFilterField) =>
    lines.find((line) => line.field === field);
  const pick = (field: PmComplianceFilterField) => {
    if (site.status !== "ok") void store.loadSummary(range);
    setPicking(field);
  };
  const optionsOf = (field: PmComplianceFilterField) => {
    const choices = filterChoices(field, site.saved?.value ?? copy);
    const id = filters[field];
    const line = lineOf(field);
    return [
      { id: every, label: filterFieldText(field).all },
      ...choices,
      ...(id !== null && line && !choices.some((choice) => choice.id === id)
        ? [{ id, label: line.value }]
        : []),
    ];
  };
  const part = partOfSite(filters);
  return (
    <>
      <Section
        title={complianceCopy.filters}
        action={
          part
            ? {
                label: backlogReportCopy.clearFilters,
                onPress: () => onChange(wholeSiteFilters),
              }
            : undefined
        }
        foot={part ? complianceCopy.filtersNote : undefined}
      >
        {fields.map((field) => (
          <InfoRow
            key={field}
            plain={!online}
            label={filterFieldText(field).label}
            detail={lineOf(field)?.value ?? filterFieldText(field).all}
            onPress={online ? () => pick(field) : undefined}
          />
        ))}
      </Section>
      {picking ? (
        <OptionSheet
          title={filterFieldText(picking).label}
          selected={filters[picking] ?? every}
          options={optionsOf(picking)}
          onPick={(id) => {
            setPicking(null);
            onChange({ ...filters, [picking]: id === every ? null : id });
          }}
          onClose={() => setPicking(null)}
        />
      ) : null}
    </>
  );
}

function RangeButton({
  range,
  dates,
  onPress,
}: {
  range: PmComplianceRange;
  dates: { from: string; to: string } | null;
  onPress: () => void;
}) {
  const { colors, platform } = useShell();
  const pad = usePad();
  const label = rangeText(range);
  const detail =
    range.kind === "days" && dates ? datesText(dates.from, dates.to) : null;
  return (
    <Press
      label={complianceCopy.rangeLabel(detail ? `${label}, ${detail}` : label)}
      onPress={onPress}
      style={[
        styles.range,
        pad,
        {
          minHeight: touchTarget[platform].size,
          backgroundColor: colors.surface,
          borderColor: colors.hairlineStrong,
        },
      ]}
    >
      <View style={styles.fill}>
        <HumText type="body-large" color={colors.textPrimary}>
          {label}
        </HumText>
        {detail ? (
          <HumText type="body" color={colors.textSecondary}>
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

function DatesSheet({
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
  const { platform } = useShell();
  const [from, setFrom] = useState(start?.from ?? "");
  const [to, setTo] = useState(start?.to ?? "");
  const [choosing, setChoosing] = useState<"from" | "to" | null>(null);
  const [tried, setTried] = useState(false);
  const problem = datesProblem(from, to, today);
  const max = new Date(`${today}T12:00:00`);
  const choose = (which: "from" | "to") => {
    const set = which === "from" ? setFrom : setTo;
    const value = new Date(
      `${(which === "from" ? from : to) || today}T12:00:00`,
    );
    if (platform === "android")
      DateTimePickerAndroid.open({
        mode: "date",
        value,
        maximumDate: max,
        onValueChange: (_, date) => set(calendarDay(date)),
      });
    else setChoosing((was) => (was === which ? null : which));
  };
  const field = (which: "from" | "to") => {
    const day = which === "from" ? from : to;
    const label = which === "from" ? complianceCopy.first : complianceCopy.last;
    return (
      <View key={which} style={styles.section}>
        <FieldGroup>
          <ChoiceField
            label={label}
            value={day ? dayText(day) : complianceCopy.useDate}
            onPress={() => choose(which)}
          />
        </FieldGroup>
        {platform === "ios" && choosing === which ? (
          <DateTimePicker
            mode="date"
            display="inline"
            maximumDate={max}
            value={new Date(`${day || today}T12:00:00`)}
            onValueChange={(_, date) =>
              (which === "from" ? setFrom : setTo)(calendarDay(date))
            }
          />
        ) : null}
      </View>
    );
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
      {field("from")}
      {field("to")}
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

function ReportBody({
  copy,
  presentation,
  fresh,
  online,
  timeZone,
  onChangeRange,
  onOpenCycles,
  onOpenGroup,
}: {
  copy: PmComplianceAnswer;
  presentation: PmCompliancePresentation;
  fresh: boolean;
  online: boolean;
  timeZone: string;
  onChangeRange: () => void;
  onOpenCycles: (scope: PmComplianceScope) => void;
  onOpenGroup: (group: PmComplianceSubset) => void;
}) {
  const { colors, platform } = useShell();
  const pad = usePad();
  const [explaining, setExplaining] = useState(false);
  const { site, definition } = copy;
  const judged = judgePmCompliance(copy);
  const part = judged === null;
  const shows = look(judged?.state ?? "no_target_set", fresh);
  const siteGroup: PmComplianceGroup = part
    ? { kind: "site", part: true }
    : { kind: "site" };
  const lead = pmComplianceLead(presentation, copy);
  const comparison = copy.comparison ? (
    <PeriodComparison
      value={copy}
      comparison={copy.comparison}
      target={judged?.target ?? null}
      onOpen={(period) =>
        onOpenCycles({ number: "due", group: siteGroup, period })
      }
    />
  ) : null;
  return (
    <>
      {lead === "comparison" ? comparison : null}
      <View style={pad}>
        <NumberCard
          site={site}
          part={part}
          historyFirst={lead === "timeline"}
          history={
            copy.periods?.length && site.due > 0 ? (
              <CycleTimeline
                key={copy.range.from + copy.range.to}
                periods={copy.periods}
                today={copy.range.today}
                open={(period) =>
                  onOpenCycles({ number: "due", group: siteGroup, period })
                }
              />
            ) : null
          }
          onOpenOutcome={(number) => onOpenCycles({ number, group: siteGroup })}
          tone={shows.tone}
          lifted={shows.lifted}
          sentence={
            site.rate === null
              ? nothingDueText(site, copy.range)
              : doneOnTimeText(site)
          }
          more={
            shows.showMore && site.more_on_time_needed !== null
              ? moreText(site.more_on_time_needed)
              : null
          }
        >
          {site.rate === null && online ? (
            <SecondaryAction
              label={complianceCopy.changeRange}
              onPress={onChangeRange}
            />
          ) : null}
          <Press
            label={complianceCopy.howCounted}
            state={{ expanded: explaining }}
            onPress={() => setExplaining((shown) => !shown)}
            style={[
              styles.inline,
              styles.explainer,
              {
                minHeight: touchTarget[platform].size,
                borderColor: colors.hairline,
              },
            ]}
          >
            <Icon name="info" size={17} color={colors.textSecondary} />
            <HumText
              type="body"
              color={colors.textPrimary}
              style={[styles.fill, styles.strong]}
            >
              {complianceCopy.howCounted}
            </HumText>
            <Icon
              name={explaining ? "chevron-down" : "chevron-right"}
              size={16}
              color={colors.textSecondary}
            />
          </Press>
          {explaining &&
            [definition.metric, definition.target, definition.route].map(
              (text) =>
                text ? (
                  <HumText key={text} type="body" color={colors.textSecondary}>
                    {text}
                  </HumText>
                ) : null,
            )}
        </NumberCard>
      </View>
      <GroupNumbers totals={site} group={siteGroup} onOpen={onOpenCycles} />
      {lead === "comparison" ? null : comparison}
      {copy.crews.length > 0 ? (
        <Section
          foldable
          title={complianceCopy.byCrew}
          foot={complianceCopy.crewNote}
        >
          {copy.crews.map((row) => (
            <GroupRow
              key={row.crew?.id ?? "none"}
              group={{ kind: "crew", crew: row.crew }}
              totals={row}
              onOpen={onOpenGroup}
            />
          ))}
        </Section>
      ) : null}
      {copy.assets.length > 0 ? (
        <Breakdown kind="asset" copy={copy} onOpen={onOpenGroup} />
      ) : null}
      {copy.locations?.length ? (
        <Breakdown kind="location" copy={copy} onOpen={onOpenGroup} />
      ) : null}
      {copy.plans?.length ? (
        <Breakdown kind="plan" copy={copy} onOpen={onOpenGroup} />
      ) : null}
      {copy.switched_off.list.length > 0 ? (
        <Section
          title={complianceCopy.offTitle}
          foot={offNote(copy.switched_off.pms, copy.switched_off.cycles)}
        >
          {copy.switched_off.list.map((row) => (
            <SwitchedOffRow key={row.pm.id} row={row} timeZone={timeZone} />
          ))}
        </Section>
      ) : null}
    </>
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
  onOpen,
}: {
  totals: PmComplianceTotals;
  group: PmComplianceGroup;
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
      <CountedList totals={totals} group={group} onOpen={onOpen} />
    </>
  );
}

function CountedList({
  totals,
  group,
  onOpen,
}: {
  totals: PmComplianceTotals;
  group: PmComplianceGroup;
  onOpen: (scope: PmComplianceScope) => void;
}) {
  return (
    <>
      <Section
        foldable
        title={`${complianceCopy.counted} · ${countedNote(totals.due)}`}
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
  const { colors, platform } = useShell();
  const live = opens(count);
  const ink = live ? colors.textPrimary : colors.textMuted;
  const value = [share === null ? null : rateText(share), String(count)]
    .filter((part): part is string => part !== null)
    .join(" · ");
  const body = (
    <>
      <Icon name={outcomeIcons[outcome]} size={18} color={ink} />
      <HumText type="body-large" color={ink} style={styles.fill}>
        {outcomeText(outcome)}
      </HumText>
      <HumText
        type="body-large"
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
  const row = [styles.outcome, { minHeight: platform === "ios" ? 44 : 56 }];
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
  const { colors } = useShell();
  return (
    <View accessible style={styles.block}>
      <HumText type="row-title" color={colors.textPrimary}>
        {row.pm.name}
      </HumText>
      <MetaLine parts={offMeta(row)} type="meta" color={colors.textSecondary} />
      {row.periods.map((period) => (
        <View key={period.at} style={styles.lines}>
          {period.reason ? (
            <HumText type="body" color={colors.textPrimary}>
              {quoteText(period.reason)}
            </HumText>
          ) : null}
          <HumText type="body" color={colors.textSecondary}>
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
  const { colors } = useShell();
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
        <HumText type="row-title" color={colors.textPrimary}>
          {cycle.pm.name}
        </HumText>
        <View>
          <MetaLine
            parts={meta.slice(0, 2)}
            type="meta"
            color={colors.textSecondary}
          />
          <MetaLine
            parts={meta.slice(2)}
            type="meta"
            color={colors.textSecondary}
          />
        </View>
        <View style={styles.inline}>
          <Icon
            name={outcomeIcons[cycle.outcome]}
            size={16}
            color={colors.textPrimary}
          />
          <HumText type="body" color={colors.textPrimary} style={styles.fill}>
            {status}
          </HumText>
        </View>
        {extra.map((text) => (
          <HumText key={text} type="body" color={colors.textSecondary}>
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
        <HumText type="body" color={colors.textPrimary} style={styles.strong}>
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
  const { colors } = useShell();
  const { pm, work_order: order } = row;
  const name = pm.name ?? pm.number ?? recoveryCopy.title;
  const meta = recoveryMeta(row);
  const status = recoveryStatusText(row);
  const missing = recoveryMissingText(row);
  const body = (
    <>
      <View style={[styles.fill, styles.lines]}>
        <HumText type="row-title" color={colors.textPrimary}>
          {name}
        </HumText>
        <MetaLine parts={meta} type="meta" color={colors.textSecondary} />
        <View style={styles.inline}>
          <Icon
            name={recoveryIcons[row.status ?? "unknown"]}
            size={16}
            color={colors.textPrimary}
          />
          <HumText type="body" color={colors.textPrimary} style={styles.fill}>
            {status}
          </HumText>
        </View>
        {missing ? (
          <HumText type="body" color={colors.textSecondary}>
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
        <HumText type="body" color={colors.textPrimary} style={styles.strong}>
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
          <View style={[styles.pick, { borderColor: colors.controlLine }]}>
            {picked ? (
              <Icon name="check" size={16} color={colors.textPrimary} />
            ) : null}
          </View>
          <HumText type="body" color={colors.textPrimary}>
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
  tabular: { fontVariant: ["tabular-nums"] },
  inline: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  section: { gap: spacing.sm },
  explainer: { borderTopWidth: StyleSheet.hairlineWidth },
  lines: { gap: spacing.unit },
  number: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: spacing.xl,
    rowGap: spacing.sm,
    alignItems: "center",
  },
  complianceRate: {
    fontSize: 44,
    lineHeight: 50,
    letterSpacing: -0.7,
    fontWeight: "600",
  },
  target: { gap: spacing.unit, maxWidth: "100%" },
  legend: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: spacing.sm,
    rowGap: spacing.sm,
  },
  legendButton: { justifyContent: "center", maxWidth: "100%" },
  legendValue: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.unit,
    borderRadius: radius.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
  },
  outcomeBar: {
    flexDirection: "row",
    gap: 2,
    height: 8,
    borderRadius: radius.sm,
    overflow: "hidden",
  },
  marker: { width: 9, height: 9, borderRadius: 3 },
  pill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.unit,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  card: {
    borderRadius: radius.sheet,
    padding: spacing.lg,
    gap: spacing.md,
  },
  range: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.md,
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
  pick: {
    width: 22,
    height: 22,
    borderWidth: 1,
    borderRadius: radius.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  cycle: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
});
