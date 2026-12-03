import {
  can,
  type SessionView,
  type SiteInput,
  type SitesView,
} from "@hum/session";

export interface SiteRow extends SiteInput {
  id: string;
  current: boolean;
  mayEdit: boolean;
}

export interface SitesList {
  rows: SiteRow[];
  mayCreate: boolean;
  createEnabled: boolean;
}

export function sitesList(
  view: SessionView,
  currentCode: string,
  online: SitesView | null,
  connected: boolean,
): SitesList {
  const rows: SiteRow[] = online
    ? online.sites.map((site) => ({
        id: site.id,
        code: site.code,
        name: site.name,
        time_zone: site.time_zone,
        currency: site.currency,
        current: site.code === currentCode,
        mayEdit: site.may_edit,
      }))
    : view.sites
        .filter((site) => site.roles.length > 0)
        .map((site) => ({
          id: site.id,
          code: site.code,
          name: site.name,
          time_zone: site.time_zone,
          currency: site.currency,
          current: site.code === currentCode,
          mayEdit: site.roles.some((role) => can(role, "editSites")),
        }));
  return {
    rows,
    mayCreate: online
      ? online.may_create
      : view.company_role !== null && can(view.company_role, "editSites"),
    createEnabled: connected && online !== null,
  };
}
