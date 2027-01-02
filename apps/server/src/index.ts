import { lookup } from "node:dns/promises";
import { serve } from "@hono/node-server";
import { nodeLabelFonts } from "@hum/labels/node-fonts";
import pg from "pg";
import { createAgentProposalsService } from "./agent-proposals.ts";
import { AGENT_CALLS_PER_MINUTE, createAgentsService } from "./agents.ts";
import {
  AiConfigError,
  createAiGateway,
  createAiService,
  installNotice,
  loadAiConfig,
} from "./ai.ts";
import { createAiAcceptance } from "./ai-acceptance.ts";
import { createApp, createDatabaseCheck } from "./app.ts";
import { createApprovalBriefs } from "./approval-brief.ts";
import { sumUpUpgrade } from "./approval-summary.ts";
import { holdWorkFromBefore, logHolds } from "./approval-upgrade.ts";
import { createAskService } from "./ask.ts";
import { createAssetTypesService } from "./asset-types.ts";
import { createAssetsService } from "./assets.ts";
import { createAuditService } from "./audit.ts";
import { createAuthService, sweepGuests } from "./auth.ts";
import {
  createRuleDraftProofs,
  createRuleDrafts,
  ruleDraftProofKey,
} from "./automation-draft.ts";
import { runAutomationRules } from "./automation-engine.ts";
import { createAutomationRulesService } from "./automation-rules.ts";
import { createBacklogService } from "./backlog.ts";
import { createBacklogViewsService } from "./backlog-views.ts";
import { createChartInsights } from "./chart-insights.ts";
import { createCloseOutDrafts } from "./close-out-draft.ts";
import { createCommentsService } from "./comments.ts";
import { createConflictsService } from "./conflicts.ts";
import {
  databaseLocation,
  databaseLoginProblem,
  databaseUnreachableMessage,
} from "./database-login.ts";
import { createDeliveryLogService } from "./delivery-log.ts";
import { createDocumentPages } from "./document-pages.ts";
import { createDocumentsService } from "./documents.ts";
import { sweepDueWork } from "./due-work.ts";
import { withoutContents } from "./event-readers.ts";
import { createFirstWeekService } from "./first-week.ts";
import { createFirstWeekSuggestions } from "./first-week-suggestion.ts";
import { createFixedReadings } from "./fixed-readings.ts";
import { createFlagsService } from "./flags.ts";
import { createFullExports } from "./full-exports.ts";
import { createHomeDefaultsService } from "./home-defaults.ts";
import { createHomeFiltersService } from "./home-filters.ts";
import { createHomeLayoutsService } from "./home-layouts.ts";
import { createHomePinsService } from "./home-pins.ts";
import { createHomeReportPinsService } from "./home-report-pins.ts";
import { createHomeWidgetsService } from "./home-widgets.ts";
import { createImportsService } from "./imports.ts";
import { API_PAGE_MAX, API_PAGE_SIZE } from "./key-pages.ts";
import { pruneKeyCalls } from "./key-requests.ts";
import { createLabelsService } from "./labels.ts";
import { createLabourService } from "./labour.ts";
import { createLocationsService } from "./locations.ts";
import { createMachineFeeds } from "./machine-feeds.ts";
import { createMachineIngest } from "./machine-ingest.ts";
import { createMailDispatcher } from "./mail-dispatch.ts";
import { createMailSetup } from "./mail-setup.ts";
import { createMediaService } from "./media.ts";
import { createMetersService } from "./meters.ts";
import {
  createNameplateProofs,
  createNameplateService,
  processNameplateProofs,
} from "./nameplate.ts";
import { createNotificationsService } from "./notification-inbox.ts";
import {
  composeSummary,
  createNotificationMailer,
  mayEmail,
  webAddress,
} from "./notification-mail.ts";
import { createNotificationSettingsService } from "./notification-settings.ts";
import { dispatchEvents, pruneNotifications } from "./notifications.ts";
import { createOpeningBalancesService } from "./opening-balances.ts";
import {
  createOrganisationLogos,
  type OrganisationLogos,
} from "./organisation-logos.ts";
import { createOutsideWritePreview } from "./outside-write-preview.ts";
import { createPartMovementsService } from "./part-movements.ts";
import { createPartTransfersService } from "./part-transfers.ts";
import { createPartsService } from "./parts.ts";
import { createPeopleService } from "./people.ts";
import { createPmDraftsService } from "./pm-ai-draft.ts";
import { createPmComplianceService } from "./pm-compliance.ts";
import { createPmComplianceViewsService } from "./pm-compliance-views.ts";
import { createPmCoverageService } from "./pm-coverage.ts";
import { sweepIntervalProposals } from "./pm-interval-look.ts";
import { createPmIntervalProposalsService } from "./pm-interval-proposal.ts";
import { createRoutesService } from "./pm-routes.ts";
import { sweepPmSummaries } from "./pm-summary.ts";
import { createPmsService, runPmSweep } from "./pms.ts";
import { createPurchasingService, signedInPurchasing } from "./purchasing.ts";
import { createHttpRelayClient, createPushService } from "./push.ts";
import { siteHasMail } from "./push-rules.ts";
import { createReadyAlternatives } from "./ready-alternatives.ts";
import { createRepeatBreakdownsService } from "./repeat-breakdowns.ts";
import { createReportBuilderService } from "./report-builder.ts";
import { createMaintenanceCostReader } from "./report-cost.ts";
import { createReportDraftAsks } from "./report-draft-asks.ts";
import { createReportExports } from "./report-exports.ts";
import { createReportFormulasService } from "./report-formulas.ts";
import { createReportHandovers } from "./report-handover.ts";
import { createReportLibraryService } from "./report-library.ts";
import { createReportOverviewViewsService } from "./report-overview-views.ts";
import { createReportOwnershipService } from "./report-ownership.ts";
import { createReportRelationshipsService } from "./report-relationships.ts";
import { createReportRuns } from "./report-runs.ts";
import { createReportSchedules } from "./report-schedules.ts";
import { createReportSharingService } from "./report-sharing.ts";
import { createReportSnapshotsService } from "./report-snapshots.ts";
import { createReportSummariser } from "./report-summary.ts";
import { createReportTrash } from "./report-trash.ts";
import { createReportVersionsService } from "./report-versions.ts";
import { createRequestSuggestions } from "./request-suggestions.ts";
import { createRequestsService } from "./requests.ts";
import {
  databaseDisk,
  NO_DISK,
  RestoreConfigError,
  restoreDiskSettings,
} from "./restore-config.ts";
import { startRestoreSetup } from "./restore-startup.ts";
import { createSerialSpareInspectionService } from "./serial-spare-inspection-store.ts";
import { createSimilarFixSummaries } from "./similar-fixes-summary.ts";
import { createSitePerformanceService } from "./site-performance.ts";
import { createSitesService } from "./sites.ts";
import { createSmtpSender, createSmtpTestSender } from "./smtp-test.ts";
import { sweepStockAlerts } from "./stock-replenishment.ts";
import { createSyncService } from "./sync.ts";
import { createTimeSheetExports } from "./time-sheet-exports.ts";
import { createVendorsService } from "./vendors.ts";
import { loadWebApp, WebAppConfigError } from "./web-app.ts";
import { webhookPayload } from "./webhook-payload.ts";
import { workspaceMaySend } from "./webhook-seams.ts";
import { createWebhookPoster, createWebhookSaveCheck } from "./webhook-send.ts";
import { createWebhookSetup } from "./webhook-setup.ts";
import { startWebhookWorker } from "./webhook-worker.ts";
import { createWeekConflictsService } from "./week-conflicts.ts";
import { createWeekDrafts } from "./week-draft.ts";
import { createWeekPmsService } from "./week-pms.ts";
import { createWorkMovementService } from "./work-movement.ts";
import { createWorkOrdersService } from "./work-orders.ts";

