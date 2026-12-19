import type { Context, Hono } from "hono";
import { parsePartMovement, partMovementId } from "./part-movement-input.ts";
import type { PartMovementsService } from "./part-movements.ts";
import { partUsageScope } from "./part-usage.ts";

function answer(
  c: Context,
  result: Awaited<ReturnType<PartMovementsService[keyof PartMovementsService]>>,
) {
  if (!("error" in result)) return c.json(result);
  return c.json(
    result,
    result.error === "not_found"
      ? 404
      : result.error === "role_refused"
        ? 403
        : result.error === "bad_request"
          ? 400
          : 409,
  );
}

export function registerPartMovementRoutes(
  app: Hono,
  movements: PartMovementsService,
  identify: (
    c: Context,
  ) => Promise<{ person: string } | { response: Response }>,
) {
  const route =
    (
      handler: (c: Context, person: string, site: string) => Promise<Response>,
    ) =>
    async (c: Context) => {
      const who = await identify(c);
      if ("response" in who) return who.response;
      const site = partMovementId(c.req.param("siteId"));
      if (!site) return c.json({ error: "not_found" }, 404);
      return handler(c, who.person, site);
    };

  app.get(
    "/api/sites/:siteId/parts/:partId/usage",
    route(async (c, person, site) => {
      const part = partMovementId(c.req.param("partId"));
      if (!part) return c.json({ error: "not_found" }, 404);
      const scope = partUsageScope(c.req.query());
      if (!scope) return c.json({ error: "bad_request" }, 400);
      return answer(c, await movements.usage(person, site, part, scope));
    }),
  );

  app.get(
    "/api/sites/:siteId/parts/:partId/stock-target-suggestion",
    route(async (c, person, site) => {
      const part = partMovementId(c.req.param("partId"));
      const room = partMovementId(c.req.query("storeroom_id"));
      if (!part || !room) return c.json({ error: "not_found" }, 404);
      return answer(
        c,
        await movements.stockTargetSuggestion(person, site, part, room),
      );
    }),
  );

  const base = "/api/sites/:siteId/part-issues";
  app.get(
    base,
    route(async (c, person, site) => {
      const orderValue = c.req.query("work_order_id");
      const partValue = c.req.query("part_id");
      const order = partMovementId(orderValue);
      const part = partMovementId(partValue);
      if (
        (orderValue !== undefined && !order) ||
        (partValue !== undefined && !part)
      )
        return c.json({ error: "bad_request" }, 400);
      return answer(c, await movements.list(person, site, order, part));
    }),
  );

  app.get(
    `${base}/:issueId`,
    route(async (c, person, site) => {
      const issue = partMovementId(c.req.param("issueId"));
      if (!issue) return c.json({ error: "not_found" }, 404);
      return answer(c, await movements.detail(person, site, issue));
    }),
  );

  const write = (returning: boolean) =>
    route(async (c, person, site) => {
      const body: unknown = await c.req.json().catch(() => null);
      if (!body || typeof body !== "object" || Array.isArray(body))
        return c.json({ error: "bad_request" }, 400);
      const { id, ...fields } = body as Record<string, unknown>;
      if ("issue_id" in fields) return c.json({ error: "bad_request" }, 400);
      const input = parsePartMovement(
        id,
        returning ? { ...fields, issue_id: c.req.param("issueId") } : fields,
      );
      if (!input) return c.json({ error: "bad_request" }, 400);
      return answer(c, await movements.write(person, site, input));
    });
  app.post(base, write(false));
  app.post("/api/sites/:siteId/part-issues/:issueId/returns", write(true));

  app.get(
    "/api/sites/:siteId/part-costs",
    route(async (c, person, site) => {
      const kinds = ["work_order", "asset", "location"] as const;
      const chosen = kinds.filter(
        (kind) => c.req.query(`${kind}_id`) !== undefined,
      );
      const kind = chosen[0];
      const id = kind && partMovementId(c.req.query(`${kind}_id`));
      if (chosen.length !== 1 || !kind || !id)
        return c.json({ error: "bad_request" }, 400);
      return answer(c, await movements.cost(person, site, kind, id));
    }),
  );
}
