import {
  BacklogViewProblem,
  parseSaveBacklogView,
  type SaveBacklogView,
} from "@hum/session";
import type { Context } from "hono";
import type { BacklogViewsService } from "./backlog-views.ts";
import type { RouteGate } from "./route-gate.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const STATUS = {
  not_found: 404,
  backlog_view_changed: 409,
  backlog_view_name_taken: 409,
} as const;

const refuse = (c: Context, error: keyof typeof STATUS) =>
  c.json({ error }, STATUS[error]);

export const pathId = (c: Context): string | null => {
  const id = c.req.param("id") ?? "";
  return UUID.test(id) ? id.toLowerCase() : null;
};

export function mountBacklogViewRoutes(
  gate: RouteGate,
  views: BacklogViewsService,
) {
  gate.get("/api/sites/:siteId/backlog-views", async (c, auth) => {
    c.header("Cache-Control", "no-store");
    const result = await views.list(auth.actor, auth.siteId);
    return "error" in result ? refuse(c, result.error) : c.json(result);
  });

  gate.put("/api/sites/:siteId/backlog-views/:id", async (c, auth) => {
    c.header("Cache-Control", "no-store");
    const id = pathId(c);
    if (!id) return refuse(c, "not_found");
    let input: SaveBacklogView;
    try {
      input = parseSaveBacklogView(await c.req.json().catch(() => null));
    } catch (err) {
      if (!(err instanceof BacklogViewProblem)) throw err;
      return c.json({ error: "bad_request", field: err.field }, 400);
    }
    const result = await views.save(auth.actor, auth.siteId, id, input);
    return "error" in result ? refuse(c, result.error) : c.json(result);
  });

  gate.delete("/api/sites/:siteId/backlog-views/:id", async (c, auth) => {
    const id = pathId(c);
    if (!id) return refuse(c, "not_found");
    const result = await views.remove(auth.actor, auth.siteId, id);
    return "error" in result ? refuse(c, result.error) : c.body(null, 204);
  });
}
