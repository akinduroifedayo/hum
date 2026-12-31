import {
  type GuestAccess,
  type GuestEndReason,
  isGuestEndReason,
  parseGuestAccess,
} from "./guests.ts";
import { isObject, role, SessionViewError, str } from "./parse.ts";
import type { Role } from "./roles.ts";
import type { Session } from "./sample-session.ts";
import { nameProblem, siteProblem } from "./sites.ts";

export { SessionViewError };

/**
 * The sign-in API's shapes, shared by the server, the web app and the phone.
 * Parsers here run at the client boundary; the server builds these values.
 */

export type Client = "web" | "phone";

/** The organisation's units (Foundation rule 12), in the order first run shows them. */
export const UNITS = ["us", "metric"] as const;
export type Units = (typeof UNITS)[number];

export const DEFAULT_UNITS: Units = "us";

export interface SessionSite {
  id: string;
  code: string;
  name: string;
  time_zone: string;
  currency: string;
  /** Every role the person holds at this site, company-level ones included. */
  roles: Role[];
  /** They may record a stop here without a work order (#1734). Absent from an older server: no. */
  may_record_stops?: boolean;
}

export const SYNC_IDENTITY_HEADER = "x-hum-sync-identity";

export function isSyncIdentity(value: unknown): value is string {
  return (
    typeof value === "string" && /^[a-f0-9]{64}\.[a-f0-9]{64}$/.test(value)
  );
}

/** What `GET /api/session` and a successful sign-in answer. */
export interface SessionView {
  /** Opaque, person-specific version of the phone's server copy (#1487). */
  sync_identity?: string;
  person: { id: string; name: string; email: string };
  organisation: { id: string; name: string; units: Units };
  company_role: Role | null;
  sites: SessionSite[];
  /**
   * A contractor guest's access (#176): their one site, listed in `sites`
   * with no roles, and their end date. Absent or null for everyone else,
   * and in a view a phone saved before guests existed.
   */
  guest?: GuestAccess | null;
}

export interface SignInRequest {
  email: string;
  password: string;
  client: Client;
  device_id: string;
}

export interface SetupRequest {
  organisation: { name: string; units: Units };
  admin: { name: string; email: string; password: string };
  site: { name: string; code: string; time_zone: string; currency: string };
  client: Client;
  device_id: string;
}

export type SetupField =
  | "organisation.name"
  | "organisation.units"
  | "admin.name"
  | "admin.email"
  | "admin.password"
  | "site.name"
  | "site.code"
  | "site.time_zone"
  | "site.currency"
  | "client"
  | "device_id";

export type SetupProblem =
  | "blank"
  | "too_long"
  | "bad_email"
  | "password_too_short"
  | "password_too_long"
  | "password_leaked"
  | "bad_code"
  | "bad_time_zone"
  | "bad_currency"
  | "bad_units"
  | "bad_client"
  | "bad_device_id";

/** The `error` of every 4xx answer from the sign-in API. */
export type AuthError =
  | { error: "wrong_details" }
  | { error: "paused" }
  | { error: "signed_out" }
  | { error: "session_ended"; restored?: true }
  /** 401: a guest's access ended, and why (#176). Carries no record content. */
  | { error: "guest_access_ended"; reason: GuestEndReason }
  | { error: "already_set_up" }
  | { error: "invalid"; field: SetupField; problem: SetupProblem };

