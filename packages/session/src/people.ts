import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/session";
import { emailProblem, type SetupProblem } from "./auth.ts";
import {
  type GuestEndReason,
  isGuestEndReason,
  type LoginKind,
} from "./guests.ts";
import { bool, isObject, role, SessionViewError, str } from "./parse.ts";
import { isRole, type Role, roles, stopGrantCounts } from "./roles.ts";
import { isDay } from "./schedule.ts";
import { nameProblem } from "./sites.ts";

/**
 * The people API's shapes (#66, Foundation rules 1, 8 and 10), shared by the
 * server, the web app and the phone. Parsers here run at the client
 * boundary, except `parseAddPersonRequest`, which the server runs.
 */

/** `ended`: an Admin ended their access. `invited`: no password set yet. */
export type PersonAccess = "active" | "invited" | "ended";

export type LinkKind = "invite" | "reset";

/** The one rule for a person's access state. */
export function personAccess(person: {
  access_ended: boolean;
  has_password: boolean;
}): PersonAccess {
  if (person.access_ended) return "ended";
  return person.has_password ? "active" : "invited";
}

/** Each built-in role in one line, as the add form shows it. */
export const ROLE_SUMMARIES: Record<Role, string> = perLanguage(() => ({
  Requester: t("session.people.ROLE_SUMMARIES.Requester"),
  Viewer: t("session.people.ROLE_SUMMARIES.Viewer"),
  Technician: t("session.people.ROLE_SUMMARIES.Technician"),
  "Team lead": t("session.people.ROLE_SUMMARIES.Team_lead"),
  Planner: t("session.people.ROLE_SUMMARIES.Planner"),
  Storekeeper: t("session.people.ROLE_SUMMARIES.Storekeeper"),
  Supervisor: t("session.people.ROLE_SUMMARIES.Supervisor"),
  Manager: t("session.people.ROLE_SUMMARIES.Manager"),
  Admin: t("session.people.ROLE_SUMMARIES.Admin"),
}));

/**
 * The roles a company-level role can be, in the spec's order: every built-in
 * role but Requester, which is only ever given at a site.
 */
export const COMPANY_ROLES: readonly Role[] = roles.filter(
  (r) => r !== "Requester",
);

/**
 * The roles the add and change forms offer at one site, in the spec's order
 * (#287). Requester is only for a site that requires sign-in to make a
 * request (Roles rule 7, Foundation rule 10, DESIGN *People*); elsewhere
 * requesters have no account. `signInSites` is the view's `sign_in_sites`.
 * A person who already holds Requester there is offered it, so it can be
 * taken away. Someone with a company-level role is a member everywhere, so
 * Requester isn't offered to them (#287, DESIGN *Requester and a
 * company-level role*).
 */
export function rolesOfferedAt(
  signInSites: readonly string[],
  siteId: string,
  held: readonly Role[] = [],
  companyRole: Role | null = null,
): readonly Role[] {
  // i18n-ignore: a role key, not words
  if (held.includes("Requester")) return roles;
  return signInSites.includes(siteId) && companyRole === null
    ? roles
    : COMPANY_ROLES;
}

/** The sites given Requester that don't require sign-in to make a request. */
export function requesterWithoutSignIn(
  sites: readonly { site_id: string; roles: readonly Role[] }[],
  signInSites: readonly string[],
): string[] {
  return sites
    .filter(
      (s) =>
        s.roles.includes("Requester") &&
        !signInSites.includes(s.site_id.toLowerCase()),
    )
    .map((s) => s.site_id.toLowerCase());
}

/** A person's live link: the token itself is shown only once, when issued. */
export interface LinkState {
  kind: LinkKind;
  /** ISO 8601. */
  expires_at: string;
  expired: boolean;
}

/** One row of `GET /api/people?site=`. */
export interface PersonRow {
  id: string;
  name: string;
  email: string;
  initials: string;
  /** Their roles at the listed site, without the company role. */
  roles: Role[];
  company_role: Role | null;
  access: PersonAccess;
  link: LinkState | null;
  /**
   * ISO 8601: when sign-in, locked after too many wrong passwords, unlocks by
   * itself (Foundation rule 8). Null when it isn't locked.
   */
  locked_until: string | null;
  /** The row is the signed-in person. */
  you: boolean;
  /** The signed-in person may issue links and change access for this account. */
  may_act: boolean;
  /**
   * `guest`: a contractor guest (#176), shown with the Guest badge and no
   * roles. Absent from a server before #176: staff.
   */
  login?: LoginKind;
}

/** When a still-locked sign-in unlocks by itself, or null once it has. */
export function signInLockedUntil(
  person: Pick<PersonRow, "locked_until">,
  now: Date,
): string | null {
  return person.locked_until !== null &&
    Date.parse(person.locked_until) > now.getTime()
    ? person.locked_until
    : null;
}

