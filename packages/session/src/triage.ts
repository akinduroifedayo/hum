import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/session";
import type { CriticalityAnswers, CriticalityLevel } from "./asset-types.ts";
import { isObject } from "./parse.ts";
import {
  isEmailUpdates,
  isRequestState,
  type RequestAgentDecision,
  type RequestAgentWaiting,
  requestRaisedByOf,
  type SiteRequest,
} from "./requests.ts";
import type { Action } from "./roles.ts";
import { siteDay } from "./sites.ts";
import {
  finishBy,
  isUrgency,
  type Priority,
  type PrioritySetting,
  priorityLevel,
  priorityOf,
  type Urgency,
} from "./work-order-priority.ts";
import {
  isWorkType,
  MAX_WORK_ORDER_TITLE_LENGTH,
  titleProblem,
  type WorkOrderProblem,
  type WorkOrderRefusal,
  type WorkType,
} from "./work-orders.ts";

/**
 * Triage (#168, WO rules 3 and 6, GLOSSARY "Triage"): a Planner approves a
 * waiting request into a new work order, merges it into an open one, or
 * rejects it with a reason the requester sees. The same decision comes from
 * the web (online) and from a phone's outbox as a sync command on the
 * request, so both are judged by one authority on the server.
 */

/**
 * One decision on one request. `approve` names the new work order's id (made
 * by the deciding device, so a resend applies once and a phone can show it)
 * and what a Planner picks for it: a title, a work type and the urgency.
 */
type TriageChoice =
  | {
      kind: "approve";
      work_order_id: string;
      title: string;
      work_type: WorkType;
      urgency: Urgency;
    }
  | { kind: "merge"; work_order_id: string; related_request_id?: string }
  | { kind: "reject"; reason: string };

/**
 * The exact displayed proposal, when there was one. The human choice is still
 * required. `own_choice` says the person picked the urgency or the work order
 * themselves, though it is the one Hum suggested. Sent only then: an older Hum
 * refuses a field it doesn't know, and a value that differs says so itself.
 */
export type TriageDecision = TriageChoice & {
  suggestion_id?: string;
  own_choice?: true;
};

export type TriageKind = TriageDecision["kind"];

/** Every decision needs the role row "Triage requests and pick their urgency". */
export const requestCommandAction = {
  approve: "triageRequests",
  merge: "triageRequests",
  reject: "triageRequests",
} as const satisfies Record<TriageKind, Action>;

/** The longest reason a requester is shown, after trimming. */
export const MAX_TRIAGE_REASON_LENGTH = 500;

/**
 * What Hum refuses, by name (`0029_request_triage.sql`).
 * - `request_decided`: someone decided it first; the first decision stands.
 * - `request_work_order_locked`: the merge target is Closed or Cancelled.
 * - `request_work_order_missing`: the merge target isn't at this site.
 */
export const TRIAGE_REFUSALS = [
  "request_decided",
  "request_decider",
  "request_reason_required",
  "request_work_order_missing",
  "request_work_order_not_new",
  "request_work_order_locked",
  "related_request_unavailable",
] as const;
export type TriageRefusal = (typeof TRIAGE_REFUSALS)[number];

export function isTriageRefusal(value: unknown): value is TriageRefusal {
  return (TRIAGE_REFUSALS as readonly unknown[]).includes(value);
}

export type TriageField = "title" | "reason";

export type TriageError =
  | { error: "not_found" }
  | { error: "role_refused" }
  | { error: "bad_request" }
  /** The approve's work order id is another record's. */
  | { error: "id_taken" }
  | { error: "invalid"; field: TriageField; problem: WorkOrderProblem }
  /** Only Hum's suggestion filled it in, and an Admin has withdrawn that. */
  | {
      error: "invalid";
      field: "urgency" | "work_order_id";
      problem: "required";
    }
  | { error: TriageRefusal }
  /** The new work order's own rules, such as a Retired asset. */
  | { error: WorkOrderRefusal };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
const isText = (v: unknown, most: number): v is string =>
  typeof v === "string" && v.length <= most && !v.includes("\0");

const KEYS: Record<TriageKind, readonly string[]> = {
  approve: ["kind", "work_order_id", "title", "work_type", "urgency"],
  merge: ["kind", "work_order_id"],
  reject: ["kind", "reason"],
};

/**
 * Reads a decision from the wire (an API body or a sync change's fields), or
 * null when it isn't exactly one. Text rules are checked separately
 * (`triageProblem`), so a person is told which one.
 */
