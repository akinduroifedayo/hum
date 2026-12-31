import {
  parseReportOverviewSettings,
  parseSentPeriod,
  type ReportOverviewSettings,
  splitReportOverviewSettings,
} from "@hum/session";
import type { ReportOverviewViewsService } from "./report-overview-views.ts";
import type { RouteGate } from "./route-gate.ts";
import {
  mountSavedViewRoutes,
  type SavedViewApart,
} from "./saved-view-routes.ts";

/** Tabs opened before the period was kept never ask, and get the shape they know. */
const period: SavedViewApart<ReportOverviewSettings> = {
  read: (c, settings) => {
    const sent = parseSentPeriod(c.req.query("period"));
    return sent && { ...settings, period: sent };
  },
  asked: (c) =>
    c.req.query("with") === "period" || c.req.query("period") !== undefined,
  show: ({ settings, ...view }, asked) => {
    const { layout, period } = splitReportOverviewSettings(settings);
    return { ...view, settings: layout, ...(asked && { period }) };
  },
};

export const mountReportOverviewViewRoutes = (
  gate: RouteGate,
  views: ReportOverviewViewsService,
) =>
  mountSavedViewRoutes(
    gate,
    "/api/sites/:siteId/report-overview-views",
    views,
    parseReportOverviewSettings,
    period,
  );