const port = Number(process.env.PORT ?? 4000);
const hostname = process.env.HOST ?? "127.0.0.1";
const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  console.warn(
    "DATABASE_URL is not set; /health will report the database as unreachable.",
  );
}

const pool = new pg.Pool({
  connectionString: databaseUrl,
  connectionTimeoutMillis: 2000,
});
// An idle client losing its connection must not crash the server.
pool.on("error", (err) => console.error("postgres pool error:", err.message));

if (databaseUrl) {
  const problem = await databaseLoginProblem(pool).catch((err) =>
    databaseUnreachableMessage(err, databaseLocation(databaseUrl)),
  );
  if (problem) {
    console.error(problem);
    await pool.end();
    process.exit(1);
  }
  // Before anything here can start work: the timers below can, as well as a call.
  try {
    logHolds(await holdWorkFromBefore(pool));
  } catch (err) {
    console.error(
      `Hum hasn't started, because it couldn't hold all the work that needs approval: ${err instanceof Error ? err.message : err}. What it held stays held. Run the migrations if you haven't, then start Hum again and it goes on from there. If it stops again, follow "Upgrade in place" in README.md.`,
    );
    await pool.end();
    process.exit(1);
  }
}

let aiConfig: ReturnType<typeof loadAiConfig>;
try {
  aiConfig = loadAiConfig();
} catch (err) {
  if (!(err instanceof AiConfigError)) throw err;
  console.error(`AI settings: ${err.message}`);
  await pool.end();
  process.exit(1);
}

const notice = installNotice(aiConfig.statement);
if (notice) console.warn(notice);

