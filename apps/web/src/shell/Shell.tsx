import { t as sessionText } from "@hum/i18n/session";
import { t } from "@hum/i18n/web";
import { scrollParent } from "../activity-return-dom.ts";
import { LivePurchases } from "../LivePurchases.tsx";
import { PurchaseApprovalSettingsPage } from "../PurchaseApprovalSettingsPage.tsx";
import { PurchaseOrderPage } from "../PurchaseOrderPage.tsx";
import { shouldResetPurchasesOnNav } from "../purchase-stock-alert.ts";
import "../delivery-log.css";
import "../import.css";
import "../import-proposals.css";
import "../request-view.css";
import {
  type AssetFlagsView,
  askBacklogScope,
  askBacklogView,
  backlogCopy,
  backlogLocationText,
  backlogPriorityText,
  can,
  currentSite,
  documentPowersIn,
  type FirstWeekQuestion,
  type Flag,
  firstWeekProgress,
  inRoleOrder,
  type LabelKind,
  type LabelRecord,
  labourAccess,
  mayHere,
  openingBacklogView,
  openingPmComplianceView,
  type ProposalTarget,
  priorities,
  type Session,
  type Site,
  type WebhookInstall,
} from "@hum/session";
import type { CostTarget } from "@hum/session/cost-page";
import type { SiteApproval } from "@hum/session/site-home";
import type { WorkNowKind } from "@hum/session/work-report-words";
import {
  type ContextType,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  type ActivityPlace,
  type KeptChoices,
  type RequestArrival,
  type SourceRef,
  screenOf,
  workOrdersKey,
} from "../activity-return.ts";
import type { AgentProposalsApi } from "../agent-proposals-api.ts";
import { inboxBadge, mayReadProposals } from "../agent-proposals-model.ts";
import type { PeopleKind } from "../agents-model.ts";
import { AiSettingsPage } from "../ai/AiSettingsPage.tsx";
import type { AiApi } from "../ai-api.ts";
import { aiCopy } from "../ai-copy.ts";
import { automaticFetch, writeSignal } from "../api-call.ts";
import { ApprovalRulesPage } from "../approval-rules/ApprovalRulesPage.tsx";
import type { ApprovalsApi } from "../approvals-api.ts";
import { AskHumPanel, AskHumTrigger } from "../ask/AskHum.tsx";
import { type AskLeaving, askLeave } from "../ask/ask-leave.ts";
import {
  type Asked,
  type AskReview,
  askContext,
  askedRefusal,
  askedStillStands,
  askPlace,
  backlogAskDates,
  backlogChangeScope,
  homeChangeScope,
  mayOpenAsked,
  standingReview,
  wholeSiteScope,
} from "../ask/ask-model.ts";
import { useAskHum } from "../ask/useAskHum.ts";
import { assetLeadOf, assetSenderOf } from "../asset-report-model.ts";
import { AssetTypesPage } from "../asset-types/AssetTypesPage.tsx";
import type { AssetTypesApi } from "../asset-types-api.ts";
import { type Identity, scopeKey } from "../asset-types-model.ts";
import type { AssetsApi } from "../assets-api.ts";
import { assetsCopy } from "../assets-copy.ts";
import { AuditTrailPage } from "../audit/AuditTrailPage.tsx";
import {
  AuditContext,
  type AuditContextValue,
} from "../audit/RecordActivity.tsx";
import { saveFile, useAuditExport } from "../audit/useAuditExport.ts";
import type { AuditApi, AuditEntryView } from "../audit-api.ts";
import { auditCopy } from "../audit-copy.ts";
import { mayOpenTrail, type RecordRef, trailScope } from "../audit-model.ts";
import { AutomationRulesPage } from "../automation-rules/AutomationRulesPage.tsx";
import { rulesAccess } from "../automation-rules-model.ts";
import { CloseOutSettingsPage } from "../close-out/CloseOutSettingsPage.tsx";
import {
  type CommandId,
  commandsFor,
  heldByWorkflow,
  isCommandShortcut,
} from "../command-menu-model.ts";
import { ConflictInboxPage } from "../conflicts/ConflictInboxPage.tsx";
import { RecordProposals } from "../conflicts/RecordProposals.tsx";
import {
  ReviewContext,
  type ReviewContextValue,
} from "../conflicts/ReviewBanner.tsx";
import { useApprovals } from "../conflicts/useApprovals.ts";
import { useApprovalVisit } from "../conflicts/useApprovalVisit.ts";
import { useConflicts } from "../conflicts/useConflicts.ts";
import type { ConflictsApi } from "../conflicts-api.ts";
import { fieldReviews, queueOf, reviewOf } from "../conflicts-model.ts";
import { AssetCostSection } from "../cost/AssetCostSection.tsx";
import { createCostApi } from "../cost-api.ts";
import { DeliveryLogPage } from "../delivery-log/DeliveryLogPage.tsx";
import type { DeliveryRecordTarget } from "../delivery-log-api.ts";
import {
  deviceId,
  type KeyValueStore,
  webRequestReadMarks,
} from "../device.ts";
import { DocumentDialog } from "../documents/DocumentDialog.tsx";
import { DocumentsSection } from "../documents/DocumentsSection.tsx";
import type { DocumentsApi } from "../documents-api.ts";
import { words as documentsCopy } from "../documents-copy.ts";
import { ownerDocumentsList } from "../documents-model.ts";
import { createFirstWeekApi } from "../first-week-api.ts";
import {
  AssetFlagsCard,
  FlagDialogs,
  type FlagPlace,
  FlagRail,
  type FlagSite,
  FlagsEntry,
  FlagsSheet,
} from "../flags/FlagsUI.tsx";
import { useFlags } from "../flags/useFlags.ts";
import type { FlagsApi } from "../flags-api.ts";
import { flagsCopy } from "../flags-copy.ts";
import { assetFlagsFor, flagListFor } from "../flags-model.ts";
import { pageHeading, returnTarget } from "../focus-return.ts";
import { FullExportPage } from "../full-export/FullExportPage.tsx";
import { FullExportTrayContext } from "../full-export/FullExportTray.tsx";
import type { RestoredLinks } from "../full-export/RestoredPanels.tsx";
import { useFullExport } from "../full-export/useFullExport.ts";
import { useOffSinceRestore } from "../full-export/useOffSinceRestore.ts";
import { useRestored } from "../full-export/useRestored.ts";
import {
  createFullExportApi,
  createRestoredApi,
  type LeftAtSite,
} from "../full-export-api.ts";
import { mayMakeFullExport } from "../full-export-model.ts";
import { HoldReasonsPage } from "../hold-reasons/HoldReasonsPage.tsx";
import { countText, type FirstWeekPlace } from "../home/first-week-model.ts";
import { type LabelTrip, replayLabels } from "../home/first-week-return.ts";
import { createFirstWeekStore } from "../home/first-week-store.ts";
import { HomeScreen } from "../home/HomeScreen.tsx";
import type { PinReport } from "../home/home-model.ts";
import { siteVisitKey } from "../home/site-visit.ts";
import { createHomeVisits, useStore } from "../home/useHome.ts";
import { webHomeDestinations } from "../home-shortcuts.ts";
import { type ImportAskSlot, ImportPage } from "../import/ImportPage.tsx";
import { ImportTrayContext } from "../import/ImportTray.tsx";
import { createImportApi } from "../import-api.ts";
import { QrCard } from "../labels/QrCard.tsx";
import { type ShellLabels, useLabels } from "../labels/useLabels.tsx";
import { LabourSettingsPage } from "../labour/LabourSettingsPage.tsx";
import { useTimeSheetExport } from "../labour/useTimeSheetExport.ts";
import {
  asksBeforeLeaving,
  type DirtyPages,
  isLeaveGuarded,
  LEAVE_GUARDED_PAGES,
  type LeaveGuardedPage,
  leaveIntro,
  markDirty,
} from "../leave-guard.ts";
import {
  type EmailLink,
  emailLink,
  type WorkOrderLink,
  workOrderAddress,
  workOrderLink,
} from "../links.ts";
import { AssetRail } from "../locations/AssetPage.tsx";
import type { MainPhotoAccess } from "../locations/MainPhotoDialog.tsx";
import { MoveDialog } from "../locations/MoveDialog.tsx";
import { RowMenu } from "../locations/RowMenu.tsx";
import { useAssets } from "../locations/useAssets.ts";
import { useLocations } from "../locations/useLocations.ts";
import type { LocationsApi } from "../locations-api.ts";
import { locationsCopy } from "../locations-copy.ts";
import { MachineFeedsPage } from "../machine-feeds/MachineFeedsPage.tsx";
import { MachineFeedsTrayContext } from "../machine-feeds/MachineFeedsTray.tsx";
import { maySetUpMachineFeeds } from "../machine-feeds-model.ts";
import { MailServicePage } from "../mail-service/MailServicePage.tsx";
import { MailServiceTrayContext } from "../mail-service/MailServiceTray.tsx";
import {
  createMailServiceApi,
  type MailServiceView,
} from "../mail-service-api.ts";
import { mailServiceCopy } from "../mail-service-copy.ts";
import { mailServiceTray, mayManageMail } from "../mail-service-model.ts";
import { MeterRail, MeterSummaryLine } from "../meters/MeterScreens.tsx";
import { useMeters } from "../meters/useMeters.ts";
import { NotificationSettingsPage } from "../notifications/NotificationSettingsPage.tsx";
import { NotificationsPage } from "../notifications/NotificationsPage.tsx";
import { NotificationsPanel } from "../notifications/NotificationsPanel.tsx";
import { useNotifications } from "../notifications/useNotifications.ts";
import type {
  NotificationsApi,
  NotificationView,
} from "../notifications-api.ts";
import { notificationsCopy } from "../notifications-copy.ts";
import {
  badgeText,
  hasInbox,
  type PendingAsset,
  pendingAssetStep,
  type RecordTarget,
  recordTarget,
  type WaitingView,
} from "../notifications-model.ts";
import { createOffSinceApi } from "../off-since-restore-api.ts";
import type { RestoreLanding } from "../off-since-restore-model.ts";
import { clearAddress, setAddress } from "../order-address.ts";
import { PartsPage } from "../parts/PartsPage.tsx";
import {
  AssetSparePartsSection,
  TypeSparePartsSection,
} from "../parts/SparePartsSection.tsx";
import type { PartsApi } from "../parts-api.ts";
import { partsCopy } from "../parts-copy.ts";
import { originForSite, type SparePartOrigin } from "../parts-fit-model.ts";
import { AgentsTrayContext } from "../people/AgentsTray.tsx";
import { PeoplePage } from "../people/PeoplePage.tsx";
import type { PeopleApi } from "../people-api.ts";
import { peopleCopy } from "../people-copy.ts";
import { pmComplianceSheetTitle } from "../pm-compliance-copy.ts";
import { mayExceptPm, type PmComplianceScope } from "../pm-compliance-model.ts";
import { AssetPms } from "../pms/AssetPms.tsx";
import { PmsPage } from "../pms/PmScreens.tsx";
import { usePmMeters } from "../pms/usePmMeters.ts";
import { usePms } from "../pms/usePms.ts";
import {
  LeaveDialog,
  PrioritySettingsPage,
} from "../priority/PrioritySettingsPage.tsx";
import { createReportBuilderApi } from "../report-builder-api.ts";
import { type ReportLanding, reportLanding } from "../report-link.ts";
import { createReportOpenings, reportOnScreen } from "../report-opened.ts";
import { BacklogChangePanel } from "../reports/BacklogChangePanel.tsx";
import { BacklogReport } from "../reports/BacklogReport.tsx";
import type { ReportLeaveGuard } from "../reports/builder/useReportLeave.ts";
import { CostReport } from "../reports/cost/CostReport.tsx";
import {
  type CostChosen,
  costLanding,
  costReportLink,
} from "../reports/cost/cost-place.ts";
import { useCostReport } from "../reports/cost/useCostReport.ts";
import type { HandoverRecordsPlace } from "../reports/delivery/handover-records.ts";
import {
  HandoverRecordsSheet,
  ReportDeliverySheet,
  ReportDeliveryStatus,
  ReportExportAction,
  useReportDelivery,
} from "../reports/delivery/ReportDelivery.tsx";
import {
  backlogScreenReport,
  complianceReport,
} from "../reports/delivery/standard-report.ts";
import { ReportLibrary } from "../reports/library/ReportLibrary.tsx";
import type { CurrentReport } from "../reports/library/report-library-model.ts";
import { ReportsOverviewPage } from "../reports/overview/ReportsOverviewPage.tsx";
import { useReportsOverview } from "../reports/overview/useReportsOverview.ts";
import { PmComplianceReport } from "../reports/PmComplianceReport.tsx";
import { RecoveryPlanPlate } from "../reports/RecoveryPlanPlate.tsx";
import { type ReportView, ReportViews } from "../reports/ReportViews.tsx";
import { useBacklog } from "../reports/useBacklog.ts";
import { useBacklogChange } from "../reports/useBacklogChange.ts";
import { usePmCompliance } from "../reports/usePmCompliance.ts";
import {
  type AuthoringTarget,
  blankReport,
  type ReportPlacePage,
} from "../reports/viewer/authoring-model.ts";
import { ReportAuthoringPage } from "../reports/viewer/ReportAuthoringPage.tsx";
import { ReportPage } from "../reports/viewer/ReportPage.tsx";
import { ReportRunPage } from "../reports/viewer/ReportRunPage.tsx";
import { ReportSnapshotPage } from "../reports/viewer/ReportSnapshotPage.tsx";
import {
  viewerCurrent,
  viewerDeliverable,
} from "../reports/viewer/report-viewer.ts";
import { runDeliverable } from "../reports/viewer/run-viewer.ts";
import { useReportViewer } from "../reports/viewer/useReportViewer.ts";
import { useRunViewer } from "../reports/viewer/useRunViewer.ts";
import { useWorkReport } from "../reports/work/useWorkReport.ts";
import type { WorkChoices } from "../reports/work/WorkControls.tsx";
import { WorkReportPage } from "../reports/work/WorkReportPage.tsx";
import { workNowQueue } from "../reports/work/work-now.ts";
import {
  openingWorkPlace,
  workReportLink,
} from "../reports/work/work-place.ts";
import {
  isReturning,
  openedJob,
  withJob,
  withReturn,
} from "../reports/work/work-return.ts";
import { createRequestLinksApi } from "../request-links-api.ts";
import { requestLinksCopy } from "../request-links-copy.ts";
import { requestRoute } from "../request-view-model.ts";
import type { RequestWayIn } from "../request-ways-in-model.ts";
import { RequestLinksPage } from "../requests/RequestLinksPage.tsx";
import {
  type RequestViewOpen,
  RequestViewPage,
} from "../requests/RequestViewPage.tsx";
import type { Board } from "../requests/TriagePage.tsx";
import { createRequestsApi } from "../requests-api.ts";
import { siteToSettle, toFinish } from "../restored-model.ts";
import { lateOf } from "../review-model.ts";
import { CrewsShiftsPage } from "../schedule/CrewsShiftsPage.tsx";
import type { ScheduleApi } from "../schedule-api.ts";
import { crewsAccess } from "../schedule-model.ts";
import {
  copy,
  isFilterShortcut,
  type Layout,
  layoutFor,
  navFor,
  pageSection,
  railSlot,
  type ShellNav,
  type SyncState,
  sheetFor,
} from "../shell-model.ts";
import { SitesPage, type SitesPageProps } from "../sites/SitesPage.tsx";
import { managesSites } from "../sites-model.ts";
import type { TriageApi } from "../triage-api.ts";
import {
  draftLeaveIntro,
  typedInWindow,
  unsavedDraft,
} from "../unsaved-draft.ts";
import type { WebhookLogFilters } from "../webhooks/delivery/api.ts";
import { allSkipped, NO_WEBHOOK_FILTERS } from "../webhooks/delivery/model.ts";
import { WebhookDeliveryLogPage } from "../webhooks/delivery/WebhookDeliveryLogPage.tsx";
import {
  type WebhooksArrival,
  WebhooksPage,
} from "../webhooks/WebhooksPage.tsx";
import { WebhooksTrayContext } from "../webhooks/WebhooksTray.tsx";
import { maySetUpWebhooks } from "../webhooks-model.ts";
import { AssetWork, type AssetWorkOrigin } from "../work-orders/AssetWork.tsx";
import {
  type WorkOrderChoices,
  type WorkOrdersOpening,
  WorkOrdersPage,
} from "../work-orders/WorkOrdersPage.tsx";
import type { WorkOrdersApi } from "../work-orders-api.ts";
import { entryKey, useActivityHistory } from "./activity-history.ts";
import { CommandMenu } from "./CommandMenu.tsx";
import { Dock, type ShellPage } from "./Dock.tsx";
import { ProfileProvider } from "./Profile.tsx";
import { Rail } from "./Rail.tsx";
import { EmptyView } from "./States.tsx";
import { StatusBar } from "./StatusBar.tsx";
import {
  proposalFeedback,
  staleProposalToast,
  Toast,
  type ToastAction,
  type ToastMessage,
  toastFor,
} from "./Toast.tsx";
import { ToastRegion } from "./ToastRegion.tsx";
import { Tray } from "./Tray.tsx";
import {
  eachToast,
  nextToast,
  noToasts,
  retellToast,
  sayToast,
  settleToasts,
  toastWaited,
  visitNotices,
} from "./toast-line.ts";
import { WorkSheet } from "./WorkSheet.tsx";

function subscribeWidth(query: string) {
  return (onChange: () => void) => {
    const media = window.matchMedia(query);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  };
}

const subscribeLayout = subscribeWidth("(min-width: 1280px)");
const subscribeNav = subscribeWidth("(min-width: 768px)");

export function useLayout(): Layout {
  return useSyncExternalStore(subscribeLayout, () =>
    layoutFor(window.innerWidth),
  );
}

export function useNav(): ShellNav {
  return useSyncExternalStore(subscribeNav, () => navFor(window.innerWidth));
}

/** Width or text size changes; a 1rem probe catches text-only zoom. */
function subscribeSheet(onChange: () => void) {
  const probe = document.createElement("div");
  probe.setAttribute("aria-hidden", "true");
  probe.style.cssText =
    "position:absolute;visibility:hidden;pointer-events:none;width:1rem;height:0";
  document.body.append(probe);
  const watch = new ResizeObserver(onChange);
  watch.observe(probe);
  window.addEventListener("resize", onChange);
  return () => {
    window.removeEventListener("resize", onChange);
    watch.disconnect();
    probe.remove();
  };
}

/** The full-screen sheet: below 768px and at 200% text. */
function useSheet(): boolean {
  return useSyncExternalStore(subscribeSheet, () =>
    sheetFor(
      window.innerWidth,
      Number.parseFloat(getComputedStyle(document.documentElement).fontSize),
    ),
  );
}

const focusable =
  'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

export type ShellSites = Omit<
  SitesPageProps,
  | "session"
  | "layout"
  | "notify"
  | "onAssetTypes"
  | "onAudit"
  | "onAi"
  | "onPriority"
  | "onHoldReasons"
  | "onCloseOut"
  | "onRequestLinks"
  | "onCrews"
  | "onLabour"
  | "onNotificationDefaults"
  | "onPurchasing"
  | "onApprovalRules"
  | "onAutomationRules"
> & {
  onSwitchSite: (siteId: string) => void;
  /** Reads the person's roles again. True once the server has confirmed them. */
  confirmAccess: () => Promise<boolean>;
};

export interface ShellPeople {
  api: PeopleApi;
  /** Sites where the signed-in person may add people and give roles. */
  sites: readonly Site[];
  onPeopleChanged: () => void;
}

