import { can, isRole, type Role } from "@hum/session";
import type { Pool, PoolClient } from "pg";

/**
 * Who may see, create and edit sites (Foundation rules 7 and 10). Every
 * site permission the server checks is decided here.
 */

/** The roles a person holds at one site. */
export interface HeldRoles {
  company: Role | null;
  site: readonly Role[];
}

/**
 * SQL that is true when site `s` is one of person `person`'s sites: every
 * live site of the organisation for a company-level role, otherwise the
 * sites they belong to.
 */
export function siteVisibleTo(person: string): string {
  return `s.deleted_at IS NULL
    AND s.organisation_id = (SELECT organisation_id FROM person WHERE id = ${person}::uuid)
    AND (EXISTS (SELECT 1 FROM person WHERE id = ${person}::uuid AND company_role IS NOT NULL)
         OR EXISTS (SELECT 1 FROM site_member m WHERE m.site_id = s.id
                    AND m.person_id = (${person}::uuid)::text AND m.deleted_at IS NULL))`;
}

/** The person's roles at `siteId`; null asks for the company-level role alone. */
export async function rolesAt(
  db: Pool | PoolClient,
  personId: string,
  _siteId: string | null,
): Promise<HeldRoles> {
  const res = await db.query<{ company_role: string | null }>(
    "SELECT company_role FROM person WHERE id = $1 AND deleted_at IS NULL",
    [personId],
  );
  const company = res.rows[0]?.company_role ?? null;
  // #67 fills `site` once per-site roles are stored.
  return { company: company && isRole(company) ? company : null, site: [] };
}

/** Roles combine (Foundation rule 10): the site's roles and the company role. */
export function heldList(held: HeldRoles): Role[] {
  const all = held.company ? [...held.site, held.company] : [...held.site];
  return [...new Set(all)];
}

/** Creating a site needs a company-level Admin (Foundation rule 7). */
export function mayCreateSite(held: HeldRoles): boolean {
  return held.company !== null && can(held.company, "editSites");
}

/** A site's own Admin, or a company-level one, may edit it. */
export function mayEditSite(held: HeldRoles): boolean {
  return heldList(held).some((role) => can(role, "editSites"));
}
