import type { SessionView, SiteDetails } from "@hum/session";
import type { Connection } from "../shell/sync.ts";

export function mayOpenSite(
  site: { onDevice: boolean },
  connection: Connection,
): boolean {
  return site.onDevice || connection === "online";
}

/**
 * The saved session after the sites API answered `saved`, with the open site's
 * code following it, so editing the open site's code keeps it open until the
 * next session answer arrives.
 */
export function withSavedSite(
  view: SessionView,
  openCode: string,
  saved: SiteDetails,
): { view: SessionView; openCode: string } {
  const was = view.sites.find((site) => site.id === saved.id);
  if (!was) return { view, openCode };
  const { code, name, time_zone, currency } = saved;
  return {
    view: {
      ...view,
      sites: view.sites.map((site) =>
        site.id === saved.id
          ? { ...site, code, name, time_zone, currency }
          : site,
      ),
    },
    openCode: was.code === openCode ? code : openCode,
  };
}
