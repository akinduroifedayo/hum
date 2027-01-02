import { t } from "@hum/i18n/server";
import {
  type AgentCallCode,
  type AgentProposeCode,
  type AuditError,
  agentCallReason,
  agentProposeReason,
  type LabelError,
} from "@hum/session";
import type { MiddlewareHandler } from "hono";
import type { TargetError } from "./agent-proposals.ts";

/**
 * The one shape of every error a key receives (#1456, API rule 5):
 * `{ error, message }`, a stable code and plain words, beside whatever detail
 * the route already gave (`field`, `problem`, `reason`). A person's session
 * keeps each route's own answer.
 */

export const API_VERSION = "1";
/** On every answer to a key, so a caller knows it is talking to version 1 (API rule 3). */
export const API_VERSION_HEADER = "X-Hum-Api-Version";

/** Rules only a person's own work can break: no write a key may make reaches them. */
type PersonWork =
  | `${"work_order_closeout" | "work_order_timer" | "work_order_time" | "work_order_hold" | "work_order_readiness" | "work_order_checkpoint" | "checklist" | "checkpoint" | "other_cost" | "part" | "asset_photo"}_${string}`
  | "work_order_checkpoints_undecided"
  | "work_order_on_hold"
  | "work_order_undo_too_late"
  | "work_order_changed_since_hold"
  | "work_order_media_uploading"
  | "work_order_permit_not_met"
  | "work_order_move_invalid"
  | "work_order_reason_required"
  | "work_order_start_status"
  | "work_order_kept"
  | "asset_move_cycle"
  | "asset_children_in_use"
  | "asset_state_changed"
  | "asset_moved"
  | "asset_children_changed"
  | "asset_not_retired"
  | "asset_criticality_changed"
  | "nameplate_read_not_found"
  | "request_decider"
  | "signed_out"
  | "session_ended";

type WriteCode = Exclude<
  | AgentCallCode
  | AgentProposeCode
  | TargetError["error"]
  | LabelError["error"]
  | AuditError["error"],
  PersonWork
>;

type Detail = Record<string, unknown>;

