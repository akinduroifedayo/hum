import { sessionFromView } from "@hum/session";
import type { Profile } from "./profile.ts";

/** One row of `Choose a site`. */
export interface SiteChoice {
  code: string;
  name: string;
  /** The person's role there, as the shell shows it. */
  role: string;
  /** The site this phone last showed: obsidian tile and `Last opened`. */
  lastOpened: boolean;
}

/** The sites the person may open, in the session's order (only their own, Foundation rule 7). */
export function siteChoices(profile: Profile): SiteChoice[] {
  const session = sessionFromView(profile.view);
  if (!session) return [];
  return session.sites.map((site) => ({
    code: site.code,
    name: site.name,
    role: session.roleAt[site.code] ?? "",
    lastOpened: site.code === profile.siteCode,
  }));
}
