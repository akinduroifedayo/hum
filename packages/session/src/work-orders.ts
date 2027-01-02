import { perLanguage } from "@hum/i18n";
import { recordText, t } from "@hum/i18n/session";
import { type RaisedByRule, raisedByRuleOf } from "./automation-raised.ts";
import type { ChecklistStepField, ChecklistStepProblem } from "./checklist.ts";
import {
  type CloseOut,
  closeOutOf,
  type LateCloseOut,
  lateCloseOutOf,
} from "./close-out.ts";
import {
  type CloseOutAiField,
  type CloseOutDraft,
  closeOutAiFieldOf,
  closeOutDraftOf,
} from "./close-out-draft.ts";
import { containsRecordText } from "./labels.ts";
import { type Media, mediaOf } from "./media.ts";
import { isObject } from "./parse.ts";
import { type PlannedPart, readPlannedParts } from "./pm-carries.ts";
import { type RequestRaisedBy, requestRaisedByOf } from "./requests.ts";
import { isRole, type Role } from "./roles.ts";
import {
  addDays,
  byScheduledDay,
  isDay,
  isoWeekday,
  type SiteCrew,
  type SitePerson,
  type SiteShift,
  siteCrewOf,
  sitePersonOf,
  siteShiftOf,
  unscheduled,
  type WorkOrderPlan,
  workOrderPlanOf,
} from "./schedule.ts";
import { type TitleBy, titleByOf } from "./words-by.ts";
import {
  type ApprovalAsksOn,
  approvalAsksOnOf,
  type SaysApproval,
  workOrderApprovalOf,
} from "./work-order-approval.ts";
import {
  type ImportedHistory,
  type ImportedWork,
  importedHistoryOf,
  importedWorkOf,
  knownSince,
} from "./work-order-import.ts";
import {
  isLocked,
  isWorkOrderStatus,
  moveReasonProblem,
  nextStatus,
  type ReasonProblem,
  stepperStatuses,
  type WorkOrderMove,
  type WorkOrderStatus,
} from "./work-order-lifecycle.ts";
import {
  finishBy,
  isPriority,
  isUrgency,
  type Priority,
  type PriorityChange,
  type PrioritySetting,
  parsePrioritySetting,
  type TargetFinish,
  type Urgency,
} from "./work-order-priority.ts";
import {
  applyReadiness,
  isReady,
  type ReadinessCheck,
  type ReadinessCommand,
  readinessCommandProblem,
  readinessOf,
  readinessWithBoughtServices,
  readinessWithPartsStock,
} from "./work-order-readiness.ts";
import { checkWorkOrderStart } from "./work-order-start.ts";
import {
  type HoldCommand,
  type HoldReason,
  type LateTime,
  lateTimeOf,
  type WorkOrderHold,
  type WorkOrderTime,
  workOrderHoldOf,
  workOrderTimeOf,
} from "./work-order-time.ts";
import { isWorkType, type WorkType } from "./work-types.ts";

export { isWorkType, type WorkType, workTypes } from "./work-types.ts";

export const workTypeLabels: Record<WorkType, string> = perLanguage(() => ({
  breakdown: t("session.work-orders.workTypeLabels.breakdown"),
  corrective: t("session.work-orders.workTypeLabels.corrective"),
  preventive: t("session.work-orders.workTypeLabels.preventive"),
  inspection: t("session.work-orders.workTypeLabels.inspection"),
  safety: t("session.work-orders.workTypeLabels.safety"),
  improvement: t("session.work-orders.workTypeLabels.improvement"),
}));

export interface WorkSubType {
  id: string;
  organisation_id: string;
  work_type: WorkType;
  name: string;
}

export interface OnTheSpotWork {
  asset_id: string;
  location_id: string;
  title: string;
  work_type: "breakdown" | "safety";
  urgency: Urgency;
  machine_stopped: boolean;
}

export interface WorkOrder extends WorkOrderPlan, SaysApproval, TitleBy {
  recheck_needed?: boolean;
  purchase_services_booked?: boolean;
  /** True only when the technician created and started the work in one move. */
  unplanned?: boolean;
  id: string;
  site_id: string;
  code: string | null;
  asset_id: string | null;
  location_id: string;
  title: string;
  work_type: WorkType;
  sub_type_id: string | null;
  description: string | null;
  estimated_hours: number | null;
  /** A typed amount in the site currency. Older records may omit the field. */
  estimated_cost?: number | null;
  /** People the work needs, whoever is assigned (#1251). */
  planned_headcount?: number | null;
  /** A planner's labour hours, in place of duration × crew size (#1251). */
  labour_hours_override?: number | null;
  status: WorkOrderStatus;
  status_since: string;
  urgency: Urgency;
  priority: Priority;
  priority_overridden: boolean;
  /** When the target counts from: Hum's creation time, or when it was made offline. */
  target_from: string;
  finish_by: string;
  /** The readiness checks that apply, met or not (#159); none is Ready. */
  readiness: ReadinessCheck[];
  /** Staged kit summary when parts have been staged or marked ready (#1107). */
  parts_kit?: {
    staging_spot: string | null;
    marked_ready: boolean;
    ready_at: string | null;
    ready_by: string | null;
  };
  pm?: {
    id: string;
    cycle_index: number;
    due_on: string;
    version: number;
    tolerance_days: number;
    on_time_from: string;
    on_time_through: string;
    group_key: string;
    /** The PM's number and title, when the reader has them. */
    code?: string;
    title?: string;
    asset_paused?: true;
  };
  pm_meter?: {
    pm_id: string;
    cycle_index: number;
    due_reading: number;
    tolerance_reading: number;
    reading_from: number;
    reading_through: number;
    /** The PM version that made the order. */
    version?: number;
    /** The PM's number and title, when the reader has them. */
    code?: string;
    title?: string;
    /** The meter's unit in that version, when the reader has it. */
    unit?: string;
    asset_paused?: true;
  };
  pm_version_id?: string;
  planned_parts?: PlannedPart[];
  pm_unplaced_parts?: PlannedPart[];
  follow_up_of?: string | null;
  /** The checklist step it was raised from, on the work order it follows up (#171). */
  follow_up_step_id?: string | null;
  /** Set on work an import brought in. */
  imported?: ImportedWork;
  created_by: string;
  created_at: string;
  version: number;
  /**
   * For the site's people: the agent or integration whose request its
   * description still quotes word for word (#1475). It goes once anyone
   * changes the description. A phone reads it from its own request rows. A
   * contractor guest gets it with no person.
   */
  request_raised_by?: ProblemRaisedBy;
}

/** Whose words a description is, when a program's request became the work order. */
export interface ProblemRaisedBy extends RequestRaisedBy {
  /** When the request was sent. */
  raised_at: string;
}

export interface NewWorkOrder {
  follow_up_of?: string;
  follow_up_step_id?: string;
  asset_id: string | null;
  location_id: string;
  title: string;
  work_type: WorkType;
  sub_type_id: string | null;
  description: string | null;
  estimated_hours: number | null;
  planned_headcount?: number | null;
  labour_hours_override?: number | null;
  urgency: Urgency;
}

export const editableWorkOrderFields = [
  "title",
  "work_type",
  "sub_type_id",
  "description",
  "estimated_hours",
] as const;
export type EditableWorkOrderField = (typeof editableWorkOrderFields)[number];
/** Edited like the fields above, but outside agents can't propose them (#1251). */
export const labourPlanFields = [
  "planned_headcount",
  "labour_hours_override",
] as const;
export type LabourPlanField = (typeof labourPlanFields)[number];
export type WorkOrderChanges = Partial<
  Pick<NewWorkOrder, EditableWorkOrderField | LabourPlanField> &
    Pick<WorkOrder, "estimated_cost">