const MESSAGES = {
  checklist_not_signed: () => t("server.statusMove.checklist_not_signed"),
  work_order_permit_not_met: () =>
    t("server.statusMove.work_order_permit_not_met"),
  work_order_closeout_no_checklist: () =>
    t("server.statusMove.work_order_closeout_no_checklist"),
  work_order_closeout_incomplete: () =>
    t("server.statusMove.work_order_closeout_incomplete"),
  work_order_closeout_unconfirmed: () =>
    t("server.statusMove.work_order_closeout_unconfirmed"),
  work_order_media_uploading: () =>
    t("server.statusMove.work_order_media_uploading"),
  work_order_move_invalid: () => t("server.statusMove.work_order_move_invalid"),
  work_order_hold_changed: () => t("server.statusMove.work_order_hold_changed"),
  work_order_hold_reason_invalid: () =>
    t("server.statusMove.work_order_hold_reason_invalid"),
  work_order_checkpoints_undecided: () =>
    t("server.statusMove.work_order_checkpoints_undecided"),
  work_order_reason_required: () =>
    t("server.statusMove.work_order_reason_required"),

  key_refused: () => agentCallReason("key_refused"),
  person_access_ended: () => agentCallReason("person_access_ended"),
  too_many_requests: (d) =>
    t("server.key-errors.slowDown", { count: Number(d.retry_after) || 1 }),
  person_only: () => agentCallReason("person_only"),
  not_yet_for_agents: () => agentCallReason("not_yet_for_agents"),
  agent_read_only: () => agentCallReason("agent_read_only"),
  role_refused: () => agentProposeReason("role_refused"),
  reason_required: () => agentProposeReason("reason_required"),
  proposal_client_required: () =>
    agentProposeReason("proposal_client_required"),
  override_not_allowed: () => agentProposeReason("override_not_allowed"),
  source_refused: () => agentProposeReason("source_refused"),
  bad_request: () => t("server.key-errors.badRequest"),
  forbidden: () => t("server.key-errors.forbidden"),
  not_found: () => t("server.key-errors.notFound"),
  method_not_allowed: () => t("server.key-errors.methodNotAllowed"),
  conflict: () => t("server.key-errors.conflict"),
  gone: () => t("server.key-errors.gone"),
  payload_too_large: () => t("server.key-errors.payloadTooLarge"),
  unsupported_media_type: () => t("server.key-errors.unsupportedMediaType"),
  range_not_satisfiable: () => t("server.key-errors.rangeNotSatisfiable"),
  unavailable: () => t("server.key-errors.unavailable"),
  internal_error: () => t("server.key-errors.internalError"),
  request_id_required: () => t("server.key-errors.requestIdRequired"),
  request_id_invalid: () => t("server.key-errors.requestIdInvalid"),
  request_id_reused: () => t("server.key-errors.requestIdReused"),
  feed_off: () => t("server.key-errors.feedOff"),
  grant_ended: () => t("server.key-errors.grantEnded"),
  page_limit_invalid: (d) =>
    t("server.key-errors.pageLimitInvalid", { max: String(d.max) }),
  cursor_invalid: () => t("server.key-errors.cursorInvalid"),
  cursor_expired: () => t("server.key-errors.cursorExpired"),
  records_changed: () => t("server.key-errors.recordsChanged"),
  figures_changed: () => t("server.key-errors.figuresChanged"),
  too_many_buckets: (d) =>
    t("server.key-errors.tooManyBuckets", { max: String(d.max) }),
  invalid: (d) => t("server.key-errors.invalid", { field: String(d.field) }),
  not_allowed: () => t("server.key-errors.notAllowed"),
  id_taken: () => t("server.key-errors.idTaken"),
  expired: () => t("server.key-errors.expired"),
  export_running: () => t("server.key-errors.exportRunning"),
  labels_missing: () => t("server.key-errors.labelsMissing"),
  priority_setting_changed: () => t("server.key-errors.prioritySettingChanged"),
  code_taken: () => t("server.key-errors.codeTaken"),
  location_cycle: () => t("server.key-errors.locationCycle"),
  location_parent_missing: () => t("server.key-errors.locationParentMissing"),
  location_parent_other_site: () =>
    t("server.key-errors.locationParentOtherSite"),
  asset_location_missing: () => t("server.key-errors.assetLocationMissing"),
  asset_location_other_site: () =>
    t("server.key-errors.assetLocationOtherSite"),
  asset_parent_missing: () => t("server.key-errors.assetParentMissing"),
  asset_parent_other_site: () => t("server.key-errors.assetParentOtherSite"),
  asset_parent_other_location: () =>
    t("server.key-errors.assetParentOtherLocation"),
  asset_parent_retired: () => t("server.key-errors.assetParentRetired"),
  asset_retired: () => t("server.key-errors.assetRetired"),
  asset_created_retired: () => t("server.key-errors.assetCreatedRetired"),
  asset_type_archived: () => t("server.key-errors.assetTypeArchived"),
  asset_type_other_organisation: () =>
    t("server.key-errors.assetTypeOtherOrganisation"),
  asset_value_unknown_field: () =>
    t("server.key-errors.assetValueUnknownField"),
  asset_value_field_removed: () =>
    t("server.key-errors.assetValueFieldRemoved"),
  asset_value_invalid: () => t("server.key-errors.assetValueInvalid"),
  work_order_status_changed: () =>
    t("server.key-errors.workOrderStatusChanged"),
  work_order_priority_changed: () =>
    t("server.key-errors.workOrderPriorityChanged"),
  work_order_locked: () => t("server.key-errors.workOrderLocked"),
  work_order_asset_missing: () => t("server.key-errors.workOrderAssetMissing"),
  work_order_asset_retired: () => t("server.key-errors.workOrderAssetRetired"),
  work_order_location_missing: () =>
    t("server.key-errors.workOrderLocationMissing"),
  work_order_sub_type_invalid: () =>
    t("server.key-errors.workOrderSubTypeInvalid"),
  work_order_place_fixed: () => t("server.key-errors.workOrderPlaceFixed"),
  work_order_follow_up_missing: () =>
    t("server.key-errors.workOrderFollowUpMissing"),
  work_order_follow_up_fixed: () =>
    t("server.key-errors.workOrderFollowUpFixed"),
  work_order_schedule_incomplete: () =>
    t("server.key-errors.workOrderScheduleIncomplete"),
  work_order_needs_schedule: () =>
    t("server.key-errors.workOrderNeedsSchedule"),
  work_order_waiting_approval: () =>
    t("server.key-errors.workOrderWaitingApproval"),
  work_order_approval_rejected: () =>
    t("server.key-errors.workOrderApprovalRejected"),
  work_order_shift_off: () => t("server.key-errors.workOrderShiftOff"),
  work_order_shift_invalid: () => t("server.key-errors.workOrderShiftInvalid"),
  work_order_crew_invalid: () => t("server.key-errors.workOrderCrewInvalid"),
  work_order_person_invalid: () =>
    t("server.key-errors.workOrderPersonInvalid"),
  work_order_lead_twice: () => t("server.key-errors.workOrderLeadTwice"),
  work_order_not_assigned: () => t("server.key-errors.workOrderNotAssigned"),
  meter_input_invalid: () => t("server.key-errors.meterInputInvalid"),
  comment_input_invalid: () => t("server.key-errors.commentInputInvalid"),
  mention_refused: () => t("server.key-errors.mentionRefused"),
  comment_not_author: () => t("server.key-errors.commentNotAuthor"),
  comment_edit_window: (detail) =>
    typeof detail.reason === "string"
      ? detail.reason
      : t("server.key-errors.commentEditWindow"),
  comment_withdrawn: () => t("server.key-errors.commentWithdrawn"),
  request_paused: () => t("server.key-errors.requestPaused"),
  request_place_missing: () => t("server.key-errors.requestPlaceMissing"),
  request_limit_reached: () => t("server.key-errors.requestLimitReached"),
  request_decided: () => t("server.key-errors.requestDecided"),
  request_reason_required: () => t("server.key-errors.requestReasonRequired"),
  request_work_order_missing: () =>
    t("server.key-errors.requestWorkOrderMissing"),
  request_work_order_not_new: () =>
    t("server.key-errors.requestWorkOrderNotNew"),
  request_work_order_locked: () =>
    t("server.key-errors.requestWorkOrderLocked"),
  related_request_unavailable: () =>
    t("server.key-errors.relatedRequestUnavailable"),
} satisfies Record<WriteCode, (detail: Detail) => string> &
  Record<string, (detail: Detail) => string>;