// `HUM_DEV_FAKE_AI=1 pnpm dev` reads nameplates, drafts close-outs and weeks with
// an in-process fake. It loads only from source: a build (dist/) never has it.
const devAi =
  process.env.HUM_DEV_FAKE_AI === "1" &&
  process.env.NODE_ENV !== "production" &&
  import.meta.url.endsWith("/src/index.ts")
    ? (
        (await import(
          new URL("../dev/fake-nameplate.ts", import.meta.url).href
        )) as {
          createDevNameplateAi(): {
            config: ReturnType<typeof loadAiConfig>;
            fetch: typeof fetch;
          };
        }
      ).createDevNameplateAi()
    : null;
if (devAi)
  console.log(
    "AI: nameplates, close-out drafts and draft weeks answered by the development fake",
  );

// First run's restore (#1487) needs to know the room on the database's disk.
let restore: ReturnType<typeof startRestoreSetup> | undefined;
try {
  const settings = await restoreDiskSettings(process.env);
  const disk = databaseUrl && (await databaseDisk(pool, settings));
  if (disk) restore = startRestoreSetup(databaseUrl, disk);
  else if (databaseUrl) console.log(NO_DISK);
} catch (err) {
  if (!(err instanceof RestoreConfigError)) throw err;
  console.error(err.message);
  await pool.end();
  process.exit(1);
}

async function secretKeyIn(name: string): Promise<Buffer | null> {
  const value = process.env[name];
  if (!value) return null;
  const key = Buffer.from(value, "base64");
  if (key.length === 32) return key;
  console.error(`${name} must be 32 bytes in base64`);
  await pool.end();
  process.exit(1);
}

const checkDatabase = databaseUrl
  ? createDatabaseCheck(pool)
  : () => Promise.reject(new Error("DATABASE_URL is not set"));

const auth = createAuthService({ pool });
let fontsRead: ReturnType<typeof nodeLabelFonts> | undefined;
const labelFonts = () => {
  fontsRead ??= nodeLabelFonts();
  return fontsRead;
};
const logoDirectory = process.env.HUM_ORGANISATION_LOGO_DIR?.trim();
let logoOf: OrganisationLogos | undefined;
try {
  logoOf = logoDirectory ? createOrganisationLogos(logoDirectory) : undefined;
} catch (err) {
  console.error(
    `HUM_ORGANISATION_LOGO_DIR: ${err instanceof Error ? err.message : err}`,
  );
  await pool.end();
  process.exit(1);
}
const publicUrl = process.env.HUM_PUBLIC_URL?.replace(/\/+$/, "") || undefined;
// Close-out drafts start when a recording is verified (#165).
const closeOutDrafts = createCloseOutDrafts({
  pool,
  gateway: createAiGateway({ pool, ...(devAi ?? { config: aiConfig }) }),
});
const documents = createDocumentsService({ pool });
// One reader for every feature, so their limit on PDFs read at once is shared.
const pagesOf = createDocumentPages({ pool });
const workOrders = createWorkOrdersService({
  pool,
  drafting: closeOutDrafts.drafting,
});
const purchasing = createPurchasingService({
  pool,
  policy: signedInPurchasing,
});
const media = createMediaService({
  pool,
  drafts: closeOutDrafts,
  purchaseOrderRead: purchasing.canReadOrder,
});
const nameplateProofs = aiConfig.secretKey
  ? createNameplateProofs(aiConfig.secretKey)
  : processNameplateProofs;
const automationRules = createAutomationRulesService({ pool });
const ruleDrafts = createRuleDrafts({
  gateway: createAiGateway({ pool, ...(devAi ?? { config: aiConfig }) }),
  rules: automationRules,
  proofs: createRuleDraftProofs(ruleDraftProofKey(aiConfig.secretKey)),
});
// Push from a self-hosted Hum goes through the relay Hum Cloud runs (#414,
// Notifications rule 10): its address and this install's key. Without both,
// this server sends no pushes; the inbox still has everything.
const relayUrl = process.env.HUM_PUSH_RELAY_URL?.trim() || undefined;
const relayKey = process.env.HUM_PUSH_RELAY_KEY?.trim() || undefined;
const relay =
  relayUrl && relayKey
    ? createHttpRelayClient({ url: relayUrl, key: relayKey })
    : null;
if (relayUrl && !relayKey)
  console.error(
    "HUM_PUSH_RELAY_URL is set without HUM_PUSH_RELAY_KEY: no pushes.",
  );
const notifications = createNotificationsService({
  pool,
  purchaseNoticeAccess: purchasing.canReadNotice,
  purchaseOrderRead: purchasing.canReadOrder,
});

