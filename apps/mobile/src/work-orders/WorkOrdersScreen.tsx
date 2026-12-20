import { t } from "@hum/i18n/mobile";
import type {
  PartKitCommand,
  ReservationClient,
  ReservationSource,
  ShortagePurchase,
} from "@hum/session";
import {
  type Action,
  type AssetDowntime,
  type ChecklistFollowUp,
  type CriticalityAnswers,
  checkList,
  type DraftEdits,
  dayAndShift,
  directPurchaseCopy,
  draftChanges,
  draftOf,
  draftOverride,
  draftProblems,
  emptyDraft,
  type HoldReason,
  type InviteGuestRequest,
  isAssignedTo,
  isLocked,
  type MainPhoto,
  madeFromPm,
  mayAddOtherCostOn,
  mayAttachMedia,
  mayMarkCheckOn,
  mayRecordChecklist,
  mayRecordDowntimeOn,
  mayWorkOn,
  moveFrom,
  moveNeedsDayAndShift,
  NEEDS_DAY_AND_SHIFT,
  type NewWorkOrder,
  type OnTheSpotWork,
  type PlanChanges,
  type PmRow,
  type Priority,
  type PriorityChange,
  type PrioritySetting,
  priorities,
  type ReadinessCheckName,
  type ReadinessCommand,
  type Role,
  readinessCheckLabels,
  readinessCount,
  routeDayText,
  type SiteGuest,
  type SitePerson,
  searchWorkOrders,
  siteClock,
  siteToday,
  spokenText,
  subTypesFor,
  type TimeCategory,
  type TimeSheet,
  type Urgency,
  unmetChecks,
  urgencies,
  urgencyLabels,
  urgencyLines,
  type WorkOrderChanges,
  type WorkOrderDraft,
  type WorkOrderEvent,
  type WorkOrderHold,
  type WorkOrderMove,
  type WorkOrderServiceBooking,
  type WorkOrderStatus,
  type WorkSubType,
  withPmNames,
  withWorkType,
  workOrderLists,
  workOrderStatusLabels,
  workTypeLabels,
  workTypeLine,
  workTypes,
} from "@hum/session";
import {
  iconSize,
  nativeLift,
  radius,
  shadows,
  spacing,
  workOrderStatusIcon,
} from "@hum/tokens";
import {
  Children,
  type ComponentRef,
  Fragment,
  isValidElement,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  AccessibilityInfo,
  Alert,
  findNodeHandle,
  KeyboardAvoidingView,
  Modal,
  ScrollView,
  type ScrollViewInstance,
  type StyleProp,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
  type ViewStyle,
} from "react-native";
import {
  type ProvenanceText,
  provenanceByFact,
} from "../agent-proposals/model.ts";
import { ProvenanceLines } from "../agent-proposals/Provenance";
import type { PhoneProposals } from "../agent-proposals/phone.ts";
import {
  useWorkOrderProposals,
  WorkOrderProposals,
} from "../agent-proposals/WorkOrderProposals";
import { showMenu } from "../asset-types/menu";
import { LevelBanner } from "../asset-types/TypeScreen";
import {
  InfoRow,
  OptionSheet,
  SecondaryAction,
  Section,
  Segments,
} from "../asset-types/ui";
import {
  AssetDowntimePanel,
  type DowntimeActions,
  StoppedSignal,
} from "../assets/DowntimePanel";
import { AssetPicture } from "../assets/picture";
import {
  ActivityPanel,
  type AuditAccess,
  activityTabLabel,
  useRecordActivity,
} from "../audit/ui";
import { PrimaryButton, TextButton } from "../auth/ui";
import { TimeEntries } from "../cost/TimeEntries";
import type { TimeApi } from "../cost/time-api.ts";
import { WorkOrderDocumentsEntry } from "../documents/WorkOrderDocuments";
import { type LateOnRecord, ReviewBanner } from "../inbox/ReviewBanner";
import type { PhoneScan } from "../labels/lookup.ts";
import { RowPill } from "../locations/LocationRow";
import { assetWorkLook } from "../locations/record-page";
import {
  type PhonePartIssueAccess,
  PhonePartIssues,
} from "../parts/PartIssues";
import { PurchaseOrderLink } from "../parts/PurchaseOrderLink.tsx";
import type { PhonePurchases } from "../parts/purchase-order-api.ts";
import { GuestEndDate } from "../people/GuestEndDate";
import { OutlineButton } from "../people/ui";
import { pmCopy } from "../pms/copy.ts";
import { orderProvenance } from "../pms/meter-page.ts";
import { routeCopy } from "../pms/route-copy.ts";
import { orderFlag } from "../pms/state-controls.ts";
import { useBack } from "../shell/back-handler.ts";
import { ActivityLink, BarPrimary, PinnedAction } from "../shell/bar-actions";
import { useBottomInset, useTopInset } from "../shell/frame";
import { Icon, type IconName } from "../shell/icons";
import {
  largeTextScale,
  recordTextMaxScale,
  screenMargin,
  sheetLayout,
} from "../shell/layout.ts";
import { QuietLine } from "../shell/parts";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import {
  HumText,
  LargeTitle,
  Press,
  RecordTag,
  useShell,
  useShellStatus,
} from "../shell/ui";
import {
  BarButton,
  MoreControl,
  ScreenBar,
  SheetDismiss,
  SheetHeader,
  useArrivalFocus,
} from "../sites/ui";
import { AddOtherCostSheet, type PhoneOtherCost } from "./AddOtherCostSheet";
import { AssignBinCount } from "./AssignBinCount";
import { Attachments, type PhoneMedia } from "./Attachments";
import { ChecklistSection, type PhoneChecklist } from "./ChecklistSection";
import {
  CloseOutAiProposal,
  CloseOutBlock,
  CloseOutSheet,
  ConfirmForScreen,
  closeOutViewFor,
  DraftRefusedCard,
  type PhoneCloseOut,
} from "./CloseOutSheet";
import {
  closeOutSourceOf,
  draftDecisionOf,
  standInNeedsFollowUpOmission,
} from "./close-out-draft-model.ts";
import type { WaitingFor } from "./close-out-model.ts";
import {
  checklistCopy,
  closeOutCopy,
  recordPageCopy as recordCopy,
  workOrderCopy as words,
} from "./copy.ts";
import { GuestBinCount } from "./GuestBinCount";
import { type GuestInviteOutcome, guestFormProblem } from "./guest-invite.ts";
import {
  ManualTimeSheet,
  PhoneHoldPanel,
  PhoneHoldUndoBar,
  PhoneTimeStrip,
  PutOnHoldSheet,
  StopTimerSheet,
} from "./HoldSection";
import {
  livePhoneHoldReasons,
  mayPhoneHold,
  PHONE_HOLD_GUARD_MS,
  PHONE_RESUME_GUARD_MS,
  PHONE_UNDO_WINDOW_MS,
  phoneHoldPanelOf,
  phoneHoldToastText,
  phoneTimersWarning,
  phoneTimeStripOf,
} from "./hold-model.ts";
import { MetaLine } from "./MetaLine";
import { mediaWaiting, workOrderPill } from "./media.ts";
import {
  activityNote,
  barCodeOf,
  cancelReasonOf,
  changePriorityOf,
  closeWaitsNote,
  codeOf,
  contractorChoices,
  crewChoices,
  crewNote,
  dayChoices,
  historyLine,
  humGave,
  type MoveRow,
  mayReopen,
  metaLine,
  moveRows,
  newPriorityOf,
  newWorkOrderOf,
  type PhoneSchedule,
  type PlanForm,
  type PlanMeta,
  type PriorityCard as PriorityCardView,
  pageActions,
  placeOf,
  placeParts,
  planFormOf,
  planMeta,
  planSaveResult,
  planViewOf,
  priorityParts,
  type RefusedCard as RefusedCardView,
  reasonScreenOf,
  refusedCardOf,
  shiftDayNote,
  shiftOptionsFor,
  statusLine,
  stepDots,
  stepName,
  stepRows,
  toggleOther,
  unbroken,
  withLead,
  workerChoices,
} from "./model.ts";
import { PartsRequired, useLiveReservations } from "./PartsRequired";
import { PlannerWeekScreen } from "./PlannerWeekScreen";
import {
  CheckpointScreen,
  CheckpointsScreen,
  type PhoneRouteRun,
  RouteCard,
  type RunScreen,
  SkipCheckpointSheet,
  skipProblem,
} from "./RouteRun";
import {
  checkChoicesOf,
  choiceCommandsOf,
  mayChooseChecksOf,
  readinessLineOf,
  readinessRowsOf,
  startAlertOf,
} from "./readiness.ts";
import {
  type BarPrimary as BarPrimaryKind,
  type BarSecondary,
  backLabelOf,
  leadStateOf,
  nextStepSentence,
  pinnedAt,
  recordBarOf,
  WORK_ORDER_PAGE,
  type WorkOrderPagePart,
} from "./record-page.ts";
import { routeRunCopy } from "./route-copy.ts";
import { nextCheckpoint } from "./route-run.ts";
import {
  assetText,
  type CheckpointAsset,
  runActionOf,
} from "./route-run-view.ts";
import { StatusChip } from "./StatusChip";
import type {
  CrewTime,
  DraftIdentity,
  HoldResult,
  MoveResult,
  PhoneTimeEntry,
  PlanResult,
  TimeResult,
  WorkOrderNode,
  WorkOrderResult,
} from "./store.ts";
import { promptTodayStart, todayStartChanged } from "./TodayStart";
import type { StartResult, TodayList } from "./today.ts";
import { BreakInPill } from "./WeekParts";
import type { WeekApi } from "./week-api.ts";
import type { WeekAnswer, WeekLockView, WeekRows } from "./week-lock.ts";
import type { WeekPmsCache } from "./week-pms-saved.ts";

export interface WorkAssetRef {
  id: string;
  name: string;
  code: string | null;
  location_id: string;
  parent_id: string | null;
  state: string;
  criticality: CriticalityAnswers | null;
  downtime?: AssetDowntime | null;
  asset_type_id?: string | null;
  main_photo?: MainPhoto | null;
}

export interface PhoneWorkOrders {
  partIssueAccess?: PhonePartIssueAccess;
  reservationClient?: ReservationClient;
  refreshReservations?: () => void;
  kitSyncRevision?: number | null;
  kitQueued?: (id: string) => boolean;
  queueKit?: (id: string, command: PartKitCommand) => boolean;
  reservations?: ReservationSource;
  today: {
    onTheSpot?: {
      siteId: string;
      start: (work: OnTheSpotWork) => { ok: true; id: string } | { ok: false };
      scan: (text: string) => PhoneScan;
    };
    read: (now: Date) => TodayList;
    start: (id: string, checks?: readonly ReadinessCheckName[]) => StartResult;
    lastSyncedAt: number | null;
  } | null;
  orders: readonly WorkOrderNode[];
  subTypes: readonly WorkSubType[];
  eventsOf: (id: string) => WorkOrderEvent[];
  /** The work order's Cost readout, when this person may read money (#416). */
  costOf?: (id: string, revision: number) => ReactNode;
  assets: readonly WorkAssetRef[];
  assetTypes: readonly { id: string; drawing: string | null }[];
  places: readonly {
    id: string;
    name: string;
    code: string | null;
    path: string;
  }[];
  siteName: string;
  timeZone: string;
  /** The site's priority table and targets as this phone last pulled them. */
  prioritySetting: PrioritySetting;
  may: (action: Action) => boolean;
  create: (
    input: NewWorkOrder,
    override: Omit<PriorityChange, "kind"> | null,
  ) => WorkOrderResult;
  edit: (id: string, changes: WorkOrderChanges) => WorkOrderResult;
  move: (id: string, move: WorkOrderMove) => MoveResult;
  overridePriority: (id: string, change: PriorityChange) => WorkOrderResult;
  serviceBookings?: PhonePurchases["serviceBookings"] | undefined;
  /** A readiness change (#159), queued like any work order command. */
  readiness: (id: string, command: ReadinessCommand) => WorkOrderResult;
  /** #158: holds, site hold reasons, time sheet, and offline-first hold/time mutations. */
  holds: readonly WorkOrderHold[];
  holdReasons: readonly HoldReason[];
  timeCategories: readonly TimeCategory[];
  /** Time worked's live entries and category correction (#416 rule 8). */
  time?: TimeApi | null;
  timeSheetOf: (workOrderId: string, nowIso: string) => TimeSheet;
  /** Crew availability from confirmed records only (#861, `confirmedCrewTime`). */
  crewTime?: (nowIso: string) => CrewTime;
  putOnHold: (
    order: { id: string; site_id: string; status: string },
    reasonKey: string,
    note: string | null,
  ) => HoldResult;
  resumeWork: (workOrderId: string, holdId: string) => string;
  undoHold: (hold: {
    change_id: string;
    work_order_id: string;
    hold_id: string;
  }) => "withdrawn" | "queued" | "refused";
  logTime: (
    order: { id: string; site_id: string },
    entry: PhoneTimeEntry,
  ) => TimeResult;
  otherCost: PhoneOtherCost;
  personName: string;
  downtime: DowntimeActions;
  /** The site's shifts, crews and people as last pulled (#157). */
  schedule: PhoneSchedule;
  /** Who is using the phone, and their roles at the site, for WO rule 8's narrowing. */
  personId: string;
  roles: readonly Role[];
  /** A guest, whose phone holds only work assigned to them (#176). */
  guest?: boolean;
  /**
   * Inviting a contractor guest from Assign people (#152): a Planner,
   * Supervisor, Manager or Admin, online only. Absent for everyone else.
   */
  inviteGuest?: {
    today: string;
    invite: (request: InviteGuestRequest) => Promise<GuestInviteOutcome>;
    share: (url: string) => Promise<boolean>;
  };
  /** A Planner's assignment and schedule, queued with or without signal. */
  plan: (
    id: string,
    changes: PlanChanges,
    status?: string,
    reason?: string,
  ) => PlanResult;
  discard: (order: WorkOrderNode) => void;
  review: (
    table: string,
    id: string,
  ) => { fields: string[]; itemId: string | null } | null;
  late: (table: string, id: string) => LateOnRecord | null;
  audit: AuditAccess | null;
  /** Photos and recordings (#160); absent where the phone can't keep them. */
  media?: PhoneMedia;
  /** Close-out by hand (#162): Complete goes through its sheet. */
  closeOut?: PhoneCloseOut;
  checklist?: PhoneChecklist;
  /** A route's checkpoints on its work order (#522). */
  route?: PhoneRouteRun;
  /** Locked weeks and Draft week (#175): the synced week rows, and the online-only calls. */
  week?: {
    breakIn?: ReadonlySet<string>;
    read: (
      weekStart: string,
      answer: WeekAnswer | null,
    ) => { rows: WeekRows; view: WeekLockView };
    api: WeekApi | null;
    /** After a call Hum answered: sync, so the phone pulls what changed. */
    refresh: () => void;
    /** The week's PM answers this phone saved for the person and site (#533). */
    saved?: { cache: WeekPmsCache; siteId: string } | null;
  };
  revision: number;
  /** The site's PMs, to name a PM work order's PM, and Open PM when PMs may be read (#518). */
  pms?: {
    list: readonly PmRow[];
    /** The unit of the PM's meter, when the phone holds it. */
    unitOf: (pmId: string, open: boolean) => string | null;
    open: ((pmId: string) => void) | null;
  };
  /** Outside agents' proposals on a work order (#572); left out where none can be read. */
  proposals?: PhoneProposals;
}

/**
 * Draws the exact PM version an order was issued. The order page is a native
 * Modal, so it calls this inside that Modal: a page drawn anywhere else in
 * the shell stays hidden behind the order.
 */
type PmVersionPage = (version: {
  pmId: string;
  number: number;
  back: { label: string; onPress: () => void };
}) => ReactNode;

export type WorkOrderOpen =
  | {
      kind: "page";
      id: string;
      fromToday?: true;
      fromInbox?: true;
      fromPm?: string;
      action?: "hold";
      /** From the Agent proposals list: scrolled to the proposal blocks (#572). */
      toProposals?: true;
    }
  | {
      kind: "new";
      source?: WorkOrderNode;
      checklistFollowUp?: ChecklistFollowUp;
    }
  | { kind: "week" };

const placeIn = (data: PhoneWorkOrders, w: WorkOrderNode) =>
  placeOf(w, data.assets, data.places);

function SyncTag({
  order,
  style,
}: {
  order: WorkOrderNode;
  style?: StyleProp<ViewStyle>;
}) {
  const pill = workOrderPill(order.sync, order.media);
  return pill ? <RowPill pill={pill} style={style} /> : null;
}