export function parseTriageDecision(value: unknown): TriageDecision | null {
  if (!isObject(value)) return null;
  const kind = value.kind;
  if (kind !== "approve" && kind !== "merge" && kind !== "reject") return null;
  const { suggestion_id, own_choice, related_request_id, ...fields } = value;
  if (suggestion_id !== undefined && !isId(suggestion_id)) return null;
  if (
    related_request_id !== undefined &&
    (kind !== "merge" || !suggestion_id || !isId(related_request_id))
  )
    return null;
  if (
    own_choice !== undefined &&
    (own_choice !== true || kind === "reject" || !suggestion_id)
  )
    return null;
  const suggestion = suggestion_id
    ? {
        suggestion_id: suggestion_id.toLowerCase(),
        ...(own_choice ? { own_choice } : {}),
      }
    : {};
  const keys = Object.keys(fields);
  if (
    keys.length !== KEYS[kind].length ||
    keys.some((k) => !KEYS[kind].includes(k))
  )
    return null;
  switch (kind) {
    case "approve":
      if (
        !isId(value.work_order_id) ||
        !isText(value.title, 4 * MAX_WORK_ORDER_TITLE_LENGTH) ||
        !isWorkType(value.work_type) ||
        !isUrgency(value.urgency)
      )
        return null;
      return {
        kind,
        ...suggestion,
        work_order_id: value.work_order_id.toLowerCase(),
        title: value.title,
        work_type: value.work_type,
        urgency: value.urgency,
      };
    case "merge":
      if (!isId(value.work_order_id)) return null;
      return {
        kind,
        ...suggestion,
        work_order_id: value.work_order_id.toLowerCase(),
        ...(related_request_id
          ? { related_request_id: related_request_id.toLowerCase() }
          : {}),
      };
    case "reject":
      if (!isText(value.reason, 4 * MAX_TRIAGE_REASON_LENGTH)) return null;
      return { kind, ...suggestion, reason: value.reason };
  }
}

/** Required, at most MAX_TRIAGE_REASON_LENGTH characters once trimmed. */
export function triageReasonProblem(reason: string): WorkOrderProblem | null {
  const trimmed = reason.trim();
  if (trimmed === "") return "blank";
  return [...trimmed].length > MAX_TRIAGE_REASON_LENGTH ? "too_long" : null;
}

/** The first text problem a decision carries, so a form can say which. */
export function triageProblem(
  decision: TriageDecision,
): { field: TriageField; problem: WorkOrderProblem } | null {
  if (decision.kind === "approve") {
    const problem = titleProblem(decision.title);
    return problem ? { field: "title", problem } : null;
  }
  if (decision.kind === "reject") {
    const problem = triageReasonProblem(decision.reason);
    return problem ? { field: "reason", problem } : null;
  }
  return null;
}

/** A decision as it is sent: text trimmed. */
export function triageFields(
  decision: TriageDecision,
): Record<string, string | true> {
  switch (decision.kind) {
    case "approve":
      return { ...decision, title: decision.title.trim() };
    case "merge":
      return { ...decision };
    case "reject":
      return { ...decision, reason: decision.reason.trim() };
  }
}

/** `Already fixed`, ...: starters that fill the reason and stay editable (`147-06`). */
export const rejectStarters = perLanguage(
  () =>
    [
      t("session.triage.rejectStarters"),
      t("session.triage.rejectStarters.2"),
      t("session.triage.rejectStarters.3"),
    ] as const,
);

// Reading requests -----------------------------------------------------------

const time = (v: unknown): string | null => {
  if (v instanceof Date) return v.toISOString();
  return typeof v === "string" && !Number.isNaN(Date.parse(v))
    ? new Date(v).toISOString()
    : null;
};
const textOr = (v: unknown): string | null =>
  typeof v === "string" ? v : null;
const idOr = (v: unknown): string | null => (isId(v) ? v.toLowerCase() : null);

/**
 * A request as the site's people read it: from `GET /api/sites/:id/requests`
 * or a phone's pulled row. A pulled row has no `photos`; a phone finds them
 * as media rows with `request_id`. Null when it doesn't read as one.
 */
export function siteRequestOf(row: unknown): SiteRequest | null {
  if (!isObject(row)) return null;
  const id = idOr(row.id);
  const location = idOr(row.location_id);
  const created = time(row.created_at);
  if (
    !id ||
    !location ||
    !created ||
    !isRequestState(row.state) ||
    typeof row.description !== "string"
  )
    return null;
  const by = textOr(row.created_by);
  const decision = agentDecisionOf(row.agent_decision);
  const waiting = agentWaitingOf(row.agent_waiting);
  const raised = requestRaisedByOf(row.raised_by);
  return {
    id,
    site_id: idOr(row.site_id),
    asset_id: idOr(row.asset_id),
    location_id: location,
    description: row.description,
    state: row.state,
    work_order_id: idOr(row.work_order_id),
    reject_reason: textOr(row.reject_reason),
    decided_at: time(row.decided_at),
    decided_by: textOr(row.decided_by),
    decided_by_name: textOr(row.decided_by_name),
    created_at: created,
    created_by: by === null || by.startsWith("request:") ? null : by,
    photos: Array.isArray(row.photos)
      ? row.photos.flatMap((p) => {
          const media = isObject(p) ? idOr(p.id) : null;
          return media && isObject(p)
            ? [{ id: media, verified_at: time(p.verified_at) }]
            : [];
        })
      : [],
    ...(isEmailUpdates(row.email_updates)
      ? { email_updates: row.email_updates }
      : {}),
    ...(decision ? { agent_decision: decision } : {}),
    ...(waiting ? { agent_waiting: waiting } : {}),
    ...(raised ? { raised_by: raised } : {}),
  };
}

