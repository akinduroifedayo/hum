import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/session";
import type { SetupProblem } from "./auth.ts";
import {
  SITE_MEDIA_FIELDS,
  type SiteMediaField,
  type SiteMediaProblem,
  type SiteMediaSettings,
  siteMediaOf,
} from "./media.ts";
import { bool, isObject, role, SessionViewError, str } from "./parse.ts";
import {
  SITE_REQUEST_FIELDS,
  type SiteRequestField,
  type SiteRequestProblem,
  type SiteRequestSettings,
  siteRequestsOf,
} from "./requests.ts";
import type { Role } from "./roles.ts";

export interface SiteInput {
  name: string;
  code: string;
  time_zone: string;
  currency: string;
}

export type SiteField = keyof SiteInput;

/** The site form's fields, in the order it shows them. */
export const SITE_FIELDS: readonly SiteField[] = [
  "name",
  "code",
  "time_zone",
  "currency",
];

export interface SiteDetails {
  id: string;
  code: string;
  name: string;
  time_zone: string;
  currency: string;
  /** People who belong to the site. */
  people: number;
  /** ISO 8601. */
  created_at: string;
  /** The creator's name; null when a system actor created it. */
  created_by: string | null;
  /** Every role the person holds at this site, company-level ones included. */
  roles: Role[];
  may_edit: boolean;
  /** The largest file it accepts and how long it keeps recordings (#160). */
  media: SiteMediaSettings;
  /** Sign-in and the hourly and photo limits for requests (#167, Roles rule 7). */
  requests: SiteRequestSettings;
  /**
   * People with access who hold Requester here: turning sign-in off ends
   * these roles, so the switch confirms first (#287).
   */
  requesters: number;
  /** Only on the edit that turned sign-in off: the Requester roles it ended. */
  requester_roles_ended?: number;
}

/** What `GET /api/sites` answers: only the person's own sites. */
export interface SitesView {
  sites: SiteDetails[];
  may_create: boolean;
}

/** The sites PATCH body. Confirmation applies to this edit only. */
export type SitePatch = Partial<
  SiteInput & SiteMediaSettings & SiteRequestSettings
> & { confirm_requester_shutdown?: boolean };

/** The `error` of every 4xx answer from the sites API. */
export type SiteError =
  | { error: "not_allowed" }
  | { error: "not_found" }
  | { error: "invalid"; field: SiteField; problem: SetupProblem }
  /** A media (#160) or request (#167) setting out of its range. */
  | {
      error: "invalid_setting";
      field: SiteMediaField;
      problem: SiteMediaProblem;
    }
  | {
      error: "invalid_setting";
      field: SiteRequestField;
      problem: SiteRequestProblem;
    }
  /** A body that is not a JSON object of site fields. */
  | { error: "bad_request" }
  /** `taken_by` is the holder's name, null when it is not one of the person's sites. */
  | { error: "code_taken"; taken_by: string | null }
  | { error: "requester_confirmation_required"; requesters: number }
  | { error: "signed_out" }
  | { error: "session_ended" };

const MAX_NAME_LENGTH = 200;
const SITE_CODE = /^[A-Z0-9-]{2,4}$/;
const CURRENCY = /^[A-Z]{3}$/;

export function nameProblem(name: string): SetupProblem | null {
  if (name.trim() === "") return "blank";
  if (name.trim().length > MAX_NAME_LENGTH) return "too_long";
  return null;
}

export function normaliseSiteCode(code: string): string {
  return code.trim().toUpperCase();
}

const NORMALISE: Record<SiteField, (value: string) => string> = {
  name: (name) => name.trim(),
  code: normaliseSiteCode,
  time_zone: (zone) => zone.trim(),
  currency: (currency) => currency.trim().toUpperCase(),
};

const CHECK: Record<SiteField, (value: string) => SetupProblem | null> = {
  name: nameProblem,
  code: (code) =>
    code.trim() === ""
      ? "blank"
      : SITE_CODE.test(NORMALISE.code(code))
        ? null
        : "bad_code",
  time_zone: (zone) => (zone.trim() === "" ? "blank" : null),
  currency: (currency) =>
    currency.trim() === ""
      ? "blank"
      : CURRENCY.test(NORMALISE.currency(currency))
        ? null
        : "bad_currency",
};

/**
 * The first problem with the site fields given, in form order; fields left
 * out are not checked. The server also checks the time zone against its list.
 */
export function siteProblem(
  input: Partial<SiteInput>,
): { field: SiteField; problem: SetupProblem } | null {
  for (const field of SITE_FIELDS) {
    const value = input[field];
    const problem = value === undefined ? null : CHECK[field](value);
    if (problem) return { field, problem };
  }
  return null;
}