/** The list with a changed person's row brought up to date at once. */
export function withPerson(view: PeopleView, person: PersonDetail): PeopleView {
  return {
    ...view,
    people: view.people.map((row) =>
      row.id === person.id
        ? {
            ...row,
            name: person.name,
            initials: person.initials,
            company_role: person.company_role,
            access: person.access,
            link: person.link,
            locked_until: person.locked_until,
            may_act: person.may_act,
          }
        : row,
    ),
  };
}

/** Separate from login rows so old clients and account actions never see them. */
export interface NotInvitedPerson {
  id: string;
  name: string;
  initials: string;
  email: string | null;
  access: "not_invited";
  import_number: number;
  imported_at: string;
}

/** GET /api/people?site=…&include=not_invited. Older servers omit this section. */
export function parseImportedPeople(value: unknown): NotInvitedPerson[] {
  const rows = object(value, "people").not_invited;
  if (rows === undefined) return [];
  if (!Array.isArray(rows))
    throw new SessionViewError("not_invited is not a list");
  return rows.map((item, i) => {
    const path = `not_invited[${i}]`;
    const row = object(item, path);
    const imported_at = str(row.imported_at, `${path}.imported_at`);
    if (
      !isDay(imported_at.slice(0, 10)) ||
      !/^T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(
        imported_at.slice(10),
      ) ||
      !Number.isFinite(Date.parse(imported_at)) ||
      row.access !== "not_invited" ||
      typeof row.import_number !== "number" ||
      !Number.isSafeInteger(row.import_number) ||
      row.import_number < 1
    )
      throw new SessionViewError(`${path} is not an imported person`);
    return {
      id: str(row.id, `${path}.id`),
      name: str(row.name, `${path}.name`),
      initials: str(row.initials, `${path}.initials`),
      email: nullable(row.email, (e) => str(e, `${path}.email`)),
      access: "not_invited",
      import_number: row.import_number,
      imported_at,
    };
  });
}

/** What `GET /api/people?site=` answers. */
export interface PeopleView {
  people: PersonRow[];
  /** The add form offers a company-level role. */
  may_give_company_role: boolean;
  /**
   * The sites the signed-in person can see that require sign-in to make a
   * request, by id: the only ones where the forms offer Requester (#287).
   * Absent from a server before #287: none.
   */
  sign_in_sites: string[];
}

export interface SiteRef {
  id: string;
  code: string;
  name: string;
}

export interface PersonSite extends SiteRef {
  roles: Role[];
  /** The signed-in person may change their roles here: Admin at this site. */
  may_edit: boolean;
  /** They may record a stop here without a work order (#1734). Absent from an older server: no. */
  may_record_stops?: boolean;
}

/** What `GET /api/people/:id` answers, and the person in every change's answer. */
export interface PersonDetail extends Omit<PersonRow, "roles"> {
  /** Sites they belong to that the signed-in person can see, by code. */
  sites: PersonSite[];
  /** `by_name` is null when no person ended it. */
  ended: { at: string; by_name: string | null } | null;
  /** The signed-in person may end access for this account and it is not their own. */
  may_end: boolean;
  /** The signed-in person may give or change their company-level role. */
  may_edit_company_role: boolean;
  /** Sites where the signed-in person may give them roles and they hold none, by code. */
  addable_sites: SiteRef[];
  /** As in `PeopleView`: where the role forms offer Requester (#287). */
  sign_in_sites: string[];
  /** A guest's site and end date, and once their access ends, why (#176). */
  guest?: {
    site: SiteRef;
    ends_on: string;
    ended_reason: GuestEndReason | null;
  } | null;
  /**
   * Agents that act for them and have a working key, by name, sorted; sent
   * only with `may_end`, from every site (#1008).
   */
  agents?: string[];
}

/**
 * One role change (#67): the company-level role, or every role at one site
 * (`roles: []` takes the site away). `from` is what the Admin saw, so a
 * change someone made meanwhile is never overwritten.
 */
export type RoleChange =
  | { scope: "company"; role: Role | null; from: Role | null }
  | {
      scope: "site";
      site_id: string;
      roles: Role[];
      from: Role[];
      /** Recording a stop without a work order here (#1734). Left out: as it is. */
      may_record_stops?: boolean;
    };

/** What a role change answers: the person, or null once they are out of the Admin's sight. */
export interface RoleChangeAnswer {
  person: PersonDetail | null;
}

/** Roles once each, in the spec's order, so two lists compare as sets. */
export function inRoleOrder(held: readonly Role[]): Role[] {
  return roles.filter((r) => held.includes(r));
}

/**
 * A site's roles after one is tapped (#287). Requester stands alone at a site,
 * since any member can already report: picking it clears the others, and
 * picking another clears it.
 */
export function toggleSiteRole(held: readonly Role[], role: Role): Role[] {
  if (held.includes(role)) return held.filter((r) => r !== role);
  // i18n-ignore: a role key, not words
  if (role === "Requester") return ["Requester"];
  return inRoleOrder([...held.filter((r) => r !== "Requester"), role]);
}

