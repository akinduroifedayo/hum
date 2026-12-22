import { parseStartReportExport, type ReportExportFormat } from "@hum/session";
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
      const run = idAt(c, "id");
      if (!run) return notFound(c);
      return withBody(c, parseStartReportExport, async (asked) =>
        answer(c, await reportExports.start(actor, siteId, run, asked), 202),
      );
    },
  );

  gate.get(
    "/api/sites/:siteId/report-runs/:id/exports",
    async (c, { actor, siteId }) => {
      const run = idAt(c, "id");
      return run
        ? answer(c, await reportExports.list(actor, siteId, run))
        : notFound(c);
    },
  );

  gate.get(
    "/api/sites/:siteId/report-runs/:id/exports/:exportId",
    async (c, { actor, siteId }) => {
      const run = idAt(c, "id");
      const id = idAt(c, "exportId");
      return run && id
        ? answer(c, await reportExports.read(actor, siteId, run, id))
        : notFound(c);
    },
  );

  gate.post(
    "/api/sites/:siteId/report-runs/:id/exports/:exportId/cancel",
    async (c, { actor, siteId }) => {
      const run = idAt(c, "id");
      const id = idAt(c, "exportId");
      return run && id
        ? answer(c, await reportExports.cancel(actor, siteId, run, id))
        : notFound(c);
    },
  );

  gate.get(
    "/api/sites/:siteId/report-runs/:id/exports/:exportId/file",
    async (c, { actor, siteId }) => {
      const run = idAt(c, "id");
      const id = idAt(c, "exportId");
      if (!run || !id) return notFound(c);
      const file = await reportExports.file(actor, siteId, run, id);
      if ("error" in file) return answer(c, file);
      const { type, name } = FILES[file.format];
      c.header("Content-Type", type);
      c.header(
        "Content-Disposition",
        `${file.handoff === "preview" ? "inline" : "attachment"}; filename="${name}"`,
      );
      c.header("Cache-Control", "no-store");
      c.header("X-Content-Type-Options", "nosniff");
      return c.body(file.body, 200);
    },
  );
}
