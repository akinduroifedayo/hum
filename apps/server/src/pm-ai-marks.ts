import {
  type PmDraftDecision,
  type PmDraftPlanKey,
  type PmDraftSource,
  pmDraftPlanKeys,
  samePmDraftValue,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";

type Db = Pool | PoolClient;

/** What an approved draft left on a PM: which fields Hum drafted (AI rule 6). */
export interface PmAiMarks {
  draft_id: string;
  approved_by_name: string;
  approved_at: Date;
  fields: {
    key: string;
    decision: PmDraftDecision;
    decided_by_name: string;
    source: PmDraftSource | null;
    /** Null where Hum found no support and a person typed it. */
    ai_value: unknown;
    saved_value: unknown;
    /** Whether the PM still carries the approved value. */
    current: boolean;
  }[];
}

type MarkedPm = { id: string; checklist: unknown[]; parts: unknown[] } & Record<
  PmDraftPlanKey,
  unknown
>;

export async function aiMarksOf(
  db: Db,
  pm: MarkedPm,
): Promise<PmAiMarks | null> {
  const result = await db.query<{
    draft_id: string;
    approved_by_name: string;
    approved_at: Date;
    fields: Omit<PmAiMarks["fields"][number], "current">[];
  }>(
    // i18n-ignore: SQL query
    `SELECT d.id AS draft_id, d.decided_by_name AS approved_by_name,
        d.decided_at AS approved_at, coalesce((
          SELECT jsonb_agg(jsonb_build_object('key', f.field, 'decision', f.decision,
              'decided_by_name', f.decided_by_name, 'source', f.source,
              'ai_value', f.ai_value, 'saved_value', f.saved_value) ORDER BY f.seq)
          FROM (SELECT DISTINCT ON (x.field) x.*
                FROM pm_ai_field x
                WHERE x.draft_id = d.id
                ORDER BY x.field, x.seq DESC) f
          WHERE f.ai_value IS NOT NULL OR f.saved_value IS NOT NULL), '[]'::jsonb) AS fields
      FROM pm_ai_draft d WHERE d.pm_id = $1`,
    [pm.id],
  );
  const draft = result.rows[0];
  if (!draft) return null;
  const carries = (key: string, value: unknown) => {
    const [list] = key.split(".");
    if (list === "checklist" || list === "parts")
      return pm[list].some((item) => samePmDraftValue(item, value));
    const plan = pmDraftPlanKeys.find((k) => k === key);
    return plan !== undefined && samePmDraftValue(pm[plan], value);
  };
  return {
    ...draft,
    fields: draft.fields.map((field) => ({
      ...field,
      current:
        field.decision !== "cleared" && carries(field.key, field.saved_value),
    })),
  };
}

/** The documents among a PM's instructions that another PM owns. */
export async function linkedProcedures(
  db: Db,
  pmId: string,
): Promise<string[]> {
  const result = await db.query<{ document_id: string }>(
    `SELECT document_id FROM pm_procedure
      WHERE pm_id = $1 AND deleted_at IS NULL ORDER BY created_at, id`,
    [pmId],
  );
  return result.rows.map((row) => row.document_id);
}
