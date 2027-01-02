import { t } from "@hum/i18n/mobile";
import { labelsPdf } from "@hum/labels/pdf";
import {
  type AssetTypesView,
  appRequestSender,
  assetCommandAction,
  buildAssetTree,
  type CloseOutProblem,
  CODE_MESSAGES,
  can,
  currentRole,
  currentSite,
  DEFAULT_SITE_REQUESTS,
  defaultPrioritySetting,
  flagsHeld,
  GUEST_WORK_ACTIONS,
  hasPersonalList,
  type InviteGuestRequest,
  type LabelRecord,
  type LabelRef,
  labelLink,
  labelRecordsUnder,
  labelToken,
  mayHere,
  mayRecheckFinding,
  mayWaiveRecheck,
  notificationSettingsCopy,
  pickableAssetTypes,
  pmCapabilities,
  pmCoverageExceptionRole,
  type Role,
  readScannedLabel,
  roles,
  type Session,
  type SessionLoss,
  sessionFromView,
  siteMediaOf,
  siteToday,
  subTypesFor,
} from "@hum/session";
import {
  type DeviceStore,
  httpTransport,
  TransportError,
} from "@hum/sync/device";
import type { NativePlatform } from "@hum/tokens";
import { useNetworkState } from "expo-network";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Alert, AppState, Linking, StyleSheet, View } from "react-native";
import { actorOf } from "./actor.ts";
import type { PhoneProposals } from "./agent-proposals/phone.ts";
import { useAgentProposals } from "./agent-proposals/useAgentProposals.ts";
import { AiFeaturesScreen } from "./ai/AiFeaturesScreen";
import { AiSettingsScreen } from "./ai/AiSettingsScreen";
import { useApprovals } from "./approvals/useApprovals.ts";
import { trackWholeSites } from "./approvals/whole-sites.ts";
import { useAskHum } from "./ask/AskHum";
import { AssetTypesScreen } from "./asset-types/AssetTypesScreen";
import { assetTypesApi } from "./asset-types/api.ts";
import type { Saved } from "./asset-types/cache.ts";
import { phoneTypesCache } from "./asset-types/storage.ts";
import { assetRefusal } from "./assets/copy.ts";
import {
  changeAssetDowntime,
  saveAssetDowntime,
  stopsByAsset,
} from "./assets/downtime.ts";
import { nameplateApi } from "./assets/nameplate-api.ts";
import { PictureAccess } from "./assets/picture";
import { pictureKeeper } from "./assets/picture-shelf.ts";
import {
  assetEventsOf,
  assetsOf,
  commandAsset,
  editAssets,
  placeNamesOf,
} from "./assets/store.ts";
import { AuditTrailScreen } from "./audit/AuditTrailScreen";
import { auditApi } from "./audit/api.ts";
import {
  type AwayExport,
  type AwayNotice,
  watchAwayExport,
} from "./audit/away.ts";
import { exporting } from "./audit/copy.ts";
import { localEditsFor } from "./audit/local.ts";
import { accessKey, auditMemory } from "./audit/memory.ts";
import type { RecordPick } from "./audit/model.ts";
import { ExportNotice } from "./audit/notice";
import { shareAuditCsv } from "./audit/share-csv.ts";
import type { AuditEntryView } from "./audit/types.ts";
import type { AuditAccess } from "./audit/ui";
import { authApi } from "./auth/api.ts";
import { firstRun, noSite, signOut } from "./auth/copy.ts";
import { newDeviceId } from "./auth/device-id.ts";
import type { Profile } from "./auth/profile.ts";
import {
  credentialFetch,
  devBuild,
  humReplies,
  humWrites,
  mayCarryCredentials,
} from "./auth/server.ts";
import {
  type CheckEvent,
  nextCheck,
  RECHECK_MS,
  type SessionCheck,
} from "./auth/session-check.ts";
import { explained, type LossReason, lossIn } from "./auth/session-loss.ts";
import {
  deviceId as loadDeviceId,
  markRecordingOffline,
  phonePeople,
  phoneRequestReadMarks,
  phoneVoicePreference,
  wasRecordingOffline,
} from "./auth/storage.ts";
import { AuthFrame, PrimaryButton } from "./auth/ui";
import { AutomationScreen } from "./automation/AutomationScreen.tsx";
import { backlogApi } from "./backlog/api.ts";
import { backlogChangeStore } from "./backlog/change-store.ts";
import { backlogScope, backlogStore } from "./backlog/store.ts";
import { backlogViewsApi } from "./backlog/views-api.ts";
import { type PhoneCommentAccess, PhoneComments } from "./comments/Thread";
import { AssetCostRollup } from "./cost/AssetCostRollup";
import { costApi } from "./cost/api.ts";
import { CostPanel } from "./cost/CostPanel";
import { timeApi } from "./cost/time-api.ts";
import { documentsApi } from "./documents/api.ts";
import { DocumentsAccess } from "./documents/DocumentsEntry";
import { documentKeeper } from "./documents/document-shelf.ts";
import {
  pendingDocumentNotesCount,
  usePendingDocumentNotesCount,
  useRefusedDocumentNotes,
} from "./documents/offline-notes.ts";
import type { FirstWeekStore } from "./first-week/store.ts";
import { aiNow } from "./first-week/suggestion.ts";
import { pulledFrom } from "./first-week/sync.ts";
import { useFirstWeek } from "./first-week/useFirstWeek.ts";
import { assetFlagsOf, flagPhotoSource } from "./flags/api.ts";
import type { PhoneFlags } from "./flags/FlagsScreen";
import {
  addAssetFromFlag,
  attachAfterRefusal,
  commandFlag,
  editFlag,
  type FlagNode,
  flagPhotoOf,
  flagsOf,
  leaveRefusal,
  raiseFlag,
} from "./flags/store.ts";
import { phoneFlagTip } from "./flags/tip-storage.ts";
import type { PhoneHome } from "./home/phone-home.ts";
import { homePinsApi } from "./home/pins-api.ts";
import { type HomeOpeners, usePhoneHome } from "./home/usePhoneHome.ts";
import type { InboxActions } from "./inbox/InboxTab";
import {
  clashesOf,
  decisionFields,
  hasInbox,
  inboxOf,
  jobsToChoose,
  lateOf,
  type RecentChoices,
  rememberChoice,
  reviewOf,
  settleFields,
} from "./inbox/model.ts";
import {
  NotificationSettingsMenu,
  NotificationSettingsScreen,
} from "./inbox/NotificationSettingsScreen";
import { useNotifications } from "./inbox/useNotifications.ts";
import { lookUpLabel } from "./labels/api.ts";
import { labelCopy as labelWords } from "./labels/copy.ts";
import { EditCode } from "./labels/EditCode";
import { phoneLabelFonts, preparePdf } from "./labels/handoff.ts";
import {
  type LabelVia,
  matchOutcome,
  type OpenedLabel,
  savedMatches,
  scanOnPhone,
  serverScan,
} from "./labels/lookup.ts";
import { PrintScreen } from "./labels/PrintScreen";
import { type PhonePrint, printRecord } from "./labels/print.ts";
import { type ScanResolution, ScanScreen } from "./labels/ScanScreen";
import { LabourSettingsScreen } from "./labour/LabourSettingsScreen";
import type { AssetsData } from "./locations/AssetsTab";
import { refusalText } from "./locations/copy.ts";
import { editLocations, locationsOf } from "./locations/store.ts";
import { metersApi } from "./meters/api.ts";
import type { MetersContext } from "./meters/context.ts";
import { MetersGroup } from "./meters/MetersGroup";
import { meterLoad, type Scan, scanOf } from "./meters/view.ts";
import { partsApi as createPartsApi } from "./parts/api.ts";
import { assetFitCache, assetTypeFitCache } from "./parts/fit-model.ts";
import { PurchaseApprovalSettingsScreen } from "./parts/PurchaseApprovalSettingsScreen.tsx";
import { phonePurchases } from "./parts/purchase-order-api.ts";
import { transferQueue } from "./parts/transfer-queue.ts";
import { manageableSites, newPeopleMemory } from "./people/model.ts";
import { PeopleScreen } from "./people/PeopleScreen";
import { shareLink } from "./people/ui";
import { complianceApi } from "./pm-compliance/api.ts";
import { coverageApi } from "./pm-compliance/coverage-api.ts";
import { coverageAt } from "./pm-compliance/coverage-store.ts";
import { PM_COMPLIANCE_START } from "./pm-compliance/model.ts";
import { recoveryPlanApi } from "./pm-compliance/recovery-plan-api.ts";
import { phoneCompliance } from "./pm-compliance/storage.ts";
import { complianceStore } from "./pm-compliance/store.ts";
import { complianceViewsApi } from "./pm-compliance/views-api.ts";
import { pmsApi } from "./pms/api.ts";
import { pmReadCache } from "./pms/contents.ts";
import { pmDraftsApi } from "./pms/drafts/api.ts";
import { pmMetersOf } from "./pms/meter-facts.ts";
import { pmSetupMeters } from "./pms/meter-setup.ts";
import { refusalText as pmRefusalText } from "./pms/model.ts";
import type { PhonePms } from "./pms/PmsScreen";
import { routeNodesOf } from "./pms/route-store.ts";
import {
  discardSkip,
  pmNodesOf,
  pmOutcomesOf,
  pmStatusReader,
  sitePmShare,
  skipPmCycle,
  withdrawSkip,
} from "./pms/store.ts";
import { usePushRegistration, usePushTap } from "./push/phone";
import { phoneArrangement } from "./reports/arrangement-storage.ts";
import { combinedReportSource } from "./reports/combined-report-api.ts";
import { customReportApi } from "./reports/custom-report-api.ts";
import { customReportStore } from "./reports/custom-report-store.ts";
import { exportStore } from "./reports/export-store.ts";
import { reportLibraryApi } from "./reports/library-api.ts";
import { overviewApi } from "./reports/overview-api.ts";
import { overviewStore } from "./reports/overview-store.ts";
import { shareReportCsv } from "./reports/share-report-csv.ts";
import {
  assetReportOf,
  requestSignInRequired,
} from "./requests/asset-report.ts";
import {
  MyRequests,
  MyRequestsEntry,
  ownRequests,
  type PhoneMyRequests,
} from "./requests/MyRequests";
import {
  reportPhotoIds,
  requestsOf,
  decisionFields as triageDecisionFields,
} from "./requests/model.ts";
import { queuedRequests, resumeRequestSends } from "./requests/offline.ts";
import { savedReportPlace } from "./requests/place.ts";
import {
  type ReportNotice,
  ReportProblemSheet,
} from "./requests/ReportProblemSheet";
import type { PhoneRequests } from "./requests/RequestsSection";
import {
  type RequesterReportSeed,
  requesterReportApi,
} from "./requests/report-api.ts";
import { prepareReportPhotos } from "./requests/report-media.ts";
import type { SimilarAccess } from "./requests/SimilarRequests";
import { requestUpdates } from "./requests/unread.ts";
import { useSuggestions } from "./requests/useSuggestions.ts";
import type { StoreStatus } from "./shell/copy";
import { DevGroup } from "./shell/DevGroup";
import { PhoneShell } from "./shell/PhoneShell";
import { previewAs } from "./shell/session";
import { type ManageOverlay, screenLost, sheetGroups } from "./shell/sheet.ts";
import { liveStatus, type Preview, previewStatuses } from "./shell/sync";
import { ShellProvider, ShellStatusProvider } from "./shell/ui";
import { notOnDevice } from "./sites/copy.ts";
import { mayOpenSite, withSavedSite } from "./sites/open.ts";
import { SitesScreen } from "./sites/SitesScreen";
import { openPhoneStore } from "./sync";
import {
  type LaneStatus,
  pendingOf,
  type SyncLane,
  syncLane,
} from "./sync/lane.ts";
import type { TokenLoss } from "./sync/person-store.ts";
import { correctsWork } from "./work-orders/approval.ts";
import {
  approvalsApi,
  approvalsReader,
  seenApi,
} from "./work-orders/approvals-saved.ts";
import {
  answerFinding,
  checklistOf,
  recordResult,
  signOffChecklist,
  unassignedReadings,
} from "./work-orders/checklist.ts";
import { componentCorrectionOf } from "./work-orders/close-out-correction.ts";
import { draftRefusal } from "./work-orders/close-out-draft-model.ts";
import { isValueField, problemText } from "./work-orders/close-out-model.ts";
import { closeOutCopy, workOrderCopy } from "./work-orders/copy.ts";
import { estimateSource } from "./work-orders/estimated-cost.ts";
import {
  guestInviteOutcome,
  inviteGuestApi,
} from "./work-orders/guest-invite.ts";
import {
  attachFile,
  deleteFile,
  keepPurchaseCommentPhoto,
  readPart,
} from "./work-orders/media-files.ts";
import { emptySchedule } from "./work-orders/model.ts";
import { addOtherCost, otherCostChoices } from "./work-orders/other-cost.ts";
import { phoneKitJournal } from "./work-orders/part-kit-journal.ts";
import { hasQueuedKit, queuePartKit } from "./work-orders/part-kit-queue.ts";
import { peaksApi } from "./work-orders/peaks-api.ts";
import {
  completeCheckpoint,
  recordRouteReading,
  routeRunOf,
  skipCheckpoint,
} from "./work-orders/route-run.ts";
import {
  completionDates,
  fixSync,
  similarReader,
} from "./work-orders/similar-fixes.ts";
import { onCursorRefused, summaryApi } from "./work-orders/similar-summary.ts";
import { phoneSummaries } from "./work-orders/similar-summary-storage.ts";
import {
  changeReadiness,
  closeOutDraftShown,
  closeOutLedgerOf,
  closeOutListsKnown,
  closeOutSettingOf,
  closeOutShown,
  closeOutStateOf,
  closeOutUnchanged,
  completeWithCloseOut,
  componentsKnownOf,
  confirmCloseOutDraft,
  confirmCloseOutFor,
  confirmedCrewTime,
  confirmWithCloseOut,
  correctCloseOut,
  createWorkOrder,
  crewsOf,
  discardRefusal,
  dismissCloseOutDraft,
  eventsOf,
  holdReasonsOf,
  labourSettingOf,
  lateCloseOutShown,
  moveWithCloseOut,
  overridePriority,
  partSuggestionsOf,
  planWorkOrder,
  putOnHold,
  saveCloseOut,
  shiftsOf,
  sitePeopleOf,
  startCommands,
  subTypesOf,
  takesConfirm,
  timeSheetOf,
  undoHold,
  workOrderRemoved,
  workOrdersOf,
} from "./work-orders/store.ts";
import {
  createAndStartFromToday,
  startFromToday,
  stopFromToday,
  type TodayInput,
  todayOf,
} from "./work-orders/today.ts";
import type { PhoneWorkOrders } from "./work-orders/WorkOrdersScreen";
import { weekApi } from "./work-orders/week-api.ts";
import {
  breakInOrdersOf,
  pendingMovesOf,
  reportInputsOf,
  weekLockOf,
  weekRowsOf,
  withAnswer,
} from "./work-orders/week-lock.ts";
import {
  phoneApprovals,
  phoneWeekPms,
} from "./work-orders/week-pms-storage.ts";

