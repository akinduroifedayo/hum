import { type Action, can, type Role } from "./roles.ts";

export type ManageItem =
  | "Sites & locations"
  | "Locations"
  | "People & roles"
  | "Audit trail";

/**
 * The Manage group's rows for the roles held at a site, which combine
 * (Foundation rule 10); empty means no Manage group at all.
 */
export function manageGroup(held: readonly Role[]): ManageItem[] {
  const may = (action: Action) => held.some((role) => can(role, action));
  const items: ManageItem[] = [];
  if (may("editSites")) items.push("Sites & locations");
  else if (may("editAssetsAndLocations")) items.push("Locations");
  if (may("managePeople")) items.push("People & roles");
  if (may("exportAuditTrail")) items.push("Audit trail");
  return items;
}
