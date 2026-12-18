import type { Context, Hono } from "hono";
import { partMovementId } from "./part-movement-input.ts";
import type { SerialSpareInspectionService } from "./serial-spare-inspection-store.ts";

export function registerSerialSpareInspectionRoutes(
  app: Hono,
  serial: SerialSpareInspectionService,
  identify: (
    c: Context,
  ) => Promise<{ person: string } | { response: Response }>,
) {
  const base = "/api/sites/:siteId/serial-spare-cycles/:cycleId";
  function route(
    handler: (
      c: Context,
      actor: string,
      site: string,
      cycle: string,
    ) => Promise<Response>,
  ) {
    return async (c: Context) => {
      const who = await identify(c);
      if ("response" in who) return who.response;
      const site = partMovementId(c.req.param("siteId"));
      const cycle = partMovementId(
        c.req.param("cycleId") ??
          c.req.param("partId") ??
          c.req.param("orderId") ??
          c.req.param("binId"),
      );
      if (!site || !cycle) return c.json({ error: "not_found" }, 404);
      return handler(c, who.person, site, cycle);
    };
  }

  app.get(
    "/api/sites/:siteId/part-bins/:binId/available-serials",
    route(async (c, person, site, bin) => {
      const state = await serial.available(person, site, bin);
      return state ? c.json(state) : c.json({ error: "not_found" }, 404);
    }),
  );
  app.get(
    "/api/sites/:siteId/work-orders/:orderId/serial-repair",
    route(async (c, person, site, order) => {
      const state = await serial.repairOrder(person, site, order);
      return state ? c.json(state) : c.json({ error: "not_found" }, 404);
    }),
  );

  app.get(
    "/api/sites/:siteId/parts/:partId/serial-spares",
    route(async (c, person, site, part) => {
      const state = await serial.list(person, site, part);
      return state ? c.json(state) : c.json({ error: "not_found" }, 404);
    }),
  );

  app.get(
    base,
    route(async (c, person, site, cycle) => {
      const state = await serial.read(person, site, cycle);
      return state ? c.json(state) : c.json({ error: "not_found" }, 404);
    }),
  );

  function lifecycleResult(
    c: Context,
    result: { error?: string; id?: string },
  ) {
    if (!result.error) return c.json(result);
    const status =
      result.error === "not_found"
        ? 404
        : result.error === "role_refused"
          ? 403
          : 409;
    return c.json({ error: result.error }, status);
  }

  app.post(
    `${base}/removal`,
    route(async (c, person, site, cycle) => {
      const body: unknown = await c.req.json().catch(() => null);
      if (!body || typeof body !== "object" || Array.isArray(body))
        return c.json({ error: "bad_request" }, 400);
      const fields = body as Record<string, unknown>;
      const issue = partMovementId(fields.original_issue_id);
      const repairOrder = partMovementId(fields.repair_work_order_id);
      if (Object.keys(fields).length !== 2 || !issue || !repairOrder)
        return c.json({ error: "bad_request" }, 400);
      return lifecycleResult(
        c,
        await serial.remove(person, site, cycle, issue, repairOrder),
      );
    }),
  );

  app.post(
    `${base}/repair-cost`,
    route(async (c, person, site, cycle) => {
      const body: unknown = await c.req.json().catch(() => null);
      if (!body || typeof body !== "object" || Array.isArray(body))
        return c.json({ error: "bad_request" }, 400);
      const fields = body as Record<string, unknown>;
      const cost = partMovementId(fields.repair_cost_id);
      if (Object.keys(fields).length !== 1 || !cost)
        return c.json({ error: "bad_request" }, 400);
      return lifecycleResult(
        c,
        await serial.linkCost(person, site, cycle, cost),
      );
    }),
  );

  app.post(
    `${base}/actions`,
    route(async (c, person, site, cycleId) => {
      const body: unknown = await c.req.json().catch(() => null);
      if (!body || typeof body !== "object" || Array.isArray(body))
        return c.json({ error: "bad_request" }, 400);
      const fields = body as Record<string, unknown>;
      const id = partMovementId(fields.id);
      const kind = fields.kind;
      const outcome = fields.outcome;
      const inspectionId = partMovementId(fields.inspection_id);
      const command =
        id &&
        Object.keys(fields).length === 3 &&
        kind === "inspect" &&
        (outcome === "pass" || outcome === "fail")
          ? ({ kind, id, cycleId, outcome } as const)
          : id &&
              Object.keys(fields).length === 3 &&
              kind === "release" &&
              inspectionId
            ? ({ kind, id, cycleId, inspectionId } as const)
            : null;
      if (!command) return c.json({ error: "bad_request" }, 400);
      const result = await serial.submit(person, site, command);
      if (result.kind !== "deny") return c.json(result);
      const status =
        result.reason === "not_found"
          ? 404
          : result.reason === "forbidden"
            ? 403
            : 409;
      return c.json({ error: result.reason }, status);
    }),
  );
}
