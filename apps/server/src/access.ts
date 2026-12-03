import { type Action, can, isRole, type Role } from "@hum/session";
import type { Pool, PoolClient } from "pg";

export interface HeldRoles {
  company: Role | null;
  site: readonly Role[];
}

export function siteVisibleTo(person: string): string {
  return `s.deleted_at IS NULL
    AND s.organisation_id = (SELECT organisation_id FROM person WHERE id = ${person}::uuid)
    AND (EXISTS (SELECT 1 FROM person WHERE id = ${person}::uuid AND company_role IS NOT NULL)
         OR EXISTS (SELECT 1 FROM site_member m WHERE m.site_id = s.id
                    AND m.person_id = (${person}::uuid)::text AND m.deleted_at IS NULL))`;
}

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

/** A company-level Manager or Admin; the same role held at a site never counts (Foundation rule 12). */
export function mayEditAssetTypes(held: HeldRoles): boolean {
  return held.company !== null && can(held.company, "editAssetTypes");
}
