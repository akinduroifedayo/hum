import { parseReportOverviewSettings } from "@hum/session";
import type { Pool } from "pg";
import { createSavedViewsService } from "./saved-views.ts";

export type ReportOverviewViewsService = ReturnType<
  typeof createReportOverviewViewsService
>;

export const createReportOverviewViewsService = ({ pool }: { pool: Pool }) =>
  createSavedViewsService({
    pool,
    table: "report_overview_view",
    apart: "period",
    parseSettings: parseReportOverviewSettings,
  });