// Email (#413, Notifications rule 8) goes through each site's own mail
// service (#684), whose password and queued messages are sealed with
// `HUM_MAIL_SECRET_KEY` (32 bytes in base64). Without the key nothing is
// queued or sent. Without `HUM_PUBLIC_URL` no notification email is queued
// either: its one job is the Open in Hum button, and Hum has no address to
// give it.
const mailSecretKey = await secretKeyIn("HUM_MAIL_SECRET_KEY");
// Seals each webhook's signing secret (#1490). Without it webhooks can still
// be read and removed, but no secret is made or opened.
const webhookSecretKey = await secretKeyIn("HUM_WEBHOOK_SECRET_KEY");
const mailLinkBase = webAddress(publicUrl);
// How many calls one outside agent's key may make in a minute (#571).
const agentCallsSetting = process.env.HUM_AGENT_CALLS_PER_MINUTE;
const agentCallsPerMinute =
  agentCallsSetting === undefined || agentCallsSetting === ""
    ? AGENT_CALLS_PER_MINUTE
    : /^[1-9][0-9]{0,5}$/.test(agentCallsSetting)
      ? Number(agentCallsSetting)
      : null;
if (agentCallsPerMinute === null) {
  console.error(
    "HUM_AGENT_CALLS_PER_MINUTE must be a whole number from 1 to 999999",
  );
  await pool.end();
  process.exit(1);
}
/** A whole number of items from a setting, or `usual` when it is unset; null when it is anything else. */
const pageSetting = (name: string, usual: number) => {
  const value = process.env[name];
  if (value === undefined || value === "") return usual;
  return /^[1-9][0-9]{0,3}$/.test(value) ? Number(value) : null;
};
const pageMax = pageSetting("HUM_API_PAGE_MAX", API_PAGE_MAX);
const pageSize = pageSetting(
  "HUM_API_PAGE_SIZE",
  Math.min(API_PAGE_SIZE, pageMax ?? API_PAGE_SIZE),
);
if (pageMax === null || pageSize === null || pageSize > pageMax) {
  console.error(
    "HUM_API_PAGE_SIZE and HUM_API_PAGE_MAX must be whole numbers from 1 to 9999, the size no more than the max",
  );
  await pool.end();
  process.exit(1);
}
const notificationMailer =
  mailSecretKey && mailLinkBase
    ? createNotificationMailer({
        secretKey: mailSecretKey,
        publicUrl: mailLinkBase,
      })
    : null;
if (mailSecretKey && !publicUrl)
  console.error(
    "HUM_MAIL_SECRET_KEY is set without HUM_PUBLIC_URL: no notification emails.",
  );
else if (mailSecretKey && !mailLinkBase)
  console.error(
    "HUM_PUBLIC_URL is not an http(s) address: no notification emails.",
  );
// Email can be chosen only where Hum can send it: a site with a mail
// service, on a server that queues notification email.
const siteMail = notificationMailer
  ? (siteId: string) => siteHasMail(pool, siteId)
  : undefined;
// The SMTP sender connects only to the address resolved here, once.
const mailTarget = async (host: string) => (await lookup(host)).address;
const intervalGateway = createAiGateway({
  pool,
  ...(devAi ?? { config: aiConfig }),
});
const push =
  aiConfig.install === "self_host"
    ? createPushService({ pool, notifications, relay })
    : undefined;
const backlog = createBacklogService({
  pool,
  gateway: createAiGateway({ pool, ...(devAi ?? { config: aiConfig }) }),
});
const workMovement = createWorkMovementService({ pool });
const pmCompliance = createPmComplianceService({ pool });
const reportRuns = createReportRuns({ pool, backlog, pmCompliance });
const reportBuilder = createReportBuilderService({ pool });
const firstWeek = createFirstWeekService({ pool });

