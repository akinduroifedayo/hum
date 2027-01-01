import {
  type ApprovalRulesView,
  type ApprovalSubmitError,
  type ApprovalSubmitOutcome,
  type AssetWorkView,
  approvalPaths,
  type ChecklistResultInput,
  type ChecklistStepFields,
  type ChecklistTemplate,
  type CloseOutChanges,
  type CloseOutCommand,
  type CloseOutSetting,
  type CloseOutSettingError,
  type CloseOutSettingInput,
  type CloseOutValues,
  type EstimatedCostSuggestion,
  type FindingResponseInput,
  type HoldableStatus,
  type HoldReasonInput,
  type HoldReasons,
  type HoldReasonsError,
  isWorkOrderRefusal,
  labourPlanFields,
  liveTimeCategories,
  type Media,
  mediaOf,
  NORMAL_CATEGORY,
  type PlanChanges,
  type Priority,
  type PrioritySetting,
  parseApprovalRules,
  parseApprovalSubmitOutcome,
  parseAssetWorkView,
  parseCloseOutSetting,
  parseHoldReasons,
  parseLabourSetting,
  parsePrioritySetting,
  parseSimilarFixes,
  parseSimilarFixSummary,
  parseWorkOrderDetail,
  parseWorkOrdersView,
  peaksOf,
  type ReadinessCheckName,
  SessionViewError,
  type SimilarFix,
  type SimilarFixSummary,
  type TimeCategory,
  type TimeEntryInput,
  type Urgency,
  type WorkOrderChanges,
  type WorkOrderDetail,
  type WorkOrderError,
  type WorkOrderMove,
  type WorkOrdersView,
  type WorkType,
} from "@hum/session";
import * as api from "./api-call.ts";
import type { PersonOnly } from "./approvals-api.ts";
import {
  type ChecklistRecord,
  parseChecklistRecord,
  parseTemplate,
  parseTemplates,
} from "./checklist-model.ts";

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
  planned_headcount?: number | null;
  labour_hours_override?: number | null;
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

export interface SiteHoldReasonsView extends HoldReasons {
  /** How many holds gave each reason key (`Used N times`). */
  used: Record<string, number>;
}

export type HoldReasonsApiError =
  | HoldReasonsError
  | {
      error:
        | "hold_reasons_changed"
        | "not_found"
        | "role_refused"
        | "bad_request";
    };

export type HoldReasonsResult = api.Result<
  SiteHoldReasonsView,
  HoldReasonsApiError
>;

/** #162: an Admin's close-out settings save (`editSites`). */
export type CloseOutSettingApiError =
  | CloseOutSettingError
  | {
      error:
        | "closeout_setting_changed"
        | "not_found"
        | "role_refused"
        | "bad_request";
    };

export type CloseOutSettingResult = api.Result<
  CloseOutSetting,
  CloseOutSettingApiError
>;

export interface PutOnHoldInput {
  from: HoldableStatus;
  hold_id: string;
  reason_key: string;
  note: string | null;
}

export type SiteWorkOrdersView = WorkOrdersView & {
  break_in_work_order_ids?: string[];
};