>;

export type WorkOrderEventKind =
  | "created"
  | "moved"
  | "moved_back"
  | "cancelled"
  | "closed"
  | "reopened"
  | "priority_changed"
  | "held"
  | "resumed"
  | "hold_undone";

/**
 * A status entered, or a priority changed (`priority_changed`, with no
 * status). `created` carries the priority Hum gave.
 */
export interface WorkOrderEvent {
  id: string;
  site_id: string;
  work_order_id: string;
  kind: WorkOrderEventKind;
  from_status: WorkOrderStatus | null;
  to_status: WorkOrderStatus | null;
  from_priority: Priority | null;
  to_priority: Priority | null;
  reason: string | null;
  role: Role | null;
  company_role: boolean | null;
  actor_name: string;
  made_at: string | null;
  made_offline: boolean;
  created_at: string;
}

export const WORK_ORDER_REFUSALS = [
  "work_order_status_changed",
  "work_order_priority_changed",
  "work_order_locked",
  "part_reservation_unpicked_quantity",
  "part_reservation_review_required",
  "part_kit_incomplete",
  "part_kit_staging_spot_required",
  "work_order_media_uploading",
  "work_order_permit_not_met",
  "work_order_waiting_approval",
  "work_order_approval_rejected",
  "work_order_readiness_not_applicable",
  "work_order_readiness_choice_status",
  "work_order_readiness_needs_person",
  "work_order_readiness_role_refused",
  "work_order_readiness_not_assigned",
  "work_order_readiness_invalid",
  "work_order_move_invalid",
  "work_order_reason_required",
  "work_order_start_status",
  "work_order_asset_missing",
  "work_order_asset_retired",
  "work_order_location_missing",
  "work_order_sub_type_invalid",
  "work_order_place_fixed",
  "work_order_follow_up_missing",
  "work_order_follow_up_fixed",
  "work_order_kept",
  "work_order_schedule_incomplete",
  "work_order_needs_schedule",
  "work_order_shift_off",
  "work_order_shift_invalid",
  "work_order_crew_invalid",
  "work_order_person_invalid",
  "work_order_lead_twice",
  "work_order_not_assigned",
  "work_order_hold_invalid",
  "work_order_hold_reason_invalid",
  "work_order_hold_changed",
  "work_order_hold_kept",
  "work_order_hold_not_yours",
  "work_order_undo_too_late",
  "work_order_changed_since_hold",
  "work_order_on_hold",
  "work_order_timer_running",
  "work_order_timer_not_running",
  "work_order_time_invalid",
  "work_order_time_kept",
  "work_order_time_not_own",
  // Labour cost (#416): a stop or added time naming a category the site doesn't offer.
  "work_order_time_category_invalid",
  // Close-out by hand (#162).
  "work_order_closeout_no_checklist",
  "work_order_closeout_incomplete",
  "work_order_closeout_unconfirmed",
  "work_order_closeout_changed",
  "work_order_closeout_entry_invalid",
  "work_order_closeout_confirm_for_invalid",
  "work_order_closeout_invalid",
  "work_order_closeout_kept",
  // AI close-out drafts (#165).
  "work_order_closeout_draft_missing",
  "work_order_closeout_draft_not_ready",
  "work_order_closeout_draft_changed",
  "work_order_closeout_draft_decided",
  "work_order_closeout_draft_ai_off",
  "work_order_closeout_draft_invalid",
  "work_order_closeout_draft_kept",
  "work_order_closeout_draft_needs_person",
  // Checklists (#171).
  "checklist_frozen",
  "checklist_step_invalid",
  "checklist_step_removed",
  "checklist_result_invalid",
  "checklist_signed_off",
  "checklist_empty",
  "checklist_incomplete",
  "checklist_signer_required",
  "checklist_order_changed",
  "checklist_template_kept",
  "checklist_template_retired",
  "checklist_template_name_taken",
  // Findings on an inspection (#1701).
  "checklist_finding_invalid",
  "checklist_finding_linked",
  "checklist_finding_decided",
  "checklist_finding_needs_recheck",
  "checklist_finding_work_missing",
  "checklist_finding_settled",
  "checklist_finding_person_required",
  // Routes (#522).
  "work_order_checkpoints_undecided",
  "work_order_checkpoint_invalid",
  "checkpoint_result_invalid",
  "checkpoint_incomplete",
  "checkpoint_left_out",
  // Other cost (#416).
  "other_cost_invalid",
  "other_cost_category_invalid",
  "other_cost_receipt_invalid",
  "other_cost_role_refused",
  "other_cost_changed",
  "other_cost_unchanged",
] as const;
export type WorkOrderRefusal = (typeof WORK_ORDER_REFUSALS)[number];

export function isWorkOrderRefusal(value: unknown): value is WorkOrderRefusal {
  return (WORK_ORDER_REFUSALS as readonly unknown[]).includes(value);
}

export type WorkOrderField =
  | ChecklistStepField
  | "name"
  | "title"
  | "description"
  | "estimated_hours"
  | "estimated_cost"
  | LabourPlanField
  | "reason"
  | "note"
  | "problem"
  | "cause"
  | "remedy"
  | "parts_used"
  | "follow_up";
export type WorkOrderProblem =
  | ChecklistStepProblem
  | "blank"
  | "too_long"
  | "not_hours"
  | "not_headcount"
  | "not_estimated_cost"
  | "part_name_blank"
  | "quantity"
  | "too_many_parts"
  /** An edit sent with a draft confirm on a field Hum didn't offer (#165). */
  | "not_offered";

export type WorkOrderError =
  | { error: "not_found" }
  | { error: "role_refused" }
  | { error: "bad_request" }
  | { error: "id_taken" }
  | { error: "priority_setting_changed" }
  | { error: "invalid"; field: WorkOrderField; problem: WorkOrderProblem }
  | { error: WorkOrderRefusal };

export const MAX_WORK_ORDER_TITLE_LENGTH = 200;
export const MAX_WORK_ORDER_DESCRIPTION_LENGTH = 4000;
export const MAX_ESTIMATED_HOURS = 9999;
export const MAX_PLANNED_HEADCOUNT = 999;

function chars(text: string): number {
  return [...text].length;
}

export function titleProblem(title: string): WorkOrderProblem | null {
  const trimmed = title.trim();
  if (trimmed === "") return "blank";
  return chars(trimmed) > MAX_WORK_ORDER_TITLE_LENGTH ? "too_long" : null;
}

export function descriptionProblem(
  text: string | null,
): WorkOrderProblem | null {
  return chars((text ?? "").trim()) > MAX_WORK_ORDER_DESCRIPTION_LENGTH
    ? "too_long"
    : null;
}

export function optionalText(text: string | null): string | null {
  const trimmed = (text ?? "").trim();
  return trimmed === "" ? null : trimmed;
}

const HOURS = /^\d{1,4}(?:[.,]\d{1,2})?$/;

export function estimateProblem(typed: string): WorkOrderProblem | null {
  const trimmed = typed.trim();
  if (trimmed === "") return null;
  const hours = Number(trimmed.replace(",", "."));
  return HOURS.test(trimmed) && hours > 0 && hours <= MAX_ESTIMATED_HOURS
    ? null
    : "not_hours";
}

