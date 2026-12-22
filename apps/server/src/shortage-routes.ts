import type { RouteGate } from "./route-gate.ts";
import type { ShortagesService } from "./shortages.ts";

export function mountShortageRoutes(
  gate: RouteGate,
  shortages: ShortagesService,
) {
  gate.get("/api/sites/:siteId/monitor/shortages", async (c, auth) => {
    c.header("Cache-Control", "no-store");
    const result = await shortages.read(auth.actor, auth.siteId);
    if (!("error" in result)) return c.json(result);
    return c.json(result, result.error === "not_found" ? 404 : 403);
  });
}