export interface WorkOrdersApi {
  /** `automatic` when no person asks, here and below: it tells them nothing, and a list isn't their activity. */
  list(
    siteId: string,
    automatic?: boolean,
  ): Promise<WorkOrdersResult<SiteWorkOrdersView>>;
  detail(
    id: string,
    automatic?: boolean,
  ): Promise<WorkOrdersResult<WorkOrderDetail>>;
  estimatedCostSuggestion(
    id: string,
  ): Promise<WorkOrdersResult<EstimatedCostSuggestion>>;
  /** Read by a form to say whom its save will ask (#1481). */
  approvalRules(siteId: string): Promise<WorkOrdersResult<ApprovalRulesView>>;
  /** Asks for a new decision on a rejected work order (#1488). */
  submitApproval(id: string, approvalId: string): Promise<SubmitApprovalResult>;
  create(
    siteId: string,
    input: CreateWorkOrder,
  ): Promise<WorkOrdersResult<WorkOrderDetail>>;
  /** `reason` is kept on the change record when the move touches a locked week (#175). */
  update(
    id: string,
    changes: WorkOrderChanges & PlanChanges & { reason?: string },
  ): Promise<WorkOrdersResult<WorkOrderDetail>>;
  move(
    id: string,
    move: WorkOrderMove,
  ): Promise<WorkOrdersResult<WorkOrderDetail>>;
  changePriority(
    id: string,
    change: PriorityChangeInput,
  ): Promise<WorkOrdersResult<WorkOrderDetail>>;
  /** #158: put on hold, resume to recorded prior status, undo within grace window. */
  hold(
    id: string,
    input: PutOnHoldInput,
  ): Promise<WorkOrdersResult<WorkOrderDetail>>;
  resume(
    id: string,
    holdId: string,
  ): Promise<WorkOrdersResult<WorkOrderDetail>>;
  undoHold(
    id: string,
    holdId: string,
  ): Promise<WorkOrdersResult<WorkOrderDetail>>;
  /** #158: start/stop own timer or add manual time entry. */
  logTime(
    id: string,
    entry: TimeEntryInput,
  ): Promise<WorkOrdersResult<WorkOrderDetail>>;
  timeCategories(
    siteId: string,
    signal?: AbortSignal,
  ): Promise<WorkOrdersResult<TimeCategory[]>>;
  /** #158 / #151: site hold reasons and usage counts; saving needs an Admin. */
  holdReasons(siteId: string): Promise<HoldReasonsResult>;
  saveHoldReasons(
    siteId: string,
    input: { version: number; reasons: HoldReasonInput[] },
  ): Promise<HoldReasonsResult>;
  /** The site's priority table and targets; an Admin's (editSites). */
  prioritySetting(siteId: string): Promise<WorkOrdersResult<PrioritySetting>>;
  savePrioritySetting(
    siteId: string,
    setting: PrioritySetting,
  ): Promise<WorkOrdersResult<PrioritySetting>>;
  forAsset(
    assetId: string,
    automatic?: boolean,
  ): Promise<WorkOrdersResult<AssetWorkView>>;
  similarFixes(id: string): Promise<WorkOrdersResult<SimilarFix[]>>;
  /** The AI lines already written for that list. Asks the AI nothing. */
  similarFixSummary(id: string): Promise<WorkOrdersResult<SimilarFixSummary>>;
  /** Has the AI write them, and waits for it. */
  writeSimilarFixSummary(
    id: string,
  ): Promise<WorkOrdersResult<SimilarFixSummary>>;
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
  /** #162: typed close-out fields, by whoever may Complete (WO rule 8). */
  editCloseOut(
    id: string,
    changes: CloseOutChanges,
    seen?: CloseOutValues,
    submitted?: CloseOutValues | CloseOutValues[],
  ): Promise<WorkOrdersResult<WorkOrderDetail>>;
  /** #162: confirming the close-out, by the technician or in their place (Q8); #165: confirming or dismissing Hum's draft. */
  confirmCloseOut(
    id: string,
    command: CloseOutCommand,
  ): Promise<WorkOrdersResult<WorkOrderDetail>>;
  /** #165: Try again on a draft Hum couldn't make. */
  retryDraft(id: string): Promise<WorkOrdersResult<WorkOrderDetail>>;
  /** #162: the site's required fields, Close automatically and pick lists. */
  closeOutSetting(siteId: string): Promise<CloseOutSettingResult>;
  saveCloseOutSetting(
    siteId: string,
    input: CloseOutSettingInput,
  ): Promise<CloseOutSettingResult>;
  /** #162: part names typed earlier at the site (Q11). */
  partSuggestions(
    siteId: string,
    typed: string,
  ): Promise<WorkOrdersResult<string[]>>;
  /** AI rule 9: an Admin at the site deletes a recording. */
  deleteRecording(mediaId: string): Promise<DeleteRecordingResult>;
  /** WO rule 20: a Supervisor, Manager or Admin marks a file that can't arrive Missing. */
  markMissing(mediaId: string, reason: string): Promise<MarkMissingResult>;
  /** #171: the checklist record everyone who reads the work order sees. */
  checklist(id: string): Promise<WorkOrdersResult<ChecklistRecord>>;
  /** #171: a Planner's steps (`buildChecklists`), one at a time. */
  addChecklistStep(
    id: string,
    fields: ChecklistStepFields,
  ): Promise<WorkOrdersResult<ChecklistRecord>>;
  editChecklistStep(
    id: string,
    stepId: string,
    changes: Partial<ChecklistStepFields>,
  ): Promise<WorkOrdersResult<ChecklistRecord>>;
  removeChecklistStep(
    id: string,
    stepId: string,
  ): Promise<WorkOrdersResult<ChecklistRecord>>;
  orderChecklist(
    id: string,
    order: readonly string[],
  ): Promise<WorkOrdersResult<ChecklistRecord>>;
  recordChecklistResult(
    id: string,
    input: ChecklistResultInput & { id: string },
  ): Promise<WorkOrdersResult<ChecklistRecord>>;
  /** #1701: links work to a finding, or says why a failed step needs none. */
  answerChecklistFinding(
    id: string,
    resultId: string,
    input: FindingResponseInput & { id: string },
  ): Promise<WorkOrdersResult<ChecklistRecord>>;
  signOffChecklist(
    id: string,
    signoffId: string,
  ): Promise<WorkOrdersResult<ChecklistRecord>>;
  /** #171: the site's checklist templates, saved from and applied to work orders. */
  checklistTemplates(
    siteId: string,
  ): Promise<WorkOrdersResult<ChecklistTemplate[]>>;
  saveChecklistTemplate(
    id: string,
    name: string,
  ): Promise<WorkOrdersResult<ChecklistTemplate>>;
  applyChecklistTemplate(
    id: string,
    templateId: string,
  ): Promise<WorkOrdersResult<ChecklistRecord>>;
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

const askedPeaks = new Map<string, Promise<number[] | null>>();

/**
 * #282: a recording's 48 waveform peaks, or null when it has none or this
 * person may not play it (Hum answers them only to those who may; AI rule 9).
 * Each recording is asked once per page load: its peaks never change. No
 * connection or a server error drops the answer so the next render asks again.
 */
export function mediaPeaks(
  mediaId: string,
  fetchImpl: api.Fetch = api.humFetch,
): Promise<number[] | null> {
  const known = fetchImpl === api.humFetch ? askedPeaks.get(mediaId) : null;
  if (known) return known;
  const answer = fetchImpl(`/api/media/${encodeURIComponent(mediaId)}/peaks`, {
    method: "GET",
    credentials: "same-origin",
  })
    .then(async (res) => {
      if (res.status >= 500) askedPeaks.delete(mediaId);
      if (!res.ok) return null;
      const body: unknown = await res.json();
      return peaksOf(
        typeof body === "object" && body !== null && "peaks" in body
          ? body.peaks
          : null,
      );
    })
    .catch(() => {
      askedPeaks.delete(mediaId);
      return null;
    });
  if (fetchImpl === api.humFetch) askedPeaks.set(mediaId, answer);
  return answer;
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

type SubmitError = ApprovalSubmitError | PersonOnly;
export type SubmitApprovalFailure = api.Failure<SubmitError>;
export type SubmitApprovalResult = api.Result<
  { outcome: ApprovalSubmitOutcome; detail: WorkOrderDetail },
  SubmitError
>;

const SUBMIT_ERRORS = new Set([
  "not_found",
  "role_refused",
  "bad_request",
  "person_only",
  "approval_needs_person",
  "approval_not_rejected",
  "approval_ended",
  "work_order_started",
  "approval_nothing_changed",
]);

function parseSubmitError(body: unknown): SubmitError | null {
  if (typeof body !== "object" || body === null || !("error" in body))
    return null;
  const { error } = body;
  return typeof error === "string" && SUBMIT_ERRORS.has(error)
    ? ({ error } as SubmitError)
    : null;
}

const SIMPLE = new Set([
  "not_found",
  "role_refused",
  "bad_request",
  "id_taken",
  "priority_setting_changed",
]);
const FIELDS = new Set<string>([
  "title",
  "description",
  "estimated_hours",
  "estimated_cost",
  ...labourPlanFields,
  "reason",
  "note",
  // Checklist steps and templates (#171).
  "name",
  "section",
  "reading_min",
  "reading_max",
  "reading_unit",
]);
const PROBLEMS = new Set([
  "blank",
  "too_long",
  "not_hours",
  "not_headcount",
  "not_estimated_cost",
  "out_of_range",
  "limits_reversed",
  "reading_only",
]);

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
      field === "parts_used" &&
      (problem === "quantity" ||
        problem === "part_name_blank" ||
        problem === "too_many_parts" ||
        problem === "too_long")
    )
      return { error, field, problem };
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

/** Each close-out command's route under `/api/work-orders/:id/close-out/`. */
const CLOSE_OUT_COMMAND_PATHS = {
  confirm: "confirm",
  confirm_for: "confirm-for",
  confirm_draft: "draft/confirm",
  confirm_draft_for: "draft/confirm-for",
  dismiss_draft: "draft/dismiss",
} as const satisfies Record<CloseOutCommand["kind"], string>;

function parsed<T>(read: (body: unknown) => T | null) {
  return (body: unknown): T => {
    const value = read(body);
    if (!value) throw new SessionViewError("answer is not a work orders view");
    return value;
  };
}

const HOLD_REASONS_SIMPLE = new Set([
  "hold_reasons_none_live",
  "hold_reason_name_taken",
  "hold_reason_kept",
  "hold_reasons_changed",
  "not_found",
  "role_refused",
  "bad_request",
]);

function parseHoldReasonsError(body: unknown): HoldReasonsApiError | null {
  if (typeof body !== "object" || body === null || !("error" in body))
    return null;
  const { error } = body as { error: unknown };
  if (typeof error !== "string") return null;
  if (HOLD_REASONS_SIMPLE.has(error)) return { error } as HoldReasonsApiError;
  if (error === "invalid") {
    const { field, problem } = body as { field?: unknown; problem?: unknown };
    if (field === "name" && (problem === "blank" || problem === "too_long"))
      return { error, field, problem };
  }
  return null;
}

const CLOSE_OUT_SETTING_SIMPLE = new Set([
  "closeout_setting_changed",
  "closeout_entry_kept",
  "closeout_entry_name_taken",
  "not_found",
  "role_refused",
  "bad_request",
]);

export function parseCloseOutSettingError(
  body: unknown,
): CloseOutSettingApiError | null {
  if (typeof body !== "object" || body === null || !("error" in body))
    return null;
  const { error } = body as { error: unknown };
  if (typeof error !== "string") return null;
  if (CLOSE_OUT_SETTING_SIMPLE.has(error))
    return { error } as CloseOutSettingApiError;
  if (error === "invalid") {
    const { field, problem } = body as { field?: unknown; problem?: unknown };
    if (field === "name" && (problem === "blank" || problem === "too_long"))
      return { error, field, problem };
  }
  return null;
}

function parseSuggestions(body: unknown): string[] | null {
  if (typeof body !== "object" || body === null) return null;
  const list = (body as { suggestions?: unknown }).suggestions;
  return Array.isArray(list) && list.every((s) => typeof s === "string")
    ? list
    : null;
}

function parseSiteHoldReasonsView(body: unknown): SiteHoldReasonsView | null {
  const base = parseHoldReasons(body);
  if (!base || typeof body !== "object" || body === null) return null;
  const rawUsed = (body as { used?: unknown }).used;
  const used: Record<string, number> = {};
  if (typeof rawUsed === "object" && rawUsed !== null) {
    for (const [k, v] of Object.entries(rawUsed)) {
      if (typeof v === "number" && Number.isFinite(v)) used[k] = v;
    }
  }
  return { ...base, used };
}

function parseSiteWorkOrdersView(body: unknown): SiteWorkOrdersView | null {
  const view = parseWorkOrdersView(body);
  if (!view) return null;
  if (
    typeof body !== "object" ||
    body === null ||
    !("break_in_work_order_ids" in body)
  )
    return view;
  const ids: unknown = body.break_in_work_order_ids;
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === "string"))
    return null;
  return { ...view, break_in_work_order_ids: ids };
}

