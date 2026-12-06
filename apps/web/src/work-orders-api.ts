import {
  type AssetWorkView,
  isWorkOrderRefusal,
  type Media,
  mediaOf,
  type PlanChanges,
  type Priority,
  type PrioritySetting,
  parseAssetWorkView,
  parsePrioritySetting,
  parseWorkOrderDetail,
  parseWorkOrdersView,
  type ReadinessCheckName,
  SessionViewError,
  type Urgency,
  type WorkOrderChanges,
  type WorkOrderDetail,
  type WorkOrderError,
  type WorkOrderMove,
  type WorkOrdersView,
  type WorkType,
} from "@hum/session";
import * as api from "./api-call.ts";

export type WorkOrdersFailure = api.Failure<WorkOrderError>;
export type WorkOrdersResult<T> = api.Result<T, WorkOrderError>;

export interface CreateWorkOrder {
  id: string;
  follow_up_of?: string;
  asset_id: string | null;
  location_id: string | null;
  title: string;
  work_type: WorkType;
  sub_type_id: string | null;
  description: string | null;
  estimated_hours: number | null;
  urgency: Urgency;
  /** A Planner's override of the priority Hum gives, with its reason. */
  override?: { priority: Priority; reason: string };
}

/** A Planner's override (WO rule 6): from the priority they saw. */
export interface PriorityChangeInput {
  from: Priority;
  to: Priority;
  reason: string;
}

export interface WorkOrdersApi {
  list(siteId: string): Promise<WorkOrdersResult<WorkOrdersView>>;
  detail(id: string): Promise<WorkOrdersResult<WorkOrderDetail>>;
  create(
    siteId: string,
    input: CreateWorkOrder,
  ): Promise<WorkOrdersResult<WorkOrderDetail>>;
  update(
    id: string,
    changes: WorkOrderChanges & PlanChanges,
  ): Promise<WorkOrdersResult<WorkOrderDetail>>;
  move(
    id: string,
    move: WorkOrderMove,
  ): Promise<WorkOrdersResult<WorkOrderDetail>>;
  changePriority(
    id: string,
    change: PriorityChangeInput,
  ): Promise<WorkOrdersResult<WorkOrderDetail>>;
  /** The site's priority table and targets; an Admin's (editSites). */
  prioritySetting(siteId: string): Promise<WorkOrdersResult<PrioritySetting>>;
  savePrioritySetting(
    siteId: string,
    setting: PrioritySetting,
  ): Promise<WorkOrdersResult<PrioritySetting>>;
  forAsset(assetId: string): Promise<WorkOrdersResult<AssetWorkView>>;
  /** #159: a Planner or Supervisor picks whether a readiness check applies. */
  setReadinessApplies(
    id: string,
    check: ReadinessCheckName,
    applies: boolean,
  ): Promise<WorkOrdersResult<WorkOrderDetail>>;
  /** #159: a check's roles mark it met or set it back, with an optional note. */
  markReadiness(
    id: string,
    check: ReadinessCheckName,
    met: boolean,
    note: string | null,
  ): Promise<WorkOrdersResult<WorkOrderDetail>>;
  /** AI rule 9: an Admin at the site deletes a recording. */
  deleteRecording(mediaId: string): Promise<DeleteRecordingResult>;
  /** WO rule 20: a Supervisor, Manager or Admin marks a file that can't arrive Missing. */
  markMissing(mediaId: string, reason: string): Promise<MarkMissingResult>;
}

const MARK_REFUSALS = [
  "not_found",
  "not_allowed",
  "invalid",
  "media_gone",
  "media_verified",
  "media_already_missing",
  "work_order_locked",
] as const;

type MarkRefusal = (typeof MARK_REFUSALS)[number];

export type MarkMissingResult = api.Result<Media, { error: MarkRefusal }>;

function parseMarkError(body: unknown): { error: MarkRefusal } | null {
  const error =
    typeof body === "object" && body !== null && "error" in body
      ? body.error
      : null;
  const known = MARK_REFUSALS.find((r) => r === error);
  return known ? { error: known } : null;
}

export type DeleteRecordingResult = api.Result<
  true,
  { error: "not_found" } | { error: "not_allowed" }
>;

/** A photo's or recording's bytes; Hum checks who may load them. */
export function mediaContentPath(mediaId: string): string {
  return `/api/media/${encodeURIComponent(mediaId)}/content`;
}

