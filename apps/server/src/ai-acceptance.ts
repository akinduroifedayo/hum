import {
  type AiFeature,
  aiFeatures,
  isAdditionalAiFeature,
} from "@hum/session";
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

/** What people did with Hum's interval proposals over the last `days` (#526). */
export interface AiProposalsDecided {
  days: number;
  /** Approved as Hum proposed them: approval saves the proposal unchanged. */
  approved: number;
  dismissed: number;
}

export type AiAcceptance = ReturnType<typeof createAiAcceptance>;

/**
 * Each AI feature at a site, whether it is on, and how often its drafts are
 * kept unchanged (AI rule 6), for Managers and Admins. A field counts once
 * its draft is approved, by the last decision on it. Interval proposals count
 * as approved or dismissed (#526). Ask Hum's are handover lines (#1298), by
 * the last decision on each, once there is one: numbers only, never whose.
 * A rule draft (#1505) counts whole, by its one decision.
 */
export function createAiAcceptance(pool: Pool, gateway: AiGateway) {
  return async (
    person: string,
    site: string,
    requested: readonly string[] = [],
  ): Promise<
    | {
        features: {
          feature: AiFeature;
          on: boolean;
          kept: AiKept | null;
          proposals?: AiProposalsDecided;
        }[];
      }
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
    const decided = await pool.query<Omit<AiProposalsDecided, "days">>(
      `SELECT count(*) FILTER (WHERE state = 'approved')::int AS approved,
          count(*) FILTER (WHERE state = 'dismissed')::int AS dismissed
        FROM pm_interval_proposal
        WHERE site_id = $1 AND state <> 'ready'
          AND decided_at > now() - make_interval(days => $2)`,
      [site, DAYS],
    );
    const proposals = decided.rows[0];
    const handovers = await pool.query<Omit<AiKept, "days">>(
      `SELECT count(*)::int AS drafted,
          count(*) FILTER (WHERE decision = 'confirmed')::int AS confirmed,
          count(*) FILTER (WHERE decision = 'edited')::int AS edited,
          count(*) FILTER (WHERE decision = 'rejected')::int AS cleared
        FROM report_handover_line
        WHERE site_id = $1
          AND decided_at > now() - make_interval(days => $2)`,
      [site, DAYS],
    );
    const lines = handovers.rows[0];
    const ruled = await pool.query<Omit<AiKept, "days">>(
      `SELECT count(*)::int AS drafted,
          count(*) FILTER (WHERE decision = 'accepted')::int AS confirmed,
          count(*) FILTER (WHERE decision = 'edited')::int AS edited,
          count(*) FILTER (WHERE decision = 'rejected')::int AS cleared
        FROM automation_rule_draft_decision
        WHERE site_id = $1
          AND created_at > now() - make_interval(days => $2)`,
      [site, DAYS],
    );
    const ruleDrafts = ruled.rows[0];
    const keptOf = (feature: AiFeature): AiKept | null => {
      if (feature === "pm_drafts" && drafts) return { days: DAYS, ...drafts };
      if (feature === "ask_hum" && lines && lines.drafted > 0)
        return { days: DAYS, ...lines };
      if (feature === "rule_drafts" && ruleDrafts && ruleDrafts.drafted > 0)
        return { days: DAYS, ...ruleDrafts };
      return null;
    };
    return {
      features: await Promise.all(
        aiFeatures
          .filter(
            (feature) =>
              !isAdditionalAiFeature(feature) || requested.includes(feature),
          )
          .map(async (feature) => ({
            feature,
            on: await gateway.ready(site, feature),
            kept: keptOf(feature),
            ...(feature === "pm_interval_proposals" &&
              proposals && { proposals: { days: DAYS, ...proposals } }),
          })),
      ),
    };
  };
}