/** Site fields as stored: trimmed, code and currency upper-case. */
export function normaliseSite(input: SiteInput): SiteInput;
export function normaliseSite(input: Partial<SiteInput>): Partial<SiteInput>;
export function normaliseSite(input: Partial<SiteInput>): Partial<SiteInput> {
  const normal: Partial<SiteInput> = {};
  for (const field of SITE_FIELDS) {
    const value = input[field];
    if (value !== undefined) normal[field] = NORMALISE[field](value);
  }
  return normal;
}

const MONTHS = perLanguage(
  () =>
    [
      t("session.sites.MONTHS"),
      t("session.sites.MONTHS.2"),
      t("session.sites.MONTHS.3"),
      t("session.sites.MONTHS.4"),
      t("session.sites.MONTHS.5"),
      t("session.sites.MONTHS.6"),
      t("session.sites.MONTHS.7"),
      t("session.sites.MONTHS.8"),
      t("session.sites.MONTHS.9"),
      t("session.sites.MONTHS.10"),
      t("session.sites.MONTHS.11"),
      t("session.sites.MONTHS.12"),
    ] as const,
);

// One for each time zone. A phone takes milliseconds to build a formatter, and
// a chart reads a clock thousands of times.
const dayFormats = new Map<string, Intl.DateTimeFormat>();
const clockFormats = new Map<string, Intl.DateTimeFormat>();

function calendarDay(instant: Date, timeZone: string) {
  let format = dayFormats.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "numeric",
      day: "numeric",
    });
    dayFormats.set(timeZone, format);
  }
  const parts = format.formatToParts(instant);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value);
  return { year: part("year"), month: part("month"), day: part("day") };
}

/** `09:42`: the time of `instant` at a site on a 24-hour clock. */
export function siteClock(instant: string | Date, timeZone: string): string {
  let format = clockFormats.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    clockFormats.set(timeZone, format);
  }
  return format.format(new Date(instant));
}

