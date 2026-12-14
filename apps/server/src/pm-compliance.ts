import { updateRecord, withActor } from "@hum/db";
import { pmComplianceTargetProblem } from "@hum/session";
import type { Pool } from "pg";
import { actAs, mayDo } from "./access.ts";
import { type PmError, pmShared } from "./pms.ts";

// PM compliance by asset, crew and site (#523; PM rules 1, 5, 7 and 9,
// Metric target rules). The site's target, set by an Admin.

const { readablePmSite } = pmShared;

export type PmComplianceService = ReturnType<typeof createPmComplianceService>;

export function createPmComplianceService({
  pool,
}: {
  pool: Pool;
  /** The server's clock, for today at the site. */
  now?: () => number;
}) {
  return {
    async saveTarget(
      person: string,
      site: string,
      raw: unknown,
    ): Promise<{ target_percent: number | null } | PmError> {
      return withActor(pool, person, async (tx) => {
        const held = await readablePmSite(tx.client, person, site);
        if (!held) return { error: "not_found" };
        if (!mayDo(held, "editSites")) return { error: "role_refused" };
        const target =
          typeof raw === "object" && raw !== null && "target_percent" in raw
            ? raw.target_percent
            : undefined;
        const problem = pmComplianceTargetProblem(target);
        if (problem)
          return { error: "bad_request", field: "target_percent", problem };
        await actAs(tx, held, "editSites");
        const found = await tx.client.query<{ id: string }>(
          "SELECT id FROM site WHERE id=$1 AND deleted_at IS NULL FOR NO KEY UPDATE",
          [site],
        );
        if (!found.rows[0]) return { error: "not_found" };
        await updateRecord(tx, "site", site, { pm_compliance_target: target });
        return { target_percent: target as number | null };
      });
    },
  };
}
