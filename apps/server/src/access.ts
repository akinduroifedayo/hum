import { type Action, can, isRole, type Role } from "@hum/session";
import type { Pool, PoolClient } from "pg";

/** The roles a person holds at one site, and their company-level role. */
export interface HeldRoles {
  company: Role | null;
  site: readonly Role[];
}

/**
 * A person's roles as recorded: their company role and, by site id, every
 * site where they have at least one role. An ended person keeps theirs for a
 * restore (Foundation rule 10) but holds none of them.
 */
export interface PersonRoles {
  company: Role | null;
  sites: ReadonlyMap<string, readonly Role[]>;
  ended: boolean;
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
  }>(
    `SELECT p.id, p.company_role, p.access_ended_at IS NOT NULL AS ended,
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
        ended: p.ended,
      },
    ]),
  );
}

const NO_ROLES: PersonRoles = { company: null, sites: new Map(), ended: true };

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
  };
}

export async function rolesAt(
  db: Pool | PoolClient,
  personId: string,
  siteId: string | null,
): Promise<HeldRoles> {
  return heldAt(await personRoles(db, personId), siteId);
}

export function heldList(held: HeldRoles): Role[] {
  const all = held.company ? [...held.site, held.company] : [...held.site];
  return [...new Set(all)];
}

export function mayCreateSite(held: HeldRoles): boolean {
  return held.company !== null && can(held.company, "editSites");
}

/** Whether any role the person holds at the site allows `action`. */
export function mayDo(held: HeldRoles, action: Action): boolean {
  return heldList(held).some((role) => can(role, action));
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
  if (target.company !== null || target.sites.size === 0)
    return mayGiveCompanyRole(heldAt(actor, null));
  return [...target.sites.keys()].every((site) =>
    mayManagePeople(heldAt(actor, site)),
  );
}