export function WorkOrdersList({
  data,
  onOpen,
  onOpenWeek,
}: {
  data: PhoneWorkOrders;
  onOpen: (id: string) => void;
  onOpenWeek?: () => void;
}) {
  const { colors, fontScale, scheme } = useShell();
  const large = fontScale >= largeTextScale;
  const [view, setView] = useState<"open" | "closed">("open");
  const [query, setQuery] = useState("");
  const lists = workOrderLists(data.orders);
  const rows = searchWorkOrders(
    view === "open" ? lists.open : lists.closed,
    query,
  );
  return (
    <View style={styles.stack}>
      <TextInput
        accessibilityLabel={spokenText(words.search)}
        placeholder={words.search}
        placeholderTextColor={colors.textMuted}
        value={query}
        onChangeText={setQuery}
        autoCorrect={false}
        spellCheck={false}
        selectionColor={colors.focus}
        style={[
          styles.input,
          {
            color: colors.textPrimary,
            backgroundColor: colors.surface,
            borderColor: colors.hairline,
          },
        ]}
      />
      <View style={styles.chips} accessibilityLabel={spokenText(words.views)}>
        {(["open", "closed"] as const).map((v) => (
          <Press
            key={v}
            label={
              v === "open"
                ? words.open(lists.open.length)
                : words.closedAndCancelled(lists.closed.length)
            }
            state={{ selected: view === v }}
            onPress={() => setView(v)}
            style={[
              styles.chip,
              view === v
                ? {
                    borderColor: colors.textPrimary,
                    backgroundColor:
                      scheme === "dark"
                        ? colors.surfaceElevated
                        : colors.surfaceSubtle,
                  }
                : {
                    borderColor: colors.hairline,
                    backgroundColor: colors.surface,
                  },
            ]}
          >
            <HumText
              type="body"
              color={colors.textPrimary}
              style={view === v && styles.strong}
            >
              {v === "open"
                ? words.open(lists.open.length)
                : words.closedAndCancelled(lists.closed.length)}
            </HumText>
          </Press>
        ))}
        {onOpenWeek ? (
          <Press
            label={t(
              "mobile.work-orders.WorkOrdersScreen.WorkOrdersList.label",
            )}
            onPress={onOpenWeek}
            style={[
              styles.chip,
              {
                borderColor: colors.hairlineStrong,
                backgroundColor: colors.surface,
              },
            ]}
          >
            <HumText type="body" color={colors.textPrimary}>
              {t("mobile.work-orders.WorkOrdersScreen.WorkOrdersList")}
            </HumText>
          </Press>
        ) : null}
      </View>
      {rows.length === 0 && query.trim() ? (
        <NoWorkOrders
          title={words.noMatches(query.trim())}
          body={null}
          action={{
            label: t("mobile.work-orders.WorkOrdersScreen.clearSearch"),
            onPress: () => setQuery(""),
          }}
        />
      ) : rows.length === 0 && view === "open" ? (
        // All done (#822): the quiet line; the + keeps New work order.
        <QuietLine text={words.noOpenTitle} spaceAbove={spacing.md} />
      ) : rows.length === 0 ? (
        <NoWorkOrders
          icon="check"
          title={words.noClosedTitle}
          body={words.noClosedBody}
        />
      ) : (
        <Group>
          {rows.map((w) => {
            const breakIn = data.week?.breakIn?.has(w.id);
            const stopped =
              data.assets.find((asset) => asset.id === w.asset_id)?.downtime
                ?.restarted_at === null;
            return (
              <Press
                key={w.id}
                label={[
                  codeOf(w),
                  w.title,
                  workOrderStatusLabels[w.status],
                  stopped
                    ? t(
                        "mobile.work-orders.WorkOrdersScreen.WorkOrdersList.label.2",
                      )
                    : null,
                  breakIn
                    ? t(
                        "mobile.work-orders.WorkOrdersScreen.WorkOrdersList.label.3",
                      )
                    : null,
                ]
                  .filter(Boolean)
                  .join(", ")}
                onPress={() => onOpen(w.id)}
                style={[styles.row, large && styles.rowStacked]}
              >
                <View style={large ? null : styles.fill}>
                  {w.code ? (
                    <RecordTag code={unbroken(w.code)} />
                  ) : (
                    <HumText type="meta" color={colors.textMuted}>
                      {codeOf(w)}
                    </HumText>
                  )}
                  <HumText type="body-large" color={colors.textPrimary}>
                    {unbroken(w.title)}
                  </HumText>
                  {w.unplanned ? <UnplannedPill /> : null}
                  {stopped ? <StoppedSignal /> : null}
                  <HumText type="body" color={colors.textSecondary}>
                    {unbroken(
                      metaLine(
                        [
                          ...placeParts(w, data.assets, data.places),
                          words.priority(w.priority),
                        ],
                        large,
                      ),
                    )}
                  </HumText>
                  <PlanMetaLine
                    meta={planMeta(w, data.schedule, large)}
                    large={large}
                  />
                  <SyncTag order={w} style={styles.syncLine} />
                </View>
                <View style={large ? styles.rowEndStacked : styles.rowEnd}>
                  <StatusChip status={w.status} />
                  {breakIn ? <BreakInPill /> : null}
                </View>
              </Press>
            );
          })}
        </Group>
      )}
    </View>
  );
}

export function NoWorkOrders({
  icon,
  title,
  body,
  action,
}: {
  /** Left out on a search with no hits, which is text only. */
  icon?: IconName;
  title: string;
  body: string | null;
  action?: { label: string; onPress: () => void };
}) {
  const { colors } = useShell();
  return (
    <View style={styles.empty}>
      {icon ? <Icon name={icon} size={24} color={colors.textMuted} /> : null}
      <HumText type="body-large" color={colors.textPrimary}>
        {title}
      </HumText>
      {body ? (
        <HumText type="body" color={colors.textSecondary}>
          {body}
        </HumText>
      ) : null}
      {action ? (
        <SecondaryAction
          label={action.label}
          onPress={action.onPress}
          align="center"
        />
      ) : null}
    </View>
  );
}

export function WorkOrderScreens({
  data,
  open,
  pmVersion,
  renderPurchase,
  onOpen,
  onClose,
  onMessage,
  onSettle,
}: {
  data: PhoneWorkOrders;
  open: WorkOrderOpen;
  pmVersion: PmVersionPage | null;
  renderPurchase?:
    | ((shortage: ShortagePurchase, close: () => void) => ReactNode)
    | undefined;
  onOpen: (open: WorkOrderOpen | null) => void;
  onClose: () => void;
  onMessage: (text: string) => void;
  onSettle: (itemId: string) => void;
}) {
  if (open.kind === "week") {
    return (
      <PlannerWeekScreen
        data={data}
        onClose={onClose}
        onOpenOrder={(id) => onOpen({ kind: "page", id })}
        onMessage={onMessage}
      />
    );
  }
  if (open.kind === "new") {
    const source = open.source;
    return (
      <WorkOrderForm
        data={data}
        order={null}
        source={source}
        checklistFollowUp={open.checklistFollowUp}
        onCancel={
          source ? () => onOpen({ kind: "page", id: source.id }) : onClose
        }
        onSaved={(id) => {
          onMessage(
            open.checklistFollowUp
              ? checklistCopy.followUpSaved
              : words.createdToast,
          );
          onOpen({ kind: "page", id });
        }}
      />
    );
  }
  const order = data.orders.find((w) => w.id === open.id);
  if (!order) return null;
  return (
    <WorkOrderPage
      key={order.id}
      data={data}
      order={order}
      fromToday={open.fromToday}
      fromInbox={open.fromInbox}
      fromPm={open.fromPm}
      pmVersion={pmVersion}
      renderPurchase={renderPurchase}
      openHold={open.action === "hold"}
      toProposals={open.toProposals === true}
      onOpen={onOpen}
      onClose={onClose}
      onMessage={onMessage}
      onSettle={onSettle}
    />
  );
}

/** `all`: opened from `All checkpoints`, where Back returns. */
type RouteStep =
  | { kind: "checkpoints" }
  | { kind: "checkpoint"; id: string; all?: true };

type Step =
  | { kind: "page" }
  | { kind: "sheet" }
  | { kind: "reason"; move: "back" | "cancel" | "reopen"; to: WorkOrderStatus }
  | { kind: "edit" }
  | { kind: "more" }
  | { kind: "priority" }
  | { kind: "checks" }
  | { kind: "setBack"; check: ReadinessCheckName }
  /** `schedule`: a move to Scheduled that picks its day and shift first (WO rule 7). */
  | { kind: "plan"; schedule?: "schedule" | "back" }
  | { kind: "hold" }
  | { kind: "manualTime" }
  | { kind: "stopTimer"; startedAt: string }
  | { kind: "otherCost" }
  /** `from`: the route screen it was opened on, where Back returns. */
  | { kind: "activity"; from?: RouteStep }
  | RouteStep
  | { kind: "skipCheckpoint"; id: string; all?: true }
  | { kind: "closeOut" }
  | { kind: "pmVersion"; pmId: string; number: number }
  | {
      kind: "confirmFor";
      who: WaitingFor;
      draft?: { identity: DraftIdentity; edits: DraftEdits };
    };

/**
 * TalkBack's focus on a work order's title once per opening (#754): the
 * order is in hand, so its title is final at arrival. Activity is its own
 * view; coming back from it is a new visit. Sheets, edits and status
 * changes are not. Opened with a sheet already up (Put on hold from Today),
 * the sheet has the screen: the title waits for the page, within 2 s.
 */
export function useRecordArrival(orderId: string, step: { kind: string }) {
  const visit = step.kind === "activity" ? `${orderId}:activity` : orderId;
  const onPage = step.kind === "page" || step.kind === "activity";
  return useArrivalFocus(visit, !onPage, onPage ? visit : null);
}

