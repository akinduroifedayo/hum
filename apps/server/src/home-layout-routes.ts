import {
  type HomeLayout,
  type HomeLayoutDraft,
  type HomeLayoutName,
  type HomeLayoutNameRefusal,
  type HomeLayoutNames,
  type HomeLayoutRefusal,
  homeSurfaceOf,
  isHomeLayoutId,
  isHomeLayoutRevision,
  parsePhoneStartingHomeLayout,
  parseSaveHomeLayout,
  parseSaveHomeLayoutName,
  parseStartingHomeLayout,
} from "@hum/session";
import type { Context } from "hono";
import type { HomeLayoutsService } from "./home-layouts.ts";
import type { RouteGate } from "./route-gate.ts";
import { pathId } from "./saved-view-routes.ts";

const STATUS = {
  not_found: 404,
  home_layout_changed: 409,
  home_pins_changed: 409,
  home_layout_name_changed: 409,
  home_layout_name_taken: 409,
} as const;

const answer = (
  c: Context,
  result:
    | HomeLayout
    | HomeLayoutDraft
    | HomeLayoutName
    | HomeLayoutNames
    | HomeLayoutRefusal
    | HomeLayoutNameRefusal,
) =>
  "error" in result ? c.json(result, STATUS[result.error]) : c.json(result);

/** The surface and layout asked for; no `layout` is the original Home. */
const placeOf = (c: Context) => {
  c.header("Cache-Control", "no-store");
  const surface = homeSurfaceOf(c.req.param("surface"));
  const layout = c.req.query("layout");
  if (!surface || (layout !== undefined && !isHomeLayoutId(layout)))
    return null;
  return { surface, layout: layout?.toLowerCase() ?? null };
};

const NOT_FOUND = { error: "not_found" } as const;

export function mountHomeLayoutRoutes(
  gate: RouteGate,
  layouts: HomeLayoutsService,
) {
  gate.get("/api/sites/:siteId/home-layout-names", async (c, auth) => {
    c.header("Cache-Control", "no-store");
    return answer(c, await layouts.names(auth.actor, auth.siteId));
  });

  gate.put("/api/sites/:siteId/home-layout-names/:id", async (c, auth) => {
    c.header("Cache-Control", "no-store");
    const id = pathId(c);
    if (!id) return answer(c, NOT_FOUND);
    const input = parseSaveHomeLayoutName(await c.req.json().catch(() => null));
    if ("error" in input) return c.json(input, 400);
    return answer(
      c,
      await layouts.saveName(auth.actor, auth.siteId, id, input),
    );
  });

  gate.delete("/api/sites/:siteId/home-layout-names/:id", async (c, auth) => {
    const id = pathId(c);
    if (!id) return answer(c, NOT_FOUND);
    const result = await layouts.removeName(auth.actor, auth.siteId, id);
    return "error" in result ? answer(c, result) : c.body(null, 204);
  });

  gate.put("/api/sites/:siteId/home-starting-layout", async (c, auth) => {
    c.header("Cache-Control", "no-store");
    const input = parseStartingHomeLayout(await c.req.json().catch(() => null));
    if ("error" in input) return c.json(input, 400);
    return answer(
      c,
      await layouts.start(auth.actor, auth.siteId, input.layout_id),
    );
  });

  gate.put("/api/sites/:siteId/home-starting-layout/phone", async (c, auth) => {
    c.header("Cache-Control", "no-store");
    const input = parsePhoneStartingHomeLayout(
      await c.req.json().catch(() => null),
    );
    if ("error" in input) return c.json(input, 400);
    return answer(
      c,
      await layouts.startPhone(auth.actor, auth.siteId, input.phone_starting),
    );
  });

  gate.get("/api/sites/:siteId/home-layouts/:surface", async (c, auth) => {
    const at = placeOf(c);
    if (!at) return answer(c, NOT_FOUND);
    return answer(
      c,
      await layouts.read(auth.actor, auth.siteId, at.surface, at.layout),
    );
  });

  gate.put("/api/sites/:siteId/home-layouts/:surface", async (c, auth) => {
    const at = placeOf(c);
    if (!at) return answer(c, NOT_FOUND);
    const input = parseSaveHomeLayout(await c.req.json().catch(() => null));
    if ("error" in input) return c.json(input, 400);
    return answer(
      c,
      await layouts.save(auth.actor, auth.siteId, at.surface, input, at.layout),
    );
  });

  gate.get(
    "/api/sites/:siteId/home-layouts/:surface/draft",
    async (c, auth) => {
      const at = placeOf(c);
      if (!at) return answer(c, NOT_FOUND);
      return answer(
        c,
        await layouts.draft(auth.actor, auth.siteId, at.surface, at.layout),
      );
    },
  );

  gate.put(
    "/api/sites/:siteId/home-layouts/:surface/draft",
    async (c, auth) => {
      const at = placeOf(c);
      if (!at) return answer(c, NOT_FOUND);
      const input = parseSaveHomeLayout(await c.req.json().catch(() => null));
      if ("error" in input) return c.json(input, 400);
      return answer(
        c,
        await layouts.saveDraft(
          auth.actor,
          auth.siteId,
          at.surface,
          input,
          at.layout,
        ),
      );
    },
  );

  gate.delete(
    "/api/sites/:siteId/home-layouts/:surface/draft",
    async (c, auth) => {
      const at = placeOf(c);
      if (!at) return answer(c, NOT_FOUND);
      const revision = Number(c.req.query("revision") || Number.NaN);
      if (!isHomeLayoutRevision(revision))
        return c.json({ error: "bad_request", field: "revision" }, 400);
      return answer(
        c,
        await layouts.discardDraft(
          auth.actor,
          auth.siteId,
          at.surface,
          revision,
          at.layout,
        ),
      );
    },
  );
}
