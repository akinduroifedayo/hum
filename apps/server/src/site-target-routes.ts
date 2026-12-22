import type { RouteGate } from "./route-gate.ts";
import type { SiteTargetsService } from "./site-targets.ts";

const STATUS = {
  not_found: 404,
  role_refused: 403,
  bad_request: 400,
} as const;

export function mountSiteTargetRoutes(
  gate: RouteGate,
  targets: SiteTargetsService,
) {
  gate.get("/api/sites/:siteId/metric-targets", async (c, auth) => {
    c.header("Cache-Control", "no-store");
    const result = await targets.read(auth.actor, auth.siteId);
    return "error" in result ? c.json(result, 404) : c.json(result);
  });

  gate.patch("/api/sites/:siteId/metric-targets", async (c, auth) => {
    c.header("Cache-Control", "no-store");
    const body: unknown = await c.req.json().catch(() => null);
    const result = await targets.save(auth.actor, auth.siteId, body);
    return "error" in result
      ? c.json(result, STATUS[result.error])
      : c.json(result);
  });
}
