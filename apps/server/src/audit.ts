import {
  type ActorTx,
  createRecord,
  type RecordFields,
  removeRecord,
  updateRecord,
  withActor,
} from "@hum/db";
import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/server";
import { recordKeyAt, recordText, t as sessionText } from "@hum/i18n/session";
import { t as webText } from "@hum/i18n/web";
import {
  type AgentKind,
  type AgentProposalField,
  type AgentProposalKind,
  AI_FEATURES,
  type ApprovalAskedAgain,
  type ApprovalMatch,
  type AuditEntryView,
  type AuditError,
  type AuditExport,
  type AuditField,
  type AuditFilter,
  type AuditKind,
  type AuditPage,
  type AuditSource,
  agentProposalClosedAs,
  agentProposalKinds,
  agentRowLabel,
  aiFeatureOn,
  aiFeatures,
  answerFields,
  answerOpen,
  askedAgainOf,
  askedAgainText,
  assetTypeDrawings,
  auditActivityKinds,
  auditDisplayWords,
  auditKinds,
  auditSourceBy,
  auditSourceName,
  auditSources,
  type CloseOutRule,
  checkList,
  closedLine,
  closeOutFieldLabels,
  commandFields,
  conflictFieldLabel,
  creditedWords,
  criticalityLevels,
  DEFAULT_HOLD_REASONS,
  DEFAULT_OTHER_COST_CATEGORIES,
  defaultCloseOutSetting,
  defaultLabourSetting,
  defaultPrioritySetting,
  estimatedCostText,
  firstNameOf,
  GRANT_ACTIONS,
  type HoldReason,
  importFields,
  isAgentListAction,
  isApprovalHold,
  isCommentProposal,
  isCreateProposal,
  isProposalFieldOf,
  isRole,
  type LabourAccess,
  type LabourSetting,
  type LateReason,
  labourAccess,
  type NameplateLedgerField,
  nameplateAiLine,
  nameplateAiSummary,
  nameplateFieldId,
  nameplateWasRead,
  type OtherCostCategory,
  type PickEntry,
  type PmDraftSource,
  type PmMeterSide,
  type ProposalField,
  parseCloseOutSetting,
  parseHoldReasons,
  parseLabourSetting,
  parseNameplateLedger,
  parseOtherCostCategories,
  parsePrioritySetting,
  parseStopReasons,
  pickLists,
  pmMeterChange,
  priorities,
  proposalFieldLabel,
  proposalFieldLabels,
  proposalTarget,
  readinessCheckLabels,
  readinessChecks,
  readinessOf,
  readinessStateWords,
  roleName,
  roles,
  type SiteStopReason,
  seesCommentHistory,
  sortProposalFields,
  statusProposalFields,
  stopAnswersOf,
  targetText,
  urgencies,
  urgencyLabels,
  whatChanges,
  workTypeLabels,
  workTypes,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import {
  actAs,
  type HeldRoles,
  heldList,
  mayDo,
  mayGiveCompanyRole,
  mayManagePeople,
  rolesAt,
  siteVisibleTo,
  workOrderVisibleTo,
} from "./access.ts";
import { raisedByOf, wordsOfOrders } from "./agent-fields.ts";
import { AGENT_PROPOSALS_ACTOR } from "./agent-proposals.ts";
import { KEY_RULE_EVENTS, ruleKeptFromKey } from "./approval-notices.ts";
import {
  type AuditName,
  auditColumn,
  columnName,
  notAvailable,
  readsNames,
  type ShowContext,
  showValue,
} from "./audit-columns.ts";
import {
  copiedPmsEntry,
  defaultPmAction,
  defaultPmFields,
} from "./audit-default-pms.ts";
import { type DidNames, RUN_SAYS_SQL, runText } from "./automation-did.ts";
import { AUTO_CLOSE_ACTOR } from "./close-out.ts";
import { csvCell } from "./csv.ts";
import { answerOnce, type KeyRequest, savedJson } from "./key-requests.ts";
import { readLabourSetting } from "./labour.ts";
import { workPhotoNumber } from "./main-photo.ts";
import { toldOf } from "./work-order-approval-reads.ts";

export { csvCell };

/**
 * The audit trail (#74, Foundation rule 13): a site's trail and each
 * record's Activity, read from `audit_entry` through one access and
 * redaction boundary, and its CSV export.
 *
 * What a site's trail holds:
 * - the site's own records (assets, locations, the site, its memberships
 *   and conflicts), including site entries written before #74 with no site;
 * - company-wide records (asset types, organisation settings), marked so;
 * - people who belong to the site, or hold a company role: their person
 *   entries for everyone who may see the trail, and account access changes
 *   and sign-in locks for site Admins.
 *
 * Emails show only to someone who manages people at the site, and secrets
 * never show. Every value reads as `audit-columns.ts` words it. Entries are
 * never changed.
 */

type Db = Pool | PoolClient;

export interface AuditService {
  /** `automatic` when no person asked for it, so it tells them of no rejection. */
  page(
    personId: string,
    siteId: string,
    filter: AuditFilter,
    size?: number,
    automatic?: boolean,
  ): Promise<AuditPage | AuditError>;
  /**
   * A CSV at once, or a background export over the threshold. `worded` puts
   * the job in the caller's words before its answer is saved, so the same
   * request sent again hears the same (#1456).
   */
  startExport(
    personId: string,
    siteId: string,
    filter: AuditFilter,
    request?: KeyRequest,
    worded?: (job: AuditExport) => AuditExport,
  ): Promise<{ csv: string } | { job: AuditExport } | AuditError>;
  latestExport(
    personId: string,
    siteId: string,
  ): Promise<AuditExport | null | AuditError>;
  download(
    personId: string,
    siteId: string,
    exportId: string,
  ): Promise<{ csv: string } | AuditError>;
  expireFiles(): Promise<void>;
  /** Resolves when no background export is running in this process (tests). */
  idle(): Promise<void>;
}

export const PAGE_SIZE = 50;
/** An engineering setting, never shown (Foundation rule 13). */
export const BACKGROUND_EXPORT_ABOVE = 5000;
export const EXPORT_LIFE_MS = 7 * 24 * 60 * 60 * 1000;
/** A preparing export no process has finished by then failed (a restart). */
export const STALE_EXPORT_MS = 15 * 60 * 1000;
/** A queued change that waited longer than this on its device was made offline. */
export const OFFLINE_AFTER_MS = 60 * 1000;

const SUBJECT_IS_PERSON = [
  "site_member",
  "login",
  "sign_in_failure",
  "site_guest",
  // An outside agent is a person (#571): its row and its keys are about it.
  "agent",
  "agent_key",
  "agent_grant",
];
/** A document's entries belong to its owner's Activity (#172). */
const DOCUMENT_TABLES = ["document", "document_version", "document_note"];
// i18n-ignore: SQL syntax and audit codes
const DOCUMENT_TABLES_SQL = "('document', 'document_version', 'document_note')";
/** The document an entry is about: the row itself, or the one its version or note is on. */
// i18n-ignore: SQL syntax and audit codes
const DOCUMENT_OWNER_SQL = `hum_document_owner(CASE WHEN e.table_name = 'document' THEN e.record_id
  ELSE (e.after_value ->> 'document_id')::uuid END)`;

// i18n-ignore: SQL syntax and audit codes
const PM_DRAFT_TABLES_SQL = "('pm_ai_draft', 'pm_ai_field')";
// i18n-ignore: SQL syntax and audit codes
const PM_DRAFT_SUBJECT_SQL = `hum_pm_ai_draft_subject(CASE WHEN e.table_name = 'pm_ai_draft' THEN e.record_id
  ELSE (e.after_value ->> 'draft_id')::uuid END)`;

/** Webhook rule 6. The delivery log stays separate. */
// i18n-ignore: SQL syntax and audit codes
const WEBHOOK_SETTINGS_SQL =
  "('webhook', 'webhook_secret', 'site_webhook_setting')";

/** What a site's Admins set up for machine feeds (#1735). What a feed sends has its own list. */
// i18n-ignore: SQL syntax and audit codes
const MACHINE_FEED_SQL = "('machine_feed', 'machine_signal')";

/** A site's settings and locked weeks (#175): their entries are about the site. */
// i18n-ignore: SQL syntax and audit codes
const SITE_SETTING_SQL =
  "('machine_feed', 'machine_signal', 'webhook', 'webhook_secret', 'site_webhook_setting', 'site_ai_setting', 'site_mail_setting', 'site_priority_setting', 'site_hold_reasons', 'site_stop_reasons', 'site_closeout_setting', 'site_shift', 'site_crew', 'planner_week', 'site_labour_setting', 'labour_rate', 'site_other_cost_setting', 'approval_rule', 'automation_rule', 'automation_rule_draft_decision')";

const SUBJECT_IS_ANOTHER_RECORD = [
  ...SUBJECT_IS_PERSON,
  "sync_conflict",
  "asset_downtime",
  "stop_observation",
  "stop_answer",
  "pm_coverage_exception",
  "meter",
  "meter_reading",
  "meter_decision",
  "pm_cycle_outcome",
  "pm_ai_draft",
  "pm_ai_field",
  "pm_procedure",
  "pm_interval_proposal",
  "machine_feed",
  "machine_signal",
  "webhook",
  "webhook_secret",
  "site_webhook_setting",
  "site_ai_setting",
  "site_mail_setting",
  "site_priority_setting",
  // A decided request's entry belongs to its work order's Activity (#168).
  "request",
  "site_stop_reasons",
  "site_closeout_setting",
  "site_shift",
  "site_crew",
  "planner_week",
  "site_labour_setting",
  "labour_rate",
  "work_order_time_cost",
  "site_other_cost_setting",
  "approval_rule",
  "work_order_approval",
  "work_order_approval_decision",
  "automation_rule",
  "automation_rule_draft_decision",
  // What a rule did belongs to its record's Activity (#1494).
  "automation_rule_run",
  "work_order_other_cost",
  "work_order_part_reservation",
  "work_order_part_pick",
  "work_order_part_fill",
  "part_movement",
  "part_bin_count",
  "part_bin_count_reversal",
  "serial_spare_action",
  "serial_spare_repair_cycle",
  // An agent's proposal belongs to its record's Activity (#572, #575).
  "agent_proposal",
  // It holds every site, so its entry is about the organisation (#1466).
  "full_export",
  "restore_completion",
  // A person's decision on an AI proposal for an import into the site (#1486).
  "import_proposal_decision",
  ...DOCUMENT_TABLES,
];
/** Labour cost entries (#416): worded for each reader by rule 7. */
const LABOUR_TABLES = [
  "site_labour_setting",
  "labour_rate",
  "work_order_time_cost",
];
/** Columns that are bookkeeping, never a field of the change. */
const INTERNAL = [
  "id",
  "organisation_id",
  "site_id",
  "version",
  "field_versions",
  "name_keys",
  "name_message_key",
  "title_message_key",
  "pick_message_keys",
  "reason_message_key",
  "sync_seq",
  "sync_txid",
  "source_install",
  "source_audit_id",
  "created_at",
  "created_by",
  "updated_at",
  "updated_by",
  "deleted_at",
  "password_hash",
  "link_hash",
  "token_hash",
  "last_seen_at",
  "access_generation",
  "criticality_source",
  "criticality_by",
  "nameplate_ai",
  "status_since",
  "slot_mode",
  "profile_id",
  "secret",
  "secret_last4",
  "password_ciphertext",
  "priority_overridden",
  "target_from",
];
const UUID_RE =
  "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$";
const CURSOR = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z)\|(\d{1,19})$/;

// i18n-ignore: SQL syntax and audit codes
const SOURCE_SQL = `CASE
  -- An Admin asks for a restore. The migrations it runs first leave 'hum' set.
  WHEN e.table_name = 'restore_completion' THEN 'Person'
  WHEN e.source = 'hum' OR e.table_name = 'sign_in_failure' THEN 'Hum'
  WHEN e.source = 'import' THEN 'Import' WHEN e.source = 'sensor_feed' THEN 'Sensor feed'
  WHEN e.source = 'agent' THEN 'Agent' WHEN e.source = 'integration' THEN 'Integration'
  WHEN e.source = 'automation_rule' THEN 'Automation rule' ELSE 'Person' END`;

// i18n-ignore: SQL syntax and audit codes
const KIND_SQL = `CASE e.table_name WHEN 'asset' THEN 'Assets' WHEN 'label_print' THEN 'Assets'
  WHEN 'location' THEN 'Locations' WHEN 'asset_type' THEN 'Asset types'
  WHEN 'site' THEN 'Sites' WHEN 'organisation' THEN 'Settings'
  WHEN 'full_export' THEN 'Settings' WHEN 'restore_completion' THEN 'Settings'
  WHEN 'machine_feed' THEN 'Settings' WHEN 'machine_signal' THEN 'Settings'
  WHEN 'webhook' THEN 'Settings' WHEN 'webhook_secret' THEN 'Settings'
  WHEN 'site_webhook_setting' THEN 'Settings'
  WHEN 'import_proposal_decision' THEN 'Settings'
  WHEN 'site_ai_setting' THEN 'Settings' WHEN 'site_mail_setting' THEN 'Settings'
  WHEN 'site_priority_setting' THEN 'Settings' WHEN 'site_hold_reasons' THEN 'Settings'
  WHEN 'site_stop_reasons' THEN 'Settings'
  WHEN 'site_closeout_setting' THEN 'Settings'
  WHEN 'site_shift' THEN 'Settings' WHEN 'site_crew' THEN 'Settings'
  WHEN 'site_labour_setting' THEN 'Settings' WHEN 'labour_rate' THEN 'Settings'
  WHEN 'work_order_time_cost' THEN 'Work orders'
  WHEN 'approval_rule' THEN 'Settings' WHEN 'work_order_approval' THEN 'Work orders'
  WHEN 'work_order_approval_decision' THEN 'Work orders'
  WHEN 'automation_rule' THEN 'Settings'
  WHEN 'automation_rule_draft_decision' THEN 'Settings'
  WHEN 'automation_rule_run' THEN CASE
    WHEN e.after_value ->> 'event' = 'meter_reading_confirmed' THEN 'Readings' ELSE
    CASE e.subject_table WHEN 'asset' THEN 'Assets'
      WHEN 'location' THEN 'Locations' ELSE 'Work orders' END END
  WHEN 'site_other_cost_setting' THEN 'Settings' WHEN 'work_order_other_cost' THEN 'Work orders'
  WHEN 'work_order_part_reservation' THEN 'Work orders'
  WHEN 'work_order_part_pick' THEN 'Work orders'
  WHEN 'work_order_part_fill' THEN 'Work orders'
  WHEN 'part_movement' THEN 'Parts'
  WHEN 'part_bin_count' THEN 'Parts'
  WHEN 'part_bin_count_reversal' THEN 'Parts'
  WHEN 'part_stock_target' THEN 'Parts'
  WHEN 'serial_spare_repair_cycle' THEN 'Work orders'
  WHEN 'serial_spare_action' THEN 'Work orders'
  WHEN 'sync_conflict' THEN 'Conflicts and review'
  WHEN 'sync_change' THEN 'Conflicts and review'
  WHEN 'comment' THEN 'Comments' WHEN 'comment_version' THEN 'Comments'
  WHEN 'equipment_flag' THEN 'Flags'
  WHEN 'pm' THEN 'Work orders' WHEN 'pm_cycle_outcome' THEN 'Work orders'
  WHEN 'work_order' THEN 'Work orders' WHEN 'media' THEN 'Work orders'
  WHEN 'agent_proposal' THEN CASE
    WHEN e.after_value ->> 'kind' IN ('asset_create', 'asset_change') THEN 'Assets'
    WHEN e.after_value ->> 'kind' IN ('location_create', 'location_change') THEN 'Locations'
    WHEN e.after_value ->> 'kind' = 'meter_reading' THEN 'Readings'
    ELSE 'Work orders' END
  WHEN 'work_order_time' THEN 'Work orders' WHEN 'work_order_closeout' THEN 'Work orders'
  WHEN 'checklist_step' THEN 'Work orders' WHEN 'checklist_result' THEN 'Work orders'
  WHEN 'checkpoint_result' THEN 'Work orders' WHEN 'checklist_finding_response' THEN 'Work orders'
  WHEN 'temporary_fix_record' THEN 'Work orders'
  WHEN 'checklist_signoff' THEN 'Work orders' WHEN 'checklist_template' THEN 'Work orders'
  WHEN 'closeout_draft' THEN 'Work orders' WHEN 'closeout_ai_field' THEN 'Work orders'
  WHEN 'pm_ai_draft' THEN 'Work orders' WHEN 'pm_ai_field' THEN 'Work orders'
  WHEN 'pm_procedure' THEN 'Work orders' WHEN 'pm_interval_proposal' THEN 'Work orders'
  WHEN 'meter' THEN 'Readings' WHEN 'meter_reading' THEN 'Readings' WHEN 'meter_decision' THEN 'Readings'
  WHEN 'asset_downtime' THEN 'Assets' WHEN 'stop_observation' THEN 'Assets' WHEN 'stop_answer' THEN 'Assets' WHEN 'pm_coverage_exception' THEN 'Assets'
  WHEN 'request' THEN 'Work orders' WHEN 'planner_week' THEN 'Work orders'
  WHEN 'document' THEN 'Documents' WHEN 'document_version' THEN 'Documents'
  WHEN 'document_note' THEN 'Documents'
  WHEN 'part' THEN 'Parts' WHEN 'storeroom' THEN 'Parts'
  WHEN 'storeroom_bin' THEN 'Parts' WHEN 'part_bin' THEN 'Parts'
  WHEN 'asset_part' THEN 'Parts' WHEN 'asset_type_part' THEN 'Parts'
  WHEN 'vendor' THEN 'Parts' WHEN 'part_vendor' THEN 'Parts'
  WHEN 'part_site_cost' THEN 'Parts' WHEN 'part_opening_balance' THEN 'Parts'
  WHEN 'part_transfer_site' THEN 'Parts'
  ELSE 'People and roles' END`;

/**
 * SQL: the record of entry `e`'s table that proposal `p` links (#575). A
 * confirmed triage approve links both its request and the work order it made.
 */
// i18n-ignore: SQL
const PROPOSAL_LINK_SQL = `CASE e.table_name WHEN 'work_order' THEN p.work_order_id
  WHEN 'asset' THEN p.asset_id WHEN 'location' THEN p.location_id
  WHEN 'request' THEN p.request_id END`;

/** The Activity kind of an entry; `changed` is its changed columns. */
// i18n-ignore: SQL syntax and audit codes
const ACTIVITY_SQL = `CASE
  WHEN e.table_name IN ('meter','meter_reading','meter_decision')
       OR e.table_name = 'agent_proposal' AND e.after_value ->> 'kind' = 'meter_reading'
       OR e.table_name = 'automation_rule_run' AND e.after_value ->> 'event' = 'meter_reading_confirmed' THEN 'Readings'
  WHEN e.table_name = 'equipment_flag' THEN 'Flags'
  WHEN e.table_name IN ('comment', 'comment_version')
       OR e.table_name = 'agent_proposal' AND e.after_value ->> 'kind' IN ('comment', 'comment_edit', 'comment_withdraw') THEN 'Comments'
  WHEN e.table_name IN ('pm', 'pm_cycle_outcome', 'pm_ai_draft', 'pm_ai_field', 'pm_procedure', 'pm_interval_proposal', 'work_order', 'media', 'work_order_time', 'work_order_closeout', 'asset_downtime', 'stop_observation', 'stop_answer', 'pm_coverage_exception', 'request',
                        'checklist_step', 'checklist_result', 'checklist_signoff', 'checkpoint_result', 'checklist_finding_response', 'temporary_fix_record',
                        'closeout_draft', 'closeout_ai_field', 'work_order_time_cost',
                        'work_order_approval', 'work_order_approval_decision', 'work_order_other_cost', 'work_order_part_reservation', 'work_order_part_pick', 'work_order_part_fill') THEN 'Work'
  -- An asset's or location's proposal is a field edit there (issue 575).
  WHEN e.table_name = 'agent_proposal'
       AND e.after_value ->> 'kind' NOT IN ('asset_create', 'asset_change',
                                            'location_create', 'location_change') THEN 'Work'
  -- What a rule did on an asset or a location is a field edit there, as a proposal is.
  WHEN e.table_name = 'automation_rule_run' AND e.subject_table IN ('work_order', 'pm') THEN 'Work'
  WHEN e.table_name IN ${DOCUMENT_TABLES_SQL} THEN 'Documents'
  WHEN e.table_name = 'asset' AND e.action = 'update' AND cardinality(e.changed) > 0
       AND e.changed <@ ARRAY['state', 'location_id', 'parent_id'] THEN 'State and moves'
  WHEN e.table_name = 'location' AND e.action = 'update' AND cardinality(e.changed) > 0
       AND e.changed <@ ARRAY['parent_id'] THEN 'State and moves'
  WHEN e.table_name IN ('sync_conflict', 'sync_change')
       AND e.subject_table IN ('asset', 'location', 'work_order') THEN 'Conflicts'
  WHEN e.table_name = 'asset_type' AND e.action IN ('remove', 'restore') THEN 'Archive'
  WHEN e.table_name = 'asset_type' AND e.action = 'update' AND cardinality(e.changed) > 0
       AND e.changed <@ ARRAY['defaults', 'drawing', 'default_pms'] THEN 'Defaults and drawing'
  WHEN e.table_name = 'asset_type' THEN 'Fields'
  WHEN e.table_name = 'import_person' THEN 'Details'
  WHEN e.table_name IN ('person', 'login') AND e.action = 'update' AND cardinality(e.changed) > 0
       AND e.changed <@ ARRAY['name', 'email'] THEN 'Details'
  WHEN e.table_name IN ('serial_spare_action', 'serial_spare_repair_cycle') THEN 'Work'
  WHEN e.table_name = 'part_movement' AND e.subject_table <> 'part' THEN 'Work'
  WHEN e.table_name = 'part_movement' THEN 'Placements'
  WHEN e.table_name IN ('part_bin', 'part_transfer_site', 'part_bin_count', 'part_bin_count_reversal') THEN 'Placements'
  WHEN e.table_name IN ('part_site_cost', 'part_opening_balance') THEN 'Opening balances'
  WHEN e.subject_table = 'person' THEN 'Roles and access'
  ELSE 'Field edits' END`;

/**
 * An agent left with no role anywhere (#571). Its history stays, at every
 * site, for the company-level Admins who still see the agent in People.
 */
// i18n-ignore: SQL predicate
const ROLELESS_AGENT_SQL = `p.company_role IS NULL
  AND EXISTS (SELECT 1 FROM agent a WHERE a.id = p.id)
  AND NOT EXISTS (SELECT 1 FROM site_member r
                  WHERE r.person_id = p.id::text AND r.deleted_at IS NULL
                    AND cardinality(r.roles) > 0)`;

/** Who is asking, at which site, and what they may see there. */
interface Viewer {
  personId: string;
  siteId: string;
  siteName: string;
  organisationId: string;
  organisationName: string;
  timeZone: string;
  held: HeldRoles;
  /** Manages people at the site: sees emails and sign-in entries. */
  people: boolean;
  /** What labour money they may see here (rule 7), the site's currency and categories. */
  labour: LabourAccess;
  currency: string;
  labourSetting: LabourSetting;
}

const mayReadCompanyDocumentNotes = ({ company }: HeldRoles) =>
  mayDo({ company, site: [] }, "editDocuments");

/** Who may open a request's read-only view (#706 *Who reaches it*): site readers, never a Guest. */
const mayOpenRequests = (held: HeldRoles) =>
  !held.guest && mayDo(held, "readSiteRecords");

/**
 * Time a person logged inside a hold that wasn't undone (#158): time added
 * by hand that overlaps it, or their own start or stop that falls in it.
 */
const WHILE_ON_HOLD_SQL = `(e.table_name = 'work_order_time'
  AND e.action = 'create' AND e.after_value ->> 'hold_id' IS NULL
  AND EXISTS (
    SELECT 1 FROM work_order_hold h
    WHERE h.work_order_id = e.subject_uuid
      AND h.end_kind IS DISTINCT FROM 'undone'
      AND h.started_at < coalesce((e.after_value ->> 'ended_at')::timestamptz,
                                  (e.after_value ->> 'started_at')::timestamptz)
      AND coalesce(h.ended_at, 'infinity'::timestamptz)
          > coalesce((e.after_value ->> 'started_at')::timestamptz,
                     (e.after_value ->> 'ended_at')::timestamptz)))`;

