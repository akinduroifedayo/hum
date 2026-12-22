import {
  type HomeDefault,
  type HomeDefaultRefusal,
  type HomeStartAnswer,
  isHomeLayoutRevision,
  parseHomeChoice,
  parseSaveHomeDefault,
  SavedViewProblem,
} from "@hum/session";
import type { Context } from "hono";
import type { HomeDefaultsService } from "./home-defaults.ts";
import type { RouteGate } from "./route-gate.ts";
import { pathId } from "./saved-view-routes.ts";

const STATUS = {
  not_found: 404,
  role_refused: 403,
  home_default_changed: 409,
  home_default_audience_kept: 409,
  home_default_not_at_site: 409,
} as const satisfies Record<HomeDefaultRefusal["error"], number>;

const answer = (
  c: Context,
  result:
    | HomeDefault
    | HomeStartAnswer
    | { defaults: HomeDefault[] }
    | HomeDefaultRefusal,
) =>
  "error" in result ? c.json(result, STATUS[result.error]) : c.json(result);

const NOT_FOUND = { error: "not_found" } as const;

/** The body as `parse` reads it, or the refusal naming what it can't read. */
async function bodyOf<T>(
  c: Context,
  parse: (body: unknown) => T,
): Promise<{ input: T } | { refusal: Response }> {
  try {
    return { input: parse(await c.req.json().catch(() => null)) };
  } catch (err) {
    if (!(err instanceof SavedViewProblem)) throw err;
    return {
      refusal: c.json({ error: "bad_request", field: err.field }, 400),
    };
  }
}

export function mountHomeDefaultRoutes(
  gate: RouteGate,
  defaults: HomeDefaultsService,
) {
  gate.get("/api/sites/:siteId/home-defaults", async (c, auth) => {
    c.header("Cache-Control", "no-store");
    return answer(c, await defaults.list(auth.actor, auth.siteId));
  });

  gate.get("/api/sites/:siteId/home-defaults/:id", async (c, auth) => {
    c.header("Cache-Control", "no-store");
    const id = pathId(c);
    if (!id) return answer(c, NOT_FOUND);
    return answer(c, await defaults.preview(auth.actor, auth.siteId, id));
  });

  gate.put("/api/sites/:siteId/home-defaults/:id", async (c, auth) => {
    c.header("Cache-Control", "no-store");
    const id = pathId(c);
    if (!id) return answer(c, NOT_FOUND);
    const body = await bodyOf(c, parseSaveHomeDefault);
    if ("refusal" in body) return body.refusal;
    const result = await defaults.publish(
      auth.actor,
      auth.siteId,
      id,
      body.input,
    );
    return "problem" in result ? c.json(result, 400) : answer(c, result);
  });

  gate.delete("/api/sites/:siteId/home-defaults/:id", async (c, auth) => {
    c.header("Cache-Control", "no-store");
    const id = pathId(c);
    if (!id) return answer(c, NOT_FOUND);
    const revision = Number(c.req.query("revision") || Number.NaN);
    if (!isHomeLayoutRevision(revision))
      return c.json({ error: "bad_request", field: "revision" }, 400);
    const result = await defaults.withdraw(
      auth.actor,
      auth.siteId,
      id,
      revision,
    );
    return "error" in result ? answer(c, result) : c.body(null, 204);
  });

  gate.get("/api/sites/:siteId/home-start", async (c, auth) => {
    c.header("Cache-Control", "no-store");
    return answer(c, await defaults.start(auth.actor, auth.siteId));
  });

  gate.put("/api/sites/:siteId/home-start", async (c, auth) => {
    c.header("Cache-Control", "no-store");
    const body = await bodyOf(c, parseHomeChoice);
    if ("refusal" in body) return body.refusal;
    return answer(
      c,
      await defaults.choose(auth.actor, auth.siteId, body.input),
    );
  });
}
