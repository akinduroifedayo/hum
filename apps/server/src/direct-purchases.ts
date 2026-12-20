import { type ActorTx, updateRecord } from "@hum/db";
import { refreshPartReadiness } from "./part-reservation-store.ts";
import type { PurchaseDb, RequestRow } from "./purchasing-data.ts";

export async function refreshDirectPurchaseReadiness(
  tx: ActorTx,
  site: string,
  requests: readonly RequestRow[],
) {
  const orders = [
    ...new Set(
      requests.flatMap((request) =>
        request.destination_work_order_id
          ? [request.destination_work_order_id]
          : [],
      ),
    ),
  ].sort();
  for (const id of orders) {
    const locked = await tx.client.query<{
      parts_non_stock_pending: boolean;
      purchase_services_booked: boolean | null;
      parts_direct_purchase_required: boolean;
    }>(
      `SELECT parts_non_stock_pending, purchase_services_booked, parts_direct_purchase_required FROM work_order
       WHERE site_id = $1 AND id = $2 AND deleted_at IS NULL
         AND status NOT IN ('closed', 'cancelled') FOR NO KEY UPDATE`,
      [site, id],
    );
    const current = locked.rows[0];
    if (!current) continue;
    const facts = (
      await tx.client.query<{
        parts_pending: boolean;
        requires_items: boolean;
        services_booked: boolean | null;
      }>(
        `SELECT COALESCE(bool_or(q.line_kind = 'item'), false) AS requires_items,
        COALESCE(bool_or(q.requested_units > COALESCE((
          SELECT sum(r.accepted_units) FROM purchase_receipt r
          WHERE r.site_id = q.site_id AND r.request_id = q.id
        ), 0)) FILTER (WHERE q.line_kind = 'item'), false) AS parts_pending,
        bool_and(q.requested_units <=
          COALESCE((
            SELECT sum(a.assigned_units) FROM purchase_order_allocation a
            JOIN purchase_allocated_order o ON o.site_id = a.site_id AND o.id = a.order_id
            JOIN purchase_service_date d ON d.site_id = a.site_id AND d.allocation_id = a.id
            WHERE a.site_id = q.site_id AND a.request_id = q.id
              AND a.deleted_at IS NULL AND o.deleted_at IS NULL
              AND o.status = 'dispatched' AND d.vendor_date IS NOT NULL
          ), 0) +
          COALESCE((
            SELECT t.stock_units FROM purchase_order o
            JOIN purchase_terms t ON t.site_id = o.site_id AND t.id = o.terms_id
            JOIN purchase_service_date d ON d.site_id = o.site_id AND d.order_id = o.id
            WHERE o.site_id = q.site_id AND o.request_id = q.id
              AND o.deleted_at IS NULL AND o.status = 'dispatched' AND d.vendor_date IS NOT NULL
          ), 0)
        ) FILTER (WHERE q.line_kind = 'service') AS services_booked
       FROM purchase_request q
       WHERE q.site_id = $1 AND q.destination_work_order_id = $2
         AND q.status IN ('pending', 'approved') AND q.deleted_at IS NULL`,
        [site, id],
      )
    ).rows[0];
    if (!facts) continue;

    if (
      facts.parts_pending !== current.parts_non_stock_pending ||
      facts.services_booked !== current.purchase_services_booked ||
      facts.requires_items !== current.parts_direct_purchase_required
    ) {
      await updateRecord(tx, "work_order", id, {
        parts_non_stock_pending: facts.parts_pending,
        purchase_services_booked: facts.services_booked,
        parts_direct_purchase_required: facts.requires_items,
      });
    }
    await refreshPartReadiness(tx, site, [id]);
  }
}

export async function readServiceDate(
  db: PurchaseDb,
  site: string,
  order: string,
  allocation: string | null,
) {
  return (
    await db.query<{
      id: string;
      version: number;
      vendor_date: string | null;
      updated_at: string;
      activity: { at: string; vendor_date: string | null; version: number }[];
    }>(
      `SELECT d.id, d.version, d.vendor_date::text, d.updated_at,
            COALESCE((
              SELECT jsonb_agg(jsonb_build_object(
                'at', e.created_at, 'vendor_date', e.after_value -> 'vendor_date',
                'version', e.after_value -> 'version'
              ) ORDER BY e.id DESC)
              FROM audit_entry e WHERE e.table_name = 'purchase_service_date'
                AND e.site_id = d.site_id AND e.record_id = d.id
            ), '[]'::jsonb) AS activity
     FROM purchase_service_date d
     WHERE d.site_id = $1 AND d.order_id IS NOT DISTINCT FROM $2::uuid
       AND d.allocation_id IS NOT DISTINCT FROM $3::uuid`,
      [site, allocation ? null : order, allocation],
    )
  ).rows[0];
}