/**
 * What a pick in the site role picker cleared, for the one polite line under
 * the group (DESIGN.md › Requester in the role picker): picking Requester
 * clears the member roles, picking a member role clears Requester.
 */
export type RoleToggleNotice = "others_cleared" | "requester_cleared";

export function roleToggleNotice(
  held: readonly Role[],
  role: Role,
): RoleToggleNotice | null {
  if (held.includes(role)) return null;
  // i18n-ignore: a role key, not words
  if (role === "Requester") return held.length > 0 ? "others_cleared" : null;
  // i18n-ignore: a role key, not words
  return held.includes("Requester") ? "requester_cleared" : null;
}

/** Requester with another role at the same site (#287). */
export function requesterCombined(held: readonly Role[]): boolean {
  return held.includes("Requester") && held.length > 1;
}

/**
 * The sites where they hold Requester, by code. A company-level role waits
 * until these are removed (#287): it already makes them a member there.
 */
export function requesterSites(
  person: Pick<PersonDetail, "sites">,
): PersonSite[] {
  // i18n-ignore: a role key, not words
  return person.sites.filter((s) => s.roles.includes("Requester"));
}

/**
 * Why a role edit is refused before it is sent (#287): a company-level role
 * makes them a member of every site (Sites rule 11), so Requester at a site
 * and a company-level role are never held together.
 */
export function roleEditProblem(
  person: Pick<PersonDetail, "company_role" | "sites">,
  edit: RoleChange,
): "requester_company_role" | "company_role_requester" | null {
  if (edit.scope === "company")
    return edit.role !== null &&
      edit.role !== edit.from &&
      requesterSites(person).length > 0
      ? "company_role_requester"
      : null;
  // i18n-ignore: a role key, not words
  const adding =
    edit.roles.includes("Requester") && !edit.from.includes("Requester");
  return adding && person.company_role !== null
    ? "requester_company_role"
    : null;
}

export function sameRoles(a: readonly Role[], b: readonly Role[]): boolean {
  return inRoleOrder(a).join() === inRoleOrder(b).join();
}

export type RoleEdit =
  | Extract<RoleChange, { scope: "company" }>
  | (Extract<RoleChange, { scope: "site" }> & {
      adding: boolean;
      /** Whether they could record a stop without a work order when the edit opened. */
      recorded_stops?: boolean;
    });

/** An edit starting from what they hold there now. */
export function openRoleEdit(
  person: Pick<PersonDetail, "company_role" | "sites">,
  target: { scope: "company" } | { scope: "site"; site_id: string },
): RoleEdit {
  if (target.scope === "company")
    return {
      scope: "company",
      from: person.company_role,
      role: person.company_role,
    };
  const site = person.sites.find((s) => s.id === target.site_id);
  return {
    scope: "site",
    site_id: target.site_id,
    roles: site?.roles ?? [],
    from: site?.roles ?? [],
    may_record_stops: site?.may_record_stops ?? false,
    recorded_stops: site?.may_record_stops ?? false,
    adding: !site,
  };
}

/** Whether the person page offers this edit to the signed-in person. */
export function mayMakeRoleEdit(
  person: Pick<
    PersonDetail,
    "access" | "may_edit_company_role" | "sites" | "addable_sites"
  >,
  edit: RoleEdit,
): boolean {
  if (!mayEditRoles(person)) return false;
  if (edit.scope === "company") return person.may_edit_company_role;
  return edit.adding
    ? person.addable_sites.some((s) => s.id === edit.site_id)
    : person.sites.some((s) => s.id === edit.site_id && s.may_edit);
}

export function roleEditChange(edit: RoleEdit): RoleChange {
  if (edit.scope === "company") return edit;
  return {
    scope: "site",
    site_id: edit.site_id,
    from: edit.from,
    roles: inRoleOrder(edit.roles),
    // Sent only when changed, so a server from before #1734 takes the rest.
    ...(edit.may_record_stops !== undefined &&
      edit.may_record_stops !== edit.recorded_stops && {
        may_record_stops: edit.may_record_stops,
      }),
  };
}

/**
 * Whether the grant to record a stop without a work order can be given with
 * these roles (#1734): to anyone whose role reads the site's assets, so never
 * to someone who is only a Requester or has no role there.
 */
export function stopGrantOffered(
  siteRoles: readonly Role[],
  companyRole: Role | null,
): boolean {
  return stopGrantCounts(
    companyRole ? [...siteRoles, companyRole] : siteRoles,
    true,
  );
}

/**
 * Whether a site edit leaves the person something to save: a role there, or
 * only the grant for someone who reads the site by a company-level role.
 */
export function siteRolesReady(
  person: Pick<PersonDetail, "company_role">,
  edit: RoleEdit,
): boolean {
  return (
    edit.scope === "company" ||
    edit.roles.length > 0 ||
    (person.company_role !== null && !edit.adding && edit.from.length === 0)
  );
}

