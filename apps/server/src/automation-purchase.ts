import {
  type PurchaseSuggestion,
  type SuggestPurchaseAction,
  suggestedPurchase,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { KEY_RULE_EVENTS } from "./approval-notices.ts";
import type { TakeAction } from "./automation-engine.ts";
import { emitEvent } from "./events.ts";

/**
 * An automation rule's `Suggest a purchase request` (#1502). The rule's run is
 * the suggestion: it keeps the part and the quantity, and nothing about a
 * vendor, a bin or a price. A Storekeeper opens it in the request form, and
 * the request they submit carries the run's id as its `operation_id`, which
 * makes a suggestion good for one request.
 */

type Db = Pick<Pool | PoolClient, "query">;

/** A part a site may ask for: its own or its organisation's, and not removed. */
async function canAskFor(db: Db, site: string, part: string) {
  const { rowCount } = await db.query(
    `SELECT 1 FROM part p JOIN site s ON s.organisation_id = p.organisation_id
     WHERE p.id = $1 AND s.id = $2 AND p.deleted_at IS NULL
       AND (p.site_id IS NULL OR p.site_id = s.id)`,
    [part, site],
  );
  return !!rowCount;
}

/** The code and name of the part the run `n.record_id` suggested. */
export const SUGGESTED_PART = `
  SELECT part.code, part.name FROM automation_rule_run run
  CROSS JOIN LATERAL jsonb_array_elements(run.did) one
  JOIN part ON part.id::text = one ->> 'part_id'
  WHERE run.id = n.record_id AND one ->> 'kind' = 'suggest_purchase'
  LIMIT 1`;

/** Tells the site's Storekeepers, once for the run. It does nothing when the part can't be asked for now. */
export async function suggestPurchase(
  tx: Parameters<TakeAction>[0],
  { id, rule, event }: Parameters<TakeAction>[1],
  action: SuggestPurchaseAction,
) {
  if (!(await canAskFor(tx.client, rule.site_id, action.part))) return null;
  await emitEvent(tx, {
    kind: "purchase_suggested",
    siteId: rule.site_id,
    recordId: id,
    payload: {
      rule_id: rule.id,
      rule_name: rule.name,
      rule_version: rule.version,
      started_by: event.kind,
    },
  });
  return { kind: action.kind, part_id: action.part, units: action.quantity };
}

/**
 * The suggestion a run made, with its rule and author as the audit trail kept
 * them. Null when the run made none, or when its part is gone and nobody had
 * submitted it. A program's key gets nothing of a run that an approval started.
 * It checks no other access.
 */
export async function readSuggestion(
  db: Db,
  run: string,
  reader: string,
): Promise<PurchaseSuggestion | null> {
  const { rows } = await db.query<{
    site_id: string;
    did: unknown;
    rule: string;
    author: string;
    request_id: string | null;
  }>(
    `SELECT run.site_id, run.did, made.source_name AS rule,
            made.source_by_name AS author, request.id AS request_id
     FROM automation_rule_run run
     JOIN site s ON s.id = run.site_id AND s.deleted_at IS NULL
     JOIN audit_entry made ON made.table_name = 'automation_rule_run'
       AND made.record_id = run.id AND made.action = 'create'
     LEFT JOIN purchase_request request
       ON request.site_id = run.site_id AND request.operation_id = run.id
     WHERE run.id = $1
       AND (run.event = ANY ($2::text[]) OR NOT hum_is_agent($3))`,
    [run, KEY_RULE_EVENTS, reader],
  );
  const row = rows[0];
  const suggested = suggestedPurchase(row?.did);
  if (!row || !suggested) return null;
  const { site_id, rule, author, request_id } = row;
  if (request_id === null && !(await canAskFor(db, site_id, suggested.part_id)))
    return null;
  return {
    id: run,
    site_id,
    ...suggested,
    suggested_by: { rule, author },
    request_id,
  };
}

/** Whether a request sent with this operation id comes from a rule's run. */
export async function isRuleRun(db: Db, id: string): Promise<boolean> {
  const { rowCount } = await db.query(
    "SELECT 1 FROM automation_rule_run WHERE id = $1",
    [id],
  );
  return !!rowCount;
}
