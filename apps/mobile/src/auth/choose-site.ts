import { roleShownAt, sessionFromView } from "@hum/session";
import type { Profile } from "./profile.ts";

export interface SiteChoice {
  code: string;
  name: string;
  role: string;
  lastOpened: boolean;
}

export function siteChoices(profile: Profile): SiteChoice[] {
  const session = sessionFromView(profile.view);
  if (!session) return [];
  return session.sites.map((site) => ({
    code: site.code,
    name: site.name,
    role: roleShownAt(session, site.code) ?? "",
    lastOpened: site.code === profile.siteCode,
  }));
}
