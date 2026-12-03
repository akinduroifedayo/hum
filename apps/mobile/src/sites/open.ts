import type { Connection } from "../shell/sync.ts";

export function mayOpenSite(
  site: { onDevice: boolean },
  connection: Connection,
): boolean {
  return site.onDevice || connection === "online";
}
