import { parseReportExport, type ReportExportFormat } from "@hum/session";
import type { ReportExportsService } from "./report-exports.ts";
import { answer, idAt, notFound, withBody } from "./report-routes.ts";
import type { RouteGate } from "./route-gate.ts";

const FILES: Record<ReportExportFormat, { type: string; name: string }> = {
  pdf: { type: "application/pdf", name: "hum-report.pdf" },
  summary_csv: {
    type: "text/csv; charset=utf-8",
    name: "hum-report-summary.csv",
  },
  detail_csv: {
    type: "text/csv; charset=utf-8",
    name: "hum-report-detail.csv",
  },
};

export function mountReportExportRoutes(
  gate: RouteGate,
  reportExports: ReportExportsService,
) {
  gate.post(
    "/api/sites/:siteId/report-runs/:id/exports",
    async (c, { actor, siteId }) => {
      const id = idAt(c, "id");
      if (!id) return notFound(c);
      return withBody(c, parseReportExport, async (request) => {
        const made = await reportExports.make(actor, siteId, id, request);
        if ("error" in made) return answer(c, made);
        const { type, name } = FILES[made.format];
        c.header("Content-Type", type);
        c.header(
          "Content-Disposition",
          `${request.handoff === "preview" ? "inline" : "attachment"}; filename="${name}"`,
        );
        c.header("Cache-Control", "no-store");
        c.header("X-Content-Type-Options", "nosniff");
        return c.body(made.body as string | Uint8Array<ArrayBuffer>, 200);
      });
    },
  );
}