const services = databaseUrl
  ? {
      access: pool,
      auth,
      sync: createSyncService({
        pool,
        proofs: nameplateProofs,
        drafting: closeOutDrafts.drafting,
        readablePurchaseCommentOrders: purchasing.readableCommentOrders,
        purchaseOrderRead: purchasing.canReadOrder,
      }),
      sites: createSitesService({ pool }),
      locations: createLocationsService({ pool }),
      assetTypes: createAssetTypesService({ pool }),
      meters: createMetersService(pool),
      pms: createPmsService(pool),
      routes: createRoutesService(pool),
      assets: createAssetsService({ pool, proofs: nameplateProofs }),
      firstWeek,
      firstWeekSuggestions: createFirstWeekSuggestions({
        pool,
        firstWeek,
        gateway: createAiGateway({ pool, ...(devAi ?? { config: aiConfig }) }),
      }),
      imports: createImportsService({
        pool,
        gateway: createAiGateway({ pool, config: aiConfig }),
      }),
      parts: createPartsService({ pool }),
      partMovements: createPartMovementsService(pool),
      serialSpareInspection: createSerialSpareInspectionService(pool),
      vendors: createVendorsService({ pool }),
      purchasing,
      openingBalances: createOpeningBalancesService({ pool }),
      partTransfers: createPartTransfersService(pool),
      audit: createAuditService({ pool }),
      conflicts: createConflictsService({
        pool,
        readablePurchaseCommentOrders: purchasing.readableCommentOrders,
      }),
      ai: createAiService({ pool, config: aiConfig }),
      flags: createFlagsService({ pool }),
      workOrders,
      similarFixSummaries: createSimilarFixSummaries({
        pool,
        gateway: createAiGateway({ pool, config: aiConfig }),
        similarFixes: workOrders.similarFixes,
        technicalDocuments: documents.technicalFor,
        pagesOf,
      }),
      approvalBriefs: createApprovalBriefs({
        pool,
        gateway: createAiGateway({ pool, config: aiConfig }),
      }),
      media,
      documents,
      requests: createRequestsService({ pool, media, mail: siteMail }),
      comments: createCommentsService(pool, {
        mail: siteMail,
        purchaseOrderRead: purchasing.canReadOrder,
      }),
      requestSuggestions: createRequestSuggestions({
        pool,
        gateway: createAiGateway({ pool, config: aiConfig }),
      }),
      labour: createLabourService({ pool }),
      timeSheetExports: createTimeSheetExports({ pool }),
      pmDrafts: createPmDraftsService({
        pool,
        gateway: createAiGateway({
          pool,
          ...(devAi ?? { config: aiConfig }),
        }),
        pms: createPmsService(pool),
        pagesOf,
      }),
      pmIntervalProposals: createPmIntervalProposalsService({
        pool,
        gateway: intervalGateway,
        pms: createPmsService(pool),
      }),
      aiAcceptance: createAiAcceptance(
        pool,
        createAiGateway({ pool, ...(devAi ?? { config: aiConfig }) }),
      ),
      weekDrafts: createWeekDrafts({
        pool,
        gateway: createAiGateway({
          pool,
          ...(devAi ?? { config: aiConfig }),
        }),
      }),
      weekPms: createWeekPmsService({ pool }),
      weekConflicts: createWeekConflictsService({ pool }),
      readyAlternatives: createReadyAlternatives({ pool }),
      backlog,
      workMovement,
      backlogViews: createBacklogViewsService({ pool }),
      homePins: createHomePinsService({ pool }),
      homeReportPins: createHomeReportPinsService({ pool }),
      homeFilters: createHomeFiltersService({ pool }),
      homeWidgets: createHomeWidgetsService({ pool }),
      homeLayouts: createHomeLayoutsService({ pool }),
      homeDefaults: createHomeDefaultsService({ pool }),
      automationRules,
      ruleDrafts,
      ask: createAskService({
        pool,
        gateway: createAiGateway({
          pool,
          ...(devAi ?? { config: aiConfig }),
        }),
      }),
      sitePerformance: createSitePerformanceService({
        pool,
        backlog,
        pmCompliance,
      }),
      reportBuilder,
      reportDraftAsks: createReportDraftAsks({
        pool,
        gateway: createAiGateway({
          pool,
          ...(devAi ?? { config: aiConfig }),
        }),
      }),
      reportFormulas: createReportFormulasService({ pool }),
      reportLibrary: createReportLibraryService({ pool }),
      reportOverviewViews: createReportOverviewViewsService({ pool }),
      reportOwnership: createReportOwnershipService({ pool }),
      reportRelationships: createReportRelationshipsService({ pool }),
      reportRuns,
      chartInsights: createChartInsights({
        pool,
        gateway: createAiGateway({ pool, ...(devAi ?? { config: aiConfig }) }),
        runs: reportRuns,
        pmCompliance,
      }),
      reportHandovers: createReportHandovers({
        pool,
        runs: reportRuns,
        gateway: createAiGateway({ pool, config: aiConfig }),
      }),
      reportExports: createReportExports({ pool, fonts: labelFonts, logoOf }),
      fullExports: createFullExports({
        pool,
        humVersion: process.env.HUM_VERSION || undefined,
        mail:
          mailSecretKey && mailLinkBase
            ? { secretKey: mailSecretKey, publicUrl: mailLinkBase }
            : null,
      }),
      reportSharing: createReportSharingService({ pool }),
      reportSnapshots: createReportSnapshotsService({ pool }),
      reportTrash: createReportTrash({ pool }),
      reportVersions: createReportVersionsService({
        pool,
        reports: reportBuilder,
      }),
      reportSchedules: createReportSchedules({
        pool,
        live: reportRuns.live,
        mail:
          mailSecretKey && mailLinkBase
            ? { secretKey: mailSecretKey, publicUrl: mailLinkBase }
            : null,
        summarise: createReportSummariser(
          createAiGateway({ pool, ...(devAi ?? { config: aiConfig }) }),
        ),
      }),
      pmCompliance,
      pmComplianceViews: createPmComplianceViewsService({ pool }),
      pmCoverage: createPmCoverageService({ pool }),
      repeatBreakdowns: createRepeatBreakdownsService({ pool }),
      costPage: createMaintenanceCostReader({ pool }),
      nameplate: createNameplateService({
        pool,
        proofs: nameplateProofs,
        gateway: createAiGateway({
          pool,
          ...(devAi ?? { config: aiConfig }),
        }),
      }),
      people: createPeopleService({
        pool,
        auth,
        ...(mailSecretKey && mailLinkBase
          ? {
              accountMail: {
                secretKey: mailSecretKey,
                publicUrl: mailLinkBase,
              },
            }
          : {}),
      }),
      labels: createLabelsService({ pool, fonts: labelFonts }),
      closeOutDrafts,
      notifications,
      deliveryLog: createDeliveryLogService({ pool }),
      notificationSettings: createNotificationSettingsService({
        pool,
        mail: siteMail,
        pushMode: push?.modeForPerson,
      }),
      // Settings › Mail service (#413): the site's SMTP setup and its test send.
      mailSetup: createMailSetup({
        pool,
        secretKey: mailSecretKey,
        sendTest: createSmtpTestSender(mailTarget),
      }),
      webhookSetup: createWebhookSetup({
        mailer: notificationMailer,
        pool,
        statement: aiConfig.statement,
        secretKey: webhookSecretKey,
        check: createWebhookSaveCheck(),
        delivery: {
          maySend: workspaceMaySend,
          send: createWebhookPoster(),
          webhookPayload,
        },
      }),
      machineFeeds: createMachineFeeds({ pool }),
      machineIngest: createMachineIngest({ pool }),
      push,
      outsideWritePreview: createOutsideWritePreview({ pool }),
      fixedReadings: createFixedReadings({ pool }),
      agents: createAgentsService({
        pool,
        callsPerMinute: agentCallsPerMinute,
      }),
      agentProposals: createAgentProposalsService({ pool }),
      ...(restore && { restoreSetup: restore.setup }),
    }
  : undefined;