interface Row {
  id: string;
  table_name: string;
  record_id: string;
  action: "create" | "update" | "remove" | "restore";
  before_value: Record<string, unknown> | null;
  after_value: Record<string, unknown>;
  created_at: Date;
  created_by: string;
  made_at: Date | null;
  made_offline: boolean | null;
  sort_at: string;
  subject_table: string;
  subject_id: string | null;
  changed: string[];
  kind: AuditKind;
  activity: string;
  source: AuditSource;
  code: string | null;
  label: string | null;
  actor_name: string | null;
  actor_role: string | null;
  actor_company_role: boolean | null;
  self_site_roles: string[] | null;
  self_company_role: string | null;
  event_kind: string | null;
  event_reason: string | null;
  event_reason_key: string | null;
  event_role: string | null;
  event_company_role: boolean | null;
  event_actor_name: string | null;
  current_name: string | null;
  /** A document entry's issued version's number (#173). */
  issued_number: number | null;
  meter_decision: string | null;
  /** The site's webhooks by id, for a rule's run and a reader who may know them (#1503). */
  webhook_names: DidNames;
  actor_email: string | null;
  company_wide: boolean;
  while_on_hold: boolean | null;
  copied_pm_count: number | null;
  /** A work order change a person confirmed from an agent's proposal: the agent (#572). */
  proposed_by: { name: string; kind: AgentKind } | null;
  /** Who confirmed the program's proposal a reading came from (#1472). */
  confirmed_by: { name: string; edited: boolean } | null;
  /** Whether the comment a version is of is a message to the requester; null for other entries. */
  to_requester: boolean | null;
  /** What the outside program an entry is about is (#1464); null for other entries. */
  program_kind: AgentKind | null;
  /** The site's list of hold reasons at a proposed move (#1474); null for other entries, or while the site used Hum's own. */
  hold_reasons: Record<string, unknown> | null;
  /** The rule on the site's list that made it; null for a viewer who may not build rules. */
  rule_id: string | null;
  /** An automation rule made it, and the viewer is a key that isn't told which. */
  rule_kept: boolean;
  /** A rule set running for the first time, or the first since a restore; else it was resumed. */
  first_switch_on: boolean | null;
  /** A rule's author until this entry, by the name they had then. */
  author_before: string | null;
  /** The automation rule or import that made it, as kept then (#1464). */
  source_name: string | null;
  source_by_name: string | null;
  source_by_role: string | null;
  source_by_company_role: boolean | null;
  /** The grant rows an outside agent wrote this under (#573). */
  grant_actions: string[] | null;
}

/** SQL text with numbered parameters. */
class Sql {
  readonly params: unknown[] = [];
  add(value: unknown): string {
    this.params.push(value);
    return `$${this.params.length}`;
  }
}

function likePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

export function encodeCursor(sortAt: string, id: string): string {
  return Buffer.from(`${sortAt}|${id}`).toString("base64url");
}

function decodeCursor(cursor: string): { at: string; id: string } | null {
  const text = Buffer.from(cursor, "base64url").toString();
  const match = CURSOR.exec(text);
  if (!match?.[1] || !match[2]) return null;
  return { at: match[1], id: match[2] };
}

/**
 * Every entry `viewer` may see at their site, with what the trail needs
 * to filter: the record it is about (`subject_*`), its changed columns, kind,
 * Activity kind, source and the time it sorts by. With `only`, that entry
 * alone, if they may see it.
 */
function visibleEntries(sql: Sql, viewer: Viewer, only?: string): string {
  const site = sql.add(viewer.siteId);
  const org = sql.add(viewer.organisationId);
  const people = sql.add(viewer.people);
  const internal = sql.add(INTERNAL);
  const uuid = sql.add(UUID_RE);
  const me = sql.add(viewer.personId);
  const keyRuleEvents = sql.add(KEY_RULE_EVENTS);
  const seesAll = sql.add(mayDo(viewer.held, "settleAnyConflict"));
  const comments = sql.add(
    seesCommentHistory({ roles: heldList(viewer.held) }),
  );
  const companyAdmin = sql.add(mayGiveCompanyRole(viewer.held));
  const handles = sql.add(mayDo(viewer.held, "handleEquipmentFlag"));
  const editsSiteDocuments = sql.add(mayDo(viewer.held, "editDocuments"));
  const plans = sql.add(mayDo(viewer.held, "planWorkOrders"));
  const editsRecords = sql.add(mayDo(viewer.held, "editAssetsAndLocations"));
  const sendsRequests = sql.add(mayDo(viewer.held, "sendAppRequest"));
  const editsCompanyDocuments = sql.add(
    mayReadCompanyDocumentNotes(viewer.held),
  );
  return `
  raw AS (
    SELECT e.*,
      CASE WHEN e.made_at IS NOT NULL AND e.made_at < e.created_at
           THEN e.made_at ELSE e.created_at END AS sort_at,
      CASE WHEN e.table_name IN ('import_person', 'site_member', 'login', 'sign_in_failure', 'site_guest', 'agent', 'agent_key', 'agent_grant')
             THEN 'person'
           WHEN e.table_name IN ${SITE_SETTING_SQL} THEN 'site'
           WHEN e.table_name = 'import_proposal_decision' THEN 'site'
           WHEN e.table_name IN ('media', 'work_order_time', 'work_order_closeout',
                                 'checklist_step', 'checklist_result', 'checklist_signoff', 'checkpoint_result', 'checklist_finding_response', 'temporary_fix_record',
                                 'closeout_draft', 'closeout_ai_field', 'work_order_time_cost',
                                 'work_order_approval', 'work_order_approval_decision', 'work_order_other_cost', 'work_order_part_reservation', 'work_order_part_pick', 'work_order_part_fill') THEN 'work_order'
           WHEN e.table_name IN ('asset_downtime','stop_observation','stop_answer','pm_coverage_exception','meter','meter_reading','meter_decision') THEN 'asset'
           WHEN e.table_name IN ('pm_cycle_outcome', 'pm_procedure', 'pm_interval_proposal') THEN 'pm'
           WHEN e.table_name IN ${PM_DRAFT_TABLES_SQL} THEN (${PM_DRAFT_SUBJECT_SQL}).kind
           WHEN e.table_name = 'request' AND e.after_value ->> 'work_order_id' IS NOT NULL
             THEN 'work_order'
           WHEN e.table_name = 'agent_proposal' AND e.after_value ->> 'work_order_id' IS NOT NULL
             THEN 'work_order'
           WHEN e.table_name = 'agent_proposal' AND e.after_value ->> 'asset_id' IS NOT NULL
             THEN 'asset'
           WHEN e.table_name = 'agent_proposal' AND e.after_value ->> 'location_id' IS NOT NULL
             THEN 'location'
           WHEN e.table_name = 'agent_proposal' AND e.after_value ->> 'request_id' IS NOT NULL
             THEN 'request'
           WHEN e.table_name IN ${DOCUMENT_TABLES_SQL} THEN (${DOCUMENT_OWNER_SQL}).kind
           WHEN late_work.order_id IS NOT NULL THEN 'work_order'
           WHEN e.table_name = 'sync_conflict' THEN
             CASE e.after_value ->> 'table_name'
               WHEN 'work_order_closeout' THEN 'work_order'
               ELSE e.after_value ->> 'table_name' END
           WHEN e.table_name = 'sync_change' THEN
             CASE coalesce(
               (SELECT x.table_name FROM sync_conflict x
                WHERE e.after_value ->> 'table_name' = 'sync_conflict' AND x.id = e.record_id),
               e.after_value ->> 'table_name')
               WHEN 'work_order_closeout' THEN 'work_order'
               ELSE coalesce(
                 (SELECT x.table_name FROM sync_conflict x
                  WHERE e.after_value ->> 'table_name' = 'sync_conflict' AND x.id = e.record_id),
                 e.after_value ->> 'table_name') END
           WHEN e.table_name IN ('serial_spare_action', 'serial_spare_repair_cycle') THEN 'work_order'
           WHEN on_record.id IS NOT NULL THEN on_record.kind
           WHEN e.table_name = 'part_movement' THEN
             CASE WHEN e.after_value ->> 'work_order_id' IS NOT NULL THEN 'work_order'
                  WHEN e.after_value ->> 'asset_id' IS NOT NULL THEN 'asset'
                  ELSE 'part' END
           WHEN e.table_name IN ('part_bin_count', 'part_bin_count_reversal',
                                 'part_vendor', 'part_transfer_site', 'part_stock_target', 'part_bin', 'part_site_cost', 'part_opening_balance', 'asset_part', 'asset_type_part') THEN 'part'
           WHEN e.table_name IN ('full_export', 'restore_completion') THEN 'organisation'
           WHEN e.table_name = 'automation_rule_run' THEN e.after_value ->> 'record_table'
           ELSE e.table_name END AS subject_table,
      CASE WHEN e.table_name IN ('site_member', 'login', 'sign_in_failure', 'site_guest')
             THEN e.after_value ->> 'person_id'
           WHEN e.table_name = 'agent' THEN e.record_id::text
           WHEN e.table_name IN ('agent_key', 'agent_grant') THEN e.after_value ->> 'agent_id'
           WHEN e.table_name IN ${SITE_SETTING_SQL} OR e.table_name = 'import_proposal_decision'
             THEN e.after_value ->> 'site_id'
           WHEN e.table_name IN ('media', 'work_order_time', 'checklist_step', 'checklist_result',
                                 'checklist_signoff', 'checkpoint_result', 'checklist_finding_response', 'temporary_fix_record', 'closeout_ai_field', 'work_order_time_cost',
                                 'work_order_approval', 'work_order_approval_decision', 'work_order_other_cost', 'work_order_part_reservation', 'work_order_part_pick', 'work_order_part_fill')
             THEN e.after_value ->> 'work_order_id'
           WHEN e.table_name = 'serial_spare_repair_cycle' THEN e.after_value ->> 'repair_work_order_id'
           WHEN e.table_name = 'serial_spare_action' THEN
             (SELECT c.repair_work_order_id::text FROM serial_spare_repair_cycle c
              WHERE c.id = (e.after_value ->> 'cycle_id')::uuid AND c.site_id = e.site_id)
           WHEN on_record.id IS NOT NULL THEN on_record.id::text
           WHEN e.table_name = 'part_movement' THEN coalesce(e.after_value ->> 'work_order_id',
             e.after_value ->> 'asset_id', e.after_value ->> 'part_id')
           WHEN e.table_name IN ('asset_downtime','stop_observation','stop_answer','pm_coverage_exception','meter') THEN e.after_value ->> 'asset_id'
           WHEN e.table_name IN ('pm_cycle_outcome', 'pm_procedure', 'pm_interval_proposal') THEN e.after_value ->> 'pm_id'
           WHEN e.table_name IN ${PM_DRAFT_TABLES_SQL} THEN (${PM_DRAFT_SUBJECT_SQL}).id::text
           WHEN e.table_name IN ('meter_reading','meter_decision') THEN
             (SELECT m.asset_id::text FROM meter m WHERE m.id=(e.after_value ->> 'meter_id')::uuid AND m.site_id=e.site_id)
           WHEN e.table_name IN ('request', 'agent_proposal')
                AND e.after_value ->> 'work_order_id' IS NOT NULL
             THEN e.after_value ->> 'work_order_id'
           WHEN e.table_name = 'agent_proposal'
             THEN coalesce(e.after_value ->> 'asset_id', e.after_value ->> 'location_id',
                           e.after_value ->> 'request_id', e.record_id::text)
           WHEN e.table_name IN ${DOCUMENT_TABLES_SQL} THEN (${DOCUMENT_OWNER_SQL}).id::text
           WHEN late_work.order_id IS NOT NULL THEN late_work.order_id
           WHEN e.table_name = 'sync_conflict' THEN e.after_value ->> 'record_id'
           WHEN e.table_name = 'sync_change' THEN coalesce(
             (SELECT x.record_id::text FROM sync_conflict x
              WHERE e.after_value ->> 'table_name' = 'sync_conflict' AND x.id = e.record_id),
             e.record_id::text)
           WHEN e.table_name IN ('part_bin_count', 'part_bin_count_reversal') THEN
             (SELECT b.part_id::text FROM part_bin b
              WHERE b.id = (e.after_value ->> 'part_bin_id')::uuid AND b.site_id = e.site_id)
           WHEN e.table_name IN ('part_vendor', 'part_transfer_site', 'part_stock_target', 'part_bin', 'part_site_cost', 'part_opening_balance', 'asset_part', 'asset_type_part')
             THEN e.after_value ->> 'part_id'
           WHEN e.table_name IN ('full_export', 'restore_completion') THEN e.organisation_id::text
           WHEN e.table_name = 'automation_rule_run' THEN e.after_value ->> 'record_id'
           ELSE e.record_id::text END AS subject_id,
      (SELECT coalesce(array_agg(k.key ORDER BY k.key), '{}')
       FROM jsonb_each(e.after_value) k
       WHERE k.key <> ALL (${internal}::text[])
         AND (e.before_value IS NULL OR k.value IS DISTINCT FROM e.before_value -> k.key)
      ) AS changed
    FROM audit_entry e
    LEFT JOIN LATERAL (
      -- One about a temporary fix is on the work order whose work it speaks of.
      -- A phone may send an id in any case; a stored one is lower.
      SELECT lower(coalesce(c.repair_work_order_id::text,
        CASE WHEN ch.table_name = 'temporary_fix_record' THEN ch.payload -> 'fields' ->> 'repair_id' END,
        ch.payload -> 'fields' ->> 'work_order_id')) AS order_id
      FROM sync_change ch
      LEFT JOIN serial_spare_repair_cycle c ON ch.table_name = 'serial_spare_action'
        AND c.id::text = lower(ch.payload -> 'fields' ->> 'cycle_id') AND c.site_id = ch.site_id
      WHERE e.table_name = 'sync_conflict'
        AND e.after_value ->> 'route' = 'review_queue'
        AND e.after_value ->> 'table_name' IN (
          'work_order_time', 'media', 'checklist_result', 'checklist_signoff', 'checkpoint_result', 'checklist_finding_response', 'temporary_fix_record', 'serial_spare_action')
        AND ch.change_id = e.after_value ->> 'change_id'
        AND ch.site_id = e.site_id
      UNION ALL
      SELECT m.work_order_id::text
      FROM sync_conflict c
      JOIN part_movement m ON m.id = c.record_id AND m.site_id = c.site_id
      WHERE e.table_name = 'sync_conflict'
        AND e.after_value ->> 'route' = 'review_queue'
        AND e.after_value ->> 'table_name' = 'part_movement'
        AND c.id = e.record_id AND c.site_id = e.site_id
    ) late_work ON true
    -- What a comment, or a version of one, is on (issue 1473).
    LEFT JOIN LATERAL (
      SELECT coalesce(c.work_order_id, c.request_id, c.asset_id) AS id,
        CASE WHEN c.work_order_id IS NOT NULL THEN 'work_order'
             WHEN c.request_id IS NOT NULL THEN 'request' ELSE 'asset' END AS kind
      FROM comment c
      WHERE e.table_name IN ('comment', 'comment_version') AND c.site_id = e.site_id
        AND c.id = CASE WHEN e.table_name = 'comment' THEN e.record_id
                        ELSE (e.after_value ->> 'comment_id')::uuid END
    ) on_record ON true
    WHERE e.organisation_id = ${org}::uuid
      -- Keys don't read approvals: not who one waits for, nor who decided and why.
      AND (e.table_name NOT IN ('work_order_approval', 'work_order_approval_decision')
        OR NOT EXISTS (SELECT 1 FROM agent a WHERE a.id::text = ${me}))
      -- Nor an automation rule on one, or a run that one started: by the event each
      -- entry keeps, before and after its change, whatever the rule starts from now.
      AND (e.table_name NOT IN ('automation_rule', 'automation_rule_run')
        OR (coalesce(e.after_value ->> 'event' = ANY (${keyRuleEvents}::text[]), false)
            AND (e.before_value IS NULL
                 OR coalesce(e.before_value ->> 'event' = ANY (${keyRuleEvents}::text[]), false)))
        OR NOT EXISTS (SELECT 1 FROM agent a WHERE a.id::text = ${me}))
      -- Nor what someone decided about a drafted rule, which can start from one (issue 1505).
      AND (e.table_name <> 'automation_rule_draft_decision'
        OR NOT EXISTS (SELECT 1 FROM agent a WHERE a.id::text = ${me}))
      -- The decision is its own entry, so the approval it moves on isn't one.
      AND NOT (e.table_name = 'work_order_approval' AND e.action = 'update'
               AND e.before_value ->> 'state' = 'waiting'
               AND e.after_value ->> 'state' IN ('approved', 'rejected'))
      ${only === undefined ? "" : `AND e.id = ${sql.add(only)}::bigint`}
      -- Linking or unlinking a work order this reader can't open is not theirs
      -- to see (issue 1734). Such an entry changes nothing else.
      AND NOT (e.table_name = 'asset_downtime' AND e.action = 'update'
               AND e.before_value ->> 'work_order_id' IS DISTINCT FROM e.after_value ->> 'work_order_id'
               AND NOT EXISTS (SELECT 1 FROM work_order w
                 WHERE w.id = coalesce(e.after_value ->> 'work_order_id', e.before_value ->> 'work_order_id')::uuid
                   AND w.undone_at IS NULL AND w.deleted_at IS NULL))
      -- An answer the stop took is told by the stop's own entry (issue 1736).
      AND NOT (e.table_name = 'stop_answer' AND EXISTS (
        SELECT 1 FROM audit_entry d
        WHERE d.table_name = 'asset_downtime'
          AND d.record_id IN (
            (e.after_value ->> 'report_id')::uuid,
            (SELECT o.downtime_id FROM stop_observation o
             WHERE o.id = (e.after_value ->> 'report_id')::uuid))
          AND d.after_value -> 'answered' @> (e.after_value -> 'answered')))
      AND (e.table_name <> 'document_note'
        OR CASE WHEN e.site_id IS NULL THEN ${editsCompanyDocuments}::boolean
                ELSE ${editsSiteDocuments}::boolean END)
      -- An account made for a webhook isn't an outside agent (issue 1490).
      AND (e.table_name <> 'agent' OR e.after_value ->> 'kind' IS DISTINCT FROM 'webhook')
      AND ((e.site_id = ${site}::uuid
            AND e.table_name IN ('asset', 'location', 'site', 'site_member', 'site_guest', 'sync_conflict', 'sync_change', 'site_ai_setting', 'site_mail_setting', 'site_priority_setting', 'site_hold_reasons', 'site_stop_reasons', 'site_closeout_setting', 'site_shift', 'site_crew', 'planner_week', 'label_print', 'equipment_flag', 'work_order', 'media', 'work_order_time', 'work_order_closeout',
                                 'checklist_step', 'checklist_result', 'checklist_signoff', 'checklist_template',
                                 'checkpoint_result', 'checklist_finding_response', 'temporary_fix_record', 'asset_downtime', 'stop_observation', 'stop_answer', 'pm_coverage_exception', 'pm', 'pm_cycle_outcome', 'meter','meter_reading','meter_decision', 'document', 'document_version', 'document_note',
                                 'closeout_ai_field', 'pm_ai_field', 'pm_procedure', 'import_proposal_decision',
                                 'site_labour_setting', 'labour_rate', 'work_order_time_cost', 'site_other_cost_setting', 'approval_rule', 'automation_rule', 'automation_rule_draft_decision',
                                 'work_order_approval', 'work_order_approval_decision', 'work_order_other_cost', 'work_order_part_reservation', 'work_order_part_pick', 'work_order_part_fill', 'part', 'storeroom', 'storeroom_bin', 'part_bin', 'asset_part', 'vendor', 'part_vendor', 'part_site_cost', 'part_opening_balance', 'part_movement', 'part_transfer_site', 'part_bin_count', 'part_bin_count_reversal', 'part_stock_target', 'serial_spare_action', 'serial_spare_repair_cycle')
            OR (e.site_id = ${site}::uuid AND e.table_name IN ${WEBHOOK_SETTINGS_SQL}
                AND ${sql.add(mayDo(viewer.held, "setUpWebhooks"))}::boolean
                AND EXISTS (SELECT 1 FROM login l WHERE l.person_id = ${me}::text::uuid
                            AND l.kind = 'staff' AND l.deleted_at IS NULL))
            OR (e.site_id = ${site}::uuid AND e.table_name IN ${MACHINE_FEED_SQL}
                AND ${sql.add(mayDo(viewer.held, "setUpMachineFeeds"))}::boolean
                AND EXISTS (SELECT 1 FROM login l WHERE l.person_id = ${me}::text::uuid
                            AND l.kind = 'staff' AND l.deleted_at IS NULL))
            OR (e.site_id = ${site}::uuid AND e.table_name = 'request' AND e.action = 'update'
                AND e.before_value ->> 'state' IS DISTINCT FROM e.after_value ->> 'state')
            -- A request an agent or integration raised (issue 1475).
            OR (e.site_id = ${site}::uuid AND e.table_name = 'request' AND e.action = 'create'
                AND EXISTS (SELECT 1 FROM agent g WHERE g.id::text = e.created_by))
            -- A proposal shows when made, decided for good or sent back,
            -- never its Undo window; one with no work order yet only to
            -- someone who could confirm it.
            OR (e.site_id = ${site}::uuid AND e.table_name = 'agent_proposal'
                AND (e.action = 'create'
                     OR e.before_value ->> 'status' IS DISTINCT FROM e.after_value ->> 'status'
                     OR e.created_by = ${sql.add(AGENT_PROPOSALS_ACTOR)})
                -- A create not yet made: only those who could make it (issue 575).
                AND (e.after_value ->> 'kind' NOT IN ('create', 'asset_create', 'location_create', 'request_create')
                     OR coalesce(e.after_value ->> 'work_order_id', e.after_value ->> 'asset_id',
                                 e.after_value ->> 'location_id', e.after_value ->> 'request_id') IS NOT NULL
                     OR (e.after_value ->> 'kind' = 'create' AND ${plans}::boolean)
                     OR (e.after_value ->> 'kind' = 'request_create' AND ${sendsRequests}::boolean)
                     OR (e.after_value ->> 'kind' IN ('asset_create', 'location_create') AND ${editsRecords}::boolean))
                -- A comment's words: whoever its own entries are for (issue 1473).
                AND (e.after_value ->> 'kind' NOT IN ('comment', 'comment_edit', 'comment_withdraw') OR ${comments}::boolean))
            -- An AI draft shows only when a person dismisses it (issue 165): its
            -- confirm is the ledger's entries, and Hum's drafting isn't a decision.
            OR (e.site_id = ${site}::uuid AND e.table_name = 'closeout_draft' AND e.action = 'update'
                AND e.after_value ->> 'state' = 'dismissed'
                AND e.before_value ->> 'state' IS DISTINCT FROM 'dismissed')
            OR (e.site_id = ${site}::uuid AND e.table_name = 'pm_ai_draft' AND e.action = 'update')
            -- An automation rule's run shows when it has done something (issue 1494)
            -- that no entry of the record's own says, and again if a call it
            -- queued was stopped before it was sent (issue 1503).
            OR (e.site_id = ${site}::uuid AND e.table_name = 'automation_rule_run'
                AND ${RUN_SAYS_SQL}
                AND e.after_value -> 'did' IS DISTINCT FROM coalesce(e.before_value -> 'did', '[]'))
            -- An interval proposal shows when a person decides it (issue 526).
            OR (e.site_id = ${site}::uuid AND e.table_name = 'pm_interval_proposal' AND e.action = 'update'))
        OR (e.site_id = ${site}::uuid AND e.table_name IN ('comment', 'comment_version')
            AND ${comments}::boolean
            AND NOT EXISTS (SELECT 1 FROM comment c WHERE c.purchase_order_id IS NOT NULL
              AND c.id::text = CASE WHEN e.table_name = 'comment'
                THEN e.record_id::text ELSE e.after_value ->> 'comment_id' END)
            -- Posting writes the comment and its first version, with one id in one
            -- transaction. The version shows for both: it holds the words, and who
            -- confirmed them (issue 1473). Both stay stored.
            AND NOT (e.table_name = 'comment' AND e.action = 'create' AND EXISTS (
              SELECT 1 FROM audit_entry v WHERE v.table_name = 'comment_version' AND v.record_id = e.record_id
                AND v.sync_txid = e.sync_txid AND hum_sync_era(v.sync_seq) = hum_sync_era(e.sync_seq)
                AND v.organisation_id = e.organisation_id AND v.site_id = e.site_id
                AND v.action = 'create' AND v.after_value ->> 'kind' = 'post')))
        -- Both email values are redacted. Only the explicit save is a change
        -- to show, not moving the address into login during the invitation.
        OR (${people}::boolean AND e.site_id = ${site}::uuid AND e.table_name = 'import_person'
            AND e.action = 'update'
            AND e.after_value -> 'field_versions' ->> 'email' = e.after_value ->> 'version'
            AND NOT EXISTS (SELECT 1 FROM audit_entry issued
              WHERE issued.sync_txid = e.sync_txid AND issued.table_name = 'login'
                AND hum_sync_era(issued.sync_seq) = hum_sync_era(e.sync_seq) AND issued.organisation_id = e.organisation_id
                AND issued.action = 'create' AND issued.after_value ->> 'person_id' = e.record_id::text))
        -- A grant is that site's Admins' business only.
        OR (${people}::boolean AND e.site_id = ${site}::uuid AND e.table_name = 'agent_grant')
        OR (e.table_name = 'site' AND e.record_id = ${site}::uuid)
        OR (e.site_id IS NULL AND e.table_name IN ('asset_type', 'organisation', 'full_export', 'restore_completion', 'person', 'agent',
                                                   'part', 'asset_type_part', 'vendor', 'document', 'document_version', 'document_note'))
        OR (${people}::boolean AND e.site_id IS NULL
            AND (
              (e.table_name = 'sign_in_failure' AND e.after_value ->> 'starts_lock' = 'true')
              -- Issuing and revoking an agent's key: account access, like a link (issue 571).
              OR e.table_name = 'agent_key'
              OR (e.table_name = 'login' AND (
                (e.after_value ->> 'link_kind' IS NOT NULL
                 AND e.before_value ->> 'link_expires_at' IS DISTINCT FROM e.after_value ->> 'link_expires_at')
                OR (e.after_value ->> 'link_emailed_at' IS NOT NULL
                    AND e.before_value ->> 'link_emailed_at' IS DISTINCT FROM e.after_value ->> 'link_emailed_at')
                OR (e.before_value ->> 'link_kind' = 'reset'
                    AND e.after_value ->> 'link_kind' IS NULL
                    AND e.created_by = e.after_value ->> 'person_id')
                OR (e.after_value ->> 'failures_cleared_reason' = 'unlock'
                    AND e.after_value ->> 'failures_cleared_at' IS NOT NULL
                    AND e.before_value ->> 'failures_cleared_at' IS DISTINCT FROM e.after_value ->> 'failures_cleared_at')
                OR (e.action = 'update' AND e.before_value ->> 'email' IS DISTINCT FROM e.after_value ->> 'email')
              ))
            )))
  ),
  subjects AS (
    SELECT e.*, CASE WHEN e.subject_id ~ ${uuid} THEN e.subject_id::uuid END AS subject_uuid
    FROM raw e
  ),
  visible AS (
    SELECT e.* FROM subjects e
    WHERE (e.table_name NOT IN ('person', 'agent', 'agent_key', 'agent_grant', 'login', 'sign_in_failure', 'sync_conflict', 'sync_change', 'equipment_flag')
           -- Flags: their raiser, and anyone who may handle flags here (rule 9).
           OR (e.table_name = 'equipment_flag'
               AND (${handles}::boolean OR e.after_value ->> 'created_by' = ${me}))
           -- Clashes and refused changes: their author, and anyone who may
           -- settle anyone's conflict here (Foundation rule 14).
           OR (e.table_name IN ('sync_conflict', 'sync_change')
               AND (${seesAll}::boolean
                    OR coalesce(e.after_value ->> 'client_person_id',
                                e.after_value ->> 'person_id') = ${me})))
       OR EXISTS (SELECT 1 FROM site_member m
                  WHERE m.site_id = ${site}::uuid AND m.person_id = e.subject_uuid::text)
       OR EXISTS (SELECT 1 FROM person p
                  WHERE p.id = e.subject_uuid AND p.organisation_id = ${org}::uuid
                    AND (p.company_role IS NOT NULL
                         OR (${companyAdmin}::boolean AND ${ROLELESS_AGENT_SQL})))
  ),
  entries AS (
    SELECT e.*, ${KIND_SQL} AS kind, ${ACTIVITY_SQL} AS activity, ${SOURCE_SQL} AS source_label,
      (e.table_name IN ('asset_type', 'asset_type_part', 'organisation', 'full_export', 'restore_completion')
       OR (e.site_id IS NULL AND e.table_name IN ('part', 'vendor', 'document', 'document_version', 'document_note'))) AS company_wide,
      coalesce(a.code, l.code, s.code, w.code, pm.code, prt.code) AS code,
      CASE WHEN e.table_name = 'label_print' THEN 'QR labels'
        WHEN e.table_name = 'machine_feed' THEN e.after_value ->> 'name'
        WHEN e.table_name = 'machine_signal' THEN
          (SELECT mf.name FROM machine_feed mf WHERE mf.site_id = e.site_id
           AND mf.id = (e.after_value ->> 'feed_id')::uuid) || ' · ' || (e.after_value ->> 'name')
        WHEN e.table_name = 'webhook' THEN e.after_value ->> 'name'
        WHEN e.table_name = 'webhook_secret' THEN
          (SELECT wh.name FROM webhook wh WHERE wh.site_id = e.site_id
           AND wh.id = (e.after_value ->> 'webhook_id')::uuid)
        ELSE coalesce(a.name, hum_location_name(l,${sql.add(sessionText("session.records.unplacedAssets"))}), s.name, t.name, o.name, p.name, f.name, w.title, pm.title, prt.name, sr.name, sb.name, v.name,
                      left(e.after_value ->> 'description', 80),
                      e.after_value -> 'proposed' ->> 'title',
                      e.after_value -> 'proposed' ->> 'name',
                      left(rq.description, 80)) END AS label
    FROM visible e
    LEFT JOIN asset a ON e.subject_table = 'asset' AND a.id = e.subject_uuid AND a.site_id = ${site}::uuid
    LEFT JOIN location l ON e.subject_table = 'location' AND l.id = e.subject_uuid AND l.site_id = ${site}::uuid
    LEFT JOIN site s ON e.subject_table = 'site' AND s.id = e.subject_uuid AND s.id = ${site}::uuid
    LEFT JOIN asset_type t ON e.subject_table = 'asset_type' AND t.id = e.subject_uuid AND t.organisation_id = ${org}::uuid
    LEFT JOIN organisation o ON e.subject_table = 'organisation' AND o.id = e.subject_uuid AND o.id = ${org}::uuid
    LEFT JOIN person p ON e.subject_table = 'person' AND p.id = e.subject_uuid AND p.organisation_id = ${org}::uuid
    LEFT JOIN equipment_flag f ON e.subject_table = 'equipment_flag' AND f.id = e.subject_uuid AND f.site_id = ${site}::uuid
    LEFT JOIN pm ON e.subject_table = 'pm' AND pm.id = e.subject_uuid AND pm.site_id = ${site}::uuid
    LEFT JOIN work_order w ON e.subject_table = 'work_order' AND w.id = e.subject_uuid AND w.site_id = ${site}::uuid
    LEFT JOIN part prt ON e.subject_table = 'part' AND prt.id = e.subject_uuid AND prt.organisation_id = ${org}::uuid AND (prt.site_id IS NULL OR prt.site_id = ${site}::uuid)
    LEFT JOIN storeroom sr ON e.subject_table = 'storeroom' AND sr.id = e.subject_uuid AND sr.site_id = ${site}::uuid
    LEFT JOIN storeroom_bin sb ON e.subject_table = 'storeroom_bin' AND sb.id = e.subject_uuid AND sb.site_id = ${site}::uuid
    LEFT JOIN vendor v ON e.subject_table = 'vendor' AND v.id = e.subject_uuid AND v.organisation_id = ${org}::uuid AND (v.site_id IS NULL OR v.site_id = ${site}::uuid)
    LEFT JOIN request rq ON e.subject_table = 'request' AND e.table_name IN ('agent_proposal', 'comment', 'comment_version')
      AND rq.id = e.subject_uuid AND rq.site_id = ${site}::uuid
  )`;
}

