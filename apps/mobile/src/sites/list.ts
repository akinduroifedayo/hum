import {
  can,
  type SessionView,
  type SiteInput,
  type SitesView,
} from "@hum/session";
import type { Connection } from "../shell/sync.ts";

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

/**
 * Where the Sites list's own request to the server stands: not answered yet,
 * answered with the list, not reached, or answered with an error.
 */
export type Reach = "asking" | "answered" | "unreachable" | "failed";

/** How often the Sites list asks again while the server can't be reached. */
export const RETRY_MS = 5_000;

export interface SitesStatus {
  /** Sites may change: New site (once the list is in) and the form's Save. */
  connected: boolean;
  /** The note over the saved list, if any. */
  notice: "no-connection" | "load-error" | null;
}

/**
 * Before its first answer the screen trusts the shell's connection; after
 * that, its own last answer.
 */
export function sitesStatus(reach: Reach, connection: Connection): SitesStatus {
  const connected =
    reach === "answered" ||
    reach === "failed" ||
    (reach === "asking" && connection === "online");
  return {
    connected,
    notice: !connected
      ? "no-connection"
      : reach === "failed"
        ? "load-error"
        : null,
  };
}
