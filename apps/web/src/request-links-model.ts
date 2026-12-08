import {
  REQUEST_LIMIT_RANGE,
  type RequestCode,
  type SiteRequestField,
  type SiteRequestSettings,
} from "@hum/session";
import { requestLinksCopy as words } from "./request-links-copy.ts";

/** A limit field of the Request links page. */
export type LimitField = keyof typeof REQUEST_LIMIT_RANGE;

export const LIMIT_FIELDS: readonly LimitField[] = [
  "request_limit_per_code",
  "request_limit_per_device",
  "request_photo_limit",
];

/** What the Admin is editing: limits as typed, so an invalid value stays on screen. */
export interface RequestLinksDraft {
  request_sign_in_required: boolean;
  request_limit_per_code: string;
  request_limit_per_device: string;
  request_photo_limit: string;
}

export type LimitErrors = Partial<Record<SiteRequestField, string>>;

export function draftOf(saved: SiteRequestSettings): RequestLinksDraft {
  return {
    request_sign_in_required: saved.request_sign_in_required,
    request_limit_per_code: String(saved.request_limit_per_code),
    request_limit_per_device: String(saved.request_limit_per_device),
    request_photo_limit: String(saved.request_photo_limit),
  };
}

export function keepSignIn(draft: RequestLinksDraft): RequestLinksDraft {
  return { ...draft, request_sign_in_required: true };
}

function limitProblem(field: LimitField, text: string): string | null {
  const { min, max } = REQUEST_LIMIT_RANGE[field];
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return words.whole;
  const n = Number(trimmed);
  return n < min || n > max ? words.outOfRange(min, max) : null;
}

/**
 * The fields that changed, ready for `PATCH /api/sites/:id`, or each
 * invalid field's error to show beside it.
 */
export function draftChanges(
  draft: RequestLinksDraft,
  saved: SiteRequestSettings,
):
  | { ok: true; changes: Partial<SiteRequestSettings> }
  | { ok: false; errors: LimitErrors } {
  const errors: LimitErrors = {};
  const changes: Partial<SiteRequestSettings> = {};
  if (draft.request_sign_in_required !== saved.request_sign_in_required)
    changes.request_sign_in_required = draft.request_sign_in_required;
  for (const field of LIMIT_FIELDS) {
    const problem = limitProblem(field, draft[field]);
    if (problem) {
      errors[field] = problem;
      continue;
    }
    const n = Number(draft[field].trim());
    if (n !== saved[field]) changes[field] = n;
  }
  return Object.keys(errors).length > 0
    ? { ok: false, errors }
    : { ok: true, changes };
}

/** Unsaved: anything typed differs from what Hum holds. */
export function isDirty(
  draft: RequestLinksDraft,
  saved: SiteRequestSettings,
): boolean {
  const base = draftOf(saved);
  return (
    draft.request_sign_in_required !== base.request_sign_in_required ||
    LIMIT_FIELDS.some((f) => draft[f].trim() !== base[f])
  );
}

/** The summary row's counts; it never names a code. */
export function codeCounts(codes: readonly RequestCode[]): {
  active: number;
  paused: number;
} {
  const paused = codes.filter((c) => c.paused).length;
  return { active: codes.length - paused, paused };
}

/** The list after one code's pause changed. */
export function withCode(
  codes: readonly RequestCode[],
  changed: RequestCode,
): RequestCode[] {
  return codes.map((c) =>
    c.kind === changed.kind && c.id === changed.id ? changed : c,
  );
}

/** Paused first, then by code, so a paused label is easy to find again. */
export function sortedCodes(codes: readonly RequestCode[]): RequestCode[] {
  return [...codes].sort(
    (a, b) =>
      Number(b.paused) - Number(a.paused) || a.code.localeCompare(b.code),
  );
}
