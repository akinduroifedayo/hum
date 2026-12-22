import { parseAddHomePin, parseHomePinFilterChanges } from "@hum/session";
import type { Context } from "hono";
import type { HomePinsService } from "./home-pins.ts";
import { withBody } from "./report-routes.ts";
import type { RouteGate } from "./route-gate.ts";
import { pathId } from "./saved-view-routes.ts";

const STATUS = {
  not_found: 404,
  home_pin_changed: 409,
  record_not_here: 409,
} as const;

const refuse = (c: Context, error: keyof typeof STATUS) =>
  c.json({ error }, STATUS[error]);

export function mountHomePinRoutes(gate: RouteGate, pins: HomePinsService) {
  gate.get("/api/sites/:siteId/home-pins", async (c, auth) => {
    c.header("Cache-Control", "no-store");
    const result = await pins.list(auth.actor, auth.siteId);
    return "error" in result ? refuse(c, result.error) : c.json(result);
  });

  gate.put("/api/sites/:siteId/home-pins/:id", async (c, auth) => {
    c.header("Cache-Control", "no-store");
    const id = pathId(c);
    if (!id) return refuse(c, "not_found");
    const input = parseAddHomePin(await c.req.json().catch(() => null));
    if ("error" in input) return c.json(input, 400);
    const result = await pins.add(auth.actor, auth.siteId, id, input);
    if ("problem" in result) return c.json(result, 400);
    return "error" in result ? refuse(c, result.error) : c.json(result);
  });

  gate.patch("/api/sites/:siteId/home-pins/:id/filters", async (c, auth) => {
    c.header("Cache-Control", "no-store");
    const id = pathId(c);
    if (!id) return refuse(c, "not_found");
    return withBody(c, parseHomePinFilterChanges, async (changes) => {
      const result = await pins.setFilters(
        auth.actor,
        auth.siteId,
        id,
        changes,
      );
      if ("problem" in result) return c.json(result, 400);
      return "error" in result ? refuse(c, result.error) : c.json(result);
    });
  });

  gate.delete("/api/sites/:siteId/home-pins/:id", async (c, auth) => {
    const id = pathId(c);
    if (!id) return refuse(c, "not_found");
    const result = await pins.remove(auth.actor, auth.siteId, id);
    return "error" in result ? refuse(c, result.error) : c.body(null, 204);
  });
}
