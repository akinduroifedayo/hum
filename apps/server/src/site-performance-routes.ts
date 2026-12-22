import { isSiteMeasure } from "@hum/session/site-performance";
import type { RouteGate } from "./route-gate.ts";
import type { SitePerformanceService } from "./site-performance.ts";

export function mountSitePerformanceRoutes(
  gate: RouteGate,
  performance: SitePerformanceService,
) {
  gate.get("/api/sites/:siteId/performance", async (c, auth) => {
    c.header("Cache-Control", "no-store");
    const result = await performance.read(auth.actor, auth.siteId);
    return "error" in result ? c.json(result, 404) : c.json(result);
  });

  gate.get("/api/sites/:siteId/performance/:measure", async (c, auth) => {
    c.header("Cache-Control", "no-store");
    const measure = c.req.param("measure");
    if (!isSiteMeasure(measure)) return c.json({ error: "not_found" }, 404);
    const result = await performance.breakdown(
      auth.actor,
      auth.siteId,
      measure,
    );
    return "error" in result ? c.json(result, 404) : c.json(result);
  });
}
