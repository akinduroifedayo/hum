import { randomUUID } from "node:crypto";
import {
  AGENT_KEY_PREFIX,
  AGENT_WRITES_HEADER,
  type AgentCallCode,
  type AgentError,
  type AgentProposalError,
  type AgentProposeError,
  AI_SECRET_CAP,
  type AiProviderRequest,
  type AiSettingsError,
  ASSET_REFUSALS,
  type AssetError,
  type AssetRefusal,
  type AssetTypeDetail,
  type AssetTypeError,
  AUDIT_SOURCES_HEADER,
  type AuditError,
  type AuthError,
  agentCallReason,
  agentProposeReason,
  agentWrites,
  assetCommandKinds,
  auditExportAs,
  auditPageAs,
  type Client,
  type CloseOutSettingError,
  DOCUMENT_REFUSALS,
  type DocumentError,
  type DocumentRefusal,
  documentViewOf,
  exactAuditFilter,
  FLAG_REFUSALS,
  type FlagError,
  type FlagRefusal,
  flagCommandKinds,
  type GuestError,
  type HoldReasonsError,
  holdCommandKinds,
  isAgentKey,
  isAiFeature,
  isAiMode,
  isClient,
  isDeviceId,
  isRequestToken,
  isUnits,
  isWeekStart,
  type LabelError,
  type LinkError,
  type LocationError,
  labourPlanFields,
  MAX_MEDIA_PART_BYTES,
  MAX_NAMEPLATE_PHOTO_CHARS,
  MEDIA_REFUSALS,
  type MediaError,
  type MediaRefusal,
  type NameplateError,
  type NotificationFilter,
  newAssetDowntimeOf,
  newStepFields,
  normalisePassword,
  notificationFilters,
  type PartReservationCommand,
  type PartShortageFill,
  type PeopleError,
  parseAddAgentRequest,
  parseAddPersonRequest,
  parseAgentGrantRequest,
  parseAgentProposalBody,
  parseAgentReadOnlyRequest,
  parseAgentTriageBody,
  parseAssetCommand,
  parseAuditFilter,
  parseCategoryCorrection,
  parseChecklistResultInput,
  parseChecklistSignoffInput,
  parseChecklistStepChanges,
  parseCheckpointResultInput,
  parseCloseOutChanges,
  parseCloseOutCommand,
  parseCloseOutSettingInput,
  parseConfirmRequest,
  parseCostLinesQuery,
  parseDowntimeCommand,
  parseFindingResponseInput,
  parseFlagCommand,
  parseHoldCommand,
  parseHoldReasonsInput,
  parseInviteGuestRequest,
  parseInviteImportedRequest,
  parseLabelPrintRequest,
  parseLabelToken,
  parseLabourRateInput,
  parseLabourSettingInput,
  parseMatchDraft,
  parseNewRequest,
  parseNotificationChoices,
  parseOtherCostCategoriesInput,
  parseOtherCostCorrection,
  parseOtherCostInput,
  parsePartKitCommand,
  parsePartReservationCommand,
  parsePartShortageFill,
  parsePriorityChange,
  parsePrioritySetting,
  parseQuietHours,
  parseReadinessCommand,
  parseRejectRequest,
  parseRoleChange,
  parseSiteNotificationDefaults,
  parseStopReasonsInput,
  parseTimeEntryInput,
  parseTriageDecision,
  parseWorkOrderMove,
  type RequestSendError,
  readableAgentWrites,
  readableAuditSources,
  SCHEDULE_REFUSALS,
  type ScheduleError,
  type ScheduleRefusal,
  SESSION_STATUS_PATH,
  type SessionView,
  type SetupField,
  type SetupProblem,
  type SetupRequest,
  SITE_FIELDS,
  SITE_MEDIA_FIELDS,
  SITE_REQUEST_FIELDS,
  type SiteDetails,
  type SiteError,
  type SiteInput,
  type SiteMediaSettings,
  type SiteRequestSettings,
  type StopReasonsError,
  SYNC_IDENTITY_HEADER,
  siteMediaChangesOf,
  siteRequestChangesOf,
  TRIAGE_REFUSALS,
  type TriageError,
  unlockReasonOf,
  WORK_ORDER_REFUSALS,
  type WorkOrderError,
  type WorkOrderRefusal,
  workOrderMoveKinds,
} from "@hum/session";
import {
  CursorRefused,
  ProtocolError,
  type PullResponse,
  type PushResponse,
  parsePullRequest,
  parsePushRequest,
} from "@hum/sync";
import { readRequestBody } from "@modelcontextprotocol/server";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { csrf } from "hono/csrf";
import { matchedRoutes } from "hono/route";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { Pool } from "pg";
import { parseProgramWords } from "./agent-comments.ts";
import { agentCall, needsRequestId } from "./agent-policy.ts";
import type {
  AgentProposalsService,
  ProposeCall,
  RequesterReasonError,
  TargetError,
} from "./agent-proposals.ts";
import { readProposedRequest } from "./agent-requests.ts";
import { parseStatusMove } from "./agent-status.ts";
import type { AgentCaller, AgentsService } from "./agents.ts";
import type { AiService } from "./ai.ts";
import type { AiAcceptance } from "./ai-acceptance.ts";
import { mountApiDocs } from "./api-docs.ts";
import type { createApprovalBriefs } from "./approval-brief.ts";
import { mountApprovalRuleRoutes } from "./approval-rule-routes.ts";
import { createApprovalRulesService } from "./approval-rules.ts";
import type { AskService } from "./ask.ts";
import {
  type AssetTypesService,
  readAssetTypePatch,
  readCreateAssetType,
} from "./asset-types.ts";
import {
  type AssetsService,
  readAssetChanges,
  readNewAsset,
} from "./assets.ts";
import type { AuditService } from "./audit.ts";
import type { AuthService, Identity } from "./auth.ts";
import {
  type AutomationRulesService,
  mountAutomationRuleRoutes,
  type RuleDrafts,
} from "./automation-rule-routes.ts";
import type { BacklogService } from "./backlog.ts";
import { mountBacklogViewRoutes } from "./backlog-view-routes.ts";
import type { BacklogViewsService } from "./backlog-views.ts";
import {
  type ChartInsightsService,
  mountChartInsightRoutes,
} from "./chart-insights.ts";
import { type ChecklistError, readTemplateChanges } from "./checklists.ts";
import type { CloseOutDraftsService } from "./close-out-draft.ts";
import {
  type CommentsService,
  commentId,
  commentPhotos,
  commentRecord,
} from "./comments.ts";
import type { ConflictsService } from "./conflicts.ts";
import type { DeliveryLogService } from "./delivery-log.ts";
import {
  type DocumentsService,
  readApprovalDigest,
  readDocumentFile,
  readDocumentNote,
  readKeepOnPhones,
  readNewDocument,
  readUseVersion,
} from "./documents.ts";
import type { FirstWeekService } from "./first-week.ts";
import {
  mountFirstWeekRoutes,
  mountFirstWeekSuggestionRoute,
} from "./first-week-routes.ts";
import type { FirstWeekSuggestions } from "./first-week-suggestion.ts";
import {
  type createFixedReadings,
  mountFixedReadingApprovals,
} from "./fixed-readings.ts";
import { type FlagsService, readNewFlag } from "./flags.ts";
import { mountFullExportRoutes } from "./full-export-routes.ts";
import type { FullExportsService } from "./full-exports.ts";
import type { DatabaseCheck, HealthResponse } from "./health.ts";
import { mountHomeDefaultRoutes } from "./home-default-routes.ts";
import type { HomeDefaultsService } from "./home-defaults.ts";
import type { HomeFiltersService } from "./home-filters.ts";
import { mountHomeLayoutRoutes } from "./home-layout-routes.ts";
import type { HomeLayoutsService } from "./home-layouts.ts";
import { mountHomePinRoutes } from "./home-pin-routes.ts";
import type { HomePinsService } from "./home-pins.ts";
import { mountHomeReportPinRoutes } from "./home-report-pin-routes.ts";
import type { HomeReportPinsService } from "./home-report-pins.ts";
import {
  mountHomeFilterRoutes,
  mountHomeWidgetRoutes,
} from "./home-widget-routes.ts";
import type { HomeWidgetsService } from "./home-widgets.ts";
import { mountAttachmentRoutes } from "./import-attachment-routes.ts";
import { mountImportRoutes } from "./import-routes.ts";
import type { ImportsService } from "./imports.ts";
import { keyAnswers } from "./key-errors.ts";
import {
  API_PAGE_MAX,
  API_PAGE_SIZE,
  createKeyPages,
  ownPage,
  type PageSizes,
} from "./key-pages.ts";
import { createKeyRequests, REQUEST_ID_HEADER } from "./key-requests.ts";
import { askedStatuses, keyAnswer } from "./key-status.ts";
import { type LabelsService, labelHeaders } from "./labels.ts";
import {
  type LabourError,
  type LabourService,
  parseCostPeriod,
  parseTimeSheetQuery,
} from "./labour.ts";
import { type LocationsService, readLocationFields } from "./locations.ts";
import type { MachineFeedsService } from "./machine-feeds.ts";
import type { MachineIngest } from "./machine-ingest.ts";
import { MACHINE_PATHS, mountMachineRoutes } from "./machine-routes.ts";
import type { MailSetup } from "./mail-setup.ts";
import type { MainPhotoFile } from "./main-photo.ts";
import { serveMcp } from "./mcp.ts";
import { MAX_RANGE_BYTES, type MediaService } from "./media.ts";
import { type createMetersService, parseProgramReading } from "./meters.ts";
import { createMonitorService } from "./monitor.ts";
import { mountMonitorRoutes } from "./monitor-routes.ts";
import type { NameplateService } from "./nameplate.ts";
import type {
  NotificationsError,
  NotificationsService,
} from "./notification-inbox.ts";
import type {
  MySettingsInput,
  NotificationSettingsError,
  NotificationSettingsService,
} from "./notification-settings.ts";
import type {
  OpeningBalanceBatchInput,
  OpeningBalanceError,
  OpeningBalancesService,
} from "./opening-balances.ts";
import {
  mountOutsideWritePreview,
  type OutsideWritePreviewService,
} from "./outside-write-preview.ts";
import { registerPartMovementRoutes } from "./part-movement-routes.ts";
import type { PartMovementsService } from "./part-movements.ts";
import { mountPartTransferRoutes } from "./part-transfer-routes.ts";
import type { PartTransfersService } from "./part-transfers.ts";
import type {
  NewBinInput,
  NewPartInput,
  NewStoreroomInput,
  PartsError,
  PartsService,
  UpdatePartInput,
} from "./parts.ts";
import { DUMMY_HASH, verifyPassword } from "./passwords.ts";
import type { PeopleService } from "./people.ts";
import {
  cachedRendition,
  type PictureSize,
  pictureSizeOf,
} from "./picture-rendition.ts";
import type { PmDraftsService } from "./pm-ai-draft.ts";
import type { PmComplianceService } from "./pm-compliance.ts";
import { mountPmComplianceViewRoutes } from "./pm-compliance-view-routes.ts";
import type { PmComplianceViewsService } from "./pm-compliance-views.ts";
import type { PmCoverageService } from "./pm-coverage.ts";
import { mountPmCoverageRoutes } from "./pm-coverage-routes.ts";
import type { PmIntervalProposalsService } from "./pm-interval-proposal.ts";
import { readRecoveryConfirm } from "./pm-recovery-suggestion.ts";
import type { createRoutesService } from "./pm-routes.ts";
import type { createPmsService } from "./pms.ts";
import type { PurchasingService } from "./purchasing.ts";
import { mountPurchasingRoutes } from "./purchasing-routes.ts";
import {
  isPushMode,
  PUSH_LOG_PAGE_MAX,
  PUSH_LOG_PAGE_SIZE,
  type PushError,
  type PushLogStatus,
  type PushService,
  pushLogStatuses,
} from "./push.ts";
import {
  type ReadyAlternativesService,
  readOpening,
} from "./ready-alternatives.ts";
import { mountRepeatBreakdownRoutes } from "./repeat-breakdown-routes.ts";
import type { RepeatBreakdownsService } from "./repeat-breakdowns.ts";
import type { ReportBuilderService } from "./report-builder.ts";
import { mountReportCombinationRoutes } from "./report-combination-routes.ts";
import {
  mountReportDraftAskRoutes,
  type ReportDraftAsks,
} from "./report-draft-asks.ts";
import { mountReportExportRoutes } from "./report-export-routes.ts";
import type { ReportExportsService } from "./report-exports.ts";
import { mountReportFormulaRoutes } from "./report-formula-routes.ts";
import type { ReportFormulasService } from "./report-formulas.ts";
import type { ReportHandoversService } from "./report-handover.ts";
import { mountReportHandoverRoutes } from "./report-handover-routes.ts";
import type { ReportLibraryService } from "./report-library.ts";
import { mountReportLibraryRoutes } from "./report-library-routes.ts";
import { mountReportOverviewViewRoutes } from "./report-overview-view-routes.ts";
import type { ReportOverviewViewsService } from "./report-overview-views.ts";
import type { ReportOwnershipService } from "./report-ownership.ts";
import { mountReportOwnershipRoutes } from "./report-ownership-routes.ts";
import type { ReportRelationshipsService } from "./report-relationships.ts";
import {
  mountReportBuilderRoutes,
  mountReportRunRoutes,
  mountReportScheduleRoutes,
  mountReportSharingRoutes,
  mountReportTrashRoutes,
  mountReportVersionRoutes,
} from "./report-routes.ts";
import type { ReportRunsService } from "./report-runs.ts";
import type { ReportSchedulesService } from "./report-schedules.ts";
import type { ReportSharingService } from "./report-sharing.ts";
import { mountReportSnapshotRoutes } from "./report-snapshot-routes.ts";
import type { ReportSnapshotsService } from "./report-snapshots.ts";
import type { ReportTrashService } from "./report-trash.ts";
import type { ReportVersionsService } from "./report-versions.ts";
import type { createRequestSuggestions } from "./request-suggestions.ts";
import {
  DEVICE_COOKIE,
  isDevice,
  newDevice,
  type RequestsError,
  type RequestsService,
} from "./requests.ts";
import type { RestoreSetup } from "./restore-setup.ts";
import {
  mountRestoreSetupRoutes,
  RESTORE_PART_PATH,
  RESTORE_SETUP_PATH,
  restoreSetupGuard,
} from "./restore-setup-routes.ts";
import {
  createRouteGate,
  type GatedRoute,
  isAutomatic,
  type Permit,
} from "./route-gate.ts";
import {
  readCrewChange,
  readNewCrew,
  readNewShift,
  readShiftChange,
} from "./schedule.ts";
import { registerSerialSpareInspectionRoutes } from "./serial-spare-inspection-routes.ts";
import type { SerialSpareInspectionService } from "./serial-spare-inspection-store.ts";
import { mountShortageRoutes } from "./shortage-routes.ts";
import { createShortagesService } from "./shortages.ts";
import type { createSimilarFixSummaries } from "./similar-fixes-summary.ts";
import type { SitePerformanceService } from "./site-performance.ts";
import { mountSitePerformanceRoutes } from "./site-performance-routes.ts";
import { mountSiteTargetRoutes } from "./site-target-routes.ts";
import { createSiteTargetsService } from "./site-targets.ts";
import type { SitesService } from "./sites.ts";
import { AccessEnded, PhoneUpdateRequired, type SyncService } from "./sync.ts";
import {
  parseTimeSheetPress,
  type TimeSheetExportError,
  type TimeSheetExportService,
} from "./time-sheet-exports.ts";
import type {
  LinkPartVendorInput,
  ListPartVendorsOptions,
  NewVendorInput,
  UpdatePartVendorInput,
  UpdateVendorInput,
  VendorsService,
} from "./vendors.ts";
import { isAssetPath, type WebApp, type WebAppFile } from "./web-app.ts";
import { mountWebhookRoutes, webhookNoStore } from "./webhook-routes.ts";
import type { WebhookSetup } from "./webhook-setup.ts";
import type { WeekConflictsService } from "./week-conflicts.ts";
import { readDraftConfirm, type WeekDraftsService } from "./week-draft.ts";
import type { WeekLockError } from "./week-lock.ts";
import type { WeekPmsService } from "./week-pms.ts";
import type { WorkMovementService } from "./work-movement.ts";
import { createWorkOrderApprovalDecisionsService } from "./work-order-approval-decisions.ts";
import { mountWorkOrderApprovalRoutes } from "./work-order-approval-routes.ts";
import {
  readNewWorkOrder,
  readWorkOrderChanges,
  type WorkOrdersService,
} from "./work-orders.ts";

export const SESSION_COOKIE = "hum_session";
// Browsers cap cookie lifetimes near 400 days; the server ends idle sessions
// and re-issues the cookie on every signed-in answer.
const COOKIE_MAX_AGE = 400 * 24 * 60 * 60;
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const MAX_EMAIL = 320;
const MAX_PASSWORD = 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TIME_SHEET_EXPORT_STATUS: Record<
  TimeSheetExportError["error"],
  ContentfulStatusCode
> = {
  not_found: 404,
  role_refused: 403,
  press_reused: 409,
  expired: 410,
};

const LABOUR_STATUS: Record<LabourError["error"], ContentfulStatusCode> = {
  not_found: 404,
  role_refused: 403,
  invalid: 400,
  labour_changed: 409,
  labour_rate_backdated: 400,
  labour_rate_person_invalid: 400,
  labour_rate_role_refused: 403,
  time_category_name_taken: 409,
  time_category_normal_kept: 409,
  time_category_kept: 409,
  time_category_changed: 409,
  time_category_unchanged: 409,
  time_category_not_correctable: 409,
  time_category_role_refused: 403,
  work_order_time_category_invalid: 409,
  other_cost_categories_changed: 409,
  other_cost_categories_none_live: 409,
  other_cost_category_name_taken: 409,
  other_cost_category_kept: 409,
  other_cost_invalid: 409,
  other_cost_category_invalid: 409,
  other_cost_receipt_invalid: 409,
  other_cost_role_refused: 403,
  other_cost_changed: 409,
  other_cost_unchanged: 409,
  work_order_locked: 409,
  work_order_not_assigned: 403,
  id_taken: 409,
};

type SetupText = Exclude<
  SetupField,
  "organisation.units" | "client" | "device_id"
>;

/**
 * Each first-run text field's cap, and the problem it answers when it runs
 * over the cap or holds U+0000.
 */
const SETUP_TEXT: Record<SetupText, { cap: number; problem: SetupProblem }> = {
  "organisation.name": { cap: 200, problem: "too_long" },
  "admin.name": { cap: 200, problem: "too_long" },
  "admin.email": { cap: MAX_EMAIL, problem: "bad_email" },
  "admin.password": { cap: MAX_PASSWORD, problem: "password_too_long" },
  "site.name": { cap: 200, problem: "too_long" },
  "site.code": { cap: 16, problem: "bad_code" },
  "site.time_zone": { cap: 64, problem: "bad_time_zone" },
  "site.currency": { cap: 16, problem: "bad_currency" },
};

const SITE_STATUS = {
  invalid: 400,
  invalid_setting: 400,
  bad_request: 400,
  signed_out: 401,
  session_ended: 401,
  not_allowed: 403,
  not_found: 404,
  code_taken: 409,
  requester_confirmation_required: 409,
} as const satisfies Record<SiteError["error"], ContentfulStatusCode>;

const PEOPLE_STATUS = {
  bad_request: 400,
  invalid: 400,
  signed_out: 401,
  session_ended: 401,
  not_allowed: 403,
  not_found: 404,
  email_taken: 409,
  not_ended: 409,
  access_ended: 409,
  roles_changed: 409,
  last_admin: 409,
  guest_end_date_passed: 409,
} as const satisfies Record<PeopleError["error"], ContentfulStatusCode>;

const { email_taken: _, ...AGENT_PEOPLE_STATUS } = PEOPLE_STATUS;
const AGENT_STATUS = {
  ...AGENT_PEOPLE_STATUS,
  never_for_agents: 403,
  not_yet_for_agents: 403,
  no_grant_needed: 400,
  role_refused: 403,
} as const satisfies Record<AgentError["error"], ContentfulStatusCode>;

const GUEST_STATUS = {
  bad_request: 400,
  invalid: 400,
  signed_out: 401,
  session_ended: 401,
  not_allowed: 403,
  not_found: 404,
  email_taken: 409,
} as const satisfies Record<GuestError["error"], ContentfulStatusCode>;

const LINK_STATUS = {
  invalid: 400,
  link_unusable: 404,
  expired: 410,
} as const satisfies Record<LinkError["error"], ContentfulStatusCode>;

const LOCATION_STATUS = {
  invalid: 400,
  bad_request: 400,
  signed_out: 401,
  session_ended: 401,
  role_refused: 403,
  not_found: 404,
  id_taken: 409,
  location_cycle: 409,
  location_parent_missing: 409,
  location_parent_other_site: 409,
  code_taken: 409,
} as const satisfies Record<LocationError["error"], ContentfulStatusCode>;

const ASSET_TYPE_STATUS = {
  invalid: 400,
  bad_request: 400,
  signed_out: 401,
  session_ended: 401,
  role_refused: 403,
  not_found: 404,
  field_not_found: 409,
  default_pm_not_found: 409,
  version_conflict: 409,
  starter_locked: 409,
  type_in_use: 409,
  archived: 409,
} as const satisfies Record<AssetTypeError["error"], ContentfulStatusCode>;

const ASSET_STATUS = {
  ...(Object.fromEntries(ASSET_REFUSALS.map((r) => [r, 409])) as Record<
    AssetRefusal,
    409
  >),
  invalid: 400,
  bad_request: 400,
  signed_out: 401,
  session_ended: 401,
  role_refused: 403,
  not_found: 404,
  id_taken: 409,
} as const satisfies Record<AssetError["error"], ContentfulStatusCode>;

const FLAG_STATUS = {
  ...(Object.fromEntries(FLAG_REFUSALS.map((r) => [r, 409])) as Record<
    FlagRefusal,
    409
  >),
  flag_not_raiser: 403,
  id_taken: 409,
  invalid: 400,
  bad_request: 400,
  role_refused: 403,
  not_found: 404,
} as const satisfies Record<FlagError["error"], ContentfulStatusCode>;

const WORK_ORDER_STATUS = {
  ...(Object.fromEntries(WORK_ORDER_REFUSALS.map((r) => [r, 409])) as Record<
    WorkOrderRefusal,
    409
  >),
  work_order_not_assigned: 403,
  work_order_readiness_not_assigned: 403,
  id_taken: 409,
  priority_setting_changed: 409,
  invalid: 400,
  bad_request: 400,
  role_refused: 403,
  not_found: 404,
} as const satisfies Record<WorkOrderError["error"], ContentfulStatusCode>;

const HOLD_REASONS_STATUS = {
  hold_reasons_changed: 409,
  hold_reason_kept: 409,
  hold_reason_name_taken: 409,
  hold_reasons_none_live: 400,
  invalid: 400,
} as const satisfies Record<
  Exclude<HoldReasonsError["error"], never> | "hold_reasons_changed",
  ContentfulStatusCode
>;

const STOP_REASONS_STATUS = {
  stop_reasons_changed: 409,
  stop_reason_kept: 409,
  stop_reason_name_taken: 409,
  invalid: 400,
  role_refused: 403,
  not_found: 404,
} as const satisfies Record<
  StopReasonsError["error"] | "role_refused" | "not_found",
  ContentfulStatusCode
>;

const CLOSE_OUT_SETTING_STATUS = {
  closeout_setting_changed: 409,
  closeout_entry_kept: 409,
  closeout_entry_name_taken: 409,
  invalid: 400,
} as const satisfies Record<
  CloseOutSettingError["error"] | "closeout_setting_changed",
  ContentfulStatusCode
>;

const SCHEDULE_STATUS = {
  ...(Object.fromEntries(SCHEDULE_REFUSALS.map((r) => [r, 409])) as Record<
    ScheduleRefusal,
    409
  >),
  site_crew_member_invalid: 400,
  site_crew_lead_invalid: 400,
  site_crew_shift_invalid: 400,
  name_taken: 409,
  version_changed: 409,
  invalid: 400,
  bad_request: 400,
  role_refused: 403,
  not_found: 404,
} as const satisfies Record<ScheduleError["error"], ContentfulStatusCode>;

const WEEK_LOCK_STATUS = {
  bad_request: 400,
  reason_required: 400,
  role_refused: 403,
  not_found: 404,
} as const satisfies Record<WeekLockError["error"], ContentfulStatusCode>;

const MEDIA_STATUS = {
  ...(Object.fromEntries(MEDIA_REFUSALS.map((r) => [r, 409])) as Record<
    MediaRefusal,
    409
  >),
  file_too_large: 413,
  part_out_of_range: 400,
  part_size_wrong: 400,
  part_hash_wrong: 400,
  media_digest_mismatch: 422,
  media_gone: 410,
  work_order_locked: 409,
  invalid: 400,
  bad_request: 400,
  not_allowed: 403,
  not_found: 404,
} as const satisfies Record<MediaError["error"], ContentfulStatusCode>;

const NAMEPLATE_STATUS = {
  bad_request: 400,
  not_found: 404,
  role_refused: 403,
  signed_out: 401,
  session_ended: 401,
  ai_off: 409,
  read_failed: 502,
  photo_invalid: 400,
  photo_too_large: 413,
} as const satisfies Record<NameplateError["error"], ContentfulStatusCode>;

/** A decision's answer: a refusal Hum holds by name is 409, like a stale command. */
const TRIAGE_STATUS = {
  not_found: 404,
  role_refused: 403,
  bad_request: 400,
  invalid: 400,
  id_taken: 409,
  ...Object.fromEntries(TRIAGE_REFUSALS.map((r) => [r, 409])),
  ...Object.fromEntries(WORK_ORDER_REFUSALS.map((r) => [r, 409])),
} as Record<TriageError["error"], ContentfulStatusCode>;

const AGENT_PROPOSAL_STATUS = {
  ...WORK_ORDER_STATUS,
  ...ASSET_STATUS,
  ...LOCATION_STATUS,
  ...TRIAGE_STATUS,
  already_decided: 409,
  proposal_changed: 409,
  priority_changed: 409,
  undo_too_late: 409,
  undo_unavailable: 409,
  asset_retired: 409,
  request_decided: 409,
  person_only: 403,
  meter_input_invalid: 400,
  checklist_not_signed: 409,
  comment_input_invalid: 400,
  mention_refused: 409,
  comment_not_author: 403,
  comment_edit_window: 409,
  comment_withdrawn: 409,
  request_paused: 409,
  request_place_missing: 409,
  request_limit_reached: 429,
} as const satisfies Record<
  AgentProposalError["error"] | TargetError["error"],
  ContentfulStatusCode
>;

const AGENT_PROPOSE_STATUS = {
  reason_required: 400,
  override_not_allowed: 400,
  source_refused: 400,
  person_only: 403,
  not_yet_for_agents: 403,
  role_refused: 403,
  agent_read_only: 403,
} as const satisfies Record<AgentProposeError["error"], ContentfulStatusCode>;

const REQUEST_SEND_STATUS = {
  invalid: 400,
  unknown: 404,
  paused: 409,
  sign_in_required: 401,
  no_access: 403,
  label_limit: 429,
  device_limit: 429,
  network_limit: 429,
  too_many_photos: 422,
  file_too_large: 413,
  request_id_taken: 409,
} as const satisfies Record<RequestSendError["error"], ContentfulStatusCode>;

const requestBodyLimit = bodyLimit({
  maxSize: 64 * 1024,
  onError: (c) =>
    c.json(
      { error: "invalid", field: "description", problem: "too_long" },
      400,
    ),
});

const REQUESTS_STATUS = {
  bad_request: 400,
  not_allowed: 403,
  not_found: 404,
} as const satisfies Record<RequestsError["error"], ContentfulStatusCode>;

/** The writes that carry raw bytes, not JSON: a media part, a request's photo part. */
const MEDIA_PART_PATH =
  /^\/api\/(media|public\/requests\/[^/]+\/photos)\/[^/]+\/parts\/[^/]+$/;

const DOCUMENT_STATUS = {
  ...(Object.fromEntries(DOCUMENT_REFUSALS.map((r) => [r, 409])) as Record<
    DocumentRefusal,
    409
  >),
  file_too_large: 413,
  document_unknown: 404,
  document_owner_missing: 404,
  document_version_unknown: 404,
  part_out_of_range: 400,
  part_size_wrong: 400,
  part_hash_wrong: 400,
  document_digest_mismatch: 422,
  version_taken: 409,
  note_taken: 409,
  work_order_changed: 409,
  invalid: 400,
  bad_request: 400,
  not_allowed: 403,
  not_found: 404,
} as const satisfies Record<DocumentError["error"], ContentfulStatusCode>;

/** A document version's part: raw bytes like a media part (#172). */
const DOCUMENT_PART_PATH = /^\/api\/document-versions\/[^/]+\/parts\/[^/]+$/;

/**
 * One `bytes=start-end` range of a file `size` long, end inclusive and at
 * most `MAX_RANGE_BYTES`; null with no Range header, "unsatisfiable" when
 * it lies outside the file or asks for several ranges.
 */
export function rangeOf(
  header: string | undefined,
  size: number,
): { start: number; end: number } | "unsatisfiable" | null {
  if (header === undefined) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || (match[1] === "" && match[2] === "")) return "unsatisfiable";
  let start: number;
  let end: number;
  if (match[1] === "") {
    start = Math.max(0, size - Number(match[2]));
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] === "" ? size - 1 : Math.min(Number(match[2]), size - 1);
  }
  if (start >= size || start > end) return "unsatisfiable";
  return { start, end: Math.min(end, start + MAX_RANGE_BYTES - 1) };
}

type Picture = { mime_type: string; bytes: Uint8Array };

/** The photo itself, or its square for a slot (#349); null when it can't be made. */
async function pictureOf(
  file: MainPhotoFile,
  bytes: Uint8Array,
  size: PictureSize,
): Promise<Picture | null> {
  return size.kind === "original"
    ? { mime_type: file.mime_type, bytes }
    : cachedRendition(file.digest, bytes, size.edge);
}