function parseDeleteError(
  body: unknown,
): { error: "not_found" } | { error: "not_allowed" } | null {
  const error =
    typeof body === "object" && body !== null && "error" in body
      ? body.error
      : null;
  return error === "not_found" || error === "not_allowed" ? { error } : null;
}

const SIMPLE = new Set([
  "not_found",
  "role_refused",
  "bad_request",
  "id_taken",
  "priority_setting_changed",
]);
const FIELDS = new Set([
  "title",
  "description",
  "estimated_hours",
  "reason",
  "note",
]);
const PROBLEMS = new Set(["blank", "too_long", "not_hours"]);

export function parseWorkOrderError(body: unknown): WorkOrderError | null {
  if (typeof body !== "object" || body === null || !("error" in body))
    return null;
  const { error } = body as { error: unknown };
  if (typeof error !== "string") return null;
  if (SIMPLE.has(error) || isWorkOrderRefusal(error))
    return { error } as WorkOrderError;
  if (error === "invalid") {
    const { field, problem } = body as { field?: unknown; problem?: unknown };
    if (
      typeof field === "string" &&
      FIELDS.has(field) &&
      typeof problem === "string" &&
      PROBLEMS.has(problem)
    )
      return { error, field, problem } as WorkOrderError;
  }
  return null;
}

function parsed<T>(read: (body: unknown) => T | null) {
  return (body: unknown): T => {
    const value = read(body);
    if (!value) throw new SessionViewError("answer is not a work orders view");
    return value;
  };
}

export function createWorkOrdersApi(
  fetchImpl: api.Fetch = api.humFetch,
): WorkOrdersApi {
  const call = api.createCaller(fetchImpl, parseWorkOrderError);
  const callMedia = api.createCaller(fetchImpl, parseDeleteError);
  const callMark = api.createCaller(fetchImpl, parseMarkError);
  const orderPath = (id: string) =>
    `/api/work-orders/${encodeURIComponent(id)}`;
  const settingPath = (siteId: string) =>
    `/api/sites/${encodeURIComponent(siteId)}/priority-setting`;
  const detail = parsed(parseWorkOrderDetail);
  return {
    list: (siteId) =>
      call(
        `/api/sites/${encodeURIComponent(siteId)}/work-orders`,
        { method: "GET" },
        parsed(parseWorkOrdersView),
      ),
    detail: (id) => call(orderPath(id), { method: "GET" }, detail),
    create: (siteId, body) =>
      call(
        `/api/sites/${encodeURIComponent(siteId)}/work-orders`,
        { method: "POST", body },
        detail,
      ),
    update: (id, body) =>
      call(orderPath(id), { method: "PATCH", body }, detail),
    move: (id, { kind, ...body }) =>
      call(`${orderPath(id)}/${kind}`, { method: "POST", body }, detail),
    changePriority: (id, body) =>
      call(`${orderPath(id)}/priority`, { method: "POST", body }, detail),
    setReadinessApplies: (id, check, applies) =>
      call(
        `${orderPath(id)}/readiness/${encodeURIComponent(check)}`,
        { method: "PUT", body: { applies } },
        detail,
      ),
    markReadiness: (id, check, met, note) =>
      call(
        `${orderPath(id)}/readiness/${encodeURIComponent(check)}/mark`,
        { method: "POST", body: { met, note } },
        detail,
      ),
    prioritySetting: (siteId) =>
      call(
        settingPath(siteId),
        { method: "GET" },
        parsed(parsePrioritySetting),
      ),
    savePrioritySetting: (siteId, body) =>
      call(
        settingPath(siteId),
        { method: "PUT", body },
        parsed(parsePrioritySetting),
      ),
    forAsset: (assetId) =>
      call(
        `/api/assets/${encodeURIComponent(assetId)}/work-orders`,
        { method: "GET" },
        parsed(parseAssetWorkView),
      ),
    deleteRecording: (mediaId) =>
      callMedia(
        `/api/media/${encodeURIComponent(mediaId)}/delete`,
        { method: "POST", body: {} },
        () => true as const,
      ),
    markMissing: (mediaId, reason) =>
      callMark(
        `/api/media/${encodeURIComponent(mediaId)}/missing`,
        { method: "POST", body: { reason } },
        parsed((body) =>
          typeof body === "object" && body !== null && "media" in body
            ? mediaOf(body.media)
            : null,
        ),
      ),
  };
}
