import type { AiFeature } from "@hum/session";
import type { Pool } from "pg";
import { heldList, rolesAt, siteVisibleTo } from "./access.ts";

/** How people decided what one feature drafted (AI rule 6). */
export interface AiAcceptance {
  feature: AiFeature;
  /** Drafted fields saved as Hum wrote them. */
  confirmed: number;
  edited: number;
  cleared: number;
}

/**
 * For Managers and Admins: how often each feature's drafts are accepted
 * unchanged at the site. The last decision on a field counts, once its
 * record was saved.
 */
export function createAiAcceptance(pool: Pool) {
  return async (
    person: string,
    site: string,
  ): Promise<
    | { features: AiAcceptance[] }
    | { error: "not_found" }
    | { error: "role_refused" }
  > => {
    const visible = await pool.query(
      `SELECT 1 FROM site s WHERE s.id = $2 AND ${siteVisibleTo("$1")}`,
      [person, site],
    );
    if (!visible.rowCount) return { error: "not_found" };
    const roles = heldList(await rolesAt(pool, person, site));
    if (!roles.includes("Manager") && !roles.includes("Admin"))
      return { error: "role_refused" };
    const result = await pool.query<AiAcceptance>(
      // i18n-ignore: SQL query
      `WITH pm_draft AS (
          SELECT DISTINCT ON (f.draft_id, f.field) f.decision
          FROM pm_ai_field f
          JOIN pm_ai_draft d ON d.id = f.draft_id AND d.state = 'approved'
          WHERE f.site_id = $1 AND f.ai_value IS NOT NULL
          ORDER BY f.draft_id, f.field, f.seq DESC),
        close_out AS (
          SELECT DISTINCT ON (f.work_order_id, f.field) f.decision
          FROM closeout_ai_field f WHERE f.site_id = $1
          ORDER BY f.work_order_id, f.field, f.sync_seq DESC),
        decided(feature, decision) AS (
          SELECT 'pm_drafts', decision FROM pm_draft
          UNION ALL SELECT 'structured_close_out', decision FROM close_out
          UNION ALL SELECT 'nameplate_reading', n ->> 'decision'
            FROM asset a, jsonb_array_elements(a.nameplate_ai -> 'fields') n
            WHERE a.site_id = $1
          UNION ALL SELECT 'triage_suggestions', s.decision
            FROM request r, LATERAL (VALUES (r.suggestion_urgency_decision),
              (r.suggestion_duplicate_decision)) s(decision)
            WHERE r.site_id = $1)
        SELECT feature,
          count(*) FILTER (WHERE decision IN ('confirmed', 'accepted'))::int AS confirmed,
          count(*) FILTER (WHERE decision = 'edited')::int AS edited,
          count(*) FILTER (WHERE decision IN ('cleared', 'dismissed', 'rejected'))::int AS cleared
        FROM decided
        WHERE decision IN ('confirmed', 'accepted', 'edited', 'cleared', 'dismissed', 'rejected')
        GROUP BY feature ORDER BY feature`,
      [site],
    );
    return { features: result.rows };
  };
}