const next = <T,>(items: readonly T[], item: T) =>
  items[(items.indexOf(item) + 1) % items.length] as T;

export function SignedIn({
  platform,
  profile,
  token,
  via,
  onProfile,
  onLost,
  onSignOut,
  onDesignTokens,
}: {
  platform: NativePlatform;
  profile: Profile;
  token: string;
  via: "boot" | "sign-in" | "setup";
  onProfile: (change: (profile: Profile) => Profile) => void;
  /** Belongs to one session: it changes only when the token, server or person does. */
  onLost: (error: LossReason) => void;
  onSignOut: () => void;
  onDesignTokens: () => void;
}) {
  const { server } = profile;
  const personId = profile.view.person.id;
  const store = useRef<DeviceStore | null>(null);
  const [storeStatus, setStoreStatus] = useState<StoreStatus>({
    status: "opening",
  });
  const network = useNetworkState();
  const networkDown = network.isConnected === false;
  const [syncStatus, setSyncStatus] = useState<LaneStatus>({
    pending: 0,
    saved: 0,
    uploading: null,
    connection: networkDown ? "offline" : "online",
    failureId: null,
  });
  const { connection } = syncStatus;
  const [role, setRole] = useState<Role | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [screen, setScreen] = useState<ManageOverlay | null>(null);
  /** What People & roles goes back to, when a first-week step opened it. */
  const [peopleBack, setPeopleBack] = useState<string>();
  useEffect(() => {
    if (screen === null) setPeopleBack(undefined);
  }, [screen]);
  const [notificationBack, setNotificationBack] = useState<"settings" | null>(
    null,
  );
  /** The rule a pause notice opened, at the site it was pressed at. */
  const [pausedRule, setPausedRule] = useState<{
    id: string;
    siteId: string;
  } | null>(null);
  useEffect(() => {
    if (screen !== "automation") setPausedRule(null);
  }, [screen]);
  const [auditRecord, setAuditRecord] = useState<RecordPick | null>(null);
  const [typeFrom, setTypeFrom] = useState<{
    typeId: string;
    assetName: string;
  } | null>(null);
  useEffect(() => {
    if (screen !== "asset-types") setTypeFrom(null);
  }, [screen]);
  const [labelScreen, setLabelScreen] = useState<
    | {
        kind: "print";
        records: readonly LabelRecord[];
        initial: readonly LabelRecord[];
      }
    | { kind: "scan" }
    | { kind: "report"; id: string; report: RequesterReportSeed }
    | { kind: "code"; record: LabelRecord }
    | null
  >(null);
  const [pendingScan, setPendingScan] = useState<
    (OpenedLabel & { siteId: string }) | null
  >(null);
  const [shownScan, setShownScan] = useState<OpenedLabel | null>(null);
  /**
   * Opened from a record's `Open in audit trail`: that record, and where to
   * go back to. An agent's opens the trail filtered to the agent (#573).
   */
  const [auditFrom, setAuditFrom] = useState<{
    record: RecordPick | null;
    actor?: { id: string; name: string };
    back: ManageOverlay | null;
  } | null>(null);
  /** Back from an agent's trail: that agent's page opens again. */
  const [auditAgent, setAuditAgent] = useState<string | null>(null);
  /** A background export left preparing on the Audit trail, followed while away (#74). */
  const [awayExport, setAwayExport] = useState<AwayExport | null>(null);
  const [exportNotice, setExportNotice] = useState<AwayNotice | null>(null);
  const [exportNoticeBottom, setExportNoticeBottom] = useState(0);
  const [assetsVisible, setAssetsVisible] = useState(false);
  const [catalog, setCatalog] = useState<{
    scope: string;
    saved: Saved<AssetTypesView> | null;
  } | null>(null);
  const resetApprovals = useRef<
    ((sites: readonly string[]) => void) | undefined
  >(undefined);
  const [wholeSites, setWholeSites] = useState<readonly string[]>([]);
  /** Bumped after every local write and sync, so screens read the store again. */
  const [revision, setRevision] = useState(0);
  const refresh = useRef(() => {});
  const refreshKeptDocuments = useRef(() => {});
  const askAgain = useRef(() => {});
  const reportSends = useRef<ReturnType<typeof resumeRequestSends> | null>(
    null,
  );
  const recentChoices = useRef<RecentChoices>(new Map());
  const lane = useRef<SyncLane | null>(null);
  const [similarSync] = useState(() =>
    fixSync((trigger, finished) => {
      if (lane.current) lane.current.sync(trigger, finished);
      else finished?.(false, "skipped");
    }),
  );
  const linkUp = useRef(!networkDown);
  linkUp.current = !networkDown;
  const offlineAtEdit = useRef(false);
  offlineAtEdit.current = networkDown || connection === "offline";
  const wasOffline = useRef(networkDown);
  useEffect(() => {
    lane.current?.setLink(!networkDown);
    if (wasOffline.current && !networkDown) askAgain.current();
    wasOffline.current = networkDown;
  }, [networkDown]);
  const syncIdentity = profile.view.sync_identity;
  const firstWeekNow = useRef<FirstWeekStore | null>(null);
  const callbacks = useRef({ onProfile, onLost });
  callbacks.current = { onProfile, onLost };

  useEffect(() => {
    let live = true;
    // The session these requests go out for, whoever is signed in when one
    // is answered.
    const { onLost } = callbacks.current;
    let opened: DeviceStore;
    try {
      opened = openPhoneStore(server, personId, () => offlineAtEdit.current);
    } catch (err) {
      console.error("phone store failed to open:", err);
      setStoreStatus({
        status: "failed",
        error: err instanceof Error ? err.message : String(err),
      });
      return;
    }
    store.current = opened;
    const whole = trackWholeSites(opened, setWholeSites);
    const stopHearing = humReplies.subscribe(server, () =>
      opened.heardFromHum(),
    );
    setStoreStatus({ status: "ready", pending: pendingOf(opened) });
    const lost = (error: TokenLoss | SessionLoss) => {
      if (!live) return;
      // A guest's access ended (#176): Hum says why on the session check.
      if (error === "guest_access_ended") void ask();
      else onLost(error);
    };
    const keepPictures = pictureKeeper({
      store: opened,
      personId,
      server,
      token,
      send: credentialFetch(server, devBuild),
    });
    const keptDocuments = documentKeeper({
      server,
      personId,
      token,
      send: credentialFetch(server, devBuild),
      readAccess: () => opened.access(),
      restorePending: () => opened.restorePending(),
      syncIdentity,
    });
    refreshKeptDocuments.current = keptDocuments.refresh;
    const transport = onCursorRefused(
      httpTransport({
        syncIdentity,
        baseUrl: server,
        token: () => token,
        fetch: credentialFetch(server, devBuild),
      }),
      () => phoneSummaries.clear(server, personId),
    );
    const reports = resumeRequestSends(
      opened,
      personId,
      requesterReportApi(server, token).send,
      () => started.sync(),
      lost,
    );
    reportSends.current = reports;
    const started = syncLane({
      syncIdentity,
      store: opened,
      transport: {
        ...transport,
        async pull(request, signal) {
          try {
            const answer = await transport.pull(request, signal);
            firstWeekNow.current?.pulled(pulledFrom(answer));
            return answer;
          } catch (error) {
            if (
              live &&
              error instanceof TransportError &&
              error.refusedCursors?.length
            )
              resetApprovals.current?.(error.refusedCursors);
            throw error;
          }
        },
      },
      readPart,
      deleteFile,
      linkUp: linkUp.current,
      active:
        AppState.currentState == null || AppState.currentState === "active",
      onStatus: (status) => {
        setStoreStatus({ status: "ready", pending: status.pending });
        setSyncStatus(status);
        setRevision((r) => r + 1);
      },
      onSynced: () => {
        whole.synced();
        callbacks.current.onProfile((p) => ({ ...p, syncedAt: Date.now() }));
        // Roles changed elsewhere reach this phone with its next sync (#67).
        ask();
        if (live) {
          firstWeekNow.current?.synced();
          keepPictures();
          keptDocuments.refresh();
          void reports
            .afterSync()
            .catch((err: unknown) =>
              console.error("could not resume saved request:", err),
            );
        }
      },
      onLost: lost,
    });
    lane.current = started;
    started.sync();

    let check: SessionCheck = "done";
    let timer: ReturnType<typeof setInterval> | undefined;
    let sessionRequest = 0;
    let latestSessionAnswer = 0;
    function ask() {
      const request = ++sessionRequest;
      return authApi(server)
        .session(token, syncIdentity)
        .then((answer) => {
          const loss = lossIn(answer);
          if (!live) {
            // The app closes this screen before it knows why the session
            // ended, so an answer that says why still counts.
            if (loss && explained(loss)) onLost(loss);
            return;
          }
          if (request < latestSessionAnswer) return;
          latestSessionAnswer = request;
          if (answer.kind === "ok") {
            started.serverAnswered();
            callbacks.current.onProfile((p) => ({ ...p, view: answer.value }));
          } else if (loss) {
            started.retire();
            lost(loss);
          }
          move({ type: "answer", answer });
        });
    }
    const move = (event: CheckEvent) => {
      const was = check;
      check = nextCheck(check, event);
      if (check === "failing")
        timer ??= setInterval(() => move({ type: "tick" }), RECHECK_MS);
      else {
        clearInterval(timer);
        timer = undefined;
      }
      if (check === "due" && was !== "due") ask();
    };
    const foreground = AppState.addEventListener("change", (now) => {
      started.setActive(now === "active");
      if (now === "active") move({ type: "foreground" });
    });
    if (via === "boot") {
      check = "due";
      ask();
    }
    refresh.current = () => {
      started.sync();
      ask();
    };
    askAgain.current = ask;

    return () => {
      live = false;
      reports.stop();
      reportSends.current = null;
      // Audit answers live only as long as this person's session here (#74).
      auditMemory.clear();
      assetFitCache.clearAll();
      assetTypeFitCache.clearAll();
      keptDocuments.stop();
      refreshKeptDocuments.current = () => {};
      recentChoices.current.clear();
      started.retire();
      foreground.remove();
      clearInterval(timer);
      refresh.current = () => {};
      askAgain.current = () => {};
      lane.current = null;
      store.current = null;
      stopHearing();
      opened.close();
    };
  }, [server, personId, token, via, syncIdentity]);

  const confirmSignOut = () => {
    const leave = () => {
      approvals?.close();
      lane.current?.retire();
      onSignOut();
    };
    const pending =
      (store.current ? pendingOf(store.current) : 0) +
      pendingDocumentNotesCount();
    if (pending === 0) return leave();
    Alert.alert(signOut.title(pending), signOut.body, [
      { text: signOut.cancel, style: "cancel" },
      { text: signOut.confirm, onPress: leave },
    ]);
  };

  const session = sessionFromView(profile.view, profile.siteCode ?? undefined);
  const siteId = session ? currentSite(session).id : null;
  const ready = storeStatus.status === "ready";
  // A guest's phone holds only their site and the work assigned to them
  // (#176), so they read what it holds.
  const guest = session?.guest !== undefined;
  const mayReadRecords =
    session !== null && (guest || mayHere(session, "readSiteRecords"));
  // A screen the refreshed roles (or the development preview) no longer
  // offer at this site closes (#67).
  const previewed =
    __DEV__ && role && session ? previewAs(role, session) : session;
  const offered =
    previewed === null
      ? []
      : sheetGroups(previewed).flatMap((g) =>
          g.rows.flatMap((r) => (r.kind === "screen" ? [r.id] : [])),
        );
  const lostScreen =
    screen !== null &&
    screenLost(screen, session, previewed, pausedRule?.siteId);
  // Before the shell's effects: a tapped push that switches site opens its own
  // screen there, and this must not close that one.
  useLayoutEffect(() => {
    if (lostScreen) setScreen(null);
  }, [lostScreen]);
  // The open site went away with a role change: keep the site it fell back to,
  // so getting the old one back later doesn't switch sites under the person.
  const fellBack =
    session !== null &&
    profile.siteCode !== null &&
    session.currentSiteCode !== profile.siteCode
      ? session.currentSiteCode
      : null;
  useEffect(() => {
    if (fellBack) onProfile((p) => ({ ...p, siteCode: fellBack }));
  }, [fellBack, onProfile]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: revision marks a write or sync the store ref can't show
  const nodes = useMemo(
    () =>
      ready && mayReadRecords && siteId && store.current
        ? locationsOf(store.current, siteId)
        : [],
    [ready, mayReadRecords, siteId, revision],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: revision marks changes read through the store ref
  const assetEvents = useMemo(
    () =>
      ready && mayReadRecords && siteId && store.current
        ? assetEventsOf(store.current, siteId)
        : [],
    [ready, mayReadRecords, siteId, revision],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: revision marks changes read through the store ref
  const placeNames = useMemo(
    () =>
      ready && mayReadRecords && siteId && store.current
        ? placeNamesOf(store.current, siteId)
        : new Map<string, string>(),
    [ready, mayReadRecords, siteId, revision],
  );
  const held = session?.rolesAt[session.currentSiteCode] ?? [];
  // biome-ignore lint/correctness/useExhaustiveDependencies: revision marks changes read through the store ref
  const recordInbox = useMemo(
    () =>
      ready && mayReadRecords && siteId && store.current
        ? inboxOf(store.current, siteId, held, recentChoices.current, personId)
        : {
            items: [],
            needsReview: 0,
            review: [],
            sent: [],
            discardOnly: false,
          },
    [ready, mayReadRecords, siteId, revision, held.join(), personId],
  );
  const refusedNotes = useRefusedDocumentNotes(session?.currentSiteCode);
  const pendingNotes = usePendingDocumentNotesCount();
  const inbox =
    session && ready && refusedNotes.length > 0
      ? {
          ...recordInbox,
          documentNotes: refusedNotes,
          needsReview: recordInbox.needsReview + refusedNotes.length,
        }
      : recordInbox;
  // The notification feed (#409), kept here so the Inbox badge counts on every tab.
  const notifications = useNotifications({
    server,
    token,
    personId,
    siteId,
    mayReadPurchases: !guest && held.some((role) => can(role, "readPurchases")),
    mayPreparePurchases:
      !guest && held.some((role) => can(role, "preparePurchases")),
    maySetUpWebhooks: !guest && held.some((role) => can(role, "setUpWebhooks")),
    mayBuildRules:
      !guest && held.some((role) => can(role, "buildAutomationRules")),
    enabled: session !== null && !guest && hasInbox(held),
    online: connection === "online" && !networkDown,
    syncedAt: profile.syncedAt,
  });
  // Read through a ref: a new approvals store would drop a typed rejection.
  const recountApprovals = useRef(notifications.recount);
  recountApprovals.current = notifications.recount;
  // Outside agents' proposals (#572), kept here for the Inbox row and badge on every tab.
  const agentProposals = useAgentProposals({
    server,
    token,
    siteId,
    enabled: session !== null && !guest && hasInbox(held),
    online: connection === "online" && !networkDown,
    syncedAt: profile.syncedAt,
  });
  // Self-hosted push (#414): this session's device, and a tapped push.
  usePushRegistration({ platform, server, token, siteId });
  const [pushTap, clearPushTap] = usePushTap();
  const [thisDevice, setThisDevice] = useState<string | null>(null);
  const resolveDevice = useCallback(() => {
    loadDeviceId().then(setThisDevice, () => setThisDevice(""));
  }, []);
  useEffect(resolveDevice, [resolveDevice]);
  const similar = useMemo(() => similarReader(server, token), [server, token]);
  const similarAccess = [guest, ...held].join("/");
  const similarSummaries = useMemo(
    () =>
      siteId
        ? {
            api: summaryApi(server, token),
            open: () =>
              phoneSummaries.open({
                server,
                personId,
                siteId,
                access: similarAccess,
              }),
          }
        : undefined,
    [server, token, personId, siteId, similarAccess],
  );
  const organisationId = profile.view.organisation.id;
  const people = useMemo(
    () =>
      newPeopleMemory(
        thisDevice
          ? phonePeople.cache({
              server,
              personId,
              organisationId,
              deviceId: thisDevice,
            })
          : null,
      ),
    [server, personId, organisationId, thisDevice, token],
  );
  useLayoutEffect(() => () => people.retire(), [people]);
  useLayoutEffect(() => {
    people.retain(manageableSites(profile.view).map((site) => site.id));
  }, [profile.view, people]);
  // Money is read live per session and kept in memory only (#416); a new
  // token or server makes a new reader so old answers can't land.
  const costReader = useMemo(() => costApi(server, token), [server, token]);
  const timeReader = useMemo(() => timeApi(server, token), [server, token]);
  const purchaseOrder = useMemo(
    () => phonePurchases(server, token),
    [server, token],
  );
  const [openPartId, setOpenPartId] = useState<string | null>(null);
  const onLocalWrite = useCallback(() => {
    const opened = store.current;
    if (!opened) return;
    setStoreStatus({ status: "ready", pending: pendingOf(opened) });
    setRevision((r) => r + 1);
    lane.current?.sync();
  }, []);
  const guestCountEndsOn = session?.guest?.ends_on;
  const guestCountTimeZone = session ? currentSite(session).time_zone : null;
  const partsApi = useMemo(
    () =>
      createPartsApi(server, token, {
        kitJournal: phoneKitJournal(server),
        transferActor: personId,
        ...(guestCountEndsOn && guestCountTimeZone && siteId
          ? {
              guestCountScope: {
                store: () => store.current,
                person: personId,
                site: siteId,
                endsOn: guestCountEndsOn,
                timeZone: guestCountTimeZone,
              },
            }
          : {}),
        movementDevice: { store: () => store.current, onWrite: onLocalWrite },
      }),
    [
      server,
      token,
      personId,
      onLocalWrite,
      siteId,
      guestCountEndsOn,
      guestCountTimeZone,
    ],
  );
  const meterApi = useMemo(
    () => (siteId ? metersApi(server, token, siteId) : null),
    [server, token, siteId],
  );
  const [meterScan, setMeterScan] = useState<Scan | null>(null);
  const typesScope = `${server}|${personId}|${siteId}`;
  const typeCache = useMemo(
    () => (siteId ? phoneTypesCache({ server, personId, siteId }) : null),
    [server, personId, siteId],
  );
  // The week's PM answers saved for this person and site (#533).
  const weekPmsSaved = useMemo(
    () =>
      siteId
        ? {
            cache: phoneWeekPms.cache({ server, personId, siteId }),
            siteId,
          }
        : null,
    [server, personId, siteId],
  );
  const diskCatalog = useMemo(() => typeCache?.list() ?? null, [typeCache]);
  const backlogFor = backlogScope(session, personId);
  const compliance = useMemo(
    () =>
      siteId && backlogFor
        ? complianceStore({
            api: complianceApi(server, token, siteId),
            cache: phoneCompliance.cache({
              server,
              personId,
              siteId,
              access: backlogFor,
            }),
            now: Date.now,
            onLost: callbacks.current.onLost,
          })
        : null,
    [server, token, personId, siteId, backlogFor],
  );
  useEffect(() => () => compliance?.close(), [compliance]);
  const readsCoverage = backlogFor !== null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: another person's stores share nothing with these
  const coverageHere = useMemo(
    () =>
      siteId && readsCoverage
        ? coverageAt({
            api: coverageApi(server, token, siteId),
            onLost: callbacks.current.onLost,
          })
        : null,
    [server, token, personId, siteId, readsCoverage],
  );
  const mayExceptPm =
    pmCoverageExceptionRole([
      ...held,
      ...(session?.companyRole ? [session.companyRole] : []),
    ]) !== null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: other roles read coverage again, in a store of their own
  const pmCoverage = useMemo(
    () => coverageHere?.(mayExceptPm) ?? null,
    [coverageHere, mayExceptPm, backlogFor],
  );
  useEffect(() => () => pmCoverage?.close(), [pmCoverage]);
  const recoveryPlan = useMemo(
    () =>
      siteId && backlogFor ? recoveryPlanApi(server, token, siteId) : null,
    [server, token, siteId, backlogFor],
  );
  const backlog = useMemo(
    () =>
      siteId && backlogFor
        ? backlogStore({
            api: backlogApi(server, token, siteId),
            now: Date.now,
            onLost: callbacks.current.onLost,
          })
        : null,
    [server, token, siteId, backlogFor],
  );
  useEffect(() => () => backlog?.close(), [backlog]);
  const homeInsight = useRef<PhoneHome["insight"] | null>(null);
  const backlogChange = useMemo(
    () =>
      siteId && backlogFor
        ? backlogChangeStore({
            api: backlogApi(server, token, siteId),
            now: Date.now,
            onLost: callbacks.current.onLost,
            onSaved: (choice) => void homeInsight.current?.settle(choice),
          })
        : null,
    [server, token, siteId, backlogFor],
  );
  useEffect(() => () => backlogChange?.close(), [backlogChange]);
  // Every sync reads the session again; only a different one hides Ask Hum's
  // answers while they are checked.
  const sessionRead = useMemo(
    () => JSON.stringify(profile.view),
    [profile.view],
  );
  const askHum = useAskHum({
    server,
    token,
    personId,
    siteId: backlogFor ? siteId : null,
    held,
    refreshed: sessionRead,
    syncedAt: profile.syncedAt,
    online: connection === "online" && !networkDown,
    onSignedOut: (error) => callbacks.current.onLost(error),
  });
  const homeOpeners = useRef<HomeOpeners>({});
  const phoneHome = usePhoneHome({
    server,
    token,
    personId,
    siteId,
    session: __DEV__ && role && session ? previewAs(role, session) : session,
    online: connection === "online" && !networkDown,
    onLost: (error) => callbacks.current.onLost(error),
    onInsightSaved: (choice) => void backlogChange?.settle(choice),
    dataChanged: humWrites.subscribe,
    openers: homeOpeners,
  });
  homeInsight.current = phoneHome?.insight ?? null;
  const firstWeek = useFirstWeek({
    server,
    token,
    personId,
    session,
    online: connection === "online" && !networkDown,
    onLost: (error) => callbacks.current.onLost(error),
  });
  firstWeekNow.current = firstWeek;
  const reportsOverview = useMemo(() => {
    if (!siteId || !backlogFor) return null;
    const api = overviewApi(server, token, siteId);
    const pins = homePinsApi(server, token, siteId);
    const lost = callbacks.current.onLost;
    return {
      overview: overviewStore({
        api,
        saved: phoneArrangement({ server, personId, siteId }),
        now: Date.now,
        onLost: lost,
      }),
      exporter: exportStore({
        api: api.runs,
        newId: newDeviceId,
        share: shareReportCsv,
        onLost: lost,
      }),
      views: backlogViewsApi(server, token, siteId),
      pmViews: complianceViewsApi(server, token, siteId),
      pins,
      library: reportLibraryApi(server, token, siteId),
      reader: customReportStore({
        api: customReportApi(server, token, siteId),
        pins,
        newId: newDeviceId,
        onLost: lost,
      }),
      combined: combinedReportSource(server, token, siteId, lost),
      onLost: lost,
    };
  }, [server, token, personId, siteId, backlogFor]);
  useEffect(
    () => () => {
      reportsOverview?.overview.close();
      reportsOverview?.exporter.close();
      reportsOverview?.reader.close();
    },
    [reportsOverview],
  );
  const homeShowsReports =
    held.includes("Manager") || held.includes("Supervisor");
  useEffect(() => {
    if (!homeShowsReports || !compliance) return;
    if (connection !== "online" || networkDown) return;
    const load = () => {
      void compliance.loadSummary(PM_COMPLIANCE_START);
      void backlog?.load();
    };
    load();
    const foreground = AppState.addEventListener("change", (now) => {
      if (now === "active") load();
    });
    return () => foreground.remove();
  }, [homeShowsReports, compliance, backlog, connection, networkDown]);
  const cached = catalog?.scope === typesScope ? catalog.saved : diskCatalog;
  const types = mayReadRecords ? (cached?.value.types ?? null) : null;
  const typesCount = types ? pickableAssetTypes(types).length : null;
  const me = profile.view.person;
  const assetNodes = useMemo(() => {
    void revision;
    return ready && mayReadRecords && siteId && store.current
      ? assetsOf(store.current, siteId, {
          types,
          me: { person_id: me.id, name: me.name },
        })
      : [];
  }, [ready, mayReadRecords, siteId, revision, types, me.id, me.name]);
  const assetStops = useMemo(() => {
    void revision;
    return ready && mayReadRecords && siteId && store.current
      ? stopsByAsset(store.current, siteId)
      : null;
  }, [ready, mayReadRecords, siteId, revision]);
  const meterMe = useMemo(
    () => ({ id: me.id, name: me.name }),
    [me.id, me.name],
  );
  const actorRole = session ? actorOf(session, me).role : null;
  const flagActor = useMemo(
    () => ({ id: me.id, name: me.name, role: actorRole }),
    [me.id, me.name, actorRole],
  );
  const mayFlag = session !== null && mayHere(session, "flagEquipment");
  const mayHandleFlags =
    session !== null && mayHere(session, "handleEquipmentFlag");
  // Only the flags this person holds now: a role change shows at once, before
  // the pull that downloads the site again in the new view (#98).
  // biome-ignore lint/correctness/useExhaustiveDependencies: revision marks changes read through the store ref
  const flagNodes = useMemo(
    (): FlagNode[] =>
      ready && mayReadRecords && siteId && store.current
        ? flagsHeld(flagsOf(store.current, siteId, flagActor), {
            personId: me.id,
            siteId,
            may: { flag: mayFlag, handle: mayHandleFlags },
          })
        : [],
    [
      ready,
      mayReadRecords,
      siteId,
      revision,
      me.id,
      me.name,
      mayFlag,
      mayHandleFlags,
    ],
  );
  // A guest isn't told of an approval, and Hum refuses their start itself.
  const approvals = useMemo(
    () =>
      siteId && mayReadRecords && !guest
        ? approvalsReader({
            read: approvalsApi(server, token, siteId),
            reports: {
              store: () => store.current,
              send: seenApi({ server, personId, siteId }, token),
            },
            cache: phoneApprovals.cache({ server, personId, siteId }),
            now: () => new Date(),
            onChange: () => setRevision((r) => r + 1),
          })
        : null,
    [server, token, personId, siteId, mayReadRecords, guest],
  );
  // A decision or a reassignment changes what waits, so Hum counts it again.
  const refreshOrders = useCallback(() => {
    approvals?.load();
    recountApprovals.current();
  }, [approvals]);
  const workApprovals = useApprovals({
    device: ready ? store.current : null,
    revision,
    wholeSites,
    notifications,
    refreshOrders,
    server,
    token,
    personId,
    held,
    siteId: ready && mayReadRecords && !guest && !role ? siteId : null,
    online: connection === "online" && !networkDown,
    syncedAt: profile.syncedAt,
  });
  useLayoutEffect(() => {
    resetApprovals.current = workApprovals?.store.refusedCursors;
  }, [workApprovals?.store]);
  useLayoutEffect(() => () => approvals?.close(), [approvals]);
  // Approvals aren't in sync, so each finished sync reads them again.
  useEffect(() => {
    void profile.syncedAt;
    const online = ready && connection === "online" && !networkDown;
    void approvals?.connect(online);
    if (online) approvals?.load();
  }, [approvals, profile.syncedAt, connection, networkDown, ready]);
  // Refresh the list with the restore marker even if the lane's next status
  // has yet to advance the revision.
  const restorePending = ready && (store.current?.restorePending() ?? false);
  const workOrderData = useMemo(() => {
    void restorePending;
    void revision;
    return ready && mayReadRecords && siteId && store.current
      ? workOrdersOf(
          store.current,
          siteId,
          flagActor,
          assetNodes,
          approvals?.known(),
        )
      : { orders: [], pending: [], setting: defaultPrioritySetting, holds: [] };
  }, [
    ready,
    mayReadRecords,
    siteId,
    revision,
    restorePending,
    flagActor,
    assetNodes,
    approvals,
  ]);
  const unassigned = useMemo(() => {
    const device = store.current;
    if (!device || !session || !mayHere(session, "settleAnyConflict"))
      return [];
    return siteId
      ? unassignedReadings(device, siteId, workOrderData.orders)
      : [];
  }, [session, workOrderData, siteId]);
  const reportPhotos = useMemo(() => {
    void revision;
    const device = store.current;
    return ready && !guest && mayReadRecords && siteId && device
      ? (id: string) => reportPhotoIds(device, siteId, id)
      : undefined;
  }, [ready, guest, mayReadRecords, siteId, revision]);
  const pmRecords = useMemo(() => {
    void revision;
    return ready && mayReadRecords && siteId && store.current
      ? {
          held: siteId in store.current.cursors(),
          origin: store.current.siteOrigin(siteId),
          nodes: pmNodesOf(store.current, siteId),
          outcomes: pmOutcomesOf(store.current, siteId),
          siteShare: sitePmShare(store.current, siteId),
        }
      : null;
  }, [ready, mayReadRecords, siteId, revision]);
  const pmMeters = useMemo(
    () =>
      pmRecords && siteId && store.current
        ? pmMetersOf(
            store.current,
            siteId,
            pmRecords.nodes.map((node) => node.pm),
            meterMe,
          )
        : undefined,
    [pmRecords, siteId, meterMe],
  );
  const pmFacts = useMemo(
    () =>
      pmRecords && {
        nodes: pmRecords.nodes,
        outcomes: pmRecords.outcomes,
        siteShare: pmRecords.siteShare,
        ...(pmMeters && { meters: pmMeters }),
        orders: workOrderData.orders,
        assets: assetNodes.map((asset) => ({
          id: asset.id,
          name: asset.name,
          code: asset.code,
          location: placeNames.get(asset.location_id) ?? null,
          state: asset.state,
        })),
      },
    [pmRecords, pmMeters, workOrderData.orders, assetNodes, placeNames],
  );
  const pmApi = useMemo(
    () => (siteId ? pmsApi(server, token, siteId) : null),
    [server, token, siteId],
  );
  const pmDocumentDetail = useMemo(
    () => documentsApi(server, token).detail,
    [server, token],
  );
  const pmOrigin = pmRecords?.origin;
  const pmReads = useMemo(
    () => (pmApi ? pmReadCache(pmOrigin) : null),
    [pmApi, pmOrigin],
  );
  const draftsApi = useMemo(
    () => (siteId ? pmDraftsApi(server, token, siteId) : null),
    [server, token, siteId],
  );
  const heldKey = held.join();
  const timeZone = session ? currentSite(session).time_zone : null;
  const requestsData = useMemo(() => {
    void revision;
    return ready && mayReadRecords && siteId && timeZone && store.current
      ? requestsOf(
          store.current,
          siteId,
          heldKey ? (heldKey.split(",") as Role[]) : [],
          new Date(),
          timeZone,
        )
      : null;
  }, [ready, mayReadRecords, siteId, revision, heldKey, timeZone]);
  const requestSuggestions = useSuggestions(
    server,
    token,
    siteId,
    requestsData,
    connection === "online" && !networkDown,
    profile.syncedAt,
  );
  const estimateSite =
    session && !guest && mayHere(session, "editWorkOrders") ? siteId : null;
  const estimates = useMemo(
    () => (estimateSite ? estimateSource(server, token, estimateSite) : null),
    [server, token, estimateSite],
  );
  // Locked weeks and Draft week (#175) are online only and never queue.
  const weekCalls = useMemo(
    () => (siteId ? weekApi(server, token, siteId) : null),
    [server, token, siteId],
  );
  const weekRecords = useMemo(() => {
    void revision;
    const device = store.current;
    if (!ready || !mayReadRecords || !siteId || !timeZone || !device)
      return null;
    const rows = weekRowsOf(device, siteId);
    const reportInputs =
      rows.weeks.length > 0 ? reportInputsOf(device, siteId) : null;
    return {
      rows,
      reportInputs,
      breakIn: reportInputs
        ? breakInOrdersOf(rows, timeZone, reportInputs)
        : new Set<string>(),
    };
  }, [ready, mayReadRecords, siteId, timeZone, revision]);
  const subTypes = useMemo(() => {
    void revision;
    return ready && store.current ? subTypesOf(store.current) : [];
  }, [ready, revision]);
  // The site's shifts, crews and people as last pulled, to plan offline (#157).
  const schedule = useMemo(() => {
    void revision;
    return ready && mayReadRecords && siteId && store.current
      ? {
          shifts: shiftsOf(store.current, siteId),
          crews: crewsOf(store.current, siteId),
          people: sitePeopleOf(store.current, siteId),
        }
      : emptySchedule;
  }, [ready, mayReadRecords, siteId, revision]);
  const flagTip = useMemo(
    () => phoneFlagTip(server, personId),
    [server, personId],
  );
  // Photos kept on an asset are the asset's, for every reader (#98): the open
  // asset page asks Hum for them, so pulls never carry a photo to a reader.
  const keptOnline = connection === "online";
  const keptOf = useMemo(
    () =>
      keptOnline
        ? async (assetId: string) => {
            const answer = await assetFlagsOf(server, token, assetId);
            return answer.kind === "ok" ? answer.value.kept_photos : null;
          }
        : undefined,
    [server, token, keptOnline],
  );
  const flagTree = useMemo(
    () => buildAssetTree(nodes, assetNodes),
    [nodes, assetNodes],
  );
  const pmRoutes = useMemo(() => {
    void revision;
    if (!pmRecords || !siteId || !store.current) return [];
    const retiredAt = new Map<string, string>();
    for (const event of assetEvents)
      if (event.to_state === "retired" && !retiredAt.has(event.asset_id))
        retiredAt.set(event.asset_id, event.created_at);
    return routeNodesOf(store.current, siteId, {
      path: (id) => {
        const path = flagTree.locations.path(id);
        return path.length > 0 ? path.map((place) => place.name) : null;
      },
      assets: assetNodes,
      places: placeNames,
      retiredAt,
      orders: workOrderData.orders,
      people: schedule.people,
      crews: schedule.crews,
      me: meterMe,
    });
  }, [
    pmRecords,
    siteId,
    revision,
    assetEvents,
    flagTree,
    assetNodes,
    placeNames,
    workOrderData.orders,
    schedule,
    meterMe,
  ]);
  const scannedRecord =
    pendingScan?.siteId === siteId && mayReadRecords
      ? pendingScan.record.kind === "asset"
        ? assetNodes.find((row) => row.id === pendingScan.record.id)
        : nodes.find((row) => row.id === pendingScan.record.id)
      : undefined;
  useEffect(() => {
    if (!pendingScan || !scannedRecord) return;
    const record = {
      ...pendingScan.record,
      name: scannedRecord.name,
      code: scannedRecord.code,
    };
    setShownScan({
      record,
      offline: pendingScan.offline,
      via: pendingScan.via,
    });
    setLabelScreen(null);
    setScreen(null);
    setAuditRecord({ table: record.kind, id: record.id, label: record.name });
    const scan = scanOf(record, pendingScan.via, Date.now());
    if (scan) setMeterScan(scan);
    setPendingScan(null);
  }, [pendingScan, scannedRecord]);
  useEffect(() => {
    if (
      !siteId ||
      !typeCache ||
      !mayReadRecords ||
      connection !== "online" ||
      screen === "asset-types"
    )
      return;
    if (!assetsVisible && typeCache.list()) return;
    let current = true;
    let latest = 0;
    const load = () => {
      const attempt = ++latest;
      void assetTypesApi(server, token, siteId)
        .list(true)
        .then((answer) => {
          if (!current || attempt !== latest || answer.kind !== "ok") return;
          const saved = { value: answer.value, savedAt: Date.now() };
          typeCache.saveList(saved.value, saved.savedAt);
          setCatalog({ scope: typesScope, saved });
        });
    };
    load();
    const foreground = AppState.addEventListener("change", (now) => {
      if (now === "active") load();
    });
    return () => {
      current = false;
      foreground.remove();
    };
  }, [
    assetsVisible,
    connection,
    mayReadRecords,
    screen,
    server,
    siteId,
    token,
    typeCache,
    typesScope,
  ]);
  const auditSite = session ? currentSite(session) : null;
  const auditShown =
    session && __DEV__ && role ? previewAs(role, session) : session;
  const maySeeAudit =
    auditShown !== null && mayHere(auditShown, "seeAuditTrail");
  const auditRoles = session
    ? accessKey(
        session.companyRole,
        session.rolesAt[session.currentSiteCode] ?? [],
      )
    : "";
  // Each asset's type drawing, for the Cost roll-up's scope chips (#650).
  const assetDrawing = useMemo(() => {
    const drawings = new Map((types ?? []).map((t) => [t.id, t.drawing]));
    return new Map(
      assetNodes.map((a) => [
        a.id,
        drawings.get(a.asset_type_id ?? "") ?? null,
      ]),
    );
  }, [types, assetNodes]);
  const typeNames = useMemo(
    () => new Map((types ?? []).map((t) => [t.id, t.name])),
    [types],
  );
  const writes = useSyncExternalStore(humWrites.subscribe, humWrites.current);
  // biome-ignore lint/correctness/useExhaustiveDependencies: revision marks the phone's own writes, read through the store ref
  const audit = useMemo((): AuditAccess | null => {
    if (!auditSite) return null;
    const siteHere = auditSite.id;
    return {
      api: auditApi(server, token, siteHere),
      scope: { server, personId, siteId: siteHere, access: auditRoles },
      siteName: auditSite.name,
      timeZone: auditSite.time_zone,
      online: connection === "online",
      maySee: maySeeAudit,
      writes,
      onOpenTrail: null,
      localEdits: (table, id) => {
        const opened = store.current;
        if (!opened) return [];
        return localEditsFor(
          opened.outbox(),
          { table, id, siteId: siteHere },
          {
            nameOf: (ref) => placeNames.get(ref) ?? typeNames.get(ref) ?? null,
            refusal: (reason, detail) =>
              table === "location"
                ? refusalText({ reason, detail })
                : table === "pm"
                  ? pmRefusalText({ change_id: "", reason, detail })
                  : assetRefusal({ reason, detail }),
          },
        );
      },
      unsent: (table, id) =>
        store.current
          ?.outbox()
          .some(
            ({ change }) =>
              change.op === "create" &&
              change.table === table &&
              change.record_id === id,
          ) ?? false,
      onGone: () => lane.current?.sync(),
      onLost,
    };
  }, [
    auditSite?.id,
    auditSite?.name,
    auditSite?.time_zone,
    server,
    token,
    personId,
    auditRoles,
    connection,
    maySeeAudit,
    writes,
    placeNames,
    typeNames,
    onLost,
    revision,
  ]);
  const mayOpenTrail =
    auditShown !== null &&
    mayHere(auditShown, "exportAuditTrail") &&
    mayHere(auditShown, "seeAuditTrail");
  // Only while this session may still export at the site it was started at.
  const awaySite = awayExport
    ? session?.sites.find((s) => s.id === awayExport.siteId)
    : undefined;
  const awaySession =
    session && awaySite ? { ...session, currentSiteCode: awaySite.code } : null;
  const mayFollowAway =
    awaySession !== null &&
    mayHere(awaySession, "exportAuditTrail") &&
    mayHere(awaySession, "seeAuditTrail");
  const onTrail = screen === "audit";
  useEffect(() => {
    if (!onTrail) return;
    setAwayExport((away) => (away?.siteId === siteId ? null : away));
    setExportNotice((notice) => (notice?.siteId === siteId ? null : notice));
  }, [onTrail, siteId]);
  useEffect(() => {
    if (
      !awayExport ||
      (onTrail && awayExport.siteId === siteId) ||
      connection !== "online"
    )
      return;
    if (!mayFollowAway) {
      setAwayExport(null);
      return;
    }
    return watchAwayExport(
      auditApi(server, token, awayExport.siteId),
      awayExport,
      {
        notice: (notice) => {
          setAwayExport(null);
          setExportNotice(notice);
        },
        lost: callbacks.current.onLost,
        done: () => setAwayExport(null),
      },
    );
  }, [awayExport, onTrail, siteId, connection, mayFollowAway, server, token]);
  const downloadAway = (notice: AwayNotice) => {
    setExportNotice(null);
    // The same authenticated file call as the trail's Download CSV.
    void auditApi(server, token, notice.siteId)
      .download(notice.job.id)
      .then(async (answer) => {
        if (answer.kind === "ok") {
          await shareAuditCsv(answer.value);
          return;
        }
        if (answer.kind === "refused") {
          const { error } = answer.error;
          if (error === "signed_out" || error === "session_ended")
            return onLost(error);
          if (error === "expired")
            return Alert.alert(exporting.expiredTitle, exporting.expiredBody, [
              { text: exporting.ok },
            ]);
        }
        throw new Error("download failed");
      })
      .catch(() =>
        Alert.alert(exporting.title, exporting.couldNotStart, [
          { text: exporting.ok },
        ]),
      );
  };
  const openAuditRecord = (entry: AuditEntryView): (() => void) | undefined => {
    const { table, recordId, name } = entry;
    const open =
      (table: RecordPick["table"], next: ManageOverlay | null) => () => {
        setAuditRecord({ table, id: recordId, label: name });
        setAuditFrom(null);
        setScreen(next);
      };
    switch (table) {
      case "asset":
        return assetNodes.some((node) => node.id === recordId)
          ? open(table, null)
          : undefined;
      case "location":
        return nodes.some((node) => node.id === recordId)
          ? open(table, null)
          : undefined;
      case "asset_type":
        return offered.includes("asset-types")
          ? open(table, "asset-types")
          : undefined;
      case "person":
        return offered.includes("people") ? open(table, "people") : undefined;
      case "site":
        return connection === "online" && offered.includes("sites")
          ? open(table, "sites")
          : undefined;
      default:
        return undefined;
    }
  };
  const recordAudit: AuditAccess | null = audit && {
    ...audit,
    openRecord: openAuditRecord,
    onOpenTrail: mayOpenTrail
      ? (record) => {
          if (
            screen === "people" ||
            screen === "agents" ||
            screen === "asset-types"
          )
            setAuditRecord(record);
          setAuditFrom({ record, back: screen });
          setScreen("audit");
        }
      : null,
    onOpenAgentTrail: mayOpenTrail
      ? (actor) => {
          setAuditFrom({ record: null, actor, back: screen });
          setScreen("audit");
        }
      : null,
  };

  const opened = store.current;
  const stockApi = useMemo(
    () => ({
      ...partsApi,
      transferRevision: profile.syncedAt ?? undefined,
      transferQueue:
        opened && siteId
          ? transferQueue(opened, siteId, () => {
              setStoreStatus({ status: "ready", pending: pendingOf(opened) });
              setRevision((r) => r + 1);
              lane.current?.sync();
            })
          : undefined,
    }),
    [partsApi, profile.syncedAt, opened, siteId],
  );
  if (!session) {
    const queued = opened ? queuedRequests(opened, null, new Set()) : [];
    return (
      <ShellProvider platform={platform}>
        <ShellStatusProvider
          status={liveStatus({
            ...syncStatus,
            syncedAt: profile.syncedAt,
            now: Date.now(),
            needsReview: queued.filter(
              (report) => report.sync === "needs_review",
            ).length,
          })}
        >
          <NoSite
            onSignOut={confirmSignOut}
            reports={
              opened && queued.length
                ? { store: opened, siteId: null, queued, onWrite: onLocalWrite }
                : null
            }
          />
        </ShellStatusProvider>
      </ShellProvider>
    );
  }
  const shown = __DEV__ && role ? previewAs(role, session) : session;
  const typesSite = currentSite(session);

  const openSite = (code: string): boolean => {
    const site = session.sites.find((s) => s.code === code);
    if (!site) return false;
    const onDevice = store.current?.record("site", site.id) !== undefined;
    if (!mayOpenSite({ onDevice }, connection)) {
      Alert.alert(
        notOnDevice.title(site.name),
        notOnDevice.body(currentSite(session).name),
        [{ text: notOnDevice.ok }],
      );
      return false;
    }
    onProfile((p) => ({ ...p, siteCode: code }));
    if (!onDevice) refresh.current();
    return true;
  };
  const myRequestSite = currentSite(shown);
  const myRequestRoles = shown.rolesAt[myRequestSite.code] ?? [];
  const requester = myRequestRoles.includes("Requester");
  const mayShowMyRequests =
    !shown.guest && (requester || myRequestRoles.includes("Viewer"));
  const photoLimit = opened?.record("site", myRequestSite.id)?.data
    .request_photo_limit;
  const myRequests =
    opened && mayShowMyRequests
      ? ownRequests(opened, myRequestSite.id, personId)
      : null;
  const myQueuedRequests =
    opened && !shown.guest
      ? queuedRequests(
          opened,
          myRequestSite.id,
          new Set(shown.sites.map(({ id }) => id)),
        )
      : [];
  const requestRead = phoneRequestReadMarks(server, personId);
  const myRequestUpdates =
    opened && requester
      ? requestUpdates(opened, myRequestSite.id, personId)
      : null;
  const unreadRequests = new Set(
    [...(myRequestUpdates ?? [])]
      .filter(([id, updates]) => requestRead.unread(id, updates))
      .map(([id]) => id),
  );
  const openRecord = (
    record: LabelRecord,
    via: LabelVia,
    targetSite = currentSite(session).id,
  ) => {
    if (record.kind === "part") {
      setLabelScreen(null);
      setOpenPartId(record.id);
      return;
    }
    const cached = opened?.record(record.kind, record.id);
    setPendingScan({
      record,
      siteId: targetSite,
      offline: connection !== "online",
      via,
    });
    if (!cached || cached.site_id !== targetSite) lane.current?.sync();
  };
  const saveLabelCode = (record: LabelRecord, code: string): string | null => {
    const siteId = currentSite(session).id;
    const saved = opened?.record(record.kind, record.id);
    if (
      !opened ||
      !mayHere(session, "editAssetsAndLocations") ||
      !saved ||
      saved.site_id !== siteId ||
      saved.data.deleted_at != null ||
      saved.data.state === "retired" ||
      typeof saved.data.code !== "string"
    )
      return labelWords.codeUnavailable;
    if (saved.data.code !== code) {
      if ([...nodes, ...assetNodes].some((row) => row.code === code))
        return CODE_MESSAGES.code_taken;
      opened.update(record.kind, record.id, { code });
      onLocalWrite();
    }
    setLabelScreen(null);
    return null;
  };
  const closeScan = () => {
    setPendingScan(null);
    setLabelScreen(null);
  };
  const reportApi = requesterReportApi(server, token);
  /** How this person may send a request at a site (Roles rule 7, #905). */
  const senderAt = (who: Session, site: { id: string; code: string }) =>
    appRequestSender(
      who.rolesAt[site.code] ?? [],
      requestSignInRequired(opened?.record("site", site.id)),
    );
  // A Requester's scan flows: staff scans open the record itself.
  const reportFromPhone = (ref: LabelRef): RequesterReportSeed | null => {
    if (!opened || session.guest) return null;
    const sites = session.sites.filter(
      (site) => senderAt(session, site) === "requester",
    );
    for (const site of sites) {
      const cached = savedReportPlace(opened, site.id, ref);
      if (!cached) continue;
      return {
        origin: "qr",
        ref,
        siteId: site.id,
        siteName: site.name,
        photoLimit: requestPhotoLimit(site.id),
        ...cached,
      };
    }
    if (!sites.some((site) => site.id === myRequestSite.id)) return null;
    return {
      origin: "qr",
      ref,
      siteId: myRequestSite.id,
      siteName: null,
      place: null,
      photoLimit: requestPhotoLimit(myRequestSite.id),
      paused: false,
    };
  };
  const requestPhotoLimit = (id: string): number => {
    const value = opened?.record("site", id)?.data.request_photo_limit;
    return typeof value === "number"
      ? value
      : DEFAULT_SITE_REQUESTS.request_photo_limit;
  };
  /** A scanned QR code: saved records first, then Hum when there's a connection. */
  const resolveScan = async (text: string): Promise<ScanResolution> => {
    if (!opened) return { outcome: "offline_miss" };
    const local = scanOnPhone({
      text,
      server,
      session,
      store: opened,
      openSiteId: currentSite(session).id,
      online: connection === "online",
    });
    if (local.outcome === "offline_miss") {
      const ref = readScannedLabel(text, server);
      const report = ref && reportFromPhone(ref);
      return report ? { outcome: "requester_report", report } : local;
    }
    if (local.outcome !== "ask_server") return local;
    const answer = await lookUpLabel(server, token, local.ref);
    if (answer.kind === "ok") {
      const scanned = serverScan(
        answer.value,
        session,
        currentSite(session).id,
      );
      if (scanned.outcome !== "no_access" && scanned.outcome !== "unknown")
        return scanned;
      const found = await reportApi.label(local.ref);
      if (found.kind === "ok") {
        const label = found.value;
        if (label.outcome === "public_form")
          return { outcome: "public_request", ref: local.ref };
        if (
          label.outcome === "requester_form" ||
          label.outcome === "requester_paused"
        ) {
          return {
            outcome: "requester_report",
            report: {
              origin: "qr",
              ref: local.ref,
              siteId: label.siteId,
              siteName: label.form.site,
              place: label.form.place,
              photoLimit: label.form.photo_limit,
              paused: label.outcome === "requester_paused",
            },
          };
        }
      }
      if (found.kind === "unreachable") {
        const report = reportFromPhone(local.ref);
        if (report) return { outcome: "requester_report", report };
      }
      if (
        found.kind === "refused" &&
        (found.error.error === "signed_out" ||
          found.error.error === "session_ended")
      )
        onLost(found.error.error);
      return scanned;
    }
    if (
      answer.kind === "refused" &&
      (answer.error.error === "signed_out" ||
        answer.error.error === "session_ended")
    )
      onLost(answer.error.error);
    if (answer.kind === "unreachable") {
      const report = reportFromPhone(local.ref);
      if (report) return { outcome: "requester_report", report };
    }
    return { outcome: "offline_miss" };
  };
  /** Requests like a report, for a sender who is staff at its site (#1693). */
  const similarFor = (
    id: string,
    report: RequesterReportSeed,
  ): SimilarAccess | undefined => {
    const site = session.sites.find((s) => s.id === report.siteId);
    if (!site || senderAt(session, site) !== "staff") return undefined;
    return {
      matches: (description) => reportApi.matches(report.ref, description, id),
      request: (request) => reportApi.request(report.siteId, request),
      content: mediaSource,
      timeZone: site.time_zone,
      online: connection === "online" && !networkDown,
    };
  };
  const sendReport = async (
    id: string,
    report: RequesterReportSeed,
    description: string,
    photos: readonly string[],
  ): Promise<ReportNotice | null> => {
    const site = session.sites.find(({ id }) => id === report.siteId);
    if (!opened || !site || senderAt(session, site) === null)
      return { tone: "redline", body: t("mobile.requests.mine.labelRefused") };
    if (photos.length > report.photoLimit)
      return {
        tone: "redline",
        body: t("mobile.requests.mine.photoLimit", {
          count: photos.length,
          limit: report.photoLimit,
        }),
      };

    const prepared = await prepareReportPhotos(server, personId, photos, {
      name: site.name,
      time_zone: site.time_zone,
      max_file_bytes: siteMediaOf(opened.record("site", site.id)?.data)
        .max_file_bytes,
    });
    if ("problem" in prepared)
      return { tone: "redline", body: prepared.problem };
    const label = labelToken(report.ref);
    const localReport = { label_token: label, description };
    let saved = false;
    try {
      const sends = reportSends.current;
      if (store.current !== opened || !sends) return null;
      if (offlineAtEdit.current && !opened.requestCopyRefused(id)) {
        opened.saveRequest(site.id, id, prepared.photos, localReport);
        saved = true;
        onLocalWrite();
        return null;
      }
      opened.keepRequestCopy(site.id, id, localReport, prepared.photos);
      saved = true;
      const pending = opened.pendingRequest(id);
      if (!pending) throw new Error("Saved request missing");
      const reply = await sends.postCopy(pending);
      if (store.current !== opened) return null;
      if (reply.kind === "refused") {
        const failure = reply.error;
        if (
          failure.error === "signed_out" ||
          failure.error === "session_ended"
        ) {
          return { tone: "redline", body: t("mobile.requests.report.failed") };
        }
        onLocalWrite();
        if (failure.error === "no_access")
          return {
            tone: "redline",
            body: t("mobile.requests.mine.labelRefused"),
          };
        if (failure.error === "paused")
          return {
            tone: "redline",
            body: t("mobile.requests.mine.labelPaused"),
          };
        if (
          failure.error === "label_limit" ||
          failure.error === "device_limit" ||
          failure.error === "network_limit"
        ) {
          const deadline = new Date(failure.free_at);
          const time = deadline.toLocaleTimeString([], {
            hour: "numeric",
            minute: "2-digit",
            timeZone: site.time_zone,
          });
          const body =
            failure.error === "network_limit"
              ? t("mobile.requests.report.networkLimit", { time })
              : t(
                  failure.error === "label_limit"
                    ? "mobile.requests.report.labelLimit"
                    : "mobile.requests.report.personLimit",
                  { count: failure.limit, time },
                );
          return { tone: "amber", body, time, retryAt: deadline.getTime() };
        }
        return { tone: "redline", body: t("mobile.requests.report.failed") };
      }
      onLocalWrite();
      return null;
    } finally {
      if (!saved) prepared.discard();
    }
  };
  /**
   * Makes the PDF on the phone, queues the print's record in the outbox (it
   * uploads when the phone syncs) and hands the PDF off. Never writes a record.
   */
  const printLabels = async (print: PhonePrint) => {
    if (!opened || !mayHere(session, "printQrLabels"))
      throw new Error("not allowed");
    const pdf = await labelsPdf({
      records: print.records,
      options: print.options,
      server,
      fonts: await phoneLabelFonts(),
    });
    const handOff = await preparePdf(pdf, print.handoff);
    opened.create("label_print", currentSite(session).id, printRecord(print));
    onLocalWrite();
    await handOff();
  };
  const locations: AssetsData = {
    nodes,
    assets: assetNodes,
    types,
    nameplateReader: nameplateApi(server, token, currentSite(session).id),
    loading:
      storeStatus.status === "opening" ||
      (opened?.record("site", currentSite(session).id) === undefined &&
        connection === "online" &&
        syncStatus.failureId === null),
    edit: opened
      ? (edit) => {
          const result = editLocations(opened, currentSite(session).id, edit);
          if (result.ok) onLocalWrite();
          return result;
        }
      : null,
    editAsset: opened
      ? (edit) => {
          if (!mayHere(session, "editAssetsAndLocations"))
            return { ok: false, problem: "not_allowed" };
          const result = editAssets(opened, currentSite(session).id, edit);
          if (result.ok) onLocalWrite();
          return result;
        }
      : null,
    commandAsset: opened
      ? (id, command) => {
          if (!mayHere(session, assetCommandAction[command.kind]))
            return { ok: false, problem: "not_allowed" };
          const result = commandAsset(
            opened,
            currentSite(session).id,
            id,
            command,
          );
          if (result.ok) onLocalWrite();
          return result;
        }
      : null,
    events: assetEvents,
    nameOf: (id) => placeNames.get(id) ?? "—",
    mayMove: mayHere(session, "moveAsset"),
    mayRetire: mayHere(session, "retireAsset"),
    mayScore: mayHere(session, "scoreCriticality"),
    personName: me.name,
    timeZone: currentSite(session).time_zone,
    audit: recordAudit,
    labels: {
      scan: () => setLabelScreen({ kind: "scan" }),
      editCode: mayHere(session, "editAssetsAndLocations")
        ? (record) => setLabelScreen({ kind: "code", record })
        : undefined,
      opened: shownScan,
      dismissOpened: () => setShownScan(null),
      print: mayHere(session, "printQrLabels")
        ? (initial) =>
            setLabelScreen({
              kind: "print",
              records: labelRecordsUnder(
                buildAssetTree(nodes, assetNodes),
                null,
              ),
              initial,
            })
        : undefined,
    },
    review: (table, id) => (opened ? reviewOf(opened, inbox, table, id) : null),
    clashes: (table, id) => (opened ? clashesOf(opened, inbox, table, id) : []),
    late: (table, id) => (opened ? lateOf(opened, inbox, table, id) : null),
  };
  const flagged = (result: { ok: boolean }) => {
    if (result.ok) onLocalWrite();
    return result;
  };
  const flags: PhoneFlags | undefined =
    opened && (mayFlag || mayHandleFlags)
      ? {
          flags: flagNodes,
          mayFlag,
          mayHandle: mayHandleFlags,
          personId: me.id,
          siteId: currentSite(session).id,
          siteName: currentSite(session).name,
          timeZone: currentSite(session).time_zone,
          online: connection === "online",
          places: nodes.map((node) => ({
            id: node.id,
            name: node.name,
            code: node.code,
            path: flagTree.locations
              .path(node.id)
              .map((l) => l.name)
              .join(" › "),
          })),
          assets: assetNodes,
          photoOf: (id) => flagPhotoOf(opened, id),
          raise: (draft) =>
            flagged(
              raiseFlag(opened, currentSite(session).id, draft),
            ) as ReturnType<typeof raiseFlag>,
          edit: (id, changes, photo) =>
            flagged(
              editFlag(opened, currentSite(session).id, id, changes, photo),
            ) as ReturnType<typeof editFlag>,
          withdraw: (id) =>
            flagged(
              commandFlag(
                opened,
                currentSite(session).id,
                id,
                { kind: "withdraw" },
                flagActor,
              ),
            ) as ReturnType<typeof commandFlag>,
          dismiss: (id, reason) =>
            flagged(
              commandFlag(
                opened,
                currentSite(session).id,
                id,
                { kind: "dismiss", reason },
                flagActor,
              ),
            ) as ReturnType<typeof commandFlag>,
          attach: (id, assetId) =>
            flagged(
              commandFlag(
                opened,
                currentSite(session).id,
                id,
                { kind: "attach", asset_id: assetId, from: "waiting" },
                flagActor,
              ),
            ) as ReturnType<typeof commandFlag>,
          nameplate: nameplateApi(server, token, currentSite(session).id),
          addAsset: (id, asset, keepPhoto) =>
            flagged(
              addAssetFromFlag(
                opened,
                currentSite(session).id,
                id,
                asset,
                keepPhoto,
                flagActor,
              ),
            ) as ReturnType<typeof addAssetFromFlag>,
          attachAfterRefusal: (flag, assetId) =>
            flagged(
              attachAfterRefusal(
                opened,
                currentSite(session).id,
                flag,
                assetId,
              ),
            ) as ReturnType<typeof attachAfterRefusal>,
          leave: (flag) => {
            leaveRefusal(opened, flag);
            onLocalWrite();
          },
          // The flag form can only use a location this phone holds, so it never asks Hum.
          scanLabel: (text) =>
            scanOnPhone({
              text,
              server,
              session,
              store: opened,
              openSiteId: currentSite(session).id,
              online: false,
            }),
          savedLabels: (query) =>
            savedMatches({
              query,
              session,
              store: opened,
              openSiteId: currentSite(session).id,
            }),
          tip: flagTip,
          // The shell shows the save on its message card.
          onSaved: () => {},
        }
      : undefined;
  const written = <R extends { ok: boolean }>(result: R): R => {
    if (result.ok) onLocalWrite();
    return result;
  };
  // A close-out that stops may have saved what was typed: draw what the phone
  // holds now either way.
  const drawn = <R,>(result: R): R => {
    onLocalWrite();
    return result;
  };
  // Doc rule 9: the open site's largest file, from its synced row.
  const fileLimit = (on: DeviceStore) => ({
    name: currentSite(session).name,
    max_file_bytes: siteMediaOf(
      on.record("site", currentSite(session).id)?.data,
    ).max_file_bytes,
    time_zone: currentSite(session).time_zone,
  });
  const workRoles: Role[] = [
    ...(shown.rolesAt[shown.currentSiteCode] ?? []),
    ...(shown.companyRole ? [shown.companyRole] : []),
  ];
  const todayInput = (now: Date): TodayInput => ({
    siteId: currentSite(shown).id,
    actor: actorOf(shown, flagActor),
    roles: workRoles,
    guest,
    assets: assetNodes,
    timeZone: currentSite(shown).time_zone,
    now,
    approvals: approvals?.known(),
  });
  const starts = (on: DeviceStore) =>
    startCommands(on, {
      siteId: currentSite(shown).id,
      actor: flagActor,
      assets: assetNodes,
      approvals: () => approvals?.known(),
    });
  const correctedOnWeb: InboxActions["correctedOnWeb"] = (change) =>
    opened !== null &&
    change.table === "work_order" &&
    correctsWork(Object.keys(change.fields)) &&
    starts(opened).correctedOnWeb(change.record_id);
  const meterContext =
    siteId && opened && meterApi
      ? (notify: MetersContext["notify"]): MetersContext => {
          const online = connection === "online" && !networkDown;
          return {
            store: opened,
            session,
            siteId,
            me: meterMe,
            timeZone: currentSite(session).time_zone,
            online,
            api: meterApi,
            load: meterLoad({
              syncedAt: profile.syncedAt,
              failed: syncStatus.failureId !== null,
              online,
            }),
            savedAt: profile.syncedAt,
            revision,
            scan: meterScan,
            retry: () => lane.current?.sync("try-again"),
            wrote: onLocalWrite,
            synced: () => lane.current?.sync(),
            notify,
          };
        }
      : null;
  const pmMay = pmCapabilities(workRoles, guest);
  const statusReader =
    opened &&
    siteId &&
    pmApi &&
    pmStatusReader(
      () => (store.current === opened ? opened : null),
      siteId,
      pmOrigin,
      pmApi.detail,
      () => setRevision((r) => r + 1),
      pmDocumentDetail,
    );
  const pms: PhonePms | undefined =
    opened &&
    pmRecords &&
    pmFacts &&
    pmApi &&
    draftsApi &&
    pmReads &&
    siteId &&
    pmMay.read &&
    statusReader
      ? {
          siteId,
          siteName: currentSite(shown).name,
          timeZone: currentSite(shown).time_zone,
          today: siteToday(new Date(), currentSite(shown).time_zone),
          held: pmRecords.held,
          online: connection === "online" && !networkDown,
          failed: syncStatus.failureId !== null,
          facts: pmFacts,
          routes: pmRoutes,
          may: pmMay,
          crews: schedule.crews.filter((crew) => crew.archived_at === null),
          subTypes: subTypesFor(subTypes, "preventive"),
          api: { ...pmApi, detail: statusReader.detail },
          origin: pmOrigin,
          beginApproval: statusReader.beginApproval,
          drafts: draftsApi,
          partsApi,
          me: shown.person.name,
          reads: pmReads,
          rememberStatus: (status, command, pending) => {
            if (store.current === opened && status.site_id === siteId)
              opened.rememberPmStatus(status, command, pending);
          },
          audit: recordAudit,
          skip: (pmId, target, reason, becausePaused) =>
            written(skipPmCycle(opened, pmId, target, reason, becausePaused)),
          withdraw: (changeId) => {
            const withdrawn = withdrawSkip(opened, changeId);
            if (withdrawn) onLocalWrite();
            return withdrawn;
          },
          discard: (changeId) => {
            discardSkip(opened, changeId);
            onLocalWrite();
          },
          refresh: onLocalWrite,
          onLost,
          meters: pmSetupMeters(opened, siteId, meterMe, meterContext),
        }
      : undefined;
  const phoneProposals: PhoneProposals = {
    api: agentProposals.api,
    online: agentProposals.online,
    offlineSince: profile.syncedAt,
    decided: agentProposals.decided,
    undone: agentProposals.undone,
    sync: onLocalWrite,
  };
  const proposalsShown = !guest && hasInbox(held);
  const mediaSource = (id: string) =>
    mayCarryCredentials(server, devBuild)
      ? {
          uri: `${server}/api/media/${encodeURIComponent(id)}/content`,
          // i18n-ignore: HTTP authorization scheme
          headers: { authorization: `Bearer ${token}` },
        }
      : null;
  const workOrders: PhoneWorkOrders | undefined =
    opened && mayReadRecords
      ? {
          seenRejection: !role ? approvals?.seen : undefined,
          today: hasPersonalList({ guest, shown })
            ? {
                ...(workRoles.includes("Technician") && {
                  onTheSpot: {
                    siteId: currentSite(shown).id,
                    start: (work) =>
                      written(
                        createAndStartFromToday(
                          opened,
                          todayInput(new Date()),
                          work,
                        ),
                      ),
                    scan: (text) =>
                      scanOnPhone({
                        text,
                        server,
                        session: shown,
                        store: opened,
                        openSiteId: currentSite(shown).id,
                        online: false,
                      }),
                  },
                }),
                read: (now) => todayOf(opened, todayInput(now)),
                start: (id, checks) =>
                  written(
                    startFromToday(opened, todayInput(new Date()), id, checks),
                  ),
                stop: (id, timer) =>
                  written(
                    stopFromToday(opened, todayInput(new Date()), id, timer),
                  ),
                lastSyncedAt: profile.syncedAt,
              }
            : null,
          orders: workOrderData.orders,
          restorePending,
          similar: {
            reader: similar,
            sync: similarSync,
            summaries: similarSummaries,
            completions: () => completionDates(opened, workOrderData.pending),
          },
          partIssueAccess: siteId
            ? { siteId, api: partsApi, revision }
            : undefined,
          reservationClient: partsApi.reservations,
          refreshReservations: onLocalWrite,
          kitSyncRevision: profile.syncedAt,
          kitQueued: (id) => hasQueuedKit(opened, id),
          queueKit: (id, command) => {
            if (
              !mayHere(session, "kitPartReservations") ||
              !queuePartKit(opened, id, command)
            )
              return false;
            onLocalWrite();
            return true;
          },
          subTypes,
          eventsOf: (id) => eventsOf(opened, id, workOrderData.pending),
          serviceBookings:
            connection === "online" && !networkDown
              ? purchaseOrder.serviceBookings
              : undefined,
          costOf: (id, revision) => (
            <CostPanel
              key={`${held.join("|")}#${id}`}
              refreshKey={`${profile.syncedAt}/${revision}`}
              api={costReader}
              scope={
                siteId ? { record: "work_order", id, siteId, personId } : null
              }
              timeZone={currentSite(session).time_zone}
              online={connection === "online" && !networkDown}
            />
          ),
          assets: assetNodes,
          assetTypes: types ?? [],
          places: nodes.map((node) => ({
            id: node.id,
            name: node.name,
            code: node.code,
            path: flagTree.locations
              .path(node.id)
              .map((l) => l.name)
              .join(" › "),
          })),
          siteName: currentSite(session).name,
          timeZone: currentSite(session).time_zone,
          prioritySetting: workOrderData.setting,
          may: (action) =>
            guest
              ? GUEST_WORK_ACTIONS.includes(action)
              : mayHere(shown, action),
          create: (input, override) =>
            written(
              createWorkOrder(opened, currentSite(session).id, input, override),
            ),
          edit: (id, changes) => written(starts(opened).edit(id, changes)),
          correctedOnWeb: (id) => starts(opened).correctedOnWeb(id),
          move: (id, move) => written(starts(opened).move(id, move)),
          overridePriority: (id, change) =>
            written(overridePriority(opened, id, change)),
          readiness: (id, command) =>
            written(changeReadiness(opened, id, command)),
          holds: workOrderData.holds,
          holdReasons: holdReasonsOf(opened, currentSite(session).id).reasons,
          timeCategories: labourSettingOf(opened, currentSite(session).id)
            .categories,
          timeSheetOf: (id, nowIso) =>
            timeSheetOf(opened, id, workOrderData.holds, nowIso),
          crewTime: (nowIso) =>
            confirmedCrewTime(opened, currentSite(session).id, nowIso),
          putOnHold: (order, reasonKey, note) =>
            written(putOnHold(opened, order, reasonKey, note)),
          resumeWork: (workOrderId, holdId) => {
            const changeId = starts(opened).resume(workOrderId, holdId);
            if (changeId) onLocalWrite();
            return changeId;
          },
          undoHold: (hold) => {
            const outcome = undoHold(opened, hold);
            if (outcome !== "refused") onLocalWrite();
            return outcome;
          },
          logTime: (order, entry) =>
            written(starts(opened).logTime(order, entry)),
          time: guest ? null : timeReader,
          estimate: estimates && {
            source: estimates,
            syncedAt: profile.syncedAt,
          },
          otherCost: {
            currency: currentSite(shown).currency,
            categories: otherCostChoices(opened, currentSite(shown).id),
            add: (order, input) =>
              written(
                addOtherCost(opened, order, input, new Date().toISOString(), {
                  id: personId,
                  roles: workRoles,
                  crews: schedule.crews,
                }),
              ),
          },
          personName: session.person.name,
          stopsOf: (assetId) => assetStops?.get(assetId) ?? [],
          downtime: {
            record: (input) => {
              saveAssetDowntime(opened, currentSite(session).id, input);
              onLocalWrite();
            },
            change: (id, command) => {
              changeAssetDowntime(opened, id, command);
              onLocalWrite();
            },
          },
          schedule,
          personId,
          roles: workRoles,
          guest,
          ...(!guest &&
            mayHere(shown, "inviteContractorGuest") && {
              inviteGuest: {
                today: siteToday(new Date(), currentSite(shown).time_zone),
                invite: async (request: InviteGuestRequest) =>
                  guestInviteOutcome(
                    server,
                    await inviteGuestApi(server, token)(
                      currentSite(shown).id,
                      request,
                    ),
                  ),
                share: (url: string) =>
                  shareLink(url, workOrderCopy.guestShareTitle),
              },
            }),
          plan: (id, changes, status, reason) =>
            written(planWorkOrder(opened, id, changes, status, reason)),
          discard: (order) => {
            if (!order.refusal) return;
            discardRefusal(opened, order.refusal);
            onLocalWrite();
          },
          removed: (id) => workOrderRemoved(opened, id),
          review: (table, id) => reviewOf(opened, inbox, table, id),
          late: (table, id) => lateOf(opened, inbox, table, id),
          audit: recordAudit,
          media: {
            itemsOf: (id) => opened.mediaOn("work_order", id),
            roles: shown.rolesAt[shown.currentSiteCode] ?? [],
            guest,
            personId,
            limit: fileLimit(opened),
            attach: async (id, taken, draft) => {
              const result = await attachFile(
                opened,
                server,
                personId,
                {
                  ...taken,
                  siteId: currentSite(session).id,
                  workOrderId: id,
                },
                fileLimit(opened),
                draft,
              );
              if (
                result.ok &&
                taken.kind === "recording" &&
                (networkDown || connection === "offline")
              ) {
                try {
                  markRecordingOffline(server, result.media_id);
                } catch {
                  // The note still saves; offline Complete provides another sync signal.
                }
              }
              return written(result);
            },
            content: mediaSource,
            reportPhotos,
            peaks: (id) =>
              mayCarryCredentials(server, devBuild)
                ? peaksApi(server, token)(id)
                : Promise.resolve(null),
          },
          checklist: {
            read: (order) =>
              checklistOf(opened, order, {
                id: personId,
                name: session.person.name,
              }),
            record: (order, step, input) =>
              written(
                recordResult(
                  opened,
                  order,
                  step,
                  input,
                  new Date().toISOString(),
                ),
              ),
            signOff: (order) =>
              written(
                signOffChecklist(opened, order, new Date().toISOString(), {
                  id: personId,
                  name: session.person.name,
                }),
              ),
            canReadAgain: (order) =>
              mayRecheckFinding(order, personId, schedule.crews, workRoles),
            canWaive: mayWaiveRecheck(workRoles),
            heldRecheck: (resultId) =>
              inbox.sent.findLast(
                (i) =>
                  (i.entry.status === "open" ||
                    i.entry.resolution === "rejected") &&
                  i.entry.table_name === "checklist_finding_recheck" &&
                  i.entry.fields.result_id === resultId,
              ),
            recheck: (order, resultId, input) => {
              opened.create("checklist_finding_recheck", order.site_id, {
                ...input,
                work_order_id: order.id,
                result_id: resultId,
                recorded_at: new Date().toISOString(),
              });
              written({ ok: true });
            },
            answer: (order, resultId, answer) =>
              written(
                answerFinding(
                  opened,
                  order,
                  resultId,
                  answer,
                  workOrderData.orders,
                  new Date().toISOString(),
                ),
              ),
            syncFailed: syncStatus.failureId !== null,
            retry: () => lane.current?.sync("try-again"),
            hasInboxItem: (id) =>
              inbox.items.some((item) => item.id === id) ||
              inbox.review.some((item) => item.id === id) ||
              inbox.sent.some((item) => item.id === id),
          },
          route: {
            read: (order, checklist) =>
              routeRunOf(opened, order, checklist, {
                id: personId,
                name: session.person.name,
              }),
            complete: (order, checkpointId) => {
              const me = { id: personId, name: session.person.name };
              return written(
                completeCheckpoint(
                  opened,
                  order,
                  checklistOf(opened, order, me),
                  checkpointId,
                  new Date().toISOString(),
                  me,
                ),
              );
            },
            skip: (order, checkpointId, reason) => {
              const me = { id: personId, name: session.person.name };
              return written(
                skipCheckpoint(
                  opened,
                  order,
                  checklistOf(opened, order, me),
                  checkpointId,
                  reason,
                  new Date().toISOString(),
                  me,
                ),
              );
            },
            recordReading: (order, meterId, value) =>
              written(
                recordRouteReading(
                  opened,
                  order,
                  meterId,
                  value,
                  new Date().toISOString(),
                ),
              ),
          },
          closeOut: {
            draft: (id) => closeOutDraftShown(opened, id),
            offlineRecording: (id) => wasRecordingOffline(server, id),
            recordingOf: (id) => {
              const recording = opened.record("media", id)?.data;
              return recording
                ? {
                    speaker:
                      typeof recording.created_by === "string"
                        ? recording.created_by
                        : null,
                    durationMs:
                      typeof recording.duration_ms === "number"
                        ? recording.duration_ms
                        : null,
                    verifiedAt:
                      typeof recording.verified_at === "string"
                        ? recording.verified_at
                        : null,
                  }
                : null;
            },
            ledger: (id) => closeOutLedgerOf(opened, id),
            aiEnabled: opened.closeOutDrafting(currentSite(session).id),
            state: (order, now) =>
              closeOutStateOf(opened, order, workOrderData.holds, now),
            voice: phoneVoicePreference(server, personId),
            close: (order, move) =>
              written(
                moveWithCloseOut(
                  opened,
                  order,
                  move,
                  workOrderData.holds,
                  new Date().toISOString(),
                ),
              ),
            takes: (id, confirmFor) => takesConfirm(opened, id, confirmFor),
            unchanged: (id, reviewed) =>
              closeOutUnchanged(opened, id, reviewed),
            confirmTyped: (order, reviewed, changes, nowIso, known) =>
              drawn(
                confirmWithCloseOut(
                  opened,
                  order,
                  reviewed,
                  changes,
                  workOrderData.holds,
                  nowIso,
                  known,
                ),
              ),
            confirmDraft: (order, expected, reviewed, edits, standIn) =>
              written(
                confirmCloseOutDraft(
                  opened,
                  order,
                  edits,
                  standIn,
                  expected,
                  reviewed,
                ),
              ),
            dismissDraft: (id, expected) =>
              written(dismissCloseOutDraft(opened, id, expected)),
            draftRefusalOf: (id) => {
              for (const refused of opened
                .refusedChanges("work_order_closeout", id)
                .reverse()) {
                const reason = draftRefusal(refused.detail);
                if (reason) return { id: refused.change.change_id, reason };
              }
              return null;
            },
            discardDraftRefusal: (id) => {
              opened.discard(id);
              onLocalWrite();
            },
            retryDraft: async (id) => {
              const response = await credentialFetch(server, devBuild)(
                `${server}/api/work-orders/${encodeURIComponent(id)}/close-out/draft/retry`,
                {
                  method: "POST",
                  headers: {
                    // i18n-ignore: HTTP authorization scheme
                    authorization: `Bearer ${token}`,
                    "content-type": "application/json",
                  },
                  body: "{}",
                },
              );
              if (response.ok) lane.current?.sync();
              return response.ok;
            },
            shown: (id) => closeOutShown(opened, id),
            setting: closeOutSettingOf(opened, currentSite(session).id),
            components: (order) => componentsKnownOf(opened, order, guest),
            listsKnown: closeOutListsKnown(opened, currentSite(session).id),
            siteCode: currentSite(session).code,
            suggestions: (typed) =>
              partSuggestionsOf(opened, currentSite(session).id, typed),
            lateOf: (id) => lateCloseOutShown(opened, id),
            save: (order, changes, known) =>
              written(saveCloseOut(opened, order, changes, known)),
            complete: (order, reviewed, changes, nowIso, known) =>
              drawn(
                completeWithCloseOut(
                  opened,
                  order,
                  reviewed,
                  changes,
                  workOrderData.holds,
                  nowIso,
                  known,
                ),
              ),
            confirmFor: (id, input, reviewed) =>
              written(confirmCloseOutFor(opened, id, input, reviewed)),
          },
          week: {
            breakIn: weekRecords?.breakIn,
            read: (weekStart, answer) => {
              const site = currentSite(session);
              const pulled = weekRecords?.rows ?? weekRowsOf(opened, site.id);
              const captured = answer?.week;
              const pulledWeek = pulled.weeks.find(
                (w) => w.week_start === weekStart,
              );
              const freshAnswer =
                captured?.week_start === weekStart &&
                (!pulledWeek || pulledWeek.version < captured.version)
                  ? answer
                  : null;
              const rows = freshAnswer
                ? withAnswer(pulled, freshAnswer)
                : pulled;
              return {
                rows,
                view: weekLockOf({
                  weekStart,
                  timeZone: site.time_zone,
                  rows,
                  orders: workOrderData.orders,
                  pending: pendingMovesOf(opened, site.id),
                  answer: freshAnswer,
                  ...(weekRecords?.reportInputs ??
                    reportInputsOf(opened, site.id)),
                  shifts: schedule.shifts,
                  crews: schedule.crews,
                  people: schedule.people,
                }),
              };
            },
            api: connection === "online" && !networkDown ? weekCalls : null,
            refresh: onLocalWrite,
            saved: weekPmsSaved,
          },
          ...(proposalsShown && { proposals: phoneProposals }),
          revision,
        }
      : undefined;
  const requests: PhoneRequests | undefined =
    opened && requestsData
      ? {
          data: requestsData,
          content: mediaSource,
          online: connection === "online" && !networkDown,
          audit: recordAudit,
          suggestions: requestSuggestions,
          orders: workOrderData.orders,
          placeOf: (request) => {
            const asset = request.asset_id
              ? assetNodes.find((a) => a.id === request.asset_id)
              : undefined;
            return (
              asset?.code ??
              asset?.name ??
              placeNames.get(request.location_id) ??
              ""
            );
          },
          pictureOf: (request) => {
            const asset = request.asset_id
              ? assetNodes.find((a) => a.id === request.asset_id)
              : undefined;
            return asset
              ? {
                  assetId: asset.id,
                  name: asset.name,
                  mainPhoto: asset.main_photo,
                  type:
                    (types ?? []).find((t) => t.id === asset.asset_type_id) ??
                    null,
                }
              : null;
          },
          timeZone: currentSite(session).time_zone,
          setting: workOrderData.setting,
          criticalityOf: (assetId) =>
            assetNodes.find((a) => a.id === assetId)?.criticality ?? null,
          decide: (requestId, decision) => {
            opened.command(
              "request",
              requestId,
              triageDecisionFields(decision),
            );
            onLocalWrite();
          },
          takeBack: (changeId) => {
            opened.withdraw(changeId);
            onLocalWrite();
          },
        }
      : undefined;
  const live = liveStatus({
    ...syncStatus,
    pending:
      storeStatus.status === "ready" ? storeStatus.pending + pendingNotes : 0,
    needsReview:
      refusedNotes.length +
      nodes.filter((n) => n.sync === "needs_review").length +
      assetNodes.filter((a) => a.sync === "needs_review").length +
      flagNodes.filter((f) => f.sync === "needs_review").length +
      workOrderData.orders.filter((w) => w.sync === "needs_review").length +
      inbox.items.filter(
        (item) =>
          item.kind === "not_applied" &&
          (item.refusal.change.table === "checklist_result" ||
            item.refusal.change.table === "checklist_signoff" ||
            item.refusal.change.table === "checkpoint_result" ||
            item.refusal.change.table === "checklist_finding_response" ||
            item.refusal.change.table === "work_order_other_cost"),
      ).length,
    syncedAt: profile.syncedAt,
    now: Date.now(),
  });
  const shellStatus = preview?.status ?? live;
  const noticeRule = pausedRule?.siteId === siteId ? pausedRule.id : undefined;
  const visibleManageScreen =
    lostScreen || (screen === "audit" && !recordAudit) ? null : screen;

  const commentAccess: PhoneCommentAccess | null = opened
    ? {
        store: opened,
        viewer: {
          id: personId,
          name: shown.person.name,
          roles: shown.rolesAt[shown.currentSiteCode] ?? [],
          guest,
        },
        siteId: currentSite(shown).id,
        zone: currentSite(shown).time_zone,
        write: onLocalWrite,
        queuePurchasePhoto: async (
          orderId,
          body,
          uri,
          allowed,
          mentions,
          durationMs,
        ) => {
          const problem = await keepPurchaseCommentPhoto(
            opened,
            server,
            personId,
            currentSite(shown).id,
            orderId,
            body,
            uri,
            fileLimit(opened),
            () => store.current === opened && allowed(),
            mentions,
            durationMs,
          );
          if (!problem) onLocalWrite();
          return problem;
        },
        attach: async (workOrderId, commentId, uri, mayQueue) => {
          const result = await attachFile(
            opened,
            server,
            personId,
            {
              workOrderId,
              commentId,
              uri,
              kind: "photo",
              durationMs: null,
              siteId: currentSite(shown).id,
            },
            fileLimit(opened),
            { mayQueue },
          );
          if (result.ok) onLocalWrite();
          // Its copy is what uploads. One that can't be queued yet stays.
          if (result.ok || mayQueue()) await deleteFile(uri);
          return result;
        },
        content: mediaSource,
      }
    : null;

  const content = (
    <ShellProvider platform={platform}>
      <ShellStatusProvider status={shellStatus}>
        <View style={styles.fill}>
          <PhoneShell
            platform={platform}
            session={shown}
            openingMessage={
              via === "setup"
                ? firstRun.done(
                    profile.view.organisation.name,
                    currentSite(session).name,
                  )
                : undefined
            }
            onSiteChange={openSite}
            screen={visibleManageScreen}
            accessibilityHidden={
              visibleManageScreen !== null || labelScreen !== null
            }
            onOpenScreen={(next, back) => {
              setAuditRecord(null);
              setPeopleBack(back);
              setScreen(next);
            }}
            onOpenRule={(id) => {
              setPausedRule({ id, siteId: currentSite(session).id });
              setScreen("automation");
            }}
            auditPlace={
              auditRecord?.table === "asset" ||
              auditRecord?.table === "location"
                ? auditRecord
                : null
            }
            onAuditPlaceOpened={() => setAuditRecord(null)}
            pushTap={pushTap}
            onPushTapOpened={() => {
              // A tapped push opens over whatever screen was up.
              setScreen(null);
              setLabelScreen(null);
              clearPushTap();
            }}
            onPushTapDropped={clearPushTap}
            onExportNoticeBottom={setExportNoticeBottom}
            typesCount={typesCount}
            onSignOut={confirmSignOut}
            onRetrySync={() => lane.current?.sync("try-again")}
            locations={locations}
            assetCost={
              siteId
                ? (id, openOrder) => (
                    <AssetCostRollup
                      key={`${held.join("|")}#${siteId}/${personId}/${id}`}
                      api={costReader}
                      asset={{ id, name: flagTree.get(id)?.name ?? "" }}
                      siteId={siteId}
                      personId={personId}
                      timeZone={currentSite(session).time_zone}
                      online={connection === "online" && !networkDown}
                      onOpenWorkOrder={openOrder}
                      hasWorkOrder={(id) =>
                        workOrders?.orders.some((order) => order.id === id) ??
                        false
                      }
                      tree={{
                        children: (of) => flagTree.children(of),
                        name: (of) => flagTree.get(of)?.name ?? "",
                        drawing: (of) => assetDrawing.get(of) ?? null,
                      }}
                    />
                  )
                : undefined
            }
            assetMeters={
              meterContext
                ? (id, page, notify) => {
                    const node = flagTree.get(id);
                    const context = meterContext(notify);
                    return (
                      <MetersGroup
                        key={`${siteId}/${personId}/${id}`}
                        context={context}
                        asset={{
                          id,
                          name: node?.name ?? "",
                          code: node?.code ?? null,
                        }}
                        retired={page.retired}
                        openActivity={page.openActivity}
                      />
                    );
                  }
                : undefined
            }
            reportProblem={{
              sender: senderAt(shown, currentSite(shown)),
              open: (id) => {
                const site = currentSite(session);
                // Only the asset's own site, the one in use, seeds the sheet.
                const report =
                  opened && senderAt(session, site) !== null
                    ? assetReportOf(opened, site, id)
                    : null;
                if (report)
                  setLabelScreen({ kind: "report", id: newDeviceId(), report });
              },
            }}
            flags={flags}
            syncedAt={profile.syncedAt}
            compliance={compliance}
            pmCoverage={pmCoverage}
            recoveryPlan={recoveryPlan}
            backlog={backlog}
            backlogChange={backlogChange}
            ask={askHum}
            phoneHome={phoneHome}
            homeOpeners={homeOpeners}
            reportsOverview={reportsOverview}
            purchaseOrder={purchaseOrder}
            firstWeek={firstWeek && { store: firstWeek, server }}
            parts={{
              api: stockApi,
              openPartId,
              onClearOpenPart: () => setOpenPartId(null),
              onPrintLabel: (records) =>
                setLabelScreen({ kind: "print", records, initial: records }),
              onFitChanged: () => refreshKeptDocuments.current(),
            }}
            workOrders={workOrders}
            pms={pms}
            onViewTypeDefaults={
              offered.includes("asset-types")
                ? (typeId, assetName) => {
                    setAuditRecord(null);
                    setTypeFrom({ typeId, assetName });
                    setScreen("asset-types");
                  }
                : undefined
            }
            ownRequests={
              opened &&
              (requester || myRequests?.length || myQueuedRequests.length)
                ? {
                    store: opened,
                    siteId: myRequestSite.id,
                    requests: myRequests ?? [],
                    queued: myQueuedRequests,
                    unread: unreadRequests,
                    onRead: (id) => {
                      if (!unreadRequests.has(id)) return;
                      requestRead.markRead(id, myRequestUpdates?.get(id) ?? []);
                      setRevision((value) => value + 1);
                    },
                    onRequest: (ref) => {
                      const site = currentSite(session);
                      const cached =
                        !session.guest &&
                        site.id === myRequestSite.id &&
                        senderAt(session, site) === "requester"
                          ? savedReportPlace(opened, site.id, ref)
                          : null;
                      if (!cached) {
                        void Linking.openURL(labelLink(server, ref)).catch(() =>
                          Alert.alert(t("mobile.requests.report.linkFailed")),
                        );
                        return;
                      }
                      setLabelScreen({
                        kind: "report",
                        id: newDeviceId(),
                        report: {
                          origin: "request",
                          ref,
                          siteId: site.id,
                          siteName: site.name,
                          photoLimit: requestPhotoLimit(site.id),
                          ...cached,
                        },
                      });
                    },
                    canEdit: requester,
                    readsSite: mayHere(shown, "readSiteRecords"),
                    photoLimit:
                      typeof photoLimit === "number" ? photoLimit : null,
                    onWrite: onLocalWrite,
                    onPhoto: async (requestId, uri) => {
                      const result = await attachFile(
                        opened,
                        server,
                        personId,
                        {
                          requestId,
                          uri,
                          kind: "photo",
                          durationMs: null,
                          siteId: myRequestSite.id,
                        },
                        fileLimit(opened),
                      );
                      if (result.ok) onLocalWrite();
                      return result.ok ? null : result.problem;
                    },
                  }
                : null
            }
            keptPhotos={
              opened
                ? {
                    photoOf: (id) => flagPhotoOf(opened, id),
                    keptOf,
                    remotePhoto: keptOnline
                      ? (id) => flagPhotoSource(server, token, id, devBuild)
                      : undefined,
                  }
                : undefined
            }
            onAssetsVisible={setAssetsVisible}
            inbox={{
              data: { ...inbox, unassigned },
              approvals: workApprovals,
              requests,
              // A reader who can confirm none still sees the blocks on records (#575).
              proposals: proposalsShown
                ? { queue: agentProposals, phone: phoneProposals }
                : undefined,
              feed:
                !guest && hasInbox(held)
                  ? {
                      ...notifications,
                      upgrades: workApprovals?.upgrades,
                      online: connection === "online" && !networkDown,
                      recordOnPhone: (table, id) => {
                        const found = store.current?.record(table, id);
                        return (
                          found !== undefined && found.data.deleted_at == null
                        );
                      },
                      fetchRecord: () => refresh.current(),
                      openSettings: () => {
                        setNotificationBack(null);
                        setScreen("notifications");
                      },
                    }
                  : undefined,
              deviceId: thisDevice ?? "",
              nameOf: (id) =>
                placeNames.get(id) ??
                [
                  ...schedule.shifts,
                  ...schedule.crews,
                  ...schedule.people,
                ].find((x) => x.id === id)?.name,
              actions: {
                settle: (item, keep, value) => {
                  if (!opened) return;
                  rememberChoice(
                    recentChoices.current,
                    opened.command(
                      "sync_conflict",
                      item.id,
                      settleFields(item, keep, value),
                    ),
                    Date.now(),
                  );
                  onLocalWrite();
                },
                undo: (choice) => {
                  if (!opened) return;
                  if (!opened.withdraw(choice.change_id))
                    opened.command("sync_conflict", choice.conflict_id, {
                      kind: "undo",
                      change_id: choice.change_id,
                    });
                  onLocalWrite();
                },
                discard: (changeId) => {
                  opened?.discard(changeId);
                  onLocalWrite();
                },
                correctedOnWeb,
                held: (change) => opened?.holdsComment(change) ?? false,
                componentCorrection: (change) =>
                  opened
                    ? componentCorrectionOf(opened, change, {
                        orders: workOrderData.orders,
                        crews: schedule.crews,
                        viewer: {
                          id: flagActor.id,
                          roles: workRoles,
                          guest,
                        },
                        assetName: (id) =>
                          assetNodes.find((a) => a.id === id)?.name,
                        siteName: currentSite(session).name,
                      })
                    : null,
                correctComponent: (change, component, { known, completes }) => {
                  const order = workOrderData.orders.find(
                    ({ id }) => id === change.record_id,
                  );
                  if (!opened || !order) return closeOutCopy.completeFailed;
                  const sent = written(
                    correctCloseOut(
                      opened,
                      order,
                      component,
                      workOrderData.holds,
                      new Date().toISOString(),
                      known,
                      completes,
                    ),
                  );
                  // The sheet reads the job again before it asks again.
                  if (!sent.ok) onLocalWrite();
                  return sent.ok
                    ? null
                    : "moved" in sent
                      ? { moved: true }
                      : "field" in sent && isValueField(sent.field)
                        ? problemText(
                            sent.field,
                            sent.problem as CloseOutProblem,
                          )
                        : closeOutCopy.completeFailed;
                },
                resend: (changeId, fields) => {
                  if (!opened) return;
                  const refused = opened
                    .outbox()
                    .find(({ change }) => change.change_id === changeId);
                  if (refused && correctedOnWeb(refused.change)) return;
                  if (refused && opened.holdsComment(refused.change)) return;
                  opened.resend(changeId, fields);
                  onLocalWrite();
                },
                jobsToChoose: (from) =>
                  opened
                    ? jobsToChoose(opened, workOrderData.orders, from)
                    : [],
                move: (changeIds, workOrderId) => {
                  opened?.moveEntries(changeIds, workOrderId);
                  onLocalWrite();
                },
                partRechargeAssets: assetNodes.filter(
                  ({ state }) => state !== "retired",
                ),
                decide: (item, decision) => {
                  if (!opened) return;
                  rememberChoice(
                    recentChoices.current,
                    opened.command(
                      "sync_conflict",
                      item.id,
                      decisionFields(item, decision),
                    ),
                    Date.now(),
                  );
                  onLocalWrite();
                },
                undoDecision: (decision) => {
                  if (!opened) return;
                  if (!opened.withdraw(decision.change_id))
                    opened.command("sync_conflict", decision.review_id, {
                      kind: "undo",
                      change_id: decision.change_id,
                    });
                  onLocalWrite();
                },
              },
            }}
            sheetFooter={
              __DEV__ ? (
                <DevGroup
                  server={server}
                  role={role ?? currentRole(session)}
                  syncState={
                    preview?.name ??
                    t("mobile.SignedIn.SignedIn.content.sheetFooter.syncState")
                  }
                  store={storeStatus}
                  onNextRole={() =>
                    setRole(next(roles, role ?? currentRole(session)))
                  }
                  onNextSyncState={() =>
                    setPreview(
                      preview === previewStatuses.at(-1)
                        ? null
                        : preview
                          ? next(previewStatuses, preview)
                          : previewStatuses[0],
                    )
                  }
                  onDesignTokens={onDesignTokens}
                />
              ) : null
            }
          />
          {visibleManageScreen === "asset-types" ? (
            <AssetTypesScreen
              view={profile.view}
              site={typesSite}
              server={server}
              token={token}
              connection={connection}
              audit={recordAudit}
              spareParts={{
                siteId: typesSite.id,
                siteName: typesSite.name,
                session: shown,
                api: partsApi,
                online: connection === "online",
                auditAccess: recordAudit,
                onPrintLabel: (records) =>
                  setLabelScreen({ kind: "print", records, initial: records }),
                onSignedOut: () => onLost("signed_out"),
                onFitChanged: () => refreshKeptDocuments.current(),
              }}
              initialTypeId={
                typeFrom?.typeId ??
                (auditRecord?.table === "asset_type"
                  ? auditRecord.id
                  : undefined)
              }
              typeBack={typeFrom?.assetName}
              onCount={() =>
                setCatalog({
                  scope: typesScope,
                  saved: typeCache?.list() ?? null,
                })
              }
              onLost={onLost}
              onClose={() => {
                setCatalog({
                  scope: typesScope,
                  saved: typeCache?.list() ?? null,
                });
                setScreen(null);
              }}
            />
          ) : null}
          {visibleManageScreen === "sites" ? (
            <SitesScreen
              audit={recordAudit}
              view={profile.view}
              initialSiteId={
                auditRecord?.table === "site" ? auditRecord.id : undefined
              }
              currentCode={session.currentSiteCode}
              server={server}
              token={token}
              connection={connection}
              onChanged={(saved) => {
                if (saved)
                  onProfile((p) => {
                    const next = withSavedSite(
                      p.view,
                      session.currentSiteCode,
                      saved,
                    );
                    return { ...p, view: next.view, siteCode: next.openCode };
                  });
                refresh.current();
                backlog?.settingSaved();
              }}
              onLost={onLost}
              onClose={() => setScreen(null)}
            />
          ) : null}
          {/* Resolve the disk scope before the first People request. */}
          {thisDevice !== null &&
          (visibleManageScreen === "people" ||
            visibleManageScreen === "agents") ? (
            <PeopleScreen
              key={JSON.stringify([
                visibleManageScreen,
                siteId,
                personId,
                server,
                organisationId,
                thisDevice,
              ])}
              initialKind={visibleManageScreen}
              back={peopleBack}
              view={profile.view}
              site={currentSite(session)}
              server={server}
              token={token}
              connection={connection}
              audit={recordAudit}
              initialPersonId={
                auditRecord?.table === "person" ? auditRecord.id : undefined
              }
              initialAgentId={auditAgent ?? undefined}
              memory={people}
              retryDevice={thisDevice ? undefined : resolveDevice}
              onChanged={() => refresh.current()}
              onLost={onLost}
              onClose={() => {
                setAuditAgent(null);
                setScreen(null);
              }}
            />
          ) : null}
          {visibleManageScreen === "settings" ? (
            <NotificationSettingsMenu
              onPurchasing={
                mayHere(session, "configurePurchaseAuthority")
                  ? () => setScreen("purchase-approval-settings")
                  : undefined
              }
              onOpen={() => {
                setNotificationBack("settings");
                setScreen("notifications");
              }}
              onClose={() => setScreen(null)}
            />
          ) : null}
          {visibleManageScreen === "purchase-approval-settings" ? (
            <PurchaseApprovalSettingsScreen
              key={currentSite(session).id}
              site={currentSite(session)}
              server={server}
              token={token}
              online={connection === "online" && !networkDown}
              onClose={() => setScreen("settings")}
            />
          ) : null}
          {visibleManageScreen === "notifications" ? (
            <NotificationSettingsScreen
              key={`${server}|${personId}|${currentSite(session).id}`}
              server={server}
              token={token}
              siteId={currentSite(session).id}
              timeZone={currentSite(session).time_zone}
              online={connection === "online" && !networkDown}
              returnLabel={
                notificationBack
                  ? notificationSettingsCopy.settings
                  : notificationSettingsCopy.back
              }
              onClose={() => setScreen(notificationBack)}
              onLost={onLost}
            />
          ) : null}
          {visibleManageScreen === "ai" && !mayHere(session, "editSites") ? (
            <AiFeaturesScreen
              key={currentSite(session).id}
              site={currentSite(session)}
              server={server}
              token={token}
              connection={networkDown ? "offline" : connection}
              onLost={onLost}
              onClose={() => setScreen(null)}
            />
          ) : visibleManageScreen === "ai" ? (
            <AiSettingsScreen
              key={currentSite(session).id}
              site={currentSite(session)}
              server={server}
              token={token}
              connection={networkDown ? "offline" : connection}
              onRead={(view) => firstWeek?.aiRead(aiNow(view))}
              onChanged={() => refresh.current()}
              onLost={onLost}
              onClose={() => setScreen(null)}
            />
          ) : null}
          {visibleManageScreen === "automation" ? (
            <AutomationScreen
              key={JSON.stringify([
                server,
                personId,
                currentSite(session).id,
                held,
                noticeRule,
              ])}
              site={currentSite(session)}
              admin={held.includes("Admin")}
              server={server}
              token={token}
              online={connection === "online" && !networkDown}
              onLost={onLost}
              openRule={noticeRule}
              onClose={() => {
                setScreen(null);
                // The way back from a notice is the feed.
                if (noticeRule) notifications.open();
              }}
            />
          ) : null}
          {visibleManageScreen === "labour" ? (
            <LabourSettingsScreen
              key={`${currentSite(session).id}|${personId}|${held.join(",")}`}
              site={currentSite(session)}
              server={server}
              token={token}
              connection={networkDown ? "offline" : connection}
              onChanged={() => refresh.current()}
              onLost={onLost}
              onClose={() => setScreen(null)}
            />
          ) : null}
          {visibleManageScreen === "audit" && recordAudit ? (
            <AuditTrailScreen
              key={`${recordAudit.scope.siteId}|${auditFrom?.record?.id ?? auditFrom?.actor?.id ?? ""}`}
              access={recordAudit}
              mayExport={mayOpenTrail}
              maySeeEmails={mayHere(session, "managePeople")}
              record={auditFrom?.record ?? null}
              actor={auditFrom?.actor ?? null}
              onAway={setAwayExport}
              onClose={() => {
                setAuditAgent(auditFrom?.actor?.id ?? null);
                setScreen(auditFrom?.back ?? null);
                setAuditFrom(null);
              }}
            />
          ) : null}
          {labelScreen?.kind === "code" ? (
            <EditCode
              record={labelScreen.record}
              onSave={(code) => saveLabelCode(labelScreen.record, code)}
              onClose={() => setLabelScreen(null)}
            />
          ) : null}
          {labelScreen?.kind === "print" ? (
            <PrintScreen
              records={labelScreen.records}
              initial={labelScreen.initial}
              units={profile.view.organisation.units}
              server={server}
              onPrint={printLabels}
              onClose={() => setLabelScreen(null)}
            />
          ) : null}
          {labelScreen?.kind === "scan" ? (
            <ScanScreen
              siteName={currentSite(session).name}
              resolve={resolveScan}
              matches={(query) =>
                opened
                  ? savedMatches({
                      query,
                      session,
                      store: opened,
                      openSiteId: currentSite(session).id,
                    })
                  : []
              }
              decide={(found) =>
                matchOutcome(found, session, currentSite(session).id)
              }
              nameOfSite={(id) =>
                session.sites.find((s) => s.id === id)?.name ?? ""
              }
              opening={
                pendingScan
                  ? connection !== "online"
                    ? "offline"
                    : "loading"
                  : null
              }
              onClearOpening={() => setPendingScan(null)}
              onOpen={openRecord}
              onSwitch={(siteId, record, via) => {
                const site = session.sites.find((s) => s.id === siteId);
                if (site && openSite(site.code))
                  openRecord(record, via, siteId);
              }}
              onReport={(report) =>
                setLabelScreen({ kind: "report", id: newDeviceId(), report })
              }
              onPublicRequest={(ref) => {
                closeScan();
                void Linking.openURL(labelLink(server, ref)).catch(() =>
                  Alert.alert(t("mobile.requests.report.linkFailed")),
                );
              }}
              onClose={closeScan}
            />
          ) : null}
          {labelScreen?.kind === "report" ? (
            <ReportProblemSheet
              key={labelScreen.id}
              {...labelScreen.report}
              similar={similarFor(labelScreen.id, labelScreen.report)}
              onClose={closeScan}
              onSend={(description, photos) =>
                sendReport(
                  labelScreen.id,
                  labelScreen.report,
                  description,
                  photos,
                )
              }
            />
          ) : null}
          {exportNotice && (!onTrail || exportNotice.siteId !== siteId) ? (
            <ExportNotice
              notice={exportNotice}
              androidBottom={exportNoticeBottom}
              onDownload={() => downloadAway(exportNotice)}
              onDismiss={() => setExportNotice(null)}
            />
          ) : null}
        </View>
      </ShellStatusProvider>
    </ShellProvider>
  );
  return (
    <DocumentsAccess
      server={server}
      token={token}
      online={connection === "online"}
      session={shown}
    >
      <PictureAccess
        server={server}
        token={token}
        personId={personId}
        online={connection === "online"}
        onChanged={() => lane.current?.sync()}
      >
        <PhoneComments.Provider value={commentAccess}>
          {content}
        </PhoneComments.Provider>
      </PictureAccess>
    </DocumentsAccess>
  );
}

/** A person who belongs to no site yet (choosing and joining sites are #65 and #66). */
function NoSite({
  onSignOut,
  reports,
}: {
  onSignOut: () => void;
  reports: PhoneMyRequests | null;
}) {
  const [showReports, setShowReports] = useState(false);
  if (showReports && reports)
    return <MyRequests data={reports} onClose={() => setShowReports(false)} />;
  return (
    <AuthFrame
      title={noSite.title}
      help={noSite.body}
      primary={<PrimaryButton label={signOut.confirm} onPress={onSignOut} />}
    >
      {reports ? (
        <MyRequestsEntry unread={false} onOpen={() => setShowReports(true)} />
      ) : null}
    </AuthFrame>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