const expiryInterval = 5 * 60 * 1000;
const expireAuditFiles = () =>
  services?.audit
    .expireFiles()
    .catch((err) => console.error("could not expire audit export files:", err));
const auditCleanup = services
  ? setInterval(expireAuditFiles, expiryInterval).unref()
  : undefined;
void expireAuditFiles();

const sweepTimeSheetExports = () =>
  services?.timeSheetExports
    .sweep()
    .catch((err) => console.error("could not settle time sheet exports:", err));
const timeSheetExportSweep = services
  ? setInterval(sweepTimeSheetExports, 60 * 1000).unref()
  : undefined;
void sweepTimeSheetExports();

const sweepReportRuns = () =>
  services?.reportRuns
    .sweep()
    .catch((err) => console.error("could not settle report runs:", err));
const reportRunSweep = services
  ? setInterval(sweepReportRuns, 60 * 1000).unref()
  : undefined;
void sweepReportRuns();

const sweepReportExports = () =>
  services?.reportExports
    .sweep()
    .catch((err) => console.error("could not settle report exports:", err));
const reportExportSweep = services
  ? setInterval(sweepReportExports, 60 * 1000).unref()
  : undefined;
void sweepReportExports();

// Full exports past their 7 days lose their file, and one whose server
// stopped while building it is marked failed (#1466).
let sweepingFullExports = false;
const sweepFullExports = async () => {
  if (!services || sweepingFullExports) return;
  sweepingFullExports = true;
  try {
    await services.fullExports.sweep();
  } catch (err) {
    console.error("could not settle full exports:", err);
  } finally {
    sweepingFullExports = false;
  }
};
const fullExportSweep = services
  ? setInterval(sweepFullExports, 60 * 1000).unref()
  : undefined;
void sweepFullExports();

// Exports uploaded at first run and then left lose their file (#1487).
let sweepingRestoreUploads = false;
const sweepRestoreUploads = async () => {
  if (!restore || sweepingRestoreUploads) return;
  sweepingRestoreUploads = true;
  try {
    await restore.sweep();
  } catch (err) {
    console.error("could not clear uploaded exports:", err);
  } finally {
    sweepingRestoreUploads = false;
  }
};
const restoreUploadSweep = restore
  ? setInterval(sweepRestoreUploads, 60 * 1000).unref()
  : undefined;
void sweepRestoreUploads();

let sweepingReportSchedules = false;
const sweepReportSchedules = async () => {
  if (!services || sweepingReportSchedules) return;
  sweepingReportSchedules = true;
  try {
    await services.reportSchedules.sweep();
  } catch (err) {
    console.error("could not run report schedules:", err);
  } finally {
    sweepingReportSchedules = false;
  }
};
const reportScheduleSweep = services
  ? setInterval(sweepReportSchedules, 60 * 1000).unref()
  : undefined;
void sweepReportSchedules();

// Late entry decisions become final when their Undo time is over (#77),
// even while nobody syncs or opens the inbox.
const finalizeDecisions = () =>
  services?.sync
    .finalizeDue()
    .catch((err) => console.error("could not finalize review decisions:", err));
const reviewFinalizer = services
  ? setInterval(finalizeDecisions, 1000).unref()
  : undefined;