/** Whether the signed-in person may change any of this person's roles. */
export function mayEditRoles(
  person: Pick<
    PersonDetail,
    "access" | "may_edit_company_role" | "sites" | "addable_sites"
  >,
): boolean {
  return (
    person.access !== "ended" &&
    (person.may_edit_company_role ||
      person.sites.some((s) => s.may_edit) ||
      person.addable_sites.length > 0)
  );
}

/**
 * A new link, shown once. The client builds `<origin>/invite/<token>` or
 * `<origin>/reset/<token>`.
 */
export interface IssuedLink {
  kind: LinkKind;
  token: string;
  /** ISO 8601. */
  expires_at: string;
}

/**
 * The link was queued to email to this address through the site's mail
 * service (#413). Queued, not delivered: the delivery log tells the rest.
 */
export interface Emailing {
  to: string;
}

/** What adding a person (201) and restoring access answer. */
export interface PersonWithLink {
  person: PersonDetail;
  link: IssuedLink;
  /** Null when no site of theirs has a mail service: copy the link instead. */
  emailing: Emailing | null;
}

export interface AddPersonRequest {
  name: string;
  email: string;
  sites: { site_id: string; roles: Role[] }[];
  company_role: Role | null;
}

export type PersonField = "name" | "email" | "roles" | "sites";

export type PersonProblem =
  | "blank"
  | "too_long"
  | "bad_email"
  /** No role at any site and no company role. */
  | "no_role"
  /** A role that isn't built in, or Requester as a company-level role. */
  | "bad_role"
  /** Requester at a site that doesn't require sign-in to make a request (#287). */
  | "requester_no_sign_in"
  /** Requester with another role at the same site (#287). */
  | "requester_alone"
  /** Requester at a site for someone with a company-level role (#287). */
  | "requester_company_role"
  /** A company-level role for someone holding Requester at a site (#287). */
  | "company_role_requester"
  | "duplicate_site";

/** The person already holding an email, for the offer to restore them. */
export interface TakenPerson {
  id: string;
  name: string;
  access: PersonAccess;
  /** ISO 8601, when their access ended. */
  ended_at: string | null;
  company_role: Role | null;
  sites: PersonSite[];
}

/** The `error` of every 4xx answer from the people API. */
export type PeopleError =
  /** 403: the signed-in person's roles don't allow it (Foundation rule 10). */
  | { error: "not_allowed" }
  | { error: "not_found" }
  /** A body or query that isn't the request's shape. */
  | { error: "bad_request" }
  | { error: "invalid"; field: PersonField; problem: PersonProblem }
  /** `person` only when the signed-in person may act on its holder. */
  | { error: "email_taken"; person?: TakenPerson }
  /** Restoring a person whose access has not ended. */
  | { error: "not_ended" }
  /** Copying a link for, or changing the roles of, a person whose access ended. */
  | { error: "access_ended" }
  /** 409: their roles changed since the Admin loaded them; nothing was changed. */
  | { error: "roles_changed" }
  /** 409: the change would leave the organisation with no company-level Admin. */
  | { error: "last_admin" }
  /** Restoring a guest whose end date has passed needs a new one (#176). */
  | { error: "guest_end_date_passed" }
  | { error: "signed_out" }
  | { error: "session_ended" };

/** What `GET /api/links/:token` answers. A used link and an unknown one look the same. */
export type LinkInfo =
  | {
      state: "ok";
      kind: LinkKind;
      organisation: { name: string };
      person: { name: string; email: string };
      /** Who added the person; null when no person did. */
      added_by: string | null;
      /** Their roles at their first site by code; null with no site role. */
      first_site: { name: string; roles: Role[] } | null;
    }
  | { state: "expired"; kind: LinkKind; organisation: { name: string } }
  | { state: "used_or_unknown" };

/** The body of `POST /api/links/:token`; it answers like sign-in. */
export interface UseLinkRequest {
  password: string;
  /** Their name as they want it; changes `person.name` when it differs. */
  name?: string;
  client: "web" | "phone";
  device_id: string;
}

/** The `error` of every 4xx answer from `POST /api/links/:token`. */
export type LinkError =
  | {
      error: "invalid";
      field: "name" | "password" | "client" | "device_id";
      problem: SetupProblem;
    }
  /** 410. */
  | { error: "expired" }
  /** 404: used, unknown, or the person's access ended. */
  | { error: "link_unusable" };

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const CROCKFORD_ALIASES: Record<string, string> = { I: "1", L: "1", O: "0" };
/** 80 random bits, 16 base32 characters. */
export const LINK_TOKEN_BYTES = 10;
const TOKEN_CHARS = /^[0-9A-HJKMNP-TV-Z]{16}$/;

function grouped(chars: string): string {
  return chars.match(/.{4}/g)?.join("-") ?? chars;
}

