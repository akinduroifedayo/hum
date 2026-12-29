import { type ActorTx, createRecord, type RecordFields } from "@hum/db";
import {
  computeUnitPrice,
  formatMinor,
  type PurchaseJob,
  type PurchaseOffer,
  type PurchaseOrderStatus,
  type PurchaseRequestStatus,
  type PurchaseTerms,
  type TitleBy,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { withTitleBy } from "./agent-fields.ts";

export type PurchaseDb = Pool | PoolClient;

export async function lockPurchasing(
  tx: ActorTx,
  site: string,
  write: boolean,
) {
  await tx.client.query(
    `SELECT ${write ? "pg_advisory_xact_lock" : "pg_advisory_xact_lock_shared"}(
       hashtextextended('purchasing:' || $1::uuid::text, 0))`,
    [site],
  );
}

export interface RequestRow extends RecordFields {
  site_id: string;
  code: string;
  /** The draft it was sent from; for one a rule suggested, the rule's run. */
  operation_id: string | null;
  part_bin_id: string | null;
  line_kind: "stock" | "item" | "service";
  destination_work_order_id: string | null;
  part_id: string;
  terms_id: string;
  requested_units: string;
  status: PurchaseRequestStatus;
}

export interface OrderRow extends RecordFields {
  site_id: string;
  code: string;
  request_id: string;
  part_id: string;
  terms_id: string;
  status: PurchaseOrderStatus;
}

interface HistoryRow extends RecordFields {
  terms_id: string;
  order_id: string | null;
  action: HistoryAction;
  record_version: number;
  status: PurchaseOrderStatus;
  reason: string | null;
  limits_enabled: boolean | null;
  ceiling_minor: string | null;
}

export interface BinRow {
  id: string;
  part_id: string;
  storeroom_id: string;
  bin_name: string;
  on_order: string;
}

interface TermsRow {
  id: string;
  part_vendor_id: string;
  vendor_id: string;
  currency: string;
  pack_size: number;
  whole_pack_only: boolean;
  pack_price: string;
  lead_time_days: number | null;
  stock_units: string;
  total_minor: string;
  expected_date: string | null;
}

export interface SavedTerms extends PurchaseTerms {
  id: string;
  part_vendor_id: string;
  currency: string;
  lead_time_days: number | null;
}

type HistoryAction =
  | "submitted"
  | "created"
  | "edited"
  | "approved"
  | "rejected"
  | "dispatched";

const termsProjection = `id, part_vendor_id, vendor_id, currency, pack_size,
  whole_pack_only, pack_price, lead_time_days, stock_units, total_minor,
  expected_date::text AS expected_date`;

function toTerms(row: TermsRow): SavedTerms {
  const units = Number(row.stock_units);
  return {
    ...row,
    stock_units: units,
    packs: row.whole_pack_only ? units / row.pack_size : null,
    total_cost: formatMinor(BigInt(row.total_minor)),
    ...computeUnitPrice(row.pack_price, row.pack_size),
  };
}

/** Site is `$1`. Accepted held units post in their own receipts (#1113). */
export function amendedUnitsSql(
  terms: string,
  line: string,
  allocated: string,
) {
  return `${terms}.stock_units + COALESCE((
    SELECT sum(r.accepted_units) FROM purchase_receipt r
    WHERE r.site_id = $1 AND r.held_source_receipt_id IS NOT NULL
      AND (CASE WHEN ${allocated} THEN r.allocation_id ELSE r.order_id END) = ${line}
  ), 0)`;
}

/** Each dispatched line and what is still due on it. Site is `$1`. */
export const receivableLinesSql = `SELECT o.id, o.code, 'order' AS kind,
    o.created_by AS buyer, o.created_at, o.request_id, v.name AS vendor, t.expected_date,
    t.stock_units - COALESCE(r.accepted, 0) - COALESCE(c.units, 0) AS due
  FROM purchase_order o
  JOIN purchase_terms t ON t.site_id = o.site_id AND t.id = o.terms_id
  JOIN vendor v ON v.id = t.vendor_id
  LEFT JOIN LATERAL (
    SELECT SUM(accepted_units) AS accepted FROM purchase_receipt
    WHERE site_id = o.site_id AND order_id = o.id AND held_source_receipt_id IS NULL
  ) r ON true
  LEFT JOIN purchase_balance_closure c ON c.site_id = o.site_id AND c.order_id = o.id
  WHERE o.site_id = $1 AND o.status = 'dispatched' AND o.deleted_at IS NULL
  UNION ALL
  SELECT o.id, o.code, 'allocation', o.created_by, o.created_at, a.request_id, v.name,
    t.expected_date, t.stock_units - COALESCE(r.accepted, 0) - COALESCE(c.units, 0)
  FROM purchase_allocated_order o
  JOIN purchase_order_allocation a ON a.site_id = o.site_id AND a.order_id = o.id
  JOIN purchase_terms t ON t.site_id = a.site_id AND t.id = a.terms_id
  JOIN vendor v ON v.id = o.vendor_id
  LEFT JOIN LATERAL (
    SELECT SUM(accepted_units) AS accepted FROM purchase_receipt
    WHERE site_id = a.site_id AND allocation_id = a.id AND held_source_receipt_id IS NULL
  ) r ON true
  LEFT JOIN purchase_balance_closure c ON c.site_id = a.site_id AND c.allocation_id = a.id
  WHERE o.site_id = $1 AND o.status = 'dispatched'
    AND o.deleted_at IS NULL AND a.deleted_at IS NULL`;

/** The purchase_terms total_minor check, for any number of units. */
export function lineTotalSql(terms: string, units: string) {
  return `div(2 * ${terms}.pack_price * 100 * (${units}) + ${terms}.pack_size, 2::bigint * ${terms}.pack_size)`;
}

export async function amendedTerms(
  db: PurchaseDb,
  site: string,
  terms: SavedTerms,
  line: string,
  allocated: boolean,
): Promise<SavedTerms> {
  const row = (
    await db.query<{ units: string; total_minor: string }>(
      `SELECT units, ${lineTotalSql("priced", "units")} AS total_minor FROM (
         SELECT t.pack_price, t.pack_size, ${amendedUnitsSql("t", "$3::uuid", "$4::boolean")} AS units
         FROM purchase_terms t WHERE t.site_id = $1 AND t.id = $2
       ) priced`,
      [site, terms.id, line, allocated],
    )
  ).rows[0];
  const units = Number(row?.units);
  if (!row || units === terms.stock_units) return terms;
  return {
    ...terms,
    stock_units: units,
    packs:
      terms.whole_pack_only && units % terms.pack_size === 0
        ? units / terms.pack_size
        : null,
    total_minor: row.total_minor,
    total_cost: formatMinor(BigInt(row.total_minor)),
  };
}

export async function liveBin(
  db: PurchaseDb,
  site: string,
  id: string,
  lock = false,
) {
  const result = await db.query<BinRow>(
    `SELECT pb.id, pb.part_id, pb.storeroom_id, b.name AS bin_name, pb.on_order
     FROM part_bin pb
     JOIN storeroom_bin b ON b.id = pb.bin_id
     JOIN storeroom r ON r.id = pb.storeroom_id
     JOIN part p ON p.id = pb.part_id
     WHERE pb.site_id = $1 AND pb.id = $2 AND pb.deleted_at IS NULL
       AND b.deleted_at IS NULL AND r.deleted_at IS NULL AND p.deleted_at IS NULL
     ${lock ? "FOR UPDATE OF pb FOR SHARE OF b, r, p" : ""}`,
    [site, id],
  );
  return result.rows[0];
}

export async function liveOffer(
  db: PurchaseDb,
  site: string,
  part: string,
  id: string,
  lock = false,
) {
  // i18n-ignore: SQL row lock clause
  const lockClause = lock ? "FOR SHARE OF pv, v" : "";
  const result = await db.query<PurchaseOffer>(
    `SELECT pv.vendor_id, pv.pack_size, pv.whole_pack_only, pv.last_price, pv.lead_time_days
     FROM part_vendor pv JOIN vendor v ON v.id = pv.vendor_id
     JOIN part p ON p.id = pv.part_id AND p.deleted_at IS NULL
     WHERE pv.site_id = $1 AND pv.part_id = $2 AND pv.id = $3
       AND pv.deleted_at IS NULL AND v.deleted_at IS NULL AND pv.last_price IS NOT NULL
     ${lockClause}`,
    [site, part, id],
  );
  return result.rows[0];
}

export async function jobsFor(
  db: PurchaseDb,
  site: string,
  request: string,
): Promise<PurchaseJob[]> {
  const res = await db.query<{ work_order_id: string; units: string }>(
    `SELECT work_order_id, units FROM purchase_request_job
     WHERE site_id = $1 AND request_id = $2 ORDER BY work_order_id`,
    [site, request],
  );
  return res.rows.map((row) => ({ ...row, units: Number(row.units) }));
}

interface WorkName extends TitleBy {
  id: string;
  code: string;
  title: string;
  lead: string | null;
}

/** The readable names of work orders at this site, in code order. */
export async function workNames(
  db: PurchaseDb,
  site: string,
  ids: readonly string[],
): Promise<WorkName[]> {
  if (ids.length === 0) return [];
  const { rows } = await db.query<WorkName>(
    `SELECT w.id, w.code, w.title, p.name AS lead FROM work_order w
     LEFT JOIN person p ON p.id = w.lead_id AND p.deleted_at IS NULL AND p.access_ended_at IS NULL
     WHERE w.site_id = $1 AND w.id = ANY($2::uuid[]) AND w.deleted_at IS NULL
     ORDER BY w.code, w.id`,
    [site, ids],
  );
  return withTitleBy(db, rows, (w) => w.id);
}

/** Adds the code and title to jobs a person reads. Writes keep the plain jobs. */
export async function namedJobs(
  db: PurchaseDb,
  site: string,
  jobs: readonly PurchaseJob[],
): Promise<PurchaseJob[]> {
  const names = new Map(
    (
      await workNames(
        db,
        site,
        jobs.map(({ work_order_id }) => work_order_id),
      )
    ).map((work) => [work.id, work]),
  );
  return jobs.map((job) => {
    const work = names.get(job.work_order_id);
    return work
      ? {
          ...job,
          code: work.code,
          title: work.title,
          ...(work.title_by && { title_by: work.title_by }),
        }
      : job;
  });
}

export async function liveJobs(
  db: PurchaseDb,
  site: string,
  ids: readonly string[],
  lock: boolean,
) {
  // i18n-ignore: SQL row lock clause
  const lockClause = lock ? "FOR SHARE" : "";
  if (ids.length === 0) return [];
  return (
    await db.query<{ id: string; lead_id: string | null }>(
      `SELECT id, lead_id FROM work_order
     WHERE site_id = $1 AND id = ANY($2::uuid[]) AND deleted_at IS NULL
     ORDER BY id ${lockClause}`,
      [site, ids],
    )
  ).rows;
}

export async function stockPosition(db: PurchaseDb, site: string, bin: BinRow) {
  const stock = await db.query<{ available: string; on_order: string }>(
    `SELECT coalesce(sum(pb.on_hand - pb.reserved), 0) AS available,
              coalesce(sum(pb.on_order), 0) AS on_order
       FROM part_bin pb JOIN storeroom_bin b ON b.id = pb.bin_id
       WHERE pb.site_id = $1 AND pb.storeroom_id = $2 AND pb.part_id = $3
         AND pb.deleted_at IS NULL AND b.deleted_at IS NULL`,
    [site, bin.storeroom_id, bin.part_id],
  );
  const pipeline = await db.query<{ pending: string }>(
    `WITH matching AS (
         SELECT q.* FROM purchase_request q
         JOIN part_bin pb ON pb.id = q.part_bin_id AND pb.site_id = q.site_id
         WHERE q.site_id = $1 AND pb.storeroom_id = $2 AND q.part_id = $3
           AND q.deleted_at IS NULL AND pb.deleted_at IS NULL
       ), allocated AS (
         SELECT a.request_id, sum(a.assigned_units) AS assigned,
                coalesce(sum(t.stock_units) FILTER (WHERE o.status <> 'dispatched'), 0) AS supplied
         FROM matching q
         JOIN purchase_order_allocation a ON a.site_id = q.site_id AND a.request_id = q.id
         JOIN purchase_allocated_order o ON o.site_id = a.site_id AND o.id = a.order_id
         JOIN purchase_terms t ON t.site_id = a.site_id AND t.id = a.terms_id
         WHERE o.status IN ('pending', 'approved', 'dispatched')
           AND o.deleted_at IS NULL AND a.deleted_at IS NULL
         GROUP BY a.request_id
       )
       SELECT coalesce(sum(CASE
         WHEN o.status IN ('pending', 'approved') THEN t.stock_units
         WHEN o.id IS NOT NULL OR q.status NOT IN ('pending', 'approved') THEN 0
         WHEN a.request_id IS NOT NULL THEN a.supplied + greatest(0, q.requested_units - a.assigned)
         ELSE t.stock_units
       END), 0) AS pending
       FROM matching q
       LEFT JOIN purchase_order o ON o.site_id = q.site_id AND o.request_id = q.id
       JOIN purchase_terms t ON t.site_id = q.site_id AND t.id = coalesce(o.terms_id, q.terms_id)
       LEFT JOIN allocated a ON a.request_id = q.id`,
    [site, bin.storeroom_id, bin.part_id],
  );
  return {
    available: Number(stock.rows[0]?.available ?? 0),
    onOrder: Number(stock.rows[0]?.on_order ?? 0),
    pending: Number(pipeline.rows[0]?.pending ?? 0),
  };
}

export async function loadTerms(
  db: PurchaseDb,
  site: string,
  id: string,
): Promise<SavedTerms> {
  const row = (
    await db.query<TermsRow>(
      `SELECT ${termsProjection} FROM purchase_terms WHERE site_id = $1 AND id = $2`,
      [site, id],
    )
  ).rows[0];
  if (!row) throw new Error("missing purchase terms");
  return toTerms(row);
}

export async function saveTerms(
  tx: ActorTx,
  input: {
    site: string;
    part: string;
    offer: string;
    currency: string;
    leadTime: number | null;
    terms: PurchaseTerms;
  },
) {
  const { site, part, offer, currency, leadTime, terms } = input;
  return createRecord(tx, "purchase_terms", {
    site_id: site,
    part_id: part,
    part_vendor_id: offer,
    vendor_id: terms.vendor_id,
    currency,
    pack_size: terms.pack_size,
    whole_pack_only: terms.whole_pack_only,
    pack_price: terms.pack_price,
    lead_time_days: leadTime,
    stock_units: terms.stock_units,
    total_minor: terms.total_minor,
    expected_date: terms.expected_date,
  });
}

export async function getRequest(
  db: PurchaseDb,
  site: string,
  id: string,
  lock = false,
) {
  return (
    await db.query<RequestRow>(
      `SELECT * FROM purchase_request WHERE site_id = $1 AND id = $2 ${lock ? "FOR UPDATE" : ""}`,
      [site, id],
    )
  ).rows[0];
}

export async function getOrder(
  db: PurchaseDb,
  site: string,
  request: string,
  lock = false,
) {
  return (
    await db.query<OrderRow>(
      `SELECT * FROM purchase_order WHERE site_id = $1 AND request_id = $2 ${lock ? "FOR UPDATE" : ""}`,
      [site, request],
    )
  ).rows[0];
}

export async function recordPurchaseHistory(
  tx: ActorTx,
  request: RequestRow,
  order: OrderRow | null,
  action: HistoryAction,
  decision?: {
    reason: string | null;
    limitsEnabled: boolean;
    ceiling: bigint | null;
  },
) {
  const subject = order ?? request;
  await createRecord(tx, "purchase_history", {
    site_id: request.site_id,
    request_id: request.id,
    order_id: order?.id ?? null,
    part_id: request.part_id,
    terms_id: subject.terms_id,
    record_version: subject.version,
    action,
    status: subject.status,
    reason: decision?.reason ?? null,
    limits_enabled: decision?.limitsEnabled ?? null,
    ceiling_minor: decision?.ceiling?.toString() ?? null,
  });
}

/** A later editor cannot clear an earlier editor's conflict on pending terms. */
export async function editedSinceApproval(
  db: PurchaseDb,
  order: OrderRow,
  person: string,
) {
  const result = await db.query(
    `SELECT 1 FROM purchase_history h
     WHERE h.site_id = $1 AND h.order_id = $2 AND h.action IN ('created', 'edited')
       AND h.created_by = $3 AND h.record_version > COALESCE((
         SELECT max(record_version) FROM purchase_history
         WHERE site_id = $1 AND order_id = $2 AND status = 'approved' AND action IN ('created', 'approved')
       ), 0)
     LIMIT 1`,
    [order.site_id, order.id, person],
  );
  return result.rows.length > 0;
}

export async function pendingSince(db: PurchaseDb, order: OrderRow) {
  const result = await db.query<{ version: number }>(
    `SELECT coalesce(max(record_version), 0) + 1 AS version FROM purchase_history
     WHERE site_id = $1 AND order_id = $2 AND status = 'approved'`,
    [order.site_id, order.id],
  );
  return result.rows[0]?.version ?? order.version;
}

export async function alreadyNotified(
  db: PurchaseDb,
  order: OrderRow,
  person: string,
) {
  const result = await db.query(
    `SELECT 1 FROM hum_event
     WHERE site_id = $1 AND record_id = $2 AND kind = 'purchase_request_needs_approval'
       AND payload->>'order_id' = $3 AND payload->>'person_id' = $4
       AND (payload->>'order_version')::integer >= $5 LIMIT 1`,
    [
      order.site_id,
      order.request_id,
      order.id,
      person,
      await pendingSince(db, order),
    ],
  );
  return result.rows.length > 0;
}

export async function approvalCeiling(
  db: PurchaseDb,
  request: RequestRow,
  order: OrderRow | null,
) {
  const row = (
    await db.query<{ ceiling_minor: string | null; created_by: string }>(
      `SELECT ceiling_minor, created_by FROM purchase_history
     WHERE site_id = $1 AND request_id = $2 AND action = 'approved'
       AND (order_id IS NOT DISTINCT FROM $3::uuid OR
         (order_id IS NULL AND EXISTS (
           SELECT 1 FROM purchase_history
           WHERE site_id = $1 AND request_id = $2 AND order_id = $3
             AND action = 'created' AND status = 'approved'
         )))
     ORDER BY order_id NULLS LAST, record_version DESC LIMIT 1`,
      [request.site_id, request.id, order?.id ?? null],
    )
  ).rows[0];
  return {
    approved: !!row,
    actor: row?.created_by ?? null,
    ceiling: row?.ceiling_minor == null ? null : BigInt(row.ceiling_minor),
  };
}

export async function purchaseDestination(
  db: PurchaseDb,
  request: Pick<
    RequestRow,
    "line_kind" | "part_id" | "destination_work_order_id" | "site_id"
  >,
) {
  const {
    line_kind,
    part_id,
    destination_work_order_id: work_order_id,
  } = request;
  if (line_kind === "stock" || !work_order_id) return undefined;
  const {
    rows: [work],
  } = await db.query<{ code: string | null; title: string }>(
    "SELECT code, title FROM work_order WHERE id = $1 AND site_id = $2 AND deleted_at IS NULL",
    [work_order_id, request.site_id],
  );
  const [titled] = work
    ? await withTitleBy(db, [work], () => work_order_id)
    : [];
  return {
    line_kind,
    part_id,
    work_order_id,
    ...(work?.code
      ? {
          work_order_code: work.code,
          work_order_title: work.title,
          ...(titled?.title_by && { work_order_title_by: titled.title_by }),
        }
      : {}),
  };
}

export async function purchaseView(
  db: PurchaseDb,
  request: RequestRow,
  order: OrderRow | null,
) {
  const site = request.site_id;
  const historyRows = (
    await db.query<HistoryRow>(
      `SELECT * FROM purchase_history WHERE site_id = $1 AND request_id = $2 ORDER BY sync_seq`,
      [site, request.id],
    )
  ).rows;
  const ids = [
    ...new Set(
      historyRows
        .map((row) => row.terms_id)
        .concat(request.terms_id, order ? [order.terms_id] : []),
    ),
  ];
  const quoteRows = (
    await db.query<TermsRow>(
      `SELECT ${termsProjection} FROM purchase_terms WHERE site_id = $1 AND id = ANY($2::uuid[])`,
      [site, ids],
    )
  ).rows;
  const terms = new Map(quoteRows.map((row) => [row.id, toTerms(row)]));
  const orderTerms = order ? terms.get(order.terms_id) : undefined;
  const destination = await purchaseDestination(db, request);
  return {
    id: request.id,
    code: request.code,
    site_id: site,
    part_bin_id: request.part_bin_id,
    ...(destination && { destination }),
    part_id: request.part_id,
    requester_id: request.created_by,
    requested_units: Number(request.requested_units),
    version: request.version,
    status: request.status,
    terms: terms.get(request.terms_id),
    jobs: await jobsFor(db, site, request.id),
    order: order && {
      id: order.id,
      code: order.code,
      version: order.version,
      status: order.status,
      buyer_id: order.created_by,
      terms:
        orderTerms &&
        (await amendedTerms(db, site, orderTerms, order.id, false)),
    },
    history: historyRows.map((row) => ({
      order_id: row.order_id,
      version: row.record_version,
      action: row.action,
      status: row.status,
      at: row.created_at,
      actor_id: row.created_by,
      reason: row.reason,
      limits_enabled: row.limits_enabled,
      ceiling_minor: row.ceiling_minor,
      terms: terms.get(row.terms_id),
    })),
  };
}
