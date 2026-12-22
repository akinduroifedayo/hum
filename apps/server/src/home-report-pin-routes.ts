import { parseAddHomeReportPin, parseHomePinFilterChanges } from "@hum/session";
import type { HomeReportPinsService } from "./home-report-pins.ts";
import { answer, idAt, notFound, withBody } from "./report-routes.ts";
import type { RouteGate } from "./route-gate.ts";

export function mountHomeReportPinRoutes(
  gate: RouteGate,
  pins: HomeReportPinsService,
) {
  gate.get(
    "/api/sites/:siteId/home-report-pins",
    async (c, { actor, siteId }) => answer(c, await pins.list(actor, siteId)),
  );

  gate.put(
    "/api/sites/:siteId/home-report-pins/:id",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      if (!id) return notFound(c);
      return withBody(c, parseAddHomeReportPin, async (input) =>
        answer(c, await pins.add(actor, siteId, id, input)),
      );
    },
  );

  gate.patch(
    "/api/sites/:siteId/home-report-pins/:id/filters",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      if (!id) return notFound(c);
      return withBody(c, parseHomePinFilterChanges, async (changes) => {
        const result = await pins.setFilters(actor, siteId, id, changes);
        return "problem" in result ? c.json(result, 400) : answer(c, result);
      });
    },
  );
}