interface Conditions {
  /** Each filter, by name, so counts can leave one out. */
  record?: string;
  q?: string;
  actor?: string;
  from?: string;
  to?: string;
  kind?: string;
  source?: string;
  activity?: string;
}

// i18n-ignore: SQL filter predicates
function conditions(sql: Sql, viewer: Viewer, filter: AuditFilter): Conditions {
  const c: Conditions = {};
  if (filter.record) {
    const record = sql.add(filter.record);
    const readingDecisions = `(e.table_name = 'meter_decision' AND e.after_value ->> 'reading_id' = ${record})`;
    if (filter.table) {
      const table = sql.add(filter.table);
      c.record = `(e.table_name NOT IN ('comment', 'comment_version')
        AND NOT (e.table_name = 'media' AND e.after_value ->> 'comment_id' IS NOT NULL)
        AND ((e.subject_table = ${table} AND e.subject_id = ${record})
        ${
          filter.table === "request"
            ? `OR (e.table_name = 'request' AND e.record_id::text = ${record})`
            : filter.table === "work_order"
              ? `OR (e.table_name IN ('asset_downtime', 'stop_observation')
                   AND ${record} IN (e.after_value ->> 'work_order_id', e.before_value ->> 'work_order_id'))
               -- What a program raised, on the work order it went into (issue 1475).
               OR (e.table_name = 'request' AND e.action = 'create' AND EXISTS (
                 SELECT 1 FROM request r WHERE r.id = e.record_id
                   AND r.work_order_id::text = ${record}))`
              : filter.table === "part"
                ? `OR (e.table_name IN ('part_bin', 'asset_part', 'part_site_cost', 'part_opening_balance', 'asset_type_part', 'part_movement') AND ${record} = e.after_value ->> 'part_id')`
                : filter.table === "asset"
                  ? `OR (e.table_name = 'part_movement' AND ${record} IN (e.after_value ->> 'asset_id', e.after_value ->> 'recharged_asset_id'))`
                  : filter.table === "asset_type"
                    ? `OR (e.table_name = 'asset_type_part' AND ${record} = e.after_value ->> 'asset_type_id')`
                    : ""
        }
        ${
          filter.table === "meter_reading"
            ? `OR (e.table_name = 'meter_reading' AND e.record_id::text = ${record})
               OR ${readingDecisions}`
            : ""
        }
        ${
          filter.table === "location"
            ? `OR (e.table_name = 'asset' AND e.action = 'update' AND 'location_id' = ANY (e.changed)
                   AND ${record} IN (e.before_value ->> 'location_id', e.after_value ->> 'location_id'))
               OR (e.table_name = 'equipment_flag'
                   AND ${record} IN (e.before_value ->> 'location_id', e.after_value ->> 'location_id'))
               OR (e.table_name = 'work_order' AND ${record} = e.after_value ->> 'location_id')`
            : ""
        }
        ${
          filter.table === "asset"
            ? `OR (e.table_name = 'equipment_flag'
                   AND ${record} IN (e.after_value ->> 'asset_id', e.after_value ->> 'near_asset_id',
                                     e.before_value ->> 'asset_id'))
               OR (e.table_name IN ('work_order', 'pm') AND ${record} = e.after_value ->> 'asset_id'
                   AND NOT (e.table_name = 'pm' AND e.action = 'create'
                            AND (e.after_value ->> 'copied_position')::int > 1))
               ${
                 // A decided request shows on its own asset (#764), never on
                 // the asset of the work order it went into, and only to a
                 // reader who may open it.
                 mayOpenRequests(viewer.held)
                   ? `OR (e.table_name = 'request' AND ${record} = e.after_value ->> 'asset_id'
                          AND e.after_value ->> 'state' IN ('approved', 'merged', 'rejected'))`
                   : ""
               }
               OR (e.table_name = 'pm_cycle_outcome' AND EXISTS (
                 SELECT 1 FROM pm WHERE pm.id = e.subject_uuid AND pm.site_id = e.site_id
                   AND pm.asset_id::text = ${record}))
               OR (e.table_name = 'asset_part' AND ${record} = e.after_value ->> 'asset_id')`
            : ""
        }))`;
    } else
      c.record = `(e.subject_id = ${record} OR e.record_id::text = ${record} OR ${readingDecisions})`;
  }
  if (filter.q) {
    const q = sql.add(likePattern(filter.q));
    c.q = `(e.code ILIKE ${q} OR e.label ILIKE ${q})`;
  }
  if (filter.actor) {
    const actor = sql.add(filter.actor);
    // An agent's trail includes what a person confirmed from its proposals (#573).
    c.actor = `(e.created_by = ${actor}
      OR (e.table_name IN ('work_order', 'asset', 'location', 'request') AND EXISTS (
        SELECT 1 FROM agent_proposal p
        JOIN audit_entry pe ON pe.table_name = 'agent_proposal' AND pe.record_id = p.id
          AND pe.sync_txid = e.sync_txid
          AND hum_sync_era(pe.sync_seq) = hum_sync_era(e.sync_seq)
        WHERE ${PROPOSAL_LINK_SQL} = e.record_id AND p.site_id = e.site_id
          AND p.agent_id::text = ${actor})))`;
  }
  const tz = filter.from || filter.to ? sql.add(viewer.timeZone) : "";
  if (filter.from)
    c.from = `(e.sort_at AT TIME ZONE ${tz})::date >= ${sql.add(filter.from)}::date`;
  if (filter.to)
    c.to = `(e.sort_at AT TIME ZONE ${tz})::date <= ${sql.add(filter.to)}::date`;
  if (filter.kind) c.kind = `e.kind = ${sql.add(filter.kind)}`;
  if (filter.source)
    c.source = `e.source_label = ANY (${sql.add(filter.source.split(","))}::text[])`;
  if (filter.activity) c.activity = `e.activity = ${sql.add(filter.activity)}`;
  return c;
}

function where(c: Conditions): string {
  const parts = Object.values(c).filter(Boolean);
  // i18n-ignore: SQL keyword
  return parts.length === 0 ? "TRUE" : parts.join(" AND ");
}

const OUTCOME_OFF_BY_IMPORT_SQL = `(
      SELECT coalesce((p.after_value ->> 'switched_off_by_import')::boolean, true) FROM audit_entry p
      WHERE p.table_name = 'pm' AND p.record_id = (e.after_value ->> 'pm_id')::uuid AND p.id < e.id
      ORDER BY p.id DESC LIMIT 1)`;

/**
 * An entry that made work an import brought in finished (#1489). Its order
 * keeps a deadline for Hum's own use; only the import's row, which never
 * changes, says the day its file gave, if any. Work brought in open, and any
 * later change, has the deadline Hum holds.
 */
const IMPORTED_FINISHED_SQL = `FROM work_order_import i
      WHERE e.table_name = 'work_order' AND e.action = 'create'
        AND i.work_order_id = e.record_id AND i.site_id = e.site_id AND i.status = 'closed'`;

function auditSnapshot(column: "before_value" | "after_value"): string {
  const snapshot = `e.${column}`;
  const through = column === "before_value" ? "e.id - 1" : "e.id";
  return `CASE
    WHEN e.table_name = 'webhook' THEN ${snapshot} - 'address' - 'address_host'
    WHEN e.table_name = 'webhook_secret' THEN ${snapshot} - 'secret_ciphertext'
    WHEN e.table_name = 'location' AND NOT (${snapshot} ? 'name_message_key')
    THEN ${snapshot} || jsonb_build_object('name_message_key', hum_legacy_unplaced_key(${snapshot}))
    WHEN e.table_name IN ('site_hold_reasons', 'site_closeout_setting')
      AND NOT (${snapshot} ? 'name_keys')
    THEN ${snapshot} || jsonb_build_object('name_keys',
      hum_historical_name_keys(e.table_name = 'site_hold_reasons', e.site_id, e.created_at, ${through}))
    WHEN e.table_name = 'pm_cycle_outcome' AND ${snapshot} ->> 'outcome' = 'switched_off'
    THEN ${snapshot} || jsonb_build_object('switched_off_by_import', ${OUTCOME_OFF_BY_IMPORT_SQL})
    WHEN EXISTS (SELECT 1 ${IMPORTED_FINISHED_SQL})
    THEN ${snapshot} || (SELECT jsonb_build_object('finish_by', i.due) ${IMPORTED_FINISHED_SQL})
    ELSE ${snapshot} END AS ${column}`;
}

const PAGE_COLUMNS = `e.id::text, e.table_name, e.record_id::text, e.action,
  ${auditSnapshot("before_value")}, ${auditSnapshot("after_value")},
  e.created_at, e.created_by, e.made_at, e.made_offline,
  to_char(e.sort_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS sort_at,
  e.subject_table, e.subject_id, e.changed, e.kind, e.activity,
  e.source_label AS source, e.code, e.label, e.actor_name, e.actor_role,
  e.actor_company_role, e.company_wide, ${WHILE_ON_HOLD_SQL} AS while_on_hold, e.grant_actions,
  e.source_name, e.source_by_name, e.source_by_role, e.source_by_company_role,
  coalesce(ev.kind, wev.kind) AS event_kind,
  coalesce(ev.reason, wev.reason) AS event_reason, wev.reason_message_key AS event_reason_key,
  coalesce(ev.role, wev.role) AS event_role,
  coalesce(ev.company_role, wev.company_role) AS event_company_role,
  coalesce(ev.actor_name, wev.actor_name) AS event_actor_name,
  ap.name AS current_name,
  CASE WHEN e.table_name = 'document' AND e.after_value ->> 'issued_version_id' IS NOT NULL
    THEN (SELECT v.number FROM document_version v
          WHERE v.id = (e.after_value ->> 'issued_version_id')::uuid) END AS issued_number,
  CASE WHEN e.table_name = 'pm' AND e.action = 'create' AND e.after_value ->> 'copied_position' = '1'
    THEN (SELECT count(*)::int FROM pm c WHERE c.site_id = e.site_id
            AND c.asset_id = (e.after_value ->> 'asset_id')::uuid
            AND c.copied_from_type_id IS NOT NULL) END AS copied_pm_count,
  CASE WHEN e.table_name IN ('work_order', 'asset', 'location', 'request') THEN (
    SELECT jsonb_build_object('name', pa.name, 'kind', ag.kind) FROM agent_proposal p
    JOIN audit_entry pe ON pe.table_name = 'agent_proposal' AND pe.record_id = p.id
      AND pe.sync_txid = e.sync_txid
      AND hum_sync_era(pe.sync_seq) = hum_sync_era(e.sync_seq)
    JOIN person pa ON pa.id = p.agent_id
    JOIN agent ag ON ag.id = p.agent_id
    WHERE ${PROPOSAL_LINK_SQL} = e.record_id AND p.site_id = e.site_id
      -- The program's own request (issue 1475) names it already.
      AND NOT (p.kind = 'request_create' AND e.table_name = 'request')
    LIMIT 1) END AS proposed_by,
  CASE WHEN e.table_name = 'meter_reading' AND e.after_value ->> 'source' = 'api'
         OR e.table_name IN ('comment', 'comment_version')
         OR e.table_name = 'request' AND e.action = 'create' THEN (
    SELECT jsonb_build_object('name', d.name, 'edited', EXISTS (
      SELECT 1 FROM jsonb_each_text(p.decision -> 'outcomes') o WHERE o.value <> 'unchanged'))
    FROM agent_proposal p JOIN person d ON d.id = p.decided_by
    WHERE p.id = e.record_id AND p.status = 'confirmed') END AS confirmed_by,
  CASE WHEN e.table_name = 'comment_version' THEN (
    SELECT c.to_requester FROM comment c
    WHERE c.id = (e.after_value ->> 'comment_id')::uuid) END AS to_requester,
  CASE WHEN e.table_name IN ('agent', 'agent_key', 'agent_proposal') THEN (
    SELECT ag.kind FROM agent ag
    WHERE ag.id::text = coalesce(e.after_value ->> 'agent_id', e.record_id::text)) END AS program_kind,
  CASE WHEN e.table_name = 'agent_proposal' AND e.after_value ->> 'kind' = 'status_move' THEN (
    SELECT jsonb_build_object('reasons', r.after_value -> 'reasons', 'name_keys',
      coalesce(r.after_value -> 'name_keys', hum_historical_name_keys(true, r.site_id, r.created_at, r.id)))
    FROM site_hold_reasons s
    JOIN audit_entry r ON r.table_name = 'site_hold_reasons' AND r.record_id = s.id AND r.id < e.id
    WHERE s.site_id = e.site_id
    ORDER BY r.id DESC LIMIT 1) END AS hold_reasons,
  CASE WHEN e.table_name = 'pm' AND e.action = 'update' AND e.after_value ->> 'meter_id' IS NOT NULL
    THEN (SELECT d.kind FROM meter_decision d
          WHERE d.site_id = e.site_id AND d.meter_id = (e.after_value ->> 'meter_id')::uuid
            AND d.sync_txid = (e.after_value ->> 'sync_txid')::xid8
            AND hum_sync_era(d.sync_seq) = hum_sync_era((e.after_value ->> 'sync_seq')::bigint)
          ORDER BY d.kind IN ('rollover', 'replacement') DESC, d.sync_seq DESC LIMIT 1) END AS meter_decision,
  CASE WHEN e.table_name = 'automation_rule' THEN e.before_value ->> 'state' = 'new'
    OR hum_sync_era((e.before_value ->> 'state_seq')::bigint)
       <> hum_sync_era((e.after_value ->> 'state_seq')::bigint) END AS first_switch_on,
  CASE WHEN e.table_name = 'automation_rule' AND e.before_value ->> 'author_id' <> e.after_value ->> 'author_id'
    THEN (SELECT pb.after_value ->> 'name' FROM audit_entry pb
          WHERE pb.table_name = 'person' AND pb.record_id = (e.before_value ->> 'author_id')::uuid AND pb.id < e.id
          ORDER BY pb.id DESC LIMIT 1) END AS author_before`;

const JOIN_WORK_ORDER_EVENT_OF_STATUS_CHANGE = `LEFT JOIN LATERAL (
       SELECT x.kind, x.reason, x.reason_message_key, x.role, x.company_role, x.actor_name FROM work_order_event x
       WHERE e.table_name = 'work_order' AND x.work_order_id = e.record_id
         AND x.sync_txid = e.sync_txid
         AND hum_sync_era(x.sync_seq) = hum_sync_era(e.sync_seq)
         AND CASE WHEN e.action = 'create' THEN x.kind = 'created'
                  WHEN e.before_value ->> 'status' IS DISTINCT FROM e.after_value ->> 'status'
                    THEN x.kind NOT IN ('created', 'priority_changed')
                         AND x.to_status = e.after_value ->> 'status'
                  WHEN e.before_value ->> 'priority' IS DISTINCT FROM e.after_value ->> 'priority'
                    THEN x.kind = 'priority_changed'
                         AND x.to_priority::text = e.after_value ->> 'priority'
                  ELSE false END
       ORDER BY x.created_at DESC LIMIT 1) wev ON true`;

async function readRows(
  db: Db,
  viewer: Viewer,
  filter: AuditFilter,
  limit: number | null,
  rejectedBy?: Date,
  only?: string,
): Promise<Row[]> {
  const sql = new Sql();
  const base = visibleEntries(sql, viewer, only);
  const c = conditions(sql, viewer, filter);
  let after = "TRUE";
  if (filter.cursor) {
    const cursor = decodeCursor(filter.cursor);
    if (!cursor) throw new BadCursor();
    // i18n-ignore: SQL cursor predicate
    after = `(e.sort_at, e.id) < (${sql.add(cursor.at)}::timestamptz, ${sql.add(cursor.id)}::bigint)`;
  }
  if (rejectedBy)
    after += ` AND e.table_name = 'work_order_approval_decision'
      AND e.after_value ->> 'decision' = 'rejected' AND e.created_at <= ${sql.add(rejectedBy)}`;
  const people = sql.add(viewer.people);
  const buildsRules = sql.add(mayDo(viewer.held, "buildAutomationRules"));
  const namesWebhooks = sql.add(await mayNameWebhooks(db, viewer));
  const site = sql.add(viewer.siteId);
  const me = sql.add(viewer.personId);
  const keyRuleEvents = sql.add(KEY_RULE_EVENTS);
  // i18n-ignore: SQL and its LIMIT clause
  const res = await db.query<Row>(
    `WITH ${base}
     SELECT ${PAGE_COLUMNS},
       CASE WHEN e.source = 'automation_rule' AND ${buildsRules}::boolean THEN (
         SELECT r.id FROM automation_rule r
         WHERE r.id = e.source_id AND r.site_id = ${site}::uuid AND r.deleted_at IS NULL
           -- A key's list holds no rule on an approval, so it gets no id for one.
           AND (r.event = ANY (${keyRuleEvents}::text[])
             OR NOT EXISTS (SELECT 1 FROM agent a WHERE a.id::text = ${me}))) END AS rule_id,
       e.source IS NOT DISTINCT FROM 'automation_rule'
         AND ${ruleKeptFromKey(me, "e.source_id", "e", keyRuleEvents)} AS rule_kept,
       CASE WHEN e.table_name = 'automation_rule_run' AND ${namesWebhooks}::boolean THEN (
         SELECT jsonb_object_agg(w.id, w.name) FROM webhook w
         WHERE w.site_id = ${site}::uuid) END AS webhook_names,
       CASE WHEN ${people}::boolean THEN lg.email END AS actor_email,
       self.site_roles AS self_site_roles, self.company_role AS self_company_role
     FROM entries e
     LEFT JOIN LATERAL (
       SELECT x.kind, x.reason, x.role, x.company_role, x.actor_name FROM asset_event x
       WHERE e.table_name = 'asset' AND x.asset_id = e.record_id AND x.sync_txid = e.sync_txid
         AND hum_sync_era(x.sync_seq) = hum_sync_era(e.sync_seq)
       LIMIT 1) ev ON true
     ${JOIN_WORK_ORDER_EVENT_OF_STATUS_CHANGE}
     LEFT JOIN person ap
       ON ap.id = CASE WHEN e.created_by ~ ${sql.add(UUID_RE)} THEN e.created_by::uuid END
       AND ap.organisation_id = ${sql.add(viewer.organisationId)}::uuid
     LEFT JOIN login lg ON lg.person_id = ap.id
     LEFT JOIN LATERAL (
       SELECT
         (SELECT CASE WHEN mh.after_value ->> 'deleted_at' IS NULL
                      THEN ARRAY(SELECT jsonb_array_elements_text(mh.after_value -> 'roles')) END
          FROM site_member m JOIN audit_entry mh
            ON mh.table_name = 'site_member' AND mh.record_id = m.id
          WHERE m.site_id = ${site}::uuid AND m.person_id = e.created_by
            AND (mh.created_at, mh.id) < (e.created_at, e.id)
          ORDER BY mh.created_at DESC, mh.id DESC LIMIT 1) AS site_roles,
         (SELECT ph.after_value ->> 'company_role' FROM audit_entry ph
          WHERE ph.table_name = 'person' AND ph.record_id = e.subject_uuid
            AND (ph.created_at, ph.id) < (e.created_at, e.id)
          ORDER BY ph.created_at DESC, ph.id DESC LIMIT 1) AS company_role
       WHERE e.actor_role IS NULL AND e.created_by = e.subject_id
         AND e.table_name IN ('login', 'person')
     ) self ON true
     WHERE ${where(c)} AND ${after}
     ORDER BY e.sort_at DESC, e.id DESC
     ${limit === null ? "" : `LIMIT ${sql.add(limit)}`}`,
    sql.params,
  );
  return res.rows.map((row) =>
    row.rule_kept
      ? { ...row, rule_id: null, source_name: null, source_by_name: null }
      : row,
  );
}

