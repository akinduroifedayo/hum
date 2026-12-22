import { parsePmComplianceViewSettings } from "@hum/session";
import type { Pool } from "pg";
import { createSavedViewsService } from "./saved-views.ts";

export type PmComplianceViewsService = ReturnType<
  typeof createPmComplianceViewsService
>;

export const createPmComplianceViewsService = ({ pool }: { pool: Pool }) =>
  createSavedViewsService({
    pool,
    table: "pm_compliance_view",
    parseSettings: parsePmComplianceViewSettings,
  });