export type KeyErrorCode = keyof typeof MESSAGES;

/** Every code a key can receive, for the docs. */
export const KEY_ERROR_CODES = Object.keys(MESSAGES) as KeyErrorCode[];

const isKeyErrorCode = (value: unknown): value is KeyErrorCode =>
  typeof value === "string" && Object.hasOwn(MESSAGES, value);

const BY_STATUS: Readonly<Record<number, KeyErrorCode>> = {
  401: "key_refused",
  403: "forbidden",
  404: "not_found",
  405: "method_not_allowed",
  409: "conflict",
  410: "gone",
  413: "payload_too_large",
  415: "unsupported_media_type",
  416: "range_not_satisfiable",
  429: "too_many_requests",
  502: "unavailable",
  503: "unavailable",
};

const codeFor = (status: number): KeyErrorCode =>
  BY_STATUS[status] ?? (status >= 500 ? "internal_error" : "bad_request");

/** The error body for `code`, for a route that refuses a key itself. */
export function keyError(code: KeyErrorCode, detail: Detail = {}) {
  return { ...detail, error: code, message: MESSAGES[code](detail) };
}

/** A route's own error answer in the one shape; a code not in the list becomes its status's, kept as `detail`. */
export function shapeKeyError(status: number, body: unknown): Detail {
  const own: Detail =
    body !== null && typeof body === "object" && !Array.isArray(body)
      ? (body as Detail)
      : {};
  if (isKeyErrorCode(own.error)) return keyError(own.error, own);
  return keyError(
    codeFor(status),
    status < 500 && typeof own.error === "string"
      ? { ...own, detail: own.error }
      : own,
  );
}

const isJson = (res: Response) =>
  /^application\/json\b/i.test(res.headers.get("content-type") ?? "");

/** Gives each answer to a key its version, and each refusal the one shape. First on `/api/*`, so nothing answers a key without it. */
export function keyAnswers(
  isKeyCall: (request: Request) => boolean,
): MiddlewareHandler {
  return async (c, next) => {
    await next();
    if (!isKeyCall(c.req.raw)) return;
    const { res } = c;
    if (res.status >= 400 && c.req.method !== "HEAD") {
      const body: unknown = isJson(res)
        ? await res.json().catch(() => null)
        : null;
      const rpc =
        body !== null && typeof body === "object" && "jsonrpc" in body;
      const headers = new Headers(res.headers);
      headers.delete("content-length");
      headers.delete("etag");
      headers.set("content-type", "application/json");
      c.res = undefined;
      c.res = new Response(
        JSON.stringify(rpc ? body : shapeKeyError(res.status, body)),
        { status: res.status, headers },
      );
    }
    c.header(API_VERSION_HEADER, API_VERSION);
  };
}
