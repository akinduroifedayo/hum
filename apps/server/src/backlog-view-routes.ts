import { parseBacklogViewSettings } from "@hum/session";
import type { BacklogViewsService } from "./backlog-views.ts";
import type { RouteGate } from "./route-gate.ts";
import { mountSavedViewRoutes } from "./saved-view-routes.ts";

export const mountBacklogViewRoutes = (
  gate: RouteGate,
  views: BacklogViewsService,
) =>
  mountSavedViewRoutes(
    gate,
    "/api/sites/:siteId/backlog-views",
    views,
    parseBacklogViewSettings,
  );