export function Shell({
  session,
  sites,
  people,
  locationsApi,
  assetsApi,
  partsApi,
  assetTypes,
  audit,
  labels,
  conflicts: conflictsProp,
  notifications: notificationsProp,
  ai,
  flags: flagsProp,
  workOrders,
  documents,
  hasMeters = false,
  email,
  sync,
  toast: announced = null,
  entering = false,
  onSignOut,
}: {
  session: Session;
  sites: ShellSites;
  /** People & roles shows at the open site only when it is in `people.sites`. */
  people?: ShellPeople;
  locationsApi: LocationsApi;
  assetsApi: AssetsApi;
  /** Parts catalogue, storerooms and bins (#1102). */
  partsApi?: PartsApi;
  /** Who is signed in, the asset types API and where this browser keeps its saved copy. */
  assetTypes: { api: AssetTypesApi; identity: Identity; store: KeyValueStore };
  /** The audit trail (#74): `Manage › Audit trail` and every record's Activity. */
  audit?: { api: AuditApi };
  labels?: ShellLabels;
  /** The Conflict Inbox (#76): the dock destination, the status bar's count and records' Needs review. */
  conflicts?: { api: ConflictsApi };
  /** The notification inbox (#413): the sidebar bell, its panel and the full list. */
  notifications?: { api: NotificationsApi };
  /** Settings › AI (#164) for an Admin at the open site. */
  ai?: { api: AiApi };
  /** Equipment flags (#98): Flags to handle, Your flags and Flag equipment. */
  flags?: { api: FlagsApi };
  workOrders?: {
    api: WorkOrdersApi;
    triage?: TriageApi;
    schedule?: ScheduleApi;
    /** Outside agents' proposals, decided by a person (#572). */
    proposals?: AgentProposalsApi;
    /** Work orders waiting for a person's approval (#1488). */
    approvals?: ApprovalsApi;
  };
  /** Technical documents (#172): asset, location and asset-type manuals and drawings. */
  documents?: { api: DocumentsApi };
  hasMeters?: boolean;
  /** The signed-in person's email; the development preview has none. */
  email?: string;
  sync: SyncState;
  /** A message from outside the shell, such as first run's set-up toast. */
  toast?: ToastMessage | null;
  /** The signed-in moment: dock icons stagger in, the work sheet fades in. */
  entering?: boolean;
  onSignOut: () => void;
}) {
  const layout = useLayout();
  const nav = useNav();
  const sheet = useSheet();
  const site = currentSite(session);
  const visitKey = siteVisitKey(session, assetTypes.identity.personId);
  const roleMayEdit = mayHere(session, "editAssetsAndLocations");
  const mayAddAssetDocuments = documentPowersIn(session, "asset").edit;
  const mainPhoto = useMemo<MainPhotoAccess>(
    () => ({
      photos: assetsApi.photos,
      choose: (id, photo) => assetsApi.edit(id, { main_photo: photo }),
      upload:
        documents && mayAddAssetDocuments
          ? (id, title) =>
              documents.api.uploadTo({
                kind: "new",
                owner: { kind: "asset", id },
                title,
              })
          : undefined,
    }),
    [assetsApi, documents, mayAddAssetDocuments],
  );
  // The role preview has no work orders, so it has no Home to open.
  const firstPage: ShellPage = workOrders ? "home" : "assets";
  /** A link to the Cost page this tab loaded at (#1730). */
  const [costLink] = useState(() =>
    workOrders ? costReportLink(window.location.search) : null,
  );
  const [page, setPageState] = useState<ShellPage>(
    costLink ? "reports" : firstPage,
  );
  const mayPurchase = mayHere(session, "readPurchases");
  const [purchaseInitial, setPurchaseInitial] = useState<{
    siteId: string;
    id: string;
    allocatedId?: string;
    stockAlert?: boolean;
    fromRule?: boolean;
    sourceRequest?: boolean;
    openKey?: number;
  } | null>(null);
  // Each opening of a stock alert remounts Purchases, the same alert too.
  const stockAlertOpens = useRef(0);
  const [stockAlertUnavailable, setStockAlertUnavailable] = useState(false);
  const [purchaseOrder, setPurchaseOrder] = useState<Extract<
    RecordTarget,
    { kind: "purchase_order" }
  > | null>(null);
  const [transferOpening, setTransferOpening] = useState<{
    siteId: string;
    id: string;
  } | null>(null);
  const clearTransferOpening = useCallback(() => setTransferOpening(null), []);
  // The read-only request page (#706) sits over the page it was opened from,
  // which stays in `page`, so the sidebar keeps its place until #753.
  const [requestView, setRequestView] = useState<{
    key: number;
    open: RequestViewOpen;
    from: ShellPage | "email";
    /** A way in from a work order or an asset (#764): back returns to it. */
    source?: SourceRef;
    /** The crumb's first word, as the page just left showed it (#764). */
    label?: string;
    /** Opened from Activity (#768): where focus lands. */
    arrival?: RequestArrival;
    /** Opened again by Back or Forward (#768): no name, the source is named from what is read again. */
    replay?: true;
  } | null>(null);
  const requestFromRef = useRef<ShellPage | "email" | null>(null);
  const locations = useLocations({
    api: locationsApi,
    siteId: site.id,
    roleMayEdit,
    online: sites.online,
    onSessionChanged: sites.onSitesChanged,
    active: page === "assets" || page === "work-orders" || requestView !== null,
  });
  const { load } = locations.state;

  const [trayOpen, setTrayOpen] = useState(false);
  // A record opened from the audit trail is asked for once, on that visit only.
  const [openType, setOpenType] = useState<string | null>(null);
  const [openDefaults, setOpenDefaults] = useState(false);
  const [openPerson, setOpenPerson] = useState<string | null>(null);
  // Manage › Agents opens People with `Kind` set to `Agents` (#552).
  const [peopleKind, setPeopleKind] = useState<PeopleKind>("people");
  /** The line of the list after a restore that opened this page (#1487). */
  const [restoreLanding, setRestoreLanding] = useState<
    RestoreLanding | "ai" | null
  >(null);
  /** From Home's first week (#1493): the page opens with its form ready. */
  const [addingPerson, setAddingPerson] = useState(false);
  const [addingAsset, setAddingAsset] = useState(false);
  const [assetWorkSource, setAssetWorkSource] = useState<
    (AssetWorkOrigin & { siteId: string; stamped: boolean }) | null
  >(null);
  const fromAsset =
    assetWorkSource?.siteId === site.id ? assetWorkSource : null;
  const [reportView, setReportView] = useState<ReportView>(
    costLink ? "cost" : "overview",
  );
  /** The report Cost was opened from, for the browser's Back. */
  const costFrom = useRef<ReportView>("overview");
  const [costOpening] = useState(() =>
    costLink ? costLanding(costLink, site.id, session.sites) : null,
  );
  /** The site that was open when a link named one the reader can't open. */
  const [costRefusedAt, setCostRefusedAt] = useState(
    costOpening === "refuse" ? site.id : null,
  );
  const costRefused = costRefusedAt === site.id;
  /** An address names another site of theirs, which is still to be opened. */
  const [costSite, setCostSite] = useState(
    costOpening === "switch" && costLink ? costLink.siteId : null,
  );
  const landingElsewhere = costSite !== null && costSite !== site.id;
  /** What Home opened, by the name the tab's history gives it. */
  const [homeSource, setHomeSource] = useState<{
    siteId: string;
    opened: string;
    stamped: boolean;
    pickList?: boolean;
    labels?: LabelTrip;
  } | null>(null);
  const fromHome = homeSource?.siteId === site.id ? homeSource : null;
  const [homeVisitOf] = useState(createHomeVisits);
  // A custom report, one run, a builder or a snapshot, over the standard reports.
  const [reportPlace, setReportPlace] = useState<ReportPlacePage | null>(null);
  const reportPage = reportPlace?.siteId === site.id ? reportPlace : null;
  const reportScroll = useRef<number | null>(null);
  const [libraryAt, setLibraryAt] = useState<string | null>(null);
  const [pendingReport, setPendingReport] = useState<{
    siteId: string;
    id: string;
  } | null>(null);
  const [reportSource, setReportSource] = useState<
    | ({
        orderId: string;
        siteId: string;
        fromHome: boolean;
        records?: HandoverRecordsPlace;
      } & (
        | { view: "overview" }
        | { view: "backlog" }
        | { view: "cost"; stamped: boolean }
        | { view: "work"; stamped: boolean }
        | { view: "custom"; place: ReportPlacePage; label: string }
        | {
            view: "pm-compliance";
            /** The number whose cycle list the order opened from. */
            sheet: PmComplianceScope["number"] | null;
            /** From a row of due work or its sheet, not from the attention list. */
            row?: boolean;
          }
      ))
    | null
  >(null);
  const [partActivitySource, setPartActivitySource] = useState<{
    siteId: string;
    orderId: string;
    link: HTMLButtonElement;
    area: Element;
    scrollTop: number;
    stamped: boolean;
  } | null>(null);
  const activePartActivitySource =
    partActivitySource?.siteId === site.id ? partActivitySource : null;
  const [askReview, setAskReview] = useState<AskReview | null>(null);
  const [askLeaving, setAskLeaving] = useState<AskLeaving | null>(null);
  const [askPrompt] = useState(() => askLeave(setAskLeaving));
  /** A move held while the open job has typing nobody saved (#1345). */
  const [draftLeaving, setDraftLeaving] = useState<{
    intro: string;
    go: () => void;
    stay?: () => void;
  } | null>(null);
  // Only the direct trip from a disclosed upgrade notice owns this Back.
  // Keep the notification ID in this visit only, outside browser history.
  const [upgradeOrigin, setUpgradeOrigin] = useState<{
    visit: string;
    page: ShellPage;
    source: string;
    panel: boolean;
    notificationId: string;
    orderId: string;
    stamped: boolean;
  } | null>(null);
  const approvalVisit = useApprovalVisit(site.id);
  const { clear: clearApprovalVisit } = approvalVisit;
  const setPage = useCallback(
    (next: ShellPage) => {
      setUpgradeOrigin(null);
      setAskReview(null);
      askPrompt.cancel();
      setDraftLeaving(null);
      setAssetWorkSource(null);
      setHomeSource(null);
      setReportSource(null);
      setReportPlace(null);
      setLibraryAt(null);
      setPartActivitySource(null);
      setTrayOpen(false);
      setOpenType(null);
      setOpenDefaults(false);
      setOpenPerson(null);
      setPeopleKind("people");
      setRestoreLanding(null);
      setAddingPerson(false);
      setAddingAsset(false);
      setRequestView(null);
      setPurchaseOrder(null);
      setTransferOpening(null);
      setPurchaseInitial(null);
      if (next === "conflicts") clearApprovalVisit();
      setPageState(next);
    },
    [askPrompt, clearApprovalVisit],
  );
  function openCostPurchaseOrder(id: string, allocated: boolean) {
    if (!mayPurchase) return;
    if (allocated) {
      setPage("purchases");
      setPurchaseInitial({ siteId: site.id, id, allocatedId: id });
    } else {
      setPurchaseOrder({
        kind: "purchase_order",
        id,
        siteId: site.id,
        commentId: null,
      });
    }
  }
  const [toasts, setToasts] = useState(noToasts);
  const keepsToasts = useRef(false);
  const mayPeople = people?.sites.some((s) => s.id === site.id) ?? false;

  const filterRef = useRef<HTMLInputElement>(null);
  const commandRef = useRef<HTMLButtonElement>(null);
  // The command menu (#871), with what had focus and, from the narrow
  // header, the button that opened it.
  const [commandMenu, setCommandMenu] = useState<{
    opener: HTMLElement | null;
    trigger: HTMLElement | null;
  } | null>(null);
  /** Where focus stood when a command ran, until its page has landed. */
  const [landing, setLanding] = useState<HTMLElement | null>(null);
  const requestLinksLeaveGuard = useRef<
    ((leave: () => void, stay?: () => void) => () => void) | null
  >(null);
  /** A report being edited saves before anything leaves it, and asks when it can't. */
  const reportLeaveGuard = useRef<ReportLeaveGuard["current"]>(null);
  /** Returns what closes Request links' own dialog unanswered, if it asked. */
  const leavePage = useCallback((leave: () => void, stay?: () => void) => {
    if (requestLinksLeaveGuard.current)
      return requestLinksLeaveGuard.current(leave, stay);
    leave();
  }, []);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const drawerId = useId();

  const say = useCallback((message: Omit<ToastMessage, "id">) => {
    const waits = keepsToasts.current;
    setToasts((line) => sayToast(line, message, waits));
  }, []);
  const notify = useCallback(
    (text: string, done = false, action?: ToastAction, access?: string) =>
      say({ text, done, action, ...(access !== undefined && { access }) }),
    [say],
  );
  useEffect(() => {
    setToasts((line) => eachToast(line, (each) => toastFor(each, visitKey)));
  }, [visitKey]);
  const clearToast = useCallback(() => setToasts(nextToast), []);
  const settleStates = useCallback(
    (at: string, still: (id: string, state: string) => boolean) =>
      setToasts((line) => settleToasts(line, at, still)),
    [],
  );
  const toastWaits = useCallback(() => setToasts(toastWaited), []);
  const warningWait = useCallback((message: ToastMessage | null) => {
    setToasts((line) => ({ ...line, covered: message?.id ?? null }));
  }, []);
  const clearExportToast = useCallback((text: string) => {
    setToasts((line) =>
      eachToast(line, (each) => (each.text === text ? null : each)),
    );
  }, []);

  useEffect(() => {
    if (announced) notify(announced.text, announced.done);
  }, [announced, notify]);

  // Losing People & roles at the same site means their roles changed (rule 10).
  const lostPeople = page === "people" && !mayPeople;
  const siteWas = useRef(site.id);
  /** What the server last refused there, for the message that outlives the page. */
  const peopleRefusal = useRef<{ site: Site; action?: string } | null>(null);
  useEffect(() => {
    const refused = peopleRefusal.current;
    const siteGone =
      refused && !session.sites.some((s) => s.id === refused.site.id);
    if (siteGone || (lostPeople && siteWas.current === site.id)) {
      const at = siteGone ? refused.site : site;
      notify(peopleCopy.refusedAway(at.name, refused?.action), false, {
        label: peopleCopy.ok,
        run: () => {},
      });
      peopleRefusal.current = null;
    } else if (page !== "people") peopleRefusal.current = null;
    if (lostPeople) setPage(managesSites(session) ? "sites" : "assets");
    siteWas.current = site.id;
  }, [lostPeople, notify, page, session, site, setPage]);

  // The trail is for Manager and Admin at the open site; losing it closes the page.
  const mayTrail = audit !== undefined && mayOpenTrail(session);
  const [trailRecord, setTrailRecord] = useState<{
    record: RecordRef | null;
    actor?: string;
    visit: number;
  }>({ record: null, visit: 0 });
  const lostTrail = page === "audit" && !mayTrail;
  const trailSiteWas = useRef(site.id);
  useEffect(() => {
    if (lostTrail) {
      if (trailSiteWas.current === site.id)
        notify(auditCopy.refusedBody(site.name));
      setPage(managesSites(session) ? "sites" : "assets");
    }
    trailSiteWas.current = site.id;
  }, [lostTrail, notify, session, site.id, site.name, setPage]);
  const openTrail = useCallback(
    (record: RecordRef | null) => {
      setTrailRecord((was) => ({ record, visit: was.visit + 1 }));
      setPage("audit");
    },
    [setPage],
  );
  const openAgentTrail = useCallback(
    (actor: string) => {
      setTrailRecord((was) => ({ record: null, actor, visit: was.visit + 1 }));
      setPage("audit");
    },
    [setPage],
  );
  const [ruleOpening, setRuleOpening] = useState<{
    rule: string | null;
    visit: number;
  }>({ rule: null, visit: 0 });
  const openAutomationRules = useCallback(
    (rule: string | null) => {
      setRuleOpening((was) => ({ rule, visit: was.visit + (rule ? 1 : 0) }));
      setPage("automation-rules");
    },
    [setPage],
  );
  // Requesters and Viewers have no Conflict Inbox (Foundation rule 14),
  // except a Viewer, to discard their own changes Hum didn't apply (WO rule
  // 21, #259). Hum answers a Requester with no Conflict Inbox at all.
  const maySettle =
    conflictsProp !== undefined && mayHere(session, "settleOwnConflict");
  const conflicts = useConflicts({
    api: conflictsProp?.api,
    siteId: site.id,
    online: sites.online,
    onSignedOut: sites.onSitesChanged,
  });
  const [panelOpen, setPanelOpen] = useState(false);
  const notificationsShown =
    page === "notifications" ? "page" : panelOpen ? "panel" : null;
  // A Requester has no notification inbox (Notifications rule 1).
  const notifications = useNotifications({
    personId: assetTypes.identity.personId,
    api: notificationsProp?.api,
    roles: `${session.rolesAt[site.code]?.join(",")}:${session.companyRole}`,
    siteId: site.id,
    enabled: hasInbox(session),
    open: notificationsShown,
    online: sites.online,
    onSignedOut: sites.onSitesChanged,
  });
  // Hum counts only proposals this person could confirm here; null hides them.
  const proposalCount = workOrders?.proposals
    ? (notifications.waiting?.agent_proposals?.count ?? null)
    : null;
  const approvals = useApprovals({
    api: workOrders?.approvals,
    siteId: site.id,
    online: sites.online,
    onSignedOut: sites.onSitesChanged,
  });
  const mayInbox =
    maySettle ||
    (conflicts.view?.refused.length ?? 0) > 0 ||
    approvals.shown ||
    proposalCount !== null;
  const mayNotificationSettings =
    notificationsProp !== undefined && notifications.inbox;
  const commandGates = useMemo(
    () => ({
      workOrders: workOrders !== undefined,
      triage: workOrders?.triage !== undefined,
      notifications: notifications.inbox,
      conflictInbox: mayInbox,
      notificationSettings: mayNotificationSettings,
    }),
    [workOrders, notifications.inbox, mayInbox, mayNotificationSettings],
  );
  const commands = useMemo(
    () => commandsFor(session, commandGates),
    [session, commandGates],
  );
  const mayNotificationDefaults =
    notificationsProp !== undefined &&
    mayHere(session, "setNotificationDefaults");
  const reviewCount =
    mayInbox && conflicts.view
      ? queueOf(conflicts.view, assetTypes.identity.personId, "everyone")
          .needsReview
      : 0;
  const [inboxOpening, setInboxOpening] = useState<string | null>(null);
  const openInbox = useCallback(
    (itemId: string | null) => {
      setInboxOpening(itemId);
      setPage("conflicts");
    },
    [setPage],
  );
  const clearInboxOpening = useCallback(() => setInboxOpening(null), []);
  const openApprovals = (id: string | null) => {
    setPage("conflicts");
    approvalVisit.open(id);
  };
  // One a link asked for opens once Hum has said whether this person has
  // approvals here. Its work order says who decides to someone who has none.
  const [pendingApproval, setPendingApproval] = useState<{
    siteId: string;
    id: string;
    orderId: string;
  } | null>(null);
  const openPendingRef = useRef<(id: string, orderId: string) => void>(
    () => {},
  );
  openPendingRef.current = (id, orderId) =>
    approvals.shown ? openApprovals(id) : openWorkOrder(orderId);
  useEffect(() => {
    if (!pendingApproval || !approvals.known) return;
    setPendingApproval(null);
    if (pendingApproval.siteId === site.id)
      openPendingRef.current(pendingApproval.id, pendingApproval.orderId);
  }, [pendingApproval, approvals.known, site.id]);
  const [reviewTarget, setReviewTarget] = useState<string | null>(null);
  const landed = useCallback(() => setReviewTarget(null), []);
  const reviewContext = useMemo<ReviewContextValue>(
    () => ({
      review: (table, id) => {
        const found = reviewOf(
          conflicts.view,
          assetTypes.identity.personId,
          table,
          id,
        );
        return found && (mayInbox ? found : { ...found, itemId: null });
      },
      onSettle: openInbox,
      late: (table, id) => {
        const found = lateOf(
          conflicts.view,
          assetTypes.identity.personId,
          table,
          id,
        );
        return found && (maySettle ? found : { ...found, itemId: null });
      },
      fields: (table, id) =>
        fieldReviews(
          conflicts.view,
          assetTypes.identity.personId,
          maySettle,
          table,
          id,
        ),
      target: reviewTarget,
      openReview: setReviewTarget,
      landed,
      timeZone: site.time_zone,
    }),
    [
      conflicts.view,
      assetTypes.identity.personId,
      mayInbox,
      maySettle,
      openInbox,
      reviewTarget,
      landed,
      site.time_zone,
    ],
  );
  // Managers read the Features list; only `editSites` changes it (#525).
  const mayAi = ai !== undefined && mayHere(session, "exportAuditTrail");
  const lostAi = page === "ai" && !mayAi;
  const aiSiteWas = useRef(site.id);
  useEffect(() => {
    if (lostAi) {
      if (aiSiteWas.current === site.id) notify(aiCopy.refusedBody(site.name));
      setPage(managesSites(session) ? "sites" : "assets");
    }
    aiSiteWas.current = site.id;
  }, [lostAi, notify, session, site.id, site.name, setPage]);
  const mayLabour = mayHere(session, "seeLabourCost");
  const mayPriority = workOrders !== undefined && mayHere(session, "editSites");
  // Everyone at the site sees Crews & shifts; editing is editCrewsAndShifts.
  const mayCrews =
    workOrders?.schedule !== undefined && crewsAccess(session) !== null;
  const [dirtyPages, setDirtyPages] = useState<DirtyPages>({});
  // One stable report per page, so a page's onDirty effect never re-runs for it.
  const dirtyFor = useMemo(
    () =>
      Object.fromEntries(
        LEAVE_GUARDED_PAGES.map((p) => [
          p,
          (dirty: boolean) => setDirtyPages((was) => markDirty(was, p, dirty)),
        ]),
      ) as Record<LeaveGuardedPage, (dirty: boolean) => void>,
    [],
  );
  const [leaving, setLeaving] = useState<(() => void) | null>(null);
  /** What the open leave dialog's cancel tells a browser move (#768). */
  const leaveStay = useRef<(() => void) | null>(null);
  /** Typing on the open job that leaving Work orders would lose. */
  const orderDraft = useCallback(
    () => (page === "work-orders" ? unsavedDraft() : null),
    [page],
  );
  /** Typing in a window over the job. Only a browser move leaves from there. */
  const orderWindow = useCallback(
    () => (page === "work-orders" && typedInWindow() ? "record" : null),
    [page],
  );
  /**
   * A settings page with unsaved edits asks before anything leaves it (#669),
   * and so does a job with unsaved typing (#1345). Returns what calls off a
   * report's or a job's own check, if it holds the move.
   */
  const guard = useCallback(
    (go: () => void, stay?: () => void) => {
      if (reportLeaveGuard.current)
        return reportLeaveGuard.current(() => {
          go();
          // The control that had focus may have gone with the report.
          setLanding(document.body);
        }, stay);
      const draft = orderDraft() ?? (stay ? orderWindow() : null);
      if (draft) {
        setDraftLeaving({ intro: draftLeaveIntro(draft), go, stay });
        return () => setDraftLeaving(null);
      }
      if (asksBeforeLeaving(page, dirtyPages)) {
        leaveStay.current = stay ?? null;
        setLeaving(() => go);
      } else go();
    },
    [page, dirtyPages, orderDraft, orderWindow],
  );
  // Request links (#167) are an Admin's, like AI settings.
  const requestLinksApi = useMemo(() => createRequestLinksApi(), []);
  const costApi = useMemo(() => createCostApi(), []);
  const requestsApi = useMemo(() => createRequestsApi(), []);
  const requestMarks = useMemo(
    () =>
      webRequestReadMarks(
        assetTypes.store,
        window.location.origin,
        assetTypes.identity.personId,
      ),
    [assetTypes.store, assetTypes.identity.personId],
  );
  const mayRequestLinks = mayHere(session, "editSites");
  const lostRequestLinks = page === "request-links" && !mayRequestLinks;
  const requestLinksSiteWas = useRef(site.id);
  useEffect(() => {
    if (lostRequestLinks) {
      if (requestLinksSiteWas.current === site.id)
        notify(requestLinksCopy.refusedBody(site.name));
      setPage(managesSites(session) ? "sites" : "assets");
    }
    requestLinksSiteWas.current = site.id;
  }, [lostRequestLinks, notify, session, site.id, site.name, setPage]);
  const onRequestLinks = mayRequestLinks
    ? () => setPage("request-links")
    : undefined;
  // Settings › Mail service (#413) is an Admin's, like AI settings.
  const mailServiceApi = useMemo(() => createMailServiceApi(), []);
  const mayMail = mayManageMail(session);
  const lostMail = page === "mail-service" && !mayMail;
  const mailSiteWas = useRef(site.id);
  useEffect(() => {
    if (lostMail) {
      if (mailSiteWas.current === site.id)
        notify(mailServiceCopy.lostAccess(site.name));
      setPage(managesSites(session) ? "sites" : "assets");
    }
    mailSiteWas.current = site.id;
  }, [lostMail, notify, session, site.id, site.name, setPage]);
  // Settings › Import (#1471) is an Admin's too.
  const importApi = useMemo(() => createImportApi(), []);
  const mayImport = mayHere(session, "importRecords");
  const lostImport = page === "import" && !mayImport;
  const importSiteWas = useRef(site.id);
  useEffect(() => {
    if (lostImport) {
      if (importSiteWas.current === site.id)
        notify(t("web.import.refused", { site: site.name }));
      setPage(managesSites(session) ? "sites" : "assets");
    }
    importSiteWas.current = site.id;
  }, [lostImport, notify, session, site.id, site.name, setPage]);
  // Settings › Webhooks (#1490) is an Admin's too.
  const mayWebhooks = maySetUpWebhooks(session);
  const lostWebhooks =
    (page === "webhooks" || page === "webhook-log") && !mayWebhooks;
  const webhooksSiteWas = useRef(site.id);
  useEffect(() => {
    if (lostWebhooks) {
      if (webhooksSiteWas.current === site.id)
        notify(
          page === "webhook-log"
            ? t("web.webhookLog.refusedTitle", { site: site.name })
            : t("web.webhooks.onlyAdmin", { site: site.name }),
        );
      setPage(managesSites(session) ? "sites" : "assets");
    }
    webhooksSiteWas.current = site.id;
  }, [lostWebhooks, notify, page, session, site.id, site.name, setPage]);
  // Settings › Machine feeds (#1735) too.
  const mayMachineFeeds = maySetUpMachineFeeds(session);
  const lostMachineFeeds = page === "machine-feeds" && !mayMachineFeeds;
  const machineFeedsSiteWas = useRef(site.id);
  useEffect(() => {
    if (lostMachineFeeds) {
      if (machineFeedsSiteWas.current === site.id)
        notify(
          t("web.machineFeeds.onlyAdmin", { site: site.name }),
          false,
          undefined,
          visitKey,
        );
      setPage(managesSites(session) ? "sites" : "assets");
    }
    machineFeedsSiteWas.current = site.id;
  }, [
    lostMachineFeeds,
    notify,
    session,
    site.id,
    site.name,
    setPage,
    visitKey,
  ]);
  const [webhookLog, setWebhookLog] = useState<{
    siteId: string;
    filters: WebhookLogFilters;
    install: WebhookInstall;
  } | null>(null);
  const openedWebhookLog = useCallback(
    () =>
      setWebhookLog(
        (log) => log && { ...log, filters: allSkipped(log.filters) },
      ),
    [],
  );
  const [webhooksArrive, setWebhooksArrive] = useState<WebhooksArrival | null>(
    null,
  );
  const arrivedAtWebhooks = useCallback(() => setWebhooksArrive(null), []);
  const openWebhookLog = (
    filters: Partial<WebhookLogFilters>,
    install: WebhookInstall,
  ) =>
    guard(() => {
      setWebhookLog({
        siteId: site.id,
        filters: { ...NO_WEBHOOK_FILTERS, ...filters },
        install,
      });
      setPage("webhook-log");
    });
  const backToWebhooks = () => {
    const row =
      webhookLog?.siteId === site.id ? webhookLog.filters.webhookId : null;
    setWebhooksArrive(row ? { row } : "log");
    setPage("webhooks");
  };
  // Settings › Full export (#1466) covers every site, so only an Admin of all
  // sites has it, and switching site changes nothing.
  const fullExportApi = useMemo(() => createFullExportApi(), []);
  const mayFullExport = mayMakeFullExport(session);
  const lostFullExport = page === "full-export" && !mayFullExport;
  useEffect(() => {
    if (!lostFullExport) return;
    notify(t("web.fullExport.lostAccess"));
    setPage(managesSites(session) ? "sites" : "assets");
  }, [lostFullExport, notify, session, setPage]);
  const openFullExport = useCallback(
    () => guard(() => setPage("full-export")),
    [guard, setPage],
  );
  const fullExports = useFullExport({
    api: fullExportApi,
    personId: assetTypes.identity.personId,
    siteId: site.id,
    enabled: mayFullExport,
    online: sites.online,
    notify,
    // The toast disappears on Open. Only its action needs a focus landing.
    onOpen: () =>
      guard(() => {
        setPage("full-export");
        setLanding(document.body);
      }),
    onSignedOut: sites.onSitesChanged,
    onRefused: sites.onSitesChanged,
  });
  // What a restore left off at the open site, for the screens that settle it.
  // Only its Admins may ask (#1487).
  const offSinceApi = useMemo(() => createOffSinceApi(), []);
  const offSince = useOffSinceRestore({
    api: offSinceApi,
    personId: assetTypes.identity.personId,
    siteId: site.id,
    enabled: mayHere(session, "managePeople"),
    online: sites.online,
    screen:
      page === "people"
        ? peopleKind
        : page === "mail-service" || page === "ai"
          ? page
          : null,
    onSignedOut: sites.onSitesChanged,
    onRefused: sites.onSitesChanged,
  });
  const dropRestored = () => {
    offSince.drop();
    sites.onSitesChanged();
  };
  const restoredApi = useMemo(() => createRestoredApi(), []);
  const restored = useRestored({
    api: restoredApi,
    personId: assetTypes.identity.personId,
    enabled: mayFullExport,
    online: sites.online,
    settingsPage: pageSection[page] === "manage" ? page : null,
    onSignedOut: dropRestored,
    onRefused: dropRestored,
  });
  const [workOrderOpening, setWorkOrderOpening] = useState<string | null>(null);
  const partActivityReturn = () => {
    if (!activePartActivitySource) return;
    const { link, area, scrollTop } = activePartActivitySource;
    setPage("parts");
    setPartActivitySource(activePartActivitySource);
    requestAnimationFrame(() => {
      if (!link.isConnected) return;
      area.scrollTop = scrollTop;
      link.focus({ preventScroll: true });
    });
  };
  const openWorkOrder = useCallback(
    (id: string) => {
      setWorkOrderOpening(id);
      setPage("work-orders");
    },
    [setPage],
  );
  // A Back or Forward to a work order mounts the page afresh (#768), so what
  // it read before can't show while access is checked again.
  const [workOrderReplays, setWorkOrderReplays] = useState(0);
  // What the person chose there survives that mount; what it read doesn't.
  const workOrderChoices = useRef<KeptChoices<WorkOrderChoices> | null>(null);
  const replayWorkOrder = (id: string) => {
    setWorkOrderReplays((n) => n + 1);
    if (id) openWorkOrder(id);
    else setPage("work-orders");
  };
  const clearWorkOrderOpening = useCallback(
    () => setWorkOrderOpening(null),
    [],
  );
  const [orderShown, setOrderShown] = useState<string | null>(null);
  const [boardShown, setBoardShown] = useState<Board>("work_orders");
  const mayConfigurePurchase = mayHere(session, "configurePurchaseAuthority");
  const openPurchaseSettings = mayConfigurePurchase
    ? () => guard(() => setPage("purchase-approval-settings"))
    : undefined;
  const mayApprovalRules = mayHere(session, "setUpApprovalRules");
  const automation = rulesAccess(session);
  const [firstWeek] = useState(() =>
    createFirstWeekStore({
      api: createFirstWeekApi(),
      automatic: createFirstWeekApi(automaticFetch),
      kept: assetTypes.store,
      personId: assetTypes.identity.personId,
      // First run's own toast comes with the site it just made.
      justSetUp: announced?.done ? site.id : null,
    }),
  );
  const firstWeekState = useStore(firstWeek, firstWeek.current);
  // Whether this person has a list can change with their roles.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `visitKey` is why
  useEffect(() => {
    if (sites.online) firstWeek.refresh();
  }, [firstWeek, visitKey, sites.online]);
  useEffect(() => writeSignal.subscribe(firstWeek.dataChanged), [firstWeek]);
  const onFirstWeekHome =
    page === "home" && firstWeekState.list?.site_id === site.id;
  useEffect(() => {
    if (onFirstWeekHome) return () => firstWeek.leftHome();
  }, [firstWeek, onFirstWeekHome]);
  const settingsLinks = {
    onApprovalRules: mayApprovalRules
      ? () => guard(() => setPage("approval-rules"))
      : undefined,
    onPurchasing: openPurchaseSettings,
    onAutomationRules: automation.builds
      ? () => guard(() => openAutomationRules(null))
      : undefined,
    onSites: managesSites(session)
      ? () => guard(() => setPage("sites"))
      : undefined,
    onPeople: mayPeople ? () => guard(() => setPage("people")) : undefined,
    onAssetTypes: () => guard(() => setPage("asset-types")),
    onAudit: mayTrail ? () => guard(() => openTrail(null)) : undefined,
    onAi: mayAi ? () => guard(() => setPage("ai")) : undefined,
    onPriority: mayPriority
      ? () => guard(() => setPage("priority"))
      : undefined,
    onHoldReasons: mayPriority
      ? () => guard(() => setPage("hold-reasons"))
      : undefined,
    onCloseOut: mayPriority
      ? () => guard(() => setPage("close-out"))
      : undefined,
    onRequestLinks: onRequestLinks ? () => guard(onRequestLinks) : undefined,
    onCrews: mayCrews ? () => guard(() => setPage("crews")) : undefined,
    onLabour: mayLabour ? () => guard(() => setPage("labour")) : undefined,
    onNotificationDefaults: mayNotificationDefaults
      ? () => guard(() => setPage("notification-defaults"))
      : undefined,
  };
  /** Each line of the list after a restore, to where it is settled (#1487). */
  const openLeft = (to: ShellPage, landing: RestoreLanding | "ai" | null) =>
    guard(() => {
      setPage(to);
      if (landing === "agents") setPeopleKind("agents");
      setRestoreLanding(landing);
      // `Open` goes with the page it was on.
      setLanding(document.body);
    });
  /** A site's own page, opened once Hum has switched to the site it is left at. */
  const [openingLeft, setOpeningLeft] = useState<{
    siteId: string;
    kind: LeftAtSite;
  } | null>(null);
  const leftAt = (kind: LeftAtSite) =>
    restored.list && siteToSettle(session, restored.list.sites[kind]);
  const showLeft = (kind: LeftAtSite) => {
    if (kind === "ai") return openLeft("ai", "ai");
    if (kind === "mail") return openLeft("mail-service", null);
    if (kind === "webhooks") return openLeft("webhooks", null);
    // The list, not a rule opened from a notice before.
    setRuleOpening((was) => ({ ...was, rule: null }));
    openLeft("automation-rules", null);
  };
  const openLeftAtSite = (kind: LeftAtSite) => {
    const siteId = leftAt(kind);
    if (siteId === null) return;
    if (siteId === site.id) return showLeft(kind);
    setOpeningLeft({ siteId, kind });
    sites.onSwitchSite(siteId);
  };
  const leftRef = useRef({ open: openLeftAtSite, show: showLeft });
  leftRef.current = { open: openLeftAtSite, show: showLeft };
  // The list and the roles as they are once the leave checks are answered.
  const openLeftGuarded = (kind: LeftAtSite) => () =>
    guard(() => leavePage(() => leftRef.current.open(kind)));
  useEffect(() => {
    if (!openingLeft) return;
    // A switch that was refused, or a role lost on the way, opens nothing.
    setOpeningLeft(null);
    if (openingLeft.siteId === site.id && mayMail)
      leftRef.current.show(openingLeft.kind);
  }, [openingLeft, site.id, mayMail]);
  const openRestored: RestoredLinks = {
    ...(mayPeople && {
      agents: () => openLeft("people", "agents"),
      invitations: () => openLeft("people", "invitations"),
      passwords: () => openLeft("people", "passwords"),
    }),
    ...(leftAt("webhooks") && { webhooks: openLeftGuarded("webhooks") }),
    ...(leftAt("mail") && { mail: openLeftGuarded("mail") }),
    ...(ai && leftAt("ai") && { ai: openLeftGuarded("ai") }),
    ...(leftAt("automations") && {
      automations: openLeftGuarded("automations"),
    }),
  };
  const settings = requestView
    ? ("request" as const)
    : page === "purchases" && !mayPurchase
      ? "parts"
      : (page === "home" || page === "work-orders") && !workOrders
        ? "assets"
        : page === "people" && !mayPeople
          ? "sites"
          : page === "audit" && !mayTrail
            ? "assets"
            : page === "conflicts" && !mayInbox
              ? "assets"
              : page === "notifications" && !notifications.inbox
                ? "assets"
                : page === "notification-settings" && !mayNotificationSettings
                  ? "assets"
                  : ((page === "notification-defaults" ||
                        page === "delivery-log") &&
                        !mayNotificationDefaults) ||
                      (page === "ai" && !mayAi) ||
                      (page === "mail-service" && !mayMail) ||
                      (page === "import" && !mayImport) ||
                      ((page === "webhooks" || page === "webhook-log") &&
                        !mayWebhooks) ||
                      (page === "machine-feeds" && !mayMachineFeeds) ||
                      (page === "full-export" && !mayFullExport) ||
                      (page === "priority" && !mayPriority) ||
                      (page === "hold-reasons" && !mayPriority) ||
                      (page === "close-out" && !mayPriority) ||
                      (page === "request-links" && !mayRequestLinks) ||
                      (page === "crews" && !mayCrews) ||
                      (page === "labour" && !mayLabour) ||
                      (page === "approval-rules" && !mayApprovalRules) ||
                      (page === "purchase-approval-settings" &&
                        !mayConfigurePurchase)
                    ? managesSites(session)
                      ? "sites"
                      : "assets"
                    : page;
  // Here a toast waits for a dialog it would lie on (DESIGN.md, *Machine feeds*).
  const toastsWait = settings === "machine-feeds";
  keepsToasts.current = toastsWait;
  // The tray's Mail service meta (#413): read while a tray page shows; the
  // mail page itself reports every answer through onMailStatus, and a failed
  // load there (offline before the settings load) clears it: setup unknown.
  const [mailTray, setMailTray] = useState<{
    siteId: string;
    meta: string | null;
  } | null>(null);
  const onMailStatus = useCallback(
    (view: MailServiceView | null) =>
      setMailTray({ siteId: site.id, meta: mailServiceTray(view) }),
    [site.id],
  );
  const readsMailTray =
    mayMail &&
    (settings === "sites" ||
      settings === "ai" ||
      settings === "priority" ||
      settings === "hold-reasons" ||
      settings === "close-out" ||
      settings === "approval-rules" ||
      settings === "automation-rules" ||
      settings === "request-links" ||
      settings === "import" ||
      settings === "webhooks" ||
      settings === "machine-feeds" ||
      settings === "crews");
  useEffect(() => {
    if (!readsMailTray) return;
    let live = true;
    void mailServiceApi.read(site.id).then((result) => {
      if (live && result.ok) onMailStatus(result.value);
    });
    return () => {
      live = false;
    };
  }, [readsMailTray, mailServiceApi, site.id, onMailStatus]);
  // Names for a work order plan clash in the Inbox: people, shifts, crews (#157).
  const [planNames, setPlanNames] = useState<ReadonlyMap<string, string>>(
    () => new Map(),
  );
  const scheduleApi = workOrders?.schedule;
  useEffect(() => {
    if (settings !== "conflicts" || !scheduleApi) return;
    let live = true;
    void scheduleApi.setup(site.id).then((result) => {
      if (!live || !result.ok) return;
      const { shifts, crews, people } = result.value;
      setPlanNames(
        new Map(
          [...shifts, ...crews, ...people].map((x) => [x.id, x.name] as const),
        ),
      );
    });
    return () => {
      live = false;
    };
  }, [settings, scheduleApi, site.id]);

  const showsWorkReport =
    settings === "reports" && !reportPage && reportView === "work";
  const assets = useAssets({
    api: assetsApi,
    typesApi: assetTypes.api,
    locations,
    siteId: site.id,
    roleMayEdit,
    online: sites.online,
    onSessionChanged: sites.onSitesChanged,
    active:
      settings === "assets" ||
      settings === "work-orders" ||
      settings === "request" ||
      showsWorkReport,
    timeZone: site.time_zone,
    personName: session.person.name,
  });
  const pms = usePms({
    session,
    siteId: site.id,
    active: settings === "pms",
    online: sites.online,
    onSignedOut: sites.onSitesChanged,
    assetsApi,
    locationsApi,
    ...(workOrders ? { workOrdersApi: workOrders.api } : {}),
    ...(documents ? { documentsApi: documents.api } : {}),
    onSetupLeft: (assetId) => reopenAsset(assetId),
  });
  const pmMeters = usePmMeters({
    session,
    available: hasMeters,
    scope: `${assetTypes.identity.organisationId}/${assetTypes.identity.personId}`,
    site: site.id,
    assets: pms.lookups?.assets ?? [],
    active: settings === "pms",
    online: sites.online,
    onSignedOut: sites.onSitesChanged,
  });
  const openPm = (id: string) => {
    if (pms.intervalEvidenceReturn?.orderId !== orderShown || pms.pmId !== id)
      pms.openPm(id);
    setPage("pms");
  };
  const pmCompliance = usePmCompliance({
    may: pms.may.read,
    siteId: site.id,
    personId: assetTypes.identity.personId,
    // In one order: an edit can store the same roles in another.
    accessKey: `${assetTypes.identity.personId}:${inRoleOrder(session.rolesAt[site.code] ?? []).join(",")}:${session.companyRole}`,
    mayExcept: mayExceptPm(session, site.code),
    active:
      settings === "reports" && !reportPage && reportView === "pm-compliance",
    online: sites.online,
    onSignedOut: sites.onSitesChanged,
  });
  const backlogReading = {
    may: pms.may.read,
    siteId: site.id,
    active: settings === "reports" && !reportPage && reportView === "backlog",
    online: sites.online,
    onSignedOut: sites.onSitesChanged,
  };
  const backlog = useBacklog(backlogReading);
  const backlogChange = useBacklogChange(backlogReading);
  const { compareNow: compareBacklogNow } = backlogChange;
  const leftBacklog = settings === "reports" && reportView !== "backlog";
  useEffect(() => {
    if (leftBacklog) compareBacklogNow();
  }, [leftBacklog, compareBacklogNow]);
  const openBacklogOrder = workOrders
    ? (orderId: string) => {
        openWorkOrder(orderId);
        setReportSource({
          siteId: site.id,
          orderId,
          view: "backlog",
          fromHome: fromHome !== null,
        });
      }
    : undefined;
  const workReport = useWorkReport({
    may: pms.may.read,
    siteId: site.id,
    timeZone: site.time_zone,
    accessKey: visitKey,
    active: showsWorkReport,
    online: sites.online,
    onSignedOut: sites.onSitesChanged,
  });
  /** Its own entry in the tab's history, so Back returns to Reports. */
  const [workStamped, setWorkStamped] = useState(false);
  const openOverviewOrder = workOrders
    ? (orderId: string) => {
        openWorkOrder(orderId);
        setReportSource({
          siteId: site.id,
          orderId,
          view: "overview",
          fromHome: fromHome !== null,
        });
      }
    : undefined;
  const showsCost =
    settings === "reports" && !reportPage && reportView === "cost";
  const costReport = useCostReport({
    may: pms.may.read && !costRefused,
    siteId: site.id,
    accessKey: visitKey,
    seesLabour: labourAccess(
      {
        roles: [
          ...(session.rolesAt[site.code] ?? []),
          ...(session.companyRole ? [session.companyRole] : []),
        ],
      },
      false,
    ).cost,
    active: showsCost && !landingElsewhere,
    online: sites.online,
    opening: costLink,
    onSignedOut: sites.onSitesChanged,
  });
  const reportDelivery = useReportDelivery({
    site: site.id,
    access: visitKey,
    person: {
      person_id: assetTypes.identity.personId,
      name: session.person.name,
    },
    timeZone: site.time_zone,
    online: sites.online,
    notify,
    onSignedOut: sites.onSitesChanged,
  });
  const standardReport =
    settings === "reports" &&
    pms.may.read &&
    !reportPage &&
    reportView !== "overview" &&
    reportView !== "cost" &&
    reportView !== "work"
      ? reportView
      : null;
  const { reader: handoverRecords } = reportDelivery.records;
  useEffect(() => {
    if (!standardReport) handoverRecords.close();
  }, [standardReport, handoverRecords]);
  const openHandoverOrder = workOrders
    ? (orderId: string, records: HandoverRecordsPlace) => {
        openWorkOrder(orderId);
        setReportSource({
          siteId: site.id,
          orderId,
          records,
          fromHome: fromHome !== null,
          ...(standardReport === "backlog"
            ? ({ view: "backlog" } as const)
            : ({ view: "pm-compliance", sheet: null } as const)),
        });
      }
    : undefined;
  const openSavedReportRef = useRef<() => void>(() => {});
  const reportViewer = useReportViewer({
    site: site.id,
    access: visitKey,
    files: reportDelivery.files,
    announce: (report) => {
      if (settings === "reports" && reportPage?.kind === "report") return;
      notify(
        t("web.report-viewer.ready", { report }),
        true,
        {
          label: t("web.report-viewer.open"),
          run: () => openSavedReportRef.current(),
        },
        visitKey,
      );
    },
    onSignedOut: sites.onSitesChanged,
  });
  const { viewer, state: openReport } = reportViewer;
  const showReportRunRef = useRef<() => void>(() => {});
  const reportRun = useRunViewer({
    site: site.id,
    access: visitKey,
    files: reportDelivery.files,
    announce: (report) => {
      if (settings === "reports" && reportPage?.kind === "run") return;
      notify(
        t("web.report-viewer.ready", { report }),
        true,
        {
          label: t("web.report-viewer.open"),
          run: () => showReportRunRef.current(),
        },
        visitKey,
      );
    },
    onSignedOut: sites.onSitesChanged,
  });
  const { viewer: runViewer, state: openRun } = reportRun;
  const showSavedReport = (
    id: string,
    view: Parameters<typeof viewer.open>[1] = null,
    pinned: Parameters<typeof viewer.open>[2] = null,
  ) => {
    reportScroll.current = null;
    void viewer.open(id, view, pinned);
    setReportPlace({ kind: "report", siteId: site.id });
  };
  const showReportPlace = (place: ReportPlacePage) => {
    setPage("reports");
    setReportPlace(place);
    if (place.kind === "report") void viewer.recheck();
    if (place.kind === "run") void runViewer.recheck();
  };
  openSavedReportRef.current = () => {
    if (settings === "reports" && reportPage?.kind === "report") return;
    guard(() =>
      leavePage(() => showReportPlace({ kind: "report", siteId: site.id })),
    );
  };
  showReportRunRef.current = () => {
    if (settings === "reports" && reportPage?.kind === "run") return;
    guard(() =>
      leavePage(() => showReportPlace({ kind: "run", siteId: site.id })),
    );
  };
  const reportUnsaved = () => notify(t("web.report-viewer.unsaved"));
  const showBuilder = (target: AuthoringTarget, fromReport = false) =>
    setReportPlace({ kind: "builder", siteId: site.id, target, fromReport });
  useEffect(() => {
    if (pendingReport?.siteId !== site.id) return;
    setPendingReport(null);
    reportScroll.current = null;
    void viewer.open(pendingReport.id);
    setReportPlace({ kind: "report", siteId: site.id });
  }, [pendingReport, site.id, viewer]);
  const openPlaceOrder = (orderId: string, place: ReportPlacePage) => {
    openWorkOrder(orderId);
    setReportSource({
      siteId: site.id,
      orderId,
      view: "custom",
      place,
      label:
        place.kind === "report" && openReport.kind === "open"
          ? openReport.report.name
          : place.kind === "run" && openRun.kind === "open"
            ? openRun.run.name
            : t("web.report-viewer.snapshot.kind"),
      fromHome: fromHome !== null,
    });
  };
  const reportCurrent: CurrentReport | null = reportPage
    ? reportPage.kind === "report"
      ? viewerCurrent(openReport)
      : null
    : reportView === "backlog"
      ? { kind: "backlog", view: backlog.view }
      : reportView === "pm-compliance"
        ? { kind: "pm_compliance", settings: pmCompliance.settings }
        : null;
  const openLibrary = pms.may.read ? () => setLibraryAt(site.id) : undefined;
  const { range: reportRange, filters: reportFilters } =
    pmCompliance.report ?? pmCompliance.settings;
  const reportShown = useMemo(
    () =>
      reportPage
        ? reportPage.kind === "report"
          ? viewerDeliverable(openReport)
          : reportPage.kind === "run"
            ? runDeliverable(openRun)
            : null
        : reportView === "cost" || reportView === "work"
          ? null
          : reportView === "backlog"
            ? backlogScreenReport(backlog.view)
            : complianceReport({ range: reportRange, filters: reportFilters }),
    [
      reportPage,
      openReport,
      openRun,
      reportView,
      backlog.view,
      reportRange,
      reportFilters,
    ],
  );
  const reportExport = (
    <div className="rvw-actions">
      {openLibrary ? (
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          aria-haspopup="dialog"
          onClick={openLibrary}
        >
          {t("web.report-viewer.views")}
        </button>
      ) : null}
      <ReportExportAction delivery={reportDelivery} report={reportShown} />
    </div>
  );
  const reportsOverview = useReportsOverview({
    may: pms.may.read,
    siteId: site.id,
    timeZone: site.time_zone,
    active: settings === "reports" && !reportPage && reportView === "overview",
    online: sites.online,
    onSignedOut: sites.onSitesChanged,
  });
  const openPmVersion = (
    id: string,
    number: number,
    from: { workOrderId: string; code: string },
  ) => {
    pms.openVersion(id, number, from);
    setPage("pms");
  };
  const meterAsset = assets.activeDetail?.ok
    ? assets.activeDetail.value
    : assets.activeAsset;
  const meters = useMeters({
    session,
    available: hasMeters,
    scope: `${assetTypes.identity.organisationId}/${assetTypes.identity.personId}`,
    site: site.id,
    asset: meterAsset ?? null,
    active: settings === "assets" && !assets.form,
    online: sites.online,
    onSignedOut: sites.onSitesChanged,
    onSaved: assets.reload,
  });
  const mayFlag = flagsProp !== undefined && mayHere(session, "flagEquipment");
  const mayHandleFlags =
    flagsProp !== undefined && mayHere(session, "handleEquipmentFlag");
  const flags = useFlags({
    api: mayFlag || mayHandleFlags ? flagsProp?.api : undefined,
    assetsApi,
    personId: assetTypes.identity.personId,
    siteId: site.id,
    may: { flag: mayFlag, handle: mayHandleFlags },
    online: sites.online,
    active: settings === "assets",
    onAssetsChanged: assets.reload,
  });
  // The flag list the work sheet shows instead of the tree's place, if any.
  const [flagList, setFlagList] = useState<"handle" | "yours" | null>(null);
  const openFlagList = (list: "handle" | "yours") => {
    flags.dispatch({ type: "list", list });
    if (sites.online) void flags.reload();
    setFlagList(list);
    if (compact) closeTray();
  };
  // Notifications (#413): the sidebar bell, its panel and the full list.
  const [notificationsBack, setNotificationsBack] =
    useState<ShellPage>(firstPage);
  const [notificationSettingsBack, setNotificationSettingsBack] =
    useState<ShellPage>(firstPage);
  const bellRef = useRef<HTMLButtonElement>(null);
  const [openDocument, setOpenDocument] = useState<string | null>(null);
  const [requestsOpening, setRequestsOpening] = useState<boolean | string>(
    false,
  );
  const [deliveryLog, setDeliveryLog] = useState<{
    siteId: string;
    channel: "email" | null;
    mailEnabled: boolean;
    back: ShellPage;
  } | null>(null);
  const openDeliveryLog = (
    mailEnabled: boolean,
    channel: "email" | null = null,
    back: ShellPage = "notification-defaults",
  ) => {
    if (!mayNotificationDefaults) return;
    setDeliveryLog({ siteId: site.id, channel, mailEnabled, back });
    setPage("delivery-log");
  };
  const clearRequestsOpening = useCallback(() => setRequestsOpening(false), []);
  useEffect(() => {
    if (nav === "bar") setPanelOpen(false);
  }, [nav]);
  // Which page and site an open started on, so a late flag lookup can tell
  // the person has moved on.
  const placeNow = useRef("");
  placeNow.current = `${page}:${site.id}`;
  const showNotifications = () => {
    if (page === "notifications") {
      if (requestView || purchaseOrder) setPage("notifications");
      return;
    }
    if (page !== "notification-settings") setNotificationsBack(page);
    setPage("notifications");
  };
  // Until Purchases has its own page, land on the approval itself, never work request triage.
  const [purchaseNotice, setPurchaseNotice] = useState<{
    siteId: string;
    notificationId: string;
  } | null>(null);
  const stockAlertOrigin = useRef<{
    page: ShellPage;
    siteId: string;
    notificationId: string;
    panel: boolean;
  } | null>(null);
  const returnToStockAlertInbox = () => {
    const origin = stockAlertOrigin.current;
    stockAlertOrigin.current = null;
    if (origin?.siteId === site.id && origin.panel && nav === "sidebar") {
      setPage(origin.page);
      setPanelOpen(true);
      return;
    }
    if (origin?.siteId === site.id) setPurchaseNotice(origin);
    showNotifications();
  };
  useEffect(() => {
    if (!purchaseNotice) return;
    const { feed } = notifications;
    if (
      page === "notifications" &&
      site.id === purchaseNotice.siteId &&
      feed.filter === "all"
    ) {
      if (feed.load === "loading") return;
      document
        .querySelector<HTMLButtonElement>(
          `.notif-page [data-notification-id="${CSS.escape(purchaseNotice.notificationId)}"]`,
        )
        ?.focus();
    }
    setPurchaseNotice(null);
  }, [purchaseNotice, page, site.id, notifications.feed]);
  const openTarget = (target: RecordTarget) => {
    switch (target.kind) {
      case "work_order":
        openWorkOrder(target.id);
        return;
      case "approval":
        setPendingApproval({ siteId: site.id, ...target });
        return;
      case "approvals":
        openApprovals(null);
        return;
      case "document":
        setOpenDocument(target.id);
        return;
      case "asset":
        setPage("assets");
        setPendingAsset({ siteId: site.id, id: target.id });
        return;
      case "location":
        setPage("assets");
        assets.recheckPlace(target.id);
        return;
      case "pm":
        openPm(target.id);
        return;
      case "equipment_flag":
        openFlagById(target.id, target.list);
        return;
      case "request": {
        // Planners keep Request Triage; any other site reader gets the
        // read-only page, which also draws the refusal (#706, S5).
        const route = requestRoute(session, !!workOrders?.triage);
        const from = requestFromRef.current ?? page;
        requestFromRef.current = null;
        if (route === "triage") {
          setRequestsOpening(target.id);
          setPage("work-orders");
        } else if (workOrders?.triage)
          setRequestView({
            key: Date.now(),
            open: {
              kind: "request",
              requestId: target.id,
              commentId: target.commentId ?? null,
            },
            from,
          });
        else showNotifications();
        return;
      }
      case "part_transfer_site":
        if (target.siteId !== site.id || !partsApi?.transferByProjection) {
          showNotifications();
          return;
        }
        setPartOrigin(null);
        setOpenPartId(null);
        setPage("parts");
        setTransferOpening({ siteId: target.siteId, id: target.id });
        return;
      case "part_stock_alert":
      case "purchase_suggestion":
        if (
          target.siteId !== site.id ||
          !mayHere(session, "preparePurchases")
        ) {
          showNotifications();
          return;
        }
        setPage("purchases");
        setPurchaseInitial({
          siteId: site.id,
          id: target.id,
          stockAlert: true,
          fromRule: target.kind === "purchase_suggestion",
          openKey: ++stockAlertOpens.current,
        });
        return;
      case "purchase_order":
        if (target.siteId !== site.id) {
          showNotifications();
          return;
        }
        showNotifications();
        setRequestView(null);
        setPurchaseOrder(target);
        return;
      case "purchase_request":
        if (target.allocatedId && target.siteId !== site.id) {
          showNotifications();
          return;
        }
        if (mayPurchase) {
          setPage("purchases");
          setPurchaseInitial({
            siteId: site.id,
            id: target.id,
            ...(target.allocatedId && { allocatedId: target.allocatedId }),
          });
          return;
        }
        notifications.setFilter("all");
        setPurchaseNotice({
          siteId: site.id,
          notificationId: target.notificationId,
        });
        showNotifications();
        return;
      case "report_export":
        if (target.siteId !== site.id) {
          showNotifications();
          return;
        }
        setPage("reports");
        reportDelivery.openRun(target.run);
        return;
      case "report_run":
        if (target.siteId !== site.id) {
          showNotifications();
          return;
        }
        setPage("reports");
        setReportPlace({ kind: "run", siteId: site.id });
        void runViewer.open(target.run);
        return;
      case "webhook":
        if (!mayWebhooks) {
          showNotifications();
          return;
        }
        setWebhooksArrive({ row: target.id });
        setPage("webhooks");
        return;
      case "automation_rule":
        if (target.siteId !== site.id || !automation.builds) {
          showNotifications();
          return;
        }
        openAutomationRules(target.id);
        return;
      case "conflicts":
        openInbox(null);
        return;
      case "notifications":
        showNotifications();
        return;
    }
  };
  const openTargetRef = useRef(openTarget);
  openTargetRef.current = openTarget;
  // Access is checked again before the asset or its Activity shows (#768).
  const reopenAsset = (id: string) => {
    assets.recheck(id);
    openTarget({ kind: "asset", id });
  };
  const [pendingAsset, setPendingAsset] = useState<PendingAsset | null>(null);
  const fromUpgrade =
    upgradeOrigin?.visit === visitKey &&
    notifications.inbox &&
    page === "work-orders" &&
    !requestView &&
    !purchaseOrder &&
    (workOrderOpening !== null || boardShown === "work_orders") &&
    (workOrderOpening ?? orderShown) === upgradeOrigin.orderId
      ? upgradeOrigin
      : null;
  useEffect(() => {
    if (upgradeOrigin && !fromUpgrade) setUpgradeOrigin(null);
  }, [upgradeOrigin, fromUpgrade]);

  const restoreUpgrade = (origin: NonNullable<typeof upgradeOrigin>) => {
    if (origin.panel && nav === "sidebar") setPanelOpen(true);
    else setPage("notifications");
    notifications.reopenUpgrade(origin.notificationId, origin.orderId);
  };

  const jobOf = (order: string) => ({
    site: site.id,
    order,
    reader: visitKey,
  });
  /** The job on this entry has its way back, if the Work report opened it. */
  const backToWorkReport = (orderId: string) => {
    if (openedJob(window.history.state, jobOf(orderId)))
      setReportSource({
        siteId: site.id,
        orderId,
        view: "work",
        stamped: true,
        fromHome: false,
      });
  };

  // Going back (#768): browser Back and Forward, the crumb and S5 `Back`
  // between work order or asset Activity and a request opened from it.
  /** A link to the Work report that hasn't landed yet (#1707). */
  const [workLink, setWorkLink] = useState(() =>
    workReportLink(window.location.search),
  );
  const activityHistory = useActivityHistory({
    siteId: site.id,
    guarded: () =>
      asksBeforeLeaving(page, dirtyPages) ||
      orderDraft() !== null ||
      orderWindow() !== null ||
      requestLinksLeaveGuard.current !== null ||
      reportLeaveGuard.current !== null,
    ask: (go, stay) => {
      let closePage: (() => void) | undefined;
      const closeReport = guard(() => {
        closePage = leavePage(go, stay);
      }, stay);
      // The tab came back to the page: the draft stays, nothing is asked.
      return () => {
        setLeaving(null);
        leaveStay.current = null;
        closeReport?.();
        closePage?.();
      };
    },
    showSource: (source) => {
      if (source.table === "work_order") replayWorkOrder(source.recordId);
      else if (source.table === "location") {
        setPage("assets");
        assets.recheckPlace(source.recordId);
        assets.setRailTab("activity");
      } else {
        reopenAsset(source.recordId);
        assets.setRailTab("activity");
      }
    },
    showScreen: (shows) => {
      const link = workOrderLink(window.location.search);
      if (link && link.siteId !== site.id) return openLinkedOrder(link);
      const screen = screenOf(shows);
      if (shows === "cost-report") {
        landCost(costReportLink(window.location.search));
      } else if (shows === "work-report") {
        const work = workReportLink(window.location.search);
        if (work?.siteId === site.id) workReport.arrive(work.place);
        showWorkReport();
      } else if (shows === "reports") {
        setPage("reports");
        setReportView((view) =>
          view === "cost"
            ? costFrom.current
            : view === "work"
              ? "overview"
              : view,
        );
      } else if (shows === "part-activity") {
        if (activePartActivitySource) partActivityReturn();
        else setPage("parts");
      } else if (shows === "conflicts" && approvalVisit.seen()) {
        openApprovals(approvalVisit.seen());
      } else if (screen?.kind === "work_order") {
        replayWorkOrder(screen.id);
        backToWorkReport(screen.id);
        if (activePartActivitySource?.orderId === screen.id)
          setPartActivitySource(activePartActivitySource);
      } else if (screen?.kind === "asset") reopenAsset(screen.id);
      else if (screen?.kind === "location") {
        setPage("assets");
        assets.recheckPlace(screen.id || null);
      } else if (screen?.kind === "request")
        openTarget({ kind: "request", id: screen.id });
      else if (screen?.kind === "automation_rule") {
        openAutomationRules(screen.id);
        setLanding(document.body);
      } else if (
        screen?.kind === "page" &&
        screen.page !== "request" &&
        Object.hasOwn(pageSection, screen.page)
      )
        setPage(screen.page as ShellPage);
      if (shows === "automation-rules") setLanding(document.body);
      if (
        (screen?.kind === "work_order" && fromAsset?.orderId === screen.id) ||
        (screen?.kind === "asset" && fromAsset?.assetId === screen.id)
      )
        setAssetWorkSource(fromAsset);
      if (fromHome && (shows === "home" || shows === fromHome.opened)) {
        setHomeSource(fromHome);
        // Forward reopens the studio without clicking the first-week row.
        const marker = replayLabels(fromHome.labels, entryKey(), visitKey);
        if (marker)
          homeVisitOf(assetTypes.identity.personId, site.id).firstWeek = marker;
      }
      if (fromUpgrade?.source === shows) restoreUpgrade(fromUpgrade);
    },
    showRequest: (requestId, source, arrival) =>
      setRequestView({
        key: Date.now(),
        open: { kind: "request", requestId, commentId: null },
        from: page,
        source,
        arrival,
        replay: true,
      }),
    onRequest: () => requestView?.source !== undefined,
    // A record or page the reader opens ends Forward into an older request.
    shows: requestView
      ? `request:${requestView.open.kind === "request" ? requestView.open.requestId : ""}`
      : page === "work-orders"
        ? `work_order:${orderShown ?? ""}`
        : page === "assets"
          ? assets.activeAsset
            ? `asset:${assets.activeAsset.id}`
            : `location:${locations.state.selected ?? ""}`
          : page === "parts" && activePartActivitySource
            ? "part-activity"
            : page === "automation-rules" && ruleOpening.rule
              ? `automation_rule:${ruleOpening.rule}`
              : showsCost
                ? "cost-report"
                : showsWorkReport
                  ? "work-report"
                  : page,
    settling:
      workOrderOpening !== null || pendingAsset !== null || assets.rechecking,
    landing: workLink !== null || landingElsewhere,
    order:
      settings === "work-orders" &&
      purchaseOrder?.siteId !== site.id &&
      boardShown === "work_orders" &&
      orderShown
        ? workOrderAddress(site.id, orderShown)
        : null,
  });
  const { opened: openedFromActivity, openedScreens } = activityHistory;

  // What the Cost page shows is the tab's address while it shows (#1730). A
  // new choice replaces it, so Back leaves the page.
  const costAddress = showsCost && !costRefused ? costReport.address : null;
  useEffect(() => {
    if (landingElsewhere || workLink) return;
    if (costAddress) {
      if (window.location.pathname + window.location.search !== costAddress)
        setAddress(costAddress);
    } else if (!showsCost && costReportLink(window.location.search))
      setAddress("/");
  });
  const openCost = () => {
    costFrom.current = reportView;
    activityHistory.openedScreens("reports", "cost-report");
    setCostRefusedAt(null);
    setReportView("cost");
  };
  /** Shows the Cost page an address names, at the site it names. */
  function landCost(link: CostChosen | null) {
    if (link) {
      const landing = costLanding(link, site.id, session.sites);
      costReport.arrive(link);
      setCostRefusedAt(landing === "refuse" ? site.id : null);
      setCostSite(landing === "switch" ? link.siteId : null);
    }
    setPage("reports");
    setReportPlace(null);
    setReportView("cost");
  }
  const openCostRecord = (to: CostTarget) => {
    const source = costReport.address;
    if (to.record === "asset") {
      activityHistory.openedScreens("cost-report", `asset:${to.id}`, {
        source,
        destination: "/",
      });
      return reopenAsset(to.id);
    }
    const stamped = activityHistory.openedScreens(
      "cost-report",
      `work_order:${to.id}`,
      { source, destination: workOrderAddress(site.id, to.id) },
    );
    openWorkOrder(to.id);
    setReportSource({
      siteId: site.id,
      orderId: to.id,
      view: "cost",
      stamped,
      fromHome: fromHome !== null,
    });
  };
  useEffect(() => {
    if (!showsCost || !costRefused) setCostRefusedAt(null);
  }, [showsCost, costRefused]);
  const switchSite = useRef(sites.onSwitchSite);
  switchSite.current = sites.onSwitchSite;
  useEffect(() => {
    if (costSite === site.id) setCostSite(null);
    else if (costSite) switchSite.current(costSite);
  }, [costSite, site.id]);
  // An entry from before a reload has no stamp of this visit's to read.
  const popCost = useRef<(link: CostChosen | null) => void>(() => {});
  popCost.current = (link) => {
    if (link) {
      if (showsCost) landCost(link);
      else guard(() => leavePage(() => landCost(link)));
    } else if (showsCost && !workReportLink(window.location.search))
      // The Work report's own listener lands its link. Another view first
      // would clear the address it reads.
      setReportView(costFrom.current);
  };
  const { stamped: isStamped } = activityHistory;
  useEffect(() => {
    const onPop = (event: PopStateEvent) => {
      if (isStamped(event.state)) return;
      popCost.current(costReportLink(window.location.search));
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [isStamped]);

  // The Work report's dates, filters and chosen row are the tab's address
  // while it shows (#1707). A new choice replaces it, so Back leaves the report.
  const workAddress = showsWorkReport ? workReport.address : null;
  useEffect(() => {
    // Not until a link to the report has landed.
    if (workLink) return;
    const here = window.location.pathname + window.location.search;
    if (workAddress) {
      if (here !== workAddress) setAddress(workAddress);
    } else if (workReportLink(window.location.search))
      setAddress("/", withReturn(window.history.state, null));
  });
  const showWorkReport = () => {
    setPage("reports");
    setReportPlace(null);
    setReportView("work");
  };
  const openWorkReport = () => {
    setWorkStamped(activityHistory.openedScreens("reports", "work-report"));
    workReport.arrive(openingWorkPlace);
    showWorkReport();
  };
  // Reports opens on the overview again once the person has gone elsewhere.
  const inReportsPage = settings === "reports";
  useEffect(() => {
    if (!inReportsPage)
      setReportView((view) => (view === "work" ? "overview" : view));
  }, [inReportsPage]);
  const openWorkOrderFromReport = workOrders
    ? (orderId: string) => {
        const stamped = activityHistory.openedScreens(
          "work-report",
          `work_order:${orderId}`,
          {
            source: workReport.address,
            destination: workOrderAddress(site.id, orderId),
          },
        );
        if (stamped)
          setAddress(undefined, withJob(window.history.state, jobOf(orderId)));
        openWorkOrder(orderId);
        setReportSource({
          siteId: site.id,
          orderId,
          view: "work",
          stamped,
          fromHome: fromHome !== null,
        });
      }
    : undefined;
  const landWorkReport = (link: NonNullable<typeof workLink>) => {
    if (
      link.siteId !== site.id &&
      session.sites.some(({ id }) => id === link.siteId)
    )
      return sites.onSwitchSite(link.siteId);
    setWorkLink(null);
    if (link.siteId === site.id)
      workReport.arrive(link.place, returned.current);
    // The same page a person without access to the report sees.
    else workReport.refuse();
    showWorkReport();
  };
  /** Back, Forward or a reload reached the link that is landing. */
  const [loadedBack] = useState(() => isReturning());
  const returned = useRef(loadedBack);
  const landWorkRef = useRef(landWorkReport);
  landWorkRef.current = landWorkReport;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a link to another site lands once that site is open.
  useEffect(() => {
    if (workLink) landWorkRef.current(workLink);
  }, [workLink, site.id]);
  // An entry from before a reload has no stamp of this visit's to read.
  const showsWork = useRef(showsWorkReport);
  showsWork.current = showsWorkReport;
  useEffect(() => {
    const onPop = () => {
      const link = workReportLink(window.location.search);
      returned.current = true;
      if (link) {
        if (!showsWork.current) setWorkLink(link);
      } else if (showsWork.current)
        // Back to another report's address shows that report.
        setReportView((view) => (view === "work" ? "overview" : view));
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const [workFiltering, setWorkFiltering] = useState(false);
  const [workPeople, setWorkPeople] = useState<{
    siteId: string;
    people: readonly { id: string; name: string }[];
  } | null>(null);
  const readsWorkPeople =
    showsWorkReport &&
    sites.online &&
    workPeople?.siteId !== site.id &&
    (workFiltering || workReport.place.filters.assignee !== null);
  useEffect(() => {
    if (!readsWorkPeople || !scheduleApi) return;
    let live = true;
    void scheduleApi.setup(site.id).then((result) => {
      if (live && result.ok)
        setWorkPeople({ siteId: site.id, people: result.value.people });
    });
    return () => {
      live = false;
    };
  }, [readsWorkPeople, scheduleApi, site.id]);
  const places = locations.state.load;
  const workChoices = useMemo<WorkChoices>(
    () => ({
      asset: assets.rows,
      location:
        places.kind === "loaded"
          ? places.rows.map((row) => ({
              id: row.id,
              code: row.code,
              name: row.name,
              detail: backlogLocationText([...places.tree.path(row.id), row]),
            }))
          : [],
      priority: priorities.map((priority) => ({
        id: String(priority),
        name: backlogPriorityText(priority),
      })),
      assignee: workPeople?.siteId === site.id ? workPeople.people : [],
    }),
    [assets.rows, places, workPeople, site.id],
  );
  /** Opens a record or Reports from Home, so its Back and the browser's both return. */
  const openFromHome = (opened: string, open: () => void, pickList = false) => {
    const stamped = activityHistory.openedScreens("home", opened);
    open();
    setHomeSource({ siteId: site.id, opened, stamped, pickList });
  };
  const openFirstWeekSource = (kind: "pm" | "asset", id: string) =>
    kind === "pm"
      ? openFromHome("pms", () => openPm(id))
      : openFromHome(`asset:${id}`, () => reopenAsset(id));
  const openHomeOrder = (id: string) =>
    openFromHome(`work_order:${id}`, () => openWorkOrder(id));
  const mayOpenHomePickList =
    partsApi?.reservations !== undefined &&
    mayHere(session, "kitPartReservations");
  useEffect(() => {
    if (
      !fromHome?.pickList ||
      !mayOpenHomePickList ||
      settings !== "work-orders" ||
      workOrderOpening !== null ||
      fromHome.opened !== `work_order:${orderShown}`
    )
      return;

    const focus = () => {
      const heading = document.getElementById("wo-pick-list");
      if (!heading) return false;
      heading.tabIndex = -1;
      heading.focus();
      return true;
    };
    if (focus()) return;
    const observer = new MutationObserver(() => {
      if (focus()) observer.disconnect();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [fromHome, mayOpenHomePickList, orderShown, settings, workOrderOpening]);
  const openFirstWeek = () => {
    const at = firstWeekState.list?.site_id;
    if (at === undefined) return;
    guard(() =>
      leavePage(() => {
        if (page !== "home" || requestView) setPage("home");
        firstWeek.open();
        if (at !== site.id) sites.onSwitchSite(at);
      }),
    );
  };
  const openFirstWeekStep = (place: FirstWeekPlace) => {
    const openPage = (next: ShellPage) =>
      openFromHome(next, () => setPage(next));
    const openAssets = () =>
      openFromHome(
        assets.activeAsset
          ? `asset:${assets.activeAsset.id}`
          : `location:${locations.state.selected ?? ""}`,
        () => setPage("assets"),
      );
    const openQueue = (opening: true | "complete") =>
      openFromHome("work_order:", () => {
        setWorkOrdersOpening(opening);
        setPage("work-orders");
      });
    switch (place) {
      case "import":
        return openPage("import");
      case "new_asset":
        openAssets();
        return setAddingAsset(true);
      case "labels": {
        const home = entryKey();
        openAssets();
        const studio = entryKey();
        if (home && studio && home !== studio)
          setHomeSource((source) =>
            source
              ? { ...source, labels: { home, studio, access: visitKey } }
              : source,
          );
        return labelActions.print?.([], "batch");
      }
      case "people":
        return openPage("people");
      case "invite":
        openPage("people");
        return setAddingPerson(true);
      case "pms":
        pms.openList();
        return openPage("pms");
      case "new_pm":
        openPage("pms");
        return pms.openSetup(null);
      case "orders":
        return openQueue(true);
      case "complete_orders":
        return openQueue("complete");
      case "reports":
        return openHomeReport("overview");
    }
  };
  const startAsset = useRef(assets.startCreate);
  startAsset.current = assets.startCreate;
  useEffect(() => {
    if (!addingAsset || page !== "assets" || !assets.editable) return;
    setAddingAsset(false);
    startAsset.current(null);
  }, [addingAsset, page, assets.editable]);
  // A report the first Admin opened, told once it is on the screen.
  const tellReportOpened = useRef<(report: string | null) => void>(() => {});
  tellReportOpened.current = (report) =>
    firstWeek.reportOpened(site.id, report);
  const [reportOpenings] = useState(() =>
    createReportOpenings((report) => tellReportOpened.current(report)),
  );
  const [snapshotOf, setSnapshotOf] = useState<string | null>(null);
  const reportOpening = reportOnScreen(
    settings === "reports" && pms.may.read && firstWeekState.list
      ? {
          page: reportPage?.kind ?? null,
          view: reportView,
          loaded: {
            overview: reportsOverview.backlog !== null,
            backlog: backlog.backlog !== null,
            cost: costReport.shown !== null,
            work: workReport.read !== null,
            "pm-compliance": pmCompliance.report !== null,
          },
          report:
            openReport.kind === "open"
              ? {
                  id: openReport.report.id,
                  ready: openReport.results !== null && !openReport.running,
                }
              : null,
          run:
            openRun.kind === "open" && openRun.run.report_id !== null
              ? {
                  id: openRun.run.report_id,
                  ready: openRun.run.results !== null && !openRun.running,
                }
              : null,
          snapshot:
            snapshotOf === null ? null : { id: snapshotOf, ready: true },
        }
      : null,
  );
  const latestOpening = useRef(reportOpening);
  latestOpening.current = reportOpening;
  const openingKey = reportOpening?.key;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new key is a new opening
  useEffect(() => {
    reportOpenings.show(latestOpening.current);
  }, [reportOpenings, openingKey]);
  const inReports = settings === "reports";
  useEffect(() => {
    if (inReports) return () => reportOpenings.left();
  }, [reportOpenings, inReports]);
  const showsSnapshot = reportPage?.kind === "snapshot";
  useEffect(() => {
    if (showsSnapshot) return () => setSnapshotOf(null);
  }, [showsSnapshot]);
  const openHomeReport = (view: ReportView) =>
    openFromHome("reports", () => {
      setPage("reports");
      setReportView(view);
      compareBacklogNow();
    });
  const openPinReport = (report: PinReport) => {
    switch (report.kind) {
      case "backlog":
        backlog.show(report.view);
        openHomeReport("backlog");
        return;
      case "pm_compliance":
        pmCompliance.openView(report.settings);
        openHomeReport("pm-compliance");
        return;
      case "report":
        openFromHome("reports", () => {
          setPage("reports");
          showSavedReport(report.report_id, null, report.pinned);
        });
    }
  };
  /** A combined order opens in Purchases; any other opens over Home itself. */
  const openHomeReceipt = (id: string, allocated: boolean) => {
    if (allocated)
      openFromHome("purchases", () => openCostPurchaseOrder(id, true));
    else openCostPurchaseOrder(id, false);
  };
  const returnHome = () => {
    if (fromHome?.stamped) history.back();
    else guard(() => leavePage(() => setPage("home")));
  };
  const reportViews = (
    <ReportViews
      view={reportView}
      onView={(view) =>
        guard(() => (view === "cost" ? openCost() : setReportView(view)))
      }
      onHome={fromHome?.opened === "reports" ? returnHome : undefined}
    />
  );
  const openAssetRef = useRef(assets.openAsset);
  openAssetRef.current = assets.openAsset;
  const reopenedRef = useRef(assets.reopened);
  reopenedRef.current = assets.reopened;
  const assetsList =
    assets.view === null ? "loading" : assets.view.ok ? "loaded" : "failed";
  const locationsReady =
    locations.state.siteId === site.id &&
    locations.state.load.kind !== "loading";
  const pendingAssetRow =
    pendingAsset === null ? undefined : assets.tree.get(pendingAsset.id);
  useEffect(() => {
    if (pendingAsset === null) return;
    const step = pendingAssetStep(pendingAsset, {
      siteId: site.id,
      onAssets: page === "assets",
      list: assetsList,
      locationsReady,
      row: pendingAssetRow,
    });
    if (step.kind === "wait") return;
    setPendingAsset(null);
    if (step.kind === "open") openAssetRef.current(step.row);
    // Not there or refused: Assets as it shows a missing record, nothing open.
    else reopenedRef.current();
  }, [
    pendingAsset,
    site.id,
    page,
    assetsList,
    locationsReady,
    pendingAssetRow,
  ]);
  // A record at another site opens once Hum has switched to that site.
  const [pendingRecord, setPendingRecord] = useState<{
    siteId: string;
    target: RecordTarget;
  } | null>(null);
  const openLinkedOrder = ({ id, siteId }: WorkOrderLink) => {
    const mine = session.sites.some((s) => s.id === siteId);
    if (!mine) clearAddress();
    if (!mine || siteId === site.id) {
      openWorkOrder(id);
      return backToWorkReport(id);
    }
    setPendingRecord({ siteId, target: { kind: "work_order", id } });
    sites.onSwitchSite(siteId);
  };
  // A request page belongs to the site it opened at. This runs before a
  // pending record opens, so a request at the new site still opens.
  // Only a real switch closes it: a remount (React's dev double run) must not
  // drop the page an email link just opened.
  const requestSiteRef = useRef(site.id);
  useEffect(() => {
    if (requestSiteRef.current === site.id) return;
    requestSiteRef.current = site.id;
    setTransferOpening(null);
    // An email link may just have opened a report at the new site.
    setReportPlace((was) => (was?.siteId === site.id ? was : null));
    setLibraryAt(null);
    setRequestView(null);
    setPurchaseOrder(null);
  }, [site.id]);
  useEffect(() => {
    if (!pendingRecord || pendingRecord.siteId !== site.id) return;
    setPendingRecord(null);
    openTargetRef.current(pendingRecord.target);
  }, [pendingRecord, site.id]);
  const backToUpgrade = () => {
    if (!fromUpgrade) return;
    if (fromUpgrade.stamped) history.back();
    else
      guard(() =>
        leavePage(() => {
          const screen = screenOf(fromUpgrade.source);
          if (screen?.kind === "work_order") replayWorkOrder(screen.id);
          else setPage(fromUpgrade.page);
          restoreUpgrade(fromUpgrade);
        }),
      );
  };
  const openNotification = (
    row: NotificationView,
    from?: ShellPage | "email",
  ) => {
    if (from) requestFromRef.current = from;
    const target = recordTarget(row);
    if (
      (target.kind === "part_stock_alert" ||
        target.kind === "purchase_suggestion") &&
      target.siteId
    )
      stockAlertOrigin.current = {
        page,
        siteId: target.siteId,
        notificationId: row.id,
        panel: panelOpen,
      };
    notifications.markRead(row);
    setPanelOpen(false);
    const elsewhere =
      row.site_id !== null &&
      row.site_id !== site.id &&
      session.sites.some((s) => s.id === row.site_id)
        ? row.site_id
        : null;
    guard(() =>
      leavePage(() => {
        if (
          row.kind === "approval_upgrade_summary" &&
          target.kind === "work_order" &&
          row.site_id === site.id &&
          notificationsShown
        ) {
          const source = activityHistory.shows;
          const stamped = activityHistory.openedScreens(
            source,
            `work_order:${target.id}`,
            page === "work-orders" && orderShown && !requestView
              ? {
                  source: workOrderAddress(site.id, orderShown),
                  destination: workOrderAddress(site.id, target.id),
                }
              : undefined,
          );
          replayWorkOrder(target.id);
          setUpgradeOrigin({
            visit: visitKey,
            page,
            source,
            stamped,
            panel: notificationsShown === "panel",
            notificationId: row.id,
            orderId: target.id,
          });
        } else if (elsewhere === null) openTarget(target);
        else {
          setPendingRecord({ siteId: elsewhere, target });
          sites.onSwitchSite(elsewhere);
        }
      }),
    );
  };
  const openWaiting = (key: WaitingView["key"]) => {
    setPanelOpen(false);
    guard(() =>
      leavePage(() => {
        if (key === "conflicts") openInbox(null);
        else if (key === "approvals") openApprovals(null);
        else {
          setRequestsOpening(true);
          setPage("work-orders");
        }
      }),
    );
  };
  const openNotificationsPage = () => {
    setPanelOpen(false);
    if (page === "notifications" && !requestView && !purchaseOrder) return;
    guard(() =>
      leavePage(() => {
        if (page === "notifications") setPage("notifications");
        else if (page !== "notification-settings") setNotificationsBack(page);
        else if (notificationSettingsBack !== "notifications")
          setNotificationsBack(notificationSettingsBack);
        setPage("notifications");
      }),
    );
  };
  const openNotificationSettings = () => {
    setPanelOpen(false);
    if (page === "notification-settings") return;
    guard(() =>
      leavePage(() => {
        setNotificationSettingsBack(page);
        setPage("notification-settings");
      }),
    );
  };
  const goTo = (next: ShellPage) => {
    // PMs again from PMs goes back to the list, as the crumb does.
    if (next === "pms" && page === "pms" && !requestView)
      guard(() => pms.openList());
    else if (next === "reports" && page !== "reports")
      guard(() =>
        leavePage(() => {
          setPage("reports");
          compareBacklogNow();
        }),
      );
    else if (
      next !== page ||
      requestView ||
      purchaseOrder ||
      shouldResetPurchasesOnNav(page, next, stockAlertUnavailable)
    )
      guard(() => leavePage(() => setPage(next)));
  };
  const [workOrdersOpening, setWorkOrdersOpening] =
    useState<WorkOrdersOpening>(false);
  const clearWorkOrdersOpening = useCallback(
    () => setWorkOrdersOpening(false),
    [],
  );
  const openBoard = (board: Exclude<WorkOrdersOpening, false>) =>
    guard(() =>
      leavePage(() => {
        setWorkOrdersOpening(board);
        if (page !== "work-orders" || requestView) setPage("work-orders");
      }),
    );
  /** What is true now, in the place that already lists it. */
  const openWorkNow = (what: WorkNowKind | "plan") => {
    const { filters } = workReport.place;
    if (what !== "backlog") {
      activityHistory.openedScreens("work-report", "work_order:");
      return openBoard(
        what === "plan" ? "week" : workNowQueue(what, filters, workChoices),
      );
    }
    guard(() => {
      activityHistory.openedScreens("work-report", "reports");
      backlog.show({ ...openingBacklogView, filters });
      setReportView("backlog");
    });
  };
  // Each command runs the entry it names in DESIGN.md › Command menu.
  const commandRuns: Record<CommandId, () => void> = {
    "work-orders": () => openBoard(true),
    "request-triage": () =>
      guard(() =>
        leavePage(() => {
          setRequestsOpening(true);
          setPage("work-orders");
        }),
      ),
    assets: () => goTo("assets"),
    "planner-week": () => openBoard("week"),
    pms: () => goTo("pms"),
    parts: () => goTo("parts"),
    purchases: () => goTo("purchases"),
    reports: () => goTo("reports"),
    notifications: openNotificationsPage,
    "conflict-inbox": () => guard(() => leavePage(() => openInbox(null))),
    "notification-settings": openNotificationSettings,
  };
  const homeDestinations = webHomeDestinations({
    session,
    online: sites.online,
    gates: commandGates,
    runs: commandRuns,
    openBoard,
    settings: settingsLinks,
    unread: notifications.unread,
  });
  const openHomeApproval = ({ kind, id, request_id }: SiteApproval) => {
    if (kind === "allocation") {
      openCostPurchaseOrder(id, true);
      return;
    }
    setPage("purchases");
    setPurchaseInitial({ siteId: site.id, id: request_id ?? id });
  };
  const closeCommandMenu = () => {
    const opener = commandMenu?.opener ?? null;
    setCommandMenu(null);
    requestAnimationFrame(() => returnTarget(opener, pageHeading)?.focus());
  };
  // Focus goes back to what had it first, so an unsaved-changes dialog
  // returns there on Stay; then the destination's own focus, or its heading.
  const runCommand = (id: CommandId) => {
    const opener = commandMenu?.opener ?? null;
    const run = commandRuns[id];
    setCommandMenu(null);
    requestAnimationFrame(() => {
      const back = returnTarget(opener, pageHeading);
      back?.focus();
      setLanding(back);
      run();
    });
  };
  useEffect(() => {
    if (!landing || leaving || draftLeaving) return;
    const frame = requestAnimationFrame(() => {
      const active = document.activeElement;
      if (
        !active ||
        active === document.body ||
        !active.isConnected ||
        active === landing
      )
        pageHeading()?.focus();
      setLanding(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [landing, leaving, draftLeaving]);
  // A menu opened at one site never runs at another.
  useEffect(() => setCommandMenu(null), [site.id]);
  // An email's link (#413, rule 8) opens its notification or the settings
  // once, after sign-in; then the address is plain again.
  const emailLinkRef = useRef(emailLink(window.location.search));
  const openNotificationRef = useRef(openNotification);
  openNotificationRef.current = openNotification;
  const openNotificationsPageRef = useRef(openNotificationsPage);
  openNotificationsPageRef.current = openNotificationsPage;
  const openNotificationSettingsRef = useRef(
    mayNotificationSettings ? openNotificationSettings : null,
  );
  openNotificationSettingsRef.current = mayNotificationSettings
    ? openNotificationSettings
    : null;
  const openFullExportRef = useRef(mayFullExport ? openFullExport : null);
  openFullExportRef.current = mayFullExport ? openFullExport : null;
  const landReport = (landing: ReportLanding) => {
    if (landing.kind === "stay") {
      notify(landing.message);
      return;
    }
    guard(() =>
      leavePage(() => {
        setPage("reports");
        setPendingReport({ siteId: landing.siteId, id: landing.id });
        if (landing.siteId !== site.id) sites.onSwitchSite(landing.siteId);
      }),
    );
  };
  const landReportRef = useRef(landReport);
  landReportRef.current = landReport;
  const openReportLink = async (
    link: Extract<EmailLink, { kind: "report" }>,
  ) => {
    const startedAt = placeNow.current;
    const { open } = createReportBuilderApi();
    const landing = await reportLanding(link, session.sites, open);
    if (placeNow.current === startedAt) landReportRef.current(landing);
  };
  const openReportLinkRef = useRef(openReportLink);
  openReportLinkRef.current = openReportLink;
  const notificationsApi = notificationsProp?.api;
  // A request's email link keeps its mention for the page (#706), which looks
  // the notification up itself, so Try again and a reconnect repeat the open.
  const emailCommentRef = useRef<string | null>(null);
  useEffect(() => {
    const link = emailLinkRef.current;
    if (!link) return;
    emailLinkRef.current = null;
    window.history.replaceState(null, "", "/");
    if (link.kind === "notification-settings") {
      openNotificationSettingsRef.current?.();
      return;
    }
    if (link.kind === "full-export") {
      openFullExportRef.current?.();
      return;
    }
    if (link.kind === "report") {
      void openReportLinkRef.current(link);
      return;
    }
    if (link.request && notificationsApi) {
      emailCommentRef.current = link.request.commentId;
      setRequestView({
        key: Date.now(),
        open: { kind: "email", notificationId: link.id },
        from: "email",
      });
      return;
    }
    notificationsApi?.get(link.id).then((result) => {
      if (result.ok) openNotificationRef.current(result.value);
      else if (result.error.error === "not_found")
        openNotificationsPageRef.current();
    });
  }, [notificationsApi]);
  // A work order's address opens it once, and stays while it shows (#1470).
  const orderLinkRef = useRef(
    emailLink(window.location.search)
      ? null
      : workOrderLink(window.location.search),
  );
  const openLinkedOrderRef = useRef(openLinkedOrder);
  openLinkedOrderRef.current = openLinkedOrder;
  useEffect(() => {
    const link = orderLinkRef.current;
    orderLinkRef.current = null;
    if (link) openLinkedOrderRef.current(link);
  }, []);
  const pressBell = () => {
    if (fromUpgrade && !panelOpen) return backToUpgrade();
    if (nav === "bar" || page === "notifications") openNotificationsPage();
    else setPanelOpen((open) => !open);
  };

  const selectedPlace = locations.state.selected;
  const activeAssetId = assets.activeAsset?.id;
  // biome-ignore lint/correctness/useExhaustiveDependencies: opening a place or an asset leaves the flag list.
  useEffect(() => setFlagList(null), [selectedPlace, activeAssetId, site.id]);
  const flagPlaces = useMemo<FlagPlace[]>(
    () =>
      load.kind === "loaded"
        ? load.rows.map((row) => ({
            id: row.id,
            name: row.name,
            code: row.code,
            parent_id: row.parent_id,
            path: load.tree
              .path(row.id)
              .map((a) => a.name)
              .join(" › "),
          }))
        : [],
    [load],
  );
  const flagSite: FlagSite = {
    siteName: site.name,
    personId: assetTypes.identity.personId,
    timeZone: site.time_zone,
    online: sites.online,
    places: flagPlaces,
    assets: assets.rows,
    catalog: assets.catalog,
    notify,
    onOpenAsset: (id) => {
      const row = assets.tree.get(id);
      if (!row) return;
      setFlagList(null);
      assets.openAsset(row);
    },
  };
  /** An asset's flag, opened in the list it belongs to for this person. */
  const openFlag = (flag: Flag) => {
    if (!flags.show(flag)) return;
    setFlagList(flagListFor(flag, assetTypes.identity.personId));
    if (compact) closeTray();
  };
  const raiseFlag = (start: {
    location_id: string | null;
    near_asset_id: string | null;
    name?: string;
  }) =>
    flags.dispatch({
      type: "dialog",
      dialog: {
        kind: "raise",
        start: {
          location_id: start.location_id ?? flagPlaces[0]?.id ?? null,
          near_asset_id: start.near_asset_id,
          name: start.name ?? "",
        },
      },
    });
  const flagsApi = flagsProp?.api;
  /** One flag by id; its list when Hum can't find it, if a list is given. */
  const openFlagById = (id: string, list: "handle" | "yours" | null) => {
    const flag =
      flags.state.load.kind === "loaded" && flags.state.key === flags.scope
        ? flags.state.load.view.flags.find((row) => row.id === id)
        : undefined;
    const show = (found: Flag) => {
      setPage("assets");
      openFlag(found);
    };
    const showList = () => {
      if (list === null) return;
      setPage("assets");
      openFlagList(list);
    };
    if (flag) show(flag);
    else if (flagsApi && sites.online) {
      const startedAt = placeNow.current;
      void flagsApi.list(site.id).then((result) => {
        if (placeNow.current !== startedAt) return;
        const found = result.ok
          ? result.value.flags.find((row) => row.id === id)
          : undefined;
        if (found) show(found);
        else showList();
      });
    } else showList();
  };
  const openDeliveryLogRecord = ({ kind, id }: DeliveryRecordTarget) => {
    if (kind === "equipment_flag") openFlagById(id, null);
    else if (kind === "report") landReport({ kind, siteId: site.id, id });
    else if (kind !== "request") openTarget({ kind, id });
    else if (workOrders?.triage && mayHere(session, "triageRequests"))
      openTarget({ kind, id });
  };
  const flagPersonId = assetTypes.identity.personId;
  // One loader per asset and flags scope, so a re-render doesn't ask again
  // and a site switch or role change asks again in the new scope.
  const loadAssetFlags = useMemo(
    () =>
      activeAssetId
        ? (onLoaded: (view: AssetFlagsView) => void) => {
            let live = true;
            const scope = {
              personId: flagPersonId,
              siteId: site.id,
              may: { flag: mayFlag, handle: mayHandleFlags },
            };
            void flagsApi?.forAsset(activeAssetId).then((result) => {
              if (live && result.ok)
                onLoaded(assetFlagsFor(result.value, scope));
            });
            return () => {
              live = false;
            };
          }
        : null,
    [flagsApi, activeAssetId, flagPersonId, site.id, mayFlag, mayHandleFlags],
  );
  const railless =
    flagList === null &&
    (assets.replayLoad === "failed" ||
      Boolean(assets.form) ||
      (load.kind === "loaded" &&
        (load.rows.length === 0 ||
          (locations.state.selected === null &&
            !assets.activeAsset &&
            (assets.view === null || assets.rows.length > 0)))));
  const [openPartId, setOpenPartId] = useState<string | null>(null);
  const [partOrigin, setPartOrigin] = useState<SparePartOrigin | null>(null);
  const [restoreSparePart, setRestoreSparePart] = useState<{
    targetId: string;
    partId: string;
    scrollTop: number;
  } | null>(null);
  const activePartOrigin = originForSite(partOrigin, site.id);
  useEffect(() => {
    if (partOrigin && partOrigin.siteId !== site.id) {
      setPartOrigin(null);
      setRestoreSparePart(null);
      setOpenPartId(null);
    }
  }, [partOrigin, site.id]);
  const openPartFromLabel = useCallback(
    (partId: string) => {
      setPartOrigin(null);
      setOpenPartId(partId);
      setPage("parts");
    },
    [setPage],
  );
  const openPartFromAsset = useCallback(
    (asset: { id: string; name: string }, partId: string) => {
      const scroller = document.querySelector<HTMLElement>(
        ".is-compact .shell-sheet, .loc-body",
      );
      setPartOrigin({
        kind: "asset",
        siteId: site.id,
        assetId: asset.id,
        assetName: asset.name,
        partId,
        scrollTop: scroller?.scrollTop ?? window.scrollY,
      });
      setOpenPartId(partId);
      setPage("parts");
    },
    [site.id, setPage],
  );
  const openPartFromType = useCallback(
    (type: { id: string; name: string }, partId: string) => {
      const scroller = document.querySelector<HTMLElement>(
        ".is-compact .at-sheet, .at-body",
      );
      setPartOrigin({
        kind: "asset_type",
        siteId: site.id,
        assetTypeId: type.id,
        assetTypeName: type.name,
        partId,
        scrollTop: scroller?.scrollTop ?? window.scrollY,
      });
      setOpenPartId(partId);
      setPage("parts");
    },
    [site.id, setPage],
  );
  const returnFromPart = useCallback(() => {
    const origin = originForSite(partOrigin, site.id);
    if (!origin) return;
    setPartOrigin(null);
    if (origin.kind === "asset") {
      setRestoreSparePart({
        targetId: origin.assetId,
        partId: origin.partId,
        scrollTop: origin.scrollTop,
      });
      const row = assets.tree.get(origin.assetId);
      setPage("assets");
      if (row) assets.openAsset(row);
      requestAnimationFrame(() => {
        const scroller = document.querySelector<HTMLElement>(
          ".is-compact .shell-sheet, .loc-body",
        );
        if (scroller) scroller.scrollTop = origin.scrollTop;
      });
    } else {
      setRestoreSparePart({
        targetId: origin.assetTypeId,
        partId: origin.partId,
        scrollTop: origin.scrollTop,
      });
      setOpenType(origin.assetTypeId);
      setPage("asset-types");
      requestAnimationFrame(() => {
        const scroller = document.querySelector<HTMLElement>(
          ".is-compact .at-sheet, .at-body",
        );
        if (scroller) scroller.scrollTop = origin.scrollTop;
      });
    }
  }, [partOrigin, site.id, assets, setPage]);
  const labelActions = useLabels({
    labels,
    session,
    siteId: site.id,
    online: sites.online,
    locations,
    assets,
    locationsApi,
    assetsApi,
    notify,
    onSignedOut: sites.onSitesChanged,
    onSwitchSite: sites.onSwitchSite,
    onOpenPart: openPartFromLabel,
  });
  const loadQrRequests = useCallback(
    async (kind: LabelKind, id: string) => {
      const [codes, listed] = await Promise.all([
        requestLinksApi.codes(site.id),
        sites.api.list(),
      ]);
      const code = codes.ok
        ? codes.value.find((c) => c.kind === kind && c.id === id)
        : undefined;
      const here = listed.ok
        ? listed.value.sites.find((s) => s.id === site.id)
        : undefined;
      if (!code || !here) return null;
      return {
        kind: "loaded" as const,
        paused: code.paused,
        signInRequired: here.requests.request_sign_in_required,
      };
    },
    [requestLinksApi, sites.api, site.id],
  );
  const qrCard = (record: LabelRecord | null) =>
    labels && record ? (
      <QrCard
        record={record}
        requests={
          onRequestLinks
            ? { load: loadQrRequests, onOpen: onRequestLinks }
            : undefined
        }
        onPrint={
          labelActions.print
            ? () => labelActions.print?.([record], "single")
            : undefined
        }
      />
    ) : null;
  const selectedLocation =
    load.kind === "loaded" && locations.state.selected !== null
      ? load.tree.get(locations.state.selected)
      : undefined;

  const timeSheetExports = useTimeSheetExport({
    scope: scopeKey(assetTypes.identity, site.id),
    siteId: site.id,
    enabled: mayLabour,
    online: sites.online,
    onPage: settings === "labour",
    notify,
    clearExportToast,
    onAccessChange: sites.onSitesChanged,
  });

  const auditApi = audit?.api;
  const auditScope = trailScope(assetTypes.identity, site.id, mayPeople);
  // Mounted here so a ready export's toast reaches the person anywhere in Hum.
  const auditExports = useAuditExport({
    api: auditApi,
    store: assetTypes.store,
    scope: auditScope,
    siteId: site.id,
    enabled: mayTrail,
    online: sites.online,
    notify,
    onSignedOut: sites.onSitesChanged,
    onRefused: sites.onSitesChanged,
  });
  const hasRequestView = !!workOrders?.triage;
  const pageNow = useRef(page);
  pageNow.current = page;
  const auditContext = useMemo<AuditContextValue | null>(
    () =>
      auditApi
        ? {
            api: auditApi,
            session,
            scope: auditScope,
            siteId: site.id,
            timeZone: site.time_zone,
            online: sites.online,
            onSignedOut: sites.onSitesChanged,
            onOpenTrail: mayTrail
              ? (record) => guard(() => openTrail(record))
              : undefined,
            // Always the read-only view, Planners included: every way in is
            // a decided request, and Triage is for waiting ones (#764).
            onOpenRequest: hasRequestView
              ? (way: RequestWayIn, place?: ActivityPlace) =>
                  guard(() => {
                    openedFromActivity(way, place);
                    setRequestView({
                      key: Date.now(),
                      open: {
                        kind: "request",
                        requestId: way.requestId,
                        commentId: null,
                      },
                      from: pageNow.current,
                      source: way.source,
                      label: way.source.label,
                      ...(place
                        ? { arrival: { kind: "heading" } as const }
                        : {}),
                    });
                  })
              : undefined,
            onOpenRule: automation.builds
              ? (rule, from) =>
                  guard(() => {
                    if (from)
                      openedScreens(
                        `${from.source.table}:${from.source.recordId}`,
                        `automation_rule:${rule}`,
                        undefined,
                        from,
                      );
                    openAutomationRules(rule);
                    setLanding(document.body);
                  })
              : undefined,
            returning: activityHistory.returning,
            onReturned: activityHistory.returned,
          }
        : null,
    [
      guard,
      openedFromActivity,
      openedScreens,
      activityHistory.returning,
      activityHistory.returned,
      hasRequestView,
      auditApi,
      session,
      auditScope,
      site.id,
      site.time_zone,
      sites.online,
      sites.onSitesChanged,
      mayTrail,
      openTrail,
      automation.builds,
      openAutomationRules,
    ],
  );

  /** An entry's record, opened where it lives; undefined when this person can't. */
  const openRecord = (entry: AuditEntryView): (() => void) | undefined => {
    switch (entry.table) {
      case "asset": {
        const row = assets.tree.get(entry.recordId);
        return row
          ? () => {
              setPage("assets");
              assets.openAsset(row);
            }
          : undefined;
      }
      case "location":
        return load.kind === "loaded" &&
          load.rows.some((r) => r.id === entry.recordId)
          ? () => {
              setPage("assets");
              assets.openLocation(entry.recordId);
            }
          : undefined;
      case "asset_type":
        return () => {
          setPage("asset-types");
          setOpenType(entry.recordId);
        };
      case "person":
        return mayPeople
          ? () => {
              setPage("people");
              setOpenPerson(entry.recordId);
            }
          : undefined;
      case "site":
        return managesSites(session) ? () => setPage("sites") : undefined;
      case "work_order":
        return workOrders ? () => openWorkOrder(entry.recordId) : undefined;
      default:
        return undefined;
    }
  };

  const compact = layout === "compact";
  const inSheet = railSlot(layout) === "in-sheet";
  const restrictedAssets =
    settings === "assets" && !mayHere(session, "readSiteRecords");
  const assetRecord =
    settings === "assets" &&
    !flagList &&
    !!assets.activeAsset &&
    !meters.selected &&
    !assets.form;
  const meterRecord =
    settings === "assets" &&
    !flagList &&
    !!assets.activeAsset &&
    !!meters.selected &&
    !assets.form;
  // An open record holds its own side column, so the tree opens over it.
  const recordOpen = assetRecord || meterRecord;
  const treeDrawer = compact || recordOpen;
  const drawerOpen = treeDrawer && trayOpen;

  // Ask Hum (M5): one conversation for the shell, about the page on screen.
  // The development preview has no work orders, so it never asks.
  const askPage = purchaseOrder?.siteId === site.id ? "purchases" : settings;
  const askAssetId =
    askPage === "assets" && assetRecord
      ? (assets.activeAsset?.id ?? null)
      : null;
  const mayDraft =
    workOrders !== undefined && mayHere(session, "planWorkOrders");
  const [importAsk, setImportAsk] = useState<ImportAskSlot | null>(null);
  const backlogForAsk = askBacklogView(
    backlog.view,
    backlog.backlog?.orders ?? [],
  );
  const ask = useAskHum({
    session,
    personId: assetTypes.identity.personId,
    enabled: workOrders !== undefined && pms.may.read,
    online: sites.online,
    place: askPlace({
      page: askPage,
      board: boardShown,
      reportView: reportPage
        ? JSON.stringify([
            reportPage.kind,
            reportPage.kind === "snapshot"
              ? reportPage.id
              : reportPage.kind === "report" && openReport.kind === "open"
                ? openReport.report.id
                : reportPage.kind === "run" && openRun.kind === "open"
                  ? openRun.run.id
                  : null,
          ])
        : reportView,
      orderId: orderShown,
      assetId: askAssetId,
    }),
    context: askContext({
      page: askPage,
      board: boardShown,
      orderId: orderShown,
      assetId: askAssetId,
      backlog:
        reportView === "backlog" && !reportPage
          ? askBacklogScope(backlogForAsk, backlogAskDates(backlogChange))
          : null,
    }),
    onSignedOut: sites.onSitesChanged,
  });
  const review = standingReview(askReview, ask.talk, mayDraft);
  if (askReview && !review) setAskReview(null);
  /** Opens a job from the panel, with the way back the page's own rows give. */
  const showAskedOrder = (orderId: string) => {
    if (askPage === "work-orders" && orderShown === orderId)
      setWorkOrderOpening(orderId);
    else if (askPage === "home") openHomeOrder(orderId);
    else if (
      askPage === "reports" &&
      !reportPage &&
      reportView === "overview" &&
      openOverviewOrder
    )
      openOverviewOrder(orderId);
    else if (
      askPage === "reports" &&
      reportPage &&
      reportPage.kind !== "builder"
    )
      openPlaceOrder(orderId, reportPage);
    else if (
      askPage === "reports" &&
      !reportPage &&
      reportView === "backlog" &&
      openBacklogOrder
    )
      openBacklogOrder(orderId);
    else if (askAssetId) {
      const stamped = activityHistory.openedScreens(
        `asset:${askAssetId}`,
        `work_order:${orderId}`,
      );
      openWorkOrder(orderId);
      setAssetWorkSource({
        assetId: askAssetId,
        orderId,
        direct: false,
        offset: 0,
        siteId: site.id,
        stamped,
      });
    } else openWorkOrder(orderId);
  };
  const showAsked = ({ orderId, review: next, source }: Asked) => {
    if (source) {
      const kind = source.kind === "pms_off" ? "pm" : "asset";
      if (askPage === "home") openFirstWeekSource(kind, source.id);
      else if (kind === "pm") openPm(source.id);
      else reopenAsset(source.id);
      return;
    }
    showAskedOrder(orderId);
    if (next) setAskReview(next);
  };
  const askNow = { talk: ask.talk, online: sites.online, mayDraft };
  if (
    askLeaving &&
    !mayOpenAsked(askLeaving.asked, { ...askNow, online: true })
  )
    setAskLeaving(null);
  const refuseAsked = (asked: Asked) => {
    const why = askedRefusal(asked, askNow);
    if (why) notify(why);
  };
  const resumeAsked = (intro: string, asked: Asked) =>
    askPrompt.leave(intro, asked, () => askRunsRef.current);
  /** The report already saved or asked, so only access is checked again. */
  const showAskedAfterReport = async (asked: Asked) => {
    const stands = await askedStillStands(asked, () => askRunsRef.current.now);
    if (!reportLeaveGuard.current) return;
    if (stands) askRunsRef.current.show(asked);
    else askRunsRef.current.refuse(asked);
  };
  const showAskedSafely = (asked: Asked, held: boolean) => {
    const stays =
      !asked.source &&
      asked.review === null &&
      askPage === "work-orders" &&
      orderShown === asked.orderId;
    const draft = stays ? null : unsavedDraft();
    if (draft)
      setAskLeaving({ intro: draftLeaveIntro(draft), asked, checking: false });
    else if (held && reportLeaveGuard.current) void showAskedAfterReport(asked);
    else if (held)
      void resumeAsked(
        isLeaveGuarded(page)
          ? leaveIntro(page, site.name)
          : requestLinksCopy.leaveBody,
        asked,
      );
    else showAsked(asked);
  };
  const openAsked = (asked: Asked): void => {
    if (!mayOpenAsked(asked, askNow)) {
      refuseAsked(asked);
      return;
    }
    // Typing on the open job: its own check asks, unless the job stays open.
    if (orderDraft()) {
      askRunsRef.current.safely(asked, false);
      return;
    }
    let heldByPrompt = false;
    guard(() =>
      leavePage(() => askRunsRef.current.safely(asked, heldByPrompt)),
    );
    heldByPrompt = true;
  };
  // The panel checks access again before either runs, and the page or its
  // unsaved edits can change meanwhile, so it always runs the latest.
  const askRuns = {
    now: askNow,
    show: showAsked,
    safely: showAskedSafely,
    refuse: refuseAsked,
    openSource: (id: string, kind: FirstWeekQuestion) =>
      openAsked({
        talk: ask.talk,
        orderId: null,
        review: null,
        source: { kind, id },
      }),
    openOrder: (orderId: string) =>
      openAsked({ talk: ask.talk, orderId, review: null }),
    reviewDraft: (next: AskReview) =>
      openAsked({
        talk: next.talk,
        orderId: next.draft.source.id,
        review: next,
      }),
  };
  const askRunsRef = useRef(askRuns);
  askRunsRef.current = askRuns;

  const closeTray = useCallback(() => {
    setTrayOpen(false);
    triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (drawerOpen) filterRef.current?.focus();
  }, [drawerOpen]);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (isCommandShortcut(e)) {
        e.preventDefault();
        // A dialog or menu that holds focus keeps the shortcut.
        if (heldByWorkflow(document)) return;
        const opener = document.activeElement;
        setCommandMenu({
          opener:
            opener instanceof HTMLElement && opener !== document.body
              ? opener
              : null,
          trigger: null,
        });
        return;
      }
      const target = e.target instanceof HTMLElement ? e.target : null;
      if (!e.metaKey && !e.ctrlKey && isFilterShortcut(e.key, target)) {
        e.preventDefault();
        if (layoutFor(window.innerWidth) === "compact" || drawerRef.current)
          setTrayOpen(true);
        filterRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const onDrawerKey = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      closeTray();
      return;
    }
    if (e.key !== "Tab" || !drawerRef.current) return;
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

  const treeLabel = assets.replayLoad
    ? copy.assets
    : assetsCopy.treeLabel(site.name);
  const tray = (
    <Tray
      locations={locations}
      assets={assets}
      filterRef={filterRef}
      siteName={site.name}
      onClose={treeDrawer ? closeTray : undefined}
      onOpened={() => {
        meters.closeMeter();
        if (treeDrawer) closeTray();
      }}
      labelSelection={labelActions.selection}
      top={
        flags.enabled ? (
          <FlagsEntry flags={flags} open={flagList} onOpen={openFlagList} />
        ) : null
      }
      noHits={
        mayFlag
          ? (query) => (
              <div className="flg-offer">
                <p className="hum-type-body tray-empty-hint">
                  {roleMayEdit
                    ? flagsCopy.noHitsOfferHandler
                    : flagsCopy.noHitsOffer}
                </p>
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  onClick={() =>
                    raiseFlag({
                      location_id: locations.state.selected,
                      near_asset_id: null,
                      name: query,
                    })
                  }
                >
                  {flagsCopy.flagQuery(query)}
                </button>
              </div>
            )
          : undefined
      }
    />
  );
  const rail = flagList ? (
    <FlagRail flags={flags} site={flagSite} />
  ) : railless ? null : meters.selected && meterAsset ? (
    <MeterRail
      key={meters.selected.id}
      asset={meterAsset}
      meters={meters}
      timeZone={site.time_zone}
    />
  ) : assets.activeAsset ? (
    <AssetRail
      asset={assets.activeAsset}
      assets={assets}
      siteName={site.name}
      meters={
        meters.list.saved ? (
          <MeterSummaryLine rows={meters.list.saved.value} />
        ) : null
      }
      flags={
        flagsApi && loadAssetFlags ? (
          <AssetFlagsCard
            key={`${flags.scope}/${assets.activeAsset.id}`}
            load={loadAssetFlags}
            timeZone={site.time_zone}
            onOpenFlag={openFlag}
          />
        ) : null
      }
      qrCard={qrCard({
        kind: "asset",
        id: assets.activeAsset.id,
        name: assets.activeAsset.name,
        code: assets.activeAsset.code,
      })}
    />
  ) : (
    <Rail
      assets={assets}
      state={locations.state}
      loading={assets.rechecking}
      siteName={site.name}
      siteCode={site.code}
      assetCount={
        !assets.view?.ok
          ? null
          : locations.state.selected === null
            ? assets.rows.length
            : assets.tree.countIn(locations.state.selected)
      }
      qrCard={qrCard(
        selectedLocation
          ? {
              kind: "location",
              id: selectedLocation.id,
              name: selectedLocation.name,
              code: selectedLocation.code,
            }
          : null,
      )}
    />
  );

  // A late refusal names a record. Keep it in the visit that sent the choice,
  // without displacing another viewer's toast. Machine feeds' messages too.
  const proposalVisit = useMemo(() => ({ access: visitKey }), [visitKey]);
  const currentVisit = useRef(proposalVisit);
  currentVisit.current = proposalVisit;
  const machineFeedNotices = useMemo(
    () => visitNotices(proposalVisit, () => currentVisit.current, say),
    [proposalVisit, say],
  );
  const notifyStaleProposal = useMemo(
    () =>
      proposalFeedback((id, text, order) => {
        if (currentVisit.current !== proposalVisit) return;
        const { access } = proposalVisit;
        const waits = keepsToasts.current;
        setToasts((line) =>
          retellToast(
            line,
            (each) => each.staleProposal === id && each.access === access,
            (each) => staleProposalToast(each, access, id, text, order),
            waits,
          ),
        );
      }),
    [proposalVisit],
  );
  const proposalsApi = mayReadProposals(session)
    ? workOrders?.proposals
    : undefined;
  const openConflictRecord = (table: string, id: string) => {
    if (table === "work_order" || table === "request" || table === "document") {
      openTarget({ kind: table, id });
      return;
    }
    setPage("assets");
    if (table === "asset") {
      const row = assets.tree.get(id);
      if (row) assets.openAsset(row);
      // One an agent's proposal just made is not in the loaded list (#575).
      else reopenAsset(id);
    } else assets.openLocation(id);
  };
  const recordProposals = (
    api: AgentProposalsApi,
    target: ProposalTarget,
    recordId: string,
    record: unknown,
    code: string,
    onChanged: () => void,
  ) => (
    <RecordProposals
      key={`proposals:${recordId}`}
      api={api}
      target={target}
      recordId={recordId}
      record={record}
      code={code}
      timeZone={site.time_zone}
      online={sites.online}
      options={null}
      notify={notify}
      onChanged={onChanged}
      onCountsChanged={notifications.reloadCounts}
      onOpenSource={(source) => openConflictRecord(source.kind, source.id)}
      canOpen={(s) => s.kind === "work_order" || s.kind === "asset"}
    />
  );

  const statusBar = (
    <StatusBar
      sync={
        reviewCount > 0 ? { kind: "needs_review", count: reviewCount } : sync
      }
      onReview={
        mayInbox
          ? () => guard(() => leavePage(() => openInbox(null)))
          : undefined
      }
      online={sites.online}
      siteName={site.name}
      siteId={site.id}
      personName={session.person.name}
      schedule={mayCrews ? scheduleApi : undefined}
      layout={layout}
      narrow={nav === "bar"}
      commandRef={commandRef}
      onCommand={() =>
        setCommandMenu({
          opener: commandRef.current,
          trigger: commandRef.current,
        })
      }
      ask={<AskHumTrigger ask={ask} instead={importAsk} />}
    />
  );

  const mailTrayRow = useMemo(
    () =>
      mayMail
        ? {
            meta: mailTray?.siteId === site.id ? mailTray.meta : null,
            onOpen: () => guard(() => setPage("mail-service")),
          }
        : null,
    [mayMail, mailTray, site.id, guard, setPage],
  );
  const importTrayRow = useMemo(
    () => (mayImport ? { onOpen: () => guard(() => setPage("import")) } : null),
    [mayImport, guard, setPage],
  );
  const linesToFinish = toFinish(restored.list);
  const fullExportTrayRow = useMemo(
    () =>
      mayFullExport
        ? {
            toFinish: linesToFinish,
            onOpen: () => guard(() => leavePage(() => setPage("full-export"))),
          }
        : null,
    [mayFullExport, linesToFinish, guard, leavePage, setPage],
  );
  const webhooksTrayRow = useMemo(
    () =>
      mayWebhooks ? { onOpen: () => guard(() => setPage("webhooks")) } : null,
    [mayWebhooks, guard, setPage],
  );
  const machineFeedsTrayRow = useMemo(
    () =>
      mayMachineFeeds
        ? { onOpen: () => guard(() => setPage("machine-feeds")) }
        : null,
    [mayMachineFeeds, guard, setPage],
  );
  const agentsTrayRow = useMemo(
    () =>
      mayPeople
        ? {
            onOpen: () =>
              guard(() => {
                setPage("people");
                setPeopleKind("agents");
              }),
          }
        : null,
    [mayPeople, guard, setPage],
  );

  return (
    <AuditContext.Provider value={auditContext}>
      <ShellContexts
        account={{ session, email, organisation: sites.organisation }}
        review={reviewContext}
        mailTray={mailTrayRow}
        webhooksTray={webhooksTrayRow}
        machineFeedsTray={machineFeedsTrayRow}
        agentsTray={agentsTrayRow}
        importTray={importTrayRow}
        fullExportTray={fullExportTrayRow}
      >
        <div
          className={`shell is-${layout}${nav === "bar" ? " is-narrow" : ""}${sheet ? " has-touch-targets" : ""}${entering ? " is-entering" : ""}${settings === "people" || settings === "audit" || settings === "ai" || settings === "priority" || settings === "hold-reasons" || settings === "close-out" || settings === "request-links" || settings === "mail-service" || settings === "import" || settings === "full-export" || settings === "webhooks" || settings === "machine-feeds" || settings === "crews" || settings === "labour" || settings === "purchase-approval-settings" || settings === "approval-rules" || settings === "automation-rules" ? " has-no-rail" : ""}${settings === "assets" && railless ? " is-railless" : ""}`}
        >
          <Dock
            session={session}
            organisation={sites.organisation}
            email={email}
            page={requestView ? "request" : page}
            nav={nav}
            notify={notify}
            onPage={goTo}
            onCommands={(opener) => setCommandMenu({ opener, trigger: opener })}
            workShortcuts={
              commands.some((c) => c.id === "work-orders")
                ? [
                    ...commands
                      .filter(
                        (c) =>
                          c.id === "work-orders" ||
                          c.id === "request-triage" ||
                          c.id === "planner-week",
                      )
                      .map((c) => ({
                        id: c.id,
                        label: c.label,
                        icon: c.icon,
                        go: commandRuns[c.id],
                      })),
                  ]
                : undefined
            }
            onSwitchSite={(id) =>
              guard(() => leavePage(() => sites.onSwitchSite(id)))
            }
            onSignOut={() => guard(() => leavePage(onSignOut))}
            inbox={mayInbox}
            inboxBadge={inboxBadge(
              reviewCount,
              (proposalCount ?? 0) +
                (notifications.waiting?.approvals?.count ?? 0),
            )}
            onNotificationSettings={
              mayNotificationSettings ? openNotificationSettings : undefined
            }
            bell={
              notifications.inbox
                ? {
                    badge: badgeText(notifications.unread),
                    open: panelOpen,
                    controls: "notifications-panel",
                    buttonRef: bellRef,
                    onPress: pressBell,
                  }
                : null
            }
            narrowStatus={nav === "bar" ? statusBar : undefined}
            firstWeek={
              firstWeekState.list
                ? {
                    count:
                      firstWeekState.counted &&
                      countText(firstWeekState.counted),
                    onOpen: openFirstWeek,
                  }
                : null
            }
          />
          {partsApi &&
          purchaseOrder?.siteId !== site.id &&
          (settings === "parts" ||
            (settings === "work-orders" && activePartActivitySource)) ? (
            <PartsPage
              filterRef={settings === "parts" ? filterRef : undefined}
              covered={settings !== "parts"}
              onOpenRepairOrder={openWorkOrder}
              onOpenActivityOrder={
                workOrders
                  ? (orderId, link) => {
                      const area = scrollParent(link);
                      const stamped = activityHistory.openedScreens(
                        "part-activity",
                        `work_order:${orderId}`,
                      );
                      openWorkOrder(orderId);
                      setPartActivitySource({
                        siteId: site.id,
                        orderId,
                        link,
                        area,
                        scrollTop: area.scrollTop,
                        stamped,
                      });
                    }
                  : undefined
              }
              siteId={site.id}
              siteName={site.name}
              session={session}
              api={partsApi}
              documentsApi={documents?.api}
              online={sites.online}
              initialPartId={openPartId}
              transferOpening={transferOpening}
              onClearTransferOpening={clearTransferOpening}
              onClearInitialPart={() => setOpenPartId(null)}
              originReturn={
                activePartOrigin
                  ? {
                      label: partsCopy.fit.backToOrigin(
                        activePartOrigin.kind === "asset"
                          ? activePartOrigin.assetName
                          : activePartOrigin.assetTypeName,
                      ),
                      onBack: returnFromPart,
                    }
                  : null
              }
              onPrintLabel={labelActions.print}
              notify={notify}
              onSignedOut={sites.onSitesChanged}
            />
          ) : null}
          {purchaseOrder?.siteId === site.id ? (
            <PurchaseOrderPage
              key={`${site.id}:${purchaseOrder.id}:${purchaseOrder.commentId}:${session.rolesAt[site.code]?.join(",")}:${session.companyRole}`}
              id={purchaseOrder.id}
              commentId={purchaseOrder.commentId}
              site={site}
              viewer={{
                id: assetTypes.identity.personId,
                name: session.person.name,
                roles: [
                  ...(session.rolesAt[site.code] ?? []),
                  ...(session.companyRole ? [session.companyRole] : []),
                ],
              }}
              online={sites.online}
              onOpenRequest={(id) => {
                setPage("purchases");
                setPurchaseInitial({
                  siteId: site.id,
                  id,
                  sourceRequest: true,
                });
              }}
              onOpenJob={(id) => {
                setPurchaseOrder(null);
                openWorkOrder(id);
              }}
              onBack={() => setPurchaseOrder(null)}
            />
          ) : settings === "request" && requestView && workOrders?.triage ? (
            <RequestViewPage
              key={requestView.key}
              session={session}
              personId={assetTypes.identity.personId}
              open={requestView.open}
              {...(notificationsApi ? { notificationsApi } : {})}
              onResolved={(row) => {
                const target = recordTarget(row);
                if (target.kind === "request")
                  openNotification(
                    {
                      ...row,
                      comment_id: emailCommentRef.current,
                    },
                    "email",
                  );
                else {
                  setRequestView(null);
                  openNotification(row);
                }
              }}
              triage={workOrders.triage}
              workOrders={workOrders.api}
              siteId={site.id}
              timeZone={site.time_zone}
              online={sites.online}
              layout={layout}
              narrow={nav === "bar"}
              assets={assets.rows}
              assetTypes={assets.assetTypes}
              places={flagPlaces}
              onNotifications={() => {
                const from = requestView.from;
                if (
                  from !== "email" &&
                  from !== "notifications" &&
                  from !== "notification-settings"
                )
                  setNotificationsBack(from);
                setPage("notifications");
              }}
              {...(requestView.label ? { source: requestView.label } : {})}
              {...(requestView.arrival ? { arrival: requestView.arrival } : {})}
              {...(requestView.replay && requestView.source
                ? { replay: requestView.source }
                : {})}
              readAsset={assetsApi.detail}
              proposals={
                proposalsApi
                  ? (request, place, onChanged) =>
                      recordProposals(
                        proposalsApi,
                        "request",
                        request.id,
                        request,
                        place,
                        onChanged,
                      )
                  : undefined
              }
              onBack={() => {
                if (activityHistory.back()) return;
                const { source, from } = requestView;
                if (source?.table === "work_order")
                  openWorkOrder(source.recordId);
                else if (source?.table === "asset")
                  reopenAsset(source.recordId);
                else setPage(from === "email" ? "notifications" : from);
              }}
              onOpenMySite={() => setPage("assets")}
              onOpenOrder={openWorkOrder}
            />
          ) : settings === "home" && workOrders ? (
            <HomeScreen
              key={visitKey}
              session={session}
              personId={assetTypes.identity.personId}
              online={sites.online}
              api={workOrders.api}
              requestsApi={requestsApi}
              marks={requestMarks}
              visit={homeVisitOf(assetTypes.identity.personId, site.id)}
              destinations={homeDestinations}
              firstWeek={{
                store: firstWeek,
                onGo: openFirstWeekStep,
                onOpenSource: ({ kind, id }) => openFirstWeekSource(kind, id),
                onAsk: () => ask.open(wholeSiteScope("first_week")),
                onHidden: () =>
                  notify(
                    t("web.firstWeek.hidden"),
                    false,
                    { label: t("web.firstWeek.undo"), run: firstWeek.open },
                    visitKey,
                  ),
                onNotSaved: () => notify(t("web.firstWeek.notSaved")),
              }}
              confirmAccess={sites.confirmAccess}
              onOpenOrder={openHomeOrder}
              onReports={() => openHomeReport(reportView)}
              onStartReport={
                pms.may.read
                  ? (report) =>
                      openFromHome("reports", () => {
                        setPage("reports");
                        showBuilder({ kind: "new", ...report });
                      })
                  : undefined
              }
              onBacklogReport={(from) => {
                if (from)
                  backlog.show({
                    ...backlog.view,
                    filters: from.filters,
                    listed: null,
                  });
                openHomeReport("backlog");
                if ("view" in from) backlogChange.compare(from, from.view);
              }}
              onPmReport={() => {
                pmCompliance.openView({
                  ...openingPmComplianceView,
                  presentation: pmCompliance.settings.presentation,
                });
                openHomeReport("pm-compliance");
              }}
              onPinReport={pms.may.read ? openPinReport : undefined}
              onApproval={mayPurchase ? openHomeApproval : undefined}
              onPickList={
                mayOpenHomePickList
                  ? (id) =>
                      openFromHome(
                        `work_order:${id}`,
                        () => openWorkOrder(id),
                        true,
                      )
                  : undefined
              }
              onReceipt={mayPurchase ? openHomeReceipt : undefined}
              onDay={(weekDay) => openBoard({ weekDay })}
              onAsk={
                ask.enabled
                  ? (from) => ask.open(homeChangeScope(from))
                  : undefined
              }
              onAskPin={ask.enabled ? ask.openChart : undefined}
            />
          ) : settings === "work-orders" && workOrders ? (
            <WorkOrdersPage
              key={workOrdersKey(site.id, workOrderReplays)}
              session={session}
              personId={assetTypes.identity.personId}
              api={workOrders.api}
              onHome={returnHome}
              reservationClient={partsApi?.reservations}
              purchaseParts={partsApi}
              onOpenApproval={
                workOrders.approvals
                  ? (id) => {
                      if (orderShown)
                        activityHistory.openedScreens(
                          `work_order:${orderShown}`,
                          "conflicts",
                        );
                      openApprovals(id);
                    }
                  : undefined
              }
              onOpenPurchaseOrder={
                mayPurchase
                  ? (id, allocated) =>
                      guard(() => openCostPurchaseOrder(id, allocated))
                  : undefined
              }
              onOpenPurchaseRequest={(id) =>
                guard(() => {
                  setPurchaseInitial({
                    siteId: site.id,
                    id,
                    sourceRequest: true,
                  });
                  setPage("purchases");
                })
              }
              triage={workOrders.triage}
              assets={assets.rows}
              assetTypes={assets.assetTypes}
              places={flagPlaces}
              online={sites.online}
              layout={layout}
              filterRef={filterRef}
              drawer={{
                open: drawerOpen,
                onOpen: () => setTrayOpen(true),
                onClose: () => setTrayOpen(false),
              }}
              notify={notify}
              onRefused={sites.onSitesChanged}
              opening={workOrderOpening}
              onOpened={clearWorkOrderOpening}
              onSelected={setOrderShown}
              onFollow={(source, destination) =>
                activityHistory.openedScreens(
                  `work_order:${source}`,
                  `work_order:${destination}`,
                  {
                    source: workOrderAddress(site.id, source),
                    destination: workOrderAddress(site.id, destination),
                  },
                )
              }
              onBoard={setBoardShown}
              review={
                // After the job it follows is on screen, so the form opens once.
                review && workOrderOpening === null
                  ? {
                      draft: review.draft,
                      saved: review.saved,
                      onClose: () => setAskReview(null),
                    }
                  : undefined
              }
              onAsk={
                ask.enabled
                  ? (id) => ask.open({ source: "work_order", id })
                  : undefined
              }
              sourceBack={
                pms.may.read && reportSource?.siteId === site.id
                  ? {
                      orderId: reportSource.orderId,
                      label:
                        reportSource.view === "custom"
                          ? reportSource.label
                          : reportSource.view === "backlog"
                            ? backlogCopy.title
                            : reportSource.view === "overview"
                              ? t("web.reports-overview.title")
                              : reportSource.view === "cost"
                                ? sessionText("session.cost-page.name")
                                : reportSource.view === "work"
                                  ? sessionText("session.work-report.title")
                                  : reportSource.sheet
                                    ? pmComplianceSheetTitle(reportSource.sheet)
                                    : reportSource.records || reportSource.row
                                      ? t("web.pm-compliance.title")
                                      : t("web.pm-recovery.title"),
                      onBack: () => {
                        if (
                          (reportSource.view === "cost" ||
                            reportSource.view === "work") &&
                          reportSource.stamped
                        )
                          return history.back();
                        guard(() =>
                          leavePage(() => {
                            if (reportSource.view === "custom") {
                              showReportPlace(reportSource.place);
                            } else {
                              setPage("reports");
                              setReportView(reportSource.view);
                            }
                            if (reportSource.view === "work")
                              workReport.comeBack();
                            if (reportSource.fromHome)
                              setHomeSource({
                                siteId: site.id,
                                opened: "reports",
                                stamped: false,
                              });
                            if (
                              reportSource.view === "pm-compliance" &&
                              (reportSource.sheet || reportSource.row)
                            )
                              pmCompliance.comeBack();
                            if (reportSource.records)
                              void reportDelivery.records.open(
                                reportSource.records,
                              );
                          }),
                        );
                      },
                    }
                  : activePartActivitySource
                    ? {
                        orderId: activePartActivitySource.orderId,
                        label: sessionText("session.partUsage.backToPart"),
                        onBack: () => {
                          if (activePartActivitySource.stamped) history.back();
                          else guard(() => leavePage(partActivityReturn));
                        },
                      }
                    : fromAsset
                      ? {
                          orderId: fromAsset.orderId,
                          label: assetsCopy.backToAsset,
                          onBack: () => {
                            if (fromAsset.stamped) history.back();
                            else
                              guard(() =>
                                leavePage(() => {
                                  reopenAsset(fromAsset.assetId);
                                  setAssetWorkSource(fromAsset);
                                }),
                              );
                          },
                        }
                      : fromHome?.opened.startsWith("work_order:")
                        ? {
                            orderId: fromHome.opened.slice(
                              "work_order:".length,
                            ),
                            label: t("web.home.back"),
                            onBack: returnHome,
                          }
                        : fromUpgrade
                          ? {
                              orderId: fromUpgrade.orderId,
                              label: notificationsCopy.back,
                              onBack: backToUpgrade,
                            }
                          : pms.may.read &&
                              pms.intervalEvidenceReturn?.siteId === site.id
                            ? {
                                orderId: pms.intervalEvidenceReturn.orderId,
                                label: t("web.pms.backToProposal"),
                                onBack: () =>
                                  guard(() => leavePage(() => setPage("pms"))),
                              }
                            : undefined
              }
              kept={{ ref: workOrderChoices, replays: workOrderReplays }}
              requestsOpening={requestsOpening}
              onRequestsOpened={clearRequestsOpening}
              workOrdersOpening={workOrdersOpening}
              onWorkOrdersOpened={clearWorkOrdersOpening}
              onDowntimeChanged={assets.reload}
              onCrews={
                mayCrews ? () => guard(() => setPage("crews")) : undefined
              }
              {...(documents ? { documents: documents.api } : {})}
              {...(proposalsApi
                ? {
                    proposals: proposalsApi,
                    notifyStaleProposal,
                    onProposalCountsChanged: notifications.reloadCounts,
                  }
                : {})}
              {...(pms.may.read
                ? {
                    onOpenPm: (id) => guard(() => openPm(id)),
                    onOpenPmVersion: (...pm) =>
                      guard(() => openPmVersion(...pm)),
                  }
                : {})}
              onOpenAsset={(id) => {
                const row = assets.tree.get(id);
                if (!row) return;
                guard(() => {
                  setPage("assets");
                  assets.openAsset(row);
                });
              }}
            />
          ) : settings === "pms" ? (
            <PmsPage
              pms={pms}
              pmMeters={pmMeters}
              siteName={site.name}
              timeZone={site.time_zone}
              notify={notify}
              onOpenWorkOrder={openWorkOrder}
              onOpenAsset={reopenAsset}
              onDirty={dirtyFor.pms}
              me={session.person.name}
              onBackToReport={() => {
                setPage("reports");
                setReportView("pm-compliance");
                pmCompliance.comeBack();
              }}
            />
          ) : settings === "purchases" && mayPurchase ? (
            <LivePurchases
              key={JSON.stringify([
                site.id,
                assetTypes.identity.personId,
                session.rolesAt[site.code],
                purchaseInitial?.id,
                purchaseInitial?.allocatedId,
                purchaseInitial?.sourceRequest,
                purchaseInitial?.openKey,
              ])}
              site={site}
              prepare={(session.rolesAt[site.code] ?? []).some((role) =>
                can(role, "preparePurchases"),
              )}
              parts={partsApi}
              jobs={workOrders?.api}
              online={sites.online}
              allocatedId={
                purchaseInitial?.siteId === site.id
                  ? purchaseInitial.allocatedId
                  : undefined
              }
              sourceRequest={purchaseInitial?.sourceRequest}
              initialId={
                !purchaseInitial?.allocatedId &&
                !purchaseInitial?.stockAlert &&
                purchaseInitial?.siteId === site.id
                  ? purchaseInitial.id
                  : undefined
              }
              stockAlert={
                purchaseInitial?.stockAlert &&
                purchaseInitial.siteId === site.id
                  ? purchaseInitial.id
                  : undefined
              }
              fromRule={purchaseInitial?.fromRule}
              onStockAlertUnavailable={setStockAlertUnavailable}
              onReturnToInbox={returnToStockAlertInbox}
              onHome={fromHome?.opened === "purchases" ? returnHome : undefined}
              onOpenRequest={(id) => {
                setPurchaseInitial({
                  siteId: site.id,
                  id,
                  sourceRequest: true,
                });
              }}
              onOpenJob={openWorkOrder}
              viewer={{
                id: assetTypes.identity.personId,
                name: session.person.name,
                roles: [
                  ...(session.rolesAt[site.code] ?? []),
                  ...(session.companyRole ? [session.companyRole] : []),
                ],
              }}
            />
          ) : settings === "parts" && partsApi ? null : settings ===
              "reports" &&
            pms.may.read &&
            reportPage?.kind === "report" ? (
            <ReportPage
              key={site.id}
              control={reportViewer}
              site={site.id}
              siteName={site.name}
              timeZone={site.time_zone}
              online={sites.online}
              headerActions={reportExport}
              fileStatus={
                <ReportDeliveryStatus
                  delivery={reportDelivery}
                  report={reportShown}
                />
              }
              scroll={reportScroll}
              leaveGuard={reportLeaveGuard}
              onUnsaved={reportUnsaved}
              onHome={fromHome?.opened === "reports" ? returnHome : undefined}
              onBack={() => guard(() => setReportPlace(null))}
              onOpenBuilder={(id) => showBuilder({ kind: "report", id }, true)}
              onOpenOrder={
                workOrders
                  ? (orderId) =>
                      guard(() => openPlaceOrder(orderId, reportPage))
                  : undefined
              }
              onAsk={ask.enabled ? ask.openChart : undefined}
            />
          ) : settings === "reports" &&
            pms.may.read &&
            reportPage?.kind === "builder" ? (
            <ReportAuthoringPage
              key={`${site.id}:${JSON.stringify(reportPage.target)}`}
              site={site.id}
              timeZone={site.time_zone}
              target={reportPage.target}
              leaveGuard={reportLeaveGuard}
              onUnsaved={reportUnsaved}
              onClose={() => {
                if (reportPage.fromReport) {
                  setReportPlace({ kind: "report", siteId: site.id });
                  void viewer.recheck();
                } else setReportPlace(null);
              }}
              onOpenReport={(report) => showSavedReport(report.id)}
            />
          ) : settings === "reports" &&
            pms.may.read &&
            reportPage?.kind === "snapshot" ? (
            <ReportSnapshotPage
              key={`${visitKey}:${reportPage.id}`}
              site={site.id}
              siteName={site.name}
              timeZone={site.time_zone}
              id={reportPage.id}
              place={reportPage}
              online={sites.online}
              onSignedOut={sites.onSitesChanged}
              onLoaded={setSnapshotOf}
              onBack={() => setReportPlace(null)}
              onOpenOrder={
                workOrders
                  ? (orderId, place) =>
                      openPlaceOrder(orderId, { ...reportPage, ...place })
                  : undefined
              }
            />
          ) : settings === "reports" &&
            pms.may.read &&
            reportPage?.kind === "run" ? (
            <ReportRunPage
              key={site.id}
              control={reportRun}
              site={site.id}
              siteName={site.name}
              timeZone={site.time_zone}
              online={sites.online}
              headerActions={reportExport}
              fileStatus={
                <ReportDeliveryStatus
                  delivery={reportDelivery}
                  report={reportShown}
                />
              }
              onBack={() => setReportPlace(null)}
              onOpenOrder={
                workOrders
                  ? (orderId) => openPlaceOrder(orderId, reportPage)
                  : undefined
              }
              onAsk={ask.enabled ? ask.openChart : undefined}
            />
          ) : settings === "reports" && reportView === "backlog" ? (
            <BacklogReport
              key={site.id}
              report={{
                ...backlog,
                retry: () => {
                  backlog.retry();
                  backlogChange.retry();
                },
              }}
              siteName={site.name}
              timeZone={site.time_zone}
              views={reportViews}
              exportAction={reportExport}
              change={
                <BacklogChangePanel
                  change={backlogChange}
                  timeZone={site.time_zone}
                  onOpenOrder={openBacklogOrder}
                  onAsk={
                    ask.enabled
                      ? (dates) =>
                          ask.open(
                            backlogChangeScope(
                              dates,
                              backlogForAsk.filters,
                              backlogForAsk,
                            ),
                          )
                      : undefined
                  }
                />
              }
              onOpenOrder={openBacklogOrder}
              onAsk={ask.enabled ? () => ask.open(ask.context) : undefined}
            />
          ) : settings === "reports" && reportView === "cost" ? (
            <CostReport
              key={site.id}
              report={costReport}
              siteName={site.name}
              timeZone={site.time_zone}
              views={reportViews}
              onExport={(file) => {
                saveFile(file);
                notify(sessionText("session.cost-page.exported"), true);
              }}
              onOpen={
                workOrders ? (to) => guard(() => openCostRecord(to)) : undefined
              }
            />
          ) : settings === "reports" && reportView === "work" ? (
            <WorkReportPage
              key={`${site.id}:${workReport.arrivals}`}
              report={workReport}
              timeZone={site.time_zone}
              choices={workChoices}
              onFilterOpen={() => setWorkFiltering(true)}
              onBack={() => {
                if (workStamped) history.back();
                else guard(() => setReportView("overview"));
                setLanding(document.body);
              }}
              onOpenOrder={
                openWorkOrderFromReport
                  ? (orderId) => guard(() => openWorkOrderFromReport(orderId))
                  : undefined
              }
              onOpenNow={workOrders ? openWorkNow : undefined}
            />
          ) : settings === "reports" && reportView === "overview" ? (
            <ReportsOverviewPage
              key={site.id}
              report={reportsOverview}
              siteName={site.name}
              timeZone={site.time_zone}
              views={reportViews}
              notify={notify}
              onDirty={dirtyFor.reports}
              onOpenViews={openLibrary}
              onOpenCustomReport={() =>
                guard(() => showBuilder({ kind: "new", ...blankReport }))
              }
              onOpenWork={() => guard(openWorkReport)}
              onOpenBacklog={(view) =>
                guard(() => {
                  backlog.show(view);
                  setReportView("backlog");
                })
              }
              onOpenPmCompliance={(range, filters) =>
                guard(() => {
                  pmCompliance.openView({
                    range,
                    filters: filters ?? openingPmComplianceView.filters,
                    presentation: pmCompliance.settings.presentation,
                  });
                  setReportView("pm-compliance");
                })
              }
              onOpenOrder={
                openOverviewOrder
                  ? (orderId) => guard(() => openOverviewOrder(orderId))
                  : undefined
              }
            />
          ) : settings === "reports" ? (
            <PmComplianceReport
              pmc={pmCompliance}
              planning={
                workOrders?.schedule && mayHere(session, "planWorkOrders")
                  ? {
                      siteId: site.id,
                      schedule: workOrders.schedule,
                      onSaved: (text) => notify(text, true),
                      onRefused: sites.onSitesChanged,
                    }
                  : undefined
              }
              views={reportViews}
              onViews={openLibrary}
              onExport={() => reportDelivery.open("export")}
              notify={(text) => notify(text, true)}
              recoveryPlan={(changes) =>
                workOrders ? (
                  <RecoveryPlanPlate
                    key={`${site.id}:${mayHere(session, "planWorkOrders")}`}
                    siteId={site.id}
                    changes={changes}
                    online={sites.online}
                    timeZone={site.time_zone}
                    onReview={(recoveryWeek) => openBoard({ recoveryWeek })}
                    onOpenPlanner={() => openBoard("week")}
                    onSignedOut={sites.onSitesChanged}
                  />
                ) : null
              }
              onOpenOrder={
                workOrders
                  ? (orderId, row) => {
                      const { sheet } = pmCompliance;
                      const from = sheet?.one ? null : sheet?.cycles;
                      openWorkOrder(orderId);
                      setReportSource({
                        siteId: site.id,
                        orderId,
                        view: "pm-compliance",
                        sheet: from?.scope.number ?? null,
                        row,
                        fromHome: fromHome !== null,
                      });
                    }
                  : undefined
              }
              timeZone={site.time_zone}
              narrow={nav === "bar"}
              onOpenPm={(id) => {
                pms.openPm(id, "pm-compliance");
                setPage("pms");
              }}
              onOpenAsset={(id) => {
                activityHistory.openedScreens("reports", `asset:${id}`);
                reopenAsset(id);
              }}
            />
          ) : settings === "conflicts" ? (
            <ConflictInboxPage
              key={site.id}
              conflicts={conflicts}
              personId={assetTypes.identity.personId}
              deviceId={deviceId(assetTypes.store)}
              layout={layout}
              timeZone={site.time_zone}
              locationTree={assets.tree.locations}
              siteName={site.name}
              online={sites.online}
              opening={inboxOpening}
              onOpened={clearInboxOpening}
              nameOf={(id) =>
                assets.tree.get(id)?.name ??
                planNames.get(id) ??
                (load.kind === "loaded"
                  ? load.rows.find((r) => r.id === id)?.name
                  : undefined)
              }
              notify={notify}
              onOpenRecord={openConflictRecord}
              {...(workOrders?.approvals && approvals.shown
                ? {
                    approvals: {
                      api: workOrders.approvals,
                      queue: approvals,
                      siteId: site.id,
                      opening: approvalVisit.opening,
                      onOpenOrder: (orderId, approvalId) => {
                        approvalVisit.leftFrom(approvalId);
                        activityHistory.openedScreens(
                          "conflicts",
                          `work_order:${orderId}`,
                        );
                        openWorkOrder(orderId);
                      },
                      counts: notifications,
                      onOpened: approvalVisit.onOpened,
                      onSignedOut: sites.onSitesChanged,
                    },
                  }
                : {})}
              {...(workOrders?.proposals
                ? {
                    proposals: {
                      api: workOrders.proposals,
                      notifyStale: notifyStaleProposal,
                      count: proposalCount,
                      siteId: site.id,
                      workOrders: workOrders.api,
                      onCountsChanged: notifications.reloadCounts,
                    },
                  }
                : {})}
            />
          ) : settings === "notifications" ? (
            <NotificationsPage
              notifications={notifications}
              timeZone={site.time_zone}
              onBack={() => setPage(notificationsBack)}
              onOpenRow={openNotification}
              onOpenWaiting={openWaiting}
              onOpenSettings={openNotificationSettings}
            />
          ) : settings === "delivery-log" ? (
            <DeliveryLogPage
              key={site.id}
              siteId={site.id}
              siteName={site.name}
              timeZone={site.time_zone}
              online={sites.online}
              emailAvailable={
                deliveryLog?.siteId === site.id && deliveryLog.mailEnabled
              }
              initialChannel={
                deliveryLog?.siteId === site.id ? deliveryLog.channel : null
              }
              onBack={() =>
                setPage(deliveryLog?.back ?? "notification-defaults")
              }
              onOpenRecord={openDeliveryLogRecord}
              onSignedOut={sites.onSitesChanged}
              onRefused={sites.onSitesChanged}
            />
          ) : settings === "notification-settings" ||
            settings === "notification-defaults" ? (
            <NotificationSettingsPage
              key={`${settings}:${site.id}:${assetTypes.identity.personId}`}
              mode={settings === "notification-settings" ? "mine" : "site"}
              siteId={site.id}
              siteName={site.name}
              timeZone={site.time_zone}
              online={sites.online}
              onBack={() =>
                guard(() =>
                  setPage(
                    settings === "notification-settings"
                      ? notificationSettingsBack
                      : "sites",
                  ),
                )
              }
              onOpenDeliveryLog={
                settings === "notification-defaults"
                  ? (mailEnabled) => guard(() => openDeliveryLog(mailEnabled))
                  : undefined
              }
              onNotice={(text) => notify(text, true)}
              onSessionChanged={sites.onSitesChanged}
              onDirty={dirtyFor[settings]}
            />
          ) : settings === "audit" && audit ? (
            <AuditTrailPage
              key={`${auditScope}:${trailRecord.visit}`}
              session={session}
              organisation={sites.organisation}
              scope={auditScope}
              api={audit.api}
              exports={auditExports}
              store={assetTypes.store}
              online={sites.online}
              layout={layout}
              filterRef={filterRef}
              nav={settingsLinks}
              initialRecord={trailRecord.record}
              initialActor={trailRecord.actor}
              onSignedOut={sites.onSitesChanged}
              onRefused={sites.onSitesChanged}
              openRecord={openRecord}
            />
          ) : settings === "ai" && ai ? (
            <AiSettingsPage
              key={site.id}
              session={session}
              organisation={sites.organisation}
              api={ai.api}
              mayEdit={mayHere(session, "editSites")}
              sitesApi={sites.api}
              online={sites.online}
              layout={layout}
              notify={notify}
              clearNotice={clearToast}
              nav={settingsLinks}
              onDirty={dirtyFor.ai}
              onSignedOut={sites.onSitesChanged}
              onRefused={sites.onSitesChanged}
              restore={offSince}
              landing={restoreLanding === "ai"}
            />
          ) : settings === "mail-service" && mayMail ? (
            <MailServicePage
              key={site.id}
              session={session}
              organisation={sites.organisation}
              api={mailServiceApi}
              timeZone={site.time_zone}
              online={sites.online}
              layout={layout}
              notify={notify}
              nav={settingsLinks}
              onStatus={onMailStatus}
              onOpenDeliveryLog={
                mayNotificationDefaults
                  ? () =>
                      guard(() =>
                        openDeliveryLog(true, "email", "mail-service"),
                      )
                  : undefined
              }
              onDirty={dirtyFor["mail-service"]}
              onSignedOut={sites.onSitesChanged}
              onRefused={sites.onSitesChanged}
              restore={offSince}
            />
          ) : settings === "webhooks" ? (
            <WebhooksPage
              key={site.id}
              site={site}
              online={sites.online}
              compact={layout === "compact"}
              notify={notify}
              tray={{
                ...settingsLinks,
                organisation: sites.organisation,
                siteName: site.name,
                count: null,
              }}
              arrive={webhooksArrive}
              onArrived={arrivedAtWebhooks}
              onDeliveries={openWebhookLog}
              onDirty={dirtyFor.webhooks}
              onRefused={sites.onSitesChanged}
            />
          ) : settings === "machine-feeds" ? (
            <MachineFeedsPage
              key={site.id}
              site={site}
              online={sites.online}
              compact={layout === "compact"}
              notices={machineFeedNotices}
              settleStates={settleStates}
              tray={{
                ...settingsLinks,
                organisation: sites.organisation,
                siteName: site.name,
                count: null,
              }}
              onDirty={dirtyFor["machine-feeds"]}
              onMachine={(id) => guard(() => reopenAsset(id))}
              onRefused={sites.onSitesChanged}
            />
          ) : settings === "webhook-log" ? (
            <WebhookDeliveryLogPage
              siteId={site.id}
              siteName={site.name}
              personId={assetTypes.identity.personId}
              timeZone={site.time_zone}
              online={sites.online}
              install={webhookLog?.install ?? "unstated"}
              initial={
                webhookLog?.siteId === site.id ? webhookLog.filters : undefined
              }
              onOpened={openedWebhookLog}
              onBack={backToWebhooks}
              onOpenRecord={openDeliveryLogRecord}
              onSignedOut={sites.onSitesChanged}
              onRefused={sites.onSitesChanged}
            />
          ) : settings === "import" ? (
            <ImportPage
              key={site.id}
              session={session}
              organisation={sites.organisation}
              api={importApi}
              ai={ai?.api}
              assetTypes={assetTypes.api}
              online={sites.online}
              layout={layout}
              narrow={nav === "bar"}
              notify={notify}
              nav={settingsLinks}
              askSheet={sheet}
              onAsk={setImportAsk}
              onDirty={dirtyFor.import}
              onImported={() => {
                assets.reload();
                pms.list.reload();
                pms.reloadLookups();
              }}
              onOpenPart={partsApi ? openPartFromLabel : undefined}
              onOpenPeople={settingsLinks.onPeople}
              onOpenPm={pms.may.read ? openPm : undefined}
              onSignedOut={sites.onSitesChanged}
              onRefused={sites.onSitesChanged}
            />
          ) : settings === "full-export" ? (
            <FullExportPage
              exports={fullExports}
              restored={restored}
              openRestored={openRestored}
              organisation={sites.organisation}
              siteName={site.name}
              timeZone={site.time_zone}
              online={sites.online}
              layout={layout}
              nav={settingsLinks}
            />
          ) : settings === "request-links" ? (
            <RequestLinksPage
              key={site.id}
              session={session}
              organisation={sites.organisation}
              sitesApi={sites.api}
              api={requestLinksApi}
              online={sites.online}
              layout={layout}
              notify={notify}
              leaveGuard={requestLinksLeaveGuard}
              nav={settingsLinks}
              onSignedOut={sites.onSitesChanged}
              onRefused={sites.onSitesChanged}
            />
          ) : settings === "priority" && workOrders ? (
            <PrioritySettingsPage
              key={site.id}
              session={session}
              organisation={sites.organisation}
              api={workOrders.api}
              online={sites.online}
              layout={layout}
              notify={notify}
              nav={settingsLinks}
              onDirty={dirtyFor.priority}
              onRefused={sites.onSitesChanged}
            />
          ) : settings === "hold-reasons" && workOrders ? (
            <HoldReasonsPage
              key={site.id}
              session={session}
              organisation={sites.organisation}
              api={workOrders.api}
              online={sites.online}
              layout={layout}
              notify={notify}
              nav={settingsLinks}
              onDirty={dirtyFor["hold-reasons"]}
              onRefused={sites.onSitesChanged}
            />
          ) : settings === "close-out" && workOrders ? (
            <CloseOutSettingsPage
              key={site.id}
              session={session}
              organisation={sites.organisation}
              api={workOrders.api}
              online={sites.online}
              layout={layout}
              notify={notify}
              nav={settingsLinks}
              onDirty={dirtyFor["close-out"]}
              onRefused={sites.onSitesChanged}
            />
          ) : settings === "crews" && workOrders?.schedule ? (
            <CrewsShiftsPage
              key={site.id}
              session={session}
              organisation={sites.organisation}
              api={workOrders.schedule}
              online={sites.online}
              layout={layout}
              notify={notify}
              nav={settingsLinks}
              onRefused={sites.onSitesChanged}
            />
          ) : settings === "people" && people ? (
            <PeoplePage
              key={`${site.id}:${peopleKind}`}
              session={session}
              organisation={sites.organisation}
              online={sites.online}
              api={people.api}
              sites={people.sites}
              layout={layout}
              notify={notify}
              onPeopleChanged={people.onPeopleChanged}
              onRefused={(action) => {
                peopleRefusal.current = {
                  site,
                  action: action ?? peopleRefusal.current?.action,
                };
                return sites.confirmAccess();
              }}
              openPerson={openPerson}
              adding={addingPerson}
              kind={peopleKind}
              openAgentTrail={mayTrail ? openAgentTrail : undefined}
              restore={offSince}
              landing={restoreLanding === "ai" ? null : restoreLanding}
            />
          ) : settings === "labour" ? (
            <LabourSettingsPage
              key={scopeKey(assetTypes.identity, site.id)}
              session={session}
              exports={timeSheetExports}
              narrow={sheet}
              online={sites.online}
              locale={sites.locale}
              onManage={() =>
                guard(() =>
                  setPage(
                    managesSites(session)
                      ? "sites"
                      : mayAi
                        ? "ai"
                        : "asset-types",
                  ),
                )
              }
              onDirty={dirtyFor.labour}
              onAccessChange={sites.onSitesChanged}
            />
          ) : settings === "approval-rules" ? (
            <ApprovalRulesPage
              key={`approval-rules:${site.id}`}
              site={site}
              online={sites.online}
              compact={layout === "compact"}
              notify={notify}
              tray={{
                ...settingsLinks,
                organisation: sites.organisation,
                siteName: site.name,
                count: null,
              }}
              onRefused={sites.onSitesChanged}
            />
          ) : settings === "automation-rules" ? (
            <AutomationRulesPage
              key={`automation-rules:${site.id}:${ruleOpening.visit}`}
              site={site}
              access={automation}
              initialRule={ruleOpening.rule}
              onOpenRecord={(
                { record_table: kind, record_id: recordId },
                rule,
              ) => {
                if (
                  kind !== "work_order" &&
                  kind !== "asset" &&
                  kind !== "location" &&
                  kind !== "pm"
                )
                  return;
                // Browser Back returns to the rule (#768).
                openedScreens(
                  `automation_rule:${rule}`,
                  kind === "pm" ? "pms" : `${kind}:${recordId}`,
                );
                openTarget({ kind, id: recordId });
              }}
              online={sites.online}
              compact={layout === "compact"}
              notify={notify}
              tray={{
                ...settingsLinks,
                organisation: sites.organisation,
                siteName: site.name,
                count: null,
              }}
              onDirty={dirtyFor["automation-rules"]}
              onRefused={sites.onSitesChanged}
            />
          ) : settings === "purchase-approval-settings" ? (
            <PurchaseApprovalSettingsPage
              key={`purchase-approval-settings:${site.id}`}
              siteId={site.id}
              online={sites.online}
              compact={layout === "compact"}
              onDirty={dirtyFor["purchase-approval-settings"]}
              notify={notify}
              tray={{
                ...settingsLinks,
                organisation: sites.organisation,
                siteName: site.name,
                count: null,
              }}
            />
          ) : settings === "sites" ? (
            <SitesPage
              {...sites}
              session={session}
              layout={layout}
              notify={notify}
              onAssetTypes={() => setPage("asset-types")}
              onPeople={mayPeople ? () => setPage("people") : undefined}
              onAudit={mayTrail ? () => openTrail(null) : undefined}
              onAi={mayAi ? () => setPage("ai") : undefined}
              onLabour={mayLabour ? () => setPage("labour") : undefined}
              onPurchasing={
                mayConfigurePurchase
                  ? () => setPage("purchase-approval-settings")
                  : undefined
              }
              onApprovalRules={
                mayApprovalRules ? () => setPage("approval-rules") : undefined
              }
              onAutomationRules={
                automation.builds ? () => openAutomationRules(null) : undefined
              }
              onPriority={mayPriority ? () => setPage("priority") : undefined}
              onHoldReasons={
                mayPriority ? () => setPage("hold-reasons") : undefined
              }
              onCloseOut={mayPriority ? () => setPage("close-out") : undefined}
              onRequestLinks={onRequestLinks}
              onCrews={mayCrews ? () => setPage("crews") : undefined}
              onNotificationDefaults={
                mayNotificationDefaults
                  ? () => setPage("notification-defaults")
                  : undefined
              }
            />
          ) : settings === "asset-types" ? (
            <AssetTypesPage
              key={scopeKey(assetTypes.identity, site.id)}
              session={session}
              organisation={sites.organisation}
              identity={assetTypes.identity}
              api={assetTypes.api}
              store={assetTypes.store}
              online={sites.online}
              layout={layout}
              filterRef={filterRef}
              drawer={{
                open: drawerOpen,
                onOpen: () => setTrayOpen(true),
                onClose: () => setTrayOpen(false),
              }}
              notify={notify}
              onSignedOut={sites.onSitesChanged}
              openType={openType}
              openDefaults={openDefaults}
              onDefaultsShown={() => setOpenDefaults(false)}
              documents={
                documents
                  ? (typeId) => (
                      <DocumentsSection
                        key={`asset_type:${typeId}`}
                        api={documents.api}
                        owner={{ kind: "asset_type", id: typeId }}
                        heading={documentsCopy.technical}
                        load={async () => {
                          const r = await documents.api.forOwner(
                            "asset_type",
                            typeId,
                          );
                          return r.ok
                            ? { ok: true, value: ownerDocumentsList(r.value) }
                            : r;
                        }}
                        online={sites.online}
                        notify={notify}
                      />
                    )
                  : undefined
              }
              spareParts={
                partsApi
                  ? (type) => (
                      <TypeSparePartsSection
                        key={`type-parts:${site.id}:${type.id}`}
                        siteId={site.id}
                        assetTypeId={type.id}
                        assetTypeName={type.name}
                        archived={type.archivedAt !== null}
                        api={partsApi}
                        online={sites.online}
                        notify={notify}
                        onSignedOut={sites.onSitesChanged}
                        onOpenPart={(partId) => openPartFromType(type, partId)}
                        restorePartId={
                          restoreSparePart?.targetId === type.id
                            ? restoreSparePart.partId
                            : null
                        }
                        onRestored={() => setRestoreSparePart(null)}
                      />
                    )
                  : undefined
              }
              onManage={
                managesSites(session)
                  ? () => setPage("sites")
                  : mayTrail
                    ? () => openTrail(null)
                    : mayLabour
                      ? () => setPage("labour")
                      : automation.builds
                        ? () => openAutomationRules(null)
                        : undefined
              }
            />
          ) : restrictedAssets ? (
            <main className="shell-sheet is-washed asset-restricted">
              <EmptyView
                art={{ icon: "lock" }}
                title={locationsCopy.restricted}
                body={locationsCopy.requesterHint(site.name)}
              />
            </main>
          ) : treeDrawer ? (
            <>
              <div
                className={`tray-scrim${drawerOpen ? " is-open" : ""}`}
                aria-hidden="true"
                onClick={closeTray}
              />
              <aside
                ref={drawerRef}
                id={drawerId}
                className={`shell-tray is-drawer${drawerOpen ? " is-open" : ""}`}
                role="dialog"
                aria-modal="true"
                aria-label={treeLabel}
                inert={!drawerOpen}
                onKeyDown={onDrawerKey}
              >
                {tray}
              </aside>
            </>
          ) : (
            <aside className="shell-tray" aria-label={treeLabel}>
              {tray}
            </aside>
          )}
          {settings !== "assets" || restrictedAssets ? null : flagList ? (
            <FlagsSheet
              flags={flags}
              site={flagSite}
              onClose={() => setFlagList(null)}
              rail={inSheet ? rail : null}
            />
          ) : (
            <WorkSheet
              siteName={site.name}
              siteCode={site.code}
              locations={locations}
              assets={assets}
              notify={notify}
              drawer={
                treeDrawer
                  ? {
                      open: drawerOpen,
                      controls: drawerId,
                      triggerRef,
                      onOpen: () => setTrayOpen(true),
                    }
                  : undefined
              }
              rail={inSheet || recordOpen ? rail : null}
              labels={{
                print: labelActions.print,
                editCode: labelActions.editCode,
                selection: labelActions.selection,
              }}
              onFlag={mayFlag && !roleMayEdit ? raiseFlag : undefined}
              assetWork={
                workOrders
                  ? (asset) => (
                      <AssetWork
                        key={asset.id}
                        initialDirect={
                          assets.register?.assetId === asset.id &&
                          assets.register.direct
                        }
                        assets={assets.rows}
                        origin={
                          fromAsset?.assetId === asset.id ? fromAsset : null
                        }
                        onOpenRow={(origin) => {
                          const stamped = activityHistory.openedScreens(
                            `asset:${asset.id}`,
                            `work_order:${origin.orderId}`,
                          );
                          openWorkOrder(origin.orderId);
                          setAssetWorkSource({
                            ...origin,
                            siteId: site.id,
                            stamped,
                          });
                        }}
                        api={workOrders.api}
                        asset={asset}
                        timeZone={site.time_zone}
                        online={sites.online}
                        mayCorrect={mayHere(session, "correctAssetDowntime")}
                        mayRecordStops={mayHere(
                          session,
                          "recordStopWithoutWorkOrder",
                        )}
                        onDowntimeChanged={() => {
                          assets.reload();
                          assets.reloadDetail();
                        }}
                        onOpen={openWorkOrder}
                      />
                    )
                  : undefined
              }
              assetPms={(asset) => (
                <AssetPms
                  key={asset.id}
                  asset={asset}
                  types={assets.assetTypes}
                  pms={pms}
                  timeZone={site.time_zone}
                  notify={notify}
                  onOpenPm={openPm}
                  onNewPm={(assetId) => {
                    pms.openSetup(null, assetId);
                    setPage("pms");
                  }}
                  onViewDefaults={(typeId) => {
                    setPage("asset-types");
                    setOpenType(typeId);
                    setOpenDefaults(true);
                  }}
                  onOpenWorkOrder={openWorkOrder}
                />
              )}
              assetCost={
                workOrders
                  ? (asset, place) => (
                      <AssetCostSection
                        key={`cost:${asset.id}`}
                        costApi={costApi}
                        onOpenOrder={
                          mayPurchase ? openCostPurchaseOrder : undefined
                        }
                        asset={asset}
                        assets={assets}
                        timeZone={site.time_zone}
                        online={sites.online}
                        onOpenWorkOrder={openWorkOrder}
                        {...place}
                      />
                    )
                  : undefined
              }
              assetSpareParts={
                partsApi
                  ? (asset) => (
                      <AssetSparePartsSection
                        key={`asset-parts:${site.id}:${asset.id}`}
                        siteId={site.id}
                        assetId={asset.id}
                        assetName={asset.name}
                        retired={asset.state === "retired"}
                        api={partsApi}
                        online={sites.online}
                        notify={notify}
                        onSignedOut={sites.onSitesChanged}
                        onOpenPart={(partId) =>
                          openPartFromAsset(asset, partId)
                        }
                        restorePartId={
                          restoreSparePart?.targetId === asset.id
                            ? restoreSparePart.partId
                            : null
                        }
                        onRestored={() => setRestoreSparePart(null)}
                      />
                    )
                  : undefined
              }
              assetDocuments={
                documents
                  ? (asset) => (
                      <DocumentsSection
                        key={`asset:${asset.id}`}
                        api={documents.api}
                        owner={{ kind: "asset", id: asset.id }}
                        heading={documentsCopy.documents}
                        load={() => documents.api.forAsset(asset.id)}
                        online={sites.online}
                        notify={notify}
                      />
                    )
                  : undefined
              }
              onAskAsset={
                ask.enabled
                  ? (id) => ask.open({ source: "asset", id })
                  : undefined
              }
              mainPhoto={mainPhoto}
              meters={meters}
              report={{
                leadOf: (retired) => assetLeadOf(session, retired),
                api: requestsApi,
                staff: assetSenderOf(session, false) === "staff",
              }}
              assetProposals={
                proposalsApi
                  ? (asset) =>
                      recordProposals(
                        proposalsApi,
                        "asset",
                        asset.id,
                        asset,
                        asset.code,
                        () => {
                          assets.reload();
                          assets.reloadDetail();
                          meters.list.reload();
                        },
                      )
                  : undefined
              }
              locationProposals={
                proposalsApi
                  ? (locationId) => {
                      const row =
                        load.kind === "loaded"
                          ? load.rows.find((r) => r.id === locationId)
                          : undefined;
                      return recordProposals(
                        proposalsApi,
                        "location",
                        locationId,
                        row,
                        row?.code ?? "",
                        () => {
                          locations.dispatch({ type: "reload" });
                          assets.reload();
                        },
                      );
                    }
                  : undefined
              }
              locationDocuments={
                documents
                  ? (locationId) => (
                      <div className="doc-location-wrap">
                        <DocumentsSection
                          key={`location:${locationId}`}
                          api={documents.api}
                          owner={{ kind: "location", id: locationId }}
                          heading={documentsCopy.technical}
                          load={async () => {
                            const r = await documents.api.forOwner(
                              "location",
                              locationId,
                            );
                            return r.ok
                              ? {
                                  ok: true,
                                  value: ownerDocumentsList(r.value),
                                }
                              : r;
                          }}
                          online={sites.online}
                          notify={notify}
                        />
                      </div>
                    )
                  : undefined
              }
            />
          )}
          {settings !== "assets" || restrictedAssets || inSheet || recordOpen
            ? null
            : rail}
          {nav === "sidebar" ? statusBar : null}
          {notifications.inbox && nav === "sidebar" ? (
            <NotificationsPanel
              open={panelOpen}
              notifications={notifications}
              timeZone={site.time_zone}
              bellRef={bellRef}
              onClose={() => setPanelOpen(false)}
              onOpenFullList={openNotificationsPage}
              onOpenRow={openNotification}
              onOpenWaiting={openWaiting}
              onOpenSettings={openNotificationSettings}
            />
          ) : null}
          {importAsk ? null : (
            <AskHumPanel
              ask={ask}
              siteName={site.name}
              timeZone={site.time_zone}
              sheet={sheet}
              mayDraft={mayDraft}
              nextStep={
                firstWeekState.list?.site_id === site.id
                  ? firstWeekProgress(firstWeekState.list.steps).next
                  : null
              }
              onOpenSource={(id, kind) =>
                askRunsRef.current.openSource(id, kind)
              }
              onOpenOrder={(id) => askRunsRef.current.openOrder(id)}
              onReviewDraft={
                mayDraft
                  ? (draft, saved) =>
                      askRunsRef.current.reviewDraft({
                        talk: ask.talk,
                        draft,
                        saved,
                      })
                  : undefined
              }
            />
          )}
          {openDocument && documents ? (
            <DocumentDialog
              api={documents.api}
              documentId={openDocument}
              online={sites.online}
              notify={notify}
              onClose={() => setOpenDocument(null)}
            />
          ) : null}
          {settings !== "assets" ? null : (
            <>
              <RowMenu
                locations={locations}
                assets={assets}
                siteName={site.name}
                onAssetForm={treeDrawer ? closeTray : undefined}
                onEditCode={labelActions.editCode}
                onPrint={
                  labelActions.print
                    ? (record) => labelActions.print?.([record], "batch")
                    : undefined
                }
                onFlag={
                  mayFlag
                    ? (id) =>
                        raiseFlag({ location_id: id, near_asset_id: null })
                    : undefined
                }
              />
              <FlagDialogs flags={flags} site={flagSite} />
              <MoveDialog locations={locations} siteName={site.name} />
            </>
          )}
          {settings === "assets" ? labelActions.layer : null}
          {leaving && isLeaveGuarded(page) ? (
            <LeaveDialog
              intro={leaveIntro(page, site.name)}
              onStay={() => {
                setLeaving(null);
                setLanding(null);
                leaveStay.current?.();
                leaveStay.current = null;
              }}
              onLeave={() => {
                setLeaving(null);
                leaveStay.current = null;
                leaving();
              }}
            />
          ) : null}
          {askLeaving ? (
            <LeaveDialog
              intro={askLeaving.intro}
              checking={askLeaving.checking ? t("web.ask.checking") : undefined}
              onStay={askPrompt.cancel}
              onLeave={() =>
                void resumeAsked(askLeaving.intro, askLeaving.asked)
              }
            />
          ) : null}
          {draftLeaving ? (
            <LeaveDialog
              intro={draftLeaving.intro}
              onStay={() => {
                setDraftLeaving(null);
                setLanding(null);
                draftLeaving.stay?.();
              }}
              onLeave={() => {
                setDraftLeaving(null);
                draftLeaving.go();
              }}
            />
          ) : null}
          {commandMenu ? (
            <CommandMenu
              commands={commands}
              siteName={site.name}
              narrow={sheet}
              trigger={commandMenu.trigger}
              onRun={runCommand}
              onClose={closeCommandMenu}
            />
          ) : null}
          <ReportDeliverySheet
            delivery={reportDelivery}
            report={settings === "reports" && pms.may.read ? reportShown : null}
            onOpenFigure={
              reportPage?.kind === "report"
                ? (figure) => void viewer.openRecords(figure)
                : standardReport
                  ? reportDelivery.showRecords
                  : undefined
            }
          />
          {standardReport && reportShown ? (
            <HandoverRecordsSheet
              delivery={reportDelivery}
              report={reportShown}
              onOpenOrder={openHandoverOrder}
            />
          ) : null}
          {libraryAt === site.id && settings === "reports" && pms.may.read ? (
            <ReportLibrary
              key={`${assetTypes.identity.personId}:${site.id}:${session.rolesAt[site.code]?.join(",")}:${session.companyRole}`}
              siteId={site.id}
              siteName={site.name}
              timeZone={site.time_zone}
              personId={assetTypes.identity.personId}
              admin={mayHere(session, "editSites")}
              online={sites.online}
              onSignedOut={sites.onSitesChanged}
              onClose={() => {
                setLibraryAt(null);
                // Sharing, a deletion or a restore there may change this report.
                if (reportPage?.kind === "report") void viewer.recheck();
                if (reportPage?.kind === "run") void runViewer.recheck();
              }}
              current={reportCurrent}
              tab={reportPage ? "reports" : "views"}
              onOpenBacklogView={(view) =>
                guard(() => {
                  setReportPlace(null);
                  compareBacklogNow();
                  backlog.show(view);
                  setReportView("backlog");
                })
              }
              onOpenPmView={(view) =>
                guard(() => {
                  setReportPlace(null);
                  pmCompliance.openView(view);
                  setReportView("pm-compliance");
                })
              }
              onOpenReport={(id, view) =>
                guard(() => {
                  if (sites.online) reportOpenings.recorded(id);
                  showSavedReport(id, view);
                })
              }
              onStartReport={(report) =>
                guard(() => showBuilder({ kind: "new", ...report }))
              }
              onOpenDraft={({ id }) =>
                guard(() => showBuilder({ kind: "draft", id }))
              }
              onOpenSnapshot={({ id }) =>
                guard(() =>
                  setReportPlace({
                    kind: "snapshot",
                    siteId: site.id,
                    id,
                    tab: null,
                    records: null,
                  }),
                )
              }
            />
          ) : null}
          <ToastRegion />
          <Toast
            message={toastFor(toasts.now, visitKey)}
            onWait={toastsWait ? toastWaits : undefined}
            onWarningWait={warningWait}
            onDone={clearToast}
          />
        </div>
      </ShellContexts>
    </AuditContext.Provider>
  );
}

/** The review and tray-row contexts, together so the tree keeps its depth. */
function ShellContexts({
  account,
  review,
  mailTray,
  webhooksTray,
  machineFeedsTray,
  agentsTray,
  importTray,
  fullExportTray,
  children,
}: {
  account: {
    session: Session;
    email: string | undefined;
    organisation: string;
  };
  review: ReviewContextValue;
  mailTray: ContextType<typeof MailServiceTrayContext>;
  webhooksTray: ContextType<typeof WebhooksTrayContext>;
  machineFeedsTray: ContextType<typeof MachineFeedsTrayContext>;
  agentsTray: ContextType<typeof AgentsTrayContext>;
  importTray: ContextType<typeof ImportTrayContext>;
  fullExportTray: ContextType<typeof FullExportTrayContext>;
  children: ReactNode;
}) {
  return (
    <ReviewContext.Provider value={review}>
      <MailServiceTrayContext.Provider value={mailTray}>
        <AgentsTrayContext.Provider value={agentsTray}>
          <ImportTrayContext.Provider value={importTray}>
            <FullExportTrayContext.Provider value={fullExportTray}>
              <WebhooksTrayContext.Provider value={webhooksTray}>
                <MachineFeedsTrayContext.Provider value={machineFeedsTray}>
                  <ProfileProvider {...account}>{children}</ProfileProvider>
                </MachineFeedsTrayContext.Provider>
              </WebhooksTrayContext.Provider>
            </FullExportTrayContext.Provider>
          </ImportTrayContext.Provider>
        </AgentsTrayContext.Provider>
      </MailServiceTrayContext.Provider>
    </ReviewContext.Provider>
  );
}