function WorkOrderPage({
  data,
  order,
  fromToday,
  fromInbox,
  fromPm,
  pmVersion,
  renderPurchase,
  openHold,
  toProposals,
  onOpen,
  onClose,
  onMessage,
  onSettle,
}: {
  data: PhoneWorkOrders;
  order: WorkOrderNode;
  fromToday?: true;
  fromInbox?: true;
  fromPm?: string;
  pmVersion: PmVersionPage | null;
  renderPurchase?:
    | ((shortage: ShortagePurchase, close: () => void) => ReactNode)
    | undefined;
  openHold: boolean;
  toProposals: boolean;
  onOpen: (open: WorkOrderOpen) => void;
  onClose: () => void;
  onMessage: (text: string) => void;
  onSettle: (itemId: string) => void;
}) {
  const { colors, platform, fontScale, reduceMotion } = useShell();
  const status = useShellStatus();
  const liveReservations = useLiveReservations(
    data.reservations ? undefined : data.reservationClient,
    data.may("readSiteRecords") ? order.id : undefined,
    order.site_id,
    data.personId,
    status.connection === "online",
    data.orders,
    data.refreshReservations,
    data.kitSyncRevision,
  );
  const reservations = data.reservations ?? liveReservations;
  const ios = platform === "ios";
  const large = fontScale >= largeTextScale;
  const [step, setStep] = useState<Step>({ kind: openHold ? "hold" : "page" });
  const arrival = useRecordArrival(order.id, step);
  const [nowIso, setNowIso] = useState(() => new Date().toISOString());
  const [showMissingSteps, setShowMissingSteps] = useState(false);
  const [costRevision, setCostRevision] = useState(0);
  const [holdError, setHoldError] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [startGuarded, setStartGuarded] = useState(false);
  const [undoBanner, setUndoBanner] = useState<{
    text: string;
    hold_id: string;
    change_id: string;
    work_order_id: string;
  } | null>(null);
  const guardTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const id = setInterval(() => setNowIso(new Date().toISOString()), 60_000);
    return () => clearInterval(id);
  }, []);
  useEffect(
    () => () => {
      if (guardTimer.current) clearTimeout(guardTimer.current);
      if (undoTimer.current) clearTimeout(undoTimer.current);
    },
    [],
  );
  const armGuard = (ms: number) => {
    if (guardTimer.current) clearTimeout(guardTimer.current);
    setStartGuarded(true);
    guardTimer.current = setTimeout(() => {
      setStartGuarded(false);
      guardTimer.current = null;
    }, ms);
  };
  const scroll = useRef<ScrollViewInstance>(null);
  const checklistY = useRef(0);
  const groupY = useRef(new Map<string, number>());
  const stepY = useRef(new Map<string, number>());
  const view = useRef({ height: 0, offset: 0, attachments: 0, clear: 0 });
  /** Scrolls a message in the attachments section fully clear of the pinned bar. */
  const reveal = (y: number, height: number) => {
    const bottom = view.current.attachments + y + height + spacing.lg;
    const shown = view.current.height - view.current.clear;
    if (bottom > view.current.offset + shown)
      scroll.current?.scrollTo({
        y: bottom - shown,
        animated: !reduceMotion,
      });
  };
  const back = () => {
    if (step.kind === "page") onClose();
    else if (step.kind === "skipCheckpoint")
      setStep({ ...step, kind: "checkpoint" });
    else if (step.kind === "checkpoint" && step.all)
      setStep({ kind: "checkpoints" });
    else if (step.kind === "activity" && step.from) setStep(step.from);
    else setStep({ kind: "page" });
  };
  useBack(back);
  const events = data.eventsOf(order.id);
  const agentProposals = useWorkOrderProposals(
    data.proposals,
    order.id,
    order.version,
  );
  const agentSet = provenanceByFact(agentProposals.fields, {
    fields: agentProposals.grantFields,
    timeZone: data.timeZone,
    now: new Date(),
  });
  // WO rule 20: Close waits for every photo and recording Hum hasn't verified.
  const waiting = data.media ? mediaWaiting(data.media.itemsOf(order.id)) : 0;
  // WO rule 8: once assigned, Start and Complete are for its people and a Supervisor.
  const works = mayWorkOn(
    order,
    data.personId,
    data.schedule.crews,
    data.roles,
  );
  const todayList = data.today?.read(new Date(nowIso));
  const todayRow = todayList
    ? Object.values(todayList.sections)
        .flat()
        .find((row) => row.order.id === order.id)
    : undefined;
  const availableRows = moveRows(order.status, data.may, waiting, works);
  const mayPlan = data.may("planWorkOrders");
  const plan = planViewOf(order, data.schedule, mayPlan);
  const source = data.orders.find((other) => other.id === order.follow_up_of);
  const asset = data.assets.find((other) => other.id === order.asset_id);
  const pmId = order.pm?.id ?? order.pm_meter?.pm_id;
  const pmFlag = orderFlag(order, data.pms?.list ?? [], asset?.state);
  const provenance = orderProvenance(
    withPmNames(order, data.pms?.list ?? []),
    pmId
      ? (data.pms?.unitOf(
          pmId,
          !["complete", "closed", "cancelled"].includes(order.status),
        ) ?? null)
      : null,
  );
  const pmNumber = provenance?.number ?? null;
  const openPm = data.pms?.open ?? null;
  const plannedParts = (order.planned_parts ?? []).map((part, at) => ({
    part,
    id: `part-${at}`,
  }));
  const checklist = data.checklist?.read(order);
  const run = checklist ? (data.route?.read(order, checklist) ?? null) : null;
  const access = data.partIssueAccess;
  const [cataloguePresence, setCataloguePresence] = useState(false);
  const partMovements =
    access && access.siteId === order.site_id && data.may("readSiteRecords") ? (
      <PhonePartIssues
        key={`${access.siteId}/${data.personId}/${order.id}`}
        access={access}
        online={status.connection === "online"}
        timeZone={data.timeZone}
        mayIssue={data.may("issueParts") && !isLocked(order.status)}
        mayReturn={data.may("returnParts")}
        job={{
          id: order.id,
          code: codeOf(order),
          assetName: order.asset_id
            ? (data.assets.find((asset) => asset.id === order.asset_id)?.name ??
              order.asset_id)
            : undefined,
          route: madeFromPm(order) && order.asset_id === null,
          checkpoints: (run?.checkpoints ?? []).map(({ id, asset_id }) => ({
            id,
            name:
              data.assets.find((asset) => asset.id === asset_id)?.name ??
              asset_id,
          })),
        }}
        currentCatalogue={reservations?.catalog}
        onCataloguePresence={setCataloguePresence}
      />
    ) : null;
  const canRunChecklist = mayRecordChecklist(
    order,
    data.personId,
    data.schedule.crews,
    data.roles,
  );
  const canCloseOut = availableRows.some((row) => row.kind === "complete");
  const goToChecklist = (stepId?: string, number?: number, remaining = 0) => {
    const target = checklist?.state.sections
      .flatMap((section) => section.steps)
      .find((row) => row.step.id === stepId);
    const group = target ? (groupY.current.get(target.step.section) ?? 0) : 0;
    const row = target ? (stepY.current.get(target.step.id) ?? 0) : 0;
    setStep({ kind: "page" });
    if (remaining) setShowMissingSteps(true);
    requestAnimationFrame(() => {
      scroll.current?.scrollTo({
        y: Math.max(0, checklistY.current + group + row - spacing.lg),
        animated: !reduceMotion,
      });
      if (number !== undefined && remaining)
        AccessibilityInfo.announceForAccessibility(
          checklistCopy.missingAnnounce(remaining, number),
        );
    });
  };
  const assetOfCheckpoint = (id: string): CheckpointAsset => {
    const found = data.assets.find((other) => other.id === id);
    const parent = data.assets.find((other) => other.id === found?.parent_id);
    const path = data.places.find((p) => p.id === found?.location_id)?.path;
    return {
      name: found?.name ?? routeRunCopy.unnamedAsset,
      code: found?.code ?? null,
      place: [path, parent?.name].filter(Boolean).join(" · ") || null,
    };
  };
  const followUps = data.orders.filter(
    (other) => other.follow_up_of === order.id && !other.follow_up_step_id,
  );

  const mayAddCost =
    !data.guest &&
    !isLocked(order.status) &&
    mayAddOtherCostOn(order, data.personId, data.schedule.crews, data.roles);
  const receiptMedia =
    data.media && mayAttachMedia(data.media.roles, data.media.guest)
      ? data.media
      : undefined;

  const reopenable =
    order.status === "closed" && mayReopen(order.status, data.may);
  const actions = pageActions(order.status, data.may);
  const code = codeOf(order);
  const typeLine = workTypeLine(order, data.subTypes);
  const refused = refusedCardOf(
    order,
    events,
    data.review("work_order", order.id),
    data.timeZone,
  );
  const activity = useRecordActivity(data.audit, "work_order", order.id);

  const orderHolds = data.holds.filter((h) => h.work_order_id === order.id);
  const sheet = data.timeSheetOf(order.id, nowIso);
  const runningSince = sheet.people.find(
    (person) => person.person_id === data.personId,
  )?.running;
  const holdViewer = {
    id: data.personId,
    name: data.personName,
    roles: data.roles,
    guest: data.guest,
  };
  const canHold = mayPhoneHold(
    order,
    holdViewer,
    data.may,
    data.schedule.crews,
  );
  const holdPanel = phoneHoldPanelOf(
    order,
    orderHolds,
    data.holdReasons,
    sheet,
    holdViewer,
    data.may,
    data.schedule.crews,
    data.timeZone,
    nowIso,
  );
  const timeStrip = phoneTimeStripOf(
    order,
    orderHolds,
    sheet,
    holdViewer,
    data.schedule.people,
    data.schedule.crews,
    data.timeZone,
  );
  const closeOutData = data.closeOut;
  const closing = closeOutData
    ? closeOutViewFor({
        closeOut: closeOutData,
        order,
        viewer: { id: data.personId, roles: data.roles, guest: data.guest },
        people: data.schedule.people,
        crews: data.schedule.crews,
        sheet,
        now: nowIso,
      })
    : null;
  const closeBlocked =
    order.status === "complete" && closing?.view.state.ready === false;
  const rows = closeBlocked
    ? availableRows.filter((row) => row.kind !== "close")
    : availableRows;
  const closeNote =
    closeWaitsNote(order.status, data.may, waiting) ??
    (closeBlocked && availableRows.some((row) => row.kind === "close")
      ? closeOutCopy.ai.waiting
      : null);
  const aiDraft = closeOutData?.draft(order.id) ?? null;
  const aiActive =
    aiDraft?.state === "drafting" ||
    aiDraft?.state === "ready" ||
    (aiDraft?.state === "failed" && aiDraft.failed_reason !== "ai_off");
  const draftSource = closeOutSourceOf(
    aiDraft
      ? (closeOutData?.recordingOf(aiDraft.source_media_id) ?? null)
      : null,
    data.schedule.people,
    events,
    data.personId,
    aiDraft
      ? closeOutData?.offlineRecording(aiDraft.source_media_id) === true
      : false,
  );
  const refusal = closeOutData?.draftRefusalOf(order.id) ?? null;
  const reviewCloseOut =
    order.status === "complete" &&
    closing?.view.mode.kind === "edit" &&
    (aiActive || closeBlocked);
  const draftDecision = draftDecisionOf({
    speaker: draftSource.speaker,
    viewer: { id: data.personId, roles: data.roles },
    canEdit: closing?.view.mode.kind === "edit",
    plan: order,
    people: data.schedule.people,
    crews: data.schedule.crews,
    timePersonIds: sheet.people.map((person) => person.person_id),
  });
  const openDraftStandIn =
    draftDecision.kind === "standIn" && aiDraft
      ? (edits: DraftEdits) =>
          setStep({
            kind: "confirmFor",
            who: draftDecision.who,
            draft: {
              identity: {
                version: aiDraft.version,
                source_digest: aiDraft.source_digest,
              },
              edits,
            },
          })
      : undefined;
  const timersWarning = phoneTimersWarning(
    sheet,
    holdViewer,
    data.schedule.people,
    data.timeZone,
    nowIso,
  );

  const submitHold = (reasonKey: string, note: string | null) => {
    const stoppedBefore = timersWarning;
    const result = data.putOnHold(order, reasonKey, note);
    if (!result.ok) {
      setHoldError(
        result.problem === "reason_not_offered"
          ? t("mobile.work-orders.WorkOrdersScreen.WorkOrderPage.submitHold")
          : t("mobile.work-orders.WorkOrdersScreen.WorkOrderPage.submitHold.2"),
      );
      return;
    }
    const nowAt = new Date().toISOString();
    setNowIso(nowAt);
    setHoldError(null);
    setStep({ kind: "page" });
    armGuard(PHONE_HOLD_GUARD_MS);
    const reasonName =
      data.holdReasons.find((r) => r.key === reasonKey)?.name ?? reasonKey;
    const text = phoneHoldToastText(
      reasonName,
      stoppedBefore.count,
      siteClock(nowAt, data.timeZone),
    );
    AccessibilityInfo.announceForAccessibility(
      stoppedBefore.includesViewer
        ? t("mobile.work-orders.WorkOrdersScreen.WorkOrderPage.submitHold.3")
        : t("mobile.work-orders.WorkOrdersScreen.WorkOrderPage.submitHold.4"),
    );
    if (undoTimer.current) clearTimeout(undoTimer.current);
    setUndoBanner({
      text,
      hold_id: result.hold_id,
      change_id: result.change_id,
      work_order_id: order.id,
    });
    undoTimer.current = setTimeout(() => {
      setUndoBanner(null);
      undoTimer.current = null;
    }, PHONE_UNDO_WINDOW_MS);
  };

  const handleResume = () => {
    if (!holdPanel) return;
    data.resumeWork(order.id, holdPanel.holdId);
    setNowIso(new Date().toISOString());
    setUndoBanner(null);
    armGuard(PHONE_RESUME_GUARD_MS);
    AccessibilityInfo.announceForAccessibility(
      t("mobile.work-orders.WorkOrdersScreen.WorkOrderPage.handleResume", {
        workOrderStatusLabels: workOrderStatusLabels[holdPanel.fromStatus],
      }),
    );
    onMessage(
      t("mobile.work-orders.WorkOrdersScreen.WorkOrderPage.handleResume.2", {
        code,
        workOrderStatusLabels: workOrderStatusLabels[holdPanel.fromStatus],
      }),
    );
  };

  const handleUndoHold = () => {
    if (!undoBanner) return;
    const outcome = data.undoHold(undoBanner);
    setUndoBanner(null);
    if (undoTimer.current) {
      clearTimeout(undoTimer.current);
      undoTimer.current = null;
    }
    setNowIso(new Date().toISOString());
    if (outcome === "refused") {
      onMessage(
        t("mobile.work-orders.WorkOrdersScreen.WorkOrderPage.handleUndoHold"),
      );
      return;
    }
    onMessage(
      t("mobile.work-orders.WorkOrdersScreen.WorkOrderPage.handleUndoHold.2", {
        code,
      }),
    );
  };

  const handleTodayStart = () => {
    if (!data.today) return;
    promptTodayStart(
      data.today,
      order.id,
      data.timeZone,
      status.connection,
      (result) => {
        if (!result.ok) {
          setStartError(todayStartChanged);
          return;
        }
        setStartError(null);
        setNowIso(new Date().toISOString());
        setStep({ kind: "page" });
      },
    );
  };

  const handleStartTimer = () => {
    if (todayRow?.start === "start_timer") {
      handleTodayStart();
      return;
    }
    const at = new Date().toISOString();
    const res = data.logTime(order, { kind: "start", at });
    if (res.ok) {
      setNowIso(at);
      AccessibilityInfo.announceForAccessibility(
        t("mobile.work-orders.WorkOrdersScreen.WorkOrderPage.handleTimer"),
      );
    }
  };

  const handleStopTimer = (category: string) => {
    if (
      step.kind !== "stopTimer" ||
      step.startedAt !== runningSince ||
      !timeStrip.myTimer.canStop
    )
      return;
    const at = new Date().toISOString();
    const res = data.logTime(order, {
      kind: "stop",
      at,
      reason: "stopped_by_me",
      category,
    });
    if (res.ok) {
      setNowIso(at);
      setStep({ kind: "page" });
      AccessibilityInfo.announceForAccessibility(
        t("mobile.work-orders.WorkOrdersScreen.WorkOrderPage.handleTimer.2"),
      );
    }
  };

  const handleManualTime = (
    started_at: string,
    ended_at: string,
    duration: string,
    category: string,
  ) => {
    const res = data.logTime(order, {
      kind: "manual",
      started_at,
      ended_at,
      category,
    });
    if (res.ok) {
      setNowIso(new Date().toISOString());
      setStep({ kind: "page" });
      onMessage(
        t(
          "mobile.work-orders.WorkOrdersScreen.WorkOrderPage.handleManualTime",
          {
            duration,
          },
        ),
      );
    }
  };

  const queue = (move: WorkOrderMove, done: string) => {
    const result = data.move(order.id, move);
    if (result.ok) {
      setStep({ kind: "page" });
      onMessage(done);
    }
    return result;
  };
  const pickAction = (id: string) =>
    setStep(
      id === "edit"
        ? { kind: "edit" }
        : id === "plan"
          ? { kind: "plan" }
          : { kind: "priority" },
    );
  const openMore = () => {
    if (!showMenu(code, actions, words.cancel, pickAction))
      setStep({ kind: "more" });
  };
  const pick = (row: MoveRow) => {
    if (row.kind === "start" && todayRow?.start === "start_work") {
      handleTodayStart();
      return;
    }
    // WO rule 11: Complete goes through the close-out sheet (#162).
    if (row.kind === "complete" && closing) {
      // A route closes out once every checkpoint is done or skipped (#522).
      setStep({
        kind: run && run.progress.to_do > 0 ? "checkpoints" : "closeOut",
      });
      return;
    }
    if (row.kind === "close") {
      setStep({ kind: "page" });
      Alert.alert(words.closeTitle(code), words.closeBody, [
        { text: words.cancel, style: "cancel" },
        {
          text: words.closeWorkOrder,
          onPress: () => {
            const move = moveFrom(order.status, "close");
            if (!closeOutData) {
              queue(move, words.closed(code));
              return;
            }
            const result = closeOutData.close(order, move);
            if (result.ok) onMessage(words.closed(code));
            else if ("closeout" in result) onMessage(closeOutCopy.ai.waiting);
          },
        },
      ]);
      return;
    }
    // WO rule 7: a move to Scheduled picks the day and shift first.
    if (
      (row.kind === "schedule" || row.kind === "back") &&
      moveNeedsDayAndShift(order, row.to)
    ) {
      setStep({ kind: "plan", schedule: row.kind });
      return;
    }
    if (row.kind === "back" || row.kind === "cancel") {
      setStep({ kind: "reason", move: row.kind, to: row.to });
      return;
    }
    // WO rule 24: a Not ready start asks first; an unmet permit or lockout
    // check holds it until a person meets it.
    const alert = row.kind === "start" ? startAlertOf(order, code) : null;
    if (alert) {
      setStep({ kind: "page" });
      Alert.alert(
        alert.title,
        alert.body,
        alert.kind === "held"
          ? [{ text: words.ok, style: "cancel" }]
          : [
              { text: words.dontStart, style: "cancel" },
              {
                text: words.startAnyway,
                onPress: () =>
                  queue(
                    moveFrom(order.status, "start"),
                    words.moved(code, row.to),
                  ),
              },
            ],
      );
      return;
    }
    queue(moveFrom(order.status, row.kind), words.moved(code, row.to));
  };
  const showActivity =
    activity.thread !== null || (data.audit !== null && order.version > 0);
  const hasStatusMoves = rows.length > 0 || closeNote !== null || canHold;
  const lead = leadStateOf({
    status: order.status,
    readiness: order.readiness,
    moveKinds: availableRows.map((row) => row.kind),
    mayClose:
      availableRows.some((row) => row.kind === "close") || closeNote !== null,
    myTimer: timeStrip.myTimer,
    hasStatusMoves,
    // A route's own card gives the next checkpoint instead.
    checklist: run ? null : (checklist?.state ?? null),
  });
  const nextStep =
    run && lead.kind === "inProgress" ? null : nextStepSentence(lead);
  const canRunRoute = canRunChecklist && !isLocked(order.status);
  const canCompleteRoute = canCloseOut && closing !== null;
  const routeAction =
    run &&
    runActionOf({
      run,
      checkpoint: null,
      canRecord: canRunRoute,
      canComplete: canCompleteRoute,
    });
  const recordBar = recordBarOf(lead, {
    myTimer: timeStrip.myTimer,
    hasStatusMoves,
    reopenable,
    mayResume: holdPanel?.canResume === true,
    showActivity,
    route:
      routeAction === "continue"
        ? "continueRoute"
        : routeAction
          ? "completeRoute"
          : null,
  });
  const pinnedLayout = pinnedAt(recordBar, large);
  const startNote =
    recordBar.primary === "start" &&
    fromToday &&
    todayRow?.start === "start_work"
      ? words.startWorkNote(code)
      : null;
  const underBar =
    recordBar.primary === "startBlocked" ? recordCopy.startBlocked : startNote;
  const openActivity = () => setStep({ kind: "activity" });
  const continueRoute = (from: string | null) => {
    const next = run && nextCheckpoint(run, from);
    if (next) setStep({ kind: "checkpoint", id: next.id });
  };
  // WO rule 24: a held start shows why.
  const showStartHeld = () => {
    const alert = startAlertOf(order, code);
    if (alert)
      Alert.alert(alert.title, alert.body, [
        { text: words.ok, style: "cancel" },
      ]);
  };
  const startWork = () => {
    const startRow = rows.find((row) => row.kind === "start");
    if (startRow) pick(startRow);
  };
  const primaryOf = (
    kind: BarPrimaryKind,
  ): {
    label: string;
    spoken: string;
    dimmed?: boolean;
    onPress: (() => void) | undefined;
  } =>
    kind === "resume"
      ? {
          label: words.resumeWork,
          spoken: `${words.resumeWork}. ${holdPanel?.resumeConsequence ?? ""}`,
          onPress: handleResume,
        }
      : kind === "startTimer"
        ? {
            label: recordCopy.startTimer,
            spoken: recordCopy.startTimer,
            onPress: startGuarded ? undefined : handleStartTimer,
          }
        : kind === "continueRoute"
          ? {
              label: routeRunCopy.continueRoute,
              spoken: routeRunCopy.continueRoute,
              onPress: () => continueRoute(null),
            }
          : kind === "completeRoute"
            ? {
                label: routeRunCopy.completeOrder,
                spoken: routeRunCopy.completeOrder,
                onPress: () => setStep({ kind: "closeOut" }),
              }
            : kind === "startBlocked"
              ? {
                  label: words.startWork,
                  spoken: `${words.startWork}. ${recordCopy.startBlocked}`,
                  dimmed: true,
                  onPress: showStartHeld,
                }
              : {
                  label: words.startWork,
                  spoken: words.startWork,
                  onPress: startWork,
                };
  const secondaryOf = (kind: BarSecondary) =>
    kind === "reopen"
      ? {
          label: words.reopenAction,
          onPress: () =>
            setStep({ kind: "reason", move: "reopen", to: "in_progress" }),
        }
      : {
          label: words.changeStatus,
          onPress: () => setStep({ kind: "sheet" }),
        };
  const markMet = (check: ReadinessCheckName) => {
    const result = data.readiness(order.id, {
      kind: "readiness_mark",
      check,
      met: true,
      note: null,
    });
    if (result.ok) onMessage(words.markedMet(readinessCheckLabels[check]));
  };

  const pinnedOne =
    pinnedLayout.kind === "one" ? pinnedLayout.action : undefined;
  const bar =
    step.kind === "activity" ||
    pinnedLayout.kind === "none" ? null : pinnedOne ? (
      <PinnedActionBar style={styles.footerStacked}>
        {pinnedOne === "changeStatus" || pinnedOne === "reopen" ? (
          <PinnedAction tone="secondary" {...secondaryOf(pinnedOne)} />
        ) : (
          (() => {
            const primary = primaryOf(pinnedOne);
            return (
              <PinnedAction
                label={primary.label}
                accessibilityLabel={spokenText(primary.spoken)}
                dimmed={primary.dimmed}
                onPress={primary.onPress}
              />
            );
          })()
        )}
      </PinnedActionBar>
    ) : (
      <PinnedActionBar style={styles.footerStacked}>
        <View style={styles.footer}>
          {recordBar.activity ? (
            <ActivityLink
              label={activityTabLabel(activity)}
              iconOnly={platform === "android"}
              onPress={openActivity}
            />
          ) : null}
          {recordBar.secondary ? (
            <View style={recordBar.primary ? null : styles.fill}>
              <PrimaryButton
                tone="secondary"
                {...secondaryOf(recordBar.secondary)}
              />
            </View>
          ) : null}
          {recordBar.primary ? (
            <View style={styles.fill}>
              <BarPrimary {...primaryOf(recordBar.primary)} />
              {recordBar.primary === "resume" && holdPanel ? (
                <HumText
                  type="meta"
                  color={colors.textSecondary}
                  style={{ marginTop: 4, textAlign: "center" }}
                >
                  {holdPanel.resumeConsequence}
                </HumText>
              ) : null}
            </View>
          ) : null}
        </View>
        {underBar ? (
          <HumText
            type="meta"
            color={colors.textSecondary}
            style={styles.centred}
          >
            {underBar}
          </HumText>
        ) : null}
      </PinnedActionBar>
    );
  const parts: Record<WorkOrderPagePart, ReactNode> = {
    nameplate: (
      <View style={styles.titleBlock}>
        <View style={styles.metaRow}>
          {order.code === null ? (
            <HumText type="meta" color={colors.textMuted}>
              {unbroken(code)}
            </HumText>
          ) : (
            <RecordTag code={unbroken(code)} />
          )}
          <HumText
            type="meta"
            color={colors.textSecondary}
            style={styles.shrink}
          >
            {typeLine}
          </HumText>
          {order.unplanned ? <UnplannedPill /> : null}
          {data.week?.breakIn?.has(order.id) ? <BreakInPill /> : null}
          <SyncTag order={order} />
        </View>
        <LargeTitle
          ref={arrival.title}
          text={unbroken(order.title)}
          kind="record"
        />
        <WorkAssetPlate data={data} assetId={order.asset_id}>
          <HumText
            type="meta"
            color={colors.textSecondary}
            style={styles.shrink}
          >
            {unbroken(
              run
                ? routeRunCopy.line(
                    data.places.find(({ id }) => id === order.location_id)
                      ?.path ?? routeCopy.locationUnknown,
                    order.pm?.due_on ? routeDayText(order.pm.due_on) : null,
                  )
                : metaLine(
                    [
                      ...placeParts(order, data.assets, data.places),
                      ...priorityParts(order, data.timeZone),
                    ],
                    large,
                  ),
            )}
          </HumText>
        </WorkAssetPlate>
        <ProvenanceLines lines={agentSet.nameplate} />
        {source ? (
          <TextButton
            align="start"
            label={`${words.followUpOf(codeOf(source), source.title)} · ${workOrderStatusLabels[source.status]}`}
            onPress={() => onOpen({ kind: "page", id: source.id })}
          />
        ) : null}
      </View>
    ),
    exceptions: (
      <>
        {order.sync === "saved_on_device" ? (
          <HumText type="body" color={colors.amberText}>
            {words.noSignal}
          </HumText>
        ) : null}
        {refused.card ? (
          <RefusedCard
            card={refused.card}
            onDiscard={() => data.discard(order)}
            onSettle={onSettle}
          />
        ) : null}
        <ReviewBanner
          table="work_order"
          review={refused.banner}
          late={data.late("work_order", order.id)}
          onSettle={onSettle}
          timeZone={data.timeZone}
        />
        {undoBanner ? (
          <PhoneHoldUndoBar
            text={undoBanner.text}
            onUndo={handleUndoHold}
            onDismiss={() => setUndoBanner(null)}
          />
        ) : null}
        {startError ? <FieldError>{startError}</FieldError> : null}
      </>
    ),
    lead: (
      <>
        {holdPanel ? (
          <>
            <PhoneHoldPanel panel={holdPanel} />
            {large && pinnedOne === "resume" ? (
              <HumText type="body" color={colors.textSecondary}>
                {holdPanel.resumeConsequence}
              </HumText>
            ) : null}
          </>
        ) : nextStep ? (
          <NextStepGroup
            sentence={nextStep}
            lifted={timeStrip.myTimer.running}
          />
        ) : null}
        {run ? (
          <>
            <RouteCard
              run={run}
              open={!isLocked(order.status)}
              lifted={timeStrip.myTimer.running}
              assetOf={assetOfCheckpoint}
            />
            <Section inset>
              <InfoRow
                label={routeRunCopy.allCheckpoints}
                value={String(run.progress.total)}
                spoken={`${routeRunCopy.allCheckpoints}, ${run.progress.total}`}
                onPress={() => setStep({ kind: "checkpoints" })}
              />
              <InfoRow plain label={routeRunCopy.assigned} value={plan.lead} />
              {order.pm?.code ? (
                <InfoRow
                  plain={!openPm}
                  label={routeRunCopy.fromPm}
                  value={routeRunCopy.fromPmValue(order.pm.code)}
                  onPress={openPm && pmId ? () => openPm(pmId) : undefined}
                />
              ) : null}
            </Section>
          </>
        ) : null}
      </>
    ),
    status: (
      <>
        <StatusCard order={order} events={events} timeZone={data.timeZone} />
        {data.proposals ? (
          <WorkOrderProposals
            proposals={data.proposals}
            state={agentProposals}
            code={code}
            timeZone={data.timeZone}
            lists={{
              ...data.schedule,
              subTypes: data.subTypes,
              today: siteToday(new Date(), data.timeZone),
            }}
            reveal={toProposals}
            onReveal={(y) =>
              scroll.current?.scrollTo({ y, animated: !reduceMotion })
            }
            onOpenWorkOrder={(id) => onOpen({ kind: "page", id })}
          />
        ) : null}
      </>
    ),
    strip: (
      <>{order.version > 0 ? data.costOf?.(order.id, costRevision) : null}</>
    ),
    checklist: (
      <>
        {data.checklist && checklist && !run ? (
          <ChecklistSection
            checklist={checklist}
            data={data.checklist}
            order={order}
            orders={data.orders}
            assetCode={asset?.code ?? null}
            canRecord={canRunChecklist && !isLocked(order.status)}
            assigned={isAssignedTo(order, data.personId, data.schedule.crews)}
            canFollowUp={canRunChecklist && order.status !== "cancelled"}
            showMissing={showMissingSteps}
            connection={status.connection}
            timeZone={data.timeZone}
            personName={data.personName}
            onLayout={(y) => {
              checklistY.current = y;
            }}
            onStepLayout={(id, y) => {
              stepY.current.set(id, y);
            }}
            onGroupLayout={(name, y) => {
              groupY.current.set(name, y);
            }}
            onGoToStep={goToChecklist}
            onFollowUp={(checklistFollowUp) =>
              onOpen({
                kind: "new",
                source: order,
                checklistFollowUp,
              })
            }
            onOpenOrder={(id) => onOpen({ kind: "page", id })}
            onOpenInbox={onSettle}
            onCloseOut={
              closing && canCloseOut
                ? () => setStep({ kind: "closeOut" })
                : undefined
            }
          />
        ) : null}
      </>
    ),
    history: (
      <Group title={words.history}>
        <StatusHistory
          key="history"
          order={order}
          events={events}
          timeZone={data.timeZone}
        />
      </Group>
    ),
    rest: (
      <>
        {order.version > 0 ? (
          <WorkOrderDocumentsEntry
            workOrderId={order.id}
            code={code}
            status={order.status}
          />
        ) : null}
        {data.closeOut && closing ? (
          <CloseOutBlock
            closeOut={data.closeOut}
            order={order}
            {...closing}
            events={events}
            timeZone={data.timeZone}
            onContinue={() => setStep({ kind: "closeOut" })}
            draftOpen={closing.view.state.draftOpen}
            onConfirmFor={(who) => setStep({ kind: "confirmFor", who })}
          />
        ) : null}
        {data.closeOut &&
        aiDraft &&
        aiActive &&
        order.status !== "cancelled" &&
        order.status !== "closed" &&
        (order.status === "complete" || draftDecision.kind !== "own") ? (
          <CloseOutAiProposal
            key={`${aiDraft.source_digest}:${aiDraft.attempts}`}
            closeOut={data.closeOut}
            order={order}
            draft={aiDraft}
            values={closing?.shown ?? null}
            source={draftSource}
            siteName={data.siteName}
            timeZone={data.timeZone}
            online={status.connection === "online"}
            mayDecide={draftDecision.kind === "own"}
            onConfirmFor={openDraftStandIn}
            onDraftChanged={() => onMessage(closeOutCopy.ai.refusalChanged)}
            mayKeepFollowUp={mayPlan}
            waitingFor={
              draftDecision.kind === "standIn" ? draftDecision.who : undefined
            }
          />
        ) : null}
        {reviewCloseOut ? (
          <PrimaryButton
            label={closeOutCopy.ai.review}
            tone="secondary"
            onPress={() => setStep({ kind: "closeOut" })}
          />
        ) : null}
        {refusal && closeOutData ? (
          <DraftRefusedCard
            reason={refusal.reason}
            onDiscard={() => closeOutData.discardDraftRefusal(refusal.id)}
            onInbox={() => onSettle(refusal.id)}
          />
        ) : null}
        {large &&
        pinnedOne !== undefined &&
        (underBar || (recordBar.primary && recordBar.secondary)) ? (
          <View>
            {underBar ? (
              <HumText type="body" color={colors.textSecondary}>
                {underBar}
              </HumText>
            ) : null}
            {recordBar.primary && recordBar.secondary ? (
              <TextButton align="start" {...secondaryOf(recordBar.secondary)} />
            ) : null}
          </View>
        ) : null}
        {large && showActivity ? (
          <ActivityLink
            row
            label={activityTabLabel(activity)}
            onPress={openActivity}
          />
        ) : null}
        <PhoneTimeStrip
          strip={timeStrip}
          startGuarded={startGuarded}
          startInBar={recordBar.primary === "startTimer"}
          onStartTimer={handleStartTimer}
          onStopTimer={() => {
            if (runningSince)
              setStep({
                kind: "stopTimer",
                startedAt: runningSince,
              });
          }}
          onAddTime={() => setStep({ kind: "manualTime" })}
        />
        {order.version > 0 ? (
          <TimeEntries
            api={data.time ?? null}
            workOrderId={order.id}
            refreshKey={JSON.stringify(
              sheet.people.flatMap(({ intervals }) =>
                intervals.filter(({ ended_at }) => ended_at !== null),
              ),
            )}
            mayCorrect={data.may("correctTimeCategory")}
            online={status.connection === "online"}
            locked={isLocked(order.status)}
            categories={data.timeCategories}
            timeZone={data.timeZone}
            onCorrected={() => setCostRevision((value) => value + 1)}
          />
        ) : null}
        {mayAddCost ? (
          <TextButton
            align="start"
            label={t("mobile.work-orders.otherCost.open")}
            onPress={() => setStep({ kind: "otherCost" })}
          />
        ) : null}
        <ReadinessGroup
          data={data}
          order={order}
          onMarkMet={markMet}
          onSetBack={(check) => setStep({ kind: "setBack", check })}
          onChoose={() => setStep({ kind: "checks" })}
        />
        {step.kind !== "closeOut" ? partMovements : null}
        {reservations && (
          <PartsRequired
            key={[
              order.id,
              reservations.siteId,
              reservations.viewerId ?? reservations.revision,
              data.may("kitPartReservations"),
              data.may("reserveParts"),
              data.may("movePartReservations"),
              data.may("readSiteRecords"),
            ].join("-")}
            source={reservations}
            renderPurchase={renderPurchase}
            order={order}
            may={data.may}
            online={status.connection === "online"}
            open={(id) => onOpen({ kind: "page", id })}
            timeZone={data.timeZone}
            people={data.schedule.people}
            kitQueued={data.kitQueued?.(order.id) ?? false}
            {...(data.queueKit && {
              queueKit: (command: PartKitCommand) =>
                data.queueKit?.(order.id, command) ?? false,
            })}
          />
        )}
        <Group title={words.followUps}>
          {followUps.length ? (
            followUps.map((other) => (
              <TextButton
                key={other.id}
                align="start"
                label={`${codeOf(other)} · ${other.title} · ${workOrderStatusLabels[other.status]}`}
                onPress={() => onOpen({ kind: "page", id: other.id })}
              />
            ))
          ) : (
            <HumText type="body" color={colors.textSecondary}>
              {words.noFollowUps}
            </HumText>
          )}
          {mayPlan && order.status !== "cancelled" ? (
            <TextButton
              align="start"
              label={words.raiseFollowUp}
              onPress={() => onOpen({ kind: "new", source: order })}
            />
          ) : null}
        </Group>
        {asset ? (
          <PhoneWorkOrderDowntime
            data={data}
            asset={asset}
            order={order}
            onOpenOrder={(id) => onOpen({ kind: "page", id })}
          />
        ) : null}
        {provenance ? (
          <Group title={pmCopy.provenance} note={pmCopy.provenanceNote}>
            {pmFlag ? (
              <View key="flag" style={styles.row}>
                <View style={styles.fill}>
                  <Warning type="body-large">{pmFlag.title}</Warning>
                  <HumText type="body" color={colors.textSecondary}>
                    {pmFlag.body}
                  </HumText>
                </View>
              </View>
            ) : null}
            <Fact key="pm" label={pmCopy.provenance} value={provenance.name} />
            {provenance.version ? (
              <Fact
                key="version"
                label={pmCopy.pmVersion}
                value={provenance.version}
              />
            ) : null}
            <Fact
              key="due"
              label={pmCopy.cycleDuePoint}
              value={provenance.due}
            />
            {provenance.window ? (
              <Fact
                key="window"
                label={pmCopy.onTimeWindow}
                value={provenance.window}
              />
            ) : null}
            {pmVersion && pmNumber !== null ? (
              <View key="version-link" style={styles.row}>
                <TextButton
                  align="start"
                  label={pmCopy.openVersion(pmNumber)}
                  onPress={() =>
                    setStep({
                      kind: "pmVersion",
                      pmId: provenance.pmId,
                      number: pmNumber,
                    })
                  }
                />
              </View>
            ) : null}
            {openPm ? (
              <View key="open" style={styles.row}>
                <TextButton
                  align="start"
                  label={pmCopy.openPm}
                  onPress={() => openPm(provenance.pmId)}
                />
              </View>
            ) : null}
          </Group>
        ) : null}
        {plannedParts.length > 0 ? (
          <Group title={pmCopy.parts}>
            {plannedParts.map(({ part, id }) => (
              <Fact
                key={id}
                label={part.name}
                value={pmCopy.quantityLine(String(part.quantity))}
              />
            ))}
          </Group>
        ) : null}
        <Group title={words.plan} note={plan.plannerNote}>
          <Fact
            key="day"
            label={words.dayAndShift}
            value={plan.dayShift}
            parts={plan.dayShiftParts}
            spoken={plan.daySpoken}
            sub={plan.hours}
            warn={plan.needsDayAndShift}
            agentSet={agentSet.day}
          />
          <Fact
            key="duration"
            label={words.estimatedDuration}
            value={plan.duration}
            agentSet={agentSet.duration}
          />
          <Fact
            key="lead"
            label={words.lead}
            value={plan.lead}
            agentSet={agentSet.lead}
          />
          <Fact
            key="with"
            label={words.with}
            value={plan.with}
            sub={plan.ownTime}
            agentSet={agentSet.with}
          />
          <Fact
            key="place"
            label={order.asset_id ? words.asset : words.location}
            value={placeIn(data, order)}
          />
          <Fact
            key="problem"
            label={words.problem}
            value={order.description ?? words.none}
            agentSet={agentSet.problem}
          />
        </Group>
        {data.may("assignGuestBinCount") &&
        data.partIssueAccess &&
        !isLocked(order.status) ? (
          <AssignBinCount
            key={order.id}
            order={order.id}
            label={`${code} · ${order.title}`}
            api={data.partIssueAccess.api}
            online={status.connection === "online"}
          />
        ) : null}
        {data.guest && data.partIssueAccess && !isLocked(order.status) ? (
          <GuestBinCount
            key={order.id}
            order={order.id}
            site={order.site_id}
            siteName={data.siteName}
            api={data.partIssueAccess.api}
            online={status.connection === "online"}
            syncedAt={data.kitSyncRevision}
          />
        ) : null}
        {data.media ? (
          <View
            onLayout={(e) => {
              view.current.attachments = e.nativeEvent.layout.y;
            }}
          >
            <Attachments
              record={{ media: data.media, order }}
              onReveal={reveal}
            />
          </View>
        ) : null}
      </>
    ),
  };
  const showingActivity =
    step.kind === "activity" && (data.audit || activity.thread);
  const openCheckpoint =
    run && (step.kind === "checkpoint" || step.kind === "skipCheckpoint")
      ? [...run.checkpoints, ...run.dropped].find(({ id }) => id === step.id)
      : undefined;
  const activityFrom = step.kind === "activity" ? step.from : undefined;
  const fromCheckpoint =
    activityFrom?.kind === "checkpoint"
      ? run?.checkpoints.find(({ id }) => id === activityFrom.id)
      : undefined;
  const routeScreen: RunScreen | null =
    run && checklist && data.checklist && data.route
      ? {
          order,
          run,
          checklist,
          data: data.checklist,
          route: data.route,
          connection: status.connection,
          timeZone: data.timeZone,
          personId: data.personId,
          canRecord: canRunRoute,
          canComplete: canCompleteRoute,
          activity: showActivity
            ? {
                label: activityTabLabel(activity),
                onPress: () =>
                  setStep({
                    kind: "activity",
                    from:
                      step.kind === "checkpoint"
                        ? step
                        : { kind: "checkpoints" },
                  }),
              }
            : null,
          assetOf: assetOfCheckpoint,
          roleOf: (id) =>
            data.schedule.people.find((person) => person.id === id)?.roles[0] ??
            null,
          onContinue: continueRoute,
          onCompleteOrder: () => setStep({ kind: "closeOut" }),
        }
      : null;
  /** The next to do, else the list that says every checkpoint is handled. */
  const afterCheckpoint = (id: string) => {
    const next = run && nextCheckpoint(run, id);
    setStep(
      next && next.id !== id
        ? { kind: "checkpoint", id: next.id }
        : { kind: "checkpoints" },
    );
  };
  return (
    <Modal
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={back}
    >
      <View
        importantForAccessibility={
          step.kind === "reason" ||
          step.kind === "priority" ||
          step.kind === "checks" ||
          step.kind === "setBack" ||
          step.kind === "plan" ||
          step.kind === "confirmFor" ||
          step.kind === "otherCost" ||
          step.kind === "checkpoints" ||
          step.kind === "checkpoint" ||
          step.kind === "skipCheckpoint" ||
          step.kind === "pmVersion"
            ? "no-hide-descendants"
            : "auto"
        }
        style={[styles.fill, { backgroundColor: colors.canvas }]}
      >
        <ScreenBar
          kind="screen"
          // The ID shows once, on the content's ID line, and the content
          // title is the screen's heading.
          title={null}
          back={
            step.kind === "activity"
              ? {
                  label: fromCheckpoint
                    ? routeRunCopy.position(
                        fromCheckpoint.number,
                        run?.progress.total ?? 0,
                      )
                    : activityFrom
                      ? routeRunCopy.allCheckpoints
                      : unbroken(barCodeOf(order)),
                  onPress: back,
                }
              : {
                  label: backLabelOf({ fromToday, fromInbox, fromPm }),
                  onPress: onClose,
                }
          }
          trailing={
            actions.length > 0 && step.kind !== "activity" ? (
              <MoreControl
                label={t("mobile.work-orders.WorkOrdersScreen.more")}
                onPress={openMore}
              />
            ) : undefined
          }
        />
        <PinnedBarScope bar={bar}>
          {(clearance) => {
            view.current.clear = clearance ?? 0;
            return (
              <ScrollView
                ref={scroll}
                style={[
                  styles.fill,
                  platform === "android" && styles.clipDetail,
                ]}
                contentContainerStyle={[
                  styles.body,
                  { paddingBottom: clearance ?? spacing["3xl"] },
                ]}
                keyboardShouldPersistTaps="handled"
                automaticallyAdjustKeyboardInsets={ios}
                scrollEventThrottle={64}
                onLayout={(e) => {
                  view.current.height = e.nativeEvent.layout.height;
                }}
                onScroll={(e) => {
                  view.current.offset = e.nativeEvent.contentOffset.y;
                }}
              >
                {showingActivity ? (
                  <ActivityPanel
                    activity={activity}
                    access={data.audit}
                    name={order.title}
                    code={order.code}
                    noteOf={(entry) =>
                      activityNote(entry.action, humGave(order, events))
                    }
                  />
                ) : (
                  WORK_ORDER_PAGE.map((part) => (
                    <Fragment key={part}>{parts[part]}</Fragment>
                  ))
                )}
              </ScrollView>
            );
          }}
        </PinnedBarScope>
      </View>
      {routeScreen && step.kind === "checkpoints" ? (
        <CheckpointsScreen
          screen={routeScreen}
          backLabel={unbroken(barCodeOf(order))}
          onBack={back}
          onOpen={(id) => setStep({ kind: "checkpoint", id, all: true })}
        />
      ) : null}
      {routeScreen && openCheckpoint ? (
        <CheckpointScreen
          key={openCheckpoint.id}
          screen={routeScreen}
          checkpoint={openCheckpoint}
          covered={step.kind === "skipCheckpoint"}
          orders={data.orders}
          canFollowUp={canRunChecklist && order.status !== "cancelled"}
          backLabel={
            "all" in step && step.all
              ? routeRunCopy.allCheckpoints
              : unbroken(barCodeOf(order))
          }
          onBack={back}
          onAll={() => setStep({ kind: "checkpoints" })}
          onSkip={() =>
            setStep({
              kind: "skipCheckpoint",
              id: openCheckpoint.id,
              ...("all" in step && step.all ? { all: true as const } : {}),
            })
          }
          onDone={(name) => {
            onMessage(routeRunCopy.savedDone(name));
            afterCheckpoint(openCheckpoint.id);
          }}
          onMessage={onMessage}
          onFollowUp={(checklistFollowUp) =>
            onOpen({ kind: "new", source: order, checklistFollowUp })
          }
          onOpenOrder={(id) => onOpen({ kind: "page", id })}
          onOpenInbox={onSettle}
        />
      ) : null}
      {routeScreen && openCheckpoint && step.kind === "skipCheckpoint" ? (
        <SkipCheckpointSheet
          asset={assetText(assetOfCheckpoint(openCheckpoint.asset_id))}
          onSkip={(reason) => {
            const result = routeScreen.route.skip(
              order,
              openCheckpoint.id,
              reason,
            );
            if (result.ok) {
              onMessage(
                routeRunCopy.savedSkipped(
                  assetText(assetOfCheckpoint(openCheckpoint.asset_id)),
                ),
              );
              back();
            }
            return skipProblem(result);
          }}
          onClose={back}
        />
      ) : null}
      {step.kind === "otherCost" ? (
        <AddOtherCostSheet
          order={order}
          cost={data.otherCost}
          mayAdd={mayAddCost}
          media={receiptMedia}
          onClose={back}
          onSaved={() => {
            back();
            onMessage(t("mobile.work-orders.otherCost.queued"));
          }}
        />
      ) : null}
      {step.kind === "sheet" ? (
        <MoveSheet
          order={order}
          rows={rows}
          note={closeNote}
          timeZone={data.timeZone}
          onPick={pick}
          onPutOnHold={
            canHold
              ? () => {
                  setHoldError(null);
                  setStep({ kind: "hold" });
                }
              : undefined
          }
          onClose={back}
        />
      ) : null}
      {step.kind === "hold" && canHold ? (
        <PutOnHoldSheet
          order={order}
          siteName={data.siteName}
          reasons={livePhoneHoldReasons(data.holdReasons)}
          timersWarning={timersWarning.text}
          error={holdError}
          onSubmit={submitHold}
          onClose={back}
        />
      ) : null}
      {step.kind === "closeOut" && data.closeOut && closing ? (
        <CloseOutSheet
          closeOut={data.closeOut}
          partMovements={partMovements}
          catalogueParts={cataloguePresence}
          order={order}
          {...closing}
          sheet={sheet}
          personId={data.personId}
          source={draftSource}
          siteName={data.siteName}
          timeZone={data.timeZone}
          online={status.connection === "online"}
          asset={
            asset
              ? { name: asset.name, downtime: asset.downtime ?? null }
              : null
          }
          media={data.media}
          checklist={checklist}
          onGoToChecklist={
            run ? () => setStep({ kind: "checkpoints" }) : goToChecklist
          }
          onChecklistBlocked={() => setShowMissingSteps(true)}
          mayDecideDraft={draftDecision.kind === "own"}
          onConfirmForDraft={openDraftStandIn}
          mayKeepFollowUp={mayPlan}
          draftWaitingFor={
            draftDecision.kind === "standIn" ? draftDecision.who : undefined
          }
          onCompleted={() => {
            setStep({ kind: "page" });
            setNowIso(new Date().toISOString());
            onMessage(
              status.connection === "online"
                ? closeOutCopy.completed(code)
                : closeOutCopy.ai.saved,
            );
          }}
          onClose={back}
        />
      ) : null}
      {step.kind === "confirmFor" && closeOutData ? (
        <ConfirmForScreen
          who={step.who}
          me={data.personName}
          confirmsDraft={step.draft !== undefined}
          onSubmit={(reason, note) => {
            const input = { for: step.who.id, reason, note };
            const result = step.draft
              ? aiDraft?.state === "ready" &&
                aiDraft.version === step.draft.identity.version &&
                aiDraft.source_digest === step.draft.identity.source_digest &&
                draftDecision.kind === "standIn" &&
                draftDecision.who.id === step.who.id &&
                !standInNeedsFollowUpOmission(
                  aiDraft.proposal,
                  step.draft.edits,
                  mayPlan,
                )
                ? closeOutData.confirmDraft(
                    order,
                    step.draft.identity,
                    step.draft.edits,
                    input,
                  )
                : { ok: false as const, problem: "draft_changed" as const }
              : closeOutData.confirmFor(order.id, input);
            if (result.ok) {
              setStep({ kind: "page" });
              onMessage(closeOutCopy.confirmedFor(step.who.name));
            }
            return result;
          }}
          onCancel={back}
        />
      ) : null}
      {step.kind === "manualTime" ? (
        <ManualTimeSheet
          order={order}
          categories={data.timeCategories}
          onSubmit={handleManualTime}
          onClose={back}
        />
      ) : null}
      {step.kind === "stopTimer" ? (
        <StopTimerSheet
          startedAt={step.startedAt}
          canStop={timeStrip.myTimer.canStop && runningSince === step.startedAt}
          categories={data.timeCategories}
          onSubmit={handleStopTimer}
          onClose={back}
        />
      ) : null}
      {step.kind === "reason" ? (
        <ReasonScreen
          code={code}
          meta={words.moveMeta(
            code,
            order.status,
            siteClock(order.status_since, data.timeZone),
          )}
          move={step.move}
          to={step.to}
          offDay={
            order.status === "scheduled"
              ? dayAndShift(order, data.schedule.shifts)
              : null
          }
          onCancel={back}
          onSubmit={(reason) =>
            queue(
              moveFrom(order.status, step.move, reason),
              step.move === "cancel"
                ? words.cancelled(code)
                : step.move === "reopen"
                  ? words.reopened(code)
                  : words.moved(code, step.to),
            )
          }
        />
      ) : null}
      {step.kind === "checks" ? (
        <ChecksScreen
          code={code}
          order={order}
          onCancel={back}
          onSubmit={(commands) => {
            for (const command of commands) data.readiness(order.id, command);
            setStep({ kind: "page" });
            if (commands.length > 0) onMessage(words.checksSaved(code));
          }}
        />
      ) : null}
      {step.kind === "setBack" ? (
        <SetBackScreen
          code={code}
          check={step.check}
          onCancel={back}
          onSubmit={(note) => {
            const result = data.readiness(order.id, {
              kind: "readiness_mark",
              check: step.check,
              met: false,
              note,
            });
            if (result.ok) {
              setStep({ kind: "page" });
              onMessage(words.setBackDone(readinessCheckLabels[step.check]));
            }
            return result;
          }}
        />
      ) : null}
      {step.kind === "more" ? (
        <OptionSheet
          title={code}
          options={actions}
          onPick={pickAction}
          onClose={back}
        />
      ) : null}
      {step.kind === "priority" ? (
        <PriorityScreen
          data={data}
          order={order}
          events={events}
          onCancel={back}
          onSubmit={(change) => {
            const result = data.overridePriority(order.id, change);
            if (result.ok) {
              setStep({ kind: "page" });
              onMessage(words.priorityToast(code, change.to));
            }
            return result;
          }}
        />
      ) : null}
      {step.kind === "plan" ? (
        <PlanScreen
          data={data}
          order={order}
          schedule={step.schedule}
          onCancel={back}
          onSaved={() => {
            if (step.schedule === "schedule") {
              const moved = queue(
                moveFrom(order.status, "schedule"),
                words.moved(code, "scheduled"),
              );
              return moved.ok;
            }
            if (step.schedule === "back") {
              // The day and shift are on it now; the move back asks its reason.
              setStep({ kind: "reason", move: "back", to: "scheduled" });
              return true;
            }
            setStep({ kind: "page" });
            onMessage(words.planToast(code));
            return true;
          }}
        />
      ) : null}
      {step.kind === "edit" ? (
        <WorkOrderForm
          data={data}
          order={order}
          onCancel={back}
          onSaved={() => {
            setStep({ kind: "page" });
            onMessage(words.savedToast(code));
          }}
        />
      ) : null}
      {step.kind === "pmVersion" && pmVersion
        ? pmVersion({
            pmId: step.pmId,
            number: step.number,
            back: { label: order.code ?? pmCopy.openWorkOrder, onPress: back },
          })
        : null}
    </Modal>
  );
}

