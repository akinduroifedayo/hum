import { currentSite, type Session } from "@hum/session";
import type { SiteHome, SiteHomeScope } from "@hum/session/site-home";
import type { HomeVisit } from "./useHome.ts";

/** Changes with anything that decides which site figures and purchases a person may see. */
export const siteVisitKey = (session: Session, personId: string): string =>
  JSON.stringify([
    personId,
    currentSite(session).id,
    [...(session.rolesAt[session.currentSiteCode] ?? [])].sort(),
    session.companyRole,
    Boolean(session.guest),
  ]);

/**
 * Opens the site's figures with the breakdown this visit left open under the
 * same key, and keeps the visit up to date until the returned function is called.
 */
export function startSiteVisit({
  store,
  scope,
  key,
  visit,
}: {
  store: Pick<SiteHome, "open" | "state" | "subscribe">;
  scope: SiteHomeScope | null;
  key: string;
  visit: Pick<HomeVisit, "breakdown">;
}): () => void {
  const left = visit.breakdown;
  const stop = store.subscribe(() => {
    const { breakdown } = store.state();
    visit.breakdown = breakdown && { scope: key, measure: breakdown.measure };
  });
  void store.open(scope, left?.scope === key ? left.measure : null);
  return () => {
    stop();
    void store.open(null);
  };
}
