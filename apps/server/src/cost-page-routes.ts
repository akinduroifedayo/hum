import { COST_ACCESS_HEADER } from "@hum/session";
import type { MaintenanceCostReader } from "./report-cost.ts";
import type { RouteGate } from "./route-gate.ts";
import { periodOf } from "./work-movement.ts";

const STATUS = { not_found: 404, bad_request: 400 } as const;

export function mountCostPageRoutes(
  gate: RouteGate,
  cost: Pick<MaintenanceCostReader, "costPage">,
) {
  gate.get("/api/sites/:siteId/cost-report", async (c, auth) => {
    c.header("Cache-Control", "no-store");
    const query = c.req.query();
    const period = periodOf(query);
    if ("error" in period) return c.json(period, 400);
    const { compare = "previous" } = query;
    if (compare !== "previous" && compare !== "none")
      return c.json(
        { error: "bad_request", field: "compare", problem: "not_allowed" },
        400,
      );
    const result = await cost.costPage(
      auth.actor,
      auth.siteId,
      { period, compare: compare === "previous" },
      c.req.header(COST_ACCESS_HEADER) === "1"
        ? (stamp) => c.header(COST_ACCESS_HEADER, stamp)
        : undefined,
    );
    return "error" in result
      ? c.json(result, STATUS[result.error])
      : c.json(result);
  });
}