/** No button: its action is the bar's primary. */
function NextStepGroup({
  sentence,
  lifted,
}: {
  sentence: string;
  lifted: boolean;
}) {
  const { colors, platform, scheme } = useShell();
  const said = useRef(sentence);
  useEffect(() => {
    if (said.current === sentence) return;
    said.current = sentence;
    // Android's live region below says it; iOS has none.
    if (platform === "ios")
      AccessibilityInfo.announceForAccessibility(spokenText(sentence));
  }, [sentence, platform]);
  return (
    <View
      style={[
        styles.card,
        lifted
          ? [nativeLift(platform, scheme), styles.lifted]
          : { backgroundColor: colors.surface, borderColor: colors.hairline },
      ]}
    >
      <HumText
        type="meta"
        color={colors.textSecondary}
        accessibilityRole="header"
      >
        {recordCopy.nextStep}
      </HumText>
      <HumText
        type="body"
        color={colors.textPrimary}
        accessibilityLiveRegion="polite"
      >
        {sentence}
      </HumText>
    </View>
  );
}

function RefusedCard({
  card,
  onDiscard,
  onSettle,
}: {
  card: RefusedCardView;
  onDiscard: () => void;
  onSettle: (itemId: string) => void;
}) {
  const { colors } = useShell();
  const { settleId } = card;
  return (
    <View
      accessibilityRole="alert"
      style={[styles.refused, { backgroundColor: colors.redlineBg }]}
    >
      <View style={styles.refusedTitle}>
        <Icon name="alert" size={18} color={colors.redlineText} />
        <HumText
          type="body-large"
          color={colors.redlineText}
          style={[styles.fill, styles.strong]}
        >
          {card.title}
        </HumText>
      </View>
      <HumText type="body" color={colors.textPrimary}>
        {card.body}
      </HumText>
      <View style={styles.refusedActions}>
        {card.actions.map((a) => (
          <TextButton
            key={a.kind}
            label={a.label}
            align="start"
            onPress={
              a.kind === "settle" && settleId
                ? () => onSettle(settleId)
                : onDiscard
            }
          />
        ))}
      </View>
    </View>
  );
}

