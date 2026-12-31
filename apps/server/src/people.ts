import { randomBytes, randomUUID } from "node:crypto";
import {
  type ActorTx,
  createRecord,
  removeRecord,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type AddPersonRequest,
  addPersonProblem,
  type Client,
  type Emailing,
  emailProblem,
  type GuestEndReason,
  type GuestError,
  type GuestInvited,
  type ImportedInviteResult,
  type InviteGuestRequest,
  type InviteImportedRequest,
  type IssuedLink,
  initials,
  inviteGuestProblem,
  isDay,
  isRole,
  LINK_TOKEN_BYTES,
  type LinkError,
  type LinkInfo,
  type LinkKind,
  linkTokenFromBytes,
  type NotInvitedPerson,
  nameProblem,
  normaliseEmail,
  type PeopleError,
  type PeopleView,
  type PersonDetail,
  type PersonRow,
  type PersonSite,
  type PersonWithLink,
  parseLinkToken,
  personAccess,
  type Role,
  type RoleChange,
  type RoleChangeAnswer,
  rolesProblem,
  type SessionView,
  type SiteGuest,
  type SiteRef,
  sameRoles,
  siteToday,
  stopGrantOffered,
  type TakenPerson,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import {
  actAs,
  actingRole,
  heldAt,
  managesAnyone,
  mayActOn,
  mayDo,
  mayGiveCompanyRole,
  mayManagePeople,
  mayViewPerson,
  type PersonRoles,
  personRoles,
  rolesAt,
  rolesOf,
  siteVisibleTo,
} from "./access.ts";
import {
  type AccountMail,
  dropAccountMail,
  firstSiteWithMail,
  queueAccountEmail,
} from "./account-mail.ts";
import {
  type AuthService,
  hashToken,
  lockEmailAndGetClearFields,
  lockEmailOwner,
  lockedUntil,
  openSession,
} from "./auth.ts";
import { pauseRulesWithoutAuthor } from "./automation-safety.ts";
import { addImportedEmail } from "./import-person-store.ts";
import { refreshSitePartReadiness } from "./part-reservation-store.ts";
import { hashPassword, newPasswordProblem } from "./passwords.ts";
import { settleOff } from "./restore-off.ts";

export type UseLinkResult =
  | { ok: true; token: string; view: SessionView }
  | { ok: false; error: LinkError };

export interface PeopleService {
  list(
    actorId: string,
    siteId: string,
    includeImported?: boolean,
  ): Promise<(PeopleView & { not_invited?: NotInvitedPerson[] }) | PeopleError>;
  detail(
    actorId: string,
    personId: string,
  ): Promise<PersonDetail | PeopleError>;
  /**
   * `siteId`, here and on `issueLink` and `restore`, is the site the Admin
   * is acting in: the one whose mail service emails the link (#413).
   */
  add(
    actorId: string,
    request: AddPersonRequest,
    siteId?: string,
    /** Internal only. The public Add Person route never claims an import by email. */
    importedPersonId?: string,
    importSiteId?: string,
  ): Promise<PersonWithLink | PeopleError>;
  saveImportedEmail(
    actorId: string,
    siteId: string,
    id: string,
    email: string,
  ): Promise<
    | { id: string; email: string }
    | PeopleError
    | { error: "email_taken"; name?: string }
  >;
  inviteImported(
    actorId: string,
    siteId: string,
    request: InviteImportedRequest,
  ): Promise<{ results: ImportedInviteResult[] } | PeopleError>;
  /** A new link for the person, cancelling their old one. */
  issueLink(
    actorId: string,
    personId: string,
    siteId?: string,
  ): Promise<PersonWithLink | PeopleError>;
  /** Signs them out everywhere and blocks sign-in; running it again changes nothing. */
  endAccess(
    actorId: string,
    personId: string,
  ): Promise<PersonDetail | PeopleError>;
  /** Ends a sign-in lock now; a person who isn't locked is left as they are. */
  unlock(
    actorId: string,
    personId: string,
  ): Promise<PersonDetail | PeopleError>;
  /** Gives access back with their roles, and a reset link to set a password. */
  restore(
    actorId: string,
    personId: string,
    endsOn?: string,
    siteId?: string,
  ): Promise<PersonWithLink | PeopleError>;
  /**
   * Gives, changes or takes away one role assignment (#67). Sending the roles
   * they already hold changes nothing, so a retried request is safe.
   */
  changeRoles(
    actorId: string,
    personId: string,
    change: RoleChange,
  ): Promise<RoleChangeAnswer | PeopleError>;
  linkInfo(token: string): Promise<LinkInfo>;
  /**
   * Invites a contractor guest to the site (#176): a guest login with an
   * invite link, no role, and an end date. Planner, Supervisor, Manager and
   * Admin (PR #215).
   */
  inviteGuest(
    actorId: string,
    siteId: string,
    request: InviteGuestRequest,
  ): Promise<GuestInvited | GuestError>;
  /** The site's guests, for those who invite or assign them, and its Admins. */
  siteGuests(
    actorId: string,
    siteId: string,
  ): Promise<{ guests: SiteGuest[] } | GuestError>;
  /**
   * Sets the password from a link and opens a session, like sign-in. A
   * `name` that differs from theirs renames them in the same step.
   */
  useLink(
    token: string,
    password: string,
    client: Client,
    deviceId: string,
    name?: string,
  ): Promise<UseLinkResult>;
}

type Db = Pool | PoolClient;

const HOUR = 3600_000;
/** Invite links last 7 days, reset links 24 hours (Foundation rule 8). */
const LINK_LIFETIME: Record<LinkKind, number> = {
  invite: 7 * 24 * HOUR,
  reset: 24 * HOUR,
};

const NOT_ALLOWED = { error: "not_allowed" } as const;
const NOT_FOUND = { error: "not_found" } as const;
const REQUESTER_NO_SIGN_IN = {
  error: "invalid",
  field: "roles",
  problem: "requester_no_sign_in",
} as const;
const NO_LINK = { link_hash: null, link_kind: null, link_expires_at: null };

interface PersonRecord {
  id: string;
  name: string;
  email: string;
  company_role: string | null;
  login_id: string;
  has_password: boolean;
  access_ended_at: Date | null;
  ended_by_name: string | null;
  link_kind: LinkKind | null;
  link_expires_at: Date | null;
  link_expired: boolean;
  locked_until: Date | null;
  login_kind: "staff" | "guest";
  guest_site_id: string | null;
  guest_ends_on: string | null;
  guest_ended_reason: GuestEndReason | null;
}

/** People in the actor's organisation; `$1` is the actor. */
const PEOPLE = `
  SELECT p.id, p.name, l.email, p.company_role, l.id AS login_id,
         l.password_hash IS NOT NULL AS has_password,
         p.access_ended_at, ender.name AS ended_by_name,
         l.link_kind, l.link_expires_at,
         coalesce(l.link_expires_at <= clock_timestamp(), false) AS link_expired,
         CASE WHEN p.access_ended_at IS NULL
           THEN ${lockedUntil("l.organisation_id", "l.email", "l.failures_cleared_at")}
         END AS locked_until,
         l.kind AS login_kind, g.site_id AS guest_site_id,
         g.ends_on::text AS guest_ends_on, g.ended_reason AS guest_ended_reason
  FROM person p
  JOIN login l ON l.person_id = p.id AND l.deleted_at IS NULL
  LEFT JOIN site_guest g ON g.person_id = p.id
  LEFT JOIN person ender ON ender.id::text = p.access_ended_by
  WHERE p.deleted_at IS NULL
    AND p.organisation_id = (SELECT organisation_id FROM person WHERE id = $1::uuid)`;

/** Whose roles a change acts on: a person or an outside agent (#571). */
export interface RoleHolder {
  id: string;
  company_role: string | null;
  access_ended_at: Date | null;
}

function companyRole(record: Pick<RoleHolder, "company_role">): Role | null {
  return record.company_role && isRole(record.company_role)
    ? record.company_role
    : null;
}

function accessOf(record: PersonRecord) {
  return personAccess({
    access_ended: record.access_ended_at !== null,
    has_password: record.has_password,
  });
}

function rowFields(
  record: PersonRecord,
  actorId: string,
  mayAct: boolean,
): Omit<PersonRow, "roles"> {
  return {
    id: record.id,
    name: record.name,
    email: record.email,
    initials: initials(record.name),
    company_role: companyRole(record),
    access: accessOf(record),
    link:
      record.link_kind && record.link_expires_at
        ? {
            kind: record.link_kind,
            expires_at: record.link_expires_at.toISOString(),
            expired: record.link_expired,
          }
        : null,
    locked_until: record.locked_until?.toISOString() ?? null,
    you: record.id === actorId,
    may_act: mayAct,
    login: record.login_kind,
  };
}

async function notInvitedAt(
  db: Db,
  siteId: string,
): Promise<NotInvitedPerson[]> {
  const { rows } = await db.query<{
    id: string;
    name: string;
    email: string | null;
    import_number: number;
    imported_at: Date;
  }>(
    `SELECT p.id, p.name, i.email, b.number AS import_number, b.created_at AS imported_at
     FROM import_person i JOIN person p ON p.id = i.id AND p.organisation_id = i.organisation_id
     JOIN import_batch b ON b.id = i.batch_id
     WHERE i.site_id = $1 AND i.deleted_at IS NULL AND p.deleted_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM login l WHERE l.person_id = p.id)
     ORDER BY p.name, p.id`,
    [siteId],
  );
  return rows.map((row) => ({
    ...row,
    initials: initials(row.name),
    access: "not_invited",
    imported_at: row.imported_at.toISOString(),
  }));
}

export function byName(a: { name: string }, b: { name: string }): number {
  return a.name.localeCompare(b.name, "en", { sensitivity: "base" });
}

async function readRecord(
  db: Db,
  actorId: string,
  personId: string,
): Promise<PersonRecord | undefined> {
  const res = await db.query<PersonRecord>(`${PEOPLE} AND p.id = $2::uuid`, [
    actorId,
    personId,
  ]);
  return res.rows[0];
}

/** The visible sites where the person has direct or company-level roles. */
export async function sitesOf(
  db: Db,
  actorId: string,
  actor: PersonRoles,
  personId: string,
): Promise<PersonSite[]> {
  const res = await db.query<{
    id: string;
    code: string;
    name: string;
    roles: string[];
    may_record_stops: boolean;
  }>(
    `SELECT s.id, s.code, s.name, coalesce(m.roles, '{}') AS roles,
       coalesce(m.may_record_stops, false) AS may_record_stops
     FROM person p JOIN site s ON s.organisation_id = p.organisation_id
     LEFT JOIN site_member m
       ON m.site_id = s.id AND m.person_id = p.id::text
       AND m.deleted_at IS NULL
       AND (cardinality(m.roles) > 0 OR p.company_role IS NOT NULL)
     WHERE p.id = $2::uuid AND (m.id IS NOT NULL OR p.company_role IS NOT NULL)
       AND ${siteVisibleTo("$1")}
     ORDER BY s.code`,
    [actorId, personId],
  );
  return res.rows.map(({ may_record_stops, ...s }) => ({
    ...s,
    roles: s.roles.filter(isRole),
    ...(may_record_stops && { may_record_stops }),
    may_edit: mayManagePeople(heldAt(actor, s.id)),
  }));
}

/** Sites the actor gives roles at where the person holds none, by code. */
export async function addableSites(
  db: Db,
  actorId: string,
  actor: PersonRoles,
  held: readonly PersonSite[],
): Promise<SiteRef[]> {
  const res = await db.query<SiteRef>(
    `SELECT s.id, s.code, s.name FROM site s WHERE ${siteVisibleTo("$1")}
     ORDER BY s.code`,
    [actorId],
  );
  return res.rows.filter(
    (s) =>
      mayManagePeople(heldAt(actor, s.id)) && !held.some((h) => h.id === s.id),
  );
}

/**
 * The visible sites that require sign-in to make a request (#287): where
 * Requester may be given.
 */
export async function signInSites(db: Db, actorId: string): Promise<string[]> {
  const res = await db.query<{ id: string }>(
    `SELECT s.id FROM site s
     WHERE s.request_sign_in_required AND ${siteVisibleTo("$1")}
     ORDER BY s.code`,
    [actorId],
  );
  return res.rows.map((s) => s.id);
}

/**
 * The problem when a site given Requester doesn't require sign-in to make a
 * request (#287), read under a share lock on those sites so their switch
 * holds until the role is written.
 */
export async function requesterSitesProblem(
  tx: ActorTx,
  sites: readonly string[],
): Promise<PeopleError | null> {
  if (sites.length === 0) return null;
  const res = await tx.client.query<{ request_sign_in_required: boolean }>(
    `SELECT request_sign_in_required FROM site
     WHERE id = ANY($1::uuid[]) ORDER BY id FOR SHARE`,
    [sites],
  );
  return res.rows.length === sites.length &&
    res.rows.every((s) => s.request_sign_in_required)
    ? null
    : REQUESTER_NO_SIGN_IN;
}

async function readPersonAccess(db: Db, actorId: string, personId: string) {
  const actor = await personRoles(db, actorId);
  if (!managesAnyone(actor)) return NOT_ALLOWED;
  const record = await readRecord(db, actorId, personId);
  if (!record) return NOT_FOUND;
  const mayAct = mayActOn(actor, await personRoles(db, personId));
  return { actor, record, mayAct };
}

/**
 * Records the role an Admin acts in on people (Foundation rule 13): their
 * site Admin role when it covers every one of `sites`, else their company
 * role. `null` sites: a change only a company-level Admin may make.
 */
export async function actOnPeople(
  tx: ActorTx,
  actor: PersonRoles,
  sites: readonly string[] | null,
): Promise<void> {
  const atSites =
    sites && sites.length > 0
      ? sites.map((site) =>
          actingRole(
            { company: null, site: heldAt(actor, site).site },
            "managePeople",
          ),
        )
      : [];
  const role =
    atSites.length > 0 && atSites.every((r) => r !== null)
      ? atSites[0]
      : actingRole(
          { company: heldAt(actor, null).company, site: [] },
          "managePeople",
        );
  if (role) await setAuditContext(tx, { role });
}

/** The sites where a person holds a role, or null when only a company-level Admin acts on them. */
async function targetSites(db: Db, personId: string): Promise<string[] | null> {
  const target = await personRoles(db, personId);
  if (target.guestSite !== null) return [target.guestSite];
  return target.company !== null || target.sites.size === 0
    ? null
    : [...target.sites.keys()];
}

/** Issuing a link, ending access and restoring access act on the whole account. */
async function guard(
  db: Db,
  actorId: string,
  personId: string,
): Promise<PersonRecord | PeopleError> {
  const access = await readPersonAccess(db, actorId, personId);
  if ("error" in access) return access;
  return access.mayAct ? access.record : NOT_ALLOWED;
}

async function readDetail(
  db: Db,
  actorId: string,
  personId: string,
): Promise<PersonDetail | PeopleError> {
  const access = await readPersonAccess(db, actorId, personId);
  if ("error" in access) return access;
  const { actor, record, mayAct } = access;
  const sites = await sitesOf(db, actorId, actor, personId);
  const guestSite = record.guest_site_id
    ? await visibleSite(db, actorId, record.guest_site_id)
    : null;
  if (
    !mayViewPerson(actor, companyRole(record), guestSite ? [guestSite] : sites)
  )
    return NOT_ALLOWED;
  // A guest holds no role, so none is given or changed here (#176).
  const editable =
    record.access_ended_at === null && record.login_kind === "staff";
  const mayEnd = mayAct && personId !== actorId;
  return {
    ...rowFields(record, actorId, mayAct),
    // Roles change after a restore (Foundation rule 10).
    sites: editable ? sites : sites.map((s) => ({ ...s, may_edit: false })),
    ended: record.access_ended_at
      ? {
          at: record.access_ended_at.toISOString(),
          by_name: record.ended_by_name,
        }
      : null,
    may_end: mayEnd,
    may_edit_company_role: editable && mayGiveCompanyRole(heldAt(actor, null)),
    addable_sites: editable
      ? await addableSites(db, actorId, actor, sites)
      : [],
    sign_in_sites: await signInSites(db, actorId),
    guest:
      guestSite && record.guest_ends_on
        ? {
            site: guestSite,
            ends_on: record.guest_ends_on,
            ended_reason: record.access_ended_at
              ? (record.guest_ended_reason ?? "ended_by_person")
              : null,
          }
        : null,
    ...(mayEnd ? { agents: await workingAgentsFor(db, personId) } : {}),
  };
}

/** Agents acting for the person with a working key, at every site: End access stops them (#1008). */
async function workingAgentsFor(db: Db, personId: string): Promise<string[]> {
  const res = await db.query<{ name: string }>(
    `SELECT p.name FROM agent a
     JOIN person p ON p.id = a.id AND p.deleted_at IS NULL AND p.access_ended_at IS NULL
     WHERE a.acts_for_id = $1
       AND EXISTS (SELECT 1 FROM agent_key k WHERE k.agent_id = a.id
                     AND k.revoked_at IS NULL AND k.deleted_at IS NULL)
     ORDER BY p.name, p.id`,
    [personId],
  );
  return res.rows.map((r) => r.name);
}

async function visibleSite(
  db: Db,
  actorId: string,
  siteId: string,
): Promise<SiteRef | null> {
  const res = await db.query<SiteRef>(
    `SELECT s.id, s.code, s.name FROM site s
     WHERE s.id = $2::uuid AND ${siteVisibleTo("$1")}`,
    [actorId, siteId],
  );
  return res.rows[0] ?? null;
}

const GUEST_ROWS = `
  SELECT p.id, p.name, l.password_hash IS NOT NULL AS has_password,
         p.access_ended_at, g.ends_on::text AS ends_on, g.ended_reason
  FROM site_guest g
  JOIN person p ON p.id = g.person_id AND p.deleted_at IS NULL
  JOIN login l ON l.person_id = p.id AND l.kind = 'guest' AND l.deleted_at IS NULL`;

function siteGuestOf(row: {
  id: string;
  name: string;
  has_password: boolean;
  access_ended_at: Date | null;
  ends_on: string;
  ended_reason: GuestEndReason | null;
}): SiteGuest {
  return {
    id: row.id,
    name: row.name,
    access: personAccess({
      access_ended: row.access_ended_at !== null,
      has_password: row.has_password,
    }),
    ends_on: row.ends_on,
    ended: row.access_ended_at
      ? {
          at: row.access_ended_at.toISOString(),
          reason: row.ended_reason ?? "ended_by_person",
        }
      : null,
  };
}

/**
 * Turning sign-in off at a site ends every Requester role there (#287, DESIGN
 * *Turning off "Require sign-in" at a site with Requesters*). Someone left with
 * no role anywhere loses access as *End access* does. Returns how many roles
 * ended for people who still had access.
 */
export async function endRequesterRoles(
  tx: ActorTx,
  actorId: string,
  siteId: string,
): Promise<number> {
  // The caller holds the site lock. Role removal and access changes can
  // still run, so read the membership and access after locking the person.
  const candidates = await tx.client.query<{ person_id: string }>(
    `SELECT m.person_id
     FROM site_member m JOIN person p ON p.id::text = m.person_id
     WHERE m.site_id = $1 AND m.deleted_at IS NULL
       AND 'Requester' = ANY(m.roles) AND p.deleted_at IS NULL
     ORDER BY m.person_id`,
    [siteId],
  );
  let ended = 0;
  for (const { person_id: personId } of candidates.rows) {
    await lockPerson(tx, personId);
    const { rows } = await tx.client.query<{
      id: string;
      roles: string[];
      active: boolean;
    }>(
      `SELECT m.id, m.roles, p.access_ended_at IS NULL AS active
       FROM person p JOIN site_member m ON m.person_id = p.id::text
       WHERE m.site_id = $1 AND p.id = $2 AND m.deleted_at IS NULL
         AND 'Requester' = ANY(m.roles) AND p.deleted_at IS NULL`,
      [siteId, personId],
    );
    const row = rows[0];
    if (!row) continue;
    // i18n-ignore: a role key, not words
    const rest = row.roles.filter((r) => r !== "Requester");
    if (rest.length === 0)
      await removeRecord(tx, "site_member", row.id, { roles: [] });
    else await updateRecord(tx, "site_member", row.id, { roles: rest });
    if (!row.active) continue;
    ended += 1;
    const left = await tx.client.query<{
      company_role: string | null;
      sites: number;
      login_id: string | null;
      link_kind: string | null;
      generation: number;
      agent: boolean;
    }>(
      `SELECT p.company_role, p.access_generation AS generation,
              EXISTS (SELECT 1 FROM agent a WHERE a.id = p.id) AS agent,
              l.id AS login_id, l.link_kind,
              (SELECT count(*)::int FROM site_member m
               WHERE m.person_id = p.id::text AND m.deleted_at IS NULL
                 AND cardinality(m.roles) > 0) AS sites
       FROM person p
       LEFT JOIN login l ON l.person_id = p.id AND l.deleted_at IS NULL
       WHERE p.id = $1`,
      [personId],
    );
    const person = left.rows[0];
    // An agent left with no role keeps its access: only its keys give it
    // any, and a company-level Admin still acts on it (#571).
    if (!person || person.agent) continue;
    if (person.company_role !== null || person.sites > 0) continue;
    await updateRecord(tx, "person", personId, {
      access_ended_at: new Date(),
      access_ended_by: actorId,
      access_generation: person.generation + 1,
    });
    await endOpenSessions(tx, personId, "access_ended");
    if (person.login_id && person.link_kind)
      await updateRecord(tx, "login", person.login_id, NO_LINK);
  }
  return ended;
}

/**
 * Locks the person, so every change to one person runs one at a time. Not
 * FOR UPDATE: a failed sign-in holding the email's lock references the
 * person, and must not wait on a change that waits on that lock.
 */
export async function lockPerson(tx: ActorTx, personId: string) {
  await tx.client.query(
    "SELECT 1 FROM person WHERE id = $1 FOR NO KEY UPDATE",
    [personId],
  );
}

/**
 * Locks the key of every site of the person's organisation, before the
 * person: pausing their automation rules raises an event at each rule's site,
 * and a site's settings lock the site before any person.
 */
async function lockSiteKeys(tx: ActorTx, personId: string) {
  await tx.client.query(
    `SELECT 1 FROM site
     WHERE organisation_id = (SELECT organisation_id FROM person WHERE id = $1)
     ORDER BY id FOR KEY SHARE`,
    [personId],
  );
}

/**
 * Locks the organisation (never its key, so adding records under it goes on),
 * so whether another company-level Admin remains is decided one change at a
 * time. Taken after the person's lock.
 */
export async function lockOrganisation(tx: ActorTx, personId: string) {
  await tx.client.query(
    `SELECT 1 FROM organisation
     WHERE id = (SELECT organisation_id FROM person WHERE id = $1)
     FOR NO KEY UPDATE`,
    [personId],
  );
}

/** Another company-level Admin whose access hasn't ended. */
async function anotherCompanyAdmin(
  tx: ActorTx,
  personId: string,
): Promise<boolean> {
  const res = await tx.client.query(
    `SELECT 1 FROM person p JOIN login l ON l.person_id = p.id
     WHERE p.organisation_id = (SELECT organisation_id FROM person WHERE id = $1)
       AND p.id <> $1 AND p.company_role = 'Admin'
       AND p.access_ended_at IS NULL AND p.deleted_at IS NULL
       AND l.deleted_at IS NULL AND l.password_hash IS NOT NULL
     LIMIT 1`,
    [personId],
  );
  return (res.rowCount ?? 0) > 0;
}

export async function changeCompanyRole(
  tx: ActorTx,
  actor: PersonRoles,
  record: RoleHolder,
  change: Extract<RoleChange, { scope: "company" }>,
): Promise<PeopleError | null> {
  if (!mayGiveCompanyRole(heldAt(actor, null))) return NOT_ALLOWED;
  if (record.access_ended_at) return { error: "access_ended" };
  const current = companyRole(record);
  if (current === change.role) return null;
  if (current !== change.from) return { error: "roles_changed" };
  // A company-level role waits until their Requester roles are removed: it
  // already makes them a member of every site (#287, Sites rule 11).
  if (change.role !== null) {
    const requester = await tx.client.query(
      `SELECT 1 FROM site_member
       WHERE person_id = $1 AND deleted_at IS NULL AND 'Requester' = ANY(roles)
       LIMIT 1`,
      [record.id],
    );
    if (requester.rowCount)
      return {
        error: "invalid",
        field: "roles",
        problem: "company_role_requester",
      };
  }
  if (current === "Admin" && !(await anotherCompanyAdmin(tx, record.id)))
    return { error: "last_admin" };
  await updateRecord(tx, "person", record.id, { company_role: change.role });
  // Where only the company role let them read the site, their grant to record
  // stops goes with it (#1734), and so does the row that held it.
  if (change.role === null) {
    const grants = await tx.client.query<{ id: string }>(
      `SELECT id FROM site_member WHERE person_id = $1 AND deleted_at IS NULL
         AND may_record_stops AND cardinality(roles) = 0`,
      [record.id],
    );
    for (const { id } of grants.rows)
      await removeRecord(tx, "site_member", id, { may_record_stops: false });
  }
  await pauseRulesWithoutAuthor(tx, record.id);
  if (current === "Storekeeper" || change.role === "Storekeeper") {
    const sites = await tx.client.query<{ id: string }>(
      `SELECT s.id FROM site s JOIN person p ON p.organisation_id = s.organisation_id
       WHERE p.id = $1 AND s.deleted_at IS NULL`,
      [record.id],
    );
    await refreshSitePartReadiness(
      tx,
      sites.rows.map((s) => s.id),
    );
  }
  return null;
}

export async function changeSiteRoles(
  tx: ActorTx,
  actorId: string,
  actor: PersonRoles,
  record: RoleHolder,
  change: Extract<RoleChange, { scope: "site" }>,
  requesterProblem: PeopleError | null,
): Promise<PeopleError | null> {
  const site = await tx.client.query(
    `SELECT 1 FROM site s WHERE s.id = $2::uuid AND ${siteVisibleTo("$1")}`,
    [actorId, change.site_id],
  );
  if (!site.rowCount) return NOT_FOUND;
  if (!mayManagePeople(heldAt(actor, change.site_id))) return NOT_ALLOWED;
  if (record.access_ended_at) return { error: "access_ended" };
  const member = await tx.client.query<{
    id: string;
    roles: string[];
    may_record_stops: boolean;
  }>(
    `SELECT id, roles, may_record_stops FROM site_member
     WHERE site_id = $1 AND person_id = $2 AND deleted_at IS NULL`,
    [change.site_id, record.id],
  );
  const row = member.rows[0];
  const current = (row?.roles ?? []).filter(isRole);
  // The grant to record a stop without a work order (#1734) needs a role that
  // reads the site: it goes when that role does, and is refused without one.
  const mayHold = stopGrantOffered(change.roles, companyRole(record));
  if (change.may_record_stops && !mayHold)
    return { error: "invalid", field: "roles", problem: "bad_role" };
  const stopsBefore = row?.may_record_stops ?? false;
  const stops = mayHold && (change.may_record_stops ?? stopsBefore);
  if (sameRoles(current, change.roles) && stops === stopsBefore) return null;
  if (!sameRoles(current, change.from)) return { error: "roles_changed" };
  // Requester is given only where the site requires sign-in (#287). One they
  // already hold is left to them.
  if (change.roles.includes("Requester") && !current.includes("Requester")) {
    // A company-level role already makes them a member here.
    if (companyRole(record))
      return {
        error: "invalid",
        field: "roles",
        problem: "requester_company_role",
      };
    if (requesterProblem) return requesterProblem;
  }
  if (!row)
    await createRecord(tx, "site_member", {
      site_id: change.site_id,
      person_id: record.id,
      roles: change.roles,
      ...(stops && { may_record_stops: true }),
    });
  else if (change.roles.length === 0 && !stops)
    await removeRecord(tx, "site_member", row.id, {
      roles: [],
      may_record_stops: false,
    });
  else
    await updateRecord(tx, "site_member", row.id, {
      roles: change.roles,
      may_record_stops: stops,
    });
  await pauseRulesWithoutAuthor(tx, record.id);
  if (current.includes("Storekeeper") !== change.roles.includes("Storekeeper"))
    await refreshSitePartReadiness(tx, [change.site_id]);
  return null;
}

/** A new link's login fields, and the link to show once. */
function newLink(kind: LinkKind): {
  fields: Record<string, unknown>;
  link: IssuedLink;
} {
  const token = linkTokenFromBytes(randomBytes(LINK_TOKEN_BYTES));
  const expires = new Date(Date.now() + LINK_LIFETIME[kind]);
  return {
    fields: {
      link_hash: hashToken(token),
      link_kind: kind,
      link_expires_at: expires,
    },
    link: { kind, token, expires_at: expires.toISOString() },
  };
}

/**
 * The sites whose mail service may email a person's link, best first (#413).
 * Only a site the person belongs to (`sites`; null for a company role, who
 * belongs to every site) where the actor manages people: never a site
 * either of them is a stranger to. When the Admin names the site they are
 * acting in, it is that site or none, so the email never comes from a site
 * they didn't choose. Otherwise `order` (the sites as the Admin listed them
 * when adding) comes first, then site code, so the choice is the same every
 * time.
 */
async function linkMailSites(
  db: Db,
  actorId: string,
  actor: PersonRoles,
  sites: readonly string[] | null,
  selected: string | undefined,
  order: readonly string[] = [],
): Promise<string[]> {
  const res = await db.query<{ id: string }>(
    `SELECT s.id FROM site s
     WHERE ${siteVisibleTo("$1")} AND ($2::uuid[] IS NULL OR s.id = ANY($2::uuid[]))
     ORDER BY array_position($3::uuid[], s.id) NULLS LAST, s.code, s.id`,
    [actorId, sites, order],
  );
  const mayEmail = res.rows
    .map((r) => r.id)
    .filter((site) => mayManagePeople(heldAt(actor, site)));
  if (selected === undefined) return mayEmail;
  return mayEmail.includes(selected) ? [selected] : [];
}

async function endOpenSessions(
  tx: ActorTx,
  personId: string,
  reason: "signed_out" | "access_ended",
) {
  const open = await tx.client.query<{ id: string }>(
    "SELECT id FROM auth_session WHERE person_id = $1 AND deleted_at IS NULL FOR UPDATE",
    [personId],
  );
  for (const { id } of open.rows)
    await removeRecord(tx, "auth_session", id, { ended_reason: reason });
}

interface LinkHolder {
  login_id: string;
  person_id: string;
  organisation_id: string;
  kind: LinkKind;
  expired: boolean;
  name: string;
  email: string;
  organisation: string;
  added_by: string | null;
}

/** The person holding a live link, unless their access ended. */
async function linkHolder(
  db: Db,
  token: string,
): Promise<LinkHolder | undefined> {
  const canonical = parseLinkToken(token);
  if (!canonical) return undefined;
  const res = await db.query<LinkHolder>(
    `SELECT l.id AS login_id, l.person_id, l.organisation_id, l.link_kind AS kind,
            l.link_expires_at <= clock_timestamp() AS expired,
            p.name, l.email, o.name AS organisation, adder.name AS added_by
     FROM login l
     JOIN person p ON p.id = l.person_id
     JOIN organisation o ON o.id = l.organisation_id
     LEFT JOIN person adder ON adder.id::text = p.created_by
     WHERE l.link_hash = $1 AND l.deleted_at IS NULL
       AND p.deleted_at IS NULL AND p.access_ended_at IS NULL`,
    [hashToken(canonical)],
  );
  return res.rows[0];
}

export function createPeopleService({
  pool,
  auth,
  accountMail,
}: {
  pool: Pool;
  auth: Pick<AuthService, "view">;
  /** Without it (no mail key or web address), links are only copied. */
  accountMail?: AccountMail;
}): PeopleService {
  type Issued = { link: IssuedLink; emailing: Emailing | null };

  async function withLink(
    actorId: string,
    personId: string,
    issued: Issued | PeopleError,
  ): Promise<PersonWithLink | PeopleError> {
    if ("error" in issued) return issued;
    const person = await readDetail(pool, actorId, personId);
    return "error" in person ? person : { person, ...issued };
  }

  /**
   * In the transaction that wrote a new link: drops any older link's email
   * still waiting, then queues this one through the first of `sites` with
   * a mail service. Queuing is marked on the login, which the person's
   * Activity shows as "Invite emailed" or "Reset link emailed".
   */
  async function emailLink(
    tx: ActorTx,
    to: {
      personId: string;
      loginId: string;
      address: string;
      link: IssuedLink;
      sites: readonly string[];
    },
  ): Promise<Issued> {
    await dropAccountMail(tx.client, to.personId);
    const siteId = accountMail
      ? await firstSiteWithMail(tx.client, to.sites)
      : null;
    if (!accountMail || !siteId) return { link: to.link, emailing: null };
    const queued = await queueAccountEmail(tx.client, accountMail, {
      siteId,
      personId: to.personId,
      actorId: tx.actor,
      address: to.address,
      link: to.link,
    });
    if (!queued) return { link: to.link, emailing: null };
    await updateRecord(tx, "login", to.loginId, {
      link_emailed_at: new Date(),
    });
    return { link: to.link, emailing: { to: to.address } };
  }

  async function taken(
    actorId: string,
    holderId: string,
  ): Promise<PeopleError> {
    const actor = await personRoles(pool, actorId);
    const holder = await personRoles(pool, holderId);
    const record = await readRecord(pool, actorId, holderId);
    if (!record || !mayActOn(actor, holder)) return { error: "email_taken" };
    const person: TakenPerson = {
      id: record.id,
      name: record.name,
      access: accessOf(record),
      ended_at: record.access_ended_at?.toISOString() ?? null,
      company_role: companyRole(record),
      sites: await sitesOf(pool, actorId, actor, holderId),
    };
    return { error: "email_taken", person };
  }

  async function mayInvite(
    db: Db,
    actorId: string,
    source: string,
    destination: string,
  ) {
    const staff = await db.query(
      `SELECT 1 FROM person p JOIN login l ON l.person_id = p.id
       JOIN site s ON s.organisation_id = p.organisation_id AND s.id = $2
       JOIN site d ON d.organisation_id = p.organisation_id AND d.id = $3
       WHERE p.id = $1 AND l.kind = 'staff' AND l.deleted_at IS NULL
         AND s.deleted_at IS NULL AND d.deleted_at IS NULL
       FOR SHARE OF p`,
      [actorId, source, destination],
    );
    if (!staff.rowCount) return false;
    const actor = await personRoles(db, actorId);
    return (
      mayManagePeople(heldAt(actor, source)) &&
      mayManagePeople(heldAt(actor, destination))
    );
  }

  const service: PeopleService = {
    async saveImportedEmail(actorId, siteId, id, typed) {
      const email = normaliseEmail(typed);
      const problem = emailProblem(email);
      if (problem)
        return {
          error: "invalid",
          field: "email",
          problem: problem === "blank" ? "blank" : "bad_email",
        };
      const status = await withActor(pool, actorId, async (tx) => {
        if (!(await mayInvite(tx.client, actorId, siteId, siteId)))
          return "role_refused";
        return addImportedEmail(tx, siteId, id, email);
      });
      if (status === "saved") return { id, email };
      if (status === "email_taken") {
        const visible = await service.list(actorId, siteId, true);
        const holder =
          "people" in visible
            ? (visible.people.find((p) => p.may_act && p.email === email) ??
              visible.not_invited?.find((p) => p.email === email))
            : undefined;
        return holder
          ? { error: "email_taken", name: holder.name }
          : { error: "email_taken" };
      }
      return status === "not_found" ? NOT_FOUND : NOT_ALLOWED;
    },

    async inviteImported(actorId, siteId, request) {
      const { site_id: destination, roles } = request;
      if (!(await mayInvite(pool, actorId, siteId, destination)))
        return NOT_ALLOWED;
      const assignment = {
        sites: [{ site_id: destination, roles }],
        company_role: null,
      };
      const problem = rolesProblem(
        assignment,
        await signInSites(pool, actorId),
      );
      if (problem) return { error: "invalid", ...problem };
      const pending = new Map(
        (await notInvitedAt(pool, siteId)).map((p) => [p.id, p]),
      );
      const results: ImportedInviteResult[] = [];
      for (const { id, email } of request.people) {
        const person = pending.get(id);
        if (person && person.email !== email) {
          results.push({ id, status: "changed" });
          continue;
        }
        if (person && !email) {
          results.push({ id, status: "missing_email" });
          continue;
        }
        // Each selection commits independently. Retrying after a lost answer
        // can acknowledge the login but never copies or replaces its link.
        try {
          if (person && email) {
            const added = await service.add(
              actorId,
              { ...assignment, name: person.name, email },
              destination,
              id,
              siteId,
            );
            if ("link" in added) {
              results.push({
                id,
                status: "invited",
                link: added.link,
                emailing: added.emailing ?? null,
              });
              continue;
            }
            if (added.error !== "not_found") {
              results.push({ id, status: "failed" });
              continue;
            }
          }
          const previous = await pool.query<{ roles: Role[] }>(
            `SELECT m.roles FROM import_person i
             JOIN login l ON l.person_id = i.id AND l.email = $3 AND l.deleted_at IS NULL
             JOIN person p ON p.id = i.id AND p.deleted_at IS NULL AND p.access_ended_at IS NULL
             JOIN site_member m ON m.person_id = i.id::text AND m.site_id = $4 AND m.deleted_at IS NULL
             WHERE i.id = $1 AND i.site_id = $2 AND i.deleted_at IS NULL`,
            [id, siteId, email, destination],
          );
          const prior = previous.rows[0];
          results.push({
            id,
            status: !prior
              ? "not_found"
              : sameRoles(prior.roles, roles)
                ? "already_invited"
                : "changed",
          });
        } catch {
          results.push({ id, status: "failed" });
        }
      }
      return { results };
    },

    async list(actorId, siteId, includeImported) {
      const actor = await personRoles(pool, actorId);
      if (!managesAnyone(actor)) return NOT_ALLOWED;
      const site = await pool.query(
        `SELECT 1 FROM site s WHERE s.id = $2::uuid AND ${siteVisibleTo("$1")}`,
        [actorId, siteId],
      );
      if (!site.rowCount) return NOT_FOUND;
      if (!mayManagePeople(heldAt(actor, siteId))) return NOT_ALLOWED;
      const res = await pool.query<
        PersonRecord & { site_roles: string[] | null }
      >(
        `SELECT * FROM (${PEOPLE}) people
         LEFT JOIN LATERAL (
           SELECT m.roles AS site_roles FROM site_member m
           WHERE m.site_id = $2::uuid AND m.person_id = people.id::text
             AND m.deleted_at IS NULL) member ON true
         WHERE cardinality(member.site_roles) > 0 OR people.company_role IS NOT NULL
            OR people.guest_site_id = $2::uuid`,
        [actorId, siteId],
      );
      const targets = await rolesOf(
        pool,
        res.rows.map((r) => r.id),
      );
      const people = res.rows.map((record) => {
        const target = targets.get(record.id);
        return {
          ...rowFields(
            record,
            actorId,
            target !== undefined && mayActOn(actor, target),
          ),
          roles: (record.site_roles ?? []).filter(isRole),
        };
      });
      return {
        people: people.sort(byName),
        ...(includeImported
          ? { not_invited: await notInvitedAt(pool, siteId) }
          : {}),
        may_give_company_role: mayGiveCompanyRole(heldAt(actor, null)),
        sign_in_sites: await signInSites(pool, actorId),
      };
    },

    detail(actorId, personId) {
      return readDetail(pool, actorId, personId);
    },

    async add(
      actorId,
      request,
      selectedSite,
      importedPersonId,
      importSiteId = selectedSite,
    ) {
      const actor = await personRoles(pool, actorId);
      if (!managesAnyone(actor)) return NOT_ALLOWED;
      const problem = addPersonProblem(
        request,
        await signInSites(pool, actorId),
      );
      if (problem) return { error: "invalid", ...problem };
      if (request.company_role && !mayGiveCompanyRole(heldAt(actor, null)))
        return NOT_ALLOWED;
      const siteIds = request.sites.map((s) => s.site_id);
      const visible = await pool.query<{ id: string }>(
        `SELECT s.id FROM site s WHERE s.id = ANY($2::uuid[]) AND ${siteVisibleTo("$1")}`,
        [actorId, siteIds],
      );
      if (
        visible.rowCount !== siteIds.length ||
        !siteIds.every((site) => mayManagePeople(heldAt(actor, site)))
      )
        return NOT_ALLOWED;

      const email = normaliseEmail(request.email);
      const personId = importedPersonId ?? randomUUID();
      const added = await withActor(
        pool,
        actorId,
        async (
          tx,
        ): Promise<{ holderId: string } | Issued | { error: PeopleError }> => {
          const org = await tx.client.query<{ organisation_id: string }>(
            "SELECT organisation_id FROM person WHERE id = $1",
            [actorId],
          );
          const organisationId = org.rows[0]?.organisation_id;
          if (!organisationId)
            throw new Error(`person ${actorId} has no organisation`);
          const holderId = await lockEmailOwner(
            tx.client,
            organisationId,
            email,
          );
          if (importedPersonId !== undefined) {
            if (
              request.company_role ||
              siteIds.length !== 1 ||
              siteIds[0] !== selectedSite ||
              !selectedSite ||
              !importSiteId ||
              !(await mayInvite(tx.client, actorId, importSiteId, selectedSite))
            )
              return { error: NOT_ALLOWED };
            if (holderId !== importedPersonId) return { error: NOT_FOUND };
            const pending = await tx.client.query(
              `SELECT i.id FROM import_person i JOIN person p ON p.id = i.id
               WHERE i.id = $1 AND i.site_id = $2 AND i.email = $3 AND i.deleted_at IS NULL
                 AND p.deleted_at IS NULL AND p.access_ended_at IS NULL
                 AND NOT EXISTS (SELECT 1 FROM login WHERE person_id = i.id)
               FOR UPDATE OF i`,
              [personId, importSiteId, email],
            );
            if (!pending.rowCount) return { error: NOT_FOUND };
          } else if (holderId) return { holderId };
          await actOnPeople(tx, actor, request.company_role ? null : siteIds);
          const refused = await requesterSitesProblem(
            tx,
            request.sites
              .filter((s) => s.roles.includes("Requester"))
              .map((s) => s.site_id),
          );
          if (refused) return { error: refused };
          if (importedPersonId === undefined)
            await createRecord(tx, "person", {
              id: personId,
              organisation_id: organisationId,
              name: request.name.trim(),
              company_role: request.company_role,
            });
          const { fields, link } = newLink("invite");
          const login = await createRecord(tx, "login", {
            organisation_id: organisationId,
            person_id: personId,
            email,
            ...fields,
          });
          for (const site of request.sites)
            await createRecord(tx, "site_member", {
              site_id: site.site_id,
              person_id: personId,
              roles: site.roles,
            });
          if (importedPersonId !== undefined) {
            // labour_rate requires membership and takes effect on the site's day.
            await tx.client.query(
              `INSERT INTO labour_rate (site_id, kind, person_id, rate, effective_from)
               SELECT i.site_id, 'person', i.id, i.rate, (clock_timestamp() AT TIME ZONE s.time_zone)::date
               FROM import_person i JOIN site s ON s.id = i.site_id
               WHERE i.id = $1 AND i.rate IS NOT NULL AND i.site_id = $2`,
              [personId, selectedSite],
            );
            await updateRecord(tx, "import_person", personId, {
              email: null,
              ...(importSiteId === selectedSite ? { rate: null } : {}),
            });
          }
          if (request.company_role === "Storekeeper") {
            const orgSites = await tx.client.query<{ id: string }>(
              "SELECT id FROM site WHERE organisation_id = $1 AND deleted_at IS NULL",
              [organisationId],
            );
            await refreshSitePartReadiness(
              tx,
              orgSites.rows.map((s) => s.id),
            );
          } else {
            const storekeeperSites = request.sites
              .filter((s) => s.roles.includes("Storekeeper"))
              .map((s) => s.site_id);
            if (storekeeperSites.length)
              await refreshSitePartReadiness(tx, storekeeperSites);
          }
          return emailLink(tx, {
            personId,
            loginId: login.id,
            address: email,
            link,
            sites: await linkMailSites(
              tx.client,
              actorId,
              actor,
              request.company_role ? null : siteIds,
              selectedSite,
              siteIds,
            ),
          });
        },
      );
      if ("error" in added) return added.error;
      if ("holderId" in added) return taken(actorId, added.holderId);
      return withLink(actorId, personId, added);
    },

    async issueLink(actorId, personId, selectedSite) {
      const link = await withActor(
        pool,
        actorId,
        async (tx): Promise<Issued | PeopleError> => {
          await lockPerson(tx, personId);
          const record = await guard(tx.client, actorId, personId);
          if ("error" in record) return record;
          const actor = await personRoles(tx.client, actorId);
          const sites = await targetSites(tx.client, personId);
          await actOnPeople(tx, actor, sites);
          if (record.access_ended_at) return { error: "access_ended" };
          // A person with a password gets a reset link; one without keeps
          // their current link's kind (invite from adding, reset from giving
          // access back), as does an invitation whose link a restore dropped.
          const invited = await settleOff(tx.client, "invitation", personId);
          const kind = record.has_password
            ? "reset"
            : (record.link_kind ?? (invited ? "invite" : "reset"));
          const { fields, link } = newLink(kind);
          await updateRecord(tx, "login", record.login_id, fields);
          return emailLink(tx, {
            personId,
            loginId: record.login_id,
            address: record.email,
            link,
            sites: await linkMailSites(
              tx.client,
              actorId,
              actor,
              sites,
              selectedSite,
            ),
          });
        },
      );
      return withLink(actorId, personId, link);
    },

    async endAccess(actorId, personId) {
      const done = await withActor(
        pool,
        actorId,
        async (tx): Promise<PeopleError | null> => {
          await lockSiteKeys(tx, personId);
          await lockPerson(tx, personId);
          // Ending a company-level Admin and a role change both decide
          // whether another one remains.
          await lockOrganisation(tx, personId);
          const record = await guard(tx.client, actorId, personId);
          if ("error" in record) return record;
          await actOnPeople(
            tx,
            await personRoles(tx.client, actorId),
            await targetSites(tx.client, personId),
          );
          if (personId === actorId) return NOT_ALLOWED;
          if (record.access_ended_at) return null;
          const generation = await tx.client.query<{ n: number }>(
            "SELECT access_generation AS n FROM person WHERE id = $1",
            [personId],
          );
          await updateRecord(tx, "person", personId, {
            access_ended_at: new Date(),
            access_ended_by: actorId,
            access_generation: (generation.rows[0]?.n ?? 0) + 1,
          });
          await pauseRulesWithoutAuthor(tx, personId);
          await endOpenSessions(tx, personId, "access_ended");
          if (record.link_kind)
            await updateRecord(tx, "login", record.login_id, NO_LINK);
          if (companyRole(record) === "Storekeeper") {
            const orgSites = await tx.client.query<{ id: string }>(
              `SELECT s.id FROM site s JOIN person p ON p.organisation_id = s.organisation_id
               WHERE p.id = $1 AND s.deleted_at IS NULL`,
              [personId],
            );
            await refreshSitePartReadiness(
              tx,
              orgSites.rows.map((s) => s.id),
            );
          } else {
            const skSites = await tx.client.query<{ site_id: string }>(
              `SELECT site_id FROM site_member
               WHERE person_id = $1 AND deleted_at IS NULL AND 'Storekeeper' = ANY(roles)`,
              [personId],
            );
            if (skSites.rows.length)
              await refreshSitePartReadiness(
                tx,
                skSites.rows.map((s) => s.site_id),
              );
          }
          return null;
        },
      );
      return done ?? readDetail(pool, actorId, personId);
    },

    async unlock(actorId, personId) {
      const done = await withActor(
        pool,
        actorId,
        async (tx): Promise<PeopleError | null> => {
          await lockPerson(tx, personId);
          const record = await guard(tx.client, actorId, personId);
          if ("error" in record) return record;
          await actOnPeople(
            tx,
            await personRoles(tx.client, actorId),
            await targetSites(tx.client, personId),
          );
          const cleared = await lockEmailAndGetClearFields(
            tx.client,
            record.login_id,
            "unlock",
          );
          if (cleared)
            await updateRecord(tx, "login", record.login_id, cleared);
          return null;
        },
      );
      return done ?? readDetail(pool, actorId, personId);
    },

    async restore(actorId, personId, endsOn, selectedSite) {
      if (endsOn !== undefined && !isDay(endsOn))
        return { error: "bad_request" };
      const link = await withActor(
        pool,
        actorId,
        async (tx): Promise<Issued | PeopleError> => {
          await lockPerson(tx, personId);
          const record = await guard(tx.client, actorId, personId);
          if ("error" in record) return record;
          const actor = await personRoles(tx.client, actorId);
          const sites = await targetSites(tx.client, personId);
          await actOnPeople(tx, actor, sites);
          if (!record.access_ended_at) return { error: "not_ended" };
          if (record.guest_site_id && record.guest_ends_on) {
            // A guest comes back with an end date still ahead (#176).
            const site = await tx.client.query<{ time_zone: string }>(
              "SELECT time_zone FROM site WHERE id = $1",
              [record.guest_site_id],
            );
            const today = siteToday(
              new Date(),
              site.rows[0]?.time_zone ?? "UTC",
            );
            const ends = endsOn ?? record.guest_ends_on;
            if (ends < today) return { error: "guest_end_date_passed" };
            await tx.client.query(
              `UPDATE site_guest SET ends_on = $2, ended_reason = NULL
               WHERE person_id = $1`,
              [personId, ends],
            );
          }
          await updateRecord(tx, "person", personId, {
            access_ended_at: null,
            access_ended_by: null,
          });
          if (companyRole(record) === "Storekeeper") {
            const orgSites = await tx.client.query<{ id: string }>(
              `SELECT s.id FROM site s JOIN person p ON p.organisation_id = s.organisation_id
               WHERE p.id = $1 AND s.deleted_at IS NULL`,
              [personId],
            );
            await refreshSitePartReadiness(
              tx,
              orgSites.rows.map((s) => s.id),
            );
          } else {
            const skSites = await tx.client.query<{ site_id: string }>(
              `SELECT site_id FROM site_member
               WHERE person_id = $1 AND deleted_at IS NULL AND 'Storekeeper' = ANY(roles)`,
              [personId],
            );
            if (skSites.rows.length)
              await refreshSitePartReadiness(
                tx,
                skSites.rows.map((s) => s.site_id),
              );
          }
          await settleOff(tx.client, "invitation", personId);
          const { fields, link } = newLink("reset");
          await updateRecord(tx, "login", record.login_id, {
            password_hash: null,
            ...fields,
          });
          return emailLink(tx, {
            personId,
            loginId: record.login_id,
            address: record.email,
            link,
            sites: await linkMailSites(
              tx.client,
              actorId,
              actor,
              sites,
              selectedSite,
            ),
          });
        },
      );
      return withLink(actorId, personId, link);
    },

    async changeRoles(actorId, personId, change) {
      const done = await withActor(
        pool,
        actorId,
        async (tx): Promise<PeopleError | null> => {
          // Site sign-in shutdown locks the site before any person. Keep
          // that order here and report validation in changeSiteRoles.
          let requesterProblem: PeopleError | null = null;
          if (change.scope === "site") {
            if (change.roles.includes("Requester")) {
              requesterProblem = await requesterSitesProblem(tx, [
                change.site_id,
              ]);
            } else {
              // A new membership, or a rule paused for its author's sake,
              // also locks its site via the foreign key.
              await tx.client.query(
                "SELECT 1 FROM site WHERE id = $1 FOR KEY SHARE",
                [change.site_id],
              );
            }
          } else await lockSiteKeys(tx, personId);
          await lockPerson(tx, personId);
          if (change.scope === "company") await lockOrganisation(tx, personId);
          const access = await readPersonAccess(tx.client, actorId, personId);
          if ("error" in access) return access;
          const { actor, record } = access;
          if (record.login_kind === "guest") return NOT_ALLOWED;
          const sites = await sitesOf(tx.client, actorId, actor, personId);
          if (!mayViewPerson(actor, companyRole(record), sites))
            return NOT_ALLOWED;
          await actOnPeople(
            tx,
            actor,
            change.scope === "company" ? null : [change.site_id],
          );
          return change.scope === "company"
            ? changeCompanyRole(tx, actor, record, change)
            : changeSiteRoles(
                tx,
                actorId,
                actor,
                record,
                change,
                requesterProblem,
              );
        },
      );
      if (done) return done;
      // The change stands even when it took the person out of the Admin's sight.
      const person = await readDetail(pool, actorId, personId);
      if (!("error" in person)) return { person };
      return person.error === "not_allowed" ? { person: null } : person;
    },

    async inviteGuest(actorId, siteId, request) {
      const site = await pool.query<{
        organisation_id: string;
        time_zone: string;
      }>(
        `SELECT s.organisation_id, s.time_zone FROM site s
         WHERE s.id = $2::uuid AND ${siteVisibleTo("$1")}`,
        [actorId, siteId],
      );
      const found = site.rows[0];
      const held = found ? await rolesAt(pool, actorId, siteId) : null;
      if (!found || !held || !mayDo(held, "readSiteRecords")) return NOT_FOUND;
      if (!mayDo(held, "inviteContractorGuest")) return NOT_ALLOWED;
      const problem = inviteGuestProblem(
        request,
        siteToday(new Date(), found.time_zone),
      );
      if (problem) return { error: "invalid", ...problem };
      const email = normaliseEmail(request.email);
      const personId = randomUUID();
      const added = await withActor(
        pool,
        actorId,
        async (tx): Promise<{ holderId: string } | Issued> => {
          const holderId = await lockEmailOwner(
            tx.client,
            found.organisation_id,
            email,
          );
          if (holderId) return { holderId };
          await actAs(tx, held, "inviteContractorGuest");
          await createRecord(tx, "person", {
            id: personId,
            organisation_id: found.organisation_id,
            name: request.name.trim(),
          });
          const { fields, link } = newLink("invite");
          const login = await createRecord(tx, "login", {
            organisation_id: found.organisation_id,
            person_id: personId,
            email,
            kind: "guest",
            ...fields,
          });
          await createRecord(tx, "site_guest", {
            site_id: siteId,
            person_id: personId,
            ends_on: request.ends_on,
          });
          // The site inviting them is the only one a guest belongs to.
          return emailLink(tx, {
            personId,
            loginId: login.id,
            address: email,
            link,
            sites: [siteId],
          });
        },
      );
      if ("holderId" in added) {
        // One email, one person: a guest of this site is offered to assign;
        // anyone else is named to no one but an Admin, on People.
        const guest = await pool.query(
          `${GUEST_ROWS} WHERE g.site_id = $1 AND p.id = $2`,
          [siteId, added.holderId],
        );
        return guest.rows[0]
          ? { error: "email_taken", guest: siteGuestOf(guest.rows[0]) }
          : { error: "email_taken" };
      }
      const made = await pool.query(`${GUEST_ROWS} WHERE p.id = $1`, [
        personId,
      ]);
      return { guest: siteGuestOf(made.rows[0]), ...added };
    },

    async siteGuests(actorId, siteId) {
      const site = await pool.query(
        `SELECT 1 FROM site s WHERE s.id = $2::uuid AND ${siteVisibleTo("$1")}`,
        [actorId, siteId],
      );
      const held = site.rowCount ? await rolesAt(pool, actorId, siteId) : null;
      if (!held || !mayDo(held, "readSiteRecords")) return NOT_FOUND;
      if (
        !mayDo(held, [
          "inviteContractorGuest",
          "planWorkOrders",
          "managePeople",
        ])
      )
        return NOT_ALLOWED;
      const res = await pool.query(
        `${GUEST_ROWS} WHERE g.site_id = $1 ORDER BY p.name, p.id`,
        [siteId],
      );
      return { guests: res.rows.map(siteGuestOf) };
    },

    async linkInfo(token) {
      const holder = await linkHolder(pool, token);
      if (!holder) return { state: "used_or_unknown" };
      const organisation = { name: holder.organisation };
      if (holder.expired)
        return { state: "expired", kind: holder.kind, organisation };
      const site = await pool.query<{ name: string; roles: string[] }>(
        `SELECT s.name, m.roles FROM site_member m
         JOIN site s ON s.id = m.site_id
         WHERE m.person_id = $1 AND m.deleted_at IS NULL
           AND s.deleted_at IS NULL AND cardinality(m.roles) > 0
         ORDER BY s.code LIMIT 1`,
        [holder.person_id],
      );
      const first = site.rows[0];
      return {
        state: "ok",
        kind: holder.kind,
        organisation,
        person: { name: holder.name, email: holder.email },
        added_by: holder.added_by,
        first_site: first
          ? { name: first.name, roles: first.roles.filter(isRole) }
          : null,
      };
    },

    async useLink(token, password, client, deviceId, name) {
      const badName = name === undefined ? null : nameProblem(name);
      if (badName)
        return {
          ok: false,
          error: { error: "invalid", field: "name", problem: badName },
        };
      const problem = newPasswordProblem(password);
      if (problem)
        return {
          ok: false,
          error: { error: "invalid", field: "password", problem },
        };
      const found = await linkHolder(pool, token);
      if (!found) return { ok: false, error: { error: "link_unusable" } };
      if (found.expired) return { ok: false, error: { error: "expired" } };
      const passwordHash = await hashPassword(password);
      const used = await withActor(
        pool,
        found.person_id,
        async (tx): Promise<string | LinkError> => {
          await lockPerson(tx, found.person_id);
          const holder = await linkHolder(tx.client, token);
          if (holder?.person_id !== found.person_id)
            return { error: "link_unusable" };
          if (holder.expired) return { error: "expired" };
          await updateRecord(tx, "login", holder.login_id, {
            password_hash: passwordHash,
            ...NO_LINK,
            ...(await lockEmailAndGetClearFields(
              tx.client,
              holder.login_id,
              "new_password",
            )),
          });
          await settleOff(tx.client, "password", found.person_id);
          const newName = name?.trim();
          if (newName && newName !== holder.name)
            await updateRecord(tx, "person", found.person_id, {
              name: newName,
            });
          await endOpenSessions(tx, found.person_id, "signed_out");
          return openSession(
            tx,
            found.organisation_id,
            found.person_id,
            client,
            deviceId,
          );
        },
      );
      if (typeof used !== "string") return { ok: false, error: used };
      return {
        ok: true,
        token: used,
        view: await auth.view(found.person_id, client),
      };
    },
  };
  return service;
}