export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 1000;
const MAX_EMAIL_LENGTH = 254;
const EMAIL = /^[^@\s]+@[^@\s]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Emails are compared and stored trimmed and lower-cased. */
export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isDeviceId(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

export function isClient(value: unknown): value is Client {
  return value === "web" || value === "phone";
}

export function isUnits(value: unknown): value is Units {
  return UNITS.some((units) => units === value);
}

/**
 * Passwords are checked and hashed in their NFKC form, so look-alike
 * characters can't slip a short or leaked password past the rules.
 */
export function normalisePassword(password: string): string {
  return password.normalize("NFKC");
}

/**
 * The first problem with a password by Foundation rule 1, apart from the
 * leaked-password list, which only the server holds. Counts characters
 * (code points) of the NFKC form.
 */
export function passwordProblem(password: string): SetupProblem | null {
  const length = [...normalisePassword(password)].length;
  if (length < MIN_PASSWORD_LENGTH) return "password_too_short";
  if (length > MAX_PASSWORD_LENGTH) return "password_too_long";
  return null;
}

export function emailProblem(email: string): SetupProblem | null {
  const normal = normaliseEmail(email);
  if (normal === "") return "blank";
  if (!EMAIL.test(normal) || normal.length > MAX_EMAIL_LENGTH)
    return "bad_email";
  return null;
}

/** Each first-run step's fields, in the order the sheet shows them. */
export const SETUP_STEPS: readonly (readonly SetupField[])[] = [
  ["organisation.name", "organisation.units"],
  ["admin.name", "admin.email", "admin.password"],
  ["site.name", "site.code", "site.time_zone", "site.currency"],
];

/**
 * The first problem with a first-run form, field by field in step order.
 * The server also checks the time zone against its list and the password
 * against the leaked-password list.
 */
export function setupProblem(
  input: Omit<SetupRequest, "client" | "device_id">,
): { field: SetupField; problem: SetupProblem } | null {
  const checks: Array<[SetupField, SetupProblem | null]> = [
    ["organisation.name", nameProblem(input.organisation.name)],
    ["admin.name", nameProblem(input.admin.name)],
    ["admin.email", emailProblem(input.admin.email)],
    ["admin.password", passwordProblem(input.admin.password)],
  ];
  for (const [field, problem] of checks) if (problem) return { field, problem };
  const site = siteProblem(input.site);
  return (
    site && { field: `site.${site.field}` as const, problem: site.problem }
  );
}

function units(value: unknown, path: string): Units {
  if (!isUnits(value))
    throw new SessionViewError(`${path} is not US or metric`);
  return value;
}

/** Reads a session view from JSON, or throws SessionViewError. */
export function parseSessionView(body: unknown): SessionView {
  if (!isObject(body)) throw new SessionViewError("session is not an object");
  const { person, organisation, sites } = body;
  if (body.sync_identity !== undefined && !isSyncIdentity(body.sync_identity))
    throw new SessionViewError("sync_identity");
  if (!isObject(person)) throw new SessionViewError("person is missing");
  if (!isObject(organisation))
    throw new SessionViewError("organisation is missing");
  if (!Array.isArray(sites)) throw new SessionViewError("sites is not a list");
  return {
    ...(body.sync_identity ? { sync_identity: body.sync_identity } : {}),
    person: {
      id: str(person.id, "person.id"),
      name: str(person.name, "person.name"),
      email: str(person.email, "person.email"),
    },
    organisation: {
      id: str(organisation.id, "organisation.id"),
      name: str(organisation.name, "organisation.name"),
      units: units(organisation.units, "organisation.units"),
    },
    company_role:
      body.company_role === null
        ? null
        : role(body.company_role, "company_role"),
    sites: sites.map((site, i) => {
      if (!isObject(site))
        throw new SessionViewError(`sites[${i}] is not an object`);
      if (!Array.isArray(site.roles))
        throw new SessionViewError(`sites[${i}].roles is not a list`);
      return {
        id: str(site.id, `sites[${i}].id`),
        code: str(site.code, `sites[${i}].code`),
        name: str(site.name, `sites[${i}].name`),
        time_zone: str(site.time_zone, `sites[${i}].time_zone`),
        currency: str(site.currency, `sites[${i}].currency`),
        roles: site.roles.map((r, j) => role(r, `sites[${i}].roles[${j}]`)),
        ...(site.may_record_stops === true && { may_record_stops: true }),
      };
    }),
    ...(body.guest ? { guest: parseGuestAccess(body.guest) } : {}),
  };
}

/** Reads a phone sign-in or first-run answer: the session view plus its token. */
export function parsePhoneSignIn(body: unknown): {
  session: SessionView;
  token: string;
} {
  if (!isObject(body) || typeof body.token !== "string" || body.token === "")
    throw new SessionViewError("token is missing");
  return { session: parseSessionView(body), token: body.token };
}

/** Reads the `error` of a 4xx answer, or null when it isn't one of ours. */
export function parseAuthError(body: unknown): AuthError | null {
  if (!isObject(body) || typeof body.error !== "string") return null;
  switch (body.error) {
    case "wrong_details":
    case "paused":
    case "signed_out":
    case "already_set_up":
      return { error: body.error };
    case "session_ended":
      if (body.restored === true) return { error: body.error, restored: true };
      return { error: body.error };
    case "guest_access_ended":
      return isGuestEndReason(body.reason)
        ? { error: body.error, reason: body.reason }
        : null;
    case "invalid":
      return typeof body.field === "string" && typeof body.problem === "string"
        ? {
            error: "invalid",
            field: body.field as SetupField,
            problem: body.problem as SetupProblem,
          }
        : null;
    default:
      return null;
  }
}

export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = words[0]?.[0] ?? "";
  const last = words.length > 1 ? (words.at(-1)?.[0] ?? "") : "";
  return (first + last).toUpperCase();
}

/**
 * The shells' `Session` for a signed-in person, opened on `siteCode` when the
 * person still holds a role there, else on their first such site. Sites where
 * they hold no role are left out, and null means no site is left to open
 * (choosing and joining sites are #65, #66).
 */
export function sessionFromView(
  view: SessionView,
  siteCode?: string,
): Session | null {
  // A guest holds no role at their one site and opens it all the same (#176).
  const guest = view.guest ?? null;
  const sites = view.sites.filter((s) =>
    guest ? s.id === guest.site_id : s.roles.length > 0,
  );
  const current = sites.find((s) => s.code === siteCode) ?? sites[0];
  if (!current) return null;
  const recordsStopsAt = sites
    .filter((s) => s.may_record_stops)
    .map((s) => s.code);
  return {
    person: { name: view.person.name, initials: initials(view.person.name) },
    sites: sites.map(({ id, code, name, time_zone, currency }) => ({
      id,
      code,
      name,
      time_zone,
      currency,
    })),
    rolesAt: Object.fromEntries(sites.map((s) => [s.code, s.roles])),
    ...(recordsStopsAt.length > 0 && { recordsStopsAt }),
    currentSiteCode: current.code,
    companyRole: view.company_role,
    ...(guest && { guest: { ends_on: guest.ends_on } }),
  };
}
