import {
  type PmComplianceRange,
  parsePmComplianceViewSettings,
  pmComplianceRange,
  pmDay,
  siteToday,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import {
  createSavedViewsService,
  type SettingsRefusal,
} from "./saved-views.ts";

export type PmComplianceViewsService = ReturnType<
  typeof createPmComplianceViewsService
>;

/**
 * Why Reports would refuse this range on the site's today, or null. The answer
 * tells the site's day, so check the person may read the site first.
 */
export async function pmViewRangeRefusal(
  db: Pool | PoolClient,
  site: string,
  range: PmComplianceRange,
  now: () => number,
): Promise<SettingsRefusal | { error: "not_found" } | null> {
  const { rows } = await db.query<{ time_zone: string }>(
    "SELECT time_zone FROM site WHERE id = $1 AND deleted_at IS NULL",
    [site],
  );
  const at = rows[0];
  if (!at) return { error: "not_found" };
  const checked = pmComplianceRange(
    range.kind === "days"
      ? { days: String(range.days) }
      : { from: range.from, to: range.to },
    pmDay(siteToday(new Date(now()), at.time_zone)),
  );
  return "problem" in checked
    ? { error: "bad_request", field: "range", problem: checked.problem }
    : null;
}

export const createPmComplianceViewsService = ({
  pool,
  now = Date.now,
}: {
  pool: Pool;
  now?: () => number;
}) =>
  createSavedViewsService({
    pool,
    table: "pm_compliance_view",
    parseSettings: parsePmComplianceViewSettings,
    refuseSettings: (db, site, { range }) =>
      pmViewRangeRefusal(db, site, range, now),
  });