export function estimateValue(typed: string): number | null {
  const trimmed = typed.trim();
  return trimmed === "" ? null : Number(trimmed.replace(",", "."));
}

export function hoursProblem(hours: number | null): WorkOrderProblem | null {
  if (hours === null) return null;
  return Number.isFinite(hours) &&
    hours > 0 &&
    hours <= MAX_ESTIMATED_HOURS &&
    Number(hours.toFixed(2)) === hours
    ? null
    : "not_hours";
}

export function headcountProblem(
  people: number | null,
): WorkOrderProblem | null {
  return people === null ||
    (Number.isInteger(people) && people > 0 && people <= MAX_PLANNED_HEADCOUNT)
    ? null
    : "not_headcount";
}

export function headcountTypedProblem(typed: string): WorkOrderProblem | null {
  return /^\d*$/.test(typed.trim())
    ? headcountProblem(headcountValue(typed))
    : "not_headcount";
}

export function headcountValue(typed: string): number | null {
  const trimmed = typed.trim();
  return trimmed === "" ? null : Number(trimmed);
}

export function hoursText(hours: number): string {
  return `${Number(hours.toFixed(2))} h`;
}

/** A nonnegative site-currency amount at the work order's two-decimal precision. */
export function validEstimatedCost(amount: number): boolean {
  return (
    amount >= 0 &&
    amount < 10_000_000_000 &&
    Math.round(amount * 100) / 100 === amount
  );
}

/** `$4,850`, or `$438.27` when the figure has cents: also where the currency has none (`¥438.27`). */
export function estimatedCostText(currency: string, amount: number): string {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency,
    maximumFractionDigits: 4,
    trailingZeroDisplay: "stripIfInteger",
  }).format(amount);
}

export interface EstimatedCostSuggestion {
  amount: number | null;
  reserved_parts: number;
  unpriced_parts: number;
}

