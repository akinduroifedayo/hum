import { isRole, type Role, roles } from "./roles.ts";
import type { Session } from "./sample-session.ts";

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
  /** Every role the person holds at this site, company-level ones included. */
  roles: Role[];
}

/** What `GET /api/session` and a successful sign-in answer. */
export interface SessionView {
  person: { id: string; name: string; email: string };
  organisation: { id: string; name: string; units: Units };
  company_role: Role | null;
  sites: SessionSite[];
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
  | { error: "session_ended" }
  | { error: "already_set_up" }
  | { error: "invalid"; field: SetupField; problem: SetupProblem };

export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 1000;
const MAX_NAME_LENGTH = 200;
const MAX_EMAIL_LENGTH = 254;
const EMAIL = /^[^@\s]+@[^@\s]+$/;
const SITE_CODE = /^[A-Z0-9-]{2,4}$/;
const CURRENCY = /^[A-Z]{3}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Emails are compared and stored trimmed and lower-cased. */
export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Site codes are stored upper-case (DESIGN.md: 2–4 characters). */
export function normaliseSiteCode(code: string): string {
  return code.trim().toUpperCase();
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

function nameProblem(name: string): SetupProblem | null {
  if (name.trim() === "") return "blank";
  if (name.trim().length > MAX_NAME_LENGTH) return "too_long";
  return null;
}

function emailProblem(email: string): SetupProblem | null {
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
    ["site.name", nameProblem(input.site.name)],
    [
      "site.code",
      input.site.code.trim() === ""
        ? "blank"
        : SITE_CODE.test(normaliseSiteCode(input.site.code))
          ? null
          : "bad_code",
    ],
    ["site.time_zone", input.site.time_zone.trim() === "" ? "blank" : null],
    [
      "site.currency",
      input.site.currency.trim() === ""
        ? "blank"
        : CURRENCY.test(input.site.currency.trim().toUpperCase())
          ? null
          : "bad_currency",
    ],
  ];
  for (const [field, problem] of checks) if (problem) return { field, problem };
  return null;
}

export class SessionViewError extends Error {
  override name = "SessionViewError";
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function str(value: unknown, path: string): string {
  if (typeof value !== "string")
    throw new SessionViewError(`${path} is not text`);
  return value;
}

function role(value: unknown, path: string): Role {
  if (typeof value !== "string" || !isRole(value))
    throw new SessionViewError(`${path} is not a role`);
  return value;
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
  if (!isObject(person)) throw new SessionViewError("person is missing");
  if (!isObject(organisation))
    throw new SessionViewError("organisation is missing");
  if (!Array.isArray(sites)) throw new SessionViewError("sites is not a list");
  return {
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
        roles: site.roles.map((r, j) => role(r, `sites[${i}].roles[${j}]`)),
      };
    }),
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
    case "session_ended":
    case "already_set_up":
      return { error: body.error };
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

/** The shell shows one role per site: the person's last role there in the spec's order. */
function shownRole(held: readonly Role[]): Role {
  const role = [...roles].reverse().find((r) => held.includes(r));
  if (!role) throw new Error("a site in the session has no role");
  return role;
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
  const sites = view.sites.filter((s) => s.roles.length > 0);
  const current = sites.find((s) => s.code === siteCode) ?? sites[0];
  if (!current) return null;
  return {
    person: { name: view.person.name, initials: initials(view.person.name) },
    sites: sites.map((s) => ({ code: s.code, name: s.name })),
    roleAt: Object.fromEntries(sites.map((s) => [s.code, shownRole(s.roles)])),
    currentSiteCode: current.code,
  };
}
