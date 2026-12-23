import type {
  AskDraft,
  ReservationClient,
  ReservationSource,
  ShortagePurchase,
} from "@hum/session";
import {
  type Action,
  checkList,
  closeOutMay,
  closeOutRole,
  confirmForCandidates,
  currentSite,
  defaultHoldReasons,
  type HoldableStatus,
  type HoldReason,
  hasDayAndShift,
  historyOf,
  hoursText,
  type InviteGuestRequest,
  initials,
  isHoldable,
  isLocked,
  labourCopy,
  latestEvent,
  type MediaKind,
  madeFromPm,
  mainPhotoPath,
  mayAttachMedia,
  mayHere,
  mayRecordChecklist,
  mayRecordDowntimeOn,
  moveFrom,
  NEEDS_DAY_AND_SHIFT,
  needsDayAndShift,
  type PmOrderSource,
  type Priority,
  pmOrderSource,
  pmPartLine,
  priorities,
  type ReadinessCheckName,
  readinessCheckLabels,
  readinessCount,
  reservationAccess,
  routeProgress,
  type Session,
  shownAt,
  siteClock,
  siteDayTime,
  siteStepTime,
  siteToday,
  stepperOf,
  type TimeEntryInput,
  unmetChecks,
  urgencyLabels,
  type WorkOrder,
  type WorkOrderDetail,
  type WorkSubType,
  workOrderStatusLabels,
  workTypeLine,
} from "@hum/session";
import {
  Fragment,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Badge } from "@/badge.tsx";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@/item.tsx";
import { Menu, MenuItem, MenuTrigger } from "@/menu.tsx";
import {
  type KeptChoices,
  keptChoices,
  restoreWorkOrderScroll,
} from "../activity-return.ts";
import { fieldMarkOf } from "../agent-grants-model.ts";
import type { AgentProposalsApi } from "../agent-proposals-api.ts";
import {
  ChipMenu,
  ChipMenuRows,
  MenuOption,
} from "../audit/AuditTrailPage.tsx";
import {
  RecordActivity,
  type RecordActivityState,
  useRecordActivity,
} from "../audit/RecordActivity.tsx";
import {
  checklistBlock,
  stateOf as checklistStateOf,
  orderWalk,
  stepAnchor,
  stepsToDoOf,
} from "../checklist-model.ts";
import { draftConfirmation, draftOpen } from "../close-out-draft-model.ts";
import { closeOutTimeRows } from "../close-out-model.ts";
import { FieldMark, OpenClashes } from "../conflicts/FieldReview.tsx";
import { RecordProposals } from "../conflicts/RecordProposals.tsx";
import {
  ReviewBadge,
  ReviewBanner,
  ReviewContext,
} from "../conflicts/ReviewBanner.tsx";
import {
  type CostParts,
  CostSection,
  CostStack,
  CostStrip,
} from "../cost/CostSection.tsx";
import { createCostApi } from "../cost-api.ts";
import { WorkOrderDocuments } from "../documents/WorkOrderDocuments.tsx";
import type { DocumentsApi } from "../documents-api.ts";
import { createGuestsApi } from "../guest-api.ts";
import { ShortagePurchaseDialog } from "../LivePurchaseDraft.tsx";
import { AssetPicture } from "../locations/AssetPicture.tsx";
import { AssetStatePill } from "../locations/AssetStatePill.tsx";
import { lookIsNext } from "../look.ts";
import { mediaCopy } from "../media-copy.ts";
import {
  closeWaits,
  type MediaItem,
  mediaItems,
  uploadCardOf,
  type Viewer,
} from "../media-model.ts";
import { PartIssues } from "../parts/PartIssues.tsx";
import type { PartsApi } from "../parts-api.ts";
import { copyText } from "../people/CopyLink.tsx";
import { BreakInPill } from "../planner/BreakIn.tsx";
import { PlannerWeekPage } from "../planner/PlannerWeekPage.tsx";
import { provenancePoints } from "../pm-meter-copy.ts";
import { LeaveDialog } from "../priority/PrioritySettingsPage.tsx";
import { readinessCopy } from "../readiness-copy.ts";
import {
  mayChooseChecks,
  readinessRows,
  startPrompt,
} from "../readiness-model.ts";
import {
  barPrimaryOf,
  blockedReasonOf,
  crumbOf,
  focusAfterResume,
  headerOf,
  lastOrderOn,
  lateSettled,
  leadBlockOf,
  leadStateOf,
  leadTimerOf,
  type OpenedFrom,
  overflowActions,
  pagerOf,
  type RecordLayout,
  type RecordSection,
  recordLayoutOf,
  recordSectionsOf,
  templateWeight,
} from "../record-page-model.ts";
import { seesRequesterAddress } from "../request-view-model.ts";
import {
  type Board,
  BoardSwitch,
  TriagePage,
} from "../requests/TriagePage.tsx";
import { Icon } from "../shell/Icon.tsx";
import {
  EmptyView,
  LoadFailed,
  OfflineNote,
  QuietLine,
  TryAgain,
} from "../shell/States.tsx";
import type { ToastAction } from "../shell/Toast.tsx";
import { isFilterShortcut, type Layout } from "../shell-model.ts";
import { statesCopy } from "../states-copy.ts";
import { loadFailureBody } from "../states-model.ts";
import type { TriageApi } from "../triage-api.ts";
import { draftLeaveIntro, unsavedDraft } from "../unsaved-draft.ts";
import { holdCopy } from "../work-order-hold-copy.ts";
import {
  HOLD_GUARD_MS,
  type HoldPanelView,
  holdFailureMessage,
  holdPanelOf,
  mayHoldOrder,
  offeredHoldReasons,
  RESUME_GUARD_MS,
  stoppedTimersWarning,
  type TimeStripView,
  timeStripOf,
} from "../work-order-hold-model.ts";
import { mediaContentPath, type WorkOrdersApi } from "../work-orders-api.ts";
import { workOrdersCopy as words } from "../work-orders-copy.ts";
import {
  activityNote,
  cardDayAndShift,
  clockTime,
  codeOf,
  costRefreshKey,
  defaultOrderDisplay,
  humPriority,
  initialQueue,
  listPlanCells,
  type MoveOption,
  mayChangePriority,
  mayEdit,
  mayForOrder,
  mayPlan,
  mayReopen,
  moveOpensPlan,
  moveOptions,
  noReadOf,
  type OrderDisplay,
  planBlock,
  priorityChipText,
  priorityHeader,
  type QueueFilters,
  queueOf,
  refusalReloads,
  refusalText,
  shownDetail,
  togglePriority,
  type WorkOrderDialog,
  type WorkOrderView,
  workOrdersEmptyOf,
} from "../work-orders-model.ts";
import { AssetDowntimePanel, StoppedSignal } from "./AssetDowntime.tsx";
import { AssignBinCount } from "./AssignBinCount.tsx";
import { ChecklistSection } from "./ChecklistSection.tsx";
import {
  CloseOutEditor,
  type CloseOutSettingState,
  CloseOutSummary,
} from "./CloseOutSection.tsx";
import {
  HoldPanel,
  PutOnHoldDialog,
  TimeEntryDialog,
  TimeWorkedStrip,
} from "./HoldPanel.tsx";
import { PartsRequired, useLiveReservations } from "./PartsRequired";
import { ReportPhotos } from "./ReportPhotos.tsx";
import { RouteWalk } from "./RouteWalk.tsx";
import { TimeEntries } from "./TimeCategoryCorrection.tsx";
import { useChecklist } from "./useChecklist.ts";
import { useWorkOrders } from "./useWorkOrders.ts";
import {
  MoreMenu,
  type PlanContext,
  StatusPopover,
  type WorkAsset,
  WorkOrderDialogs,
  type WorkPlace,
} from "./WorkOrderDialogs.tsx";

const focusable =
  'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

/** How often a drafting close-out is read again (#165). */
const DRAFT_POLL_MS = 4000;

import { t } from "@hum/i18n/web";
import { Kbd } from "@/kbd.tsx";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { pmOrderPausedBy } from "../pm-state-model.ts";
import { PmOrderFlag } from "../pms/PmSwitch.tsx";
import { onChoice } from "../segments.ts";
import { OrderTable, useOrderRegister } from "./OrderTable.tsx";
import {
  OrderColumns,
  QueueControls,
  QueueLayout,
  UnmetChecks,
} from "./QueueControls.tsx";
import { QueuePane } from "./QueuePane.tsx";
import { byFinishTime, groupsByFinish, queueList } from "./queue-groups.ts";
import { filtersBeyondTab } from "./queue-tabs.ts";
import {
  LeadAction,
  NextStepBlock,
  RecordPager,
  RecordWatch,
  type RowButton,
  useRecordWidth,
} from "./RecordPage.tsx";
import {
  BookingLines,
  ChecksPanel,
  MachinePanel,
  NeedsSchedule,
  RailValue,
  RecordDetails,
  RecordTitle,
  type StartHere,
  useJustStarted,
} from "./RecordPanels.tsx";
import { RecordSkeleton, TitleSkeleton } from "./RecordSkeleton.tsx";
import { useArrowFollow } from "./useArrowFollow.ts";
import { VoiceNote } from "./VoiceNote.tsx";
import { StatusPill } from "./WorkOrderStatusPill.tsx";
/** What the person chose here, kept for a Back or Forward's fresh mount (#768). */
export interface WorkOrderChoices {
  board: Board;
  shown: WorkOrderView;
  query: string;
  chosen: Priority[];
  filters: QueueFilters;
  dense: boolean;
  display: OrderDisplay;
  wideQueue: boolean;
  railTab: "details" | "activity";
  /** Activity's Kind. */
  kind: string | null;
  scroll: { list: number; queue: number };
}

/** The board to open once: the queue, its new work order form (#1285), the week, one of its days (#1312), or the week with its recovery plan (#1265). */
export type WorkOrdersOpening =
  | boolean
  | "new"
  | "week"
  | { weekDay: string }
  | { recoveryWeek: string };

export interface WorkOrdersPageProps {
  reservationClient?: ReservationClient;
  purchaseParts?: PartsApi | undefined;
  onOpenPurchaseOrder?: ((id: string, allocated: boolean) => void) | undefined;
  onOpenPurchaseRequest?: ((id: string) => void) | undefined;
  reservations?: ReservationSource;
  session: Session;
  personId: string;
  api: WorkOrdersApi;
  /** Triage (#168): shown only to a person who triages requests here. */
  triage?: TriageApi;
  assets: readonly WorkAsset[];
  assetTypes: ReadonlyMap<string, { drawing: string | null }>;
  places: readonly WorkPlace[];
  online: boolean;
  layout: Layout;
  filterRef: RefObject<HTMLInputElement | null>;
  drawer: { open: boolean; onOpen: () => void; onClose: () => void };
  notify: (text: string, done?: boolean, action?: ToastAction) => void;
  onRefused: () => void;
  opening: string | null;
  onOpened: () => void;
  /** The work order on screen, for Going back (#768). */
  onSelected?: (id: string | null) => void;
  /** The board on screen, for what Ask Hum is about (M5). */
  onBoard?: (board: Board) => void;
  /** The person's choices, kept across the mounts a Back or Forward counts (#768). */
  kept: {
    ref: RefObject<KeptChoices<WorkOrderChoices> | null>;
    replays: number;
  };
  /** Open the Requests board, or one request on it, once. */
  requestsOpening?: boolean | string;
  onRequestsOpened?: () => void;
  workOrdersOpening?: WorkOrdersOpening;
  onWorkOrdersOpened?: () => void;
  onOpenAsset: (id: string) => void;
  /** Opens the PM a work order was made from (#518). */
  onOpenPm?: (id: string) => void;
  sourceBack?: { orderId: string; label: string; onBack: () => void };
  /** Opens the exact PM version an order carries, with Back to the order (#521). */
  onOpenPmVersion?: (
    id: string,
    number: number,
    from: { workOrderId: string; code: string },
  ) => void;
  onDowntimeChanged: () => void;
  /** Opens Settings › Crews & shifts, read-only for most roles (#157). */
  onCrews?: () => void;
  /** Instructions and documents (#173). */
  documents?: DocumentsApi;
  /** Outside agents' waiting proposals, shown on the record (#572). */
  proposals?: AgentProposalsApi;
  onProposalCountsChanged?: () => void;
  /** Ask Hum's checked draft, open in the create form until closed or saved (M5). */
  review?: { draft: AskDraft; saved: () => void; onClose: () => void };
  /** Asks Hum about the open work order. */
  onAsk?: (orderId: string) => void;
}