export function workOrderFieldsProblem(
  fields: WorkOrderChanges,
): { field: WorkOrderField; problem: WorkOrderProblem } | null {
  if (fields.title !== undefined) {
    const problem = titleProblem(fields.title);
    if (problem) return { field: "title", problem };
  }
  if (fields.description !== undefined) {
    const problem = descriptionProblem(fields.description);
    if (problem) return { field: "description", problem };
  }
  if (fields.estimated_hours !== undefined) {
    const problem = hoursProblem(fields.estimated_hours);
    if (problem) return { field: "estimated_hours", problem };
  }
  if (
    fields.estimated_cost != null &&
    !validEstimatedCost(fields.estimated_cost)
  )
    return { field: "estimated_cost", problem: "not_estimated_cost" };
  if (fields.planned_headcount !== undefined) {
    const problem = headcountProblem(fields.planned_headcount);
    if (problem) return { field: "planned_headcount", problem };
  }
  if (fields.labour_hours_override !== undefined) {
    const problem = hoursProblem(fields.labour_hours_override);
    if (problem) return { field: "labour_hours_override", problem };
  }
  return null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (v: unknown): string | null => (typeof v === "string" ? v : null);
const id = (v: unknown): string | null =>
  typeof v === "string" && UUID.test(v) ? v.toLowerCase() : null;
const time = (v: unknown): string | null => {
  if (v instanceof Date) return v.toISOString();
  return typeof v === "string" && !Number.isNaN(Date.parse(v))
    ? new Date(v).toISOString()
    : null;
};
const hours = (v: unknown): number | null => {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};

export function pmGroupKey(assetId: string, dueOn: string) {
  return `${assetId}:${addDays(dueOn, 1 - isoWeekday(dueOn))}`;
}

/**
 * The whole days a PM cycle due on `dueOn` counts as on time, for a window
 * of `toleranceDays` each side (PM rule 7): the engine scores a day inside
 * `due ± toleranceDays` on time.
 */
export function pmOnTimeWindow(dueOn: string, toleranceDays: number) {
  // A window can land a hair under a whole day (100 days at 29% is
  // 28.999999999999996); the engine adds it to the due day, where that
  // rounds away, so the floor ignores it too.
  const days = Math.floor(toleranceDays + 1e-9);
  return { from: addDays(dueOn, -days), through: addDays(dueOn, days) };
}

export function workOrderOf(row: unknown): WorkOrder | null {
  if (!isObject(row)) return null;
  const orderId = id(row.id);
  const site = id(row.site_id);
  const location = id(row.location_id);
  const title = text(row.title);
  const createdBy = text(row.created_by);
  const createdAt = time(row.created_at);
  const since = time(row.status_since);
  const from = time(row.target_from);
  const finish = time(row.finish_by);
  if (
    !orderId ||
    !site ||
    !location ||
    title === null ||
    !isWorkType(row.work_type) ||
    !isWorkOrderStatus(row.status) ||
    !isUrgency(row.urgency) ||
    !isPriority(row.priority) ||
    !from ||
    !finish ||
    !createdBy ||
    !createdAt ||
    !since
  )
    return null;
  const code = text(row.code);
  const asset = id(row.asset_id);
  const nested = isObject(row.pm) ? row.pm : null;
  const nestedMeter = isObject(row.pm_meter) ? row.pm_meter : null;
  // An API answer nests what a synced row keeps flat.
  const made = nested ?? nestedMeter;
  const pmId = id(nested ? nested.id : (nestedMeter?.pm_id ?? row.pm_id));
  const pmDue = nested ? nested.due_on : row.pm_due_on;
  const pmWindow = nested ? nested.tolerance_days : row.pm_tolerance_days;
  const pmVersion = made ? made.version : row.pm_version;
  const pmCycle = made ? made.cycle_index : row.pm_cycle_index;
  const pmVersionId = id(row.pm_version_id);
  const plannedParts = readPlannedParts(row.planned_parts);
  const unplaced = readPlannedParts(row.pm_unplaced_parts);
  const pmCode = text(made ? made.code : row.pm_code);
  const pmTitle = text(made ? made.title : row.pm_title);
  const pmUnit = text(nestedMeter ? nestedMeter.unit : row.pm_meter_unit);
  const pmPaused = (made ? made.asset_paused : row.pm_asset_paused) === true;
  const pmReading = hours(
    nestedMeter ? nestedMeter.due_reading : row.pm_due_reading,
  );
  const pmReadingWindow = hours(
    nestedMeter ? nestedMeter.tolerance_reading : row.pm_tolerance_reading,
  );
  const pmMeter =
    pmId &&
    pmReading !== null &&
    pmReadingWindow !== null &&
    typeof pmCycle === "number"
      ? {
          pm_id: pmId,
          cycle_index: pmCycle,
          due_reading: pmReading,
          tolerance_reading: pmReadingWindow,
          reading_from: pmReading - pmReadingWindow,
          reading_through: pmReading + pmReadingWindow,
          ...(typeof pmVersion === "number" && { version: pmVersion }),
          ...(pmCode && { code: pmCode }),
          ...(pmTitle && { title: pmTitle }),
          ...(pmUnit && { unit: pmUnit }),
          ...(pmPaused && { asset_paused: true as const }),
        }
      : null;
  const window =
    isDay(pmDue) && typeof pmWindow === "number"
      ? pmOnTimeWindow(pmDue, pmWindow)
      : null;
  // A route's order names its location and no asset.
  const pmPlace = asset ?? id(row.location_id);
  const pm =
    pmPlace &&
    pmId &&
    isDay(pmDue) &&
    window &&
    typeof pmVersion === "number" &&
    typeof pmCycle === "number" &&
    typeof pmWindow === "number"
      ? {
          id: pmId,
          cycle_index: pmCycle,
          due_on: pmDue,
          version: pmVersion,
          tolerance_days: pmWindow,
          on_time_from: window.from,
          on_time_through: window.through,
          group_key: pmGroupKey(pmPlace, pmDue),
          ...(pmCode && { code: pmCode }),
          ...(pmTitle && { title: pmTitle }),
          ...(pmPaused && { asset_paused: true as const }),
        }
      : null;
  const nestedKit = isObject(row.parts_kit) ? row.parts_kit : null;
  const kitSpot = text(
    nestedKit ? nestedKit.staging_spot : row.parts_kit_staging_spot,
  );
  const kitReady =
    (nestedKit ? nestedKit.marked_ready : row.parts_kit_marked_ready) === true;
  const kitReadyAt = time(
    nestedKit ? nestedKit.ready_at : row.parts_kit_ready_at,
  );
  const kitReadyBy = text(
    nestedKit ? nestedKit.ready_by : row.parts_kit_ready_by,
  );
  const raised = requestRaisedByOf(row.request_raised_by);
  const raisedAt = isObject(row.request_raised_by)
    ? time(row.request_raised_by.raised_at)
    : null;
  const partsKit =
    kitSpot !== null || kitReady
      ? {
          staging_spot: kitSpot,
          marked_ready: kitReady,
          ready_at: kitReadyAt,
          ready_by: kitReadyBy,
        }
      : null;
  const headcount = hours(row.planned_headcount);
  const labourOverride = hours(row.labour_hours_override);
  const imported = importedWorkOf(row.imported);
  return {
    id: orderId,
    site_id: site,
    code: code === "" ? null : code,
    asset_id: asset,
    ...(headcount !== null && { planned_headcount: headcount }),
    ...(labourOverride !== null && { labour_hours_override: labourOverride }),
    ...(pm && { pm }),
    ...(pmMeter && { pm_meter: pmMeter }),
    ...(pmVersionId && { pm_version_id: pmVersionId }),
    ...(pmVersionId &&
      Array.isArray(plannedParts) && { planned_parts: plannedParts }),
    ...(Array.isArray(unplaced) &&
      unplaced.length > 0 && { pm_unplaced_parts: unplaced }),
    location_id: location,
    title,
    ...titleByOf(row),
    work_type: row.work_type,
    sub_type_id: id(row.sub_type_id),
    description: text(row.description),
    estimated_hours: hours(row.estimated_hours),
    ...("estimated_cost" in row && {
      estimated_cost: hours(row.estimated_cost),
    }),
    status: row.status,
    status_since: since,
    urgency: row.urgency,
    priority: row.priority,
    priority_overridden: row.priority_overridden === true,
    target_from: from,
    finish_by: finish,
    // API rows already carry Hum's readiness decision. Database and sync
    // rows carry the stored checks plus the stock override.
    readiness: Array.isArray(row.readiness)
      ? readinessOf(row.readiness)
      : readinessWithBoughtServices(
          readinessWithPartsStock(
            readinessOf(row.readiness),
            row.parts_kitted_stock_met,
            Boolean(pm) || row.parts_direct_purchase_required === true,
          ),
          row.purchase_services_booked,
        ),
    ...(row.approval !== undefined && {
      approval: workOrderApprovalOf(row.approval),
    }),
    ...(typeof row.purchase_services_booked === "boolean" && {
      purchase_services_booked: row.purchase_services_booked,
    }),
    ...(partsKit && { parts_kit: partsKit }),
    ...(raised &&
      raisedAt && { request_raised_by: { ...raised, raised_at: raisedAt } }),
    ...(imported && { imported }),
    unplanned: row.unplanned === true,
    follow_up_of: id(row.follow_up_of),
    ...(row.recheck_needed === true ? { recheck_needed: true } : {}),
    follow_up_step_id: id(row.follow_up_step_id),
    ...workOrderPlanOf(row),
    created_by: createdBy,
    created_at: createdAt,
    version: typeof row.version === "number" ? row.version : 0,
  };
}

const EVENT_KINDS: readonly WorkOrderEventKind[] = [
  "created",
  "moved",
  "moved_back",
  "cancelled",
  "closed",
  "reopened",
  "priority_changed",
  "held",
  "resumed",
  "hold_undone",
];

export function workOrderEventOf(row: unknown): WorkOrderEvent | null {
  if (!isObject(row)) return null;
  const kind = EVENT_KINDS.find((k) => k === row.kind);
  const eventId = id(row.id);
  const site = id(row.site_id);
  const order = id(row.work_order_id);
  const actor = text(row.actor_name);
  const at = time(row.created_at);
  const priority = kind === "priority_changed";
  if (
    !kind ||
    !eventId ||
    !site ||
    !order ||
    actor === null ||
    !at ||
    (priority
      ? !isPriority(row.from_priority) || !isPriority(row.to_priority)
      : !isWorkOrderStatus(row.to_status))
  )
    return null;
  const role = text(row.role);
  return {
    id: eventId,
    site_id: site,
    work_order_id: order,
    kind,
    from_status: isWorkOrderStatus(row.from_status) ? row.from_status : null,
    to_status: isWorkOrderStatus(row.to_status) ? row.to_status : null,
    from_priority: isPriority(row.from_priority) ? row.from_priority : null,
    to_priority: isPriority(row.to_priority) ? row.to_priority : null,
    reason: recordText(row.reason_message_key, text(row.reason)),
    role: role !== null && isRole(role) ? role : null,
    company_role:
      typeof row.company_role === "boolean" ? row.company_role : null,
    actor_name: actor,
    made_at: time(row.made_at),
    made_offline: row.made_offline === true,
    created_at: at,
  };
}

export function workSubTypeOf(row: unknown): WorkSubType | null {
  if (!isObject(row) || row.deleted_at) return null;
  const subId = id(row.id);
  const org = id(row.organisation_id);
  const name = text(row.name);
  if (!subId || !org || name === null || !isWorkType(row.work_type))
    return null;
  return { id: subId, organisation_id: org, work_type: row.work_type, name };
}

function listOf<T>(
  value: unknown,
  read: (row: unknown) => T | null,
): T[] | null {
  if (!Array.isArray(value)) return null;
  const items = value.map(read);
  return items.every((x) => x !== null) ? (items as T[]) : null;
}

export interface WorkOrdersView {
  work_orders: WorkOrder[];
  sub_types: WorkSubType[];
  /** The site's priority table and targets, for a new work order's preview. */
  priority_setting: PrioritySetting;
  /** The site's shifts, crews and people, archived ones too, to name a plan (#157). */
  shifts: SiteShift[];
  crews: SiteCrew[];
  people: SitePerson[];
}

export function parseWorkOrdersView(body: unknown): WorkOrdersView | null {
  if (!isObject(body)) return null;
  const orders = listOf(body.work_orders, workOrderOf);
  const subTypes = listOf(body.sub_types, workSubTypeOf);
  const setting = parsePrioritySetting(body.priority_setting);
  const shifts = listOf(body.shifts ?? [], siteShiftOf);
  const crews = listOf(body.crews ?? [], siteCrewOf);
  const people = listOf(body.people ?? [], sitePersonOf);
  return orders && subTypes && setting && shifts && crews && people
    ? {
        work_orders: orders,
        sub_types: subTypes,
        priority_setting: setting,
        shifts,
        crews,
        people,
      }
    : null;
}

export type BinCountAssignmentCommand =
  | { kind: "assign"; guest_id: string; bin_id: string }
  | { kind: "revoke"; assignment_id: string };

export interface BinCountAssignmentOptions {
  guests: { id: string; name: string }[];
  bins: {
    id: string;
    part_name: string;
    storeroom_name: string;
    bin_name: string;
  }[];
  assignment: {
    id: string;
    guest_id: string;
    bin_id: string;
    guest_name: string;
    part_name: string;
    storeroom_name: string;
    bin_name: string;
  } | null;
}

export function binCountAssignmentPath(id: string): string {
  return `/api/work-orders/${encodeURIComponent(id)}/bin-count-assignment`;
}

function binChoiceOf(value: unknown) {
  if (!isObject(value)) return null;
  const { id, part_name, storeroom_name, bin_name } = value;
  return typeof id === "string" &&
    typeof part_name === "string" &&
    typeof storeroom_name === "string" &&
    typeof bin_name === "string"
    ? { id, part_name, storeroom_name, bin_name }
    : null;
}

export function parseBinCountAssignmentOptions(
  value: unknown,
): BinCountAssignmentOptions | null {
  if (!isObject(value)) return null;
  const guests = listOf(value.guests, (guest) =>
    isObject(guest) &&
    typeof guest.id === "string" &&
    typeof guest.name === "string"
      ? { id: guest.id, name: guest.name }
      : null,
  );
  const bins = listOf(value.bins, binChoiceOf);
  if (!guests || !bins) return null;
  if (value.assignment === null) return { guests, bins, assignment: null };
  const assigned = binChoiceOf(value.assignment);
  if (!assigned || !isObject(value.assignment)) return null;
  const { guest_id, bin_id, guest_name } = value.assignment;
  return typeof guest_id === "string" &&
    typeof bin_id === "string" &&
    typeof guest_name === "string"
    ? {
        guests,
        bins,
        assignment: { ...assigned, guest_id, bin_id, guest_name },
      }
    : null;
}

export interface AssignedBinCount {
  id: string;
  bin_id: string;
  part_name: string;
  storeroom_name: string;
  bin_name: string;
  balance_version: number;
  state: "ready" | "review" | "recorded" | "rejected";
}

export function assignedBinCountOf(value: unknown): AssignedBinCount | null {
  if (!isObject(value)) return null;
  const {
    id,
    bin_id,
    part_name,
    storeroom_name,
    bin_name,
    balance_version,
    state,
  } = value;
  return typeof id === "string" &&
    typeof bin_id === "string" &&
    typeof part_name === "string" &&
    typeof storeroom_name === "string" &&
    typeof bin_name === "string" &&
    typeof balance_version === "number" &&
    Number.isSafeInteger(balance_version) &&
    balance_version >= 0 &&
    (state === "ready" ||
      state === "review" ||
      state === "recorded" ||
      state === "rejected")
    ? {
        id,
        bin_id,
        part_name,
        storeroom_name,
        bin_name,
        balance_version,
        state,
      }
    : null;
}

export interface WorkOrderServiceBooking {
  key: number;
  order_id: string | null;
  order_code?: string;
  allocated: boolean;
  dispatched: boolean;
  dated: boolean;
}

function serviceBookingOf(value: unknown): WorkOrderServiceBooking | null {
  if (!isObject(value)) return null;
  const { key, order_id, order_code, allocated, dispatched, dated } = value;
  return typeof key === "number" &&
    (typeof order_id === "string" || order_id === null) &&
    typeof allocated === "boolean" &&
    typeof dispatched === "boolean" &&
    typeof dated === "boolean"
    ? {
        key,
        order_id,
        ...(typeof order_code === "string" && { order_code }),
        allocated,
        dispatched,
        dated,
      }
    : null;
}

export interface WorkOrderDetail {
  /** For staff. A reader that isn't told goes by a crossing. */
  approval_asks_on?: ApprovalAsksOn;
  service_bookings?: WorkOrderServiceBooking[];
  assigned_bin_count?: AssignedBinCount;
  work_order: WorkOrder;
  events: WorkOrderEvent[];
  /** Its photos and recordings that aren't deleted, oldest first (#160). */
  media: Media[];
  /** Verified photos still owned by linked requests. Only the site reader's detail GET includes these. */
  request_photo_ids?: string[];
  /** Every hold, oldest first, and everyone's time entries (#158). */
  holds: WorkOrderHold[];
  time: WorkOrderTime[];
  /** Time that arrived late, kept and shown until a Supervisor decides it. */
  late_time: LateTime[];
  /** Its close-out, or null before anyone typed or confirmed one (#162). */
  closeout: CloseOut | null;
  /** Close-out edits and confirms that arrived late, until decided (#162). */
  late_closeout: LateCloseOut[];
  /** For an assigned guest, their own finalized review decisions. */
  guest_rejections?: { id: string; reason: string }[];
  /** Hum's AI draft of the close-out, or null (#165). Hum always sends it. */
  closeout_draft?: CloseOutDraft | null;
  /** Every decision on a drafted field, oldest first (AI rule 6). */
  closeout_ai_fields?: CloseOutAiField[];
  /** Fields whose value came from a confirmed agent proposal (#572). */
  agent_fields?: WorkOrderAgentField[];
  /** Fields an outside agent wrote under a grant (#573). */
  agent_grant_fields?: WorkOrderGrantField[];
  /** The automation rule that raised it (#1502). Only the site reader's detail GET includes it. */
  raised_by_rule?: RaisedByRule;
  /** Set on work an import brought in: the rest of the old record (#1489). */
  imported_history?: ImportedHistory;
}

/**
 * A field still holding the value an outside agent wrote under a grant:
 * `Written by Plant Copilot under grant · 09:12`. It goes once anyone
 * changes the field. Never on the same field as a `WorkOrderAgentField`.
 */
export interface WorkOrderGrantField {
  field: string;
  agent_id: string;
  agent_name: string;
  at: string;
}

function grantFieldOf(value: unknown): WorkOrderGrantField | null {
  if (!isObject(value)) return null;
  const { field, agent_id, agent_name, at } = value;
  return typeof field === "string" &&
    typeof agent_id === "string" &&
    typeof agent_name === "string" &&
    typeof at === "string"
    ? { field, agent_id, agent_name, at }
    : null;
}

/**
 * A field still holding the value a person confirmed from an agent's
 * proposal: `Proposed by Plant Copilot · confirmed by Priya Nair` (or
 * `· edited by`). It goes once a person changes the field again.
 */
export interface WorkOrderAgentField {
  field: string;
  proposal_id: string;
  agent_name: string;
  by_name: string | null;
  edited: boolean;
  /** The agent's value, for `Edited · Plant Copilot proposed day shift`. */
  proposed: { value: unknown; names: string[] };
}

function agentFieldOf(value: unknown): WorkOrderAgentField | null {
  if (!isObject(value)) return null;
  const { field, proposal_id, agent_name, by_name, edited, proposed } = value;
  return typeof field === "string" &&
    typeof proposal_id === "string" &&
    typeof agent_name === "string" &&
    (by_name === null || typeof by_name === "string") &&
    typeof edited === "boolean" &&
    isObject(proposed) &&
    "value" in proposed &&
    Array.isArray(proposed.names) &&
    proposed.names.every((n) => typeof n === "string")
    ? {
        field,
        proposal_id,
        agent_name,
        by_name,
        edited,
        proposed: { value: proposed.value, names: proposed.names },
      }
    : null;
}

/**
 * An asset page's or location's agent marks (#575): a missing key stays
 * missing; null when either is off-shape.
 */
export function agentMarksOf(body: Record<string, unknown>): {
  agent_fields?: WorkOrderAgentField[];
  agent_grant_fields?: WorkOrderGrantField[];
} | null {
  const fields =
    body.agent_fields === undefined
      ? undefined
      : listOf(body.agent_fields, agentFieldOf);
  const granted =
    body.agent_grant_fields === undefined
      ? undefined
      : listOf(body.agent_grant_fields, grantFieldOf);
  if (fields === null || granted === null) return null;
  return {
    ...(fields ? { agent_fields: fields } : {}),
    ...(granted ? { agent_grant_fields: granted } : {}),
  };
}

export function parseWorkOrderDetail(body: unknown): WorkOrderDetail | null {
  if (!isObject(body)) return null;
  const order = workOrderOf(body.work_order);
  const asksOn = approvalAsksOnOf(body.approval_asks_on);
  const serviceBookings = listOf(body.service_bookings ?? [], serviceBookingOf);
  if (!serviceBookings) return null;
  const events = listOf(body.events, workOrderEventOf);
  const media = listOf(body.media ?? [], mediaOf);
  const requestPhotos =
    body.request_photo_ids === undefined
      ? undefined
      : listOf(body.request_photo_ids, id);
  if (requestPhotos === null) return null;
  const raisedByRule =
    body.raised_by_rule === undefined
      ? undefined
      : raisedByRuleOf(body.raised_by_rule);
  if (raisedByRule === null) return null;
  const holds = listOf(body.holds ?? [], workOrderHoldOf);
  const time = listOf(body.time ?? [], workOrderTimeOf);
  const lateTime = listOf(body.late_time ?? [], lateTimeOf);
  const lateCloseOut = listOf(body.late_closeout ?? [], lateCloseOutOf);
  const closeout =
    body.closeout === undefined || body.closeout === null
      ? null
      : closeOutOf(body.closeout);
  if (body.closeout && !closeout) return null;
  const draft =
    body.closeout_draft === undefined || body.closeout_draft === null
      ? null
      : closeOutDraftOf(body.closeout_draft);
  if (body.closeout_draft && !draft) return null;
  const aiFields = listOf(body.closeout_ai_fields ?? [], closeOutAiFieldOf);
  const agentFields = listOf(body.agent_fields ?? [], agentFieldOf);
  const grantFields = listOf(body.agent_grant_fields ?? [], grantFieldOf);
  const assignedBinCount = assignedBinCountOf(body.assigned_bin_count);
  if (body.assigned_bin_count !== undefined && !assignedBinCount) return null;
  const importedHistory = importedHistoryOf(body.imported_history);
  const guestRejections =
    body.guest_rejections === undefined
      ? undefined
      : listOf(body.guest_rejections, (row) =>
          isObject(row) &&
          typeof row.id === "string" &&
          typeof row.reason === "string"
            ? { id: row.id, reason: row.reason }
            : null,
        );
  return order &&
    events &&
    media &&
    holds &&
    time &&
    lateTime &&
    lateCloseOut &&
    aiFields &&
    agentFields &&
    grantFields &&
    guestRejections !== null
    ? {
        work_order: order,
        ...(asksOn && { approval_asks_on: asksOn }),
        ...(serviceBookings.length > 0 && {
          service_bookings: serviceBookings,
        }),
        events,
        media,
        ...(requestPhotos && { request_photo_ids: requestPhotos }),
        ...(raisedByRule && { raised_by_rule: raisedByRule }),
        holds,
        time,
        late_time: lateTime,
        closeout,
        late_closeout: lateCloseOut,
        closeout_draft: draft,
        closeout_ai_fields: aiFields,
        ...(body.agent_fields !== undefined
          ? { agent_fields: agentFields }
          : {}),
        ...(body.agent_grant_fields !== undefined
          ? { agent_grant_fields: grantFields }
          : {}),
        ...(importedHistory ? { imported_history: importedHistory } : {}),
        ...(guestRejections ? { guest_rejections: guestRejections } : {}),
        ...(assignedBinCount ? { assigned_bin_count: assignedBinCount } : {}),
      }
    : null;
}

export interface AssetWorkView {
  work_orders: WorkOrder[];
  child_assets: number;
  cancel_reasons: Record<string, string>;
  downtime_work_order_ids?: string[];
  /** Work orders on this asset the viewer may link a stop to (#1734). Older servers leave it out. */
  downtime_link_work_order_ids?: string[];
}

export function parseAssetWorkView(body: unknown): AssetWorkView | null {
  if (
    !isObject(body) ||
    typeof body.child_assets !== "number" ||
    !isObject(body.cancel_reasons)
  )
    return null;
  const orders = listOf(body.work_orders, workOrderOf);
  const reasons = Object.entries(body.cancel_reasons);
  if (!orders || reasons.some(([, r]) => typeof r !== "string")) return null;
  return {
    work_orders: orders,
    child_assets: body.child_assets,
    cancel_reasons: Object.fromEntries(reasons) as Record<string, string>,
    ...(Array.isArray(body.downtime_work_order_ids)
      ? {
          downtime_work_order_ids: body.downtime_work_order_ids.filter(
            (value): value is string => typeof value === "string",
          ),
        }
      : {}),
    ...(Array.isArray(body.downtime_link_work_order_ids)
      ? {
          downtime_link_work_order_ids:
            body.downtime_link_work_order_ids.filter(
              (value): value is string => typeof value === "string",
            ),
        }
      : {}),
  };
}

const byCodeNewest = (a: WorkOrder, b: WorkOrder) =>
  (b.code ?? "￿").length - (a.code ?? "￿").length ||
  (b.code ?? "￿").localeCompare(a.code ?? "￿") ||
  b.created_at.localeCompare(a.created_at);

export function workOrderLists<W extends WorkOrder>(
  orders: readonly W[],
): { open: W[]; closed: W[] } {
  return {
    open: orders
      .filter((w) => !isLocked(w.status))
      .sort(
        (a, b) =>
          a.priority - b.priority || byScheduledDay(a, b) || byCodeNewest(a, b),
      ),
    closed: orders
      .filter((w) => isLocked(w.status))
      .sort(
        (a, b) =>
          knownSince(b).localeCompare(knownSince(a)) || byCodeNewest(a, b),
      ),
  };
}

/** Complete may still be in the open queue, but start checks no longer apply. */
export function hasUnmetChecks(
  order: Pick<WorkOrder, "status" | "readiness">,
): boolean {
  return (
    order.status !== "complete" &&
    !isLocked(order.status) &&
    !isReady(order.readiness)
  );
}

export function searchWorkOrders<W extends WorkOrder>(
  orders: readonly W[],
  query: string,
  place?: (order: W) => string,
): W[] {
  const q = query.trim().toLowerCase();
  if (q === "") return [...orders];
  return orders.filter(
    (w) =>
      containsRecordText(w.title, q) ||
      containsRecordText(w.code ?? "", q) ||
      containsRecordText(w.imported?.source_id ?? "", q) ||
      (place && containsRecordText(place(w), q)),
  );
}

export function subTypesFor(
  subTypes: readonly WorkSubType[],
  workType: WorkType,
): WorkSubType[] {
  return subTypes
    .filter((s) => s.work_type === workType)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function workTypeLine(
  order: Pick<WorkOrder, "work_type" | "sub_type_id">,
  subTypes: readonly WorkSubType[],
): string {
  const sub = subTypes.find((s) => s.id === order.sub_type_id);
  return sub
    ? `${workTypeLabels[order.work_type]} · ${sub.name}`
    : workTypeLabels[order.work_type];
}

export function shownAt(
  event: Pick<WorkOrderEvent, "made_at" | "created_at">,
): string {
  return event.made_at !== null && event.made_at < event.created_at
    ? event.made_at
    : event.created_at;
}

const oldestFirst = (a: WorkOrderEvent, b: WorkOrderEvent) =>
  shownAt(a).localeCompare(shownAt(b)) ||
  a.created_at.localeCompare(b.created_at) ||
  a.id.localeCompare(b.id);

function lastWhere<T>(
  items: readonly T[],
  test: (item: T) => boolean,
): T | null {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i] as T;
    if (test(item)) return item;
  }
  return null;
}

