import { parsePmComplianceViewSettings } from "@hum/session";
import type { PmComplianceViewsService } from "./pm-compliance-views.ts";
import type { RouteGate } from "./route-gate.ts";
import { mountSavedViewRoutes } from "./saved-view-routes.ts";

export const mountPmComplianceViewRoutes = (
  gate: RouteGate,
  views: PmComplianceViewsService,
) =>
  mountSavedViewRoutes(
    gate,
    "/api/sites/:siteId/pm-compliance-views",
    views,
    parsePmComplianceViewSettings,
  );
