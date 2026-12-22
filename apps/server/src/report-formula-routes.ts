import { parseSaveReportFormula } from "@hum/session";
import type { ReportFormulasService } from "./report-formulas.ts";
import { answer, idAt, notFound, withBody } from "./report-routes.ts";
import type { RouteGate } from "./route-gate.ts";

export function mountReportFormulaRoutes(
  gate: RouteGate,
  formulas: ReportFormulasService,
) {
  gate.get("/api/sites/:siteId/report-formulas", async (c, { actor, siteId }) =>
    answer(c, await formulas.list(actor, siteId)),
  );

  gate.put(
    "/api/sites/:siteId/report-formulas/:id",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      if (!id) return notFound(c);
      return withBody(c, parseSaveReportFormula, async (input) =>
        answer(c, await formulas.save(actor, siteId, id, input)),
      );
    },
  );
}