export function WorkOrdersPage({
  reservationClient,
  purchaseParts,
  onOpenPurchaseRequest,
  onOpenPurchaseOrder,
  reservations,
  session,
  personId,
  api,
  triage,
  assets,
  assetTypes,
  places,
  online,
  layout,
  filterRef,
  drawer,
  notify,
  onRefused,
  opening,
  onOpened,
  onSelected,
  onBoard,
  kept,
  requestsOpening = false,
  onRequestsOpened,
  workOrdersOpening = false,
  onWorkOrdersOpened,
  onOpenAsset,
  onOpenPm,
  sourceBack,
  onOpenPmVersion,
  onDowntimeChanged,
  onCrews,
  documents,
  proposals,
  onProposalCountsChanged,
  review,
  onAsk,
}: WorkOrdersPageProps) {
  const site = currentSite(session);
  const compact = layout === "compact";
  const recordWidth = useRecordWidth();
  const next = lookIsNext();
  const recordLayout = recordLayoutOf(
    next && recordWidth === "mid" ? "single" : recordWidth,
  );
  const pinned = recordLayout.leadButton === "bar";
  const listBeside = next && (recordWidth === "wide" || recordWidth === "mid");
  const noRead = noReadOf(session);
  const reads = noRead === null;
  const [restored] = useState(() =>
    keptChoices(kept.ref.current, site.id, kept.replays),
  );
  const [board, setBoard] = useState<Board>(restored?.board ?? "work_orders");
  const [requestOpening, setRequestOpening] = useState<string | null>(null);
  const [recovery, setRecovery] = useState<{
    week: string;
    started: boolean;
  } | null>(null);
  const [weekDay, setWeekDay] = useState<string | undefined>();
  const works = useWorkOrders({
    api,
    siteId: site.id,
    online,
    active: reads,
    refreshProjection: board === "work_orders",
    watchQueue: board === "work_orders" && mayHere(session, "planWorkOrders"),
  });
  const { list, details, loadDetail, reload } = works;
  const view = list.kind === "loading" ? null : list.view;
  const orders = view?.work_orders ?? [];
  const breakIn = useMemo(
    () => new Set(view?.break_in_work_order_ids),
    [view?.break_in_work_order_ids],
  );
  const subTypes = view?.sub_types ?? [];
  const [cataloguePresence, setCataloguePresence] = useState<{
    orderId: string;
    hasParts: boolean;
  } | null>(null);
  const onCataloguePresence = useCallback(
    (orderId: string, hasParts: boolean) => {
      setCataloguePresence({ orderId, hasParts });
    },
    [],
  );
  const may = useCallback((a: Action) => mayHere(session, a), [session]);
  // Hidden, not greyed, for anyone who doesn't triage (`147`).
  const triages = triage !== undefined && may("triageRequests");
  // Planner, Supervisor, Manager and Admin invite a guest where work is assigned (#176).
  const guestsApi = useMemo(() => createGuestsApi(), []);
  const costApi = useMemo(() => createCostApi(), []);
  const invitesGuests = may("inviteContractorGuest");
  const plan = useMemo<PlanContext>(
    () => ({
      shifts: view?.shifts ?? [],
      crews: view?.crews ?? [],
      people: view?.people ?? [],
      ...(invitesGuests && {
        inviteGuest: (request: InviteGuestRequest) =>
          guestsApi.invite(site.id, request),
        today: siteToday(new Date(), site.time_zone),
      }),
    }),
    [view, invitesGuests, guestsApi, site.id, site.time_zone],
  );
  const roles = useMemo(
    () => [
      ...(session.rolesAt[session.currentSiteCode] ?? []),
      ...(session.companyRole ? [session.companyRole] : []),
    ],
    [session],
  );

  const [shown, changeView] = useState<WorkOrderView>(
    restored?.shown ?? "open",
  );
  const [filters, setFilters] = useState<QueueFilters>(
    restored?.filters ?? initialQueue,
  );
  const setShown = (next: WorkOrderView) => {
    if (next === shown) return;
    revealGroups();
    setFilters((previous) => ({ ...previous, notReady: false, statuses: [] }));
    changeView(next);
  };
  // A category correction writes no time row, so it moves the cost key itself.
  const [categoryFixes, setCategoryFixes] = useState(0);
  const [query, setQuery] = useState(restored?.query ?? "");
  const [chosen, setChosen] = useState<Priority[]>(restored?.chosen ?? []);
  const [selected, setSelected] = useState<string | null>(opening);
  const [openedFrom, setOpenedFrom] = useState<OpenedFrom>("elsewhere");
  const [dense, setDense] = useState(restored?.dense ?? false);
  const [display, setDisplay] = useState<OrderDisplay>(
    restored?.display ?? defaultOrderDisplay,
  );
  const revealGroups = () => {
    setDisplay((previous) =>
      previous.folded.length ? { ...previous, folded: [] } : previous,
    );
  };
  const searchQueue = (value: string) => {
    revealGroups();
    setQuery(value);
  };
  const [wideQueue, setWideQueue] = useState(restored?.wideQueue ?? false);
  const [resumeFocusFor, setResumeFocusFor] = useState<string | null>(null);
  const showFromList = useCallback((id: string) => {
    setOpenedFrom("list");
    setSelected(id);
  }, []);
  const arrows = useArrowFollow({
    selected,
    details,
    loadDetail,
    onShow: showFromList,
  });
  const { loadedAhead } = arrows;
  const checklist = useChecklist(api, reads ? selected : null, online);
  const checklistState =
    checklist.load.kind === "loaded"
      ? checklistStateOf(checklist.load.record)
      : null;
  const [missingChecklistFor, setMissingChecklistFor] = useState<string | null>(
    null,
  );
  const [dialog, setDialog] = useState<WorkOrderDialog | null>(null);
  const [popover, setPopover] = useState(false);
  const [more, setMore] = useState(false);
  const [moving, setMoving] = useState(false);
  const [moveProblem, setMoveProblem] = useState<string | null>(null);
  const [railTab, setRailTab] = useState<"details" | "activity">(
    restored?.railTab ?? "details",
  );
  const [nowIso, setNowIso] = useState(() => new Date().toISOString());
  const [holdReasons, setHoldReasons] = useState<readonly HoldReason[]>(
    defaultHoldReasons.reasons,
  );
  const [holdDialogOpen, setHoldDialogOpen] = useState(false);
  const [holdBusy, setHoldBusy] = useState(false);
  const [holdError, setHoldError] = useState<string | null>(null);
  const [timeEntry, setTimeEntry] = useState<{
    kind: "manual" | "stop";
    orderId: string;
    siteId: string;
  } | null>(null);
  const [startTimerBusy, setStartTimerBusy] = useState(false);
  const [startGuarded, setStartGuarded] = useState(false);
  /** The work order whose close-out is open in the sheet (#162, W1). */
  const [closingOut, setClosingOut] = useState<string | null>(null);
  // The confirm-for panel's Confirm is the view's one primary while it is open.
  const [confirmingFor, setConfirmingFor] = useState<string | null>(null);
  const onConfirmPanel = useCallback(
    (open: boolean) => setConfirmingFor(open ? selected : null),
    [selected],
  );
  const [closeOutSetting, setCloseOutSetting] = useState<CloseOutSettingState>({
    kind: "loading",
  });
  const [announcement, setAnnouncement] = useState("");
  const leadButtonRef = useRef<HTMLButtonElement>(null);
  const guardTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const statusRef = useRef<HTMLButtonElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const recordBody = useRef<HTMLDivElement>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const drawerId = useId();
  const railId = useId();
  const barReasonId = useId();
  const pinActionBar = useCallback((bar: HTMLDivElement | null) => {
    const shell = bar?.closest<HTMLElement>(".shell");
    if (!bar || !shell) return;
    const updateInset = () => {
      shell.style.setProperty(
        "--toast-action-bar-height",
        `${bar.offsetHeight}px`,
      );
    };
    const resize = new ResizeObserver(updateInset);
    resize.observe(bar);
    updateInset();
    return () => {
      resize.disconnect();
      shell.style.removeProperty("--toast-action-bar-height");
    };
  }, []);

  useEffect(() => {
    if (opening === null) return;
    setBoard("work_orders");
    setOpenedFrom("elsewhere");
    setSelected(opening);
    onOpened();
  }, [opening, onOpened]);

  useEffect(() => onSelected?.(selected), [selected, onSelected]);
  const boardShown = board === "requests" && !triages ? "work_orders" : board;
  useLayoutEffect(() => onBoard?.(boardShown), [boardShown, onBoard]);

  useEffect(() => {
    if (!requestsOpening) return;
    setRequestOpening(
      typeof requestsOpening === "string" ? requestsOpening : null,
    );
    setBoard("requests");
    onRequestsOpened?.();
  }, [requestsOpening, onRequestsOpened]);

  useEffect(() => {
    if (!workOrdersOpening) return;
    setRequestOpening(null);
    setSelected(null);
    const at = typeof workOrdersOpening === "object" ? workOrdersOpening : null;
    setRecovery(
      at && "recoveryWeek" in at
        ? { week: at.recoveryWeek, started: false }
        : null,
    );
    setWeekDay(at && "weekDay" in at ? at.weekDay : undefined);
    const creating = workOrdersOpening === "new";
    setBoard(workOrdersOpening === true || creating ? "work_orders" : "week");
    if (creating && online && may("planWorkOrders")) setDialog({ kind: "new" });
    onWorkOrdersOpened?.();
  }, [workOrdersOpening, onWorkOrdersOpened, online, may]);

  useEffect(() => {
    setPopover(false);
    setMore(false);
    setMoveProblem(null);
    setHoldDialogOpen(false);
    setHoldError(null);
    setTimeEntry(null);
    setClosingOut(null);
    setMissingChecklistFor(null);
    if (selected !== null && !loadedAhead(selected)) loadDetail(selected);
  }, [selected, loadDetail, loadedAhead]);

  // The site's close-out lists and required fields (#162), kept once read.
  const loadCloseOutSetting = useCallback(async () => {
    setCloseOutSetting((was) =>
      was.kind === "loaded" ? was : { kind: "loading" },
    );
    const result = await api.closeOutSetting(site.id);
    setCloseOutSetting((was) =>
      result.ok
        ? { kind: "loaded", setting: result.value }
        : was.kind === "loaded"
          ? was
          : { kind: "failed" },
    );
  }, [api, site.id]);
  useEffect(() => {
    if (reads && online) void loadCloseOutSetting();
  }, [reads, online, loadCloseOutSetting]);

  // Tick operational durations once a minute (DESIGN.md: never animate, out of live regions).
  useEffect(() => {
    if (!selected) return;
    setNowIso(new Date().toISOString());
    const id = setInterval(() => setNowIso(new Date().toISOString()), 60_000);
    return () => clearInterval(id);
  }, [selected]);

  useEffect(
    () => () => {
      if (guardTimer.current) clearTimeout(guardTimer.current);
    },
    [],
  );

  const armGuard = useCallback((ms: number) => {
    if (guardTimer.current) clearTimeout(guardTimer.current);
    setStartGuarded(true);
    guardTimer.current = setTimeout(() => {
      setStartGuarded(false);
      guardTimer.current = null;
    }, ms);
  }, []);

  const refreshHoldReasons = useCallback(async () => {
    const res = await works.holdReasons();
    if (res.ok) setHoldReasons(res.value.reasons);
  }, [works]);

  const row = orders.find((w) => w.id === selected);
  const state = selected === null ? undefined : details[selected];
  const detail = shownDetail(state, row);
  const order = detail?.work_order ?? null;
  // While Hum drafts the close-out (#165), read the work order again until
  // the draft is ready or failed.
  const drafting = detail?.closeout_draft?.state === "drafting";
  useEffect(() => {
    if (!drafting || !online || selected === null) return;
    const id = setInterval(() => loadDetail(selected), DRAFT_POLL_MS);
    return () => clearInterval(id);
  }, [drafting, online, selected, loadDetail]);
  const record = useRecordActivity(
    "work_order",
    order?.id ?? "",
    order ? `${codeOf(order)} ${order.title}` : "",
    order !== null,
    restored?.kind ?? null,
  );
  const liveReservations = useLiveReservations(
    reservations ? undefined : reservationClient,
    may("readSiteRecords") ? order?.id : undefined,
    site.id,
    personId,
    online,
    orders,
    () => {
      reload();
      record?.retry();
      if (order) loadDetail(order.id);
    },
  );

  const [partsRefresh, setPartsRefresh] = useState(0);
  const orderId = order?.id ?? null;
  const lateEntries = useContext(ReviewContext);
  const lateOpen =
    (orderId && lateEntries?.late("work_order", orderId)?.open) || 0;
  const lateSeen = useRef<{ id: string; open: number } | null>(null);
  const readAgain = useEffectEvent((id: string) => {
    reload();
    record?.retry();
    loadDetail(id);
    setPartsRefresh((n) => n + 1);
  });
  useEffect(() => {
    const now = orderId === null ? null : { id: orderId, open: lateOpen };
    if (now && lateSettled(lateSeen.current, now)) readAgain(now.id);
    lateSeen.current = now;
  }, [orderId, lateOpen]);

  // Where the list and the queue are scrolled (#768), followed as it changes.
  const scrolled = useRef({
    list: restored?.scroll.list ?? 0,
    queue: restored?.scroll.queue ?? 0,
  });
  useEffect(() => {
    const onScroll = (event: Event) => {
      const box = event.target;
      if (!(box instanceof HTMLElement)) return;
      if (box.classList.contains("wo-list-sheet"))
        scrolled.current.list = box.scrollTop;
      else if (box.classList.contains("wo-queue"))
        scrolled.current.queue = box.scrollTop;
    };
    document.addEventListener("scroll", onScroll, {
      capture: true,
      passive: true,
    });
    return () => document.removeEventListener("scroll", onScroll, true);
  }, []);
  // Either scroller can mount first. Restore it before its fresh rows paint.
  const pendingScroll = useRef<Partial<WorkOrderChoices["scroll"]>>({
    ...restored?.scroll,
  });
  useLayoutEffect(() => {
    if (!view || noRead) return;
    const pending = pendingScroll.current;
    if (pending.list === undefined && pending.queue === undefined) return;
    restoreWorkOrderScroll(pending, {
      list: document.querySelector<HTMLElement>(".wo-list-sheet"),
      queue: document.querySelector<HTMLElement>(".wo-queue"),
    });
  });
  useEffect(() => {
    kept.ref.current = {
      siteId: site.id,
      replays: kept.replays,
      choices: {
        board,
        shown,
        query,
        chosen,
        filters,
        dense,
        display,
        wideQueue,
        railTab,
        kind: record?.kind ?? null,
        scroll: scrolled.current,
      },
    };
  });

  const assetById = useMemo(
    () => new Map(assets.map((a) => [a.id, a])),
    [assets],
  );
  const asset = order?.asset_id ? assetById.get(order.asset_id) : undefined;
  const checklistRecord =
    checklist.load.kind === "loading" ? null : checklist.load.record;
  const walk = useMemo(
    () =>
      checklistRecord?.checkpoints.length
        ? orderWalk(checklistRecord, assetById)
        : null,
    [checklistRecord, assetById],
  );
  const isStopped = (work: WorkOrder) =>
    work.asset_id !== null &&
    assetById.get(work.asset_id)?.downtime?.restarted_at === null;
  const placeById = useMemo(
    () => new Map(places.map((p) => [p.id, p])),
    [places],
  );
  const placeText = (w: WorkOrder) => {
    const asset = w.asset_id ? assetById.get(w.asset_id) : undefined;
    if (asset) return [asset.code, asset.name].filter(Boolean).join(" · ");
    return placeById.get(w.location_id)?.name ?? words.none;
  };
  const drawingOf = (w: WorkOrder) => {
    const type = w.asset_id && assetById.get(w.asset_id)?.asset_type_id;
    return (type && assetTypes.get(type)?.drawing) || null;
  };
  /** The queue card's line 3: the asset's code, or the place when there is none. */
  const placeCode = (w: WorkOrder) => {
    const asset = w.asset_id ? assetById.get(w.asset_id) : undefined;
    return asset?.code ?? placeText(w);
  };
  const rowCodes = (w: WorkOrder) => {
    const asset = w.asset_id ? assetById.get(w.asset_id) : undefined;
    const place = asset?.code ?? placeById.get(w.location_id)?.code;
    return [codeOf(w), place].filter(Boolean).join(" · ");
  };

  const listed = queueOf(
    orders,
    shown,
    query,
    chosen,
    filters,
    (w) =>
      [
        placeText(w),
        placeById.get(w.location_id)?.name,
        placeById.get(w.location_id)?.code,
      ].join(" "),
    { personId, crews: plan.crews },
  );
  const tabular = recordWidth !== "narrow" && recordWidth !== "phone";
  const activeDisplay = tabular ? display : defaultOrderDisplay;
  const register = useOrderRegister(listed.rows, activeDisplay);
  // Folding a group is the table's own; the list beside a record has no folds.
  const unfolded = activeDisplay.group
    ? register.body.flatMap((group) => group.subRows.map((r) => r.original))
    : listed.rows;
  const byFinish = groupsByFinish({
    view: shown,
    sorted: filters.sort !== null,
    narrowed: filtersBeyondTab(shown, filters, chosen),
    searching: query.trim() !== "",
    grouped: activeDisplay.group !== null,
  });
  const finishOrder =
    shown === "open" && filters.sort === null && activeDisplay.group === null;
  const queue = queueList(
    finishOrder ? byFinishTime(unfolded) : unfolded,
    byFinish,
    new Date(nowIso),
    site.time_zone,
  );
  const listOrders = listBeside ? queue.orders : register.orders;
  const narrowed =
    filters.mine ||
    chosen.length > 0 ||
    filters.statuses.length > 0 ||
    filters.notReady ||
    filters.unplanned;
  const clearQueue = () => {
    searchQueue("");
    setChosen([]);
    setFilters({ ...initialQueue, sort: filters.sort });
  };
  const queueOpen = next ? listBeside : compact ? drawer.open : wideQueue;
  const beside = next ? listBeside : !compact && wideQueue;
  useLayoutEffect(() => {
    if (!selected) return;
    const queue = drawerRef.current;
    if (beside && queue) {
      queue
        .querySelector<HTMLElement>('[aria-current="true"].wo-card')
        ?.scrollIntoView({ block: "nearest" });
    }
  }, [beside, selected]);
  const wideRecord =
    !next &&
    !compact &&
    reads &&
    selected !== null &&
    board !== "week" &&
    !(triages && board === "requests");
  useEffect(() => {
    if (!wideRecord) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey) return;
      const target = e.target instanceof HTMLElement ? e.target : null;
      if (!isFilterShortcut(e.key, target)) return;
      setWideQueue(true);
      requestAnimationFrame(() => filterRef.current?.focus());
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [wideRecord, filterRef]);
  const open = (id: string, from: OpenedFrom = "elsewhere") => {
    if (next && selected !== null && from === "list") {
      arrows.open(id);
      return;
    }
    setOpenedFrom(from);
    setSelected(id);
    if (queueOpen && !beside) closeQueue();
  };
  const openFromList = (id: string) => open(id, "list");
  const returnOrderId = useRef<string | null>(null);
  const backToList = () => {
    returnOrderId.current = selected;
    pendingScroll.current.list = scrolled.current.list;
    setSelected(null);
  };
  useLayoutEffect(() => {
    const id = returnOrderId.current;
    if (!id || selected || !view || !filterRef.current) return;
    returnOrderId.current = null;
    const row = document.querySelector<HTMLButtonElement>(
      `.wo-list-sheet [data-work-id="${CSS.escape(id)}"]`,
    );
    const target = row ?? filterRef.current;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "nearest" });
  }, [filterRef, selected, view]);
  const enterRecord = arrows.entering && order !== null;
  const entered = useEffectEvent(arrows.entered);
  useEffect(() => {
    if (!enterRecord) return;
    document
      .querySelector<HTMLElement>(".wo-record-sheet .wo-title")
      ?.focus({ preventScroll: true });
    entered();
  }, [enterRecord]);
  // A menu row hands focus back to its trigger before it runs (the menu
  // part), so what has focus here is the button the dialog returns to.
  const openDialog = (next: WorkOrderDialog) => {
    returnTo.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setPopover(false);
    setMore(false);
    setDialog(next);
  };
  const closeDialog = useCallback(() => {
    const trigger = returnTo.current;
    returnTo.current = null;
    setDialog(null);
    requestAnimationFrame(() => trigger?.focus());
  }, []);
  const refused = useCallback(() => {
    reload();
    if (selected !== null) loadDetail(selected);
    checklist.reload();
    onRefused();
  }, [reload, loadDetail, selected, checklist.reload, onRefused]);

  const pick = async (option: MoveOption) => {
    if (!order) return;
    // WO rule 7: into Scheduled with no day and shift asks for them first.
    const then = moveOpensPlan(order, option);
    if (then) {
      openDialog({ kind: "plan", id: order.id, then });
      return;
    }
    // WO rules 10 and 11: Complete opens the close-out in the sheet for
    // whoever may type it; Complete there confirms and moves.
    if (option.kind === "complete" && closeRole === "edit") {
      setPopover(false);
      setMoveProblem(null);
      setClosingOut(order.id);
      void loadCloseOutSetting();
      checklist.reload();
      return;
    }
    // WO rule 24: starting a Not ready work order asks first, and an unmet
    // permit or lockout check holds it.
    if (
      option.kind === "start" &&
      startPrompt(order, codeOf(order)).kind !== "ready"
    ) {
      openDialog({ kind: "start", id: order.id });
      return;
    }
    if (option.kind === "close") {
      const block = checklistBlock(checklistState);
      if (block) {
        setPopover(false);
        setMissingChecklistFor(order.id);
        setMoveProblem(block.title);
        requestAnimationFrame(() =>
          document.getElementById(stepAnchor(block.stepId))?.focus(),
        );
        return;
      }
    }
    if (option.asks) {
      openDialog({
        kind: option.kind as "back" | "cancel" | "close" | "reopen",
        id: order.id,
        from: order.status,
        to: option.to,
      });
      return;
    }
    setPopover(false);
    setMoving(true);
    setMoveProblem(null);
    const result = await works.move(
      order.id,
      moveFrom(order.status, option.kind),
    );
    setMoving(false);
    if (result.ok) {
      notify(
        words.moved(
          codeOf(result.value.work_order),
          result.value.work_order.status,
        ),
        true,
      );
      // The checks panel held Start work; the Next step row takes over from it.
      if (option.kind === "start" && startOnChecks && !popover && !pinned)
        setResumeFocusFor(order.id);
      return;
    }
    setMoveProblem(
      refusalText(result.error, codeOf(order), null, {
        workType: order.work_type,
        mayAuthor: may("buildChecklists"),
      }),
    );
    if (refusalReloads(result.error)) refused();
  };

  const markMet = async (check: ReadinessCheckName) => {
    if (!order) return;
    setMoveProblem(null);
    const result = await works.markReadiness(order.id, check, true, null);
    if (result.ok) {
      notify(readinessCopy.markedMet(readinessCheckLabels[check]), true);
      return;
    }
    setMoveProblem(refusalText(result.error, codeOf(order), null));
    if (refusalReloads(result.error)) refused();
  };

  const holdViewer = useMemo(
    () => ({
      id: personId,
      name:
        plan.people.find((p) => p.id === personId)?.name ?? session.person.name,
      roles,
    }),
    [personId, plan.people, session.person.name, roles],
  );

  const canHold = order
    ? mayHoldOrder(order, holdViewer, may, plan.crews)
    : false;

  const holdPanel = detail
    ? holdPanelOf(
        detail,
        holdReasons,
        holdViewer,
        may,
        plan.crews,
        site.time_zone,
        nowIso,
      )
    : null;

  // A held work order's panel shows its reason's picked icon (#356), so read
  // the site's list once when the first held one shows; the Put on hold
  // dialog still reads it again each time it opens.
  const holdReasonsReadFor = useRef<string | null>(null);
  const showsHold = holdPanel !== null;
  useEffect(() => {
    if (!showsHold || holdReasonsReadFor.current === site.id) return;
    holdReasonsReadFor.current = site.id;
    void refreshHoldReasons();
  }, [showsHold, site.id, refreshHoldReasons]);

  const timeStrip = detail
    ? timeStripOf(
        detail,
        holdViewer,
        plan.people,
        plan.crews,
        site.time_zone,
        nowIso,
      )
    : null;

  const timersWarning = detail
    ? stoppedTimersWarning(
        detail,
        holdViewer,
        plan.people,
        site.time_zone,
        nowIso,
      )
    : { text: null, count: 0, includesViewer: false };

  const openPutOnHold = () => {
    setPopover(false);
    setHoldError(null);
    setHoldDialogOpen(true);
    void refreshHoldReasons();
  };

  const submitHold = async (reasonKey: string, note: string | null) => {
    if (!order || !isHoldable(order.status) || holdBusy) return;
    setHoldBusy(true);
    setHoldError(null);
    const holdId = crypto.randomUUID();
    const stoppedBefore = timersWarning;
    const result = await works.hold(order.id, {
      from: order.status as HoldableStatus,
      hold_id: holdId,
      reason_key: reasonKey,
      note,
    });
    setHoldBusy(false);
    if (result.ok) {
      const reasonName =
        holdReasons.find((r) => r.key === reasonKey)?.name ?? reasonKey;
      const nowAt = new Date().toISOString();
      setNowIso(nowAt);
      setHoldDialogOpen(false);
      armGuard(HOLD_GUARD_MS);
      setAnnouncement(holdCopy.holdAnnouncement(stoppedBefore.includesViewer));
      const orderId = order.id;
      const orderCode = codeOf(result.value.work_order);
      notify(
        holdCopy.holdToast(
          reasonName,
          stoppedBefore.count,
          siteClock(nowAt, site.time_zone),
        ),
        true,
        {
          label: holdCopy.undo,
          run: () => {
            void works.undoHold(orderId, holdId).then((undone) => {
              if (undone.ok) {
                setNowIso(new Date().toISOString());
                notify(holdCopy.undoneToast(orderCode), true);
              } else {
                notify(holdCopy.undoRefusedToast);
              }
            });
          },
        },
      );
      return;
    }
    setHoldError(holdFailureMessage(result.error));
    if (refusalReloads(result.error)) refused();
  };

  const handleResume = async () => {
    if (!order || !holdPanel || moving) return;
    setMoving(true);
    setMoveProblem(null);
    const result = await works.resume(order.id, holdPanel.holdId);
    setMoving(false);
    if (result.ok) {
      setNowIso(new Date().toISOString());
      armGuard(RESUME_GUARD_MS);
      setAnnouncement(holdCopy.resumeAnnouncement(holdPanel.fromStatus));
      notify(
        holdCopy.resumedToast(
          codeOf(result.value.work_order),
          holdPanel.fromStatus,
        ),
        true,
      );
      setResumeFocusFor(order.id);
      return;
    }
    setMoveProblem(holdFailureMessage(result.error));
    if (refusalReloads(result.error)) refused();
  };

  const startTimer = async () => {
    if (!order || startTimerBusy) return;
    setStartTimerBusy(true);
    setMoveProblem(null);
    const result = await works.logTime(order.id, { kind: "start" });
    setStartTimerBusy(false);
    if (result.ok) {
      setNowIso(new Date().toISOString());
      setAnnouncement(holdCopy.timerStartedAnnouncement);
      // Start timer became Stop timer in the same row.
      if (next && !pinned) setResumeFocusFor(order.id);
      return;
    }
    setMoveProblem(holdFailureMessage(result.error));
    if (refusalReloads(result.error)) refused();
  };

  const openTimeEntry = (kind: "manual" | "stop") => {
    if (
      !online ||
      !order ||
      order.site_id !== site.id ||
      startTimerBusy ||
      !timeStrip?.myTimer.canLog ||
      (kind === "stop" && !timeStrip.myTimer.canStop)
    )
      return;
    if (kind === "stop") setMoveProblem(null);
    setTimeEntry({ kind, orderId: order.id, siteId: site.id });
  };

  const saveTimeEntry = async (
    orderId: string,
    entry: Extract<TimeEntryInput, { kind: "manual" | "stop" }>,
    duration?: string,
  ) => {
    const result = await works.logTime(orderId, entry);
    if (result.ok) {
      setNowIso(new Date().toISOString());
      if (entry.kind === "stop") {
        setAnnouncement(holdCopy.timerStoppedAnnouncement);
      } else if (duration !== undefined) {
        notify(holdCopy.manualTimeToast(duration), true);
      }
    } else if (refusalReloads(result.error)) {
      refused();
    }
    return result;
  };

  const openQueue = () => {
    if (compact) {
      drawer.onOpen();
      return;
    }
    setWideQueue(true);
    requestAnimationFrame(() => filterRef.current?.focus());
  };
  const closeQueue = () => {
    if (compact) drawer.onClose();
    else setWideQueue(false);
    triggerRef.current?.focus();
  };
  const onDrawerKey = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      closeQueue();
      return;
    }
    if (beside || e.key !== "Tab" || !drawerRef.current) return;
    const items = [
      ...drawerRef.current.querySelectorAll<HTMLElement>(focusable),
    ];
    const first = items[0];
    const last = items.at(-1);
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last?.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first?.focus();
    }
  };

  const mayCreate = may("planWorkOrders");
  const reviewing = dialog === null && mayCreate ? review : undefined;
  const dialogs = (
    <WorkOrderDialogs
      dialog={reviewing ? { kind: "new", draft: reviewing.draft } : dialog}
      detail={detail}
      subTypes={subTypes}
      assets={assets}
      places={places}
      setting={view?.priority_setting ?? null}
      mayOverride={may("overridePriority")}
      mayPlanLabour={may("planWorkOrders")}
      mayBuildChecklists={may("buildChecklists")}
      timeZone={site.time_zone}
      plan={plan}
      works={works}
      online={online}
      notify={notify}
      onClose={reviewing ? reviewing.onClose : closeDialog}
      onNext={(next) => setDialog(next)}
      onRefused={refused}
      onCreated={(id) => {
        reviewing?.saved();
        setShown("open");
        setQuery("");
        setOpenedFrom("elsewhere");
        setSelected(id);
      }}
    />
  );

  if (noRead)
    return (
      <main className="shell-sheet wo-list-sheet is-washed">
        <header className="wo-list-head">
          <h1 className="hum-type-title-page">{words.workOrders}</h1>
        </header>
        <div className="wo-empty">
          <Icon id="doc" size={24} />
          <h2 className="hum-type-title-section">{noRead.title}</h2>
          <p className="hum-type-body">{noRead.body}</p>
        </div>
      </main>
    );

  const boardSwitch = (waiting: number | null, navigation = false) => (
    <BoardSwitch
      navigation={navigation}
      board={board}
      requests={waiting}
      workOrders={orders.filter((w) => !isLocked(w.status)).length}
      showRequests={triages}
      onBoard={(next) => {
        setRequestOpening(null);
        setBoard(next);
      }}
    />
  );

  const boardBar = (
    <header className="work-board-bar">
      {boardSwitch(null, true)}
      {board === "work_orders" && mayCreate ? (
        <button
          type="button"
          className="hum-btn hum-btn--primary"
          aria-label={words.newWorkOrder}
          disabled={!online}
          onClick={() => openDialog({ kind: "new" })}
        >
          <Icon id="plus" size={14} />
          <span className="wo-new-short" aria-hidden="true">
            {t("web.workQueue.new")}
          </span>
          <span className="wo-new-full">{words.newWorkOrder}</span>
        </button>
      ) : null}
    </header>
  );

  if (board === "week")
    return (
      <>
        {boardBar}
        <PlannerWeekPage
          key={recovery?.week ?? weekDay ?? "week"}
          openingDay={weekDay}
          recoveryWeek={recovery?.started ? undefined : recovery?.week}
          onRecoveryStarted={() =>
            setRecovery((was) => was && { ...was, started: true })
          }
          siteId={site.id}
          siteName={site.name}
          timeZone={site.time_zone}
          list={list}
          assets={assets}
          places={places}
          online={online}
          layout={layout}
          canSchedule={may("planWorkOrders")}
          canLock={may("lockWeek")}
          onReload={reload}
          onOpenOrder={(id) => {
            setBoard("work_orders");
            const target = orders.find((w) => w.id === id);
            setShown(target && isLocked(target.status) ? "closed" : "open");
            setOpenedFrom("elsewhere");
            setSelected(id);
          }}
          onCrews={onCrews}
          {...(onOpenPm ? { onOpenPm } : {})}
          onUpdateOrder={works.update}
          onMoveOrder={works.move}
          notify={notify}
          onRefused={onRefused}
        />
        {dialogs}
      </>
    );

  if (triage && triages && board === "requests") {
    const openFromRequest = (id: string) => {
      setBoard("work_orders");
      const target = orders.find((w) => w.id === id);
      setShown(target && isLocked(target.status) ? "closed" : "open");
      setOpenedFrom("elsewhere");
      setSelected(id);
    };
    return (
      <>
        {boardBar}
        <TriagePage
          key={requestOpening}
          initialRequestId={requestOpening}
          api={triage}
          seesAddress={seesRequesterAddress(session)}
          siteId={site.id}
          siteName={site.name}
          timeZone={site.time_zone}
          orders={orders}
          setting={view?.priority_setting ?? null}
          assets={assets}
          assetTypes={assetTypes}
          places={places}
          online={online}
          layout={layout}
          filterRef={filterRef}
          drawer={drawer}
          notify={notify}
          onDecided={reload}
          onOpenOrder={openFromRequest}
          proposals={
            proposals
              ? (request, place, refresh) => (
                  <RecordProposals
                    key={`proposals-${request.id}`}
                    api={proposals}
                    target="request"
                    recordId={request.id}
                    record={request}
                    code={place}
                    timeZone={site.time_zone}
                    online={online}
                    options={view}
                    orders={orders}
                    notify={notify}
                    onChanged={refresh}
                    onCountsChanged={onProposalCountsChanged}
                    onOpenSource={(s) =>
                      s.kind === "asset"
                        ? onOpenAsset(s.id)
                        : openFromRequest(s.id)
                    }
                    canOpen={(s) =>
                      s.kind === "work_order" || s.kind === "asset"
                    }
                    onOpenRecord={(target, id) => {
                      if (target === "work_order") openFromRequest(id);
                    }}
                  />
                )
              : undefined
          }
        />
        {dialogs}
      </>
    );
  }

  if (selected === null)
    return (
      <>
        {boardBar}
        <WorkOrderList
          dense={dense}
          tabular={tabular}
          register={register}
          actions={(w) => {
            const code = codeOf(w);
            const label = t("web.register.actions", { code });
            return (
              <MenuTrigger>
                <button
                  type="button"
                  aria-label={label}
                  className="register-more"
                >
                  <Icon id="more" size={18} />
                </button>
                <Menu aria-label={label} placement="bottom end">
                  <MenuItem id="open" onAction={() => openFromList(w.id)}>
                    {t("web.register.open")}
                  </MenuItem>
                  {compact ? null : (
                    <MenuItem
                      id="split"
                      onAction={() => {
                        setWideQueue(true);
                        openFromList(w.id);
                      }}
                    >
                      {t("web.workQueue.split")}
                    </MenuItem>
                  )}
                  <MenuItem
                    id="copy"
                    onAction={async () => {
                      const ok = await copyText(Promise.resolve(code));
                      notify(
                        ok
                          ? t("web.register.copied", { code })
                          : t("web.register.copyFailed", { code }),
                        ok,
                      );
                    }}
                  >
                    {t("web.register.copy")}
                  </MenuItem>
                </Menu>
              </MenuTrigger>
            );
          }}
          display={activeDisplay}
          onDisplay={setDisplay}
          layoutTools={
            <QueueLayout
              dense={dense}
              onDensity={setDense}
              onSplit={
                compact || register.orders.length === 0
                  ? null
                  : () => {
                      const first = register.orders[0];
                      if (!first) return;
                      setWideQueue(true);
                      openFromList(first.id);
                    }
              }
            />
          }
          siteName={site.name}
          timeZone={site.time_zone}
          list={list}
          rows={listed.rows}
          breakIn={breakIn}
          counts={listed}
          shown={shown}
          query={query}
          chosen={chosen}
          filters={filters}
          change={(next) => {
            if (next.sort === filters.sort) revealGroups();
            setFilters(next);
          }}
          narrowed={narrowed}
          clear={clearQueue}
          onChoose={(next) => {
            revealGroups();
            setChosen(next);
          }}
          subTypes={subTypes}
          online={online}
          filterRef={filterRef}
          placeText={placeText}
          rowCodes={rowCodes}
          isStopped={isStopped}
          plan={plan}
          onShow={setShown}
          onQuery={searchQueue}
          onOpen={openFromList}
          onRetry={reload}
        />
        {dialogs}
      </>
    );

  const tray = next ? (
    <QueuePane
      list={list}
      rows={{
        ...queue,
        label: words.queueLabel(site.name),
        selected,
        tabRow: arrows.row,
        now: new Date(nowIso),
        timeZone: site.time_zone,
        breakIn,
        drawingOf,
        placeCode,
        isStopped,
        onArrow: arrows.arrow,
        onEnter: arrows.enter,
        onOpen: openFromList,
      }}
      counts={listed}
      shown={shown}
      onShow={setShown}
      filters={filters}
      change={setFilters}
      chosen={chosen}
      onChoose={setChosen}
      display={display}
      onDisplay={setDisplay}
      narrowed={narrowed}
      searching={query.trim() !== ""}
      clear={clearQueue}
      search={
        <Search query={query} filterRef={filterRef} onQuery={searchQueue} />
      }
      boards={boardSwitch(null)}
      skeleton={<QueueSkeleton />}
      filterRef={filterRef}
      tabsAsMenu={recordWidth === "mid"}
      online={online}
      onNew={mayCreate ? () => openDialog({ kind: "new" }) : undefined}
      onTable={backToList}
      onRetry={reload}
    />
  ) : (
    <Queue
      boardSwitch={boardSwitch(null)}
      siteName={site.name}
      rows={register.orders}
      narrowed={narrowed}
      clear={clearQueue}
      breakIn={breakIn}
      counts={listed}
      shown={shown}
      query={query}
      selected={selected}
      filterRef={filterRef}
      placeCode={placeCode}
      isStopped={isStopped}
      plan={plan}
      onShow={setShown}
      onQuery={searchQueue}
      onOpen={openFromList}
      onClose={closeQueue}
    />
  );
  // Start, Complete and confirm-for count every role the person holds,
  // company level too (sites rule 11), as the phone does.
  const closeMay = order
    ? closeOutMay({
        plan: order,
        crews: plan.crews,
        viewer: { id: personId, roles },
      })
    : null;
  const mayOrder = order
    ? mayForOrder(order, may, { personId, roles }, plan.crews)
    : may;
  const mayHereOrder = (action: Action) =>
    closeMay && action === "startAndCompleteWork"
      ? closeMay.complete
      : mayOrder(action);
  const options =
    order && detail
      ? moveOptions(
          order.status,
          mayHereOrder,
          closeWaits(detail.media),
          !hasDayAndShift(order),
        )
      : [];
  const planning = order ? mayPlan(order, may) : false;
  const closeRole =
    order && closeMay ? closeOutRole(order.status, closeMay) : "read";
  const confirmation = detail
    ? draftConfirmation(
        detail,
        personId,
        closeRole,
        closeMay?.confirmFor ?? false,
      )
    : { role: closeRole, speakerId: undefined };
  const closing =
    order !== null &&
    closingOut === order.id &&
    closeRole === "edit" &&
    (order.status === "in_progress" || order.status === "complete");
  const viewerName =
    plan.people.find((p) => p.id === personId)?.name ?? session.person.name;
  const closeOutShared =
    detail && order
      ? {
          detail,
          setting: closeOutSetting,
          siteName: site.name,
          siteCode: site.code,
          timeZone: site.time_zone,
          nowIso,
          viewer: { id: personId, name: viewerName },
          people: plan.people,
          timeRows: closeOutTimeRows({
            detail,
            viewerId: personId,
            downtime:
              asset?.downtime && asset.downtime.work_order_id === order.id
                ? {
                    asset: asset.code ?? asset.name,
                    stopped_at: asset.downtime.stopped_at,
                    restarted_at: asset.downtime.restarted_at,
                  }
                : null,
            timeZone: site.time_zone,
            nowIso,
          }),
          online,
          works,
          notify,
          onRefused: refused,
          checklist: checklistState,
          mayBuildChecklists: may("buildChecklists"),
        }
      : null;
  const partsUsed =
    reads && order ? (
      <PartIssues
        key={`${site.id}/${personId}/${order.id}`}
        site={site.id}
        timeZone={site.time_zone}
        online={online}
        mayIssue={may("issueParts") && !isLocked(order.status)}
        mayReturn={may("returnParts")}
        job={{
          id: order.id,
          code: codeOf(order),
          assetName: order.asset_id
            ? (assetById.get(order.asset_id)?.name ?? order.asset_id)
            : undefined,
          route: madeFromPm(order) && order.asset_id === null,
          checkpoints:
            checklist.load.kind === "loaded"
              ? checklist.load.record.checkpoints
                  .filter(({ state }) => state === "active")
                  .map(({ id, asset_id }) => ({
                    id,
                    assetId: asset_id,
                    name: assetById.get(asset_id)?.name ?? asset_id,
                  }))
              : [],
        }}
        refresh={partsRefresh}
        onCataloguePresence={onCataloguePresence}
        onChanged={() => {
          loadDetail(order.id);
          setPartsRefresh((n) => n + 1);
          (reservations ?? liveReservations)?.refresh();
        }}
      />
    ) : null;
  const closeOut =
    !closeOutShared || !order || !detail ? null : closing ? (
      <CloseOutEditor
        key={order.id}
        {...closeOutShared}
        catalogueParts={
          cataloguePresence?.orderId === order.id && cataloguePresence.hasParts
        }
        mayDecideDraft={confirmation.role === "edit"}
        checkpointProgress={
          checklist.load.kind === "loaded" &&
          checklist.load.record.checkpoints.length > 0
            ? routeProgress(
                checklist.load.record.checkpoints,
                checklist.load.record.checkpointResults,
              )
            : null
        }
        onCancel={() => setClosingOut(null)}
        onCompleted={() => {
          setClosingOut(null);
          setMissingChecklistFor(null);
          checklist.reload();
        }}
        checklistReady={checklist.load.kind === "loaded"}
        onChecklistBlocked={() => setMissingChecklistFor(order.id)}
        onRetryLists={() => void loadCloseOutSetting()}
        onReconnect={() => {
          void loadCloseOutSetting();
          loadDetail(order.id);
        }}
      />
    ) : detail.closeout !== null ||
      detail.late_closeout.length > 0 ||
      draftOpen(detail) ? (
      <CloseOutSummary
        key={order.id}
        {...closeOutShared}
        onTypeInstead={() => {
          setClosingOut(order.id);
          void loadCloseOutSetting();
          checklist.reload();
        }}
        draftRole={confirmation.role}
        mayKeepFollowUp={may("planWorkOrders")}
        speakerId={confirmation.speakerId}
        mayConfirmOwn={
          confirmation.role === "edit" && order.status === "complete"
        }
        onPanel={onConfirmPanel}
        candidates={confirmForCandidates({
          plan: order,
          crews: plan.crews,
          timePersonIds: detail.time.map((entry) => entry.person_id),
          people: plan.people,
          viewerId: personId,
        })}
      />
    ) : null;
  const raiseFollowUp =
    order && order.status !== "cancelled" && mayCreate && online
      ? () => openDialog({ kind: "new", source: order })
      : undefined;
  const reopenable = order ? mayReopen(order.status, may) : false;
  const inMenu = overflowActions("workOrder", recordWidth);
  const selectedAsset = order?.asset_id
    ? assetById.get(order.asset_id)
    : undefined;
  const editOrder =
    order && mayEdit(order, may)
      ? () => openDialog({ kind: "edit", id: order.id })
      : undefined;
  const showActivity = () => {
    setRailTab("activity");
    requestAnimationFrame(() => {
      const activity = next
        ? document.getElementById(`${railId}-activity`)
        : null;
      if (activity) {
        activity.scrollIntoView({ block: "start" });
        activity.focus({ preventScroll: true });
        return;
      }
      const railBox = document.getElementById(railId);
      railBox?.scrollIntoView({ block: "start" });
      railBox
        ?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')
        ?.focus({ preventScroll: true });
    });
  };
  const panelOpen = order !== null && confirmingFor === order.id;
  const myTimer = timeStrip?.myTimer ?? null;
  const lead =
    order && detail
      ? leadStateOf({
          status: order.status,
          readiness: order.readiness,
          moves: options,
          canHold,
          myTimer,
          checklist:
            checklist.load.kind === "loaded"
              ? stepsToDoOf(checklist.load.record)
              : null,
        })
      : { kind: "none" as const };
  const loading = state === undefined || state.kind === "loading";
  const failed = state?.kind === "failed";
  const block = leadBlockOf(lead, {
    myTimer,
    closing: closing || panelOpen,
    width: recordWidth,
  });
  const header = headerOf({
    block,
    mayAct:
      options.length > 0 ||
      canHold ||
      reopenable ||
      holdPanel?.canResume === true,
    online,
    loading: loading || (next && failed),
  });
  const shownBlock = header.lead === "shown" ? block : null;
  const barPrimary =
    header.lead === "skeleton" || (header.lead === "none" && block)
      ? null
      : barPrimaryOf(lead, {
          myTimer,
          mayResume: holdPanel?.canResume === true,
          closing: closing || panelOpen,
        });
  const startOption = options.find((option) => option.kind === "start");
  const leadAction = (button: RowButton, describedBy?: string) => (
    <LeadAction
      button={button}
      buttonRef={leadButtonRef}
      disabled={header.buttonDisabled}
      busy={
        button === "startTimer" || button === "stopTimer"
          ? startTimerBusy
          : moving
      }
      guarded={startGuarded}
      describedBy={describedBy}
      onStart={() => startOption && void pick(startOption)}
      onStartTimer={() => void startTimer()}
      onStopTimer={() => openTimeEntry("stop")}
    />
  );
  function reviewChecks() {
    const heading = document.getElementById(`wo-readiness-${order?.id}`);
    heading?.focus({ preventScroll: true });
    heading?.scrollIntoView({ block: "start" });
  }
  // The new look puts Start on the checks it waits for.
  const startOnChecks =
    next && lead.kind === "notStarted" && order !== null
      ? order.readiness.length > 0
      : false;
  const startButton = header.lead === "none" ? null : (block?.button ?? null);
  const start: StartHere | null =
    startOnChecks && startButton
      ? {
          action: (describedBy) => leadAction(startButton, describedBy),
          blockedReason: block?.blockedReason ?? null,
        }
      : null;
  const leadTimer =
    next && !startOnChecks ? leadTimerOf(shownBlock, myTimer) : null;
  const leadSlot = startOnChecks ? null : header.lead === "skeleton" ? (
    <span className="hum-skeleton wo-skel-lead" aria-hidden="true" />
  ) : shownBlock ? (
    <NextStepBlock
      block={shownBlock}
      timer={leadTimer}
      checks={
        lead.kind === "notStarted" && lead.readiness.kind !== "ready"
          ? lead.readiness.unmet
          : []
      }
      onReview={reviewChecks}
      action={leadAction}
    />
  ) : null;
  const pinnedButton =
    barPrimary && barPrimary !== "resume" ? barPrimary : null;
  const pinnedReason =
    pinnedButton === "startBlocked" ? blockedReasonOf(lead) : null;
  const resumeTarget =
    leadTimer?.canStop ||
    focusAfterResume(
      pinned && block ? pinnedButton : (shownBlock?.button ?? null),
    ) === "leadButton"
      ? leadButtonRef
      : statusRef;
  const resumeAction =
    closing || panelOpen ? null : holdPanel?.canResume ? (
      <div className="wo-resume-group">
        <button
          type="button"
          className="hum-btn hum-btn--primary"
          disabled={!online || moving}
          aria-busy={moving ? true : undefined}
          onClick={() => void handleResume()}
        >
          {holdCopy.resumeWork}
        </button>
        <span className="wo-resume-consequence">
          {holdPanel.resumeConsequence}
        </span>
      </div>
    ) : null;
  const statusAction =
    closing || panelOpen ? null : order &&
      order.status === "closed" &&
      reopenable ? (
      <button
        type="button"
        className="hum-btn hum-btn--secondary"
        disabled={!online}
        onClick={() =>
          openDialog({
            kind: "reopen",
            id: order.id,
            from: "closed",
            to: "in_progress",
          })
        }
      >
        <Icon id="history" size={14} />
        {words.reopenAction}
      </button>
    ) : order &&
      header.changeStatus !== "none" &&
      (options.length > 0 || canHold) ? (
      <div className="wo-status-anchor">
        <StatusPopover
          order={order}
          options={options}
          anchor={statusRef}
          busy={moving}
          disabled={!online}
          sheet={pinned}
          isOpen={popover}
          onOpenChange={setPopover}
          onPick={(o) => void pick(o)}
          onPutOnHold={canHold ? openPutOnHold : undefined}
        />
      </div>
    ) : null;
  const rail = !order ? null : next ? (
    <RecordDetails
      id={railId}
      record={record}
      order={order}
      detail={detail}
      loading={loading}
      schedule={planBlock(order, plan)}
      given={detail ? humPriority(detail) : null}
      subTypes={subTypes}
      timeZone={site.time_zone}
      placeText={placeText(order)}
      assetRetired={selectedAsset?.state === "retired"}
      inColumn={recordLayout.tabs === "column"}
      onEdit={editOrder}
      offline={!online}
      onActivity={showActivity}
    />
  ) : (
    <WorkOrderRail
      id={railId}
      record={record}
      order={order}
      schedule={closing ? null : planBlock(order, plan)}
      given={detail ? humPriority(detail) : null}
      subTypes={subTypes}
      tab={railTab}
      timeZone={site.time_zone}
      placeText={placeText(order)}
      assetRetired={selectedAsset?.state === "retired"}
      onTab={setRailTab}
      inColumn={recordLayout.tabs === "column"}
    />
  );
  const title =
    next && order ? (
      <RecordTitle
        order={order}
        detail={detail}
        breakIn={breakIn.has(order.id)}
        timeZone={site.time_zone}
        onActivity={showActivity}
      />
    ) : next && loading ? (
      <TitleSkeleton />
    ) : null;
  const titleInHeader = recordLayout.actionsRow === "crumbs";
  const offlineNote =
    !online && order !== null && !isLocked(order.status) && !closing;

  const crumb = order
    ? crumbOf({
        from: openedFrom,
        view: shown,
        counts: { open: listed.open, closed: listed.closed },
        status: order.status,
      })
    : null;
  const pager =
    order && recordLayout.pager
      ? pagerOf(listOrders, order.id, listBeside ? "list" : openedFrom)
      : null;
  const menuEdit = inMenu.includes("edit") ? editOrder : undefined;
  const menuFollowUp =
    next || inMenu.includes("followUp") ? raiseFollowUp : undefined;
  const moreMenu =
    order &&
    (mayChangePriority(order, may) ||
      planning ||
      menuEdit ||
      menuFollowUp ||
      onAsk) ? (
      <MoreMenu
        isOpen={more}
        onOpenChange={setMore}
        onEdit={menuEdit}
        editDisabled={!online}
        onFollowUp={menuFollowUp}
        onAssign={
          planning
            ? () => openDialog({ kind: "plan", id: order.id })
            : undefined
        }
        onChangePriority={
          mayChangePriority(order, may)
            ? () => openDialog({ kind: "priority", id: order.id })
            : undefined
        }
        onAsk={onAsk ? () => onAsk(order.id) : undefined}
      />
    ) : null;
  const cameFrom = sourceBack?.orderId === selected ? sourceBack : undefined;

  return (
    <>
      {next ? null : (
        <div
          className={`tray-scrim${queueOpen && !beside ? " is-open" : ""}`}
          aria-hidden="true"
          onClick={closeQueue}
        />
      )}
      {next && !listBeside ? null : (
        <aside
          ref={drawerRef}
          id={drawerId}
          className={
            beside
              ? "shell-tray wo-tray is-beside"
              : `shell-tray wo-tray is-drawer${queueOpen ? " is-open" : ""}`
          }
          {...(beside ? {} : { role: "dialog", "aria-modal": true })}
          aria-label={words.queueLabel(site.name)}
          inert={!queueOpen}
          onKeyDown={next ? undefined : onDrawerKey}
        >
          {tray}
        </aside>
      )}
      <main className="shell-sheet wo-sheet wo-record-sheet">
        <header className="sheet-head wo-head">
          {next ? null : (
            <button
              ref={triggerRef}
              type="button"
              className="hum-btn hum-btn--secondary sheet-tray-button"
              aria-description={beside ? words.closeQueue : words.openQueue}
              aria-expanded={queueOpen}
              aria-controls={drawerId}
              onClick={beside ? closeQueue : openQueue}
            >
              <Icon id="doc" size={14} />
              {words.queueButton(register.orders.length)}
            </button>
          )}
          {next ? (
            listBeside && !cameFrom ? null : (
              <button
                type="button"
                className="nq-link nq-back"
                onClick={cameFrom ? cameFrom.onBack : backToList}
              >
                <Icon id="chevron-right" size={16} />
                {cameFrom ? cameFrom.label : t("web.orderPage.backToList")}
              </button>
            )
          ) : (
            <nav aria-label={words.breadcrumb} className="at-crumbs-nav">
              <ol className="sheet-crumbs is-chevron at-crumbs wo-crumbs">
                <li>
                  <button
                    type="button"
                    className="at-crumb wo-crumb-link"
                    onClick={
                      sourceBack?.orderId === selected
                        ? sourceBack.onBack
                        : backToList
                    }
                  >
                    {sourceBack?.orderId === selected
                      ? sourceBack.label
                      : words.workOrders}
                  </button>
                </li>
                {order && crumb ? (
                  <>
                    {sourceBack?.orderId === selected ? null : (
                      <li className="wo-crumb-view">
                        <button
                          type="button"
                          className="at-crumb wo-crumb-link"
                          title={crumb.label}
                          onClick={() => {
                            setShown(crumb.view);
                            backToList();
                          }}
                        >
                          {crumb.label}
                        </button>
                      </li>
                    )}
                    <li aria-current="page">
                      <span className="at-crumb wo-crumb-id">
                        {codeOf(order)}
                      </span>
                    </li>
                  </>
                ) : null}
              </ol>
            </nav>
          )}
          {titleInHeader ? title : null}
          {order && detail && !(next && failed) ? (
            <RecordSections key={order.id} body={recordBody} />
          ) : null}
          {pager ? <RecordPager pager={pager} onOpen={openFromList} /> : null}
          {order && !(next && failed) ? (
            <div className="wo-actions" inert={arrows.waiting}>
              {raiseFollowUp && !menuFollowUp ? (
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  onClick={raiseFollowUp}
                >
                  {words.followUpAction}
                </button>
              ) : null}
              {editOrder && !menuEdit ? (
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  disabled={!online}
                  onClick={editOrder}
                >
                  <Icon id="pencil" size={14} />
                  {words.edit}
                </button>
              ) : null}
              {next ? null : moreMenu}
              {pinned ? null : resumeAction}
              {pinned ? null : statusAction}
              {next ? moreMenu : null}
            </div>
          ) : null}
        </header>
        <div
          ref={recordBody}
          className="wo-body"
          key={selected}
          inert={arrows.waiting}
        >
          {offlineNote ? (
            <div className="wo-note" role="status">
              <Icon id="wifi-off" size={16} />
              <p>{words.noConnectionBanner}</p>
            </div>
          ) : null}
          {state?.kind === "stale" && order && !(next && offlineNote) ? (
            <div className="wo-note" role="status">
              <Icon id="alert" size={16} />
              <div>
                <p className="wo-note-title">
                  {words.refreshTitle(codeOf(order))}
                </p>
                <p>{words.refreshBody(clockTime(state.at, site.time_zone))}</p>
              </div>
              {online ? (
                <TryAgain onClick={() => loadDetail(order.id)} />
              ) : null}
            </div>
          ) : null}
          {moveProblem ? (
            <div className="wo-note is-redline" role="alert">
              <Icon id="alert" size={16} />
              <p>{moveProblem}</p>
            </div>
          ) : null}
          {detail && order && !(next && (loading || failed)) ? (
            <CostSection
              onOpenOrder={onOpenPurchaseOrder}
              key={`cost-${order.id}`}
              api={costApi}
              workOrderId={order.id}
              timeZone={site.time_zone}
              refreshKey={withFixes(
                costRefreshKey(state),
                categoryFixes + partsRefresh,
              )}
              locked={isLocked(order.status)}
              online={online}
              media={detail.media}
              uploadReceipt={
                mayAttachMedia(roles)
                  ? (photo) => guestsApi.addPhoto(site.id, order.id, photo)
                  : undefined
              }
              onReceiptSaved={() => loadDetail(order.id)}
              detailFailed={
                state?.kind === "failed"
                  ? {
                      attempt: state,
                      retry: () => loadDetail(order.id),
                    }
                  : null
              }
              stripMax={recordLayout.stripMax}
            >
              {(cost) => (
                <WorkOrderSheet
                  renderPurchase={
                    purchaseParts
                      ? (shortage, close) => (
                          <ShortagePurchaseDialog
                            site={site}
                            parts={purchaseParts}
                            shortage={shortage}
                            offline={!online}
                            mayPlace={mayHere(session, "editParts")}
                            onCancel={close}
                            onSaved={(message) => notify(message, true)}
                            onSignedOut={onRefused}
                            onOpenRequest={onOpenPurchaseRequest}
                          />
                        )
                      : undefined
                  }
                  detail={detail}
                  onOpenPurchaseOrder={onOpenPurchaseOrder}
                  layout={recordLayout}
                  title={titleInHeader ? null : title}
                  startable={lead.kind === "notStarted"}
                  start={start}
                  filled={
                    loading ||
                    (barPrimary !== null && barPrimary !== "startBlocked")
                  }
                  lastOrder={next ? lastOrderOn(orders, order) : null}
                  lead={leadSlot}
                  cost={cost}
                  rail={rail}
                  checklist={
                    <ChecklistSection
                      key={`checklist-${order.id}`}
                      order={order}
                      api={api}
                      siteId={site.id}
                      siteName={site.name}
                      timeZone={site.time_zone}
                      online={online}
                      checklist={checklist}
                      walk={walk}
                      orders={orders.filter(
                        (other) => other.follow_up_of === order.id,
                      )}
                      missingShown={missingChecklistFor === order.id}
                      readOnly={closing}
                      assetCode={selectedAsset?.code ?? null}
                      maySaveTemplate={may("buildChecklists")}
                      mayRaise={
                        order.status !== "cancelled" &&
                        (mayCreate ||
                          mayRecordChecklist(
                            order,
                            personId,
                            plan.crews,
                            roles,
                          ))
                      }
                      onOpenOrder={open}
                      templateWeight={
                        next
                          ? "secondary"
                          : templateWeight(shownBlock, barPrimary)
                      }
                      onFollowUp={(stepFollowUp) =>
                        openDialog({ kind: "new", source: order, stepFollowUp })
                      }
                      notify={notify}
                    />
                  }
                  documents={
                    documents ? (
                      <WorkOrderDocuments
                        key={`documents-${order.id}`}
                        api={documents}
                        workOrderId={order.id}
                        code={codeOf(order)}
                        online={online}
                        locked={isLocked(order.status)}
                        notify={notify}
                      />
                    ) : null
                  }
                  proposals={
                    proposals ? (
                      <RecordProposals
                        key={`proposals-${order.id}`}
                        api={proposals}
                        target="work_order"
                        recordId={order.id}
                        record={order}
                        code={codeOf(order)}
                        timeZone={site.time_zone}
                        online={online}
                        options={view}
                        notify={notify}
                        onChanged={() => loadDetail(order.id)}
                        onCountsChanged={onProposalCountsChanged}
                        onOpenSource={(s) =>
                          s.kind === "asset" ? onOpenAsset(s.id) : open(s.id)
                        }
                        canOpen={(s) =>
                          s.kind === "work_order" || s.kind === "asset"
                        }
                      />
                    ) : null
                  }
                  breakIn={breakIn.has(order.id)}
                  source={orders.find(
                    (other) => other.id === order.follow_up_of,
                  )}
                  followUps={orders.filter(
                    (other) => other.follow_up_of === order.id,
                  )}
                  onOpenOrder={open}
                  downtime={
                    asset ? (
                      <AssetDowntimePanel
                        key={order.id}
                        asset={asset}
                        interval={asset.downtime}
                        siteId={site.id}
                        timeZone={site.time_zone}
                        workOrderId={order.id}
                        mayRecord={
                          asset.state !== "retired" &&
                          mayRecordDowntimeOn(
                            roles,
                            order,
                            personId,
                            plan.crews,
                          )
                        }
                        mayCorrect={
                          asset.state !== "retired" &&
                          may("correctAssetDowntime")
                        }
                        online={online}
                        onChanged={onDowntimeChanged}
                        onOpenOrder={open}
                      />
                    ) : null
                  }
                  loading={loading}
                  closing={closing}
                  closeOut={
                    next ? (
                      <>
                        {closeOut}
                        {partsUsed}
                      </>
                    ) : (
                      <>
                        {partsUsed}
                        {closeOut}
                      </>
                    )
                  }
                  subTypes={subTypes}
                  timeZone={site.time_zone}
                  placeText={placeText(order)}
                  assetState={
                    order.asset_id
                      ? assetById.get(order.asset_id)?.state
                      : undefined
                  }
                  assetPlate={
                    asset ? (
                      <div className="wo-asset-plate">
                        <AssetPicture
                          src={
                            asset.main_photo
                              ? mainPhotoPath(asset.id, asset.main_photo)
                              : null
                          }
                          name={asset.name}
                          type={
                            assetTypes.get(asset.asset_type_id ?? "") ??
                            (next ? { drawing: null } : null)
                          }
                          slot="work"
                        />
                        <div>
                          <div className="wo-asset-plate-label">
                            <button
                              type="button"
                              className="wo-asset-plate-name"
                              aria-label={t("web.job.asset", {
                                name: asset.name,
                              })}
                              onClick={() => onOpenAsset(asset.id)}
                            >
                              {asset.name}
                              <Icon id="chevron-right" size={14} />
                            </button>
                            {asset.state === "retired" ? (
                              <AssetStatePill state="retired" />
                            ) : null}
                          </div>
                          <p className="wo-asset-plate-meta">
                            {[
                              asset.code,
                              placeById.get(asset.location_id)?.name,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                        </div>
                      </div>
                    ) : walk?.size && checklistRecord ? (
                      <RouteWalk
                        key={order.id}
                        walk={walk}
                        location={placeText(order)}
                        progress={routeProgress(
                          checklistRecord.checkpoints,
                          checklistRecord.checkpointResults,
                        )}
                      />
                    ) : null
                  }
                  plan={plan}
                  onAssign={
                    planning && online
                      ? () => openDialog({ kind: "plan", id: order.id })
                      : undefined
                  }
                  planner={planning}
                  viewer={{
                    roles: session.rolesAt[session.currentSiteCode] ?? [],
                    personId,
                    timeZone: site.time_zone,
                  }}
                  may={may}
                  online={online}
                  onMarkMet={(check) => void markMet(check)}
                  onSetBack={(check) =>
                    openDialog({
                      kind: "readinessSetBack",
                      id: order.id,
                      check,
                    })
                  }
                  reservations={reservations ?? liveReservations}
                  onChooseChecks={() =>
                    openDialog({ kind: "readinessChoose", id: order.id })
                  }
                  onMarkMissing={(media, mediaKind) =>
                    openDialog({
                      kind: "markMissing",
                      id: order.id,
                      media,
                      mediaKind,
                    })
                  }
                  onDeleteRecording={(media) =>
                    openDialog({ kind: "deleteRecording", id: order.id, media })
                  }
                  onOpenAsset={
                    order.asset_id && assetById.has(order.asset_id)
                      ? () => onOpenAsset(order.asset_id as string)
                      : undefined
                  }
                  {...(onOpenPm ? { onOpenPm } : {})}
                  {...(onOpenPmVersion ? { onOpenPmVersion } : {})}
                  onActivity={
                    next ? showActivity : () => setRailTab("activity")
                  }
                  onCrews={onCrews}
                  holdPanel={holdPanel}
                  timeStrip={timeStrip}
                  timeBusy={startTimerBusy}
                  startGuarded={startGuarded}
                  stopTimerInLead={leadTimer !== null}
                  startTimerInLead={
                    shownBlock?.button === "startTimer" ||
                    barPrimary === "startTimer"
                  }
                  onStartTimer={() => void startTimer()}
                  onStopTimer={() => openTimeEntry("stop")}
                  onAddTime={() => openTimeEntry("manual")}
                  timeEntries={
                    <TimeEntries
                      key={`time-${order.id}`}
                      api={costApi}
                      workOrderId={order.id}
                      siteId={site.id}
                      timeZone={site.time_zone}
                      refreshKey={withFixes(
                        costRefreshKey(state),
                        categoryFixes,
                      )}
                      mayCorrect={may("correctTimeCategory")}
                      online={online}
                      readCategories={api.timeCategories}
                      onCorrected={() => setCategoryFixes((n) => n + 1)}
                    />
                  }
                />
              )}
            </CostSection>
          ) : state?.kind === "failed" ? (
            <>
              {next && !titleInHeader ? title : null}
              <OpenFailed
                notHere={state.failure.error === "not_found"}
                tried={clockTime(state.tried, site.time_zone, true)}
                offline={!online}
                onBack={next ? null : backToList}
                onRetry={() => selected !== null && loadDetail(selected)}
              />
            </>
          ) : (
            <>
              {next && !titleInHeader ? title : null}
              <RecordSkeleton
                layout={recordLayout}
                label={words.loading}
                atOnce={next && order !== null}
              />
            </>
          )}
        </div>
        {order && pinned ? (
          <div ref={pinActionBar} className="wo-bar" inert={arrows.waiting}>
            {barPrimary === "resume" ? (
              resumeAction
            ) : pinnedButton ? (
              <div className="wo-bar-lead">
                {pinnedReason ? (
                  <button
                    type="button"
                    className="wo-permit-link"
                    onClick={reviewChecks}
                  >
                    <Icon id="lock" size={16} />
                    <span>{readinessCheckLabels.permit_or_lockout}</span>
                    <Icon id="arrow-down" size={14} />
                    <span className="sr-only">
                      {t("web.record-page.reviewChecks")}
                    </span>
                  </button>
                ) : null}
                {leadAction(
                  pinnedButton,
                  pinnedReason ? barReasonId : undefined,
                )}
                {pinnedReason ? (
                  <p id={barReasonId} className="sr-only">
                    {pinnedReason}
                  </p>
                ) : null}
              </div>
            ) : null}
            <div className="wo-bar-row">
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                aria-controls={railId}
                onClick={showActivity}
              >
                {words.activityCount(record ? record.total : null)}
              </button>
              {statusAction}
            </div>
            {popover ? (
              // A press on the scrim closes the Change status sheet.
              <div
                className="wo-bar-scrim"
                aria-hidden="true"
                onClick={() => {
                  setPopover(false);
                  statusRef.current?.focus();
                }}
              />
            ) : null}
          </div>
        ) : null}
      </main>
      {order ? (
        <RecordWatch
          recordId={order.id}
          sentence={shownBlock?.sentence ?? null}
          onStep={setAnnouncement}
          focusArmed={resumeFocusFor === order.id}
          focusReady={order.status !== "on_hold"}
          focusTarget={resumeTarget}
          onFocused={() => setResumeFocusFor(null)}
        />
      ) : null}
      {dialogs}
      {arrows.asking ? (
        <LeaveDialog
          intro={draftLeaveIntro(unsavedDraft() ?? "close-out")}
          onStay={arrows.stay}
          onLeave={arrows.leave}
        />
      ) : null}
      {holdDialogOpen && order && isHoldable(order.status) ? (
        <PutOnHoldDialog
          order={order as WorkOrder & { status: HoldableStatus }}
          siteName={site.name}
          reasons={offeredHoldReasons(holdReasons)}
          timersWarning={timersWarning.text}
          online={online}
          busy={holdBusy}
          error={holdError}
          onSubmit={(reasonKey, note) => void submitHold(reasonKey, note)}
          onClose={() => setHoldDialogOpen(false)}
        />
      ) : null}
      {timeEntry &&
      order &&
      timeEntry.orderId === order.id &&
      timeEntry.siteId === site.id ? (
        <TimeEntryDialog
          key={`${site.id}/${order.id}/${timeEntry.kind}`}
          kind={timeEntry.kind}
          order={order}
          online={online}
          unavailable={
            isLocked(order.status)
              ? holdCopy.lockedError
              : !timeStrip?.myTimer.canLog
                ? holdCopy.roleRefusedError
                : timeEntry.kind === "stop" && !timeStrip.myTimer.canStop
                  ? holdCopy.timerNotRunning
                  : null
          }
          readCategories={api.timeCategories}
          onSave={(entry, duration) => saveTimeEntry(order.id, entry, duration)}
          onClose={() =>
            setTimeEntry((current) => (current === timeEntry ? null : current))
          }
        />
      ) : null}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>
    </>
  );
}

function withFixes(key: string | null, fixes: number): string | null {
  return key === null ? null : `${key}:${fixes}`;
}

function RecordSections({ body }: { body: RefObject<HTMLDivElement | null> }) {
  const [links, setLinks] = useState<{ heading: HTMLElement; label: string }[]>(
    [],
  );
  function collect() {
    if (!body.current) return;
    const headings = body.current.querySelectorAll<HTMLElement>(
      ".wo-title, .wo-record h2, .wo-record-left > .wo-rail-in-sheet, .wo-record-left > .cost-ledger-part .cost-ledger-head h3",
    );
    setLinks(
      Array.from(headings)
        .filter(
          (heading) =>
            !heading.closest("dialog, [hidden]") &&
            heading.getClientRects().length > 0,
        )
        .map((heading) => ({
          heading,
          label: heading.matches(".wo-title")
            ? words.overview
            : heading.matches(".wo-rail-in-sheet")
              ? words.railTabs
              : heading.innerText.trim(),
        }))
        .filter(({ label }) => label.length > 0),
    );
  }
  function jump(heading: HTMLElement) {
    if (!body.current?.contains(heading)) return;
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
    const pane = body.current;
    if (heading.matches(".wo-title")) pane.scrollTop = 0;
    else {
      const offset =
        heading.getBoundingClientRect().top - pane.getBoundingClientRect().top;
      pane.scrollTop +=
        offset - Number.parseFloat(getComputedStyle(pane).scrollPaddingTop);
    }
  }
  return (
    <MenuTrigger
      onOpenChange={(open) => {
        if (open) collect();
      }}
    >
      <button
        type="button"
        className="hum-btn hum-btn--secondary wo-jump"
        aria-label={words.jumpTo}
        title={words.jumpTo}
      >
        <Icon id="menu" size={14} />
        <span>{words.jumpTo}</span>
      </button>
      <Menu
        placement="bottom end"
        aria-label={words.jumpTo}
        popoverClassName="wo-section-links"
      >
        {links.map(({ heading, label }, index) => (
          <MenuItem
            key={heading.id || label}
            id={index}
            onAction={() => jump(heading)}
          >
            {label}
          </MenuItem>
        ))}
      </Menu>
    </MenuTrigger>
  );
}

function Views({
  counts,
  shown,
  onShow,
}: {
  counts: { open: number; closed: number };
  shown: WorkOrderView;
  onShow: (view: WorkOrderView) => void;
}) {
  return (
    <SegmentedControl
      className="wo-views"
      aria-label={words.views}
      selectedKeys={[shown]}
      onSelectionChange={onChoice<WorkOrderView>(onShow)}
    >
      {(["open", "closed"] as const).map((v) => (
        <SegmentedControlItem key={v} id={v}>
          {v === "open" ? words.open : words.closedAndCancelled}
          <span className="wo-view-count">
            {v === "open" ? counts.open : counts.closed}
          </span>
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  );
}

function Search({
  query,
  filterRef,
  onQuery,
}: {
  query: string;
  filterRef: RefObject<HTMLInputElement | null>;
  onQuery: (q: string) => void;
}) {
  return (
    <label className="tray-filter wo-search">
      <Icon id="search" size={14} />
      <span className="sr-only">{t("web.workQueue.findLabel")}</span>
      <input
        ref={filterRef}
        type="search"
        className="hum-input"
        placeholder={t("web.workQueue.find")}
        onKeyDown={moveBetweenOrders}
        value={query}
        onChange={(e) => onQuery(e.target.value)}
      />
      {!query && <Kbd aria-hidden="true">/</Kbd>}
    </label>
  );
}

/** The offline list note's sentence with the time Hum last sent it, in mono. */
function ListSentAt({ at }: { at: string }) {
  const text = words.listOfflineBodyAt(at);
  const i = text.indexOf(at);
  if (i < 0) return text;
  return (
    <>
      {text.slice(0, i)}
      <span className="wo-mono">{at}</span>
      {text.slice(i + at.length)}
    </>
  );
}

function QueueSkeleton() {
  return (
    <div className="nq-list-skeleton" role="status" aria-busy="true">
      <span className="sr-only">{words.loading}</span>
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
        <span key={i} className="nq-skeleton-row">
          <span className="hum-skeleton" />
          <span className="hum-skeleton" />
          <span className="hum-skeleton" />
        </span>
      ))}
    </div>
  );
}

function WorkOrderList({
  tabular,
  register,
  actions,
  dense,
  display,
  onDisplay,
  layoutTools,
  siteName,
  timeZone,
  list,
  rows,
  breakIn,
  counts,
  shown,
  query,
  chosen,
  subTypes,
  online,
  filterRef,
  placeText,
  rowCodes,
  isStopped,
  plan,
  onShow,
  onQuery,
  onChoose,
  filters,
  change,
  narrowed,
  clear,
  onOpen,
  onRetry,
}: {
  siteName: string;
  dense: boolean;
  tabular: boolean;
  register: ReturnType<typeof useOrderRegister>;
  actions: (order: WorkOrder) => ReactNode;
  display: OrderDisplay;
  onDisplay: (display: OrderDisplay) => void;
  layoutTools: ReactNode;
  timeZone: string;
  list: ReturnType<typeof useWorkOrders>["list"];
  rows: WorkOrder[];
  breakIn: ReadonlySet<string>;
  counts: ReturnType<typeof queueOf>;
  filters: QueueFilters;
  change: (filters: QueueFilters) => void;
  narrowed: boolean;
  clear: () => void;
  shown: WorkOrderView;
  query: string;
  chosen: readonly Priority[];
  onChoose: (chosen: Priority[]) => void;
  subTypes: readonly WorkSubType[];
  online: boolean;
  filterRef: RefObject<HTMLInputElement | null>;
  placeText: (w: WorkOrder) => string;
  rowCodes: (w: WorkOrder) => string;
  isStopped: (w: WorkOrder) => boolean;
  plan: PlanContext;
  onShow: (view: WorkOrderView) => void;
  onQuery: (q: string) => void;
  onOpen: (id: string) => void;
  onRetry: () => void;
}) {
  const searched = query.trim() !== "";
  const filtered = searched || narrowed;
  const empty =
    rows.length === 0
      ? workOrdersEmptyOf({ query, chosen, view: shown, filtered: narrowed })
      : null;
  const { sort } = filters;
  const active =
    shown === "closed"
      ? "closed"
      : filters.notReady
        ? "waiting"
        : filters.statuses.length === 1 && filters.statuses[0] === "in_progress"
          ? "progress"
          : "open";
  const views = [
    ["open", words.open, counts.open],
    ["progress", workOrderStatusLabels.in_progress, counts.progressTotal],
    ["waiting", readinessCopy.notReady, counts.waitingTotal],
    ["closed", t("web.register.history"), counts.closed],
  ] as const;
  return (
    <main className="shell-sheet wo-list-sheet is-washed register">
      <h1 className="sr-only">{words.workOrders}</h1>
      <div className="register-scopes">
        <SegmentedControl
          className="register-tabs"
          presentation="navigation"
          aria-label={words.views}
          selectedKeys={[active]}
          onSelectionChange={onChoice<(typeof views)[number][0]>((key) => {
            onShow(key === "closed" ? "closed" : "open");
            change({
              ...filters,
              statuses: key === "progress" ? ["in_progress"] : [],
              notReady: key === "waiting",
            });
          })}
        >
          {views.map(([id, label, count]) => (
            <SegmentedControlItem
              key={id}
              id={id}
              aria-label={`${label} ${count}`}
            >
              {label} <span className="register-count">{count}</span>
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
        <p
          className={tabular && filtered ? "wo-list-count" : "sr-only"}
          role="status"
        >
          {filtered
            ? words.filteredCount(rows.length, counts.total)
            : shown === "open"
              ? words.openCount(counts.open)
              : words.closedCount(counts.closed)}
        </p>
        {layoutTools}
      </div>
      <div className="wo-list-tools wash-ground">
        <Search query={query} filterRef={filterRef} onQuery={onQuery} />
        <ChipMenu
          label={priorityChipText(chosen)}
          name={words.priorityChip}
          active={chosen.length > 0}
          onClear={() => onChoose([])}
          choice="multiple"
        >
          <ChipMenuRows selected={chosen.map(String)}>
            {priorities.map((p) => (
              <MenuOption
                key={p}
                id={String(p)}
                label={words.priority(p)}
                count={counts.byPriority[p]}
                onPick={() => onChoose(togglePriority(chosen, p))}
              />
            ))}
          </ChipMenuRows>
        </ChipMenu>
        <QueueControls
          filters={filters}
          counts={counts}
          shown={shown}
          change={change}
        />
        <OrderColumns
          display={display}
          onDisplay={onDisplay}
          filters={filters}
          change={change}
        />
        {narrowed ? (
          <button
            type="button"
            className="audit-link"
            onClick={() => {
              clear();
              filterRef.current?.focus();
            }}
          >
            {words.clearFilters}
          </button>
        ) : null}
      </div>
      {list.kind === "failed" && list.view === null ? (
        <LoadFailed
          className="wo-empty is-centred"
          title={words.loadFailedTitle}
          body={
            loadFailureBody(online) === "server"
              ? statesCopy.serverBody
              : statesCopy.connectWorkOrders
          }
          offline={!online}
          onRetry={onRetry}
        />
      ) : list.kind === "loading" ? (
        <div
          className="wo-table-skeleton wash-card"
          role="status"
          aria-busy="true"
        >
          <span className="sr-only">{words.loading}</span>
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <span key={i} className="hum-skeleton" />
          ))}
        </div>
      ) : empty?.kind === "allDone" ? (
        <QuietLine text={words.emptyOpenTitle} />
      ) : empty?.kind === "closed" ? (
        <EmptyView
          className="wo-empty"
          title={words.emptyClosedTitle}
          body={words.emptyClosedBody}
        />
      ) : empty ? (
        <EmptyView
          className="wo-empty"
          title={
            empty.kind === "search"
              ? words.noResults(query.trim())
              : words.noFilterMatches
          }
          body={
            empty.kind === "search"
              ? words.searchScope(shown, siteName)
              : undefined
          }
          actions={
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={clear}
            >
              {words[empty.reset]}
            </button>
          }
        />
      ) : (
        <div className="wo-table-wrap wash-card">
          {list.kind === "failed" && !online ? (
            <OfflineNote
              body={
                list.at ? (
                  <ListSentAt at={clockTime(list.at, timeZone)} />
                ) : (
                  words.listOfflineBody
                )
              }
            />
          ) : list.kind === "failed" ? (
            <div className="wo-note" role="status">
              <Icon id="alert" size={16} />
              <p>{words.loadFailedTitle}</p>
              <TryAgain onClick={onRetry} />
            </div>
          ) : null}
          {tabular ? (
            <OrderTable
              register={register}
              actions={actions}
              display={display}
              onDisplay={onDisplay}
              filters={filters}
              change={change}
              dense={dense}
              plan={plan}
              preview={(w) => {
                const info = listPlanCells(w, plan);
                return (
                  <div className="wo-preview">
                    <dl>
                      <div>
                        <dt>{words.dayAndShift}</dt>
                        <dd>
                          {needsDayAndShift(w) ? (
                            <NeedsSchedule>{NEEDS_DAY_AND_SHIFT}</NeedsSchedule>
                          ) : (
                            info.dayAndShift
                          )}
                        </dd>
                      </div>
                      <div>
                        <dt>{words.lead}</dt>
                        <dd>{info.lead}</dd>
                      </div>
                      {w.estimated_hours !== null && (
                        <div>
                          <dt>{words.estimatedDuration}</dt>
                          <dd>{hoursText(w.estimated_hours)}</dd>
                        </div>
                      )}
                      {w.description && (
                        <div>
                          <dt>{words.problem}</dt>
                          <dd>{w.description}</dd>
                        </div>
                      )}
                    </dl>
                    <UnmetChecks order={w} />
                  </div>
                );
              }}
              cells={(w) => {
                const cells = listPlanCells(w, plan);
                return {
                  id: <span className="hum-tag-id">{codeOf(w)}</span>,
                  workOrder: (
                    <>
                      {" "}
                      <button
                        type="button"
                        className="wo-row-open"
                        data-work-id={w.id}
                        aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown"
                        onKeyDown={moveBetweenOrders}
                        onClick={() => onOpen(w.id)}
                      >
                        <span className="wo-row-title" title={w.title}>
                          {w.title}
                        </span>
                        <span className="wo-row-flags">
                          <span className="wo-row-meta" title={placeText(w)}>
                            {!display.hidden.includes("type") && (
                              <span className="wo-under-title">
                                {workTypeLine(w, subTypes)}{" "}
                                <span aria-hidden="true">· </span>
                              </span>
                            )}
                            {placeText(w)}
                          </span>
                          {w.unplanned ? (
                            <span className="wo-unplanned">
                              {t("web.workOrders.unplanned")}
                            </span>
                          ) : null}
                          {isStopped(w) ? <StoppedSignal /> : null}
                          {breakIn.has(w.id) ? <BreakInPill /> : null}
                        </span>
                      </button>
                      <ReviewBadge table="work_order" id={w.id} />
                    </>
                  ),
                  status: (
                    <>
                      <StatusPill
                        status={w.status}
                        className={
                          w.status === "on_hold"
                            ? "pill-start"
                            : "pill-start wo-listed-status"
                        }
                      />
                    </>
                  ),
                  priority: (
                    <span className="wo-row-priority" data-level={w.priority}>
                      <span aria-hidden="true" className="priority-bars">
                        <i />
                        <i />
                        <i />
                      </span>
                      <span className="sr-only">
                        {words.priority(w.priority)}
                      </span>
                      <span aria-hidden="true">
                        {t("web.workQueue.priorityShort", {
                          level: w.priority,
                        })}
                      </span>
                    </span>
                  ),
                  type: (
                    <span className="wo-row-type">
                      {workTypeLine(w, subTypes)}
                    </span>
                  ),
                  dayAndShift: (
                    <span
                      className={`wo-row-type${needsDayAndShift(w) || hasDayAndShift(w) ? "" : " wo-muted-text"}`}
                    >
                      {" "}
                      {needsDayAndShift(w) ? (
                        <NeedsSchedule>{NEEDS_DAY_AND_SHIFT}</NeedsSchedule>
                      ) : (
                        cells.dayAndShift
                      )}
                    </span>
                  ),
                  lead: (
                    <span
                      className={`wo-row-type${w.lead_id === null ? " wo-muted" : ""}`}
                    >
                      {w.lead_id && (
                        <span
                          className="register-initials"
                          aria-hidden="true"
                          data-tone={(cells.lead.codePointAt(0) ?? 0) % 4}
                        >
                          {initials(cells.lead)}
                        </span>
                      )}
                      {cells.lead}
                    </span>
                  ),
                };
              }}
            />
          ) : (
            <ul className="wo-narrow-rows">
              {rows.map((w) => {
                const cells = listPlanCells(w, plan);
                return (
                  <li key={w.id}>
                    <button
                      type="button"
                      className="wo-narrow-row"
                      data-work-id={w.id}
                      onKeyDown={moveBetweenOrders}
                      onClick={() => onOpen(w.id)}
                    >
                      <span className="wo-narrow-title">{w.title}</span>
                      <StatusPill status={w.status} className="pill-end" />
                      <UnmetChecks order={w} compact />
                      <span className="wo-narrow-line">
                        <span className="wo-code">{rowCodes(w)}</span>
                        {w.unplanned ? (
                          <span className="wo-unplanned">
                            {t("web.workOrders.unplanned")}
                          </span>
                        ) : null}
                        {isStopped(w) ? <StoppedSignal /> : null}
                        {breakIn.has(w.id) ? <BreakInPill /> : null}
                        <span aria-hidden="true">·</span>
                        {needsDayAndShift(w) ? (
                          <NeedsSchedule>{NEEDS_DAY_AND_SHIFT}</NeedsSchedule>
                        ) : (
                          <span
                            className={
                              hasDayAndShift(w) ? undefined : "wo-muted-text"
                            }
                          >
                            {cells.dayAndShift}
                          </span>
                        )}
                      </span>
                      <span className="wo-narrow-lead">{cells.lead}</span>
                    </button>
                    <ReviewBadge table="work_order" id={w.id} />
                  </li>
                );
              })}
            </ul>
          )}
          <p className="wo-list-foot">
            {words.listFooter(
              rows.length,
              counts.total,
              shown === "open",
              sort
                ? t(
                    sort.descending
                      ? "web.workQueue.descending"
                      : "web.workQueue.ascending",
                    { column: words.columns[sort.column] },
                  )
                : undefined,
            )}
          </p>
        </div>
      )}
    </main>
  );
}

// i18n-ignore: CSS selectors for the order table, narrow list and split queue.
const orderSurface = ".wo-list-sheet, .wo-tray";
// i18n-ignore: Row targets for keyboard navigation.
const orderButton = ".wo-row-open, .wo-narrow-row, .wo-card";

function moveBetweenOrders(
  event: KeyboardEvent<HTMLButtonElement | HTMLInputElement>,
) {
  if (
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    event.shiftKey ||
    event.nativeEvent.isComposing
  )
    return;
  const control = event.currentTarget;
  if (
    control instanceof HTMLButtonElement &&
    (event.key === "ArrowLeft" || event.key === "ArrowRight")
  ) {
    const preview = control
      .closest("tr")
      ?.querySelector<HTMLButtonElement>(".wo-preview-button");
    if (preview) {
      event.preventDefault();
      if (
        (preview.getAttribute("aria-expanded") === "true") !==
        (event.key === "ArrowRight")
      )
        preview.click();
    }
    return;
  }
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  const surface = control.closest(orderSurface);
  if (!surface) return;
  const results = Array.from(
    surface.querySelectorAll<HTMLButtonElement>(orderButton),
  );
  if (control instanceof HTMLInputElement) {
    if (event.key === "ArrowDown" && results[0]) {
      event.preventDefault();
      results[0].focus();
    }
    return;
  }
  const index = results.indexOf(control);
  if (index < 0) return;
  event.preventDefault();
  const next = results[index + (event.key === "ArrowDown" ? 1 : -1)];
  if (next) {
    next.focus();
  } else if (event.key === "ArrowUp") {
    surface.querySelector<HTMLInputElement>(".wo-search input")?.focus();
  }
}

function Queue({
  boardSwitch,
  siteName,
  rows,
  breakIn,
  counts,
  shown,
  query,
  selected,
  narrowed,
  clear,
  filterRef,
  placeCode,
  isStopped,
  plan,
  onShow,
  onQuery,
  onOpen,
  onClose,
}: {
  plan: PlanContext;
  siteName: string;
  rows: readonly WorkOrder[];
  breakIn: ReadonlySet<string>;
  counts: { total: number; open: number; closed: number };
  shown: WorkOrderView;
  query: string;
  selected: string;
  narrowed: boolean;
  clear: () => void;
  filterRef: RefObject<HTMLInputElement | null>;
  placeCode: (w: WorkOrder) => string;
  isStopped: (w: WorkOrder) => boolean;
  onShow: (view: WorkOrderView) => void;
  onQuery: (q: string) => void;
  onOpen: (id: string) => void;
  onClose?: () => void;
  boardSwitch: ReactNode;
}) {
  return (
    <>
      <div className="tray-head">
        <h2 className="tray-title">
          <span className="hum-type-title-section">
            {words.workOrders}
            <span className="tray-count">{rows.length}</span>
          </span>
          {onClose ? (
            <button
              type="button"
              className="hum-btn hum-btn--secondary tray-close"
              aria-label={words.closeQueue}
              onClick={onClose}
            >
              <Icon id="close" size={16} />
            </button>
          ) : null}
        </h2>
        {boardSwitch}
        <Search query={query} filterRef={filterRef} onQuery={onQuery} />
        <Views counts={counts} shown={shown} onShow={onShow} />
        {narrowed ? (
          <button
            type="button"
            className="audit-link"
            onClick={() => {
              clear();
              filterRef.current?.focus();
            }}
          >
            {words.clearFilters}
          </button>
        ) : null}
      </div>
      <ul className="wo-queue" aria-label={words.queueLabel(siteName)}>
        {rows.map((w) => (
          <li key={w.id}>
            <button
              type="button"
              className={`wo-card${w.id === selected ? " is-selected" : ""}`}
              aria-current={w.id === selected ? "true" : undefined}
              onClick={() => onOpen(w.id)}
              onKeyDown={moveBetweenOrders}
            >
              <span className="wo-card-line">
                <span className="hum-tag-id">{codeOf(w)}</span>
                {isStopped(w) ? <StoppedSignal /> : null}
                <StatusPill status={w.status} />
              </span>
              <span className="wo-card-title">{w.title}</span>
              <UnmetChecks order={w} compact />
              {breakIn.has(w.id) ? <BreakInPill /> : null}
              <span className="wo-card-meta">
                {w.unplanned ? (
                  <span className="wo-unplanned">
                    {t("web.workOrders.unplanned")}
                  </span>
                ) : null}
                {[
                  placeCode(w),
                  words.priority(w.priority),
                  needsDayAndShift(w) ? null : cardDayAndShift(w, plan.shifts),
                ]
                  .filter(Boolean)
                  .join(" · ")}
                {needsDayAndShift(w) ? (
                  <>
                    {" · "}
                    <NeedsSchedule>{NEEDS_DAY_AND_SHIFT}</NeedsSchedule>
                  </>
                ) : null}
              </span>
            </button>
          </li>
        ))}
        {rows.length === 0 ? (
          narrowed ? (
            <li className="tray-empty-hint">{words.noFilterMatches}</li>
          ) : query.trim() ? (
            <li className="tray-empty" role="status">
              <p className="tray-empty-title">
                {words.noResults(query.trim())}
              </p>
              <p className="hum-type-body tray-empty-hint">
                {words.searchScope(shown, siteName)}
              </p>
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={() => onQuery("")}
              >
                {words.clearSearch}
              </button>
            </li>
          ) : (
            <li className="tray-empty-hint">
              {shown === "open" ? words.emptyOpenTitle : words.emptyClosedTitle}
            </li>
          )
        ) : null}
      </ul>
      <p className="wo-queue-foot">
        {words.filteredCount(rows.length, counts.total)}
      </p>
    </>
  );
}

function WorkOrderSheet({
  onOpenPurchaseOrder,
  renderPurchase,
  reservations,
  detail,
  layout,
  title,
  startable,
  start,
  filled,
  lastOrder,
  lead,
  cost,
  rail,
  checklist,
  documents,
  proposals,
  breakIn,
  source,
  followUps,
  downtime,
  onOpenOrder,
  loading,
  subTypes,
  timeZone,
  placeText,
  assetState,
  assetPlate,
  plan,
  planner,
  onAssign,
  viewer,
  may,
  online,
  onMarkMet,
  onSetBack,
  onChooseChecks,
  onDeleteRecording,
  onMarkMissing,
  onOpenAsset,
  onOpenPm,
  onOpenPmVersion,
  onActivity,
  onCrews,
  holdPanel,
  timeStrip,
  timeBusy,
  startGuarded,
  startTimerInLead,
  stopTimerInLead,
  onStartTimer,
  onStopTimer,
  onAddTime,
  timeEntries,
  closing,
  closeOut,
}: {
  renderPurchase:
    | ((shortage: ShortagePurchase, close: () => void) => ReactNode)
    | undefined;
  reservations?: ReservationSource;
  layout: RecordLayout;
  /** The new look's title, where the page header has no room for it. */
  title: ReactNode;
  startable: boolean;
  start: StartHere | null;
  /** The new look's one filled button is taken. */
  filled: boolean;
  lastOrder: WorkOrder | null;
  lead: ReactNode;
  cost: CostParts;
  rail: ReactNode;
  /** Close-out and its checklist stay in the sheet while the other sections tuck away. */
  closing: boolean;
  closeOut: ReactNode;
  checklist: ReactNode;
  documents: ReactNode;
  /** Waiting agent proposals, under the header and status block. */
  proposals?: ReactNode;
  plan: PlanContext;
  /** The person plans work here (they see controls, not the planner note). */
  planner: boolean;
  onAssign?: () => void;
  detail: WorkOrderDetail;
  onOpenPurchaseOrder?: ((id: string, allocated: boolean) => void) | undefined;
  breakIn: boolean;
  source?: WorkOrder;
  followUps: readonly WorkOrder[];
  downtime: ReactNode;
  onOpenOrder: (id: string) => void;
  loading: boolean;
  subTypes: readonly WorkSubType[];
  timeZone: string;
  placeText: string;
  assetState: string | undefined;
  assetPlate: ReactNode;
  viewer: Viewer;
  may: (action: Action) => boolean;
  online: boolean;
  onMarkMet: (check: ReadinessCheckName) => void;
  onSetBack: (check: ReadinessCheckName) => void;
  onChooseChecks: () => void;
  onDeleteRecording: (mediaId: string) => void;
  onMarkMissing: (mediaId: string, kind: MediaKind) => void;
  onOpenAsset?: () => void;
  onOpenPm?: (id: string) => void;
  onOpenPmVersion?: (
    id: string,
    number: number,
    from: { workOrderId: string; code: string },
  ) => void;
  onActivity: () => void;
  onCrews?: () => void;
  holdPanel: HoldPanelView | null;
  timeStrip: TimeStripView | null;
  timeBusy: boolean;
  startGuarded: boolean;
  startTimerInLead: boolean;
  stopTimerInLead: boolean;
  onStartTimer: () => void;
  onStopTimer: () => void;
  onAddTime: () => void;
  timeEntries: ReactNode;
}) {
  const order = detail.work_order;
  const justStarted = useJustStarted(order);
  const madeFrom = pmOrderSource(order);
  const header = priorityHeader(order, timeZone);
  const creator =
    order.unplanned &&
    detail.events.find((e) => e.kind === "created")?.actor_name;
  const block = planBlock(order, plan);
  const mark = (field: string) => (
    <FieldMark
      table="work_order"
      id={order.id}
      field={field}
      onOpen={onActivity}
    />
  );
  const proposedBy = (fields: readonly string[]) => {
    const mark = fieldMarkOf(
      detail.agent_fields,
      detail.agent_grant_fields,
      fields,
      new Date(),
      timeZone,
    );
    return mark ? (
      <span className="wo-plan-sub ap-provenance">
        {mark.text}
        {mark.time ? <span className="agent-mono">{mark.time}</span> : null}
      </span>
    ) : null;
  };
  const preparing =
    order.status === "approved" ||
    order.status === "planned" ||
    order.status === "scheduled";
  const checks = closing ? null : (
    <Readiness
      order={order}
      bookings={detail.service_bookings}
      onOpenPurchaseOrder={onOpenPurchaseOrder}
      may={mayForOrder(order, may, viewer, plan.crews)}
      online={online}
      timeZone={timeZone}
      onMarkMet={onMarkMet}
      onSetBack={onSetBack}
      onChooseChecks={onChooseChecks}
    />
  );
  const sourceLink = source ? (
    <div className="wo-follow-up-source">
      <button
        type="button"
        className="wo-link"
        onClick={() => onOpenOrder(source.id)}
      >
        {words.followUpOf(codeOf(source), source.title)}
      </button>
      <StatusPill status={source.status} />
    </div>
  ) : null;
  const partsAccess =
    reservations &&
    reservationAccess({
      source: reservations,
      order,
      may,
      online,
      open: onOpenOrder,
    });
  const partsSection = reservations && (
    <PartsRequired
      key={[
        order.id,
        reservations.siteId,
        reservations.viewerId ?? reservations.revision,
        may("kitPartReservations"),
        may("reserveParts"),
        may("movePartReservations"),
        may("readSiteRecords"),
      ].join("-")}
      source={reservations}
      renderPurchase={renderPurchase}
      order={order}
      may={may}
      online={online}
      open={onOpenOrder}
      people={plan.people}
      timeZone={timeZone}
    />
  );
  const planSection = (
    <section className="wo-plan" aria-labelledby={`wo-plan-${order.id}`}>
      <div className="wo-plan-head">
        <h2
          id={`wo-plan-${order.id}`}
          tabIndex={-1}
          className="hum-type-title-section"
        >
          {words.plan}
        </h2>
        {planner && !isLocked(order.status) ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={!onAssign}
            onClick={onAssign}
          >
            {words.assignAction}
          </button>
        ) : isLocked(order.status) ? null : (
          <span className="wo-muted">{words.onlyPlanner}</span>
        )}
      </div>
      <dl className="wo-plan-columns">
        <div>
          <dt>{words.dayAndShift}</dt>
          <dd>
            {block.needsDayAndShift ? (
              <NeedsSchedule>{NEEDS_DAY_AND_SHIFT}</NeedsSchedule>
            ) : hasDayAndShift(order) ? (
              block.dayAndShift
            ) : (
              <span className="wo-muted-text">{block.dayAndShift}</span>
            )}
            {mark("scheduled_day")}
            {mark("scheduled_shift_id")}
            {proposedBy([
              "scheduled_day",
              "scheduled_shift_id",
              "scheduled_start_time",
            ])}
            {block.shiftLine ? (
              <span className="wo-plan-sub wo-mono">{block.shiftLine}</span>
            ) : null}
          </dd>
        </div>
        <div className="wo-plan-duration">
          <dt>{words.estimatedDuration}</dt>
          <dd className="wo-mono">
            {block.hours}
            {mark("estimated_hours")}
            {proposedBy(["estimated_hours"])}
          </dd>
        </div>
        <div className="wo-plan-duration">
          <dt>{labourCopy.crewSize}</dt>
          <dd className="wo-mono">
            {block.crewSize}
            {mark("planned_headcount")}
          </dd>
        </div>
        <div className="wo-plan-duration">
          <dt>{labourCopy.hours}</dt>
          <dd>
            {block.labour}
            {mark("labour_hours_override")}
          </dd>
        </div>
        <div>
          <dt>{words.lead}</dt>
          <dd className={order.lead_id === null ? "wo-muted" : undefined}>
            {block.lead}
            {mark("lead_id")}
            {proposedBy(["lead_id"])}
          </dd>
        </div>
        <div>
          <dt>{words.with}</dt>
          <dd>
            {block.with}
            {mark("assignee_ids")}
            {mark("crew_id")}
            {proposedBy(["assignee_ids", "crew_id"])}
            <span className="wo-plan-sub">{words.eachLogs}</span>
            {onCrews ? (
              <button type="button" className="wo-link" onClick={onCrews}>
                {words.crewsAndShiftsLink}
              </button>
            ) : null}
          </dd>
        </div>
      </dl>
      <dl className="wo-plan-rows">
        {downtime ? (
          <div className="wo-plan-wide">
            <dt>{t("web.work-orders.WorkOrdersPage.WorkOrderSheet")}</dt>
            <dd>{downtime}</dd>
          </div>
        ) : null}
        <div className="wo-plan-wide">
          <dt>{words.followUps}</dt>
          <dd>
            {followUps.length ? (
              <ul className="wo-follow-ups">
                {followUps.map((followUp) => (
                  <li key={followUp.id}>
                    <button
                      type="button"
                      className="wo-link"
                      onClick={() => onOpenOrder(followUp.id)}
                    >
                      {codeOf(followUp)} · {followUp.title}
                    </button>
                    <StatusPill status={followUp.status} />
                  </li>
                ))}
              </ul>
            ) : (
              words.noFollowUps
            )}
          </dd>
        </div>
        <div>
          <dt>{order.asset_id ? words.asset : words.location}</dt>
          <dd>
            {onOpenAsset ? (
              <button type="button" className="wo-link" onClick={onOpenAsset}>
                {placeText}
              </button>
            ) : (
              placeText
            )}
          </dd>
        </div>
        {madeFrom ? (
          <PmProvenance
            made={madeFrom}
            paused={(order.pm ?? order.pm_meter)?.asset_paused === true}
            assetState={assetState}
            onOpen={onOpenPm}
            onOpenVersion={
              onOpenPmVersion
                ? (number) =>
                    onOpenPmVersion(madeFrom.pmId, number, {
                      workOrderId: order.id,
                      code: order.code ?? words.columns.workOrder,
                    })
                : undefined
            }
          />
        ) : order.pm_meter?.asset_paused ? (
          <PmOrderFlag by={pmOrderPausedBy(assetState)} />
        ) : null}
        {order.planned_parts?.length ? (
          <div className="wo-plan-wide">
            <dt>{t("web.pm-contents.plannedParts")}</dt>
            <dd>
              <ul className="wo-planned-parts">
                {order.planned_parts.map((part) => (
                  <li key={`${part.name}-${part.quantity}`}>
                    {pmPartLine(part)}
                  </li>
                ))}
              </ul>
            </dd>
          </div>
        ) : null}
        {!order.description && !lookIsNext() ? (
          <div className="wo-plan-wide">
            <dt>{words.problem}</dt>
            <dd>
              {words.none}
              {mark("description")}
              {proposedBy(["description"])}
            </dd>
          </div>
        ) : null}
      </dl>
    </section>
  );
  const binCount =
    may("assignGuestBinCount") && !isLocked(order.status) ? (
      <AssignBinCount
        key={order.id}
        order={order.id}
        label={`${codeOf(order)} · ${order.title}`}
        online={online}
      />
    ) : null;
  const timeSection = timeStrip ? (
    <TimeWorkedStrip
      strip={timeStrip}
      online={online}
      busy={timeBusy}
      startGuarded={startGuarded}
      startTimerInLead={startTimerInLead}
      stopTimerInLead={stopTimerInLead}
      onStartTimer={onStartTimer}
      onStopTimer={onStopTimer}
      onAddTime={onAddTime}
      entries={timeEntries}
    />
  ) : null;
  const media = (
    <>
      <UploadCard detail={detail} />
      <Attachments
        detail={detail}
        viewer={viewer}
        onDelete={onDeleteRecording}
        onMarkMissing={onMarkMissing}
      />
    </>
  );
  const two = layout.columns === 2;
  if (lookIsNext()) {
    const startedBy = creator ? (
      <p className="wo-row-meta">
        {t("web.workOrders.startedBy", { name: creator })}
      </p>
    ) : null;
    const said = [
      proposedBy(["priority"]),
      proposedBy(["title"]),
      proposedBy(["work_type", "sub_type_id"]),
    ].filter((line) => line !== null);
    const problemId = `wo-problem-${order.id}`;
    const problemProposal = proposedBy(["description"]);
    const hasProblem =
      order.description ||
      problemProposal ||
      startedBy ||
      said.length > 0 ||
      sourceLink ||
      detail.request_photo_ids?.length;
    const panels: Record<RecordSection, ReactNode> = {
      problem: hasProblem ? (
        <section className="wo-plan nq-problem" aria-labelledby={problemId}>
          <div className="wo-plan-head">
            <h2 id={problemId} className="hum-type-title-section">
              {words.problem}
            </h2>
          </div>
          <div className="nq-problem-body">
            <div className="wo-problem-text">
              {order.description || t("web.orderPage.noneYet")}
              {mark("description")}
              {problemProposal}
            </div>
            {startedBy}
            {said.map((line, index) => (
              <Fragment key={index}>{line}</Fragment>
            ))}
            {sourceLink}
            {detail.request_photo_ids?.length ? (
              <ReportPhotos key={order.id} ids={detail.request_photo_ids} />
            ) : null}
          </div>
        </section>
      ) : null,
      checks: (
        <ChecksPanel
          order={order}
          startable={startable}
          start={start}
          filled={filled}
          bookings={detail.service_bookings}
          onOpenPurchaseOrder={onOpenPurchaseOrder}
          may={mayForOrder(order, may, viewer, plan.crews)}
          online={online}
          timeZone={timeZone}
          onMarkMet={onMarkMet}
          onSetBack={onSetBack}
          onChooseChecks={onChooseChecks}
          waitsOn={{ parts: partsAccess?.rows ?? undefined, assetState }}
          onOpenParts={
            partsAccess
              ? () => {
                  const parts = document.getElementById("required-parts");
                  parts?.closest("section")?.scrollIntoView();
                  parts?.focus({ preventScroll: true });
                }
              : undefined
          }
        />
      ),
      nextStep: lead,
      machine: assetPlate ? (
        <MachinePanel last={lastOrder} timeZone={timeZone} onOpen={onOpenOrder}>
          {assetPlate}
        </MachinePanel>
      ) : null,
      checklist,
      parts: partsSection,
      details: two ? null : rail,
      plan: planSection,
      bin: binCount,
      time: timeSection,
      closeOut,
      cost: <CostStack parts={cost} className="cost-section" />,
      documents,
      media,
    };
    const sections = recordSectionsOf({
      status: order.status,
      closing,
      checks: order.readiness.length,
      unmet: unmetChecks(order.readiness).length,
    });
    return (
      <article
        className={`wo-record wo-job${two ? " is-two" : ""}${justStarted ? " is-starting" : ""}`}
      >
        {title}
        <div className="wo-job-main">
          <ReviewBanner table="work_order" id={order.id} />
          {closing ? null : (
            <>
              {holdPanel ? <HoldPanel panel={holdPanel} pill={false} /> : null}
              {order.status === "cancelled" ? (
                <CancelledBlock detail={detail} timeZone={timeZone} />
              ) : null}
              {proposals}
            </>
          )}
          <div className="wo-record-body">
            <div className="wo-record-left">
              {sections.map((section) => (
                <Fragment key={section}>{panels[section]}</Fragment>
              ))}
            </div>
          </div>
        </div>
        {two ? <div className="wo-record-right">{rail}</div> : null}
      </article>
    );
  }
  return (
    <article className={`wo-record wo-job${two ? " is-two" : ""}`}>
      <div className="wo-record-head is-full">
        <div className="wo-intro">
          <div className="wo-title-block">
            <p className="wo-meta">
              <span className="hum-tag-id">{codeOf(order)}</span>
              <StatusPill status={order.status} />
              {order.unplanned ? (
                <span className="wo-unplanned">
                  {t("web.workOrders.unplanned")}
                </span>
              ) : null}
              {breakIn ? <BreakInPill /> : null}
              <span className="wo-priority-chip">{header.chip}</span>
            </p>
            {proposedBy(["priority"])}
            <h1 className="wo-title">{order.title}</h1>
            {proposedBy(["title"])}
            <p className="hum-type-meta wo-meta">
              <span>{workTypeLine(order, subTypes)}</span>
              {mark("work_type")}
              {mark("sub_type_id")}
              <span>{header.finish}</span>
            </p>
            {proposedBy(["work_type", "sub_type_id"])}
            {creator ? (
              <p className="wo-row-meta">
                {t("web.workOrders.startedBy", {
                  name: creator,
                })}
              </p>
            ) : null}
            {mark("title")}
            {assetPlate}
            {!closing && order.description ? (
              <div className="wo-brief">
                <span className="hum-type-meta">{words.problem}</span>
                <div className="wo-problem-text">
                  {order.description}
                  {mark("description")}
                  {proposedBy(["description"])}
                </div>
              </div>
            ) : null}
            {sourceLink}
          </div>
          {!closing && detail.request_photo_ids?.length ? (
            <ReportPhotos key={order.id} ids={detail.request_photo_ids} />
          ) : null}
        </div>
        {two ? null : lead}
      </div>
      {two ? (
        <div className="wo-record-right">
          {lead}
          {rail}
        </div>
      ) : null}
      <div className="wo-job-main">
        <ReviewBanner table="work_order" id={order.id} />
        {closing ? null : (
          <>
            {holdPanel ? <HoldPanel panel={holdPanel} pill={false} /> : null}
            {order.status === "cancelled" ? (
              <CancelledBlock detail={detail} timeZone={timeZone} />
            ) : (
              <StatusBlock
                compact={layout.tabs === "underline"}
                detail={detail}
                loading={loading}
                timeZone={timeZone}
              />
            )}
            {proposals}
            {isLocked(order.status) || order.status === "complete" ? (
              <CostStrip
                parts={cost}
                className="cost-section wo-record-strip"
              />
            ) : null}
          </>
        )}
        <div className="wo-record-body">
          <div className="wo-record-left">
            {closing ? closeOut : null}
            {preparing ? checks : null}
            {checklist}
            {two ? null : rail}
            {!preparing ? checks : null}
            {closing ? null : (
              <>
                {partsSection}
                {planSection}
                {binCount}
                {timeSection}
                {isLocked(order.status) || order.status === "complete" ? (
                  cost.ledger
                ) : (
                  <CostStack
                    parts={cost}
                    className="cost-section wo-record-strip"
                  />
                )}
                {closeOut}
                {documents}
                {media}
              </>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}

export function UploadCard({ detail }: { detail: WorkOrderDetail }) {
  const card = uploadCardOf(detail.media, detail.work_order.status);
  if (!card) return null;
  return (
    <section className="wo-upload" aria-label={card.title}>
      <div className="wo-upload-head">
        <span className="wo-upload-title">{card.title}</span>
        <span className="wo-mono">{card.count}</span>
      </div>
      <div
        className="wo-upload-bar"
        role="progressbar"
        aria-label={card.count}
        aria-valuemin={0}
        aria-valuemax={card.total}
        aria-valuenow={card.verified}
      >
        <span style={{ width: `${(100 * card.verified) / card.total}%` }} />
      </div>
      {card.waits ? <p className="wo-upload-waits">{card.waits}</p> : null}
    </section>
  );
}

export function Attachments({
  detail,
  viewer,
  onDelete,
  onMarkMissing,
}: {
  detail: WorkOrderDetail;
  viewer: Viewer;
  onDelete: (mediaId: string) => void;
  onMarkMissing: (mediaId: string, kind: MediaKind) => void;
}) {
  if (detail.media.length === 0) return null;
  const { photos, recordings } = mediaItems(
    detail.media,
    viewer,
    detail.work_order.status,
  );
  const headingId = `wo-media-${detail.work_order.id}`;
  return (
    <section className="wo-media" aria-labelledby={headingId}>
      <h2 id={headingId} className="hum-type-title-section">
        {mediaCopy.headingCount(detail.media.length)}
      </h2>
      {photos.length > 0 ? (
        <ul className="wo-photos">
          {photos.map((photo, i) => (
            <li key={photo.id} className="wo-photo">
              {photo.loads ? (
                <a
                  className="wo-photo-tile"
                  href={mediaContentPath(photo.id)}
                  target="_blank"
                  rel="noopener"
                  aria-label={mediaCopy.openPhoto(i + 1)}
                >
                  <img
                    src={mediaContentPath(photo.id)}
                    alt={mediaCopy.photo(i + 1)}
                    loading="lazy"
                  />
                </a>
              ) : (
                <span
                  className={`wo-photo-tile ${photo.missing ? "is-missing" : "is-waiting"}`}
                >
                  <Icon id={photo.missing ? "image-off" : "clock"} size={16} />
                  <span className="sr-only">{mediaCopy.photo(i + 1)}</span>
                </span>
              )}
              <MissingPill item={photo} />
              <span className="wo-media-line">{photo.line}</span>
              <MediaDetail item={photo} />
              <MarkMissing item={photo} onMarkMissing={onMarkMissing} />
            </li>
          ))}
        </ul>
      ) : null}
      {recordings.length > 0 ? (
        <ul className="wo-recordings">
          {recordings.map((rec) => (
            <Recording
              key={rec.id}
              item={rec}
              onDelete={onDelete}
              onMarkMissing={onMarkMissing}
            />
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function MissingPill({ item }: { item: MediaItem }) {
  return item.missing ? (
    <Badge
      icon={item.kind === "photo" ? "image-off" : "mic-off"}
      className="pill-start"
    >
      {mediaCopy.missing}
    </Badge>
  ) : null;
}

function MediaDetail({ item }: { item: MediaItem }) {
  return item.detail ? (
    <span className="wo-media-line">{item.detail}</span>
  ) : null;
}

function MarkMissing({
  item,
  onMarkMissing,
}: {
  item: MediaItem;
  onMarkMissing: (mediaId: string, kind: MediaKind) => void;
}) {
  return item.markable ? (
    <button
      type="button"
      className="wo-link wo-media-mark"
      onClick={() => onMarkMissing(item.id, item.kind)}
    >
      {mediaCopy.markMissing}
    </button>
  ) : null;
}

function Recording({
  item,
  onDelete,
  onMarkMissing,
}: {
  item: MediaItem;
  onDelete: (mediaId: string) => void;
  onMarkMissing: (mediaId: string, kind: MediaKind) => void;
}) {
  return (
    <li className="wo-recording">
      <div className="wo-recording-head">
        <span className="wo-recording-name">{mediaCopy.recording}</span>
        {item.length && !item.loads ? (
          <span className="wo-mono">{item.length}</span>
        ) : null}
        <MissingPill item={item} />
        {item.deletable ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary wo-recording-delete"
            onClick={() => onDelete(item.id)}
          >
            {mediaCopy.deleteRecording}
          </button>
        ) : null}
      </div>
      {item.loads ? (
        <VoiceNote mediaId={item.id} durationMs={item.durationMs} />
      ) : null}
      {item.note ? <p className="wo-media-note">{item.note}</p> : null}
      <span className="wo-media-line">{item.line}</span>
      <MediaDetail item={item} />
      <MarkMissing item={item} onMarkMissing={onMarkMissing} />
    </li>
  );
}

function StatusBlock({
  compact,
  detail,
  loading,
  timeZone,
}: {
  detail: WorkOrderDetail;
  compact: boolean;
  loading: boolean;
  timeZone: string;
}) {
  const [history, setHistory] = useState(false);
  const order = detail.work_order;
  const steps = stepperOf(order.status, detail.events);
  const checked = order.status !== "complete" && !isLocked(order.status);
  const unmet = unmetChecks(order.readiness);
  const ready = unmet.length === 0;
  const count = readinessCount(unmet.length, order.readiness.length);
  return (
    <section className="wo-status" aria-label={words.status}>
      <div className="wo-status-row">
        <span className="wo-status-label">{words.status}</span>
        <span className="wo-since">
          {words.since(siteDayTime(order.status_since, timeZone))}
          {order.status === "closed" ? ` · ${words.locked}` : null}
        </span>
        <div className="wo-readiness-summary" aria-live="polite">
          <span className="wo-status-label">{readinessCopy.heading}</span>
          {checked && order.readiness.length > 0 ? (
            <span className="job-checks" aria-hidden="true">
              {order.readiness.map((_, i) => (
                <span
                  key={i}
                  data-met={i < order.readiness.length - unmet.length}
                />
              ))}
            </span>
          ) : null}
          {checked ? (
            <>
              {ready ? (
                <span className="wo-since">{readinessCopy.ready}</span>
              ) : (
                <button
                  type="button"
                  className="wo-check-link"
                  title={checkList(unmet)}
                  onClick={() => {
                    document
                      .getElementById(`wo-readiness-${order.id}`)
                      ?.focus();
                  }}
                >
                  <Badge color="amber">{readinessCopy.notReady}</Badge>
                  <Icon id="arrow-down" size={14} />
                </button>
              )}
              {count ? <span className="wo-since">{count}</span> : null}
            </>
          ) : (
            <span className="wo-since">— · {readinessCopy.notChecked}</span>
          )}
        </div>
      </div>
      {compact ? (
        <button
          className="wo-history-toggle"
          type="button"
          aria-expanded={history}
          onClick={() => setHistory((v) => !v)}
        >
          <Icon id="history" size={16} />
          {t("web.job.history")}
          <Icon id={history ? "chevron-down" : "chevron-right"} size={16} />
        </button>
      ) : null}
      {(!compact || history) && (
        <ol className="wo-stepper" aria-label={words.stepper}>
          {steps.map((step) => (
            <li
              key={step.status}
              className={`wo-step is-${step.state}`}
              aria-current={step.state === "current" ? "step" : undefined}
            >
              <span className="wo-step-dot" aria-hidden="true" />
              <span className="wo-step-name">
                {workOrderStatusLabels[step.status]}
              </span>
              <span className="wo-step-at">
                {loading && step.state !== "future"
                  ? ""
                  : step.at
                    ? siteStepTime(step.at, timeZone)
                    : words.notReached}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/**
 * The checks that apply, each Met or Not met with who and when, the note
 * and, for a role that may, Mark met or Set back to not met (#159). A
 * Planner or Supervisor also chooses which checks apply before work starts.
 */
function Readiness({
  order,
  bookings,
  onOpenPurchaseOrder,
  may,
  online,
  timeZone,
  onMarkMet,
  onSetBack,
  onChooseChecks,
}: {
  order: WorkOrder;
  bookings: WorkOrderDetail["service_bookings"];
  onOpenPurchaseOrder: ((id: string, allocated: boolean) => void) | undefined;
  may: (action: Action) => boolean;
  online: boolean;
  timeZone: string;
  onMarkMet: (check: ReadinessCheckName) => void;
  onSetBack: (check: ReadinessCheckName) => void;
  onChooseChecks: () => void;
}) {
  const rows = readinessRows(order, may, timeZone);
  const choose = mayChooseChecks(order, may);
  if (rows.length === 0 && !choose) return null;
  const headingId = `wo-readiness-${order.id}`;
  return (
    <section className="wo-plan wo-readiness" aria-labelledby={headingId}>
      <div className="wo-check-heading">
        <h2 id={headingId} tabIndex={-1} className="hum-type-title-section">
          {readinessCopy.heading}
        </h2>
        {choose && online ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={onChooseChecks}
          >
            {readinessCopy.choose}
          </button>
        ) : null}
      </div>
      {rows.length === 0 ? (
        <p className="wo-media-line">{readinessCopy.none}</p>
      ) : (
        <dl className="wo-check-ledger">
          {rows.map((row) => (
            <div key={row.check}>
              <dt>{row.label}</dt>
              <dd>
                <div className="wo-check-info">
                  <span
                    className={
                      row.met ? "wo-check-state is-met" : "wo-check-state"
                    }
                  >
                    <Icon
                      id={
                        row.met
                          ? "check-circle"
                          : row.check === "permit_or_lockout"
                            ? "lock"
                            : "warning"
                      }
                      size={15}
                    />
                    {row.state}
                  </span>
                  {row.check === "tools_or_contractor_booked" && (
                    <BookingLines
                      bookings={bookings}
                      online={online}
                      onOpenPurchaseOrder={onOpenPurchaseOrder}
                    />
                  )}
                  {row.by ? (
                    <span className="wo-media-line">{row.by}</span>
                  ) : null}
                  {row.note ? (
                    <span className="wo-media-note">{row.note}</span>
                  ) : null}
                </div>
                {row.action &&
                online &&
                !(
                  row.check === "tools_or_contractor_booked" &&
                  order.purchase_services_booked !== undefined
                ) ? (
                  <button
                    type="button"
                    className="hum-btn hum-btn--secondary"
                    aria-label={`${row.action === "mark" ? readinessCopy.markMet : readinessCopy.setBack} · ${row.label}`}
                    onClick={() =>
                      row.action === "mark"
                        ? onMarkMet(row.check)
                        : onSetBack(row.check)
                    }
                  >
                    {row.action === "mark"
                      ? readinessCopy.markMet
                      : readinessCopy.setBack}
                  </button>
                ) : null}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

function CancelledBlock({
  detail,
  timeZone,
}: {
  detail: WorkOrderDetail;
  timeZone: string;
}) {
  const last = latestEvent(detail.events);
  const cancel = last?.kind === "cancelled" ? last : null;
  const who = cancel
    ? [cancel.actor_name, cancel.role].filter(Boolean).join(", ")
    : "";
  return (
    <section className="wo-cancelled" aria-label={words.status}>
      {lookIsNext() ? <h2>{workOrderStatusLabels.cancelled}</h2> : null}
      <div className="wo-status-row">
        {cancel ? (
          <span className="wo-since">
            {words.cancelledBy(siteDayTime(shownAt(cancel), timeZone), who)}
          </span>
        ) : null}
      </div>
      {cancel?.reason ? (
        <p className="wo-reason">{words.quoted(cancel.reason)}</p>
      ) : null}
      <p className="wo-cancelled-note">{words.cancelledNote}</p>
      <p className="wo-history-line">
        <span className="sr-only">{words.historyLine}: </span>
        {historyOf(detail.events)
          .flatMap((e) =>
            e.to_status
              ? [
                  `${workOrderStatusLabels[e.to_status]} ${siteStepTime(shownAt(e), timeZone)}`,
                ]
              : [],
          )
          .join(" · ")}
      </p>
    </section>
  );
}

function WorkOrderRail({
  id,
  schedule,
  record,
  order,
  given,
  subTypes,
  tab,
  timeZone,
  placeText,
  assetRetired,
  inColumn,
  onTab,
}: {
  id: string;
  record: RecordActivityState | null;
  schedule: ReturnType<typeof planBlock> | null;
  order: WorkOrder;
  given: Priority | null;
  subTypes: readonly WorkSubType[];
  tab: "details" | "activity";
  timeZone: string;
  placeText: string;
  assetRetired: boolean;
  inColumn: boolean;
  onTab: (tab: "details" | "activity") => void;
}) {
  const sub = subTypes.find((s) => s.id === order.sub_type_id);
  const body: ReactNode =
    tab === "activity" ? (
      <>
        <OpenClashes table="work_order" id={order.id} />
        {record ? (
          <RecordActivity
            activity={record}
            noteOf={(entry) => activityNote(entry.action, given)}
            requestSource={codeOf(order)}
          />
        ) : null}
      </>
    ) : (
      <>
        {schedule && (
          <ItemGroup className="wo-assignment">
            <Item>
              <button
                type="button"
                onClick={() => {
                  const section = document.getElementById(
                    `wo-plan-${order.id}`,
                  );
                  section?.focus({ preventScroll: true });
                  section?.scrollIntoView({ block: "start" });
                }}
              >
                <ItemContent>
                  <ItemTitle>{words.plan}</ItemTitle>
                  <span className="wo-task-line">
                    <Icon id="calendar" size={16} />
                    {schedule.needsDayAndShift ? (
                      <NeedsSchedule>{NEEDS_DAY_AND_SHIFT}</NeedsSchedule>
                    ) : (
                      schedule.dayAndShift
                    )}
                  </span>
                  <span className="wo-task-line">
                    <Icon id="person" size={16} />
                    <span>
                      <span className="sr-only">{words.lead} </span>
                      {schedule.lead}
                    </span>
                  </span>
                  {order.crew_id || order.assignee_ids.length ? (
                    <ItemDescription>{schedule.with}</ItemDescription>
                  ) : null}
                  {order.estimated_hours !== null && (
                    <span className="wo-task-line">
                      <Icon id="clock" size={16} />
                      <span>
                        {words.estimatedDuration} · {schedule.hours}
                      </span>
                    </span>
                  )}
                </ItemContent>
                <ItemActions>
                  {t("web.job.viewPlan")}
                  <Icon id="arrow-down" size={14} />
                </ItemActions>
              </button>
            </Item>
          </ItemGroup>
        )}
        <dl className="asset-rail-items wo-job-facts">
          <RailValue label={words.workType}>
            {workTypeLine(
              { work_type: order.work_type, sub_type_id: null },
              [],
            )}
          </RailValue>
          {sub ? <RailValue label={words.subType}>{sub.name}</RailValue> : null}
          <RailValue label={words.urgency}>
            {urgencyLabels[order.urgency]}
          </RailValue>
          <RailValue label={order.asset_id ? words.asset : words.location}>
            <span className="wo-asset-plate-label">
              {placeText}
              {assetRetired ? <AssetStatePill state="retired" /> : null}
            </span>
          </RailValue>
          {!schedule ? (
            <RailValue label={words.estimatedDuration}>
              {order.estimated_hours === null
                ? words.none
                : hoursText(order.estimated_hours)}
            </RailValue>
          ) : null}
          <RailValue label={words.created}>
            {siteDayTime(order.created_at, timeZone)}
          </RailValue>
        </dl>
      </>
    );
  return (
    <section
      id={id}
      className={inColumn ? "wo-rail-in-page" : "wo-rail-in-sheet"}
      aria-label={words.railLabel(codeOf(order))}
    >
      <div className="rail-head">
        <SegmentedControl
          className="rail-tabs"
          aria-label={words.railTabs}
          selectedKeys={[tab]}
          onSelectionChange={onChoice<typeof tab>(onTab)}
        >
          {(["details", "activity"] as const).map((t) => (
            <SegmentedControlItem key={t} id={t}>
              {t === "details"
                ? words.details
                : words.activityCount(record ? record.total : null)}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
      </div>
      <div key={tab} className="rail-body">
        {body}
      </div>
    </section>
  );
}

function OpenFailed({
  notHere,
  tried,
  offline,
  onBack,
  onRetry,
}: {
  notHere: boolean;
  tried: string;
  offline: boolean;
  /** Null where the record already shows the way back. */
  onBack: (() => void) | null;
  onRetry: () => void;
}) {
  const back = onBack && (
    <button
      type="button"
      className="hum-btn hum-btn--secondary"
      onClick={onBack}
    >
      {words.backToList}
    </button>
  );
  if (notHere)
    return (
      <div className="wo-empty" role="alert">
        <h2 className="hum-type-title-section">{words.gone}</h2>
        {back ? <div className="sheet-actions">{back}</div> : null}
      </div>
    );
  return (
    <LoadFailed
      className="wo-empty is-centred"
      title={words.openFailedTitle(words.thisWorkOrder)}
      body={
        offline
          ? words.openOfflineBody(words.thisWorkOrder)
          : words.openFailedBody(words.thisWorkOrder)
      }
      detail={<p className="wo-mono">{words.lastTried(tried)}</p>}
      actions={back}
      offline={offline}
      onRetry={onRetry}
    />
  );
}

/**
 * The PM a work order was made from, with the version, due point and
 * on-time window recorded on the order, not the PM's current settings.
 */
function PmProvenance({
  made,
  paused,
  assetState,
  onOpen,
  onOpenVersion,
}: {
  made: PmOrderSource;
  paused: boolean;
  assetState: string | undefined;
  onOpen?: ((id: string) => void) | undefined;
  onOpenVersion?: ((number: number) => void) | undefined;
}) {
  const name = made.title ?? t("web.pms.woPmLink");
  const { version } = made.order;
  const points = provenancePoints(made);
  return (
    <>
      {paused ? <PmOrderFlag by={pmOrderPausedBy(assetState)} /> : null}
      <div className="wo-plan-wide">
        <dt>{t("web.pms.woPm")}</dt>
        <dd className="wo-pm-line">
          {made.code ? <span className="hum-tag-id">{made.code}</span> : null}
          {onOpen ? (
            <button
              type="button"
              className="wo-link"
              onClick={() => onOpen(made.pmId)}
            >
              {name}
            </button>
          ) : (
            made.title
          )}
        </dd>
      </div>
      {version === null ? null : (
        <div>
          <dt>{t("web.pms.woPmVersion")}</dt>
          <dd>
            {onOpenVersion ? (
              <button
                type="button"
                className="wo-link"
                onClick={() => onOpenVersion(version)}
              >
                {t("web.pms.versionNumber", { number: version })}
              </button>
            ) : (
              t("web.pms.versionNumber", { number: version })
            )}
          </dd>
        </div>
      )}
      <div>
        <dt>{t("web.pms.woDuePoint")}</dt>
        <dd className="wo-mono-reading">{points.due}</dd>
      </div>
      {points.window ? (
        <div>
          <dt>{t("web.pms.woWindow")}</dt>
          <dd className="wo-mono-reading">{points.window}</dd>
        </div>
      ) : null}
    </>
  );
}