export function UnplannedPill() {
  const { colors } = useShell();
  return (
    <View style={[styles.unplanned, { borderColor: colors.hairlineStrong }]}>
      <HumText type="meta" color={colors.textSecondary}>
        {t("mobile.work-orders.TodayScreen.TodayCard")}
      </HumText>
    </View>
  );
}

function StatusCard({
  order,
  events,
  timeZone,
}: {
  order: WorkOrderNode;
  events: readonly WorkOrderEvent[];
  timeZone: string;
}) {
  const { colors } = useShell();
  const cancelled = order.status === "cancelled";
  const reason = cancelled ? cancelReasonOf(events) : null;
  const checked = readinessLineOf(order) !== null;
  const unmet = unmetChecks(order.readiness);
  const ready = unmet.length === 0;
  const count = readinessCount(unmet.length, order.readiness.length);
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.surface, borderColor: colors.hairline },
      ]}
    >
      <View style={styles.statusRow}>
        <HumText type="meta" color={colors.textSecondary}>
          {words.status}
        </HumText>
        <StatusChip status={order.status} />
      </View>
      <HumText type="body" color={colors.textSecondary}>
        {statusLine(order, events, timeZone)}
      </HumText>
      {cancelled ? null : (
        <View style={styles.readinessRow} accessibilityLiveRegion="polite">
          <HumText type="meta" color={colors.textSecondary}>
            {words.readiness}
          </HumText>
          {checked ? (
            <>
              {ready ? (
                <HumText type="meta" color={colors.textSecondary}>
                  {words.ready}
                </HumText>
              ) : (
                <View
                  style={[
                    styles.pill,
                    {
                      backgroundColor: colors.amberBg,
                      borderColor: "transparent",
                    },
                  ]}
                >
                  <Icon
                    name="warning"
                    size={iconSize.compact}
                    color={colors.amberText}
                  />
                  <HumText
                    type="meta"
                    color={colors.amberText}
                    style={styles.strong}
                  >
                    {words.notReady}
                  </HumText>
                </View>
              )}
              {count ? (
                <HumText type="body" color={colors.textSecondary}>
                  {count}
                </HumText>
              ) : null}
              {ready ? null : (
                <HumText type="body" color={colors.textSecondary}>
                  {checkList(unmet)}
                </HumText>
              )}
            </>
          ) : (
            <HumText type="body" color={colors.textMuted}>
              —
            </HumText>
          )}
        </View>
      )}
      {reason ? (
        <HumText type="body-large" color={colors.textPrimary}>
          {words.quoted(reason)}
        </HumText>
      ) : null}
      {cancelled ? (
        <HumText type="body" color={colors.textSecondary}>
          {words.cancelledNote}
        </HumText>
      ) : null}
    </View>
  );
}

function StatusHistory({
  order,
  events,
  timeZone,
}: {
  order: WorkOrderNode;
  events: readonly WorkOrderEvent[];
  timeZone: string;
}) {
  const { colors } = useShell();
  return order.status === "cancelled" ? (
    <View style={styles.historyBox}>
      <HumText
        type="meta"
        mono
        color={colors.textMuted}
        maxScale={recordTextMaxScale}
      >
        {historyLine(events, timeZone)}
      </HumText>
    </View>
  ) : (
    <View style={[styles.history, styles.historyBox]}>
      {stepRows(order.status, events, timeZone).map((s) => {
        const dot = stepDots[s.state];
        const future = s.state === "future";
        return (
          <View key={s.status} style={styles.historyRow}>
            <View style={styles.dotSlot}>
              <View
                style={{
                  width: dot.size,
                  height: dot.size,
                  borderRadius: radius.pill,
                  borderWidth: dot.ring,
                  borderColor:
                    s.state === "current"
                      ? colors.textPrimary
                      : colors.hairlineStrong,
                  backgroundColor: dot.filled ? colors.textPrimary : undefined,
                }}
              />
            </View>
            <HumText
              type="body"
              color={future ? colors.textMuted : colors.textPrimary}
              lines={{ normal: stepName.lines, large: "wrap" }}
              style={[styles.shrink, !future && styles.strong]}
            >
              {s.label}
            </HumText>
            <View style={styles.stepDetail}>
              {s.offline ? (
                <HumText
                  type="meta"
                  mono
                  color={colors.textMuted}
                  maxScale={recordTextMaxScale}
                >
                  {words.madeOffline}
                </HumText>
              ) : null}
              <HumText
                type="meta"
                mono
                color={colors.textSecondary}
                maxScale={recordTextMaxScale}
              >
                {s.date}
              </HumText>
            </View>
          </View>
        );
      })}
    </View>
  );
}

/**
 * The checks that apply (#159), each Met or Not met with who and when and
 * the note, and Mark met or Set back to not met for a role that may. A
 * Planner or Supervisor also gets Choose checks before work starts.
 */
function ReadinessGroup({
  data,
  order,
  onMarkMet,
  onSetBack,
  onChoose,
}: {
  data: PhoneWorkOrders;
  order: WorkOrderNode;
  onMarkMet: (check: ReadinessCheckName) => void;
  onSetBack: (check: ReadinessCheckName) => void;
  onChoose: () => void;
}) {
  const { colors } = useShell();
  // WO rule 8 (#159): on assigned work a Technician marks Permit or lockout
  // only when the work is theirs.
  const marks = mayMarkCheckOn(
    order,
    "permit_or_lockout",
    data.personId,
    data.schedule.crews,
    data.roles,
  );
  const may = (action: Action) =>
    data.may(action) && (action !== "markPermitOrLockoutCheck" || marks);
  const rows = readinessRowsOf(order, may, data.timeZone);
  const [bookings, setBookings] = useState<WorkOrderServiceBooking[]>([]);
  const loadBookings = data.serviceBookings;
  useEffect(() => {
    setBookings([]);
    if (order.purchase_services_booked == null || !loadBookings) return;
    const controller = new AbortController();
    void loadBookings(order.id, controller.signal).then((answer) => {
      if (!controller.signal.aborted && answer.kind === "ok")
        setBookings(answer.value);
    });
    return () => controller.abort();
  }, [order.id, order.purchase_services_booked, order.version, loadBookings]);
  const choose = mayChooseChecksOf(order, data.may);
  if (rows.length === 0 && !choose) return null;
  return (
    <Group title={words.readiness}>
      {rows.length === 0 ? (
        <View key="none" style={styles.row}>
          <HumText type="body" color={colors.textSecondary}>
            {words.readinessNone}
          </HumText>
        </View>
      ) : null}
      {rows.map((row) => (
        <View key={row.check} style={styles.row}>
          <View style={styles.fill}>
            <HumText type="body" color={colors.textSecondary}>
              {row.label}
            </HumText>
            <HumText type="body-large" color={colors.textPrimary}>
              {row.state}
            </HumText>
            {row.check === "tools_or_contractor_booked" &&
              bookings.map((booking) => (
                <View key={booking.key}>
                  {!booking.dispatched && (
                    <HumText type="meta" color={colors.textSecondary}>
                      {directPurchaseCopy.waitingDispatch}
                    </HumText>
                  )}
                  {!booking.dated && (
                    <HumText type="meta" color={colors.textSecondary}>
                      {directPurchaseCopy.waitingDate}
                    </HumText>
                  )}
                  {booking.order_id && (
                    <PurchaseOrderLink
                      id={booking.order_id}
                      code={booking.order_code}
                      allocated={booking.allocated}
                    />
                  )}
                </View>
              ))}
            {row.by ? (
              <HumText type="meta" color={colors.textMuted}>
                {row.by}
              </HumText>
            ) : null}
            {row.note ? (
              <HumText type="body" color={colors.textSecondary}>
                {row.note}
              </HumText>
            ) : null}
            {row.action &&
            !(
              row.check === "tools_or_contractor_booked" &&
              order.purchase_services_booked !== undefined
            ) ? (
              <TextButton
                label={row.action.label}
                align="start"
                onPress={() =>
                  row.action?.kind === "mark"
                    ? onMarkMet(row.check)
                    : onSetBack(row.check)
                }
              />
            ) : null}
          </View>
        </View>
      ))}
      {choose ? (
        <View key="choose" style={styles.row}>
          <TextButton
            label={words.chooseChecks}
            align="start"
            onPress={onChoose}
          />
        </View>
      ) : null}
    </Group>
  );
}