/** A link token from 10 random bytes: Crockford base32, as 7Q4M-XK2P-91RD-3FZA. */
export function linkTokenFromBytes(bytes: Uint8Array): string {
  if (bytes.length !== LINK_TOKEN_BYTES)
    throw new Error(`a link token needs ${LINK_TOKEN_BYTES} bytes`);
  let bits = 0;
  let value = 0;
  let chars = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      chars += CROCKFORD[(value >> bits) & 31];
    }
  }
  return grouped(chars);
}

/**
 * A typed or pasted token in its one stored form, or null when it can't be
 * one. Ignores case, dashes and spaces, and reads I and L as 1, O as 0.
 */
export function parseLinkToken(text: string): string | null {
  if (text.length > 64) return null;
  const chars = text
    .toUpperCase()
    .replace(/[\s-]/g, "")
    .replace(/[ILO]/g, (c) => CROCKFORD_ALIASES[c] ?? c);
  return TOKEN_CHARS.test(chars) ? grouped(chars) : null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_TEXT = 1000;

function isText(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= MAX_TEXT &&
    !value.includes("\0")
  );
}

function readRoles(value: unknown): Role[] | "bad_request" | "bad_role" {
  if (!Array.isArray(value)) return "bad_request";
  if (!value.every((r): r is string => typeof r === "string"))
    return "bad_request";
  return value.every(isRole) ? value : "bad_role";
}

/** The site in the path owns the import. site_id is where the Admin gives roles. */
export interface InviteImportedRequest {
  site_id: string;
  roles: Role[];
  /** The address the Admin saw, so a stale selection cannot invite a different address. */
  people: { id: string; email: string | null }[];
}

export type ImportedInviteResult = { id: string } & (
  | { status: "invited"; link: IssuedLink; emailing: Emailing | null }
  | {
      status:
        | "already_invited"
        | "missing_email"
        | "changed"
        | "not_found"
        | "failed";
    }
);

export function parseInviteImportedRequest(
  body: unknown,
): InviteImportedRequest | PeopleError {
  const bad = { error: "bad_request" } as const;
  if (
    !isObject(body) ||
    Object.keys(body).some(
      (k) => !["site_id", "roles", "people"].includes(k),
    ) ||
    typeof body.site_id !== "string" ||
    !UUID.test(body.site_id) ||
    !Array.isArray(body.people) ||
    !body.people.length
  )
    return bad;
  const roles = readRoles(body.roles);
  if (roles === "bad_request") return bad;
  if (roles === "bad_role" || new Set(roles).size !== roles.length)
    return { error: "invalid", field: "roles", problem: "bad_role" };
  const people: InviteImportedRequest["people"] = [];
  const seen = new Set<string>();
  for (const row of body.people) {
    if (
      !isObject(row) ||
      Object.keys(row).length !== 2 ||
      typeof row.id !== "string" ||
      !UUID.test(row.id) ||
      (row.email !== null && (!isText(row.email) || emailProblem(row.email)))
    )
      return bad;
    const id = row.id.toLowerCase();
    if (seen.has(id)) return bad;
    seen.add(id);
    people.push({ id, email: row.email });
  }
  return { site_id: body.site_id.toLowerCase(), roles, people };
}

/**
 * Reads the body of `POST /api/people` at the server boundary. A role that
 * isn't built in is `invalid`; anything else off-shape is `bad_request`.
 */
export function parseAddPersonRequest(
  body: unknown,
): AddPersonRequest | PeopleError {
  const bad = { error: "bad_request" } as const;
  if (!isObject(body)) return bad;
  const { name, email } = body;
  if (!isText(name) || !isText(email)) return bad;
  const given = parseGivenRoles(body);
  if ("error" in given) return given;
  return { name, email, ...given };
}

/**
 * Reads the `sites` and `company_role` of an add form's body: the part of
 * `parseAddPersonRequest` that adding an agent shares (#571).
 */
export function parseGivenRoles(
  body: Record<string, unknown>,
):
  | Pick<AddPersonRequest, "sites" | "company_role">
  | { error: "bad_request" }
  | { error: "invalid"; field: "roles"; problem: "bad_role" } {
  const bad = { error: "bad_request" } as const;
  if (!Array.isArray(body.sites)) return bad;
  let badRole = false;
  let companyRole: Role | null = null;
  if (body.company_role !== null) {
    const read = readRoles([body.company_role]);
    if (read === "bad_request") return bad;
    if (read === "bad_role") badRole = true;
    else companyRole = read[0] ?? null;
  }
  const sites: AddPersonRequest["sites"] = [];
  for (const site of body.sites) {
    if (!isObject(site)) return bad;
    const { site_id } = site;
    if (typeof site_id !== "string" || !UUID.test(site_id)) return bad;
    const held = readRoles(site.roles);
    if (held === "bad_request") return bad;
    if (held === "bad_role") badRole = true;
    else sites.push({ site_id: site_id.toLowerCase(), roles: held });
  }
  if (badRole) return { error: "invalid", field: "roles", problem: "bad_role" };
  return { sites, company_role: companyRole };
}

