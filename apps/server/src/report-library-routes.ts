import { parseReportLibraryChange, parseSaveReportFolder } from "@hum/session";
import type { ReportLibraryService } from "./report-library.ts";
import {
  answer,
  idAt,
  isRefusal,
  notFound,
  withBody,
} from "./report-routes.ts";
import type { RouteGate } from "./route-gate.ts";

export function mountReportLibraryRoutes(
  gate: RouteGate,
  library: ReportLibraryService,
) {
  gate.get("/api/sites/:siteId/report-library", async (c, { actor, siteId }) =>
    answer(c, await library.library(actor, siteId)),
  );

  gate.patch(
    "/api/sites/:siteId/report-library/:id",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      if (!id) return notFound(c);
      return withBody(c, parseReportLibraryChange, async (input) =>
        answer(c, await library.change(actor, siteId, id, input)),
      );
    },
  );

  gate.put(
    "/api/sites/:siteId/report-folders/:id",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      if (!id) return notFound(c);
      return withBody(c, parseSaveReportFolder, async (input) =>
        answer(c, await library.saveFolder(actor, siteId, id, input)),
      );
    },
  );

  gate.delete(
    "/api/sites/:siteId/report-folders/:id",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      if (!id) return notFound(c);
      const result = await library.removeFolder(actor, siteId, id);
      return isRefusal(result) ? answer(c, result) : c.body(null, 204);
    },
  );

  gate.get(
    "/api/sites/:siteId/report-folders/:id/people",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      return id
        ? answer(c, await library.people(actor, siteId, id))
        : notFound(c);
    },
  );

  gate.put(
    "/api/sites/:siteId/report-folders/:id/people/:personId",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      const person = idAt(c, "personId");
      return id && person
        ? answer(c, await library.share(actor, siteId, id, person))
        : notFound(c);
    },
  );

  gate.delete(
    "/api/sites/:siteId/report-folders/:id/people/:personId",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      const person = idAt(c, "personId");
      return id && person
        ? answer(c, await library.unshare(actor, siteId, id, person))
        : notFound(c);
    },
  );

  gate.get(
    "/api/sites/:siteId/report-folders/:id/reports/:reportId/rights",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      const report = idAt(c, "reportId");
      return id && report
        ? answer(c, await library.rights(actor, siteId, id, report))
        : notFound(c);
    },
  );
}