export interface StepperStep {
  status: WorkOrderStatus;
  state: "done" | "current" | "future";
  at: string | null;
  /** For work an import brought in, the old system's day in place of `at`; null when its file didn't say. */
  old_day?: string | null;
}

const OLD_DAYS = {
  approved: "created_on",
  planned: null,
  in_progress: "started_on",
  complete: "completed_on",
  closed: "closed_on",
} as const;

/** The day the old system gave for a step, or null when its file gave none. */
export function oldStepDay(
  step: WorkOrderStatus,
  imported: ImportedWork,
): string | null {
  const day = OLD_DAYS[step as keyof typeof OLD_DAYS];
  return day ? imported[day] : null;
}

export function stepperOf(
  status: WorkOrderStatus,
  events: readonly WorkOrderEvent[],
  imported?: ImportedWork,
): StepperStep[] {
  const ordered = [...events].sort(oldestFirst);
  const cancelled = status === "cancelled";
  const reached = cancelled
    ? (lastWhere(ordered, (e) => e.kind === "cancelled")?.from_status ?? null)
    : status;
  const index = reached === null ? -1 : stepperStatuses.indexOf(reached);
  return stepperStatuses.map((step, i) => {
    const done = i < index || (cancelled && i === index);
    if (!done && i !== index)
      return { status: step, state: "future", at: null };
    const entered = lastWhere(ordered, (e) => e.to_status === step);
    const state = done ? "done" : "current";
    // The import's own `created` event says when Hum got it, not when it happened.
    if (imported && (!entered || entered.kind === "created"))
      return {
        status: step,
        state,
        at: null,
        old_day: oldStepDay(step, imported),
      };
    return { status: step, state, at: entered ? shownAt(entered) : null };
  });
}