/** Reads the body of `PATCH /api/people/:id/roles` at the server boundary. */
export function parseRoleChange(
  body: unknown,
):
  | RoleChange
  | { error: "bad_request" }
  | {
      error: "invalid";
      field: "roles";
      problem: "bad_role" | "requester_alone";
    } {
  const bad = { error: "bad_request" } as const;
  const badRole = {
    error: "invalid",
    field: "roles",
    problem: "bad_role",
  } as const;
  if (!isObject(body)) return bad;
  if (body.scope === "company") {
    if (Object.keys(body).some((k) => !["scope", "role", "from"].includes(k)))
      return bad;
    const role = body.role === null ? [] : readRoles([body.role]);
    const from = body.from === null ? [] : readRoles([body.from]);
    if (role === "bad_request" || from === "bad_request") return bad;
    if (role === "bad_role" || from === "bad_role") return badRole;
    if (role.some((r) => !COMPANY_ROLES.includes(r))) return badRole;
    return { scope: "company", role: role[0] ?? null, from: from[0] ?? null };
  }
  if (body.scope !== "site") return bad;
  if (
    Object.keys(body).some(
      (k) =>
        !["scope", "site_id", "roles", "from", "may_record_stops"].includes(k),
    )
  )
    return bad;
  const { site_id, may_record_stops } = body;
  if (may_record_stops !== undefined && typeof may_record_stops !== "boolean")
    return bad;
  if (typeof site_id !== "string" || !UUID.test(site_id)) return bad;
  const held = readRoles(body.roles);
  const from = readRoles(body.from);
  if (held === "bad_request" || from === "bad_request") return bad;
  // Requester at a site is judged by the server, which reads the site's
  // sign-in switch (#287).
  if (held === "bad_role" || from === "bad_role") return badRole;
  if (requesterCombined(held))
    return { error: "invalid", field: "roles", problem: "requester_alone" };
  return {
    scope: "site",
    site_id: site_id.toLowerCase(),
    roles: inRoleOrder(held),
    from: inRoleOrder(from),
    ...(may_record_stops !== undefined && { may_record_stops }),
  };
}

/**
 * The first problem with an add-person form, in form order. `signInSites` is
 * the view's `sign_in_sites`; the server passes the sites' switches as it
 * reads them.
 */
export function addPersonProblem(
  request: AddPersonRequest,
  signInSites: readonly string[],
): { field: PersonField; problem: PersonProblem } | null {
  const name = nameProblem(request.name);
  if (name === "blank" || name === "too_long")
    return { field: "name", problem: name };
  const email = emailProblem(request.email);
  if (email === "blank" || email === "bad_email")
    return { field: "email", problem: email };
  return rolesProblem(request, signInSites);
}

/**
 * The first problem with the roles an add form gives, in form order: the
 * part of `addPersonProblem` that adding an agent shares (#571).
 */
export function rolesProblem(
  request: Pick<AddPersonRequest, "sites" | "company_role">,
  signInSites: readonly string[],
): { field: "roles" | "sites"; problem: PersonProblem } | null {
  const given = [
    ...request.sites.flatMap((s) => s.roles),
    ...(request.company_role ? [request.company_role] : []),
  ];
  if (given.length === 0) return { field: "roles", problem: "no_role" };
  if (request.company_role === "Requester")
    return { field: "roles", problem: "bad_role" };
  if (requesterWithoutSignIn(request.sites, signInSites).length > 0)
    return { field: "roles", problem: "requester_no_sign_in" };
  if (request.sites.some((s) => requesterCombined(s.roles)))
    return { field: "roles", problem: "requester_alone" };
  // i18n-ignore: a role key, not words
  if (
    request.company_role &&
    request.sites.some((s) => s.roles.includes("Requester"))
  )
    return { field: "roles", problem: "requester_company_role" };
  const ids = request.sites.map((s) => s.site_id.toLowerCase());
  if (new Set(ids).size !== ids.length)
    return { field: "sites", problem: "duplicate_site" };
  return null;
}

function nullable<T>(value: unknown, read: (value: unknown) => T): T | null {
  return value === null ? null : read(value);
}

function roleList(value: unknown, path: string): Role[] {
  if (!Array.isArray(value))
    throw new SessionViewError(`${path} is not a list`);
  return value.map((r, i) => role(r, `${path}[${i}]`));
}

function idList(value: unknown, path: string): string[] {
  if (!Array.isArray(value))
    throw new SessionViewError(`${path} is not a list`);
  return value.map((id, i) => str(id, `${path}[${i}]`));
}

function access(value: unknown, path: string): PersonAccess {
  if (value !== "active" && value !== "invited" && value !== "ended")
    throw new SessionViewError(`${path} is not an access state`);
  return value;
}