class BadCursor extends Error {}

/** Counts by kind, source and Activity kind, each respecting every other filter. */
async function readCounts(db: Db, viewer: Viewer, filter: AuditFilter) {
  const sql = new Sql();
  const base = visibleEntries(sql, viewer);
  const { kind: _k, source: _s, activity: _a, ...others } = filter;
  const c = conditions(sql, viewer, others);
  const res = await db.query<{
    kind: string;
    source: string;
    activity: string;
    n: string;
  }>(
    `WITH ${base}
     SELECT e.kind, e.source_label AS source, e.activity, count(*) AS n
     FROM entries e WHERE ${where(c)}
     GROUP BY 1, 2, 3`,
    sql.params,
  );
  const sources = filter.source?.split(",");
  const match = {
    kind: (r: { kind: string }) => !filter.kind || r.kind === filter.kind,
    source: (r: { source: string }) => !sources || sources.includes(r.source),
    activity: (r: { activity: string }) =>
      !filter.activity || r.activity === filter.activity,
  };
  const rows = res.rows.map((r) => ({ ...r, n: Number(r.n) }));
  const sum = (keep: (r: (typeof rows)[number]) => boolean) =>
    rows.filter(keep).reduce((t, r) => t + r.n, 0);
  return {
    total: sum((r) => match.kind(r) && match.source(r) && match.activity(r)),
    byKind: (kind: string) =>
      sum((r) => r.kind === kind && match.source(r) && match.activity(r)),
    bySource: (source: string) =>
      sum((r) => r.source === source && match.kind(r) && match.activity(r)),
    byActivity: (activity: string) =>
      sum((r) => r.activity === activity && match.kind(r) && match.source(r)),
  };
}

/** The people whose entries the viewer may see, for the Person filter. */
async function readPeople(db: Db, viewer: Viewer) {
  const sql = new Sql();
  const base = visibleEntries(sql, viewer);
  const res = await db.query<{ id: string; name: string }>(
    `WITH ${base}
     SELECT p.id::text, p.name FROM person p
     WHERE p.organisation_id = ${sql.add(viewer.organisationId)}::uuid
       AND p.id::text IN (SELECT DISTINCT e.created_by FROM entries e)
     ORDER BY p.name, p.id`,
    sql.params,
  );
  return res.rows;
}

/** Whether `viewer` may know the site's webhooks by name: a person who builds rules or sets webhooks up, never an outside program (#1503). */
async function mayNameWebhooks(db: Db, viewer: Viewer): Promise<boolean> {
  if (
    !mayDo(viewer.held, "buildAutomationRules") &&
    !mayDo(viewer.held, "setUpWebhooks")
  )
    return false;
  const { rows } = await db.query<{ agent: boolean }>(
    "SELECT hum_is_agent($1) AS agent",
    [viewer.personId],
  );
  return rows[0]?.agent === false;
}

/** Names for the ids in each value whose column reads names (`readsNames`). */
async function readNames(
  db: Db,
  viewer: Viewer,
  rows: readonly Row[],
): Promise<Map<string, AuditName>> {
  const ids = new Set<string>();
  const uuid = new RegExp(UUID_RE, "i");
  const collect = (value: unknown): void => {
    if (typeof value === "string") {
      if (uuid.test(value)) ids.add(value);
    } else if (typeof value === "object" && value !== null)
      for (const [key, entry] of Object.entries(value)) {
        if (uuid.test(key)) ids.add(key);
        collect(entry);
      }
  };
  for (const row of rows)
    for (const value of [row.before_value, row.after_value])
      for (const [column, entry] of Object.entries(value ?? {})) {
        if (readsNames(row.table_name, column)) collect(entry);
        if (column !== "nameplate_ai") continue;
        for (const field of parseNameplateLedger(entry)?.fields ?? []) {
          collect(nameplateFieldId(field.key));
          collect(field.read);
        }
      }
  if (ids.size === 0) return new Map();
  const res = await db.query<{
    id: string;
    code: string | null;
    name: string;
    ord: string | null;
    choice: boolean | null;
  }>(
    `SELECT id::text, code, name, NULL::bigint AS ord, NULL::boolean AS choice FROM asset WHERE id = ANY ($1::uuid[]) AND site_id = $2
     UNION ALL SELECT id::text, code, hum_location_name(location,$4), NULL, NULL FROM location WHERE id = ANY ($1::uuid[]) AND site_id = $2
     UNION ALL SELECT id::text, NULL, name, NULL, NULL FROM asset_type WHERE id = ANY ($1::uuid[]) AND organisation_id = $3
     UNION ALL SELECT id::text, NULL, name, NULL, NULL FROM person WHERE id = ANY ($1::uuid[]) AND organisation_id = $3
     UNION ALL SELECT id::text, NULL, name, NULL, NULL FROM work_sub_type WHERE id = ANY ($1::uuid[]) AND organisation_id = $3
     UNION ALL SELECT id::text, NULL, number::text, NULL, NULL FROM import_batch WHERE id = ANY ($1::uuid[]) AND site_id = $2
     UNION ALL SELECT id::text, NULL, name, NULL, NULL FROM site_shift WHERE id = ANY ($1::uuid[]) AND site_id = $2
     UNION ALL SELECT id::text, NULL, name, NULL, NULL FROM site_crew WHERE id = ANY ($1::uuid[]) AND site_id = $2
     UNION ALL SELECT id::text, NULL, name, NULL, NULL FROM automation_rule WHERE id = ANY ($1::uuid[]) AND site_id = $2
     UNION ALL SELECT id::text, NULL, name, NULL, NULL FROM webhook
       WHERE id = ANY ($1::uuid[]) AND site_id = $2 AND $6::boolean
     UNION ALL SELECT id::text, code, title, NULL, NULL FROM pm WHERE id = ANY ($1::uuid[]) AND site_id = $2
     UNION ALL SELECT w.id::text, w.code, w.title, NULL, NULL
       FROM work_order w JOIN site s ON s.id = w.site_id
       WHERE w.id = ANY ($1::uuid[]) AND w.site_id = $2 AND ${workOrderVisibleTo("$7")}
     UNION ALL SELECT id::text, code, name, NULL, NULL FROM part
       WHERE id = ANY ($1::uuid[]) AND organisation_id = $3 AND (site_id IS NULL OR site_id = $2)
     UNION ALL SELECT p.id::text, NULL, s.name || ' · ' || b.name, NULL, NULL
       FROM part_bin p JOIN storeroom s ON s.id = p.storeroom_id AND s.site_id = p.site_id
       JOIN storeroom_bin b ON b.id = p.bin_id AND b.site_id = p.site_id
       WHERE p.id = ANY ($1::uuid[]) AND p.site_id = $2
     UNION ALL SELECT id::text, NULL, name, NULL, NULL FROM storeroom WHERE id = ANY ($1::uuid[]) AND site_id = $2
     UNION ALL SELECT id::text, NULL, name, NULL, NULL FROM storeroom_bin WHERE id = ANY ($1::uuid[]) AND site_id = $2
     UNION ALL SELECT id::text, NULL, name, NULL, NULL FROM meter WHERE id = ANY ($1::uuid[]) AND site_id = $2
     UNION ALL SELECT r.id::text, NULL, concat(r.value, ' ', m.unit), NULL, NULL
       FROM meter_reading r JOIN meter m ON m.site_id=r.site_id AND m.id=r.meter_id
       WHERE r.id = ANY ($1::uuid[]) AND r.site_id = $2
     UNION ALL SELECT id::text, NULL, title, NULL, NULL FROM checklist_step WHERE id = ANY ($1::uuid[]) AND site_id = $2
     UNION ALL SELECT c.id::text, a.code, a.name, NULL, NULL
       FROM work_order_checkpoint c JOIN asset a ON a.site_id = c.site_id AND a.id = c.asset_id
       WHERE c.id = ANY ($1::uuid[]) AND c.site_id = $2
     UNION ALL SELECT id::text, NULL, name, NULL, NULL FROM checklist_template WHERE id = ANY ($1::uuid[]) AND site_id = $2
     UNION ALL SELECT m.id::text, w.code, w.title, NULL, NULL
       FROM media m JOIN work_order w ON w.id = m.work_order_id
       WHERE m.id = ANY ($1::uuid[]) AND m.site_id = $2
     UNION ALL SELECT v.id::text, NULL, (CASE WHEN d.title_message_key IS NOT NULL THEN $5::text ELSE d.title END) || coalesce(', version ' || v.number, ''), NULL, NULL
       FROM document_version v JOIN document d ON d.id = v.document_id
       WHERE v.id = ANY ($1::uuid[]) AND v.organisation_id = $3
         AND (v.site_id = $2 OR v.site_id IS NULL)
     UNION ALL SELECT id::text, NULL, title, NULL, NULL FROM document WHERE id = ANY ($1::uuid[]) AND site_id = $2
     UNION ALL SELECT f ->> 'id', NULL, f ->> 'name', f.ord, f ->> 'kind' = 'choice'
       FROM asset_type t, jsonb_array_elements(t.fields) WITH ORDINALITY AS f(f, ord)
       WHERE t.organisation_id = $3 AND f ->> 'id' = ANY ($1::uuid[]::text[])
     UNION ALL SELECT o ->> 'id', NULL, o ->> 'label', NULL, NULL
       FROM asset_type t, jsonb_array_elements(t.fields) f,
         jsonb_array_elements(CASE WHEN jsonb_typeof(f -> 'options') = 'array'
           THEN f -> 'options' ELSE '[]'::jsonb END) o
       WHERE t.organisation_id = $3 AND o ->> 'id' = ANY ($1::uuid[]::text[])`,
    [
      [...ids],
      viewer.siteId,
      viewer.organisationId,
      sessionText("session.records.unplacedAssets"),
      sessionText("session.records.nameplatePhoto"),
      rows.some((row) => row.table_name === "automation_rule") &&
        (await mayNameWebhooks(db, viewer)),
      viewer.personId,
    ],
  );
  const photos = await db.query<{ id: string; n: number }>(
    `SELECT m.id::text, ${workPhotoNumber("m")} AS n
     FROM media m
     WHERE m.id = ANY ($1::uuid[]) AND m.site_id = $2
       AND m.kind = 'photo' AND m.comment_id IS NULL`,
    [[...ids], viewer.siteId],
  );
  const numbered = new Map(photos.rows.map((r) => [r.id, r.n]));
  const photoOrders = await db.query<{ id: string; order_id: string }>(
    `SELECT id::text, work_order_id::text AS order_id FROM media
     WHERE id = ANY ($1::uuid[]) AND site_id = $2 AND work_order_id IS NOT NULL`,
    [[...ids], viewer.siteId],
  );
  const orderOf = new Map(photoOrders.rows.map((r) => [r.id, r.order_id]));
  const words = await wordsOfOrders(db, [...ids, ...orderOf.values()]);
  return new Map(
    res.rows.map((r) => [
      r.id,
      {
        name: creditedWords(
          r.name,
          words.title(orderOf.get(r.id) ?? r.id, r.name),
        ),
        code: r.code,
        ...(numbered.has(r.id) ? { photo: numbered.get(r.id) } : {}),
        ...(r.ord === null
          ? {}
          : { typeField: { order: Number(r.ord), choice: r.choice === true } }),
      },
    ]),
  );
}

const clashed = (): string => t("server.audit.CLASHED");

/** A two-value clash Hum opened, never a late entry. */
function isClash(row: Row): boolean {
  return (
    row.table_name === "sync_conflict" &&
    row.action === "create" &&
    row.after_value.route !== "review_queue"
  );
}

/** How an entry's values read: its names, the site's clock and its actor. */
function contextOf(
  row: Row,
  names: Map<string, AuditName>,
  viewer: Viewer,
): ShowContext {
  return {
    names,
    timeZone: viewer.timeZone,
    entry: row.after_value,
    actor: { id: row.created_by, name: actorName(row) },
    ...(row.table_name === "agent_proposal"
      ? { holdReasons: holdReasonsIn(row.hold_reasons) }
      : {}),
  };
}

/** The reasons in a stored list, or Hum's own when the site had none yet. */
function holdReasonsIn(value: Record<string, unknown> | null): HoldReason[] {
  return (
    parseHoldReasons({
      ...value,
      reasons: value?.reasons ?? DEFAULT_HOLD_REASONS,
    })?.reasons ?? [...DEFAULT_HOLD_REASONS]
  );
}

function auditFieldFormat(column: string): Pick<AuditField, "format"> {
  return column === "code" || column === "serial_number"
    ? { format: "code" }
    : {};
}

/** The clashed field with what was already in Hum and what was entered, as the record reads them. */
function clashField(row: Row, context: ShowContext): AuditField {
  const table = String(row.after_value.table_name);
  const field = String(row.after_value.field);
  const label = conflictFieldLabel(table, field);
  const show = (column: string) =>
    showValue("sync_conflict", column, row.after_value[column], context);
  return {
    name: label !== field ? label : t("server.audit.clashField.name"),
    before: show("server_value"),
    after: show("client_value"),
    ...auditFieldFormat(field),
  };
}

/** A late entry kept as a note: each field it would have set, Was and Now. */
function notedFields(
  row: Row,
  context: ShowContext,
  emails: boolean,
): AuditField[] {
  const table = String(row.after_value.table_name);
  const sent = row.after_value.resolved_value;
  if (!sent || typeof sent !== "object") return [];
  const proposed =
    "kind" in sent
      ? commandFields(table, sent as Record<string, unknown>)
      : (sent as Record<string, unknown>);
  const was = (row.after_value.late_was ?? {}) as Record<string, unknown>;
  return Object.entries(proposed ?? {}).flatMap(([column, value]) => {
    if (!emails && /email/i.test(column)) return [];
    const shown = auditColumn(table, column);
    if (shown === null || shown === "hidden") return [];
    return [
      {
        name: shown.name,
        before: showValue(table, column, was[column], context),
        after:
          value === null
            ? t("server.audit.notedFields.after")
            : showValue(table, column, value, context),
        ...auditFieldFormat(column),
      },
    ];
  });
}

/** The ledger of an asset added from a nameplate photo that Hum read at least one field of (#178). */
function nameplateOf(row: Row): NameplateLedgerField[] | null {
  if (row.table_name !== "asset" || row.action !== "create") return null;
  try {
    const ledger = parseNameplateLedger(row.after_value.nameplate_ai);
    return ledger && nameplateWasRead(ledger.fields) ? ledger.fields : null;
  } catch {
    return null;
  }
}

/**
 * Field rows for an asset added from a nameplate photo: every field Hum read or
 * couldn't read in plate order, with its decision, followed by any other fields
 * on the asset as "Also added". Hum's value is before when the person changed it.
 */
function nameplateFields(
  row: Row,
  ledger: readonly NameplateLedgerField[],
  others: readonly AuditField[],
  context: ShowContext,
): AuditField[] {
  const { names } = context;
  const after = row.after_value;
  const values = (
    typeof after.field_values === "object" && after.field_values !== null
      ? after.field_values
      : {}
  ) as Record<string, unknown>;
  const typeValue = (id: string, value: unknown): string | null => {
    if (value === null || value === undefined) return null;
    if (typeof value === "boolean")
      return value
        ? t("server.audit.nameplateFields.typeValue")
        : t("server.audit.nameplateFields.typeValue.2");
    if (typeof value === "number") return String(value);
    if (typeof value === "string" && names.get(id)?.typeField?.choice)
      return names.get(value)?.name ?? notAvailable();
    return String(value);
  };
  const named = (key: string) => {
    const id = nameplateFieldId(key as NameplateLedgerField["key"]);
    if (id !== null)
      return names.get(id)?.name ?? t("server.audit.nameplateFields.named");
    return columnName("asset", key === "asset_type" ? "asset_type_id" : key);
  };
  const shown = (key: string, value: unknown) => {
    const id = nameplateFieldId(key as NameplateLedgerField["key"]);
    if (id !== null) return typeValue(id, value);
    return showValue(
      "asset",
      key === "asset_type" ? "asset_type_id" : key,
      value,
      context,
    );
  };
  const now = (key: string) => {
    const id = nameplateFieldId(key as NameplateLedgerField["key"]);
    if (id !== null) return values[id];
    return after[key === "asset_type" ? "asset_type_id" : key];
  };
  const fields: AuditField[] = [];
  for (const f of ledger) {
    if (f.decision === "left_empty") continue;
    const changed = f.decision === "edited" || f.decision === "cleared";
    fields.push({
      name: named(f.key),
      before: changed ? shown(f.key, f.read) : null,
      after: shown(f.key, now(f.key)),
      nameplate: f.decision,
      ...auditFieldFormat(f.key),
    });
  }
  const read = new Set(ledger.map((f) => named(f.key)));
  for (const field of others)
    if (
      field.name !== columnName("asset", "field_values") &&
      !read.has(field.name)
    )
      fields.push({ ...field, nameplate: "also" });
  const ledgerIds = new Set(ledger.map((f) => nameplateFieldId(f.key)));
  const extra = Object.entries(values)
    .filter(([id, value]) => !ledgerIds.has(id) && value !== null)
    .sort(
      ([a], [b]) =>
        (names.get(a)?.typeField?.order ?? Number.MAX_VALUE) -
        (names.get(b)?.typeField?.order ?? Number.MAX_VALUE),
    );
  for (const [id, value] of extra)
    fields.push({
      name: names.get(id)?.name ?? t("server.audit.nameplateFields.name"),
      before: null,
      after: typeValue(id, value),
      nameplate: "also",
    });
  return fields;
}

function intervalProposalFields(
  row: Row,
  show: (column: string, value: unknown) => string | null,
): AuditField[] {
  const values = row.after_value;
  const fields: AuditField[] = [];
  for (const [from, to] of [
    ["from_interval_days", "to_interval_days"],
    ["from_meter_interval", "to_meter_interval"],
  ] as const)
    if (values[to] !== null && values[to] !== undefined)
      fields.push({
        name: columnName(row.table_name, to),
        ...(values.state === "dismissed"
          ? {
              before: null,
              after: t("server.audit.intervalProposal.keptProposed", {
                kept: show(from, values[from]) ?? "",
                proposed: show(to, values[to]) ?? "",
              }),
            }
          : { before: show(from, values[from]), after: show(to, values[to]) }),
      });
  for (const column of ["evidence_count", "dismiss_reason"])
    if (values[column] !== null && values[column] !== undefined)
      fields.push({
        name: columnName(row.table_name, column),
        before: null,
        after: show(column, values[column]),
      });
  return fields;
}

const objectOf = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

/** A proposal's kind; an entry from before #575 always has one. */
function kindOf(after: Record<string, unknown>): AgentProposalKind {
  return agentProposalKinds.find((k) => k === after.kind) ?? "change";
}

/** A proposal's fields in order; a create's blank ones were never proposed. */
function proposalFieldNames(
  after: Record<string, unknown>,
): AgentProposalField[] {
  const proposed = objectOf(after.proposed);
  const kind = kindOf(after);
  // Editing the move can add fields (Plan to Hold) or clear them (Hold to Plan).
  // Only proposed fields have outcomes, but the trail shows both sides.
  if (kind === "status_move" && after.status === "confirmed") {
    const saved = objectOf(objectOf(after.decision).values);
    return statusProposalFields.filter(
      (field) => Object.hasOwn(proposed, field) || saved[field] != null,
    );
  }
  return sortProposalFields(
    Object.keys(proposed)
      .filter((f): f is AgentProposalField => isProposalFieldOf(kind, f))
      .filter((f) => !isCreateProposal(kind) || proposed[f] !== null),
    kind,
  );
}

const DECIDED_AS: Record<string, string> = {
  approve: "approved",
  merge: "merged",
  reject: "rejected",
};

/** A move's status is the work order's, and a hold's reason and note are the hold's (#1474). */
const STATUS_MOVE_COLUMNS: Record<
  (typeof statusProposalFields)[number],
  { table: string; column: string }
> = {
  status: { table: "work_order", column: "status" },
  move_reason: { table: "agent_proposal", column: "reason" },
  reason_key: { table: "work_order_hold", column: "reason_key" },
  note: { table: "work_order_hold", column: "note" },
};

/**
 * Where a proposed field's value takes its words: the record's own column
 * (#575). A triage proposal's fields read as the request's decision and
 * reason, and the work order it makes or joins.
 */
function proposalColumn(
  kind: AgentProposalKind,
  field: AgentProposalField,
  value: unknown,
): { table: string; column: string; value: unknown } {
  if (kind === "meter_reading") return { table: kind, column: field, value };
  if (isCommentProposal(kind))
    return { table: "comment_version", column: "body", value };
  if (kind === "status_move")
    return {
      ...STATUS_MOVE_COLUMNS[field as keyof typeof STATUS_MOVE_COLUMNS],
      value,
    };
  if (kind === "request_create")
    return { table: "request", column: field, value };
  const target = proposalTarget(kind);
  if (target !== "request") return { table: target, column: field, value };
  switch (field) {
    case "decision":
      return {
        table: "request",
        column: "state",
        value: typeof value === "string" ? DECIDED_AS[value] : value,
      };
    case "requester_reason":
      return { table: "request", column: "reject_reason", value };
    case "merge_into":
      return { table: "work_order", column: "follow_up_of", value };
    default:
      return { table: "work_order", column: field, value };
  }
}

/**
 * An agent's proposal (#572). Made: each field from the work order's value
 * to the proposed one, and the agent's reason. Confirmed or edited: the
 * agent, then each field from the proposed value to the saved one, with no
 * before where the person kept it. Rejected: the agent and the reason in
 * full. Closed or sent back: the action alone.
 */
function proposalFields(row: Row, context: ShowContext): AuditField[] {
  const after = row.after_value;
  const proposed = objectOf(after.proposed);
  const fields = proposalFieldNames(after);
  const kind = kindOf(after);
  const value = (field: AgentProposalField, from: Record<string, unknown>) => {
    const shown = proposalColumn(kind, field, from[field]);
    return showValue(shown.table, shown.column, shown.value, context);
  };
  const integration = row.program_kind === "integration";
  const own = (column: string): AuditField => {
    const words = showValue("agent_proposal", column, after[column], context);
    return {
      name:
        integration && column === "reason"
          ? t("server.audit.integration.reason")
          : columnName("agent_proposal", column),
      before: null,
      after:
        integration && column === "agent_id" && words
          ? t("server.audit.integration.named", { name: words })
          : words,
      ...(integration && column === "agent_id"
        ? { program: "integration" }
        : {}),
    };
  };
  const shown = (list: AuditField[]) =>
    list.filter((f) => f.before !== null || f.after !== null);
  if (row.action === "create") {
    const base = objectOf(after.base);
    return [
      ...shown(
        fields.map((field) => ({
          name: proposalFieldLabel(field, kind),
          before: value(field, base),
          after:
            kind === "comment_withdraw" && field === "comment"
              ? whatChanges(fields, kind)
              : value(field, proposed),
        })),
      ),
      own("reason"),
    ];
  }
  if (row.before_value?.status === after.status) return [];
  if (after.status === "rejected")
    return [own("agent_id"), own("decision_reason")];
  const closedAs = agentProposalClosedAs.find((c) => c === after.closed_as);
  if (isCommentProposal(kind) && closedAs)
    return [
      {
        name: t("server.audit.agentProposal.closedAs"),
        before: null,
        after: closedLine(row.code ?? "", closedAs),
      },
    ];
  if (after.status !== "confirmed") return [];
  const decision = objectOf(after.decision);
  const saved = objectOf(decision.values);
  const outcomes = objectOf(decision.outcomes);
  return [
    own("agent_id"),
    ...shown(
      fields.map((field) => ({
        name: proposalFieldLabel(field, kind),
        before:
          (outcomes[field] ?? "unchanged") === "unchanged"
            ? null
            : value(field, proposed),
        after:
          kind === "comment_withdraw" && field === "comment"
            ? t("server.audit.comments.withdrawn")
            : value(field, saved),
      })),
    ),
  ];
}

/** Whether a review queue entry is a count waiting for approval, not a late entry. */
function heldForApproval(entry: Record<string, unknown>): boolean {
  return isApprovalHold({
    table_name: String(entry.table_name),
    late_reason: entry.late_reason as LateReason,
  });
}