/** Choose which checks apply (#159): each a row that ticks, saved together. */
function ChecksScreen({
  code,
  order,
  onCancel,
  onSubmit,
}: {
  code: string;
  order: WorkOrderNode;
  onCancel: () => void;
  onSubmit: (commands: ReadinessCommand[]) => void;
}) {
  const { colors } = useShell();
  const choices = checkChoicesOf(order);
  const [ticked, setTicked] = useState(
    () =>
      new Set<ReadinessCheckName>(
        choices.filter((c) => c.applies).map((c) => c.check),
      ),
  );
  const toggle = (check: ReadinessCheckName) =>
    setTicked((was) => {
      const next = new Set(was);
      if (next.has(check)) next.delete(check);
      else next.add(check);
      return next;
    });
  return (
    <ReasonFrame
      title={words.chooseTitle(code)}
      act={words.saveChecks}
      keep={words.cancel}
      onCancel={onCancel}
      onSubmit={() => onSubmit(choiceCommandsOf(order, ticked))}
    >
      <HumText type="body" color={colors.textSecondary}>
        {words.chooseIntro}
      </HumText>
      <Group>
        {choices.map((c) => (
          <Press
            key={c.check}
            label={c.label}
            state={{ checked: ticked.has(c.check) }}
            onPress={() => toggle(c.check)}
            style={styles.row}
          >
            <HumText
              type="body-large"
              color={colors.textPrimary}
              style={styles.fill}
            >
              {c.label}
            </HumText>
            {ticked.has(c.check) ? (
              <Icon name="check" size={16} color={colors.textPrimary} />
            ) : null}
          </Press>
        ))}
      </Group>
    </ReasonFrame>
  );
}

/** Set a check back to not met, with an optional note (#159). */
function SetBackScreen({
  code,
  check,
  onCancel,
  onSubmit,
}: {
  code: string;
  check: ReadinessCheckName;
  onCancel: () => void;
  onSubmit: (note: string | null) => WorkOrderResult;
}) {
  const { colors } = useShell();
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const label = readinessCheckLabels[check];
  return (
    <ReasonFrame
      title={words.setBackTitle(label)}
      act={words.setBack}
      keep={words.cancel}
      onCancel={onCancel}
      onSubmit={() => {
        const result = onSubmit(note.trim() === "" ? null : note);
        if (!result.ok) setProblem(words.noteLong);
      }}
    >
      <HumText type="body" color={colors.textSecondary}>
        {words.setBackIntro(code)}
      </HumText>
      <Input
        label={words.note}
        help={words.noteHelp}
        value={note}
        onChange={setNote}
        multiline
        error={problem}
      />
    </ReasonFrame>
  );
}

function MoveSheet({
  order,
  rows,
  note,
  timeZone,
  onPick,
  onPutOnHold,
  onClose,
}: {
  order: WorkOrderNode;
  rows: readonly MoveRow[];
  /** Why Close isn't offered yet (WO rule 20). */
  note: string | null;
  timeZone: string;
  onPick: (row: MoveRow) => void;
  onPutOnHold?: () => void;
  onClose: () => void;
}) {
  const { colors, platform, fontScale } = useShell();
  const topInset = useTopInset();
  const bottomInset = useBottomInset();
  const { height } = useWindowDimensions();
  const ios = platform === "ios";
  const fit = sheetLayout(platform, fontScale);
  const tallest = height - topInset - spacing.sm;
  const code = codeOf(order);
  return (
    <Modal transparent animationType="slide" onRequestClose={onClose}>
      <Press label={words.cancel} onPress={onClose} style={styles.scrim}>
        <View />
      </Press>
      <View
        style={[
          styles.sheet,
          {
            backgroundColor: ios ? colors.canvas : colors.surface,
            paddingBottom: bottomInset + spacing.md,
            maxHeight: tallest,
          },
          fit.detent === "large" && { height: tallest },
        ]}
      >
        {ios ? null : (
          <View
            style={[styles.handle, { backgroundColor: colors.hairlineStrong }]}
          />
        )}
        {fit.cancel === "top" ? (
          <View style={styles.sheetBar}>
            <BarButton label={words.cancel} onPress={onClose} />
          </View>
        ) : null}
        <HumText
          type={ios && fit.detent === "large" ? "title-page" : "body-large"}
          color={colors.textPrimary}
          accessibilityRole="header"
          style={styles.strong}
        >
          {ios ? words.moveHeader(code, order.status) : words.moveTitle}
        </HumText>
        <ScrollView
          style={styles.sheetRows}
          contentContainerStyle={styles.stack}
        >
          {ios ? null : (
            <HumText type="meta" mono color={colors.textSecondary}>
              {words.moveMeta(
                code,
                order.status,
                siteClock(order.status_since, timeZone),
              )}
            </HumText>
          )}
          <Group>
            {rows.map((row) => (
              <Press
                key={row.kind}
                label={`${row.label}. ${row.effect}`}
                onPress={() => onPick(row)}
                style={styles.row}
              >
                <Icon
                  name={workOrderStatusIcon[row.to]}
                  size={20}
                  color={
                    row.kind === "cancel"
                      ? colors.redlineText
                      : colors.textSecondary
                  }
                />
                <View style={styles.fill}>
                  <HumText
                    type="body-large"
                    color={
                      row.kind === "cancel"
                        ? colors.redlineText
                        : colors.textPrimary
                    }
                    style={styles.strong}
                  >
                    {row.label}
                  </HumText>
                  <HumText type="body" color={colors.textSecondary}>
                    {row.effect}
                  </HumText>
                </View>
                {row.kind === "cancel" ? null : (
                  <Icon
                    name="chevron-right"
                    size={16}
                    color={colors.textMuted}
                  />
                )}
              </Press>
            ))}
            {onPutOnHold ? (
              <Press
                label={t("mobile.work-orders.WorkOrdersScreen.MoveSheet.label")}
                onPress={onPutOnHold}
                style={styles.row}
              >
                <Icon name="hold" size={20} color={colors.amberText} />
                <View style={styles.fill}>
                  <HumText
                    type="body-large"
                    color={colors.textPrimary}
                    style={styles.strong}
                  >
                    {t("mobile.work-orders.WorkOrdersScreen.MoveSheet")}
                  </HumText>
                  <HumText type="body" color={colors.textSecondary}>
                    {t("mobile.work-orders.WorkOrdersScreen.MoveSheet.2")}
                  </HumText>
                </View>
                <Icon name="chevron-right" size={16} color={colors.textMuted} />
              </Press>
            ) : null}
          </Group>
          {note ? (
            <HumText type="body" color={colors.textSecondary}>
              {note}
            </HumText>
          ) : null}
          {ios ? null : (
            <HumText type="body" color={colors.textSecondary}>
              {words.sheetFooter}
            </HumText>
          )}
        </ScrollView>
        {fit.cancel === "bottom" ? (
          <TextButton label={words.cancel} onPress={onClose} />
        ) : null}
      </View>
    </Modal>
  );
}

/**
 * A change that needs a reason: an iOS form sheet, or on Android a Material
 * full-screen dialog (144-29) drawn in the work order's own window, so it
 * never opens behind the Change status sheet as that sheet slides away.
 */
function ReasonFrame({
  title,
  act,
  tone = "primary",
  keep,
  dismiss = words.cancel,
  onCancel,
  onSubmit,
  children,
}: {
  title: string;
  act: string;
  tone?: "primary" | "destructive";
  keep: string;
  /** The iOS header dismiss's word: Close where Cancel names the action. */
  dismiss?: string;
  onCancel: () => void;
  onSubmit: () => void;
  children: ReactNode;
}) {
  const { colors, platform } = useShell();
  const topInset = useTopInset();
  const ios = platform === "ios";
  const dialog = (
    <KeyboardAvoidingView
      behavior="padding"
      style={[
        styles.fill,
        {
          backgroundColor: colors.canvas,
          paddingTop: ios ? spacing.md : topInset,
        },
      ]}
    >
      {/* A pinned primary (Phone sheet headers, #655): title and Cancel on
          iOS; the Android full-screen dialog's leading × (144-29). */}
      <SheetHeader
        title={title}
        cancel={dismiss}
        close={keep}
        fullScreen
        style={styles.sheetHead}
        onClose={onCancel}
      />
      <PinnedBarScope
        bar={
          <PinnedActionBar>
            <PrimaryButton label={act} tone={tone} onPress={onSubmit} />
            <TextButton label={keep} tone="neutral" onPress={onCancel} />
          </PinnedActionBar>
        }
      >
        {(clearance) => (
          <ScrollView
            contentContainerStyle={[
              styles.body,
              clearance === null ? null : { paddingBottom: clearance },
            ]}
            keyboardShouldPersistTaps="handled"
          >
            {children}
          </ScrollView>
        )}
      </PinnedBarScope>
    </KeyboardAvoidingView>
  );
  if (!ios) return <View style={StyleSheet.absoluteFill}>{dialog}</View>;
  return (
    <Modal
      animationType="slide"
      presentationStyle="formSheet"
      onRequestClose={onCancel}
    >
      {dialog}
    </Modal>
  );
}

function ReasonScreen({
  code,
  meta,
  move,
  to,
  offDay,
  onCancel,
  onSubmit,
}: {
  code: string;
  meta: string;
  move: "back" | "cancel" | "reopen";
  to: WorkOrderStatus;
  offDay: string | null;
  onCancel: () => void;
  onSubmit: (reason: string) => MoveResult;
}) {
  const { colors, platform } = useShell();
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const text = reasonScreenOf(move, code, to, offDay);
  const submit = () => {
    const result = onSubmit(reason);
    if (!result.ok)
      setProblem(
        "plan" in result
          ? words.planProblems[result.plan]
          : result.problem === "too_long"
            ? words.reasonLong
            : move === "cancel"
              ? words.cancelReasonBlank(code)
              : words.reasonBlank,
      );
  };
  return (
    <ReasonFrame
      title={text.title}
      act={text.act}
      tone={text.tone}
      keep={text.keep}
      dismiss={move === "cancel" ? words.close : undefined}
      onCancel={onCancel}
      onSubmit={submit}
    >
      {platform === "ios" ? null : (
        <HumText type="meta" mono color={colors.textSecondary}>
          {meta}
        </HumText>
      )}
      <HumText type="body" color={colors.textSecondary}>
        {text.intro}
      </HumText>
      <Input
        label={text.label}
        value={reason}
        onChange={setReason}
        multiline
        error={problem}
      />
    </ReasonFrame>
  );
}

const priorityChoices = priorities.map((p) => ({
  value: String(p),
  label: String(p),
}));

/**
 * The priority card (#156): the digit tile with `Priority N` and its target,
 * then, where a Planner may pick, `1 | 2 | 3 | 4`, what the pick changed and
 * `Use Priority N`. Priority is never coloured.
 */
function PriorityCard({
  card,
  onPick,
}: {
  card: PriorityCardView;
  onPick: ((priority: Priority) => void) | null;
}) {
  const { colors } = useShell();
  const { use } = card;
  return (
    <View style={styles.stack}>
      <LevelBanner
        level={String(card.priority)}
        title={card.title}
        body={card.within}
      />
      {card.rule ? (
        <HumText type="body" color={colors.textSecondary}>
          {card.rule}
        </HumText>
      ) : null}
      {onPick ? (
        <Segments
          label={words.priorityLevel}
          value={String(card.priority)}
          onChange={(p) => onPick(Number(p) as Priority)}
          choices={priorityChoices}
        />
      ) : null}
      {card.changed ? (
        <HumText type="body-large" color={colors.textPrimary}>
          {card.changed}
        </HumText>
      ) : null}
      {onPick && use ? (
        <TextButton
          label={use.label}
          align="start"
          onPress={() => onPick(use.priority)}
        />
      ) : null}
    </View>
  );
}

/**
 * Change priority (#156), built like the move-back reason screen: the card
 * and `1 | 2 | 3 | 4` on top, the reason, then the new Finish by. It saves
 * through the phone's store like every other change, signal or not.
 */
function PriorityScreen({
  data,
  order,
  events,
  onCancel,
  onSubmit,
}: {
  data: PhoneWorkOrders;
  order: WorkOrderNode;
  events: readonly WorkOrderEvent[];
  onCancel: () => void;
  onSubmit: (change: PriorityChange) => WorkOrderResult;
}) {
  const { colors } = useShell();
  const [picked, setPicked] = useState<Priority>(order.priority);
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const text = changePriorityOf(
    order,
    events,
    data.prioritySetting.targets,
    picked,
    new Date(),
    data.timeZone,
  );
  const submit = () => {
    if (picked === order.priority) return onCancel();
    const result = onSubmit({
      kind: "priority",
      from: order.priority,
      to: picked,
      reason,
    });
    if (!result.ok)
      setProblem(
        result.problem === "too_long"
          ? words.reasonLong
          : words.cancelReasonBlank(codeOf(order)),
      );
  };
  return (
    <ReasonFrame
      title={text.title}
      act={words.changePriority}
      keep={text.keep}
      onCancel={onCancel}
      onSubmit={submit}
    >
      <PriorityCard card={text.card} onPick={setPicked} />
      <Input
        label={words.reason}
        help={words.overrideNote}
        value={reason}
        onChange={setReason}
        multiline
        error={problem}
      />
      <HumText type="body" color={colors.textPrimary}>
        {text.finish}
        {text.past ? (
          <HumText type="body" color={colors.textSecondary}>
            {` ${text.past}`}
          </HumText>
        ) : null}
      </HumText>
    </ReasonFrame>
  );
}

/**
 * Assign and schedule (#157, WO rules 7 and 8; #144 Plan block, #150 Place
 * a work order): lead, other technicians, crew, a day and a shift that works
 * that day, and an optional start time. Built like the reason screens, it
 * saves through the phone's store with or without signal; the page's sync
 * pill then reads Saved on device, Queued, Synced or Needs review.
 */