function linkKind(value: unknown, path: string): LinkKind {
  if (value !== "invite" && value !== "reset")
    throw new SessionViewError(`${path} is not a link kind`);
  return value;
}

function object(value: unknown, path: string): Record<string, unknown> {
  if (!isObject(value)) throw new SessionViewError(`${path} is not an object`);
  return value;
}

export function siteRefs(value: unknown, path: string): SiteRef[] {
  if (!Array.isArray(value))
    throw new SessionViewError(`${path} is not a list`);
  return value.map((s, i) => {
    const site = object(s, `${path}[${i}]`);
    return {
      id: str(site.id, `${path}[${i}].id`),
      code: str(site.code, `${path}[${i}].code`),
      name: str(site.name, `${path}[${i}].name`),
    };
  });
}

export function personSites(value: unknown, path: string): PersonSite[] {
  const refs = siteRefs(value, path);
  return (value as unknown[]).map((s, i) => {
    const site = object(s, `${path}[${i}]`);
    return {
      ...(refs[i] as SiteRef),
      roles: roleList(site.roles, `${path}[${i}].roles`),
      // A server from before #67 doesn't send it: nothing is editable.
      may_edit: bool(site.may_edit ?? false, `${path}[${i}].may_edit`),
      ...(site.may_record_stops === true && { may_record_stops: true }),
    };
  });
}

function personFields(body: Record<string, unknown>, path: string) {
  return {
    id: str(body.id, `${path}.id`),
    name: str(body.name, `${path}.name`),
    email: str(body.email, `${path}.email`),
    initials: str(body.initials, `${path}.initials`),
    company_role: nullable(body.company_role, (r) =>
      role(r, `${path}.company_role`),
    ),
    access: access(body.access, `${path}.access`),
    link: nullable(body.link, (value) => {
      const link = object(value, `${path}.link`);
      return {
        kind: linkKind(link.kind, `${path}.link.kind`),
        expires_at: str(link.expires_at, `${path}.link.expires_at`),
        expired: bool(link.expired, `${path}.link.expired`),
      };
    }),
    // A server from before #191 doesn't send it: nobody shows as locked.
    locked_until: nullable(body.locked_until ?? null, (at) =>
      str(at, `${path}.locked_until`),
    ),
    you: bool(body.you, `${path}.you`),
    may_act: bool(body.may_act, `${path}.may_act`),
    ...(body.login === "guest" || body.login === "staff"
      ? { login: body.login as LoginKind }
      : {}),
  };
}

/** Reads one row of `GET /api/people`, or throws SessionViewError. */
export function parsePersonRow(value: unknown, path = "person"): PersonRow {
  const body = object(value, path);
  return {
    ...personFields(body, path),
    roles: roleList(body.roles, `${path}.roles`),
  };
}

/** Reads `GET /api/people?site=`, or throws SessionViewError. */
export function parsePeopleView(value: unknown): PeopleView {
  const body = object(value, "people");
  if (!Array.isArray(body.people))
    throw new SessionViewError("people is not a list");
  return {
    people: body.people.map((row, i) => parsePersonRow(row, `people[${i}]`)),
    may_give_company_role: bool(
      body.may_give_company_role,
      "may_give_company_role",
    ),
    sign_in_sites: idList(body.sign_in_sites ?? [], "sign_in_sites"),
  };
}

/** Reads `GET /api/people/:id` and the person in each change's answer. */
export function parsePersonDetail(
  value: unknown,
  path = "person",
): PersonDetail {
  const body = object(value, path);
  return {
    ...personFields(body, path),
    sites: personSites(body.sites, `${path}.sites`),
    ended: nullable(body.ended, (e) => {
      const ended = object(e, `${path}.ended`);
      return {
        at: str(ended.at, `${path}.ended.at`),
        by_name: nullable(ended.by_name, (n) =>
          str(n, `${path}.ended.by_name`),
        ),
      };
    }),
    may_end: bool(body.may_end, `${path}.may_end`),
    may_edit_company_role: bool(
      body.may_edit_company_role ?? false,
      `${path}.may_edit_company_role`,
    ),
    addable_sites: siteRefs(body.addable_sites ?? [], `${path}.addable_sites`),
    // A server from before #287 doesn't send it: Requester is offered nowhere.
    sign_in_sites: idList(body.sign_in_sites ?? [], `${path}.sign_in_sites`),
    ...(body.guest ? { guest: guestOf(body.guest, path) } : {}),
    // A server before #1008 doesn't send it.
    ...(body.agents === undefined
      ? {}
      : { agents: idList(body.agents, `${path}.agents`) }),
  };
}