export async function directPurchaseCostRows(
  db: PurchaseDb,
  workOrders: readonly string[],
  mayLink = false,
) {
  if (workOrders.length === 0) return [];
  const { rows } = await db.query<{
    id: string;
    work_order_id: string;
    kind: "parts" | "services";
    order_id: string;
    order_code: string | null;
    allocated: boolean;
    name: string;
    amount: string;
    units: number;
    recorded_at: Date;
  }>(
    `WITH received AS (
       SELECT r.id, q.destination_work_order_id AS work_order_id,
              CASE q.line_kind WHEN 'service' THEN 'services' ELSE 'parts' END AS kind,
              COALESCE(r.order_id, a.order_id) AS order_id,
              COALESCE(o.code, ao.code) AS order_code,
              r.allocation_id IS NOT NULL AS allocated, p.name,
              r.accepted_units::bigint AS units, r.created_at AS recorded_at, r.receipt_value,
              sum(r.receipt_value) OVER (
                PARTITION BY r.site_id, r.order_id, r.allocation_id
                ORDER BY r.created_at, r.id ROWS UNBOUNDED PRECEDING
              ) AS running
       FROM purchase_receipt r
       JOIN purchase_request q ON q.site_id = r.site_id AND q.id = r.request_id
       JOIN part p ON p.id = q.part_id
       LEFT JOIN purchase_order o ON o.site_id = r.site_id AND o.id = r.order_id
       LEFT JOIN purchase_order_allocation a ON a.site_id = r.site_id AND a.id = r.allocation_id
       LEFT JOIN purchase_allocated_order ao ON ao.site_id = a.site_id AND ao.id = a.order_id
       WHERE q.destination_work_order_id = ANY($1::uuid[]) AND q.line_kind IN ('item', 'service')
         AND r.accepted_units > 0
     )
     SELECT id, work_order_id, kind, order_id, order_code, allocated, name, units::float8 AS units,
            (round(running, 2) - round(running - receipt_value, 2))::text AS amount, recorded_at
     FROM received ORDER BY recorded_at DESC, id DESC`,
    [workOrders],
  );
  return rows.map(({ recorded_at, order_code, ...row }) => ({
    ...row,
    ...(mayLink && order_code ? { order_code } : {}),
    recorded_at: recorded_at.toISOString(),
  }));
}

export async function serviceBookingsOf(
  db: PurchaseDb,
  site: string,
  workOrder: string,
  mayLink: boolean,
) {
  const { rows } = await db.query<{
    key: string;
    order_id: string | null;
    order_code: string | null;
    allocated: boolean;
    dispatched: boolean;
    dated: boolean;
  }>(
    `WITH services AS (
       SELECT id FROM purchase_request WHERE site_id = $1
         AND destination_work_order_id = $2 AND line_kind = 'service'
         AND status IN ('pending', 'approved') AND deleted_at IS NULL
     ), orders AS (
       SELECT q.id AS request_id, o.id AS key, o.id AS order_id, o.code AS order_code, false AS allocated,
              o.status = 'dispatched' AS dispatched, d.vendor_date IS NOT NULL AS dated,
              t.stock_units AS units
       FROM services q JOIN purchase_order o ON o.request_id = q.id AND o.site_id = $1
       JOIN purchase_terms t ON t.site_id = $1 AND t.id = o.terms_id
       LEFT JOIN purchase_service_date d ON d.site_id = $1 AND d.order_id = o.id
       WHERE o.deleted_at IS NULL AND o.status <> 'rejected'
       UNION ALL
       SELECT q.id, a.id, o.id, o.code, true, o.status = 'dispatched', d.vendor_date IS NOT NULL,
              a.assigned_units
       FROM services q JOIN purchase_order_allocation a ON a.request_id = q.id AND a.site_id = $1
       JOIN purchase_allocated_order o ON o.site_id = $1 AND o.id = a.order_id
       LEFT JOIN purchase_service_date d ON d.site_id = $1 AND d.allocation_id = a.id
       WHERE a.deleted_at IS NULL AND o.deleted_at IS NULL AND o.status <> 'rejected'
     )
     SELECT key::text, order_id, order_code, allocated, dispatched, dated FROM orders
     UNION ALL
     SELECT q.id::text, NULL, NULL, false, false, false FROM services q
       JOIN purchase_request r ON r.id = q.id
       WHERE r.requested_units > COALESCE((SELECT sum(o.units) FROM orders o WHERE o.request_id = q.id), 0)
     ORDER BY key`,
    [site, workOrder],
  );
  return rows.map(
    ({ order_id, order_code, allocated, dispatched, dated }, index) => ({
      key: index,
      order_id: mayLink ? order_id : null,
      ...(mayLink && order_code ? { order_code } : {}),
      allocated: mayLink && allocated,
      dispatched,
      dated,
    }),
  );
}
