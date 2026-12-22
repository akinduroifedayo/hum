import {
  type BacklogFilters,
  monitorWidgets,
  parseMonitorFilters,
  SavedViewProblem,
} from "@hum/session";
import type { Context } from "hono";
import type { MonitorService } from "./monitor.ts";
import type { RouteGate } from "./route-gate.ts";
import { pathId } from "./saved-view-routes.ts";

const answer = (c: Context, result: object) =>
  "error" in result
    ? c.json(result, result.error === "not_found" ? 404 : 400)
    : c.json(result);

export function mountMonitorRoutes(gate: RouteGate, monitor: MonitorService) {
  gate.get("/api/sites/:siteId/monitor/pins/:id", async (c, auth) => {
    c.header("Cache-Control", "no-store");
    const id = pathId(c);
    if (!id) return answer(c, { error: "not_found" });
    return answer(c, await monitor.pin(auth.actor, auth.siteId, id));
  });

  gate.get("/api/sites/:siteId/monitor/:widget", async (c, auth) => {
    c.header("Cache-Control", "no-store");
    const asked = c.req.param("widget");
    const widget = monitorWidgets.find((each) => each === asked);
    if (!widget) return answer(c, { error: "not_found" });
    let filters: BacklogFilters;
    try {
      filters = parseMonitorFilters(widget, c.req.query());
    } catch (err) {
      if (!(err instanceof SavedViewProblem)) throw err;
      return answer(c, { error: "bad_request", field: err.field });
    }
    return answer(
      c,
      await monitor.read(widget, auth.actor, auth.siteId, filters),
    );
  });
}