function fieldsOf(
  row: Row,
  context: ShowContext,
  emails: boolean,
  labourCost: boolean,
) {
  if (
    row.table_name === "part_bin_count" ||
    row.table_name === "part_bin_count_reversal"
  ) {
    const count = row.table_name === "part_bin_count";
    return [
      {
        name: count
          ? sessionText(
              "session.conflicts.FIELD_LABELS.part_bin_count.counted_quantity",
            )
          : sessionText(
              "session.conflicts.FIELD_LABELS.part_bin_count.proposed_adjustment",
            ),
        before: null,
        after: String(
          count ? row.after_value.counted_on_hand : row.after_value.adjustment,
        ),
      },
      {
        name: sessionText(
          "session.conflicts.FIELD_LABELS.part_bin_count.reason",
        ),
        before: null,
        after: String(row.after_value.reason),
      },
    ];
  }
  const show = (column: string, value: unknown) =>
    showValue(row.table_name, column, value, context);
  if (row.table_name === "part_transfer_site") {
    const snapshot = objectOf(row.after_value.snapshot);
    return [
      {
        name: sessionText("session.transfer.qty"),
        before: null,
        after: String(snapshot.quantity),
      },
      ...(["source", "destination"] as const).map((end) => {
        const place = objectOf(snapshot[end]);
        return {
          name:
            end === "source"
              ? sessionText("session.transfer.from")
              : sessionText("session.transfer.to"),
          before: null,
          after: [place.site_name, place.storeroom_name, place.bin_name].join(
            " / ",
          ),
        };
      }),
    ];
  }
  if (row.table_name === "label_print") {
    const values = row.after_value;
    const once = (column: string): AuditField => ({
      name: columnName(row.table_name, column),
      before: null,
      after: show(column, values[column]),
    });
    return [
      once("label_count"),
      once("size"),
      ...(values.size === "sheet" ? [once("stock")] : []),
    ];
  }
  if (row.table_name === "planner_week") {
    const values = row.after_value;
    return [
      {
        name: columnName(row.table_name, "week_start"),
        before: null,
        after: show("week_start", values.week_start),
      },
      ...(values.locked
        ? []
        : [
            {
              name: columnName(row.table_name, "unlock_reason"),
              before: null,
              after: show("unlock_reason", values.unlock_reason),
            },
          ]),
    ];
  }
  if (row.table_name === "equipment_flag") return flagFields(row, show);
  if (row.table_name === "closeout_ai_field") return aiDraftFields(row, show);
  if (row.table_name === "pm_ai_field") return pmDraftFieldRows(row, context);
  if (row.table_name === "import_proposal_decision")
    return importDecisionFields(row, show);
  if (row.table_name === "pm_ai_draft")
    return ["source_version_id", "description", "reject_reason"]
      .filter((column) => row.after_value[column] !== null)
      .map((column) => ({
        name: columnName(row.table_name, column),
        before: null,
        after: show(column, row.after_value[column]),
      }));
  if (row.table_name === "pm_interval_proposal")
    return intervalProposalFields(row, show);
  if (row.table_name === "pm_procedure") {
    const name = show("document_id", row.after_value.document_id);
    const removed = row.action === "remove";
    return [
      {
        name: columnName(row.table_name, "document_id"),
        before: removed ? name : null,
        after: removed ? null : name,
      },
    ];
  }
  if (row.table_name === "import_person") return [];
  if (row.table_name === "media") return mediaFields(row, show);
  if (DOCUMENT_TABLES.includes(row.table_name))
    return documentFields(row, show);
  if (
    row.table_name === "login" &&
    loginActionKey(row) !== "server.audit.loginAction.emailChanged"
  )
    return [];
  // Its action names the key by its last four; nothing else of it shows.
  if (row.table_name === "agent_key" || row.table_name === "agent_grant")
    return [];
  if (row.table_name === "agent_proposal") return proposalFields(row, context);
  // Its action says all of it.
  if (row.table_name === "automation_rule_run") return [];
  if (
    row.table_name === "person" &&
    row.action === "update" &&
    row.changed.includes("access_ended_at")
  ) {
    const ended = Boolean(row.after_value.access_ended_at);
    return [
      {
        name: t("server.audit.fieldsOf.name"),
        before: ended
          ? t("server.audit.fieldsOf.before")
          : t("server.audit.fieldsOf.before.2"),
        after: ended
          ? t("server.audit.fieldsOf.after")
          : t("server.audit.fieldsOf.after.2"),
      },
    ];
  }
  if (
    row.table_name === "asset_type" &&
    row.action === "update" &&
    row.changed.includes("default_pms")
  )
    return defaultPmFields(row);
  if (row.table_name === "webhook" && row.action !== "update") {
    const name = show("name", row.after_value.name);
    return [
      {
        name: columnName("webhook", "name"),
        before: row.action === "remove" ? name : null,
        after: row.action === "remove" ? null : name,
      },
    ];
  }
  if (row.table_name === "webhook_secret") {
    const until = show("works_until", row.after_value.works_until);
    return [
      {
        name: columnName("webhook_secret", "works_until"),
        before: null,
        after:
          row.action === "remove"
            ? t("server.audit.actionOf.remove")
            : (until ?? t("server.audit.actionOf.create")),
      },
    ];
  }
  if (row.table_name === "site_ai_setting") return aiFields(row, show);
  if (row.table_name === "site_mail_setting") return mailFields(row, show);
  if (row.table_name === "site_priority_setting") return priorityFields(row);
  if (row.table_name === "site_hold_reasons") return holdReasonFields(row);
  if (row.table_name === "site_stop_reasons") return stopReasonFields(row);
  if (row.table_name === "site_other_cost_setting")
    return otherCostCategoryFields(row);
  if (row.table_name === "work_order_other_cost")
    return otherCostFields(row, show);
  if (row.table_name === "site_closeout_setting")
    return closeOutSettingFields(row);
  if (row.table_name === "site_member")
    return [
      {
        name: columnName(row.table_name, "roles"),
        before: show("roles", row.before_value?.roles),
        after: show("roles", row.after_value.roles),
      },
      ...(row.after_value.may_record_stops === true ||
      row.before_value?.may_record_stops === true
        ? [
            {
              name: columnName(row.table_name, "may_record_stops"),
              before: show(
                "may_record_stops",
                row.before_value?.may_record_stops,
              ),
              after: show("may_record_stops", row.after_value.may_record_stops),
            },
          ]
        : []),
    ];

  const fields: AuditField[] = [];
  // What becomes of an approval names the rule that asked. Why it ended says
  // that in its own words.
  if (
    row.table_name === "work_order_approval" &&
    row.action === "update" &&
    row.after_value.state !== "ended"
  )
    fields.push({
      name: columnName(row.table_name, "rule_name"),
      before: null,
      after: show("rule_name", row.after_value.rule_name),
    });
  // Both snapshots redact the address. Only its version tells us it changed.
  if (
    row.table_name === "webhook" &&
    objectOf(row.before_value?.field_versions).address !==
      objectOf(row.after_value.field_versions).address
  )
    fields.push({
      name: webText("web.webhooks.field.address"),
      before: null,
      after: t("server.audit.flagFields.after.2"),
    });
  if (
    row.action === "remove" ||
    (row.action === "restore" && row.table_name !== "restore_completion")
  ) {
    const removed = row.action === "remove";
    fields.push({
      name:
        row.table_name === "asset_type"
          ? t("server.audit.fieldsOf.name.2")
          : t("server.audit.fieldsOf.name.3"),
      before: removed
        ? t("server.audit.fieldsOf.before.3")
        : t("server.audit.fieldsOf.before.4"),
      after: removed
        ? t("server.audit.fieldsOf.after.3")
        : t("server.audit.fieldsOf.after.4"),
    });
  }
  // A late entry shows why it was late, a reject's reason and, kept as a
  // note, what it would have set; its other columns are the queue's.
  const late =
    row.table_name === "sync_conflict" &&
    row.after_value.route === "review_queue";
  if (
    late &&
    row.changed.includes("resolved_value") &&
    row.after_value.resolution === "noted"
  )
    fields.push(...notedFields(row, context, emails));
  for (const key of row.changed) {
    if (late && key !== "late_reason" && key !== "reject_reason") continue;
    if (row.table_name === "work_order" && key === "readiness") {
      if (row.action !== "create")
        fields.push(
          ...readinessFields(
            row.before_value?.readiness,
            row.after_value.readiness,
          ),
        );
      continue;
    }
    // Its author is who the entry names, and a resume needs no reason.
    if (
      row.table_name === "automation_rule" &&
      ((key === "author_id" && row.action === "create") ||
        (key === "hum_reason" && row.after_value.hum_reason === null))
    )
      continue;
    if (!emails && /email/i.test(key)) continue;
    if (
      row.table_name === "pm" &&
      key === "start_on" &&
      row.after_value.start_on_chosen === false
    )
      continue;
    if (
      row.action === "create" &&
      row.after_value[key] === false &&
      (key === "parts_kit_marked_ready" ||
        key === "parts_non_stock_pending" ||
        key === "allow_reserved_as_kitted")
    )
      continue;
    if (STOP_TABLES.includes(row.table_name)) {
      if (key === "answered") {
        fields.push(...answeredAgain(row, show));
        continue;
      }
      // Nobody answered: the default Unknown is not an answer (#1736).
      if (
        key === "failed" &&
        row.action === "create" &&
        !objectOf(row.after_value.answered).failed
      )
        continue;
    }
    const column = auditColumn(row.table_name, key);
    if (column === null || column === "hidden") continue;
    if (
      row.table_name === "site" &&
      key === "cost_target_monthly" &&
      !labourCost
    ) {
      // Both sides read the same, so nobody learns if one was set or cleared.
      if (row.action === "create") continue;
      const words = t("server.audit-columns.labourHidden");
      fields.push({ name: column.name, before: words, after: words });
      continue;
    }
    const render = (snapshot: Record<string, unknown> | null) => {
      if (
        row.table_name === "webhook" &&
        key === "off_reason" &&
        snapshot?.off_reason === null
      )
        return t("server.audit.onOff.2");
      const words = showValue(
        row.table_name,
        key,
        snapshot?.[key],
        (row.table_name === "site" || row.table_name === "pm") && snapshot
          ? { ...context, entry: snapshot }
          : context,
      );
      if (row.table_name === "location" && key === "name")
        return recordText(snapshot?.name_message_key, words);
      return row.table_name === "work_order_closeout" && words !== null
        ? recordText(recordKeyAt(snapshot?.pick_message_keys, key), words)
        : words;
    };
    // Whoever resumed a rule became its author: both by the names they had then.
    const takenOver =
      row.table_name === "automation_rule" && key === "author_id";
    const before = (takenOver && row.author_before) || render(row.before_value);
    const after = takenOver ? actorName(row) : render(row.after_value);
    if (row.action === "create" && after === null) continue;
    const name =
      row.table_name === "work_order" &&
      row.action === "create" &&
      key === "priority"
        ? auditDisplayWords.priorityGiven
        : late && key === "late_reason" && heldForApproval(row.after_value)
          ? t("server.audit.fieldsOf.why_held")
          : column.name;
    fields.push({ name, before, after, ...auditFieldFormat(key) });
  }
  if (row.confirmed_by)
    fields.push({
      name: row.confirmed_by.edited
        ? t("server.audit.reading.editedAndConfirmedBy")
        : t("server.audit.reading.confirmedBy"),
      before: null,
      after: row.confirmed_by.name,
    });
  const ledger = nameplateOf(row);
  return ledger ? nameplateFields(row, ledger, fields, context) : fields;
}

type Show = (column: string, value: unknown) => string | null;

/** A drafted value in words: a close-out field as the close-out shows it, a follow-up as the work order it makes. */
function draftValueWords(field: string, value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (field === "follow_up") {
    const title = (value as { title?: unknown }).title;
    return typeof title === "string"
      ? t("server.audit.draftValue.followUp", { title })
      : null;
  }
  return showValue("work_order_closeout", field, value, {
    names: new Map(),
    timeZone: "UTC",
    entry: {},
    actor: { id: "", name: "" },
  });
}

/**
 * One decision on a drafted field (AI rule 6, #165): the field with Hum's
 * draft before and the saved value after when edited or left out, the
 * saved value alone when confirmed, and for whom and why in someone's place.
 */
function aiDraftFields(row: Row, show: Show): AuditField[] {
  const after = row.after_value;
  const field = String(after.field);
  const name = proposalFieldLabels[field as ProposalField] ?? notAvailable();
  const decision = after.decision;
  const fields: AuditField[] = [
    {
      name,
      before:
        decision === "confirmed"
          ? null
          : draftValueWords(field, after.ai_value),
      after:
        decision === "dismissed"
          ? t("server.audit.draftValue.notUsed")
          : draftValueWords(field, after.saved_value),
    },
  ];
  for (const column of ["decided_for", "confirm_reason", "confirm_note"])
    if (after[column] !== null && after[column] !== undefined)
      fields.push({
        name: columnName(row.table_name, column),
        before: null,
        after: show(column, after[column]),
      });
  return fields;
}

/** `File 1, sheet 2, column 3`, from an import proposal's target `f1s2c3`. */
function importPlace(target: unknown): string {
  const [file = "", sheet = "", column = ""] =
    String(target).match(/\d+/g) ?? [];
  return column
    ? t("server.audit.importProposal.column", { file, sheet, column })
    : t("server.audit.importProposal.sheet", { file, sheet });
}

function importKindWords(kind: unknown): string {
  switch (kind) {
    case "asset":
      return t("server.audit.importProposal.kind.asset");
    case "location":
      return t("server.audit.importProposal.kind.location");
    case "part":
      return t("server.audit.importProposal.kind.part");
    case "person":
      return t("server.audit.importProposal.kind.person");
    case "meter":
      return t("server.audit.importProposal.kind.meter");
    case "pm":
      return t("server.audit.importProposal.kind.pm");
    case "work_order":
      return t("server.audit.importProposal.kind.work_order");
    case "left_out":
      return t("server.audit.importProposal.kind.left_out");
    default:
      return notAvailable();
  }
}

/** An import's fields that aren't a column of the record's own table by that name. */
const IMPORT_FIELD_COLUMNS: Record<string, [table: string, column: string]> = {
  "asset.parent": ["asset", "parent_id"],
  "asset.location": ["asset", "location_id"],
  "location.parent": ["location", "parent_id"],
  "part.storeroom": ["part_opening_balance", "storeroom_id"],
  "part.bin": ["part_opening_balance", "bin_id"],
  "part.quantity": ["part_opening_balance", "quantity"],
  "part.unit_cost": ["part_opening_balance", "unit_cost"],
  "person.email": ["login", "email"],
  "person.rate": ["labour_rate", "rate"],
  "meter.asset": ["pm", "asset_id"],
  "meter.meter_kind": ["meter", "kind"],
  "pm.asset": ["pm", "asset_id"],
  "pm.meter": ["pm", "meter_id"],
};

/** The name of an import's field that no column of Hum's has by itself. */
function importOwnField(word: string): string | null {
  switch (word) {
    case "meter.latest_reading":
      return t("server.audit.importProposal.field.latest_reading");
    case "pm.name":
      return t("server.audit.importProposal.field.old_name");
    case "pm.first_due":
      return t("server.audit.importProposal.field.first_due");
    case "pm.last_done_on":
      return t("server.audit.importProposal.field.last_done_on");
    case "pm.last_done_reading":
      return t("server.audit.importProposal.field.last_done_reading");
    case "pm.steps":
      return t("server.audit.importProposal.field.steps");
    case "pm.checklist":
      return t("server.audit.importProposal.field.checklist");
    case "pm.procedure":
      return t("server.audit.importProposal.field.procedure");
    default:
      return null;
  }
}

/** The name of a proposal's `asset.name`. */
function importFieldWords(word: string): string {
  const [kind = "", field = ""] = word.split(".");
  // A person can replace a proposal with a by-hand field.
  if (kind === "work_order") {
    const used = importFields[kind].find((name) => name === field);
    if (!used) return notAvailable();
    if (used === "name") return t("server.audit.importProposal.field.title");
    return t(`server.audit.importProposal.field.${used}`);
  }
  return field === "attachments"
    ? t("server.audit.importProposal.attachments")
    : (importOwnField(word) ??
        columnName(...(IMPORT_FIELD_COLUMNS[word] ?? [kind, field])));
}

function importProposalWords(about: unknown, value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (about === "split") {
    const { column, choices } = value as {
      column: string;
      choices: { value: string; kind: string }[];
    };
    return [
      importPlace(column),
      ...choices.map((choice) =>
        t("server.audit.importProposal.choice", {
          value: choice.value,
          kind: importKindWords(choice.kind),
        }),
      ),
    ].join(" · ");
  }
  if (about === "value") {
    const { value: word, means } = value as { value: string; means: string[] };
    return means
      .map((answer) => {
        const [field = "", to = ""] = answer.split(":");
        return t("server.audit.importProposal.means", {
          value: word,
          field: importFieldWords(field),
          to: proposedWord(to),
        });
      })
      .join(", ");
  }
  if (about === "type") {
    const { contains, type } = value as { contains: string; type: string };
    return t("server.audit.importProposal.typeRule", {
      contains: proposedWord(contains),
      type:
        assetTypeDrawings.find(({ id }) => id === type)?.name ??
        t("server.audit.importProposal.ownType"),
    });
  }
  if (about === "parents") {
    const { column, changed } = value as { column: string; changed?: number };
    return [
      importPlace(column),
      ...(changed
        ? [t("server.audit.importProposal.answered", { count: changed })]
        : []),
    ].join(" · ");
  }
  const words = value as string[];
  if (about === "kinds") return words.map(importKindWords).join(", ");
  return words
    .map((word) =>
      t("server.audit.importProposal.field", {
        kind: importKindWords(word.split(".")[0]),
        field: importFieldWords(word),
      }),
    )
    .join(", ");
}

/** What stands in a decision for words Hum doesn't keep, as a person reads it. */
const proposedWord = (word: string): string =>
  word === "other"
    ? t("server.audit.importProposal.ownWords")
    : word === "left_out"
      ? t("server.audit.importProposal.kind.left_out")
      : word;

function importProposalAbout(about: unknown): string {
  switch (about) {
    case "kinds":
      return t("server.audit.importProposal.kinds");
    case "split":
      return t("server.audit.importProposal.split");
    case "value":
      return t("server.audit.importProposal.value");
    case "type":
      return t("server.audit.importProposal.type");
    case "parents":
      return t("server.audit.importProposal.parents");
    default:
      return t("server.audit.importProposal.fills");
  }
}

/** One decision on what Hum proposed for an import (Import rule 23), as `aiDraftFields` shows a draft's. */
function importDecisionFields(row: Row, show: Show): AuditField[] {
  const { about, decision, proposed, used, target } = row.after_value;
  return [
    {
      name: importProposalAbout(about),
      before:
        decision === "accepted" ? null : importProposalWords(about, proposed),
      after:
        decision === "rejected"
          ? t("server.audit.draftValue.notUsed")
          : importProposalWords(about, used),
    },
    {
      name: t("server.audit.importProposal.place"),
      before: null,
      after: importPlace(target),
    },
    ...["row_count", "batch_id"].map((column) => ({
      name: columnName(row.table_name, column),
      before: null,
      after: show(column, row.after_value[column]),
    })),
  ];
}

function pmDraftFieldName(key: string): string {
  const [list, place] = key.split(".");
  if (!place) return columnName("pm", key);
  return list === "checklist"
    ? t("server.audit.pmDraft.step", { place })
    : t("server.audit.pmDraft.part", { place });
}

const PM_DRAFT_STEP_COLUMNS = [
  "title",
  "section",
  "kind",
  "required",
  "reading_min",
  "reading_max",
  "reading_unit",
];

function pmDraftFieldRows(row: Row, context: ShowContext): AuditField[] {
  const { field, decision, ai_value, saved_value, source } = row.after_value;
  const key = String(field);
  const drafted = decision === "confirmed" ? null : ai_value;
  const gone = t("server.audit.pmDraft.notInPm");
  const asDrafted = t("server.audit.pmDraft.asDrafted");
  const missing =
    decision === "cleared" ? gone : decision === "undone" ? asDrafted : null;
  const fields: AuditField[] = [];
  if (key.startsWith("checklist.")) {
    const was = (drafted ?? {}) as Record<string, unknown>;
    const now = (saved_value ?? {}) as Record<string, unknown>;
    const words = (value: unknown, column: string) =>
      value === undefined || value === null || value === ""
        ? null
        : showValue("checklist_step", column, value, context);
    for (const column of PM_DRAFT_STEP_COLUMNS) {
      const before = words(was[column], column);
      const after = words(now[column], column);
      if (column !== "title" && (missing || before === after)) continue;
      fields.push({
        name: columnName("checklist_step", column),
        before,
        after: missing ?? after,
      });
    }
  } else {
    const list = key.startsWith("parts.");
    const words = (value: unknown) =>
      value === undefined || value === null
        ? null
        : showValue(
            "pm",
            list ? "parts" : key,
            list ? [value] : value,
            context,
          );
    fields.push({
      name: pmDraftFieldName(key),
      before: words(drafted),
      after: missing ?? words(saved_value),
    });
  }
  const cited = source as PmDraftSource | null;
  if (cited)
    fields.push({
      name: t("server.audit.pmDraft.source"),
      before: null,
      after:
        cited.kind === "page"
          ? t("server.audit.pmDraft.page", {
              page: cited.page,
              quote: cited.quote,
            })
          : t("server.audit.pmDraft.words", { quote: cited.quote }),
    });
  return fields;
}

/** Each readiness check a change touched (#159): its state before and after, and the note given. */
function readinessFields(was: unknown, now: unknown): AuditField[] {
  const before = readinessOf(was);
  const after = readinessOf(now);
  const fields: AuditField[] = [];
  for (const check of readinessChecks) {
    const b = before.find((c) => c.check === check);
    const a = after.find((c) => c.check === check);
    if (readinessStateWords(b) === readinessStateWords(a)) continue;
    fields.push({
      name: readinessCheckLabels[check],
      before: readinessStateWords(b),
      after: readinessStateWords(a),
    });
    if (a?.note && a.marked_at !== b?.marked_at)
      fields.push({
        name: t("server.audit.readinessFields.name"),
        before: null,
        after: a.note,
      });
  }
  return fields;
}

/** The title of a readiness change: a mark, a set back, or which checks apply. */
function readinessAction(was: unknown, now: unknown): string {
  const before = readinessOf(was);
  const after = readinessOf(now);
  const same =
    before.length === after.length &&
    before.every((c, i) => c.check === after[i]?.check);
  if (!same) return t("server.audit.readinessAction");
  const marked = after.find((c, i) => c.met !== before[i]?.met);
  if (!marked) return t("server.audit.readinessAction");
  return marked.met
    ? t("server.audit.readinessAction.2")
    : t("server.audit.readinessAction.3");
}

/**
 * What an automation rule did to a work order, with its value and the rule's
 * name as it was then (Automation rule 10); null for any other entry.
 */
function ruleAction(
  row: Row,
  names: ReadonlyMap<string, AuditName>,
): string | null {
  const rule = row.source_name;
  if (row.source !== "Automation rule" || rule === null) return null;
  const after = row.after_value;
  const nameIn = (column: string) => {
    const id = after[column];
    return typeof id === "string" ? names.get(id)?.name : undefined;
  };
  if (row.table_name === "checklist_step" && row.action === "create") {
    const name = nameIn("from_template_id");
    return name
      ? t("server.audit.ruleAction.checklist", { name, rule })
      : t("server.audit.ruleAction.step", { rule });
  }
  if (row.table_name !== "work_order" || row.action !== "update") return null;
  if (row.changed.includes("readiness")) {
    const before = readinessOf(row.before_value?.readiness);
    const checks = readinessOf(after.readiness)
      .map(({ check }) => check)
      .filter((check) => !before.some((c) => c.check === check));
    return checks.length > 0
      ? t("server.audit.ruleAction.readiness", {
          rule,
          checks: checkList(checks),
        })
      : null;
  }
  const lead = row.changed.includes("lead_id") && nameIn("lead_id");
  if (lead) return t("server.audit.ruleAction.lead", { name: lead, rule });
  const crew = row.changed.includes("crew_id") && nameIn("crew_id");
  if (crew) return t("server.audit.ruleAction.crew", { name: crew, rule });
  const subType = row.changed.includes("sub_type_id") && nameIn("sub_type_id");
  if (subType)
    return t("server.audit.ruleAction.subType", { name: subType, rule });
  return null;
}

/** A flag's entry: what was sent, and how it was handled. A photo shows as words, never bytes. */
function flagFields(row: Row, show: Show): AuditField[] {
  const before = row.action === "create" ? {} : (row.before_value ?? {});
  const after = row.after_value;
  const changed = new Set(
    row.action === "create" ? Object.keys(after) : row.changed,
  );
  const fields: AuditField[] = [];
  const add = (column: string, was: unknown, now: unknown) => {
    const field = {
      name: columnName("equipment_flag", column),
      before: show(column, was),
      after: show(column, now),
    };
    if (field.before !== field.after) fields.push(field);
  };
  for (const column of ["name", "location_id", "near_asset_id", "note"])
    if (changed.has(column)) add(column, before[column], after[column]);
  if (changed.has("photo_id") && before.photo_id !== after.photo_id)
    fields.push({
      name: columnName("equipment_flag", "photo_id"),
      before: null,
      after: !after.photo_id
        ? t("server.audit.flagFields.after")
        : before.photo_id
          ? t("server.audit.flagFields.after.2")
          : t("server.audit.flagFields.after.3"),
    });
  if (row.action !== "create" && changed.has("status")) {
    add("status", before.status, after.status);
    if (after.asset_id) add("asset_id", null, after.asset_id);
    if (after.withdrawn)
      fields.push({
        name: columnName("equipment_flag", "withdrawn"),
        before: null,
        after: t("server.audit.flagFields.after.4", {
          value:
            typeof after.handled_by_name === "string"
              ? after.handled_by_name
              : "",
        }).trim(),
      });
    else if (after.reason || before.reason)
      add("reason", before.reason, after.reason);
    if (after.photo_on_asset) add("photo_on_asset", null, true);
  }
  return fields;
}

