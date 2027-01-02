import { t } from "@hum/i18n/mobile";
import { t as sessionText } from "@hum/i18n/session";
import {
  type AppRequestSender,
  askBacklogScope,
  askBacklogView,
  type BacklogFilters,
  backlogCopy,
  can,
  countUnread,
  crewHomeView,
  currentSite,
  type FirstWeekStep,
  firstWeekProgress,
  flagsScope,
  humMarkTiles,
  type LabelRecord,
  mayHere,
  openingBacklogView,
  type PmComplianceViewSettings,
  type PmRecoveryPlanApi,
  purchaseCopy,
  type Session,
  siteToday,
  UNDO_MS,
  withNotificationsRead,
} from "@hum/session";
import {
  humTheme,
  iconSize,
  motion as motionTokens,
  type NativePlatform,
  radius,
  shadows,
  spacing,
} from "@hum/tokens";
import {
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AccessibilityInfo,
  Animated,
  AppState,
  Easing,
  type HostInstance,
  RefreshControl,
  type ScrollViewInstance,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from "react-native-svg";
import { queueCopy } from "../agent-proposals/copy.ts";
import {
  proposalsWaiting,
  type QueueTarget,
} from "../agent-proposals/model.ts";
import {
  type InboxProposals,
  type PhoneProposals,
  proposalItemId,
  proposalOfItem,
} from "../agent-proposals/phone.ts";
import type { AgentProposals } from "../agent-proposals/useAgentProposals.ts";
import { ApprovalScreen } from "../approvals/ApprovalScreen";
import { heldSimilar } from "../approvals/held-similar.ts";
import {
  approvalDestination,
  backFromReview,
  orderWithApprovalBack,
  type ReviewOrigin,
  reviewFromOrder,
} from "../approvals/review.ts";
import type { PhoneApprovals } from "../approvals/useApprovals.ts";
import { useTappedApproval } from "../approvals/useTappedApproval.ts";
import {
  type AskHum,
  AskHumPanel,
  AskHumRestore,
  AskHumTrigger,
  type AskParts,
  useAskPage,
} from "../ask/AskHum";
import {
  type AskedChart,
  askedChartNote,
  askedTitle,
} from "../ask/chart-scope.ts";
import { askPmFilters, askPmNote } from "../ask/pm-scope.ts";
import {
  askBacklogChange,
  askReviewStands,
  askScopeHere,
  askWholeSite,
  CITED_WAIT_MS,
  sameAskScope,
} from "../ask/session.ts";
import { OptionSheet } from "../asset-types/ui";
import { StopLead, StopsSheet } from "../assets/Stops";
import type { RecordPick } from "../audit/model.ts";
import type { BacklogRange } from "../backlog/api.ts";
import { BacklogChangeSection } from "../backlog/BacklogChangeSection";
import { BacklogScreen } from "../backlog/BacklogScreen";
import type { BacklogChangeStore } from "../backlog/change-store.ts";
import type { BacklogStore } from "../backlog/store.ts";
import { FirstWeekCard } from "../first-week/FirstWeekCard";
import { FirstWeekPage } from "../first-week/FirstWeekPage";
import type { Suggested } from "../first-week/FirstWeekSuggestion";
import { WaitingCard } from "../first-week/FirstWeekWaiting";
import { firstWeekView, waitingFor } from "../first-week/model.ts";
import {
  afterTab,
  type FirstWeekPlace,
  openSource,
  openStep,
  type ReadyWork,
} from "../first-week/place.ts";
import { reportInFront } from "../first-week/report.ts";
import { type FirstWeekStore, firstWeekSite } from "../first-week/store.ts";
import { stillFits } from "../first-week/suggestion.ts";
import { useFirstWeekState } from "../first-week/useFirstWeek.ts";
import { AssetFlags, type AssetFlagsSource } from "../flags/AssetFlags";
import { flagCopy } from "../flags/copy.ts";
import {
  type FlagSaved,
  type FlagsOpen,
  FlagsScreen,
  type PhoneFlags,
} from "../flags/FlagsScreen";
import {
  flagTipLook,
  flagTipShows,
  type LeadReport,
  leadOn,
} from "../flags/tip.ts";
import { HomeInsight } from "../home/HomeInsight";
import {
  HomePanels,
  type HomePanelsProps,
  RolePanel,
  SiteLeadCard,
} from "../home/HomePanels";
import { HomeEditButton, HomeSaveBar } from "../home/HomeWidgets";
import { InsightJobs } from "../home/InsightJobs";
import type { InsightJobs as InsightJobsReader } from "../home/insight-jobs.ts";
import { backToHome, type HomeLeft, homeOffset } from "../home/leaving.ts";
import { backlogAskDates, type PhoneHome } from "../home/phone-home.ts";
import { RoleSections, RoleTodayScreen } from "../home/RoleTodayScreen";
import {
  contractsIdlePlate,
  insightPlace,
  type PanelSection,
  type RoleSection,
  type RoleTodayInput,
  refreshNotedOn,
  reviewFilled,
  roleTodayOf,
} from "../home/role-today.ts";
import { phoneHomeDestinations } from "../home/shortcuts.ts";
import {
  type HomeOpeners,
  useBacklogBefore,
  useHomeEditing,
  useHomeLayout,
  useHomeMonitor,
  useSiteRank,
} from "../home/usePhoneHome.ts";
import { inboxCopy, notificationCopy } from "../inbox/copy.ts";
import { type InboxActions, InboxTab } from "../inbox/InboxTab";
import type { Inbox, RecordRef } from "../inbox/model.ts";
import {
  FetchingRecord,
  type InboxList,
  type PhoneNotifications,
} from "../inbox/NotificationFeed";
import {
  inboxBadge,
  type RowTarget,
  summaryFeed,
  waitingRows,
} from "../inbox/notifications.ts";
import type { SwipeRead } from "../inbox/swipe-read.ts";
import { useReadUndo } from "../inbox/use-read-undo.ts";
import { useFeedOpening } from "../inbox/useFeedOpening.ts";
import { AssetSection } from "../locations/AssetSections";
import { type AssetsData, AssetsTab, useAssets } from "../locations/AssetsTab";
import type { PartsApi } from "../parts/api.ts";
import {
  PurchaseFixtureScreen,
  PurchaseHarness,
} from "../parts/PurchaseFixtureScreen";
import { PurchaseOrderLinkContext } from "../parts/PurchaseOrderLink.tsx";
import { PurchaseOrderNotice } from "../parts/PurchaseOrderNotice.tsx";
import type { PhonePurchases } from "../parts/purchase-order-api.ts";
import {
  type PurchaseTarget,
  purchaseTargetOf,
} from "../parts/purchase-target.ts";
import { ShortagePurchaseScreen } from "../parts/ShortagePurchaseScreen.tsx";
import { AssetSparePartsSection } from "../parts/SparePartsSection";
import { StockScreen } from "../parts/StockScreen";
import { TransferNotice } from "../parts/TransferNotice.tsx";
import { complianceCopy } from "../pm-compliance/copy.ts";
import type { CoverageStore } from "../pm-compliance/coverage-store.ts";
import {
  PM_COMPLIANCE_START,
  type PmComplianceRange,
  wholeSiteFilters,
} from "../pm-compliance/model.ts";
import {
  PmComplianceReport,
  useComplianceStore,
} from "../pm-compliance/PmComplianceScreens";
import type { PmPagePlace } from "../pm-compliance/page-model.ts";
import { RecoveryPlanSection } from "../pm-compliance/RecoveryPlanSection";
import type { ComplianceStore } from "../pm-compliance/store.ts";
import { AssetPmsSection } from "../pms/AssetPmsSection";
import { pmCopy } from "../pms/copy.ts";
import { orderUnit } from "../pms/meter-page.ts";
import { Layer, VersionPage } from "../pms/PmPages";
import { type PhonePms, PmsScreen } from "../pms/PmsScreen";
import { buttonLook } from "../primitives.ts";
import type { TapTarget } from "../push/receive.ts";
import { tapPlan } from "../push/tap.ts";
import { CustomReportScreen } from "../reports/CustomReportScreen";
import type { CombinedReportSource } from "../reports/combined-report-api.ts";
import type {
  CustomReportStore,
  PinnedChart,
} from "../reports/custom-report-store.ts";
import { exportEndText, overviewCopy } from "../reports/overview-copy.ts";
import {
  ReportsOverview,
  type ReportsOverviewProps,
} from "../reports/ReportsOverview";
import { type NowOpening, WorkReportScreen } from "../reports/WorkReportScreen";
import {
  type FilterName,
  nowTarget,
  workFilterChoices,
} from "../reports/work-report-model.ts";
import type { WorkReportStore } from "../reports/work-report-store.ts";
import {
  type ChosenRequestFilter,
  requestFilterOf,
} from "../requests/filter.ts";
import { shownLinkedStatus } from "../requests/linked.ts";
import {
  MyRequests,
  MyRequestsEntry,
  myRequestsTitle,
  type PhoneMyRequests,
} from "../requests/MyRequests";
import { type PhoneRequests, requestItemId } from "../requests/RequestsSection";
import { leaveOpenForms, useLeaveForm } from "../sites/leave-form.ts";
import { BackControl, useBackStep } from "../sites/ui";
import { CountedWorkPage } from "../work-orders/CountedWorkPage";
import { workOrderCopy } from "../work-orders/copy.ts";
import { onJobLayer, sameLayer, useJobLeft } from "../work-orders/job-layer.ts";
import type { ListChoice } from "../work-orders/list.ts";
import {
  cancelReasonOf,
  noWorkOrdersOf,
  placeOf,
} from "../work-orders/model.ts";
import { assetWorkOf } from "../work-orders/store.ts";
import { TodayScreen } from "../work-orders/TodayScreen";
import { RecordCovered } from "../work-orders/useRejectionSight";
import { WorkListTitle, WorkOrderList } from "../work-orders/WorkOrderList";
import {
  AssetWorkSection,
  NoWorkOrders,
  PhoneAssetDowntime,
  type PhoneWorkOrders,
  type WorkOrderOpen,
  WorkOrderScreens,
} from "../work-orders/WorkOrdersScreen";
import { useBack } from "./back-handler.ts";
import { addSheet, header, syncError, tabLabels, toast } from "./copy.ts";
import { SheetScrollView } from "./DetentSheet";
import { fabFill } from "./fab.ts";
import { useBottomInset, useTopInset } from "./frame";
import { showFullLabel } from "./full-label";
import { GuestAccount } from "./GuestAccount";
import { Icon, type IconName } from "./icons";
import { KeyboardRoom } from "./keyboard-room";
import {
  addFadeOf,
  chip,
  fabClearance,
  fabSize,
  headerGap,
  headerLayout,
  iconBarLayout,
  largeTextScale,
  messageLayout,
  messagePad,
  pageEndOf,
  rootTitleMaxScale,
  screenMargin,
  tabLabelMaxScale,
  tipCaret,
  tipClose,
  tipMaxWidth,
  touchTarget,
} from "./layout.ts";
import { HumMarkTile } from "./mark";
import { BarPill, BarText } from "./parts";
import { barPress } from "./parts-bar.ts";
import { BarInPlaceOfTabs, useKeyboardShown } from "./pinned-bar";
import {
  closePmAt,
  openPmFrom,
  orderAtRest,
  type PmsOpen,
  pmShownIn,
  showPmAt,
} from "./pm-trail.ts";
import { SheetButton, SheetRows, SheetSection, SiteSheet } from "./SiteSheet";
import { shortName } from "./session.ts";
import type { ManageOverlay, ScreenId } from "./sheet.ts";
import { type SyncPill, shellSyncPill, shownSyncError } from "./sync.ts";
import {
  type AddAction,
  addActions,
  addButton,
  barSelection,
  defaultTab,
  mayAdd,
  primaryAction,
  reaches,
  type TabBadge,
  type TabId,
  tabAfterChange,
  tabBadges,
  tabLayout,
  tabName,
} from "./tabs.ts";
import {
  HumText,
  LargeTitle,
  Press,
  ShellProvider,
  useShell,
  useShellStatus,
} from "./ui";
import { useJobWait } from "./use-job-wait.ts";
import {
  useTapInTheClear,
  type WindowHandle,
  windowsOver,
} from "./window-leave.ts";

type WorkOrderPageOpen = Extract<WorkOrderOpen, { kind: "page" }>;

const tabIcons: Record<TabId, IconName> = {
  home: "today",
  work: "work-order",
  scan: "scan-qr",
  stock: "part",
  requests: "request",
  inbox: "inbox",
  reports: "reports",
  assets: "asset",
  more: "more",
};

/** Every tab icon draws at the brand nav stroke (#678; web's NAV_STROKE). */
const navStroke = 1.75;

const messageDuration = 4000;

/** `--ease-out` from the motion tokens, as an RN easing. */
const easeOut = Easing.bezier(
  ...((motionTokens.easeOut.match(/[\d.]+/g) ?? []).map(Number) as [
    number,
    number,
    number,
    number,
  ]),
);

/**
 * Material 3 extended FAB: 16dp before the 24dp icon, 12dp to the label,
 * 20dp after it. Collapsed, the icon sits centred in the 56dp FAB.
 */
const extendedFab = { padStart: 16, icon: 24, gap: 12, padEnd: 20 };
const extendedLabelStart =
  extendedFab.padStart + extendedFab.icon + extendedFab.gap;

/** Room the extended FAB's label measures itself in (it never wraps). */
const fabLabelRoom = 320;

/** The Material 3 active indicator behind the selected tab's icon. */
const androidIndicator = { width: 64, height: 32 };

/** Android's bottom nav: 80dp tall plus the gesture inset (DESIGN.md "Patterns on every screen › Android"). */
const androidNavHeight = 80;
/** The Navigation Rail takes over from the bottom nav at this width. */
const railFrom = 600;
const railWidth = 80;

/** An Inbox item's bar: back to the list, its title and the sync pill when it has one. */
function InboxBar({
  back,
  title,
  background,
  onBack,
  pill,
  ask,
}: {
  back: string;
  /** Android's bar title when the pushed screen names itself, not its parent. */
  title?: string | undefined;
  background: string;
  onBack: () => void;
  /** The fetching screen's own pill in the sync pill's place (#409 rule 9). */
  pill?: SyncPill | undefined;
  ask?: AskParts | null;
}) {
  const { colors, platform, fontScale } = useShell();
  const status = useShellStatus();
  const { width } = useWindowDimensions();
  const sync = pill ?? shellSyncPill(status.sync);
  const askTrigger = ask?.trigger(true) ?? null;
  const layout = iconBarLayout({
    platform,
    fontScale,
    windowWidth: width,
    actions: !!ask,
    pillLabel: sync?.label ?? null,
  });
  // iOS: the sync pill's suffix gives way first, then the back pill steps
  // down, so neither crowds the bar (#717).
  const fit = useBackStep({
    parent: back,
    title: null,
    inset: screenMargin * 2,
    sync,
    trailing: askTrigger,
  });
  return (
    <View
      style={[styles.inboxNavigation, { backgroundColor: background }]}
      onLayout={fit.row.onLayout}
    >
      <BackControl label={back} step={fit.step} onPress={onBack} />
      {/* iOS names the list in the back pill; Android's arrow carries no
          words, so the Material 3 bar names it inline (#672 #673). */}
      {platform === "ios" ? (
        <View style={styles.fill} />
      ) : (
        <HumText
          type="body-large"
          color={colors.textPrimary}
          style={styles.fill}
          accessibilityRole="header"
        >
          {title ?? back}
        </HumText>
      )}
      {sync ? <BarPill fit={fit.pill ?? layout.pill} pill={sync} /> : null}
      {askTrigger}
      {fit.measure}
    </View>
  );
}

interface HeaderProps {
  session: Session;
  registerAdd?: { label: string; onPress: () => void; icon: IconName } | null;
  title: string;
  onOpenSheet: () => void;
  onReview?: () => void;
  onScan: (() => void) | undefined;
  ask?: AskParts | null;
}

/** The Hum mark, the site chip, the sync pill when it has one and Scan: the row that stays pinned. */
function HeaderBar({
  session,
  registerAdd,
  onOpenSheet,
  onReview,
  onScan,
  ask,
}: Omit<HeaderProps, "title">) {
  const { colors, scheme, platform, fontScale } = useShell();
  const status = useShellStatus();
  const { width } = useWindowDimensions();
  const site = currentSite(session);
  const sync = shellSyncPill(status.sync);
  const layout = headerLayout({
    platform,
    fontScale,
    windowWidth: width,
    siteCode: site.code,
    pillLabel: sync?.label ?? null,
    pillWord: sync?.word,
    ask: !!ask,
    add: !!registerAdd,
    scan: !!onScan,
  });
  const target = touchTarget[platform];
  const dark = scheme === "dark";
  return (
    <View style={styles.topRow}>
      <HumMarkTile
        size={humMarkTiles.rootBar.tile}
        radius={humMarkTiles.rootBar.radius}
        mark={humMarkTiles.rootBar.mark}
        label={header.hum}
      />
      <Press
        label={header.siteChip(site.name)}
        onPress={onOpenSheet}
        onLongPress={showFullLabel?.bind(null, site.code)}
        largeContentTitle={platform === "ios" ? site.code : undefined}
        hitSlop={(target.size - chip.height) / 2}
        style={[
          styles.chip,
          {
            backgroundColor: dark ? colors.canvas : colors.surface,
            borderColor: colors.controlLine,
          },
          !layout.initials && styles.chipCodeOnly,
        ]}
      >
        {layout.initials ? (
          <View
            style={[styles.avatar, { backgroundColor: colors.surfaceElevated }]}
          >
            <HumText type="meta" color={colors.textPrimary} maxScale={1}>
              {session.person.initials}
            </HumText>
          </View>
        ) : null}
        <BarText
          label="siteChip"
          color={colors.textPrimary}
          style={styles.chipCode}
        >
          {site.code}
        </BarText>
        {layout.chevron ? (
          <Icon
            name="chevron-down"
            size={chip.chevron[platform]}
            color={colors.textSecondary}
          />
        ) : null}
      </Press>
      <View style={styles.topRowEnd}>
        {sync ? (
          <BarPill fit={layout.pill} pill={sync} onReview={onReview} />
        ) : null}
        {ask?.trigger(sync !== null || !!registerAdd)}
        {onScan ? (
          <Press
            label={header.scan}
            onPress={onScan}
            style={[
              styles.scan,
              { width: target.size, height: target.size },
              platform === "ios" && {
                backgroundColor: colors.surface,
                borderColor: colors.controlLine,
                borderWidth: 1,
              },
            ]}
          >
            <Icon name="scan" color={colors.textPrimary} />
          </Press>
        ) : null}
        {registerAdd && (
          <Press
            label={registerAdd.label}
            onPress={registerAdd.onPress}
            style={{
              width: target.size,
              height: target.size,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <View
              style={{
                width: platform === "ios" ? 30 : 38,
                height: platform === "ios" ? 30 : 38,
                backgroundColor: colors.ctaPrimaryBg,
                borderRadius: platform === "ios" ? 15 : 12,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Icon
                name={registerAdd.icon}
                color={colors.ctaPrimaryFg}
                size={21}
              />
            </View>
          </Press>
        )}
      </View>
    </View>
  );
}

function HeaderTitle({
  session,
  title,
}: Pick<HeaderProps, "session" | "title">) {
  const { colors } = useShell();
  const site = currentSite(session);
  const subtitle = `${site.name} · ${shortName(session.person.name)}`;
  return (
    <View style={styles.headerTitle}>
      <LargeTitle text={title} kind="root" maxScale={rootTitleMaxScale} />
      <HumText type="body" color={colors.textSecondary}>
        {subtitle}
      </HumText>
    </View>
  );
}

function TabBadgeView({
  badge,
  maxScale,
  inline = false,
}: {
  badge: TabBadge;
  maxScale: number;
  /** In a row (More's Inbox row), not over a tab's icon. */
  inline?: boolean;
}) {
  const { colors } = useShell();
  const crimson = badge.tone === "crimson";
  return (
    <View
      style={[
        styles.badge,
        inline && styles.inlineBadge,
        { backgroundColor: crimson ? colors.countBg : colors.textPrimary },
      ]}
    >
      <HumText
        type="meta"
        tabular
        maxScale={maxScale}
        color={crimson ? colors.textOnFill : colors.surface}
        style={crimson ? undefined : styles.neutralBadgeText}
      >
        {badge.count.toLocaleString("en-US")}
      </HumText>
    </View>
  );
}

function TabItems({
  items,
  active,
  badges,
  rail = false,
  onSelect,
}: {
  /** The bar's items in order (`tabLayout`). */
  items: readonly TabId[];
  /** The item drawn as current (`barSelection`). */
  active: TabId;
  /**
   * The Inbox's one badge (#409), on `Inbox` or on `More` while Inbox is in
   * it: crimson for items to review, otherwise neutral (ink fill,
   * sheet-coloured 11).
   */
  badges: Partial<Record<TabId, TabBadge>>;
  /** Android's Navigation Rail at 600dp and up: the same items, stacked. */
  rail?: boolean;
  onSelect: (tab: TabId) => void;
}) {
  const { colors, platform } = useShell();
  const ios = platform === "ios";
  const indicator = colors.tabCurrentBg;
  return (
    <View
      accessibilityRole="tablist"
      style={[rail ? styles.railItems : styles.tabItems, ios && styles.fill]}
    >
      {items.map((id) => {
        const selected = id === active;
        const color = selected ? colors.tabCurrentFg : colors.textSecondary;
        const labelColor = selected && !ios ? colors.textPrimary : color;
        const badge = badges[id];
        return (
          <Press
            key={id}
            role="tab"
            // The label, and More's Inbox badge, whole at every text size.
            label={tabName(id, badge)}
            state={{ selected }}
            largeContentTitle={ios ? tabLabels[id] : undefined}
            onPress={() => onSelect(id)}
            style={[
              ios ? styles.iosTab : styles.androidTab,
              rail && styles.railTab,
              { minHeight: touchTarget[platform].size },
              ios && selected && { backgroundColor: indicator },
            ]}
          >
            <View style={!ios && styles.androidIndicator}>
              {!ios && selected ? (
                // An SVG pill, not a View background: a live light/dark
                // switch redrew the mounted native background square (#62).
                <Svg
                  pointerEvents="none"
                  style={StyleSheet.absoluteFill}
                  accessible={false}
                  importantForAccessibility="no-hide-descendants"
                >
                  <Rect
                    width="100%"
                    height="100%"
                    rx={androidIndicator.height / 2}
                    ry={androidIndicator.height / 2}
                    fill={indicator}
                  />
                </Svg>
              ) : null}
              <Icon name={tabIcons[id]} color={color} strokeWidth={navStroke} />
              {badge ? (
                <TabBadgeView
                  badge={badge}
                  maxScale={tabLabelMaxScale[platform]}
                />
              ) : null}
            </View>
            <HumText
              type="meta"
              color={labelColor}
              maxScale={tabLabelMaxScale[platform]}
              // A bar item keeps one line so five fit at 360dp and 375pt; only
              // the largest text sizes cut it short, its name kept whole.
              lines={{ normal: 1, large: 1 }}
              style={[styles.center, selected && styles.selectedLabel]}
            >
              {tabLabels[id]}
            </HumText>
          </Press>
        );
      })}
    </View>
  );
}

function Fab({
  label,
  largeContentTitle,
  onPress,
  icon = "plus",
}: {
  label: string;
  /** iOS: the Large Content Viewer's title, when the icon stands for one action. */
  largeContentTitle?: string | undefined;
  onPress: () => void;
  icon?: IconName;
}) {
  const { colors, scheme, platform } = useShell();
  const fill = fabFill(colors);
  const dark = scheme === "dark";
  return (
    <Press
      label={label}
      largeContentTitle={largeContentTitle}
      onPress={onPress}
      style={[
        styles.fab,
        {
          backgroundColor: fill.bg,
          borderRadius: platform === "ios" ? radius.pill : 16,
          boxShadow: dark ? undefined : shadows.light.float,
        },
      ]}
    >
      <Icon
        name={icon}
        size={icon === "plus" ? 28 : 24}
        strokeWidth={2}
        color={fill.fg}
      />
    </Press>
  );
}

/**
 * iOS: the floating tab bar and, 12pt beside it, the detached round `+`
 * (#857). `+` is the same 56pt circle for every role; when `Request` is the
 * one add action it opens the request form and is named `Request`. With no
 * add action the bar centres.
 */
function IosBottom({
  items,
  active,
  badges,
  onSelect,
  add,
  bottom,
  onHeight,
}: {
  items: readonly TabId[];
  active: TabId;
  badges: Partial<Record<TabId, TabBadge>>;
  onSelect: (tab: TabId) => void;
  add: {
    label: string;
    onPress: () => void;
    icon: IconName;
    request: boolean;
  } | null;
  bottom: number;
  onHeight: (height: number) => void;
}) {
  const { colors, scheme } = useShell();
  const dark = scheme === "dark";
  return (
    <View
      style={[styles.iosBottom, { bottom }]}
      onLayout={(e) => onHeight(e.nativeEvent.layout.height)}
      pointerEvents="box-none"
    >
      {items.length > 0 ? (
        <View
          style={[
            styles.iosBar,
            !add && styles.iosBarCentred,
            {
              backgroundColor: colors.surface,
              borderColor: dark ? colors.hairlineStrong : colors.hairline,
              boxShadow: dark ? undefined : shadows.light.float,
            },
          ]}
        >
          <TabItems
            items={items}
            active={active}
            badges={badges}
            onSelect={onSelect}
          />
        </View>
      ) : (
        <View style={styles.fill} />
      )}
      {add ? (
        <View style={styles.fabSlot}>
          <Fab
            label={add.label}
            largeContentTitle={add.request ? add.label : undefined}
            onPress={add.onPress}
            icon={add.icon}
          />
        </View>
      ) : null}
    </View>
  );
}

/**
 * The Android flag FAB: a Material 3 extended FAB `Flag equipment` while the
 * list is at its top, condensed to the icon once it scrolls (and extended
 * again back at the top). Width and label fade follow the segment motion;
 * under Reduce Motion it changes at once.
 */
function ExtendedFab({
  label,
  text,
  icon,
  extended,
  onPress,
}: {
  label: string;
  text: string;
  icon: IconName;
  extended: boolean;
  onPress: () => void;
}) {
  const { colors, scheme, motion } = useShell();
  const fill = fabFill(colors);
  const dark = scheme === "dark";
  const [textWidth, setTextWidth] = useState<number | null>(null);
  const open = useRef(new Animated.Value(extended ? 1 : 0)).current;
  useEffect(() => {
    const run = Animated.timing(open, {
      toValue: extended ? 1 : 0,
      duration: motion.settle.morph.enter,
      easing: easeOut,
      useNativeDriver: false,
    });
    run.start();
    return () => run.stop();
  }, [extended, motion.settle.morph.enter, open]);
  const full =
    textWidth === null
      ? fabSize
      : Math.max(fabSize, extendedLabelStart + textWidth + extendedFab.padEnd);
  return (
    <Animated.View
      style={[
        styles.extendedFab,
        {
          width: open.interpolate({
            inputRange: [0, 1],
            outputRange: [fabSize, full],
          }),
          backgroundColor: fill.bg,
          boxShadow: dark ? undefined : shadows.light.float,
        },
      ]}
    >
      <View style={styles.extendedFabClip}>
        <Press label={label} onPress={onPress} style={styles.extendedFabPress}>
          <Icon
            name={icon}
            size={extendedFab.icon}
            strokeWidth={2}
            color={fill.fg}
          />
          <Animated.View
            pointerEvents="none"
            style={[styles.extendedFabLabel, { opacity: open }]}
          >
            <HumText
              type="body"
              color={fill.fg}
              // The extended FAB measures its one-line label to size itself.
              lines={{ normal: 1, large: 1 }}
              maxScale={tabLabelMaxScale.android}
              style={styles.fabText}
              onLayout={(e) =>
                setTextWidth(Math.ceil(e.nativeEvent.layout.width))
              }
            >
              {text}
            </HumText>
          </Animated.View>
        </Press>
      </View>
    </Animated.View>
  );
}

/**
 * The one-time flag tip on an asset page (DESIGN.md `53-24`, `53-33`),
 * anchored above the flag FAB: an iOS popover with a caret pointing at the
 * FAB, an Android rich tooltip card. It is drawn unseen first, so the shell
 * can measure it (`onFrame`, its top in the shell) and keep it a bubble only
 * where it fits (#979); once `shown`, it fades in (and rises 8pt unless
 * Reduce Motion is on).
 */
function FlagTip({
  title,
  body,
  bottom,
  shown: placed,
  onFrame,
  onClose,
}: {
  title: string;
  body: string;
  bottom: number;
  shown: boolean;
  onFrame: (frame: { top: number }) => void;
  onClose: () => void;
}) {
  const { colors, scheme, platform, reduceMotion, motion } = useShell();
  const ios = platform === "ios";
  const dark = scheme === "dark";
  const bg = ios
    ? colors.surface
    : dark
      ? colors.surfaceElevated
      : colors.surfaceSubtle;
  const shown = useRef(new Animated.Value(0)).current;
  const fade = motion.fadeDuration;
  const popover = motion.settle.popover.enter;
  useEffect(() => {
    if (!placed) return;
    const run = Animated.timing(shown, {
      toValue: 1,
      duration: reduceMotion ? fade : popover,
      easing: easeOut,
      useNativeDriver: true,
    });
    run.start();
    AccessibilityInfo.announceForAccessibility(`${title}. ${body}`);
    return () => run.stop();
  }, [placed, shown, reduceMotion, fade, popover, title, body]);
  return (
    <Animated.View
      pointerEvents={placed ? "box-none" : "none"}
      accessibilityElementsHidden={!placed}
      importantForAccessibility={placed ? "auto" : "no-hide-descendants"}
      // Its layout, not its rise: the transform isn't in it.
      onLayout={(e) => onFrame({ top: e.nativeEvent.layout.y })}
      style={[
        styles.tip,
        {
          bottom,
          opacity: shown,
          transform: reduceMotion
            ? []
            : [
                {
                  translateY: shown.interpolate({
                    inputRange: [0, 1],
                    outputRange: [spacing.sm, 0],
                  }),
                },
              ],
        },
      ]}
    >
      <View
        accessibilityLiveRegion="polite"
        style={[
          styles.tipCard,
          {
            backgroundColor: bg,
            borderRadius: ios ? radius.lg : radius.md,
            borderColor: dark ? colors.hairlineStrong : colors.hairline,
            boxShadow: dark ? undefined : shadows.light.float,
          },
        ]}
      >
        <View style={styles.tipText}>
          <HumText type="title-section" color={colors.textPrimary}>
            {title}
          </HumText>
          <HumText type="body" color={colors.textSecondary}>
            {body}
          </HumText>
        </View>
        <Press
          label={flagCopy.close}
          onPress={onClose}
          hitSlop={(touchTarget[platform].size - tipClose) / 2}
          style={styles.tipClose}
        >
          <Icon name="close" size={16} color={colors.textSecondary} />
        </Press>
      </View>
      {ios ? (
        <Svg
          width={tipCaret.width}
          height={tipCaret.height}
          style={styles.tipCaret}
          accessible={false}
        >
          <Path
            d={`M0 0L${tipCaret.width / 2} ${tipCaret.height}L${tipCaret.width} 0Z`}
            fill={bg}
          />
        </Svg>
      ) : null}
    </Animated.View>
  );
}

/** Site flag lists. Only reviewers see the pending count. */
function FlagEntries({
  flags,
  onOpen,
}: {
  flags: PhoneFlags;
  onOpen: (open: FlagsOpen) => void;
}) {
  const { colors, platform } = useShell();
  const waiting = flags.flags.filter((f) => f.status === "waiting").length;
  const entry = (label: string, list: "handle" | "yours", count?: number) => (
    <Press
      label={
        count === undefined
          ? label
          : `${label}, ${count.toLocaleString("en-US")}`
      }
      onPress={() => onOpen({ kind: "list", list })}
      style={[styles.flagEntry, { minHeight: touchTarget[platform].size }]}
    >
      <Icon name="flag" size={18} color={colors.textSecondary} />
      <HumText type="body" color={colors.textPrimary} style={styles.flagLabel}>
        {label}
      </HumText>
      {count === undefined ? null : (
        <HumText
          type="body"
          tabular
          color={count > 0 ? colors.textPrimary : colors.textSecondary}
        >
          {count.toLocaleString("en-US")}
        </HumText>
      )}
    </Press>
  );
  return (
    <View style={styles.flagEntries}>
      {flags.mayHandle ? entry(flagCopy.toHandle, "handle", waiting) : null}
      {flags.mayFlag ? entry(flagCopy.yours, "yours") : null}
    </View>
  );
}

/** A message card's text, optional second line and action (default `OK`, which closes it). */
interface Later {
  approval?: true;
  text: string;
  offlineBody?: string | null;
  action?: { label: string; onPress: () => void };
  /** How long it shows, if not `messageDuration`. */
  ms?: number;
}

type Message =
  | ({ kind: "later"; body: string | null } & Later)
  | { kind: "sync-error"; queued: number };

export function MessageCard({
  message,
  onAction,
}: {
  message: Message;
  onAction: () => void;
}) {
  const { colors, scheme, platform, fontScale, motion } = useShell();
  const { width } = useWindowDimensions();
  const ios = platform === "ios";
  const dark = scheme === "dark";
  const snack = dark ? humTheme.light : humTheme.dark;
  // iOS: the message beside one outlined action (DESIGN.md *Toasts*), the
  // standard secondary; Android keeps the M3 snackbar's text action.
  const outline = buttonLook(colors, scheme, "secondary", "default", motion);
  const look = ios
    ? {
        bg: colors.surface,
        text: colors.textPrimary,
        body: colors.textSecondary,
        action: outline.color,
      }
    : {
        bg: dark ? snack.surfaceSubtle : snack.surfaceElevated,
        text: snack.textPrimary,
        body: snack.textSecondary,
        action: snack.focus,
      };
  const action =
    message.kind === "later"
      ? (message.action?.label ?? toast.ok)
      : syncError.action;
  const title = message.kind === "later" ? message.text : syncError.title;
  const body =
    message.kind === "later"
      ? (message.body ?? null)
      : syncError.body(message.queued);
  const target = touchTarget[platform].size;
  const bodyRole = ios ? "body" : "meta";
  const layout = messageLayout({
    platform,
    fontScale,
    windowWidth: width,
    text: body ?? title,
    textRole: body === null ? "body" : bodyRole,
    action,
  });
  const stacked = layout.action === "own-row";
  return (
    <View
      accessibilityLiveRegion="polite"
      style={[
        styles.message,
        stacked && styles.messageStacked,
        {
          backgroundColor: look.bg,
          borderRadius: ios ? radius.sheet : radius.md,
          borderColor: ios && dark ? colors.hairlineStrong : "transparent",
          boxShadow: dark ? undefined : shadows.light.float,
        },
      ]}
    >
      <View style={[styles.messageText, !stacked && styles.fill]}>
        {body === null ? (
          <HumText type="body" color={look.text}>
            {title}
          </HumText>
        ) : (
          <>
            <HumText type="body" color={look.text} style={styles.selectedLabel}>
              {title}
            </HumText>
            <HumText
              type={bodyRole}
              color={look.body}
              style={!ios && styles.regular}
            >
              {body}
            </HumText>
          </>
        )}
      </View>
      <Press
        label={action}
        onPress={onAction}
        style={[
          styles.messageAction,
          stacked && styles.messageActionStacked,
          { minWidth: target, minHeight: target },
          ios && {
            backgroundColor: outline.backgroundColor,
            borderColor: outline.borderColor,
            borderWidth: outline.borderWidth,
            borderRadius: radius.md,
          },
        ]}
      >
        <HumText type="body" color={look.action} style={styles.selectedLabel}>
          {action}
        </HumText>
      </Press>
    </View>
  );
}

export interface PhoneShellProps {
  platform: NativePlatform;
  session: Session;
  /** A message shown once when the shell opens, such as first run's done toast. */
  openingMessage?: string;
  onSiteChange: (siteCode: string) => boolean;
  screen?: ManageOverlay | null;
  accessibilityHidden: boolean;
  /** `back` names what is under it, where that isn't Manage. */
  onOpenScreen: (id: ManageOverlay, back?: string) => void;
  /** Opens the rule a pause notice names, over the Inbox. */
  onOpenRule: (id: string) => void;
  auditPlace?: RecordPick | null;
  onAuditPlaceOpened?: () => void;
  /** A tapped push waiting to open (#414). */
  pushTap?: TapTarget | null;
  onPushTapOpened?: () => void;
  /** The tap opens nothing, and whatever is up stays as it is. */
  onPushTapDropped?: () => void;
  onExportNoticeBottom?: (bottom: number) => void;
  /** Live asset types the phone last saw at this site, for the sheet's row. */
  typesCount: number | null;
  onSignOut: () => void;
  onRetrySync: () => void;
  /** The current site's locations, read from and written to the phone's store. */
  locations: AssetsData;
  onAssetsVisible: (visible: boolean) => void;
  assetCost?:
    | ((id: string, openOrder: (id: string) => void) => ReactNode)
    | undefined;
  /** An asset's Meters group (#517); `notify` shows a message from the shell. */
  assetMeters?:
    | ((
        id: string,
        page: { retired: boolean; openActivity: () => void },
        notify: (message: { text: string; body: string | null }) => void,
      ) => ReactNode)
    | undefined;
  /**
   * `Report a problem` on an asset page (#905): how the person may send a
   * request at the site in use, and how to open the report sheet.
   */
  reportProblem?: {
    sender: AppRequestSender | null;
    open: (assetId: string) => void;
  };
  /** The Conflict Inbox on this phone (#76). */
  inbox: {
    data: Inbox;
    deviceId: string;
    nameOf: (id: string) => string | undefined;
    actions: Omit<InboxActions, "openRecord">;
    /** The Requests section (#168): left out for anyone who doesn't triage. */
    requests?: PhoneRequests | undefined;
    /** The notification feed (#409); left out for anyone without one. */
    feed?: PhoneNotifications | undefined;
    approvals?: PhoneApprovals | null;
    /** Outside agents' proposals (#572); the queue is hidden where the person decides none. */
    proposals?: { queue: AgentProposals; phone: PhoneProposals } | undefined;
  };
  sheetFooter?: ReactNode;
  /** Equipment flags at the open site (#98); left out where the person may neither flag nor handle. */
  flags?: PhoneFlags;
  /** Photos Hum keeps on an asset from flags, which every reader sees (#98). */
  keptPhotos?: Pick<AssetFlagsSource, "keptOf" | "remotePhoto" | "photoOf">;
  workOrders?: PhoneWorkOrders;
  /** Asset PMs at the open site (#518); left out for anyone who may not read them. */
  pms?: PhonePms;
  onViewTypeDefaults?: (typeId: string, assetName: string) => void;
  ownRequests?: PhoneMyRequests | null;
  /** When this phone last pulled, for Today's saved-copy note (#861). */
  syncedAt?: number | null;
  /** PM compliance at the open site, for anyone but a guest who reads its records (#523, #1263). */
  compliance?: ComplianceStore | null;
  /** The machines there with no active PM, read live and never saved (#1709). */
  pmCoverage?: CoverageStore | null;
  /** Reviews and saves changes to the recovery list's work, for a Planner. */
  recoveryPlan?: PmRecoveryPlanApi | null;
  backlog?: BacklogStore | null;
  backlogChange?: BacklogChangeStore | null;
  /** Ask Hum, for anyone but a guest who reads the site's records. */
  ask?: AskHum | null;
  /** What Home reads live; null for a guest or without the site's records. */
  phoneHome?: PhoneHome | null;
  /** Where the shell puts the screens `phoneHome` opens. */
  homeOpeners?: { current: HomeOpeners };
  /** The Reports tab's overview, for the people `backlog` is for. */
  reportsOverview?:
    | (Pick<
        ReportsOverviewProps,
        | "overview"
        | "exporter"
        | "views"
        | "pmViews"
        | "pins"
        | "library"
        | "onLost"
      > & {
        /** The published custom report the person has open. */
        reader: CustomReportStore;
        combined: CombinedReportSource;
      })
    | null;
  /** The Work report that opens from Reports, for the same people. */
  workReport?: WorkReportStore | null;
  purchaseOrder?: PhonePurchases;
  /** The first Admin's six setup steps (#1517), and the address to import at. */
  firstWeek?: { store: FirstWeekStore; server: string } | null;
  /** Parts catalogue, storerooms, bins and fit links (#1102, #1104). */
  parts?: {
    api: PartsApi;
    openPartId: string | null;
    onClearOpenPart: () => void;
    onPrintLabel?: (records: readonly LabelRecord[]) => void;
    onFitChanged?: () => void;
  } | null;
}

export function PhoneShell(props: PhoneShellProps) {
  return (
    <ShellProvider platform={props.platform}>
      <Frame {...props} />
    </ShellProvider>
  );
}

function Frame({
  session,
  openingMessage,
  onSiteChange,
  screen,
  accessibilityHidden,
  onOpenScreen,
  onOpenRule,
  auditPlace,
  onAuditPlaceOpened,
  pushTap: pressedTap = null,
  onPushTapOpened,
  onPushTapDropped,
  onExportNoticeBottom,
  typesCount,
  onSignOut,
  onRetrySync,
  locations: locationData,
  onAssetsVisible,
  assetCost,
  assetMeters,
  reportProblem,
  inbox,
  sheetFooter,
  flags,
  keptPhotos,
  workOrders,
  pms,
  onViewTypeDefaults,
  ownRequests,
  syncedAt = null,
  compliance = null,
  pmCoverage = null,
  recoveryPlan = null,
  backlog = null,
  backlogChange = null,
  ask = null,
  phoneHome = null,
  homeOpeners,
  reportsOverview = null,
  workReport = null,
  parts = null,
  purchaseOrder,
  firstWeek = null,
}: PhoneShellProps) {
  const baseShell = useShell();
  const { scheme, platform, fontScale } = baseShell;
  const status = useShellStatus();
  const topInset = useTopInset();
  const safeBottom = useBottomInset();
  // A guest has only their assigned work and their account (#176).
  const guest = session.guest;
  const [chosen, setTab] = useState<TabId>(defaultTab);
  const [requestOpen, setRequestOpen] = useState<string | null>(null);
  const [stockRecordOpen, setStockRecordOpen] = useState(false);
  const [transferNotice, setTransferNotice] = useState<{
    id: string;
    siteId: string;
  } | null>(null);
  const [purchaseNotice, setPurchaseNotice] = useState<{
    target: PurchaseTarget | null;
    scope: string;
    api: PhonePurchases;
  } | null>(null);
  const [scannedStockActive, setScannedStockActive] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [todayRefreshCount, setTodayRefreshCount] = useState(0);
  const [refreshingSince, setRefreshingSince] = useState<number | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [later, setLater] = useState<Later | null>(
    openingMessage ? { text: openingMessage } : null,
  );
  const [dismissedError, setDismissedError] = useState<number | null>(null);
  const [measuredBar, setBarHeight] = useState(0);
  const [inboxNav, setInboxNav] = useState<{
    siteId: string;
    detailId?: string | null;
    list?: InboxList | null;
    origin?: ReviewOrigin;
    fetching?: (RecordRef & { proposalId?: string }) | null;
  } | null>(null);
  const [myRequestsSite, setMyRequestsSite] = useState<string | null>(null);
  // The request a Today row opened My requests on (#861); each opening sets it.
  const [myRequestFrom, setMyRequestFrom] = useState<string | null>(null);
  // The flag screens belong to the flags scope they opened in: a site switch
  // or a role change closes them, history and all (#98).
  const flagsKey = flags
    ? flagsScope(flags.personId, flags.siteId, {
        flag: flags.mayFlag,
        handle: flags.mayHandle,
      })
    : null;
  const [flagsOpenIn, setFlagsOpenIn] = useState<{
    open: FlagsOpen;
    scope: string;
  } | null>(null);
  const flagsOpen =
    flagsOpenIn !== null && flagsOpenIn.scope === flagsKey
      ? flagsOpenIn.open
      : null;
  const setFlagsOpen = (open: FlagsOpen | null) =>
    setFlagsOpenIn(open && flagsKey ? { open, scope: flagsKey } : null);
  useEffect(() => {
    setFlagsOpenIn((was) => (was && was.scope !== flagsKey ? null : was));
  }, [flagsKey]);
  /** Whether the Assets list has scrolled from its top (the Android flag FAB condenses). */
  const [listScrolled, setListScrolled] = useState(false);
  /**
   * Pressed notifications opened. A page one can open is keyed by it: Discard
   * drops its form even when the press is for the record already open.
   */
  const [presses, setPresses] = useState(0);
  const [tip, setTip] = useState<"waiting" | "showing" | "done">("waiting");
  const [startingAtSite, setStartingAtSite] = useState<string | null>(null);
  const [workOrderOpenIn, setWorkOrderOpenIn] = useState<{
    open: WorkOrderOpen;
    siteId: string;
  } | null>(null);
  // The PM screens sit over the shell; a site switch closes them. A work
  // order page is a Modal above them, so `Open PM` closes it and keeps it
  // on the trail for Back.
  const [pmTrailIn, setPmTrailIn] = useState<{
    siteId: string;
    pms: PmsOpen[];
  } | null>(null);
  const [complianceSite, setComplianceSite] = useState<string | null>(null);
  const [complianceView, setComplianceView] =
    useState<PmComplianceViewSettings | null>(null);
  const [complianceFilters, setComplianceFilters] = useState(wholeSiteFilters);
  const [complianceRange, setComplianceRange] =
    useState<PmComplianceRange | null>(null);
  /** How the report was left for a machine, while it is open again. */
  const [compliancePlace, setCompliancePlace] = useState<PmPagePlace | null>(
    null,
  );
  useComplianceStore(compliance);
  const [backlogSite, setBacklogSite] = useState<string | null>(null);
  useComplianceStore(backlog);
  useComplianceStore(reportsOverview?.exporter ?? null);
  const reader = reportsOverview?.reader ?? null;
  useComplianceStore(reader);
  // Held by its store, so another site, role or sign-in closes the page.
  const [customIn, setCustomIn] = useState<CustomReportStore | null>(null);
  const customOpen = reader !== null && customIn === reader;
  /** The Work report as it was opened. Another site or reader has its own. */
  const [workReportIn, setWorkReportIn] = useState<{
    store: WorkReportStore;
    /** The work orders behind one of its counts, over it. */
    counted: { choice: ListChoice } | null;
  } | null>(null);
  const workReportOpen =
    workReport !== null && workReportIn?.store === workReport;
  const countedWork =
    workReportOpen && workOrders ? (workReportIn?.counted ?? null) : null;
  const [askedChart, setAskedChart] = useState<AskedChart | null>(null);
  const backlogBefore = useBacklogBefore(phoneHome);
  const homeMonitor = useHomeMonitor(phoneHome);
  const homeAskDates = homeMonitor
    ? backlogAskDates(homeMonitor.widgets.backlog)
    : undefined;
  const homeLayout = useHomeLayout(phoneHome);
  const homeSiteRank = useSiteRank(phoneHome);
  const homeEditing = useHomeEditing(phoneHome);
  const [saveBarHeight, setSaveBarHeight] = useState(0);
  const [requestBar, setRequestBar] = useState(0);
  const homeScroll = useRef(0);
  const [homeLeft, setHomeLeft] = useState<HomeLeft | null>(null);
  // Held by its Home, so another site, role or sign-in closes the page.
  const [insightIn, setInsightIn] = useState<{
    home: PhoneHome;
    jobs: InsightJobsReader;
  } | null>(null);

  const [firstWeekIn, setFirstWeekIn] = useState<FirstWeekPlace | null>(null);
  const firstWeekState = useFirstWeekState(firstWeek?.store ?? null);
  const [readyWork, setReadyWork] = useState<ReadyWork | null>(null);
  /** The asset a link on another page opened, and that page's name. */
  const [linkedAsset, setLinkedAsset] = useState<{
    siteId: string;
    id: string;
    back: string;
    /** PM compliance opened it, over this tab and left like this. */
    report?: { tab: TabId; place: PmPagePlace };
  } | null>(null);

  const site = currentSite(session);
  const held = session.rolesAt[session.currentSiteCode] ?? [];
  const orderScope =
    purchaseOrder && !guest && held.some((role) => can(role, "readPurchases"))
      ? JSON.stringify([site.id, held])
      : null;
  useEffect(() => {
    setPurchaseNotice((notice) =>
      notice?.scope === orderScope && notice.api === purchaseOrder
        ? notice
        : null,
    );
  }, [orderScope, purchaseOrder]);
  const who = { held, guest: Boolean(guest) };
  const layout = tabLayout(who);
  // A site switch or role change that drops the open tab goes Home.
  const tab = tabAfterChange(chosen, layout);
  const register = tab === "work" && !!workOrders;
  /** Home while a person arranges it: `Save` over the tabs, and nothing to add. */
  const arranging =
    tab === "home" && homeEditing?.phase === "editing" ? homeEditing : null;
  const { colors } = baseShell;
  useEffect(() => {
    if (tab !== chosen) setTab(tab);
  }, [tab, chosen]);
  const insightJobs =
    tab === "home" && insightIn?.home === phoneHome ? insightIn : null;
  useEffect(() => {
    if (tab !== "home") setInsightIn(null);
  }, [tab]);
  const inboxShown = reaches(layout, "inbox");
  const hasRequestsTab = reaches(layout, "requests");
  // A request open on the Requests tab is the open site's.
  useEffect(() => {
    setRequestOpen(null);
    setHomeLeft(null);
    homeScroll.current = 0;
  }, [site.id]);
  const plans = held.some((r) => can(r, "planWorkOrders"));
  // Session refresh can change the site before the cleanup effect runs.
  const activeInboxNav =
    inboxShown && inboxNav?.siteId === site.id ? inboxNav : null;
  const inboxId = activeInboxNav?.detailId ?? null;
  const inboxList = activeInboxNav?.list ?? null;
  const fetching = activeInboxNav?.fetching ?? null;
  const setInboxDetail = (detailId: string | null) =>
    setInboxNav((was) => ({
      ...(was?.siteId === site.id ? was : { siteId: site.id }),
      detailId,
    }));
  const setInboxList = (list: InboxList | null) =>
    setInboxNav((was) => ({
      ...(was?.siteId === site.id ? was : { siteId: site.id }),
      list,
    }));
  const setFetching = (record: NonNullable<typeof fetching> | null) =>
    setInboxNav((was) => ({
      ...(was?.siteId === site.id ? was : { siteId: site.id }),
      fetching: record,
    }));
  useEffect(() => {
    setInboxNav((was) => (inboxShown && was?.siteId === site.id ? was : null));
  }, [inboxShown, site.id]);
  const visibleMyRequests =
    tab === "home" && myRequestsSite === site.id && ownRequests
      ? ownRequests
      : null;
  const maySeeMyRequests = ownRequests != null;
  useEffect(() => {
    setMyRequestsSite((was) =>
      maySeeMyRequests && was === site.id ? was : null,
    );
  }, [maySeeMyRequests, site.id]);
  const [chosenRequestFilter, setChosenRequestFilter] =
    useState<ChosenRequestFilter | null>(null);
  const requestScope = JSON.stringify([
    workOrders?.personId ?? "",
    site.id,
    Boolean(guest),
    [...held].sort(),
  ]);
  useEffect(() => {
    setChosenRequestFilter((was) => (was?.scope === requestScope ? was : null));
  }, [requestScope]);
  const requestFilter = requestFilterOf({
    data: ownRequests ?? null,
    loaded: syncedAt !== null,
    scope: requestScope,
    chosen: chosenRequestFilter,
    onChoose: setChosenRequestFilter,
  });
  const todaySource = tab === "home" ? workOrders?.today : null;
  const refreshing =
    refreshingSince !== null &&
    status.connection === "online" &&
    (workOrders?.today?.lastSyncedAt ?? 0) <= refreshingSince &&
    !status.syncError;
  const lastTodaySync = workOrders?.today?.lastSyncedAt;
  useEffect(() => {
    if (
      refreshingSince !== null &&
      lastTodaySync &&
      lastTodaySync > refreshingSince
    ) {
      setTodayRefreshCount((count) => count + 1);
      setRefreshingSince(null);
    }
  }, [refreshingSince, lastTodaySync]);
  useEffect(() => {
    if (!refreshing || refreshingSince === null) return;
    const timer = setTimeout(() => setRefreshingSince(null), 12_000);
    return () => clearTimeout(timer);
  }, [refreshing, refreshingSince]);
  const refreshToday = () => {
    if (status.connection === "online") {
      setRefreshingSince(Date.now());
      void phoneHome?.refresh();
    }
    onRetrySync();
  };
  // A draft reviewed from Ask Hum closes with the access it was made under.
  const reviewed =
    workOrderOpenIn?.open.kind === "new"
      ? workOrderOpenIn.open.fromAsk?.review
      : undefined;
  const reviewLost = reviewed !== undefined && !askReviewStands(reviewed, ask);
  useEffect(() => {
    if (reviewLost) setWorkOrderOpenIn(null);
  }, [reviewLost]);
  // A full download can drop an open job without leaving a deleted row.
  // Only a job this phone has already shown can disappear that way.
  const jobId =
    workOrderOpenIn?.open.kind === "page" && workOrderOpenIn.siteId === site.id
      ? workOrderOpenIn.open.id
      : null;
  const jobHere =
    jobId !== null && workOrders?.orders.some((order) => order.id === jobId);
  // A restore clears server rows before the first page. Keep the selection
  // without covering the shell while a later page could still bring it back.
  const awaitingJob = jobId !== null && !jobHere && workOrders?.restorePending;
  // The exposed shell is interactive. A new destination supersedes this
  // selection even if the person comes back before the download finishes.
  const leavePendingJob = () => {
    if (awaitingJob)
      setWorkOrderOpenIn((was) => (was === workOrderOpenIn ? null : was));
  };
  // Bind navigation at the point where SignedIn hands us the label actions.
  // The header, tabs, requests and Assets can all open them independently.
  const navigate =
    <Args extends unknown[]>(open: (...args: Args) => void) =>
    (...args: Args) => {
      leavePendingJob();
      open(...args);
    };
  const labels = locationData.labels;
  const locations: AssetsData =
    awaitingJob && labels
      ? {
          ...locationData,
          labels: {
            ...labels,
            scan: navigate(labels.scan),
            editCode: labels.editCode && navigate(labels.editCode),
            print: labels.print && navigate(labels.print),
          },
        }
      : locationData;
  const assets = useAssets(locations, site);
  const jobLeft = useJobLeft(jobId, awaitingJob ? undefined : jobHere);
  const orderRemoved =
    jobLeft || (jobId !== null && (workOrders?.removed(jobId) ?? false));
  // Only a job drawn under iPhone sheets must close the records beneath it:
  // they could appear on their own while their last window is still leaving.
  const layeredJob = onJobLayer(
    workOrderOpenIn?.open ?? null,
    platform === "ios",
  );
  /** One of the job's own sheets is going with it, and would refuse another. */
  const jobSheetUp = layeredJob && orderRemoved && windowsOver.size > 0;
  useEffect(() => {
    if (jobSheetUp) workReport?.closeJobs();
  }, [jobSheetUp, workReport]);
  useEffect(() => {
    if (!orderRemoved) return;
    if (layeredJob) reader?.closeRecords();
    setWorkOrderOpenIn(null);
    setLater({ text: t("mobile.inbox.copy.notAppliedReason.gone") });
  }, [orderRemoved, layeredJob]);
  /** Until then the report stays covered, or its records would come up first. */
  const jobClosing = layeredJob && orderRemoved;
  // Keep the deferred selection out of the tree for its arrival render.
  // Otherwise its own window would count as a new foreground destination.
  const [waitingInFront, setWaitingInFront] =
    useState<typeof workOrderOpenIn>(null);
  const workOrderOpen =
    workOrderOpenIn !== null &&
    workOrderOpenIn.siteId === site.id &&
    !reviewLost &&
    !awaitingJob &&
    workOrderOpenIn !== waitingInFront &&
    !orderRemoved
      ? workOrderOpenIn.open
      : null;
  const weekOpen = workOrders !== undefined && workOrderOpen?.kind === "week";
  const setWorkOrderOpen = (open: WorkOrderOpen | null) =>
    setWorkOrderOpenIn(open ? { open, siteId: site.id } : null);
  useEffect(() => {
    setWorkOrderOpenIn((was) => (was && was.siteId !== site.id ? null : was));
    setReadyWork((was) => (was?.siteId === site.id ? was : null));
  }, [site.id]);
  const pmTrail = pms && pmTrailIn?.siteId === site.id ? pmTrailIn.pms : [];
  const readsCompliance = compliance !== null;
  const complianceOpen = readsCompliance && complianceSite === site.id;
  useEffect(() => {
    setComplianceSite((was) =>
      readsCompliance && was === site.id ? was : null,
    );
  }, [readsCompliance, site.id]);
  // The next open starts fresh, not with the last saved view.
  useEffect(() => {
    if (!complianceOpen) setComplianceView(null);
    if (!complianceOpen) setComplianceFilters(wholeSiteFilters);
    if (!complianceOpen) setComplianceRange(null);
    if (!complianceOpen) setCompliancePlace(null);
  }, [complianceOpen]);
  const readsBacklog = backlog !== null;
  const backlogOpen = readsBacklog && backlogSite === site.id;
  useComplianceStore(backlogOpen ? backlogChange : null);
  useEffect(() => {
    setBacklogSite((was) => (readsBacklog && was === site.id ? was : null));
  }, [readsBacklog, site.id]);
  useEffect(() => {
    if (backlogOpen) return;
    backlog?.leave();
    backlogChange?.compareNow();
  }, [backlogOpen, backlog, backlogChange]);
  const reportOpen =
    complianceOpen || backlogOpen || customOpen || workReportOpen;
  const linksOrders = reportOpen || insightJobs !== null || tab === "reports";
  const orders = workOrders?.orders;
  const reportOrders = useMemo(
    () =>
      linksOrders && orders ? new Set(orders.map((order) => order.id)) : null,
    [linksOrders, orders],
  );
  const pmList = pms?.facts.nodes;
  const workData = useMemo(
    () =>
      workOrders && pmList
        ? {
            ...workOrders,
            pms: {
              list: pmList.map((node) => node.pm),
              unitOf: (pmId: string, open: boolean) => {
                const node = pmList.find((n) => n.pm.id === pmId);
                return orderUnit(
                  node,
                  node ? pms.meters.of(node.pm.asset_id) : null,
                  open,
                );
              },
              open: (pmId: string) => {
                if (workOrderOpen?.kind !== "page") return;
                setWorkOrderOpenIn(null);
                setPmTrailIn((was) => ({
                  siteId: site.id,
                  pms: openPmFrom(
                    was?.siteId === site.id ? was.pms : [],
                    workOrderOpen,
                    pmId,
                  ),
                }));
              },
            },
          }
        : workOrders,
    [workOrders, pmList, site.id, workOrderOpen],
  );
  useEffect(() => {
    if (!auditPlace) return;
    if (auditPlace.table === "asset") assets.openAsset(auditPlace.id);
    else assets.open(auditPlace.id);
    setSheetOpen(false);
    setTab("assets");
    onAuditPlaceOpened?.();
  }, [auditPlace, assets, onAuditPlaceOpened]);
  const mayEdit = mayAdd("assets", held) && locations.edit !== null;
  // A label opens site records a guest doesn't reach (#176).
  const scan = guest ? undefined : locations.labels?.scan;
  /** The add actions that can open now, of those the person may take. */
  const ready: Record<AddAction, boolean> = {
    "work-order":
      workOrders !== undefined && (plans || !!workOrders.today?.onTheSpot),
    request: scan !== undefined,
    flag: !!flags?.mayFlag,
    asset: mayEdit,
  };
  const adding = addButton(addActions(who).filter((action) => ready[action]));
  const runAdd = (action: AddAction) => {
    setAddOpen(false);
    if (action === "work-order") {
      if (plans) setWorkOrderOpen({ kind: "new" });
      else {
        // On-the-spot work starts from Home's list (WO rule 4).
        selectTab("home");
        setStartingAtSite(site.id);
      }
    } else if (action === "request") scan?.();
    else if (action === "flag")
      setFlagsOpen({
        kind: "raise",
        start: { location_id: null, near_asset_id: null, name: "" },
      });
    else {
      // An asset needs a place: Assets opens where it was, adding there.
      selectTab("assets");
      if (assets.level !== null || assets.asset) assets.add();
    }
  };
  // Roots only: not on an Inbox item or list, nor an open request.
  const rootAdd =
    tab !== "assets" &&
    !(
      tab === "inbox" &&
      (inboxId !== null || fetching !== null || inboxList !== null)
    ) &&
    !(tab === "requests" && requestOpen !== null);
  const pendingPartId = parts?.openPartId ?? null;
  useEffect(() => {
    if (!pendingPartId) return;
    if (reaches(layout, "stock")) {
      setTab("stock");
      setScannedStockActive(false);
    } else {
      setScannedStockActive(true);
    }
  }, [pendingPartId, layout]);

  const stockRoot = tab === "stock" && !stockRecordOpen && !!parts;
  const showAddPart = stockRoot && mayAdd("stock", held);
  const add =
    showAddPart || arranging
      ? null
      : tab === "assets" &&
          mayEdit &&
          assets.query === null &&
          assets.asset?.state !== "retired" &&
          (!assets.asset || assets.level !== null)
        ? {
            label: assets.addLabel,
            onPress: assets.add,
            icon: "plus" as const,
            request: false,
          }
        : tab === "assets" &&
            flags?.mayFlag &&
            primaryAction("assets", held) === "flag" &&
            assets.query === null
          ? {
              label: assets.asset
                ? flagCopy.flagNotInHum
                : flagCopy.flagEquipment,
              onPress: () =>
                setFlagsOpen({
                  kind: "raise",
                  start: {
                    location_id: assets.asset?.location_id ?? assets.level,
                    near_asset_id: assets.asset?.id ?? null,
                    name: "",
                  },
                }),
              icon: "flag" as const,
              request: false,
            }
          : !rootAdd || adding.kind === "none"
            ? null
            : adding.kind === "sheet"
              ? {
                  label: addSheet.title,
                  onPress: () => setAddOpen(true),
                  icon: "plus" as const,
                  request: false,
                }
              : adding.kind === "request"
                ? {
                    label: addSheet.request,
                    onPress: () => runAdd("request"),
                    icon: "plus" as const,
                    request: true,
                  }
                : {
                    label: addSheet[adding.action],
                    onPress: () => runAdd(adding.action),
                    icon: "plus" as const,
                    request: false,
                  };
  // Work orders and Stock have their add button in the bar, not over the page.
  const floatingAdd = register || stockRoot ? null : add;
  const ios = platform === "ios";
  const dark = scheme === "dark";
  const { width } = useWindowDimensions();
  // Android's Navigation Rail at 600dp and up, with the same items (#857).
  const rail = !ios && width >= railFrom && layout.bar.length > 0;
  /** Room the bottom bar takes: none with no bar, or with the rail. */
  const barHeight = ios || (layout.bar.length > 0 && !rail) ? measuredBar : 0;

  const laterBody =
    status.connection === "offline" ? (later?.offlineBody ?? null) : null;
  useEffect(() => {
    if (!later) return;
    AccessibilityInfo.announceForAccessibility(
      laterBody ? `${later.text}. ${laterBody}` : later.text,
    );
    const timer = setTimeout(() => setLater(null), later.ms ?? messageDuration);
    return () => clearTimeout(timer);
  }, [later, laterBody]);

  const showMessage = (text: string) => {
    setSheetOpen(false);
    setLater({ text });
  };
  /** A raised or edited flag: the sheet has closed; `View` opens it in Your flags. */
  const flagSaved = (saved: FlagSaved) => {
    setSheetOpen(false);
    setLater({
      text: saved.title,
      offlineBody: saved.offlineBody,
      action: {
        label: flagCopy.view,
        onPress: () => {
          setLater(null);
          setFlagsOpen({ kind: "detail", id: saved.id, from: "yours" });
        },
      },
    });
  };

  // The one-time flag tip, anchored to the flag FAB on an asset page.
  const tipMemory = flags?.tip;
  const onAssetPage = tab === "assets" && assets.asset !== undefined;
  const slotIsFlag = add?.icon === "flag";
  const covered =
    sheetOpen ||
    !!screen ||
    accessibilityHidden ||
    flagsOpen !== null ||
    workOrderOpen !== null ||
    pmTrail.length > 0 ||
    reportOpen;
  const tipAnchored = flagTipShows({
    onAssetPage,
    slotIsFlag,
    covered,
    seen: false,
  });
  useEffect(() => {
    if (tip === "showing" && !tipAnchored) setTip("done");
    if (tip !== "waiting" || !tipMemory) return;
    if (
      flagTipShows({
        onAssetPage,
        slotIsFlag,
        covered,
        seen: tipMemory.seen(),
      })
    ) {
      // Seen once shown: it never shows again for this person.
      tipMemory.markSeen();
      setTip("showing");
    }
  }, [tip, tipAnchored, tipMemory, onAssetPage, slotIsFlag, covered]);
  // Where it goes (#979): the bubble, drawn unseen until it is placed, or
  // the note in the page, under the primary action.
  // Measured at one text size; a new size measures it again.
  const [bubbleAt, setBubbleAt] = useState<{
    top: number;
    fontScale: number;
  } | null>(null);
  const bubbleFrame = bubbleAt?.fontScale === fontScale ? bubbleAt : null;
  const measureBubble = (frame: { top: number }) =>
    setBubbleAt({ top: frame.top, fontScale });
  // The primary action as the page now showing reported it; another page's
  // report doesn't count.
  const [leadReport, setLeadReport] = useState<LeadReport>();
  const leadFrame = leadOn(leadReport, assets.asset?.id ?? null);
  const tipShowing =
    tip === "showing" && tipAnchored && assets.asset !== undefined;
  const tipLook = flagTipLook({
    fontScale,
    bubble: bubbleFrame,
    lead: leadFrame,
    safeTop: topInset,
  });
  const tipCopy = assets.asset
    ? {
        title: flagCopy.flagNotInHum,
        body: flagCopy.tipBody(
          assets.asset.name,
          locations.nameOf(assets.asset.location_id),
        ),
      }
    : null;
  useEffect(() => onAssetsVisible(tab === "assets"), [onAssetsVisible, tab]);
  const selectTab = (id: TabId) => {
    // `Scan` is the scanner, opened over the shell (#55).
    if (id === "scan") {
      scan?.();
      return;
    }
    if (id !== "more" && !reaches(layout, id)) return;
    leavePendingJob();
    setPurchaseOpen(null);
    // Another tab, or the Inbox tab again, returns the Inbox to its first
    // screen; Requests likewise returns to its list.
    if (id === tab) setScrollTopAsked((n) => n + 1);
    if (id !== "inbox" || tab === "inbox") {
      if (inboxList === "approvals") inbox.approvals?.store.open(null);
      setInboxNav(null);
    }
    if (id !== "requests" || tab === "requests") setRequestOpen(null);
    if (id !== tab) {
      homeScroll.current =
        id === "home" ? (homeOffset(homeLeft, site.id)?.y ?? 0) : 0;
      if (id !== "home") setHomeLeft(null);
    }
    setFirstWeekIn((was) => afterTab(was, id));
    setReadyWork(null);
    setLinkedAsset(null);
    setTab(id);
    setListScrolled(false);
    setLater(null);
    if (id === "inbox") feedOpened();
  };
  const leaveHome = (id: TabId) => {
    const offset = { x: 0, y: homeScroll.current };
    selectTab(id);
    if (reaches(layout, id)) setHomeLeft({ siteId: site.id, tab: id, offset });
  };
  // A tab opened from `More` or a link on Home goes back to it.
  const fromHome = backToHome(homeLeft, site.id, tab);
  const leftPage =
    firstWeekIn?.siteId === site.id && firstWeekIn.away ? firstWeekIn : null;
  const leaveTab = () =>
    selectTab(leftPage?.from ?? (fromHome ? "home" : "more"));
  /** A machine in PM compliance opens in Assets; Back finds the report as it was. */
  const openReportAsset = (id: string, place: PmPagePlace) => {
    setComplianceSite(null);
    assets.openAsset(id);
    if (tab === "home") leaveHome("assets");
    else selectTab("assets");
    setLinkedAsset({
      siteId: site.id,
      id,
      back: complianceCopy.title,
      report: { tab, place },
    });
  };
  const backToReport = () => {
    if (!linkedAsset?.report) return;
    const { tab: from, place } = linkedAsset.report;
    selectTab(from);
    setCompliancePlace(place);
    setComplianceFilters(place.filters);
    setComplianceSite(site.id);
  };
  useBack(leaveTab, leftPage !== null || fromHome || layout.more.includes(tab));

  const approvalPage =
    tab === "inbox" && inboxList === "approvals" && !fetching;
  const inboxDetail =
    (approvalPage && inboxId !== null) ||
    (tab === "inbox" &&
      inboxId !== null &&
      [
        ...inbox.data.items,
        ...inbox.data.review,
        ...inbox.data.sent,
        ...(inbox.requests?.data.rows ?? []).map((r) => ({
          id: requestItemId(r.request.id),
        })),
      ].some((item) => item.id === inboxId)) ||
    (tab === "inbox" &&
      inboxList === "agent_proposals" &&
      inbox.proposals?.queue.state.hidden === false &&
      proposalOfItem(inboxId) !== null);
  const origin =
    approvalPage &&
    activeInboxNav?.origin?.id === inboxId &&
    activeInboxNav.origin.store === inbox.approvals?.store
      ? activeInboxNav?.origin
      : undefined;
  const fetchingBack =
    fetching && inboxList === "approvals" && inboxId
      ? approvalDestination()
      : undefined;
  const inboxBack = !inboxDetail
    ? (fetchingBack ?? notificationCopy.inbox)
    : approvalPage
      ? (origin?.code ?? t("mobile.approvals.title"))
      : proposalOfItem(inboxId) !== null
        ? queueCopy.title
        : inbox.data.review.some((item) => item.id === inboxId)
          ? inboxCopy.reviewQueue
          : inboxList === "agent_proposals"
            ? queueCopy.title
            : inboxList === "requests"
              ? notificationCopy.requests
              : inboxList === "conflicts"
                ? notificationCopy.conflicts
                : tabLabels.inbox;
  const inboxFetching = tab === "inbox" && fetching !== null;
  const inboxPushed =
    inboxDetail || inboxFetching || (tab === "inbox" && inboxList !== null);
  // A request scrolls itself, under a bar that stands in place of the tabs.
  const inboxRequest =
    inboxDetail &&
    !inboxFetching &&
    (inbox.requests?.data.rows ?? []).some(
      (r) => requestItemId(r.request.id) === inboxId,
    );
  const [inboxChanged, setInboxChanged] = useState(false);
  const leaveInbox = useLeaveForm(inboxChanged, null);
  const inboxPop = () =>
    leaveInbox(() => {
      feedOpened();
      if (origin)
        return backFromReview(origin, (page, tab) => {
          setInboxNav(null);
          setTab(tab);
          setWorkOrderOpen(page);
        });
      if (inboxDetail) {
        if (approvalPage) inbox.approvals?.store.open(null);
        setInboxDetail(null);
      } else if (inboxFetching) setFetching(null);
      else setInboxList(null);
    });
  const pressTab = (id: TabId) => {
    if (id === "scan") selectTab(id);
    else leaveInbox(() => selectTab(id));
  };
  useBack(inboxPop, inboxPushed);

  /** `leave` closes the form it is opened from: a pressed notification has. */
  const openInboxRecord = (record: RecordRef, leave = leaveInbox) => {
    const purchase = purchaseTargetOf(record);
    if (purchase) {
      if (orderScope && purchaseOrder)
        setPurchaseNotice({
          target: purchase,
          scope: orderScope,
          api: purchaseOrder,
        });
      else showMessage(purchaseCopy.denied);
      return;
    }
    if (record.table === "automation_rule") {
      onOpenRule(record.id);
      return;
    }
    if (record.table === "part_transfer_site") {
      setTransferNotice({ id: record.id, siteId: site.id });
      return;
    }
    if (record.table === "equipment_flag") {
      setFlagsOpen({ kind: "detail", id: record.id });
      return;
    }
    if (record.table === "work_order") {
      setWorkOrderOpen({ kind: "page", id: record.id, fromInbox: true });
      return;
    }
    if (record.table === "request") {
      setInboxDetail(requestItemId(record.id));
      return;
    }
    if (record.table === "pm") {
      if (pms)
        setPmTrailIn({
          siteId: site.id,
          pms: [{ pmId: record.id, order: null, back: tabLabels.inbox }],
        });
      return;
    }
    leave(() => {
      if (record.table === "asset") assets.openAsset(record.id);
      else assets.open(record.id);
      selectTab("assets");
    });
  };
  const feed = summaryFeed(inbox.feed);
  const proposals = inbox.proposals;
  // A work order not yet on this phone waits for it, as a feed row's does (#409 rule 9).
  const openInboxOrder = (id: string, code: string, proposalId?: string) => {
    if (feed && !feed.recordOnPhone("work_order", id)) {
      setFetching({ table: "work_order", id, code, name: code, proposalId });
      feed.fetchRecord();
      return;
    }
    setWorkOrderOpen({ kind: "page", id, fromInbox: true, proposalId });
  };
  const openProposal = (target: QueueTarget) => {
    if (target.kind === "create")
      setInboxDetail(proposalItemId(target.proposalId));
    else if (target.kind === "work_order")
      openInboxOrder(target.workOrderId, target.code, target.proposalId);
    else if (target.target !== "request")
      openInboxRecord({
        table: target.target,
        id: target.recordId,
        code: target.code,
        name: target.code,
      });
    else if (
      inbox.requests?.data.rows.some((r) => r.request.id === target.recordId)
    )
      setInboxDetail(requestItemId(target.recordId));
    else setInboxDetail(proposalItemId(target.proposalId));
  };
  // A request just made waits for the sync that brings it, as a work order does.
  const openMadeRequest = ({ id, code }: { id: string; code: string }) => {
    const request = { table: "request", id, code, name: code };
    leaveOpenForms(
      () => {
        // The toast holds the `tab` of its Confirm, so this can't ask which one shows.
        setFirstWeekIn(null);
        setReadyWork(null);
        setLinkedAsset(null);
        setTab("inbox");
        if (feed && !feed.recordOnPhone("request", id)) {
          setFetching(request);
          feed.fetchRecord();
        } else openInboxRecord(request);
      },
      () => {},
    );
  };
  const inboxProposals: InboxProposals | undefined = proposals
    ? {
        ...proposals,
        lists: {
          shifts: workOrders?.schedule.shifts ?? [],
          crews: workOrders?.schedule.crews ?? [],
          people: workOrders?.schedule.people ?? [],
          subTypes: workOrders?.subTypes ?? [],
          today: siteToday(new Date(), site.time_zone),
        },
        toast: setLater,
        onOpen: openProposal,
        onOpenWorkOrder: (order) => openInboxOrder(order.id, order.code),
        onOpenRecord: (record) =>
          openInboxRecord({
            table: record.target,
            id: record.id,
            code: record.code,
            name: record.code,
          }),
        onOpenRequest: inbox.requests && openMadeRequest,
      }
    : undefined;
  // #824 G2: a swiped row reads at once; Hum hears of it when `Undo` goes,
  // after Hum's 10-second Undo window. A second swipe replaces the toast and
  // sends the first row's mark.
  const readHeld = useReadUndo(feed?.markRead, UNDO_MS);
  const swipeRead: SwipeRead = {
    held: readHeld.held(),
    mark: (id) => {
      readHeld.mark(id);
      setLater({
        text: notificationCopy.markedRead,
        ms: UNDO_MS,
        action: {
          label: inboxCopy.undo,
          onPress: () => {
            setLater(null);
            readHeld.undo(id);
          },
        },
      });
    },
  };
  const openTarget = (target: RowTarget, leave = leaveInbox) => {
    if (target.kind === "none") return;
    const { kind: _kind, siteId, ...record } = target;
    if (siteId) {
      const upgrades = feed?.upgrades;
      if (
        !upgrades?.journey.leave(upgrades.store, record.id, site.id, (id) => {
          const next = session.sites.find((s) => s.id === id);
          return !!next && onSiteChange(next.code);
        })
      )
        return;
    }
    if (target.kind === "open") openInboxRecord(record, leave);
    else {
      setFetching(record);
      feed?.fetchRecord();
    }
  };
  // A tapped push (#414) carries out `tapPlan`: the record's site opens
  // first, then the record as its feed row would, the rule 9 fetching state
  // included; a placeholder, or a record the phone opens no page for, opens
  // the Inbox at the top of the feed.
  const bodyScroll = useRef<ScrollViewInstance>(null);
  const [scrollTopAsked, setScrollTopAsked] = useState(0);
  useEffect(() => {
    if (scrollTopAsked > 0)
      bodyScroll.current?.scrollTo({ y: 0, animated: false });
  }, [scrollTopAsked]);
  /** The tap whose site is opening; it carries on once `site.id` moves. */
  const tapSwitching = useRef<TapTarget | null>(null);
  /** The purchase or transfer window. */
  const notice = useRef<WindowHandle>(null);
  const pushTap = useTapInTheClear(pressedTap, notice, () =>
    onPushTapDropped?.(),
  );
  useEffect(() => {
    if (!pushTap) return;
    const here = {
      siteId: site.id,
      sites: session.sites,
      rows: feed?.state.saved?.rows ?? [],
      onPhone: feed?.recordOnPhone ?? (() => false),
    };
    let plan = tapPlan(pushTap, here);
    if (plan.switchSite !== null) {
      if (tapSwitching.current === pushTap) return;
      if (onSiteChange(plan.switchSite)) {
        tapSwitching.current = pushTap;
        return;
      }
      // The site can't open on this phone now: the Inbox here, at the top.
      plan = tapPlan({ kind: "inbox" }, here);
    }
    tapSwitching.current = null;
    onPushTapOpened?.();
    if (!inboxShown) return;
    setSheetOpen(false);
    setWorkOrderOpen(null);
    setFlagsOpen(null);
    if (inboxList === "approvals") inbox.approvals?.store.open(null);
    setInboxNav(null);
    setPmTrailIn(null);
    setMyRequestsSite(null);
    setComplianceSite(null);
    setBacklogSite(null);
    setWorkReportIn(null);
    if (customOpen) reader?.leave();
    setCustomIn(null);
    setFirstWeekIn(null);
    setReadyWork(null);
    setScannedStockActive(false);
    parts?.onClearOpenPart();
    assets.show(null);
    setPresses((n) => n + 1);
    setTab(plan.tab);
    openTappedApproval(plan.open?.kind === "approval" ? plan.open.id : null);
    if (plan.open?.kind === "approval") return;
    if (plan.open) openTarget(plan.open, (open) => open());
    else {
      if (plan.scrollToTop) setScrollTopAsked((n) => n + 1);
      feedOpened();
    }
  }, [pushTap, site.id]);
  const openTappedApproval = useTappedApproval({
    store: inbox.approvals?.store,
    siteId: site.id,
    atInbox: tab === "inbox" && !inboxPushed && !workOrderOpen,
    show: (detailId) =>
      setInboxNav({ siteId: site.id, list: "approvals", detailId }),
  });
  // The record a feed row waits for opens by itself when it lands (rule 9).
  const arrived =
    fetching !== null &&
    (feed?.recordOnPhone(fetching.table, fetching.id) ?? false);
  useEffect(() => {
    if (!arrived || !fetching) return;
    setFetching(null);
    if (fetching.table === "work_order" && fetching.proposalId)
      setWorkOrderOpen({
        kind: "page",
        id: fetching.id,
        fromInbox: true,
        proposalId: fetching.proposalId,
      });
    else openInboxRecord(fetching);
  }, [arrived, fetching]);
  const fetchingPill: SyncPill | undefined =
    inboxFetching && fetching && feed?.online
      ? {
          label: notificationCopy.fetchingPill(fetching.code ?? fetching.name),
          word: notificationCopy.fetchingWord,
          tone: "focus",
          spokenLabel: notificationCopy.fetchingPill(
            fetching.code ?? fetching.name,
          ),
        }
      : undefined;
  // The feed is the open site's (and rows with no site), as Hum sent it.
  const inboxUnread = countUnread(
    withNotificationsRead(feed?.state.saved?.rows ?? [], swipeRead.held),
  );
  const tabBadge = inboxBadge({
    needsReview: inbox.data.needsReview,
    unread: inboxUnread,
    approvals: feed?.approvals?.count,
    requestsWaiting: inbox.requests?.data.toDecide ?? 0,
    agentProposals: proposals
      ? (proposalsWaiting(proposals.queue.state)?.count ?? 0)
      : 0,
  });
  // Android says a failed refresh in a Snackbar, with Try again (#409 states).
  const failures = feed?.state.failures ?? 0;
  useEffect(() => {
    if (failures === 0 || ios || tab !== "inbox" || !feed) return;
    setLater({
      text: notificationCopy.snackbar,
      action: {
        label: notificationCopy.tryAgain,
        onPress: () => {
          setLater(null);
          feedOpened({ tryAgain: true });
        },
      },
    });
  }, [failures]);
  // The same for the agent proposals list, over the list in hand.
  const proposalFailures = proposals?.queue.state.failures ?? 0;
  useEffect(() => {
    if (proposalFailures === 0 || ios || tab !== "inbox" || !proposals) return;
    if (inboxList !== "agent_proposals" || proposals.queue.state.rows === null)
      return;
    setLater({
      text: queueCopy.snackbar,
      action: {
        label: queueCopy.tryAgain,
        onPress: () => {
          setLater(null);
          proposals.queue.refresh();
        },
      },
    });
  }, [proposalFailures]);
  // The same for Backlog on the Reports tab, over the numbers in hand.
  const backlogSlot = tab === "reports" ? backlog?.read() : undefined;
  const backlogStale =
    status.connection === "online" &&
    backlogSlot?.status === "failed" &&
    backlogSlot.saved !== null;
  useEffect(() => {
    if (!backlogStale || ios || !backlog) return;
    setLater({
      text: backlogCopy.loadFailed,
      action: {
        label: notificationCopy.tryAgain,
        onPress: () => {
          setLater(null);
          void backlog.load();
        },
      },
    });
  }, [backlogStale, ios, backlog]);
  // A report export that ends while the person is on another tab.
  const exported = reportsOverview?.exporter.state().kind ?? "idle";
  useEffect(() => {
    const text = exportEndText(exported);
    if (text === null || tab === "reports") return;
    setLater({
      text,
      ms: UNDO_MS,
      action: {
        label: overviewCopy.exportOpen,
        onPress: () => selectTab("reports"),
      },
    });
  }, [exported]);
  const showCustomReport = () => {
    setComplianceSite(null);
    setBacklogSite(null);
    setPmTrailIn(null);
    setCustomIn(reader);
  };
  const openCustomReport = reader
    ? (id: string, pinned: PinnedChart | null = null) => {
        void reader.open(id, null, pinned);
        void reportsOverview?.library?.change(id, { opened: true });
        showCustomReport();
      }
    : undefined;
  // A long custom report that is ready after the person left its page.
  const readyReport = reader?.ready() ?? null;
  useEffect(() => {
    if (readyReport === null || customOpen || !reader) return;
    reader.told();
    setLater({
      text: t("mobile.customReport.ready", { report: readyReport }),
      ms: UNDO_MS,
      action: {
        label: t("mobile.customReport.open"),
        onPress: () => {
          setLater(null);
          showCustomReport();
        },
      },
    });
  }, [readyReport]);
  const customCovered =
    customOpen && (pmTrail.length > 0 || workOrderOpen !== null);
  const connected = status.connection === "online";
  useEffect(() => {
    if (customCovered) reader?.cover(connected);
  }, [reader, customCovered, connected]);

  const error = todaySource ? null : shownSyncError(status, dismissedError);

  const bottomInset = ios
    ? Math.max(safeBottom - spacing.sm, spacing.lg)
    : safeBottom;
  // 16dp above the bottom nav, or above the gesture inset without one.
  const fabBottom = ios
    ? bottomInset
    : (barHeight > 0 ? barHeight : safeBottom) + spacing.lg;
  const saveBar = arranging ? saveBarHeight : 0;
  const messagesBottom = ios
    ? (saveBar || barHeight + bottomInset) + spacing.md
    : fabBottom + saveBar + (floatingAdd ? fabSize + spacing.lg : 0);
  // An open request's own bar stands where the tabs were.
  const noticesBottom = inboxRequest
    ? (requestBar || bottomInset) + (ios ? spacing.md : spacing.lg)
    : messagesBottom;
  const pageEnd = pageEndOf({
    platform,
    floating: messagesBottom,
    add: Boolean(floatingAdd),
    barHeight,
    safeBottom,
  });
  useEffect(() => {
    if (!ios) onExportNoticeBottom?.(noticesBottom);
  }, [ios, noticesBottom, onExportNoticeBottom]);

  const large = fontScale >= largeTextScale;
  const addFade = addFadeOf({
    platform,
    tab,
    add: Boolean(floatingAdd),
    large,
    barHeight,
    safeBottom,
  });
  const bottomFade = inboxRequest
    ? null
    : ios
      ? large
        ? null
        : { bottom: 0, height: Math.ceil(bottomInset + barHeight + spacing.xl) }
      : addFade;
  const scrollEndInset = large
    ? ios
      ? messagesBottom
      : floatingAdd
        ? fabClearance
        : 0
    : 0;
  const assetsBottom = addFade?.listEnd ?? pageEnd + spacing["3xl"];
  const noRead = noWorkOrdersOf(session);
  const canOpenReview =
    inboxShown &&
    status.sync.kind === "needs-review" &&
    waitingRows({
      held,
      inbox: inbox.data,
      requests: undefined,
      now: Date.now(),
    }).some((row) => row.id === "conflicts" && row.count > 0);
  // The order page is a Modal: Ask Hum shows in it, not behind it.
  const openOrderId =
    workData &&
    workOrderOpen?.kind === "page" &&
    workData.orders.some((order) => order.id === workOrderOpen.id)
      ? workOrderOpen.id
      : null;
  const pmShown = pmShownIn(pmTrail);
  const shownPm = [...(pmList ?? []), ...(pms?.routes ?? [])].find(
    (node) => node.pm.id === pmShown,
  )?.pm;
  const weekSite = firstWeekSite(firstWeekState, session);
  const weekHere = weekSite?.id === site.id;
  const askSession = ask?.session;
  useLayoutEffect(() => {
    if (!weekHere) askSession?.endFirstWeek();
  }, [weekHere, askSession]);
  const firstWeekOpen =
    weekHere && firstWeekIn?.siteId === site.id && !firstWeekIn.away;
  const backlogRange = backlogOpen ? backlogChange?.range() : null;
  const backlogBeforeDate = backlogOpen
    ? backlogChange?.read().saved?.value.before
    : null;
  const backlogForAsk = askBacklogView(
    backlog?.view() ?? openingBacklogView,
    backlog?.read().saved?.value.orders ?? [],
  );
  const pageScope = askScopeHere({
    order: openOrderId,
    pmAsset: shownPm?.asset_id,
    report: backlogOpen
      ? "backlog"
      : reportOpen || tab === "reports"
        ? "reports"
        : null,
    backlog: backlogOpen
      ? askBacklogScope(
          backlogForAsk,
          backlogRange ?? {
            from:
              backlogBeforeDate?.state === "available"
                ? backlogBeforeDate.as_of
                : null,
          },
        )
      : undefined,
    filters: customOpen
      ? undefined
      : complianceOpen
        ? askPmFilters(complianceFilters)
        : backlog?.view().filters,
    asset: tab === "assets" ? (assets.asset?.id ?? null) : null,
  });
  const askHere =
    firstWeekOpen && openOrderId === null && pmTrail.length === 0 && !reportOpen
      ? askWholeSite("first_week")
      : insightJobs && pageScope.source === "home"
        ? askWholeSite("backlog", insightJobs.jobs.dates)
        : pageScope;
  useAskPage(
    ask,
    askHere,
    JSON.stringify([
      tab,
      assets.level,
      inboxId,
      inboxList,
      fetching?.id ?? null,
      requestOpen,
      complianceOpen,
      customOpen,
      workReportOpen,
      workOrderOpen?.kind ?? null,
      pmTrail.length,
      pmShown,
      visibleMyRequests !== null,
      insightJobs !== null,
      flagsOpen?.kind ?? null,
      screen ?? null,
    ]),
  );
  const orderPage =
    workOrderOpen?.kind === "page" ? orderAtRest(workOrderOpen) : null;
  const customState = customOpen ? reader.state() : null;
  const customName =
    customState?.kind === "open"
      ? customState.report.name
      : t("mobile.customReport.library.title");
  const askTalk = ask?.session;
  const chartNote = ask
    ? askedChartNote(askedChart, ask.state, {
        report: customState?.kind === "open" ? customState : null,
        pins: homeMonitor && homeMonitor.lost === null ? homeMonitor.pins : [],
        layout: homeLayout,
      })
    : null;
  const chartUnseen = askedChart !== null && chartNote === null;
  // The page may have just been refused, so the conversation is checked too.
  useEffect(() => {
    if (chartUnseen) askTalk?.synced();
  }, [chartUnseen, askTalk]);
  const askedFrom =
    pmTrail.length > 0
      ? (shownPm?.code ?? pmCopy.title)
      : customOpen
        ? customName
        : complianceOpen
          ? complianceCopy.title
          : backlogOpen
            ? backlogCopy.title
            : workReportOpen
              ? sessionText("session.work-report.title")
              : firstWeekOpen
                ? t("mobile.firstWeek.title")
                : insightJobs
                  ? t("mobile.home.m5.insight.title")
                  : visibleMyRequests
                    ? myRequestsTitle
                    : ((tab === "assets" ? assets.asset?.code : null) ??
                      tabLabels[tab]);
  // Over another order, Back still goes where that order's Back went.
  const openCited = (id: string) =>
    setWorkOrderOpen(
      orderPage
        ? { ...orderPage, id }
        : { kind: "page", id, returnLabel: askedFrom },
    );
  const askParts: AskParts | null = ask
    ? {
        trigger: (crowded) => (
          <AskHumTrigger ask={ask} here={askHere} crowded={crowded} />
        ),
        strip: <AskHumRestore ask={ask} />,
        panel: (
          <AskHumPanel
            ask={ask}
            here={askHere}
            note={
              complianceOpen && askHere.source === "reports"
                ? askPmNote(complianceFilters)
                : null
            }
            chartNote={chartNote}
            step={
              firstWeekState?.list
                ? firstWeekProgress(firstWeekState.list.steps).next
                : null
            }
            timeZone={site.time_zone}
            hasOrder={(id) =>
              workOrders?.orders.some((order) => order.id === id) ?? false
            }
            onFetchOrder={onRetrySync}
            onOpenOrder={openCited}
            onOpenSource={(source) => suggested?.onOpen(source)}
            onReviewDraft={(review) =>
              setWorkOrderOpen({
                kind: "new",
                fromAsk: { review, back: orderPage },
              })
            }
          />
        ),
      }
    : null;
  const headerProps: HeaderProps = {
    ask: askParts,
    registerAdd: register ? add : null,
    onReview: canOpenReview
      ? () => {
          selectTab("inbox");
          setInboxNav({ siteId: site.id, list: "conflicts" });
        }
      : undefined,
    session,
    title:
      tab === "work"
        ? workOrderCopy.workOrders
        : tab === "requests"
          ? myRequestsTitle
          : tabLabels[tab],
    onOpenSheet: () => setSheetOpen(true),
    // The header keeps Scan for people without a `Scan` tab (#857).
    onScan: reaches(layout, "scan") ? undefined : scan,
  };
  const rootBar = (
    <>
      <View style={styles.header}>
        <HeaderBar {...headerProps} />
      </View>
      {askParts?.strip}
    </>
  );
  const openMyRequests = () => {
    if (hasRequestsTab) leaveHome("requests");
    else {
      setMyRequestFrom(null);
      setMyRequestsSite(site.id);
    }
  };
  const askBacklog = ask
    ? (dates: BacklogRange | null) => {
        ask.setTyped("");
        ask.session.start(askWholeSite("backlog", dates));
      }
    : undefined;
  /** Back to the conversation about the list, or a new one. */
  const askFirstWeek = () => {
    if (!ask) return;
    const about = askWholeSite("first_week");
    const { state } = ask;
    if (
      state.kind !== "closed" &&
      (state.kind !== "ready" || sameAskScope(state.scope, about))
    )
      return ask.session.restore();
    ask.setTyped("");
    ask.session.start(about);
  };
  // Always a new conversation, so one chart never shows another's answers.
  const askChart = ask
    ? (asked: AskedChart) => {
        ask.setTyped("");
        setAskedChart(asked);
        ask.startChart(asked, askedTitle(asked.origin, homeLayout));
      }
    : undefined;
  const myRequests = ownRequests ? (
    <MyRequestsEntry
      unread={ownRequests.siteId !== null && ownRequests.unread.size > 0}
      onOpen={openMyRequests}
    />
  ) : null;
  /** Moves VoiceOver to what a job was opened from, once it is in reach. */
  const focusBack = useRef<(() => void) | null>(null);
  /** `back` comes with one from a stop's sheet: see `onJobLayer`. */
  const openAssetOrder = (id: string, back?: () => void) => {
    focusBack.current = back ?? null;
    setWorkOrderOpen({
      kind: "page",
      id,
      returnLabel: assets.asset?.code ?? tabLabels.assets,
      ...(back && { layer: true }),
    });
  };
  const backlogReading = {
    timeZone: site.time_zone,
    online: status.connection === "online",
    covered:
      complianceOpen ||
      customOpen ||
      pmTrail.length > 0 ||
      workOrderOpen !== null,
    openable: reportOrders,
  };
  const sitePeople = workOrders?.schedule.people;
  /** What the Work report's filters offer, read only while it is open. */
  const workFilters = useMemo(
    () =>
      workFilterChoices({
        assets: workReportOpen ? locations.assets : [],
        places: workReportOpen ? locations.nodes : [],
        pathOf: (id) => assets.tree.path(id),
        people: (workReportOpen && sitePeople) || [],
        priorityName: workOrderCopy.priority,
      }),
    [
      workReportOpen,
      locations.assets,
      locations.nodes,
      assets.tree,
      sitePeople,
    ],
  );
  const workFilterName = useCallback<FilterName>(
    (field, id) =>
      workFilters[field].find((choice) => choice.id === id)?.name ?? null,
    [workFilters],
  );
  /** What a `Right now` row on the Work report opens, if this phone has it. */
  const openCounted = (
    what: NowOpening,
    asOf: string,
    filters: BacklogFilters,
  ) => {
    if (!workReport) return null;
    const { locations: placeTree } = assets.assetTree;
    const target = nowTarget(what, filters, asOf, {
      placesUnder: (id) => new Set([id, ...placeTree.descendantIds(id)]),
      nameOf: workFilterName,
    });
    if (target.screen === "backlog")
      return backlog
        ? () => {
            backlog.visit({
              ...openingBacklogView,
              filters: target.filters,
            });
            setBacklogSite(site.id);
          }
        : null;
    if (!workOrders) return null;
    if (target.screen === "week")
      return () =>
        setWorkOrderOpen({
          kind: "week",
          returnLabel: sessionText("session.work-report.title"),
        });
    if (!reaches(layout, "work")) return null;
    return () =>
      setWorkReportIn({
        store: workReport,
        counted: { choice: target.choice },
      });
  };
  const backlogView = backlog
    ? (() => {
        const onOpenOrder = (id: string) =>
          setWorkOrderOpen({
            kind: "page",
            id,
            returnLabel: backlogOpen ? backlogCopy.title : tabLabels.reports,
          });
        return {
          ...backlogReading,
          store: backlog,
          onOpenOrder,
          change: backlogChange ? (
            <BacklogChangeSection
              {...backlogReading}
              store={backlogChange}
              onOpenOrder={onOpenOrder}
              onAskHum={
                ask
                  ? (dates) => {
                      ask.setTyped("");
                      ask.session.start(
                        askBacklogChange(
                          dates,
                          backlogForAsk.filters,
                          backlogForAsk,
                        ),
                      );
                    }
                  : undefined
              }
            />
          ) : null,
        };
      })()
    : null;
  // Today by role (#861): each duty's groups, from what the phone holds.
  const homeNow = new Date();
  const roleInput: RoleTodayInput | null =
    tab === "home"
      ? {
          shown: session,
          guest: Boolean(guest),
          personId: workOrders?.personId ?? "",
          siteName: site.name,
          timeZone: site.time_zone,
          now: homeNow,
          site: homeSiteRank,
          crewWork:
            homeMonitor &&
            crewHomeView({
              session,
              monitor: homeMonitor,
              surface: "phone",
              now: homeNow,
            }),
          may: workOrders?.may ?? ((action) => mayHere(session, action)),
          sync: {
            syncedAt,
            online: status.connection === "online",
            syncError: Boolean(status.syncError),
          },
          workOrders: workOrders
            ? {
                orders: workOrders.orders,
                schedule: workOrders.schedule,
                crewTime: workOrders.crewTime ?? null,
                placeName: (order) =>
                  placeOf(order, workOrders.assets, workOrders.places),
                flagged: (id) => {
                  if (workOrders.review("work_order", id)) return "review";
                  const late = workOrders.late("work_order", id);
                  return late && late.open > 0 && late.held === late.open
                    ? "approval"
                    : late
                      ? "late"
                      : null;
                },
              }
            : null,
          requests:
            ownRequests && ownRequests.siteId !== null
              ? {
                  list: ownRequests.requests,
                  unread: ownRequests.unread,
                  filter: requestFilter?.value ?? "all",
                  linked: (request, fresh) =>
                    shownLinkedStatus(ownRequests.store, request, {
                      fresh,
                      readsSite: ownRequests.readsSite,
                      siteId: ownRequests.siteId,
                    }),
                  // A row opens over Home on the My requests page.
                  opens: true,
                }
              : null,
          pmCompliance: compliance?.summary(PM_COMPLIANCE_START) ?? null,
          backlog: backlog?.read() ?? null,
        }
      : null;
  const roleToday = roleInput ? roleTodayOf(roleInput) : null;
  const roleFrame = roleToday?.frame === "role" ? roleToday : null;
  const existingSections =
    roleToday?.frame === "existing" ? roleToday.sections : [];
  // Before the first load the list says so itself, in place of the card below.
  const workLoaded = syncedAt !== null || (workOrders?.orders.length ?? 0) > 0;
  const listShown =
    tab === "work" ||
    (tab === "home" &&
      !todaySource &&
      (!roleFrame ||
        roleFrame.sections.some(({ kind }) => kind === "existing")));
  const workFailed =
    (listShown || countedWork) && workOrders && !workLoaded ? error : null;
  const workState = {
    loaded: workLoaded,
    offline: status.connection === "offline",
    failure: workFailed && {
      body: syncError.body(workFailed.queued),
      label: syncError.action,
      retry: () => {
        setDismissedError(workFailed.failureId);
        onRetrySync();
      },
    },
    add:
      ready["work-order"] && addActions(who).includes("work-order")
        ? {
            label: plans ? workOrderCopy.newWorkOrder : addSheet["work-order"],
            onPress: () => runAdd("work-order"),
          }
        : null,
  };
  const workList = !listShown ? null : workOrders ? (
    <WorkOrderList
      {...workState}
      titled={tab === "work"}
      data={workOrders}
      visit={tab === "work" ? readyWork : null}
      onOpen={(id) => setWorkOrderOpen({ kind: "page", id })}
      onOpenWeek={() => setWorkOrderOpen({ kind: "week" })}
    />
  ) : tab === "work" ? (
    <>
      <WorkListTitle />
      {noRead ? <NoWorkOrders icon="work-order" {...noRead} /> : null}
    </>
  ) : noRead && !ownRequests ? (
    <NoWorkOrders icon="today" {...noRead} />
  ) : null;
  // Hum can list a job before its record reaches this phone.
  const openHeldOrder = (open: WorkOrderPageOpen) => jobWait.ask(open, tab);
  const openHomeOrder = (id: string) =>
    openHeldOrder({ kind: "page", id, fromToday: true });
  const openPickList = (id: string) =>
    openHeldOrder({ kind: "page", id, fromToday: true, toPickList: true });
  const showPurchase =
    orderScope && purchaseOrder
      ? (target: PurchaseTarget | null) =>
          setPurchaseNotice({ target, scope: orderScope, api: purchaseOrder })
      : undefined;
  const closePurchase = () => {
    setPurchaseNotice(null);
    void phoneHome?.site?.refresh();
    // A tapped push closes it on its way to what it opens.
    if (!pressedTap) feedOpened();
  };
  useEffect(() => {
    if (!homeOpeners) return;
    homeOpeners.current = {
      openPickList: workOrders && openPickList,
      openReceipt:
        showPurchase &&
        ((id, allocated) =>
          showPurchase({ id, kind: allocated ? "allocation" : "order" })),
    };
  });
  const openApproval: HomePanelsProps["onOpenApproval"] =
    showPurchase && (({ kind, id }) => showPurchase({ kind, id }));
  const roleActions = {
    backlogBefore,
    onAskBacklog:
      askBacklog && homeAskDates !== undefined && status.connection === "online"
        ? () => askBacklog(homeAskDates)
        : undefined,
    onOpenWeek: () => setWorkOrderOpen({ kind: "week", fromToday: true }),
    onOpenWorkOrder: openHomeOrder,
    requestFilter,
    onOpenRequest: (id: string) => {
      if (ownRequests?.siteId != null) ownRequests.onRead(id);
      setMyRequestFrom(id);
      setMyRequestsSite(site.id);
    },
    onRetry: refreshToday,
    onOpenCompliance: () => setComplianceSite(site.id),
    onRetryCompliance: () => {
      void compliance?.loadSummary(PM_COMPLIANCE_START);
    },
    onOpenBacklog: () => setBacklogSite(site.id),
    onRetryBacklog: () => {
      void backlog?.load();
    },
    onRetryCrew: phoneHome
      ? () => void phoneHome.monitor.retry("crew")
      : undefined,
    siteLead: () =>
      phoneHome?.site ? (
        <SiteLeadCard
          site={phoneHome.site}
          timeZone={site.time_zone}
          onOpenWorkOrder={openHomeOrder}
        />
      ) : null,
    rolePanel: (section: PanelSection) =>
      phoneHome ? (
        <RolePanel
          section={section}
          home={phoneHome}
          session={session}
          timeZone={site.time_zone}
          onOpenWorkOrder={openHomeOrder}
          onOpenApproval={openApproval}
        />
      ) : null,
  };
  const badges = tabBadges(layout, tabBadge);
  const openScreen = (id: ScreenId, back?: string) => {
    leavePendingJob();
    if (id === "locations") {
      setSheetOpen(false);
      assets.open(null);
      selectTab("assets");
    } else {
      onOpenScreen(id, back);
    }
  };
  const editHome = (alone: boolean) =>
    phoneHome ? (
      <HomeEditButton
        home={phoneHome}
        online={status.connection === "online"}
        alone={alone}
      />
    ) : null;
  const homeInsight = phoneHome ? (
    <HomeInsight
      home={phoneHome}
      timeZone={site.time_zone}
      online={status.connection === "online"}
      onOpenJobs={(dates) =>
        setInsightIn({
          home: phoneHome,
          jobs: phoneHome.insightJobs(dates),
        })
      }
      onOpenReport={
        backlog && backlogChange
          ? (dates) => {
              backlog.visit(openingBacklogView);
              if (status.connection === "online")
                backlogChange.compare(dates, "jobs");
              else backlogChange.show("jobs");
              setBacklogSite(site.id);
            }
          : undefined
      }
      onAsk={status.connection === "online" ? askBacklog : undefined}
    />
  ) : null;
  const refreshNoted = refreshNotedOn({
    page: roleFrame ? "role" : todaySource ? "today" : null,
    offline: status.connection === "offline",
    syncError: Boolean(status.syncError),
    syncedAt,
  });
  const homePanels = (
    sections: readonly RoleSection[],
    edit?: ReactNode,
    plate = false,
  ) =>
    phoneHome ? (
      <HomePanels
        home={phoneHome}
        session={session}
        personId={workOrders?.personId ?? ""}
        timeZone={site.time_zone}
        refreshNoted={refreshNoted}
        online={status.connection === "online"}
        sections={sections}
        edit={edit}
        plate={plate}
        insight={insightPlace(sections, plate) === null ? homeInsight : null}
        onOpenWorkOrder={openHomeOrder}
        onOpenBacklog={(view) => {
          if (!backlog) return;
          backlog.visit(view);
          setBacklogSite(site.id);
        }}
        onOpenCompliance={(view) => {
          if (!compliance) return;
          setComplianceView(view);
          setComplianceSite(site.id);
        }}
        onOpenReport={openCustomReport}
        onAskChart={
          homeAskDates !== undefined && status.connection === "online"
            ? askChart
            : undefined
        }
        onOpenApproval={openApproval}
        destinations={phoneHomeDestinations({
          session,
          ready,
          runAdd,
          selectTab: leaveHome,
          openWeek: workOrders && roleActions.onOpenWeek,
          openInboxList: (list) => {
            leaveHome("inbox");
            setInboxNav({ siteId: site.id, list });
          },
          openScreen,
          openPurchases: showPurchase && (() => showPurchase(null)),
          openMyRequests: ownRequests ? openMyRequests : undefined,
          unread: {
            inbox: inboxUnread,
            requests:
              ownRequests && ownRequests.siteId !== null
                ? ownRequests.unread.size
                : 0,
          },
        })}
      />
    ) : null;
  // `More`: the tabs that overflowed the bar, `Inbox` first (#857).
  const harness = useContext(PurchaseHarness);
  const purchaseScope =
    (harness
      ? harness.port.siteId === site.id &&
        harness.personId === workOrders?.personId &&
        held.includes("Storekeeper")
      : __DEV__ && process.env.EXPO_PUBLIC_HUM_PURCHASE_FIXTURE === "1") &&
    !guest &&
    !session.guest &&
    workOrders?.personId &&
    held.some(
      (role) =>
        role === "Storekeeper" || role === "Manager" || role === "Admin",
    )
      ? JSON.stringify([workOrders.personId, site.id, held])
      : null;
  const [purchaseOpen, setPurchaseOpen] = useState<string | null>(null);
  useEffect(() => {
    if (purchaseOpen && (purchaseOpen !== purchaseScope || tab !== "more"))
      setPurchaseOpen(null);
  }, [purchaseOpen, purchaseScope, tab]);
  useEffect(() => {
    if (!harness) return;
    harness.open(
      purchaseScope
        ? () => {
            setTab("more");
            setPurchaseOpen(purchaseScope);
          }
        : null,
    );
  }, [harness, purchaseScope]);
  const purchaseVisible =
    tab === "more" && purchaseScope !== null && purchaseOpen === purchaseScope;
  const keyboardShown = useKeyboardShown();
  const purchaseTyping = purchaseVisible && keyboardShown;
  const moreIcon = (name: IconName) => (
    <Icon name={name} size={iconSize.prominent} color={colors.textSecondary} />
  );
  const moreRows =
    layout.more.length > 0 || pms || purchaseScope || orderScope ? (
      <SheetSection title={null}>
        {layout.more.map((id) => {
          const badge = id === "inbox" && tabBadge ? tabBadge : null;
          return (
            <SheetButton
              key={id}
              label={tabLabels[id]}
              spokenLabel={
                badge
                  ? `${tabLabels[id]}, ${badge.count.toLocaleString("en-US")}`
                  : tabLabels[id]
              }
              icon={moreIcon(tabIcons[id])}
              trailing={
                badge ? (
                  <TabBadgeView
                    badge={badge}
                    maxScale={tabLabelMaxScale[platform]}
                    inline
                  />
                ) : null
              }
              onPress={() => selectTab(id)}
            />
          );
        })}
        {purchaseScope || orderScope ? (
          <SheetButton
            label={purchaseCopy.title}
            icon={moreIcon("receipt")}
            onPress={() => {
              if (purchaseScope && harness) setPurchaseOpen(purchaseScope);
              else if (purchaseOrder && orderScope)
                setPurchaseNotice({
                  target: null,
                  scope: orderScope,
                  api: purchaseOrder,
                });
              else if (purchaseScope) setPurchaseOpen(purchaseScope);
            }}
          />
        ) : null}
        {pms ? (
          <SheetButton
            label={pmCopy.title}
            icon={moreIcon("calendar")}
            onPress={() =>
              setPmTrailIn({
                siteId: site.id,
                pms: [{ pmId: null, order: null }],
              })
            }
          />
        ) : null}
      </SheetSection>
    ) : null;
  const weekView =
    firstWeek && weekSite && firstWeekState
      ? firstWeekView(firstWeekState, weekSite.time_zone, Date.now())
      : null;
  const weekWaiting =
    weekSite && firstWeekState ? waitingFor(firstWeekState) : null;
  const openFirstWeek = () => {
    if (!weekSite || (!weekHere && !onSiteChange(weekSite.code))) return;
    setSheetOpen(false);
    setFirstWeekIn({ siteId: weekSite.id, from: tab, away: false, step: null });
  };
  const weekBack = firstWeekOpen ? t("mobile.firstWeek.title") : tabLabels[tab];
  /** Opens a tab from the list, whose Back returns to `step`. */
  const leaveWeek = (
    step: FirstWeekStep,
    id: TabId,
    open = () => selectTab(id),
  ) => {
    const offset = { x: 0, y: homeScroll.current };
    open();
    if (tab === "home" && reaches(layout, id))
      setHomeLeft({ siteId: site.id, tab: id, offset, step });
    if (firstWeekOpen)
      setFirstWeekIn({ siteId: site.id, from: tab, away: true, step });
  };
  const openWeekPm = (pmId: string | null) =>
    setPmTrailIn({
      siteId: site.id,
      pms: [{ pmId, order: null, back: weekBack }],
    });
  const openWeekStep = (step: FirstWeekStep) => {
    const openTab = (id: TabId, open?: () => void) => leaveWeek(step, id, open);
    const state = firstWeekState?.list?.steps.find((at) => at.step === step);
    if (!state) return;
    openStep(state, {
      addAsset: () => openTab("assets", () => runAdd("asset")),
      printLabels: () => locations.labels?.print?.([]),
      people: () => openScreen("people", weekBack),
      pms: () => openWeekPm(null),
      tab: (id) => openTab(id),
      ready: () =>
        openTab("work", () => {
          selectTab("work");
          setReadyWork({ siteId: site.id });
        }),
    });
  };
  const suggested: Suggested | null = firstWeek
    ? {
        writing: firstWeek.store.suggestion,
        timeZone: site.time_zone,
        fits: (suggestion) => stillFits(suggestion, locations.assets),
        onOpen: (source) =>
          openSource(source, {
            holdsAsset: (id) => assets.assetTree.get(id) !== undefined,
            holdsPm: (id) =>
              [...(pmList ?? []), ...(pms?.routes ?? [])].some(
                (node) => node.pm.id === id,
              ),
            asset: (id) =>
              leaveWeek("labels", "assets", () => {
                assets.openAsset(id);
                selectTab("assets");
                setLinkedAsset({ siteId: site.id, id, back: weekBack });
              }),
            pm: openWeekPm,
            missing: (code) =>
              showMessage(t("mobile.firstWeek.suggestion.notHere", { code })),
          }),
      }
    : null;
  const hideFirstWeek = (hidden: boolean) => {
    firstWeek?.store.setHidden(hidden);
    if (!hidden) return;
    setLater({
      text: t("mobile.firstWeek.hidden"),
      ms: UNDO_MS,
      action: {
        label: t("mobile.firstWeek.undo"),
        onPress: () => {
          setLater(null);
          firstWeek?.store.setHidden(false);
        },
      },
    });
  };
  const retryFirstWeek = () => firstWeek?.store.refresh();
  const firstWeekRow =
    weekView || (weekWaiting && weekWaiting !== "offline") ? (
      <SheetButton
        label={t("mobile.firstWeek.title")}
        detail={weekView?.count ?? undefined}
        icon={moreIcon("check")}
        onPress={openFirstWeek}
      />
    ) : null;
  // Only once the page of all six isn't over it.
  const fromStep =
    !firstWeekOpen && homeLeft?.siteId === site.id && homeLeft.step != null;
  /** Filled only where Home has no filled button before it (DESIGN.md, Home). */
  const firstWeekCard = (homeFilled: boolean) =>
    firstWeek && suggested && weekHere && weekView && firstWeekState?.onHome ? (
      <FirstWeekCard
        view={weekView}
        server={firstWeek.server}
        filled={!homeFilled}
        arriving={fromStep}
        suggested={suggested}
        onSeeAll={openFirstWeek}
        onOpen={openWeekStep}
        onHide={hideFirstWeek}
        onRetry={retryFirstWeek}
      />
    ) : weekHere && weekWaiting && weekWaiting !== "offline" ? (
      <WaitingCard
        waiting={weekWaiting}
        retrying={firstWeekState?.retrying ?? false}
        onSeeAll={openFirstWeek}
        onRetry={retryFirstWeek}
      />
    ) : null;
  const existingWeek = firstWeekCard(reviewFilled(existingSections));
  const rootHidden = weekOpen || visibleMyRequests !== null;
  // Preserve the tab's scroll position under a pushed report or PM page.
  const showingSheet = sheetOpen && !screen;
  const choosingAction = addOpen && adding.kind === "sheet";
  const showingPurchase =
    purchaseNotice !== null &&
    purchaseNotice.api === purchaseOrder &&
    purchaseNotice.scope === orderScope;
  const transferApi = parts?.api.transferNotice;
  const showingTransfer = !!transferApi && transferNotice?.siteId === site.id;
  const overReports =
    pmTrail.length > 0 ||
    showingSheet ||
    choosingAction ||
    (!!workData && workOrderOpen !== null) ||
    (!!flags && flagsOpen !== null) ||
    showingPurchase ||
    showingTransfer;
  const rootCovered =
    rootHidden ||
    reportOpen ||
    insightJobs !== null ||
    firstWeekOpen ||
    overReports;
  // A new foreground screen can also come from outside the shell (for
  // example a label link). Only leaving the exposed tab ends the wait.
  // A report or sheet already beneath the job is still its way back.
  const tabInFront =
    !rootCovered && !screen && !accessibilityHidden && ask?.place !== "sheet";
  useLayoutEffect(() => {
    // Navigation and arrival can commit together. Retire only the selection
    // that was waiting, even if the person explicitly opened the same ID.
    if (waitingInFront && !tabInFront)
      setWorkOrderOpenIn((was) => (was === waitingInFront ? null : was));
    const next = awaitingJob && tabInFront ? workOrderOpenIn : null;
    if (next !== waitingInFront) setWaitingInFront(next);
  }, [awaitingJob, tabInFront, workOrderOpenIn, waitingInFront]);
  // No window goes to move VoiceOver back, so the page under the job does.
  useEffect(() => {
    if (rootCovered) return;
    if (ios) focusBack.current?.();
    focusBack.current = null;
  }, [rootCovered, ios]);
  const feedVisible =
    tab === "inbox" &&
    !inboxPushed &&
    !rootCovered &&
    !screen &&
    !accessibilityHidden;
  const feedOpened = useFeedOpening(feed, feedVisible);
  const upgradeStore = feed?.upgrades?.store;
  useLayoutEffect(() => {
    if (!upgradeStore) return;
    const watch = () =>
      upgradeStore.watch(feedVisible && AppState.currentState === "active");
    watch();
    const subscription = AppState.addEventListener("change", watch);
    return () => {
      subscription.remove();
      upgradeStore.watch(false);
    };
  }, [upgradeStore, feedVisible]);
  const feedHeading = useRef<HostInstance>(null);
  function placeInFeed(node: HostInstance, stillWanted?: () => boolean) {
    const scroll = bodyScroll.current;
    const content = scroll?.getInnerViewRef();
    if (!scroll || !content) return;
    node.measureLayout(content, (_x, y) => {
      if (scroll !== bodyScroll.current || (stillWanted && !stillWanted()))
        return;
      scroll.scrollTo({
        y: Math.max(0, y - spacing.lg),
        animated: false,
      });
      node.focus();
      AccessibilityInfo.sendAccessibilityEvent(node, "focus");
    });
  }
  // Back (including native dismissal) and returning through Review all
  // expose the same Inbox. Read only once it actually becomes visible.
  useLayoutEffect(() => {
    const upgrades = feed?.upgrades;
    if (!upgrades) return;
    const step = upgrades.journey.arrive(
      site.id,
      tab === "inbox" && inboxShown,
      feedVisible && (!!feed.state.saved || feed.state.failed || !feed.online),
    );
    if (step?.kind === "open") openInboxOrder(step.order, inboxCopy.noCode);
    else if (step?.kind === "back") {
      const row = feed.state.saved?.rows.find(
        (r) => r.id === step.id && r.site_id === step.site,
      );
      if (row) void upgrades.store.reopen(row, step.order);
      else if (feedHeading.current) placeInFeed(feedHeading.current);
    }
    if (tab !== "inbox" && upgrades.list) upgrades.store.close();
  });
  const firstWeekStore = firstWeek?.store;
  const overPage = pmTrail.length > 0 || workOrderOpen !== null || reportOpen;
  const weekPlace =
    screen || accessibilityHidden
      ? null
      : showingSheet
        ? "sheet"
        : firstWeekOpen
          ? overPage
            ? null
            : "page"
          : rootCovered
            ? null
            : tab === "home"
              ? "today"
              : tab === "more"
                ? "more"
                : null;
  const homeInView = weekHere && weekPlace === "today";
  useEffect(() => {
    firstWeekStore?.inFront(weekPlace && { place: weekPlace, site: site.id });
  }, [firstWeekStore, weekPlace, site.id]);
  useEffect(() => {
    firstWeekStore?.siteOpened(site.id);
  }, [firstWeekStore, site.id]);
  // Each read says it anew, and an ended conversation says it sooner.
  const backlogRead = homeMonitor?.widgets.backlog.value?.data;
  useEffect(() => {
    if (backlogRead)
      firstWeekStore?.askHumRead(
        backlogRead.after.site_id,
        backlogRead.insight.ai,
      );
  }, [firstWeekStore, backlogRead]);
  const askHumOff =
    ask?.state.kind === "closed" && ask.state.ended === "ai_off";
  useEffect(() => {
    if (askHumOff) firstWeekStore?.askHumRead(site.id, false);
  }, [firstWeekStore, askHumOff, site.id]);
  // A finished list stays up through this visit to Home, whatever covers it.
  useEffect(() => {
    if (homeInView) firstWeekStore?.homeShown(true);
    else if (tab !== "home" || !weekHere) firstWeekStore?.homeShown(false);
  }, [firstWeekStore, homeInView, tab, weekHere]);
  const reportOpening = reportInFront({
    page: customOpen
      ? "custom"
      : complianceOpen
        ? "compliance"
        : backlogOpen
          ? "backlog"
          : tab === "reports" && reportsOverview && !rootCovered
            ? "overview"
            : null,
    covered:
      overReports || !!screen || accessibilityHidden || ask?.place === "sheet",
    gone: reportsOverview?.overview.gone() ?? false,
    backlog: backlog?.read() ?? null,
    compliance: compliance && {
      store: compliance,
      range: complianceRange,
      filters: complianceFilters,
    },
    custom: reader?.state(),
  });
  const reportOpened = useRef(reportOpening);
  reportOpened.current = reportOpening;
  const reportKey = reportOpening?.key;
  useEffect(() => {
    if (reportKey && reportOpened.current)
      firstWeekStore?.reportOpened(site.id, reportOpened.current.report);
  }, [firstWeekStore, site.id, reportKey]);
  const inProposalList =
    tab === "inbox" &&
    inboxList === "agent_proposals" &&
    !inboxDetail &&
    !inboxFetching;
  const proposalPreview = inboxDetail && proposalOfItem(inboxId) !== null;
  const refreshProposals = proposals?.queue.refresh;
  const proposalListVisible =
    inProposalList && !rootCovered && !screen && !accessibilityHidden;
  const proposalQueueOnline = proposals?.queue.online;
  useEffect(() => {
    if (!proposalListVisible || !proposalQueueOnline || !refreshProposals)
      return;
    if (AppState.currentState == null || AppState.currentState === "active")
      refreshProposals();
    const foreground = AppState.addEventListener("change", (state) => {
      if (state === "active") refreshProposals();
    });
    return () => foreground.remove();
  }, [proposalListVisible, proposalQueueOnline, refreshProposals]);
  const gettingJob = t("mobile.ask.gettingJob");
  const clearGettingJob = () =>
    setLater((was) => (was?.text === gettingJob ? null : was));
  const jobWait = useJobWait<WorkOrderPageOpen>({
    scope: workOrders ? requestScope : null,
    place:
      rootCovered || screen || accessibilityHidden || ask?.place === "sheet"
        ? null
        : tab,
    online: status.connection === "online",
    holds: (id) => workOrders?.orders.some((order) => order.id === id) ?? false,
    onFetch: onRetrySync,
    // Outlasts the wait, whose end replaces or clears it.
    onWait: () => setLater({ text: gettingJob, ms: CITED_WAIT_MS * 2 }),
    onOpen: (open) => {
      clearGettingJob();
      setWorkOrderOpen(open);
    },
    onEnd: (why, ended) => {
      if (why === "left") clearGettingJob();
      else if (why === "access")
        setLater({ text: t("mobile.home.m5.jobAccessChanged"), ms: UNDO_MS });
      else
        setLater({
          text: t("mobile.home.m5.jobNotHere"),
          ms: UNDO_MS,
          action: {
            label: t("mobile.home.m5.retry"),
            onPress: () => {
              setLater(null);
              jobWait.retry(ended);
            },
          },
        });
    },
  });
  // Over an open work order, whose page is a Modal too, it stands in that page.
  const purchaseWindow = showingPurchase ? (
    <PurchaseOrderNotice
      ref={notice}
      key={JSON.stringify([orderScope, purchaseNotice.target])}
      api={purchaseNotice.api}
      target={purchaseNotice.target}
      siteId={site.id}
      siteName={site.name}
      timeZone={site.time_zone}
      currency={site.currency}
      prepare={
        held.some((role) => can(role, "preparePurchases"))
          ? parts?.api
          : undefined
      }
      jobs={workOrders?.orders ?? []}
      canReceive={held.some((role) => can(role, "recordPurchaseReceipt"))}
      renderReceiptFab={(onPress, label) => (
        <View style={[styles.androidFab, { bottom: safeBottom + spacing.lg }]}>
          <Fab onPress={onPress} label={label} />
        </View>
      )}
      online={status.connection === "online"}
      onClose={closePurchase}
      onOpenJob={(id) =>
        notice.current?.dismiss(() =>
          openHeldOrder({ kind: "page", id, returnLabel: tabLabels[tab] }),
        )
      }
    />
  ) : null;
  const scanFromRequests =
    !ios &&
    visibleMyRequests &&
    visibleMyRequests.siteId !== null &&
    visibleMyRequests.canEdit
      ? scan
      : undefined;
  const flagEntries =
    tab === "assets" && flags && (flags.mayFlag || flags.mayHandle) ? (
      <FlagEntries flags={flags} onOpen={setFlagsOpen} />
    ) : null;
  // The approval foot can wrap or stack. Keep its confirmation in the
  // same layout, leaving the shell timer and announcement in one place.
  const inApproval =
    later?.approval && approvalPage && inboxId !== null && !rootCovered;
  const message = later ? (
    <MessageCard
      message={{ kind: "later", ...later, body: laterBody }}
      onAction={later.action?.onPress ?? (() => setLater(null))}
    />
  ) : null;
  // The order page is a window over all of this: it draws the message itself.
  const laterCard = openOrderId === null ? message : null;
  const inboxTab = (
    <InboxTab
      inbox={inbox.data}
      openId={inboxDetail ? inboxId : null}
      onOpen={(id) => {
        setInboxDetail(id);
        if (id === null) feedOpened();
      }}
      deviceId={inbox.deviceId}
      timeZone={site.time_zone}
      locationTree={assets.tree}
      siteName={site.name}
      nameOf={inbox.nameOf}
      requests={inbox.requests}
      held={held}
      list={inboxList === "approvals" ? null : inboxList}
      onList={setInboxList}
      feed={feed && { ...feed, heading: feedHeading, place: placeInFeed }}
      swipeRead={swipeRead}
      onTarget={openTarget}
      proposals={inboxProposals}
      onChanged={setInboxChanged}
      leave={leaveInbox}
      actions={{ ...inbox.actions, openRecord: openInboxRecord }}
    />
  );
  const recordCovered =
    accessibilityHidden ||
    showingSheet ||
    choosingAction ||
    showingTransfer ||
    showingPurchase ||
    flagsOpen !== null ||
    ask?.place === "sheet" ||
    inboxFetching;
  const body = (
    <View
      // Kept a real view: hiding a flattened one moves what is in it to a new
      // parent, and Android closes and reopens a window that moves, on top.
      collapsable={false}
      onFocus={upgradeStore?.focusMoved}
      onTouchStart={upgradeStore?.focusMoved}
      accessibilityElementsHidden={accessibilityHidden}
      importantForAccessibility={
        accessibilityHidden ? "no-hide-descendants" : "auto"
      }
      style={[
        styles.fill,
        {
          backgroundColor: colors.canvas,
        },
      ]}
    >
      <View
        style={[
          styles.fill,
          rail && { marginLeft: railWidth },
          rootHidden && styles.hidden,
        ]}
        pointerEvents={rootCovered ? "none" : "auto"}
        accessibilityElementsHidden={rootCovered}
        importantForAccessibility={rootCovered ? "no-hide-descendants" : "auto"}
      >
        {purchaseScope ? (
          <PurchaseFixtureScreen
            key={purchaseScope}
            port={harness?.port}
            visible={purchaseVisible}
            online={status.connection === "online"}
            close={() => setPurchaseOpen(null)}
            siteName={site.name}
            timeZone={site.time_zone}
            top={topInset + spacing.sm}
            bottom={
              // Android tabs already occupy layout space. Purchases hides Add.
              rail || !ios
                ? safeBottom + spacing.md
                : messagesBottom + spacing.md
            }
            rootBar={rootBar}
            rootTitle={
              <HeaderTitle {...headerProps} title={purchaseCopy.title} />
            }
            navigation={(back, onBack) => (
              <InboxBar
                back={back}
                background={colors.surface}
                onBack={onBack}
              />
            )}
          />
        ) : null}
        {purchaseVisible ? null : (tab === "stock" ||
            scannedStockActive ||
            Boolean(parts?.openPartId)) &&
          parts ? (
          <StockScreen
            onOpenRepairOrder={(id) =>
              setWorkOrderOpen({
                kind: "page",
                id,
                returnLabel: tabLabels.stock,
              })
            }
            siteId={site.id}
            siteName={site.name}
            session={session}
            api={parts.api}
            online={status.connection === "online"}
            syncedAt={syncedAt}
            auditAccess={locations.audit ?? null}
            initialPartId={parts.openPartId}
            onClearInitialPart={parts.onClearOpenPart}
            onPrintLabel={parts.onPrintLabel}
            onSignedOut={onSignOut}
            onRecordOpenChange={(open) => {
              setStockRecordOpen(open);
              if (!open) setScannedStockActive(false);
            }}
            showAddPart={showAddPart}
            quickAdd={stockRoot ? add : null}
            ask={askParts}
          />
        ) : tab === "assets" ? (
          <AssetsTab
            key={presses}
            linked={
              linkedAsset?.siteId === site.id
                ? {
                    ...linkedAsset,
                    onBack: linkedAsset.report ? backToReport : leaveTab,
                  }
                : null
            }
            assets={assets}
            orders={workOrders?.orders}
            data={locations}
            assetCost={
              assetCost ? (id) => assetCost(id, openAssetOrder) : undefined
            }
            assetMeters={
              assetMeters
                ? (id, page) =>
                    assetMeters(id, page, ({ text, body }) =>
                      setLater({ text, offlineBody: body }),
                    )
                : undefined
            }
            assetSpareParts={
              parts
                ? (assetId, assetName, retired) => (
                    <AssetSparePartsSection
                      assetId={assetId}
                      assetName={assetName}
                      retired={retired}
                      access={{
                        siteId: site.id,
                        siteName: site.name,
                        session,
                        api: parts.api,
                        online: status.connection === "online",
                        auditAccess: locations.audit ?? null,
                        onPrintLabel: parts.onPrintLabel,
                        onSignedOut: onSignOut,
                        onFitChanged: parts.onFitChanged,
                      }}
                    />
                  )
                : undefined
            }
            reportProblem={
              reportProblem && {
                guest: guest !== undefined,
                ...reportProblem,
              }
            }
            flagTip={
              tipShowing && tipLook === "note" && tipCopy
                ? { ...tipCopy, onClose: () => setTip("done") }
                : null
            }
            onLeadFrame={setLeadReport}
            proposals={inboxProposals}
            mayEdit={mayEdit}
            ask={askParts}
            rootHeader={rootBar}
            rootTitle={
              <View style={styles.equipmentTitle}>
                <View
                  style={[
                    styles.equipmentName,
                    ((flags?.mayHandle && flags.mayFlag) || fontScale > 1.15) &&
                      styles.fullEquipmentName,
                  ]}
                >
                  <HeaderTitle {...headerProps} />
                </View>
                {flagEntries}
              </View>
            }
            top={topInset + spacing.sm}
            bottom={assetsBottom - scrollEndInset}
            scrollEndInset={scrollEndInset}
            onScrolled={setListScrolled}
            onMessage={showMessage}
            onSettle={(itemId) => {
              setInboxDetail(itemId);
              selectTab("inbox");
            }}
            assetPms={
              pms
                ? (assetId) => (
                    <AssetPmsSection
                      data={pms}
                      asset={{ id: assetId, name: assets.asset?.name ?? "" }}
                      types={locations.types ?? []}
                      onOpen={(open) =>
                        setPmTrailIn({ siteId: site.id, pms: [open] })
                      }
                      onViewDefaults={onViewTypeDefaults}
                      onOpenWorkOrder={openAssetOrder}
                      onMessage={showMessage}
                    />
                  )
                : undefined
            }
            assetWork={
              workOrders
                ? (assetId) => (
                    <AssetWorkSection
                      key={assetId}
                      data={workOrders}
                      assetId={assetId}
                      {...assetWorkOf(
                        workOrders.orders,
                        assetId,
                        workOrders.assets,
                      )}
                      reasonOf={(id) => cancelReasonOf(workOrders.eventsOf(id))}
                      onOpen={openAssetOrder}
                    />
                  )
                : undefined
            }
            stopLead={
              workOrders?.may("recordStopWithoutWorkOrder")
                ? (assetId) => (
                    <StopLead
                      key={assetId}
                      data={workOrders}
                      assetId={assetId}
                    />
                  )
                : undefined
            }
            assetFlags={
              keptPhotos || flags || workOrders
                ? (assetId) => (
                    <>
                      {workOrders ? (
                        <AssetSection part="downtime">
                          <PhoneAssetDowntime
                            data={workOrders}
                            assetId={assetId}
                            onOpenOrder={openAssetOrder}
                          />
                        </AssetSection>
                      ) : null}
                      <AssetSection part="flags">
                        <AssetFlags
                          assetId={assetId}
                          source={{
                            flags: flags?.flags ?? [],
                            photoOf:
                              keptPhotos?.photoOf ??
                              flags?.photoOf ??
                              (() => null),
                            keptOf: keptPhotos?.keptOf,
                            remotePhoto: keptPhotos?.remotePhoto,
                            timeZone: site.time_zone,
                            onOpenFlag: flags
                              ? (id) => setFlagsOpen({ kind: "detail", id })
                              : undefined,
                          }}
                        />
                      </AssetSection>
                    </>
                  )
                : undefined
            }
            onFlagQuery={
              flags?.mayFlag
                ? {
                    offer: mayEdit
                      ? flagCopy.noHitsOfferHandler
                      : flagCopy.noHitsOffer,
                    flag: (query) =>
                      setFlagsOpen({
                        kind: "raise",
                        start: {
                          location_id: assets.level,
                          near_asset_id: null,
                          name: query,
                        },
                      }),
                  }
                : undefined
            }
          />
        ) : tab === "requests" && ownRequests ? (
          <MyRequests
            key={site.id}
            data={ownRequests}
            filter={requestFilter}
            ask={askParts}
            root={{
              bar: (
                <View style={{ paddingTop: topInset + spacing.sm }}>
                  {rootBar}
                </View>
              ),
              title: (
                <View style={styles.scrolledTitle}>
                  <HeaderTitle {...headerProps} />
                </View>
              ),
              bottom: pageEnd,
              opened: requestOpen,
              onOpened: setRequestOpen,
              onScrolled: setListScrolled,
            }}
          />
        ) : approvalPage ? (
          <>
            <View style={{ paddingTop: topInset + spacing.sm }}>
              <InboxBar
                back={inboxBack}
                title={t("mobile.approvals.title")}
                background={colors.canvas}
                onBack={inboxPop}
                ask={askParts}
              />
              {askParts?.strip}
            </View>
            <View
              style={{
                flex: 1,
                marginBottom: rail ? safeBottom : ios ? messagesBottom : 0,
              }}
            >
              <ApprovalScreen
                phone={inbox.approvals}
                confirmation={inApproval ? laterCard : null}
                siteName={site.name}
                onChanged={setInboxChanged}
                leave={leaveInbox}
                id={inboxId}
                zone={site.time_zone}
                onOpen={(detailId) =>
                  setInboxNav({ siteId: site.id, list: "approvals", detailId })
                }
                onOrder={openInboxOrder}
                typeName={(asset) => {
                  const type = workOrders?.assets.find(
                    (a) => a.id === asset,
                  )?.asset_type_id;
                  return locations.types?.find((t) => t.id === type)?.name;
                }}
                heldSimilar={(item) =>
                  heldSimilar(workOrders, item, new Date().toISOString())
                }
                onDone={(text) => {
                  setSheetOpen(false);
                  setLater({ text, approval: true });
                  feed?.fetchRecord();
                }}
              />
            </View>
          </>
        ) : inboxRequest ? (
          <>
            <View style={{ paddingTop: topInset + spacing.sm }}>
              <InboxBar
                back={inboxBack}
                background={colors.canvas}
                onBack={inboxPop}
                ask={askParts}
              />
              {askParts?.strip}
            </View>
            <BarInPlaceOfTabs.Provider value={setRequestBar}>
              <KeyboardRoom key={inboxId}>{inboxTab}</KeyboardRoom>
            </BarInPlaceOfTabs.Provider>
          </>
        ) : (
          <>
            <View style={{ paddingTop: topInset + spacing.sm }}>
              {inboxPushed ? (
                <>
                  <InboxBar
                    back={inboxBack}
                    title={
                      tab === "inbox" &&
                      inboxList === "agent_proposals" &&
                      !inboxDetail
                        ? queueCopy.title
                        : undefined
                    }
                    background={colors.canvas}
                    onBack={inboxPop}
                    pill={fetchingPill}
                    ask={askParts}
                  />
                  {askParts?.strip}
                </>
              ) : (
                rootBar
              )}
            </View>
            <SheetScrollView
              ref={bodyScroll}
              key={
                inboxDetail
                  ? inboxId
                  : inboxFetching
                    ? `fetching-${fetching?.id}`
                    : tab === "inbox" && inboxList
                      ? `${site.id}-${inboxList}`
                      : `${site.id}-${tab}`
              }
              refreshControl={
                todaySource ? (
                  <RefreshControl
                    refreshing={refreshing}
                    onRefresh={refreshToday}
                  />
                ) : undefined
              }
              // A sheet's Modal drawn in the body is still inside this scroll
              // view for React Native's responder, so with "never" the first
              // tap on the sheet only put the keyboard away (#930).
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode={
                ios && proposalPreview ? "interactive" : undefined
              }
              automaticallyAdjustKeyboardInsets={
                tab === "reports" || inboxDetail
              }
              contentOffset={
                tab === "home" ? homeOffset(homeLeft, site.id) : undefined
              }
              onScrollBeginDrag={
                feedVisible ? upgradeStore?.focusMoved : undefined
              }
              onScroll={(e) => {
                const { y } = e.nativeEvent.contentOffset;
                if (tab === "home") homeScroll.current = y;
                setListScrolled(y > 0);
              }}
              scrollEventThrottle={16}
              style={[styles.fill, { marginBottom: scrollEndInset }]}
              contentContainerStyle={[
                styles.body,
                {
                  paddingTop: inboxPushed ? spacing.lg : 0,
                  paddingBottom:
                    addFade?.listEnd ??
                    pageEnd - scrollEndInset + spacing["3xl"],
                },
              ]}
            >
              {inboxPushed ||
              todaySource ||
              roleFrame ||
              tab === "work" ? null : (
                <View
                  style={
                    tab === "reports"
                      ? styles.reportTitle
                      : styles.scrolledTitle
                  }
                >
                  <HeaderTitle {...headerProps} />
                </View>
              )}
              {/* Home draws its own title, and this under it (#821). */}
              {tab === "home" && !todaySource && !roleFrame ? myRequests : null}
              {tab === "home" && !todaySource && !roleFrame && existingWeek ? (
                <View style={styles.homePanels}>{existingWeek}</View>
              ) : null}
              {roleToday && !todaySource && !roleFrame && phoneHome ? (
                <View style={styles.homePanels}>
                  <RoleSections
                    key={roleToday.key}
                    sections={existingSections}
                    timeZone={site.time_zone}
                    existing={null}
                    panels={homePanels(existingSections, editHome(true))}
                    insight={homeInsight}
                    {...roleActions}
                  />
                </View>
              ) : null}
              {roleFrame ? (
                <RoleTodayScreen
                  key={roleFrame.key}
                  today={roleFrame}
                  syncedAt={syncedAt}
                  timeZone={site.time_zone}
                  entry={myRequests}
                  edit={editHome(false)}
                  firstWeek={firstWeekCard(reviewFilled(roleFrame.sections))}
                  panels={homePanels(roleFrame.sections)}
                  insight={homeInsight}
                  existing={workList}
                  {...roleActions}
                />
              ) : tab === "home" && workOrders && todaySource ? (
                <TodayScreen
                  underTitle={myRequests}
                  underPlate={(plateInProgress, plateFilled) => {
                    const under = roleInput
                      ? roleTodayOf({
                          ...roleInput,
                          plateInProgress,
                          plateFilled,
                        })
                      : null;
                    return (
                      <>
                        {firstWeekCard(
                          plateFilled || reviewFilled(under?.sections ?? []),
                        )}
                        {under && (under.sections.length > 0 || phoneHome) ? (
                          <RoleSections
                            key={under.key}
                            sections={under.sections}
                            timeZone={site.time_zone}
                            existing={null}
                            plate
                            panels={homePanels(
                              under.sections,
                              editHome(true),
                              true,
                            )}
                            insight={homeInsight}
                            {...roleActions}
                          />
                        ) : null}
                      </>
                    );
                  }}
                  contractIdle={
                    roleInput !== null && contractsIdlePlate(roleInput)
                  }
                  data={workOrders}
                  source={todaySource}
                  starting={startingAtSite === site.id}
                  onStartOnSpot={() => setStartingAtSite(site.id)}
                  onCloseOnSpot={() => setStartingAtSite(null)}
                  showOnSpotLink={plans}
                  onOpen={(id, action) =>
                    setWorkOrderOpen({
                      kind: "page",
                      id,
                      fromToday: true,
                      ...(action ? { action } : {}),
                    })
                  }
                  onRetrySync={refreshToday}
                  refreshCount={todayRefreshCount}
                />
              ) : tab === "home" || tab === "work" ? (
                workList
              ) : tab === "more" ? (
                guest ? (
                  <GuestAccount
                    session={{ ...session, guest }}
                    onSignOut={onSignOut}
                  />
                ) : (
                  <View style={!ios && styles.moreFlat}>
                    <SheetRows
                      session={session}
                      typesCount={typesCount}
                      lead={moreRows}
                      overSettings={firstWeekRow}
                      onSelectSite={onSiteChange}
                      onOpenScreen={openScreen}
                      onMessage={showMessage}
                      onSignOut={onSignOut}
                    />
                  </View>
                )
              ) : tab === "reports" ? (
                backlogView && reportsOverview ? (
                  <View style={ios ? styles.report : styles.reportFlat}>
                    <ReportsOverview
                      key={site.id}
                      {...reportsOverview}
                      backlog={backlogView.store}
                      compliance={compliance}
                      timeZone={backlogView.timeZone}
                      online={backlogView.online}
                      covered={
                        backlogView.covered || backlogOpen || workReportOpen
                      }
                      openable={backlogView.openable}
                      change={backlogView.change}
                      onOpenOrder={backlogView.onOpenOrder}
                      onOpenBacklog={() => setBacklogSite(site.id)}
                      onOpenWork={
                        workReport
                          ? () =>
                              setWorkReportIn({
                                store: workReport,
                                counted: null,
                              })
                          : undefined
                      }
                      onOpenCompliance={() => setComplianceSite(site.id)}
                      onOpenComplianceView={(settings) => {
                        setComplianceView(settings);
                        setComplianceSite(site.id);
                      }}
                      onHomeChanged={() => void phoneHome?.layoutChanged()}
                      onOpenReport={openCustomReport}
                      onOpenPm={
                        pms
                          ? (pmId) =>
                              setPmTrailIn({
                                siteId: site.id,
                                pms: [
                                  {
                                    pmId,
                                    order: null,
                                    back: tabLabels.reports,
                                  },
                                ],
                              })
                          : null
                      }
                    />
                  </View>
                ) : null
              ) : inboxFetching && fetching ? (
                <FetchingRecord
                  back={fetchingBack}
                  code={fetching.code ?? fetching.name}
                  onBack={() => {
                    setFetching(null);
                    feedOpened();
                  }}
                />
              ) : (
                inboxTab
              )}
            </SheetScrollView>
          </>
        )}

        {bottomFade ? (
          <View
            pointerEvents="none"
            accessible={false}
            importantForAccessibility="no-hide-descendants"
            style={[
              styles.bottomFade,
              purchaseVisible && styles.hidden,
              { bottom: bottomFade.bottom, height: bottomFade.height },
            ]}
          >
            {/* In points: react-native-svg keeps a "100%" shape at the size it
                first drew, from before the bar was measured. Whole points: a
                part point leaves the last pixels undrawn. */}
            <Svg width="100%" height={bottomFade.height}>
              <Defs>
                <LinearGradient
                  id="assets-bottom-fade"
                  x1="0%"
                  y1="0%"
                  x2="0%"
                  y2="100%"
                >
                  <Stop offset="0%" stopColor={colors.canvas} stopOpacity="0" />
                  <Stop
                    offset={ios ? "45%" : "55%"}
                    stopColor={colors.canvas}
                    stopOpacity="1"
                  />
                </LinearGradient>
              </Defs>
              <Rect
                width="100%"
                height={bottomFade.height}
                fill="url(#assets-bottom-fade)"
              />
            </Svg>
          </View>
        ) : null}
        {tipShowing && tipCopy && tipLook !== "note" ? (
          <FlagTip
            shown={tipLook === "bubble"}
            onFrame={measureBubble}
            {...tipCopy}
            bottom={
              ios
                ? bottomInset + (barHeight + fabSize) / 2 + spacing.unit
                : fabBottom + fabSize + spacing.sm
            }
            onClose={() => setTip("done")}
          />
        ) : null}

        {/* On iPhone the tabs float over this bar's end. On Android it is in
            line above them. */}
        {arranging && phoneHome ? (
          <View
            style={ios ? styles.iosSaveBar : undefined}
            onLayout={(e) => setSaveBarHeight(e.nativeEvent.layout.height)}
          >
            <HomeSaveBar
              arrange={phoneHome.arrange}
              editing={arranging}
              below={
                ios ? barHeight + bottomInset : barHeight > 0 ? 0 : safeBottom
              }
            />
          </View>
        ) : null}
        {purchaseTyping || inboxRequest ? null : ios ? (
          <IosBottom
            items={layout.bar}
            active={barSelection(tab, layout)}
            badges={badges}
            onSelect={barPress(pressTab)}
            add={purchaseVisible ? null : floatingAdd}
            bottom={bottomInset}
            onHeight={setBarHeight}
          />
        ) : (
          <>
            {floatingAdd && !purchaseVisible ? (
              <View style={[styles.androidFab, { bottom: fabBottom }]}>
                {floatingAdd.icon === "flag" || floatingAdd.request ? (
                  <ExtendedFab
                    label={floatingAdd.label}
                    text={
                      floatingAdd.request
                        ? addSheet.request
                        : flagCopy.flagEquipment
                    }
                    icon={floatingAdd.icon}
                    extended={!listScrolled && !onAssetPage}
                    onPress={floatingAdd.onPress}
                  />
                ) : (
                  <Fab
                    label={floatingAdd.label}
                    onPress={floatingAdd.onPress}
                    icon={floatingAdd.icon}
                  />
                )}
              </View>
            ) : null}
            {layout.bar.length > 0 && !rail ? (
              <View
                style={[
                  styles.androidBar,
                  {
                    minHeight: androidNavHeight + safeBottom,
                    paddingBottom: safeBottom,
                    backgroundColor: dark ? colors.surface : colors.dock,
                    borderTopColor: colors.navHairline,
                  },
                ]}
                onLayout={(e) => setBarHeight(e.nativeEvent.layout.height)}
              >
                <TabItems
                  items={layout.bar}
                  active={barSelection(tab, layout)}
                  badges={badges}
                  onSelect={barPress(pressTab)}
                />
              </View>
            ) : null}
          </>
        )}
      </View>
      {rail && !rootHidden ? (
        <View
          pointerEvents={rootCovered ? "none" : "auto"}
          accessibilityElementsHidden={rootCovered}
          importantForAccessibility={
            rootCovered ? "no-hide-descendants" : "auto"
          }
          style={[
            styles.rail,
            {
              paddingTop: topInset + spacing.lg,
              backgroundColor: dark ? colors.surface : colors.dock,
              borderRightColor: colors.navHairline,
            },
          ]}
        >
          <TabItems
            items={layout.bar}
            active={barSelection(tab, layout)}
            badges={badges}
            rail
            onSelect={pressTab}
          />
        </View>
      ) : null}
      {choosingAction ? (
        <OptionSheet
          title={addSheet.title}
          options={adding.actions.map((action) => ({
            id: action,
            label: addSheet[action],
            detail:
              action === "asset" && assets.level === null && !assets.asset
                ? t("mobile.add.locationFirst")
                : undefined,
            leading: (
              <Icon
                name={action}
                size={iconSize.prominent}
                color={colors.textSecondary}
              />
            ),
          }))}
          onPick={(id) => runAdd(id as AddAction)}
          onClose={() => setAddOpen(false)}
        />
      ) : null}
      {visibleMyRequests ? (
        <MyRequests
          key={`requests:${site.id}`}
          data={visibleMyRequests}
          filter={requestFilter}
          initial={myRequestFrom ?? undefined}
          onClose={() => setMyRequestsSite(null)}
          ask={askParts}
          scanFab={
            scanFromRequests ? (
              <View
                style={[styles.androidFab, { bottom: safeBottom + spacing.lg }]}
              >
                <ExtendedFab
                  label={t("mobile.requests.report.scan")}
                  text={t("mobile.requests.report.scan")}
                  icon="scan"
                  extended
                  onPress={scanFromRequests}
                />
              </View>
            ) : null
          }
        />
      ) : null}
      {insightJobs ? (
        <InsightJobs
          key={`insight:${site.id}`}
          jobs={insightJobs.jobs}
          ask={askParts}
          asking={ask?.place === "sheet"}
          siteName={site.name}
          timeZone={site.time_zone}
          online={status.connection === "online"}
          covered={reportOpen || pmTrail.length > 0 || workOrderOpen !== null}
          openable={reportOrders}
          onOpenOrder={(id) =>
            setWorkOrderOpen({
              kind: "page",
              id,
              returnLabel: t("mobile.home.m5.insight.title"),
            })
          }
          onClose={() => setInsightIn(null)}
        />
      ) : null}
      {firstWeek && suggested && firstWeekState && firstWeekOpen ? (
        <FirstWeekPage
          key={`first-week:${site.id}`}
          view={weekView}
          waiting={weekWaiting}
          retrying={firstWeekState.retrying}
          arriving={firstWeekIn.step}
          hidden={firstWeekState.list?.hidden ?? false}
          left={
            firstWeekState.list?.completion_seen === true &&
            !firstWeekState.onHome
          }
          server={firstWeek.server}
          siteName={site.name}
          backLabel={tabLabels[tab]}
          covered={overPage}
          suggested={suggested}
          // Only where Hum last said Ask Hum is on, which this phone keeps.
          ask={
            ask && askParts && firstWeek.store.askHumAt(site.id)
              ? {
                  asking: ask.place === "sheet",
                  strip: askParts.strip,
                  onAsk: askFirstWeek,
                }
              : null
          }
          onClose={() => setFirstWeekIn(null)}
          onOpen={openWeekStep}
          onSkip={firstWeek.store.skip}
          onHide={hideFirstWeek}
          onRetry={retryFirstWeek}
        />
      ) : null}
      {workReport && workReportOpen ? (
        <WorkReportScreen
          key={`work-report:${site.id}`}
          store={workReport}
          siteName={site.name}
          timeZone={site.time_zone}
          online={status.connection === "online"}
          covered={
            backlogOpen || countedWork !== null || overReports || jobClosing
          }
          openable={reportOrders}
          backLabel={tabLabels[tab]}
          onOpenOrder={(id) =>
            setWorkOrderOpen({
              kind: "page",
              id,
              returnLabel: sessionText("session.work-report.title"),
              layer: true,
            })
          }
          nameOf={workFilterName}
          choices={workFilters}
          nowOpener={openCounted}
          onClose={() => setWorkReportIn(null)}
        />
      ) : null}
      {countedWork && workOrders && workReport ? (
        <CountedWorkPage
          {...workState}
          data={workOrders}
          visit={countedWork}
          covered={overReports}
          siteName={site.name}
          back={{
            label: sessionText("session.work-report.title"),
            onPress: () =>
              setWorkReportIn({ store: workReport, counted: null }),
          }}
          onOpen={(id) =>
            setWorkOrderOpen({
              kind: "page",
              id,
              returnLabel: workOrderCopy.workOrders,
            })
          }
          onOpenWeek={() =>
            setWorkOrderOpen({
              kind: "week",
              returnLabel: workOrderCopy.workOrders,
            })
          }
        />
      ) : null}
      {backlogView && backlogOpen ? (
        <BacklogScreen
          key={`backlog:${site.id}`}
          {...backlogView}
          ask={askParts}
          siteName={site.name}
          backLabel={
            workReportOpen
              ? sessionText("session.work-report.title")
              : tabLabels[tab]
          }
          onClose={() => setBacklogSite(null)}
        />
      ) : null}
      {compliance && complianceOpen ? (
        <PmComplianceReport
          key={`compliance:${site.id}`}
          ask={askParts}
          orderLinks={
            reportOrders
              ? {
                  visible: reportOrders,
                  open: (id, source) =>
                    setWorkOrderOpen({ kind: "page", id, returnLabel: source }),
                }
              : null
          }
          recoveryPlan={(changes) =>
            workData?.week ? (
              <RecoveryPlanSection
                key={plans ? "planner" : "reader"}
                api={workData.week.api}
                changes={changes}
                online={status.connection === "online"}
                covered={pmTrail.length > 0 || workOrderOpen !== null}
                timeZone={site.time_zone}
                onReview={(recoveryWeek) =>
                  setWorkOrderOpen({
                    kind: "week",
                    recoveryWeek,
                    returnLabel: t("mobile.pm-recovery.title"),
                  })
                }
                onOpenPlanner={() =>
                  setWorkOrderOpen({
                    kind: "week",
                    returnLabel: t("mobile.pm-recovery.title"),
                  })
                }
              />
            ) : null
          }
          planning={
            recoveryPlan && workOrders && plans
              ? {
                  api: recoveryPlan,
                  schedule: workOrders.schedule,
                  onSaved: (text) => {
                    showMessage(text);
                    workOrders.week?.refresh();
                  },
                  onRefused: () => {
                    showMessage(purchaseCopy.denied);
                    workOrders.week?.refresh();
                  },
                }
              : null
          }
          store={compliance}
          coverage={pmCoverage}
          place={compliancePlace}
          onMessage={showMessage}
          machines={
            reaches(layout, "assets")
              ? {
                  holds: (id) => assets.assetTree.get(id) !== undefined,
                  open: openReportAsset,
                }
              : null
          }
          opening={complianceView}
          onFilters={setComplianceFilters}
          onRange={setComplianceRange}
          views={
            reportsOverview
              ? {
                  api: reportsOverview.pmViews,
                  onSaved: (name) =>
                    showMessage(complianceCopy.viewSaved(name)),
                  onLost: reportsOverview.onLost,
                }
              : null
          }
          siteName={site.name}
          timeZone={site.time_zone}
          online={status.connection === "online"}
          covered={pmTrail.length > 0 || workOrderOpen !== null}
          backLabel={tabLabels[tab]}
          onClose={() => setComplianceSite(null)}
          onOpenPm={
            pms
              ? (pmId, back, reportBack) =>
                  setPmTrailIn((was) => ({
                    siteId: site.id,
                    pms: [
                      ...(was?.siteId === site.id ? was.pms : []),
                      { pmId, order: null, back, reportBack },
                    ],
                  }))
              : null
          }
        />
      ) : null}
      {customOpen ? (
        <CustomReportScreen
          store={reader}
          combined={reportsOverview?.combined ?? null}
          ask={askParts}
          onAskChart={askChart}
          siteName={site.name}
          timeZone={site.time_zone}
          online={status.connection === "online"}
          covered={pmTrail.length > 0 || workOrderOpen !== null || jobClosing}
          backLabel={tabLabels[tab]}
          openable={reportOrders}
          onOpenOrder={(id, fromRecords) =>
            setWorkOrderOpen({
              kind: "page",
              id,
              returnLabel: customName,
              ...(fromRecords && { layer: true }),
            })
          }
          stops={
            workOrders?.stopsOf && {
              holds: (assetId, id) =>
                workOrders.stopsOf?.(assetId).some((s) => s.id === id) ?? false,
              sheet: (assetId, id, onClose, onOpenOrder) => (
                <StopsSheet
                  data={workOrders}
                  assetId={assetId}
                  start={{ kind: "stop", id }}
                  onOpenOrder={onOpenOrder}
                  onClose={onClose}
                />
              ),
            }
          }
          onPinned={() => void phoneHome?.layoutChanged()}
          onClose={() => {
            reader.leave();
            setCustomIn(null);
          }}
        />
      ) : null}
      {pms
        ? pmTrail.map((open, at) => (
            <Layer
              key={`${site.id}:${at}:${open.pmId ?? ""}`}
              covered={at < pmTrail.length - 1}
            >
              <PmsScreen
                data={pms}
                ask={askParts}
                onShow={(pmId) =>
                  setPmTrailIn((was) =>
                    was?.siteId === site.id
                      ? { ...was, pms: showPmAt(was.pms, at, pmId) }
                      : was,
                  )
                }
                startAt={open.pmId}
                from={open.order ? "work" : "more"}
                back={open.back}
                reportBack={open.reportBack}
                asset={open.asset}
                coveredByOrder={workOrderOpen !== null}
                onOpenWorkOrder={(id, pmCode) =>
                  setWorkOrderOpen({ kind: "page", id, fromPm: pmCode })
                }
                onClose={(message) => {
                  const left = closePmAt(pmTrail, at);
                  setPmTrailIn({ siteId: site.id, pms: left.trail });
                  if (left.order) setWorkOrderOpen(left.order);
                  if (message) showMessage(message);
                }}
              />
            </Layer>
          ))
        : null}
      {workData && workOrderOpen ? (
        <WorkOrderScreens
          key={`work:${site.id}:${presses}`}
          data={workData}
          ask={askParts}
          open={orderWithApprovalBack(
            workOrderOpen,
            approvalPage ? inboxId : null,
          )}
          over={purchaseWindow}
          message={openOrderId === null ? null : message}
          review={
            inboxShown && inbox.approvals && workOrderOpen.kind === "page"
              ? reviewFromOrder(
                  inbox.approvals.store,
                  workOrderOpen,
                  tab,
                  leaveInbox,
                  (detailId, origin) => {
                    setWorkOrderOpen(null);
                    if (approvalPage && detailId === inboxId) return;
                    setInboxNav({
                      siteId: site.id,
                      list: "approvals",
                      detailId,
                      origin,
                    });
                    setTab("inbox");
                  },
                )
              : undefined
          }
          renderPurchase={
            parts && purchaseOrder
              ? (shortage, close) => (
                  <ShortagePurchaseScreen
                    session={session}
                    siteId={site.id}
                    siteName={site.name}
                    timeZone={site.time_zone}
                    parts={parts.api}
                    api={purchaseOrder}
                    shortage={shortage}
                    online={status.connection === "online"}
                    close={close}
                    signedOut={onSignOut}
                    saved={(message) => setLater({ text: message })}
                  />
                )
              : undefined
          }
          pmVersion={
            pms ? (version) => <VersionPage data={pms} {...version} /> : null
          }
          layered={onJobLayer(workOrderOpen, ios) && "app"}
          onOpen={(next) => setWorkOrderOpen(sameLayer(workOrderOpen, next))}
          onClose={() => {
            setWorkOrderOpen(null);
            feedOpened();
          }}
          onMessage={(text) => setLater(text === null ? null : { text })}
          onSettle={(itemId) =>
            leaveInbox(() => {
              setWorkOrderOpen(null);
              setInboxDetail(itemId);
              selectTab("inbox");
            })
          }
        />
      ) : null}
      <View
        style={[
          styles.messages,
          { bottom: rootHidden ? safeBottom + spacing.lg : noticesBottom },
          // A job's own window hides them, and so does its layer.
          onJobLayer(workOrderOpen, ios) && styles.hidden,
        ]}
      >
        {error && !workFailed ? (
          <MessageCard
            message={{ kind: "sync-error", queued: error.queued }}
            onAction={() => {
              setDismissedError(error.failureId);
              onRetrySync();
            }}
          />
        ) : null}
        {inApproval ? null : laterCard}
      </View>
      {flags && flagsOpen ? (
        <FlagsScreen
          key={`${flagsKey}:${presses}`}
          data={{ ...flags, onSaved: flagSaved }}
          open={flagsOpen}
          types={locations.types}
          onOpenAsset={(id) => {
            setFlagsOpen(null);
            assets.openAsset(id);
            selectTab("assets");
          }}
          onClose={() => {
            setFlagsOpen(null);
            feedOpened();
          }}
        />
      ) : null}
      {showingTransfer ? (
        <TransferNotice
          ref={notice}
          key={JSON.stringify([
            site.id,
            transferNotice.id,
            session.rolesAt,
            session.sites,
          ])}
          api={transferApi}
          projectionId={transferNotice.id}
          site={site.id}
          session={session}
          online={status.connection === "online"}
          onSignedOut={onSignOut}
          onClose={() => {
            setTransferNotice(null);
            if (!pressedTap) feedOpened();
          }}
        />
      ) : null}
      {openOrderId === null ? purchaseWindow : null}
      <SiteSheet
        visible={showingSheet}
        session={session}
        onClose={() => setSheetOpen(false)}
        onSelectSite={(code) => {
          if (onSiteChange(code)) setSheetOpen(false);
        }}
        onOpenScreen={openScreen}
        typesCount={typesCount}
        overSettings={firstWeekRow}
        onMessage={showMessage}
        onSignOut={onSignOut}
        footer={sheetFooter}
      />
      {openOrderId === null ? askParts?.panel : null}
    </View>
  );
  const openPurchase =
    orderScope && purchaseOrder
      ? (id: string, allocated: boolean) =>
          setPurchaseNotice({
            target: { id, kind: allocated ? "allocation" : "order" },
            api: purchaseOrder,
            scope: orderScope,
          })
      : null;
  return (
    <PurchaseOrderLinkContext.Provider value={openPurchase}>
      <RecordCovered.Provider value={recordCovered}>
        {body}
      </RecordCovered.Provider>
    </PurchaseOrderLinkContext.Provider>
  );
}

const styles = StyleSheet.create({
  bottomFade: { position: "absolute", left: 0, right: 0 },
  fill: { flex: 1 },
  hidden: { display: "none" },
  center: { textAlign: "center" },
  header: { paddingHorizontal: screenMargin, gap: spacing.unit },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: headerGap,
    marginBottom: spacing.md,
  },
  topRowEnd: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: headerGap,
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: chip.gap,
    minHeight: chip.height,
    paddingLeft: chip.padStart,
    paddingRight: chip.padEnd,
    paddingVertical: spacing.unit,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  avatar: {
    width: chip.avatar,
    height: chip.avatar,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  chipCode: { fontWeight: "600" },
  chipCodeOnly: { paddingLeft: chip.padEnd },
  scan: {
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.pill,
  },
  headerTitle: { gap: spacing.unit },
  scrolledTitle: { marginBottom: spacing.lg },
  homePanels: { marginBottom: spacing.lg },
  inboxNavigation: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    paddingHorizontal: screenMargin,
    gap: spacing.sm,
  },
  body: {
    flexGrow: 1,
    paddingHorizontal: screenMargin,
    paddingTop: spacing.lg,
  },
  tabItems: { flexDirection: "row" },
  // Each cell is its label's width plus an equal share of the spare room, so
  // `Requests` stays whole where equal cells would cut it (#857).
  iosTab: {
    flexGrow: 1,
    flexShrink: 1,
    minWidth: touchTarget.ios.size,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
    paddingVertical: spacing.sm - 2,
    borderRadius: radius.pill,
  },
  androidTab: {
    flex: 1,
    alignItems: "center",
    gap: spacing.unit,
    paddingVertical: spacing.unit,
  },
  androidIndicator: {
    ...androidIndicator,
    alignItems: "center",
    justifyContent: "center",
  },
  badge: {
    position: "absolute",
    top: -spacing.unit,
    right: -spacing.sm,
    minWidth: 18,
    paddingHorizontal: spacing.unit,
    borderRadius: radius.pill,
    alignItems: "center",
  },
  inlineBadge: { position: "relative", top: 0, right: 0 },
  neutralBadgeText: { fontSize: 11 },
  selectedLabel: { fontWeight: "600" },
  regular: { fontWeight: "400" },
  iosBottom: {
    position: "absolute",
    left: screenMargin,
    right: screenMargin,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  iosSaveBar: { position: "absolute", left: 0, right: 0, bottom: 0 },
  iosBar: {
    flex: 1,
    padding: spacing.unit,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  iosBarCentred: { marginHorizontal: (fabSize + spacing.md) / 2 },
  fabSlot: { width: fabSize, height: fabSize },
  equipmentTitle: {
    paddingHorizontal: screenMargin,
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    columnGap: spacing.lg,
  },
  equipmentName: { flexGrow: 1, flexBasis: 170, flexShrink: 1 },
  fullEquipmentName: { flexBasis: "100%", flexShrink: 0 },
  flagEntries: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: spacing.lg,
    maxWidth: "100%",
  },
  flagEntry: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    maxWidth: "100%",
  },
  flagLabel: { flexShrink: 1, fontWeight: "600" },
  fab: {
    width: fabSize,
    height: fabSize,
    alignItems: "center",
    justifyContent: "center",
  },
  androidFab: { position: "absolute", right: screenMargin },
  extendedFab: { height: fabSize, borderRadius: 16 },
  extendedFabClip: { flex: 1, borderRadius: 16, overflow: "hidden" },
  extendedFabPress: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: extendedFab.padStart,
  },
  extendedFabLabel: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: extendedLabelStart,
    width: fabLabelRoom,
    justifyContent: "center",
    alignItems: "flex-start",
  },
  fabText: { fontWeight: "500" },
  tip: {
    position: "absolute",
    left: screenMargin,
    right: screenMargin,
    alignItems: "flex-end",
  },
  tipCard: {
    width: "100%",
    maxWidth: tipMaxWidth,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
    padding: spacing.md,
    borderWidth: 1,
  },
  tipText: { flex: 1, gap: spacing.unit },
  tipClose: {
    width: tipClose,
    height: tipClose,
    alignItems: "center",
    justifyContent: "center",
  },
  tipCaret: { marginRight: (fabSize - tipCaret.width) / 2, marginTop: -1 },
  androidBar: {
    paddingTop: spacing.md,
    paddingHorizontal: spacing.sm,
    borderTopWidth: 1,
  },
  rail: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    width: railWidth,
    borderRightWidth: 1,
  },
  railItems: { gap: spacing.md, alignItems: "stretch" },
  railTab: { flex: 0 },
  moreFlat: { marginHorizontal: -screenMargin },
  report: { gap: spacing.lg },
  reportTitle: { marginBottom: spacing.unit },
  reportFlat: { gap: spacing.md, marginHorizontal: -screenMargin },
  messages: {
    position: "absolute",
    left: screenMargin,
    right: screenMargin,
    gap: spacing.sm,
  },
  message: {
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: messagePad.start,
    paddingRight: messagePad.end,
    paddingVertical: spacing.sm,
    borderWidth: 1,
  },
  messageStacked: { flexDirection: "column", alignItems: "stretch" },
  messageText: { gap: 2, paddingVertical: spacing.sm },
  messageAction: {
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: messagePad.action,
  },
  messageActionStacked: { alignSelf: "flex-end" },
});