export function historyOf(events: readonly WorkOrderEvent[]): WorkOrderEvent[] {
  return [...events].sort(oldestFirst);
}

export function latestEvent(
  events: readonly WorkOrderEvent[],
): WorkOrderEvent | null {
  return historyOf(events).at(-1) ?? null;
}

export function assetWork<W extends WorkOrder>(
  orders: readonly W[],
  assetIds: ReadonlySet<string>,
): { open: W[]; history: W[] } {
  const lists = workOrderLists(
    orders.filter((w) => w.asset_id !== null && assetIds.has(w.asset_id)),
  );
  return { open: lists.open, history: lists.closed };
}

/** Narrow the already permitted rows. Keep the original lists for downtime actions and for clearing the filter. */
export function assetWorkScope<W extends WorkOrder>(
  work: { open: readonly W[]; history: readonly W[] },
  onlyAssetId: string | null,
) {
  if (onlyAssetId === null) return work;
  const here = (w: W) => w.asset_id === onlyAssetId;
  return { open: work.open.filter(here), history: work.history.filter(here) };
}

export interface WorkOrderActor {
  name: string;
  role: Role | null;
  /** The person's id, stamped on a queued readiness mark. */
  id?: string;
}

/** A queued command as a phone shows it before Hum answers. */
export interface QueuedWorkOrderCommand {
  work_order_id: string;
  change_id: string;
  command: WorkOrderMove | PriorityChange | ReadinessCommand | HoldCommand;
  at: string;
}

