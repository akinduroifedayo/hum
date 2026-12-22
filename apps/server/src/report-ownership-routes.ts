import { parseReportActivityFilter, parseTransferReport } from "@hum/session";
import type { ReportOwnershipService } from "./report-ownership.ts";
import {
  answer,
  idAt,
  notFound,
  withBody,
  withParsed,
} from "./report-routes.ts";
import type { RouteGate } from "./route-gate.ts";

export function mountReportOwnershipRoutes(
  gate: RouteGate,
  ownership: ReportOwnershipService,
) {
  gate.get(
    "/api/sites/:siteId/report-transfers",
    async (c, { actor, siteId }) =>
      answer(c, await ownership.awaiting(actor, siteId)),
  );

  gate.put(
    "/api/sites/:siteId/report-transfers/:id",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      if (!id) return notFound(c);
      return withBody(c, parseTransferReport, async ({ person_id }) =>
        answer(c, await ownership.transfer(actor, siteId, id, person_id)),
      );
    },
  );

  gate.get("/api/sites/:siteId/report-activity", (c, { actor, siteId }) =>
    withParsed(
      c,
      () => parseReportActivityFilter(c.req.query()),
      async (filter) =>
        answer(c, await ownership.activity(actor, siteId, filter)),
    ),
  );
}
