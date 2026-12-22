import { parseBacklogViewSettings } from "@hum/session";
import type { Pool } from "pg";
import { createSavedViewsService } from "./saved-views.ts";

export type BacklogViewsService = ReturnType<typeof createBacklogViewsService>;

export const createBacklogViewsService = ({ pool }: { pool: Pool }) =>
  createSavedViewsService({
    pool,
    table: "backlog_view",
    parseSettings: parseBacklogViewSettings,
  });