/** What a phone holds to show queued hold commands (#158). */
export interface QueuedHoldContext {
  /** The site's hold reasons, to name a queued hold's reason as given. */
  reasons: readonly HoldReason[];
  /** The holds pulled from Hum. */
  holds: readonly WorkOrderHold[];
  /** Who is queuing them. */
  personId: string;
}

/**
 * A phone's queued moves, priority changes, readiness changes and holds,
 * shown the way Hum will apply them; one that no longer fits what the phone
 * shows is skipped, as is a start the permit or lockout check blocks (WO
 * rule 24). `holds` is every hold as shown: the pulled ones, ended or added
 * by the queue (a queued one is `pending`).
 */
export function applyWorkOrderCommands<W extends WorkOrder>(
  orders: readonly W[],
  commands: readonly QueuedWorkOrderCommand[],
  actor: WorkOrderActor,
  targets: TargetFinish,
  holdContext: QueuedHoldContext = { reasons: [], holds: [], personId: "" },
  startedOrders: ReadonlySet<string> = new Set(),
): { orders: W[]; events: WorkOrderEvent[]; holds: WorkOrderHold[] } {
  const byId = new Map(orders.map((w) => [w.id, { ...w }]));
  const started = new Set(startedOrders);
  for (const order of orders)
    if (order.status === "in_progress") started.add(order.id);
  const events: WorkOrderEvent[] = [];
  const holds = holdContext.holds.map((h) => ({ ...h }));
  const openHoldOf = (id: string) =>
    holds.find((h) => h.work_order_id === id && h.ended_at === null);
  const endHold = (
    hold: WorkOrderHold,
    kind: WorkOrderHold["end_kind"],
    at: string,
  ) => {
    Object.assign(hold, {
      ended_at: at < hold.started_at ? hold.started_at : at,
      end_kind: kind,
      ended_by: holdContext.personId,
      ended_by_name: actor.name,
      pending: true,
    });
  };
  for (const { work_order_id, change_id, command, at } of commands) {
    const order = byId.get(work_order_id);
    if (!order) continue;
    const event = {
      id: change_id,
      site_id: order.site_id,
      work_order_id,
      role: actor.role,
      company_role: actor.role === null ? null : false,
      actor_name: actor.name,
      made_at: at,
      made_offline: true,
      created_at: at,
      from_priority: null,
      to_priority: null,
    };
    if (
      command.kind === "readiness_applies" ||
      command.kind === "readiness_mark"
    ) {
      if (readinessCommandProblem(order.status, order.readiness, command))
        continue;
      order.readiness = applyReadiness(
        order.readiness,
        command,
        { id: actor.id ?? "", name: actor.name, role: actor.role },
        at,
      );
      continue;
    }
    if (command.kind === "priority") {
      if (isLocked(order.status) || order.priority !== command.from) continue;
      events.push({
        ...event,
        kind: "priority_changed",
        from_status: null,
        to_status: null,
        from_priority: command.from,
        to_priority: command.to,
        reason: command.reason.trim(),
      });
      order.priority = command.to;
      order.priority_overridden = true;
      order.finish_by = finishBy(order.target_from, targets, command.to);
      continue;
    }
    if (command.kind === "hold") {
      const reason = holdContext.reasons.find(
        (r) => r.key === command.reason_key && r.retired_at === null,
      );
      if (order.status !== command.from || !reason || openHoldOf(order.id))
        continue;
      const note = command.note?.trim() ? command.note.trim() : null;
      holds.push({
        id: command.hold_id,
        site_id: order.site_id,
        work_order_id,
        reason_key: reason.key,
        reason: reason.name,
        note,
        from_status: command.from,
        started_at: at,
        held_by_name: actor.name,
        ended_at: null,
        end_kind: null,
        ended_by: null,
        ended_by_name: null,
        created_by: holdContext.personId,
        created_at: at,
        version: 0,
        pending: true,
      });
      events.push({
        ...event,
        kind: "held",
        from_status: order.status,
        to_status: "on_hold",
        reason: reason.name,
      });
      order.status = "on_hold";
      order.status_since = at;
      continue;
    }
    if (command.kind === "resume" || command.kind === "undo_hold") {
      const hold = openHoldOf(order.id);
      if (order.status !== "on_hold" || hold?.id !== command.hold_id) continue;
      const start = checkWorkOrderStart({
        from: order.status,
        to: hold.from_status,
        hasStarted: started.has(order.id) || hold.from_status === "in_progress",
        readiness: order.readiness,
      });
      if ("error" in start) continue;
      endHold(hold, command.kind === "resume" ? "resumed" : "undone", at);
      events.push({
        ...event,
        kind: command.kind === "resume" ? "resumed" : "hold_undone",
        from_status: "on_hold",
        to_status: hold.from_status,
        reason: null,
      });
      order.status = hold.from_status;
      if (order.status === "in_progress") started.add(order.id);
      order.status_since = at;
      continue;
    }
    if (order.status !== command.from) continue;
    const to = nextStatus(order.status, command.kind)?.to;
    if (!to) continue;
    const start = checkWorkOrderStart({
      from: order.status,
      to,
      hasStarted: started.has(order.id),
      readiness: order.readiness,
    });
    if ("error" in start) continue;
    events.push({
      ...event,
      kind: eventKindOf(order.status, to),
      from_status: order.status,
      to_status: to,
      reason: "reason" in command ? command.reason.trim() : null,
    });
    const held = to === "cancelled" ? openHoldOf(order.id) : undefined;
    if (held) endHold(held, "cancelled", at);
    order.status = to;
    if (order.status === "in_progress") started.add(order.id);
    order.status_since = at;
    // Reopened, so the old system's days no longer say when it closed.
    if (command.from === "closed" && order.imported)
      order.imported = { ...order.imported, closed_there: false };
    if (command.from === "scheduled" && to === "planned")
      Object.assign(order, unscheduled);
  }
  return {
    orders: orders.map((w) => byId.get(w.id) as W),
    events,
    holds,
  };
}