/** A local date and minute in the site's zone, for time entry. */
export function siteDateTimeInput(
  instant: string | Date,
  timeZone: string,
): string {
  const at = new Date(instant);
  const { year, month, day } = calendarDay(at, timeZone);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${year}-${two(month)}-${two(day)}T${siteClock(at, timeZone)}`;
}

function siteClockCandidates(value: string, timeZone: string) {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value)) return new Set<number>();
  const wall = Date.parse(`${value}:00Z`);
  if (!Number.isFinite(wall)) return new Set<number>();
  const candidates = new Set<number>();
  const day = 24 * 60 * 60 * 1000;
  for (const sample of [wall - day, wall, wall + day]) {
    const offset =
      Date.parse(`${siteDateTimeInput(new Date(sample), timeZone)}:00Z`) -
      sample;
    const at = wall - offset;
    if (siteDateTimeInput(new Date(at), timeZone) === value) candidates.add(at);
  }
  return candidates;
}

/** Resolve a site-local entry. Refuse missing or repeated clock minutes. */
export function siteInstantOf(value: string, timeZone: string): string | null {
  const candidates = siteClockCandidates(value, timeZone);
  const [at] = candidates;
  return candidates.size === 1 && at !== undefined
    ? new Date(at).toISOString()
    : null;
}

/** First instant on or after a site calendar date's clock time, `HH:MM`. */
export function siteInstantFrom(
  day: string,
  time: string,
  timeZone: string,
): string {
  const value = `${day}T${time}`;
  const candidates = siteClockCandidates(value, timeZone);
  if (candidates.size) return new Date(Math.min(...candidates)).toISOString();

  // When that minute is skipped, the first instant may be later on the clock.
  const utc = Date.parse(`${value}:00Z`);
  let before = utc - 86_400_000;
  let after = utc + 2 * 86_400_000;
  while (after - before > 1) {
    const middle = Math.floor((before + after) / 2);
    if (siteDateTimeInput(new Date(middle), timeZone) < value) before = middle;
    else after = middle;
  }
  return new Date(after).toISOString();
}

/** First instant on or after the given site calendar date. */
export const siteDayBoundary = (day: string, timeZone: string): string =>
  siteInstantFrom(day, "00:00", timeZone);

/*
 * Times are read with `format`, never `formatToParts`: Hermes on iOS leaves
 * the hour and minute out of `formatToParts`, so the phone showed
 * `undefined:undefined`.
 */
const siteDate = (
  instant: string | Date,
  timeZone: string,
  weekday: boolean,
): string =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone,
    ...(weekday ? { weekday: "short" } : {}),
    day: "numeric",
    month: "short",
  }).format(new Date(instant));

/** `Sat 5 Dec, 07:51`: when a work order entered its status, at its site. */
export function siteDayTime(instant: string | Date, timeZone: string): string {
  return `${siteDate(instant, timeZone, true)}, ${siteClock(instant, timeZone)}`;
}

/** `8 Dec 2026, 14:05`: a photo's date and site clock, year included (#298). */
export function sitePhotoTime(
  instant: string | Date,
  timeZone: string,
): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone,
  }).format(new Date(instant));
}

/** `5 Dec 07:51`: a dated step of a work order's history, at its site. */
export function siteStepTime(instant: string | Date, timeZone: string): string {
  return `${siteDate(instant, timeZone, false)} ${siteClock(instant, timeZone)}`;
}

/**
 * The calendar day of `instant` at a site, for lines like "Created today" or
 * "Created 2 Dec 2026". Days are the site's, never the viewer's.
 */
export function siteDay(
  instant: string | Date,
  timeZone: string,
  now: Date,
): { kind: "today" } | { kind: "date"; text: string } {
  const day = calendarDay(new Date(instant), timeZone);
  const today = calendarDay(now, timeZone);
  if (
    day.year === today.year &&
    day.month === today.month &&
    day.day === today.day
  )
    return { kind: "today" };
  return {
    kind: "date",
    text: `${day.day} ${MONTHS[day.month - 1]} ${day.year}`,
  };
}

function int(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0)
    throw new SessionViewError(`${path} is not a count`);
  return value;
}

/** Reads one site of the sites API from JSON, or throws SessionViewError. */
export function parseSiteDetails(body: unknown, path = "site"): SiteDetails {
  if (!isObject(body)) throw new SessionViewError(`${path} is not an object`);
  if (!Array.isArray(body.roles))
    throw new SessionViewError(`${path}.roles is not a list`);
  return {
    id: str(body.id, `${path}.id`),
    code: str(body.code, `${path}.code`),
    name: str(body.name, `${path}.name`),
    time_zone: str(body.time_zone, `${path}.time_zone`),
    currency: str(body.currency, `${path}.currency`),
    people: int(body.people, `${path}.people`),
    created_at: str(body.created_at, `${path}.created_at`),
    created_by:
      body.created_by === null
        ? null
        : str(body.created_by, `${path}.created_by`),
    roles: body.roles.map((r, i) => role(r, `${path}.roles[${i}]`)),
    may_edit: bool(body.may_edit, `${path}.may_edit`),
    media: siteMediaOf(body.media),
    requests: siteRequestsOf(body.requests),
    // An older server sends no count; 0 skips the sign-in-off confirm (#287).
    requesters:
      body.requesters === undefined
        ? 0
        : int(body.requesters, `${path}.requesters`),
    ...(body.requester_roles_ended === undefined
      ? {}
      : {
          requester_roles_ended: int(
            body.requester_roles_ended,
            `${path}.requester_roles_ended`,
          ),
        }),
  };
}

/** Reads `GET /api/sites` from JSON, or throws SessionViewError. */
export function parseSitesView(body: unknown): SitesView {
  if (!isObject(body)) throw new SessionViewError("sites is not an object");
  if (!Array.isArray(body.sites))
    throw new SessionViewError("sites is not a list");
  return {
    sites: body.sites.map((site, i) => parseSiteDetails(site, `sites[${i}]`)),
    may_create: bool(body.may_create, "may_create"),
  };
}

function isSiteField(value: unknown): value is SiteField {
  return SITE_FIELDS.some((field) => field === value);
}

/** Reads the `error` of a 4xx answer, or null when it isn't one of ours. */
export function parseSiteError(body: unknown): SiteError | null {
  if (!isObject(body) || typeof body.error !== "string") return null;
  switch (body.error) {
    case "not_allowed":
    case "not_found":
    case "bad_request":
    case "signed_out":
    case "session_ended":
      return { error: body.error };
    case "invalid":
      return isSiteField(body.field) && typeof body.problem === "string"
        ? {
            error: "invalid",
            field: body.field,
            problem: body.problem as SetupProblem,
          }
        : null;
    case "invalid_setting":
      if (typeof body.problem !== "string") return null;
      if (SITE_MEDIA_FIELDS.some((f) => f === body.field))
        return {
          error: "invalid_setting",
          field: body.field as SiteMediaField,
          problem: body.problem as SiteMediaProblem,
        };
      if (SITE_REQUEST_FIELDS.some((f) => f === body.field))
        return {
          error: "invalid_setting",
          field: body.field as SiteRequestField,
          problem: body.problem as SiteRequestProblem,
        };
      return null;
    case "code_taken":
      return typeof body.taken_by === "string" || body.taken_by === null
        ? { error: "code_taken", taken_by: body.taken_by }
        : null;
    case "requester_confirmation_required":
      return typeof body.requesters === "number" &&
        Number.isInteger(body.requesters) &&
        body.requesters > 0
        ? { error: body.error, requesters: body.requesters }
        : null;
    default:
      return null;
  }
}
