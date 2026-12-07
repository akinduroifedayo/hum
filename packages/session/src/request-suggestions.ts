import { isObject } from "./parse.ts";
import { isUrgency, type Urgency, urgencies } from "./work-order-priority.ts";

export const MAX_SUGGESTION_REASON_LENGTH = 500;

export interface RequestSuggestion {
  id: string;
  request_id: string;
  request_version: number;
  urgency: { value: Urgency; reason: string } | null;
  duplicate: { work_order_id: string; reason: string } | null;
  related_request_id: string | null;
}

const id = (value: unknown): string | null => {
  return typeof value === "string" &&
    /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)
    ? value.toLowerCase()
    : null;
};

const reason = (value: unknown): string | null => {
  if (typeof value !== "string" || value.includes("\0")) return null;
  const clean = value.trim();
  return clean && [...clean].length <= MAX_SUGGESTION_REASON_LENGTH
    ? clean
    : null;
};

/** Parse the known fields from the configured AI destination. A missing or
 * ungrounded answer leaves the manual triage actions available. */
export function urgencySuggestionOf(
  value: unknown,
): RequestSuggestion["urgency"] {
  if (!isObject(value) || !isUrgency(value.value)) return null;
  const why = reason(value.reason);
  return why ? { value: value.value, reason: why } : null;
}

export function requestSuggestionOf(value: unknown): RequestSuggestion | null {
  if (!isObject(value)) return null;
  const proposal = id(value.id);
  const request = id(value.request_id);
  if (
    !proposal ||
    !request ||
    typeof value.request_version !== "number" ||
    !Number.isInteger(value.request_version) ||
    value.request_version < 1
  )
    return null;
  const urgency = urgencySuggestionOf(value.urgency);
  const workOrder =
    isObject(value.duplicate) && id(value.duplicate.work_order_id);
  const duplicateReason =
    isObject(value.duplicate) && reason(value.duplicate.reason);
  const duplicate =
    workOrder && duplicateReason
      ? { work_order_id: workOrder, reason: duplicateReason }
      : null;
  if (!urgency && !duplicate) return null;
  return {
    id: proposal,
    request_id: request,
    request_version: value.request_version,
    urgency,
    duplicate,
    related_request_id: duplicate ? id(value.related_request_id) : null,
  };
}

/** Keep arrival order between equal urgencies and when Hum had no suggestion. */
export function bySuggestedUrgency<T extends { id: string }>(
  rows: readonly T[],
  suggestions: Readonly<Record<string, RequestSuggestion | null | undefined>>,
): T[] {
  const rank = (row: T) => {
    const urgency = suggestions[row.id]?.urgency?.value;
    return urgency ? urgencies.indexOf(urgency) : urgencies.length;
  };
  return [...rows].sort((a, b) => rank(a) - rank(b));
}
