import {
  isIsoDate,
  type PartMovementKind,
  partMovementKinds,
} from "@hum/session";
import type { Pool } from "pg";
import { partMovementId } from "./part-movement-input.ts";

function usageInstant(value: string | undefined) {
  if (
    !value ||
    !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?Z$/.test(
      value,
    ) ||
    !isIsoDate(value.slice(0, 10)) ||
    value.startsWith("0000")
  )
    return null;
  return value.replace(
    /(?:\.(\d+))?Z$/,
    (_, fraction = "") => `.${fraction.padEnd(6, "0")}Z`,
  );
}

export function partUsageScope(query: Record<string, string | undefined>) {
  const storeroom = partMovementId(query.storeroom_id);
  const from = usageInstant(query.from);
  const until = usageInstant(query.until);
  const limit = query.limit === undefined ? 25 : Number(query.limit);
  const mode = query.mode ?? "usage";
  const [at, id, kind, extra] = query.cursor?.split("|") ?? [];
  const cursorAt = usageInstant(at);
  const cursorId = partMovementId(id);
  const cursorKind = partMovementKinds.find((value) => value === kind) ?? null;
  if (
    !storeroom ||
    !from ||
    !until ||
    from >= until ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 100 ||
    (mode !== "usage" && mode !== "all") ||
    (query.cursor !== undefined &&
      (!cursorAt || !cursorId || !cursorKind || extra !== undefined))
  )
    return null;
  return {
    storeroom,
    from,
    until,
    limit,
    mode,
    cursorAt,
    cursorId,
    cursorKind,
  };
}

export type PartUsageScope = NonNullable<ReturnType<typeof partUsageScope>>;

interface UsageMovement {
  id: string;
  kind: PartMovementKind;
  original_issue: {
    id: string;
    made_at: string;
    quantity: string;
    amount: string | null;
    currency: string | null;
  } | null;
  storeroom_name: string;
  bin_id: string;
  bin_name: string;
  made_at: string;
  created_at: string;
  quantity: string;
  counted_in_id: string | null;
  pending: boolean | null;
  amount: string | null;
  currency: string | null;
  source_ref: string | null;
  work_order_id: string | null;
  work_order_code: string | null;
  asset_id: string | null;
  asset_name: string | null;
}

