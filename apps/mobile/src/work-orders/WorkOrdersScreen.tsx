import { t } from "@hum/i18n/mobile";
import {
  type Action,
  type AssetDowntime,
  assetWorkScope,
  awaitsSubmitAgain,
  type ChecklistFollowUp,
  type CloseOut,
  type CriticalityAnswers,
  calculatedLabourText,
  creditedWords,
  type DraftEdits,
  type DraftProblems,
  dayAndShift,
  directPurchaseCopy,
  draftChanges,
  draftOf,
  draftOverride,
  draftProblems,
  emptyDraft,
  type HoldReason,
  hasUnmetChecks,
  type InviteGuestRequest,
  isAssignedTo,
  isLocked,
  labourCopy,
  type MainPhoto,
  madeFromPm,
  mayAddOtherCostOn,
  mayAnswerFinding,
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
  type PartKitCommand,
  type PlanChanges,
  type PmRow,
  type Priority,
  type PriorityChange,
  type PrioritySetting,
  partsPanelKey,
  priorities,
  type ReadinessCheckName,
  type ReadinessCommand,
  type ReservationClient,
  type ReservationSource,
  type Role,
  readinessCheckLabels,
  readinessStateWords,
  type ShortagePurchase,
  type SiteGuest,
  type SitePerson,
  siteClock,
  siteDayTime,
  siteToday,
  spokenText,
  startMoveNotice,
  startReadiness,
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
  workOrderStatusLabels,
  workTypeLabels,
  workTypeLine,
  workTypes,
} from "@hum/session";
import {
  iconSize,
  nativeType,
  phoneSizes,
  phoneType,
  radius,
  spacing,
  workOrderStatusIcon,
} from "@hum/tokens";
import {
  Children,
  type ComponentProps,
  type ComponentRef,
  Fragment,
  isValidElement,
  type ReactNode,
  type Ref,
  type RefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AccessibilityInfo,
  Alert,
  findNodeHandle,
  type HostInstance,
  Keyboard,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { provenanceByFact } from "../agent-proposals/model.ts";
import { ProvenanceLines } from "../agent-proposals/Provenance";
import type { PhoneProposals } from "../agent-proposals/phone.ts";
import {
  useWorkOrderProposals,
  WorkOrderProposals,
} from "../agent-proposals/WorkOrderProposals";
import { WordsBy } from "../agents/WordsBy";
import type { AskParts } from "../ask/AskHum";
import { type AskReview, askOrderDraft } from "../ask/session.ts";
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
} from "../assets/DowntimePanel";
import type { PhoneStop } from "../assets/downtime.ts";
import { StopsSection } from "../assets/Stops";
import { stopRights } from "../assets/stops.ts";
import { timeText } from "../audit/model.ts";
import {
  ActivityPanel,
  type AuditAccess,
  activityTabLabel,
  useRecordActivity,
} from "../audit/ui";
import { fieldBox, fieldPadding } from "../auth/look.ts";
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
import { pmCopy } from "../pms/copy.ts";
import { orderProvenance } from "../pms/meter-page.ts";
import { Layer } from "../pms/PmPages";
import { useProblemFocus } from "../pms/problem-focus.ts";
import { routeCopy } from "../pms/route-copy.ts";
import { orderFlag } from "../pms/state-controls.ts";
import { choiceLook, dottedText } from "../primitives.ts";
import { raisedByLine } from "../requests/model.ts";
import { RequestPhotos } from "../requests/RequestPhotos";
import { ActionButton } from "../shell/action-button";
import { goBack, useBack } from "../shell/back-handler.ts";
import { ActivityLink, BarPrimary, PinnedAction } from "../shell/bar-actions";
import { SheetScrollView } from "../shell/DetentSheet";
import { useBottomInset, useTopInset } from "../shell/frame";
import { Icon, type IconName } from "../shell/icons";
import { KeyboardRoom } from "../shell/keyboard-room";
import {
  largeTextScale,
  pinnedAction,
  recordTextMaxScale,
  screenMargin,
  sheetLayout,
  wholeWordScale,
} from "../shell/layout.ts";
import { barPress } from "../shell/parts-bar.ts";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import { pinnedBar } from "../shell/pinned-bar-surface.ts";
import { ChosenMark } from "../shell/SiteSheet";
import { SheetCard, SheetScrim, useSheetMotion } from "../shell/sheet-motion";
import {
  HumText,
  LargeTitle,
  Press,
  RecordTag,
  useShell,
  useShellStatus,
} from "../shell/ui";
import { LayerWindow, Modal, WindowCoverage } from "../shell/window";
import { useWindowLeave } from "../shell/window-leave.ts";
import {
  useFormChanged,
  useLeaveForm,
  useSentDraft,
} from "../sites/leave-form.ts";
import {
  BarButton,
  ScreenBar,
  SheetDismiss,
  SheetHeader,
  useArrivalFocus,
} from "../sites/ui";
import { AddOtherCostSheet, type PhoneOtherCost } from "./AddOtherCostSheet";
import { AssignBinCount } from "./AssignBinCount";
import { Attachments, type PhoneMedia } from "./Attachments";
import {
  type ApprovalMoment,
  approvalLeadNoteOf,
  approvalNote,
  approvalSpoken,
  approvalStateOf,
  approvalStopOf,
  recordApprovalCheckOf,
} from "./approval.ts";
import { Panel, StatusLine } from "./blocks";
import { ChecklistSection, type PhoneChecklist } from "./ChecklistSection";
import {
  CloseOutAiProposal,
  CloseOutBlock,
  CloseOutReview,
  CloseOutSheet,
  ConfirmForScreen,
  closeOutViewFor,
  DraftRefusedCard,
  type PhoneCloseOut,
  type TypedReason,
} from "./CloseOutSheet";
import { followUpProblem } from "./checklist.ts";
import {
  attemptOf,
  closeOutSourceOf,
  draftDecisionOf,
  standInNeedsFollowUpOmission,
} from "./close-out-draft-model.ts";
import {
  closeOutRoleOf,
  listsPartMovements,
  type WaitingFor,
} from "./close-out-model.ts";
import { type CloseOutRead, useCloseOutRead } from "./close-out-read.ts";
import {
  checklistCopy,
  closeOutCopy,
  recordPageCopy as recordCopy,
  workOrderCopy as words,
} from "./copy.ts";
import { EstimatedCostSheet, type PhoneEstimate } from "./EstimatedCostSheet";
import { sameEstimateEditor } from "./estimated-cost.ts";
import { GuestBinCount } from "./GuestBinCount";
import { type GuestInviteOutcome, guestFormProblem } from "./guest-invite.ts";
import { TimeStrip } from "./HoldPanel";
import {
  ManualTimeSheet,
  PhoneHoldPanel,
  PhoneHoldUndoBar,
  PutOnHoldSheet,
  StopTimerSheet,
} from "./HoldSection";
import {
  formatPhoneDuration,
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
import { lockedWhen } from "./imported-days.ts";
import { siteDayText } from "./list.ts";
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
  moveMetaOf,
  moveRows,
  newPriorityOf,
  newWorkOrderOf,
  type PhoneSchedule,
  type PlanForm,
  type PlanMeta,
  type PriorityCard as PriorityCardView,
  pageActions,
  placeOf,
  planFormOf,
  planMeta,
  planSaveResult,
  planViewOf,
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
import { usePickListArrival } from "./pick-list-arrival.ts";
import { ReadinessPanel } from "./ReadinessPanel";
import { RecordBar, useRecordBarFit } from "./RecordBar";
import {
  CancelledCard,
  MachinePanel,
  NextStepCard,
  PlaceRow,
  RecordFacts,
  RecordTitle,
  SyncLine,
} from "./RecordTop";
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
  addedLinesOf,
  checkIcon,
  checkLinesOf,
  hasStarted,
  readinessHeading,
} from "./readiness-lines.ts";
import {
  type BarPrimary as BarPrimaryKind,
  type BarSecondary,
  backLabelOf,
  firstUnrecordedStep,
  leadStateOf,
  nextStepSentence,
  type PagePart,
  pageOrder,
  pinnedAt,
  recordBarOf,
} from "./record-page.ts";
import { recordFactsOf, statusNoteOf } from "./record-view.ts";
import { routeRunCopy } from "./route-copy.ts";
import { nextCheckpoint } from "./route-run.ts";
import {
  assetText,
  type CheckpointAsset,
  runActionOf,
} from "./route-run-view.ts";
import { useSimilarFixes } from "./SimilarFixes";
import { ReadinessPreview, StatusChip } from "./StatusChip";
import type { fixSync, similarReader } from "./similar-fixes.ts";
import type { Summaries } from "./similar-summary.ts";
import { FieldLabel, StepButton, StepInput, StepNote } from "./step-blocks";
import type {
  CrewTime,
  DraftIdentity,
  EditResult,
  HoldResult,
  MoveResult,
  PhoneTimeEntry,
  PlanResult,
  TimeResult,
  WorkOrderNode,
  WorkOrderResult,
} from "./store.ts";
import { promptTodayStart, todayStartChanged } from "./TodayStart";
import type { StartResult, StopResult, TimerStop, TodayList } from "./today.ts";
import { prepareUndoReveal } from "./undo-visibility.ts";
import { useRejectionSight } from "./useRejectionSight";
import {
  useWorkIndex,
  WorkIndexSheet,
  type WorkStop,
  type WorkTarget,
} from "./WorkIndex";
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
  seenRejection?: ((order: string, approval: string) => void) | undefined;
  similar?: {
    reader: ReturnType<typeof similarReader>;
    summaries?: Summaries;
    sync?: ReturnType<typeof fixSync>;
    completions: () => Map<string, string>;
  };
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
    stop: (id: string, timer: TimerStop) => StopResult;
    lastSyncedAt: number | null;
  } | null;
  orders: readonly WorkOrderNode[];
  /** A restored server copy may still have more orders to send. */
  restorePending: boolean;
  /** Undoing its import took it out (#1489). */
  removed: (id: string) => boolean;
  subTypes: readonly WorkSubType[];
  eventsOf: (id: string) => WorkOrderEvent[];
  /** The work order's Cost readout, when this person may read money (#416). */
  costOf?: (id: string, revision: number) => ReactNode;
  assets: readonly WorkAssetRef[];
  assetTypes: readonly { id: string; name?: string; drawing: string | null }[];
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
  edit: (id: string, changes: WorkOrderChanges) => EditResult;
  /** Rejected before any start, read when asked: only the web changes it. */
  correctedOnWeb?: (id: string) => boolean;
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
  resumeWork: (workOrderId: string, holdId: string) => string | null;
  undoHold: (hold: {
    change_id: string;
    work_order_id: string;
    hold_id: string;
  }) => "withdrawn" | "queued" | "refused";
  logTime: (
    order: { id: string; site_id: string },
    entry: PhoneTimeEntry,
  ) => TimeResult;
  estimate: PhoneEstimate | null;
  otherCost: PhoneOtherCost;
  personName: string;
  downtime: DowntimeActions;
  /** An asset's stops, a running one first (#1734). */
  stopsOf?: (assetId: string) => readonly PhoneStop[];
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
      returnLabel?: string;
      action?: "hold" | { checklistStep: string };
      offset?: number;
      /** From the Agent proposals list: scrolled to the tapped proposal (#572). */
      proposalId?: string;
      /** From a kit or shortage on Home: scrolled to the Pick list once it loads. */
      toPickList?: true;
      /** From a sheet that leaves to show it: see `onJobLayer`. */
      layer?: true;
    }
  | {
      kind: "new";
      layer?: true;
      source?: WorkOrderNode;
      checklistFollowUp?: ChecklistFollowUp;
      /** A follow-up Ask Hum drafted; Cancel returns to `back`, saving nothing. */
      fromAsk?: { review: AskReview; back: WorkOrderOpen | null };
    }
  | {
      kind: "week";
      fromToday?: true;
      returnLabel?: string;
      /** The week whose recovery plan opens for review (#1265). */
      recoveryWeek?: string;
    };

const placeIn = (data: PhoneWorkOrders, w: WorkOrderNode) =>
  placeOf(w, data.assets, data.places);

