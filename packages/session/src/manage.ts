// DESIGN.md "Role-aware Manage group": what a role may manage at the current
// site, derived from the role table. test/manage.test.ts checks it against
// the DESIGN.md table for every role.

import { can, type Role } from "./roles.ts";

export type ManageItem =
  | "Sites & locations"
  | "Locations"
  | "People & roles"
  | "Audit trail";

/** The Manage group's rows for a role; empty means no Manage group at all. */
export function manageGroup(role: Role): ManageItem[] {
  const items: ManageItem[] = [];
  if (can(role, "editSites")) items.push("Sites & locations");
  else if (can(role, "editAssetsAndLocations")) items.push("Locations");
  if (can(role, "managePeople")) items.push("People & roles");
  if (can(role, "exportAuditTrail")) items.push("Audit trail");
  return items;
}
