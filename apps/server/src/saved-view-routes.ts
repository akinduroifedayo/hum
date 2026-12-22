import {
  parseSaveView,
  SavedViewProblem,
  type SavedViewTable,
  type SaveView,
} from "@hum/session";
import type { Context } from "hono";
import type { RouteGate } from "./route-gate.ts";
import type { SavedViewsService } from "./saved-views.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type SavedViewsPath =
  | "/api/sites/:siteId/backlog-views"
  | "/api/sites/:siteId/pm-compliance-views"
  | "/api/sites/:siteId/report-overview-views";

const ONE = {
  "/api/sites/:siteId/backlog-views": "/api/sites/:siteId/backlog-views/:id",
  "/api/sites/:siteId/pm-compliance-views":
    "/api/sites/:siteId/pm-compliance-views/:id",
  "/api/sites/:siteId/report-overview-views":
    "/api/sites/:siteId/report-overview-views/:id",
} as const satisfies Record<SavedViewsPath, string>;

const refuse = (c: Context, error: string) =>
  c.json({ error }, error === "not_found" ? 404 : 409);

export const pathId = (c: Context): string | null => {
  const id = c.req.param("id") ?? "";
  return UUID.test(id) ? id.toLowerCase() : null;
};

export function mountSavedViewRoutes<S, T extends SavedViewTable>(
  gate: RouteGate,
  path: SavedViewsPath,
  views: SavedViewsService<S, T>,
  parseSettings: (value: unknown) => S,
) {
  const one = ONE[path];

  gate.get(path, async (c, auth) => {
    c.header("Cache-Control", "no-store");
    const result = await views.list(auth.actor, auth.siteId);
    return "error" in result ? refuse(c, result.error) : c.json(result);
  });

  gate.put(one, async (c, auth) => {
    c.header("Cache-Control", "no-store");
    const id = pathId(c);
    if (!id) return refuse(c, "not_found");
    let input: SaveView<S>;
    try {
      const body = await c.req.json().catch(() => null);
      input = parseSaveView(body, parseSettings);
    } catch (err) {
      if (!(err instanceof SavedViewProblem)) throw err;
      return c.json({ error: "bad_request", field: err.field }, 400);
    }
    const result = await views.save(auth.actor, auth.siteId, id, input);
    if ("problem" in result) return c.json(result, 400);
    return "error" in result ? refuse(c, result.error) : c.json(result);
  });

  gate.delete(one, async (c, auth) => {
    const id = pathId(c);
    if (!id) return refuse(c, "not_found");
    const result = await views.remove(auth.actor, auth.siteId, id);
    return "error" in result ? refuse(c, result.error) : c.body(null, 204);
  });
}