function SyncTag({ order }: { order: WorkOrderNode }) {
  const pill = workOrderPill(order.sync, order.media);
  return pill ? <RowPill pill={pill} /> : null;
}

function useQueueChoice() {
  const { colors } = useShell();
  return (
    label: string,
    selected: boolean,
    press: () => void,
    icon?: IconName,
  ) => (
    <Press
      label={label}
      state={{ selected }}
      onPress={press}
      style={[
        styles.queueChoice,
        choiceLook(colors, selected, { x: spacing.md, y: spacing.sm }),
      ]}
    >
      {icon ? (
        <Icon
          name={icon}
          size={iconSize.compact}
          color={selected ? colors.link : colors.textSecondary}
        />
      ) : null}
      <HumText
        type="body"
        color={selected ? colors.link : colors.textPrimary}
        style={[styles.shrink, selected && styles.strong]}
      >
        {label}
      </HumText>
    </Press>
  );
}

function WorkRowHeading({ order: w }: { order: WorkOrderNode }) {
  const { colors } = useShell();
  return (
    <>
      <View style={styles.orderLine}>
        {w.code ? (
          <RecordTag code={unbroken(w.code)} />
        ) : (
          <HumText type="meta" color={colors.textMuted}>
            {codeOf(w)}
          </HumText>
        )}
        {isLocked(w.status) ? null : (
          <HumText type="meta" color={colors.textSecondary}>
            {words.priority(w.priority)}
          </HumText>
        )}
        <View style={styles.fill} />
        <StatusChip status={w.status} list />
      </View>
      <HumText
        type="body-large"
        style={styles.strong}
        color={w.status === "cancelled" ? colors.textMuted : colors.textPrimary}
      >
        {unbroken(w.title)}
      </HumText>
      <WordsBy by={w.title_by} />
    </>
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

export type OrderReview = {
  action: (order: string, approval: string) => "review" | "reassign" | null;
  open: (order: string, approval: string, code: string, offset: number) => void;
};
export function WorkOrderScreens({
  review,
  data,
  open,
  ask,
  over,
  message,
  pmVersion,
  renderPurchase,
  onOpen,
  onClose,
  onMessage,
  onSettle,
  layered = false,
}: {
  data: PhoneWorkOrders;
  open: WorkOrderOpen;
  /**
   * A layer, not a window of its own: `true` for an earlier record in the open
   * one, `"app"` for a job in the app's own window (`onJobLayer`).
   */
  layered?: boolean | "app";
  review?: OrderReview;
  /** Ask Hum for the order page, which is a Modal over the shell's own. */
  ask: AskParts | null;
  /** The shell's window over the order page, which draws it for the same reason. */
  over: ReactNode;
  /** The shell's message, which would be drawn behind the order page's window:
   * the page on top draws it over its own bar. */
  message: ReactNode;
  pmVersion: PmVersionPage | null;
  renderPurchase?:
    | ((shortage: ShortagePurchase, close: () => void) => ReactNode)
    | undefined;
  onOpen: (open: WorkOrderOpen | null) => void;
  onClose: () => void;
  /** Null takes down the one that is up. */
  onMessage: (text: string | null) => void;
  onSettle: (itemId: string) => void;
}) {
  const read = useCloseOutRead(
    data.closeOut,
    open.kind === "page" ? open.id : null,
  );
  if (open.kind === "week") {
    return (
      <PlannerWeekScreen
        data={data}
        ask={ask}
        fromToday={open.fromToday}
        returnLabel={open.returnLabel}
        recoveryWeek={open.recoveryWeek}
        onRecoveryStarted={() => {
          const { recoveryWeek: _, ...week } = open;
          onOpen(week);
        }}
        onClose={onClose}
        onOpenOrder={(id) =>
          onOpen(
            open.fromToday
              ? { kind: "page", id, fromToday: true }
              : { kind: "page", id },
          )
        }
        onMessage={onMessage}
      />
    );
  }
  if (open.kind === "new") {
    const { source, fromAsk } = open;
    return (
      <WorkOrderForm
        data={data}
        order={null}
        source={source}
        checklistFollowUp={open.checklistFollowUp}
        askDraft={fromAsk?.review.draft}
        onCancel={
          fromAsk
            ? () => onOpen(fromAsk.back)
            : source
              ? () => onOpen({ kind: "page", id: source.id })
              : onClose
        }
        onSaved={(id) => {
          fromAsk?.review.saved();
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
      read={read}
      data={data}
      order={order}
      ask={ask}
      over={over}
      message={message}
      review={review}
      offset={open.offset}
      fromToday={open.fromToday}
      fromInbox={open.fromInbox}
      fromPm={open.fromPm}
      returnLabel={open.returnLabel}
      pmVersion={pmVersion}
      renderPurchase={renderPurchase}
      openHold={open.action === "hold"}
      initialStep={
        typeof open.action === "object" ? open.action.checklistStep : null
      }
      proposalId={open.proposalId}
      toPickList={open.toPickList === true}
      layered={layered}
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
  | { kind: "permit" }
  | { kind: "reason"; move: "back" | "cancel" | "reopen"; to: WorkOrderStatus }
  | { kind: "edit" }
  | { kind: "sections" }
  | { kind: "more" }
  | { kind: "priority" }
  | { kind: "checks" }
  | { kind: "setBack"; check: ReadinessCheckName }
  /** `schedule`: a move to Scheduled that picks its day and shift first (WO rule 7). */
  | { kind: "plan"; schedule?: "schedule" | "back" }
  | { kind: "hold" }
  | { kind: "manualTime" }
  | { kind: "stopTimer"; startedAt: string }
  | { kind: "estimate"; source: PhoneEstimate["source"]; id: string }
  | { kind: "otherCost" }
  /** `from`: the route screen it was opened on, where Back returns. */
  | { kind: "activity"; from?: RouteStep }
  | RouteStep
  | { kind: "skipCheckpoint"; id: string; all?: true }
  | { kind: "closeOut" }
  /** The close-out to read only, opened from the page. */
  | { kind: "closeOutReview" }
  | { kind: "pmVersion"; pmId: string; number: number }
  | {
      kind: "confirmFor";
      who: WaitingFor;
      /** The close-out as it was read before this opened over it. */
      reviewed: CloseOut | null;
      draft?: { identity: DraftIdentity; edits: DraftEdits };
      /** The review is open over the reason. */
      reviewing?: true;
    };

/**
 * TalkBack's focus on a work order's title once per opening (#754): the
 * order is in hand, so its title is final at arrival. Activity is its own
 * view; coming back from it is a new visit. Sheets, edits and status
 * changes are not. Opened with a sheet already up (Put on hold from Today),
 * the sheet has the screen: the title waits for the page, within 2 s.
 */
export function useRecordArrival(
  orderId: string,
  step: { kind: string },
  /** No window comes up to move VoiceOver either, as with `onJobLayer`. */
  voiceOver = false,
) {
  const visit = step.kind === "activity" ? `${orderId}:activity` : orderId;
  const onPage = step.kind === "page" || step.kind === "activity";
  return useArrivalFocus(visit, !onPage, onPage ? visit : null, voiceOver);
}

/** The page's own window, or a layer: `true` in the open one, `"app"` in the app's. */
export function RecordWindow({
  layered,
  onCovered,
  children,
  ...window
}: ComponentProps<typeof Modal> & {
  layered: boolean | "app";
  onCovered: (up: boolean) => void;
}) {
  const content = (
    <WindowCoverage onCovered={onCovered}>{children}</WindowCoverage>
  );
  if (!layered) return <Modal {...window}>{content}</Modal>;
  return (
    <Layer covered={false} modal={layered === "app"}>
      {layered === "app" ? <LayerWindow>{content}</LayerWindow> : content}
    </Layer>
  );
}

function WorkOrderPage({
  read,
  review,
  offset = 0,
  data,
  order,
  ask,
  over: purchaseWindow,
  message: shellMessage,
  fromToday,
  fromInbox,
  fromPm,
  returnLabel,
  pmVersion,
  renderPurchase,
  openHold,
  initialStep,
  proposalId,
  toPickList,
  layered,
  onOpen,
  onClose,
  onMessage,
  onSettle,
}: {
  read: CloseOutRead;
  data: PhoneWorkOrders;
  order: WorkOrderNode;
  review?: OrderReview;
  offset?: number;
  ask: AskParts | null;
  over: ReactNode;
  message: ReactNode;
  fromToday?: true;
  fromInbox?: true;
  fromPm?: string;
  returnLabel?: string;
  pmVersion: PmVersionPage | null;
  renderPurchase?:
    | ((shortage: ShortagePurchase, close: () => void) => ReactNode)
    | undefined;
  openHold: boolean;
  initialStep: string | null;
  proposalId?: string;
  toPickList: boolean;
  layered: boolean | "app";
  onOpen: (open: WorkOrderOpen) => void;
  onClose: () => void;
  /** Null takes down the one that is up. */
  onMessage: (text: string | null) => void;
  onSettle: (itemId: string) => void;
}) {
  const { colors, platform, fontScale, reduceMotion } = useShell();
  const status = useShellStatus();
  const reportPhotos = data.media?.reportPhotos;
  const photos = useMemo(
    () => reportPhotos?.(order.id),
    [reportPhotos, order.id],
  );
  const liveReservations = useLiveReservations(
    data.reservations ? undefined : data.reservationClient,
    data.may("readSiteRecords") ? order.id : undefined,
    order.site_id,
    data.personId,
    status.connection === "online",
    data.orders,
    data.refreshReservations,
    data.kitSyncRevision,
    !isLocked(order.status) && data.may("movePartReservations"),
  );
  const reservations = data.reservations ?? liveReservations;
  const webOnlyOrders = useMemo(
    () =>
      new Set(
        data.orders
          .filter(({ approval }) => awaitsSubmitAgain(approval))
          .map(({ id }) => id),
      ),
    [data.orders],
  );
  const ios = platform === "ios";
  const large = fontScale >= largeTextScale;
  const [step, setStep] = useState<Step>({ kind: openHold ? "hold" : "page" });
  const arrival = useRecordArrival(order.id, step, layered === "app");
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
  const stops = useWorkIndex();
  const pickList = usePickListArrival(toPickList, step.kind === "page", scroll);
  const readinessTitle = useRef<ComponentRef<typeof HumText>>(null);
  const showSection = (name: WorkStop) => {
    pickList.stop();
    const target = stops.index.get(name);
    if (!target) return;
    scroll.current?.scrollTo({
      y: name === "top" ? 0 : Math.max(0, target.y - spacing.lg),
      animated: !reduceMotion,
    });
    const node =
      name === "readiness"
        ? (readinessTitle.current ?? target.node)
        : target.node;
    AccessibilityInfo.sendAccessibilityEvent(node, "focus");
  };
  const showReadiness = () => showSection("readiness");
  const openingStep = useRef(initialStep);
  const groupY = useRef(new Map<string, number>());
  const stepY = useRef(new Map<string, number>());
  const view = useRef({
    height: 0,
    offset: 0,
    clear: 0,
    interaction: 0,
    codeBottom: Infinity,
  });
  /** Where the record was read to, so Back from Activity returns there. */
  const [pageOffset, setPageOffset] = useState(offset);
  /** Scrolls a message in the attachments section fully clear of the pinned bar. */
  const reveal = (y: number, height: number) => {
    const bottom =
      (stops.index.get("photos")?.y ?? 0) + y + height + spacing.lg;
    const shown = view.current.height - view.current.clear;
    if (bottom > view.current.offset + shown)
      scroll.current?.scrollTo({
        y: bottom - shown,
        animated: !reduceMotion,
      });
  };
  const [changed, setChanged] = useState(false);
  /**
   * A stand-in's typed reason. It is about the technician, not the proposal,
   * so it lasts through every review of this job until they discard it,
   * confirm, or start one for someone else.
   */
  const [keptReason, setKeptReason] = useState<
    (TypedReason & { for: string }) | null
  >(null);
  const leaveStep = () => {
    if (step.kind === "page") onClose();
    else if (step.kind === "skipCheckpoint")
      setStep({ ...step, kind: "checkpoint" });
    else if (step.kind === "checkpoint" && step.all)
      setStep({ kind: "checkpoints" });
    else if (step.kind === "activity" && step.from) setStep(step.from);
    else {
      if (step.kind === "confirmFor") setKeptReason(null);
      setStep({ kind: "page" });
    }
  };
  const leaveForm = useLeaveForm(
    changed,
    step.kind === "plan" || step.kind === "priority" || step.kind === "checks"
      ? codeOf(order)
      : null,
  );
  const back = () =>
    step.kind === "confirmFor" && step.reviewing
      ? endReview(step)
      : leaveForm(leaveStep);
  useBack(back);
  const similar = useSimilarFixes({
    data,
    order,
    online: status.connection === "online",
    record: (id, close, closeAll) => (
      <WorkOrderScreens
        layered
        data={data}
        open={{ kind: "page", id, returnLabel: t("mobile.similar.title") }}
        ask={null}
        over={purchaseWindow}
        message={shellMessage}
        pmVersion={pmVersion}
        renderPurchase={renderPurchase}
        onOpen={(next) => {
          if (!next) return close();
          if (next.kind === "page" && next.id === order.id) {
            closeAll();
            if (
              Object.keys(next).every((key) => key === "kind" || key === "id")
            )
              return;
          }
          onOpen(next);
        }}
        onClose={close}
        onMessage={onMessage}
        onSettle={onSettle}
      />
    ),
  });
  // An earlier record open over this one draws them instead.
  const over = similar.recordOpen ? null : purchaseWindow;
  const message = similar.recordOpen ? null : shellMessage;
  const readingOrder = step.kind === "page" && !similar.open && !over;
  useEffect(() => {
    if (!readingOrder) view.current.interaction++;
  }, [readingOrder]);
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
  const openingCheckpoint =
    run && checklist?.steps.find((s) => s.id === initialStep)?.checkpoint_id;
  useEffect(() => {
    if (openingStep.current && openingCheckpoint) {
      openingStep.current = null;
      setStep({ kind: "checkpoint", id: openingCheckpoint });
    }
  }, [openingCheckpoint]);
  const access = data.partIssueAccess;
  const [cataloguePresence, setCataloguePresence] = useState(false);
  const partMovements =
    access &&
    listsPartMovements({
      accessSiteId: access.siteId,
      siteId: order.site_id,
      guest: data.guest === true,
      mayRead: data.may("readSiteRecords"),
    }) ? (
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
  const canAnswerFindings =
    order.status !== "cancelled" &&
    mayAnswerFinding(order, data.personId, data.schedule.crews, data.roles);
  const canCloseOut = availableRows.some((row) => row.kind === "complete");
  const goToChecklist = (stepId?: string, number?: number, remaining = 0) => {
    pickList.stop();
    const target = checklist?.state.sections
      .flatMap((section) => section.steps)
      .find((row) => row.step.id === stepId);
    setStep({ kind: "page" });
    if (remaining) setShowMissingSteps(true);
    requestAnimationFrame(() => {
      const group = target ? (groupY.current.get(target.step.section) ?? 0) : 0;
      const row = target ? (stepY.current.get(target.step.id) ?? 0) : 0;

      scroll.current?.scrollTo({
        y: Math.max(
          0,
          (stops.index.get("checklist")?.y ?? 0) + group + row - spacing.lg,
        ),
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
  const allowed = pageActions(order.status, data.may);
  const webOnly = awaitsSubmitAgain(order.approval);
  const actions = allowed.filter(({ id }) => id !== "edit" || !webOnly);
  // An open cost sheet stays through a rejection, with what was typed.
  const estimate =
    data.estimate?.source.siteId === order.site_id &&
    allowed.some((action) => action.id === "edit")
      ? data.estimate
      : null;
  const prices = estimate?.source;
  const costOpen =
    step.kind === "estimate" && sameEstimateEditor(step, order.id, prices);
  useEffect(() => {
    if (step.kind === "estimate" && !costOpen) setStep({ kind: "page" });
  }, [step.kind, costOpen]);
  useEffect(() => {
    if (!prices || costOpen || status.connection === "offline") return;
    const controller = new AbortController();
    void prices.load(order.id, controller.signal);
    return () => controller.abort();
  }, [prices, costOpen, order.id, status.connection]);
  const code = codeOf(order);
  const barFit = useRecordBarFit({
    code: order.code,
    ask: ask !== null,
    more: actions.length > 0,
  });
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
  /** What they read isn't what the phone holds. Saying so isn't reading it. */
  const readAgain = () => onMessage(closeOutCopy.confirmChanged);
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
    status: order.status,
    speaker: draftSource.speaker,
    viewer: { id: data.personId, roles: data.roles },
    canEdit: closing?.view.mode.kind === "edit",
    plan: order,
    people: data.schedule.people,
    crews: data.schedule.crews,
    timePersonIds: sheet.people.map((person) => person.person_id),
  });
  const askReason = (next: Extract<Step, { kind: "confirmFor" }>) => {
    if (keptReason?.for !== next.who.id) setKeptReason(null);
    setStep(next);
  };
  const openDraftStandIn =
    draftDecision.kind === "standIn" && aiDraft
      ? (edits: DraftEdits, reviewed: CloseOut | null) =>
          askReason({
            kind: "confirmFor",
            reviewed,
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
  const closeOutRole = closing ? closeOutRoleOf(closing.view) : null;
  const draftReady = aiDraft?.state === "ready";
  /** Who they may confirm for as things are now, with Hum's draft or without. */
  const standIn = draftReady
    ? draftDecision.kind === "standIn"
      ? draftDecision.who
      : null
    : closing?.view.state.draftOpen === false
      ? (closeOutRole?.confirmFor ?? null)
      : null;
  const cantStandIn = (who: WaitingFor) => {
    setStep({ kind: "page" });
    onMessage(closeOutCopy.cantConfirmFor(who.first));
  };
  /** What a confirm would say that they haven't read. */
  const unread = (withDraft = draftReady) =>
    !read.stands("closeOut")
      ? ("closeOut" as const)
      : withDraft && !read.stands("draft")
        ? ("draft" as const)
        : null;
  const openReview = () => {
    if (closeOutData)
      read.opened(closeOutData.shown(order.id), closeOutData.draft(order.id));
  };
  /** Back to the reason, or to the page where a new proposal is decided. */
  const endReview = (from: Extract<Step, { kind: "confirmFor" }>) => {
    if (
      standIn?.id !== from.who.id ||
      !closeOutData?.takes(order.id, from.who.id)
    )
      return cantStandIn(from.who);
    if (
      draftReady !== (from.draft !== undefined) ||
      (from.draft &&
        (aiDraft?.version !== from.draft.identity.version ||
          aiDraft.source_digest !== from.draft.identity.source_digest))
    )
      return setStep({ kind: "page" });
    const { reviewing: _, ...reason } = from;
    setStep({ ...reason, reviewed: read.reviewed() });
  };
  const reviewToRead =
    closeOutRole?.edit === false && standIn !== null && unread() !== null;
  const closeOutReview = (who: WaitingFor | null) =>
    closeOutData && closing ? (
      <CloseOutReview
        order={order}
        shown={closing.shown}
        ledger={closeOutData.ledger(order.id)}
        who={closeOutRole?.edit ? null : who}
        changed={unread()}
        proposal={
          aiDraft && aiActive ? (
            <CloseOutAiProposal
              key={attemptOf(aiDraft)}
              closeOut={closeOutData}
              order={order}
              draft={aiDraft}
              values={closing.shown}
              read={read}
              onChanged={readAgain}
              onDraftChanged={readAgain}
              source={draftSource}
              siteName={data.siteName}
              timeZone={data.timeZone}
              online={status.connection === "online"}
              mayDecide={false}
              mayKeepFollowUp={mayPlan}
            />
          ) : null
        }
        onBack={back}
      />
    ) : null;
  const timersWarning = phoneTimersWarning(
    sheet,
    holdViewer,
    data.schedule.people,
    data.timeZone,
    nowIso,
  );

  const approvalMoment: ApprovalMoment = {
    timeZone: data.timeZone,
    now: new Date(nowIso),
    offline: status.connection === "offline",
  };
  const approvalStop = approvalStopOf(order, approvalMoment);
  const approvalState = approvalStateOf(order);
  const approvalLeadNote = approvalLeadNoteOf(order, approvalMoment.offline);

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
    if (!holdPanel || approvalStop) return;
    if (data.resumeWork(order.id, holdPanel.holdId) === null) {
      setStartError(todayStartChanged);
      return;
    }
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
    } else if (res.problem === "approval") setStartError(todayStartChanged);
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
    } else if ("approval" in result && move.kind === "start") {
      setStep({ kind: "page" });
      setStartError(todayStartChanged);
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
    if (row.to === "in_progress" && approvalStop) {
      setStep({ kind: "page" });
      return;
    }
    const alert = row.kind === "start" ? startAlertOf(order, code) : null;
    if (alert?.kind === "held") {
      setStep({ kind: "permit" });
      return;
    }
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
    if (alert) {
      setStep({ kind: "page" });
      Alert.alert(alert.title, alert.body, [
        { text: words.dontStart, style: "cancel" },
        {
          text: words.startAnyway,
          onPress: () =>
            queue(moveFrom(order.status, "start"), words.moved(code, row.to)),
        },
      ]);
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
    approval: approvalStop,
    moveKinds: availableRows.map((row) => row.kind),
    mayClose:
      availableRows.some((row) => row.kind === "close") || closeNote !== null,
    myTimer: timeStrip.myTimer,
    hasStatusMoves,
    // A route's own card gives the next checkpoint instead.
    checklist: run ? null : (checklist?.state ?? null),
  });
  const currentStep =
    lead.kind === "inProgress" && lead.step
      ? firstUnrecordedStep(checklist?.state ?? null)
      : null;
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
    approvalStops: approvalStop !== null,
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
    recordBar.primary === "startBlocked"
      ? (approvalStop ?? recordCopy.startBlocked)
      : recordBar.primary === "resumeBlocked"
        ? approvalStop
        : startNote;
  const openActivity = (from?: RouteStep) => {
    setPageOffset(view.current.offset);
    setStep({ kind: "activity", from });
  };
  const continueRoute = (from: string | null) => {
    const next = run && nextCheckpoint(run, from);
    if (next) setStep({ kind: "checkpoint", id: next.id });
  };
  const showStartHeld = () => setStep({ kind: "permit" });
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
      : kind === "resumeBlocked"
        ? {
            label: words.resumeWork,
            spoken: `${words.resumeWork}. ${approvalStop ?? ""}`,
            dimmed: true,
            onPress: showReadiness,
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
                  label: closeOutCopy.confirmAct,
                  spoken: routeRunCopy.completeOrder,
                  onPress: () => setStep({ kind: "closeOut" }),
                }
              : kind === "startBlocked"
                ? {
                    label: words.startWork,
                    spoken: `${words.startWork}. ${approvalStop ?? recordCopy.startBlocked}`,
                    dimmed: true,
                    onPress: approvalStop ? showReadiness : showStartHeld,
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

  // Only wrap actions in the pinned bar. The same actions also appear inline.
  const inBar = <T extends { onPress: (() => void) | undefined }>(action: T) =>
    action.onPress ? { ...action, onPress: barPress(action.onPress) } : action;
  const pinnedOne =
    pinnedLayout.kind === "one" ? pinnedLayout.action : undefined;
  // Above the buttons, so they stay where they are as it comes and goes.
  const barWords =
    recordBar.primary === "resume" && holdPanel
      ? holdPanel.resumeConsequence
      : underBar;
  const barNote = barWords ? (
    <HumText
      type="meta"
      text={phoneType[platform].checkReason}
      color={colors.textSecondary}
      maxScale={large ? pinnedAction.maxScale : undefined}
      style={styles.centred}
    >
      {barWords}
    </HumText>
  ) : null;
  const bar =
    step.kind === "activity" ||
    pinnedLayout.kind === "none" ? null : pinnedOne ? (
      <PinnedActionBar style={styles.footerStacked}>
        {pinnedOne === "startBlocked" || pinnedOne === "resumeBlocked"
          ? barNote
          : null}
        {pinnedOne === "changeStatus" || pinnedOne === "reopen" ? (
          <PinnedAction tone="secondary" {...inBar(secondaryOf(pinnedOne))} />
        ) : (
          (() => {
            const primary = inBar(primaryOf(pinnedOne));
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
        {barNote}
        <View style={styles.footer}>
          {recordBar.activity ? (
            <ActivityLink
              label={activityTabLabel(activity)}
              iconOnly={
                platform === "android" ||
                Boolean(recordBar.primary && recordBar.secondary)
              }
              onPress={barPress(() => openActivity())}
            />
          ) : null}
          {recordBar.secondary ? (
            <View style={recordBar.primary ? null : styles.fill}>
              <PrimaryButton
                tone="secondary"
                {...inBar(secondaryOf(recordBar.secondary))}
              />
            </View>
          ) : null}
          {recordBar.primary ? (
            <View style={styles.fill}>
              <BarPrimary {...inBar(primaryOf(recordBar.primary))} />
            </View>
          ) : null}
        </View>
      </PinnedActionBar>
    );
  const problem = (
    <>
      {order.description ? (
        <View style={styles.problem}>
          <HumText type="meta" color={colors.textSecondary}>
            {words.problem}
          </HumText>
          <HumText type="body" color={colors.textPrimary}>
            {order.description}
          </HumText>
          {order.request_raised_by ? (
            <HumText type="meta" color={colors.textSecondary}>
              {raisedByLine(
                order.request_raised_by,
                timeText(
                  order.request_raised_by.raised_at,
                  new Date(),
                  data.timeZone,
                ),
              )}
            </HumText>
          ) : null}
          <ProvenanceLines lines={agentSet.problem} />
        </View>
      ) : null}
      {photos?.length && data.media ? (
        <RequestPhotos
          key={order.id}
          ids={photos}
          content={data.media.content}
          online={status.connection === "online"}
        />
      ) : null}
      {source ? (
        <View>
          <TextButton
            align="start"
            label={words.followUpOf(
              codeOf(source),
              creditedWords(source.title, source.title_by),
            )}
            onPress={() => onOpen({ kind: "page", id: source.id })}
          />
          <StatusChip status={source.status} />
        </View>
      ) : null}
    </>
  );
  const alerts = (
    <>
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
  );
  const route = (
    <>
      {run ? (
        <>
          <RouteCard
            run={run}
            open={!isLocked(order.status)}
            assetOf={assetOfCheckpoint}
          />
          <Section flush>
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
  );
  const revealedProposal = useRef<string | null>(null);
  const proposals = (
    <>
      {data.proposals ? (
        <WorkOrderProposals
          proposals={data.proposals}
          state={agentProposals}
          prepareUndo={
            readingOrder
              ? () => prepareUndoReveal(scroll, view.current, reduceMotion)
              : undefined
          }
          onMessage={onMessage}
          correctedOnWeb={() => data.correctedOnWeb?.(order.id) ?? false}
          code={code}
          timeZone={data.timeZone}
          lists={{
            ...data.schedule,
            subTypes: data.subTypes,
            today: siteToday(new Date(), data.timeZone),
          }}
          revealProposalId={
            revealedProposal.current === proposalId ? undefined : proposalId
          }
          onReveal={(y) => {
            revealedProposal.current = proposalId ?? null;
            scroll.current?.scrollTo({ y, animated: !reduceMotion });
          }}
          onOpenWorkOrder={(id) => onOpen({ kind: "page", id })}
        />
      ) : null}
    </>
  );
  const documents = (
    <>
      {order.version > 0 ? (
        <View {...stops.documents}>
          <WorkOrderDocumentsEntry
            workOrderId={order.id}
            code={code}
            status={order.status}
          />
        </View>
      ) : null}
    </>
  );
  const closeOutPart = (
    <>
      {data.closeOut && closing ? (
        <CloseOutBlock
          closeOut={data.closeOut}
          order={order}
          {...closing}
          events={events}
          timeZone={data.timeZone}
          onContinue={() => setStep({ kind: "closeOut" })}
          draftOpen={closing.view.state.draftOpen}
          onConfirmFor={(who) => {
            if (!closeOutData?.takes(order.id, who.id)) cantStandIn(who);
            else if (!read.stands("closeOut")) readAgain();
            else
              askReason({ kind: "confirmFor", who, reviewed: read.reviewed() });
          }}
        />
      ) : null}
      {data.closeOut &&
      aiDraft &&
      aiActive &&
      order.status !== "cancelled" &&
      order.status !== "closed" &&
      (order.status === "complete" || draftDecision.kind !== "own") ? (
        <CloseOutAiProposal
          key={attemptOf(aiDraft)}
          closeOut={data.closeOut}
          order={order}
          draft={aiDraft}
          values={closing?.shown ?? null}
          read={read}
          onChanged={readAgain}
          source={draftSource}
          siteName={data.siteName}
          timeZone={data.timeZone}
          online={status.connection === "online"}
          mayDecide={draftDecision.kind === "own"}
          onConfirmFor={openDraftStandIn}
          onCantConfirmFor={cantStandIn}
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
          onPress={() => {
            // What the last message asked for.
            onMessage(null);
            setStep({ kind: "closeOut" });
          }}
        />
      ) : null}
      {reviewToRead ? (
        <PrimaryButton
          label={closeOutCopy.ai.review}
          tone="secondary"
          onPress={() => {
            openReview();
            onMessage(null);
            setStep({ kind: "closeOutReview" });
          }}
        />
      ) : null}
      {refusal && closeOutData ? (
        <DraftRefusedCard
          reason={refusal.reason}
          onDiscard={() => closeOutData.discardDraftRefusal(refusal.id)}
          onInbox={() => onSettle(refusal.id)}
        />
      ) : null}
    </>
  );
  const activityRow = (
    <>
      {large && showActivity ? (
        <ActivityLink
          row
          label={activityTabLabel(activity)}
          onPress={() => openActivity()}
        />
      ) : null}
    </>
  );
  const openStopTimer = () => {
    if (runningSince) setStep({ kind: "stopTimer", startedAt: runningSince });
  };
  // Only work in progress leads with `Next step` while a timer runs.
  const nextStepTimer =
    nextStep &&
    lead.kind === "inProgress" &&
    runningSince &&
    timeStrip.myTimer.canStop
      ? {
          elapsed: formatPhoneDuration(
            Date.parse(nowIso) - Date.parse(runningSince),
          ),
          onStop: openStopTimer,
        }
      : null;
  const time = (
    <>
      <View {...stops.time}>
        <TimeStrip
          strip={timeStrip}
          startGuarded={startGuarded}
          startInBar={recordBar.primary === "startTimer"}
          stopInNextStep={nextStepTimer !== null}
          onStartTimer={handleStartTimer}
          onStopTimer={openStopTimer}
          onAddTime={() => setStep({ kind: "manualTime" })}
        />
      </View>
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
        <StepButton
          label={t("mobile.work-orders.otherCost.open")}
          onPress={() => setStep({ kind: "otherCost" })}
        />
      ) : null}
    </>
  );
  const partsPart = (
    <>
      {reservations && (
        <View {...stops.parts}>
          <PartsRequired
            key={partsPanelKey(order, reservations)}
            source={reservations}
            pickList={pickList.target}
            webOnly={webOnlyOrders}
            correctedOnWeb={data.correctedOnWeb}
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
        </View>
      )}
      {step.kind !== "closeOut" ? partMovements : null}
    </>
  );
  const costPart =
    order.version > 0 && data.costOf ? (
      <View {...stops.cost}>{data.costOf(order.id, costRevision)}</View>
    ) : null;
  const personNameOf = (id: string) =>
    data.schedule.people.find((person) => person.id === id)?.name ?? null;
  const checklistPart = (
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
          canAnswer={canAnswerFindings}
          showMissing={showMissingSteps}
          connection={status.connection}
          timeZone={data.timeZone}
          personName={data.personName}
          target={stops.checklist}
          onStepLayout={(id, y, focus) => {
            stepY.current.set(id, y);
            if (openingStep.current === id) {
              openingStep.current = null;
              goToChecklist(id);
              focus();
            }
          }}
          onGroupLayout={(name, y) => {
            groupY.current.set(name, y);
          }}
          onGoToStep={goToChecklist}
          onReturnTo={(id) => goToChecklist(id)}
          onFollowUp={(checklistFollowUp) =>
            onOpen({
              kind: "new",
              source: order,
              checklistFollowUp,
            })
          }
          onOpenOrder={(id) => onOpen({ kind: "page", id })}
          onOpenInbox={onSettle}
          nameOf={personNameOf}
          onCloseOut={
            closing && canCloseOut
              ? () => setStep({ kind: "closeOut" })
              : undefined
          }
        />
      ) : null}
    </>
  );
  const historyPart = (
    <Group title={words.history} target={stops.history}>
      <StatusHistory
        key="history"
        order={order}
        events={events}
        timeZone={data.timeZone}
      />
    </Group>
  );
  const restPart = (
    <>
      <Group title={words.followUps} target={stops.followUps}>
        {followUps.length ? (
          followUps.map((other) => (
            <View key={other.id} style={styles.linkRow}>
              <TextButton
                align="start"
                label={`${codeOf(other)} · ${other.title}`}
                onPress={() => onOpen({ kind: "page", id: other.id })}
              />
              <StatusChip status={other.status} />
            </View>
          ))
        ) : (
          <View style={styles.none}>
            <HumText type="body" color={colors.textSecondary}>
              {words.noFollowUps}
            </HumText>
          </View>
        )}
        {mayPlan && order.status !== "cancelled" ? (
          <View style={styles.linkRow}>
            <TextButton
              align="start"
              label={words.raiseFollowUp}
              onPress={() => onOpen({ kind: "new", source: order })}
            />
          </View>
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
          <Fact key="due" label={pmCopy.cycleDuePoint} value={provenance.due} />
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
      <Group title={words.plan} note={plan.plannerNote} target={stops.plan}>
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
        <Fact key="crew" label={labourCopy.crewSize} value={plan.crewSize} />
        <Fact key="labour" label={labourCopy.hours} value={plan.labour} />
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
        {!order.description ? (
          <Fact
            key="problem"
            label={words.problem}
            value={words.none}
            agentSet={agentSet.problem}
          />
        ) : null}
      </Group>
      {data.may("assignGuestBinCount") &&
      data.partIssueAccess &&
      !isLocked(order.status) ? (
        <AssignBinCount
          key={order.id}
          order={order.id}
          label={`${code} · ${creditedWords(order.title, order.title_by)}`}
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
        <View {...stops.photos}>
          <Attachments
            record={{ media: data.media, order }}
            onReveal={reveal}
          />
        </View>
      ) : null}
    </>
  );
  const place = data.places.find(
    ({ id }) => id === (asset?.location_id ?? order.location_id),
  );
  const heldFrom = holdPanel?.fromStatus ?? null;
  const started = hasStarted(order.status, heldFrom);
  const checkRows = checkRowsOf(data, order);
  const checks = checkLinesOf(order, checkRows, {
    started,
    startLocked: recordBar.primary === "startBlocked",
    parts: Boolean(reservations),
  });
  const waitingId =
    order.approval?.state === "waiting" ? order.approval.id : null;
  const action = waitingId && review?.action(order.id, waitingId);
  const readinessPart = (kind: "panel" | "row" | "section") => (
    <ReadinessPanel
      kind={kind}
      heading={readinessHeading(
        order.readiness,
        started,
        approvalStop !== null,
      )}
      approval={recordApprovalCheckOf(
        order,
        approvalMoment,
        data.otherCost.currency,
      )}
      approvalAction={
        action && waitingId && review
          ? {
              label:
                action === "review"
                  ? t("mobile.approvals.review")
                  : t("mobile.approvals.reassignOrder"),
              filled: action === "review",
              onPress: () =>
                review.open(order.id, waitingId, code, view.current.offset),
            }
          : null
      }
      checks={checks}
      added={addedLinesOf(order, checkRows)}
      target={stops.readiness}
      headingRef={readinessTitle}
      extra={({ check }) =>
        check === "tools_or_contractor_booked" ? (
          <ServiceBookings data={data} order={order} />
        ) : null
      }
      onAct={(check, does) =>
        does === "mark"
          ? markMet(check)
          : does === "setBack"
            ? setStep({ kind: "setBack", check })
            : showSection("parts")
      }
      onChoose={
        mayChooseChecksOf(order, data.may)
          ? () => setStep({ kind: "checks" })
          : null
      }
    />
  );
  const pill = workOrderPill(order.sync, order.media);
  const nextStepPart = nextStep ? (
    <NextStepCard
      sentence={nextStep}
      lifted={timeStrip.myTimer.running}
      jump={
        currentStep
          ? {
              number: currentStep.number,
              open: () => goToChecklist(currentStep.step.id),
            }
          : null
      }
      timer={nextStepTimer}
    />
  ) : null;
  // A held start says why in the bar, at every text size.
  const restNote =
    recordBar.primary === "startBlocked" ||
    recordBar.primary === "resumeBlocked"
      ? null
      : underBar;
  const due = order.pm?.due_on
    ? siteDayText(order.pm.due_on, data.timeZone, Date.parse(nowIso))
    : null;
  const routeLine = (day: string | undefined) =>
    routeRunCopy.line(place?.path ?? routeCopy.locationUnknown, day ?? null);
  const rejected = order.approval?.state === "rejected" ? order.approval : null;
  const sight = useRejectionSight(
    scroll,
    readingOrder,
    order.id,
    rejected?.id,
    rejected?.started_before ?? false,
    data.seenRejection,
    layered === true,
    ios,
  );
  const rejection = rejected ? (
    <Panel key={rejected.id} style={{ padding: spacing.lg, gap: spacing.sm }}>
      <HumText
        ref={sight.heading}
        onLayout={sight.check}
        type="title-section"
        accessibilityRole="header"
        color={rejected.started_before ? colors.textPrimary : colors.amberText}
      >
        {t("mobile.work-orders.approval.rejectedBy", {
          name: rejected.decided.by.name,
        })}
      </HumText>
      <HumText type="body" color={colors.textSecondary}>
        {siteDayTime(rejected.decided.at, data.timeZone)}
      </HumText>
      <HumText
        ref={sight.reason}
        onTextLayout={(e) => {
          const line = e.nativeEvent.lines[0];
          sight.view.current.firstLine = line ? line.y + line.height : 0;
          sight.check();
        }}
        type="body"
        color={colors.textPrimary}
      >
        {t("mobile.work-orders.approval.quoted", {
          reason: rejected.decided.reason ?? "",
        })}
      </HumText>
      <HumText type="body" color={colors.textSecondary}>
        {rejected.started_before
          ? t("mobile.approvals.lateReason")
          : t("mobile.approvals.planner")}
      </HumText>
    </Panel>
  ) : null;
  const page: Record<PagePart, ReactNode> = {
    title: (
      <View {...stops.top}>
        <RecordTitle
          code={
            barFit.id === "title"
              ? { text: unbroken(code), given: order.code !== null }
              : null
          }
          title={order.title}
          by={order.title_by}
          titleRef={arrival.title}
          status={order.status}
          note={statusNoteOf(order, place?.name ?? null)}
          approval={
            approvalState && {
              ...approvalState,
              note: approvalNote(order, approvalMoment),
              spoken: [
                approvalSpoken(order),
                approvalNote(order, approvalMoment),
              ]
                .filter(Boolean)
                .join(", "),
            }
          }
        >
          <ProvenanceLines lines={agentSet.nameplate} />
        </RecordTitle>
        {!rejected?.started_before ? rejection : null}
      </View>
    ),
    cancelled: (
      <CancelledCard
        line={statusLine(order, events, data.timeZone)}
        reason={cancelReasonOf(events)}
      />
    ),
    exceptions: (
      <>
        {pill && !refused.card && !refused.banner ? (
          <SyncLine
            pill={
              order.sync === "saved_on_device"
                ? { ...pill, label: words.noSignal, reason: null }
                : pill
            }
          />
        ) : null}
        {alerts}
      </>
    ),
    machine: asset ? (
      <MachinePanel
        asset={asset}
        type={data.assetTypes.find((t) => t.id === asset.asset_type_id) ?? null}
      />
    ) : (
      <PlaceRow
        text={run ? routeLine(due?.text) : (place?.name ?? words.none)}
        spoken={run ? routeLine(due?.full) : undefined}
      />
    ),
    hold: holdPanel ? (
      <>
        <PhoneHoldPanel panel={holdPanel} />
        {large && pinnedOne === "resume" ? (
          <HumText type="body" color={colors.textSecondary}>
            {holdPanel.resumeConsequence}
          </HumText>
        ) : null}
      </>
    ) : (
      nextStepPart
    ),
    nextStep: nextStepPart,
    approval: rejected?.started_before ? (
      rejection
    ) : approvalLeadNote ? (
      <HumText type="body" color={colors.textSecondary}>
        {approvalLeadNote}
      </HumText>
    ) : null,
    route,
    readiness: readinessPart("panel"),
    ready: readinessPart("row"),
    checks: readinessPart("section"),
    facts: (
      <RecordFacts
        facts={recordFactsOf({
          currency: data.otherCost.currency,
          order,
          events,
          timeZone: data.timeZone,
          now: Date.parse(nowIso),
          where:
            run || !place || (!asset && place.path === place.name)
              ? null
              : place.path,
          plan,
          route: Boolean(run),
          typeLine,
          breakIn: data.week?.breakIn?.has(order.id) === true,
          actions: actions.map(({ id }) => id),
        })}
        onOpen={(opens) =>
          opens === "estimate"
            ? prices &&
              setStep({ kind: "estimate", source: prices, id: order.id })
            : opens === "planSection"
              ? showSection("plan")
              : pickAction(opens)
        }
      >
        {similar.row}
      </RecordFacts>
    ),
    problem:
      order.description || (photos?.length && data.media) || source ? (
        <View style={styles.titleBlock}>{problem}</View>
      ) : null,
    proposals,
    checklist: checklistPart,
    documents,
    closeOut: closeOutPart,
    barRest: (
      <>
        {large &&
        pinnedOne !== undefined &&
        (restNote || (recordBar.primary && recordBar.secondary)) ? (
          <View>
            {restNote ? (
              <HumText type="body" color={colors.textSecondary}>
                {restNote}
              </HumText>
            ) : null}
            {recordBar.primary && recordBar.secondary ? (
              <TextButton align="start" {...secondaryOf(recordBar.secondary)} />
            ) : null}
          </View>
        ) : null}
        {activityRow}
      </>
    ),
    time,
    parts: partsPart,
    cost: costPart,
    history: historyPart,
    rest: restPart,
  };
  const pageParts = pageOrder({
    lateRejection: rejected?.started_before,
    status: order.status,
    unmet:
      unmetChecks(order.readiness).length + (approvalStop === null ? 0 : 1),
  }).map((part) => (
    // The checks keep their place in the tree, so an open list stays open.
    <Fragment key={part === "ready" ? "readiness" : part}>
      {page[part]}
    </Fragment>
  ));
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
                  openActivity(
                    step.kind === "checkpoint" ? step : { kind: "checkpoints" },
                  ),
              }
            : null,
          assetOf: assetOfCheckpoint,
          nameOf: personNameOf,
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
  const covered =
    similar.open ||
    (step.kind !== "page" &&
      step.kind !== "activity" &&
      (step.kind !== "estimate" || costOpen) &&
      (step.kind !== "hold" || canHold) &&
      (step.kind !== "confirmFor" || !!closeOutData) &&
      ((step.kind !== "closeOut" && step.kind !== "closeOutReview") ||
        !!closing) &&
      (step.kind !== "pmVersion" || !!pmVersion) &&
      (step.kind !== "checkpoints" || !!routeScreen) &&
      ((step.kind !== "checkpoint" && step.kind !== "skipCheckpoint") ||
        !!openCheckpoint));

  return (
    <RecordWindow
      onShow={sight.show}
      onCovered={sight.cover}
      layered={layered}
      animationType={reduceMotion ? "fade" : "slide"}
      // Keep the presenting view attached so iOS delivers appearance changes while the order is open.
      presentationStyle="overFullScreen"
      // Android asks the window for Back; the layer on top answers.
      onRequestClose={similar.open ? goBack : back}
    >
      <View
        onTouchStart={sight.touch}
        accessibilityElementsHidden={covered}
        importantForAccessibility={covered ? "no-hide-descendants" : "auto"}
        pointerEvents={covered ? "none" : "auto"}
        style={[styles.fill, { backgroundColor: colors.canvas }]}
      >
        {step.kind !== "activity" ? (
          <RecordBar
            code={unbroken(code)}
            fit={barFit}
            back={{
              label: backLabelOf({ fromToday, fromInbox, fromPm, returnLabel }),
              onPress: onClose,
            }}
            ask={ask?.trigger(true)}
            onSections={() => setStep({ kind: "sections" })}
            onMore={actions.length > 0 ? openMore : null}
          />
        ) : (
          <ScreenBar
            kind="screen"
            title={null}
            back={{
              label: fromCheckpoint
                ? routeRunCopy.position(
                    fromCheckpoint.number,
                    run?.progress.total ?? 0,
                  )
                : activityFrom
                  ? routeRunCopy.allCheckpoints
                  : unbroken(barCodeOf(order)),
              onPress: back,
            }}
          />
        )}
        {ask?.strip}
        <PinnedBarScope
          bar={bar}
          onBarHeight={sight.check}
          notice={covered ? null : message}
        >
          {(clearance) => {
            view.current.clear = clearance ?? 0;
            sight.view.current.clearance = !bar
              ? 0
              : clearance === null
                ? null
                : clearance - pinnedBar.gap;
            return (
              <SheetScrollView
                // Activity starts at its top, not where the record was.
                key={showingActivity ? "activity" : "page"}
                contentOffset={
                  !showingActivity ? { x: 0, y: pageOffset } : undefined
                }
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
                keyboardDismissMode={
                  ios && agentProposals.views.length > 0 && !showingActivity
                    ? "interactive"
                    : undefined
                }
                automaticallyAdjustKeyboardInsets={ios}
                scrollEventThrottle={64}
                // What a person is reading stays put when a part above it changes.
                maintainVisibleContentPosition={
                  !showingActivity ? { minIndexForVisible: 0 } : undefined
                }
                onTouchStart={() => {
                  view.current.interaction++;
                  pickList.stop();
                }}
                onScrollBeginDrag={sight.drag}
                onScrollEndDrag={sight.release}
                onMomentumScrollBegin={sight.momentum}
                onMomentumScrollEnd={sight.rested}
                onContentSizeChange={() => {
                  pickList.follow();
                  sight.check();
                }}
                onLayout={(e) => {
                  sight.check();
                  view.current.height = e.nativeEvent.layout.height;
                }}
                onScroll={(e) => {
                  if (ios) sight.check();
                  view.current.offset = e.nativeEvent.contentOffset.y;
                  return;
                }}
              >
                {showingActivity ? (
                  <>
                    <LargeTitle
                      ref={arrival.title}
                      text={words.activity}
                      kind="record"
                    />
                    <ActivityPanel
                      flush
                      activity={activity}
                      access={data.audit}
                      name={creditedWords(order.title, order.title_by)}
                      code={order.code}
                      noteOf={(entry) =>
                        activityNote(entry.action, humGave(order, events))
                      }
                    />
                  </>
                ) : (
                  pageParts
                )}
              </SheetScrollView>
            );
          }}
        </PinnedBarScope>
      </View>
      {similar.list}
      {routeScreen && step.kind === "checkpoints" ? (
        <CheckpointsScreen
          screen={routeScreen}
          backLabel={unbroken(barCodeOf(order))}
          onBack={back}
          onOpen={(id) => setStep({ kind: "checkpoint", id, all: true })}
          message={message}
        />
      ) : null}
      {routeScreen && openCheckpoint ? (
        <CheckpointScreen
          key={openCheckpoint.id}
          screen={routeScreen}
          initialStep={
            openingCheckpoint === openCheckpoint.id ? initialStep : null
          }
          checkpoint={openCheckpoint}
          covered={step.kind === "skipCheckpoint"}
          orders={data.orders}
          canFollowUp={canRunChecklist && order.status !== "cancelled"}
          canAnswer={canAnswerFindings}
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
          message={message}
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
      {costOpen && estimate ? (
        <EstimatedCostSheet
          order={order}
          estimate={estimate}
          currency={data.otherCost.currency}
          timeZone={data.timeZone}
          webOnly={webOnly}
          onClose={back}
          onSave={(amount) => {
            if (data.edit(order.id, { estimated_cost: amount }).ok) back();
          }}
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
      {step.kind === "sheet" || step.kind === "permit" ? (
        <MoveSheet
          order={order}
          approvalStop={approvalStop}
          onReviewPermit={
            step.kind === "permit"
              ? () => {
                  setStep({ kind: "page" });
                  requestAnimationFrame(showReadiness);
                }
              : undefined
          }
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
          read={read}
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
      {step.kind === "closeOutReview" ? closeOutReview(standIn) : null}
      {step.kind === "confirmFor" && closeOutData ? (
        <ConfirmForScreen
          who={step.who}
          me={data.personName}
          confirmsDraft={step.draft !== undefined}
          typed={keptReason?.for === step.who.id ? keptReason : null}
          changed={unread(draftReady || step.draft !== undefined)}
          onReview={(typed) => {
            setKeptReason({ ...typed, for: step.who.id });
            openReview();
            setStep({ ...step, reviewing: true });
          }}
          review={step.reviewing ? closeOutReview(step.who) : null}
          onChanged={setChanged}
          refused={(typed) => {
            if (closeOutData.takes(order.id, step.who.id)) return false;
            // The page still has what they typed, if this passes.
            setKeptReason({ ...typed, for: step.who.id });
            cantStandIn(step.who);
            return true;
          }}
          onSubmit={(reason, note) => {
            const input = { for: step.who.id, reason, note };
            const { draft } = step;
            const cant = () => {
              // The page still has what they typed, if this passes.
              setKeptReason({ reason, note: note ?? "", for: step.who.id });
              cantStandIn(step.who);
              return { ok: false as const, problem: "cant_confirm" as const };
            };
            if (standIn?.id !== step.who.id) return cant();
            // A draft landed behind an ordinary reason: theirs to read first.
            if (!draft && draftReady)
              return { ok: false, problem: "draft_changed" };
            const result = draft
              ? aiDraft?.state === "ready" &&
                aiDraft.version === draft.identity.version &&
                aiDraft.source_digest === draft.identity.source_digest &&
                draftDecision.kind === "standIn" &&
                draftDecision.who.id === step.who.id &&
                !standInNeedsFollowUpOmission(
                  aiDraft.proposal,
                  draft.edits,
                  mayPlan,
                )
                ? read.write(() =>
                    closeOutData.confirmDraft(
                      order,
                      draft.identity,
                      step.reviewed,
                      draft.edits,
                      input,
                    ),
                  )
                : { ok: false as const, problem: "draft_changed" as const }
              : read.write(() =>
                  closeOutData.confirmFor(order.id, input, step.reviewed),
                );
            if (!result.ok && result.problem === "cant_confirm") return cant();
            if (result.ok) {
              setKeptReason(null);
              setStep({ kind: "page" });
              onMessage(closeOutCopy.confirmedFor(step.who.name));
            } else setStep({ ...step });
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
          meta={moveMetaOf(order, data.timeZone)}
          move={step.move}
          to={step.to}
          offDay={
            order.status === "scheduled"
              ? dayAndShift(order, data.schedule.shifts)
              : null
          }
          onChanged={setChanged}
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
          onChanged={setChanged}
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
          onChanged={setChanged}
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
      {step.kind === "sections" ? (
        <WorkIndexSheet
          index={stops.index}
          onJump={(name) => requestAnimationFrame(() => showSection(name))}
          onClose={back}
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
          onChanged={setChanged}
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
          onChanged={setChanged}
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
      {over}
      {ask?.panel}
    </RecordWindow>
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
      style={[
        styles.refused,
        { backgroundColor: colors.redlineBg },
        { borderColor: colors.redline },
      ]}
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
        tabular
        color={colors.textMuted}
        maxScale={recordTextMaxScale}
      >
        {historyLine(events, timeZone, order.imported)}
      </HumText>
    </View>
  ) : (
    <View style={[styles.history, styles.historyBox]}>
      {stepRows(order.status, events, timeZone, order.imported).map((s) => {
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
                  tabular
                  color={colors.textMuted}
                  maxScale={recordTextMaxScale}
                >
                  {words.madeOffline}
                </HumText>
              ) : null}
              <HumText
                type="meta"
                tabular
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

function checkRowsOf(data: PhoneWorkOrders, order: WorkOrderNode) {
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
  return readinessRowsOf(order, may, data.timeZone);
}

function ServiceBookings({
  data,
  order,
}: {
  data: PhoneWorkOrders;
  order: WorkOrderNode;
}) {
  const { colors } = useShell();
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
  return bookings.map((booking) => (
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
  ));
}

/** Choose which checks apply (#159): each a row that ticks, saved together. */
function ChecksScreen({
  code,
  order,
  onChanged,
  onCancel,
  onSubmit,
}: {
  code: string;
  order: WorkOrderNode;
  onChanged: (changed: boolean) => void;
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
  useFormChanged(useSentDraft([...ticked].sort()).changed, onChanged);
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
            pressedStyle={{ backgroundColor: colors.surfaceElevated }}
            style={styles.row}
          >
            <HumText
              type="body-large"
              color={colors.textPrimary}
              style={styles.fill}
            >
              {c.label}
            </HumText>
            <ChosenMark chosen={ticked.has(c.check)} many />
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
  onChanged,
  onCancel,
  onSubmit,
}: {
  code: string;
  check: ReadinessCheckName;
  onChanged: (changed: boolean) => void;
  onCancel: () => void;
  onSubmit: (note: string | null) => WorkOrderResult;
}) {
  const { colors } = useShell();
  const [note, setNote] = useState("");
  useFormChanged(note !== "", onChanged);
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
      <StepInput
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

function PermitReview({
  order,
  onReview,
}: {
  order: WorkOrderNode;
  onReview: () => void;
}) {
  const { colors } = useShell();
  const unmet = order.readiness.filter((check) => !check.met);
  const permit = unmet.find((check) => check.check === "permit_or_lockout");
  if (!permit) return null;
  return (
    <>
      <HumText type="row-title" color={colors.textPrimary}>
        {order.title}
      </HumText>
      <WordsBy by={order.title_by} />
      <Group>
        {[permit, ...unmet.filter((check) => check !== permit)].map((check) => (
          <View key={check.check} style={styles.row}>
            <Icon
              name={checkIcon[check.check]}
              size={20}
              color={colors.amberText}
            />
            <View style={styles.fill}>
              <HumText
                type="body-large"
                color={colors.textPrimary}
                style={styles.strong}
              >
                {readinessCheckLabels[check.check]}
              </HumText>
              <HumText type="body" color={colors.amberText}>
                {readinessStateWords(check)}
              </HumText>
              {check.note ? (
                <HumText type="body" color={colors.textSecondary}>
                  {check.note}
                </HumText>
              ) : null}
            </View>
          </View>
        ))}
      </Group>
      <HumText type="body" color={colors.textSecondary}>
        {recordCopy.startBlocked}
      </HumText>
      <PrimaryButton
        label={t("mobile.work-orders.WorkOrdersScreen.reviewChecks")}
        onPress={onReview}
      />
    </>
  );
}

function MoveSheet({
  order,
  rows,
  approvalStop,
  note,
  timeZone,
  onPick,
  onReviewPermit,
  onPutOnHold,
  onClose,
}: {
  order: WorkOrderNode;
  rows: readonly MoveRow[];
  /** Why an approval stops the start (`approvalStopOf`), or null. */
  approvalStop: string | null;
  /** Why Close isn't offered yet (WO rule 20). */
  note: string | null;
  timeZone: string;
  onPick: (row: MoveRow) => void;
  onReviewPermit?: () => void;
  onPutOnHold?: () => void;
  onClose: () => void;
}) {
  const { colors, platform, fontScale } = useShell();
  const topInset = useTopInset();
  const bottomInset = useBottomInset();
  const { height, width } = useWindowDimensions();
  // Close out opens in a window of its own, so this one goes first.
  const { modal, leave } = useWindowLeave(onClose);
  const motion = useSheetMotion();
  const close = () => motion.leave(onClose);
  const ios = platform === "ios";
  const fit = sheetLayout(platform, fontScale);
  const tallest = height - topInset - spacing.sm;
  const code = codeOf(order);
  const startNotice = approvalStop
    ? { kind: "waiting" as const, text: approvalStop }
    : startMoveNotice(order.readiness);
  const titleScale = (title: string) =>
    wholeWordScale(
      title,
      nativeType[platform]["body-large"].size,
      width -
        (screenMargin + 1 + spacing.unit + spacing.md) * 2 -
        (20 + 16 + spacing.md * 2),
    );
  const reviewPermit =
    startNotice?.kind === "blocked" ? onReviewPermit : undefined;
  return (
    <Modal {...modal} transparent {...motion.modal} onRequestClose={close}>
      <SheetScrim motion={motion} label={words.cancel} onPress={close} />
      <View style={styles.sheetRoom} pointerEvents="box-none">
        <SheetCard
          motion={motion}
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
              style={[
                styles.handle,
                { backgroundColor: colors.hairlineStrong },
              ]}
            />
          )}
          {fit.cancel === "top" ? (
            <View style={styles.sheetBar}>
              <BarButton label={words.cancel} onPress={close} />
            </View>
          ) : null}
          <HumText
            type={ios && fit.detent === "large" ? "title-page" : "body-large"}
            color={colors.textPrimary}
            accessibilityRole="header"
            style={styles.strong}
          >
            {reviewPermit
              ? words.startHeldTitle(code)
              : ios
                ? words.moveHeader(code, order.status)
                : words.moveTitle}
          </HumText>
          <ScrollView
            style={styles.sheetRows}
            contentContainerStyle={styles.stack}
          >
            {reviewPermit ? (
              <PermitReview order={order} onReview={reviewPermit} />
            ) : (
              <>
                {ios ? null : (
                  <HumText type="meta" tabular color={colors.textSecondary}>
                    {moveMetaOf(order, timeZone)}
                  </HumText>
                )}
                <Group>
                  {rows.map((row) => {
                    const notice = row.kind === "start" ? startNotice : null;
                    const effect = notice?.text ?? row.effect;
                    return (
                      <Press
                        key={row.kind}
                        label={`${row.label}. ${effect}`}
                        // A held start is reviewed in this same sheet.
                        onPress={
                          notice?.kind === "waiting"
                            ? undefined
                            : () =>
                                notice?.kind === "blocked"
                                  ? onPick(row)
                                  : leave(() => onPick(row))
                        }
                        state={{ disabled: notice?.kind === "waiting" }}
                        pressedStyle={{
                          backgroundColor: colors.surfaceElevated,
                        }}
                        style={styles.row}
                      >
                        <Icon
                          name={
                            notice
                              ? notice.kind === "waiting"
                                ? "approval"
                                : notice.kind === "blocked"
                                  ? "lock"
                                  : "warning"
                              : workOrderStatusIcon[row.to]
                          }
                          size={20}
                          color={
                            notice
                              ? colors.amberText
                              : row.kind === "cancel"
                                ? colors.redlineText
                                : colors.textSecondary
                          }
                        />
                        <View style={styles.fill}>
                          <HumText
                            type="body-large"
                            maxScale={titleScale(row.label)}
                            color={
                              row.kind === "cancel"
                                ? colors.redlineText
                                : colors.textPrimary
                            }
                            style={styles.strong}
                          >
                            {row.label}
                          </HumText>
                          <HumText
                            type="body"
                            color={
                              notice ? colors.amberText : colors.textSecondary
                            }
                          >
                            {effect}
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
                    );
                  })}
                  {onPutOnHold ? (
                    <Press
                      label={t(
                        "mobile.work-orders.WorkOrdersScreen.MoveSheet.label",
                      )}
                      onPress={() => leave(onPutOnHold)}
                      pressedStyle={{ backgroundColor: colors.surfaceElevated }}
                      style={styles.row}
                    >
                      <Icon name="hold" size={20} color={colors.amberText} />
                      <View style={styles.fill}>
                        <HumText
                          type="body-large"
                          maxScale={titleScale(
                            t("mobile.work-orders.WorkOrdersScreen.MoveSheet"),
                          )}
                          color={colors.textPrimary}
                          style={styles.strong}
                        >
                          {t("mobile.work-orders.WorkOrdersScreen.MoveSheet")}
                        </HumText>
                        <HumText type="body" color={colors.textSecondary}>
                          {t("mobile.work-orders.WorkOrdersScreen.MoveSheet.2")}
                        </HumText>
                      </View>
                      <Icon
                        name="chevron-right"
                        size={16}
                        color={colors.textMuted}
                      />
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
              </>
            )}
          </ScrollView>
          {fit.cancel === "bottom" ? (
            <TextButton label={words.cancel} onPress={close} />
          ) : null}
        </SheetCard>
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
  const { colors, platform, reduceMotion } = useShell();
  const topInset = useTopInset();
  const ios = platform === "ios";
  const dialog = (
    <KeyboardRoom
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
    </KeyboardRoom>
  );
  if (!ios) return <View style={StyleSheet.absoluteFill}>{dialog}</View>;
  return (
    <Modal
      animationType={reduceMotion ? "fade" : "slide"}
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
  onChanged,
  onCancel,
  onSubmit,
}: {
  code: string;
  meta: string;
  move: "back" | "cancel" | "reopen";
  to: WorkOrderStatus;
  offDay: string | null;
  onChanged: (changed: boolean) => void;
  onCancel: () => void;
  onSubmit: (reason: string) => MoveResult;
}) {
  const { colors, platform } = useShell();
  const [reason, setReason] = useState("");
  useFormChanged(reason !== "", onChanged);
  const [problem, setProblem] = useState<string | null>(null);
  const text = reasonScreenOf(move, code, to, offDay);
  const submit = () => {
    const result = onSubmit(reason);
    if (!result.ok)
      setProblem(
        "plan" in result
          ? words.planProblems[result.plan]
          : "approval" in result
            ? words.why.approval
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
        <HumText type="meta" tabular color={colors.textSecondary}>
          {meta}
        </HumText>
      )}
      <HumText type="body" color={colors.textSecondary}>
        {text.intro}
      </HumText>
      <StepInput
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
  onChanged,
  onCancel,
  onSubmit,
}: {
  data: PhoneWorkOrders;
  order: WorkOrderNode;
  events: readonly WorkOrderEvent[];
  onChanged: (changed: boolean) => void;
  onCancel: () => void;
  onSubmit: (change: PriorityChange) => WorkOrderResult;
}) {
  const { colors } = useShell();
  const [picked, setPicked] = useState<Priority>(order.priority);
  const [reason, setReason] = useState("");
  useFormChanged(useSentDraft({ picked, reason }).changed, onChanged);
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
      <StepInput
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
  onChanged,
  onCancel,
  onSaved,
}: {
  data: PhoneWorkOrders;
  order: WorkOrderNode;
  /** Opened from a move to Scheduled: the day and shift are required (WO rule 7). */
  schedule?: "schedule" | "back";
  onChanged: (changed: boolean) => void;
  onCancel: () => void;
  /** False when what came after the save (the move) didn't go through. */
  onSaved: () => boolean;
}) {
  const { colors } = useShell();
  const [form, setForm] = useState<PlanForm>(() => planFormOf(order));
  const [inviting, setInviting] = useState(false);
  const draft = { ...form, assignee_ids: [...form.assignee_ids].sort() };
  const { changed, setSent } = useSentDraft(draft);
  useFormChanged(changed || inviting, onChanged);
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
    else {
      setSent(draft);
      if (!onSaved()) setProblem(words.planProblems.needs_schedule);
    }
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
        <FieldLabel>{words.otherTechnicians}</FieldLabel>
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
                  pressedStyle={{ backgroundColor: colors.surfaceElevated }}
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
                  <ChosenMark chosen={on} many />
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
            onChanged={setInviting}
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
        <FieldLabel>{words.day}</FieldLabel>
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
                styles.dayChoice,
                choiceLook(colors, form.day === d.day, {
                  x: spacing.md,
                  y: spacing.sm,
                }),
              ]}
            >
              <HumText
                type="body"
                color={form.day === d.day ? colors.link : colors.textPrimary}
                style={form.day === d.day && styles.strong}
              >
                {d.label}
              </HumText>
            </Press>
          ))}
        </View>
      </View>
      <StepInput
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
        <StepInput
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
  ref,
  value,
  error,
  onChange,
}: {
  /** The first level. */
  ref?: Ref<HostInstance>;
  value: Urgency | null;
  error: string | null;
  onChange: (urgency: Urgency) => void;
}) {
  const { colors } = useShell();
  return (
    <View style={styles.field}>
      <FieldLabel>{words.urgency}</FieldLabel>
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
              ref={i === 0 ? ref : undefined}
              label={`${urgencyLabels[u]}, ${urgencyLines[u]}`}
              role="radio"
              state={{ checked: u === value }}
              onPress={() => onChange(u)}
              pressedStyle={{ backgroundColor: colors.surfaceElevated }}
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
              <ChosenMark chosen={u === value} />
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

/** The form's fields that can hold a save back, down the page. */
const formFields = [
  "place",
  "title",
  "hours",
  "headcount",
  "labour_override",
  "urgency",
  "priority_reason",
  "description",
] as const satisfies readonly (keyof DraftProblems)[];

function WorkOrderForm({
  data,
  order,
  source: held,
  checklistFollowUp,
  askDraft,
  onCancel,
  onSaved,
}: {
  data: PhoneWorkOrders;
  order: WorkOrderNode | null;
  source?: WorkOrderNode;
  checklistFollowUp?: ChecklistFollowUp;
  askDraft?: AskReview["draft"];
  onCancel: () => void;
  onSaved: (id: string) => void;
}) {
  const { colors, platform, reduceMotion } = useShell();
  const topInset = useTopInset();
  const bottomInset = useBottomInset();
  const ios = platform === "ios";
  const editing = order !== null;
  const webOnly = awaitsSubmitAgain(order?.approval);
  // A drafted follow-up names its job itself: this phone may not hold it.
  const source = askDraft
    ? { ...askDraft.source, asset_id: askDraft.asset_id }
    : held;
  const [draft, setDraft] = useState<WorkOrderDraft>(() =>
    order
      ? draftOf(order)
      : emptyDraft(
          askDraft
            ? askOrderDraft(askDraft, data.assets)
            : held && {
                on: held.asset_id ? "asset" : "location",
                asset_id: held.asset_id,
                location_id: held.location_id,
                ...(checklistFollowUp && {
                  work_type: checklistFollowUp.work_type,
                  title: checklistFollowUp.title,
                  description: checklistFollowUp.description,
                }),
              },
        ),
  );
  const { changed } = useSentDraft(draft);
  const leaveForm = useLeaveForm(changed, order && codeOf(order));
  const close = () => leaveForm(onCancel);
  const [tried, setTried] = useState(false);
  // Someone's answer to the step may have synced while this form was open.
  const answered =
    checklistFollowUp && held && data.checklist
      ? followUpProblem(
          data.checklist.read(held),
          data.orders,
          checklistFollowUp,
        )
      : null;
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
  const toFix = useProblemFocus<(typeof formFields)[number]>();
  const save = () => {
    if (webOnly || answered) return;
    setTried(true);
    const found = draftProblems(draft, editing, given);
    const first = formFields.find((field) => found[field]);
    if (first) return toFix.focus(first);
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
      animationType={reduceMotion ? "fade" : "slide"}
      presentationStyle={ios ? "formSheet" : "fullScreen"}
      onRequestClose={close}
    >
      <KeyboardRoom
        style={[
          styles.fill,
          {
            backgroundColor: colors.canvas,
            paddingTop: ios ? spacing.md : topInset,
          },
        ]}
      >
        {/* The title comes first to the screen reader, as in SheetHeader. */}
        <View style={styles.formHead}>
          <HumText
            type="title-section"
            color={colors.textPrimary}
            accessibilityRole="header"
            maxScale={recordTextMaxScale}
            style={styles.formTitle}
          >
            {title}
          </HumText>
          <View style={styles.nav}>
            <SheetDismiss
              cancel={words.cancel}
              close={words.close}
              onPress={close}
            />
            <BarButton
              label={act}
              strong
              align="end"
              disabled={webOnly || answered !== null}
              onPress={save}
            />
          </View>
        </View>
        <SheetScrollView
          ref={toFix.scroll}
          contentContainerStyle={[
            styles.body,
            { paddingBottom: bottomInset + spacing["3xl"] },
          ]}
          keyboardShouldPersistTaps="handled"
        >
          {webOnly ? (
            <StepNote>{t("mobile.approvals.planner")}</StepNote>
          ) : null}
          {answered ? (
            <StepNote icon="alert" color={colors.redlineText}>
              {words.why[answered]}
            </StepNote>
          ) : null}
          {source ? (
            <>
              <HumText type="body" color={colors.textPrimary}>
                {words.followUpOf(
                  codeOf(source),
                  creditedWords(source.title, source.title_by),
                )}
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
              <FieldLabel>{words.workIsOn}</FieldLabel>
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
                  ref={toFix.choice("place")}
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
                    ref={toFix.choice("place")}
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
          <StepInput
            inputRef={toFix.input("title")}
            label={words.title}
            value={draft.title}
            onChange={(title) => set({ title })}
            error={
              problems.title ? words.problems[`title_${problems.title}`] : null
            }
          />
          <StepInput
            inputRef={toFix.input("hours")}
            label={words.hoursLabel}
            help={words.hoursHelp}
            value={draft.hours}
            keyboard="decimal-pad"
            onChange={(hours) => set({ hours })}
            error={
              problems.hours ? words.problems.estimated_hours_not_hours : null
            }
          />
          {data.may("planWorkOrders") ? (
            <>
              <StepInput
                inputRef={toFix.input("headcount")}
                label={labourCopy.crewSize}
                help={labourCopy.crewSizeHelp}
                value={draft.headcount}
                keyboard="number-pad"
                onChange={(headcount) => set({ headcount })}
                error={problems.headcount ? labourCopy.crewSizeProblem : null}
              />
              <StepInput
                inputRef={toFix.input("labour_override")}
                label={labourCopy.overrideLabel}
                help={labourCopy.overrideHelp(calculatedLabourText(draft))}
                value={draft.labour_override}
                keyboard="decimal-pad"
                onChange={(labour_override) => set({ labour_override })}
                error={
                  problems.labour_override ? labourCopy.overrideProblem : null
                }
              />
              {draft.labour_override.trim() === "" ? null : (
                <TextButton
                  align="start"
                  label={labourCopy.useCalculated}
                  onPress={() => set({ labour_override: "" })}
                />
              )}
            </>
          ) : null}
          {editing ? null : (
            <UrgencyList
              ref={toFix.choice("urgency")}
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
            <StepInput
              inputRef={toFix.input("priority_reason")}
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
          <StepInput
            inputRef={toFix.input("description")}
            label={words.problemOptional}
            value={draft.description}
            multiline
            onChange={(description) => set({ description })}
            error={
              problems.description ? words.problems.description_too_long : null
            }
          />
          {webOnly ? null : (
            <HumText type="body" color={colors.textSecondary}>
              {editing ? words.editFooter : words.formFooter}
            </HumText>
          )}
        </SheetScrollView>
      </KeyboardRoom>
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
    <Section
      flush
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
    </Section>
  );
}

export function PhoneAssetDowntime({
  data,
  assetId,
  onOpenOrder,
}: {
  data: PhoneWorkOrders;
  assetId: string;
  onOpenOrder: ComponentProps<typeof StopsSection>["onOpenOrder"];
}) {
  const asset = data.assets.find((a) => a.id === assetId);
  if (!asset) return null;
  const { granted, mine } = stopRights(data, asset);
  const running = data.stopsOf?.(assetId)[0]?.restarted_at === null;
  // Someone who may record one anywhere here has the button under `Report a problem`.
  const linked = granted || running ? [] : mine;
  return (
    <View style={[styles.assetWork, styles.inset]}>
      <StopsSection
        key={assetId}
        data={data}
        asset={asset}
        orderId={linked.length === 1 ? linked[0]?.id : undefined}
        onOpenOrder={onOpenOrder}
      />
      {linked.length > 1 ? (
        <Group
          title={t(
            "mobile.work-orders.WorkOrdersScreen.PhoneAssetDowntime.title",
          )}
        >
          {linked.map((order) => (
            <View key={order.id} style={styles.linkRow}>
              <TextButton
                label={`${codeOf(order)} · ${creditedWords(order.title, order.title_by)}`}
                onPress={() => onOpenOrder(order.id)}
                align="start"
              />
            </View>
          ))}
        </Group>
      ) : null}
    </View>
  );
}

export function AssetWorkSection({
  data,
  assetId,
  open,
  history,
  childAssets,
  reasonOf,
  onOpen,
}: {
  data: Pick<PhoneWorkOrders, "schedule" | "timeZone" | "assets">;
  assetId: string;
  open: readonly WorkOrderNode[];
  history: readonly WorkOrderNode[];
  childAssets: number;
  /** A Cancelled work order's reason, shown in quotes (#144-14). */
  reasonOf: (id: string) => string | null;
  onOpen: (id: string) => void;
}) {
  const { colors, platform, fontScale } = useShell();
  const large = fontScale >= largeTextScale;
  const choice = useQueueChoice();
  const [direct, setDirect] = useState(false);
  const onlyHere = childAssets > 0 && direct;
  const assets = new Map(data.assets.map((row) => [row.id, row]));
  const rows = (list: readonly WorkOrderNode[]) =>
    list.map((w) => {
      const reason = w.status === "cancelled" ? reasonOf(w.id) : null;
      const child =
        w.asset_id && w.asset_id !== assetId
          ? assets.get(w.asset_id)
          : undefined;
      const meta = [child?.code, child?.name, workTypeLabels[w.work_type]]
        .filter(Boolean)
        .join(" · ");
      const locked = isLocked(w.status);
      const plan = locked ? null : planMeta(w, data.schedule, large);
      const date = locked ? lockedWhen(w, data.timeZone) : null;
      const approval = approvalStateOf(w);
      const waitingFor = hasUnmetChecks(w) ? startReadiness(w.readiness) : null;
      return (
        <Press
          key={w.id}
          label={[
            codeOf(w),
            creditedWords(w.title, w.title_by),
            workOrderStatusLabels[w.status],
            approvalSpoken(w),
            meta,
            locked ? null : words.priority(w.priority),
            date,
            plan?.needsDayAndShift ? NEEDS_DAY_AND_SHIFT : null,
            plan?.text,
            waitingFor ? readinessLineOf(w) : null,
            reason,
            workOrderPill(w.sync, w.media)?.label,
          ]
            .filter(Boolean)
            .join(", ")}
          onPress={() => onOpen(w.id)}
          pressedStyle={{ backgroundColor: colors.surfaceElevated }}
          style={styles.orderRow}
        >
          <WorkRowHeading order={w} />
          <HumText type="body" color={colors.textSecondary}>
            {dottedText(meta)}
          </HumText>
          {date ? (
            <HumText type="meta" color={colors.textSecondary}>
              {date}
            </HumText>
          ) : (
            <PlanMetaLine meta={plan} large={large} />
          )}
          {approval ? (
            <StatusLine
              size="row"
              icon={approval.icon}
              label={approval.label}
              color={
                approval.tone === "amber"
                  ? colors.amberText
                  : colors.textSecondary
              }
            />
          ) : null}
          {waitingFor ? <ReadinessPreview start={waitingFor} /> : null}
          {reason ? (
            <HumText type="body" color={colors.textMuted}>
              {words.quoted(reason)}
            </HumText>
          ) : null}
          <SyncTag order={w} />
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
  const { open: shownOpen, history: shownHistory } = assetWorkScope(
    look,
    onlyHere ? assetId : null,
  );
  const note =
    childAssets > 0 && !onlyHere
      ? words.includesChildren(childAssets)
      : undefined;
  return (
    <View style={[styles.assetWork, platform === "ios" && styles.inset]}>
      {childAssets > 0 && large ? (
        <View
          style={[styles.orderLine, platform === "android" && styles.inset]}
        >
          {choice(
            t("mobile.workQueue.assetOnly"),
            onlyHere,
            () => setDirect(!direct),
            onlyHere ? "check" : undefined,
          )}
        </View>
      ) : null}
      <Section
        title={words.openWork}
        count={shownOpen.length}
        foot={note}
        action={
          childAssets > 0 && !large
            ? {
                label: onlyHere
                  ? t("mobile.workQueue.children")
                  : t("mobile.workQueue.assetOnly"),
                icon: onlyHere ? "layers" : "assets",
                onPress: () => setDirect(!direct),
              }
            : undefined
        }
      >
        {shownOpen.length > 0 ? (
          rows(shownOpen)
        ) : (
          <Empty text={words.noOpenWork} />
        )}
      </Section>
      <Section
        foldable
        title={words.workHistory}
        count={shownHistory.length}
        foot={note}
      >
        {shownHistory.length > 0 ? (
          rows(shownHistory)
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
  target,
  title,
  note,
  children,
  headingRef,
}: {
  target?: WorkTarget;
  headingRef?: RefObject<ComponentRef<typeof HumText> | null>;
  title?: string;
  note?: string | null;
  children: ReactNode;
}) {
  const { colors } = useShell();
  const items = Children.toArray(children).filter(isValidElement);
  return (
    <View {...target} style={styles.group}>
      {title ? (
        <HumText
          ref={headingRef}
          type="row-title"
          color={colors.textPrimary}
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
  agentSet?: readonly string[] | undefined;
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
  onChanged,
  onGuest,
}: {
  invite: NonNullable<PhoneWorkOrders["inviteGuest"]>;
  onChanged: (changed: boolean) => void;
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
  useFormChanged(
    url === null && Object.values(form).some((text) => text !== ""),
    onChanged,
  );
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
            <ActionButton
              tone="secondary"
              label={shared ? words.guestInviteShared : words.copyGuestInvite}
              icon="share"
              onPress={() => void invite.share(url).then(setShared)}
            />
          ) : (
            <PrimaryButton
              label={shared ? words.guestInviteShared : words.copyGuestInvite}
              onPress={() => void invite.share(url).then(setShared)}
            />
          )}
        </>
      ) : (
        <>
          <StepInput
            label={words.guestName}
            value={form.name}
            onChange={(name) => setForm({ ...form, name })}
          />
          <StepInput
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

export function Choice<T extends string | null>({
  ref,
  label,
  value,
  placeholder,
  error,
  options,
  onChange,
  disabled,
}: {
  ref?: Ref<HostInstance>;
  label: string;
  value: T;
  placeholder?: string;
  error?: string | null;
  options: readonly { value: T; label: string; sub?: string }[];
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  const { colors, platform, type } = useShell();
  const ios = platform === "ios";
  const [open, setOpen] = useState(false);
  const chosen = options.find((o) => o.value === value);
  const optionId = (option: T) => (option === null ? "" : `v:${option}`);
  return (
    <View style={styles.field}>
      <FieldLabel>{label}</FieldLabel>
      <Press
        ref={ref}
        label={`${label}: ${chosen?.label ?? placeholder ?? ""}`}
        state={{ disabled, expanded: open && !disabled }}
        pressedStyle={{ backgroundColor: colors.surfaceSubtle }}
        onPress={
          disabled
            ? undefined
            : () => {
                Keyboard.dismiss();
                setOpen(true);
              }
        }
        style={[
          styles.inline,
          fieldBox(colors, platform, { wrong: !!error }),
          fieldPadding(platform, 1),
          disabled && { backgroundColor: colors.surfaceSubtle },
        ]}
      >
        <View style={styles.fill}>
          <HumText
            type="body-large"
            text={type.fact}
            color={chosen ? colors.textPrimary : colors.textMuted}
          >
            {chosen?.label ?? placeholder ?? ""}
          </HumText>
          {chosen?.sub ? (
            <HumText type="meta" tabular color={colors.textSecondary}>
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
        <OptionSheet
          title={label}
          selected={optionId(value)}
          options={options.map((o) => ({
            id: optionId(o.value),
            label: o.label,
            ...(o.sub ? { detail: o.sub } : {}),
          }))}
          onPick={(id) => {
            const picked = options.find((o) => optionId(o.value) === id);
            if (picked) onChange(picked.value);
            setOpen(false);
          }}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </View>
  );
}

const sheetRadius = 28;

const styles = StyleSheet.create({
  fill: { flex: 1 },
  shrink: { flexShrink: 1 },
  stack: { gap: spacing.md },
  strong: { fontWeight: "600" },
  centred: { textAlign: "center" },
  formHead: { flexDirection: "column-reverse" },
  formTitle: { paddingHorizontal: screenMargin, paddingBottom: spacing.sm },
  nav: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
    minHeight: 48,
    paddingHorizontal: screenMargin,
    paddingBottom: spacing.sm,
  },
  sheetHead: { paddingHorizontal: screenMargin },
  body: { padding: screenMargin, gap: spacing.lg },
  titleBlock: { gap: spacing.sm },
  problem: { gap: spacing.unit, marginTop: spacing.sm },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  // Gloved floor controls (#150): 50pt.
  floorRow: { minHeight: 50 },
  dayChoice: {
    minHeight: phoneSizes.check.buttonHeight,
    justifyContent: "center",
  },
  empty: {
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing["3xl"],
  },
  group: { gap: spacing.sm },
  groupBox: {
    overflow: "hidden",
    borderWidth: 1,
    borderRadius: phoneSizes.card.radius,
    paddingHorizontal: spacing.unit,
  },
  divider: { height: 1, marginLeft: -spacing.unit, marginRight: -spacing.unit },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 56,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  assetRow: { paddingHorizontal: spacing.lg },
  none: {
    minHeight: 48,
    justifyContent: "center",
    paddingHorizontal: spacing.md,
  },
  orderRow: {
    padding: spacing.lg,
    gap: 6,
  },
  orderLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    flexWrap: "wrap",
  },
  queueChoice: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    minHeight: phoneSizes.check.buttonHeight,
    gap: 6,
    maxWidth: "100%",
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
  refused: {
    gap: spacing.sm,
    borderWidth: 1,
    borderRadius: phoneSizes.card.radius,
    padding: phoneSizes.panel.padding,
  },
  refusedTitle: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  refusedActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: spacing.lg,
  },
  history: { gap: spacing.sm },
  historyBox: { padding: spacing.md },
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
  linkRow: { paddingHorizontal: spacing.md, paddingVertical: spacing.unit },
  clipDetail: { overflow: "hidden" },
  footer: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  footerStacked: { flexDirection: "column", alignItems: "stretch" },
  sheetRoom: { flex: 1, justifyContent: "flex-end" },
  sheet: {
    gap: spacing.md,
    paddingHorizontal: screenMargin,
    paddingTop: spacing.md,
    borderTopLeftRadius: sheetRadius,
    borderTopRightRadius: sheetRadius,
  },
  sheetBar: { flexDirection: "row", minHeight: 44 },
  sheetRows: { flexGrow: 1, flexShrink: 1 },
  handle: {
    alignSelf: "center",
    width: 32,
    height: 4,
    borderRadius: radius.pill,
  },
  field: { gap: spacing.sm },
  inline: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
});
