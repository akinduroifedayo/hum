import {
  parseSaveView,
  type SavedView,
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

/** How a view with a setting kept apart travels: only to a caller that asks for it. */
export interface SavedViewApart<S> {
  /** The setting a save sent, null without it, or the problem with it. */
  read: (c: Context, settings: S) => S | null;
  asked: (c: Context) => boolean;
  show: (view: SavedView<S>, asked: boolean) => unknown;
}

export function mountSavedViewRoutes<S, T extends SavedViewTable>(
  gate: RouteGate,
  path: SavedViewsPath,
  views: SavedViewsService<S, T>,
  parseSettings: (value: unknown) => S,
  apart?: SavedViewApart<S>,
) {
  const shown = (c: Context, view: SavedView<S>) =>
    apart ? apart.show(view, apart.asked(c)) : view;
  const one = ONE[path];

  gate.get(path, async (c, auth) => {
    c.header("Cache-Control", "no-store");
    const result = await views.list(auth.actor, auth.siteId);
    return "error" in result
      ? refuse(c, result.error)
      : c.json({ views: result.views.map((view) => shown(c, view)) });
  });

  gate.put(one, async (c, auth) => {
    c.header("Cache-Control", "no-store");
    const id = pathId(c);
    if (!id) return refuse(c, "not_found");
    let input: SaveView<S>;
    let given = true;
    try {
      const body = await c.req.json().catch(() => null);
      input = parseSaveView(body, parseSettings);
      const settings = apart?.read(c, input.settings);
      given = settings !== null;
      if (settings) input = { ...input, settings };
    } catch (err) {
      if (!(err instanceof SavedViewProblem)) throw err;
      return c.json({ error: "bad_request", field: err.field }, 400);
    }
    const result = await views.save(auth.actor, auth.siteId, id, input, given);
    if ("problem" in result) return c.json(result, 400);
    return "error" in result
      ? refuse(c, result.error)
      : c.json(shown(c, result) as object);
  });

  gate.delete(one, async (c, auth) => {
    const id = pathId(c);
    if (!id) return refuse(c, "not_found");
    const result = await views.remove(auth.actor, auth.siteId, id);
    return "error" in result ? refuse(c, result.error) : c.body(null, 204);
  });
}
