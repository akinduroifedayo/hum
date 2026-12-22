import { parseReportOverviewSettings } from "@hum/session";
import type { ReportOverviewViewsService } from "./report-overview-views.ts";
import type { RouteGate } from "./route-gate.ts";
import { mountSavedViewRoutes } from "./saved-view-routes.ts";

export const mountReportOverviewViewRoutes = (
  gate: RouteGate,
  views: ReportOverviewViewsService,
) =>
  mountSavedViewRoutes(
    gate,
    "/api/sites/:siteId/report-overview-views",
    views,
    parseReportOverviewSettings,
  );