function PlanScreen({
  data,
  order,
  schedule,
  onCancel,
  onSaved,
}: {
  data: PhoneWorkOrders;
  order: WorkOrderNode;
  /** Opened from a move to Scheduled: the day and shift are required (WO rule 7). */
  schedule?: "schedule" | "back";
  onCancel: () => void;
  /** False when what came after the save (the move) didn't go through. */
  onSaved: () => boolean;
}) {
  const { colors } = useShell();
  const [form, setForm] = useState<PlanForm>(() => planFormOf(order));
  const [problem, setProblem] = useState<string | null>(null);
  const set = (next: PlanForm) => {
    setForm(next);
    setProblem(null);
  };
  const { shifts, crews, people } = data.schedule;
  const leadWorkers = workerChoices(
    people,
    order.lead_id ? [order.lead_id] : [],
  );
  // Guests invited here show until the next pull brings their row (#176).
  const [invited, setInvited] = useState<SitePerson[]>([]);
  const otherWorkers = [
    ...workerChoices(people, order.assignee_ids).filter(
      (p) => p.id !== form.lead_id,
    ),
    ...contractorChoices(
      [...people, ...invited.filter((g) => !people.some((p) => p.id === g.id))],
      order.assignee_ids,
    ),
  ];
  const shiftOptions = shiftOptionsFor(
    shifts,
    form.day,
    order.scheduled_shift_id,
  );
  const dayNote = shiftDayNote(shifts, form.day, form.shift_id, {
    changedFrom: order,
  });
  const crewProblem = crewNote(crews, form.crew_id, {
    changedFrom: order.crew_id,
  });
  // Scheduled work, or work moving there, keeps a day and a shift (WO rule 7).
  const status = schedule ? "scheduled" : order.status;
  const crewErrorRef = useRef<ComponentRef<typeof View>>(null);
  const shiftErrorRef = useRef<ComponentRef<typeof View>>(null);
  const submit = () => {
    const result = planSaveResult(form, order, status, { shifts, crews });
    if ("problem" in result) {
      setProblem(words.planProblems[result.problem]);
      return;
    }
    if ("blocked" in result) {
      // The device already knows Hum would refuse it: save nothing, queue
      // nothing, and take the person to the error (product lead, #157).
      const { crew, shift } = result.blocked;
      const node = findNodeHandle(
        (crew ? crewErrorRef : shiftErrorRef).current,
      );
      if (node) AccessibilityInfo.setAccessibilityFocus(node);
      AccessibilityInfo.announceForAccessibility(
        [crew, shift].filter(Boolean).join(" "),
      );
      return;
    }
    const saved = data.plan(order.id, result.changes, status);
    if (!saved.ok)
      setProblem(
        "plan" in saved ? words.planProblems[saved.plan] : words.reasonLong,
      );
    else if (!onSaved()) setProblem(words.planProblems.needs_schedule);
  };
  return (
    <ReasonFrame
      title={
        schedule === "schedule"
          ? words.scheduleTitle(codeOf(order))
          : words.planTitle(codeOf(order))
      }
      act={schedule === "schedule" ? words.scheduleAct : words.savePlan}
      keep={words.keepPlan}
      onCancel={onCancel}
      onSubmit={submit}
    >
      {status === "scheduled" ? (
        <HumText type="body" color={colors.textSecondary}>
          {schedule === "back"
            ? words.pickDayFirst(codeOf(order))
            : words.scheduleIntro}
        </HumText>
      ) : null}
      <Choice
        label={words.lead}
        value={form.lead_id}
        placeholder={words.pickLead}
        options={[
          { value: null, label: words.noLead },
          ...leadWorkers.map((p) => ({
            value: p.id,
            label:
              p.gone && p.name !== words.noLongerHere
                ? words.withNoLongerHere(p.name)
                : p.name,
          })),
        ]}
        onChange={(lead) => set(withLead(form, lead))}
      />
      <HumText type="body" color={colors.textSecondary}>
        {words.leadHelp}
      </HumText>
      <View style={styles.field}>
        <HumText type="body" color={colors.textSecondary}>
          {words.otherTechnicians}
        </HumText>
        <View
          style={[
            styles.groupBox,
            { backgroundColor: colors.surface, borderColor: colors.hairline },
          ]}
        >
          {otherWorkers.map((p, i) => {
            const on = form.assignee_ids.includes(p.id);
            return (
              <View key={p.id}>
                {i > 0 ? (
                  <View
                    style={[
                      styles.divider,
                      { backgroundColor: colors.hairline },
                    ]}
                  />
                ) : null}
                <Press
                  label={
                    p.gone && p.name !== words.noLongerHere
                      ? words.withNoLongerHere(p.name)
                      : p.name
                  }
                  state={{ checked: on }}
                  role="checkbox"
                  onPress={() => set(toggleOther(form, p.id))}
                  style={[styles.row, styles.floorRow]}
                >
                  <HumText
                    type="body-large"
                    color={colors.textPrimary}
                    style={styles.fill}
                  >
                    {p.name}
                    {p.guest ? (
                      <HumText type="body" color={colors.textMuted}>
                        {` · ${words.guestBadge}`}
                      </HumText>
                    ) : null}
                    {p.gone && p.name !== words.noLongerHere ? (
                      <HumText type="body" color={colors.textMuted}>
                        {` · ${words.noLongerHere}`}
                      </HumText>
                    ) : null}
                  </HumText>
                  {on ? (
                    <Icon name="check" size={18} color={colors.textPrimary} />
                  ) : null}
                </Press>
              </View>
            );
          })}
        </View>
        <HumText type="body" color={colors.textSecondary}>
          {words.ownTime}
        </HumText>
        {data.inviteGuest ? (
          <GuestInvitePanel
            invite={data.inviteGuest}
            onGuest={(guest) => {
              setInvited((was) => [
                ...was,
                {
                  id: guest.id,
                  name: guest.name,
                  roles: [],
                  active: true,
                  guest: true,
                },
              ]);
              if (!form.assignee_ids.includes(guest.id))
                set(toggleOther(form, guest.id));
            }}
          />
        ) : null}
      </View>
      <Choice
        label={words.crew}
        value={form.crew_id}
        options={[
          { value: null, label: words.noCrew },
          ...crewChoices(crews, order.crew_id).map((c) => ({
            value: c.id,
            label: c.name,
          })),
        ]}
        onChange={(crew_id) => set({ ...form, crew_id })}
      />
      {crewProblem ? (
        <FieldError focusRef={crewErrorRef}>{crewProblem}</FieldError>
      ) : null}
      <View style={styles.field}>
        <HumText type="body" color={colors.textSecondary}>
          {words.day}
        </HumText>
        <View style={styles.chips}>
          {[
            ...(status === "scheduled"
              ? []
              : [{ day: "", label: words.noDay, full: words.noDay }]),
            ...dayChoices(siteToday(new Date(), data.timeZone)),
          ].map((d) => (
            <Press
              key={d.day || "none"}
              label={d.full}
              state={{ selected: form.day === d.day }}
              onPress={() => set({ ...form, day: d.day })}
              style={[
                styles.chip,
                styles.floorChip,
                {
                  borderColor:
                    form.day === d.day ? colors.textPrimary : colors.hairline,
                  backgroundColor:
                    form.day === d.day
                      ? colors.surfaceElevated
                      : colors.surface,
                },
              ]}
            >
              <HumText type="body" color={colors.textPrimary}>
                {d.label}
              </HumText>
            </Press>
          ))}
        </View>
      </View>
      <Input
        label={words.typedDay}
        value={form.day}
        onChange={(day) => set({ ...form, day })}
      />
      {form.day.trim() === "" ? null : shiftOptions.length === 0 ? (
        <HumText type="body" color={colors.textSecondary}>
          {words.noShiftsYet}
        </HumText>
      ) : (
        <Choice
          label={words.shift}
          value={form.shift_id}
          placeholder={words.pickShift}
          options={shiftOptions.map((o) => ({
            value: o.id,
            label: o.label,
            sub: o.sub,
          }))}
          onChange={(shift_id) => set({ ...form, shift_id })}
        />
      )}
      {dayNote ? (
        <FieldError focusRef={shiftErrorRef}>{dayNote}</FieldError>
      ) : null}
      {form.day.trim() === "" ? null : (
        <Input
          label={words.startTime}
          help={words.startTimeHelp}
          value={form.start}
          onChange={(start) => set({ ...form, start })}
        />
      )}
      {problem ? <FieldError>{problem}</FieldError> : null}
      <HumText type="body" color={colors.textSecondary}>
        {words.planFooter}
      </HumText>
    </ReasonFrame>
  );
}

/** `Urgency` as a radio list with each level's one-liner (WO rule 6). */
export function UrgencyList({
  value,
  error,
  onChange,
}: {
  value: Urgency | null;
  error: string | null;
  onChange: (urgency: Urgency) => void;
}) {
  const { colors } = useShell();
  return (
    <View style={styles.field}>
      <HumText type="body" color={colors.textSecondary}>
        {words.urgency}
      </HumText>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={spokenText(words.urgency)}
        style={[
          styles.groupBox,
          {
            backgroundColor: colors.surface,
            borderColor: error ? colors.redline : colors.hairline,
          },
        ]}
      >
        {urgencies.map((u, i) => (
          <View key={u}>
            {i > 0 ? (
              <View
                style={[styles.divider, { backgroundColor: colors.hairline }]}
              />
            ) : null}
            <Press
              label={`${urgencyLabels[u]}, ${urgencyLines[u]}`}
              role="radio"
              state={{ checked: u === value }}
              onPress={() => onChange(u)}
              style={styles.row}
            >
              <View style={styles.fill}>
                <HumText type="body-large" color={colors.textPrimary}>
                  {urgencyLabels[u]}
                </HumText>
                <HumText type="body" color={colors.textSecondary}>
                  {urgencyLines[u]}
                </HumText>
              </View>
              {u === value ? (
                <Icon name="check" size={16} color={colors.textPrimary} />
              ) : null}
            </Press>
          </View>
        ))}
      </View>
      {error ? (
        <HumText type="body" color={colors.redlineText}>
          {error}
        </HumText>
      ) : null}
    </View>
  );
}

