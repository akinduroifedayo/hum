import assert from "node:assert/strict";
import type { Pool } from "pg";

/** Whatever way a test asked or decided, Hum raised one event for it, and none for an end. */
export async function eachToldOnce(pool: Pool) {
  const { rows } = await pool.query<{ approval: string; wrong: string }>(
    `SELECT a.id AS approval, e.kinds::text AS wrong
     FROM work_order_approval a
     LEFT JOIN work_order_approval_decision d ON d.approval_id = a.id
     CROSS JOIN LATERAL (
       SELECT coalesce(array_agg(kind ORDER BY kind)
                FILTER (WHERE kind IN ('approval_waiting', 'approval_approved', 'approval_rejected')), '{}') AS kinds
       FROM hum_event WHERE payload ->> 'approval_id' = a.id::text) e
     WHERE e.kinds <> CASE WHEN d.decision IS NULL THEN ARRAY['approval_waiting']
                           ELSE ARRAY['approval_' || d.decision, 'approval_waiting'] END`,
  );
  assert.deepEqual(rows, [], "each approval is told of once");
}