export function eventKindOf(
  from: WorkOrderStatus,
  to: WorkOrderStatus,
): WorkOrderEventKind {
  if (to === "cancelled") return "cancelled";
  if (to === "on_hold") return "held";
  if (from === "on_hold") return "resumed";
  if (to === "closed") return "closed";
  if (from === "closed") return "reopened";
  const back = stepperStatuses.indexOf(to) < stepperStatuses.indexOf(from);
  return back ? "moved_back" : "moved";
}

export interface WorkOrderDraft {
  on: "asset" | "location";
  asset_id: string | null;
  location_id: string | null;
  work_type: WorkType;
  sub_type_id: string | null;
  hours: string;
  headcount: string;
  labour_override: string;
  title: string;
  description: string;
  /** Picked by a person; a new work order starts with none (WO rule 6). */
  urgency: Urgency | null;
  /** A Planner's override of the priority Hum gives; null keeps Hum's. */
  priority: Priority | null;
  priority_reason: string;
}

export function emptyDraft(
  start: Partial<WorkOrderDraft> = {},
): WorkOrderDraft {
  return {
    on: "asset",
    asset_id: null,
    location_id: null,
    work_type: "corrective",
    sub_type_id: null,
    hours: "",
    headcount: "",
    labour_override: "",
    title: "",
    description: "",
    urgency: null,
    priority: null,
    priority_reason: "",
    ...start,
  };
}

export function draftOf(order: WorkOrder): WorkOrderDraft {
  return {
    on: order.asset_id ? "asset" : "location",
    asset_id: order.asset_id,
    location_id: order.location_id,
    work_type: order.work_type,
    sub_type_id: order.sub_type_id,
    hours: order.estimated_hours === null ? "" : String(order.estimated_hours),
    headcount: String(order.planned_headcount ?? ""),
    labour_override: String(order.labour_hours_override ?? ""),
    title: order.title,
    description: order.description ?? "",
    urgency: order.urgency,
    priority: null,
    priority_reason: "",
  };
}

export type DraftProblems = Partial<{
  place: "missing";
  urgency: "missing";
  priority_reason: ReasonProblem;
  title: WorkOrderProblem;
  hours: WorkOrderProblem;
  headcount: WorkOrderProblem;
  labour_override: WorkOrderProblem;
  description: WorkOrderProblem;
}>;

export function draftProblems(
  draft: WorkOrderDraft,
  editing: boolean,
  given: Priority | null = null,
): DraftProblems {
  const problems: DraftProblems = {};
  if (!editing && (draft.on === "asset" ? !draft.asset_id : !draft.location_id))
    problems.place = "missing";
  if (!editing && draft.urgency === null) problems.urgency = "missing";
  const override = editing ? null : draftOverride(draft, given);
  const reason = override && moveReasonProblem(override.reason);
  if (reason) problems.priority_reason = reason;
  const title = titleProblem(draft.title);
  if (title) problems.title = title;
  const hours = estimateProblem(draft.hours);
  if (hours) problems.hours = hours;
  const headcount = headcountTypedProblem(draft.headcount);
  if (headcount) problems.headcount = headcount;
  const labour = estimateProblem(draft.labour_override);
  if (labour) problems.labour_override = labour;
  const description = descriptionProblem(draft.description);
  if (description) problems.description = description;
  return problems;
}

export function withWorkType(
  draft: WorkOrderDraft,
  workType: WorkType,
  subTypes: readonly { id: string; work_type: WorkType }[],
): WorkOrderDraft {
  const keeps = subTypes.some(
    (s) => s.id === draft.sub_type_id && s.work_type === workType,
  );
  return {
    ...draft,
    work_type: workType,
    sub_type_id: keeps ? draft.sub_type_id : null,
  };
}

const draftLabour = (draft: WorkOrderDraft) => ({
  planned_headcount: headcountValue(draft.headcount),
  labour_hours_override: estimateValue(draft.labour_override),
});

/** A new work order's fields; labour only when set, which an older Hum accepts. */
export function draftFields(
  draft: WorkOrderDraft,
): Pick<NewWorkOrder, EditableWorkOrderField | LabourPlanField> {
  const { planned_headcount, labour_hours_override } = draftLabour(draft);
  return {
    title: draft.title.trim(),
    work_type: draft.work_type,
    sub_type_id: draft.sub_type_id,
    description: optionalText(draft.description),
    estimated_hours: estimateValue(draft.hours),
    ...(planned_headcount !== null && { planned_headcount }),
    ...(labour_hours_override !== null && { labour_hours_override }),
  };
}

export function draftChanges(
  draft: WorkOrderDraft,
  order: WorkOrder,
): WorkOrderChanges {
  return Object.fromEntries(
    Object.entries({ ...draftFields(draft), ...draftLabour(draft) }).filter(
      ([field, value]) => (order[field as keyof WorkOrder] ?? null) !== value,
    ),
  ) as WorkOrderChanges;
}

/** The override a new work order's draft carries: none when it keeps Hum's. */
export function draftOverride(
  draft: WorkOrderDraft,
  given: Priority | null,
): { priority: Priority; reason: string } | null {
  return draft.priority === null || draft.priority === given
    ? null
    : { priority: draft.priority, reason: draft.priority_reason };
}
