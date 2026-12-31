import type { PmCoverageAnswer, PmCoverageError } from "@hum/session";
import type { Context } from "hono";
import type { PmCoverageService } from "./pm-coverage.ts";
import type { RouteGate } from "./route-gate.ts";

const STATUS = {
  not_found: 404,
  role_refused: 403,
  bad_request: 400,
  invalid: 400,
  id_taken: 409,
  asset_not_in_service: 409,
  asset_covered: 409,
  pm_exception_changed: 409,
} as const satisfies Record<PmCoverageError["error"], number>;

function answer(c: Context, result: PmCoverageAnswer | PmCoverageError) {
  c.header("Cache-Control", "no-store");
  return "error" in result
    ? c.json(result, STATUS[result.error])
    : c.json(result);
}

const sent = (c: Context): Promise<unknown> => c.req.json().catch(() => null);
const id = (c: Context) => (c.req.param("exceptionId") ?? "").toLowerCase();

export function mountPmCoverageRoutes(
  gate: RouteGate,
  coverage: PmCoverageService,
) {
  gate.get("/api/sites/:siteId/pm-coverage", async (c, auth) =>
    answer(c, await coverage.read(auth.actor, auth.siteId)),
  );
  gate.post("/api/sites/:siteId/pm-coverage/exceptions", async (c, auth) =>
    answer(c, await coverage.add(auth.actor, auth.siteId, await sent(c))),
  );
  gate.put(
    "/api/sites/:siteId/pm-coverage/exceptions/:exceptionId",
    async (c, auth) =>
      answer(
        c,
        await coverage.save(auth.actor, auth.siteId, id(c), await sent(c)),
      ),
  );
  gate.post(
    "/api/sites/:siteId/pm-coverage/exceptions/:exceptionId/withdraw",
    async (c, auth) =>
      answer(
        c,
        await coverage.withdraw(auth.actor, auth.siteId, id(c), await sent(c)),
      ),
  );
}