/** Each cell and target that changed, from the defaults when it is the site's first save. */
function priorityFields(row: Row): AuditField[] {
  const read = (value: Record<string, unknown> | null) =>
    parsePrioritySetting({ ...value, version: 0 }) ?? defaultPrioritySetting;
  const was = read(row.before_value);
  const now = read(row.after_value);
  const fields: AuditField[] = [];
  for (const urgency of urgencies)
    for (const level of criticalityLevels) {
      const before = was.priority_table[urgency][level];
      const after = now.priority_table[urgency][level];
      if (before !== after)
        fields.push({
          name: t("server.audit.priorityFields.name", {
            urgencyLabels: urgencyLabels[urgency],
            level,
          }),
          before: t("server.audit.priorityFields.before", { before }),
          after: t("server.audit.priorityFields.after", { after }),
        });
    }
  for (const p of priorities)
    if (was.targets[p] !== now.targets[p])
      fields.push({
        name: t("server.audit.priorityFields.name.2", { p }),
        before: targetText(was.targets[p]),
        after: targetText(now.targets[p]),
      });
  return fields;
}

/**
 * Each work type's required fields and Close automatically that changed,
 * and each list entry added, renamed, retired or restored, from the
 * defaults when it is the site's first save (#162).
 */
function closeOutSettingFields(row: Row): AuditField[] {
  const read = (value: Record<string, unknown> | null) =>
    parseCloseOutSetting({ ...value, version: 0 }) ?? defaultCloseOutSetting;
  const was = read(row.before_value);
  const now = read(row.after_value);
  const fields: AuditField[] = [];
  const ruleText = (rule: CloseOutRule) =>
    [
      rule.required.length === 0
        ? t("server.audit.closeOutSettingFields.ruleText")
        : rule.required.map((f) => closeOutFieldLabels[f]).join(", "),
      ...(rule.close_automatically
        ? [t("server.audit.closeOutSettingFields.ruleText.2")]
        : []),
    ].join(" · ");
  const state = (e: PickEntry) =>
    e.retired_at === null
      ? e.name
      : t("server.audit.closeOutSettingFields.state", { name: e.name });
  const changed = (
    name: string,
    before: readonly PickEntry[],
    after: readonly PickEntry[],
  ) => {
    const old = new Map(before.map((e) => [e.key, e]));
    for (const e of after) {
      const prior = old.get(e.key);
      if (!prior || state(prior) !== state(e))
        fields.push({
          name,
          before: prior ? state(prior) : null,
          after: state(e),
        });
    }
  };
  for (const type of workTypes) {
    const before = was.rules[type];
    const after = now.rules[type];
    if (
      before.close_automatically !== after.close_automatically ||
      before.required.length !== after.required.length ||
      before.required.some((field) => !after.required.includes(field))
    )
      fields.push({
        name: t("server.audit.closeOutSettingFields.ruleName", {
          type: workTypeLabels[type],
        }),
        before: ruleText(before),
        after: ruleText(after),
      });
    for (const which of pickLists)
      changed(
        t("server.audit.closeOutSettingFields.pickName", {
          type: workTypeLabels[type],
          field: closeOutFieldLabels[which].toLowerCase(),
        }),
        was.lists[type][which],
        now.lists[type][which],
      );
  }
  changed(t("server.failedComponent.list"), was.components, now.components);
  return fields;
}

/** Each hold reason added, renamed, retired or restored, in words (#158). */
function holdReasonFields(row: Row): AuditField[] {
  const was = new Map(holdReasonsIn(row.before_value).map((r) => [r.key, r]));
  const fields: AuditField[] = [];
  const state = (r: HoldReason) =>
    r.retired_at === null
      ? r.name
      : t("server.audit.holdReasonFields.state", { name: r.name });
  for (const r of holdReasonsIn(row.after_value)) {
    const old = was.get(r.key);
    if (!old || state(old) !== state(r))
      fields.push({
        name: t("server.audit.holdReasonFields.name"),
        before: old ? state(old) : null,
        after: state(r),
      });
  }
  return fields;
}

const STOP_TABLES = ["asset_downtime", "stop_observation", "stop_answer"];

/**
 * A report filed with this stop became one of its own and took its answer
 * along (#1736). Nothing else takes away an answer without correcting it, or
 * puts one back with someone else's name.
 */
function answerLeft(row: Row): boolean {
  const was = objectOf(row.before_value?.answered);
  const now = objectOf(row.after_value.answered);
  const before = {
    stop_reason: null,
    failed: "unknown" as const,
    component: null,
    ...stopAnswersOf(row.before_value ?? {}),
    answered: {},
  };
  return answerFields.some((field) => {
    if (was[field] === undefined) return false;
    if (now[field] === undefined) return true;
    const stamp = objectOf(now[field]);
    return (
      JSON.stringify(was[field]) !== JSON.stringify(now[field]) &&
      stamp.corrected !== true &&
      (stamp.by !== row.created_by || !answerOpen(before, field))
    );
  });
}

/**
 * Answers about a stop that were given and changed no value (#1736): that
 * nobody knows, or a Supervisor settling the one that was there.
 */
function answeredAgain(row: Row, show: Show): AuditField[] {
  const was = objectOf(row.before_value?.answered);
  const now = objectOf(row.after_value.answered);
  return answerFields
    .filter(
      (field) =>
        !row.changed.includes(field) &&
        now[field] !== undefined &&
        JSON.stringify(was[field]) !== JSON.stringify(now[field]),
    )
    .map((field) => ({
      name: columnName(row.table_name, field),
      before: was[field] ? show(field, row.before_value?.[field]) : null,
      after: show(field, row.after_value[field]),
    }));
}

/** Each reason for a stop added, renamed, retired or restored (#1736). */
function stopReasonFields(row: Row): AuditField[] {
  const read = (value: Record<string, unknown> | null) =>
    parseStopReasons(value)?.reasons ?? [];
  const was = new Map(read(row.before_value).map((r) => [r.key, r]));
  const fields: AuditField[] = [];
  const state = (r: SiteStopReason) =>
    r.retired_at === null
      ? r.name
      : t("server.audit.holdReasonFields.state", { name: r.name });
  for (const r of read(row.after_value)) {
    const old = was.get(r.key);
    if (!old || state(old) !== state(r))
      fields.push({
        name: t("server.audit.stopReasonFields.name"),
        before: old ? state(old) : null,
        after: state(r),
      });
  }
  return fields;
}

/** Each other-cost category added, renamed, retired or restored (#416). */
function otherCostCategoryFields(row: Row): AuditField[] {
  const read = (value: Record<string, unknown> | null) =>
    (value && parseOtherCostCategories(value)?.categories) ?? [
      ...DEFAULT_OTHER_COST_CATEGORIES,
    ];
  const was = new Map(read(row.before_value).map((c) => [c.key, c]));
  const fields: AuditField[] = [];
  const state = (c: OtherCostCategory) =>
    c.retired_at === null
      ? c.name
      : t("server.audit.holdReasonFields.state", { name: c.name });
  for (const c of read(row.after_value)) {
    const old = was.get(c.key);
    if (!old || state(old) !== state(c))
      fields.push({
        name: t("server.audit.otherCost.categoryName"),
        before: old ? state(old) : null,
        after: state(c),
      });
  }
  return fields;
}

/**
 * An other cost added, or a Supervisor's correction with what the line was
 * (rule 5): the category as it was named when saved.
 */
function otherCostFields(row: Row, show: Show): AuditField[] {
  const before = row.before_value;
  const after = row.after_value;
  const fields: AuditField[] = [];
  const amount = (value: unknown) =>
    typeof value === "string" || typeof value === "number"
      ? Number(value).toFixed(2)
      : null;
  const pairs: [string, (v: Record<string, unknown>) => string | null][] = [
    ["description", (v) => show("description", v.description)],
    ["amount", (v) => amount(v.amount)],
    [
      "category_key",
      (v) =>
        recordText(
          v.category_message_key,
          typeof v.category_name === "string" ? v.category_name : null,
        ),
    ],
    [
      "receipt_media_id",
      (v) => (v.receipt_media_id ? t("server.audit.otherCost.receipt") : null),
    ],
  ];
  for (const [column, words] of pairs) {
    const now = words(after);
    const was = before ? words(before) : null;
    if (before ? was === now : now === null) continue;
    fields.push({
      name: columnName(row.table_name, column),
      before: was,
      after: now,
    });
  }
  if (after.reason)
    fields.push({
      name: columnName(row.table_name, "reason"),
      before: null,
      after: show("reason", after.reason),
    });
  return fields;
}

/** A labour setting snapshot; before the site's first save, the defaults. */
function labourSettingOf(value: Record<string, unknown> | null): LabourSetting {
  return (value && parseLabourSetting(value)) ?? defaultLabourSetting;
}

function labourAction(row: Row): string {
  const after = row.after_value;
  switch (row.table_name) {
    case "site_labour_setting": {
      const was = labourSettingOf(row.before_value).labour_cost_open;
      const now = after.labour_cost_open === true;
      if (was === now) return t("server.audit.labour.categoriesChanged");
      return now
        ? t("server.audit.labour.opened")
        : t("server.audit.labour.closed");
    }
    case "labour_rate": {
      const ended = after.rate === null;
      if (after.kind === "site_default")
        return ended
          ? t("server.audit.labour.defaultRateEnded")
          : t("server.audit.labour.defaultRateSet");
      if (after.kind === "guest_default")
        return ended
          ? t("server.audit.labour.guestRateEnded")
          : t("server.audit.labour.guestRateSet");
      return ended
        ? t("server.audit.labour.rateEnded")
        : t("server.audit.labour.rateSet");
    }
    default:
      return t("server.audit.labour.corrected");
  }
}

/**
 * Labour cost entries (#416) as this reader may see them (rule 7): a rate
 * shows only to those who may see rates, and as Hidden to everyone else.
 */
function labourFields(
  row: Row,
  context: ShowContext,
  viewer: Viewer,
): AuditField[] {
  const show = (column: string, value: unknown) =>
    showValue(row.table_name, column, value, context);
  const after = row.after_value;
  if (row.table_name === "site_labour_setting") {
    const was = labourSettingOf(row.before_value);
    const now = labourSettingOf(after);
    const fields: AuditField[] = [];
    if (was.labour_cost_open !== now.labour_cost_open)
      fields.push({
        name: columnName(row.table_name, "labour_cost_open"),
        before: show("labour_cost_open", was.labour_cost_open),
        after: show("labour_cost_open", now.labour_cost_open),
      });
    const state = (c: LabourSetting["categories"][number]) =>
      c.retired_at === null
        ? t("server.audit.labour.category", {
            name: c.name,
            multiplier: c.multiplier,
          })
        : t("server.audit.labour.categoryRetired", {
            name: c.name,
            multiplier: c.multiplier,
          });
    const old = new Map(was.categories.map((c) => [c.key, c]));
    for (const c of now.categories) {
      const prior = old.get(c.key);
      if (!prior || state(prior) !== state(c))
        fields.push({
          name: t("server.audit.labour.categoryName"),
          before: prior ? state(prior) : null,
          after: state(c),
        });
    }
    return fields;
  }
  const rateWords = (value: unknown) =>
    !viewer.labour.rates
      ? t("server.audit-columns.labourHidden")
      : // A snapshot keeps the numeric rate as a JSON number.
        typeof value === "string" || typeof value === "number"
        ? t("server.audit.labour.rate", {
            rate: Number(value).toFixed(2),
            currency: viewer.currency,
          })
        : t("server.audit.labour.noRate");
  if (row.table_name === "labour_rate")
    return [
      ...(after.kind === "person"
        ? [
            {
              name: columnName(row.table_name, "person_id"),
              before: null,
              after: show("person_id", after.person_id),
            },
          ]
        : []),
      {
        name: columnName(row.table_name, "rate"),
        before: null,
        after: rateWords(after.rate),
      },
      {
        name: columnName(row.table_name, "effective_from"),
        before: null,
        after: show("effective_from", after.effective_from),
      },
    ];
  // A Supervisor's correction (rule 8): the category it was and is now.
  const category = (value: unknown) =>
    typeof value === "string"
      ? (viewer.labourSetting.categories.find((c) => c.key === value)?.name ??
        notAvailable())
      : null;
  return [
    {
      name: columnName(row.table_name, "person_id"),
      before: null,
      after: show("person_id", after.person_id),
    },
    {
      name: columnName(row.table_name, "category_key"),
      before: category(row.before_value?.category_key),
      after: category(after.category_key),
    },
    {
      name: columnName(row.table_name, "reason"),
      before: null,
      after: show("reason", after.reason),
    },
  ];
}

const onOff = (on: boolean) =>
  on ? t("server.audit.onOff.2") : t("server.audit.onOff");

function mailFields(row: Row, show: Show): AuditField[] {
  const fields: AuditField[] = [];
  for (const column of [
    "host",
    "port",
    "security",
    "username",
    "from_name",
    "from_address",
  ]) {
    if (!row.changed.includes(column)) continue;
    const before = show(column, row.before_value?.[column]);
    const after = show(column, row.after_value[column]);
    if (before === null && after === null) continue;
    fields.push({
      name: columnName("site_mail_setting", column),
      before,
      after,
    });
  }
  const previous = row.before_value?.password_generation ?? null;
  const current = row.after_value.password_generation ?? null;
  if (previous !== current) {
    fields.push({
      name: t("server.audit.mail.password"),
      before: null,
      after: t(
        current === null
          ? "server.audit.mail.passwordRemoved"
          : previous === null
            ? "server.audit.mail.passwordSet"
            : "server.audit.mail.passwordReplaced",
      ),
    });
  }
  return fields;
}

function aiFields(row: Row, show: Show): AuditField[] {
  const before = row.before_value ?? {};
  const after = row.after_value;
  const changed = new Set(row.changed);
  const fields: AuditField[] = [];
  for (const column of ["mode", "profile_label"])
    if (changed.has(column))
      fields.push({
        name: columnName("site_ai_setting", column),
        before: show(column, before[column]),
        after: show(column, after[column]),
      });
  if (changed.has("secret_replaced_at") && after.secret_replaced_at)
    fields.push({
      name:
        after.slot_mode === "own_key"
          ? t("server.audit.aiFields.name")
          : t("server.audit.aiFields.name.2"),
      before: null,
      after: t("server.audit.aiFields.after"),
    });
  if (changed.has("features")) {
    const was = (before.features ?? {}) as Record<string, unknown>;
    const now = (after.features ?? {}) as Record<string, unknown>;
    for (const feature of aiFeatures) {
      const wasOn = aiFeatureOn(feature, was[feature]);
      const isOn = aiFeatureOn(feature, now[feature]);
      if (isOn !== wasOn)
        fields.push({
          name: AI_FEATURES[feature].label,
          before: onOff(wasOn),
          after: onOff(isOn),
        });
    }
  }
  return fields;
}

/** A photo or recording's create shows its size and length; later entries say it all in their title. */
function mediaFields(row: Row, show: Show): AuditField[] {
  if (row.changed.includes("missing_reason"))
    return [
      {
        name: columnName("media", "missing_reason"),
        before: show("missing_reason", row.before_value?.missing_reason),
        after: show("missing_reason", row.after_value.missing_reason),
      },
    ];
  if (row.action !== "create") return [];
  const values = row.after_value;
  return [
    "byte_size",
    ...(values.duration_ms == null ? [] : ["duration_ms"]),
  ].map((column) => ({
    name: columnName("media", column),
    before: null,
    after: show(column, values[column]),
  }));
}

/** A document's title, a version's file and size, a note's text; never the bytes. */
function documentFields(row: Row, show: Show): AuditField[] {
  const values = row.after_value;
  const field = (column: string, before: unknown = null): AuditField => ({
    name: columnName(row.table_name, column),
    before: before === null ? null : show(column, before),
    after:
      column === "title"
        ? recordText(values.title_message_key, show(column, values[column]))
        : show(column, values[column]),
  });
  switch (row.table_name) {
    case "document":
      if (row.action === "create")
        return values.kind === "instruction"
          ? [field("title"), field("safety")]
          : [field("title")];
      return ["issued_version_id", "keep_on_phones"]
        .filter((column) => row.changed.includes(column))
        .map((column) => field(column, row.before_value?.[column] ?? null));
    case "document_version":
      return row.action === "create"
        ? [field("file_name"), field("byte_size")]
        : typeof values.number === "number"
          ? [field("number")]
          : [];
    case "document_note":
      return row.action === "create" ? [field("note")] : [];
    default:
      return [];
  }
}

const EVENT_ACTIONS: Record<string, string> = perLanguage(() => ({
  created: t("server.audit.EVENT_ACTIONS.created"),
  moved: t("server.audit.EVENT_ACTIONS.moved"),
  moved_back: t("server.audit.EVENT_ACTIONS.moved_back"),
  cancelled: t("server.audit.EVENT_ACTIONS.cancelled"),
  closed: t("server.audit.EVENT_ACTIONS.closed"),
  reopened: t("server.audit.EVENT_ACTIONS.reopened"),
  priority_changed: t("server.audit.EVENT_ACTIONS.priority_changed"),
  held: t("server.audit.EVENT_ACTIONS.held"),
  resumed: t("server.audit.EVENT_ACTIONS.resumed"),
  hold_undone: t("server.audit.EVENT_ACTIONS.hold_undone"),
  state: t("server.audit.EVENT_ACTIONS.state"),
  move: t("server.audit.EVENT_ACTIONS.move"),
  retire: t("server.audit.EVENT_ACTIONS.retire"),
  restore: t("server.audit.EVENT_ACTIONS.restore"),
  moved_with_parent: t("server.audit.EVENT_ACTIONS.moved_with_parent"),
  moved_up: t("server.audit.EVENT_ACTIONS.moved_up"),
  retired_with_parent: t("server.audit.EVENT_ACTIONS.retired_with_parent"),
}));

function loginActionKey(row: Row) {
  const after = row.after_value;
  if (
    after.failures_cleared_reason === "unlock" &&
    after.failures_cleared_at &&
    row.changed.includes("failures_cleared_at")
  )
    return "server.audit.loginAction.unlocked";
  // Hum queued the link to email (#413), after writing it.
  if (
    after.link_kind &&
    after.link_emailed_at &&
    row.changed.includes("link_emailed_at") &&
    !row.changed.includes("link_expires_at")
  )
    return after.link_kind === "invite"
      ? "server.audit.loginAction.inviteEmailed"
      : "server.audit.loginAction.resetEmailed";
  if (after.link_kind && row.changed.includes("link_expires_at"))
    return after.link_kind === "invite"
      ? "server.audit.loginAction.invited"
      : "server.audit.loginAction.resetLink";
  if (
    row.before_value?.link_kind === "reset" &&
    !after.link_kind &&
    row.created_by === after.person_id
  )
    return "server.audit.loginAction.passwordReset";
  if (row.action === "update" && row.changed.includes("email"))
    return "server.audit.loginAction.emailChanged";
  return null;
}

const PM_SETTINGS = [
  "asset_id",
  "title",
  "work_type",
  "sub_type_id",
  "mode",
  "interval_days",
  "start_on",
  "lead_days",
  "estimated_hours",
  "default_crew_id",
  "urgency",
  "tolerance_share",
  "switched_off",
  "checklist",
  "parts",
  "meter_id",
  "meter_interval",
  "start_reading",
  "meter_lead_percent",
];

const PROPOSAL_WORDS = {
  agent: {
    made: "server.audit.agentProposal.made",
    backToWaiting: "server.audit.agentProposal.backToWaiting",
    rejected: "server.audit.agentProposal.rejected",
    closed: "server.audit.agentProposal.closed",
    edited: "server.audit.agentProposal.edited",
    confirmed: "server.audit.agentProposal.confirmed",
  },
  integration: {
    made: "server.audit.integrationProposal.made",
    backToWaiting: "server.audit.integrationProposal.backToWaiting",
    rejected: "server.audit.integrationProposal.rejected",
    closed: "server.audit.integrationProposal.closed",
    edited: "server.audit.integrationProposal.edited",
    confirmed: "server.audit.integrationProposal.confirmed",
  },
} as const;

/** `Agent proposal made · 3 fields`, `Agent proposal edited · Scheduled` (#572). */
function proposalAction(row: Row): string {
  const after = row.after_value;
  const fields = proposalFieldNames(after);
  const words = PROPOSAL_WORDS[row.program_kind ?? "agent"];
  if (row.action === "create") return t(words.made, { count: fields.length });
  if (row.before_value?.status === after.status) return t(words.backToWaiting);
  if (after.status === "rejected") return t(words.rejected);
  if (after.status === "closed") return t(words.closed);
  const outcomes = Object.values(objectOf(objectOf(after.decision).outcomes));
  const edited = outcomes.some((o) => o !== "unchanged");
  return t(edited ? words.edited : words.confirmed, {
    fields: whatChanges(fields, kindOf(after)),
  });
}