export async function readPartUsage(
  pool: Pool,
  site: string,
  part: string,
  scope: PartUsageScope,
  visibility: { receipt: boolean; transferCost: boolean },
) {
  const { rows } = await pool.query<{
    issued: string;
    returned: string;
    net_used: string;
    movements: UsageMovement[];
  }>(
    `WITH visible_part AS (
       SELECT p.id, sr.name AS storeroom_name, s.currency
       FROM part p
       JOIN site s ON s.id = $1 AND p.organisation_id = s.organisation_id
       JOIN storeroom sr ON sr.site_id = s.id AND sr.id = $3
       WHERE p.id = $2 AND p.deleted_at IS NULL
         AND (p.site_id IS NULL OR p.site_id = s.id)
     ), bins AS (
       SELECT b.id, b.bin_id, sb.name AS bin_name, p.storeroom_name, p.currency
       FROM part_bin b
       JOIN visible_part p ON p.id = b.part_id
       JOIN storeroom_bin sb ON sb.id = b.bin_id
       WHERE b.site_id = $1 AND b.storeroom_id = $3
     ), entries (
       id, kind, part_bin_id, made_at, created_at, quantity, amount, currency, source_ref
     ) AS (
       SELECT m.id, CASE WHEN m.issue_id IS NULL THEN 'issue' ELSE 'return' END,
              b.id, m.made_at, m.created_at, m.quantity, m.amount, m.currency, NULL::text
       FROM bins b JOIN part_movement m ON m.part_bin_id = b.id AND m.site_id = $1
       UNION ALL
       SELECT o.id, 'opening', b.id, o.created_at, o.created_at, o.quantity,
              o.total_value, o.currency, o.source_ref
       FROM bins b JOIN part_opening_balance o ON o.part_bin_id = b.id
       WHERE $10 AND o.site_id = $1
       UNION ALL
       SELECT r.id, 'receipt', b.id, r.created_at, r.created_at, r.accepted_units::numeric,
              CASE WHEN $11 THEN r.receipt_value END, CASE WHEN $11 THEN b.currency END,
              CASE WHEN $11 THEN r.request_id::text END
       FROM bins b JOIN purchase_request q ON q.part_bin_id = b.id AND q.site_id = $1
       JOIN purchase_receipt r ON r.site_id = q.site_id AND r.request_id = q.id
       WHERE $10 AND r.accepted_units > 0
       UNION ALL
       SELECT c.id, 'count', b.id, c.counted_at, c.created_at,
              c.counted_on_hand - c.previous_on_hand, c.variance, b.currency, c.reason
       FROM bins b JOIN part_bin_count c ON c.part_bin_id = b.id
       WHERE $10 AND c.site_id = $1
       UNION ALL
       SELECT r.count_id, 'count_reversal', b.id, r.reversed_at, r.created_at,
              r.adjustment, r.variance, b.currency, r.reason
       FROM bins b JOIN part_bin_count_reversal r ON r.part_bin_id = b.id
       WHERE $10 AND r.site_id = $1
       UNION ALL
       SELECT t.id, 'transfer_out', b.id, t.dispatched_at, t.created_at, -t.quantity,
              CASE WHEN $12 THEN t.original_value END, CASE WHEN $12 THEN t.original_currency END,
              NULL
       FROM bins b JOIN part_transfer t ON t.source_part_bin_id = b.id
       WHERE $10 AND t.site_id = $1
       UNION ALL
       SELECT t.id, 'transfer_in', b.id, t.received_at, t.updated_at, t.quantity,
              CASE WHEN $12 THEN t.converted_value END, CASE WHEN $12 THEN t.receiving_currency END,
              NULL
       FROM bins b JOIN part_transfer t ON t.destination_part_bin_id = b.id
       WHERE $10 AND t.destination_site_id = $1 AND t.received_at IS NOT NULL
     ), scoped AS (
       SELECT * FROM entries
       WHERE made_at >= $4::timestamptz AND made_at < $5::timestamptz
     ), totals AS (
       SELECT coalesce(sum(quantity) FILTER (WHERE kind = 'issue'), 0.000) AS issued,
              coalesce(sum(quantity) FILTER (WHERE kind = 'return'), 0.000) AS returned
       FROM scoped
     ), page AS (
       SELECT *
       FROM scoped
       WHERE $6::timestamptz IS NULL
          OR (made_at, id, kind) < ($6::timestamptz, $7::uuid, $8::text)
       ORDER BY made_at DESC, id DESC, kind DESC
       LIMIT $9
     ), details AS (
       SELECT e.id, e.kind, b.bin_id, b.bin_name, b.storeroom_name,
              e.quantity::text, e.amount::text, e.currency,
              coalesce(e.source_ref, m.cost_centre) AS source_ref,
              w.id AS work_order_id, w.code AS work_order_code,
              CASE WHEN i.id IS NOT NULL THEN json_build_object(
                'id', i.id,
                'made_at', to_char(i.made_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
                'quantity', i.quantity::text,
                'amount', i.amount::text, 'currency', i.currency
              ) END AS original_issue,
              a.id AS asset_id, a.name AS asset_name,
              m.counted_in_id, m.pending, e.created_at,
              to_char(e.made_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS made_at
       FROM page e
       JOIN bins b ON b.id = e.part_bin_id
       LEFT JOIN part_movement m ON e.kind IN ('issue', 'return') AND m.id = e.id
       LEFT JOIN part_movement i ON i.id = m.issue_id AND i.site_id = $1
         AND i.part_bin_id = b.id AND i.issue_id IS NULL
       LEFT JOIN work_order w ON w.id = m.work_order_id AND w.site_id = $1 AND w.deleted_at IS NULL
       LEFT JOIN asset a ON a.id = m.asset_id AND a.site_id = $1 AND a.deleted_at IS NULL
     )
     SELECT issued::text, returned::text, (issued - returned)::text AS net_used,
            (SELECT coalesce(json_agg(details ORDER BY made_at DESC, id DESC, kind DESC), '[]')
             FROM details) AS movements
     FROM totals WHERE EXISTS (SELECT 1 FROM visible_part)`,
    [
      site,
      part,
      scope.storeroom,
      scope.from,
      scope.until,
      scope.cursorAt,
      scope.cursorId,
      scope.cursorKind,
      scope.limit + 1,
      scope.mode === "all",
      visibility.receipt,
      visibility.transferCost,
    ],
  );
  const row = rows[0];
  if (!row) return { error: "not_found" } as const;
  const movements = row.movements.slice(0, scope.limit);
  const last = movements.at(-1);
  return {
    movements,
    usage: {
      issued: row.issued,
      returned: row.returned,
      net_used: row.net_used,
    },
    next_cursor:
      last && row.movements.length > scope.limit
        ? `${last.made_at}|${last.id}|${last.kind}`
        : null,
  };
}