function photoAnswer(c: Context, picture: Picture) {
  c.header("Content-Type", picture.mime_type);
  c.header("X-Content-Type-Options", "nosniff");
  return c.body(new Uint8Array(picture.bytes), 200);
}

/** `inline` or `attachment`, with the file's name for a browser's Save. */
export function contentDisposition(inline: boolean, fileName: string): string {
  const ascii = fileName.replace(/[^\x20-\x7e]|["\\]/g, "_");
  return `${inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(
    fileName,
  ).replace(
    /['()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  )}`;
}

const LABEL_STATUS = {
  bad_request: 400,
  signed_out: 401,
  session_ended: 401,
  role_refused: 403,
  not_found: 404,
  labels_missing: 409,
} as const satisfies Record<LabelError["error"], ContentfulStatusCode>;

const ORIGIN = /^https?:\/\/[^/?#\\@\s]+$/i;

const AUDIT_STATUS = {
  bad_request: 400,
  signed_out: 401,
  session_ended: 401,
  not_allowed: 403,
  not_found: 404,
  export_running: 409,
  expired: 410,
} as const satisfies Record<AuditError["error"], ContentfulStatusCode>;

const AI_STATUS = {
  bad_request: 400,
  invalid: 400,
  signed_out: 401,
  session_ended: 401,
  not_allowed: 403,
  web_only: 403,
  not_found: 404,
  settings_changed: 409,
  check_failed: 422,
} as const satisfies Record<AiSettingsError["error"], ContentfulStatusCode>;

function readAiProvider(body: unknown): AiProviderRequest | AiSettingsError {
  const bad = { error: "bad_request" } as const;
  if (!isObject(body)) return bad;
  const keys = ["version", "mode", "profile_id", "secret"];
  if (Object.keys(body).some((k) => !keys.includes(k))) return bad;
  const { version, mode, profile_id, secret } = body;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 0)
    return bad;
  if (!isAiMode(mode)) return bad;
  if (profile_id !== undefined && typeof profile_id !== "string") return bad;
  if (secret !== undefined && typeof secret !== "string") return bad;
  if (secret?.includes("\0") || profile_id?.includes("\0")) return bad;
  if (secret !== undefined && secret.length > AI_SECRET_CAP)
    return { error: "invalid", field: "secret", problem: "too_long" };
  return {
    version,
    mode,
    ...(profile_id === undefined ? {} : { profile_id }),
    ...(secret === undefined ? {} : { secret }),
  };
}

export function createDatabaseCheck(pool: Pool): DatabaseCheck {
  return async () => {
    const result = await pool.query<{ version: string }>(
      "SELECT version() AS version",
    );
    const version = result.rows[0]?.version;
    if (!version) throw new Error("SELECT version() returned no rows");
    return { version };
  };
}

function isVersion(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/** A person's notification settings as sent: every field, nothing else. */
function parseMySettings(body: unknown): MySettingsInput | null {
  if (!isObject(body)) return null;
  const { version, choices, quiet, any_hour_urgent, ...rest } = body;
  if (Object.keys(rest).length > 0 || !isVersion(version)) return null;
  if (typeof any_hour_urgent !== "boolean") return null;
  const parsedChoices = parseNotificationChoices(choices);
  const parsedQuiet = quiet === null ? null : parseQuietHours(quiet);
  if (!parsedChoices || (quiet !== null && !parsedQuiet)) return null;
  return {
    version,
    choices: parsedChoices,
    quiet: parsedQuiet,
    any_hour_urgent,
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function field(body: unknown, ...path: string[]): string {
  let value: unknown = body;
  for (const key of path) value = isObject(value) ? value[key] : undefined;
  return typeof value === "string" ? value : "";
}

/**
 * A text field of a request body: "" when absent, null when it holds U+0000
 * (Postgres can't store it) or runs over its cap.
 */
function text(body: unknown, cap: number, ...path: string[]): string | null {
  const value = field(body, ...path);
  return value.length > cap || value.includes("\0") ? null : value;
}

function readSetup(
  body: unknown,
): Omit<SetupRequest, "client" | "device_id"> | AuthError {
  const values = {} as Record<SetupText, string>;
  for (const [name, { cap, problem }] of Object.entries(SETUP_TEXT) as Array<
    [SetupText, (typeof SETUP_TEXT)[SetupText]]
  >) {
    const value = text(body, cap, ...name.split("."));
    if (value === null) return { error: "invalid", field: name, problem };
    values[name] = value;
  }
  const units = field(body, "organisation", "units");
  if (!isUnits(units))
    return {
      error: "invalid",
      field: "organisation.units",
      problem: "bad_units",
    };
  return {
    organisation: { name: values["organisation.name"], units },
    admin: {
      name: values["admin.name"],
      email: values["admin.email"],
      password: normalisePassword(values["admin.password"]),
    },
    site: {
      name: values["site.name"],
      code: values["site.code"],
      time_zone: values["site.time_zone"],
      currency: values["site.currency"],
    },
  };
}

function readSiteFields(body: unknown): Partial<SiteInput> | SiteError {
  if (!isObject(body)) return { error: "bad_request" };
  const fields: readonly string[] = SITE_FIELDS;
  if (Object.keys(body).some((key) => !fields.includes(key)))
    return { error: "bad_request" };
  return readSiteText(body);
}

/** A site edit: its text fields, media settings (#160) and request settings (#167). */
function readSiteChanges(body: unknown):
  | {
      fields: Partial<SiteInput>;
      media: Partial<SiteMediaSettings>;
      requests: Partial<SiteRequestSettings>;
      confirmRequesterShutdown: boolean;
    }
  | SiteError {
  if (!isObject(body)) return { error: "bad_request" };
  const fields: readonly string[] = [
    ...SITE_FIELDS,
    ...SITE_MEDIA_FIELDS,
    ...SITE_REQUEST_FIELDS,
    "confirm_requester_shutdown",
  ];
  if (Object.keys(body).some((key) => !fields.includes(key)))
    return { error: "bad_request" };
  const confirmed = body.confirm_requester_shutdown;
  if (confirmed !== undefined && typeof confirmed !== "boolean")
    return { error: "bad_request" };
  const text = readSiteText(body);
  if ("error" in text) return text;
  const media = siteMediaChangesOf(body);
  if ("problem" in media) return { error: "invalid_setting", ...media };
  const requests = siteRequestChangesOf(body);
  if ("problem" in requests) return { error: "invalid_setting", ...requests };
  return {
    fields: text,
    media,
    requests,
    confirmRequesterShutdown: confirmed === true,
  };
}

function readSiteText(
  body: Record<string, unknown>,
): Partial<SiteInput> | SiteError {
  const input: Partial<SiteInput> = {};
  for (const name of SITE_FIELDS) {
    const value = body[name];
    if (value === undefined) continue;
    const { cap, problem } = SETUP_TEXT[`site.${name}`];
    if (typeof value !== "string" || value.length > cap || value.includes("\0"))
      return { error: "invalid", field: name, problem };
    input[name] = value;
  }
  return input;
}

async function readBody(c: Context): Promise<unknown> {
  return c.req.json().catch(() => undefined);
}

/** The client kind and device id every sign-in and first run carries. */
function readDevice(
  body: unknown,
): { client: Client; device_id: string } | AuthError {
  const client = field(body, "client");
  const deviceId = field(body, "device_id");
  if (!isClient(client))
    return { error: "invalid", field: "client", problem: "bad_client" };
  if (!isDeviceId(deviceId))
    return { error: "invalid", field: "device_id", problem: "bad_device_id" };
  return { client, device_id: deviceId.toLowerCase() };
}

function bearer(c: Context): string | undefined {
  const match = /^Bearer (\S+)$/.exec(c.req.header("authorization") ?? "");
  return match?.[1];
}

function credential(c: Context): string | undefined {
  return bearer(c) ?? getCookie(c, SESSION_COOKIE);
}

/** Who each call made with an agent's key acts as, once its key and route allowed it. */
const agentCallers = new WeakMap<Request, AgentCaller>();

/** The later kinds of agent write the client can read; a key reads them all (`docs/api-version-1.md`). */
const agentReads = (c: Context) =>
  agentCallers.has(c.req.raw)
    ? agentWrites
    : readableAgentWrites(c.req.header(AGENT_WRITES_HEADER));

/** Whether a call carries an agent's key, valid or not. */
const sendsKey = (request: Request) =>
  (request.headers.get("authorization") ?? "").includes(AGENT_KEY_PREFIX);

const MCP_BODY_LIMIT = 1024 * 1024;

function deny(c: Context, error: AuthError, status: 400 | 401 | 409 | 429) {
  return c.json(error, status);
}

/** Only a browser on the server's own machine may hold a cookie over plain HTTP. */
function secureCookie(c: Context): boolean {
  const url = new URL(c.req.url);
  return !(url.protocol === "http:" && LOCAL_HOSTS.has(url.hostname));
}

function setSessionCookie(c: Context, token: string) {
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "Lax",
    path: "/",
    secure: secureCookie(c),
    maxAge: COOKIE_MAX_AGE,
  });
}

/**
 * The browser's device id for the per-device request limit (#167): the
 * cookie's, or a new one set now. Clearing the cookie makes a new device.
 */
function requesterDevice(c: Context): string {
  const held = getCookie(c, DEVICE_COOKIE);
  if (isDevice(held)) return held;
  const made = newDevice();
  const url = new URL(c.req.url);
  setCookie(c, DEVICE_COOKIE, made, {
    httpOnly: true,
    sameSite: "Lax",
    path: "/",
    secure: url.protocol === "https:",
    maxAge: COOKIE_MAX_AGE,
  });
  return made;
}

/**
 * The client's address for the per-address request backstop: the socket's,
 * or, behind a trusted proxy (`HUM_TRUSTED_PROXY`), the last address the
 * proxy added to `X-Forwarded-For`. A client can't choose that one.
 */
function clientAddress(c: Context, trustedProxy: boolean): string {
  if (trustedProxy) {
    const added = c.req.header("x-forwarded-for")?.split(",").at(-1)?.trim();
    if (added) return added;
  }
  const env = c.env as
    | { incoming?: { socket?: { remoteAddress?: string } } }
    | undefined;
  return env?.incoming?.socket?.remoteAddress ?? "unknown";
}

/** Answers with the session view, plus the token for a phone or a cookie for web. */
function signedIn(
  c: Context,
  client: Client,
  token: string,
  view: SessionView,
) {
  if (client === "phone") return c.json({ ...view, token });
  setSessionCookie(c, token);
  return c.json(view);
}

export function createApp({
  checkDatabase,
  services,
  publicUrl,
  trustedProxy = false,
  webApp,
  pageSizes = { size: API_PAGE_SIZE, max: API_PAGE_MAX },
}: {
  checkDatabase: DatabaseCheck;
  /**
   * Hum runs behind one proxy that appends the client's address to
   * `X-Forwarded-For` (`HUM_TRUSTED_PROXY=1`). Unset, the socket's address
   * counts and the header is ignored.
   */
  trustedProxy?: boolean;
  /**
   * The address people open Hum at (`HUM_PUBLIC_URL`), which label links
   * point at. Unset: the address the print request came from.
   */
  publicUrl?: string;
  /** How many items a key reads in a page (`HUM_API_PAGE_SIZE`, `HUM_API_PAGE_MAX`). */
  pageSizes?: PageSizes;
  /** Built web app served from the same port as `/api` when configured. */
  webApp?: WebApp;
  /** Without them, only the health routes exist. */
  services?: {
    /** Reads the roles each route's `ROUTE_RULES` entry checks at entry (`route-gate.ts`). */
    access: Pool;
    auth: AuthService;
    sync: SyncService;
    sites: SitesService;
    locations: LocationsService;
    people: PeopleService;
    /** Without it, the asset types routes don't exist. */
    assetTypes?: AssetTypesService;
    /** Without it, the assets routes don't exist. */
    assets?: AssetsService;
    /** Without it, the parts and storeroom routes don't exist (#1102). */
    parts?: PartsService;
    partMovements?: PartMovementsService;
    serialSpareInspection?: SerialSpareInspectionService;
    /** Without it, the vendor and pack-economics routes don't exist (#1103). */
    vendors?: VendorsService;
    purchasing?: PurchasingService;
    partTransfers?: PartTransfersService;
    /** Without it, the opening balances routes don't exist (#1105). */
    openingBalances?: OpeningBalancesService;
    meters?: ReturnType<typeof createMetersService>;
    pms?: ReturnType<typeof createPmsService>;
    /** Without it, the routes (#522) list and save don't exist; their cycles use the PM routes. */
    routes?: ReturnType<typeof createRoutesService>;
    /** Without it, the audit trail routes don't exist. */
    audit?: AuditService;
    /** Without it, the QR label routes don't exist. */
    labels?: LabelsService;
    /** Without it, the Conflict Inbox route doesn't exist. */
    conflicts?: ConflictsService;
    /** Without it, the AI settings routes don't exist. */
    ai?: AiService;
    /** Without it, the equipment flag routes don't exist. */
    flags?: FlagsService;
    workOrders?: WorkOrdersService;
    /** Without it, the AI lines over Similar past fixes don't exist (#1477). */
    similarFixSummaries?: ReturnType<typeof createSimilarFixSummaries>;
    /** Without it, the approver's brief doesn't exist (#1492). */
    approvalBriefs?: ReturnType<typeof createApprovalBriefs>;
    /** Without it, the media routes don't exist. */
    media?: MediaService;
    /** Without it, the document routes don't exist. */
    documents?: DocumentsService;
    /** Without it, the request routes don't exist. */
    requests?: RequestsService;
    comments?: CommentsService;
    requestSuggestions?: ReturnType<typeof createRequestSuggestions>;
    /** Without it, the Draft week routes don't exist. */
    weekDrafts?: WeekDraftsService;
    /** Without it, the week's PMs route doesn't exist (#533). */
    weekPms?: WeekPmsService;
    weekConflicts?: WeekConflictsService;
    readyAlternatives?: ReadyAlternativesService;
    backlog?: BacklogService;
    workMovement?: WorkMovementService;
    backlogViews?: BacklogViewsService;
    firstWeek?: FirstWeekService;
    firstWeekSuggestions?: FirstWeekSuggestions;
    imports?: ImportsService;
    homePins?: HomePinsService;
    homeReportPins?: HomeReportPinsService;
    homeFilters?: HomeFiltersService;
    homeWidgets?: HomeWidgetsService;
    homeLayouts?: HomeLayoutsService;
    homeDefaults?: HomeDefaultsService;
    automationRules?: AutomationRulesService;
    /** Without it, nobody can describe a rule in words. */
    ruleDrafts?: RuleDrafts;
    ask?: AskService;
    reportBuilder?: ReportBuilderService;
    /** Without it, the route that drafts a chart with AI doesn't exist. */
    reportDraftAsks?: ReportDraftAsks;
    reportFormulas?: ReportFormulasService;
    reportLibrary?: ReportLibraryService;
    reportOverviewViews?: ReportOverviewViewsService;
    reportOwnership?: ReportOwnershipService;
    repeatBreakdowns?: RepeatBreakdownsService;
    reportRelationships?: ReportRelationshipsService;
    reportRuns?: ReportRunsService;
    chartInsights?: ChartInsightsService;
    sitePerformance?: SitePerformanceService;
    reportHandovers?: ReportHandoversService;
    reportExports?: ReportExportsService;
    fullExports?: FullExportsService;
    reportSchedules?: ReportSchedulesService;
    reportSharing?: ReportSharingService;
    reportSnapshots?: ReportSnapshotsService;
    reportTrash?: ReportTrashService;
    reportVersions?: ReportVersionsService;
    pmCompliance?: PmComplianceService;
    pmComplianceViews?: PmComplianceViewsService;
    pmCoverage?: PmCoverageService;
    pmDrafts?: PmDraftsService;
    /** Without it, the PM interval proposal routes don't exist (#526). */
    pmIntervalProposals?: PmIntervalProposalsService;
    aiAcceptance?: AiAcceptance;
    /** Without it, the labour cost routes don't exist (#416). */
    labour?: LabourService;
    /** Without it, the time sheet export press routes don't exist (#691). */
    timeSheetExports?: TimeSheetExportService;
    /** Without it, the nameplate reading routes don't exist. */
    nameplate?: NameplateService;
    /** Without it, no site drafts close-outs and Try again answers AI off (#165). */
    closeOutDrafts?: CloseOutDraftsService;
    /** Without it, the notification inbox routes don't exist (#413). */
    notifications?: NotificationsService;
    /** Without it, the notification settings routes don't exist (#413). */
    notificationSettings?: NotificationSettingsService;
    deliveryLog?: DeliveryLogService;
    mailSetup?: MailSetup;
    webhookSetup?: WebhookSetup;
    /** Without them, the machine feed routes don't exist (#1735). */
    machineFeeds?: MachineFeedsService;
    machineIngest?: MachineIngest;
    /** Without it, the self-hosted push routes don't exist (#414). */
    push?: PushService;
    /** Without it, the agents routes don't exist and every agent key is refused (#571). */
    agents?: AgentsService;
    /** Without it, the proposal routes don't exist and an agent's work order write is refused (#572). */
    agentProposals?: AgentProposalsService;
    /** Without it, the preview of moving outside writes to review doesn't exist (#1801). */
    outsideWritePreview?: OutsideWritePreviewService;
    fixedReadings?: ReturnType<typeof createFixedReadings>;
    /** Without it, first run's restore routes answer `unavailable` (#1487). */
    restoreSetup?: RestoreSetup;
  };
}) {
  const app = new Hono();

  if (webApp) mountWebApp(app, webApp);

  for (const path of ["/health", "/api/health"]) {
    app.get(path, async (c) => {
      const body = await checkHealth(checkDatabase);
      return c.json(body, body.ok ? 200 : 503);
    });
  }
  mountApiDocs(app);

  if (!services) return app;
  const {
    access,
    auth,
    sync,
    sites,
    locations,
    people,
    assetTypes,
    assets,
    parts,
    partMovements,
    serialSpareInspection,
    vendors,
    purchasing,
    openingBalances,
    partTransfers,
    meters,
    pms,
    routes,
    audit,
    labels,
    conflicts,
    ai,
    flags,
    workOrders,
    similarFixSummaries,
    approvalBriefs,
    media,
    documents,
    requests,
    comments,
    requestSuggestions,
    weekDrafts,
    weekPms,
    weekConflicts,
    readyAlternatives,
    backlog,
    workMovement,
    backlogViews,
    homePins,
    firstWeek,
    firstWeekSuggestions,
    imports,
    homeReportPins,
    homeFilters,
    homeWidgets,
    homeLayouts,
    homeDefaults,
    automationRules,
    ruleDrafts,
    ask,
    reportBuilder,
    reportDraftAsks,
    reportFormulas,
    reportLibrary,
    reportOverviewViews,
    reportOwnership,
    repeatBreakdowns,
    reportRelationships,
    reportRuns,
    chartInsights,
    sitePerformance,
    reportHandovers,
    reportExports,
    fullExports,
    reportSchedules,
    reportSharing,
    reportSnapshots,
    reportTrash,
    reportVersions,
    pmCompliance,
    pmComplianceViews,
    pmCoverage,
    pmDrafts,
    pmIntervalProposals,
    aiAcceptance,
    nameplate,
    labour,
    timeSheetExports,
    notifications,
    notificationSettings,
    deliveryLog,
    mailSetup,
    webhookSetup,
    machineFeeds,
    machineIngest,
    push,
    agents,
    agentProposals,
    outsideWritePreview,
    fixedReadings,
    restoreSetup,
  } = services;

  app.use("/api/sites/:siteId/webhooks/*", webhookNoStore);
  for (const path of MACHINE_PATHS) app.use(path, webhookNoStore);
  app.use(
    "/api/*",
    keyAnswers((request) => agentCallers.has(request) || sendsKey(request)),
  );
  // Before any other check, so every call made with a key counts against its
  // limit, refused or not (#571, AI rule 7). A browser can't send a key across sites, so
  // the CSRF check after it loses nothing.
  app.use("/api/*", async (c, next) => {
    const refuse = (
      code: AgentCallCode,
      status: 401 | 403 | 429,
      detail: object = {},
    ) =>
      c.json({ error: code, reason: agentCallReason(code), ...detail }, status);
    // An MCP tool call arrives already marked: its key counted once, on /api/mcp.
    let caller = agentCallers.get(c.req.raw);
    if (!caller) {
      // A key never falls through to a session or cookie, however it is sent.
      if (!sendsKey(c.req.raw)) return next();
      const key = bearer(c);
      if (!agents || key === undefined || !isAgentKey(key))
        return refuse("key_refused", 401);
      const used = await agents.authenticate(key);
      if (used === null) return refuse("key_refused", 401);
      if ("personAccessEnded" in used)
        return refuse("person_access_ended", 401);
      if ("retryAfter" in used) {
        c.header("Retry-After", String(used.retryAfter));
        return refuse("too_many_requests", 429, {
          retry_after: used.retryAfter,
        });
      }
      caller = used;
    }
    // The route that will answer, as Hono matched it; HEAD matches as GET.
    const route = matchedRoutes(c).find((r) => r.method !== "ALL");
    const call = agentCall(c.req.method, route?.path ?? null);
    if (call === "person_only") return refuse("person_only", 403);
    if (
      caller.fixedReadingOnly &&
      (c.req.method !== "POST" ||
        (route?.path !== "/api/mcp" &&
          route?.path !== "/api/sites/:siteId/meters/:id/readings"))
    )
      return refuse("key_refused", 403);
    // A read-only agent hears why first, for a write it could otherwise make one day.
    if (call === "not_yet")
      return refuse(
        caller.readOnly ? "agent_read_only" : "not_yet_for_agents",
        403,
      );
    agentCallers.set(c.req.raw, caller);
    await next();
    const answer = await keyAnswer(route?.path, c.res);
    // Hono copies the old answer's headers, its length included, onto a new one.
    if (answer !== c.res) c.res = undefined;
    c.res = answer;
  });
  app.use(`${RESTORE_SETUP_PATH}/*`, restoreSetupGuard(publicUrl));
  app.use("/api/*", csrf());
  app.use("/api/*", async (c, next) => {
    const type = c.req.header("content-type") ?? "";
    if (
      c.req.method !== "GET" &&
      c.req.method !== "HEAD" &&
      !/^application\/json\b/i.test(type) &&
      !(
        c.req.method === "PUT" &&
        (MEDIA_PART_PATH.test(c.req.path) ||
          DOCUMENT_PART_PATH.test(c.req.path) ||
          c.req.path === RESTORE_PART_PATH ||
          /^\/api\/sites\/[^/]+\/imports\/attachments\/[^/]+$/.test(
            c.req.path,
          )) &&
        /^application\/octet-stream\b/i.test(type)
      )
    )
      return c.json({ error: "unsupported_media_type" }, 415);
    await next();
  });

  async function authenticate(
    c: Context,
    activity: "active" | "passive",
  ): Promise<
    { ok: true; identity: Identity } | { ok: false; error: AuthError }
  > {
    const agent = agentCallers.get(c.req.raw);
    if (agent)
      return {
        ok: true,
        identity: {
          person_id: agent.agentId,
          device_id: agent.keyId,
          client: "web",
        },
      };
    const fromHeader = bearer(c);
    const token = fromHeader ?? getCookie(c, SESSION_COOKIE);
    if (!token) return { ok: false, error: { error: "signed_out" } };
    const found = await auth.authenticate(
      token,
      activity,
      fromHeader ? c.req.header(SYNC_IDENTITY_HEADER) : undefined,
    );
    if (!found.ok)
      return {
        ok: false,
        error:
          found.error === "guest_access_ended"
            ? { error: found.error, reason: found.reason }
            : found.restored
              ? { error: "session_ended", restored: true }
              : { error: found.error },
      };
    if (!fromHeader && activity === "active") setSessionCookie(c, token);
    return found;
  }

  // These always look without counting as activity: the phone's session check,
  // a sender's look at their request's refusals, Monitor's own refresh and a
  // page asking for the first week's suggestion, which would otherwise keep an
  // unattended screen signed in for good.
  const passive: ReadonlySet<GatedRoute> = new Set<GatedRoute>([
    // i18n-ignore: a route
    `GET ${SESSION_STATUS_PATH}`,
    // i18n-ignore: a route
    "GET /api/public/requests/:token/refusals",
    // i18n-ignore: a route
    "GET /api/sites/:siteId/monitor/shortages",
    // i18n-ignore: a route
    "GET /api/sites/:siteId/monitor/:widget",
    // i18n-ignore: a route
    "GET /api/sites/:siteId/monitor/pins/:id",
    // i18n-ignore: a route
    "POST /api/first-week/suggestion",
  ]);
  // People open these too, so they are activity unless a timer says it asked.
  const passiveWhenAutomatic: ReadonlySet<GatedRoute> = new Set<GatedRoute>([
    // i18n-ignore: a route
    "GET /api/sites/:siteId/performance",
    // i18n-ignore: a route
    "GET /api/sites/:siteId/performance/:measure",
    // i18n-ignore: a route
    "GET /api/sites/:siteId/purchase-requests",
    // i18n-ignore: a route
    "GET /api/sites/:siteId/purchase-allocated-orders/:requestId",
    // i18n-ignore: a route
    "GET /api/sites/:siteId/pm-compliance",
    // i18n-ignore: a route
    "GET /api/sites/:siteId/backlog/change",
    // i18n-ignore: a route
    "GET /api/sites/:siteId/work-orders",
    // i18n-ignore: a route
    "GET /api/sites/:siteId/my-requests",
    // i18n-ignore: a route
    "GET /api/sites/:siteId/time-categories",
    // i18n-ignore: a route
    "GET /api/sites/:siteId/hold-reasons",
    // i18n-ignore: a route
    "GET /api/sites/:siteId/stop-reasons",
    // i18n-ignore: a route
    "GET /api/sites/:siteId/conflicts",
    // i18n-ignore: a route
    "GET /api/notifications",
    // i18n-ignore: a route
    "GET /api/notifications/waiting",
    // i18n-ignore: a route
    "GET /api/sites/:siteId/work-order-approvals",
    // i18n-ignore: a route
    "GET /api/work-order-approvals/:id",
  ]);
  const isPassive = (c: Context, route: GatedRoute) =>
    passive.has(route) || (passiveWhenAutomatic.has(route) && isAutomatic(c));
  const gate = createRouteGate(app, {
    pool: access,
    identify: async (c, route) => {
      const who = await authenticate(
        c,
        isPassive(c, route) ? "passive" : "active",
      );
      return who.ok
        ? { identity: who.identity, agent: agentCallers.has(c.req.raw) }
        : deny(c, who.error, 401);
    },
    endedGuest: async (c) => {
      const token = bearer(c);
      const who = token ? await auth.endedGuest(token) : null;
      return who ?? deny(c, { error: "signed_out" }, 401);
    },
  });
  app.use("/api/*", gate.middleware);

  const keyPages = createKeyPages(access, pageSizes);
  const keyRequests = createKeyRequests(access);
  app.use("/api/*", async (c, next) => {
    const caller = agentCallers.get(c.req.raw);
    const route = matchedRoutes(c).find((r) => r.method !== "ALL")?.path;
    if (!caller || route === undefined) return next();
    if (c.req.method === "GET") return keyPages(c, caller, route, next);
    if (caller.fixedReadingOnly || !needsRequestId(c.req.method, route))
      return next();
    return keyRequests(c, caller, `${c.req.method} ${route}`, (request) => {
      agentCallers.set(c.req.raw, { ...caller, request });
      return next();
    });
  });

  /** The caller the gate already let in, or, on a public route, whoever is signed in. */
  async function identify(
    c: Context,
    activity: "active" | "passive" = "active",
  ): Promise<
    { ok: true; identity: Identity } | { ok: false; error: AuthError }
  > {
    const permit = c.get("permit");
    if (permit) return { ok: true, identity: permit.identity };
    return authenticate(c, activity);
  }

  if (comments) {
    const status = {
      not_found: 404,
      role_refused: 403,
      invalid: 400,
      comment_edit_window: 409,
    } as const;
    app.get("/api/comments", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const ref = commentRecord(c.req.query("table"), c.req.query("record"));
      if (!ref) return c.json({ error: "bad_request" }, 400);
      c.header("Cache-Control", "no-store");
      const result = await comments.read(who.identity.person_id, ref);
      return result.error !== undefined
        ? c.json(result, status[result.error])
        : c.json(result);
    });
    app.post("/api/comments", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const body = await readBody(c);
      if (!isObject(body)) return c.json({ error: "bad_request" }, 400);
      const ref = commentRecord(body.table, body.record);
      const id = commentId(body.id);
      const photos = commentPhotos(body.photos);
      if (!ref || !id || !photos) return c.json({ error: "bad_request" }, 400);
      const result = await comments.post(
        who.identity.person_id,
        ref,
        id,
        {
          body: body.body,
          mentions: body.mentions,
          to_requester: body.to_requester,
        },
        photos,
      );
      return result.error !== undefined
        ? c.json(result, status[result.error])
        : c.json(result, 201);
    });
    app.post("/api/comments/:id/versions", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const body = await readBody(c);
      const key = commentId(c.req.param("id"));
      if (!key || !isObject(body)) return c.json({ error: "bad_request" }, 400);
      const id = commentId(body.id);
      if (!id) return c.json({ error: "bad_request" }, 400);
      const result = await comments.version(who.identity.person_id, key, id, {
        kind: body.kind,
        body: body.body,
        mentions: body.mentions,
      });
      return result.error !== undefined
        ? c.json(result, status[result.error])
        : c.json(result, 201);
    });
  }

  app.get("/api/setup", async (c) => {
    // A restore holds the database, so this doesn't ask it while one runs.
    const restoring = await restoreSetup?.restoring().catch(() => false);
    return c.json({ state: restoring ? "new" : await auth.setupState() });
  });

  mountRestoreSetupRoutes(gate.routes, restoreSetup, {
    readBody,
    secureCookie,
    setSessionCookie,
    address: (c) => clientAddress(c, trustedProxy),
  });

  app.post("/api/setup", async (c) => {
    const body = await readBody(c);
    const device = readDevice(body);
    if ("error" in device) return deny(c, device, 400);
    const form = readSetup(body);
    if ("error" in form) return deny(c, form, 400);
    const { client, device_id } = device;
    const result = await auth.setup({ ...form, client, device_id });
    if (result.ok) return signedIn(c, client, result.token, result.view);
    if (result.error === "already_set_up")
      return deny(c, { error: "already_set_up" }, 409);
    return deny(
      c,
      { error: "invalid", field: result.field, problem: result.problem },
      400,
    );
  });

  app.post("/api/auth/sign-in", async (c) => {
    const body = await readBody(c);
    const device = readDevice(body);
    if ("error" in device) return deny(c, device, 400);
    const email = text(body, MAX_EMAIL, "email");
    const password = text(body, MAX_PASSWORD, "password");
    if (email === null || password === null) {
      await verifyPassword("", DUMMY_HASH);
      return deny(c, { error: "wrong_details" }, 401);
    }
    const { client, device_id } = device;
    const result = await auth.signIn({
      email,
      password: normalisePassword(password),
      client,
      device_id,
    });
    if (result.ok) return signedIn(c, client, result.token, result.view);
    return result.error === "paused"
      ? deny(c, { error: "paused" }, 429)
      : deny(c, { error: "wrong_details" }, 401);
  });

  app.post("/api/auth/sign-out", async (c) => {
    const token = credential(c);
    if (token) await auth.signOut(token);
    deleteCookie(c, SESSION_COOKIE, { path: "/" });
    return c.body(null, 204);
  });

  app.get("/api/session", async (c) => {
    const who = await identify(c);
    if (!who.ok) return deny(c, who.error, 401);
    return c.json(await auth.view(who.identity.person_id, who.identity.client));
  });

  app.get(SESSION_STATUS_PATH, async (c) => {
    c.header("Cache-Control", "no-store");
    const who = await identify(c, "passive");
    if (!who.ok) return deny(c, who.error, 401);
    return c.req.query("view") === "1"
      ? c.json(await auth.view(who.identity.person_id, who.identity.client))
      : c.body(null, 204);
  });

  const siteAnswer = (
    c: Context,
    result: SiteDetails | SiteError,
    status: 200 | 201 = 200,
  ) =>
    "error" in result
      ? c.json(result, SITE_STATUS[result.error])
      : c.json(result, status);

  app.get("/api/sites", async (c) => {
    const who = await identify(c);
    if (!who.ok) return deny(c, who.error, 401);
    return c.json(await sites.list(who.identity.person_id));
  });

  app.post("/api/sites", async (c) => {
    const who = await identify(c);
    if (!who.ok) return deny(c, who.error, 401);
    const fields = readSiteFields(await readBody(c));
    if ("error" in fields) return siteAnswer(c, fields);
    const result = await sites.create(who.identity.person_id, {
      name: "",
      code: "",
      time_zone: "",
      currency: "",
      ...fields,
    });
    return siteAnswer(c, result, 201);
  });

  app.patch("/api/sites/:id", async (c) => {
    const who = await identify(c);
    if (!who.ok) return deny(c, who.error, 401);
    const id = c.req.param("id");
    if (!UUID.test(id)) return siteAnswer(c, { error: "not_found" });
    const changes = readSiteChanges(await readBody(c));
    if ("error" in changes) return siteAnswer(c, changes);
    return siteAnswer(
      c,
      await sites.update(
        who.identity.person_id,
        id,
        changes.fields,
        changes.media,
        changes.requests,
        changes.confirmRequesterShutdown,
      ),
    );
  });

  const peopleAnswer = <T extends object>(
    c: Context,
    result: T | PeopleError,
    status: 200 | 201 = 200,
  ) =>
    "error" in result
      ? c.json(result, PEOPLE_STATUS[result.error])
      : c.json(result, status);

  app.get("/api/people", async (c) => {
    const who = await identify(c);
    if (!who.ok) return deny(c, who.error, 401);
    const site = c.req.query("site") ?? "";
    if (!UUID.test(site)) return peopleAnswer(c, { error: "bad_request" });
    const actorId = who.identity.person_id;
    const list = await people.list(
      actorId,
      site.toLowerCase(),
      c.req.query("include") === "not_invited",
    );
    if ("error" in list || !agents) return peopleAnswer(c, list);
    return c.json({
      ...list,
      agents: await agents.rowsAt(actorId, site.toLowerCase(), agentReads(c)),
    });
  });

  /**
   * `?site=`: the site the Admin is acting in, whose mail service emails
   * the new link (#413). Absent is fine; anything but an id is refused.
   */
  const actingSite = (c: Context): string | undefined | PeopleError => {
    const site = c.req.query("site");
    if (site === undefined) return undefined;
    return UUID.test(site) ? site.toLowerCase() : { error: "bad_request" };
  };

  app.post("/api/people", async (c) => {
    const who = await identify(c);
    if (!who.ok) return deny(c, who.error, 401);
    const site = actingSite(c);
    if (typeof site === "object") return peopleAnswer(c, site);
    const request = parseAddPersonRequest(await readBody(c));
    if ("error" in request) return peopleAnswer(c, request);
    return peopleAnswer(
      c,
      await people.add(who.identity.person_id, request, site),
      201,
    );
  });

  const importedPeople = gate.routes.forbidAgents();
  importedPeople.put(
    "/api/sites/:siteId/people/:id/email",
    async (c, { actor, siteId }) => {
      c.header("Cache-Control", "no-store");
      const id = c.req.param("id") ?? "";
      const body = await readBody(c);
      if (
        !UUID.test(id) ||
        !isObject(body) ||
        Object.keys(body).length !== 1 ||
        typeof body.email !== "string" ||
        body.email.includes("\0")
      )
        return peopleAnswer(c, { error: "bad_request" });
      const result = await people.saveImportedEmail(
        actor,
        siteId,
        id.toLowerCase(),
        body.email,
      );
      if ("error" in result && result.error === "email_taken")
        return c.json(result, 409);
      return peopleAnswer(c, result);
    },
  );
  importedPeople.post(
    "/api/sites/:siteId/people/invite",
    async (c, { actor, siteId }) => {
      c.header("Cache-Control", "no-store");
      const request = parseInviteImportedRequest(await readBody(c));
      if ("error" in request) return peopleAnswer(c, request);
      return peopleAnswer(
        c,
        await people.inviteImported(actor, siteId, request),
      );
    },
  );

  const personRoute = (
    act: (actorId: string, personId: string) => Promise<object | PeopleError>,
  ) =>
    async function handle(c: Context) {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const id = c.req.param("id") ?? "";
      if (!UUID.test(id)) return peopleAnswer(c, { error: "not_found" });
      return peopleAnswer(
        c,
        await act(who.identity.person_id, id.toLowerCase()),
      );
    };

  app.get("/api/people/:id", personRoute(people.detail));
  app.post("/api/people/:id/link", async (c) => {
    const site = actingSite(c);
    if (typeof site === "object") return peopleAnswer(c, site);
    return personRoute((actorId, personId) =>
      people.issueLink(actorId, personId, site),
    )(c);
  });
  app.post("/api/people/:id/end-access", personRoute(people.endAccess));
  app.post("/api/people/:id/unlock", personRoute(people.unlock));
  app.post("/api/people/:id/restore", async (c) => {
    const who = await identify(c);
    if (!who.ok) return deny(c, who.error, 401);
    const id = c.req.param("id") ?? "";
    if (!UUID.test(id)) return peopleAnswer(c, { error: "not_found" });
    const site = actingSite(c);
    if (typeof site === "object") return peopleAnswer(c, site);
    // A guest's restore may carry a new end date (#176); nothing else does.
    const endsOn = field(await readBody(c), "ends_on");
    return peopleAnswer(
      c,
      await people.restore(
        who.identity.person_id,
        id.toLowerCase(),
        endsOn === "" ? undefined : endsOn,
        site,
      ),
    );
  });

  const guestAnswer = <T extends object>(
    c: Context,
    result: T | GuestError,
    status: 200 | 201 = 200,
  ) =>
    "error" in result
      ? c.json(result, GUEST_STATUS[result.error])
      : c.json(result, status);

  app.get("/api/sites/:siteId/guests", async (c) => {
    const who = await identify(c);
    if (!who.ok) return deny(c, who.error, 401);
    const site = c.req.param("siteId");
    if (!UUID.test(site)) return guestAnswer(c, { error: "not_found" });
    return guestAnswer(
      c,
      await people.siteGuests(who.identity.person_id, site.toLowerCase()),
    );
  });

  app.post("/api/sites/:siteId/guests", async (c) => {
    const who = await identify(c);
    if (!who.ok) return deny(c, who.error, 401);
    const site = c.req.param("siteId");
    if (!UUID.test(site)) return guestAnswer(c, { error: "not_found" });
    const request = parseInviteGuestRequest(await readBody(c));
    if (!request) return guestAnswer(c, { error: "bad_request" });
    return guestAnswer(
      c,
      await people.inviteGuest(
        who.identity.person_id,
        site.toLowerCase(),
        request,
      ),
      201,
    );
  });
  app.patch("/api/people/:id/roles", async (c) => {
    const who = await identify(c);
    if (!who.ok) return deny(c, who.error, 401);
    const id = c.req.param("id");
    if (!UUID.test(id)) return peopleAnswer(c, { error: "not_found" });
    const change = parseRoleChange(await readBody(c));
    if ("error" in change) return peopleAnswer(c, change);
    return peopleAnswer(
      c,
      await people.changeRoles(
        who.identity.person_id,
        id.toLowerCase(),
        change,
      ),
    );
  });

  if (agents) {
    const keyRefused = (c: Context) =>
      c.json(
        { error: "key_refused", reason: agentCallReason("key_refused") },
        401,
      );
    const rpcError = (c: Context, code: number, message: string) =>
      c.json({ jsonrpc: "2.0", error: { code, message }, id: null }, 400);

    app.get("/api/mcp", (c) => {
      if (!agentCallers.has(c.req.raw)) return keyRefused(c);
      c.header("Allow", "POST");
      return c.body(null, 405);
    });

    app.post("/api/mcp", async (c) => {
      const caller = agentCallers.get(c.req.raw);
      if (!caller) return keyRefused(c);
      const read = await readRequestBody(c.req.raw, MCP_BODY_LIMIT);
      if (read.tooLarge)
        return c.json(
          {
            jsonrpc: "2.0",
            // i18n-ignore: JSON-RPC protocol text
            error: { code: -32000, message: "Request body too large." },
            id: null,
          },
          413,
        );
      let body: unknown;
      try {
        body = JSON.parse(read.text);
      } catch {
        // i18n-ignore: JSON-RPC protocol text
        return rpcError(c, -32700, "Parse error: the body is not JSON.");
      }
      // One HTTP request is one call on the key, so a batch could pass the limit.
      if (Array.isArray(body))
        // i18n-ignore: JSON-RPC protocol text
        return rpcError(c, -32600, "Batches are not supported.");
      return serveMcp(c.req.raw, body, async (call) => {
        const inner = new Request(new URL(call.path, c.req.url), {
          method: call.method,
          ...(call.body === undefined
            ? {}
            : {
                headers: {
                  "content-type": "application/json",
                  ...(call.requestId === undefined
                    ? {}
                    : { [REQUEST_ID_HEADER]: call.requestId }),
                },
                body: JSON.stringify(call.body),
              }),
        });
        agentCallers.set(inner, caller);
        return app.fetch(inner, c.env);
      });
    });

    // A key is in an answer only the once it is made; none is ever stored.
    app.use("/api/agents/*", async (c, next) => {
      c.header("Cache-Control", "no-store");
      await next();
    });
    const agentAnswer = <T extends object>(
      c: Context,
      result: T | AgentError,
      status: 200 | 201 = 200,
    ) =>
      "error" in result
        ? c.json(result, AGENT_STATUS[result.error])
        : c.json(result, status);
    const agentRoute =
      (
        act: (
          actorId: string,
          agentId: string,
          c: Context,
        ) => Promise<object | AgentError>,
        status: 200 | 201 = 200,
      ) =>
      async (c: Context) => {
        const who = await identify(c);
        if (!who.ok) return deny(c, who.error, 401);
        const id = c.req.param("id") ?? "";
        if (!UUID.test(id)) return agentAnswer(c, { error: "not_found" });
        return agentAnswer(
          c,
          await act(who.identity.person_id, id.toLowerCase(), c),
          status,
        );
      };

    app.post("/api/agents", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const request = parseAddAgentRequest(await readBody(c));
      if ("error" in request) return agentAnswer(c, request);
      return agentAnswer(
        c,
        await agents.add(who.identity.person_id, request, agentReads(c)),
        201,
      );
    });
    app.get(
      "/api/agents/:id",
      agentRoute((actorId, agentId, c) =>
        agents.detail(actorId, agentId, agentReads(c)),
      ),
    );
    app.patch(
      "/api/agents/:id/roles",
      agentRoute(async (actorId, agentId, c) => {
        const change = parseRoleChange(await readBody(c));
        if ("error" in change) return change;
        return agents.changeRoles(actorId, agentId, change, agentReads(c));
      }),
    );
    app.post(
      "/api/agents/:id/keys",
      agentRoute(
        (actorId, agentId, c) =>
          agents.issueKey(actorId, agentId, agentReads(c)),
        201,
      ),
    );
    app.post(
      "/api/agents/:id/keys/:keyId/revoke",
      agentRoute((actorId, agentId, c) => {
        const keyId = c.req.param("keyId") ?? "";
        return UUID.test(keyId)
          ? agents.revokeKey(
              actorId,
              agentId,
              keyId.toLowerCase(),
              agentReads(c),
            )
          : Promise.resolve({ error: "not_found" } as const);
      }),
    );
    app.put(
      "/api/agents/:id/grants",
      agentRoute(async (actorId, agentId, c) => {
        const request = parseAgentGrantRequest(await readBody(c));
        if ("error" in request) return request;
        return agents.setGrant(actorId, agentId, request, agentReads(c));
      }),
    );
    app.put(
      "/api/agents/:id/read-only",
      agentRoute(async (actorId, agentId, c) => {
        const request = parseAgentReadOnlyRequest(await readBody(c));
        if ("error" in request) return request;
        return agents.setReadOnly(actorId, agentId, request, agentReads(c));
      }),
    );
  }

  // Invite and reset links: no session, since the person has no password yet.
  app.get("/api/links/:token", async (c) =>
    c.json(await people.linkInfo(c.req.param("token"))),
  );

  app.post("/api/links/:token", async (c) => {
    const body = await readBody(c);
    const device = readDevice(body);
    if ("error" in device) return c.json(device, 400);
    const password = text(body, MAX_PASSWORD, "password");
    if (password === null)
      return c.json(
        {
          error: "invalid",
          field: "password",
          problem: "password_too_long",
        } satisfies LinkError,
        400,
      );
    const name =
      isObject(body) && "name" in body
        ? text(body, SETUP_TEXT["admin.name"].cap, "name")
        : undefined;
    if (name === null)
      return c.json(
        {
          error: "invalid",
          field: "name",
          problem: "too_long",
        } satisfies LinkError,
        400,
      );
    const { client, device_id } = device;
    const result = await people.useLink(
      c.req.param("token"),
      normalisePassword(password),
      client,
      device_id,
      name,
    );
    if (result.ok) return signedIn(c, client, result.token, result.view);
    return c.json(result.error, LINK_STATUS[result.error.error]);
  });

  type ProposeRefusal =
    | AgentProposeError
    | TargetError
    | RequesterReasonError
    | { error: "invalid"; field: "reason"; problem: string };
  const proposeError = (c: Context, error: ProposeRefusal) =>
    error.error in AGENT_PROPOSE_STATUS
      ? c.json(
          error.error === "role_refused"
            ? { ...error, reason: agentProposeReason("role_refused") }
            : error,
          AGENT_PROPOSE_STATUS[error.error as AgentProposeError["error"]],
        )
      : c.json(
          error,
          AGENT_PROPOSAL_STATUS[error.error as TargetError["error"]],
        );

  /**
   * A program's write becomes a proposal, or under an Admin's grant is saved
   * at once; it never changes a record otherwise (#572, #573, #575, #1472).
   */
  const propose = async (
    c: Context,
    caller: AgentCaller,
    read: (
      rest: Record<string, unknown>,
      why: Pick<ProposeCall, "reason" | "sources">,
    ) => ProposeCall | ProposeRefusal,
  ) => {
    if (!agentProposals)
      return proposeError(c, {
        error: "not_yet_for_agents",
        reason: agentProposeReason("not_yet_for_agents"),
      });
    const split = parseAgentProposalBody(await readBody(c));
    if ("error" in split) return proposeError(c, split);
    const call = read(split.rest, {
      reason: split.reason,
      sources: split.sources,
    });
    if ("error" in call) return proposeError(c, call);
    const result = await agentProposals.propose(caller, call);
    if ("error" in result) return proposeError(c, result);
    if ("written" in result) return c.json({ written: result.written }, 200);
    return c.json({ proposal: result.proposal }, result.created ? 202 : 200);
  };

  const locationError = (c: Context, error: LocationError) =>
    c.json(error, LOCATION_STATUS[error.error]);

  const readLocations = async (c: Context) => {
    const who = await identify(c);
    if (!who.ok) return deny(c, who.error, 401);
    const siteId = c.req.param("siteId") ?? "";
    const id = c.req.param("id");
    if (!UUID.test(siteId) || (id !== undefined && !UUID.test(id)))
      return locationError(c, { error: "not_found" });
    const result = await locations.list(who.identity.person_id, siteId, id);
    if (id && !("error" in result))
      return result.locations[0]
        ? c.json({ location: result.locations[0] })
        : locationError(c, { error: "not_found" });
    return "error" in result ? locationError(c, result) : c.json(result);
  };
  app.get("/api/sites/:siteId/locations", readLocations);
  app.get("/api/sites/:siteId/locations/:id", readLocations);

  app.post("/api/sites/:siteId/locations", async (c) => {
    const who = await identify(c);
    if (!who.ok) return deny(c, who.error, 401);
    const siteId = c.req.param("siteId");
    if (!UUID.test(siteId)) return locationError(c, { error: "not_found" });
    const caller = agentCallers.get(c.req.raw);
    if (caller)
      return propose(c, caller, (rest, why) => {
        const fields = readLocationFields(rest, ["id", "name", "parent_id"]);
        if ("error" in fields) return fields;
        return {
          kind: "location_create",
          siteId: siteId.toLowerCase(),
          input: {
            ...fields,
            name: fields.name ?? "",
            parent_id: fields.parent_id ?? null,
          },
          ...why,
        };
      });
    const fields = readLocationFields(await readBody(c), [
      "id",
      "name",
      "parent_id",
    ]);
    if ("error" in fields) return locationError(c, fields);
    const result = await locations.create(who.identity.person_id, siteId, {
      ...fields,
      name: fields.name ?? "",
      parent_id: fields.parent_id ?? null,
    });
    if ("error" in result) return locationError(c, result);
    return c.json({ location: result.location }, result.created ? 201 : 200);
  });

  app.patch("/api/locations/:id", async (c) => {
    const who = await identify(c);
    if (!who.ok) return deny(c, who.error, 401);
    const id = c.req.param("id");
    if (!UUID.test(id)) return locationError(c, { error: "not_found" });
    const caller = agentCallers.get(c.req.raw);
    if (caller)
      return propose(c, caller, (rest, why) => {
        const changes = readLocationFields(rest, ["name", "code", "parent_id"]);
        if ("error" in changes) return changes;
        return {
          kind: "location_change",
          locationId: id.toLowerCase(),
          changes,
          ...why,
        };
      });
    const fields = readLocationFields(await readBody(c), [
      "name",
      "code",
      "parent_id",
    ]);
    if ("error" in fields) return locationError(c, fields);
    const result = await locations.update(who.identity.person_id, id, fields);
    return "error" in result ? locationError(c, result) : c.json(result);
  });

  if (assetTypes) {
    const assetTypeAnswer = (
      c: Context,
      result: AssetTypeDetail | AssetTypeError,
      status: 200 | 201 = 200,
    ) =>
      "error" in result
        ? c.json(result, ASSET_TYPE_STATUS[result.error])
        : c.json(result, status);

    /** The signed-in person and a well-formed site id, or the answer to send. */
    const assetTypeRequest = async (c: Context) => {
      const who = await identify(c);
      if (!who.ok) return { answer: deny(c, who.error, 401) };
      const siteId = c.req.param("siteId") ?? "";
      const id = c.req.param("id");
      if (!UUID.test(siteId) || (id !== undefined && !UUID.test(id)))
        return { answer: assetTypeAnswer(c, { error: "not_found" }) };
      return {
        personId: who.identity.person_id,
        siteId: siteId.toLowerCase(),
        id: id?.toLowerCase() ?? "",
      };
    };

    app.get("/api/sites/:siteId/asset-types", async (c) => {
      const req = await assetTypeRequest(c);
      if ("answer" in req) return req.answer;
      const result = await assetTypes.list(req.personId, req.siteId, {
        archived: c.req.query("archived") === "include",
      });
      return "error" in result
        ? c.json(result, ASSET_TYPE_STATUS[result.error])
        : c.json(result);
    });

    app.post("/api/sites/:siteId/asset-types", async (c) => {
      const req = await assetTypeRequest(c);
      if ("answer" in req) return req.answer;
      const input = readCreateAssetType(await readBody(c));
      if ("error" in input) return assetTypeAnswer(c, input);
      return assetTypeAnswer(
        c,
        await assetTypes.create(req.personId, req.siteId, input),
        201,
      );
    });

    app.get("/api/sites/:siteId/asset-types/:id", async (c) => {
      const req = await assetTypeRequest(c);
      if ("answer" in req) return req.answer;
      return assetTypeAnswer(
        c,
        await assetTypes.detail(req.personId, req.siteId, req.id),
      );
    });

    app.patch("/api/sites/:siteId/asset-types/:id", async (c) => {
      const req = await assetTypeRequest(c);
      if ("answer" in req) return req.answer;
      const patch = readAssetTypePatch(await readBody(c));
      if ("error" in patch) return assetTypeAnswer(c, patch);
      return assetTypeAnswer(
        c,
        await assetTypes.change(req.personId, req.siteId, req.id, patch),
      );
    });
  }

  if (pms) {
    const pmRoute =
      (
        run: (
          person: string,
          site: string,
          id: string,
          body: unknown,
          param: (name: string) => string,
          signal: AbortSignal,
        ) => Promise<object>,
        success: 200 | 201 = 200,
      ) =>
      async (c: Context) => {
        const who = await identify(c);
        if (!who.ok) return deny(c, who.error, 401);
        const site = c.req.param("siteId") ?? "";
        const id = c.req.param("id");
        if (!UUID.test(site) || (id !== undefined && !UUID.test(id)))
          return c.json({ error: "not_found" }, 404);
        const result = await run(
          who.identity.person_id,
          site,
          id ?? "",
          c.req.method === "GET" ? null : await readBody(c),
          (name) => c.req.param(name) ?? "",
          c.req.raw.signal,
        );
        if ("error" in result)
          return c.json(
            result,
            result.error === "role_refused"
              ? 403
              : result.error === "not_found"
                ? 404
                : result.error === "bad_request"
                  ? 400
                  : 409,
          );
        return c.json(result, success);
      };
    const list = "/api/sites/:siteId/pms";
    const detail = "/api/sites/:siteId/pms/:id";
    const tolerance = "/api/sites/:siteId/pm-tolerance";
    app.get(list, pmRoute(pms.list));
    app.post(
      list,
      pmRoute(
        (person, site, _, body) => pms.save(person, site, null, body),
        201,
      ),
    );
    app.get(detail, pmRoute(pms.detail));
    app.patch(
      detail,
      pmRoute((person, site, id, body) => pms.save(person, site, id, body)),
    );
    app.post(`${detail}/skip`, pmRoute(pms.skip));
    app.post(`${detail}/switch-off`, pmRoute(pms.switchOff));
    app.post(`${detail}/switch-on`, pmRoute(pms.switchOn));
    app.post(`${detail}/raise`, pmRoute(pms.raise));
    app.get(`${detail}/versions`, pmRoute(pms.versions));
    app.get(
      `${detail}/versions/:number`,
      pmRoute((person, site, id, _, param) =>
        pms.version(person, site, id, param("number")),
      ),
    );
    app.post(`${detail}/apply`, pmRoute(pms.apply));
    app.post(
      `${detail}/checklist/apply-template`,
      pmRoute(pms.applyChecklistTemplate),
    );
    app.post(
      `${detail}/checklist/template`,
      pmRoute(pms.saveChecklistTemplate),
    );
    app.get(tolerance, pmRoute(pms.tolerance));
    app.put(
      tolerance,
      pmRoute((person, site, _, body) => pms.saveTolerance(person, site, body)),
    );
    if (routes) {
      const routeList = "/api/sites/:siteId/routes";
      const route = "/api/sites/:siteId/routes/:id";
      app.get(routeList, pmRoute(routes.list));
      app.post(
        routeList,
        pmRoute(
          (person, site, _, body) => routes.save(person, site, null, body),
          201,
        ),
      );
      app.get(route, pmRoute(routes.detail));
      app.patch(route, pmRoute(routes.save));
    }
    if (pmDrafts) {
      const drafts = "/api/sites/:siteId/pm-drafts";
      const draft = "/api/sites/:siteId/pm-drafts/:id";
      app.get(drafts, pmRoute(pmDrafts.list));
      app.post(
        drafts,
        pmRoute((person, site, _, body, __, signal) =>
          pmDrafts.create(person, site, body, () => signal.aborted),
        ),
      );
      app.get(draft, pmRoute(pmDrafts.detail));
      app.post(`${draft}/fields`, pmRoute(pmDrafts.decide));
      app.post(`${draft}/approve`, pmRoute(pmDrafts.approve));
      app.post(`${draft}/reject`, pmRoute(pmDrafts.reject));
      app.delete(
        `${detail}/procedures/:documentId`,
        pmRoute((person, site, id, _, param) =>
          pmDrafts.unlink(person, site, id, param("documentId")),
        ),
      );
    }
    if (pmIntervalProposals) {
      const proposal = "/api/sites/:siteId/pms/:id/interval-proposal";
      const decide = "/api/sites/:siteId/pms/:id/interval-proposal/:proposalId";
      app.get(proposal, pmRoute(pmIntervalProposals.waiting));
      app.post(
        `${decide}/approve`,
        pmRoute((person, site, id, _, param) =>
          pmIntervalProposals.approve(person, site, id, param("proposalId")),
        ),
      );
      app.post(
        `${decide}/dismiss`,
        pmRoute((person, site, id, body, param) =>
          pmIntervalProposals.dismiss(
            person,
            site,
            id,
            param("proposalId"),
            body,
          ),
        ),
      );
    }
    if (aiAcceptance)
      app.get("/api/sites/:siteId/ai-acceptance", (c) =>
        pmRoute((person, site) =>
          aiAcceptance(person, site, c.req.query("features")?.split(",")),
        )(c),
      );
  }

  if (meters) {
    const meterRoute =
      (
        run: (
          person: string,
          site: string,
          id: string,
          body: unknown,
        ) => Promise<object>,
      ) =>
      async (c: Context) => {
        const who = await identify(c);
        if (!who.ok) return deny(c, who.error, 401);
        const site = c.req.param("siteId") ?? "",
          id = c.req.param("id") ?? "";
        if (!UUID.test(site) || !UUID.test(id))
          return c.json({ error: "not_found" }, 404);
        const result = await run(
          who.identity.person_id,
          site,
          id,
          c.req.method === "GET" ? null : await readBody(c),
        );
        if ("error" in result)
          return c.json(
            result,
            result.error === "role_refused"
              ? 403
              : result.error === "not_found"
                ? 404
                : result.error === "meter_input_invalid"
                  ? 400
                  : 409,
          );
        return c.json(result);
      };
    const list = "/api/sites/:siteId/assets/:id/meters";
    const detail = "/api/sites/:siteId/meters/:id";
    app.get(list, meterRoute(meters.list));
    app.post(`${list}/readings`, meterRoute(meters.recordAsset));
    app.post(
      list,
      meterRoute((person, site, id, body) =>
        meters.save(person, site, id, true, body),
      ),
    );
    app.get(detail, (c) =>
      meterRoute((person, site, id) =>
        meters.detail(person, site, id, agentReads(c)),
      )(c),
    );
    app.patch(
      detail,
      meterRoute((person, site, id, body) =>
        meters.save(person, site, id, false, body),
      ),
    );
    app.post(`${detail}/readings`, async (c) => {
      const caller = agentCallers.get(c.req.raw);
      if (caller) {
        const { siteId = "", id = "" } = c.req.param();
        if (caller.fixedReadingOnly) {
          if (!fixedReadings) return c.json({ error: "role_refused" }, 403);
          const result = await fixedReadings.record(
            caller,
            siteId,
            id,
            await readBody(c),
            c.req.header(REQUEST_ID_HEADER),
          );
          if ("error" in result) {
            const status =
              result.error === "role_refused"
                ? 403
                : result.error === "not_found"
                  ? 404
                  : result.error === "id_taken"
                    ? 409
                    : 400;
            return c.json(result, status);
          }
          return c.json(result);
        }
        return propose(c, caller, (rest, why) => {
          if (!UUID.test(siteId) || !UUID.test(id))
            return { error: "not_found" };
          const reading = parseProgramReading(id, rest);
          return reading
            ? {
                kind: "meter_reading",
                siteId: siteId.toLowerCase(),
                reading,
                ...why,
              }
            : { error: "meter_input_invalid" };
        });
      }
      return meterRoute(meters.record)(c);
    });
    app.post(`${detail}/decisions`, meterRoute(meters.decide));
  }

  if (agentProposals) {
    // A key's own comments on a work order (#1473). A person's are `/api/comments`.
    const list = "/api/work-orders/:id/comments";
    const words = (
      c: Context,
      rest: Record<string, unknown>,
      why: Pick<ProposeCall, "reason" | "sources">,
    ): ProposeCall | ProposeRefusal => {
      const { id = "", commentId: key } = c.req.param();
      if (!UUID.test(id) || (key !== undefined && !UUID.test(key)))
        return { error: "not_found" };
      const read = parseProgramWords(rest);
      if (!read) return { error: "comment_input_invalid" };
      const call = { workOrderId: id.toLowerCase(), words: read, ...why };
      return key === undefined
        ? { kind: "comment", ...call }
        : { kind: "comment_edit", commentId: key.toLowerCase(), ...call };
    };
    const write = async (c: Context) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const caller = agentCallers.get(c.req.raw);
      return caller
        ? propose(c, caller, (rest, why) => words(c, rest, why))
        : proposeError(c, { error: "not_found" });
    };
    app.post(list, write);
    // i18n-ignore: a route
    app.patch(`${list}/:commentId`, write);
    // i18n-ignore: a route
    app.post(`${list}/:commentId/withdraw`, async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const caller = agentCallers.get(c.req.raw);
      const { id, commentId: key } = c.req.param();
      if (!caller || !UUID.test(id) || !UUID.test(key))
        return proposeError(c, { error: "not_found" });
      const result = await agentProposals.withdrawComment(
        caller,
        id.toLowerCase(),
        key.toLowerCase(),
      );
      if ("error" in result) return proposeError(c, result);
      if ("written" in result) return c.json({ written: result.written }, 200);
      return c.json({ proposal: result.proposal }, 202);
    });
  }

  if (assets) {
    const assetError = (c: Context, error: AssetError) =>
      c.json(error, ASSET_STATUS[error.error]);

    const assetRequest = async (c: Context, param: "siteId" | "id") => {
      const who = await identify(c);
      if (!who.ok) return { answer: deny(c, who.error, 401) };
      const id = c.req.param(param) ?? "";
      if (!UUID.test(id))
        return { answer: assetError(c, { error: "not_found" }) };
      return { personId: who.identity.person_id, id: id.toLowerCase() };
    };

    app.get("/api/sites/:siteId/assets", async (c) => {
      const req = await assetRequest(c, "siteId");
      if ("answer" in req) return req.answer;
      const result = await assets.list(req.personId, req.id);
      return "error" in result ? assetError(c, result) : c.json(result);
    });

    app.post("/api/sites/:siteId/assets", async (c) => {
      const req = await assetRequest(c, "siteId");
      if ("answer" in req) return req.answer;
      const caller = agentCallers.get(c.req.raw);
      if (caller)
        return propose(c, caller, (rest, why) => {
          // A nameplate reading is a person's photo: an agent sends the fields.
          if ("nameplate" in rest) return { error: "bad_request" };
          const input = readNewAsset(rest);
          if ("error" in input) return input;
          return { kind: "asset_create", siteId: req.id, input, ...why };
        });
      const input = readNewAsset(await readBody(c));
      if ("error" in input) return assetError(c, input);
      const result = await assets.create(req.personId, req.id, input);
      if ("error" in result) return assetError(c, result);
      return c.json({ asset: result.asset }, result.created ? 201 : 200);
    });

    app.get("/api/assets/:id", async (c) => {
      const req = await assetRequest(c, "id");
      if ("answer" in req) return req.answer;
      const result = await assets.detail(req.personId, req.id);
      return "error" in result ? assetError(c, result) : c.json(result);
    });

    app.patch("/api/assets/:id", async (c) => {
      const req = await assetRequest(c, "id");
      if ("answer" in req) return req.answer;
      const caller = agentCallers.get(c.req.raw);
      if (caller)
        return propose(c, caller, (rest, why) => {
          const changes = readAssetChanges(rest);
          if ("error" in changes) return changes;
          return { kind: "asset_change", assetId: req.id, changes, ...why };
        });
      const changes = readAssetChanges(await readBody(c));
      if ("error" in changes) return assetError(c, changes);
      const result = await assets.update(req.personId, req.id, changes);
      return "error" in result ? assetError(c, result) : c.json(result);
    });

    // One route per command, so each has its role table row (#71).
    for (const kind of assetCommandKinds)
      app.post(`/api/assets/:id/${kind}`, async (c) => {
        const req = await assetRequest(c, "id");
        if ("answer" in req) return req.answer;
        const body = await readBody(c);
        const command = parseAssetCommand(
          body !== null && typeof body === "object" && !Array.isArray(body)
            ? { ...body, kind }
            : null,
        );
        if (!command) return assetError(c, { error: "bad_request" });
        const result = await assets.command(req.personId, req.id, command);
        return "error" in result ? assetError(c, result) : c.json(result);
      });

    app.get("/api/assets/:id/photos", async (c) => {
      const req = await assetRequest(c, "id");
      if ("answer" in req) return req.answer;
      const result = await assets.photos(req.personId, req.id);
      return "error" in result ? assetError(c, result) : c.json(result);
    });

    app.get("/api/assets/:id/main-photo/:photoId", async (c) => {
      const req = await assetRequest(c, "id");
      if ("answer" in req) return req.answer;
      const photoId = c.req.param("photoId") ?? "";
      const size = pictureSizeOf(c.req.query("size"));
      if (!UUID.test(photoId) || !size)
        return assetError(c, { error: "not_found" });
      const file = await assets.mainPhoto(
        req.personId,
        req.id,
        photoId.toLowerCase(),
      );
      const bytes = file && (await assets.readPhoto(file));
      const picture = file && bytes && (await pictureOf(file, bytes, size));
      if (!file || !picture) return assetError(c, { error: "not_found" });
      c.header("Cache-Control", "private, no-cache");
      c.header(
        "ETag",
        size.kind === "original"
          ? `"${file.digest}"`
          : `"${file.digest}-${size.edge}"`,
      );
      return photoAnswer(c, picture);
    });

    app.get("/api/assets/:id/activity", async (c) => {
      const req = await assetRequest(c, "id");
      if ("answer" in req) return req.answer;
      const result = await assets.activity(req.personId, {
        kind: "asset",
        id: req.id,
      });
      return "error" in result ? assetError(c, result) : c.json(result);
    });

    app.get("/api/locations/:id/activity", async (c) => {
      const req = await assetRequest(c, "id");
      if ("answer" in req) return req.answer;
      const result = await assets.activity(req.personId, {
        kind: "location",
        id: req.id,
      });
      return "error" in result ? assetError(c, result) : c.json(result);
    });
  }

  if (flags) {
    const flagError = (c: Context, error: FlagError) =>
      c.json(error, FLAG_STATUS[error.error]);

    const flagRequest = async (c: Context, param: "siteId" | "id") => {
      const who = await identify(c);
      if (!who.ok) return { answer: deny(c, who.error, 401) };
      const id = c.req.param(param) ?? "";
      if (!UUID.test(id))
        return { answer: flagError(c, { error: "not_found" }) };
      return { personId: who.identity.person_id, id: id.toLowerCase() };
    };

    app.get("/api/sites/:siteId/flags", async (c) => {
      const req = await flagRequest(c, "siteId");
      if ("answer" in req) return req.answer;
      const result = await flags.list(req.personId, req.id);
      return "error" in result ? flagError(c, result) : c.json(result);
    });

    app.post("/api/sites/:siteId/flags", async (c) => {
      const req = await flagRequest(c, "siteId");
      if ("answer" in req) return req.answer;
      const input = readNewFlag(await readBody(c));
      if ("error" in input) return flagError(c, input);
      const result = await flags.create(req.personId, req.id, input);
      if ("error" in result) return flagError(c, result);
      return c.json({ flag: result.flag }, result.created ? 201 : 200);
    });

    // One route per command, so each has its role table row. An edit may
    // carry a new photo as base64 JPEG beside the command.
    for (const kind of flagCommandKinds)
      app.post(`/api/flags/:id/${kind}`, async (c) => {
        const req = await flagRequest(c, "id");
        if ("answer" in req) return req.answer;
        const body = await readBody(c);
        if (body === null || typeof body !== "object" || Array.isArray(body))
          return flagError(c, { error: "bad_request" });
        const { photo, ...rest } = body as Record<string, unknown>;
        const command = parseFlagCommand({ ...rest, kind });
        if (!command || (photo !== undefined && typeof photo !== "string"))
          return flagError(c, { error: "bad_request" });
        const result = await flags.command(
          req.personId,
          req.id,
          command,
          photo ?? null,
        );
        return "error" in result ? flagError(c, result) : c.json(result);
      });

    app.get("/api/flag-photos/:id", async (c) => {
      const req = await flagRequest(c, "id");
      if ("answer" in req) return req.answer;
      const result = await flags.photo(req.personId, req.id);
      if ("error" in result) return flagError(c, result);
      c.header("Content-Type", "image/jpeg");
      c.header("Cache-Control", "private, max-age=86400, immutable");
      return c.body(new Uint8Array(result.jpeg));
    });

    app.get("/api/assets/:id/flags", async (c) => {
      const req = await flagRequest(c, "id");
      if ("answer" in req) return req.answer;
      const result = await flags.forAsset(req.personId, req.id);
      return "error" in result ? flagError(c, result) : c.json(result);
    });
  }

  if (agentProposals) {
    const proposalError = (c: Context, error: AgentProposalError) =>
      c.json(error, AGENT_PROPOSAL_STATUS[error.error]);

    const proposalRequest = async (c: Context, param: "siteId" | "id") => {
      const who = await identify(c);
      if (!who.ok) return { answer: deny(c, who.error, 401) };
      const id = c.req.param(param) ?? "";
      if (!UUID.test(id))
        return { answer: proposalError(c, { error: "not_found" }) };
      return { personId: who.identity.person_id, id: id.toLowerCase() };
    };

    app.get("/api/agent-proposals/mine", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const { query, limit } = ownPage(c, "before");
      const before = query.before ?? null;
      if (before !== null && !UUID.test(before))
        return proposalError(c, { error: "bad_request" });
      const result = await agentProposals.mine(
        who.identity.person_id,
        before?.toLowerCase() ?? null,
        limit,
      );
      return "error" in result ? proposalError(c, result) : c.json(result);
    });

    app.get("/api/sites/:siteId/agent-proposals", async (c) => {
      const req = await proposalRequest(c, "siteId");
      if ("answer" in req) return req.answer;
      const result = await agentProposals.queue(
        req.personId,
        req.id,
        agentReads(c),
      );
      return "error" in result ? proposalError(c, result) : c.json(result);
    });

    app.get("/api/agent-proposals/:id", async (c) => {
      const req = await proposalRequest(c, "id");
      if ("answer" in req) return req.answer;
      const result = await agentProposals.detail(
        req.personId,
        req.id,
        agentReads(c),
      );
      return "error" in result ? proposalError(c, result) : c.json(result);
    });

    for (const [path, target] of [
      ["/api/work-orders/:id/agent-proposals", "work_order"],
      ["/api/assets/:id/agent-proposals", "asset"],
      ["/api/locations/:id/agent-proposals", "location"],
      ["/api/requests/:id/agent-proposals", "request"],
    ] as const)
      app.get(path, async (c) => {
        const req = await proposalRequest(c, "id");
        if ("answer" in req) return req.answer;
        const result = await agentProposals.onRecord(
          req.personId,
          target,
          req.id,
          agentReads(c),
        );
        return "error" in result ? proposalError(c, result) : c.json(result);
      });

    app.post("/api/agent-proposals/:id/confirm", async (c) => {
      const req = await proposalRequest(c, "id");
      if ("answer" in req) return req.answer;
      const body = parseConfirmRequest(await readBody(c));
      if (!body) return proposalError(c, { error: "bad_request" });
      const result = await agentProposals.confirm(
        req.personId,
        req.id,
        body,
        agentReads(c),
      );
      return "error" in result ? proposalError(c, result) : c.json(result);
    });

    app.post("/api/agent-proposals/:id/reject", async (c) => {
      const req = await proposalRequest(c, "id");
      if ("answer" in req) return req.answer;
      const body = parseRejectRequest(await readBody(c));
      if ("error" in body) return proposalError(c, body);
      const result = await agentProposals.reject(
        req.personId,
        req.id,
        body,
        agentReads(c),
      );
      return "error" in result ? proposalError(c, result) : c.json(result);
    });

    app.post("/api/agent-proposals/:id/undo", async (c) => {
      const req = await proposalRequest(c, "id");
      if ("answer" in req) return req.answer;
      const result = await agentProposals.undo(
        req.personId,
        req.id,
        agentReads(c),
      );
      return "error" in result ? proposalError(c, result) : c.json(result);
    });

    app.post("/api/agent-proposals/:id/undo-hold", async (c) => {
      const req = await proposalRequest(c, "id");
      if ("answer" in req) return req.answer;
      const body = await readBody(c);
      if (
        !isObject(body) ||
        Object.keys(body).length !== 1 ||
        typeof body.hold !== "boolean"
      )
        return proposalError(c, { error: "bad_request" });
      const result = await agentProposals.holdUndo(
        req.personId,
        req.id,
        body.hold,
      );
      return "error" in result ? proposalError(c, result) : c.json(result);
    });
  }

  if (workOrders) {
    const workOrderError = (c: Context, error: WorkOrderError) =>
      c.json(error, WORK_ORDER_STATUS[error.error]);

    const workOrderRequest = async (c: Context, param: "siteId" | "id") => {
      const who = await identify(c);
      if (!who.ok) return { answer: deny(c, who.error, 401) };
      const id = c.req.param(param) ?? "";
      if (!UUID.test(id))
        return { answer: workOrderError(c, { error: "not_found" }) };
      return { personId: who.identity.person_id, id: id.toLowerCase() };
    };

    app.get("/api/sites/:siteId/work-orders", async (c) => {
      const req = await workOrderRequest(c, "siteId");
      if ("answer" in req) return req.answer;
      const keyStatusNames = agentCallers.has(c.req.raw)
        ? c.req.queries("status")
        : undefined;
      const keyStatuses = keyStatusNames && askedStatuses(keyStatusNames);
      if (keyStatuses === null)
        return workOrderError(c, { error: "bad_request" });
      const result = await workOrders.list(
        req.personId,
        req.id,
        c.req.query("break_in") === "1",
        isAutomatic(c),
      );
      if ("error" in result) return workOrderError(c, result);
      return c.json(
        keyStatuses
          ? {
              ...result,
              work_orders: result.work_orders.filter((order) =>
                keyStatuses.includes(order.status),
              ),
            }
          : result,
      );
    });

    const downtimeStatus = (error: string) => {
      if (error === "not_found" || error === "wrong_site") return 404;
      if (error === "role_refused" || error === "downtime_not_assigned")
        return 403;
      return 409;
    };

    app.post("/api/sites/:siteId/asset-downtime", async (c) => {
      const req = await workOrderRequest(c, "siteId");
      if ("answer" in req) return req.answer;
      const body = await readBody(c);
      const id = isObject(body) && typeof body.id === "string" ? body.id : "";
      const input = newAssetDowntimeOf(body);
      if (!UUID.test(id) || !input)
        return workOrderError(c, { error: "bad_request" });
      const result = await workOrders.downtime.record(
        req.personId,
        req.id,
        id.toLowerCase(),
        input,
      );
      return "error" in result
        ? c.json(result, downtimeStatus(result.error))
        : c.json({ downtime: result });
    });

    app.get("/api/assets/:id/downtime", async (c) => {
      const req = await workOrderRequest(c, "id");
      if ("answer" in req) return req.answer;
      const result = await workOrders.downtime.history(req.personId, req.id);
      return "error" in result
        ? c.json(result, downtimeStatus(result.error))
        : c.json(result);
    });

    app.get("/api/sites/:siteId/stop-reasons", async (c) => {
      const req = await workOrderRequest(c, "siteId");
      if ("answer" in req) return req.answer;
      const result = await workOrders.stopReasons.read(req.personId, req.id);
      return "error" in result
        ? c.json(result, STOP_REASONS_STATUS[result.error])
        : c.json(result);
    });

    app.put("/api/sites/:siteId/stop-reasons", async (c) => {
      const req = await workOrderRequest(c, "siteId");
      if ("answer" in req) return req.answer;
      const input = parseStopReasonsInput(await readBody(c));
      if (!input) return workOrderError(c, { error: "bad_request" });
      const result = await workOrders.stopReasons.save(
        req.personId,
        req.id,
        input,
      );
      return "error" in result
        ? c.json(result, STOP_REASONS_STATUS[result.error])
        : c.json(result);
    });

    app.get("/api/sites/:siteId/stop-impact", async (c) => {
      const req = await workOrderRequest(c, "siteId");
      if ("answer" in req) return req.answer;
      const result = await workOrders.stopImpact.read(req.personId, req.id, {
        days: c.req.query("days"),
        from: c.req.query("from"),
        to: c.req.query("to"),
      });
      return "error" in result
        ? c.json(result, result.error === "not_found" ? 404 : 400)
        : c.json(result);
    });

    app.post("/api/asset-downtime/:id/command", async (c) => {
      const req = await workOrderRequest(c, "id");
      if ("answer" in req) return req.answer;
      const command = parseDowntimeCommand(await readBody(c));
      if (!command) return workOrderError(c, { error: "bad_request" });
      const result = await workOrders.downtime.command(
        req.personId,
        req.id,
        command,
      );
      return "error" in result
        ? c.json(result, downtimeStatus(result.error))
        : c.json({ downtime: result });
    });

    app.post("/api/sites/:siteId/work-orders", async (c) => {
      const req = await workOrderRequest(c, "siteId");
      if ("answer" in req) return req.answer;
      const caller = agentCallers.get(c.req.raw);
      if (caller)
        return propose(c, caller, (rest, why) => {
          const input = readNewWorkOrder(rest);
          if ("error" in input) return input;
          // The urgency is only a suggestion; a person picks it and the priority follows (WO rule 6).
          if (input.override)
            return {
              error: "override_not_allowed",
              reason: agentProposeReason("override_not_allowed"),
            };
          if (
            input.follow_up_of ||
            labourPlanFields.some((field) => field in input)
          )
            return {
              error: "not_yet_for_agents",
              reason: agentProposeReason("not_yet_for_agents"),
            };
          return { kind: "create", siteId: req.id, input, ...why };
        });
      const input = readNewWorkOrder(await readBody(c));
      if ("error" in input) return workOrderError(c, input);
      const result = await workOrders.create(req.personId, req.id, input);
      if ("error" in result) return workOrderError(c, result);
      return c.json(result.detail, result.created ? 201 : 200);
    });

    app.get("/api/guest/work-orders", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      return c.json(await workOrders.guestWork(who.identity.person_id));
    });

    app.get("/api/work-orders/:id", async (c) => {
      const req = await workOrderRequest(c, "id");
      if ("answer" in req) return req.answer;
      const result = await workOrders.detail(
        req.personId,
        req.id,
        isAutomatic(c),
      );
      return "error" in result ? workOrderError(c, result) : c.json(result);
    });

    app.get("/api/work-orders/:id/similar-fixes", async (c) => {
      const req = await workOrderRequest(c, "id");
      if ("answer" in req) return req.answer;
      const result = await workOrders.similarFixes(req.personId, req.id);
      return "error" in result
        ? workOrderError(c, result)
        : c.json({ fixes: result.fixes });
    });

    app.get("/api/work-orders/:id/estimated-cost-suggestion", async (c) => {
      const req = await workOrderRequest(c, "id");
      if ("answer" in req) return req.answer;
      const result = await workOrders.estimatedCostSuggestion(
        req.personId,
        req.id,
      );
      return "error" in result ? workOrderError(c, result) : c.json(result);
    });

    if (similarFixSummaries)
      for (const [method, act] of [
        ["GET", similarFixSummaries.read],
        ["POST", similarFixSummaries.write],
      ] as const)
        app.on(
          method,
          "/api/work-orders/:id/similar-fixes/summary",
          async (c) => {
            const req = await workOrderRequest(c, "id");
            if ("answer" in req) return req.answer;
            const result = await act(req.personId, req.id, {
              sources: c.req.query("sources") === "1",
            });
            return "error" in result
              ? workOrderError(c, result)
              : c.json(result);
          },
        );

    app.get("/api/work-orders/:id/bin-count-assignment", async (c) => {
      const req = await workOrderRequest(c, "id");
      if ("answer" in req) return req.answer;
      const result = await workOrders.binCountAssignmentOptions(
        req.personId,
        req.id,
      );
      return "error" in result ? workOrderError(c, result) : c.json(result);
    });

    app.post("/api/work-orders/:id/bin-count-assignment", async (c) => {
      const req = await workOrderRequest(c, "id");
      if ("answer" in req) return req.answer;
      const body = (await readBody(c)) as Record<string, unknown> | null;
      const command =
        body?.kind === "assign" &&
        typeof body.guest_id === "string" &&
        UUID.test(body.guest_id) &&
        typeof body.bin_id === "string" &&
        UUID.test(body.bin_id)
          ? {
              kind: "assign" as const,
              guest_id: body.guest_id.toLowerCase(),
              bin_id: body.bin_id.toLowerCase(),
            }
          : body?.kind === "revoke" &&
              typeof body.assignment_id === "string" &&
              UUID.test(body.assignment_id)
            ? {
                kind: "revoke" as const,
                assignment_id: body.assignment_id.toLowerCase(),
              }
            : null;
      if (!command) return workOrderError(c, { error: "bad_request" });
      const result = await workOrders.changeBinCountAssignment(
        req.personId,
        req.id,
        command,
      );
      return "error" in result ? workOrderError(c, result) : c.json(result);
    });

    app.patch("/api/work-orders/:id", async (c) => {
      const req = await workOrderRequest(c, "id");
      if ("answer" in req) return req.answer;
      const caller = agentCallers.get(c.req.raw);
      if (caller)
        return propose(c, caller, (rest, why) => {
          const changes = readWorkOrderChanges(rest);
          if ("error" in changes) return changes;
          if (changes.reason !== undefined) return { error: "bad_request" };
          if (
            "estimated_cost" in changes ||
            labourPlanFields.some((field) => field in changes)
          )
            return {
              error: "not_yet_for_agents",
              reason: agentProposeReason("not_yet_for_agents"),
            };
          return { kind: "change", workOrderId: req.id, changes, ...why };
        });
      const changes = readWorkOrderChanges(await readBody(c));
      if ("error" in changes) return workOrderError(c, changes);
      const result = await workOrders.update(req.personId, req.id, changes);
      return "error" in result ? workOrderError(c, result) : c.json(result);
    });

    const proposeMove = (
      c: Context,
      caller: AgentCaller,
      workOrderId: string,
      kind: string,
    ) =>
      propose(c, caller, (rest, why) => {
        const move = parseStatusMove(kind, rest, why.reason);
        return move
          ? { kind: "status_move", workOrderId, move, ...why }
          : { error: "bad_request" };
      });
    for (const kind of workOrderMoveKinds)
      app.post(`/api/work-orders/:id/${kind}`, async (c) => {
        const req = await workOrderRequest(c, "id");
        if ("answer" in req) return req.answer;
        const caller = agentCallers.get(c.req.raw);
        if (caller) return proposeMove(c, caller, req.id, kind);
        const body = await readBody(c);
        const move = parseWorkOrderMove(
          body !== null && typeof body === "object" && !Array.isArray(body)
            ? { ...body, kind }
            : null,
        );
        if (!move) return workOrderError(c, { error: "bad_request" });
        const result = await workOrders.command(req.personId, req.id, move);
        return "error" in result ? workOrderError(c, result) : c.json(result);
      });

    app.post("/api/work-orders/:id/priority", async (c) => {
      const req = await workOrderRequest(c, "id");
      if ("answer" in req) return req.answer;
      const caller = agentCallers.get(c.req.raw);
      if (caller)
        return propose(c, caller, (rest, why) => {
          const change = parsePriorityChange({
            ...rest,
            reason: why.reason,
            kind: "priority",
          });
          if (!change) return { error: "bad_request" };
          return { kind: "priority", workOrderId: req.id, change, ...why };
        });
      const body = await readBody(c);
      const change = parsePriorityChange(
        isObject(body) ? { ...body, kind: "priority" } : null,
      );
      if (!change) return workOrderError(c, { error: "bad_request" });
      const result = await workOrders.command(req.personId, req.id, change);
      return "error" in result ? workOrderError(c, result) : c.json(result);
    });

    // On hold and each person's time (#158). The hold id may come from the
    // caller, so a retry names the same hold.
    for (const kind of holdCommandKinds)
      app.post(
        `/api/work-orders/:id/${kind === "undo_hold" ? "undo-hold" : kind}`,
        async (c) => {
          const req = await workOrderRequest(c, "id");
          if ("answer" in req) return req.answer;
          const caller = agentCallers.get(c.req.raw);
          if (caller) return proposeMove(c, caller, req.id, kind);
          const body = await readBody(c);
          const command = parseHoldCommand(
            isObject(body)
              ? {
                  ...(kind === "hold"
                    ? { hold_id: randomUUID(), note: null }
                    : {}),
                  ...body,
                  kind,
                }
              : null,
          );
          if (!command) return workOrderError(c, { error: "bad_request" });
          const result = await workOrders.command(
            req.personId,
            req.id,
            command,
          );
          return "error" in result ? workOrderError(c, result) : c.json(result);
        },
      );

    app.post("/api/work-orders/:id/time", async (c) => {
      const req = await workOrderRequest(c, "id");
      if ("answer" in req) return req.answer;
      const entry = parseTimeEntryInput(await readBody(c));
      if (!entry) return workOrderError(c, { error: "bad_request" });
      const result = await workOrders.logTime(req.personId, req.id, entry);
      return "error" in result
        ? workOrderError(c, result)
        : c.json(result, 201);
    });

    // Close-out by hand (#162; WO rules 10, 11 and 23).
    app.patch("/api/work-orders/:id/close-out", async (c) => {
      const req = await workOrderRequest(c, "id");
      if ("answer" in req) return req.answer;
      const changes = parseCloseOutChanges(await readBody(c));
      if (!changes) return workOrderError(c, { error: "bad_request" });
      const result = await workOrders.editCloseOut(
        req.personId,
        req.id,
        changes,
      );
      return "error" in result
        ? workOrderError(c, result)
        : c.json(result.detail);
    });

    // An AI draft (#165): confirmed, confirmed in someone's place or
    // dismissed through the same authority as a confirm.
    for (const [path, kind] of [
      ["confirm", "confirm"],
      ["confirm-for", "confirm_for"],
      ["draft/confirm", "confirm_draft"],
      ["draft/confirm-for", "confirm_draft_for"],
      ["draft/dismiss", "dismiss_draft"],
    ] as const)
      app.post(`/api/work-orders/:id/close-out/${path}`, async (c) => {
        const req = await workOrderRequest(c, "id");
        if ("answer" in req) return req.answer;
        const body = await readBody(c);
        const command = parseCloseOutCommand(
          isObject(body) ? { ...body, kind } : null,
        );
        if (!command) return workOrderError(c, { error: "bad_request" });
        const result = await workOrders.confirmCloseOut(
          req.personId,
          req.id,
          command,
        );
        return "error" in result
          ? workOrderError(c, result)
          : c.json(result.detail);
      });

    // Try again on a draft that failed (#165); with no drafting service no
    // site drafts.
    app.post("/api/work-orders/:id/close-out/draft/retry", async (c) => {
      const req = await workOrderRequest(c, "id");
      if ("answer" in req) return req.answer;
      const tried = services.closeOutDrafts
        ? await services.closeOutDrafts.retry(req.personId, req.id)
        : ({ error: "work_order_closeout_draft_ai_off" } as const);
      if ("error" in tried) return workOrderError(c, tried);
      const result = await workOrders.detail(req.personId, req.id);
      return "error" in result ? workOrderError(c, result) : c.json(result);
    });

    // Checklists (#171; WO rule 22). A Planner builds the steps and the
    // site's templates; results and the sign-off come from phones through
    // sync, or here, through the same authority.
    const checklistError = (c: Context, error: ChecklistError) =>
      error.error === "wrong_site"
        ? c.json({ error: "not_found" }, 404)
        : workOrderError(c, error);
    const checklistAnswer = <T extends object>(
      c: Context,
      result: T | ChecklistError,
      status: 200 | 201 = 200,
    ) =>
      "error" in result
        ? checklistError(c, result as ChecklistError)
        : c.json(result, status);
    const stepParam = (c: Context): string | null => {
      const id = c.req.param("stepId") ?? "";
      return UUID.test(id) ? id.toLowerCase() : null;
    };

    app.get("/api/work-orders/:id/checklist", async (c) => {
      const req = await workOrderRequest(c, "id");
      if ("answer" in req) return req.answer;
      return checklistAnswer(
        c,
        await workOrders.checklists.read(req.personId, req.id),
      );
    });

    app.post("/api/work-orders/:id/checklist/steps", async (c) => {
      const req = await workOrderRequest(c, "id");
      if ("answer" in req) return req.answer;
      const changes = parseChecklistStepChanges(await readBody(c));
      const fields = changes && newStepFields(changes);
      if (!fields) return workOrderError(c, { error: "bad_request" });
      return checklistAnswer(
        c,
        await workOrders.checklists.addStep(req.personId, req.id, fields),
        201,
      );
    });

    app.patch("/api/work-orders/:id/checklist/steps/:stepId", async (c) => {
      const req = await workOrderRequest(c, "id");
      if ("answer" in req) return req.answer;
      const stepId = stepParam(c);
      if (!stepId) return workOrderError(c, { error: "not_found" });
      const changes = parseChecklistStepChanges(await readBody(c));
      if (!changes || Object.keys(changes).length === 0)
        return workOrderError(c, { error: "bad_request" });
      return checklistAnswer(
        c,
        await workOrders.checklists.editStep(
          req.personId,
          req.id,
          stepId,
          changes,
        ),
      );
    });

    app.post(
      "/api/work-orders/:id/checklist/steps/:stepId/remove",
      async (c) => {
        const req = await workOrderRequest(c, "id");
        if ("answer" in req) return req.answer;
        const stepId = stepParam(c);
        if (!stepId) return workOrderError(c, { error: "not_found" });
        return checklistAnswer(
          c,
          await workOrders.checklists.removeStep(req.personId, req.id, stepId),
        );
      },
    );

    app.put("/api/work-orders/:id/checklist/order", async (c) => {
      const req = await workOrderRequest(c, "id");
      if ("answer" in req) return req.answer;
      const body = await readBody(c);
      const order =
        isObject(body) && Object.keys(body).length === 1 ? body.order : null;
      if (
        !Array.isArray(order) ||
        !order.every((s) => typeof s === "string" && UUID.test(s))
      )
        return workOrderError(c, { error: "bad_request" });
      return checklistAnswer(
        c,
        await workOrders.checklists.reorder(
          req.personId,
          req.id,
          order.map((s: string) => s.toLowerCase()),
        ),
      );
    });

    app.post("/api/work-orders/:id/checklist/results", async (c) => {
      const req = await workOrderRequest(c, "id");
      if ("answer" in req) return req.answer;
      const body = await readBody(c);
      const { id, ...rest } = isObject(body) ? body : {};
      const input = parseChecklistResultInput(rest);
      if (typeof id !== "string" || !UUID.test(id) || !input)
        return workOrderError(c, { error: "bad_request" });
      return checklistAnswer(
        c,
        await workOrders.checklists.record(req.personId, req.id, {
          ...input,
          id: id.toLowerCase(),
        }),
        201,
      );
    });

    app.post(
      "/api/work-orders/:id/checklist/findings/:resultId/responses",
      async (c) => {
        const req = await workOrderRequest(c, "id");
        if ("answer" in req) return req.answer;
        const resultId = c.req.param("resultId");
        const body = await readBody(c);
        const { id, ...rest } = isObject(body) ? body : {};
        const input = parseFindingResponseInput(rest);
        if (
          !UUID.test(resultId) ||
          typeof id !== "string" ||
          !UUID.test(id) ||
          !input
        )
          return workOrderError(c, { error: "bad_request" });
        return checklistAnswer(
          c,
          await workOrders.checklists.answerFinding(req.personId, req.id, {
            ...input,
            id: id.toLowerCase(),
            result_id: resultId.toLowerCase(),
          }),
          201,
        );
      },
    );

    app.post("/api/work-orders/:id/checkpoints/results", async (c) => {
      const req = await workOrderRequest(c, "id");
      if ("answer" in req) return req.answer;
      const body = await readBody(c);
      const { id, ...rest } = isObject(body) ? body : {};
      const input = parseCheckpointResultInput(rest);
      if (typeof id !== "string" || !UUID.test(id) || !input)
        return workOrderError(c, { error: "bad_request" });
      return checklistAnswer(
        c,
        await workOrders.checklists.recordCheckpoint(req.personId, req.id, {
          ...input,
          id: id.toLowerCase(),
        }),
        201,
      );
    });

    app.post("/api/work-orders/:id/checklist/sign-off", async (c) => {
      const req = await workOrderRequest(c, "id");
      if ("answer" in req) return req.answer;
      const body = await readBody(c);
      const { id, ...rest } = isObject(body) ? body : {};
      const input = parseChecklistSignoffInput(rest);
      if (typeof id !== "string" || !UUID.test(id) || !input)
        return workOrderError(c, { error: "bad_request" });
      return checklistAnswer(
        c,
        await workOrders.checklists.signOff(req.personId, req.id, {
          ...input,
          id: id.toLowerCase(),
        }),
        201,
      );
    });

    app.post("/api/work-orders/:id/checklist/template", async (c) => {
      const req = await workOrderRequest(c, "id");
      if ("answer" in req) return req.answer;
      const body = await readBody(c);
      if (
        !isObject(body) ||
        Object.keys(body).length !== 1 ||
        typeof body.name !== "string"
      )
        return workOrderError(c, { error: "bad_request" });
      return checklistAnswer(
        c,
        await workOrders.checklists.saveTemplate(
          req.personId,
          req.id,
          body.name,
        ),
        201,
      );
    });

    app.post("/api/work-orders/:id/checklist/apply-template", async (c) => {
      const req = await workOrderRequest(c, "id");
      if ("answer" in req) return req.answer;
      const body = await readBody(c);
      const templateId =
        isObject(body) && Object.keys(body).length === 1
          ? body.template_id
          : null;
      if (typeof templateId !== "string" || !UUID.test(templateId))
        return workOrderError(c, { error: "bad_request" });
      return checklistAnswer(
        c,
        await workOrders.checklists.applyTemplate(
          req.personId,
          req.id,
          templateId.toLowerCase(),
        ),
      );
    });

    app.get("/api/sites/:siteId/checklist-templates", async (c) => {
      const req = await workOrderRequest(c, "siteId");
      if ("answer" in req) return req.answer;
      return checklistAnswer(
        c,
        await workOrders.checklists.templates(req.personId, req.id),
      );
    });

    app.patch("/api/checklist-templates/:id", async (c) => {
      const req = await workOrderRequest(c, "id");
      if ("answer" in req) return req.answer;
      const changes = readTemplateChanges(await readBody(c));
      if (!changes) return workOrderError(c, { error: "bad_request" });
      return checklistAnswer(
        c,
        await workOrders.checklists.changeTemplate(
          req.personId,
          req.id,
          changes,
        ),
      );
    });

    app.get("/api/work-orders/:id/close-out-settings", async (c) => {
      const req = await workOrderRequest(c, "id");
      if ("answer" in req) return req.answer;
      const result = await workOrders.closeOutSettingFor(req.personId, req.id);
      return "error" in result ? workOrderError(c, result) : c.json(result);
    });

    app.get("/api/sites/:siteId/close-out-settings", async (c) => {
      const req = await workOrderRequest(c, "siteId");
      if ("answer" in req) return req.answer;
      const result = await workOrders.closeOutSetting(req.personId, req.id);
      return "error" in result ? workOrderError(c, result) : c.json(result);
    });

    app.put("/api/sites/:siteId/close-out-settings", async (c) => {
      const req = await workOrderRequest(c, "siteId");
      if ("answer" in req) return req.answer;
      const input = parseCloseOutSettingInput(await readBody(c));
      if (!input) return workOrderError(c, { error: "bad_request" });
      const result = await workOrders.saveCloseOutSetting(
        req.personId,
        req.id,
        input,
      );
      if (!("error" in result)) return c.json(result);
      return result.error in CLOSE_OUT_SETTING_STATUS
        ? c.json(
            result,
            CLOSE_OUT_SETTING_STATUS[
              result.error as keyof typeof CLOSE_OUT_SETTING_STATUS
            ],
          )
        : workOrderError(c, result as WorkOrderError);
    });

    app.get("/api/sites/:siteId/part-suggestions", async (c) => {
      const req = await workOrderRequest(c, "siteId");
      if ("answer" in req) return req.answer;
      const typed = c.req.query("q") ?? "";
      if (typed.length > 200 || typed.includes("\0"))
        return workOrderError(c, { error: "bad_request" });
      const result = await workOrders.partSuggestions(
        req.personId,
        req.id,
        typed,
      );
      return "error" in result ? workOrderError(c, result) : c.json(result);
    });

    app.get("/api/sites/:siteId/hold-reasons", async (c) => {
      const req = await workOrderRequest(c, "siteId");
      if ("answer" in req) return req.answer;
      const result = await workOrders.holdReasons(req.personId, req.id);
      return "error" in result ? workOrderError(c, result) : c.json(result);
    });

    app.put("/api/sites/:siteId/hold-reasons", async (c) => {
      const req = await workOrderRequest(c, "siteId");
      if ("answer" in req) return req.answer;
      const input = parseHoldReasonsInput(await readBody(c));
      if (!input) return workOrderError(c, { error: "bad_request" });
      const result = await workOrders.saveHoldReasons(
        req.personId,
        req.id,
        input,
      );
      if (!("error" in result)) return c.json(result);
      return result.error in HOLD_REASONS_STATUS
        ? c.json(
            result,
            HOLD_REASONS_STATUS[
              result.error as keyof typeof HOLD_REASONS_STATUS
            ],
          )
        : workOrderError(c, result as WorkOrderError);
    });

    app.get("/api/sites/:siteId/part-kitting", async (c) => {
      const req = await workOrderRequest(c, "siteId");
      if ("answer" in req) return req.answer;
      const result = await workOrders.sitePartKitting(req.personId, req.id);
      return "error" in result ? workOrderError(c, result) : c.json(result);
    });

    app.put("/api/sites/:siteId/part-kitting", async (c) => {
      const req = await workOrderRequest(c, "siteId");
      if ("answer" in req) return req.answer;
      const body = await readBody(c);
      if (
        !isObject(body) ||
        Object.keys(body).length !== 1 ||
        typeof body.allow_reserved_as_kitted !== "boolean"
      )
        return workOrderError(c, { error: "bad_request" });
      const result = await workOrders.setReserveAsKitted(
        req.personId,
        req.id,
        body.allow_reserved_as_kitted,
      );
      return "error" in result ? workOrderError(c, result) : c.json(result);
    });

    app.get("/api/sites/:siteId/pick-list", async (c) => {
      const req = await workOrderRequest(c, "siteId");
      if ("answer" in req) return req.answer;
      const result = await workOrders.sitePickList(req.personId, req.id);
      return "error" in result ? workOrderError(c, result) : c.json(result);
    });

    app.get("/api/work-orders/:id/part-reservations", async (c) => {
      const req = await workOrderRequest(c, "id");
      if ("answer" in req) return req.answer;
      const result = await workOrders.partReservations(req.personId, req.id);
      return "error" in result ? workOrderError(c, result) : c.json(result);
    });

    const reservationCommand = async (c: Context, preview: boolean) => {
      const req = await workOrderRequest(c, "id");
      if ("answer" in req) return req.answer;
      const command = parsePartReservationCommand(await readBody(c));
      if (!command) return workOrderError(c, { error: "bad_request" });
      const result = await workOrders.changePartReservations(
        req.personId,
        req.id,
        command,
        preview,
      );
      return "error" in result ? workOrderError(c, result) : c.json(result);
    };
    app.post("/api/work-orders/:id/part-reservations", (c) =>
      reservationCommand(c, false),
    );
    app.post("/api/work-orders/:id/part-reservations/preview", (c) =>
      reservationCommand(c, true),
    );

    // A save whose answer was lost: it was saved, or it never can be (#1766).
    const resolveChange = async (
      c: Context,
      parse: (
        body: unknown,
      ) => PartReservationCommand | PartShortageFill | null,
    ) => {
      const req = await workOrderRequest(c, "id");
      if ("answer" in req) return req.answer;
      const change = parse(await readBody(c));
      if (!change) return workOrderError(c, { error: "bad_request" });
      const result = await workOrders.resolvePartChange(
        req.personId,
        req.id,
        change,
      );
      return "error" in result ? workOrderError(c, result) : c.json(result);
    };
    app.post("/api/work-orders/:id/part-reservations/resolve", (c) =>
      resolveChange(c, parsePartReservationCommand),
    );
    app.post("/api/work-orders/:id/part-shortage-fills/resolve", (c) =>
      resolveChange(c, parsePartShortageFill),
    );

    app.get("/api/work-orders/:id/part-shortage-fills", async (c) => {
      const req = await workOrderRequest(c, "id");
      if ("answer" in req) return req.answer;
      const result = await workOrders.partShortageSources(req.personId, req.id);
      return "error" in result ? workOrderError(c, result) : c.json(result);
    });

    const shortageFill = async (c: Context, preview: boolean) => {
      const req = await workOrderRequest(c, "id");
      if ("answer" in req) return req.answer;
      const fill = parsePartShortageFill(await readBody(c));
      if (!fill) return workOrderError(c, { error: "bad_request" });
      const result = await workOrders.fillPartShortage(
        req.personId,
        req.id,
        fill,
        preview,
      );
      return "error" in result ? workOrderError(c, result) : c.json(result);
    };
    app.post("/api/work-orders/:id/part-shortage-fills", (c) =>
      shortageFill(c, false),
    );
    app.post("/api/work-orders/:id/part-shortage-fills/preview", (c) =>
      shortageFill(c, true),
    );

    app.get("/api/work-orders/:id/part-kit", async (c) => {
      const req = await workOrderRequest(c, "id");
      if ("answer" in req) return req.answer;
      const result = await workOrders.partKit(req.personId, req.id);
      return "error" in result ? workOrderError(c, result) : c.json(result);
    });

    app.post("/api/work-orders/:id/part-kit/picks", async (c) => {
      const req = await workOrderRequest(c, "id");
      if ("answer" in req) return req.answer;
      const body = await readBody(c);
      const command = parsePartKitCommand(
        isObject(body) ? { ...body, kind: "pick_part_reservation" } : null,
      );
      if (!command) return workOrderError(c, { error: "bad_request" });
      const result = await workOrders.changePartKit(
        req.personId,
        req.id,
        command,
      );
      return "error" in result ? workOrderError(c, result) : c.json(result);
    });

    app.post("/api/work-orders/:id/part-kit/ready", async (c) => {
      const req = await workOrderRequest(c, "id");
      if ("answer" in req) return req.answer;
      const body = await readBody(c);
      const command = parsePartKitCommand(
        isObject(body) ? { ...body, kind: "mark_part_kit_ready" } : null,
      );
      if (!command) return workOrderError(c, { error: "bad_request" });
      const result = await workOrders.changePartKit(
        req.personId,
        req.id,
        command,
      );
      return "error" in result ? workOrderError(c, result) : c.json(result);
    });

    // Readiness (#159): pick whether a check applies, or mark it met or set
    // it back to not met. Both answer the work order's detail.
    app.put("/api/work-orders/:id/readiness/:check", async (c) => {
      const req = await workOrderRequest(c, "id");
      if ("answer" in req) return req.answer;
      const body = await readBody(c);
      const command = parseReadinessCommand(
        isObject(body)
          ? { ...body, kind: "readiness_applies", check: c.req.param("check") }
          : null,
      );
      if (!command) return workOrderError(c, { error: "bad_request" });
      const result = await workOrders.command(req.personId, req.id, command);
      return "error" in result ? workOrderError(c, result) : c.json(result);
    });

    app.post("/api/work-orders/:id/readiness/:check/mark", async (c) => {
      const req = await workOrderRequest(c, "id");
      if ("answer" in req) return req.answer;
      const body = await readBody(c);
      const command = parseReadinessCommand(
        isObject(body)
          ? { ...body, kind: "readiness_mark", check: c.req.param("check") }
          : null,
      );
      if (!command) return workOrderError(c, { error: "bad_request" });
      const result = await workOrders.command(req.personId, req.id, command);
      return "error" in result ? workOrderError(c, result) : c.json(result);
    });

    app.get("/api/sites/:siteId/priority-setting", async (c) => {
      const req = await workOrderRequest(c, "siteId");
      if ("answer" in req) return req.answer;
      const result = await workOrders.prioritySetting(req.personId, req.id);
      return "error" in result ? workOrderError(c, result) : c.json(result);
    });

    app.put("/api/sites/:siteId/priority-setting", async (c) => {
      const req = await workOrderRequest(c, "siteId");
      if ("answer" in req) return req.answer;
      const body = await readBody(c);
      const setting =
        isObject(body) && Object.keys(body).length === 3
          ? parsePrioritySetting(body)
          : null;
      if (!setting) return workOrderError(c, { error: "bad_request" });
      const result = await workOrders.savePrioritySetting(
        req.personId,
        req.id,
        setting,
      );
      return "error" in result ? workOrderError(c, result) : c.json(result);
    });

    const scheduleError = (c: Context, error: ScheduleError) =>
      c.json(error, SCHEDULE_STATUS[error.error]);
    const scheduleRecord = async (c: Context) => {
      const req = await workOrderRequest(c, "siteId");
      if ("answer" in req) return { answer: req.answer };
      const id = c.req.param("id") ?? "";
      if (!UUID.test(id))
        return { answer: scheduleError(c, { error: "not_found" }) };
      return { ...req, siteId: req.id, id: id.toLowerCase() };
    };

    app.get("/api/sites/:siteId/schedule-setup", async (c) => {
      const req = await workOrderRequest(c, "siteId");
      if ("answer" in req) return req.answer;
      const result = await workOrders.setup(req.personId, req.id);
      return "error" in result ? scheduleError(c, result) : c.json(result);
    });

    app.post("/api/sites/:siteId/shifts", async (c) => {
      const req = await workOrderRequest(c, "siteId");
      if ("answer" in req) return req.answer;
      const input = readNewShift(await readBody(c));
      if ("error" in input) return scheduleError(c, input);
      const result = await workOrders.createShift(req.personId, req.id, input);
      return "error" in result ? scheduleError(c, result) : c.json(result, 201);
    });

    app.patch("/api/sites/:siteId/shifts/:id", async (c) => {
      const req = await scheduleRecord(c);
      if ("answer" in req) return req.answer;
      const change = readShiftChange(await readBody(c));
      if ("error" in change) return scheduleError(c, change);
      const result = await workOrders.updateShift(
        req.personId,
        req.siteId,
        req.id,
        change,
      );
      return "error" in result ? scheduleError(c, result) : c.json(result);
    });

    app.post("/api/sites/:siteId/crews", async (c) => {
      const req = await workOrderRequest(c, "siteId");
      if ("answer" in req) return req.answer;
      const input = readNewCrew(await readBody(c));
      if ("error" in input) return scheduleError(c, input);
      const result = await workOrders.createCrew(req.personId, req.id, input);
      return "error" in result ? scheduleError(c, result) : c.json(result, 201);
    });

    app.patch("/api/sites/:siteId/crews/:id", async (c) => {
      const req = await scheduleRecord(c);
      if ("answer" in req) return req.answer;
      const change = readCrewChange(await readBody(c));
      if ("error" in change) return scheduleError(c, change);
      const result = await workOrders.updateCrew(
        req.personId,
        req.siteId,
        req.id,
        change,
      );
      return "error" in result ? scheduleError(c, result) : c.json(result);
    });

    // Locked weeks (#175): online only, never queued.
    const weekError = (c: Context, error: WeekLockError) =>
      c.json(error, WEEK_LOCK_STATUS[error.error]);
    const weekRequest = async (c: Context) => {
      const req = await workOrderRequest(c, "siteId");
      if ("answer" in req) return { answer: req.answer };
      const weekStart = c.req.param("weekStart");
      if (!isWeekStart(weekStart))
        return { answer: weekError(c, { error: "bad_request" }) };
      return { ...req, weekStart };
    };

    app.get("/api/sites/:siteId/weeks/:weekStart", async (c) => {
      const req = await weekRequest(c);
      if ("answer" in req) return req.answer;
      const result = await workOrders.week(req.personId, req.id, req.weekStart);
      return "error" in result ? weekError(c, result) : c.json(result);
    });

    app.post("/api/sites/:siteId/weeks/:weekStart/lock", async (c) => {
      const req = await weekRequest(c);
      if ("answer" in req) return req.answer;
      const result = await workOrders.lockWeek(
        req.personId,
        req.id,
        req.weekStart,
      );
      return "error" in result ? weekError(c, result) : c.json(result);
    });

    app.post("/api/sites/:siteId/weeks/:weekStart/unlock", async (c) => {
      const req = await weekRequest(c);
      if ("answer" in req) return req.answer;
      const body = await readBody(c);
      const reason = unlockReasonOf(isObject(body) ? body.reason : null);
      if (!reason) return weekError(c, { error: "reason_required" });
      const result = await workOrders.unlockWeek(
        req.personId,
        req.id,
        req.weekStart,
        reason,
      );
      return "error" in result ? weekError(c, result) : c.json(result);
    });

    app.get("/api/assets/:id/work-orders", async (c) => {
      const req = await workOrderRequest(c, "id");
      if ("answer" in req) return req.answer;
      const result = await workOrders.forAsset(
        req.personId,
        req.id,
        isAutomatic(c),
      );
      return "error" in result ? workOrderError(c, result) : c.json(result);
    });
  }

  if (media) {
    const mediaError = (c: Context, error: MediaError) =>
      c.json(error, MEDIA_STATUS[error.error]);

    const mediaRequest = async (c: Context) => {
      const who = await identify(c);
      if (!who.ok) return { answer: deny(c, who.error, 401) };
      const id = c.req.param("id") ?? "";
      if (!UUID.test(id))
        return { answer: mediaError(c, { error: "not_found" }) };
      return { personId: who.identity.person_id, id: id.toLowerCase() };
    };

    app.get("/api/media/:id/parts", async (c) => {
      c.header("Cache-Control", "no-store");
      const req = await mediaRequest(c);
      if ("answer" in req) return req.answer;
      const result = await media.parts(req.personId, req.id);
      return "error" in result ? mediaError(c, result) : c.json(result);
    });

    app.put(
      "/api/media/:id/parts/:index",
      bodyLimit({
        maxSize: MAX_MEDIA_PART_BYTES,
        onError: (c) => c.json({ error: "part_size_wrong" }, 400),
      }),
      async (c) => {
        const req = await mediaRequest(c);
        if ("answer" in req) return req.answer;
        const index = c.req.param("index");
        const sha256 = c.req.header("x-hum-part-sha256") ?? "";
        if (!/^\d{1,9}$/.test(index) || !/^[0-9a-f]{64}$/.test(sha256))
          return mediaError(c, { error: "bad_request" });
        const bytes = new Uint8Array(await c.req.arrayBuffer());
        const result = await media.putPart(
          req.personId,
          req.id,
          Number(index),
          bytes,
          sha256,
        );
        return "error" in result ? mediaError(c, result) : c.json(result);
      },
    );

    app.get("/api/media/:id/content", async (c) => {
      const req = await mediaRequest(c);
      if ("answer" in req) return req.answer;
      const file = await media.content(req.personId, req.id);
      if ("error" in file) return mediaError(c, file);
      c.header("Content-Type", file.mime_type);
      // A browser may never reuse a recording without the play check (AI rule 9);
      // a photo revalidates so a sign-out or ended access takes effect.
      c.header(
        "Cache-Control",
        file.kind === "recording" ? "no-store" : "private, no-cache",
      );
      c.header("Accept-Ranges", "bytes");
      c.header("ETag", `"${file.digest}"`);
      const range = rangeOf(c.req.header("range"), file.byte_size);
      if (range === "unsatisfiable") {
        c.header("Content-Range", `bytes */${file.byte_size}`);
        return c.body(null, 416);
      }
      const { start, end } = range ?? { start: 0, end: file.byte_size - 1 };
      const bytes = await media.read(file.id, start, end);
      if (range)
        c.header("Content-Range", `bytes ${start}-${end}/${file.byte_size}`);
      return c.body(new Uint8Array(bytes), range ? 206 : 200);
    });

    // A recording's waveform (#282), only for the people who may play it
    // (AI rule 9); pull never sends peaks.
    app.get("/api/media/:id/peaks", async (c) => {
      c.header("Cache-Control", "no-store");
      const req = await mediaRequest(c);
      if ("answer" in req) return req.answer;
      const result = await media.peaks(req.personId, req.id);
      return "error" in result ? mediaError(c, result) : c.json(result);
    });

    app.post("/api/media/:id/missing", async (c) => {
      const req = await mediaRequest(c);
      if ("answer" in req) return req.answer;
      const reason = field(await readBody(c), "reason");
      const result = await media.markMissing(req.personId, req.id, reason);
      return "error" in result ? mediaError(c, result) : c.json(result);
    });

    app.post("/api/media/:id/delete", async (c) => {
      const req = await mediaRequest(c);
      if ("answer" in req) return req.answer;
      const result = await media.remove(req.personId, req.id);
      return "error" in result ? mediaError(c, result) : c.json(result);
    });
  }

  if (documents) {
    const documentError = (c: Context, error: DocumentError) =>
      c.json(error, DOCUMENT_STATUS[error.error]);

    const documentRequest = async (c: Context) => {
      const who = await identify(c);
      if (!who.ok) return { answer: deny(c, who.error, 401) };
      const id = c.req.param("id") ?? "";
      if (!UUID.test(id))
        return { answer: documentError(c, { error: "not_found" }) };
      return {
        personId: who.identity.person_id,
        identity: who.identity,
        id: id.toLowerCase(),
      };
    };
    const answer = (
      c: Context,
      result: object | DocumentError,
      status: 200 | 201 = 200,
    ) =>
      "error" in result
        ? documentError(c, result as DocumentError)
        : c.json(result, status);

    app.get("/api/assets/:id/documents", async (c) => {
      const req = await documentRequest(c);
      if ("answer" in req) return req.answer;
      return answer(c, await documents.forAsset(req.personId, req.id));
    });
    for (const [path, kind] of [
      ["/api/locations/:id/documents", "location"],
      ["/api/asset-types/:id/documents", "asset_type"],
      ["/api/pms/:id/documents", "pm"],
      ["/api/parts/:id/documents", "part"],
    ] as const)
      app.get(path, async (c) => {
        const req = await documentRequest(c);
        if ("answer" in req) return req.answer;
        return answer(c, await documents.forOwner(req.personId, kind, req.id));
      });

    app.get("/api/work-orders/:id/documents", async (c) => {
      const req = await documentRequest(c);
      if ("answer" in req) return req.answer;
      return answer(c, await documents.forWorkOrder(req.personId, req.id));
    });

    app.post("/api/work-orders/:id/documents/:documentId/use", async (c) => {
      const req = await documentRequest(c);
      if ("answer" in req) return req.answer;
      const documentId = c.req.param("documentId");
      if (!UUID.test(documentId))
        return documentError(c, { error: "not_found" });
      const input = readUseVersion(await readBody(c));
      if ("error" in input) return documentError(c, input);
      return answer(
        c,
        await documents.useVersion(
          req.personId,
          req.id,
          documentId.toLowerCase(),
          input,
        ),
      );
    });

    app.get("/api/phone-documents", async (c) => {
      c.header("Cache-Control", "no-store");
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      return c.json(await documents.phoneDocuments(who.identity.person_id));
    });

    app.put("/api/documents/:id/keep-on-phones", async (c) => {
      const req = await documentRequest(c);
      if ("answer" in req) return req.answer;
      const keep = readKeepOnPhones(await readBody(c));
      if (typeof keep !== "boolean") return documentError(c, keep);
      return answer(
        c,
        await documents.keepOnPhones(req.personId, req.id, keep),
      );
    });

    app.post("/api/document-versions/:id/approve", async (c) => {
      const req = await documentRequest(c);
      if ("answer" in req) return req.answer;
      const result = await documents.approve(
        req.personId,
        req.id,
        readApprovalDigest(await readBody(c)),
      );
      // An upload's mismatch is a body Hum can't take (422); here the
      // version stands and the approver's copy is what differs.
      return "error" in result && result.error === "document_digest_mismatch"
        ? c.json(result, 409)
        : answer(c, result);
    });

    app.post("/api/documents", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const input = readNewDocument(await readBody(c));
      if ("error" in input) return documentError(c, input);
      const result = await documents.create(who.identity.person_id, input);
      if ("error" in result) return documentError(c, result);
      return c.json(result.upload, result.created ? 201 : 200);
    });

    app.get("/api/documents/:id", async (c) => {
      const req = await documentRequest(c);
      if ("answer" in req) return req.answer;
      return answer(c, await documents.detail(req.personId, req.id));
    });

    app.post("/api/documents/:id/versions", async (c) => {
      const req = await documentRequest(c);
      if ("answer" in req) return req.answer;
      const file = readDocumentFile(await readBody(c));
      if (!file) return documentError(c, { error: "bad_request" });
      const result = await documents.addVersion(req.personId, req.id, file);
      if ("error" in result) return documentError(c, result);
      return c.json(result.upload, result.created ? 201 : 200);
    });

    app.post("/api/documents/:id/archive", async (c) => {
      const req = await documentRequest(c);
      if ("answer" in req) return req.answer;
      return answer(c, await documents.archive(req.personId, req.id));
    });

    app.post("/api/documents/:id/notes", async (c) => {
      const req = await documentRequest(c);
      if ("answer" in req) return req.answer;
      const input = readDocumentNote(await readBody(c));
      if ("error" in input) return documentError(c, input);
      const result = await documents.note(req.identity, req.id, input);
      if ("error" in result && result.error === "signed_out")
        return deny(c, { error: "signed_out" }, 401);
      if ("error" in result) return documentError(c, result);
      return c.json(result.detail, result.created ? 201 : 200);
    });

    app.get("/api/document-versions/:id/parts", async (c) => {
      c.header("Cache-Control", "no-store");
      const req = await documentRequest(c);
      if ("answer" in req) return req.answer;
      return answer(c, await documents.parts(req.personId, req.id));
    });

    app.put(
      "/api/document-versions/:id/parts/:index",
      bodyLimit({
        maxSize: MAX_MEDIA_PART_BYTES,
        onError: (c) => c.json({ error: "part_size_wrong" }, 400),
      }),
      async (c) => {
        const req = await documentRequest(c);
        if ("answer" in req) return req.answer;
        const index = c.req.param("index");
        const sha256 = c.req.header("x-hum-part-sha256") ?? "";
        if (!/^\d{1,9}$/.test(index) || !/^[0-9a-f]{64}$/.test(sha256))
          return documentError(c, { error: "bad_request" });
        const bytes = new Uint8Array(await c.req.arrayBuffer());
        return answer(
          c,
          await documents.putPart(
            req.personId,
            req.id,
            Number(index),
            bytes,
            sha256,
          ),
        );
      },
    );

    app.get("/api/document-versions/:id/content", async (c) => {
      const req = await documentRequest(c);
      if ("answer" in req) return req.answer;
      const file = await documents.content(req.personId, req.id);
      if ("error" in file)
        // As for an approval: the request is fine, and Hum's own copy isn't.
        return file.error === "document_digest_mismatch"
          ? c.json(file, 409)
          : documentError(c, file);
      // Doc rule 3: PDFs and images open inside Hum; anything else, and
      // anything asked for as a download, saves as a file.
      const inline =
        documentViewOf(file.mime_type) !== "download" &&
        c.req.query("download") === undefined;
      c.header("Content-Type", file.mime_type);
      c.header(
        "Content-Disposition",
        contentDisposition(inline, file.file_name),
      );
      c.header("X-Content-Type-Options", "nosniff");
      c.header("Cache-Control", "private, no-cache");
      c.header("Accept-Ranges", "bytes");
      c.header("ETag", `"${file.digest}"`);
      const range = rangeOf(c.req.header("range"), file.byte_size);
      if (range === "unsatisfiable") {
        c.header("Content-Range", `bytes */${file.byte_size}`);
        return c.body(null, 416);
      }
      const { start, end } = range ?? { start: 0, end: file.byte_size - 1 };
      const bytes = await documents.read(file.id, start, end);
      if (range)
        c.header("Content-Range", `bytes ${start}-${end}/${file.byte_size}`);
      return c.body(new Uint8Array(bytes), range ? 206 : 200);
    });
  }

  if (requestSuggestions) {
    app.post("/api/sites/:siteId/requests/:id/suggestion", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const { siteId, id } = c.req.param();
      if (!UUID.test(siteId) || !UUID.test(id))
        return c.json({ error: "not_found" }, 404);
      const result = await requestSuggestions.read(
        who.identity.person_id,
        siteId.toLowerCase(),
        id.toLowerCase(),
      );
      if ("error" in result)
        return c.json(result, result.error === "role_refused" ? 403 : 404);
      return c.json(result);
    });
  }

  const weekPathRequest = async (c: Context) => {
    const who = await identify(c);
    if (!who.ok) return { answer: deny(c, who.error, 401) };
    const { siteId, weekStart } = c.req.param();
    if (!siteId || !UUID.test(siteId))
      return { answer: c.json({ error: "not_found" }, 404) };
    if (!isWeekStart(weekStart))
      return { answer: c.json({ error: "bad_request" }, 400) };
    return {
      personId: who.identity.person_id,
      siteId: siteId.toLowerCase(),
      weekStart,
    };
  };

  if (weekPms) {
    app.get("/api/sites/:siteId/weeks/:weekStart/pms", async (c) => {
      const req = await weekPathRequest(c);
      if ("answer" in req) return req.answer;
      const result = await weekPms.weekPms(
        req.personId,
        req.siteId,
        req.weekStart,
      );
      return "error" in result ? c.json(result, 404) : c.json(result);
    });
  }

  if (weekConflicts) {
    app.get("/api/sites/:siteId/weeks/:weekStart/conflicts", async (c) => {
      const req = await weekPathRequest(c);
      if ("answer" in req) return req.answer;
      const result = await weekConflicts.conflicts(
        req.personId,
        req.siteId,
        req.weekStart,
      );
      return "error" in result ? c.json(result, 404) : c.json(result);
    });
  }

  if (readyAlternatives) {
    app.get(
      "/api/sites/:siteId/weeks/:weekStart/ready-alternatives",
      async (c) => {
        const req = await weekPathRequest(c);
        if ("answer" in req) return req.answer;
        const opening = readOpening(c.req.query(), req.weekStart);
        if (!opening) return c.json({ error: "bad_request" }, 400);
        const result = await readyAlternatives.alternatives(
          req.personId,
          req.siteId,
          opening,
        );
        if (!("error" in result)) return c.json(result);
        return c.json(
          result,
          result.error === "opening_invalid"
            ? 409
            : result.error === "role_refused"
              ? 403
              : 404,
        );
      },
    );
  }

  const reportRoute =
    (run: (person: string, site: string, c: Context) => Promise<object>) =>
    async (c: Context) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const site = c.req.param("siteId") ?? "";
      if (!UUID.test(site)) return c.json({ error: "not_found" }, 404);
      const result = await run(who.identity.person_id, site.toLowerCase(), c);
      if ("error" in result)
        return c.json(
          result,
          result.error === "role_refused"
            ? 403
            : result.error === "not_found"
              ? 404
              : "review" in result ||
                  result.error === "records_changed" ||
                  result.error === "figures_changed"
                ? 409
                : 400,
        );
      return c.json(result);
    };

  if (backlog) {
    app.get(
      "/api/sites/:siteId/backlog",
      reportRoute((person, site, c) =>
        backlog.read(person, site, c.req.query("at")),
      ),
    );
    app.post(
      "/api/sites/:siteId/backlog/history",
      reportRoute(async (person, site, c) =>
        backlog.history(person, site, await readBody(c)),
      ),
    );
    app.get(
      "/api/sites/:siteId/backlog-limits",
      reportRoute((person, site) => backlog.limits(person, site)),
    );
    app.patch(
      "/api/sites/:siteId/backlog-limits",
      reportRoute(async (person, site, c) =>
        backlog.saveLimits(person, site, await readBody(c)),
      ),
    );
    app.get(
      "/api/sites/:siteId/backlog/change",
      reportRoute((person, site, c) =>
        backlog.change(person, site, c.req.query("from"), c.req.query("to")),
      ),
    );
    app.put(
      "/api/sites/:siteId/backlog/dismissal",
      reportRoute(async (person, site, c) =>
        backlog.dismiss(person, site, await readBody(c)),
      ),
    );
    app.put(
      "/api/sites/:siteId/backlog/insights",
      reportRoute(async (person, site, c) =>
        backlog.setInsights(person, site, await readBody(c)),
      ),
    );
    app.post(
      "/api/sites/:siteId/backlog/causes",
      reportRoute(async (person, site, c) =>
        backlog.causes(person, site, await readBody(c)),
      ),
    );
    app.post(
      "/api/sites/:siteId/backlog/follow-up",
      reportRoute(async (person, site, c) =>
        backlog.followUp(person, site, await readBody(c)),
      ),
    );
  }

  if (workMovement) {
    app.get(
      "/api/sites/:siteId/work-movement",
      reportRoute((person, site, c) =>
        workMovement.summary(person, site, c.req.query()),
      ),
    );
    app.get(
      "/api/sites/:siteId/work-movement/jobs",
      reportRoute((person, site, c) => {
        const { query, limit } = ownPage(c, "cursor");
        return workMovement.jobs(person, site, query, limit);
      }),
    );
    app.get(
      "/api/sites/:siteId/work-movement/moves",
      reportRoute((person, site, c) => {
        const { query, limit } = ownPage(c, "cursor");
        return workMovement.moves(person, site, query, limit);
      }),
    );
  }

  if (backlogViews) mountBacklogViewRoutes(gate.routes, backlogViews);
  if (pmComplianceViews)
    mountPmComplianceViewRoutes(gate.routes, pmComplianceViews);
  if (pmCoverage) mountPmCoverageRoutes(gate.routes, pmCoverage);
  if (repeatBreakdowns)
    mountRepeatBreakdownRoutes(gate.routes, repeatBreakdowns);
  if (reportOverviewViews)
    mountReportOverviewViewRoutes(gate.routes, reportOverviewViews);
  if (homePins) mountHomePinRoutes(gate.routes, homePins);
  if (homeReportPins) mountHomeReportPinRoutes(gate.routes, homeReportPins);
  if (homeFilters) mountHomeFilterRoutes(gate.routes, homeFilters);
  if (homeWidgets) mountHomeWidgetRoutes(gate.routes, homeWidgets);
  if (homeLayouts) mountHomeLayoutRoutes(gate.routes, homeLayouts);
  if (homeDefaults) mountHomeDefaultRoutes(gate.routes, homeDefaults);
  if (automationRules)
    mountAutomationRuleRoutes(gate.routes, automationRules, ruleDrafts);
  if (workOrders)
    mountShortageRoutes(
      gate.routes,
      createShortagesService({ pool: access, purchasing }),
    );
  if (backlog && homePins && pmCompliance && reportRuns)
    mountMonitorRoutes(
      gate.routes,
      createMonitorService({
        pool: access,
        backlog,
        homePins,
        pmCompliance,
        reportRuns,
      }),
    );

  if (ask) {
    app.post(
      "/api/sites/:siteId/ask",
      reportRoute(async (person, site, c) =>
        ask.ask(person, site, await readBody(c)),
      ),
    );
  }

  if (imports) mountAttachmentRoutes(gate.routes.forbidAgents(), access);
  if (firstWeek) mountFirstWeekRoutes(gate.routes.forbidAgents(), firstWeek);
  if (firstWeekSuggestions)
    mountFirstWeekSuggestionRoute(
      gate.routes.forbidAgents(),
      firstWeekSuggestions,
    );
  if (imports)
    mountImportRoutes(gate.routes.forbidAgents(), imports, async (c) => {
      // The gate's cached permit predates the provider reply.
      const who = await authenticate(c, "passive");
      const { identity } = c.get("permit");
      if (
        who.ok &&
        who.identity.session_id === identity.session_id &&
        who.identity.person_id === identity.person_id
      )
        return null;
      // The gate queued a renewal on entry. A late refusal must leave any
      // newer browser session alone, including after a sign-in as the same person.
      c.header("Set-Cookie", undefined);
      return deny(c, who.ok ? { error: "signed_out" } : who.error, 401);
    });
  if (reportBuilder) mountReportBuilderRoutes(gate.routes, reportBuilder);
  if (reportDraftAsks) mountReportDraftAskRoutes(gate.routes, reportDraftAsks);
  if (reportFormulas) mountReportFormulaRoutes(gate.routes, reportFormulas);
  if (reportLibrary) mountReportLibraryRoutes(gate.routes, reportLibrary);
  if (reportOwnership) mountReportOwnershipRoutes(gate.routes, reportOwnership);
  if (reportRelationships)
    mountReportCombinationRoutes(gate.routes, reportRelationships);
  if (reportRuns) mountReportRunRoutes(gate.routes, reportRuns);
  if (chartInsights) mountChartInsightRoutes(gate.routes, chartInsights);
  mountApprovalRuleRoutes(
    gate.routes,
    createApprovalRulesService({ pool: access }),
  );
  if (workOrders)
    mountWorkOrderApprovalRoutes(gate.routes, {
      pool: access,
      decisions: createWorkOrderApprovalDecisionsService({ pool: access }),
      workOrders,
      briefs: approvalBriefs,
    });
  if (sitePerformance) {
    mountSitePerformanceRoutes(gate.routes, sitePerformance);
    mountSiteTargetRoutes(
      gate.routes,
      createSiteTargetsService({ pool: access }),
    );
  }
  if (reportHandovers) mountReportHandoverRoutes(gate.routes, reportHandovers);
  if (reportExports) mountReportExportRoutes(gate.routes, reportExports);
  if (fullExports)
    mountFullExportRoutes(
      gate.routes.forbidAgents(),
      access,
      fullExports,
      readBody,
    );
  if (reportSchedules) mountReportScheduleRoutes(gate.routes, reportSchedules);
  if (reportSharing) mountReportSharingRoutes(gate.routes, reportSharing);
  if (reportSnapshots) mountReportSnapshotRoutes(gate.routes, reportSnapshots);
  if (reportTrash) mountReportTrashRoutes(gate.routes, reportTrash);
  if (reportVersions) mountReportVersionRoutes(gate.routes, reportVersions);

  if (pmCompliance) {
    app.get(
      "/api/sites/:siteId/pm-compliance",
      reportRoute((person, site, c) =>
        pmCompliance.summary(person, site, c.req.query()),
      ),
    );
    app.get(
      "/api/sites/:siteId/pm-compliance/cycles",
      reportRoute((person, site, c) =>
        pmCompliance.cycles(person, site, c.req.query()),
      ),
    );
    app.get(
      "/api/sites/:siteId/pm-compliance/recovery",
      reportRoute((person, site) => pmCompliance.recovery(person, site)),
    );
    const planPath = "/api/sites/:siteId/weeks/:weekStart/recovery-plan";
    app.get(planPath, async (c) => {
      const req = await weekPathRequest(c);
      if ("answer" in req) return req.answer;
      const result = await pmCompliance.recoveryPlan(
        req.personId,
        req.siteId,
        req.weekStart,
      );
      return "error" in result ? c.json(result, 404) : c.json(result);
    });
    app.post(`${planPath}/confirm`, async (c) => {
      const req = await weekPathRequest(c);
      if ("answer" in req) return req.answer;
      const confirm = readRecoveryConfirm(await readBody(c));
      if (!confirm) return c.json({ error: "bad_request" }, 400);
      const result = await pmCompliance.confirmRecoveryPlan(
        req.personId,
        req.siteId,
        req.weekStart,
        confirm,
      );
      if (!("error" in result)) return c.json(result);
      if ("rows" in result || result.error === "reason_required")
        return c.json(result, 409);
      return c.json(result, result.error === "role_refused" ? 403 : 404);
    });
    app.post(
      "/api/sites/:siteId/pm-compliance/recovery/review",
      reportRoute(async (person, site, c) =>
        pmCompliance.reviewRecovery(person, site, await readBody(c)),
      ),
    );
    app.post(
      "/api/sites/:siteId/pm-compliance/recovery/confirm",
      reportRoute(async (person, site, c) =>
        pmCompliance.confirmRecovery(person, site, await readBody(c)),
      ),
    );
    app.put(
      "/api/sites/:siteId/pm-compliance-target",
      reportRoute(async (person, site, c) =>
        pmCompliance.saveTarget(person, site, await readBody(c)),
      ),
    );
  }

  if (weekDrafts) {
    const draftPath = "/api/sites/:siteId/weeks/:weekStart/draft";
    const draftError = (c: Context, error: "not_found" | "role_refused") =>
      c.json({ error }, error === "role_refused" ? 403 : 404);

    app.get(draftPath, async (c) => {
      const req = await weekPathRequest(c);
      if ("answer" in req) return req.answer;
      const result = await weekDrafts.available(req.personId, req.siteId);
      return "error" in result ? draftError(c, result.error) : c.json(result);
    });

    app.post(draftPath, async (c) => {
      const req = await weekPathRequest(c);
      if ("answer" in req) return req.answer;
      const result = await weekDrafts.draft(
        req.personId,
        req.siteId,
        req.weekStart,
      );
      return "error" in result ? draftError(c, result.error) : c.json(result);
    });

    app.post(`${draftPath}/confirm`, async (c) => {
      const req = await weekPathRequest(c);
      if ("answer" in req) return req.answer;
      const placements = readDraftConfirm(await readBody(c));
      if (!placements) return c.json({ error: "bad_request" }, 400);
      const result = await weekDrafts.confirm(
        req.personId,
        req.siteId,
        req.weekStart,
        placements,
      );
      if (!("error" in result)) return c.json(result);
      return result.error === "draft_invalid"
        ? c.json(result, 409)
        : draftError(c, result.error);
    });
  }

  // The sender's own refused changes on their request (#304): the token
  // names the request, the session must be its sender's. Knowing the link
  // is not enough, and nobody else learns that any exist.
  app.get("/api/public/requests/:token/refusals", async (c) => {
    const who = await identify(c, "passive");
    if (!who.ok) return deny(c, who.error, 401);
    const token = c.req.param("token");
    const found =
      requests && isRequestToken(token)
        ? await requests.refusals(who.identity.person_id, token)
        : null;
    return found ? c.json(found) : c.json({ error: "not_found" }, 404);
  });

  app.get("/api/requester/labels/:token", async (c) => {
    c.header("Cache-Control", "no-store");
    const who = await identify(c);
    if (!who.ok) return deny(c, who.error, 401);
    if (!requests) return c.json({ error: "not_found" }, 404);
    const ref = parseLabelToken(c.req.param("token"));
    if (!ref) return c.json({ outcome: "unknown" });
    return c.json(await requests.appLabel(who.identity.person_id, ref));
  });

  // A POST, so the words a person typed never land in a URL or its logs.
  app.post(
    "/api/requester/labels/:token/matches",
    requestBodyLimit,
    async (c) => {
      c.header("Cache-Control", "no-store");
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const ref = parseLabelToken(c.req.param("token"));
      if (!requests || !ref) return c.json({ error: "not_found" }, 404);
      const draft = parseMatchDraft(await readBody(c));
      if (!draft) return c.json({ error: "bad_request" }, 400);
      const result = await requests.matches(who.identity.person_id, ref, draft);
      return "error" in result
        ? c.json(result, 404)
        : c.json({ matches: result });
    },
  );

  app.post("/api/requester/requests", requestBodyLimit, async (c) => {
    c.header("Cache-Control", "no-store");
    const who = await identify(c);
    if (!who.ok) return deny(c, who.error, 401);
    if (!requests) return c.json({ error: "not_found" }, 404);
    const input = parseNewRequest(await readBody(c));
    if ("error" in input) return c.json(input, 400);
    const result = await requests.sendApp(
      who.identity.person_id,
      clientAddress(c, trustedProxy),
      input,
    );
    return "error" in result
      ? c.json(result, REQUEST_SEND_STATUS[result.error])
      : c.json(result, 201);
  });

  if (labour) {
    const labourError = (c: Context, error: LabourError) =>
      c.json(error, LABOUR_STATUS[error.error]);
    const labourRequest = async (c: Context, param: string) => {
      const who = await identify(c);
      if (!who.ok) return { answer: deny(c, who.error, 401) };
      const id = c.req.param(param);
      if (!id || !UUID.test(id))
        return { answer: labourError(c, { error: "not_found" }) };
      return { personId: who.identity.person_id, id: id.toLowerCase() };
    };

    app.get("/api/sites/:siteId/time-categories", async (c) => {
      const req = await labourRequest(c, "siteId");
      if ("answer" in req) return req.answer;
      const result = await labour.categories(req.personId, req.id);
      return "error" in result ? labourError(c, result) : c.json(result);
    });

    app.get("/api/sites/:siteId/labour", async (c) => {
      const req = await labourRequest(c, "siteId");
      if ("answer" in req) return req.answer;
      const result = await labour.site(req.personId, req.id);
      return "error" in result ? labourError(c, result) : c.json(result);
    });

    app.put("/api/sites/:siteId/labour", async (c) => {
      const req = await labourRequest(c, "siteId");
      if ("answer" in req) return req.answer;
      const input = parseLabourSettingInput(await readBody(c));
      if (!input) return c.json({ error: "bad_request" }, 400);
      const result = await labour.saveSetting(req.personId, req.id, input);
      return "error" in result ? labourError(c, result) : c.json(result);
    });

    app.post("/api/sites/:siteId/labour-rates", async (c) => {
      const req = await labourRequest(c, "siteId");
      if ("answer" in req) return req.answer;
      const input = parseLabourRateInput(await readBody(c));
      if (!input) return c.json({ error: "bad_request" }, 400);
      const result = await labour.setRate(req.personId, req.id, input);
      return "error" in result ? labourError(c, result) : c.json(result);
    });

    app.get("/api/work-orders/:id/labour", async (c) => {
      const req = await labourRequest(c, "id");
      if ("answer" in req) return req.answer;
      const result = await labour.workOrder(req.personId, req.id);
      return "error" in result ? labourError(c, result) : c.json(result);
    });

    app.get("/api/work-orders/:id/cost", async (c) => {
      const req = await labourRequest(c, "id");
      if ("answer" in req) return req.answer;
      const result = await labour.cost(req.personId, req.id);
      return "error" in result ? labourError(c, result) : c.json(result);
    });

    app.get("/api/sites/:siteId/time-sheet", async (c) => {
      const req = await labourRequest(c, "siteId");
      if ("answer" in req) return req.answer;
      const query = parseTimeSheetQuery(c.req.query());
      if (!query) return c.json({ error: "bad_request" }, 400);
      const result = await labour.timeSheetCsv(req.personId, req.id, query);
      if (typeof result !== "string") return labourError(c, result);
      c.header("Content-Type", "text/csv; charset=utf-8");
      c.header(
        "Content-Disposition",
        `attachment; filename="hum-time-sheet-${query.from}-${query.to}.csv"`,
      );
      c.header("Cache-Control", "no-store");
      return c.body(result, 200);
    });

    app.get("/api/sites/:siteId/time-sheet/people", async (c) => {
      const req = await labourRequest(c, "siteId");
      if ("answer" in req) return req.answer;
      const period = parseCostPeriod(c.req.query());
      if (!period) return c.json({ error: "bad_request" }, 400);
      const result = await labour.timeSheetPeople(req.personId, req.id, period);
      return "error" in result ? labourError(c, result) : c.json(result);
    });

    app.post("/api/work-order-time/:id/category", async (c) => {
      const req = await labourRequest(c, "id");
      if ("answer" in req) return req.answer;
      const input = parseCategoryCorrection(await readBody(c));
      if (!input) return c.json({ error: "bad_request" }, 400);
      if ("error" in input) return c.json(input, 400);
      const result = await labour.correct(req.personId, req.id, input);
      return "error" in result ? labourError(c, result) : c.json(result);
    });

    // Other cost (#416, rules 5 and 6).
    app.get("/api/sites/:siteId/other-cost-categories", async (c) => {
      const req = await labourRequest(c, "siteId");
      if ("answer" in req) return req.answer;
      const result = await labour.otherCostCategories(req.personId, req.id);
      return "error" in result ? labourError(c, result) : c.json(result);
    });

    app.put("/api/sites/:siteId/other-cost-categories", async (c) => {
      const req = await labourRequest(c, "siteId");
      if ("answer" in req) return req.answer;
      const input = parseOtherCostCategoriesInput(await readBody(c));
      if (!input) return c.json({ error: "bad_request" }, 400);
      const result = await labour.saveOtherCostCategories(
        req.personId,
        req.id,
        input,
      );
      return "error" in result ? labourError(c, result) : c.json(result);
    });

    app.get("/api/work-orders/:id/other-costs", async (c) => {
      const req = await labourRequest(c, "id");
      if ("answer" in req) return req.answer;
      const result = await labour.otherCosts(req.personId, req.id);
      return "error" in result ? labourError(c, result) : c.json(result);
    });

    app.post("/api/work-orders/:id/other-costs", async (c) => {
      const req = await labourRequest(c, "id");
      if ("answer" in req) return req.answer;
      const body = await readBody(c);
      const { id, ...rest } = isObject(body) ? body : {};
      const input = parseOtherCostInput(rest);
      if (typeof id !== "string" || !UUID.test(id) || !input)
        return c.json({ error: "bad_request" }, 400);
      if ("error" in input) return c.json(input, 400);
      const result = await labour.addOtherCost(req.personId, req.id, {
        ...input,
        id: id.toLowerCase(),
      });
      return "error" in result ? labourError(c, result) : c.json(result, 201);
    });

    app.post("/api/other-costs/:id/correct", async (c) => {
      const req = await labourRequest(c, "id");
      if ("answer" in req) return req.answer;
      const input = parseOtherCostCorrection(await readBody(c));
      if (!input) return c.json({ error: "bad_request" }, 400);
      if ("error" in input) return c.json(input, 400);
      const result = await labour.correctOtherCost(req.personId, req.id, input);
      return "error" in result ? labourError(c, result) : c.json(result);
    });

    app.get("/api/assets/:id/cost", async (c) => {
      const req = await labourRequest(c, "id");
      if ("answer" in req) return req.answer;
      const period = parseCostPeriod(c.req.query());
      if (!period) return c.json({ error: "bad_request" }, 400);
      const result = await labour.assetCost(req.personId, req.id, period);
      return "error" in result ? labourError(c, result) : c.json(result);
    });

    app.get("/api/assets/:id/cost/lines", async (c) => {
      const req = await labourRequest(c, "id");
      if ("answer" in req) return req.answer;
      const period = parseCostPeriod(c.req.query());
      // A key gets every group, as pages are cut from the whole answer.
      const key = agentCallers.has(c.req.raw);
      const { cursor, ...filters } = c.req.query();
      const query = parseCostLinesQuery(key ? filters : { ...filters, cursor });
      if (!period || !query) return c.json({ error: "bad_request" }, 400);
      const result = await labour.assetCostLines(
        req.personId,
        req.id,
        period,
        query,
        key ? Number.POSITIVE_INFINITY : undefined,
      );
      return "error" in result ? labourError(c, result) : c.json(result);
    });

    app.get("/api/locations/:id/cost", async (c) => {
      const req = await labourRequest(c, "id");
      if ("answer" in req) return req.answer;
      const period = parseCostPeriod(c.req.query());
      if (!period) return c.json({ error: "bad_request" }, 400);
      const result = await labour.locationCost(req.personId, req.id, period);
      return "error" in result ? labourError(c, result) : c.json(result);
    });
  }

  if (timeSheetExports) {
    const exportError = (c: Context, error: TimeSheetExportError) =>
      c.json(error, TIME_SHEET_EXPORT_STATUS[error.error]);
    const exportRequest = async (c: Context) => {
      c.header("Cache-Control", "no-store");
      const who = await identify(c);
      if (!who.ok) return { answer: deny(c, who.error, 401) };
      const siteId = c.req.param("siteId");
      if (!siteId || !UUID.test(siteId))
        return { answer: exportError(c, { error: "not_found" }) };
      return { personId: who.identity.person_id, siteId: siteId.toLowerCase() };
    };

    app.post("/api/sites/:siteId/time-sheet/exports", async (c) => {
      const req = await exportRequest(c);
      if ("answer" in req) return req.answer;
      const press = parseTimeSheetPress(await readBody(c));
      if (!press) return c.json({ error: "bad_request" }, 400);
      const result = await timeSheetExports.press(
        req.personId,
        req.siteId,
        press,
      );
      if ("error" in result) return exportError(c, result);
      return c.json(result, result.decision === "accepted" ? 202 : 409);
    });

    app.get("/api/sites/:siteId/time-sheet/exports", async (c) => {
      const req = await exportRequest(c);
      if ("answer" in req) return req.answer;
      const result = await timeSheetExports.latest(req.personId, req.siteId);
      return "error" in result ? exportError(c, result) : c.json(result.record);
    });

    app.get("/api/sites/:siteId/time-sheet/exports/:pressId", async (c) => {
      const req = await exportRequest(c);
      if ("answer" in req) return req.answer;
      const pressId = c.req.param("pressId");
      if (!UUID.test(pressId)) return exportError(c, { error: "not_found" });
      const result = await timeSheetExports.download(
        req.personId,
        req.siteId,
        pressId.toLowerCase(),
      );
      if ("error" in result) return exportError(c, result);
      c.header("Content-Type", "text/csv; charset=utf-8");
      c.header(
        "Content-Disposition",
        `attachment; filename="hum-time-sheet-${result.from}-${result.to}.csv"`,
      );
      return c.body(result.csv, 200);
    });
  }

  if (requests) {
    const requestsError = (c: Context, error: RequestsError) =>
      c.json(error, REQUESTS_STATUS[error.error]);
    const photoError = (c: Context, error: MediaError) =>
      c.json(error, MEDIA_STATUS[error.error]);

    /** The signed-in person on a public route, or null: a stale session is just no session. */
    const caller = async (c: Context): Promise<string | null> => {
      if (!credential(c)) return null;
      const who = await identify(c);
      return who.ok ? who.identity.person_id : null;
    };

    /** A request token and photo id from the path, or the not-found answer. */
    const photoRequest = (c: Context) => {
      const token = c.req.param("token") ?? "";
      const id = c.req.param("id") ?? "";
      if (!isRequestToken(token) || !UUID.test(id)) return null;
      return { token, id: id.toLowerCase() };
    };

    // The public routes name records only by a label or request token, and
    // a token Hum doesn't hold answers the same as a malformed one.
    app.use("/api/public/*", async (c, next) => {
      c.header("Cache-Control", "no-store");
      c.header("Referrer-Policy", "no-referrer");
      await next();
    });

    app.get("/api/public/labels/:token", async (c) => {
      requesterDevice(c);
      const ref = parseLabelToken(c.req.param("token"));
      if (!ref) return c.json({ outcome: "unknown" });
      return c.json(await requests.label(await caller(c), ref));
    });

    app.get("/api/public/labels/:token/photo", async (c) => {
      const ref = parseLabelToken(c.req.param("token"));
      const size = pictureSizeOf(c.req.query("size"));
      const photo =
        ref && size && (await requests.labelPhoto(await caller(c), ref));
      const picture =
        size && photo && (await pictureOf(photo.file, photo.bytes, size));
      return picture
        ? photoAnswer(c, picture)
        : c.json({ error: "not_found" }, 404);
    });

    app.post("/api/public/requests", requestBodyLimit, async (c) => {
      const input = parseNewRequest(await readBody(c));
      if ("error" in input) return c.json(input, 400);
      const result = await requests.send(
        {
          personId: await caller(c),
          device: requesterDevice(c),
          address: clientAddress(c, trustedProxy),
        },
        input,
      );
      return "error" in result
        ? c.json(result, REQUEST_SEND_STATUS[result.error])
        : c.json(result, 201);
    });

    app.get("/api/public/requests/:token", async (c) => {
      const token = c.req.param("token");
      c.header("Cache-Control", "no-store");
      const found = isRequestToken(token) ? await requests.status(token) : null;
      return found ? c.json(found) : c.json({ error: "not_found" }, 404);
    });

    app.post("/api/public/requests/:token/stop-emails", async (c) => {
      const token = c.req.param("token");
      c.header("Cache-Control", "no-store");
      const state = isRequestToken(token)
        ? await requests.stopEmails(token)
        : null;
      return state
        ? c.json({ email_updates: state })
        : c.json({ error: "not_found" }, 404);
    });

    app.get("/api/public/requests/:token/photos/:id/parts", async (c) => {
      const req = photoRequest(c);
      if (!req) return photoError(c, { error: "not_found" });
      const result = await requests.photoParts(req.token, req.id);
      return "error" in result ? photoError(c, result) : c.json(result);
    });

    app.put(
      "/api/public/requests/:token/photos/:id/parts/:index",
      bodyLimit({
        maxSize: MAX_MEDIA_PART_BYTES,
        onError: (c) => c.json({ error: "part_size_wrong" }, 400),
      }),
      async (c) => {
        const req = photoRequest(c);
        if (!req) return photoError(c, { error: "not_found" });
        const index = c.req.param("index");
        const sha256 = c.req.header("x-hum-part-sha256") ?? "";
        if (!/^\d{1,9}$/.test(index) || !/^[0-9a-f]{64}$/.test(sha256))
          return photoError(c, { error: "bad_request" });
        const result = await requests.putPhotoPart(
          req.token,
          req.id,
          Number(index),
          new Uint8Array(await c.req.arrayBuffer()),
          sha256,
        );
        return "error" in result ? photoError(c, result) : c.json(result);
      },
    );

    app.get("/api/public/requests/:token/photos/:id/content", async (c) => {
      const req = photoRequest(c);
      if (!req) return photoError(c, { error: "not_found" });
      const file = await requests.photo(req.token, req.id);
      if ("error" in file) return photoError(c, file);
      c.header("Content-Type", file.mime_type);
      c.header("ETag", `"${file.digest}"`);
      const bytes = await requests.read(file.id, 0, file.byte_size - 1);
      return c.body(new Uint8Array(bytes), 200);
    });

    const readRequests = async (c: Context) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const siteId = c.req.param("siteId") ?? "";
      const id = c.req.param("id");
      if (!UUID.test(siteId) || (id !== undefined && !UUID.test(id)))
        return requestsError(c, { error: "not_found" });
      const result = await requests.list(
        who.identity.person_id,
        siteId.toLowerCase(),
        id,
      );
      if (id && !("error" in result))
        return result[0]
          ? c.json({ request: result[0] })
          : requestsError(c, { error: "not_found" });
      return "error" in result
        ? requestsError(c, result)
        : c.json({ requests: result });
    };
    app.get("/api/sites/:siteId/requests", readRequests);
    app.get("/api/sites/:siteId/requests/:id", readRequests);
    // A key's own way in (#1475); a person sends a request from `/api/requester/requests`.
    app.post("/api/sites/:siteId/requests", async (c) => {
      const caller = agentCallers.get(c.req.raw);
      if (!caller) return c.json({ error: "not_found" }, 404);
      const siteId = c.req.param("siteId");
      return propose(c, caller, (rest, why) => {
        if (!UUID.test(siteId)) return { error: "not_found" };
        const request = readProposedRequest(rest);
        return "error" in request
          ? request
          : {
              kind: "request_create",
              siteId: siteId.toLowerCase(),
              request,
              ...why,
            };
      });
    });

    app.get("/api/sites/:siteId/my-requests", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      c.header("Cache-Control", "no-store");
      const siteId = c.req.param("siteId");
      if (!UUID.test(siteId)) return requestsError(c, { error: "not_found" });
      const result = await requests.mine(
        who.identity.person_id,
        siteId.toLowerCase(),
      );
      return "error" in result ? requestsError(c, result) : c.json(result);
    });

    app.get("/api/sites/:siteId/my-requests/labels", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      c.header("Cache-Control", "no-store");
      const siteId = c.req.param("siteId");
      if (!UUID.test(siteId)) return requestsError(c, { error: "not_found" });
      const result = await requests.myLabels(
        who.identity.person_id,
        siteId.toLowerCase(),
      );
      return "error" in result
        ? requestsError(c, result)
        : c.json({ codes: result });
    });

    app.get("/api/sites/:siteId/requests/:id/email", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      c.header("Cache-Control", "no-store");
      const siteId = c.req.param("siteId");
      const id = c.req.param("id");
      if (!UUID.test(siteId) || !UUID.test(id))
        return requestsError(c, { error: "not_found" });
      const result = await requests.emailAddress(
        who.identity.person_id,
        siteId.toLowerCase(),
        id.toLowerCase(),
      );
      return "error" in result ? requestsError(c, result) : c.json(result);
    });

    app.get("/api/sites/:siteId/request-codes", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const siteId = c.req.param("siteId");
      if (!UUID.test(siteId)) return requestsError(c, { error: "not_found" });
      const result = await requests.codes(
        who.identity.person_id,
        siteId.toLowerCase(),
      );
      return "error" in result
        ? requestsError(c, result)
        : c.json({ codes: result });
    });

    // Triage (#168): a Planner's decision, online only on the web.
    app.post("/api/requests/:id/decision", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const id = c.req.param("id");
      if (!UUID.test(id)) return c.json({ error: "not_found" }, 404);
      const caller = agentCallers.get(c.req.raw);
      if (caller)
        return propose(c, caller, (rest, why) => {
          const triage = parseAgentTriageBody(rest);
          if (!triage) return { error: "bad_request" };
          return {
            kind: "triage",
            requestId: id.toLowerCase(),
            triage,
            ...why,
          };
        });
      const decision = parseTriageDecision(await readBody(c));
      if (!decision) return c.json({ error: "bad_request" }, 400);
      const result = await requests.decide(
        who.identity.person_id,
        id.toLowerCase(),
        decision,
      );
      if ("error" in result)
        return c.json(
          result,
          TRIAGE_STATUS[result.error as TriageError["error"]] ?? 404,
        );
      return c.json(result);
    });

    for (const kind of ["asset", "location"] as const)
      app.put(`/api/${kind}s/:id/requests-paused`, async (c) => {
        const who = await identify(c);
        if (!who.ok) return deny(c, who.error, 401);
        const id = c.req.param("id");
        if (!UUID.test(id)) return requestsError(c, { error: "not_found" });
        const body = await readBody(c);
        const paused = isObject(body) ? body.paused : undefined;
        if (typeof paused !== "boolean")
          return requestsError(c, { error: "bad_request" });
        const result = await requests.pause(
          who.identity.person_id,
          { kind, id: id.toLowerCase() },
          paused,
        );
        return "error" in result ? requestsError(c, result) : c.json(result);
      });
  }

  if (audit) {
    const auditError = (c: Context, error: AuditError) =>
      c.json(
        error.error === "export_running"
          ? { ...error, export: auditExportAs(error.export, readable(c)) }
          : error,
        AUDIT_STATUS[error.error],
      );
    const readable = (c: Context) =>
      readableAuditSources(c.req.header(AUDIT_SOURCES_HEADER));
    const auditFilter = (c: Context, asked: unknown) => {
      const filter = parseAuditFilter(asked);
      return filter && exactAuditFilter(filter, readable(c));
    };
    const csv = (c: Context, body: string) => {
      c.header("Content-Type", "text/csv; charset=utf-8");
      c.header("Content-Disposition", 'attachment; filename="hum-audit.csv"');
      c.header("Cache-Control", "no-store");
      return c.body(body, 200);
    };

    /** The signed-in person and a well-formed site id, or the answer to send. */
    const auditRequest = async (c: Context) => {
      const who = await identify(c);
      if (!who.ok) return { answer: deny(c, who.error, 401) };
      const siteId = c.req.param("siteId") ?? "";
      if (!UUID.test(siteId))
        return { answer: auditError(c, { error: "not_found" }) };
      return { personId: who.identity.person_id, siteId: siteId.toLowerCase() };
    };

    app.get("/api/sites/:siteId/audit", async (c) => {
      const req = await auditRequest(c);
      if ("answer" in req) return req.answer;
      c.header("Cache-Control", "no-store");
      const { query, limit } = ownPage(c, "cursor");
      const filter = auditFilter(c, query);
      if (!filter) return auditError(c, { error: "bad_request" });
      const result = await audit.page(
        req.personId,
        req.siteId,
        filter,
        limit,
        isAutomatic(c),
      );
      return "error" in result
        ? auditError(c, result)
        : c.json(auditPageAs(result, readable(c)));
    });

    app.post("/api/sites/:siteId/audit/exports", async (c) => {
      const req = await auditRequest(c);
      if ("answer" in req) return req.answer;
      const filter = auditFilter(c, (await readBody(c)) ?? {});
      if (!filter) return auditError(c, { error: "bad_request" });
      const result = await audit.startExport(
        req.personId,
        req.siteId,
        filter,
        agentCallers.get(c.req.raw)?.request,
        (job) => auditExportAs(job, readable(c)),
      );
      if ("error" in result) return auditError(c, result);
      return "csv" in result ? csv(c, result.csv) : c.json(result.job, 202);
    });

    app.get("/api/sites/:siteId/audit/exports", async (c) => {
      const req = await auditRequest(c);
      if ("answer" in req) return req.answer;
      c.header("Cache-Control", "no-store");
      const result = await audit.latestExport(req.personId, req.siteId);
      if (result !== null && "error" in result) return auditError(c, result);
      return c.json(result && auditExportAs(result, readable(c)));
    });

    app.get("/api/sites/:siteId/audit/exports/:id", async (c) => {
      const req = await auditRequest(c);
      if ("answer" in req) return req.answer;
      const id = c.req.param("id");
      if (!UUID.test(id)) return auditError(c, { error: "not_found" });
      const result = await audit.download(
        req.personId,
        req.siteId,
        id.toLowerCase(),
      );
      return "error" in result ? auditError(c, result) : csv(c, result.csv);
    });
  }

  if (labels) {
    const labelError = (c: Context, error: LabelError) =>
      c.json(error, LABEL_STATUS[error.error]);

    app.get("/api/labels/:token", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const ref = parseLabelToken(c.req.param("token"));
      if (!ref) return c.json({ outcome: "unknown" });
      return c.json(await labels.lookup(who.identity.person_id, ref));
    });

    app.post("/api/sites/:siteId/labels", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const siteId = c.req.param("siteId");
      if (!UUID.test(siteId)) return labelError(c, { error: "not_found" });
      const request = parseLabelPrintRequest(await readBody(c));
      if (!request) return labelError(c, { error: "bad_request" });
      const origin = c.req.header("origin") ?? "";
      const server =
        publicUrl ?? (ORIGIN.test(origin) ? origin : new URL(c.req.url).origin);
      const result = await labels.print(
        who.identity.person_id,
        siteId.toLowerCase(),
        request,
        server.replace(/\/+$/, ""),
        agentCallers.get(c.req.raw)?.request,
      );
      if ("error" in result) return labelError(c, result);
      return c.body(
        result.pdf as Uint8Array<ArrayBuffer>,
        200,
        labelHeaders(request, result),
      );
    });
  }

  if (notifications) {
    // The inbox (#413). Every signed-in person but a Requester has one
    // (Notifications rule 1); a Requester is answered 403.
    const answer = (c: Context, result: NotificationsError) =>
      c.json(result, result.error === "no_inbox" ? 403 : 400);

    // `site` keeps to the open site's rows and rows with no site; without
    // it the inbox spans every site.
    const siteOf = (value: unknown): string | null | false =>
      value === undefined
        ? null
        : typeof value === "string" && UUID.test(value)
          ? value.toLowerCase()
          : false;

    // Only an opened list or notification tells its reader of a rejection
    // (Approval rule 7), never a badge or a timer. It is the client's word.
    const opened = (c: Context, says: boolean) => says && !isAutomatic(c);

    app.get("/api/notifications", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      c.header("Cache-Control", "no-store");
      const filter = c.req.query("filter") ?? "all";
      const before = c.req.query("before") ?? null;
      const site = siteOf(c.req.query("site"));
      if (
        !(notificationFilters as readonly string[]).includes(filter) ||
        site === false
      )
        return c.json({ error: "bad_request" }, 400);
      const result = await notifications.list(
        who.identity.person_id,
        filter as NotificationFilter,
        before,
        site,
        { opened: opened(c, c.req.query("opened") === "1") },
      );
      return "error" in result ? answer(c, result) : c.json(result);
    });

    app.get("/api/notifications/waiting", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      c.header("Cache-Control", "no-store");
      const site = siteOf(c.req.query("site"));
      if (site === false) return c.json({ error: "bad_request" }, 400);
      const result = await notifications.waiting(
        who.identity.person_id,
        site,
        agentReads(c),
      );
      return "error" in result ? answer(c, result) : c.json(result);
    });

    // One notification, as its row in the list: an email's Open in Hum
    // button names it, and the web opens its record after sign-in (rule 8).
    app.get("/api/notifications/:id", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      c.header("Cache-Control", "no-store");
      const id = c.req.param("id");
      if (!UUID.test(id)) return c.json({ error: "not_found" }, 404);
      const result = await notifications.get(who.identity.person_id, id, {
        opened: opened(c, true),
      });
      if (result === null) return c.json({ error: "not_found" }, 404);
      return "error" in result ? answer(c, result) : c.json(result);
    });

    app.get("/api/notifications/:id/work-orders", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      c.header("Cache-Control", "no-store");
      const id = c.req.param("id");
      const site = siteOf(c.req.query("site"));
      const after = c.req.query("after") ?? null;
      if (!site || !UUID.test(id) || (after !== null && !UUID.test(after)))
        return c.json({ error: "bad_request" }, 400);
      const result = await notifications.upgradeOrders(
        who.identity.person_id,
        id,
        site,
        after,
      );
      if (!result) return c.json({ error: "not_found" }, 404);
      if ("error" in result) return answer(c, result);
      c.header("X-Hum-Orders-Version", result.version);
      return c.json(result.page);
    });

    app.post("/api/notifications/read", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      c.header("Cache-Control", "no-store");
      const body = await readBody(c);
      const ids = isObject(body) ? body.ids : undefined;
      const all = isObject(body) ? body.all : undefined;
      const site = siteOf(isObject(body) ? body.site : undefined);
      const which =
        site === false || (site !== null && all !== true)
          ? null
          : all === true && ids === undefined
            ? { all: true as const, site }
            : all === undefined &&
                Array.isArray(ids) &&
                ids.length > 0 &&
                ids.length <= 500 &&
                ids.every((id) => typeof id === "string")
              ? { ids: ids.map((id: string) => id.toLowerCase()) }
              : null;
      if (!which) return c.json({ error: "bad_request" }, 400);
      const result = await notifications.markRead(
        who.identity.person_id,
        which,
      );
      return "error" in result ? answer(c, result) : c.json(result);
    });
  }

  if (mailSetup) {
    const path = "/api/sites/:siteId/mail-service";
    const routes = [
      ["GET", path, mailSetup.read, false],
      ["GET", `${path}/waiting`, mailSetup.waiting, false],
      ["PUT", path, mailSetup.save, true],
      ["POST", `${path}/test`, mailSetup.test, true],
      ["DELETE", path, mailSetup.turnOff, false],
    ] as const;
    for (const [method, url, run, needsBody] of routes) {
      app.on(method, url, async (c) => {
        const who = await identify(c);
        if (!who.ok) return deny(c, who.error, 401);
        const siteId = c.req.param("siteId");
        if (!siteId || !UUID.test(siteId))
          return c.json({ error: "not_found" }, 404);
        c.header("Cache-Control", "no-store");
        const result = await run(
          who.identity.person_id,
          siteId.toLowerCase(),
          needsBody ? await readBody(c) : undefined,
        );
        if (!("error" in result)) return c.json(result);
        const status = {
          bad_request: 400,
          invalid_mail_settings: 400,
          not_allowed: 403,
          not_found: 404,
          mail_secret_unavailable: 503,
        } as const;
        return c.json(result, status[result.error]);
      });
    }
  }

  if (webhookSetup) mountWebhookRoutes(gate.routes, webhookSetup);
  if (fixedReadings)
    mountFixedReadingApprovals(gate.routes.forbidAgents(), fixedReadings);
  if (outsideWritePreview)
    mountOutsideWritePreview(gate.routes.forbidAgents(), outsideWritePreview);
  if (machineFeeds && machineIngest)
    mountMachineRoutes(gate.routes, {
      feeds: machineFeeds,
      ingest: machineIngest,
      callerOf: (c) => agentCallers.get(c.req.raw),
    });

  if (notificationSettings) {
    // Notification settings (#413, Notifications rules 4 and 5): a person's
    // own, and a site's defaults, which its Admin sets.
    const answer = (c: Context, result: NotificationSettingsError) =>
      c.json(
        result,
        result.error === "no_inbox" || result.error === "role_refused"
          ? 403
          : result.error === "not_found"
            ? 404
            : result.error === "notification_settings_changed"
              ? 409
              : 400,
      );
    const siteQuery = (c: Context): string | null | false => {
      const site = c.req.query("site");
      if (site === undefined) return null;
      return UUID.test(site) ? site.toLowerCase() : false;
    };

    app.get("/api/notification-settings", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      c.header("Cache-Control", "no-store");
      const site = siteQuery(c);
      if (site === false) return c.json({ error: "not_found" }, 404);
      const result = await notificationSettings.mine(
        who.identity.person_id,
        site,
      );
      return "error" in result ? answer(c, result) : c.json(result);
    });

    app.put("/api/notification-settings", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      c.header("Cache-Control", "no-store");
      const site = siteQuery(c);
      if (site === false) return c.json({ error: "not_found" }, 404);
      const input = parseMySettings(await readBody(c));
      if (!input) return c.json({ error: "bad_request" }, 400);
      const result = await notificationSettings.saveMine(
        who.identity.person_id,
        site,
        input,
      );
      return "error" in result ? answer(c, result) : c.json(result);
    });

    app.get("/api/sites/:siteId/notification-defaults", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const siteId = c.req.param("siteId");
      if (!UUID.test(siteId)) return c.json({ error: "not_found" }, 404);
      c.header("Cache-Control", "no-store");
      const result = await notificationSettings.siteDefaults(
        who.identity.person_id,
        siteId.toLowerCase(),
      );
      return "error" in result ? answer(c, result) : c.json(result);
    });

    app.put("/api/sites/:siteId/notification-defaults", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const siteId = c.req.param("siteId");
      if (!UUID.test(siteId)) return c.json({ error: "not_found" }, 404);
      c.header("Cache-Control", "no-store");
      const body = await readBody(c);
      const defaults = isObject(body)
        ? parseSiteNotificationDefaults(body.defaults)
        : null;
      if (
        !isObject(body) ||
        !isVersion(body.version) ||
        !defaults ||
        Object.keys(body).length !== 2
      )
        return c.json({ error: "bad_request" }, 400);
      const result = await notificationSettings.saveSiteDefaults(
        who.identity.person_id,
        siteId.toLowerCase(),
        { version: body.version, defaults },
      );
      return "error" in result ? answer(c, result) : c.json(result);
    });
  }

  if (deliveryLog) {
    const status = {
      bad_request: 400,
      forbidden: 403,
      not_found: 404,
    } as const;
    app.get("/api/sites/:siteId/delivery-log", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const siteId = c.req.param("siteId");
      if (!UUID.test(siteId)) return c.json({ error: "not_found" }, 404);
      c.header("Cache-Control", "no-store");
      const { query, limit } = ownPage(c, "before");
      const result = await deliveryLog.list(
        who.identity.person_id,
        siteId.toLowerCase(),
        query,
        limit,
      );
      return "error" in result
        ? c.json(result, status[result.error])
        : c.json(result);
    });

    app.get("/api/sites/:siteId/delivery-log/recipients", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const siteId = c.req.param("siteId");
      if (!UUID.test(siteId)) return c.json({ error: "not_found" }, 404);
      c.header("Cache-Control", "no-store");
      const result = await deliveryLog.recipients(
        who.identity.person_id,
        siteId.toLowerCase(),
        c.req.query("q") ?? "",
        agentCallers.has(c.req.raw) ? null : undefined,
      );
      return "error" in result
        ? c.json(result, status[result.error])
        : c.json(result);
    });
  }

  if (push) {
    // Push from a self-hosted Hum (#414, Notifications rule 10).
    const pushStatus = {
      no_inbox: 403,
      not_phone: 403,
      forbidden: 403,
      bad_request: 400,
      not_found: 404,
    } as const;
    const answer = (c: Context, result: PushError) =>
      c.json(result, pushStatus[result.error]);

    // A signed-in phone hands over its push token, and its sealed key.
    app.post("/api/push/device", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const body = await readBody(c);
      const platform = isObject(body) ? body.platform : undefined;
      const token = isObject(body) ? body.token : undefined;
      const sealedKey = isObject(body) ? (body.sealed_key ?? null) : undefined;
      if (
        !isObject(body) ||
        Object.keys(body).some(
          (k) => !["platform", "token", "sealed_key"].includes(k),
        ) ||
        (platform !== "ios" && platform !== "android") ||
        typeof token !== "string" ||
        (sealedKey !== null && typeof sealedKey !== "string")
      )
        return c.json({ error: "bad_request" }, 400);
      const result = await push.register(who.identity, {
        platform,
        token,
        sealed_key: sealedKey,
      });
      return "error" in result ? answer(c, result) : c.json(result);
    });

    app.delete("/api/push/device", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const result = await push.unregister(who.identity);
      return "error" in result ? answer(c, result) : c.json(result);
    });

    // The phone trades a wake's ID for its text, on its own session.
    app.get("/api/push/wakes/:wakeId", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      c.header("Cache-Control", "no-store");
      const result = await push.wake(who.identity, c.req.param("wakeId"));
      return "error" in result ? answer(c, result) : c.json(result);
    });

    app.get("/api/push/mode", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const result = await push.mode(who.identity.person_id);
      return "error" in result ? answer(c, result) : c.json(result);
    });

    app.put("/api/push/mode", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const body = await readBody(c);
      const mode = isObject(body) ? body.mode : undefined;
      if (
        !isObject(body) ||
        Object.keys(body).length !== 1 ||
        !isPushMode(mode)
      )
        return c.json({ error: "bad_request" }, 400);
      const result = await push.setMode(who.identity.person_id, mode);
      return "error" in result ? answer(c, result) : c.json(result);
    });

    // The delivery log (rule 11), for whoever picks the mode.
    app.get("/api/push/log", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      c.header("Cache-Control", "no-store");
      const { query, limit: size } = ownPage(c, "before");
      const limit = query.limit ?? String(PUSH_LOG_PAGE_SIZE);
      const personId = query.person_id ?? null;
      const status = query.status ?? null;
      if (
        !/^\d{1,3}$/.test(limit) ||
        Number(limit) < 1 ||
        Number(limit) > PUSH_LOG_PAGE_MAX ||
        (personId !== null && !UUID.test(personId)) ||
        (status !== null &&
          !(pushLogStatuses as readonly string[]).includes(status))
      )
        return c.json({ error: "bad_request" }, 400);
      const result = await push.log(who.identity.person_id, {
        before: query.before ?? null,
        limit: size ?? Number(limit),
        person_id: personId?.toLowerCase() ?? null,
        status: status as PushLogStatus | null,
      });
      return "error" in result ? answer(c, result) : c.json(result);
    });
  }

  if (conflicts)
    app.get("/api/sites/:siteId/conflicts", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const siteId = c.req.param("siteId");
      if (!UUID.test(siteId)) return c.json({ error: "not_found" }, 404);
      c.header("Cache-Control", "no-store");
      await sync.finalizeDue();
      const result = await conflicts.list(who.identity, siteId.toLowerCase());
      return "error" in result ? c.json(result, 404) : c.json(result);
    });

  if (conflicts)
    app.post("/api/conflicts/:id/undo-hold", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const id = c.req.param("id");
      if (!UUID.test(id)) return c.json({ error: "not_found" }, 404);
      const body = await readBody(c);
      const changeId = field(body, "change_id");
      const hold = isObject(body) ? body.hold : undefined;
      if (changeId === "" || typeof hold !== "boolean")
        return c.json({ error: "bad_request" }, 400);
      c.header("Cache-Control", "no-store");
      const args = [who.identity, id.toLowerCase(), changeId, hold] as const;
      let result = await conflicts.holdUndo(...args);
      // A late entry's decision holds its Undo time the same way (#77).
      if ("error" in result && result.error === "not_found")
        result = await sync.holdReviewUndo(...args);
      if (!("error" in result)) return c.json(result);
      return c.json(result, result.error === "not_found" ? 404 : 409);
    });

  if (nameplate) {
    const nameplateError = (c: Context, error: NameplateError) =>
      c.json(error, NAMEPLATE_STATUS[error.error]);

    const nameplateRequest = async (c: Context) => {
      const who = await identify(c);
      if (!who.ok) return { answer: deny(c, who.error, 401) };
      const siteId = c.req.param("siteId") ?? "";
      if (!UUID.test(siteId))
        return { answer: nameplateError(c, { error: "not_found" }) };
      return { personId: who.identity.person_id, siteId: siteId.toLowerCase() };
    };

    app.get("/api/sites/:siteId/nameplate-reads/availability", async (c) => {
      const req = await nameplateRequest(c);
      if ("answer" in req) return req.answer;
      c.header("Cache-Control", "no-store");
      const result = await nameplate.availability(req.personId, req.siteId);
      return "error" in result ? nameplateError(c, result) : c.json(result);
    });

    app.post(
      "/api/sites/:siteId/nameplate-reads",
      bodyLimit({
        // The photo's base64 and the JSON around it.
        maxSize: MAX_NAMEPLATE_PHOTO_CHARS + 1024,
        onError: (c) => nameplateError(c, { error: "photo_too_large" }),
      }),
      async (c) => {
        const req = await nameplateRequest(c);
        if ("answer" in req) return req.answer;
        const body = await readBody(c);
        if (!isObject(body) || Object.keys(body).length !== 1)
          return nameplateError(c, { error: "bad_request" });
        let photo = body.photo;
        if ("flag_id" in body) {
          if (typeof body.flag_id !== "string" || !UUID.test(body.flag_id))
            return nameplateError(c, { error: "bad_request" });
          if (!flags) return nameplateError(c, { error: "not_found" });
          const found = await flags.nameplatePhoto(
            req.personId,
            req.siteId,
            body.flag_id,
          );
          if ("error" in found) return nameplateError(c, found);
          photo = found.photo;
        } else if (!("photo" in body)) {
          return nameplateError(c, { error: "bad_request" });
        }
        const result = await nameplate.read(req.personId, req.siteId, photo);
        c.header("Cache-Control", "no-store");
        return "error" in result
          ? nameplateError(c, result)
          : c.json(result, 201);
      },
    );
  }

  if (ai) {
    const aiAnswer = (c: Context, result: object | AiSettingsError) => {
      c.header("Cache-Control", "no-store");
      return "error" in result
        ? c.json(result, AI_STATUS[(result as AiSettingsError).error])
        : c.json(result);
    };

    const aiRequest = async (c: Context) => {
      const who = await identify(c);
      if (!who.ok) return { answer: deny(c, who.error, 401) };
      const siteId = c.req.param("siteId") ?? "";
      if (!UUID.test(siteId))
        return { answer: aiAnswer(c, { error: "not_found" }) };
      return { who: who.identity, siteId: siteId.toLowerCase() };
    };

    app.get("/api/sites/:siteId/ai", async (c) => {
      const req = await aiRequest(c);
      if ("answer" in req) return req.answer;
      return aiAnswer(c, await ai.view(req.who.person_id, req.siteId));
    });

    app.patch("/api/sites/:siteId/ai/features", async (c) => {
      const req = await aiRequest(c);
      if ("answer" in req) return req.answer;
      const body = await readBody(c);
      if (
        !isObject(body) ||
        Object.keys(body).length !== 2 ||
        !isAiFeature(body.feature) ||
        typeof body.on !== "boolean"
      )
        return aiAnswer(c, { error: "bad_request" });
      return aiAnswer(
        c,
        await ai.setFeature(
          req.who.person_id,
          req.siteId,
          body.feature,
          body.on,
        ),
      );
    });

    app.post("/api/sites/:siteId/ai/provider", async (c) => {
      const req = await aiRequest(c);
      if ("answer" in req) return req.answer;
      const request = readAiProvider(await readBody(c));
      if ("error" in request) return aiAnswer(c, request);
      const web = req.who.client === "web" && bearer(c) === undefined;
      return aiAnswer(
        c,
        await ai.setProvider(req.who.person_id, req.siteId, web, request),
      );
    });
  }

  const syncRoute = <T>(
    parse: (body: unknown) => T,
    run: (who: Identity, request: T) => Promise<unknown>,
  ) =>
    async function handle(c: Context) {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      try {
        return c.json(await run(who.identity, parse(await c.req.json())));
      } catch (err) {
        if (err instanceof CursorRefused)
          return c.json({ error: "cursor_refused", sites: err.sites }, 400);
        if (err instanceof PhoneUpdateRequired)
          return c.json({ error: "phone_update_required" }, 409);
        if (err instanceof AccessEnded)
          return deny(c, { error: "signed_out" }, 401);
        if (err instanceof ProtocolError || err instanceof SyntaxError)
          return c.json({ error: err.message }, 400);
        throw err;
      }
    };

  app.post(
    "/api/sync/push",
    syncRoute(
      parsePushRequest,
      async (who, { changes }): Promise<PushResponse> => ({
        receipts: await sync.push(who, changes),
      }),
    ),
  );
  // A guest whose access Hum ended keeps their queued assigned work in the
  // review queue (#177, Roles rule 8). The route gate takes the ended
  // session's token for this route alone (`kind: "endedGuest"`): it reads
  // nothing and writes only late entries.
  app.post("/api/sync/ended-guest", async (c) => {
    const permit: Permit | undefined = c.get("permit");
    if (!permit?.guestSite) return deny(c, { error: "signed_out" }, 401);
    const who = { ...permit.identity, site_id: permit.guestSite };
    try {
      const { changes } = parsePushRequest(await c.req.json());
      const response: PushResponse = {
        receipts: await sync.pushEndedGuest(who, changes),
      };
      return c.json(response);
    } catch (err) {
      if (err instanceof ProtocolError || err instanceof SyntaxError)
        return c.json({ error: err.message }, 400);
      throw err;
    }
  });
  app.post(
    "/api/sync/pull",
    syncRoute(
      parsePullRequest,
      (who, request): Promise<PullResponse> => sync.pull(who, request),
    ),
  );

  // Register opening-balances routes before `/api/sites/:siteId/parts/:id`
  // so `opening-balances` is never matched as a part `:id`.
  if (openingBalances) {
    const OB_STATUS: Record<OpeningBalanceError["error"], 400 | 403 | 404> = {
      bad_request: 400,
      role_refused: 403,
      not_found: 404,
    };
    const obError = (c: Context, error: OpeningBalanceError) =>
      c.json(error, OB_STATUS[error.error]);

    app.get("/api/sites/:siteId/parts/opening-balances", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const siteId = c.req.param("siteId");
      if (!UUID.test(siteId)) return obError(c, { error: "not_found" });
      const partId = c.req.query("part_id") ?? undefined;
      const res = await openingBalances.list(
        who.identity.person_id,
        siteId.toLowerCase(),
        partId ? { partId } : {},
      );
      return "error" in res ? obError(c, res) : c.json(res);
    });

    app.post("/api/sites/:siteId/parts/opening-balances", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const siteId = c.req.param("siteId");
      if (!UUID.test(siteId)) return obError(c, { error: "not_found" });
      const body = (await readBody(c)) as Record<string, unknown> | null;
      if (!body || !Array.isArray(body.rows)) {
        return obError(c, {
          error: "bad_request",
          field: "rows",
          problem: "required",
        });
      }
      const input: OpeningBalanceBatchInput = {
        rows: body.rows as OpeningBalanceBatchInput["rows"],
        ...(body.source !== undefined
          ? { source: body.source as OpeningBalanceBatchInput["source"] }
          : {}),
      };
      const res = await openingBalances.postBatch(
        who.identity.person_id,
        siteId.toLowerCase(),
        input,
      );
      return "error" in res ? obError(c, res) : c.json(res, 200);
    });
  }

  if (partMovements) registerPartMovementRoutes(gate.routes, partMovements);

  if (serialSpareInspection)
    registerSerialSpareInspectionRoutes(gate.routes, serialSpareInspection);

  if (parts) {
    const PARTS_STATUS: Record<PartsError["error"], 400 | 403 | 404 | 409> = {
      bad_request: 400,
      code_invalid: 400,
      part_not_shared: 400,
      role_refused: 403,
      not_found: 404,
      code_taken: 409,
      duplicate_name: 409,
      already_placed: 409,
      already_linked: 409,
      asset_retired: 409,
      version_changed: 409,
    };
    const partsError = (c: Context, error: PartsError) =>
      c.json(error, PARTS_STATUS[error.error]);
    const optStr = (v: unknown): string | null | undefined =>
      v === undefined
        ? undefined
        : v === null
          ? null
          : typeof v === "string"
            ? v
            : undefined;

    app.get("/api/sites/:siteId/storerooms", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const siteId = c.req.param("siteId");
      if (!UUID.test(siteId)) return partsError(c, { error: "not_found" });
      const res = await parts.listStorerooms(
        who.identity.person_id,
        siteId.toLowerCase(),
      );
      return "error" in res ? partsError(c, res) : c.json(res);
    });

    app.post("/api/sites/:siteId/storerooms", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const siteId = c.req.param("siteId");
      if (!UUID.test(siteId)) return partsError(c, { error: "not_found" });
      const body = (await readBody(c)) as Record<string, unknown> | null;
      if (!body || typeof body.name !== "string")
        return partsError(c, {
          error: "bad_request",
          field: "name",
          problem: "required",
        });
      const input: NewStoreroomInput = {
        name: body.name,
        description: optStr(body.description),
      };
      const res = await parts.createStoreroom(
        who.identity.person_id,
        siteId.toLowerCase(),
        input,
      );
      return "error" in res ? partsError(c, res) : c.json(res, 201);
    });

    app.post("/api/sites/:siteId/storerooms/:storeroomId/bins", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const siteId = c.req.param("siteId");
      const storeroomId = c.req.param("storeroomId");
      if (!UUID.test(siteId) || !UUID.test(storeroomId))
        return partsError(c, { error: "not_found" });
      const body = (await readBody(c)) as Record<string, unknown> | null;
      if (!body || typeof body.name !== "string")
        return partsError(c, {
          error: "bad_request",
          field: "name",
          problem: "required",
        });
      const input: NewBinInput = { name: body.name };
      const res = await parts.createBin(
        who.identity.person_id,
        siteId.toLowerCase(),
        storeroomId.toLowerCase(),
        input,
      );
      return "error" in res ? partsError(c, res) : c.json(res, 201);
    });

    app.patch(
      "/api/sites/:siteId/storeroom-bins/:binId/count-priority",
      async (c) => {
        const who = await identify(c);
        if (!who.ok) return deny(c, who.error, 401);
        const { siteId, binId } = c.req.param();
        if (!UUID.test(siteId) || !UUID.test(binId))
          return partsError(c, { error: "not_found" });
        const body = (await readBody(c)) as Record<string, unknown> | null;
        if (typeof body?.priority !== "boolean")
          return partsError(c, {
            error: "bad_request",
            field: "priority",
            problem: "invalid",
          });
        const res = await parts.setBinCountPriority(
          who.identity.person_id,
          siteId.toLowerCase(),
          binId.toLowerCase(),
          body.priority,
        );
        return "error" in res ? partsError(c, res) : c.json(res);
      },
    );

    app.patch("/api/sites/:siteId/count-approval-threshold", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const siteId = c.req.param("siteId");
      if (!UUID.test(siteId)) return partsError(c, { error: "not_found" });
      const body = (await readBody(c)) as Record<string, unknown> | null;
      const threshold = body?.threshold;
      if (threshold !== null && typeof threshold !== "string")
        return partsError(c, {
          error: "bad_request",
          field: "threshold",
          problem: "invalid",
        });
      const res = await parts.setCountApprovalThreshold(
        who.identity.person_id,
        siteId.toLowerCase(),
        threshold,
      );
      return "error" in res ? partsError(c, res) : c.json(res);
    });

    app.post("/api/sites/:siteId/part-bins/:binId/counts", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const { siteId, binId } = c.req.param();
      if (!UUID.test(siteId) || !UUID.test(binId))
        return partsError(c, { error: "not_found" });
      const body = (await readBody(c)) as Record<string, unknown> | null;
      if (
        !body ||
        typeof body.id !== "string" ||
        !UUID.test(body.id) ||
        typeof body.counted_at !== "string" ||
        typeof body.balance_version !== "number" ||
        typeof body.quantity !== "string" ||
        !/^(?:0|[1-9][0-9]{0,10})(?:\.[0-9]{1,3})?$/.test(body.quantity) ||
        typeof body.reason !== "string"
      )
        return partsError(c, { error: "bad_request" });
      const [whole, fraction = ""] = body.quantity.split(".");
      const result = await parts.submitBinCount(
        who.identity.person_id,
        siteId.toLowerCase(),
        {
          id: body.id.toLowerCase(),
          bin: binId.toLowerCase(),
          countedAt: new Date(body.counted_at),
          balanceVersion: body.balance_version,
          quantity: BigInt(whole + fraction.padEnd(3, "0")),
          reason: body.reason,
        },
        who.identity.device_id,
      );
      if ("error" in result && result.error !== undefined) {
        if (
          result.error === "id_taken" ||
          result.error === "serial_count_required"
        )
          return c.json(result, 409);
        return partsError(c, { error: result.error });
      }
      if (result.outcome === "awaiting_approval")
        return c.json(
          {
            outcome: result.outcome,
            id: result.id,
            review_id: result.reviewId,
          },
          202,
        );
      if (result.outcome !== "posted")
        return c.json({ outcome: result.outcome }, 409);
      return c.json({ outcome: "posted", id: result.count.id });
    });

    app.get("/api/sites/:siteId/parts", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const siteId = c.req.param("siteId");
      if (!UUID.test(siteId)) return partsError(c, { error: "not_found" });
      const q = c.req.query("q");
      const res = await parts.listParts(
        who.identity.person_id,
        siteId.toLowerCase(),
        q,
      );
      return "error" in res ? partsError(c, res) : c.json(res);
    });

    app.post("/api/sites/:siteId/parts", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const siteId = c.req.param("siteId");
      if (!UUID.test(siteId)) return partsError(c, { error: "not_found" });
      const body = (await readBody(c)) as Record<string, unknown> | null;
      if (
        !body ||
        typeof body.name !== "string" ||
        typeof body.stock_unit !== "string"
      )
        return partsError(c, { error: "bad_request" });
      const scope =
        body.scope === undefined
          ? "local"
          : body.scope === "local" || body.scope === "shared"
            ? body.scope
            : null;
      if (!scope)
        return partsError(c, {
          error: "bad_request",
          field: "scope",
          problem: "invalid",
        });
      const input: NewPartInput = {
        scope,
        name: body.name,
        stock_unit: body.stock_unit,
        description: optStr(body.description),
        manufacturer: optStr(body.manufacturer),
        manufacturer_part_number: optStr(body.manufacturer_part_number),
      };
      const res = await parts.createPart(
        who.identity.person_id,
        siteId.toLowerCase(),
        input,
      );
      return "error" in res ? partsError(c, res) : c.json(res, 201);
    });

    app.get("/api/sites/:siteId/parts/:id", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const siteId = c.req.param("siteId");
      const partId = c.req.param("id");
      if (!UUID.test(siteId) || !UUID.test(partId))
        return partsError(c, { error: "not_found" });
      const res = await parts.detail(
        who.identity.person_id,
        siteId.toLowerCase(),
        partId.toLowerCase(),
      );
      return "error" in res ? partsError(c, res) : c.json(res);
    });

    app.get("/api/sites/:siteId/stock-alerts/:alertId", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const { siteId, alertId } = c.req.param();
      if (!UUID.test(siteId) || !UUID.test(alertId))
        return partsError(c, { error: "not_found" });
      const result = await (purchasing ?? parts).replenishment(
        who.identity.person_id,
        siteId.toLowerCase(),
        alertId.toLowerCase(),
      );
      return "error" in result
        ? partsError(c, { error: "not_found" })
        : c.json(result);
    });

    app.patch("/api/sites/:siteId/parts/:id", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const siteId = c.req.param("siteId");
      const partId = c.req.param("id");
      if (!UUID.test(siteId) || !UUID.test(partId))
        return partsError(c, { error: "not_found" });
      const body = (await readBody(c)) as Record<string, unknown> | null;
      if (!body) return partsError(c, { error: "bad_request" });
      const input: UpdatePartInput = {
        ...(typeof body.name === "string" ? { name: body.name } : {}),
        ...(typeof body.stock_unit === "string"
          ? { stock_unit: body.stock_unit }
          : {}),
        ...(body.description !== undefined
          ? { description: optStr(body.description) }
          : {}),
        ...(body.manufacturer !== undefined
          ? { manufacturer: optStr(body.manufacturer) }
          : {}),
        ...(body.manufacturer_part_number !== undefined
          ? {
              manufacturer_part_number: optStr(body.manufacturer_part_number),
            }
          : {}),
        ...(typeof body.code === "string" ? { code: body.code } : {}),
      };
      const res = await parts.updatePart(
        who.identity.person_id,
        siteId.toLowerCase(),
        partId.toLowerCase(),
        input,
      );
      return "error" in res ? partsError(c, res) : c.json(res);
    });

    app.put(
      "/api/sites/:siteId/parts/:id/storerooms/:storeroomId/stock-targets",
      async (c) => {
        const who = await identify(c);
        if (!who.ok) return deny(c, who.error, 401);
        const { siteId, id, storeroomId } = c.req.param();
        if (!UUID.test(siteId) || !UUID.test(id) || !UUID.test(storeroomId))
          return partsError(c, { error: "not_found" });
        const body = (await readBody(c)) as Record<string, unknown> | null;
        if (!body) return partsError(c, { error: "bad_request" });
        const { minimum, maximum, version } = body;
        if (minimum !== null && typeof minimum !== "number")
          return partsError(c, {
            error: "bad_request",
            field: "minimum",
            problem: "invalid",
          });
        if (maximum !== null && typeof maximum !== "number")
          return partsError(c, {
            error: "bad_request",
            field: "maximum",
            problem: "invalid",
          });
        if (
          typeof version !== "number" ||
          !Number.isSafeInteger(version) ||
          version < 0
        )
          return partsError(c, {
            error: "bad_request",
            field: "version",
            problem: "invalid",
          });
        const result = await parts.updateStockTargets(
          who.identity.person_id,
          siteId.toLowerCase(),
          id.toLowerCase(),
          storeroomId.toLowerCase(),
          { minimum, maximum, version },
        );
        return "error" in result ? partsError(c, result) : c.json(result);
      },
    );

    app.post("/api/sites/:siteId/parts/:id/bins", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const siteId = c.req.param("siteId");
      const partId = c.req.param("id");
      if (!UUID.test(siteId) || !UUID.test(partId))
        return partsError(c, { error: "not_found" });
      const body = (await readBody(c)) as Record<string, unknown> | null;
      if (!body || typeof body.bin_id !== "string" || !UUID.test(body.bin_id))
        return partsError(c, {
          error: "bad_request",
          field: "bin_id",
          problem: "required",
        });
      const res = await parts.placePartInBin(
        who.identity.person_id,
        siteId.toLowerCase(),
        partId.toLowerCase(),
        body.bin_id.toLowerCase(),
      );
      return "error" in res ? partsError(c, res) : c.json(res, 201);
    });

    app.get("/api/sites/:siteId/assets/:assetId/parts", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const siteId = c.req.param("siteId");
      const assetId = c.req.param("assetId");
      if (!UUID.test(siteId) || !UUID.test(assetId))
        return partsError(c, { error: "not_found" });
      const res = await parts.listAssetParts(
        who.identity.person_id,
        siteId.toLowerCase(),
        assetId.toLowerCase(),
      );
      return "error" in res ? partsError(c, res) : c.json(res);
    });

    app.post("/api/sites/:siteId/assets/:assetId/parts", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const siteId = c.req.param("siteId");
      const assetId = c.req.param("assetId");
      if (!UUID.test(siteId) || !UUID.test(assetId))
        return partsError(c, { error: "not_found" });
      const body = (await readBody(c)) as Record<string, unknown> | null;
      if (!body || typeof body.part_id !== "string" || !UUID.test(body.part_id))
        return partsError(c, {
          error: "bad_request",
          field: "part_id",
          problem: "required",
        });
      const res = await parts.addAssetPart(
        who.identity.person_id,
        siteId.toLowerCase(),
        assetId.toLowerCase(),
        {
          part_id: body.part_id.toLowerCase(),
          notes: optStr(body.notes),
        },
      );
      return "error" in res ? partsError(c, res) : c.json(res, 201);
    });

    app.delete(
      "/api/sites/:siteId/assets/:assetId/parts/:partId",
      async (c) => {
        const who = await identify(c);
        if (!who.ok) return deny(c, who.error, 401);
        const siteId = c.req.param("siteId");
        const assetId = c.req.param("assetId");
        const partId = c.req.param("partId");
        if (!UUID.test(siteId) || !UUID.test(assetId) || !UUID.test(partId))
          return partsError(c, { error: "not_found" });
        const res = await parts.removeAssetPart(
          who.identity.person_id,
          siteId.toLowerCase(),
          assetId.toLowerCase(),
          partId.toLowerCase(),
        );
        return "error" in res ? partsError(c, res) : c.json(res);
      },
    );

    app.get("/api/sites/:siteId/asset-types/:assetTypeId/parts", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const siteId = c.req.param("siteId");
      const assetTypeId = c.req.param("assetTypeId");
      if (!UUID.test(siteId) || !UUID.test(assetTypeId))
        return partsError(c, { error: "not_found" });
      const res = await parts.listAssetTypeParts(
        who.identity.person_id,
        siteId.toLowerCase(),
        assetTypeId.toLowerCase(),
      );
      return "error" in res ? partsError(c, res) : c.json(res);
    });

    app.post("/api/sites/:siteId/asset-types/:assetTypeId/parts", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const siteId = c.req.param("siteId");
      const assetTypeId = c.req.param("assetTypeId");
      if (!UUID.test(siteId) || !UUID.test(assetTypeId))
        return partsError(c, { error: "not_found" });
      const body = (await readBody(c)) as Record<string, unknown> | null;
      if (!body || typeof body.part_id !== "string" || !UUID.test(body.part_id))
        return partsError(c, {
          error: "bad_request",
          field: "part_id",
          problem: "required",
        });
      const res = await parts.addAssetTypePart(
        who.identity.person_id,
        siteId.toLowerCase(),
        assetTypeId.toLowerCase(),
        {
          part_id: body.part_id.toLowerCase(),
          notes: optStr(body.notes),
        },
      );
      return "error" in res ? partsError(c, res) : c.json(res, 201);
    });

    app.delete(
      "/api/sites/:siteId/asset-types/:assetTypeId/parts/:partId",
      async (c) => {
        const who = await identify(c);
        if (!who.ok) return deny(c, who.error, 401);
        const siteId = c.req.param("siteId");
        const assetTypeId = c.req.param("assetTypeId");
        const partId = c.req.param("partId");
        if (!UUID.test(siteId) || !UUID.test(assetTypeId) || !UUID.test(partId))
          return partsError(c, { error: "not_found" });
        const res = await parts.removeAssetTypePart(
          who.identity.person_id,
          siteId.toLowerCase(),
          assetTypeId.toLowerCase(),
          partId.toLowerCase(),
        );
        return "error" in res ? partsError(c, res) : c.json(res);
      },
    );
  }

  if (partTransfers)
    mountPartTransferRoutes(gate.routes.forbidAgentWrites(), partTransfers);

  if (purchasing)
    mountPurchasingRoutes(gate.routes.forbidAgentWrites(), purchasing);

  if (vendors) {
    const VENDORS_STATUS = {
      bad_request: 400,
      role_refused: 403,
      not_found: 404,
      duplicate_name: 409,
      already_linked: 409,
    } as const;
    const vendorsError = (
      c: Context,
      error: {
        error: keyof typeof VENDORS_STATUS;
        field?: string;
        problem?: string;
      },
    ) => c.json(error, VENDORS_STATUS[error.error]);
    const optStr = (v: unknown): string | null | undefined =>
      v === undefined
        ? undefined
        : v === null
          ? null
          : typeof v === "string"
            ? v
            : undefined;
    const optPrice = (
      v: unknown,
    ): { ok: true; value: string | null | undefined } | { ok: false } => {
      if (v === undefined) return { ok: true, value: undefined };
      if (v === null) return { ok: true, value: null };
      if (typeof v === "string") return { ok: true, value: v };
      if (typeof v === "number" && Number.isFinite(v))
        return { ok: true, value: String(v) };
      return { ok: false };
    };
    const optInt = (
      v: unknown,
    ): { ok: true; value: number | null | undefined } | { ok: false } => {
      if (v === undefined) return { ok: true, value: undefined };
      if (v === null) return { ok: true, value: null };
      if (typeof v === "number" && Number.isInteger(v))
        return { ok: true, value: v };
      return { ok: false };
    };

    app.get("/api/sites/:siteId/vendors", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const siteId = c.req.param("siteId");
      if (!UUID.test(siteId)) return vendorsError(c, { error: "not_found" });
      const res = await vendors.listVendors(
        who.identity.person_id,
        siteId.toLowerCase(),
        c.req.query("q"),
      );
      return "error" in res ? vendorsError(c, res) : c.json(res);
    });

    app.post("/api/sites/:siteId/vendors", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const siteId = c.req.param("siteId");
      if (!UUID.test(siteId)) return vendorsError(c, { error: "not_found" });
      const body = (await readBody(c)) as Record<string, unknown> | null;
      if (!body || typeof body.name !== "string") {
        return vendorsError(c, {
          error: "bad_request",
          field: "name",
          problem: "required",
        });
      }
      const scope =
        body.scope === undefined
          ? "local"
          : body.scope === "local" || body.scope === "shared"
            ? body.scope
            : null;
      if (!scope) {
        return vendorsError(c, {
          error: "bad_request",
          field: "scope",
          problem: "invalid",
        });
      }
      const input: NewVendorInput = {
        scope,
        name: body.name,
        contact_name: optStr(body.contact_name),
        contact_email: optStr(body.contact_email),
        contact_phone: optStr(body.contact_phone),
        website: optStr(body.website),
        notes: optStr(body.notes),
      };
      const res = await vendors.createVendor(
        who.identity.person_id,
        siteId.toLowerCase(),
        input,
      );
      return "error" in res ? vendorsError(c, res) : c.json(res, 201);
    });

    app.get("/api/sites/:siteId/vendors/:id", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const siteId = c.req.param("siteId");
      const vendorId = c.req.param("id");
      if (!UUID.test(siteId) || !UUID.test(vendorId))
        return vendorsError(c, { error: "not_found" });
      const res = await vendors.detailVendor(
        who.identity.person_id,
        siteId.toLowerCase(),
        vendorId.toLowerCase(),
      );
      return "error" in res ? vendorsError(c, res) : c.json(res);
    });

    app.patch("/api/sites/:siteId/vendors/:id", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const siteId = c.req.param("siteId");
      const vendorId = c.req.param("id");
      if (!UUID.test(siteId) || !UUID.test(vendorId))
        return vendorsError(c, { error: "not_found" });
      const body = (await readBody(c)) as Record<string, unknown> | null;
      if (!body) return vendorsError(c, { error: "bad_request" });
      const input: UpdateVendorInput = {
        ...(typeof body.name === "string" ? { name: body.name } : {}),
        ...(body.contact_name !== undefined
          ? { contact_name: optStr(body.contact_name) }
          : {}),
        ...(body.contact_email !== undefined
          ? { contact_email: optStr(body.contact_email) }
          : {}),
        ...(body.contact_phone !== undefined
          ? { contact_phone: optStr(body.contact_phone) }
          : {}),
        ...(body.website !== undefined
          ? { website: optStr(body.website) }
          : {}),
        ...(body.notes !== undefined ? { notes: optStr(body.notes) } : {}),
      };
      const res = await vendors.updateVendor(
        who.identity.person_id,
        siteId.toLowerCase(),
        vendorId.toLowerCase(),
        input,
      );
      return "error" in res ? vendorsError(c, res) : c.json(res);
    });

    app.get("/api/sites/:siteId/parts/:id/vendors", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const siteId = c.req.param("siteId");
      const partId = c.req.param("id");
      if (!UUID.test(siteId) || !UUID.test(partId))
        return vendorsError(c, { error: "not_found" });
      const options: ListPartVendorsOptions = {};
      const orderDate = c.req.query("order_date");
      if (orderDate !== undefined) options.order_date = orderDate;
      const neededRaw = c.req.query("needed");
      if (neededRaw !== undefined) {
        if (!/^\d+$/.test(neededRaw)) {
          return vendorsError(c, {
            error: "bad_request",
            field: "needed",
            problem: "invalid",
          });
        }
        options.needed = Number(neededRaw);
      }
      const availableRaw = c.req.query("available");
      if (availableRaw !== undefined) {
        const n = Number(availableRaw);
        if (availableRaw.trim() === "" || !Number.isFinite(n)) {
          return vendorsError(c, {
            error: "bad_request",
            field: "available",
            problem: "invalid",
          });
        }
        options.available = n;
      }
      const maximumRaw = c.req.query("maximum");
      if (maximumRaw !== undefined) {
        const n = Number(maximumRaw);
        if (maximumRaw.trim() === "" || !Number.isFinite(n) || n < 0) {
          return vendorsError(c, {
            error: "bad_request",
            field: "maximum",
            problem: "invalid",
          });
        }
        options.maximum = n;
      }
      const res = await vendors.listPartVendors(
        who.identity.person_id,
        siteId.toLowerCase(),
        partId.toLowerCase(),
        options,
      );
      return "error" in res ? vendorsError(c, res) : c.json(res);
    });

    app.post("/api/sites/:siteId/parts/:id/vendors", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const siteId = c.req.param("siteId");
      const partId = c.req.param("id");
      if (!UUID.test(siteId) || !UUID.test(partId))
        return vendorsError(c, { error: "not_found" });
      const body = (await readBody(c)) as Record<string, unknown> | null;
      if (
        !body ||
        typeof body.vendor_id !== "string" ||
        !UUID.test(body.vendor_id)
      ) {
        return vendorsError(c, {
          error: "bad_request",
          field: "vendor_id",
          problem: "required",
        });
      }
      const packSize = optInt(body.pack_size);
      if (!packSize.ok || packSize.value === null) {
        return vendorsError(c, {
          error: "bad_request",
          field: "pack_size",
          problem: "invalid",
        });
      }
      const lastPrice = optPrice(body.last_price);
      if (!lastPrice.ok) {
        return vendorsError(c, {
          error: "bad_request",
          field: "last_price",
          problem: "invalid",
        });
      }
      const leadTime = optInt(body.lead_time_days);
      if (!leadTime.ok) {
        return vendorsError(c, {
          error: "bad_request",
          field: "lead_time_days",
          problem: "invalid",
        });
      }
      if (
        body.is_preferred !== undefined &&
        typeof body.is_preferred !== "boolean"
      ) {
        return vendorsError(c, {
          error: "bad_request",
          field: "is_preferred",
          problem: "invalid",
        });
      }
      if (
        body.whole_pack_only !== undefined &&
        typeof body.whole_pack_only !== "boolean"
      ) {
        return vendorsError(c, {
          error: "bad_request",
          field: "whole_pack_only",
          problem: "invalid",
        });
      }
      const input: LinkPartVendorInput = {
        vendor_id: body.vendor_id.toLowerCase(),
        vendor_part_number: optStr(body.vendor_part_number),
        ...(body.is_preferred !== undefined
          ? { is_preferred: body.is_preferred }
          : {}),
        ...(packSize.value !== undefined ? { pack_size: packSize.value } : {}),
        pack_unit: optStr(body.pack_unit),
        ...(body.whole_pack_only !== undefined
          ? { whole_pack_only: body.whole_pack_only }
          : {}),
        ...(lastPrice.value !== undefined
          ? { last_price: lastPrice.value }
          : {}),
        ...(leadTime.value !== undefined
          ? { lead_time_days: leadTime.value }
          : {}),
      };
      const res = await vendors.linkPartVendor(
        who.identity.person_id,
        siteId.toLowerCase(),
        partId.toLowerCase(),
        input,
      );
      return "error" in res ? vendorsError(c, res) : c.json(res, 201);
    });

    app.patch("/api/sites/:siteId/parts/:id/vendors/:linkId", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const siteId = c.req.param("siteId");
      const partId = c.req.param("id");
      const linkId = c.req.param("linkId");
      if (!UUID.test(siteId) || !UUID.test(partId) || !UUID.test(linkId))
        return vendorsError(c, { error: "not_found" });
      const body = (await readBody(c)) as Record<string, unknown> | null;
      if (!body) return vendorsError(c, { error: "bad_request" });
      const packSize = optInt(body.pack_size);
      if (!packSize.ok || packSize.value === null) {
        return vendorsError(c, {
          error: "bad_request",
          field: "pack_size",
          problem: "invalid",
        });
      }
      const lastPrice = optPrice(body.last_price);
      if (!lastPrice.ok) {
        return vendorsError(c, {
          error: "bad_request",
          field: "last_price",
          problem: "invalid",
        });
      }
      const leadTime = optInt(body.lead_time_days);
      if (!leadTime.ok) {
        return vendorsError(c, {
          error: "bad_request",
          field: "lead_time_days",
          problem: "invalid",
        });
      }
      if (
        body.is_preferred !== undefined &&
        typeof body.is_preferred !== "boolean"
      ) {
        return vendorsError(c, {
          error: "bad_request",
          field: "is_preferred",
          problem: "invalid",
        });
      }
      if (
        body.whole_pack_only !== undefined &&
        typeof body.whole_pack_only !== "boolean"
      ) {
        return vendorsError(c, {
          error: "bad_request",
          field: "whole_pack_only",
          problem: "invalid",
        });
      }
      const input: UpdatePartVendorInput = {
        ...(body.vendor_part_number !== undefined
          ? { vendor_part_number: optStr(body.vendor_part_number) }
          : {}),
        ...(body.is_preferred !== undefined
          ? { is_preferred: body.is_preferred }
          : {}),
        ...(packSize.value !== undefined ? { pack_size: packSize.value } : {}),
        ...(body.pack_unit !== undefined
          ? { pack_unit: optStr(body.pack_unit) }
          : {}),
        ...(body.whole_pack_only !== undefined
          ? { whole_pack_only: body.whole_pack_only }
          : {}),
        ...(lastPrice.value !== undefined
          ? { last_price: lastPrice.value }
          : {}),
        ...(leadTime.value !== undefined
          ? { lead_time_days: leadTime.value }
          : {}),
      };
      const res = await vendors.updatePartVendor(
        who.identity.person_id,
        siteId.toLowerCase(),
        partId.toLowerCase(),
        linkId.toLowerCase(),
        input,
      );
      return "error" in res ? vendorsError(c, res) : c.json(res);
    });

    app.delete("/api/sites/:siteId/parts/:id/vendors/:linkId", async (c) => {
      const who = await identify(c);
      if (!who.ok) return deny(c, who.error, 401);
      const siteId = c.req.param("siteId");
      const partId = c.req.param("id");
      const linkId = c.req.param("linkId");
      if (!UUID.test(siteId) || !UUID.test(partId) || !UUID.test(linkId))
        return vendorsError(c, { error: "not_found" });
      const res = await vendors.removePartVendor(
        who.identity.person_id,
        siteId.toLowerCase(),
        partId.toLowerCase(),
        linkId.toLowerCase(),
      );
      return "error" in res ? vendorsError(c, res) : c.json(res);
    });
  }

  return app;
}

