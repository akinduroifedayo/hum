import {
  type RaisedByRule,
  type RaiseMatch,
  type RaiseOutcome,
  readAutomationRuleInput,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { KEY_RULE_EVENTS } from "./approval-notices.ts";

type Db = Pool | PoolClient;

/** The most matches a work order's page is sent. Its count is of them all. */
const MATCHES_MAX = 500;

/**
 * The rule behind a work order and what it matched, or null when no rule
 * raised it. The caller has checked that `reader` may open the work order, and
 * says whether they build the site's rules. A program's key gets no match that
 * an approval started, and nothing of a rule that raised the work for one.
 */
export async function raisedByRule(
  db: Db,
  workOrderId: string,
  reader: string,
  builds = false,
): Promise<RaisedByRule | null> {
  const made = await db.query<{
    rule_id: string;
    listed: boolean;
    rule: string;
    author: string;
  }>(
    `SELECT source_id AS rule_id, source_name AS rule, source_by_name AS author,
            EXISTS (SELECT 1 FROM automation_rule r
                    WHERE r.id = source_id AND r.deleted_at IS NULL) AS listed
     FROM audit_entry
     WHERE table_name = 'work_order' AND record_id = $1
       AND action = 'create' AND source = 'automation_rule'`,
    [workOrderId],
  );
  const from = made.rows[0];
  if (!from) return null;
  // The rule as the run's version had it, which an edit since leaves alone.
  const { rows } = await db.query<
    RaiseMatch & { did: RaiseOutcome["did"]; again: number; rule: unknown }
  >(
    `SELECT run.event_id, done ->> 'did' AS did,
            to_char(coalesce(r.recorded_at, run.created_at) AT TIME ZONE 'UTC',
                    'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at,
            CASE WHEN r.id IS NOT NULL THEN jsonb_build_object(
              'meter', m.name, 'value', r.value, 'unit', m.unit) END AS reading,
            count(*) FILTER (WHERE done ->> 'did' = 'matched_again') OVER ()::int AS again,
            CASE WHEN done ->> 'did' = 'raised' THEN (
              SELECT e.after_value FROM audit_entry e
              WHERE e.table_name = 'automation_rule' AND e.record_id = run.rule_id
                AND (e.after_value ->> 'version')::int = run.rule_version
              ORDER BY e.id DESC LIMIT 1) END AS rule
     FROM automation_rule_run run
     CROSS JOIN LATERAL jsonb_array_elements(run.did) WITH ORDINALITY AS x (done, position)
     LEFT JOIN meter_reading r ON r.id = (done ->> 'reading_id')::uuid
     LEFT JOIN meter m ON m.id = r.meter_id
     WHERE run.did @> jsonb_build_array(jsonb_build_object('work_order_id', $2::text))
       AND run.rule_id = $1 AND done ->> 'kind' = 'raise_work_order'
       AND done ->> 'work_order_id' = $2
       AND (run.event = ANY ($4::text[]) OR NOT hum_is_agent($5))
     ORDER BY done ->> 'did' = 'raised' DESC, run.created_at DESC, run.sync_seq DESC, x.position DESC
     LIMIT $3`,
    [from.rule_id, workOrderId, MATCHES_MAX + 1, KEY_RULE_EVENTS, reader],
  );
  const matchOf = ({ event_id, at, reading }: RaiseMatch): RaiseMatch => ({
    event_id,
    at,
    reading,
  });
  const raised = rows.find(({ did }) => did === "raised");
  if (!raised) {
    const { rows: who } = await db.query<{ program: boolean }>(
      "SELECT hum_is_agent($1) AS program",
      [reader],
    );
    if (who[0]?.program) return null;
  }
  const then = readAutomationRuleInput(raised?.rule);
  return {
    ...(builds && from.listed ? { rule_id: from.rule_id } : {}),
    rule: from.rule,
    author: from.author,
    match: raised ? matchOf(raised) : null,
    limits:
      "rule" in then
        ? then.rule.conditions.flatMap((c) =>
            c.kind === "reading"
              ? [{ is: c.value.is, limit: c.value.limit, unit: c.value.unit }]
              : [],
          )
        : [],
    again: rows[0]?.again ?? 0,
    matched_again: rows
      .filter(({ did }) => did === "matched_again")
      .slice(0, MATCHES_MAX)
      .map(matchOf),
  };
}
