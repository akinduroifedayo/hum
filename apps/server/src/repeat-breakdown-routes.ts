import type { RepeatBreakdownsService } from "./repeat-breakdowns.ts";
import type { RouteGate } from "./route-gate.ts";

const STATUS = { not_found: 404, bad_request: 400 } as const;

export function mountRepeatBreakdownRoutes(
  gate: RouteGate,
  breakdowns: RepeatBreakdownsService,
) {
  gate.get("/api/sites/:siteId/repeat-breakdowns", async (c, auth) => {
    c.header("Cache-Control", "no-store");
    const result = await breakdowns.read(
      auth.actor,
      auth.siteId,
      c.req.query(),
    );
    return "error" in result
      ? c.json(result, STATUS[result.error])
      : c.json(result);
  });
}
