import { type AiFeature, aiFeatures } from "@hum/session";
import type { Pool } from "pg";
import { heldList, rolesAt, siteVisibleTo } from "./access.ts";
import type { AiGateway } from "./ai.ts";

const DAYS = 90;

/** What people did with the fields one feature drafted, over the last `days`. */
export interface AiKept {
  days: number;
  drafted: number;
  /** Saved as Hum wrote them. */
  confirmed: number;
  edited: number;
  cleared: number;
}

export type AiAcceptance = ReturnType<typeof createAiAcceptance>;

/**
 * Each AI feature at a site, whether it is on, and how often its drafts are
 * kept unchanged (AI rule 6), for Managers and Admins. A field counts once
 * its draft is approved, by the last decision on it.
 */
export function createAiAcceptance(pool: Pool, gateway: AiGateway) {
  return async (
    person: string,
    site: string,
  ): Promise<
    | { features: { feature: AiFeature; on: boolean; kept: AiKept | null }[] }
    | { error: "not_found" | "role_refused" }
  > => {
    const visible = await pool.query(
      `SELECT 1 FROM site s WHERE s.id = $2 AND ${siteVisibleTo("$1")}`,
      [person, site],
    );
    if (!visible.rowCount) return { error: "not_found" };
    const roles = heldList(await rolesAt(pool, person, site));
    if (!roles.includes("Manager") && !roles.includes("Admin"))
      return { error: "role_refused" };
    const counted = await pool.query<Omit<AiKept, "days">>(
      `SELECT count(*)::int AS drafted,
          count(*) FILTER (WHERE decision = 'confirmed')::int AS confirmed,
          count(*) FILTER (WHERE decision = 'edited')::int AS edited,
          count(*) FILTER (WHERE decision = 'cleared')::int AS cleared
        FROM (
          SELECT DISTINCT ON (f.draft_id, f.field) f.decision
          FROM pm_ai_field f JOIN pm_ai_draft d ON d.id = f.draft_id
          WHERE d.site_id = $1 AND d.state = 'approved' AND f.ai_value IS NOT NULL
            AND d.decided_at > now() - make_interval(days => $2)
          ORDER BY f.draft_id, f.field, f.seq DESC) last`,
      [site, DAYS],
    );
    const drafts = counted.rows[0];
    return {
      features: await Promise.all(
        aiFeatures.map(async (feature) => ({
          feature,
          on: await gateway.ready(site, feature),
          kept:
            feature === "pm_drafts" && drafts
              ? { days: DAYS, ...drafts }
              : null,
        })),
      ),
    };
  };
}