function WorkOrderForm({
  data,
  order,
  source,
  checklistFollowUp,
  onCancel,
  onSaved,
}: {
  data: PhoneWorkOrders;
  order: WorkOrderNode | null;
  source?: WorkOrderNode;
  checklistFollowUp?: ChecklistFollowUp;
  onCancel: () => void;
  onSaved: (id: string) => void;
}) {
  const { colors, platform } = useShell();
  const topInset = useTopInset();
  const bottomInset = useBottomInset();
  const ios = platform === "ios";
  const editing = order !== null;
  const [draft, setDraft] = useState<WorkOrderDraft>(() =>
    order
      ? draftOf(order)
      : emptyDraft(
          source && {
            on: source.asset_id ? "asset" : "location",
            asset_id: source.asset_id,
            location_id: source.location_id,
            ...(checklistFollowUp && {
              work_type: checklistFollowUp.work_type,
              title: checklistFollowUp.title,
              description: checklistFollowUp.description,
            }),
          },
        ),
  );
  const [tried, setTried] = useState(false);
  const set = (patch: Partial<WorkOrderDraft>) =>
    setDraft((was) => ({ ...was, ...patch }));
  const asset =
    draft.on === "asset"
      ? data.assets.find((a) => a.id === draft.asset_id)
      : undefined;
  const preview = editing
    ? null
    : newPriorityOf(
        data.prioritySetting,
        asset?.criticality ?? null,
        draft.urgency,
        draft.priority,
      );
  const given = preview?.given ?? null;
  const problems = tried ? draftProblems(draft, editing, given) : {};
  const subs = subTypesFor(data.subTypes, draft.work_type);
  const save = () => {
    setTried(true);
    if (Object.keys(draftProblems(draft, editing, given)).length > 0) return;
    if (order) {
      const result = data.edit(order.id, draftChanges(draft, order));
      if (result.ok) onSaved(order.id);
      return;
    }
    const fallback =
      checklistFollowUp?.asset_id && !asset
        ? [
            {
              id: checklistFollowUp.asset_id,
              location_id: checklistFollowUp.location_id,
            },
          ]
        : data.assets;
    const input = newWorkOrderOf(draft, fallback);
    if (!input || given === null) return;
    const override = draftOverride(draft, given);
    const result = data.create(
      checklistFollowUp
        ? {
            ...input,
            follow_up_of: checklistFollowUp.follow_up_of,
            follow_up_step_id: checklistFollowUp.follow_up_step_id,
          }
        : source
          ? { ...input, follow_up_of: source.id }
          : input,
      override && {
        from: given,
        to: override.priority,
        reason: override.reason,
      },
    );
    if (result.ok) onSaved(result.id);
  };
  const title = order
    ? words.editTitle(codeOf(order))
    : source
      ? words.followUpTitle
      : words.newTitle;
  const act = editing
    ? words.save
    : source
      ? words.raiseFollowUp
      : words.create;
  return (
    <Modal
      animationType="slide"
      presentationStyle={ios ? "formSheet" : "fullScreen"}
      onRequestClose={onCancel}
    >
      <KeyboardAvoidingView
        behavior="padding"
        style={[
          styles.fill,
          {
            backgroundColor: colors.canvas,
            paddingTop: ios ? spacing.md : topInset,
          },
        ]}
      >
        <View style={styles.nav}>
          <SheetDismiss
            cancel={words.cancel}
            close={words.close}
            onPress={onCancel}
          />
          <HumText
            type="title-section"
            color={colors.textPrimary}
            accessibilityRole="header"
            style={[styles.fill, ios && styles.centred]}
          >
            {title}
          </HumText>
          <BarButton label={act} strong align="end" onPress={save} />
        </View>
        <ScrollView
          contentContainerStyle={[
            styles.body,
            { paddingBottom: bottomInset + spacing["3xl"] },
          ]}
          keyboardShouldPersistTaps="handled"
        >
          {source ? (
            <>
              <HumText type="body" color={colors.textPrimary}>
                {words.followUpOf(codeOf(source), source.title)}
              </HumText>
              {source.asset_id && source.asset_id === draft.asset_id ? (
                <HumText type="body" color={colors.textSecondary}>
                  {words.followUpAsset(codeOf(source))}
                </HumText>
              ) : null}
              <HumText type="body" color={colors.textSecondary}>
                {words.followUpLinks}
              </HumText>
            </>
          ) : null}
          {editing || checklistFollowUp ? null : (
            <>
              <HumText type="body" color={colors.textSecondary}>
                {words.workIsOn}
              </HumText>
              <Segments
                label={words.workIsOn}
                value={draft.on}
                onChange={(on) => set({ on })}
                choices={[
                  { value: "asset", label: words.anAsset },
                  { value: "location", label: words.aLocation },
                ]}
              />
              {draft.on === "asset" ? (
                <Choice
                  label={words.asset}
                  value={draft.asset_id}
                  placeholder={words.chooseAsset}
                  error={problems.place ? words.pickAsset : null}
                  options={data.assets
                    .filter((a) => a.state !== "retired")
                    .map((a) => ({
                      value: a.id,
                      label: a.name,
                      sub: a.code ?? undefined,
                    }))}
                  onChange={(asset_id) => set({ asset_id })}
                />
              ) : (
                <>
                  <HumText type="body" color={colors.textSecondary}>
                    {words.locationNote}
                  </HumText>
                  <Choice
                    label={words.location}
                    value={draft.location_id}
                    placeholder={words.chooseLocation}
                    error={problems.place ? words.pickLocation : null}
                    options={data.places.map((p) => ({
                      value: p.id,
                      label: p.name,
                      sub: p.path || undefined,
                    }))}
                    onChange={(location_id) => set({ location_id })}
                  />
                </>
              )}
            </>
          )}
          {checklistFollowUp ? (
            <HumText type="body" color={colors.textSecondary}>
              {workTypeLabels[checklistFollowUp.work_type]} ·{" "}
              {checklistFollowUp.line}
            </HumText>
          ) : (
            <Choice
              label={words.workType}
              value={draft.work_type}
              options={workTypes.map((t) => ({
                value: t,
                label: workTypeLabels[t],
              }))}
              onChange={(t) =>
                setDraft((was) => withWorkType(was, t, data.subTypes))
              }
            />
          )}
          {subs.length > 0 ? (
            <Choice
              label={words.subType}
              value={draft.sub_type_id}
              options={[
                { value: null, label: words.noSubType },
                ...subs.map((s) => ({ value: s.id, label: s.name })),
              ]}
              onChange={(sub_type_id) => set({ sub_type_id })}
            />
          ) : null}
          <Input
            label={words.title}
            value={draft.title}
            onChange={(title) => set({ title })}
            error={
              problems.title ? words.problems[`title_${problems.title}`] : null
            }
          />
          <Input
            label={words.hoursLabel}
            help={words.hoursHelp}
            value={draft.hours}
            keyboard="decimal-pad"
            onChange={(hours) => set({ hours })}
            error={
              problems.hours ? words.problems.estimated_hours_not_hours : null
            }
          />
          {editing ? null : (
            <UrgencyList
              value={draft.urgency}
              error={problems.urgency ? words.pickUrgency : null}
              onChange={(urgency) => set({ urgency })}
            />
          )}
          {preview ? (
            <PriorityCard
              card={preview.card}
              onPick={
                data.may("overridePriority")
                  ? (priority) => set({ priority })
                  : null
              }
            />
          ) : null}
          {preview?.card.changed ? (
            <Input
              label={words.reason}
              help={words.overrideNote}
              value={draft.priority_reason}
              multiline
              onChange={(priority_reason) => set({ priority_reason })}
              error={
                problems.priority_reason
                  ? words.problems[`reason_${problems.priority_reason}`]
                  : null
              }
            />
          ) : null}
          <Input
            label={words.problemOptional}
            value={draft.description}
            multiline
            onChange={(description) => set({ description })}
            error={
              problems.description ? words.problems.description_too_long : null
            }
          />
          <HumText type="body" color={colors.textSecondary}>
            {editing ? words.editFooter : words.formFooter}
          </HumText>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function PhoneWorkOrderDowntime({
  data,
  asset,
  order,
  onOpenOrder,
}: {
  data: PhoneWorkOrders;
  asset: WorkAssetRef;
  order: WorkOrderNode | undefined;
  onOpenOrder: (id: string) => void;
}) {
  const mayRecord =
    asset.state !== "retired" &&
    !!order &&
    mayRecordDowntimeOn(data.roles, order, data.personId, data.schedule.crews);
  if (!asset.downtime && !mayRecord) return null;
  return (
    <Group
      title={t(
        "mobile.work-orders.WorkOrdersScreen.PhoneWorkOrderDowntime.title",
      )}
    >
      <AssetDowntimePanel
        asset={asset}
        interval={asset.downtime}
        timeZone={data.timeZone}
        orderId={order?.id}
        mayRecord={mayRecord}
        mayCorrect={
          asset.state !== "retired" && data.may("correctAssetDowntime")
        }
        actions={data.downtime}
        onOpenOrder={onOpenOrder}
      />
    </Group>
  );
}

function WorkAssetPlate({
  data,
  assetId,
  children,
}: {
  data: PhoneWorkOrders;
  assetId: string | null;
  children: ReactNode;
}) {
  const asset = assetId ? data.assets.find((a) => a.id === assetId) : null;
  if (!asset) return children;
  return (
    <View style={styles.assetPlate}>
      <AssetPicture
        assetId={asset.id}
        name={asset.name}
        mainPhoto={asset.main_photo}
        type={data.assetTypes.find((t) => t.id === asset.asset_type_id) ?? null}
        slot="work"
        openable
      />
      {children}
    </View>
  );
}

export function PhoneAssetDowntime({
  data,
  assetId,
  onOpenOrder,
}: {
  data: PhoneWorkOrders;
  assetId: string;
  onOpenOrder: (id: string) => void;
}) {
  const asset = data.assets.find((a) => a.id === assetId);
  if (!asset) return null;
  const stopped = asset.downtime?.restarted_at === null;
  const linked = stopped
    ? data.orders.filter((w) => w.id === asset.downtime?.work_order_id)
    : data.orders.filter(
        (w) =>
          asset.state !== "retired" &&
          w.asset_id === asset.id &&
          !isLocked(w.status) &&
          mayRecordDowntimeOn(
            data.roles,
            w,
            data.personId,
            data.schedule.crews,
          ),
      );
  return (
    <>
      <PhoneWorkOrderDowntime
        key={assetId}
        data={data}
        asset={asset}
        order={linked.length === 1 ? linked[0] : undefined}
        onOpenOrder={onOpenOrder}
      />
      {linked.length > 1 ? (
        <Group
          title={t(
            "mobile.work-orders.WorkOrdersScreen.PhoneAssetDowntime.title",
          )}
        >
          {linked.map((order) => (
            <TextButton
              key={order.id}
              label={`${codeOf(order)} · ${order.title}`}
              onPress={() => onOpenOrder(order.id)}
              align="start"
            />
          ))}
        </Group>
      ) : null}
    </>
  );
}

export function AssetWorkSection({
  open,
  history,
  childAssets,
  reasonOf,
  onOpen,
}: {
  open: readonly WorkOrderNode[];
  history: readonly WorkOrderNode[];
  childAssets: number;
  /** A Cancelled work order's reason, shown in quotes (#144-14). */
  reasonOf: (id: string) => string | null;
  onOpen: (id: string) => void;
}) {
  const { colors, platform } = useShell();
  const rows = (list: readonly WorkOrderNode[]) =>
    list.map((w) => {
      const cancelled = w.status === "cancelled";
      const reason = cancelled ? reasonOf(w.id) : null;
      return (
        <Press
          key={w.id}
          label={[codeOf(w), w.title, reason].filter(Boolean).join(", ")}
          onPress={() => onOpen(w.id)}
          style={[styles.row, styles.assetRow]}
        >
          <View style={styles.fill}>
            <HumText
              type="meta"
              mono
              color={cancelled ? colors.textMuted : colors.textSecondary}
            >
              {unbroken(codeOf(w))}
            </HumText>
            <HumText
              type="body-large"
              color={cancelled ? colors.textMuted : colors.textPrimary}
            >
              {unbroken(w.title)}
            </HumText>
            <HumText type="body" color={colors.textSecondary}>
              {isLocked(w.status)
                ? workTypeLabels[w.work_type]
                : `${workTypeLabels[w.work_type]} · ${words.priority(w.priority)}`}
            </HumText>
            {reason ? (
              <HumText type="body" color={colors.textMuted}>
                {words.quoted(reason)}
              </HumText>
            ) : null}
          </View>
          <StatusChip status={w.status} />
        </Press>
      );
    });
  const look = assetWorkLook({ open, history });
  if (look.kind === "empty")
    return (
      <View style={[styles.assetWork, platform === "ios" && styles.inset]}>
        <Empty text={words.noAssetWork} />
      </View>
    );
  const note =
    childAssets > 0 ? words.includesChildren(childAssets) : undefined;
  return (
    <View style={[styles.assetWork, platform === "ios" && styles.inset]}>
      <Section title={words.openWork} count={look.open.length} foot={note}>
        {look.open.length > 0 ? (
          rows(look.open)
        ) : (
          <Empty text={words.noOpenWork} />
        )}
      </Section>
      <Section
        title={words.workHistory}
        count={look.history.length}
        foot={note}
      >
        {look.history.length > 0 ? (
          rows(look.history)
        ) : (
          <Empty text={words.noWorkHistory} />
        )}
      </Section>
    </View>
  );
}

function Empty({ text }: { text: string }) {
  const { colors } = useShell();
  return (
    <View style={[styles.row, styles.assetRow]}>
      <HumText type="body" color={colors.textSecondary}>
        {text}
      </HumText>
    </View>
  );
}

function Group({
  title,
  note,
  children,
}: {
  title?: string;
  note?: string | null;
  children: ReactNode;
}) {
  const { colors } = useShell();
  const items = Children.toArray(children).filter(isValidElement);
  return (
    <View style={styles.group}>
      {title ? (
        <HumText
          type="body"
          color={colors.textSecondary}
          accessibilityRole="header"
        >
          {title}
        </HumText>
      ) : null}
      {note ? (
        <HumText type="meta" color={colors.textMuted}>
          {note}
        </HumText>
      ) : null}
      <View
        style={[
          styles.groupBox,
          { backgroundColor: colors.surface, borderColor: colors.hairline },
        ]}
      >
        {items.map((child, i) => (
          <View key={child.key}>
            {i > 0 ? (
              <View
                style={[styles.divider, { backgroundColor: colors.hairline }]}
              />
            ) : null}
            {child}
          </View>
        ))}
      </View>
    </View>
  );
}

function Warning({
  type,
  children,
}: {
  type: "body" | "body-large";
  children: string;
}) {
  const { colors } = useShell();
  return (
    <View style={styles.warning}>
      <Icon name="warning" size={14} color={colors.amberText} />
      <HumText type={type} color={colors.amberText} style={styles.shrink}>
        {children}
      </HumText>
    </View>
  );
}

function FieldError({
  children,
  focusRef,
}: {
  children: string;
  focusRef?: RefObject<ComponentRef<typeof View> | null>;
}) {
  const { colors } = useShell();
  return (
    <View
      ref={focusRef}
      style={styles.warning}
      accessible
      accessibilityLabel={spokenText(children)}
    >
      <Icon name="alert" size={14} color={colors.redlineText} />
      <HumText type="body" color={colors.redlineText} style={styles.shrink}>
        {children}
      </HumText>
    </View>
  );
}

function PlanMetaLine({
  meta,
  large = false,
}: {
  meta: PlanMeta | null;
  large?: boolean;
}) {
  const { colors } = useShell();
  if (meta === null) return null;
  const text = meta.text ? (
    <HumText type="body" color={colors.textSecondary}>
      {meta.needsDayAndShift && !large ? `· ${meta.text}` : meta.text}
    </HumText>
  ) : null;
  if (!meta.needsDayAndShift) return text;
  return (
    <View style={large ? styles.metaStack : styles.metaRow}>
      <Warning type="body">{NEEDS_DAY_AND_SHIFT}</Warning>
      {text}
    </View>
  );
}

function Fact({
  label,
  value,
  parts,
  spoken,
  sub,
  warn = false,
  agentSet,
}: {
  label: string;
  value: string;
  /** Separate values in one fact: spoken apart, stacked at large text (#502). */
  parts?: readonly string[];
  /** The whole fact as one screen-reader stop, with no `·` or dash (#502). */
  spoken?: string;
  sub?: string | null;
  warn?: boolean;
  /**
   * `Proposed by Plant Copilot · confirmed by Priya Nair` for a value an
   * agent set (#572), or `Written by … under grant · 09:12` (#573).
   */
  agentSet?: readonly ProvenanceText[] | undefined;
}) {
  const { colors } = useShell();
  return (
    <View
      style={styles.row}
      accessible={spoken !== undefined}
      accessibilityLabel={spokenText(spoken)}
    >
      <View style={styles.fill}>
        <HumText type="body" color={colors.textSecondary}>
          {label}
        </HumText>
        {warn ? (
          <Warning type="body-large">{value}</Warning>
        ) : parts ? (
          <MetaLine
            parts={parts}
            type="body-large"
            color={colors.textPrimary}
          />
        ) : (
          <HumText type="body-large" color={colors.textPrimary}>
            {value}
          </HumText>
        )}
        {sub ? (
          <HumText type="meta" color={colors.textSecondary}>
            {sub}
          </HumText>
        ) : null}
        <ProvenanceLines lines={agentSet} />
      </View>
    </View>
  );
}

/**
 * `Invite a contractor as a guest` in Assign people (#152): name, email and
 * a required end date, then Copy invite link (opens the Share sheet). Online only; the guest is
 * ticked as another person on the work at once.
 */
function GuestInvitePanel({
  invite,
  onGuest,
}: {
  invite: NonNullable<PhoneWorkOrders["inviteGuest"]>;
  onGuest: (guest: SiteGuest) => void;
}) {
  const { colors } = useShell();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<InviteGuestRequest>({
    name: "",
    email: "",
    ends_on: "",
  });
  const [tried, setTried] = useState(false);
  const [sending, setSending] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  // With the site's mail on, Hum emails the invite itself (#413, #759).
  const [emailing, setEmailing] = useState<string | null>(null);
  const [shared, setShared] = useState(false);
  const problem = tried ? guestFormProblem(form, invite.today) : null;

  if (!open)
    return (
      <View style={styles.field}>
        <TextButton
          label={`+ ${words.inviteGuest}`}
          align="start"
          onPress={() => setOpen(true)}
        />
        <HumText type="body" color={colors.textSecondary}>
          {words.inviteGuestHelp}
        </HumText>
      </View>
    );
  const send = async () => {
    setTried(true);
    if (guestFormProblem(form, invite.today) || sending) return;
    setSending(true);
    const outcome = await invite.invite(form);
    setSending(false);
    setNote(outcome.note);
    if (outcome.kind === "invited") {
      setUrl(outcome.url);
      setEmailing(outcome.emailing);
      onGuest(outcome.guest);
    } else if (outcome.kind === "existing") onGuest(outcome.guest);
  };
  return (
    <View style={styles.field}>
      <HumText type="body" color={colors.textSecondary}>
        {words.inviteGuestHelp}
      </HumText>
      {url ? (
        <>
          {emailing ? (
            <HumText type="body" color={colors.textSecondary}>
              {emailing}
            </HumText>
          ) : null}
          {/* With mail on Hum sends the invite, so the link is a backup: the
              outline (Ink, #759). Both open the Share sheet (DESIGN.md L470). */}
          {emailing ? (
            <OutlineButton
              label={shared ? words.guestInviteShared : words.copyGuestInvite}
              icon="share"
              onPress={() => void invite.share(url).then(setShared)}
            />
          ) : (
            <PrimaryButton
              label={shared ? words.guestInviteShared : words.copyGuestInvite}
              gloved
              onPress={() => void invite.share(url).then(setShared)}
            />
          )}
        </>
      ) : (
        <>
          <Input
            label={words.guestName}
            value={form.name}
            onChange={(name) => setForm({ ...form, name })}
          />
          <Input
            label={words.guestEmail}
            keyboard="email-address"
            value={form.email}
            onChange={(email) => setForm({ ...form, email })}
          />
          <GuestEndDate
            today={invite.today}
            value={form.ends_on}
            onChange={(ends_on) => setForm({ ...form, ends_on })}
          />
          {problem ? (
            <HumText type="body" color={colors.redlineText}>
              {problem}
            </HumText>
          ) : null}
          <PrimaryButton
            label={words.sendGuestInvite}
            gloved
            loading={sending}
            onPress={() => void send()}
          />
        </>
      )}
      {note ? (
        <HumText type="body" color={colors.textSecondary}>
          {note}
        </HumText>
      ) : null}
    </View>
  );
}

export function Input({
  label,
  help,
  error,
  invalid,
  value,
  onChange,
  multiline,
  keyboard,
  editable,
  placeholder,
  inputRef,
  preserveCase = false,
}: {
  label: string;
  help?: string;
  error?: string | null;
  /** Red border only, for a pair of fields that share one error beneath. */
  invalid?: boolean;
  value: string;
  onChange: (text: string) => void;
  multiline?: boolean;
  keyboard?: "decimal-pad" | "number-pad" | "email-address";
  editable?: boolean;
  placeholder?: string;
  inputRef?: React.Ref<import("react-native").TextInputInstance>;
  preserveCase?: boolean;
}) {
  const { colors } = useShell();
  return (
    <View style={styles.field}>
      <HumText type="body" color={colors.textSecondary}>
        {label}
      </HumText>
      <TextInput
        ref={inputRef}
        accessibilityLabel={spokenText(label)}
        value={value}
        editable={editable}
        onChangeText={onChange}
        multiline={multiline}
        keyboardType={keyboard}
        autoCapitalize={
          preserveCase || keyboard === "email-address" ? "none" : undefined
        }
        autoCorrect={
          preserveCase || keyboard === "email-address" ? false : undefined
        }
        placeholder={placeholder}
        placeholderTextColor={placeholder ? colors.textMuted : undefined}
        selectionColor={colors.focus}
        style={[
          styles.input,
          multiline && styles.multiline,
          {
            color: colors.textPrimary,
            backgroundColor: colors.surface,
            borderColor: error || invalid ? colors.redline : colors.hairline,
          },
        ]}
      />
      {error ? (
        <HumText type="body" color={colors.redlineText}>
          {error}
        </HumText>
      ) : help ? (
        <HumText type="body" color={colors.textSecondary}>
          {help}
        </HumText>
      ) : null}
    </View>
  );
}

export function Choice<T extends string | null>({
  label,
  value,
  placeholder,
  error,
  options,
  onChange,
  disabled,
}: {
  label: string;
  value: T;
  placeholder?: string;
  error?: string | null;
  options: readonly { value: T; label: string; sub?: string }[];
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  const { colors, platform } = useShell();
  const ios = platform === "ios";
  const [open, setOpen] = useState(false);
  const chosen = options.find((o) => o.value === value);
  return (
    <View style={styles.field}>
      <HumText type="body" color={colors.textSecondary}>
        {label}
      </HumText>
      <Press
        label={`${label}: ${chosen?.label ?? placeholder ?? ""}`}
        state={{ disabled }}
        onPress={disabled ? undefined : () => setOpen(!open)}
        style={[
          styles.input,
          styles.inline,
          !ios && styles.outlined,
          {
            backgroundColor: colors.surface,
            borderColor: error
              ? colors.redline
              : ios
                ? colors.hairline
                : colors.hairlineStrong,
          },
        ]}
      >
        <View style={styles.fill}>
          <HumText
            type="body-large"
            color={chosen ? colors.textPrimary : colors.textMuted}
          >
            {chosen?.label ?? placeholder ?? ""}
          </HumText>
          {chosen?.sub ? (
            <HumText type="meta" mono color={colors.textSecondary}>
              {chosen.sub}
            </HumText>
          ) : null}
        </View>
        <Icon
          name={ios ? "chevron-up-down" : "chevron-down"}
          size={18}
          color={colors.textSecondary}
        />
      </Press>
      {error ? (
        <HumText type="body" color={colors.redlineText}>
          {error}
        </HumText>
      ) : null}
      {open && !disabled ? (
        <View
          style={[
            styles.groupBox,
            { backgroundColor: colors.surface, borderColor: colors.hairline },
          ]}
        >
          {options.map((o, i) => (
            <View key={o.value ?? "none"}>
              {i > 0 ? (
                <View
                  style={[styles.divider, { backgroundColor: colors.hairline }]}
                />
              ) : null}
              <Press
                label={o.label}
                state={{ selected: o.value === value }}
                onPress={() => {
                  onChange(o.value);
                  setOpen(false);
                }}
                style={styles.row}
              >
                <View style={styles.fill}>
                  <HumText type="body-large" color={colors.textPrimary}>
                    {o.label}
                  </HumText>
                  {o.sub ? (
                    <HumText type="meta" mono color={colors.textSecondary}>
                      {o.sub}
                    </HumText>
                  ) : null}
                </View>
                {o.value === value ? (
                  <Icon name="check" size={16} color={colors.textPrimary} />
                ) : null}
              </Press>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  unplanned: {
    alignSelf: "flex-start",
    borderWidth: 1,
    borderStyle: "dashed",
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
  },
  assetPlate: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  fill: { flex: 1 },
  shrink: { flexShrink: 1 },
  stack: { gap: spacing.md },
  strong: { fontWeight: "600" },
  centred: { textAlign: "center" },
  nav: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 48,
    paddingHorizontal: screenMargin,
    paddingBottom: spacing.sm,
  },
  sheetHead: { paddingHorizontal: screenMargin },
  body: { padding: screenMargin, gap: spacing.lg },
  titleBlock: { gap: spacing.unit },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  // Gloved floor controls (#150): 50pt.
  floorRow: { minHeight: 50 },
  floorChip: { minHeight: 50 },
  chip: {
    minHeight: 36,
    paddingHorizontal: spacing.md,
    justifyContent: "center",
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
  },
  empty: {
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing["3xl"],
  },
  group: { gap: spacing.sm },
  groupBox: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    overflow: "hidden",
  },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: spacing.md },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 56,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  assetRow: { paddingHorizontal: spacing.lg },
  rowEnd: { alignItems: "flex-end", gap: spacing.unit },
  // The upload line sits under the meta line, so the title keeps the row's width (#282).
  syncLine: { alignSelf: "flex-start", marginTop: spacing.unit },
  rowStacked: { flexDirection: "column", alignItems: "stretch" },
  rowEndStacked: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.sm,
  },
  warning: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexShrink: 1,
  },
  metaStack: {
    alignItems: "flex-start",
    gap: spacing.unit,
  },
  metaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.sm,
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    minHeight: 22,
    paddingHorizontal: spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.status,
  },
  card: {
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  refused: { gap: spacing.sm, padding: spacing.md, borderRadius: radius.lg },
  refusedTitle: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  refusedActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: spacing.lg,
  },
  statusRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  readinessRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.sm,
  },
  history: { gap: spacing.sm },
  historyBox: { padding: spacing.md },
  // The lift draws its own ring (`--lift-shadow`), so no hairline.
  lifted: { borderWidth: 0 },
  historyRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: spacing.sm,
  },
  dotSlot: { width: 10, alignItems: "center" },
  stepDetail: {
    flexGrow: 1,
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: spacing.sm,
  },
  assetWork: { gap: spacing.md },
  inset: { marginHorizontal: screenMargin },
  clipDetail: { overflow: "hidden" },
  footer: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  footerStacked: { flexDirection: "column", alignItems: "stretch" },
  scrim: { flex: 1, backgroundColor: shadows.scrim },
  sheet: {
    gap: spacing.md,
    paddingHorizontal: screenMargin,
    paddingTop: spacing.md,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
  },
  sheetBar: { flexDirection: "row", minHeight: 44 },
  sheetRows: { flexGrow: 1, flexShrink: 1 },
  handle: {
    alignSelf: "center",
    width: 32,
    height: 4,
    borderRadius: radius.pill,
  },
  field: { gap: spacing.unit },
  inline: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  input: {
    minHeight: 44,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    fontSize: 17,
  },
  multiline: { minHeight: 88, textAlignVertical: "top" },
  outlined: { minHeight: 56, borderWidth: 1 },
});