// A person's decision on an agent's proposal is written when its Undo
// closes (#572), even while nobody opens it.
const finalizeProposals = () =>
  services?.agentProposals
    .finalizeDue()
    .catch((err) =>
      console.error("could not finalize agent proposal decisions:", err),
    );
const proposalFinalizer = services
  ? setInterval(finalizeProposals, 1000).unref()
  : undefined;

// Recordings past the time their site keeps them lose their bytes (AI
// rule 9), and close-out drafts cut off mid-call are sent again (#165):
// once at start, then hourly.
const sweepRecordings = () => {
  services?.media
    .sweep()
    .catch((err) => console.error("could not clear expired recordings:", err));
  services?.closeOutDrafts
    .sweep()
    .catch((err) => console.error("could not resend close-out drafts:", err));
  if (services)
    pruneKeyCalls(pool).catch((err) =>
      console.error("could not remove old API request IDs and pages:", err),
    );
};
const retentionSweep = services
  ? setInterval(sweepRecordings, 60 * 60 * 1000).unref()
  : undefined;
void sweepRecordings();

// Guests past their end date lose access even while no device of theirs
// calls in (#176); one that calls in sees the gate at once anyway.
const endGuests = () =>
  services &&
  sweepGuests(pool).catch((err) =>
    console.error("could not end expired guest access:", err),
  );
const guestSweep = services
  ? setInterval(endGuests, 60 * 1000).unref()
  : undefined;
void endGuests();

let sweepingPms = false;
const sweepPms = async () => {
  if (!services || sweepingPms) return;
  sweepingPms = true;
  try {
    await runPmSweep(pool, new Date());
  } catch (err) {
    console.error("could not issue scheduled PM work:", err);
  } finally {
    sweepingPms = false;
  }
};
const pmSweep = services ? setInterval(sweepPms, 60 * 1000).unref() : undefined;
void sweepPms();

// Notifications (#413): at the start of a lead's shift, their work due
// today or overdue reaches the inbox, with one push. The dispatcher below
// turns the events into rows.
let sweepingDueWork = false;
const sweepDue = async () => {
  if (!services || sweepingDueWork) return;
  sweepingDueWork = true;
  try {
    await sweepDueWork(pool, new Date());
  } catch (err) {
    console.error("could not tell leads of due work:", err);
  } finally {
    sweepingDueWork = false;
  }
};
const dueWorkSweep = services
  ? setInterval(sweepDue, 60 * 1000).unref()
  : undefined;
void sweepDue();

let sweepingStock = false;
const sweepReplenishment = async () => {
  if (!services || sweepingStock) return;
  sweepingStock = true;
  try {
    await sweepStockAlerts(pool);
  } catch (err) {
    console.error("could not find stock below minimum:", err);
  } finally {
    sweepingStock = false;
  }
};
const replenishmentSweep = services
  ? setInterval(sweepReplenishment, 60 * 1000).unref()
  : undefined;
void sweepReplenishment();

// #524: at 06:00 site time, a site's Planners get one summary of the PM
// work orders Hum created since the last one.
let sweepingPmSummaries = false;
const sweepPmSummary = async () => {
  if (!services || sweepingPmSummaries) return;
  sweepingPmSummaries = true;
  try {
    await sweepPmSummaries(pool, new Date());
  } catch (err) {
    console.error("could not sum up PM work orders:", err);
  } finally {
    sweepingPmSummaries = false;
  }
};
const pmSummarySweep = services
  ? setInterval(sweepPmSummary, 60 * 1000).unref()
  : undefined;
void sweepPmSummary();

// #1481: each approver and backup hears once of all the upgrade made wait.
// The holds are in by now. It runs until it goes through, once for each start.
let summedUp = !services;
let summingUp = false;
const sumUpHolds = async () => {
  if (summedUp || summingUp) return;
  summingUp = true;
  try {
    await sumUpUpgrade(pool);
    summedUp = true;
    clearInterval(upgradeSummary);
  } catch (err) {
    console.error("could not sum up the approvals of the upgrade:", err);
  } finally {
    summingUp = false;
  }
};
const upgradeSummary = setInterval(sumUpHolds, 60 * 1000).unref();
void sumUpHolds();

let sweepingIntervalProposals = false;
const sweepIntervalProposal = async () => {
  if (!services || sweepingIntervalProposals) return;
  sweepingIntervalProposals = true;
  try {
    await sweepIntervalProposals(pool, intervalGateway, new Date());
  } catch (err) {
    console.error("could not look at PM intervals:", err);
  } finally {
    sweepingIntervalProposals = false;
  }
};
const intervalProposalSweep = services
  ? setInterval(sweepIntervalProposal, 60 * 1000).unref()
  : undefined;
void sweepIntervalProposal();