function actionOf(row: Row, viewer: Viewer): string {
  const after = row.after_value;
  const before = row.before_value ?? {};
  const changed = new Set(row.changed);
  if (row.table_name === "serial_spare_repair_cycle") {
    if (row.action === "create")
      return sessionText("session.serialSpare.audit.removed");
    if (changed.has("repair_cost_id"))
      return sessionText("session.serialSpare.audit.costLinked");
  }
  if (row.table_name === "serial_spare_action") {
    if (after.kind === "release")
      return sessionText("session.serialSpare.audit.released");
    return after.outcome === "pass"
      ? sessionText("session.serialSpare.audit.passed")
      : sessionText("session.notifications.what.serialSpareInspectionFailed");
  }
  if (row.table_name === "part_transfer_site") {
    if (row.action === "create")
      return sessionText("session.notifications.what.part_transfer_dispatched");
    if (objectOf(after.snapshot).status === "received")
      return sessionText("session.notifications.what.part_transfer_received");
    return sessionText(
      "session.notifications.what.part_transfer_rate_recorded",
    );
  }
  if (row.event_kind === "closed" && row.created_by === AUTO_CLOSE_ACTOR)
    return t("server.audit.actionOf");
  if (row.event_kind)
    return EVENT_ACTIONS[row.event_kind] ?? auditDisplayWords.edited;
  if (row.table_name === "work_order" && row.action === "update") {
    const schedule = [
      "scheduled_day",
      "scheduled_shift_id",
      "scheduled_start_time",
    ];
    const people = ["lead_id", "assignee_ids", "crew_id"];
    const only = (cols: string[]) =>
      changed.size > 0 && [...changed].every((c) => cols.includes(c));
    if (only(schedule)) return t("server.audit.actionOf.3");
    if (only(people)) return t("server.audit.actionOf.4");
    if (only([...schedule, ...people])) return t("server.audit.actionOf.5");
  }
  switch (row.table_name) {
    case "comment":
    case "comment_version":
      if (after.kind === "withdraw")
        return t("server.audit.comments.withdrawn");
      if (after.kind === "edit") return t("server.audit.comments.edited");
      return (row.to_requester ?? after.to_requester) === true
        ? t("server.audit.comments.messagePosted")
        : t("server.audit.comments.posted");
    case "equipment_flag":
      if (row.action === "create") return t("server.audit.actionOf.6");
      if (changed.has("status")) {
        if (after.status === "added")
          return after.added_new
            ? t("server.audit.actionOf.7")
            : t("server.audit.actionOf.8");
        return after.withdrawn
          ? t("server.audit.actionOf.9")
          : t("server.audit.actionOf.10");
      }
      return t("server.audit.actionOf.11");
    case "request":
      if (row.action === "create")
        return t("server.audit.actionOf.requestRaised");
      return after.state === "approved"
        ? t("server.audit.actionOf.12")
        : after.state === "merged"
          ? t("server.audit.actionOf.13")
          : t("server.audit.actionOf.14");
    case "media": {
      const what =
        after.kind === "recording"
          ? t("server.audit.actionOf.what")
          : t("server.audit.actionOf.what.2");
      if (row.action === "create")
        return t("server.audit.actionOf.15", { what });
      if (row.action === "remove")
        return t("server.audit.actionOf.16", { what });
      if (changed.has("purged_at"))
        return t("server.audit.actionOf.17", { what });
      if (changed.has("missing_at"))
        return after.missing_at
          ? t("server.audit.actionOf.18")
          : t("server.audit.actionOf.19");
      return t("server.audit.actionOf.20", { what });
    }
    case "document":
      if (row.action === "create")
        return after.kind === "instruction"
          ? t("server.audit.actionOf.21")
          : t("server.audit.actionOf.22");
      if (changed.has("archived_at")) return t("server.audit.actionOf.23");
      if (changed.has("issued_version_id"))
        return before.issued_version_id
          ? t("server.audit.actionOf.24", {
              issued_number: String(row.issued_number),
            })
          : t("server.audit.actionOf.25", {
              issued_number: String(row.issued_number),
            });
      if (changed.has("keep_on_phones"))
        return after.keep_on_phones
          ? t("server.audit.actionOf.26")
          : t("server.audit.actionOf.27");
      return t("server.audit.actionOf.28");
    case "document_version":
      if (row.action === "create") return t("server.audit.actionOf.29");
      if (changed.has("verified_at")) return t("server.audit.actionOf.30");
      if (changed.has("approved_at")) return t("server.audit.actionOf.31");
      return t("server.audit.actionOf.32");
    case "document_note":
      if (row.action === "create") return t("server.audit.actionOf.33");
      if (changed.has("settled_at")) return t("server.audit.actionOf.34");
      return t("server.audit.actionOf.35");
    case "label_print":
      if (after.handoff === "download") return t("server.audit.actionOf.36");
      if (after.handoff === "share") return t("server.audit.actionOf.37");
      return t("server.audit.actionOf.38");
    case "asset_type":
      if (row.action === "remove") return t("server.audit.actionOf.39");
      if (row.action === "restore") return t("server.audit.actionOf.40");
      if (row.action === "update" && changed.has("default_pms"))
        return defaultPmAction(row);
      break;
    case "site_guest":
      if (row.action === "create")
        return t("server.audit.actionOf.guestInvited", {
          siteName: viewer.siteName,
        });
      if (changed.has("ended_reason") && after.ended_reason)
        return t("server.audit.actionOf.guestEnded");
      if (changed.has("ends_on"))
        return t("server.audit.actionOf.guestEndDateChanged");
      break;
    case "site_member":
      if (row.action === "create") return t("server.audit.actionOf.41");
      if (row.action === "remove") return t("server.audit.actionOf.42");
      return t("server.audit.actionOf.43", { siteName: viewer.siteName });
    case "person":
      if (row.action === "create")
        return t("server.audit.actionOf.44", {
          organisationName: viewer.organisationName,
        });
      if (row.action === "update" && changed.has("access_ended_at"))
        return after.access_ended_at
          ? t("server.audit.actionOf.45")
          : t("server.audit.actionOf.46");
      if (row.action === "update" && changed.has("company_role"))
        return t("server.audit.actionOf.47");
      break;
    case "import_person":
      return t("server.audit.loginAction.emailChanged");
    case "login": {
      const key = loginActionKey(row);
      if (key) return t(key);
      break;
    }
    case "agent":
      if (row.action === "create")
        return row.program_kind === "integration"
          ? t("server.audit.integration.added")
          : t("server.audit.agent.added");
      if (changed.has("read_only_at"))
        return after.read_only_at
          ? t("server.audit.agent.readOnlyOn")
          : t("server.audit.agent.readOnlyOff");
      break;
    case "agent_grant": {
      const label = isAgentListAction(after.action)
        ? agentRowLabel(after.action)
        : "";
      return row.action === "remove"
        ? t("server.audit.agent.grantRemoved", { row: label })
        : t("server.audit.agent.grantGiven", { row: label });
    }
    case "agent_proposal":
      return proposalAction(row);
    case "agent_key": {
      const lastFour =
        typeof after.last_four === "string" ? after.last_four : "";
      const integration = row.program_kind === "integration";
      if (row.action === "create")
        return integration
          ? t("server.audit.integration.keyIssued", { lastFour })
          : t("server.audit.agent.keyIssued", { lastFour });
      if (changed.has("revoked_at") && after.revoked_at)
        return integration
          ? t("server.audit.integration.keyRevoked", { lastFour })
          : t("server.audit.agent.keyRevoked", { lastFour });
      break;
    }
    case "full_export":
      return t("server.audit.fullExport.made");
    case "restore_completion":
      return t("server.audit.restoreCompletion.made");
    case "sign_in_failure":
      return t("server.audit.actionOf.53");
    case "site_ai_setting":
      return t("server.audit.actionOf.54");
    case "site_mail_setting":
      return t(
        row.action === "remove"
          ? "server.audit.mail.turnedOff"
          : row.action === "create"
            ? "server.audit.mail.setUp"
            : "server.audit.mail.changed",
      );

    case "site_priority_setting":
      return t("server.audit.actionOf.55");
    case "site_hold_reasons":
      return t("server.audit.actionOf.56");
    case "site_stop_reasons":
      return t("server.audit.actionOf.stopReasons");
    case "site_labour_setting":
    case "labour_rate":
    case "work_order_time_cost":
      return labourAction(row);
    case "site_other_cost_setting":
      return t("server.audit.otherCost.categoriesChanged");
    case "work_order_other_cost":
      return after.kind === "corrected"
        ? t("server.audit.otherCost.corrected")
        : t("server.audit.otherCost.added");
    case "work_order_part_reservation":
      return row.action === "create"
        ? after.moved_from_id
          ? t("server.audit.partReservation.moved")
          : t("server.audit.partReservation.created")
        : t("server.audit.partReservation.changed");
    case "part_bin_count":
      return t("server.audit.partCount.recorded");
    case "part_bin_count_reversal":
      return t("server.audit.partCount.reversed");
    case "part_stock_target":
      return t("server.audit.stockTargets.changed");
    case "part_movement":
      if (row.action === "create")
        return after.issue_id
          ? sessionText("session.notifications.what.partReturned")
          : sessionText("session.notifications.what.partIssued");
      break;
    case "work_order_part_pick":
      return t("server.audit.partKit.picked");
    case "work_order_part_fill":
      return t("server.audit.partFill.filled");
    case "pm":
      if (row.action === "create") return t("server.pm.created");
      if (PM_SETTINGS.some((column) => changed.has(column)))
        return t("server.pm.changed");
      if (row.action === "update" && row.meter_decision !== "void")
        switch (
          pmMeterChange(
            before as unknown as PmMeterSide,
            after as unknown as PmMeterSide,
          )?.kind
        ) {
          case "meter_reset":
            if (row.meter_decision === "rollover")
              return t("server.meter.rollover");
            if (row.meter_decision === "replacement")
              return t("server.meter.replacement");
            break;
          case "due_point_updated":
            return t("server.pm.due_point_updated");
          case "start_corrected":
            return t("server.pm.start_corrected");
        }
      return changed.has("next_due_on") || changed.has("next_due_reading")
        ? t("server.pm.next_due_changed")
        : t("server.pm.schedule_updated");
    case "pm_cycle_outcome":
      return t("server.pm.outcome_recorded");
    case "pm_ai_draft":
      return after.state === "approved"
        ? t("server.audit.pmDraft.approved")
        : t("server.audit.pmDraft.rejected");
    case "pm_ai_field": {
      const params = { field: pmDraftFieldName(String(after.field)) };
      if (after.ai_value === null)
        return after.saved_value === null
          ? t("server.audit.pmDraft.typedCleared", params)
          : t("server.audit.pmDraft.typed", params);
      switch (after.decision) {
        case "confirmed":
          return t("server.audit.pmDraft.confirmed", params);
        case "edited":
          return t("server.audit.pmDraft.edited", params);
        case "cleared":
          return t("server.audit.pmDraft.cleared", params);
        default:
          return t("server.audit.pmDraft.undone", params);
      }
    }
    case "import_proposal_decision": {
      const heading =
        typeof after.heading === "string"
          ? t("server.audit.importProposal.heading", { heading: after.heading })
          : null;
      const about =
        after.about === "field" && heading
          ? heading
          : [importProposalAbout(after.about), heading]
              .filter(Boolean)
              .join(" · ");
      switch (after.decision) {
        case "accepted":
          return t("server.audit.importProposal.accepted", { about });
        case "edited":
          return t("server.audit.importProposal.edited", { about });
        default:
          return t("server.audit.importProposal.rejected", { about });
      }
    }
    case "pm_interval_proposal":
      return after.state === "approved"
        ? t("server.audit.intervalProposal.approved")
        : t("server.audit.intervalProposal.dismissed");
    case "pm_procedure":
      return row.action === "remove"
        ? t("server.audit.pmDraft.unlinked")
        : t("server.audit.pmDraft.linked");
    case "meter":
      return row.action === "create"
        ? t("server.meter.added")
        : t("server.meter.edited");
    case "meter_reading":
      return after.held
        ? t("server.meter.held")
        : after.flag
          ? t("server.meter.flagged")
          : t("server.meter.recorded");
    case "meter_decision":
      switch (after.kind) {
        case "confirm":
          return t("server.meter.confirm");
        case "void":
          return t("server.meter.void");
        case "rollover":
          return t("server.meter.rollover");
        case "replacement":
          return t("server.meter.replacement");
        default:
          return after.flag
            ? t("server.meter.flagged")
            : t("server.meter.release");
      }
    case "asset_downtime":
      if (row.action === "create") return t("server.audit.actionOf.57");
      if (changed.has("work_order_id"))
        return after.work_order_id
          ? t("server.audit.actionOf.stopLinked")
          : t("server.audit.actionOf.stopUnlinked");
      if (changed.has("answered")) {
        const was = objectOf(before.answered);
        const given = Object.entries(objectOf(after.answered)).filter(
          ([field, stamp]) =>
            JSON.stringify(stamp) !== JSON.stringify(was[field]),
        );
        if (given.some(([, stamp]) => objectOf(stamp).corrected))
          return t("server.audit.actionOf.58");
        if (answerLeft(row)) return t("server.audit.actionOf.stopAnswerLeft");
        if (given.length > 0 && !changed.has("restarted_at"))
          return t("server.audit.actionOf.stopAnswered");
      }
      if (
        after.correction_reason &&
        (before.restarted_at ||
          changed.has("correction_reason") ||
          changed.has("stopped_at"))
      )
        return t("server.audit.actionOf.58");
      return t("server.audit.actionOf.59");
    // Someone else's report of a stop Hum already held (#1734).
    case "stop_observation":
      return t("server.audit.actionOf.stopAlsoReported");
    // An answer under a report that changed nothing on the stop (#1736).
    case "stop_answer":
      return t("server.audit.actionOf.stopAnswered");
    case "pm_coverage_exception":
      if (row.action === "create")
        return t("server.audit.pmCoverageException.added");
      return row.action === "remove"
        ? t("server.audit.pmCoverageException.withdrawn")
        : t("server.audit.pmCoverageException.changed");
    case "site_closeout_setting":
      return t("server.audit.actionOf.60");
    case "planner_week":
      return after.locked
        ? t("server.audit.actionOf.61")
        : t("server.audit.actionOf.62");
    case "work_order_closeout":
      // Q8: "Confirmed by Sam Kim for Dana Reyes" in Activity and the trail.
      if (after.confirmed_at && changed.has("confirmed_at"))
        return typeof after.confirmed_for_name === "string"
          ? t("server.audit.actionOf.63", {
              confirmed_for_name: after.confirmed_for_name,
            })
          : t("server.audit.actionOf.64");
      return t("server.audit.actionOf.65");
    case "checklist_step":
      if (row.action === "create")
        return after.from_template_id
          ? t("server.audit.actionOf.66")
          : t("server.audit.actionOf.67");
      if (row.action === "remove") return t("server.audit.actionOf.68");
      if (changed.size === 1 && changed.has("position"))
        return t("server.audit.actionOf.69");
      return t("server.audit.actionOf.70");
    case "checklist_result":
      return t("server.audit.actionOf.71");
    case "checklist_signoff":
      return t("server.audit.actionOf.72");
    case "checkpoint_result":
      return after.status === "skipped"
        ? t("server.audit.checkpointAction.skipped")
        : t("server.audit.checkpointAction.done");
    case "checklist_finding_response":
      return after.kind === "link"
        ? t("server.audit.findingAction.linked")
        : t("server.audit.findingAction.noAction");
    case "temporary_fix_record":
      switch (after.kind) {
        case "mark":
          return t("server.audit.temporaryFixAction.marked");
        case "link":
          return t("server.audit.temporaryFixAction.linked");
        case "resolve":
          return t("server.audit.temporaryFixAction.resolved");
      }
      return after.answer === "yes"
        ? t("server.audit.temporaryFixAction.yes")
        : after.answer === "no"
          ? t("server.audit.temporaryFixAction.no")
          : t("server.audit.temporaryFixAction.unsure");
    // AI rule 6 (#165): who decided, never Hum.
    case "closeout_draft":
      return t("server.audit.draftAction.dismissed");
    case "closeout_ai_field": {
      const field = proposalFieldLabels[after.field as ProposalField];
      const forWhom =
        typeof after.decided_for_name === "string"
          ? t("server.audit.draftAction.forWhom", {
              name: after.decided_for_name,
            })
          : "";
      if (field) {
        const params = { field, forWhom };
        switch (after.decision) {
          case "confirmed":
            return t("server.audit.draftAction.fieldConfirmed", params);
          case "edited":
            return t("server.audit.draftAction.fieldEdited", params);
          case "dismissed":
            return t("server.audit.draftAction.fieldDismissed", params);
        }
      }
      return t("server.audit.draftAction.decided");
    }
    case "checklist_template":
      if (row.action === "create") return t("server.audit.actionOf.73");
      if (changed.has("retired_at"))
        return after.retired_at
          ? t("server.audit.actionOf.74")
          : t("server.audit.actionOf.75");
      return t("server.audit.actionOf.76");
    case "work_order_time": {
      const onHold = row.while_on_hold ? t("server.audit.actionOf.onHold") : "";
      if (after.kind === "start")
        return t("server.audit.actionOf.77", { onHold });
      if (after.kind === "manual")
        return t("server.audit.actionOf.78", { onHold });
      if (after.stop_reason === "hold" || after.hold_id)
        return t("server.audit.actionOf.79");
      if (after.stop_reason === "switched")
        return t("server.audit.actionOf.80", { onHold });
      if (after.stop_reason === "completed")
        return t("server.audit.actionOf.81");
      return t("server.audit.actionOf.82", { onHold });
    }
    case "site_shift":
    case "site_crew": {
      const thing =
        row.table_name === "site_shift"
          ? t("server.audit.actionOf.thing")
          : t("server.audit.actionOf.thing.2");
      if (row.action === "create")
        return t("server.audit.actionOf.83", { thing });
      if (changed.has("archived_at"))
        return after.archived_at
          ? t("server.audit.actionOf.84", { thing })
          : t("server.audit.actionOf.85", { thing });
      return t("server.audit.actionOf.86", { thing });
    }
    case "approval_rule": {
      const rule = String(after.name);
      if (row.action === "create")
        return t("server.audit.approvalRule.added", { rule });
      if (row.action === "remove")
        return t("server.audit.approvalRule.removed", { rule });
      if (changed.has("position"))
        return t("server.audit.approvalRule.moved", { rule });
      if (changed.has("enabled"))
        return after.enabled
          ? t("server.audit.approvalRule.on", { rule })
          : t("server.audit.approvalRule.off", { rule });
      return t("server.audit.approvalRule.changed", { rule });
    }
    case "work_order_approval":
      if (row.action === "create")
        return after.resubmitted_from
          ? t("server.workOrderApproval.submittedAgain")
          : askedAgainIn(row)
            ? t("server.workOrderApproval.askedAgain")
            : t("server.workOrderApproval.asked");
      if (changed.has("state")) return t("server.workOrderApproval.ended");
      return changed.has("started_event_id")
        ? t("server.workOrderApproval.startedBefore")
        : t("server.workOrderApproval.reassigned");
    case "work_order_approval_decision": {
      const name = actorName(row);
      if (after.decision === "rejected")
        return t("server.workOrderApproval.rejectedThis", { name });
      return after.own_request
        ? t("server.workOrderApproval.approvedOwn", { name })
        : t("server.workOrderApproval.approvedThis", { name });
    }
    case "automation_rule": {
      const rule = String(after.name);
      if (row.action === "create")
        return t("server.audit.automationRule.added", { rule });
      if (row.action === "remove")
        return t("server.audit.automationRule.removed", { rule });
      if (changed.has("state_seq"))
        return row.first_switch_on
          ? t("server.audit.automationRule.on", { rule })
          : t("server.audit.automationRule.resumed", { rule });
      if (changed.has("state"))
        return after.state === "paused_by_hum"
          ? t("server.audit.automationRule.pausedByHum", { rule })
          : t("server.audit.automationRule.paused", { rule });
      if (changed.has("position"))
        return t("server.audit.automationRule.moved", { rule });
      return t("server.audit.automationRule.changed", { rule });
    }
    case "automation_rule_draft_decision":
      return after.decision === "accepted"
        ? t("server.audit.ruleDraft.accepted")
        : after.decision === "edited"
          ? t("server.audit.ruleDraft.edited")
          : t("server.audit.ruleDraft.rejected");
    case "automation_rule_run":
      return runText(
        before.did,
        after.did,
        row.source_name ?? "",
        row.webhook_names,
      );
    case "sync_conflict":
      if (after.route === "review_queue") {
        const held = heldForApproval(after);
        if (row.action === "create")
          return held
            ? t("server.audit.actionOf.held")
            : t("server.audit.actionOf.87");
        if (held && after.status === "resolved" && before.status !== "resolved")
          return after.resolution === "rejected"
            ? t("server.audit.actionOf.held.rejected")
            : t("server.audit.actionOf.held.accepted");
        if (after.status === "resolved" && before.status !== "resolved")
          return after.resolution === "rejected"
            ? t("server.audit.actionOf.88")
            : after.resolution === "noted"
              ? t("server.audit.actionOf.89")
              : t("server.audit.actionOf.90");
        if (after.status === "open" && before.status === "resolved")
          return row.created_by.startsWith("system:")
            ? held
              ? t("server.audit.actionOf.held.reopened")
              : t("server.audit.actionOf.91")
            : t("server.audit.actionOf.92");
        break;
      }
      if (row.action === "create") return t("server.audit.actionOf.93");
      if (after.status === "resolved" && before.status !== "resolved")
        return t("server.audit.actionOf.94");
      if (after.status === "open" && before.status === "resolved")
        return t("server.audit.actionOf.95");
      break;
    case "sync_change":
      if (after.op === "discard" && after.outcome === "applied")
        return t("server.audit.actionOf.96");
      if (typeof after.resends === "string" && after.outcome !== "refused")
        return t("server.audit.actionOf.97");
      if (after.reason === "settled_first")
        return t("server.audit.actionOf.98");
      return t("server.audit.actionOf.99");
    case "asset":
      if (row.action === "remove" && row.source === "Import")
        return t("server.audit.importUndo.removed");
      if (row.action !== "update") break;
      if (changed.has("undone_at")) return undoneAction(after.undone_at);
      if (changed.has("state") && after.state === "retired")
        return t("server.audit.actionOf.100");
      if (changed.has("location_id") || changed.has("parent_id"))
        return t("server.audit.actionOf.101");
      if (changed.has("state")) return t("server.audit.actionOf.102");
      break;
    case "work_order":
      if (row.action === "remove" && row.source === "Import")
        return t("server.audit.importUndo.removed");
      if (row.action === "update" && changed.has("undone_at"))
        return undoneAction(after.undone_at);
      if (row.action === "update" && changed.has("readiness"))
        return readinessAction(before.readiness, after.readiness);
      if (row.action === "update" && changed.has("parts_kit_marked_ready"))
        return after.parts_kit_marked_ready === true
          ? t("server.audit.partKit.markedReady")
          : t("server.audit.partKit.readyCleared");
      if (row.action === "update" && changed.has("parts_kit_staging_spot"))
        return t("server.audit.partKit.stagingSpotChanged");
      if (row.action === "update" && changed.has("parts_kitted_stock_met"))
        return t("server.audit.partReservation.readinessChanged");
      break;
    case "location":
      if (row.action === "update" && changed.has("undone_at"))
        return undoneAction(after.undone_at);
      if (row.action === "remove" && row.source === "Import")
        return t("server.audit.importUndo.removed");
      if (
        row.action === "update" &&
        changed.size > 0 &&
        [...changed].every((k) => k === "parent_id")
      )
        return t("server.audit.actionOf.101");
      break;
  }
  return {
    create: t("server.audit.actionOf.create"),
    update: auditDisplayWords.edited,
    remove: t("server.audit.actionOf.remove"),
    restore: t("server.audit.actionOf.restore"),
  }[row.action];
}

/** What an import did to a record that an undo keeps out of everyday lists. */
const undoneAction = (undoneAt: unknown) =>
  undoneAt === null
    ? t("server.audit.importRefresh.revived")
    : t("server.audit.importUndo.kept");

function actorName(row: Row): string {
  if (row.actor_name) return row.actor_name;
  // An event keeps a system actor's id as its name; the trail says Hum.
  if (row.created_by.startsWith("system:")) return t("server.audit.actorName");
  if (row.event_actor_name) return row.event_actor_name;
  if (row.current_name) return row.current_name;
  return t("server.audit.actorName.2");
}

/**
 * A request's decision away from the work order, whose `this work order`
 * means nothing there. On its asset's Activity (#764) the title names the
 * work order, a rejection's reason shows in quotes, and `request` is what
 * the title links to. On the request's own Activity (#827, #706 Decided
 * requests) it is #410's change entry, `Priya Nair merged it into WO-1042`;
 * the reason has its own card there.
 */
function requestDecision(
  view: AuditEntryView,
  row: Row,
  on: "asset" | "request",
): AuditEntryView {
  const after = row.after_value;
  const state = after.state;
  const sentAt = after.created_at;
  if (state !== "approved" && state !== "merged" && state !== "rejected")
    return view;
  const code = row.code ?? "";
  const name =
    view.source === "Integration"
      ? t("server.audit.integration.named", { name: view.actorName })
      : view.actorName;
  const action =
    on === "request"
      ? state === "approved"
        ? t("server.audit.actionOf.requestApprovedIt", { name, code })
        : state === "merged"
          ? t("server.audit.actionOf.requestMergedIt", { name, code })
          : t("server.audit.actionOf.requestRejectedIt", { name })
      : state === "approved"
        ? t("server.audit.actionOf.requestApprovedInto", { code })
        : state === "merged"
          ? t("server.audit.actionOf.requestMergedInto", { code })
          : t("server.audit.actionOf.14");
  return {
    ...view,
    action,
    fields: [],
    reason:
      on === "asset" &&
      state === "rejected" &&
      typeof after.reject_reason === "string"
        ? after.reject_reason
        : null,
    request: {
      id: row.record_id,
      state,
      sentAt:
        typeof sentAt === "string"
          ? new Date(sentAt).toISOString()
          : view.receivedAt,
    },
  };
}

/** Why the approval this entry made was asked again; null when it wasn't, or Hum doesn't know. */
function askedAgainIn({
  table_name,
  action,
  after_value: { matched },
}: Row): ApprovalAskedAgain | null {
  return table_name === "work_order_approval" && action === "create"
    ? askedAgainOf((matched as ApprovalMatch | null | undefined)?.asked_again)
    : null;
}

function askedAgainFields(row: Row, currency: string): AuditField[] {
  const again = askedAgainIn(row);
  return again
    ? [
        {
          name: t("server.workOrderApproval.askedAgainWhy"),
          before: null,
          after: askedAgainText(again, currency),
        },
      ]
    : [];
}

function approvalDecisionFields(row: Row, currency: string): AuditField[] {
  const { rule_name, estimated_cost } = row.after_value;
  const field = (column: string, after: string): AuditField => ({
    name: columnName(row.table_name, column),
    before: null,
    after,
  });
  return [
    field("rule_name", String(rule_name)),
    ...(estimated_cost === null
      ? []
      : [
          field(
            "estimated_cost",
            estimatedCostText(currency, Number(estimated_cost)),
          ),
        ]),
  ];
}

function toView(
  row: Row,
  viewer: Viewer,
  names: Map<string, AuditName>,
  forDisplay = false,
  on?: AuditFilter["table"],
): AuditEntryView {
  if ((on === "asset" || on === "request") && row.table_name === "request")
    return requestDecision(toView(row, viewer, names, forDisplay), row, on);
  if (on === "asset" && row.copied_pm_count !== null)
    return {
      ...toView(row, viewer, names, forDisplay),
      created: false,
      ...copiedPmsEntry(row.after_value, row.copied_pm_count),
    };
  const received = row.created_at;
  const made = row.made_at;
  const clockAhead = made !== null && made.getTime() > received.getTime();
  const offline =
    row.made_offline ??
    (made !== null &&
      (clockAhead || received.getTime() - made.getTime() > OFFLINE_AFTER_MS));
  // Account actions such as resetting your password have no site in the
  // request. Use the actor's historical roles at the site showing the entry.
  const selfSiteRole = roles.findLast((role) =>
    row.self_site_roles?.includes(role),
  );
  const role =
    row.actor_role ?? row.event_role ?? selfSiteRole ?? row.self_company_role;
  const company = row.actor_role
    ? row.actor_company_role
    : row.event_role
      ? row.event_company_role
      : !selfSiteRole && row.self_company_role !== null;
  const actorRole = role && isRole(role) ? role : null;
  const named = row.source_name !== null;
  const subjectTable = SUBJECT_IS_ANOTHER_RECORD.includes(row.table_name)
    ? row.subject_table
    : row.table_name;
  const created =
    row.action === "create" &&
    row.table_name === subjectTable &&
    row.table_name !== "agent_proposal" &&
    // The apps show no fields for a new record; these say who confirmed it, or its words.
    !row.confirmed_by &&
    !(
      row.table_name === "comment_version" &&
      row.after_value.kind !== "withdraw"
    );
  const place = row.after_value.location_id;
  const location = typeof place === "string" ? names.get(place)?.name : null;
  const context = contextOf(row, names, viewer);
  const clash = forDisplay && isClash(row);
  const ledger = nameplateOf(row);
  const action = clash
    ? clashed()
    : ledger
      ? t("server.audit.toView.action")
      : created && row.table_name === "asset" && location
        ? t("server.audit.toView.action.2", { location })
        : (ruleAction(row, names) ?? actionOf(row, viewer));
  return {
    id: row.id,
    table: subjectTable,
    recordId: row.subject_id ?? row.record_id,
    code: row.code,
    // The code comes from the subject_table join, so that is whose code it is.
    ...(row.code !== null ? { codeTable: row.subject_table } : {}),
    name:
      row.label ??
      (typeof row.after_value.name === "string"
        ? row.after_value.name
        : t("server.audit.toView.name")),
    kind: row.kind,
    activityKind: row.activity,
    action,
    created,
    ...(clash ? { clash: true as const } : {}),
    ...(row.table_name === "pm_interval_proposal" &&
    row.after_value.state === "dismissed"
      ? { intervalDismissed: true as const }
      : {}),
    ...(row.table_name === "restore_completion"
      ? { restored: true as const }
      : {}),
    fields: clash
      ? [clashField(row, context)]
      : LABOUR_TABLES.includes(row.table_name)
        ? labourFields(row, context, viewer)
        : row.table_name === "work_order_approval_decision"
          ? approvalDecisionFields(row, viewer.currency)
          : [
              ...askedAgainFields(row, viewer.currency),
              ...fieldsOf(row, context, viewer.people, viewer.labour.cost),
            ],
    actorId: row.created_by,
    actorName: row.source_name ?? actorName(row),
    actorRole: named ? null : actorRole,
    companyRole: !named && actorRole !== null && company === true,
    ...(viewer.people && row.actor_email
      ? { actorEmail: row.actor_email }
      : {}),
    companyWide: row.company_wide,
    madeAt: (clockAhead || made === null ? received : made).toISOString(),
    receivedAt: received.toISOString(),
    offline,
    clockAhead,
    source: row.source,
    ...(row.source_by_name
      ? {
          sourceBy: {
            name: row.source_by_name,
            role:
              row.source_by_role && isRole(row.source_by_role)
                ? row.source_by_role
                : null,
            company: row.source_by_company_role === true,
          },
        }
      : {}),
    ...(row.rule_id ? { ruleId: row.rule_id } : {}),
    reason:
      row.table_name === "work_order_approval_decision" &&
      typeof row.after_value.reason === "string"
        ? row.after_value.reason
        : recordText(row.event_reason_key, row.event_reason),
    ...(row.proposed_by ? { proposedBy: row.proposed_by.name } : {}),
    ...(row.proposed_by?.kind === "integration"
      ? { proposedByKind: row.proposed_by.kind }
      : {}),
    ...(row.grant_actions?.length
      ? {
          underGrant: GRANT_ACTIONS.filter((a) =>
            row.grant_actions?.includes(a),
          ).map(agentRowLabel),
        }
      : {}),
    ...(ledger
      ? {
          ai: {
            line: nameplateAiLine(ledger, firstNameOf(actorName(row))) ?? "",
            summary: nameplateAiSummary(ledger) ?? "",
          },
        }
      : {}),
  };
}