function guestOf(value: unknown, path: string): PersonDetail["guest"] {
  const guest = object(value, `${path}.guest`);
  const site = object(guest.site, `${path}.guest.site`);
  return {
    site: {
      id: str(site.id, `${path}.guest.site.id`),
      code: str(site.code, `${path}.guest.site.code`),
      name: str(site.name, `${path}.guest.site.name`),
    },
    ends_on: str(guest.ends_on, `${path}.guest.ends_on`),
    ended_reason: nullable(guest.ended_reason, (r) => {
      if (!isGuestEndReason(r))
        throw new SessionViewError(
          `${path}.guest.ended_reason is not a reason`,
        );
      return r;
    }),
  };
}

/** Reads the answer to a role change. */
export function parseRoleChangeAnswer(value: unknown): RoleChangeAnswer {
  const body = object(value, "answer");
  return {
    person: nullable(body.person, (p) => parsePersonDetail(p)),
  };
}

export function parseIssuedLink(value: unknown, path = "link"): IssuedLink {
  const body = object(value, path);
  return {
    kind: linkKind(body.kind, `${path}.kind`),
    token: str(body.token, `${path}.token`),
    expires_at: str(body.expires_at, `${path}.expires_at`),
  };
}

/** Reads the answer to adding a person or restoring their access. */
export function parsePersonWithLink(value: unknown): PersonWithLink {
  const body = object(value, "answer");
  return {
    person: parsePersonDetail(body.person),
    link: parseIssuedLink(body.link),
    emailing: parseEmailing(body.emailing),
  };
}

/** Reads `emailing`; a server from before #413 sends none. */
export function parseEmailing(value: unknown): Emailing | null {
  if (value === undefined || value === null) return null;
  return { to: str(object(value, "emailing").to, "emailing.to") };
}

/** Reads `GET /api/links/:token`, or throws SessionViewError. */
export function parseLinkInfo(value: unknown): LinkInfo {
  const body = object(value, "link");
  if (body.state === "used_or_unknown") return { state: "used_or_unknown" };
  const kind = linkKind(body.kind, "kind");
  const organisation = {
    name: str(
      object(body.organisation, "organisation").name,
      "organisation.name",
    ),
  };
  if (body.state === "expired") return { state: "expired", kind, organisation };
  if (body.state !== "ok") throw new SessionViewError("state is not known");
  const person = object(body.person, "person");
  return {
    state: "ok",
    kind,
    organisation,
    person: {
      name: str(person.name, "person.name"),
      email: str(person.email, "person.email"),
    },
    added_by: nullable(body.added_by, (v) => str(v, "added_by")),
    first_site: nullable(body.first_site, (value) => {
      const site = object(value, "first_site");
      return {
        name: str(site.name, "first_site.name"),
        roles: roleList(site.roles, "first_site.roles"),
      };
    }),
  };
}

function isPersonField(value: unknown): value is PersonField {
  return (
    value === "name" ||
    value === "email" ||
    value === "roles" ||
    value === "sites"
  );
}

function takenPerson(value: unknown): TakenPerson | undefined {
  if (value === undefined) return undefined;
  const body = object(value, "person");
  return {
    id: str(body.id, "person.id"),
    name: str(body.name, "person.name"),
    access: access(body.access, "person.access"),
    ended_at: nullable(body.ended_at, (at) => str(at, "person.ended_at")),
    company_role: nullable(body.company_role, (r) =>
      role(r, "person.company_role"),
    ),
    sites: personSites(body.sites, "person.sites"),
  };
}

/** Reads the `error` of a 4xx people answer, or null when it isn't one of ours. */
export function parsePeopleError(body: unknown): PeopleError | null {
  if (!isObject(body) || typeof body.error !== "string") return null;
  switch (body.error) {
    case "not_allowed":
    case "not_found":
    case "bad_request":
    case "not_ended":
    case "access_ended":
    case "roles_changed":
    case "last_admin":
    case "guest_end_date_passed":
    case "signed_out":
    case "session_ended":
      return { error: body.error };
    case "invalid":
      return isPersonField(body.field) && typeof body.problem === "string"
        ? {
            error: "invalid",
            field: body.field,
            problem: body.problem as PersonProblem,
          }
        : null;
    case "email_taken": {
      try {
        const person = takenPerson(body.person);
        return person
          ? { error: "email_taken", person }
          : { error: "email_taken" };
      } catch {
        return null;
      }
    }
    default:
      return null;
  }
}

/** Reads the `error` of a 4xx answer to using a link, or null when it isn't one of ours. */
export function parseLinkError(body: unknown): LinkError | null {
  if (!isObject(body) || typeof body.error !== "string") return null;
  switch (body.error) {
    case "expired":
    case "link_unusable":
      return { error: body.error };
    case "invalid":
      return (body.field === "name" ||
        body.field === "password" ||
        body.field === "client" ||
        body.field === "device_id") &&
        typeof body.problem === "string"
        ? {
            error: "invalid",
            field: body.field,
            problem: body.problem as SetupProblem,
          }
        : null;
    default:
      return null;
  }
}