function sendWebFile(c: Context, file: WebAppFile): Response {
  const headers = new Headers({
    "Content-Type": file.contentType,
    "Cache-Control": file.cacheControl,
    "Content-Length": String(file.body.byteLength),
    "X-Content-Type-Options": "nosniff",
  });
  if (c.req.method === "HEAD")
    return new Response(null, { status: 200, headers });
  const copy = new Uint8Array(file.body.byteLength);
  copy.set(file.body);
  return new Response(copy, { status: 200, headers });
}

// i18n-ignore: HTTP 404 body matching Hono's default notFound response
const HTTP_NOT_FOUND = "404 Not Found";

function mountWebApp(app: Hono, webApp: WebApp) {
  app.notFound(async (c) => {
    if (c.req.method !== "GET" && c.req.method !== "HEAD")
      return c.text(HTTP_NOT_FOUND, 404);
    const pathname = c.req.path;
    if (pathname === "/api" || pathname.startsWith("/api/"))
      return c.text(HTTP_NOT_FOUND, 404);
    const file =
      pathname === "/" || pathname === "/index.html"
        ? await webApp.index()
        : await webApp.asset(pathname);
    if (file) return sendWebFile(c, file);
    if (isAssetPath(pathname)) return c.text(HTTP_NOT_FOUND, 404);
    return sendWebFile(c, await webApp.index());
  });
}

async function checkHealth(
  checkDatabase: DatabaseCheck,
): Promise<HealthResponse> {
  const base = {
    service: "hum-server",
    server: "reachable",
    checkedAt: new Date().toISOString(),
  } as const;
  try {
    const { version } = await checkDatabase();
    return {
      ...base,
      ok: true,
      database: "reachable",
      postgresVersion: version,
    };
  } catch (err) {
    return {
      ...base,
      ok: false,
      database: "unreachable",
      postgresVersion: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