/** A request's waiting agent triage, or undefined when absent or off-shape (#575). */
function agentWaitingOf(value: unknown): RequestAgentWaiting | undefined {
  if (!isObject(value)) return undefined;
  const proposal = idOr(value.proposal_id);
  const agent = idOr(value.agent_id);
  const decision = value.decision;
  if (
    !proposal ||
    !agent ||
    typeof value.agent_name !== "string" ||
    (decision !== "approve" && decision !== "merge" && decision !== "reject")
  )
    return undefined;
  return {
    proposal_id: proposal,
    agent_id: agent,
    agent_name: value.agent_name,
    decision,
  };
}

/** A request's agent mark, or undefined when absent or off-shape (#575). */
function agentDecisionOf(value: unknown): RequestAgentDecision | undefined {
  if (!isObject(value)) return undefined;
  const agent = idOr(value.agent_id);
  if (!agent || typeof value.agent_name !== "string") return undefined;
  return {
    agent_id: agent,
    agent_name: value.agent_name,
    proposal_id: idOr(value.proposal_id),
    confirmed_by_name: textOr(value.confirmed_by_name),
  };
}

/** A pulled media row that is one of a request's photos. */
export function requestPhotoOf(
  row: unknown,
): { request_id: string; id: string; verified_at: string | null } | null {
  if (!isObject(row) || row.deleted_at || row.purged_at) return null;
  const media = idOr(row.id);
  const request = idOr(row.request_id);
  if (!media || !request) return null;
  return { request_id: request, id: media, verified_at: time(row.verified_at) };
}

// The queue ------------------------------------------------------------------

export interface TriageQueue<R extends SiteRequest = SiteRequest> {
  /** Every waiting request, oldest first. */
  waiting: R[];
  /** Waiting since before today at the site. */
  before: R[];
  /** Sent today at the site. */
  today: R[];
  decidedToday: { approved: number; merged: number; rejected: number };
}

/**
 * The one queue of waiting (Sent) requests (story 3). With AI off, oldest
 * first, in two groups by the site's day (`147-07`). Hum's urgency and
 * duplicate suggestions (#169) will reorder it; they are not here.
 */
export function triageQueue<R extends SiteRequest>(
  requests: readonly R[],
  now: Date,
  timeZone: string,
): TriageQueue<R> {
  const waiting = requests
    .filter((r) => r.state === "sent")
    .sort(
      (a, b) =>
        a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id),
    );
  const isToday = (at: string) => siteDay(at, timeZone, now).kind === "today";
  const decidedToday = { approved: 0, merged: 0, rejected: 0 };
  for (const r of requests)
    if (r.state !== "sent" && r.decided_at && isToday(r.decided_at))
      decidedToday[r.state] += 1;
  return {
    waiting,
    before: waiting.filter((r) => !isToday(r.created_at)),
    today: waiting.filter((r) => isToday(r.created_at)),
    decidedToday,
  };
}

/**
 * The request to open after deciding `id` (`147-08`): the next one in the
 * same order, else the one before it, else none.
 */
export function nextRequest<R extends { id: string }>(
  waiting: readonly R[],
  id: string,
): R | null {
  const at = waiting.findIndex((r) => r.id === id);
  if (at === -1) return waiting[0] ?? null;
  return waiting[at + 1] ?? waiting[at - 1] ?? null;
}

/**
 * What approving gives before it is made (`147-04`): the priority from the
 * site's table, the asset's criticality now (none, or a place, is C) and the
 * urgency picked, and its finish by from now. Hum works the same out on the
 * server (`givenPriority`), which is what the work order keeps.
 */
export function approvePreview(
  setting: PrioritySetting,
  criticality: CriticalityAnswers | null,
  urgency: Urgency,
  now: Date,
): { level: CriticalityLevel; priority: Priority; finish_by: string } {
  const level = priorityLevel(criticality);
  const priority = priorityOf(setting.priority_table, level, urgency);
  return {
    level,
    priority,
    finish_by: finishBy(now.toISOString(), setting.targets, priority),
  };
}

/** The approve form's title, prefilled from the request's words (`147-04`). */
export function titleFromRequest(description: string): string {
  const line = description.trim().split(/\r?\n/)[0] ?? "";
  const first = line.split(/(?<=[.!?])\s/)[0] ?? line;
  const chars = [...first.trim()];
  return chars.length <= 80
    ? chars.join("")
    : `${chars.slice(0, 79).join("")}…`;
}
