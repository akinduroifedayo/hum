import { type ActorTx, setAuditContext } from "@hum/db";
import {
  type Action,
  can,
  GUEST_WORK_ACTIONS,
  isRole,
  type Role,
  roles,
  stopGrantCounts,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";

/**
 * The roles a person holds at one site, and their company-level role. A
 * contractor guest holds no role (Assets rule 8); `guest` is set only by
 * `rolesOnWorkOrder` for a guest assigned to that one work order (#176).
 */
export interface HeldRoles {
  company: Role | null;
  site: readonly Role[];
  guest?: true;
  /** Their own grant to record a stop here without a work order (#1734). */
  stops?: true;
}

/** Older phones have no access stamp. Use this device's session history. */
export async function queuedBeforeAccessEnded(
  tx: ActorTx,
  who: { person_id: string; device_id: string },
  change: { access?: number },
  author: { access_generation: number },
): Promise<boolean> {
  if (change.access !== undefined)
    return change.access !== author.access_generation;
  const ended = await tx.client.query(
    `SELECT 1 FROM auth_session
     WHERE person_id = $1 AND device_id = $2 AND ended_reason = 'access_ended'
     LIMIT 1`,
    [who.person_id, who.device_id],
  );
  return ended.rows.length > 0;
}

export async function accessEndedAt(
  tx: ActorTx,
  who: { person_id: string },
  now = Date.now,
): Promise<Date> {
  const ended = await tx.client.query<{ at: Date | null }>(
    `SELECT (after_value ->> 'access_ended_at')::timestamptz AS at
     FROM audit_entry
     WHERE table_name = 'person' AND record_id = $1::uuid
       AND after_value ->> 'access_ended_at' IS NOT NULL
       AND before_value ->> 'access_ended_at' IS NULL
     ORDER BY id DESC LIMIT 1`,
    [who.person_id],
  );
  return ended.rows[0]?.at ?? new Date(now());
}

/** The actor that ends a guest's access on their end date or last Close. */
export const GUEST_ACCESS_ACTOR = "system:guest-access";

/**
 * SQL: the work order `w` lists `person` as a guest whose access stands, or
 * whose accepted late entry Hum is writing now (`hum_guest_on_work`, #177).
 */
export function guestAssigned(w: string, person: string): string {
  return `(${w}.undone_at IS NULL AND ${w}.assignee_ids ? (${person})::text AND hum_guest_on_work(${w}.site_id, (${person})::text))`;
}

/**
 * SQL: `person` may reach work order `w` at site `s`: as a reader of the site,
 * or as a guest on it. Undoing its import takes a work order away from everyone.
 */
export function workOrderVisibleTo(person: string, w = "w"): string {
  // i18n-ignore: SQL syntax
  return `(${w}.undone_at IS NULL AND ((${siteVisibleTo(person)}) OR ${guestAssigned(w, person)}))`;
}

/**
 * SQL: the work order a stop on row `d` names, or null when this reader can
 * open none (#1734). Every answer that shows a stop reads its work order
 * through this, so a hidden one is never named. A site's readers open every
 * work order there except one that undoing its import took away; a rule that
 * hides more work orders from a reader belongs here.
 */
export function openStopOrder(d: string): string {
  // i18n-ignore: SQL syntax
  return `(SELECT sw.id FROM work_order sw WHERE sw.id = ${d}.work_order_id
    AND sw.undone_at IS NULL AND sw.deleted_at IS NULL)`;
}

/**
 * The roles a person acts with on one work order: their roles at its site,
 * or for a guest assigned to it whose access stands, the guest's grant.
 */
export async function rolesOnWorkOrder(
  db: Pool | PoolClient,
  personId: string,
  order: { id: string; site_id: string },
): Promise<HeldRoles> {
  const res = await db.query<{ guest: boolean }>(
    `SELECT ${guestAssigned("w", "$1")} AS guest FROM work_order w WHERE w.id = $2`,
    [personId, order.id],
  );
  if (res.rows[0]?.guest) return { company: null, site: [], guest: true };
  return rolesAt(db, personId, order.site_id);
}

/**
 * A person's roles as recorded: their company role and, by site id, every
 * site where they have at least one role. An ended person keeps theirs for a
 * restore (Foundation rule 10) but holds none of them.
 */
export interface PersonRoles {
  company: Role | null;
  sites: ReadonlyMap<string, readonly Role[]>;
  /** The sites where they may record a stop without a work order (#1734). */
  stopSites: ReadonlySet<string>;
  ended: boolean;
  /** A contractor guest's one site (#176); they hold no role there. */
  guestSite: string | null;
}

export function siteVisibleTo(person: string): string {
  return `s.deleted_at IS NULL
    AND s.organisation_id = (SELECT organisation_id FROM person WHERE id = ${person}::uuid)
    AND (EXISTS (SELECT 1 FROM person WHERE id = ${person}::uuid AND company_role IS NOT NULL)
         OR EXISTS (SELECT 1 FROM site_member m WHERE m.site_id = s.id
                    AND m.person_id = (${person}::uuid)::text AND m.deleted_at IS NULL))`;
}

/** Recorded roles for each of `personIds` found and not removed. */
export async function rolesOf(
  db: Pool | PoolClient,
  personIds: readonly string[],
): Promise<Map<string, PersonRoles>> {
  const res = await db.query<{
    id: string;
    company_role: string | null;
    ended: boolean;
    site_roles: Array<{ site_id: string; roles: string[] }>;
    guest_site: string | null;
    stop_sites: string[];
  }>(
    `SELECT p.id, p.company_role, p.access_ended_at IS NOT NULL AS ended,
            (SELECT g.site_id FROM site_guest g WHERE g.person_id = p.id) AS guest_site,
            ARRAY(SELECT m.site_id::text FROM site_member m
                  WHERE m.person_id = p.id::text AND m.deleted_at IS NULL
                    AND m.may_record_stops) AS stop_sites,
            coalesce((SELECT json_agg(json_build_object('site_id', m.site_id, 'roles', m.roles))
                      FROM site_member m JOIN site s ON s.id = m.site_id
                      WHERE m.person_id = p.id::text AND m.deleted_at IS NULL
                        AND s.deleted_at IS NULL AND cardinality(m.roles) > 0),
                     '[]') AS site_roles
     FROM person p
     WHERE p.id = ANY($1::uuid[]) AND p.deleted_at IS NULL`,
    [personIds],
  );
  return new Map(
    res.rows.map((p) => [
      p.id,
      {
        company:
          p.company_role && isRole(p.company_role) ? p.company_role : null,
        sites: new Map(
          p.site_roles.map((m) => [m.site_id, m.roles.filter(isRole)]),
        ),
        stopSites: new Set(p.stop_sites),
        ended: p.ended,
        guestSite: p.guest_site,
      },
    ]),
  );
}

const NO_ROLES: PersonRoles = {
  company: null,
  sites: new Map(),
  stopSites: new Set(),
  ended: true,
  guestSite: null,
};

export async function personRoles(
  db: Pool | PoolClient,
  personId: string,
): Promise<PersonRoles> {
  return (await rolesOf(db, [personId])).get(personId) ?? NO_ROLES;
}

/** The roles a person holds at a site (`null`: the company level alone). */
export function heldAt(person: PersonRoles, siteId: string | null): HeldRoles {
  if (person.ended) return { company: null, site: [] };
  return {
    company: person.company,
    site: (siteId && person.sites.get(siteId)) || [],
    ...(siteId && person.stopSites.has(siteId) && { stops: true as const }),
  };
}

export async function rolesAt(
  db: Pool | PoolClient,
  personId: string,
  siteId: string | null,
): Promise<HeldRoles> {
  return heldAt(await personRoles(db, personId), siteId);
}

/**
 * Keeps a person's access and roles as they are until this transaction ends or
 * rolls back to an earlier savepoint. A change being saved is waited for: each
 * one takes `lockPerson` first.
 */
export async function holdRoles(
  client: PoolClient,
  personId: string,
): Promise<void> {
  await client.query("SELECT 1 FROM person WHERE id = $1::uuid FOR SHARE", [
    personId,
  ]);
}

export function heldList(held: HeldRoles): Role[] {
  const all = held.company ? [...held.site, held.company] : [...held.site];
  return [...new Set(all)];
}

export function mayCreateSite(held: HeldRoles): boolean {
  return held.company !== null && can(held.company, "editSites");
}

/** Whether any role the person holds at the site allows `action`, or any one of a list. */
export function mayDo(
  held: HeldRoles,
  action: Action | readonly Action[],
): boolean {
  const actions = typeof action === "string" ? [action] : action;
  if (held.guest) return actions.some((a) => GUEST_WORK_ACTIONS.includes(a));
  if (
    actions.includes("recordStopWithoutWorkOrder") &&
    stopGrantCounts(heldList(held), held.stops)
  )
    return true;
  return heldList(held).some((role) => actions.some((a) => can(role, a)));
}

export function mayEditSite(held: HeldRoles): boolean {
  return mayDo(held, "editSites");
}

export function mayEditLocations(held: HeldRoles): boolean {
  return mayDo(held, "editAssetsAndLocations");
}

/** Add and edit assets: the same role table row as locations. */
export function mayEditAssets(held: HeldRoles): boolean {
  return mayDo(held, "editAssetsAndLocations");
}

/** A company-level Manager or Admin; the same role held at a site never counts (Foundation rule 12). */
export function mayEditAssetTypes(held: HeldRoles): boolean {
  return held.company !== null && can(held.company, "editAssetTypes");
}

/**
 * Starts, sees and downloads full exports (Import, export and restore rule
 * 30): a company-level Admin, since the file holds every site. The only place
 * that decides it, asked again while one is built, sent and emailed.
 */
export function mayMakeFullExport(held: HeldRoles): boolean {
  return held.company !== null && can(held.company, "makeFullExport");
}

/** Add people at the site and see its people list. */
export function mayManagePeople(held: HeldRoles): boolean {
  return heldList(held).some((role) => can(role, "managePeople"));
}

/** Give a company-level role: a company-level Admin. */
export function mayGiveCompanyRole(held: HeldRoles): boolean {
  return held.company !== null && can(held.company, "managePeople");
}

/** Manages people somewhere, so the people routes answer more than 403. */
export function managesAnyone(actor: PersonRoles): boolean {
  return [null, ...actor.sites.keys()].some((site) =>
    mayManagePeople(heldAt(actor, site)),
  );
}

/** Company roles apply at every site, including any site the actor administers. */
export function mayViewPerson(
  actor: PersonRoles,
  companyRole: Role | null,
  visibleSites: readonly { id: string }[],
): boolean {
  if (mayGiveCompanyRole(heldAt(actor, null))) return true;
  if (companyRole !== null) return managesAnyone(actor);
  return visibleSites.some(({ id }) => mayManagePeople(heldAt(actor, id)));
}

/**
 * Issuing links, ending access and restoring access require Admin at every
 * site where the target has a role. Targets with company roles or no roles
 * require a company-level Admin. Ending your own access is refused separately.
 */
export function mayActOn(actor: PersonRoles, target: PersonRoles): boolean {
  // A guest is acted on by an Admin of their site (#176).
  if (target.guestSite !== null)
    return mayManagePeople(heldAt(actor, target.guestSite));
  if (target.company !== null || target.sites.size === 0)
    return mayGiveCompanyRole(heldAt(actor, null));
  return [...target.sites.keys()].every((site) =>
    mayManagePeople(heldAt(actor, site)),
  );
}

/**
 * The role a person acts in for `action`: their most senior site role that
 * allows it, else their company role. Null when none does.
 */
export function actingRole(
  held: HeldRoles,
  action: Action,
): { role: Role; company: boolean } | null {
  // A grant of the person's own has no role behind it but the one that lets
  // them read the site (#1734).
  const own = action === "recordStopWithoutWorkOrder";
  if (own && !mayDo(held, action)) return null;
  const needed = own ? "readSiteRecords" : action;
  const site = held.site
    .filter((r) => can(r, needed))
    .sort((a, b) => roles.indexOf(b) - roles.indexOf(a))[0];
  if (site) return { role: site, company: false };
  if (held.company && can(held.company, needed))
    return { role: held.company, company: true };
  return null;
}

/** The roles each person held at a site at a moment, from the audit trail. Null when Hum holds no history for then. */
export async function rolesWhenMade(
  db: Pick<PoolClient, "query">,
  siteId: string,
  made: readonly { personId: string; at: Date }[],
): Promise<(HeldRoles | null)[]> {
  if (made.length === 0) return [];
  const result = await db.query<{
    known: boolean;
    company: string | null;
    site: string[] | null;
    guest: boolean;
  }>(
    `SELECT p.after_value IS NOT NULL AS known, p.after_value ->> 'company_role' AS company,
       (SELECT CASE WHEN e.after_value ->> 'deleted_at' IS NULL
                    THEN ARRAY(SELECT jsonb_array_elements_text(e.after_value -> 'roles'))
                    ELSE ARRAY[]::text[] END
        FROM site_member m JOIN audit_entry e
          ON e.table_name = 'site_member' AND e.record_id = m.id
        WHERE m.site_id = $1 AND m.person_id = who.id::text AND e.created_at <= who.at
        ORDER BY e.created_at DESC, e.id DESC LIMIT 1) AS site,
       EXISTS (SELECT 1 FROM site_guest g
        WHERE g.site_id = $1 AND g.person_id = who.id AND g.created_at <= who.at) AS guest
     FROM unnest($2::uuid[], $3::timestamptz[]) WITH ORDINALITY AS who(id, at, n)
     LEFT JOIN LATERAL (
       SELECT after_value FROM audit_entry
       WHERE table_name = 'person' AND record_id = who.id AND created_at <= who.at
       ORDER BY created_at DESC, id DESC LIMIT 1) p ON true
     ORDER BY who.n`,
    [siteId, made.map((m) => m.personId), made.map((m) => m.at)],
  );
  return result.rows.map((row) => {
    if (!row.known) return null;
    const company =
      row.company !== null && isRole(row.company) ? row.company : null;
    const site = row.site?.filter(isRole) ?? [];
    return {
      company,
      site,
      ...(row.guest && !company && site.length === 0
        ? { guest: true as const }
        : {}),
    };
  });
}

/**
 * Stamps the role used for audit display. Callers authorize with current
 * roles. With a list, the first row the roles allow.
 */
export async function actAs(
  tx: ActorTx,
  held: HeldRoles,
  action: Action | readonly Action[],
  device?: { siteId: string; madeAt: Date | null },
): Promise<void> {
  const earlier =
    device?.madeAt && device.madeAt.getTime() <= Date.now()
      ? (
          await rolesWhenMade(tx.client, device.siteId, [
            { personId: tx.actor, at: device.madeAt },
          ])
        )[0]
      : null;
  const acting = (roles: HeldRoles) => {
    for (const a of typeof action === "string" ? [action] : action) {
      const role = actingRole(roles, a);
      if (role) return role;
    }
    return null;
  };
  const role = (earlier && acting(earlier)) ?? acting(held);
  if (role) await setAuditContext(tx, { role });
}