const NOT_FOUND = { error: "not_found" } as const;
const NOT_ALLOWED = { error: "not_allowed" } as const;
const BAD_REQUEST = { error: "bad_request" } as const;

async function readViewer(
  db: Db,
  personId: string,
  siteId: string,
): Promise<Viewer | AuditError> {
  const res = await db.query<{
    organisation_id: string;
    organisation_name: string;
    name: string;
    time_zone: string;
    currency: string;
  }>(
    `SELECT s.organisation_id::text, o.name AS organisation_name, s.name, s.time_zone, s.currency
     FROM site s JOIN organisation o ON o.id = s.organisation_id
     WHERE s.id = $2::uuid AND ${siteVisibleTo("$1")}`,
    [personId, siteId],
  );
  const site = res.rows[0];
  if (!site) return NOT_FOUND;
  const held = await rolesAt(db, personId, siteId);
  if (!mayDo(held, "readSiteRecords")) return NOT_FOUND;
  const labourSetting = await readLabourSetting(db, siteId);
  return {
    personId,
    siteId,
    siteName: site.name,
    organisationId: site.organisation_id,
    organisationName: site.organisation_name,
    timeZone: site.time_zone,
    held,
    people: mayManagePeople(held),
    labour: labourAccess(
      { roles: heldList(held), ...(held.guest ? { guest: true } : {}) },
      labourSetting.labour_cost_open,
    ),
    currency: site.currency,
    labourSetting,
  };
}

/** The work order whose words an entry's changed fields are, if it changed one. */
function changedOrder(row: Row): string | null {
  if (row.table_name === "work_order") return row.record_id;
  return row.table_name === "sync_conflict" &&
    row.after_value.table_name === "work_order"
    ? String(row.after_value.record_id)
    : null;
}

/**
 * The entries as they read, each naming the program whose words its record's
 * name or a changed title or description still is (#1475). An entry the
 * program made itself names it already.
 */
async function viewsOf(
  db: Db,
  viewer: Viewer,
  rows: readonly Row[],
  ...how: [forDisplay?: boolean, on?: AuditFilter["table"]]
): Promise<AuditEntryView[]> {
  const names = await readNames(db, viewer, rows);
  const orders = await wordsOfOrders(
    db,
    rows.flatMap((row) => [
      ...(row.subject_table === "work_order" && row.subject_id
        ? [row.subject_id]
        : []),
      ...[changedOrder(row) ?? []].flat(),
    ]),
  );
  const requestOf = (row: Row) =>
    row.table_name === "request"
      ? row.record_id
      : row.subject_table === "request"
        ? row.subject_id
        : null;
  const requests = await raisedByOf(
    db,
    rows.flatMap((row) => requestOf(row) ?? []),
  );
  return rows.map((row) => {
    const view = toView(row, viewer, names, ...how);
    const raised = requests.get(requestOf(row) ?? "");
    const request =
      raised && raised.agent_id !== row.created_by
        ? { agent_name: raised.agent_name, kind: raised.kind }
        : undefined;
    const name_by =
      row.label === null
        ? undefined
        : row.subject_table === "work_order" && row.subject_id
          ? orders.title(row.subject_id, row.label)
          : request;
    const order = changedOrder(row);
    const by = (name: string, value: string | null) => {
      if (value === null) return undefined;
      if (row.table_name === "request")
        return name === columnName("request", "description")
          ? request
          : undefined;
      if (!order) return undefined;
      const column = (["title", "description"] as const).find((each) =>
        row.table_name === "sync_conflict"
          ? row.after_value.field === each
          : name === columnName("work_order", each),
      );
      return column && orders[column](order, value);
    };
    return {
      ...view,
      ...(name_by && { name_by }),
      fields: view.fields.map((each) => {
        const before_by = by(each.name, each.before);
        const after_by = by(each.name, each.after);
        return {
          ...each,
          ...(before_by && { before_by }),
          ...(after_by && { after_by }),
        };
      }),
    };
  });
}

/** Whether the record an Activity tab asks for is one the viewer may open here. */
async function recordProblem(
  db: Db,
  viewer: Viewer,
  table: NonNullable<AuditFilter["table"]>,
  id: string,
): Promise<AuditError | null> {
  const one = async (text: string, params: unknown[]) =>
    ((await db.query(text, params)).rowCount ?? 0) > 0 ? null : NOT_FOUND;
  switch (table) {
    case "asset":
    case "location":
    case "pm":
    case "request":
      return one(`SELECT 1 FROM ${table} WHERE id = $1 AND site_id = $2`, [
        id,
        viewer.siteId,
      ]);
    case "work_order":
      return one(
        `SELECT 1 FROM work_order w JOIN site s ON s.id = w.site_id
         WHERE w.id = $1 AND w.site_id = $2 AND ${workOrderVisibleTo("$3")}`,
        [id, viewer.siteId, viewer.personId],
      );
    case "part":
    case "vendor":
      return one(
        `SELECT 1 FROM ${table} WHERE id = $1 AND organisation_id = $2
           AND (site_id IS NULL OR site_id = $3)`,
        [id, viewer.organisationId, viewer.siteId],
      );
    case "meter_reading":
      return one(
        `SELECT 1 FROM meter_reading r
         JOIN meter m ON m.site_id = r.site_id AND m.id = r.meter_id
         WHERE r.id = $1 AND r.site_id = $2 AND m.deleted_at IS NULL`,
        [id, viewer.siteId],
      );
    case "site":
      return id === viewer.siteId ? null : NOT_FOUND;
    case "organisation":
      return id === viewer.organisationId ? null : NOT_FOUND;
    case "asset_type":
      return one(
        "SELECT 1 FROM asset_type WHERE id = $1 AND organisation_id = $2",
        [id, viewer.organisationId],
      );
    case "person":
      // A person's page is for whoever manages people (#66), here an Admin.
      if (!viewer.people) return NOT_ALLOWED;
      return one(
        `SELECT 1 FROM person p WHERE p.id = $1 AND p.organisation_id = $2
           AND (p.company_role IS NOT NULL OR EXISTS (
             SELECT 1 FROM site_member m WHERE m.site_id = $3 AND m.person_id = p.id::text)
             OR ($4::boolean AND ${ROLELESS_AGENT_SQL}))`,
        [
          id,
          viewer.organisationId,
          viewer.siteId,
          mayGiveCompanyRole(viewer.held),
        ],
      );
    case "equipment_flag":
      return NOT_FOUND;
  }
}

const csvNameplateDecision = perLanguage(
  () =>
    ({
      confirmed: t("server.audit.csvNameplateDecision.confirmed"),
      edited: t("server.audit.csvNameplateDecision.edited"),
      cleared: t("server.audit.csvNameplateDecision.cleared"),
      typed: "",
      also: "",
    }) satisfies Record<NonNullable<AuditField["nameplate"]>, string>,
);

/**
 * The export (DESIGN.md, Export CSV dialog): one row per field changed, never
 * grouped. A write under a grant names it as a field too, as `Confirmed by` is.
 */
export function auditCsv(
  entries: readonly AuditEntryView[],
  timeZone: string,
  emails: boolean,
): string {
  const header = [
    t("server.audit.auditCsv.header", { timeZone }),
    t("server.audit.auditCsv.header.2"),
    t("server.audit.auditCsv.header.3", { timeZone }),
    t("server.audit.auditCsv.header.4"),
    t("server.audit.auditCsv.header.5"),
    t("server.audit.auditCsv.header.6"),
    t("server.audit.auditCsv.companyWide"),
    t("server.audit.auditCsv.header.7"),
    t("server.audit.auditCsv.header.8"),
    t("server.audit.auditCsv.header.9"),
    t("server.audit.auditCsv.header.10"),
    ...(emails ? [t("server.audit.auditCsv.header.11")] : []),
    t("server.audit.auditCsv.header.12"),
    t("server.audit.auditCsv.header.13"),
    t("server.audit.auditCsv.header.14"),
    t("server.audit.auditCsv.header.15"),
    t("server.audit.auditCsv.header.16"),
    t("server.audit.auditCsv.header.17"),
    t("server.audit.auditCsv.header.18"),
    t("server.audit.auditCsv.header.19"),
  ];
  const siteTime = new Intl.DateTimeFormat("sv-SE", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const lines = [header.map(csvCell).join(",")];
  for (const e of entries) {
    const made = siteTime.format(new Date(e.madeAt));
    const received = siteTime.format(new Date(e.receivedAt));
    const person = e.sourceBy ?? { role: e.actorRole, company: e.companyRole };
    const role = person.role
      ? `${roleName(person.role)}${person.company ? t("server.audit.auditCsv.role") : ""}`
      : "";
    const who = e.sourceBy
      ? auditSourceBy({ ...e, sourceBy: { ...e.sourceBy, role: null } })
      : e.actorName;
    const said: AuditField[] = e.underGrant?.length
      ? [
          ...e.fields,
          {
            name: t("server.audit.auditCsv.underGrant"),
            before: null,
            after: e.underGrant.join(
              sessionText("session.audit.auditUnderGrantJoin"),
            ),
          },
        ]
      : e.fields;
    const fields = said.length > 0 ? said : [null];
    for (const field of fields)
      lines.push(
        [
          made,
          e.madeAt,
          received,
          e.receivedAt,
          e.offline ? t("server.audit.auditCsv") : t("server.audit.auditCsv.2"),
          e.clockAhead
            ? t("server.audit.auditCsv")
            : t("server.audit.auditCsv.2"),
          e.companyWide
            ? t("server.audit.auditCsv")
            : t("server.audit.auditCsv.2"),
          auditSourceName(e.source),
          e.sourceBy ? e.actorName : "",
          who,
          role,
          ...(emails ? [e.actorEmail ?? ""] : []),
          e.code,
          creditedWords(e.name, e.name_by),
          e.action,
          field?.name ?? "",
          (field?.nameplate === "confirmed"
            ? field.after
            : creditedWords(field?.before ?? "", field?.before_by)) ?? "",
          creditedWords(field?.after ?? "", field?.after_by),
          field?.nameplate ? csvNameplateDecision[field.nameplate] : "",
          e.reason,
        ]
          .map((v) => csvCell(v))
          .join(","),
      );
  }
  return `﻿${lines.join("\r\n")}\r\n`;
}

interface ExportRow {
  id: string;
  person_id: string;
  site_id: string;
  filter: AuditFilter;
  with_emails: boolean;
  with_company_document_notes: boolean;
  state: "preparing" | "ready" | "failed";
  entry_count: number;
  created_at: Date;
  updated_at: Date;
  finished_at: Date | null;
  expires_at: Date | null;
  deleted_at: Date | null;
}

// i18n-ignore: SQL syntax and audit codes
const EXPORT_COLUMNS = `id::text, person_id::text, site_id::text, filter,
  with_emails, with_company_document_notes, state, entry_count, created_at, updated_at, finished_at,
  expires_at, deleted_at`;

function toExport(row: ExportRow, includeFilter = true): AuditExport {
  const now = Date.now();
  const expired =
    row.deleted_at !== null ||
    (row.state === "ready" &&
      row.expires_at !== null &&
      row.expires_at.getTime() <= now);
  return {
    state: expired ? "expired" : row.state,
    id: row.id,
    count: row.entry_count,
    startedAt: row.created_at.toISOString(),
    finishedAt: row.finished_at?.toISOString() ?? null,
    ...(includeFilter ? { filter: row.filter } : {}),
  };
}

/** Site-trail filters only: an export never takes a record's Activity, a page or a cursor. */
function siteFilter(filter: AuditFilter): AuditFilter | null {
  if (filter.table || filter.activity || filter.cursor) return null;
  return filter;
}

/** The viewer, if they may open the trail this filter asks for: a record's, or the site's whole one. */
async function trailReader(
  db: Db,
  personId: string,
  siteId: string,
  { table, record }: AuditFilter,
): Promise<Viewer | AuditError> {
  const viewer = await readViewer(db, personId, siteId);
  if ("error" in viewer) return viewer;
  if (table === undefined)
    return mayDo(viewer.held, "exportAuditTrail") ? viewer : NOT_ALLOWED;
  if (!mayDo(viewer.held, "seeAuditTrail")) return NOT_ALLOWED;
  return (await recordProblem(db, viewer, table, record ?? "")) ?? viewer;
}

/**
 * One entry as `page` shows it in the trail `on` asks for, or null when that
 * trail doesn't show it to them. The ID limits the scan itself: a page reads,
 * counts and lists the people of the whole trail, and once the trail is long
 * PostgreSQL spends seconds compiling each of those queries. It only reads.
 */
export async function readAuditEntry(
  db: Db,
  personId: string,
  siteId: string,
  entryId: string,
  on: Pick<AuditFilter, "table" | "record">,
): Promise<AuditEntryView | AuditError | null> {
  const viewer = await trailReader(db, personId, siteId, on);
  if ("error" in viewer) return viewer;
  const [row] = await readRows(db, viewer, on, 1, undefined, entryId);
  if (!row) return null;
  return toView(
    row,
    viewer,
    await readNames(db, viewer, [row]),
    true,
    on.table,
  );
}

export function createAuditService({
  pool,
  backgroundAbove = BACKGROUND_EXPORT_ABOVE,
  staleAfterMs = STALE_EXPORT_MS,
}: {
  pool: Pool;
  backgroundAbove?: number;
  staleAfterMs?: number;
}): AuditService {
  const running = new Set<Promise<void>>();

  /** The viewer at the site, allowed to see the site's whole trail and export it. */
  async function exporter(
    personId: string,
    siteId: string,
  ): Promise<Viewer | AuditError> {
    const viewer = await readViewer(pool, personId, siteId);
    if ("error" in viewer) return viewer;
    return mayDo(viewer.held, "exportAuditTrail") ? viewer : NOT_ALLOWED;
  }

  /** Keeps that these entries told the person of the rejections among them (`toldOf`). */
  async function tellOf(personId: string, rows: readonly Row[]) {
    const rejected = rows.flatMap(({ table_name, after_value }) =>
      table_name === "work_order_approval_decision" &&
      after_value.decision === "rejected"
        ? [String(after_value.approval_id)]
        : [],
    );
    if (rejected.length > 0) await toldOf(pool, personId, rejected, "id");
  }

  async function collect(
    db: Db,
    viewer: Viewer,
    filter: AuditFilter,
  ): Promise<{ rows: Row[]; entries: AuditEntryView[] }> {
    const rows = await readRows(db, viewer, filter, null);
    const entries = await viewsOf(db, viewer, rows);
    return { rows, entries };
  }

  async function prepare(jobId: string): Promise<void> {
    const found = await pool.query<ExportRow>(
      `SELECT ${EXPORT_COLUMNS} FROM audit_export WHERE id = $1`,
      [jobId],
    );
    const job = found.rows[0];
    if (job?.state !== "preparing") return;
    const finish = async (changes: Record<string, unknown>): Promise<void> => {
      await withActor(pool, job.person_id, async (tx) => {
        const open = await tx.client.query(
          "SELECT 1 FROM audit_export WHERE id = $1 AND state = 'preparing' FOR UPDATE",
          [jobId],
        );
        if (open.rowCount)
          await updateRecord(tx, "audit_export", jobId, {
            finished_at: new Date(),
            ...changes,
          });
      });
    };
    try {
      // Who may see what is judged again now, not when it was asked for.
      const viewer = await exporter(job.person_id, job.site_id);
      if (
        "error" in viewer ||
        viewer.people !== job.with_emails ||
        mayReadCompanyDocumentNotes(viewer.held) !==
          job.with_company_document_notes
      ) {
        await finish({ state: "failed" });
        return;
      }
      const { entries } = await collect(pool, viewer, job.filter);
      await finish({
        state: "ready",
        entry_count: entries.length,
        expires_at: new Date(Date.now() + EXPORT_LIFE_MS),
        content: auditCsv(entries, viewer.timeZone, viewer.people),
      });
    } catch (err) {
      console.error("audit export failed:", err);
      await finish({ state: "failed" }).catch(() => {});
    }
  }

  function startPreparing(jobId: string) {
    const work = new Promise<void>((resolve) => setImmediate(resolve))
      .then(() => prepare(jobId))
      .catch((err) => console.error("could not load audit export:", err))
      .finally(() => running.delete(work));
    running.add(work);
  }

  /**
   * The person's latest export at the site, after settling its state: a
   * preparing export no process finished in time failed (the server
   * restarted), and a ready one past its 7 days loses its file.
   */
  async function latest(
    personId: string,
    siteId: string,
  ): Promise<ExportRow | null> {
    const res = await pool.query<ExportRow>(
      `SELECT ${EXPORT_COLUMNS} FROM audit_export
       WHERE person_id = $1 AND site_id = $2 ORDER BY created_at DESC, id DESC LIMIT 1`,
      [personId, siteId],
    );
    const row = res.rows[0];
    if (!row) return null;
    return settle(row);
  }

  async function settle(row: ExportRow): Promise<ExportRow> {
    const now = Date.now();
    const stale =
      row.state === "preparing" &&
      row.updated_at.getTime() < now - staleAfterMs;
    const expired =
      row.deleted_at === null &&
      row.state === "ready" &&
      row.expires_at !== null &&
      row.expires_at.getTime() <= now;
    if (!stale && !expired) return row;
    return withActor(pool, row.person_id, async (tx) => {
      const locked = await tx.client.query<ExportRow>(
        `SELECT ${EXPORT_COLUMNS} FROM audit_export WHERE id = $1 FOR UPDATE`,
        [row.id],
      );
      const current = locked.rows[0] ?? row;
      if (stale && current.state === "preparing")
        await updateRecord(tx, "audit_export", row.id, {
          state: "failed",
          finished_at: new Date(),
        });
      else if (expired && current.deleted_at === null)
        await removeRecord(tx, "audit_export", row.id, { content: null });
      const again = await tx.client.query<ExportRow>(
        `SELECT ${EXPORT_COLUMNS} FROM audit_export WHERE id = $1`,
        [row.id],
      );
      return again.rows[0] ?? current;
    });
  }

  return {
    async page(personId, siteId, filter, size = PAGE_SIZE, automatic = false) {
      const viewer = await trailReader(pool, personId, siteId, filter);
      if ("error" in viewer) return viewer;
      const { table } = filter;
      const activityTab = table !== undefined;

      let rows: Row[];
      try {
        rows = await readRows(pool, viewer, filter, size + 1);
      } catch (err) {
        if (err instanceof BadCursor) return BAD_REQUEST;
        throw err;
      }
      const more = rows.length > size;
      const shown = rows.slice(0, size);
      const counts = await readCounts(pool, viewer, filter);
      const last = shown.at(-1);
      // i18n-ignore: audit activity filter code
      const keys: readonly string[] =
        table === "pm"
          ? ["Work"]
          : table
            ? auditActivityKinds[table]
            : [...auditKinds, ...auditSources];
      const page = {
        entries: await viewsOf(pool, viewer, shown, true, table),
        total: counts.total,
        nextCursor: more && last ? encodeCursor(last.sort_at, last.id) : null,
        timeZone: viewer.timeZone,
        people: activityTab ? [] : await readPeople(pool, viewer),
        activityCounts: Object.fromEntries(
          keys.map((k) => [
            k,
            activityTab
              ? counts.byActivity(k)
              : (auditSources as readonly string[]).includes(k)
                ? counts.bySource(k)
                : counts.byKind(k),
          ]),
        ),
      };
      if (!automatic) await tellOf(personId, shown);
      return page;
    },

    async startExport(personId, siteId, input, request, worded = (job) => job) {
      const filter = siteFilter(input);
      if (!filter) return BAD_REQUEST;
      const viewer = await exporter(personId, siteId);
      if ("error" in viewer) return viewer;
      const open = await pool.query<ExportRow>(
        `SELECT ${EXPORT_COLUMNS} FROM audit_export
         WHERE person_id = $1 AND state = 'preparing' AND deleted_at IS NULL`,
        [personId],
      );
      const busy = open.rows[0] && (await settle(open.rows[0]));
      if (busy && busy.state === "preparing")
        return {
          error: "export_running",
          export: toExport(busy, busy.site_id === siteId),
        };

      const { total } = await readCounts(pool, viewer, filter);
      if (total <= backgroundAbove) {
        const { rows, entries } = await collect(pool, viewer, filter);
        await tellOf(personId, rows);
        return { csv: auditCsv(entries, viewer.timeZone, viewer.people) };
      }

      try {
        const start = async (tx: ActorTx) => {
          await actAs(tx, viewer.held, "exportAuditTrail");
          const made = await createRecord<RecordFields>(tx, "audit_export", {
            site_id: siteId,
            person_id: personId,
            filter: JSON.stringify(filter),
            with_emails: viewer.people,
            with_company_document_notes: mayReadCompanyDocumentNotes(
              viewer.held,
            ),
            entry_count: total,
          });
          const row = await tx.client.query<ExportRow>(
            `SELECT ${EXPORT_COLUMNS} FROM audit_export WHERE id = $1`,
            [made.id],
          );
          return worded(toExport(row.rows[0] as ExportRow));
        };
        const job = await withActor(pool, personId, (tx) =>
          answerOnce(
            tx,
            request,
            () => start(tx),
            (made) => savedJson(202, made),
          ),
        );
        startPreparing(job.id);
        return { job };
      } catch (err) {
        // Another request started one first (audit_export_one_running).
        if ((err as { code?: string }).code !== "23505") throw err;
        const again = await pool.query<ExportRow>(
          `SELECT ${EXPORT_COLUMNS} FROM audit_export
           WHERE person_id = $1 AND state = 'preparing' AND deleted_at IS NULL`,
          [personId],
        );
        const other = again.rows[0];
        if (!other) throw err;
        return {
          error: "export_running",
          export: toExport(other, other.site_id === siteId),
        };
      }
    },

    async latestExport(personId, siteId) {
      const viewer = await exporter(personId, siteId);
      if ("error" in viewer) return viewer;
      const row = await latest(personId, siteId);
      return row ? toExport(row) : null;
    },

    async download(personId, siteId, exportId) {
      const viewer = await exporter(personId, siteId);
      if ("error" in viewer) return viewer;
      // Only the person who started it, at the site it was for, with what
      // they may see now; knowing the id alone opens nothing.
      const res = await pool.query<ExportRow & { content: string | null }>(
        `SELECT ${EXPORT_COLUMNS}, content FROM audit_export
         WHERE id = $1 AND person_id = $2 AND site_id = $3`,
        [exportId, personId, siteId],
      );
      const found = res.rows[0];
      if (!found) return NOT_FOUND;
      if (found.with_emails && !viewer.people) return NOT_ALLOWED;
      if (
        found.with_company_document_notes &&
        !mayReadCompanyDocumentNotes(viewer.held)
      )
        return NOT_ALLOWED;
      const row = await settle(found);
      const state = toExport(row).state;
      if (state === "expired") return { error: "expired" };
      if (state !== "ready" || found.content === null) return NOT_FOUND;
      // The file names no approvals. What was rejected by the time it was
      // asked for is in it for certain.
      await tellOf(
        personId,
        await readRows(pool, viewer, row.filter, null, row.created_at),
      );
      return { csv: found.content };
    },

    async expireFiles() {
      await withActor(pool, "system:audit-exports", async ({ client }) => {
        await client.query(
          `UPDATE audit_export SET content = NULL, deleted_at = now()
           WHERE deleted_at IS NULL AND content IS NOT NULL AND expires_at <= now()`,
        );
      });
    },

    async idle() {
      while (running.size > 0) await Promise.all([...running]);
    },
  };
}