// Queue eligible pushes in the transaction that records their inbox rows.
let dispatching = false;
const dispatchNotifications = async () => {
  if (!services || dispatching) return;
  dispatching = true;
  try {
    await dispatchEvents(pool, {
      mailer: notificationMailer,
      purchaseNoticeAccess: purchasing.canReadNotice,
      purchaseOrderRead: purchasing.canReadOrder,
      ...(push && { enqueuePush: push.enqueue }),
    });
  } catch (err) {
    console.error("could not dispatch notifications:", err);
  } finally {
    dispatching = false;
  }
};
const notificationDispatch = services
  ? setInterval(dispatchNotifications, 1000).unref()
  : undefined;

// Automation rules (#1504): each event runs the rules that were on for it,
// once, however many servers share the database. One that fails waits and is
// tried again.
let runningRules = false;
const runRules = async () => {
  if (!services || runningRules) return;
  runningRules = true;
  try {
    await runAutomationRules(pool);
  } catch (err) {
    console.error("could not run automation rules:", withoutContents(err));
  } finally {
    runningRules = false;
  }
};
const ruleRunner = services ? setInterval(runRules, 1000).unref() : undefined;

let sendingPush = false;
const dispatchPush = async () => {
  if (!services || !push || sendingPush) return;
  sendingPush = true;
  try {
    await push.dispatchReady();
  } catch (err) {
    console.error("could not dispatch pushes:", err);
  } finally {
    sendingPush = false;
  }
};
const pushDispatch =
  services && push ? setInterval(dispatchPush, 1000).unref() : undefined;
void dispatchPush();

const pruneOld = () => {
  if (!services) return;
  void pruneNotifications(pool).catch((err) =>
    console.error("could not remove old notifications:", err),
  );
  void services.machineFeeds
    .prune()
    .catch((err) => console.error("could not remove old machine tests:", err));
};
const notificationPrune = services
  ? setInterval(pruneOld, 24 * 60 * 60 * 1000).unref()
  : undefined;
void pruneOld();

// Queued mail goes out every few seconds; each send asks again whether the
// person may still read the record and still wants the email (`mayEmail`).
// Failures stay on their delivery row for retry. Log no message or payload.
const mail =
  services && mailSecretKey
    ? createMailDispatcher({
        pool,
        secretKey: mailSecretKey,
        maySend: mayEmail,
        compose: async (mail) =>
          (await services.reportSchedules.compose(mail)) ??
          (mailLinkBase ? composeSummary(mail, mailLinkBase) : null),
        send: createSmtpSender(mailTarget),
      })
    : null;
let sendingMail = false;
const sendMail = async () => {
  if (!mail || sendingMail) return;
  sendingMail = true;
  try {
    await mail.dispatch();
  } catch (err) {
    console.error(
      "could not send queued mail:",
      err instanceof Error ? err.message : err,
    );
  } finally {
    sendingMail = false;
  }
};
const mailDispatch = mail ? setInterval(sendMail, 5000).unref() : undefined;

const webhookWorker = services && startWebhookWorker(services.webhookSetup);

let webApp: ReturnType<typeof loadWebApp>["webApp"];
try {
  webApp = loadWebApp().webApp;
} catch (err) {
  if (!(err instanceof WebAppConfigError)) throw err;
  console.error(`Web app settings: ${err.message}`);
  await pool.end();
  process.exit(1);
}
if (!webApp && !import.meta.url.endsWith("/src/index.ts")) {
  console.warn(
    "Built web app not found; serving API routes only. Run pnpm build or set HUM_WEB_DIR.",
  );
}

const server = serve(
  {
    fetch: createApp({
      checkDatabase,
      services,
      publicUrl,
      trustedProxy: process.env.HUM_TRUSTED_PROXY === "1",
      webApp,
      pageSizes: { size: pageSize, max: pageMax },
    }).fetch,
    port,
    hostname,
  },
  (info) =>
    console.log(`hum-server listening on http://${hostname}:${info.port}`),
);

let shuttingDown = false;
function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  clearInterval(auditCleanup);
  clearInterval(timeSheetExportSweep);
  clearInterval(reportRunSweep);
  clearInterval(reportExportSweep);
  clearInterval(fullExportSweep);
  services?.fullExports.stop();
  clearInterval(restoreUploadSweep);
  clearInterval(reportScheduleSweep);
  clearInterval(reviewFinalizer);
  clearInterval(proposalFinalizer);
  clearInterval(retentionSweep);
  clearInterval(guestSweep);
  clearInterval(pmSweep);
  clearInterval(dueWorkSweep);
  clearInterval(replenishmentSweep);
  clearInterval(pmSummarySweep);
  clearInterval(upgradeSummary);
  clearInterval(intervalProposalSweep);
  clearInterval(notificationDispatch);
  clearInterval(ruleRunner);
  clearInterval(pushDispatch);
  clearInterval(notificationPrune);
  clearInterval(mailDispatch);
  const webhooksStopped = webhookWorker?.stop();
  server.close(async () => {
    await webhooksStopped;
    Promise.all([pool.end(), restore?.close()]).finally(() => process.exit(0));
  });
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
