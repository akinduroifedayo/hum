import type { Context } from "hono";
import { partMovementId } from "./part-movement-input.ts";
import type { RouteGate, SiteAuth } from "./route-gate.ts";
import type { SerialSpareInspectionService } from "./serial-spare-inspection-store.ts";

export function registerSerialSpareInspectionRoutes(
  gate: RouteGate,
  serial: SerialSpareInspectionService,
) {
  const base = "/api/sites/:siteId/serial-spare-cycles/:cycleId";
  /** Runs `handler` with the record the route names by `param`; a malformed id is not found. */
  function route(
    param: "cycleId" | "partId" | "orderId" | "binId",
    handler: (
      c: Context,
      actor: string,
      site: string,
      record: string,
    ) => Promise<Response>,
  ) {
    return async (c: Context, { actor, siteId }: SiteAuth) => {
      const record = partMovementId(c.req.param(param));
      if (!record) return c.json({ error: "not_found" }, 404);
      return handler(c, actor, siteId, record);
    };
  }

  gate.get(
    "/api/sites/:siteId/part-bins/:binId/available-serials",
    route("binId", async (c, person, site, bin) => {
      const state = await serial.available(person, site, bin);
      return state ? c.json(state) : c.json({ error: "not_found" }, 404);
    }),
  );
  gate.get(
    "/api/sites/:siteId/work-orders/:orderId/serial-repair",
    route("orderId", async (c, person, site, order) => {
      const state = await serial.repairOrder(person, site, order);
      return state ? c.json(state) : c.json({ error: "not_found" }, 404);
    }),
  );

  gate.get(
    "/api/sites/:siteId/parts/:partId/serial-spares",
    route("partId", async (c, person, site, part) => {
      const state = await serial.list(person, site, part);
      return state ? c.json(state) : c.json({ error: "not_found" }, 404);
    }),
  );

  gate.get(
    base,
    route("cycleId", async (c, person, site, cycle) => {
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

  gate.post(
    `${base}/removal`,
    route("cycleId", async (c, person, site, cycle) => {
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

  gate.post(
    `${base}/repair-cost`,
    route("cycleId", async (c, person, site, cycle) => {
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

  gate.post(
    `${base}/actions`,
    route("cycleId", async (c, person, site, cycleId) => {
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