export function createWorkOrdersApi(
  fetchImpl: api.Fetch = api.humFetch,
): WorkOrdersApi {
  const call = api.createCaller(fetchImpl, parseWorkOrderError);
  const callAgain = api.createCaller(
    api.automaticReads(fetchImpl),
    parseWorkOrderError,
  );
  const callHoldReasons = api.createCaller(fetchImpl, parseHoldReasonsError);
  const callCloseOutSetting = api.createCaller(
    fetchImpl,
    parseCloseOutSettingError,
  );
  const callSubmit = api.createCaller(fetchImpl, parseSubmitError);
  const callMedia = api.createCaller(fetchImpl, parseDeleteError);
  const callMark = api.createCaller(fetchImpl, parseMarkError);
  const orderPath = (id: string) =>
    `/api/work-orders/${encodeURIComponent(id)}`;
  const settingPath = (siteId: string) =>
    `/api/sites/${encodeURIComponent(siteId)}/priority-setting`;
  const closeOutSettingPath = (siteId: string) =>
    `/api/sites/${encodeURIComponent(siteId)}/close-out-settings`;
  const holdReasonsPath = (siteId: string) =>
    `/api/sites/${encodeURIComponent(siteId)}/hold-reasons`;
  const detail = parsed(parseWorkOrderDetail);
  const checklist = parsed(parseChecklistRecord);
  const checklistPath = (id: string) => `${orderPath(id)}/checklist`;
  const stepPath = (id: string, stepId: string) =>
    `${checklistPath(id)}/steps/${encodeURIComponent(stepId)}`;
  const timeDetail = parsed((body) =>
    typeof body === "object" && body !== null && "detail" in body
      ? parseWorkOrderDetail((body as { detail: unknown }).detail)
      : null,
  );
  return {
    list: (siteId, automatic = false) =>
      (automatic ? callAgain : call)(
        `/api/sites/${encodeURIComponent(siteId)}/work-orders?break_in=1`,
        { method: "GET" },
        parsed(parseSiteWorkOrdersView),
      ),
    detail: (id, automatic = false) =>
      (automatic ? callAgain : call)(orderPath(id), { method: "GET" }, detail),
    approvalRules: (siteId) =>
      call(
        `/api/sites/${encodeURIComponent(siteId)}/approval-rules`,
        { method: "GET" },
        parsed(parseApprovalRules),
      ),
    submitApproval: (id, approval_id) =>
      callSubmit(
        approvalPaths.submitAgain(encodeURIComponent(id)),
        { method: "POST", body: { approval_id } },
        (body) => ({
          outcome: parseApprovalSubmitOutcome(body),
          detail: detail((body as { detail?: unknown }).detail),
        }),
      ),
    estimatedCostSuggestion: (id) =>
      call(
        `${orderPath(id)}/estimated-cost-suggestion`,
        { method: "GET" },
        parsed((body): EstimatedCostSuggestion | null => {
          if (
            !body ||
            typeof body !== "object" ||
            !("amount" in body) ||
            !(body.amount === null || typeof body.amount === "number") ||
            !("reserved_parts" in body) ||
            typeof body.reserved_parts !== "number" ||
            !("unpriced_parts" in body) ||
            typeof body.unpriced_parts !== "number"
          )
            return null;
          return {
            amount: body.amount,
            reserved_parts: body.reserved_parts,
            unpriced_parts: body.unpriced_parts,
          };
        }),
      ),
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
    hold: (id, body) =>
      call(`${orderPath(id)}/hold`, { method: "POST", body }, detail),
    resume: (id, holdId) =>
      call(
        `${orderPath(id)}/resume`,
        { method: "POST", body: { hold_id: holdId } },
        detail,
      ),
    undoHold: (id, holdId) =>
      call(
        `${orderPath(id)}/undo-hold`,
        { method: "POST", body: { hold_id: holdId } },
        detail,
      ),
    logTime: (id, entry) =>
      call(
        `${orderPath(id)}/time`,
        { method: "POST", body: entry },
        timeDetail,
      ),
    timeCategories: (siteId, signal) =>
      call(
        `/api/sites/${encodeURIComponent(siteId)}/time-categories`,
        { method: "GET", signal },
        parsed((body) => {
          const setting = parseLabourSetting(body);
          if (!setting) return null;
          const categories = liveTimeCategories(setting.categories);
          return categories.some((category) => category.key === NORMAL_CATEGORY)
            ? categories
            : null;
        }),
      ),
    holdReasons: (siteId) =>
      callHoldReasons(
        holdReasonsPath(siteId),
        { method: "GET" },
        parsed(parseSiteHoldReasonsView),
      ),
    saveHoldReasons: (siteId, body) =>
      callHoldReasons(
        holdReasonsPath(siteId),
        { method: "PUT", body },
        parsed(parseSiteHoldReasonsView),
      ),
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
    editCloseOut: (id, changes, seen, submitted) =>
      call(
        `${orderPath(id)}/close-out`,
        {
          method: "PATCH",
          body: seen ? { ...changes, seen, submitted } : changes,
        },
        detail,
      ),
    confirmCloseOut: (id, { kind, ...body }) =>
      call(
        `${orderPath(id)}/close-out/${CLOSE_OUT_COMMAND_PATHS[kind]}`,
        { method: "POST", body },
        detail,
      ),
    retryDraft: (id) =>
      call(
        `${orderPath(id)}/close-out/draft/retry`,
        { method: "POST", body: {} },
        detail,
      ),
    closeOutSetting: (siteId) =>
      callCloseOutSetting(
        closeOutSettingPath(siteId),
        { method: "GET" },
        parsed(parseCloseOutSetting),
      ),
    saveCloseOutSetting: (siteId, body) =>
      callCloseOutSetting(
        closeOutSettingPath(siteId),
        { method: "PUT", body },
        parsed(parseCloseOutSetting),
      ),
    partSuggestions: (siteId, typed) =>
      call(
        `/api/sites/${encodeURIComponent(siteId)}/part-suggestions?q=${encodeURIComponent(typed)}`,
        { method: "GET" },
        parsed(parseSuggestions),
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
    forAsset: (assetId, automatic = false) =>
      (automatic ? callAgain : call)(
        `/api/assets/${encodeURIComponent(assetId)}/work-orders`,
        { method: "GET" },
        parsed(parseAssetWorkView),
      ),
    similarFixes: (id) =>
      call(
        `/api/work-orders/${encodeURIComponent(id)}/similar-fixes`,
        { method: "GET" },
        parsed(parseSimilarFixes),
      ),
    similarFixSummary: (id) =>
      call(
        `${orderPath(id)}/similar-fixes/summary`,
        { method: "GET" },
        parsed(parseSimilarFixSummary),
      ),
    writeSimilarFixSummary: (id) =>
      call(
        `${orderPath(id)}/similar-fixes/summary`,
        { method: "POST" },
        parsed(parseSimilarFixSummary),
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
    checklist: (id) => call(checklistPath(id), { method: "GET" }, checklist),
    addChecklistStep: (id, body) =>
      call(`${checklistPath(id)}/steps`, { method: "POST", body }, checklist),
    editChecklistStep: (id, stepId, body) =>
      call(stepPath(id, stepId), { method: "PATCH", body }, checklist),
    removeChecklistStep: (id, stepId) =>
      call(
        `${stepPath(id, stepId)}/remove`,
        { method: "POST", body: {} },
        checklist,
      ),
    orderChecklist: (id, order) =>
      call(
        `${checklistPath(id)}/order`,
        { method: "PUT", body: { order } },
        checklist,
      ),
    recordChecklistResult: (id, body) =>
      call(`${checklistPath(id)}/results`, { method: "POST", body }, checklist),
    answerChecklistFinding: (id, resultId, body) =>
      call(
        `${checklistPath(id)}/findings/${encodeURIComponent(resultId)}/responses`,
        { method: "POST", body },
        checklist,
      ),
    signOffChecklist: (id, signoffId) =>
      call(
        `${checklistPath(id)}/sign-off`,
        { method: "POST", body: { id: signoffId } },
        checklist,
      ),
    checklistTemplates: (siteId) =>
      call(
        `/api/sites/${encodeURIComponent(siteId)}/checklist-templates`,
        { method: "GET" },
        parsed(parseTemplates),
      ),
    saveChecklistTemplate: (id, name) =>
      call(
        `${checklistPath(id)}/template`,
        { method: "POST", body: { name } },
        parsed(parseTemplate),
      ),
    applyChecklistTemplate: (id, templateId) =>
      call(
        `${checklistPath(id)}/apply-template`,
        { method: "POST", body: { template_id: templateId } },
        checklist,
      ),
  };
}
