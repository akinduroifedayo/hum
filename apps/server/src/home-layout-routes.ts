import {
  type HomeLayout,
  type HomeLayoutDraft,
  type HomeLayoutRefusal,
  homeSurfaceOf,
  isHomeLayoutRevision,
  parseSaveHomeLayout,
} from "@hum/session";
import type { Context } from "hono";
import type { HomeLayoutsService } from "./home-layouts.ts";
import type { RouteGate } from "./route-gate.ts";

const STATUS = {
  not_found: 404,
  home_layout_changed: 409,
  home_pins_changed: 409,
} as const;

const answer = (
  c: Context,
  result: HomeLayout | HomeLayoutDraft | HomeLayoutRefusal,
) =>
  "error" in result ? c.json(result, STATUS[result.error]) : c.json(result);

const surfaceOf = (c: Context) => {
  c.header("Cache-Control", "no-store");
  return homeSurfaceOf(c.req.param("surface"));
};

const NOT_FOUND = { error: "not_found" } as const;

export function mountHomeLayoutRoutes(
  gate: RouteGate,
  layouts: HomeLayoutsService,
) {
  gate.get("/api/sites/:siteId/home-layouts/:surface", async (c, auth) => {
    const surface = surfaceOf(c);
    if (!surface) return answer(c, NOT_FOUND);
    return answer(c, await layouts.read(auth.actor, auth.siteId, surface));
  });

  gate.put("/api/sites/:siteId/home-layouts/:surface", async (c, auth) => {
    const surface = surfaceOf(c);
    if (!surface) return answer(c, NOT_FOUND);
    const input = parseSaveHomeLayout(await c.req.json().catch(() => null));
    if ("error" in input) return c.json(input, 400);
    return answer(
      c,
      await layouts.save(auth.actor, auth.siteId, surface, input),
    );
  });

  gate.get(
    "/api/sites/:siteId/home-layouts/:surface/draft",
    async (c, auth) => {
      const surface = surfaceOf(c);
      if (!surface) return answer(c, NOT_FOUND);
      return answer(c, await layouts.draft(auth.actor, auth.siteId, surface));
    },
  );

  gate.put(
    "/api/sites/:siteId/home-layouts/:surface/draft",
    async (c, auth) => {
      const surface = surfaceOf(c);
      if (!surface) return answer(c, NOT_FOUND);
      const input = parseSaveHomeLayout(await c.req.json().catch(() => null));
      if ("error" in input) return c.json(input, 400);
      return answer(
        c,
        await layouts.saveDraft(auth.actor, auth.siteId, surface, input),
      );
    },
  );

  gate.delete(
    "/api/sites/:siteId/home-layouts/:surface/draft",
    async (c, auth) => {
      const surface = surfaceOf(c);
      if (!surface) return answer(c, NOT_FOUND);
      const revision = Number(c.req.query("revision") || Number.NaN);
      if (!isHomeLayoutRevision(revision))
        return c.json({ error: "bad_request", field: "revision" }, 400);
      return answer(
        c,
        await layouts.discardDraft(auth.actor, auth.siteId, surface, revision),
      );
    },
  );
}
