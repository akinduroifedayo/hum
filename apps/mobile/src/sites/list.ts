import type { SessionView, SiteInput, SitesView } from "@hum/session";

/** One row of Manage › Sites. */
export interface SiteRow extends SiteInput {
  id: string;
  current: boolean;
  /** Tapping the row opens Edit site. */
  mayEdit: boolean;
}

export interface SitesList {
  rows: SiteRow[];
  /** `New site` shows: a company-level Admin (Foundation rule 7). */
  mayCreate: boolean;
  /** `New site` takes a press: sites change only with a connection (Foundation rule 6). */
  createEnabled: boolean;
}

/**
 * Manage › Sites: the person's own sites. Online it is `GET /api/sites`'s
 * answer; until that comes, or with no connection, it is the session saved on
 * the phone, where any held Admin role may edit and a company-level Admin may
 * create (the server's own rules, `mayEditSite` and `mayCreateSite`).
 */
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
          mayEdit: site.roles.includes("Admin"),
        }));
  return {
    rows,
    mayCreate: online ? online.may_create : view.company_role === "Admin",
    createEnabled: connected && online !== null,
  };
}
