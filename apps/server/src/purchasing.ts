import { createHash, randomUUID } from "node:crypto";
import {
  type ActorTx,
  createRecord,
  type RecordFields,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  can,
  type DirectPurchaseDestination,
  dayIn,
  formatMinor,
  MAX_PURCHASE_UNITS,
  type NewPurchaseRequest,
  type PurchaseAction,
  type PurchaseDecision,
  type PurchaseJob,
  type PurchaseOrderEdit,
  type PurchaseReceiptEntry,
  purchaseApprovalReasons,
  purchaseDemand,
  purchaseIncrease,
  purchaseIncreases,
  purchaseLimitCovers,
  purchaseProjection,
  purchaseTerms,
  type Action as RoleAction,
  type ShortageDelivery,
  type ShortageDeliveryLine,
} from "@hum/session";
import type { Pool } from "pg";
import {
  actAs,
  type HeldRoles,
  mayDo,
  rolesAt,
  siteVisibleTo,
} from "./access.ts";
import { isRuleRun, readSuggestion } from "./automation-purchase.ts";
import {
  readServiceDate,
  refreshDirectPurchaseReadiness,
} from "./direct-purchases.ts";
import { type ChangedRecord, emitEvent } from "./events.ts";
import {
  lockPartReservations,
  reconcilePartBinReservations,
} from "./part-reservation-store.ts";
import { checkPurchaseAllocations } from "./purchase-allocations.ts";
import {
  dispatchedReceiptLine,
  postPurchaseReceipt,
  postPurchaseReceiptDelivery,
} from "./purchase-receipt-posting.ts";
import {
  alreadyNotified,
  amendedTerms,
  amendedUnitsSql,
  approvalCeiling,
  editedSinceApproval,
  getOrder,
  getRequest,
  jobsFor,
  lineTotalSql,
  liveBin,
  liveJobs,
  liveOffer,
  loadTerms,
  lockPurchasing,
  namedJobs,
  type OrderRow,
  type PurchaseDb,
  pendingSince,
  purchaseDestination,
  purchaseView,
  type RequestRow,
  receivableLinesSql,
  recordPurchaseHistory,
  saveTerms,
  stockPosition,
  workNames,
} from "./purchasing-data.ts";
import { decimalText, stockLedger } from "./stock-ledger.ts";
import { roundQty } from "./stock-quantity.ts";
import { readStockAlert } from "./stock-replenishment.ts";

export const PURCHASE_ACTIONS = {
  read: "readPurchases",
  submit: "preparePurchases",
  decide_request: "decidePurchases",
  create_order: "preparePurchases",
  edit_order: "preparePurchases",
  decide_order: "decidePurchases",
  dispatch_fixture: "recordPurchaseDispatch",
  receive: "recordPurchaseReceipt",
  resolve_delivery: "resolvePurchaseDelivery",
  record_service_date: "recordPurchaseServiceDate",
  configure: "configurePurchaseAuthority",
} as const satisfies Record<string, RoleAction>;

type Action = keyof typeof PURCHASE_ACTIONS;

type HeldAmendmentRow = RecordFields & {
  receipt_id: string;
  operation_id: string;
  units: string;
  status: "pending" | "approved" | "rejected" | "accepted";
  order_total_minor: string;
  request_total_minor: string;
  acceptance_operation_id: string | null;
};

interface PurchaseActor {
  personId: string;
  siteId: string;
  held: HeldRoles;
}

interface PurchaseSubject {
  requestId: string;
  requesterId: string;
  buyerId: string | null;
}

interface PurchaseAuthority {
  /** Allowed decision amount in site-currency minor units, when limits are on. */
  ceilingMinor?: bigint;
}

/** Server construction only. Every grant is evaluated with current site and roles. */
export interface PurchasingPolicy {
  persistedAuthority?: boolean;
  authorize(
    actor: PurchaseActor,
    action: Action,
    subject: PurchaseSubject | null,
  ): PurchaseAuthority | null;
  limitsEnabled?(siteId: string, currency: string): boolean;
  requestApprover?(siteId: string, subject: PurchaseSubject): string | null;
  escalationApprover?(siteId: string, subject: PurchaseSubject): string | null;
  approvers?(db: PurchaseDb, siteId: string): Promise<readonly string[]>;
  demand?(
    siteId: string,
    partId: string,
    storeroomId: string,
  ): {
    minimum: number;
    maximum: number;
    shortages: number;
  } | null;
}

export const denyPurchasing: PurchasingPolicy = { authorize: () => null };

/** Ordinary signed-in purchasing, with the site's limits off by default. */
export const signedInPurchasing: PurchasingPolicy = {
  persistedAuthority: true,
  authorize({ held }, action) {
    if (action === "dispatch_fixture") return null;
    return held.site.some((role) => can(role, PURCHASE_ACTIONS[action]))
      ? {}
      : null;
  },
  async approvers(db, site) {
    return (await activePurchaseManagers(db, site)).map(({ id }) => id);
  },
};

async function activePurchaseManagers(db: PurchaseDb, site: string) {
  const { rows } = await db.query<{ id: string; name: string }>(
    `SELECT p.id, p.name FROM site_member m
     JOIN person p ON p.id::text = m.person_id
       AND p.deleted_at IS NULL AND p.access_ended_at IS NULL
     WHERE m.site_id = $1 AND m.deleted_at IS NULL
       AND 'Manager' = ANY(m.roles)
       AND NOT EXISTS (SELECT 1 FROM agent a WHERE a.id = p.id)
     ORDER BY p.id`,
    [site],
  );
  return rows;
}

const errors = {
  not_found: 404,
  role_refused: 403,
  bad_request: 400,
  version_changed: 409,
  invalid_state: 409,
  purchase_limit: 403,
  offer_unavailable: 409,
  stock_capacity: 409,
  invalid_receipt: 400,
  receipt_conflict: 409,
  serialized_stock: 409,
  amendment_pending: 409,
} as const;

export type PurchaseErrorCode = keyof typeof errors;
export const purchaseErrorStatus = errors;
export type PurchaseError = { error: PurchaseErrorCode };

class PurchaseRefusal extends Error {
  readonly code: PurchaseErrorCode;

  constructor(code: PurchaseErrorCode) {
    super(code);
    this.code = code;
  }
}

function requirePurchase<T>(
  value: T | null | undefined | false,
  code: PurchaseErrorCode,
): T {
  if (value === null || value === undefined || value === false)
    throw new PurchaseRefusal(code);
  return value;
}

async function purchaseResult<T>(
  run: () => Promise<T>,
): Promise<T | PurchaseError> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof PurchaseRefusal) return { error: err.code };
    throw err;
  }
}

async function liveActor(
  db: PurchaseDb,
  personId: string,
  siteId: string,
  lock = false,
  write = lock,
) {
  // i18n-ignore: SQL row lock clause
  const lockClause = lock ? "FOR SHARE OF s, p" : "";
  const site = (
    await db.query<{ currency: string; time_zone: string }>(
      `SELECT s.currency, s.time_zone FROM site s
     JOIN person p ON p.id = $1 AND p.deleted_at IS NULL AND p.access_ended_at IS NULL
     WHERE s.id = $2 AND ${siteVisibleTo("$1")}
       AND (NOT $3::boolean OR NOT EXISTS (SELECT 1 FROM agent a WHERE a.id = p.id))
     ${lockClause}`,
      [personId, siteId, write],
    )
  ).rows[0];
  if (!site) return null;
  if (lock) {
    await db.query(
      `SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2
       AND deleted_at IS NULL FOR SHARE`,
      [siteId, personId],
    );
  }
  const held = await rolesAt(db, personId, siteId);
  if (!mayDo(held, "readSiteRecords")) return null;
  return { ...site, personId, siteId, held };
}

function subjectOf(
  request: RequestRow,
  order: OrderRow | null,
): PurchaseSubject {
  return {
    requestId: request.id,
    requesterId: request.created_by,
    buyerId: order?.created_by ?? null,
  };
}

export type PurchaseOrderRead = (
  db: PurchaseDb,
  person: string,
  orderId: string,
) => Promise<boolean>;

export type ReadablePurchaseCommentOrders = (
  db: PurchaseDb,
  person: string,
  site: string,
) => Promise<readonly string[]>;

export type PurchasingNoticeAccess = (
  db: PurchaseDb,
  personId: string,
  requestId: string,
  awaitingDecision: boolean,
  orderId?: string | null,
  orderVersion?: number | null,
  allocatedOrderId?: string | null,
  heldAmendmentId?: string | null,
) => Promise<boolean>;

interface DecisionInput {
  decision: PurchaseDecision;
  reason: string | null;
}

type PurchaseLimits = Record<string, { request: string; order: string }>;

interface PurchaseAuthoritySettings {
  escalation_person_id: string | null;
  limits: PurchaseLimits | null;
}

interface PurchaseAuthorityRow extends PurchaseAuthoritySettings, RecordFields {
  currency: string;
}

async function siteAuthority(db: PurchaseDb, site: string) {
  const { rows } = await db.query<PurchaseAuthorityRow>(
    `SELECT id, currency, version, escalation_person_id, limits
     FROM purchase_authority WHERE site_id = $1`,
    [site],
  );
  return rows[0];
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface AllocationInput {
  request_id: string;
  version: number;
  part_vendor_id: string;
  units: number;
  jobs: readonly { work_order_id: string; units: number }[];
}

interface AllocatedOrderRow extends RecordFields {
  site_id: string;
  code: string;
  vendor_id: string;
  status: OrderRow["status"];
  request_ceiling_minor: string | null;
  order_ceiling_minor: string | null;
  decided_by: string | null;
  decision_reason: string | null;
}

function allocatedOrderView(order: AllocatedOrderRow) {
  return {
    id: order.id,
    code: order.code,
    site_id: order.site_id,
    vendor_id: order.vendor_id,
    status: order.status,
    version: order.version,
    decided_by: order.decided_by,
    decision_reason: order.decision_reason,
  };
}

type OrderDispatch = {
  at: string;
  actor_name: string | null;
  actor_role: string | null;
};

function attachOrderDispatch<
  T extends { order: Record<string, unknown> | null },
>(
  view: T,
  dispatch: OrderDispatch | undefined,
): Omit<T, "order"> & {
  order: (NonNullable<T["order"]> & { dispatch?: OrderDispatch }) | null;
} {
  return {
    ...view,
    order: view.order
      ? { ...view.order, ...(dispatch ? { dispatch } : {}) }
      : null,
  };
}

// Who dispatched an order and when, from its audit trail: the name it
// recorded at the time, else the person's current one.
async function readOrderDispatch(
  db: PurchaseDb,
  site: string,
  tableName: "purchase_order" | "purchase_allocated_order",
  orderId: string,
) {
  const { rows } = await db.query<{
    created_at: Date;
    actor_name: string | null;
    actor_role: string | null;
  }>(
    `SELECT a.created_at, COALESCE(a.actor_name, p.name) AS actor_name, a.actor_role
     FROM audit_entry a
     LEFT JOIN person p ON p.id::text = a.created_by
     WHERE a.site_id = $1 AND a.table_name = $2 AND a.record_id = $3
       AND a.after_value->>'status' = 'dispatched'
       AND a.before_value->>'status' IS DISTINCT FROM 'dispatched'
     ORDER BY a.sync_seq DESC LIMIT 1`,
    [site, tableName, orderId],
  );
  const row = rows[0];
  return row
    ? {
        at: row.created_at.toISOString(),
        actor_name: row.actor_name ?? null,
        actor_role: row.actor_role ?? null,
      }
    : undefined;
}

async function retainedAllocations(
  db: PurchaseDb,
  site: string,
  requests: readonly string[],
) {
  const { rows } = await db.query<{
    request_id: string;
    vendor_id: string;
    assigned_units: number;
    total_minor: string;
    jobs: AllocationInput["jobs"];
  }>(
    `SELECT a.request_id, a.vendor_id, a.assigned_units, t.total_minor,
       COALESCE((SELECT jsonb_agg(jsonb_build_object(
           'work_order_id', j.work_order_id, 'units', j.units))
         FROM purchase_order_allocation_job j WHERE j.allocation_id = a.id), '[]') AS jobs
     FROM purchase_order_allocation a
     JOIN purchase_allocated_order o ON o.id = a.order_id AND o.status <> 'rejected'
     JOIN purchase_terms t ON t.id = a.terms_id
     WHERE a.site_id = $1 AND a.request_id = ANY($2::uuid[])`,
    [site, requests],
  );
  return rows.map((row) => ({
    requestId: row.request_id,
    vendorId: row.vendor_id,
    units: row.assigned_units,
    totalMinor: BigInt(row.total_minor),
    jobs: row.jobs,
  }));
}

export function createPurchasingService({
  pool,
  policy = denyPurchasing,
  fixtureDispatch = false,
  now = () => new Date(),
}: {
  pool: Pool;
  policy?: PurchasingPolicy;
  /** Fixture mode only. There is no supplier transport. */
  fixtureDispatch?: boolean;
  now?: () => Date;
}) {
  async function decisionAuthority(
    db: PurchaseDb,
    actor: LiveActor,
    action: "decide_request" | "decide_order",
    subject: PurchaseSubject,
  ) {
    const grant = policy.authorize(actor, action, subject);
    if (policy.persistedAuthority) {
      const settings = await siteAuthority(db, actor.siteId);
      const limits = settings?.limits ?? null;
      const entry =
        settings?.currency === actor.currency
          ? limits?.[actor.personId.toLowerCase()]
          : undefined;
      return {
        grant,
        enabled: limits !== null,
        ceiling: entry
          ? BigInt(action === "decide_request" ? entry.request : entry.order)
          : null,
      };
    }
    return {
      grant,
      enabled: policy.limitsEnabled?.(actor.siteId, actor.currency) ?? false,
      ceiling: grant?.ceilingMinor ?? null,
    };
  }

  function authority(
    actor: PurchaseActor,
    action: Action,
    subject: PurchaseSubject | null,
  ) {
    return requirePurchase(
      policy.authorize(actor, action, subject),
      "role_refused",
    );
  }

  const mayReceive = (actor: PurchaseActor, subject: PurchaseSubject | null) =>
    policy.authorize(actor, "read", subject) !== null &&
    policy.authorize(actor, "receive", subject) !== null;

  async function allocationAuthority(
    db: PurchaseDb,
    actor: LiveActor,
    buyer: string,
    origins: readonly RequestRow[],
    totals: ReadonlyMap<string, bigint>,
    orderCost: bigint,
  ) {
    const refused = { approval: null, reason: "approver" as const };
    if (!actor.held.site.includes("Manager") || actor.personId === buyer)
      return refused;
    let ceilings: {
      request: bigint | null;
      order: bigint | null;
      enabled: boolean;
    } | null = null;
    for (const request of origins) {
      if (actor.personId === request.created_by) return refused;
      const subject = { ...subjectOf(request, null), buyerId: buyer };
      if (!policy.authorize(actor, "read", subject)) return refused;
      const orderGrant = await decisionAuthority(
        db,
        actor,
        "decide_order",
        subject,
      );
      const requestGrant = await decisionAuthority(
        db,
        actor,
        "decide_request",
        subject,
      );
      const original = await loadTerms(db, request.site_id, request.terms_id);
      const previous = await approvalCeiling(db, request, null);
      const requestCost = totals.get(request.id);
      if (
        requestCost === undefined ||
        !orderGrant.grant ||
        !requestGrant.grant ||
        !previous.approved ||
        original.currency !== actor.currency ||
        !purchaseLimitCovers(
          requestGrant.enabled,
          previous.ceiling,
          original.total_minor,
        )
      )
        return refused;
      if (
        !purchaseLimitCovers(
          requestGrant.enabled,
          requestGrant.ceiling,
          original.total_minor,
          String(requestCost),
        ) ||
        !purchaseLimitCovers(
          orderGrant.enabled,
          orderGrant.ceiling,
          String(orderCost),
        )
      )
        return { approval: null, reason: "limit" as const };
      ceilings = {
        request: requestGrant.ceiling,
        order: orderGrant.ceiling,
        enabled: orderGrant.enabled,
      };
    }
    // The persisted policy has one ceiling per person, site and decision.
    return ceilings ? { approval: ceilings, reason: null } : refused;
  }

  async function allocationApproval(
    ...input: Parameters<typeof allocationAuthority>
  ) {
    return (await allocationAuthority(...input)).approval;
  }

  async function decisionRefusal(
    db: PurchaseDb,
    actor: LiveActor,
    request: RequestRow,
    order: OrderRow | null,
    decision: PurchaseDecision,
  ): Promise<PurchaseErrorCode | null> {
    const subject = subjectOf(request, order);
    const action = order ? "decide_order" : "decide_request";
    const { grant, enabled, ceiling } = await decisionAuthority(
      db,
      actor,
      action,
      subject,
    );
    if (
      !actor.held.site.includes("Manager") ||
      !policy.authorize(actor, "read", subject) ||
      !grant ||
      actor.personId.toLowerCase() === request.created_by.toLowerCase() ||
      (order &&
        (await editedSinceApproval(db, order, actor.personId.toLowerCase())))
    )
      return "role_refused";
    if (decision === "reject") return null;

    const original = await loadTerms(db, request.site_id, request.terms_id);
    const revised = order
      ? await loadTerms(db, request.site_id, order.terms_id)
      : original;
    if (
      original.currency !== actor.currency ||
      revised.currency !== actor.currency
    )
      return "offer_unavailable";
    if (order) {
      const previous = await approvalCeiling(db, request, null);
      if (!previous.approved) return "invalid_state";
      if (!purchaseLimitCovers(enabled, previous.ceiling, original.total_minor))
        return "purchase_limit";
    }
    if (
      !purchaseLimitCovers(
        enabled,
        ceiling,
        original.total_minor,
        revised.total_minor,
      )
    )
      return "purchase_limit";
    return null;
  }

  async function approvalRecipients(
    db: PurchaseDb,
    request: RequestRow,
    order: OrderRow | null,
  ) {
    const site = request.site_id;
    const subject = subjectOf(request, order);
    const settings = policy.persistedAuthority
      ? await siteAuthority(db, site)
      : undefined;
    return policy.approvers
      ? [
          ...(await policy.approvers(db, site)).filter(
            (person) => person !== settings?.escalation_person_id,
          ),
          settings?.escalation_person_id,
        ]
      : [
          policy.requestApprover?.(site, subject),
          policy.escalationApprover?.(site, subject),
        ];
  }

  async function approvalNotice(
    tx: ActorTx,
    request: RequestRow,
    order: OrderRow | null,
    changed: readonly ChangedRecord[],
  ) {
    const site = request.site_id;
    const people = await approvalRecipients(tx.client, request, order);
    for (const selected of people) {
      const person = selected?.toLowerCase();
      if (!person || !uuid.test(person)) continue;
      const actor = await liveActor(tx.client, person, site, true);
      if (
        !actor ||
        (await decisionRefusal(tx.client, actor, request, order, "approve"))
      )
        continue;
      if (order && (await alreadyNotified(tx.client, order, person))) return;
      await emitEvent(tx, {
        kind: "purchase_request_needs_approval",
        siteId: site,
        recordId: request.id,
        payload: {
          person_id: person,
          push: false,
          ...(order && { order_id: order.id, order_version: order.version }),
        },
        changed,
      });
      return;
    }
  }

  async function receiptHistory(
    db: PurchaseDb,
    site: string,
    id: string,
    allocated = false,
  ) {
    const { rows } = await db.query<
      Omit<PurchaseReceiptEntry, "received_at"> & { received_at: Date }
    >(
      `SELECT r.id, r.operation_id, r.created_at AS received_at,
              r.held_source_receipt_id, r.accepted_units::float8 AS accepted, r.damaged_units::float8 AS damaged,
              r.excess_units::float8 AS held, r.remaining_units::float8 AS due,
              CASE WHEN h.id IS NOT NULL THEN jsonb_build_object(
                'operation_id', h.operation_id, 'created_at', h.created_at, 'units', h.units
              ) END AS supplier_return,
              CASE WHEN a.id IS NOT NULL THEN jsonb_build_object(
                'id', a.id, 'version', a.version, 'operation_id', a.operation_id,
                'units', a.units, 'status', a.status, 'created_at', a.created_at,
                'decided_at', a.decided_at, 'decided_by', a.decided_by,
                'created_by', a.created_by, 'accepted_by', CASE WHEN a.status = 'accepted' THEN a.updated_by END,
                'order_total_minor', a.order_total_minor::text,
                'request_total_minor', a.request_total_minor::text,
                'acceptance_operation_id', a.acceptance_operation_id
              ) END AS amendment,
              CASE WHEN accepted.id IS NOT NULL THEN jsonb_build_object(
                'amendment_id', accepted.id, 'actor', person.name
              ) END AS held_acceptance
       FROM purchase_receipt r
       LEFT JOIN purchase_held_return h ON h.site_id = r.site_id AND h.receipt_id = r.id
       LEFT JOIN purchase_held_amendment a ON a.site_id = r.site_id AND a.receipt_id = r.id
       LEFT JOIN purchase_held_amendment accepted
         ON accepted.site_id = r.site_id AND accepted.receipt_id = r.held_source_receipt_id
       LEFT JOIN person ON person.id::text = r.created_by
       WHERE r.site_id = $1 AND r.${allocated ? "allocation_id" : "order_id"} = $2
       ORDER BY r.created_at DESC, r.id DESC`,
      [site, id],
    );
    return rows.map((row) => ({
      ...row,
      received_at: row.received_at.toISOString(),
    }));
  }

  async function balanceClosure(
    db: PurchaseDb,
    site: string,
    id: string,
    allocated: boolean,
  ) {
    return (
      await db.query<{
        id: string;
        operation_id: string;
        units: number;
        reason: string;
        created_at: Date;
      }>(
        `SELECT id, operation_id, units::float8 AS units, reason, created_at
         FROM purchase_balance_closure
         WHERE site_id = $1 AND ${allocated ? "allocation_id" : "order_id"} = $2`,
        [site, id],
      )
    ).rows[0];
  }

  async function deliveryJobs(
    db: PurchaseDb,
    site: string,
    request: string,
    allocation: string | null,
  ): Promise<PurchaseJob[]> {
    if (!allocation) return jobsFor(db, site, request);
    const { rows } = await db.query<{ work_order_id: string; units: string }>(
      `SELECT work_order_id, units FROM purchase_order_allocation_job
       WHERE site_id = $1 AND allocation_id = $2 AND deleted_at IS NULL
       ORDER BY work_order_id`,
      [site, allocation],
    );
    return rows.map((row) => ({ ...row, units: Number(row.units) }));
  }

  function unfilledDeliveryJobs(
    jobs: readonly PurchaseJob[],
    accepted: number,
  ) {
    let remaining = accepted;
    return jobs.filter(({ units }) => {
      remaining -= units;
      return remaining < 0;
    });
  }

  async function closurePreview(
    db: PurchaseDb,
    site: string,
    jobs: readonly PurchaseJob[],
    accepted: number,
  ) {
    return workNames(
      db,
      site,
      unfilledDeliveryJobs(jobs, accepted).map(
        ({ work_order_id }) => work_order_id,
      ),
    );
  }

  async function alertReceiptLeads(
    tx: ActorTx,
    site: string,
    jobs: readonly { work_order_id: string }[],
    changed: readonly ChangedRecord[],
  ) {
    for (const job of await liveJobs(
      tx.client,
      site,
      jobs.map(({ work_order_id }) => work_order_id),
      false,
    )) {
      if (job.lead_id)
        await emitEvent(tx, {
          kind: "purchase_plan_changed",
          siteId: site,
          recordId: job.id,
          payload: { lead_id: job.lead_id, push: false },
          changed,
        });
    }
  }

  async function allocatedReviewLines(
    db: PurchaseDb,
    order: AllocatedOrderRow,
  ) {
    return (
      await db.query<{ request_id: string; total_minor: string }>(
        `SELECT a.request_id, t.total_minor
       FROM purchase_order_allocation a JOIN purchase_terms t ON t.id = a.terms_id
       WHERE a.site_id = $1 AND a.order_id = $2 ORDER BY a.request_id`,
        [order.site_id, order.id],
      )
    ).rows;
  }

  async function editedPendingAllocation(
    db: PurchaseDb,
    order: AllocatedOrderRow,
    person: string,
  ) {
    const edits = await db.query(
      `SELECT 1 FROM audit_entry a
       WHERE a.site_id = $1 AND a.table_name = 'purchase_allocated_order' AND a.record_id = $2
         AND a.created_by = $3 AND a.after_value->>'status' = 'pending'
         AND a.sync_seq > COALESCE((
           SELECT max(sync_seq) FROM audit_entry
           WHERE site_id = $1 AND table_name = 'purchase_allocated_order' AND record_id = $2
             AND after_value->>'status' = 'approved'
         ), 0)
       LIMIT 1`,
      [order.site_id, order.id, person],
    );
    return edits.rows.length > 0;
  }

  async function reviewAllocation(
    db: PurchaseDb,
    order: AllocatedOrderRow,
    actor: LiveActor,
    origins: readonly RequestRow[],
    lines: Awaited<ReturnType<typeof allocatedReviewLines>>,
  ) {
    if (
      !origins.length ||
      !actor.held.site.includes("Manager") ||
      (await editedPendingAllocation(db, order, actor.personId))
    )
      return null;
    const totals = new Map<string, bigint>();
    for (const line of await retainedAllocations(
      db,
      order.site_id,
      origins.map(({ id }) => id),
    ))
      totals.set(
        line.requestId,
        (totals.get(line.requestId) ?? 0n) + line.totalMinor,
      );
    return allocationApproval(
      db,
      actor,
      order.created_by,
      origins,
      totals,
      lines.reduce((sum, line) => sum + BigInt(line.total_minor), 0n),
    );
  }

  async function allocationNotice(
    tx: ActorTx,
    order: AllocatedOrderRow,
    changed: readonly ChangedRecord[],
  ) {
    if (order.status !== "pending") return;
    const lines = await allocatedReviewLines(tx.client, order);
    const origins = [];
    for (const line of lines)
      origins.push(
        requirePurchase(
          await getRequest(tx.client, order.site_id, line.request_id),
          "invalid_state",
        ),
      );
    const anchor = requirePurchase(origins[0], "invalid_state");
    for (const selected of await approvalRecipients(tx.client, anchor, null)) {
      const person = selected?.toLowerCase();
      if (!person || !uuid.test(person)) continue;
      const actor = await liveActor(tx.client, person, order.site_id, true);
      if (
        !actor ||
        !(await reviewAllocation(tx.client, order, actor, origins, lines))
      )
        continue;
      await emitEvent(tx, {
        kind: "purchase_request_needs_approval",
        siteId: order.site_id,
        recordId: anchor.id,
        payload: {
          person_id: person,
          push: false,
          allocated_order_id: order.id,
          order_version: order.version,
        },
        changed: [
          { table: "purchase_allocated_order", id: order.id },
          ...changed,
        ],
      });
      return;
    }
  }

  const canReadNotice: PurchasingNoticeAccess = async (
    db,
    person,
    id,
    awaitingDecision,
    orderId = null,
    orderVersion = null,
    allocatedOrderId = null,
    heldAmendmentId = null,
  ) => {
    if (heldAmendmentId) {
      const {
        rows: [amendment],
      } = await db.query<
        HeldAmendmentRow & {
          site_id: string;
          order_id: string;
          allocation_id: string | null;
          request_id: string;
          buyer_id: string;
        }
      >(
        `SELECT m.*, r.request_id, r.allocation_id,
                COALESCE(r.order_id, a.order_id) AS order_id,
                COALESCE(o.created_by, ao.created_by) AS buyer_id
         FROM purchase_held_amendment m
         JOIN purchase_receipt r ON r.site_id = m.site_id AND r.id = m.receipt_id
         LEFT JOIN purchase_order o ON o.site_id = r.site_id AND o.id = r.order_id
         LEFT JOIN purchase_order_allocation a ON a.site_id = r.site_id AND a.id = r.allocation_id
         LEFT JOIN purchase_allocated_order ao ON ao.site_id = a.site_id AND ao.id = a.order_id
         WHERE m.id = $1 AND r.request_id = $2 AND (
           (o.status = 'dispatched' AND o.deleted_at IS NULL)
           OR (ao.status = 'dispatched' AND ao.deleted_at IS NULL AND a.deleted_at IS NULL)
         ) AND NOT EXISTS (
           SELECT 1 FROM purchase_held_return h WHERE h.site_id = m.site_id AND h.receipt_id = r.id
         )`,
        [heldAmendmentId, id],
      );
      if (!amendment || (awaitingDecision && amendment.status !== "pending"))
        return false;
      const actor = await liveActor(db, person, amendment.site_id);
      const request = await getRequest(db, amendment.site_id, id);
      if (!actor || !request) return false;
      if (!awaitingDecision) {
        const origins = await amendmentOrigins(
          db,
          amendment.site_id,
          amendment.order_id,
          amendment.allocation_id,
          request,
        );
        return origins.every((origin) =>
          policy.authorize(actor, "read", {
            ...subjectOf(origin, null),
            buyerId: amendment.buyer_id,
          }),
        );
      }
      return canApproveHeldAmendment(
        db,
        actor,
        request,
        amendment.order_id,
        amendment.allocation_id,
        amendment.buyer_id,
        amendment,
      );
    }
    if (allocatedOrderId) {
      const order = (
        await db.query<AllocatedOrderRow>(
          "SELECT * FROM purchase_allocated_order WHERE id = $1",
          [allocatedOrderId],
        )
      ).rows[0];
      if (order?.status !== "pending" || order.version !== orderVersion)
        return false;
      const actor = await liveActor(db, person, order.site_id);
      if (!actor) return false;
      const lines = await allocatedReviewLines(db, order);
      if (lines[0]?.request_id !== id) return false;
      const origins = [];
      for (const line of lines) {
        const origin = await getRequest(db, order.site_id, line.request_id);
        if (!origin) return false;
        origins.push(origin);
      }
      return (
        (await reviewAllocation(db, order, actor, origins, lines)) !== null
      );
    }
    const row = (
      await db.query<{ site_id: string }>(
        "SELECT site_id FROM purchase_request WHERE id = $1",
        [id],
      )
    ).rows[0];
    if (!row) return false;
    const actor = await liveActor(db, person, row.site_id);
    if (!actor) return false;
    const request = await getRequest(db, row.site_id, id);
    if (!request) return false;
    const order = (await getOrder(db, row.site_id, id)) ?? null;
    if (!awaitingDecision)
      return !!policy.authorize(actor, "read", subjectOf(request, order));
    if (
      (order?.id ?? null) !== orderId ||
      (order ?? request).status !== "pending"
    )
      return false;
    if (
      order &&
      orderVersion !== null &&
      orderVersion < (await pendingSince(db, order))
    )
      return false;
    return (
      (await decisionRefusal(db, actor, request, order, "approve")) === null
    );
  };

  type LiveActor = NonNullable<Awaited<ReturnType<typeof liveActor>>>;

  async function viewFor(
    db: PurchaseDb,
    actor: LiveActor,
    request: RequestRow,
    order: OrderRow | null,
    queue = false,
  ) {
    const plain = await purchaseView(db, request, order);
    const view = {
      ...plain,
      jobs: await namedJobs(db, request.site_id, plain.jobs),
    };
    const current = view.order ?? view;
    const labels = (
      await db.query<{
        part: string | null;
        part_unit: string | null;
        vendor: string | null;
        bin: string | null;
      }>(
        `SELECT (SELECT name FROM part WHERE id = $1) AS part,
                (SELECT stock_unit FROM part WHERE id = $1) AS part_unit,
                (SELECT name FROM vendor WHERE id = $2) AS vendor,
                (SELECT r.name || ' · ' || b.name FROM part_bin pb
                 JOIN storeroom_bin b ON b.id = pb.bin_id
                 JOIN storeroom r ON r.id = pb.storeroom_id
                 WHERE pb.id = $3 AND pb.site_id = $4) AS bin`,
        [
          request.part_id,
          current.terms?.vendor_id ?? null,
          request.part_bin_id,
          request.site_id,
        ],
      )
    ).rows[0];
    const subject = subjectOf(request, order);
    const actions: PurchaseAction[] = [];
    if (current.status === "pending") {
      for (const decision of ["approve", "reject"] as const)
        if (!(await decisionRefusal(db, actor, request, order, decision)))
          actions.push(decision);
    }
    let allocationRemaining = 0;
    let allocationJobs: AllocationInput["jobs"] = [];
    if (
      !order &&
      request.status === "approved" &&
      policy.authorize(actor, "create_order", subject)
    ) {
      const retained = await retainedAllocations(db, request.site_id, [
        request.id,
      ]);
      allocationRemaining = Math.max(
        0,
        Number(request.requested_units) -
          retained.reduce((units, line) => units + line.units, 0),
      );
      allocationJobs = view.jobs
        .map((job) => ({
          ...job,
          units:
            job.units -
            retained
              .flatMap((line) => line.jobs)
              .filter((link) => link.work_order_id === job.work_order_id)
              .reduce((units, link) => units + link.units, 0),
        }))
        .filter((job) => job.units > 0);
      if (retained.length === 0) actions.push("create");
    }
    if (
      order &&
      (order.status === "approved" || order.status === "pending") &&
      policy.authorize(actor, "edit_order", subject)
    )
      actions.push("edit");
    if (
      fixtureDispatch &&
      order?.status === "approved" &&
      policy.authorize(actor, "dispatch_fixture", subject)
    )
      actions.push("dispatch");
    const linkedOrders = (
      await db.query<{
        id: string;
        code: string;
        status: AllocatedOrderRow["status"];
        vendor_name: string;
        origins: string[];
        created_by: string;
        total_minor: string;
        first_part_name: string | null;
        first_part_unit: string | null;
        first_quantity: number | null;
      }>(
        `SELECT o.id, o.code, o.status, o.created_by, v.name AS vendor_name, (
        SELECT sum(${lineTotalSql("t", amendedUnitsSql("t", "line.id", "true"))}) FROM purchase_order_allocation line
        JOIN purchase_terms t ON t.site_id = line.site_id AND t.id = line.terms_id
        WHERE line.site_id = o.site_id AND line.order_id = o.id
      ) AS total_minor, ARRAY(
        SELECT origin.request_id FROM purchase_order_allocation origin
        JOIN purchase_request source ON source.site_id = origin.site_id AND source.id = origin.request_id
        WHERE origin.site_id = o.site_id AND origin.order_id = o.id
        ORDER BY source.created_at DESC, source.id DESC
      ) AS origins,
      first_line.part_name AS first_part_name,
      first_line.part_unit AS first_part_unit,
      first_line.stock_units AS first_quantity
      FROM purchase_order_allocation a
      JOIN purchase_allocated_order o ON o.id = a.order_id
      JOIN vendor v ON v.id = o.vendor_id
      LEFT JOIN LATERAL (
        SELECT p.name AS part_name, p.stock_unit AS part_unit,
               (${amendedUnitsSql("t", "line.id", "true")})::float8 AS stock_units
        FROM purchase_order_allocation line
        JOIN purchase_request source ON source.site_id = line.site_id AND source.id = line.request_id
        JOIN part p ON p.id = source.part_id
        JOIN purchase_terms t ON t.site_id = line.site_id AND t.id = line.terms_id
        WHERE line.site_id = o.site_id AND line.order_id = o.id
        ORDER BY line.request_id, line.id
        LIMIT 1
      ) first_line ON true
      WHERE a.site_id = $1 AND a.request_id = $2
      ORDER BY o.created_at DESC, o.id`,
        [request.site_id, request.id],
      )
    ).rows;
    const allocationOrders = [];
    for (const linked of linkedOrders) {
      const origins = await Promise.all(
        linked.origins.map((id) => getRequest(db, request.site_id, id)),
      );
      if (
        origins.every(
          (origin) =>
            origin &&
            policy.authorize(actor, "read", {
              ...subjectOf(origin, null),
              buyerId: linked.created_by,
            }),
        )
      ) {
        // List a combined order on its newest visible origin, using the queue sort.
        if (
          queue &&
          origins.find(
            (origin) =>
              origin &&
              policy.authorize(actor, "read", subjectOf(origin, null)),
          )?.id !== request.id
        )
          continue;
        allocationOrders.push({
          id: linked.id,
          code: linked.code,
          status: linked.status,
          vendor_name: linked.vendor_name,
          total_cost: formatMinor(BigInt(linked.total_minor)),
          currency: requirePurchase(view.terms, "not_found").currency,
          line_count: linked.origins.length,
          ...(linked.first_part_name && {
            first_part_name: linked.first_part_name,
          }),
          ...(linked.first_part_unit && {
            first_part_unit: linked.first_part_unit,
          }),
          ...(linked.first_quantity !== null && {
            first_quantity: linked.first_quantity,
          }),
        });
      }
    }
    const suggestion =
      request.operation_id &&
      (await readSuggestion(db, request.operation_id, actor.personId));
    return {
      ...view,
      ...(suggestion && { suggested_by: suggestion.suggested_by }),
      part_name: labels?.part ?? request.part_id,
      ...(labels?.part_unit && { part_unit: labels.part_unit }),
      vendor_name: labels?.vendor ?? current.terms?.vendor_id ?? "",
      ...(labels?.bin && { bin_name: labels.bin }),
      available_actions: actions,
      allocation_remaining: allocationRemaining,
      allocation_jobs: allocationJobs,
      allocation_orders: allocationOrders,
    };
  }

  function transact<T>(
    person: string,
    site: string,
    write: boolean,
    run: (tx: ActorTx, actor: LiveActor) => Promise<T>,
  ) {
    return purchaseResult(() =>
      withActor(pool, person, async (tx) => {
        // Readers see matching purchasing records and outstanding stock. Writers
        // serialize transitions, including the move from demand to outstanding stock.
        await lockPurchasing(tx, site, write);
        const actor = requirePurchase(
          await liveActor(tx.client, person, site, true, write),
          "not_found",
        );
        if (write) {
          await lockPartReservations(tx, site);
          await actAs(tx, actor.held, "readSiteRecords");
        }
        return run(tx, actor);
      }),
    );
  }

  async function plan(
    db: PurchaseDb,
    site: string,
    bin: Awaited<ReturnType<typeof liveBin>>,
  ) {
    if (!bin) return null;
    const stock = await stockPosition(db, site, bin);
    const thresholds =
      policy.demand?.(site, bin.part_id, bin.storeroom_id) ?? null;
    return { stock, thresholds };
  }

  async function replenishmentQuote(
    tx: ActorTx,
    actor: LiveActor,
    site: string,
    source: { alert_id: string } | { pm_work_order_id: string },
    bin: string,
    offerId: string,
    offer: NonNullable<Awaited<ReturnType<typeof liveOffer>>>,
  ) {
    const suggestion = await replenishmentSuggestion(
      tx.client,
      actor,
      site,
      source,
      bin,
    );
    requirePurchase(suggestion.part_bin_id === bin, "not_found");
    const maximum = suggestion.maximum ?? 0;
    const units = Math.ceil(suggestion.moreToRequest);
    requirePurchase(units <= MAX_PURCHASE_UNITS, "bad_request");
    const currency = actor.currency;
    const terms = units
      ? requirePurchase(
          purchaseTerms(offer, units, dayIn(actor.time_zone, now()), true),
          "bad_request",
        )
      : null;
    const projected = roundQty(
      suggestion.available +
        suggestion.onOrder -
        suggestion.jobShortages +
        (terms?.stock_units ?? 0),
    );
    return {
      currency,
      demand: {
        needed: Math.max(
          0,
          roundQty(
            maximum +
              suggestion.jobShortages -
              suggestion.available -
              suggestion.onOrder,
          ),
        ),
        pending: suggestion.matchingPending,
        remaining: suggestion.moreToRequest,
      },
      terms,
      projection: terms
        ? {
            projected_available: projected,
            excess_over_maximum: Math.max(0, roundQty(projected - maximum)),
          }
        : null,
      replenishment: {
        suggestion,
        units,
        review_token: terms
          ? createHash("sha256")
              .update(
                JSON.stringify([
                  site,
                  actor.personId,
                  source,
                  offerId,
                  currency,
                  suggestion,
                  terms,
                ]),
              )
              .digest("hex")
          : null,
      },
    };
  }

  async function replenishmentSuggestion(
    db: PurchaseDb,
    actor: LiveActor,
    site: string,
    source: { alert_id: string } | { pm_work_order_id: string },
    bin?: string,
  ) {
    authority(actor, "submit", null);
    const suggestion = requirePurchase(
      "alert_id" in source
        ? await readStockAlert(db, site, source.alert_id, actor.personId)
        : await readStockAlert(
            db,
            site,
            source.pm_work_order_id,
            actor.personId,
            bin,
          ),
      "not_found",
    );
    if (suggestion.moreToRequest > 0) return suggestion;
    const matching = await db.query<RequestRow>(
      `SELECT q.* FROM purchase_request q
       JOIN part_bin b ON b.id = q.part_bin_id AND b.site_id = q.site_id
       LEFT JOIN purchase_order o ON o.request_id = q.id AND o.site_id = q.site_id
       WHERE q.site_id = $1 AND q.part_id = $2 AND ($3::uuid IS NULL OR b.storeroom_id = $3)
         AND b.deleted_at IS NULL AND q.deleted_at IS NULL
         AND q.status IN ('pending', 'approved') AND o.status IS DISTINCT FROM 'rejected'
       ORDER BY q.created_at DESC, q.id DESC`,
      [
        site,
        suggestion.part_id,
        "alert_id" in source ? suggestion.storeroom_id : null,
      ],
    );
    for (const request of matching.rows) {
      const order = (await getOrder(db, site, request.id)) ?? null;
      if (policy.authorize(actor, "read", subjectOf(request, order)))
        return {
          ...suggestion,
          matching_request_id: request.id,
          matching_request_code: request.code,
        };
    }
    return suggestion;
  }

  async function change<T>(
    person: string,
    site: string,
    id: string,
    action: Action,
    run: (
      tx: ActorTx,
      actor: LiveActor,
      request: RequestRow,
      order: OrderRow | null,
    ) => Promise<T>,
  ) {
    return transact(person, site, true, async (tx, actor) => {
      const request = requirePurchase(
        await getRequest(tx.client, site, id, true),
        "not_found",
      );
      const order = (await getOrder(tx.client, site, id, true)) ?? null;
      const subject = subjectOf(request, order);
      requirePurchase(policy.authorize(actor, "read", subject), "not_found");
      if (
        action === "create_order" ||
        action === "edit_order" ||
        action === "dispatch_fixture"
      )
        requirePurchase(
          actor.held.site.includes("Storekeeper"),
          "role_refused",
        );
      authority(actor, action, subject);
      return run(tx, actor, request, order);
    });
  }

  const canReadOrder: PurchaseOrderRead = async (db, person, id) => {
    const order = (
      await db.query<OrderRow>("SELECT * FROM purchase_order WHERE id = $1", [
        id,
      ])
    ).rows[0];
    if (!order) return false;
    const actor = await liveActor(db, person, order.site_id);
    if (!actor) return false;
    const request = await getRequest(db, order.site_id, order.request_id);
    return (
      !!request && !!policy.authorize(actor, "read", subjectOf(request, order))
    );
  };

  const readableCommentOrders: ReadablePurchaseCommentOrders = async (
    db,
    person,
    site,
  ) => {
    const actor = await liveActor(db, person, site);
    if (!actor) return [];
    const { rows } = await db.query<OrderRow>(
      `SELECT o.* FROM purchase_order o WHERE o.site_id = $1
       AND EXISTS (SELECT 1 FROM comment c WHERE c.purchase_order_id = o.id)
       ORDER BY o.id`,
      [site],
    );
    const ids: string[] = [];
    for (const order of rows) {
      const request = await getRequest(db, site, order.request_id);
      if (
        request &&
        policy.authorize(actor, "read", subjectOf(request, order))
      ) {
        ids.push(order.id);
      }
    }
    return ids;
  };

  async function resolveDeliveryLine(
    tx: ActorTx,
    actor: LiveActor,
    site: string,
    id: string,
    allocation: string | null,
    deciding = false,
  ) {
    const action = deciding ? "decide_order" : "resolve_delivery";
    requirePurchase(
      actor.held.site.some((role) => can(role, PURCHASE_ACTIONS[action])),
      "role_refused",
    );
    const { client } = tx;
    const line = requirePurchase(
      await dispatchedReceiptLine(client, site, id, allocation),
      "not_found",
    );
    const request = requirePurchase(
      await getRequest(client, site, line.request_id),
      "not_found",
    );
    const buyer = requirePurchase(
      (
        await client.query<{ created_by: string }>(
          `SELECT created_by FROM ${allocation ? "purchase_allocated_order" : "purchase_order"}
           WHERE site_id = $1 AND id = $2 AND deleted_at IS NULL`,
          [site, id],
        )
      ).rows[0],
      "not_found",
    );
    const subject = {
      ...subjectOf(request, null),
      buyerId: buyer.created_by,
    };
    requirePurchase(policy.authorize(actor, "read", subject), "not_found");
    authority(actor, action, subject);
    await actAs(tx, actor.held, PURCHASE_ACTIONS[action]);

    return { line, request, buyer: buyer.created_by };
  }

  async function heldAmendmentTerms(
    db: PurchaseDb,
    site: string,
    order: string,
    allocation: string | null,
    request: string,
    units: number,
  ) {
    const { rows } = await db.query<{
      request_id: string;
      same_order: boolean;
      current_total: string;
      amendment_total: string;
    }>(
      `WITH lines AS (
         SELECT o.id, o.id AS order_id, o.request_id, o.terms_id, false AS allocated
         FROM purchase_order o WHERE o.site_id = $1 AND o.deleted_at IS NULL
           AND o.status <> 'rejected'
         UNION ALL
         SELECT a.id, a.order_id, a.request_id, a.terms_id, true
         FROM purchase_order_allocation a JOIN purchase_allocated_order o
         ON o.site_id = a.site_id AND o.id = a.order_id
         WHERE a.site_id = $1 AND a.deleted_at IS NULL AND o.deleted_at IS NULL
           AND o.status <> 'rejected'
       ), priced AS (
         SELECT l.request_id, l.order_id, l.allocated, l.id,
                t.pack_price, t.pack_size, ${amendedUnitsSql("t", "l.id", "l.allocated")} AS units
         FROM lines l JOIN purchase_terms t ON t.site_id = $1 AND t.id = l.terms_id
         WHERE l.request_id = $2 OR l.request_id IN (
           SELECT request_id FROM lines WHERE order_id = $3 AND allocated = $4
         )
       )
       SELECT request_id, order_id = $3 AND allocated = $4 AS same_order,
              ${lineTotalSql("priced", "units")} AS current_total,
              ${lineTotalSql(
                "priced",
                "units + CASE WHEN order_id = $3 AND allocated = $4 AND id = $5 THEN $6::bigint ELSE 0 END",
              )} AS amendment_total
       FROM priced`,
      [site, request, order, allocation !== null, allocation ?? order, units],
    );
    const totals = new Map<string, bigint>();
    let orderTotal = 0n;
    let currentOrderTotal = 0n;
    for (const row of rows) {
      totals.set(
        row.request_id,
        (totals.get(row.request_id) ?? 0n) + BigInt(row.amendment_total),
      );
      if (row.same_order) {
        orderTotal += BigInt(row.amendment_total);
        currentOrderTotal += BigInt(row.current_total);
      }
    }
    return { totals, orderTotal, currentOrderTotal };
  }

  async function amendmentOrigins(
    db: PurchaseDb,
    site: string,
    order: string,
    allocation: string | null,
    request: RequestRow,
  ) {
    const origins = [request];
    if (!allocation) return origins;
    const { rows } = await db.query<{ request_id: string }>(
      `SELECT request_id FROM purchase_order_allocation
       WHERE site_id = $1 AND order_id = $2 AND deleted_at IS NULL AND request_id <> $3`,
      [site, order, request.id],
    );
    for (const row of rows)
      origins.push(
        requirePurchase(
          await getRequest(db, site, row.request_id),
          "not_found",
        ),
      );
    return origins;
  }

  async function canApproveHeldAmendment(
    db: PurchaseDb,
    actor: LiveActor,
    request: RequestRow,
    order: string,
    allocation: string | null,
    buyer: string,
    amendment: HeldAmendmentRow,
  ) {
    if (actor.personId === amendment.created_by) return false;
    const site = request.site_id;
    const { totals, orderTotal } = await heldAmendmentTerms(
      db,
      site,
      order,
      allocation,
      request.id,
      Number(amendment.units),
    );
    if (
      String(orderTotal) !== amendment.order_total_minor ||
      String(totals.get(request.id)) !== amendment.request_total_minor
    )
      return false;
    return Boolean(
      await allocationApproval(
        db,
        actor,
        buyer,
        await amendmentOrigins(db, site, order, allocation, request),
        totals,
        orderTotal,
      ),
    );
  }

  async function heldAmendmentNotice(
    tx: ActorTx,
    request: RequestRow,
    order: string,
    allocation: string | null,
    buyer: string,
    amendment: HeldAmendmentRow,
  ) {
    for (const selected of await approvalRecipients(tx.client, request, null)) {
      const person = selected?.toLowerCase();
      if (!person || !uuid.test(person)) continue;
      const actor = await liveActor(tx.client, person, request.site_id, true);
      if (
        !actor ||
        !(await canApproveHeldAmendment(
          tx.client,
          actor,
          request,
          order,
          allocation,
          buyer,
          amendment,
        ))
      )
        continue;
      await emitEvent(tx, {
        kind: "purchase_request_needs_approval",
        siteId: request.site_id,
        recordId: request.id,
        payload: {
          person_id: person,
          push: false,
          held_amendment_id: amendment.id,
          ...(allocation ? { allocated_order_id: order } : { order_id: order }),
        },
        changed: [{ table: "purchase_held_amendment", id: amendment.id }],
      });
      return;
    }
  }

  function receiveAllocatedOrder(
    person: string,
    site: string,
    id: string,
    lines: readonly {
      allocation: string;
      operation: string;
      delivery: Parameters<typeof postPurchaseReceipt>[4];
      due: number;
    }[],
  ) {
    return transact(person, site, true, async (tx, actor) => {
      requirePurchase(
        actor.held.site.some((role) => can(role, PURCHASE_ACTIONS.receive)),
        "role_refused",
      );
      const {
        rows: [stored],
      } = await tx.client.query<AllocatedOrderRow>(
        "SELECT * FROM purchase_allocated_order WHERE site_id = $1 AND id = $2 AND deleted_at IS NULL",
        [site, id],
      );
      const order = requirePurchase(stored, "not_found");
      const { rows } = await tx.client.query<{
        id: string;
        request_id: string;
      }>(
        "SELECT id, request_id FROM purchase_order_allocation WHERE site_id = $1 AND order_id = $2 AND deleted_at IS NULL",
        [site, id],
      );
      requirePurchase(
        lines.every(({ allocation }) =>
          rows.some((row) => row.id === allocation),
        ),
        "not_found",
      );
      for (const row of rows) {
        const request = requirePurchase(
          await getRequest(tx.client, site, row.request_id),
          "not_found",
        );
        const subject = {
          ...subjectOf(request, null),
          buyerId: order.created_by,
        };
        requirePurchase(policy.authorize(actor, "read", subject), "not_found");
        authority(actor, "receive", subject);
      }
      requirePurchase(order.status === "dispatched", "invalid_state");
      await actAs(tx, actor.held, PURCHASE_ACTIONS.receive);
      const receipts = [];
      const receivedRequests: RequestRow[] = [];
      const jobs: { work_order_id: string }[] = [];
      const received: ChangedRecord[] = [];
      for (const { allocation, operation, delivery, due } of lines) {
        const result = await postPurchaseReceipt(
          tx,
          site,
          id,
          operation,
          delivery,
          due,
          allocation,
        );
        if (result.error) throw new PurchaseRefusal(result.error);
        if (result.posted && Number(result.receipt.accepted_units) > 0) {
          const affected = await tx.client.query<{ work_order_id: string }>(
            "SELECT work_order_id FROM purchase_order_allocation_job WHERE site_id = $1 AND allocation_id = $2 AND deleted_at IS NULL",
            [site, allocation],
          );
          jobs.push(...affected.rows);
          const origin = await getRequest(
            tx.client,
            site,
            result.receipt.request_id,
          );
          if (origin?.destination_work_order_id) receivedRequests.push(origin);
          received.push({ table: "purchase_receipt", id: result.receipt.id });
        }
        receipts.push(result.receipt);
      }
      await refreshDirectPurchaseReadiness(tx, site, receivedRequests);
      await alertReceiptLeads(tx, site, jobs, received);
      return { receipts };
    });
  }

  return {
    canReadNotice,
    canReadOrder,
    readableCommentOrders,

    approvalSettings(person: string, site: string) {
      return transact(person, site, false, async (tx, actor) => {
        requirePurchase(policy.persistedAuthority, "role_refused");
        authority(actor, "configure", null);
        const row = await siteAuthority(tx.client, site);
        return {
          currency: actor.currency,
          version: row?.version ?? 0,
          escalation_person_id: row?.escalation_person_id ?? null,
          limits: row?.limits ?? null,
          managers: await activePurchaseManagers(tx.client, site),
        };
      });
    },

    configureApproval(
      person: string,
      site: string,
      version: number,
      currency: string,
      settings: PurchaseAuthoritySettings,
    ) {
      return transact(person, site, true, async (tx, actor) => {
        requirePurchase(policy.persistedAuthority, "role_refused");
        authority(actor, "configure", null);
        const before = await siteAuthority(tx.client, site);
        requirePurchase((before?.version ?? 0) === version, "version_changed");
        requirePurchase(actor.currency === currency, "version_changed");
        const managers = new Set(Object.keys(settings.limits ?? {}));
        if (settings.escalation_person_id)
          managers.add(settings.escalation_person_id);
        for (const manager of [...managers].sort()) {
          const eligible = await liveActor(tx.client, manager, site, true);
          requirePurchase(
            eligible?.held.site.includes("Manager"),
            "bad_request",
          );
        }
        const fields = { currency, ...settings };
        const row = before
          ? await updateRecord<PurchaseAuthorityRow>(
              tx,
              "purchase_authority",
              before.id,
              fields,
            )
          : await createRecord<PurchaseAuthorityRow>(tx, "purchase_authority", {
              site_id: site,
              ...fields,
            });
        return {
          currency,
          version: row.version,
          ...settings,
          managers: await activePurchaseManagers(tx.client, site),
        };
      });
    },

    list(person: string, site: string, before: string | null, size = 50) {
      return transact(person, site, false, async (tx, actor) => {
        authority(actor, "read", null);
        if (before !== null) {
          const row = requirePurchase(
            await getRequest(tx.client, site, before),
            "not_found",
          );
          const order = (await getOrder(tx.client, site, row.id)) ?? null;
          requirePurchase(
            policy.authorize(actor, "read", subjectOf(row, order)),
            "not_found",
          );
        }
        const requests = [];
        let cursor = before;
        let hasMore = false;
        for (;;) {
          const rows = (
            await tx.client.query<RequestRow>(
              `SELECT q.* FROM purchase_request q
             WHERE q.site_id = $1 AND ($2::uuid IS NULL OR (q.created_at, q.id) <
               (SELECT created_at, id FROM purchase_request WHERE site_id = $1 AND id = $2))
             ORDER BY q.created_at DESC, q.id DESC LIMIT $3`,
              [site, cursor, size],
            )
          ).rows;
          for (const row of rows) {
            const order = (await getOrder(tx.client, site, row.id)) ?? null;
            if (!policy.authorize(actor, "read", subjectOf(row, order)))
              continue;
            if (requests.length === size) {
              hasMore = true;
              break;
            }
            requests.push(await viewFor(tx.client, actor, row, order, true));
          }
          if (hasMore || rows.length < size) break;
          cursor = rows.at(-1)?.id ?? null;
        }
        return {
          requests,
          next: hasMore ? (requests.at(-1)?.id ?? null) : null,
        };
      });
    },

    receiveOrder(
      person: string,
      site: string,
      id: string,
      operationId: string,
      delivery: Parameters<typeof postPurchaseReceipt>[4],
      dueBefore: number,
    ) {
      return transact(person, site, true, async (tx, actor) => {
        requirePurchase(
          actor.held.site.some((role) => can(role, PURCHASE_ACTIONS.receive)),
          "role_refused",
        );
        const order = requirePurchase(
          (
            await tx.client.query<OrderRow>(
              "SELECT * FROM purchase_order WHERE site_id = $1 AND id = $2",
              [site, id],
            )
          ).rows[0],
          "not_found",
        );
        const request = requirePurchase(
          await getRequest(tx.client, site, order.request_id),
          "not_found",
        );
        const subject = subjectOf(request, order);
        requirePurchase(policy.authorize(actor, "read", subject), "not_found");
        authority(actor, "receive", subject);
        await actAs(tx, actor.held, PURCHASE_ACTIONS.receive);
        const result = await postPurchaseReceipt(
          tx,
          site,
          id,
          operationId,
          delivery,
          dueBefore,
        );
        if (result.error) throw new PurchaseRefusal(result.error);
        if (result.posted && Number(result.receipt.accepted_units) > 0) {
          await refreshDirectPurchaseReadiness(tx, site, [request]);
          await alertReceiptLeads(
            tx,
            site,
            await jobsFor(tx.client, site, request.id),
            [{ table: "purchase_receipt", id: result.receipt.id }],
          );
        }
        return { receipt: result.receipt };
      });
    },

    saveServiceDate(
      person: string,
      site: string,
      id: string,
      allocation: string | null,
      input: { vendor_date: string | null; version: number },
    ) {
      return transact(person, site, true, async (tx, actor) => {
        const row = requirePurchase(
          (
            await tx.client.query<{
              request_id: string;
              created_by: string;
              status: string;
            }>(
              allocation
                ? `SELECT a.request_id, o.created_by, o.status FROM purchase_order_allocation a
             JOIN purchase_allocated_order o ON o.site_id = a.site_id AND o.id = a.order_id
             WHERE a.site_id = $1 AND o.id = $2 AND a.id = $3
               AND a.deleted_at IS NULL AND o.deleted_at IS NULL`
                : `SELECT request_id, created_by, status FROM purchase_order
             WHERE site_id = $1 AND id = $2 AND deleted_at IS NULL`,
              allocation ? [site, id, allocation] : [site, id],
            )
          ).rows[0],
          "not_found",
        );
        const request = requirePurchase(
          await getRequest(tx.client, site, row.request_id),
          "not_found",
        );
        requirePurchase(request.line_kind === "service", "not_found");
        const subject = {
          ...subjectOf(request, null),
          buyerId: row.created_by,
        };
        requirePurchase(policy.authorize(actor, "read", subject), "not_found");
        authority(actor, "record_service_date", subject);
        requirePurchase(row.status !== "rejected", "invalid_state");
        const current = await readServiceDate(tx.client, site, id, allocation);
        if ((current?.vendor_date ?? null) === input.vendor_date)
          return { service_date: current ?? null };
        requirePurchase(
          (current?.version ?? 0) === input.version,
          "version_changed",
        );
        await actAs(tx, actor.held, PURCHASE_ACTIONS.record_service_date);
        const saved = current
          ? await updateRecord(tx, "purchase_service_date", current.id, {
              vendor_date: input.vendor_date,
            })
          : await createRecord(tx, "purchase_service_date", {
              site_id: site,
              request_id: request.id,
              order_id: allocation ? null : id,
              allocation_id: allocation,
              vendor_date: input.vendor_date,
            });
        await refreshDirectPurchaseReadiness(tx, site, [request]);
        await alertReceiptLeads(
          tx,
          site,
          await jobsFor(tx.client, site, request.id),
          [{ table: "purchase_service_date", id: saved.id }],
        );
        return {
          service_date: await readServiceDate(tx.client, site, id, allocation),
        };
      });
    },

    closeUnavailableBalance(
      person: string,
      site: string,
      id: string,
      allocation: string | null,
      input: { operation: string; due: number; reason: string },
    ) {
      return transact(person, site, true, async (tx, actor) => {
        const { operation, due, reason: suppliedReason } = input;
        const reason = suppliedReason.trim();
        requirePurchase(
          uuid.test(operation) &&
            Number.isSafeInteger(due) &&
            due > 0 &&
            due <= MAX_PURCHASE_UNITS &&
            reason.length > 0 &&
            !reason.includes("\0") &&
            reason.length <= 1000,
          "bad_request",
        );
        const { line, request } = await resolveDeliveryLine(
          tx,
          actor,
          site,
          id,
          allocation,
        );
        const { client } = tx;
        const order = allocation ? null : id;
        const {
          rows: [saved],
        } = await client.query<
          RecordFields & {
            order_id: string | null;
            allocation_id: string | null;
            units: number;
            reason: string;
          }
        >(
          "SELECT * FROM purchase_balance_closure WHERE site_id = $1 AND operation_id = $2",
          [site, operation],
        );
        if (saved) {
          requirePurchase(
            saved.order_id === order &&
              saved.allocation_id === allocation &&
              saved.created_by === tx.actor &&
              Number(saved.units) === due &&
              saved.reason === reason,
            "receipt_conflict",
          );
          return { closure: saved };
        }
        requirePurchase(Number(line.outstanding) === due, "version_changed");
        if (line.part_bin_id) {
          const bin = requirePurchase(
            await stockLedger(tx).lockBin(site, line.part_bin_id),
            "not_found",
          );
          const onOrder = bin.onOrder - BigInt(due) * 1000n;
          requirePurchase(onOrder >= 0n, "stock_capacity");
          await updateRecord(tx, "part_bin", line.part_bin_id, {
            on_order: decimalText(onOrder, 3),
          });
        }
        const closure = await createRecord(tx, "purchase_balance_closure", {
          site_id: site,
          operation_id: operation,
          order_id: order,
          allocation_id: allocation,
          request_id: request.id,
          units: due,
          reason,
        });
        if (line.part_bin_id)
          await reconcilePartBinReservations(tx, site, line.part_bin_id);
        const jobs = await deliveryJobs(client, site, request.id, allocation);
        const terms = await loadTerms(client, site, line.terms_id);
        await alertReceiptLeads(
          tx,
          site,
          unfilledDeliveryJobs(jobs, terms.stock_units - due),
          [{ table: "purchase_balance_closure", id: closure.id }],
        );
        return { closure };
      });
    },

    recordSupplierReturn(
      person: string,
      site: string,
      id: string,
      allocation: string | null,
      input: { operation: string; receipt: string; units: number },
    ) {
      return transact(person, site, true, async (tx, actor) => {
        await resolveDeliveryLine(tx, actor, site, id, allocation);
        const { operation, receipt, units } = input;
        requirePurchase(
          uuid.test(operation) &&
            uuid.test(receipt) &&
            Number.isSafeInteger(units) &&
            units > 0,
          "bad_request",
        );
        const {
          rows: [delivery],
        } = await tx.client.query<{ excess_units: string }>(
          `SELECT excess_units FROM purchase_receipt
           WHERE site_id = $1 AND id = $2 AND ${allocation ? "allocation_id" : "order_id"} = $3`,
          [site, receipt, allocation ?? id],
        );
        requirePurchase(
          Number(requirePurchase(delivery, "not_found").excess_units) === units,
          "version_changed",
        );
        const { rows: amendments } = await tx.client.query(
          `SELECT 1 FROM purchase_held_amendment
           WHERE site_id = $1 AND receipt_id = $2 AND status = 'accepted'`,
          [site, receipt],
        );
        requirePurchase(amendments.length === 0, "invalid_state");
        const { rows: resolutions } = await tx.client.query<
          RecordFields & {
            receipt_id: string;
            operation_id: string;
            units: string;
          }
        >(
          `SELECT * FROM purchase_held_return
           WHERE site_id = $1 AND (operation_id = $2 OR receipt_id = $3)`,
          [site, operation, receipt],
        );
        if (resolutions.length) {
          const [saved] = resolutions;
          requirePurchase(
            resolutions.length === 1 &&
              saved?.operation_id === operation &&
              saved.receipt_id === receipt &&
              saved.created_by === tx.actor &&
              Number(saved.units) === units,
            "receipt_conflict",
          );
          return { supplier_return: saved };
        }
        return {
          supplier_return: await createRecord(tx, "purchase_held_return", {
            site_id: site,
            operation_id: operation,
            receipt_id: receipt,
            units,
          }),
        };
      });
    },

    heldAmendment(
      person: string,
      site: string,
      id: string,
      allocation: string | null,
      receipt: string,
      input:
        | { action: "preview" }
        | {
            action: "propose";
            operation: string;
            orderTotal: string;
            requestTotal: string;
          }
        | { action: "decide"; version: number; decision: DecisionInput }
        | { action: "accept"; version: number; operation: string },
    ) {
      return transact(
        person,
        site,
        input.action !== "preview",
        async (tx, actor) => {
          const deciding = input.action === "decide";
          const { line, request, buyer } = await resolveDeliveryLine(
            tx,
            actor,
            site,
            id,
            allocation,
            deciding,
          );
          const { client } = tx;
          const {
            rows: [delivery],
          } = await client.query<{ excess_units: string }>(
            `SELECT excess_units FROM purchase_receipt WHERE site_id = $1 AND id = $2
           AND ${allocation ? "allocation_id" : "order_id"} = $3`,
            [site, receipt, allocation ?? id],
          );
          const units = Number(
            requirePurchase(delivery, "not_found").excess_units,
          );
          requirePurchase(
            units > 0 && units <= MAX_PURCHASE_UNITS,
            "invalid_state",
          );
          const {
            rows: [amendment],
          } = await client.query<HeldAmendmentRow>(
            "SELECT * FROM purchase_held_amendment WHERE site_id = $1 AND receipt_id = $2",
            [site, receipt],
          );
          const { rows: returned } = await client.query(
            "SELECT 1 FROM purchase_held_return WHERE site_id = $1 AND receipt_id = $2",
            [site, receipt],
          );
          requirePurchase(returned.length === 0, "invalid_state");

          if (
            amendment &&
            input.action === "propose" &&
            amendment.operation_id === input.operation
          ) {
            requirePurchase(
              amendment.created_by === tx.actor &&
                amendment.order_total_minor === input.orderTotal &&
                amendment.request_total_minor === input.requestTotal,
              "receipt_conflict",
            );
            return { amendment };
          }
          if (
            amendment?.status === "accepted" &&
            input.action === "accept" &&
            amendment.acceptance_operation_id === input.operation
          ) {
            requirePurchase(
              amendment.updated_by === tx.actor,
              "receipt_conflict",
            );
            return { amendment };
          }

          const { totals, orderTotal, currentOrderTotal } =
            await heldAmendmentTerms(
              client,
              site,
              id,
              allocation,
              request.id,
              units,
            );
          const orderTotalText = String(orderTotal);
          const requestTotalText = String(
            requirePurchase(totals.get(request.id), "not_found"),
          );
          if (input.action === "preview" || input.action === "propose") {
            const { rows: openAmendments } = await client.query(
              `SELECT 1 FROM purchase_held_amendment m
               JOIN purchase_receipt r ON r.site_id = m.site_id AND r.id = m.receipt_id
               LEFT JOIN purchase_order_allocation a ON a.site_id = r.site_id AND a.id = r.allocation_id
               WHERE m.site_id = $1 AND m.status IN ('pending', 'approved')
                 AND (r.request_id = $2 OR COALESCE(r.order_id, a.order_id) = $3)
                 AND NOT EXISTS (
                   SELECT 1 FROM purchase_held_return h WHERE h.site_id = m.site_id AND h.receipt_id = m.receipt_id
                 )
               LIMIT 1`,
              [site, request.id, id],
            );
            requirePurchase(openAmendments.length === 0, "amendment_pending");
          }
          if (input.action === "preview") {
            requirePurchase(!amendment, "invalid_state");
            return {
              preview: {
                units,
                currency: line.currency,
                current_order_total_minor: String(currentOrderTotal),
                order_total_minor: orderTotalText,
                request_total_minor: requestTotalText,
              },
            };
          }
          if (input.action === "propose") {
            requirePurchase(!amendment, "invalid_state");
            const { rows: used } = await client.query(
              "SELECT 1 FROM purchase_held_amendment WHERE site_id = $1 AND operation_id = $2",
              [site, input.operation],
            );
            requirePurchase(used.length === 0, "receipt_conflict");
            requirePurchase(
              input.orderTotal === orderTotalText &&
                input.requestTotal === requestTotalText,
              "version_changed",
            );
            const proposed = await createRecord<HeldAmendmentRow>(
              tx,
              "purchase_held_amendment",
              {
                site_id: site,
                receipt_id: receipt,
                operation_id: input.operation,
                units,
                order_total_minor: orderTotalText,
                request_total_minor: requestTotalText,
              },
            );
            await heldAmendmentNotice(
              tx,
              request,
              id,
              allocation,
              buyer,
              proposed,
            );
            return { amendment: proposed };
          }

          const confirmed = requirePurchase(amendment, "not_found");
          requirePurchase(
            confirmed.version === input.version &&
              ((input.action === "decide" &&
                input.decision.decision === "reject") ||
                (confirmed.order_total_minor === orderTotalText &&
                  confirmed.request_total_minor === requestTotalText)),
            "version_changed",
          );
          if (deciding) {
            requirePurchase(confirmed.status === "pending", "invalid_state");
            requirePurchase(
              actor.held.site.includes("Manager") &&
                actor.personId !== buyer &&
                actor.personId !== request.created_by &&
                actor.personId !== confirmed.created_by,
              "role_refused",
            );
            if (input.decision.decision === "approve") {
              requirePurchase(
                await canApproveHeldAmendment(
                  client,
                  actor,
                  request,
                  id,
                  allocation,
                  buyer,
                  confirmed,
                ),
                "purchase_limit",
              );
            }
            return {
              amendment: await updateRecord<HeldAmendmentRow>(
                tx,
                "purchase_held_amendment",
                confirmed.id,
                {
                  status:
                    input.decision.decision === "approve"
                      ? "approved"
                      : "rejected",
                  decided_by: actor.personId,
                  decided_at: now().toISOString(),
                  decision_reason: input.decision.reason,
                },
              ),
            };
          }
          requirePurchase(confirmed.status === "approved", "invalid_state");
          const { rows: used } = await client.query(
            "SELECT 1 FROM purchase_receipt WHERE site_id = $1 AND operation_id = $2",
            [site, input.operation],
          );
          requirePurchase(used.length === 0, "receipt_conflict");
          const result = await postPurchaseReceiptDelivery(tx, site, {
            bin: line.part_bin_id,
            currency: line.currency,
            terms: {
              packSize: line.pack_size,
              packPrice: line.pack_price,
              outstanding: units,
            },
            delivery: { packs: 0, looseUnits: units, damagedUnits: 0 },
            fromHeld: true,
          });
          if (result.error) throw new PurchaseRefusal(result.error);
          const posting = requirePurchase(
            result.receipt.posting,
            "invalid_receipt",
          );
          const accepted = await createRecord(tx, "purchase_receipt", {
            site_id: site,
            operation_id: input.operation,
            request_id: request.id,
            order_id: allocation ? null : id,
            allocation_id: allocation,
            held_source_receipt_id: receipt,
            packs: 0,
            loose_units: units,
            damaged_units: 0,
            delivered_units: 0,
            accepted_units: units,
            excess_units: 0,
            remaining_units: line.outstanding,
            receipt_value: posting.receiptValue,
            variance: posting.variance,
          });
          await refreshDirectPurchaseReadiness(tx, site, [request]);
          await alertReceiptLeads(
            tx,
            site,
            await deliveryJobs(client, site, request.id, allocation),
            [{ table: "purchase_receipt", id: accepted.id }],
          );
          return {
            amendment: await updateRecord<HeldAmendmentRow>(
              tx,
              "purchase_held_amendment",
              confirmed.id,
              {
                status: "accepted",
                acceptance_operation_id: input.operation,
              },
            ),
          };
        },
      );
    },

    receiveAllocatedOrder,
    async receiveAllocatedLine(
      person: string,
      site: string,
      id: string,
      allocation: string,
      operation: string,
      delivery: Parameters<typeof postPurchaseReceipt>[4],
      due: number,
    ) {
      const result = await receiveAllocatedOrder(person, site, id, [
        { allocation, operation, delivery, due },
      ]);
      if ("error" in result) return result;
      return { receipt: result.receipts[0] };
    },

    receivableOrders(
      person: string,
      site: string,
      search: string,
      limit: number | null = 50,
    ) {
      return transact(person, site, false, async ({ client }, actor) => {
        requirePurchase(
          actor.held.site.some((role) => can(role, PURCHASE_ACTIONS.receive)),
          "role_refused",
        );
        const { rows } = await client.query<{
          id: string;
          code: string;
          kind: "order" | "allocation";
          buyer: string;
          origins: string[];
          vendor: string;
          due: number;
        }>(
          `WITH candidates AS (
             SELECT id, code, kind, buyer, array_agg(request_id) AS origins,
                    vendor, created_at, SUM(due) AS due
             FROM (${receivableLinesSql}) lines
             GROUP BY id, code, kind, buyer, vendor, created_at
           )
           SELECT id, code, kind, buyer, origins, vendor, due::float8 AS due FROM candidates
           WHERE due > 0
             AND ($2 = '' OR strpos(lower(vendor), lower($2)) > 0 OR strpos(lower(code), lower($2)) > 0 OR strpos(id::text, lower($2)) > 0)
           ORDER BY created_at DESC, id DESC`,
          [site, search],
        );
        const orders = [];
        for (const row of rows) {
          const origins = await Promise.all(
            row.origins.map((id) => getRequest(client, site, id)),
          );
          if (
            !origins.every((request) => {
              if (!request || request.deleted_at) return false;
              return mayReceive(actor, {
                ...subjectOf(request, null),
                buyerId: row.buyer,
              });
            })
          )
            continue;
          orders.push({
            id: row.id,
            code: row.code,
            kind: row.kind,
            vendor: row.vendor,
            due: row.due,
          });
          if (orders.length === limit) break;
        }
        return { orders };
      });
    },

    /** Every order with goods still due, by line. Booked services aren't goods. */
    incomingDeliveries(person: string, site: string) {
      return transact(person, site, false, async ({ client }, actor) => {
        requirePurchase(mayReceive(actor, null), "role_refused");
        const { rows } = await client.query<
          Omit<ShortageDelivery, "lines"> &
            ShortageDeliveryLine & {
              buyer: string;
              request_id: string;
              requester: string;
              removed: boolean;
              goods: boolean;
            }
        >(
          `SELECT l.id, l.code, l.kind, l.buyer, l.vendor, l.due::float8 AS due,
                  l.expected_date::text AS expected_date, q.part_id, pb.storeroom_id,
                  q.id AS request_id, q.created_by AS requester,
                  q.deleted_at IS NOT NULL AS removed, q.line_kind <> 'service' AS goods
           FROM (${receivableLinesSql}) l
           JOIN purchase_request q ON q.site_id = $1 AND q.id = l.request_id
           LEFT JOIN part_bin pb ON pb.site_id = $1 AND pb.id = q.part_bin_id
           ORDER BY l.code, l.id, q.id`,
          [site],
        );
        const withheld = new Set(
          rows
            .filter(
              (row) =>
                row.removed ||
                !mayReceive(actor, {
                  requestId: row.request_id,
                  requesterId: row.requester,
                  buyerId: row.buyer,
                }),
            )
            .map(({ id }) => id),
        );
        const deliveries = new Map<string, ShortageDelivery>();
        for (const row of rows) {
          if (withheld.has(row.id) || !row.goods || row.due <= 0) continue;
          const { id, kind, code, vendor } = row;
          const delivery = deliveries.get(id) ?? {
            id,
            kind,
            code,
            vendor,
            lines: [],
          };
          delivery.lines.push({
            part_id: row.part_id,
            storeroom_id: row.storeroom_id,
            due: row.due,
            expected_date: row.expected_date,
          });
          deliveries.set(id, delivery);
        }
        return { deliveries: [...deliveries.values()] };
      });
    },

    orderDetail(person: string, site: string, id: string) {
      return transact(person, site, false, async (tx, actor) => {
        const order = requirePurchase(
          (
            await tx.client.query<OrderRow>(
              "SELECT * FROM purchase_order WHERE site_id = $1 AND id = $2",
              [site, id],
            )
          ).rows[0],
          "not_found",
        );
        const request = requirePurchase(
          await getRequest(tx.client, site, order.request_id),
          "not_found",
        );
        requirePurchase(
          policy.authorize(actor, "read", subjectOf(request, order)),
          "not_found",
        );
        const view = await viewFor(tx.client, actor, request, order);
        const terms = await loadTerms(tx.client, site, order.terms_id);
        const history =
          order.status === "dispatched"
            ? await receiptHistory(tx.client, site, id)
            : [];
        const closure =
          order.status === "dispatched"
            ? await balanceClosure(tx.client, site, id, false)
            : undefined;
        const due =
          terms.stock_units -
          (closure?.units ?? 0) -
          history.reduce(
            (sum, row) => sum + (row.held_source_receipt_id ? 0 : row.accepted),
            0,
          );
        const receiving =
          order.status === "dispatched"
            ? {
                enabled:
                  due > 0 &&
                  actor.held.site.some((role) =>
                    can(role, PURCHASE_ACTIONS.receive),
                  ) &&
                  !!policy.authorize(
                    actor,
                    "receive",
                    subjectOf(request, order),
                  ),
                due,
                closure,
                receiving_bin: (request.part_bin_id
                  ? await liveBin(tx.client, site, request.part_bin_id)
                  : undefined
                )?.bin_name,
                close_jobs:
                  due > 0 &&
                  policy.authorize(
                    actor,
                    "resolve_delivery",
                    subjectOf(request, order),
                  )
                    ? await closurePreview(
                        tx.client,
                        site,
                        view.jobs,
                        terms.stock_units - due,
                      )
                    : [],
                can_return:
                  history.some(
                    (entry) =>
                      entry.held > 0 &&
                      !entry.supplier_return &&
                      entry.amendment?.status !== "accepted",
                  ) &&
                  !!policy.authorize(
                    actor,
                    "resolve_delivery",
                    subjectOf(request, order),
                  ),
                can_decide_amendment:
                  actor.held.site.includes("Manager") &&
                  actor.personId !== order.created_by &&
                  actor.personId !== request.created_by,
                can_resolve: !!policy.authorize(
                  actor,
                  "resolve_delivery",
                  subjectOf(request, order),
                ),
                can_close:
                  due > 0 &&
                  !!policy.authorize(
                    actor,
                    "resolve_delivery",
                    subjectOf(request, order),
                  ),
                request_id: request.id,
                request_code: request.code,
                order_code: order.code,
                jobs: view.jobs.map((job) => job.work_order_id),
                job_names: view.jobs,
                history,
              }
            : undefined;
        const dispatch =
          order.status === "dispatched"
            ? await readOrderDispatch(tx.client, site, "purchase_order", id)
            : undefined;
        return {
          request: attachOrderDispatch(view, dispatch),
          order: {
            id: order.id,
            code: order.code,
            site_id: site,
            version: order.version,
            status: order.status,
            part: view.part_name,
            ...(view.part_unit && { part_unit: view.part_unit }),
            vendor: view.vendor_name,
            currency: terms.currency,
            lead_days: terms.lead_time_days,
            terms: view.order?.terms ?? terms,
            ...(view.destination && {
              destination: view.destination,
            }),
            ...(request.line_kind === "service" && {
              service_date:
                (await readServiceDate(tx.client, site, id, null)) ?? null,
              can_record_service_date:
                order.status !== "rejected" &&
                !!policy.authorize(
                  actor,
                  "record_service_date",
                  subjectOf(request, order),
                ),
            }),
            receiving,
            ...(dispatch && { dispatch }),
          },
        };
      });
    },

    detail(person: string, site: string, id: string) {
      return transact(person, site, false, async (tx, actor) => {
        const row = requirePurchase(
          await getRequest(tx.client, site, id),
          "not_found",
        );
        const order = (await getOrder(tx.client, site, id)) ?? null;
        requirePurchase(
          policy.authorize(actor, "read", subjectOf(row, order)),
          "not_found",
        );
        const view = await viewFor(tx.client, actor, row, order);
        const dispatch =
          order?.status === "dispatched"
            ? await readOrderDispatch(
                tx.client,
                site,
                "purchase_order",
                order.id,
              )
            : undefined;
        const request = attachOrderDispatch(view, dispatch);
        const position =
          row.part_bin_id && policy.authorize(actor, "read", null)
            ? await plan(
                tx.client,
                site,
                await liveBin(tx.client, site, row.part_bin_id),
              )
            : null;
        const projection =
          position?.thresholds &&
          purchaseProjection(
            position.stock.available,
            position.stock.onOrder,
            position.stock.pending,
            position.thresholds.shortages,
            position.thresholds.maximum,
            0,
          );
        return { request, projection: projection ?? null };
      });
    },

    replenishment(person: string, site: string, alert: string) {
      return transact(person, site, false, async (tx, actor) => ({
        suggestion: await replenishmentSuggestion(tx.client, actor, site, {
          alert_id: alert,
        }),
      }));
    },

    preview(
      person: string,
      site: string,
      binId: string,
      offerId: string,
      units: number | null,
      source?: { alert_id: string } | { pm_work_order_id: string },
    ) {
      return transact(person, site, false, async (tx, actor) => {
        authority(actor, "read", null);
        const bin = requirePurchase(
          await liveBin(tx.client, site, binId),
          "not_found",
        );
        const offer = requirePurchase(
          await liveOffer(tx.client, site, bin.part_id, offerId),
          "offer_unavailable",
        );
        if (source) {
          return replenishmentQuote(
            tx,
            actor,
            site,
            source,
            binId,
            offerId,
            offer,
          );
        }
        const { stock, thresholds } = requirePurchase(
          await plan(tx.client, site, bin),
          "not_found",
        );
        const demand =
          thresholds && purchaseDemand({ ...stock, ...thresholds });
        const needed =
          units ?? (demand?.below_minimum ? Math.ceil(demand.remaining) : 0);
        const terms =
          needed === 0
            ? null
            : requirePurchase(
                purchaseTerms(
                  offer,
                  needed,
                  dayIn(actor.time_zone, now()),
                  true,
                ),
                "bad_request",
              );
        return {
          currency: actor.currency,
          ...stock,
          demand,
          terms,
          projection:
            thresholds &&
            terms &&
            purchaseProjection(
              stock.available,
              stock.onOrder,
              stock.pending,
              thresholds.shortages,
              thresholds.maximum,
              terms.stock_units,
            ),
        };
      });
    },

    previewDirect(
      person: string,
      site: string,
      input: {
        destination: DirectPurchaseDestination;
        part_vendor_id: string;
        units: number;
      },
    ) {
      return transact(person, site, false, async (tx, actor) => {
        authority(actor, "submit", null);
        const destination = input.destination;
        requirePurchase(
          (await liveJobs(tx.client, site, [destination.work_order_id], false))
            .length,
          "not_found",
        );
        const offer = requirePurchase(
          await liveOffer(
            tx.client,
            site,
            destination.part_id,
            input.part_vendor_id,
          ),
          "offer_unavailable",
        );
        const terms = requirePurchase(
          purchaseTerms(
            offer,
            input.units,
            dayIn(actor.time_zone, now()),
            true,
          ),
          "bad_request",
        );
        return {
          currency: actor.currency,
          terms,
          available: 0,
          onOrder: 0,
          pending: 0,
          demand: null,
          projection: null,
        };
      });
    },

    /** What an automation rule suggested, for someone who may submit it here. It writes nothing. */
    suggestion(person: string, site: string, id: string) {
      return transact(person, site, false, async (tx, actor) => {
        authority(actor, "submit", null);
        const suggestion = await readSuggestion(tx.client, id, person);
        requirePurchase(suggestion?.site_id === site, "not_found");
        return { suggestion: requirePurchase(suggestion, "not_found") };
      });
    },

    submit(person: string, site: string, input: NewPurchaseRequest) {
      return transact(person, site, true, async (tx, actor) => {
        authority(actor, "submit", null);
        const operation = input.operation_id ?? null;
        // The site's purchasing lock is held, so a draft sent twice at once
        // meets here too: the second finds what the first saved.
        const {
          rows: [sent],
        } = await tx.client.query<RequestRow>(
          "SELECT * FROM purchase_request WHERE site_id = $1 AND operation_id = $2",
          [site, operation],
        );
        if (sent) {
          requirePurchase(sent.created_by === tx.actor, "receipt_conflict");
          const order = (await getOrder(tx.client, site, sent.id)) ?? null;
          authority(actor, "read", subjectOf(sent, order));
          return { request: await viewFor(tx.client, actor, sent, order) };
        }
        const destination = input.destination;
        const bin = input.part_bin_id
          ? requirePurchase(
              await liveBin(tx.client, site, input.part_bin_id, true),
              "not_found",
            )
          : null;
        const part = requirePurchase(
          destination?.part_id ?? bin?.part_id,
          "not_found",
        );
        requirePurchase(
          !destination || (!bin && !input.replenishment),
          "bad_request",
        );
        if (operation && (await isRuleRun(tx.client, operation))) {
          const suggestion = await readSuggestion(tx.client, operation, person);
          requirePurchase(
            suggestion?.site_id === site && suggestion.part_id === part,
            "not_found",
          );
        }
        const offer = requirePurchase(
          await liveOffer(tx.client, site, part, input.part_vendor_id, true),
          "offer_unavailable",
        );
        let requestJobs = destination
          ? [{ work_order_id: destination.work_order_id, units: input.units }]
          : input.jobs;
        let reviewedTerms: Awaited<
          ReturnType<typeof replenishmentQuote>
        >["terms"] = null;
        if (input.replenishment) {
          const quote = await replenishmentQuote(
            tx,
            actor,
            site,
            "alert_id" in input.replenishment
              ? { alert_id: input.replenishment.alert_id }
              : { pm_work_order_id: input.replenishment.pm_work_order_id },
            requirePurchase(bin, "not_found").id,
            input.part_vendor_id,
            offer,
          );
          requirePurchase(
            quote.replenishment.review_token !== null &&
              quote.replenishment.review_token ===
                input.replenishment.review_token &&
              quote.replenishment.units === input.units,
            "version_changed",
          );
          reviewedTerms = quote.terms;
          let remaining = input.units;
          requestJobs = quote.replenishment.suggestion.jobs.flatMap((job) => {
            const units = Math.min(remaining, Math.ceil(job.units));
            remaining -= units;
            return units > 0
              ? [{ work_order_id: job.work_order_id, units }]
              : [];
          });
        }
        const jobs = await liveJobs(
          tx.client,
          site,
          requestJobs.map((job) => job.work_order_id),
          true,
        );
        requirePurchase(jobs.length === requestJobs.length, "not_found");
        requirePurchase(
          requestJobs.reduce((units, job) => units + job.units, 0) <=
            input.units,
          "bad_request",
        );
        const terms = requirePurchase(
          reviewedTerms ??
            purchaseTerms(
              offer,
              input.units,
              dayIn(actor.time_zone, now()),
              true,
            ),
          "bad_request",
        );
        const saved = await saveTerms(tx, {
          site,
          part: part,
          offer: input.part_vendor_id,
          currency: actor.currency,
          leadTime: offer.lead_time_days,
          terms,
        });
        const row = await createRecord<RequestRow>(tx, "purchase_request", {
          site_id: site,
          operation_id: operation,
          part_bin_id: bin?.id ?? null,
          part_id: part,
          line_kind: destination?.line_kind ?? "stock",
          destination_work_order_id: destination?.work_order_id ?? null,
          terms_id: saved.id,
          requested_units: input.units,
        });
        const subject = subjectOf(row, null);
        authority(actor, "read", subject);
        for (const job of requestJobs)
          await createRecord(tx, "purchase_request_job", {
            ...job,
            site_id: site,
            request_id: row.id,
          });
        await refreshDirectPurchaseReadiness(tx, site, [row]);
        await recordPurchaseHistory(tx, row, null, "submitted");
        await approvalNotice(tx, row, null, [
          { table: "purchase_terms", id: saved.id },
        ]);
        return { request: await viewFor(tx.client, actor, row, null) };
      });
    },

    decideRequest(
      person: string,
      site: string,
      id: string,
      version: number,
      input: DecisionInput,
    ) {
      return change(
        person,
        site,
        id,
        "decide_request",
        async (tx, actor, request) => {
          requirePurchase(request.version === version, "version_changed");
          requirePurchase(request.status === "pending", "invalid_state");
          const refusal = await decisionRefusal(
            tx.client,
            actor,
            request,
            null,
            input.decision,
          );
          if (refusal) throw new PurchaseRefusal(refusal);
          const { enabled, ceiling } = await decisionAuthority(
            tx.client,
            actor,
            "decide_request",
            subjectOf(request, null),
          );
          const action = input.decision === "approve" ? "approved" : "rejected";
          const row = await updateRecord<RequestRow>(
            tx,
            "purchase_request",
            id,
            { status: action },
          );
          await refreshDirectPurchaseReadiness(tx, site, [row]);
          await recordPurchaseHistory(tx, row, null, action, {
            reason: input.reason,
            limitsEnabled: enabled,
            ceiling,
          });
          await emitEvent(tx, {
            kind: "purchase_request_decided",
            siteId: site,
            recordId: id,
            payload: { action },
          });
          return { request: await viewFor(tx.client, actor, row, null) };
        },
      );
    },

    allocatedOrderDetail(person: string, site: string, id: string) {
      return transact(person, site, false, async ({ client }, actor) => {
        const result = await client.query<AllocatedOrderRow>(
          "SELECT * FROM purchase_allocated_order WHERE site_id = $1 AND id = $2",
          [site, id],
        );
        const order = requirePurchase(result.rows[0], "not_found");
        const { rows } = await client.query<{
          id: string;
          request_id: string;
          terms_id: string;
          assigned_units: number;
          jobs: AllocationInput["jobs"];
        }>(
          `SELECT a.id, a.request_id, a.terms_id, a.assigned_units, COALESCE((
            SELECT jsonb_agg(jsonb_build_object('work_order_id', j.work_order_id, 'units', j.units)
              ORDER BY j.work_order_id)
            FROM purchase_order_allocation_job j WHERE j.allocation_id = a.id), '[]') AS jobs
            FROM purchase_order_allocation a WHERE a.site_id = $1 AND a.order_id = $2 ORDER BY a.request_id`,
          [site, id],
        );
        requirePurchase(rows.length > 0, "not_found");
        const lines = [];
        const origins = [];
        for (const line of rows) {
          const request = requirePurchase(
            await getRequest(client, site, line.request_id),
            "not_found",
          );
          requirePurchase(
            policy.authorize(actor, "read", {
              ...subjectOf(request, null),
              buyerId: order.created_by,
            }),
            "not_found",
          );
          origins.push(request);
          const destination = await purchaseDestination(client, request);
          const jobs = await namedJobs(client, site, line.jobs);
          const terms = await loadTerms(client, site, line.terms_id);
          const history =
            order.status === "dispatched"
              ? await receiptHistory(client, site, line.id, true)
              : [];
          const closure =
            order.status === "dispatched"
              ? await balanceClosure(client, site, line.id, true)
              : undefined;
          const due =
            terms.stock_units -
            (closure?.units ?? 0) -
            history.reduce(
              (sum, receipt) =>
                sum + (receipt.held_source_receipt_id ? 0 : receipt.accepted),
              0,
            );
          const partRow = (
            await client.query<{ name: string; stock_unit: string | null }>(
              "SELECT name, stock_unit FROM part WHERE id = $1",
              [request.part_id],
            )
          ).rows[0];
          lines.push({
            id: line.id,
            request_id: line.request_id,
            request_code: request.code,
            part_name: partRow?.name ?? request.part_id,
            ...(partRow?.stock_unit && { part_unit: partRow.stock_unit }),
            jobs,
            assigned_units: line.assigned_units,
            terms: await amendedTerms(client, site, terms, line.id, true),
            ...(destination && { destination }),
            ...(request.line_kind === "service" && {
              service_date:
                (await readServiceDate(client, site, id, line.id)) ?? null,
              can_record_service_date:
                order.status !== "rejected" &&
                !!policy.authorize(actor, "record_service_date", {
                  ...subjectOf(request, null),
                  buyerId: order.created_by,
                }),
            }),
            ...(order.status === "dispatched" && {
              receiving: {
                enabled:
                  due > 0 &&
                  actor.held.site.some((role) =>
                    can(role, PURCHASE_ACTIONS.receive),
                  ),
                request_id: request.id,
                request_code: request.code,
                order_code: order.code,
                closure,
                receiving_bin: (request.part_bin_id
                  ? await liveBin(client, site, request.part_bin_id)
                  : undefined
                )?.bin_name,
                close_jobs:
                  due > 0 &&
                  policy.authorize(actor, "resolve_delivery", {
                    ...subjectOf(request, null),
                    buyerId: order.created_by,
                  })
                    ? await closurePreview(
                        client,
                        site,
                        line.jobs,
                        terms.stock_units - due,
                      )
                    : [],
                can_decide_amendment:
                  actor.held.site.includes("Manager") &&
                  actor.personId !== order.created_by &&
                  actor.personId !== request.created_by,
                can_resolve: !!policy.authorize(actor, "resolve_delivery", {
                  ...subjectOf(request, null),
                  buyerId: order.created_by,
                }),
                can_return:
                  history.some(
                    (entry) =>
                      entry.held > 0 &&
                      !entry.supplier_return &&
                      entry.amendment?.status !== "accepted",
                  ) &&
                  !!policy.authorize(actor, "resolve_delivery", {
                    ...subjectOf(request, null),
                    buyerId: order.created_by,
                  }),
                can_close:
                  due > 0 &&
                  !!policy.authorize(actor, "resolve_delivery", {
                    ...subjectOf(request, null),
                    buyerId: order.created_by,
                  }),
                jobs: line.jobs.map(({ work_order_id }) => work_order_id),
                job_names: jobs,
                due,
                history,
              },
            }),
          });
        }
        if (
          !origins.every((origin) =>
            policy.authorize(actor, "receive", {
              ...subjectOf(origin, null),
              buyerId: order.created_by,
            }),
          )
        ) {
          for (const line of lines)
            if (line.receiving) line.receiving.enabled = false;
        }
        const actions: PurchaseDecision[] = [];
        if (
          order.status === "pending" &&
          actor.held.site.includes("Manager") &&
          actor.personId !== order.created_by &&
          origins.every(
            (origin) =>
              actor.personId !== origin.created_by &&
              policy.authorize(actor, "decide_order", {
                ...subjectOf(origin, null),
                buyerId: order.created_by,
              }),
          ) &&
          !(await editedPendingAllocation(client, order, actor.personId))
        ) {
          if (
            await reviewAllocation(
              client,
              order,
              actor,
              origins,
              await allocatedReviewLines(client, order),
            )
          )
            actions.push("approve");
          actions.push("reject");
        }
        const vendor = (
          await client.query<{ name: string }>(
            "SELECT name FROM vendor WHERE id = $1",
            [order.vendor_id],
          )
        ).rows[0];
        const can_edit =
          (order.status === "pending" || order.status === "approved") &&
          actor.held.site.includes("Storekeeper") &&
          origins.every((origin) =>
            policy.authorize(actor, "edit_order", {
              ...subjectOf(origin, null),
              buyerId: order.created_by,
            }),
          );
        const vendors = can_edit
          ? (
              await client.query<{ id: string; name: string }>(
                `SELECT v.id, v.name FROM vendor v JOIN part_vendor pv ON pv.vendor_id = v.id
           WHERE pv.site_id = $1 AND pv.part_id = ANY($2::uuid[]) AND v.id <> $3
             AND pv.deleted_at IS NULL AND v.deleted_at IS NULL AND pv.last_price IS NOT NULL
           GROUP BY v.id HAVING count(*) = $4 ORDER BY v.name, v.id`,
                [
                  site,
                  origins.map(({ part_id }) => part_id),
                  order.vendor_id,
                  new Set(origins.map(({ part_id }) => part_id)).size,
                ],
              )
            ).rows
          : [];
        const dispatch =
          order.status === "dispatched"
            ? await readOrderDispatch(
                client,
                site,
                "purchase_allocated_order",
                id,
              )
            : undefined;
        return {
          order: allocatedOrderView(order),
          lines,
          ...(dispatch && { dispatch }),
          can_edit,
          vendors,
          available_actions: actions,
          vendor_name: vendor?.name ?? order.vendor_id,
        };
      });
    },

    createAllocatedOrders(
      person: string,
      site: string,
      orders: readonly (readonly AllocationInput[])[],
      batchId: string = randomUUID(),
      review: { preview?: boolean; token?: string } = {},
    ) {
      return transact(person, site, !review.preview, async (tx, actor) => {
        requirePurchase(
          actor.held.site.includes("Storekeeper"),
          "role_refused",
        );
        requirePurchase(
          orders.length > 0 && orders.every((order) => order.length > 0),
          "bad_request",
        );
        const fingerprint = createHash("sha256")
          .update(JSON.stringify(orders))
          .digest("hex");
        const stored = await tx.client.query<
          AllocatedOrderRow & { batch_fingerprint: string }
        >(
          `SELECT * FROM purchase_allocated_order WHERE site_id = $1 AND batch_id = $2
           ORDER BY batch_position`,
          [site, batchId],
        );
        if (stored.rows.length > 0) {
          requirePurchase(
            stored.rows.every((row) => row.created_by === actor.personId),
            "not_found",
          );
          requirePurchase(
            stored.rows.every((row) => row.batch_fingerprint === fingerprint),
            "invalid_state",
          );
        }
        const requests = new Map<string, RequestRow>();
        const quotes = new Map<string, Awaited<ReturnType<typeof loadTerms>>>();
        const prepared = [];
        for (const order of orders) {
          const lines = [];
          const seen = new Set<string>();
          for (const input of order) {
            requirePurchase(!seen.has(input.request_id), "bad_request");
            seen.add(input.request_id);
            const request = requirePurchase(
              requests.get(input.request_id) ??
                (await getRequest(
                  tx.client,
                  site,
                  input.request_id,
                  !review.preview,
                )),
              "not_found",
            );
            const subject = subjectOf(request, null);
            requirePurchase(
              policy.authorize(actor, "read", subject),
              "not_found",
            );
            authority(actor, "create_order", subject);
            if (stored.rows.length > 0) continue;
            requirePurchase(
              request.version === input.version,
              "version_changed",
            );
            requirePurchase(
              request.status === "approved" &&
                !(await getOrder(tx.client, site, request.id)),
              "invalid_state",
            );
            const quote =
              quotes.get(request.id) ??
              (await loadTerms(tx.client, site, request.terms_id));
            requirePurchase(
              quote.currency === actor.currency,
              "offer_unavailable",
            );
            requests.set(request.id, request);
            quotes.set(request.id, quote);
            const offer = requirePurchase(
              await liveOffer(
                tx.client,
                site,
                request.part_id,
                input.part_vendor_id,
                !review.preview,
              ),
              "offer_unavailable",
            );
            const terms = requirePurchase(
              purchaseTerms(
                offer,
                input.units,
                dayIn(actor.time_zone, now()),
                true,
              ),
              "bad_request",
            );
            lines.push({
              input,
              request,
              terms,
              leadTime: offer.lead_time_days,
              requestId: request.id,
              vendorId: terms.vendor_id,
              units: input.units,
              totalMinor: BigInt(terms.total_minor),
            });
          }
          if (stored.rows.length > 0) continue;
          const vendor = lines[0]?.vendorId;
          requirePurchase(
            vendor && lines.every((line) => line.vendorId === vendor),
            "bad_request",
          );
          prepared.push({ vendor, allocations: lines });
        }

        if (stored.rows.length > 0) return { orders: stored.rows };
        const retained = await retainedAllocations(tx.client, site, [
          ...requests.keys(),
        ]);
        const lines = prepared.flatMap((order) => order.allocations);
        const check = requirePurchase(
          checkPurchaseAllocations(
            site,
            [...requests.values()].map((request) => {
              const quote = requirePurchase(
                quotes.get(request.id),
                "invalid_state",
              );
              return {
                id: request.id,
                siteId: site,
                vendorId: quote.vendor_id,
                units: Number(request.requested_units),
                approvedUnits: quote.stock_units,
                totalMinor: BigInt(quote.total_minor),
              };
            }),
            retained,
            prepared,
            { enabled: false, request: null, order: null },
          ),
          "stock_capacity",
        );

        const totals = new Map<string, bigint>();
        const allocatedUnits = new Map<string, number>();
        const jobUsage = new Map<string, Map<string, number>>();
        for (const line of [
          ...retained,
          ...lines.map((entry) => ({ ...entry, jobs: entry.input.jobs })),
        ]) {
          totals.set(
            line.requestId,
            (totals.get(line.requestId) ?? 0n) + line.totalMinor,
          );
          allocatedUnits.set(
            line.requestId,
            (allocatedUnits.get(line.requestId) ?? 0) + line.units,
          );
          const usage =
            jobUsage.get(line.requestId) ?? new Map<string, number>();
          const distinct = new Set(line.jobs.map((job) => job.work_order_id));
          requirePurchase(
            distinct.size === line.jobs.length &&
              line.jobs.every(
                (job) => Number.isSafeInteger(job.units) && job.units > 0,
              ) &&
              line.jobs.reduce((sum, job) => sum + job.units, 0) <= line.units,
            "bad_request",
          );
          for (const job of line.jobs)
            usage.set(
              job.work_order_id,
              (usage.get(job.work_order_id) ?? 0) + job.units,
            );
          jobUsage.set(line.requestId, usage);
        }
        for (const [id, usage] of jobUsage) {
          const capacities = new Map(
            (await jobsFor(tx.client, site, id)).map((job) => [
              job.work_order_id,
              job.units,
            ]),
          );
          requirePurchase(
            [...usage].every(
              ([job, units]) => units <= (capacities.get(job) ?? 0),
            ),
            "stock_capacity",
          );
          const request = requirePurchase(requests.get(id), "invalid_state");
          const remainingUnits =
            Number(request.requested_units) - (allocatedUnits.get(id) ?? 0);
          const outstandingJobs = [...capacities].reduce(
            (sum, [job, units]) => sum + units - (usage.get(job) ?? 0),
            0,
          );
          requirePurchase(outstandingJobs <= remainingUnits, "stock_capacity");
        }

        const reviewed = [];
        for (const { vendor, allocations } of prepared) {
          const origins = allocations.map((line) => line.request);
          const orderCost = allocations.reduce(
            (sum, line) => sum + line.totalMinor,
            0n,
          );
          const decisions = await Promise.all(
            origins.map((request) => approvalCeiling(tx.client, request, null)),
          );
          requirePurchase(
            decisions.every((decision) => decision.approved),
            "invalid_state",
          );
          const reasons = new Set(
            allocations.flatMap((line) => [
              ...(check.changedApproval.get(line.requestId) ?? []),
              ...purchaseIncreases(
                requirePurchase(quotes.get(line.requestId), "invalid_state"),
                line.terms,
              ),
            ]),
          );
          const reviewer = decisions[0]?.actor;
          if (decisions.some((decision) => decision.actor !== reviewer))
            reasons.add("approvers");
          const approver =
            !reasons.size && reviewer && uuid.test(reviewer)
              ? await liveActor(tx.client, reviewer, site, true)
              : null;
          const authority =
            approver &&
            (await allocationAuthority(
              tx.client,
              approver,
              actor.personId,
              origins,
              totals,
              orderCost,
            ));
          const approval = authority?.approval ?? null;
          if (!approval && !reasons.size)
            reasons.add(authority?.reason ?? "approver");
          reviewed.push({
            vendor,
            allocations,
            approval,
            approver,
            orderCost,
            reasons: purchaseApprovalReasons.filter((reason) =>
              reasons.has(reason),
            ),
          });
        }
        const preview = reviewed.map(
          ({ vendor, allocations, approval, orderCost, reasons }) => ({
            vendor_id: vendor,
            status: approval ? ("approved" as const) : ("pending" as const),
            approval_reasons: reasons,
            total_minor: orderCost.toString(),
            currency: actor.currency,
            lines: allocations.map(({ input, terms }) => ({ ...input, terms })),
          }),
        );
        const token = createHash("sha256")
          .update(JSON.stringify(preview))
          .digest("hex");
        if (review.preview) return { orders: [], preview, token };
        requirePurchase(
          !review.token || review.token === token,
          "version_changed",
        );
        const saved = [];
        for (const [
          position,
          { vendor, allocations, approval, approver },
        ] of reviewed.entries()) {
          const order = await createRecord<AllocatedOrderRow>(
            tx,
            "purchase_allocated_order",
            {
              site_id: site,
              vendor_id: vendor,
              batch_id: batchId,
              batch_position: position,
              batch_fingerprint: fingerprint,
              ...(approval &&
                approver && {
                  status: "approved",
                  decided_by: approver.personId,
                  limits_enabled: approval.enabled,
                  request_ceiling_minor: approval.request?.toString() ?? null,
                  order_ceiling_minor: approval.order?.toString() ?? null,
                }),
            },
          );
          const changed: ChangedRecord[] = [];
          for (const line of allocations) {
            const terms = await saveTerms(tx, {
              site,
              part: line.request.part_id,
              offer: line.input.part_vendor_id,
              currency: actor.currency,
              leadTime: line.leadTime,
              terms: line.terms,
            });
            const allocation = await createRecord(
              tx,
              "purchase_order_allocation",
              {
                site_id: site,
                order_id: order.id,
                request_id: line.requestId,
                part_id: line.request.part_id,
                vendor_id: vendor,
                terms_id: terms.id,
                assigned_units: line.input.units,
              },
            );
            for (const job of line.input.jobs)
              await createRecord(tx, "purchase_order_allocation_job", {
                ...job,
                site_id: site,
                request_id: line.requestId,
                allocation_id: allocation.id,
              });
            changed.push(
              { table: "purchase_order_allocation", id: allocation.id },
              { table: "purchase_terms", id: terms.id },
            );
          }
          saved.push({ order, changed });
        }
        for (const { order, changed } of saved)
          await allocationNotice(tx, order, changed);
        return { orders: saved.map(({ order }) => order) };
      });
    },

    reviseAllocatedLine(
      person: string,
      site: string,
      id: string,
      lineId: string,
      version: number,
      input: Pick<PurchaseOrderEdit, "units" | "expected_date"> & {
        vendor_id?: string;
      },
      review: { preview?: boolean; token?: string } = {},
    ) {
      return transact(person, site, true, async (tx, actor) => {
        const order = requirePurchase(
          (
            await tx.client.query<AllocatedOrderRow>(
              "SELECT * FROM purchase_allocated_order WHERE site_id = $1 AND id = $2 FOR UPDATE",
              [site, id],
            )
          ).rows[0],
          "not_found",
        );
        requirePurchase(
          actor.held.site.includes("Storekeeper"),
          "role_refused",
        );
        const { rows } = await tx.client.query<{
          id: string;
          request_id: string;
          terms_id: string;
          assigned_units: number;
        }>(
          "SELECT id, request_id, terms_id, assigned_units FROM purchase_order_allocation WHERE site_id = $1 AND order_id = $2 ORDER BY id",
          [site, id],
        );
        const origins = new Map<string, RequestRow>();
        const line = requirePurchase(
          rows.find((row) => row.id === lineId),
          "not_found",
        );
        for (const row of rows) {
          const origin = requirePurchase(
            await getRequest(tx.client, site, row.request_id),
            "not_found",
          );
          const subject = {
            ...subjectOf(origin, null),
            buyerId: order.created_by,
          };
          requirePurchase(
            policy.authorize(actor, "read", subject),
            "not_found",
          );
          authority(actor, "edit_order", subject);
          origins.set(row.id, origin);
        }
        const origin = requirePurchase(origins.get(line.id), "not_found");
        requirePurchase(order.version === version, "version_changed");
        requirePurchase(
          order.status === "pending" || order.status === "approved",
          "invalid_state",
        );
        const vendor = input.vendor_id ?? order.vendor_id;
        const vendorChanged = vendor !== order.vendor_id;
        const changes = [];
        for (const row of rows) {
          if (!vendorChanged && row.id !== line.id) continue;
          const source = requirePurchase(origins.get(row.id), "not_found");
          const before = await loadTerms(tx.client, site, row.terms_id);
          requirePurchase(
            before.currency === actor.currency,
            "offer_unavailable",
          );
          const offerId = vendorChanged
            ? requirePurchase(
                (
                  await tx.client.query<{ id: string }>(
                    `SELECT id FROM part_vendor WHERE site_id = $1 AND part_id = $2
                 AND vendor_id = $3 AND deleted_at IS NULL`,
                    [site, source.part_id, vendor],
                  )
                ).rows[0],
                "offer_unavailable",
              ).id
            : before.part_vendor_id;
          const offer = vendorChanged
            ? requirePurchase(
                await liveOffer(tx.client, site, source.part_id, offerId, true),
                "offer_unavailable",
              )
            : { ...before, last_price: before.pack_price };
          const assignedUnits =
            (row.id === line.id ? input.units : undefined) ??
            row.assigned_units;
          const terms = requirePurchase(
            purchaseTerms(
              offer,
              assignedUnits,
              dayIn(actor.time_zone, now()),
              true,
            ),
            "bad_request",
          );
          if (!vendorChanged) terms.expected_date = before.expected_date;
          if (row.id === line.id && input.expected_date !== undefined)
            terms.expected_date = input.expected_date;
          changes.push({
            row,
            source,
            before,
            terms,
            offerId,
            assignedUnits,
            leadTime: offer.lead_time_days,
          });
        }
        const selected = requirePurchase(
          changes.find(({ row }) => row.id === line.id),
          "not_found",
        );
        const { assignedUnits } = selected;
        const status =
          vendorChanged ||
          assignedUnits > line.assigned_units ||
          purchaseIncrease(selected.before, selected.terms)
            ? "pending"
            : order.status;
        const preview = {
          version,
          status,
          currency: actor.currency,
          vendor_id: vendor,
          lines: changes.map(
            ({ row, terms, assignedUnits, offerId, leadTime }) => ({
              id: row.id,
              terms,
              assigned_units: assignedUnits,
              offer_id: offerId,
              lead_time_days: leadTime,
            }),
          ),
        };
        const token = createHash("sha256")
          .update(JSON.stringify(preview))
          .digest("hex");
        requirePurchase(
          !review.token || review.token === token,
          "version_changed",
        );

        const retained = await retainedAllocations(tx.client, site, [
          origin.id,
        ]);
        const remaining =
          Number(origin.requested_units) -
          retained.reduce((sum, entry) => sum + entry.units, 0) +
          line.assigned_units -
          assignedUnits;
        const { rows: linked } = await tx.client.query<{
          work_order_id: string;
          units: string;
        }>(
          "SELECT work_order_id, units FROM purchase_order_allocation_job WHERE allocation_id = $1",
          [line.id],
        );
        const jobUnits = retained.reduce(
          (sum, entry) =>
            sum + entry.jobs.reduce((units, job) => units + job.units, 0),
          0,
        );
        const outstandingJobs =
          (await jobsFor(tx.client, site, origin.id)).reduce(
            (sum, job) => sum + job.units,
            0,
          ) - jobUnits;
        requirePurchase(
          remaining >= outstandingJobs &&
            linked.reduce((sum, job) => sum + Number(job.units), 0) <=
              assignedUnits,
          "stock_capacity",
        );
        if (review.preview) return { preview, token };
        if (
          !vendorChanged &&
          assignedUnits === line.assigned_units &&
          selected.terms.expected_date === selected.before.expected_date
        )
          return { order: allocatedOrderView(order) };
        const changed: ChangedRecord[] = [];
        for (const change of changes) {
          const saved = await saveTerms(tx, {
            site,
            part: change.source.part_id,
            offer: change.offerId,
            currency: actor.currency,
            leadTime: change.leadTime,
            terms: change.terms,
          });
          await updateRecord(tx, "purchase_order_allocation", change.row.id, {
            vendor_id: vendor,
            terms_id: saved.id,
            assigned_units: change.assignedUnits,
          });
          changed.push(
            { table: "purchase_order_allocation", id: change.row.id },
            {
              table: "purchase_terms",
              id: saved.id,
              replaces: change.row.terms_id,
            },
          );
        }
        const updated = await updateRecord<AllocatedOrderRow>(
          tx,
          "purchase_allocated_order",
          id,
          {
            status,
            vendor_id: vendor,
            ...(status === "pending" && {
              decided_by: null,
              decision_reason: null,
              limits_enabled: null,
              request_ceiling_minor: null,
              order_ceiling_minor: null,
            }),
          },
        );
        const affectedLines = changes.filter(
          ({ row, terms, before, assignedUnits }) =>
            terms.expected_date !== before.expected_date ||
            assignedUnits < row.assigned_units,
        );
        if (affectedLines.length > 0) {
          const { rows: affectedJobs } = await tx.client.query<{
            work_order_id: string;
          }>(
            "SELECT DISTINCT work_order_id FROM purchase_order_allocation_job WHERE allocation_id = ANY($1::uuid[])",
            [affectedLines.map(({ row }) => row.id)],
          );
          for (const job of await liveJobs(
            tx.client,
            site,
            affectedJobs.map(({ work_order_id }) => work_order_id),
            false,
          )) {
            if (job.lead_id)
              await emitEvent(tx, {
                kind: "purchase_plan_changed",
                siteId: site,
                recordId: job.id,
                payload: { lead_id: job.lead_id, push: false },
                changed: [
                  { table: "purchase_allocated_order", id },
                  ...changed,
                ],
              });
          }
        }
        await allocationNotice(tx, updated, changed);
        return { order: allocatedOrderView(updated) };
      });
    },

    decideAllocatedOrder(
      person: string,
      site: string,
      id: string,
      version: number,
      input: DecisionInput,
    ) {
      return transact(person, site, true, async (tx, actor) => {
        const { rows } = await tx.client.query<AllocatedOrderRow>(
          "SELECT * FROM purchase_allocated_order WHERE site_id = $1 AND id = $2 FOR UPDATE",
          [site, id],
        );
        const order = requirePurchase(rows[0], "not_found");
        requirePurchase(
          actor.held.site.includes("Manager") &&
            actor.personId !== order.created_by,
          "role_refused",
        );
        const lines = await allocatedReviewLines(tx.client, order);
        const origins = [];
        for (const line of lines) {
          const request = requirePurchase(
            await getRequest(tx.client, site, line.request_id),
            "invalid_state",
          );
          const subject = {
            ...subjectOf(request, null),
            buyerId: order.created_by,
          };
          requirePurchase(
            policy.authorize(actor, "read", subject),
            "not_found",
          );
          requirePurchase(
            actor.personId !== request.created_by,
            "role_refused",
          );
          authority(actor, "decide_order", subject);
          origins.push(request);
        }
        requirePurchase(origins.length > 0, "invalid_state");
        requirePurchase(order.version === version, "version_changed");
        requirePurchase(order.status === "pending", "invalid_state");
        requirePurchase(
          !(await editedPendingAllocation(tx.client, order, actor.personId)),
          "role_refused",
        );
        const approval =
          input.decision === "approve"
            ? requirePurchase(
                await reviewAllocation(tx.client, order, actor, origins, lines),
                "purchase_limit",
              )
            : null;
        const decided = await updateRecord<AllocatedOrderRow>(
          tx,
          "purchase_allocated_order",
          id,
          {
            status: input.decision === "approve" ? "approved" : "rejected",
            decided_by: actor.personId,
            decision_reason: input.reason,
            limits_enabled: approval?.enabled ?? null,
            request_ceiling_minor: approval?.request?.toString() ?? null,
            order_ceiling_minor: approval?.order?.toString() ?? null,
          },
        );
        return { order: allocatedOrderView(decided) };
      });
    },

    createOrder(person: string, site: string, id: string, version: number) {
      return change(
        person,
        site,
        id,
        "create_order",
        async (tx, actor, request, order) => {
          requirePurchase(request.version === version, "version_changed");
          requirePurchase(
            request.status === "approved" &&
              order === null &&
              (await retainedAllocations(tx.client, site, [request.id]))
                .length === 0,
            "invalid_state",
          );
          const quote = await loadTerms(tx.client, site, request.terms_id);
          const previous = await approvalCeiling(tx.client, request, null);
          requirePurchase(previous.approved, "invalid_state");
          requirePurchase(
            quote.currency === actor.currency,
            "offer_unavailable",
          );
          let row = await createRecord<OrderRow>(tx, "purchase_order", {
            site_id: site,
            request_id: id,
            part_id: request.part_id,
            terms_id: request.terms_id,
          });
          authority(actor, "read", subjectOf(request, row));
          const approver =
            previous.actor && uuid.test(previous.actor)
              ? await liveActor(tx.client, previous.actor, site, true)
              : null;
          // The request decision remains the sole authority for identical terms.
          if (
            approver &&
            approver.personId !== row.created_by &&
            !(await decisionRefusal(
              tx.client,
              approver,
              request,
              null,
              "approve",
            )) &&
            !(await decisionRefusal(
              tx.client,
              approver,
              request,
              row,
              "approve",
            ))
          ) {
            row = await updateRecord<OrderRow>(tx, "purchase_order", row.id, {
              status: "approved",
            });
          }
          await recordPurchaseHistory(tx, request, row, "created");
          if (row.status === "pending")
            await approvalNotice(tx, request, row, [
              { table: "purchase_order", id: row.id },
            ]);
          await emitEvent(tx, {
            kind: "purchase_order_changed",
            siteId: site,
            recordId: row.id,
            payload: { action: "created" },
          });
          return { request: await viewFor(tx.client, actor, request, row) };
        },
      );
    },

    editOrder(
      person: string,
      site: string,
      id: string,
      version: number,
      input: PurchaseOrderEdit,
    ) {
      return change(
        person,
        site,
        id,
        "edit_order",
        async (tx, actor, request, order) => {
          const current = requirePurchase(order, "not_found");
          requirePurchase(current.version === version, "version_changed");
          requirePurchase(
            current.status === "approved" || current.status === "pending",
            "invalid_state",
          );
          const before = await loadTerms(tx.client, site, current.terms_id);
          requirePurchase(
            before.currency === actor.currency,
            "offer_unavailable",
          );
          const offerId = input.part_vendor_id ?? before.part_vendor_id;
          const offer =
            input.part_vendor_id !== undefined
              ? requirePurchase(
                  await liveOffer(
                    tx.client,
                    site,
                    request.part_id,
                    offerId,
                    true,
                  ),
                  "offer_unavailable",
                )
              : { ...before, last_price: before.pack_price };
          const revised = requirePurchase(
            purchaseTerms(
              offer,
              input.units ?? before.stock_units,
              dayIn(actor.time_zone, now()),
              false,
            ),
            "bad_request",
          );
          if (input.expected_date !== undefined)
            revised.expected_date = input.expected_date;
          else if (input.part_vendor_id === undefined)
            revised.expected_date = before.expected_date;
          if (
            offerId === before.part_vendor_id &&
            revised.stock_units === before.stock_units &&
            revised.pack_price === before.pack_price &&
            revised.pack_size === before.pack_size &&
            revised.whole_pack_only === before.whole_pack_only &&
            offer.lead_time_days === before.lead_time_days &&
            revised.expected_date === before.expected_date
          )
            return {
              request: await viewFor(tx.client, actor, request, current),
            };

          const status = purchaseIncrease(before, revised)
            ? "pending"
            : current.status;
          const saved = await saveTerms(tx, {
            site,
            part: request.part_id,
            offer: offerId,
            currency: actor.currency,
            leadTime: offer.lead_time_days,
            terms: revised,
          });
          const row = await updateRecord<OrderRow>(
            tx,
            "purchase_order",
            current.id,
            { terms_id: saved.id, status },
          );
          await recordPurchaseHistory(tx, request, row, "edited");
          const changed = [
            { table: "purchase_order", id: row.id },
            {
              table: "purchase_terms",
              id: saved.id,
              replaces: current.terms_id,
            },
          ];
          if (row.status === "pending")
            await approvalNotice(tx, request, row, changed);
          await emitEvent(tx, {
            kind: "purchase_order_changed",
            siteId: site,
            recordId: row.id,
            payload: { action: "edited", status },
            changed: changed.slice(1),
          });
          if (
            revised.stock_units < before.stock_units ||
            BigInt(revised.total_minor) < BigInt(before.total_minor) ||
            revised.expected_date !== before.expected_date
          ) {
            const jobs = await jobsFor(tx.client, site, id);
            for (const job of await liveJobs(
              tx.client,
              site,
              jobs.map((link) => link.work_order_id),
              false,
            )) {
              if (job.lead_id)
                await emitEvent(tx, {
                  kind: "purchase_plan_changed",
                  siteId: site,
                  recordId: job.id,
                  payload: { lead_id: job.lead_id, push: false },
                  changed,
                });
            }
          }
          return { request: await viewFor(tx.client, actor, request, row) };
        },
      );
    },

    decideOrder(
      person: string,
      site: string,
      id: string,
      version: number,
      input: DecisionInput,
    ) {
      return change(
        person,
        site,
        id,
        "decide_order",
        async (tx, actor, request, order) => {
          const current = requirePurchase(order, "not_found");
          requirePurchase(current.version === version, "version_changed");
          requirePurchase(current.status === "pending", "invalid_state");
          const refusal = await decisionRefusal(
            tx.client,
            actor,
            request,
            current,
            input.decision,
          );
          if (refusal) throw new PurchaseRefusal(refusal);
          const { enabled, ceiling } = await decisionAuthority(
            tx.client,
            actor,
            "decide_order",
            subjectOf(request, current),
          );
          const action = input.decision === "approve" ? "approved" : "rejected";
          const row = await updateRecord<OrderRow>(
            tx,
            "purchase_order",
            current.id,
            { status: action },
          );
          await recordPurchaseHistory(tx, request, row, action, {
            reason: input.reason,
            limitsEnabled: enabled,
            ceiling,
          });
          await emitEvent(tx, {
            kind: "purchase_order_changed",
            siteId: site,
            recordId: row.id,
            payload: { action },
          });
          return { request: await viewFor(tx.client, actor, request, row) };
        },
      );
    },

    dispatchAllocatedFixture(
      person: string,
      site: string,
      id: string,
      version: number,
    ) {
      return transact(person, site, true, async (tx, actor) => {
        requirePurchase(fixtureDispatch, "role_refused");
        const {
          rows: [stored],
        } = await tx.client.query<AllocatedOrderRow>(
          "SELECT * FROM purchase_allocated_order WHERE site_id = $1 AND id = $2 AND deleted_at IS NULL FOR UPDATE",
          [site, id],
        );
        const order = requirePurchase(stored, "not_found");
        requirePurchase(order.version === version, "version_changed");
        requirePurchase(order.status === "approved", "invalid_state");
        const { rows: allocations } = await tx.client.query<{
          request_id: string;
          terms_id: string;
        }>(
          `
          SELECT request_id, terms_id FROM purchase_order_allocation
          WHERE site_id = $1 AND order_id = $2 AND deleted_at IS NULL
          ORDER BY request_id`,
          [site, id],
        );
        requirePurchase(allocations.length > 0, "invalid_state");
        const byBin = new Map<string, number>();
        const requests: RequestRow[] = [];
        let orderCost = 0n;
        for (const { request_id, terms_id } of allocations) {
          const request = requirePurchase(
            await getRequest(tx.client, site, request_id),
            "not_found",
          );
          requests.push(request);
          const subject = {
            ...subjectOf(request, null),
            buyerId: order.created_by,
          };
          requirePurchase(
            policy.authorize(actor, "read", subject),
            "not_found",
          );
          authority(actor, "dispatch_fixture", subject);
          const terms = await loadTerms(tx.client, site, terms_id);
          const original = await loadTerms(tx.client, site, request.terms_id);
          requirePurchase(
            terms.currency === actor.currency &&
              original.currency === actor.currency,
            "offer_unavailable",
          );
          requirePurchase(
            await liveOffer(
              tx.client,
              site,
              request.part_id,
              terms.part_vendor_id,
              true,
            ),
            "offer_unavailable",
          );
          const approval = await approvalCeiling(tx.client, request, null);
          requirePurchase(approval.approved, "invalid_state");
          const { enabled } = await decisionAuthority(
            tx.client,
            actor,
            "decide_order",
            subject,
          );
          const retainedCost = (
            await retainedAllocations(tx.client, site, [request.id])
          ).reduce((sum, line) => sum + line.totalMinor, 0n);
          requirePurchase(
            purchaseLimitCovers(
              enabled,
              approval.ceiling,
              original.total_minor,
            ) &&
              purchaseLimitCovers(
                enabled,
                order.request_ceiling_minor === null
                  ? null
                  : BigInt(order.request_ceiling_minor),
                original.total_minor,
                String(retainedCost),
              ),
            "purchase_limit",
          );
          orderCost += BigInt(terms.total_minor);
          requirePurchase(
            purchaseLimitCovers(
              enabled,
              order.order_ceiling_minor === null
                ? null
                : BigInt(order.order_ceiling_minor),
              String(orderCost),
            ),
            "purchase_limit",
          );
          if (request.part_bin_id)
            byBin.set(
              request.part_bin_id,
              (byBin.get(request.part_bin_id) ?? 0) + terms.stock_units,
            );
        }

        await actAs(tx, actor.held, PURCHASE_ACTIONS.dispatch_fixture);
        for (const [id, units] of [...byBin].sort(([a], [b]) =>
          a.localeCompare(b),
        )) {
          const bin = requirePurchase(
            await liveBin(tx.client, site, id, true),
            "not_found",
          );
          const {
            rows: [stock],
          } = await tx.client.query<{ next: string }>(
            `SELECT ($1::numeric + $2::bigint)::text AS next
             WHERE $1::numeric + $2::bigint <= 99999999999.999`,
            [bin.on_order, units],
          );
          await updateRecord(tx, "part_bin", id, {
            on_order: requirePurchase(stock, "stock_capacity").next,
          });
        }
        const dispatched = await updateRecord<AllocatedOrderRow>(
          tx,
          "purchase_allocated_order",
          id,
          { status: "dispatched" },
        );
        await refreshDirectPurchaseReadiness(tx, site, requests);
        return { order: allocatedOrderView(dispatched) };
      });
    },

    dispatchFixture(
      person: string,
      site: string,
      id: string,
      version: number,
      confirmed: boolean,
    ) {
      return change(
        person,
        site,
        id,
        "dispatch_fixture",
        async (tx, actor, request, order) => {
          requirePurchase(fixtureDispatch, "role_refused");
          requirePurchase(confirmed === true, "bad_request");
          const current = requirePurchase(order, "not_found");
          requirePurchase(current.version === version, "version_changed");
          requirePurchase(current.status === "approved", "invalid_state");
          const original = await loadTerms(tx.client, site, request.terms_id);
          const terms = await loadTerms(tx.client, site, current.terms_id);
          requirePurchase(
            original.currency === actor.currency &&
              terms.currency === actor.currency,
            "offer_unavailable",
          );
          const requestApproval = await approvalCeiling(
            tx.client,
            request,
            null,
          );
          const orderApproval = await approvalCeiling(
            tx.client,
            request,
            current,
          );
          requirePurchase(
            requestApproval.approved && orderApproval.approved,
            "invalid_state",
          );
          const { enabled } = await decisionAuthority(
            tx.client,
            actor,
            "decide_order",
            subjectOf(request, current),
          );
          requirePurchase(
            purchaseLimitCovers(
              enabled,
              requestApproval.ceiling,
              original.total_minor,
            ),
            "purchase_limit",
          );
          requirePurchase(
            purchaseLimitCovers(
              enabled,
              orderApproval.ceiling,
              original.total_minor,
              terms.total_minor,
            ),
            "purchase_limit",
          );
          requirePurchase(
            await liveOffer(
              tx.client,
              site,
              request.part_id,
              terms.part_vendor_id,
              true,
            ),
            "offer_unavailable",
          );
          if (request.part_bin_id) {
            const bin = requirePurchase(
              await liveBin(tx.client, site, request.part_bin_id, true),
              "not_found",
            );
            const stock = requirePurchase(
              (
                await tx.client.query<{ next: string }>(
                  `SELECT ($1::numeric + $2::bigint)::text AS next
           WHERE $1::numeric + $2::bigint <= 99999999999.999`,
                  [bin.on_order, terms.stock_units],
                )
              ).rows[0],
              "stock_capacity",
            );
            await updateRecord(tx, "part_bin", bin.id, {
              on_order: stock.next,
            });
          }
          const row = await updateRecord<OrderRow>(
            tx,
            "purchase_order",
            current.id,
            { status: "dispatched" },
          );
          await refreshDirectPurchaseReadiness(tx, site, [request]);
          await recordPurchaseHistory(tx, request, row, "dispatched");
          await emitEvent(tx, {
            kind: "purchase_order_changed",
            siteId: site,
            recordId: row.id,
            payload: { action: "dispatched" },
            ...(request.part_bin_id && {
              changed: [{ table: "part_bin", id: request.part_bin_id }],
            }),
          });
          const view = await viewFor(tx.client, actor, request, row);
          const dispatch = await readOrderDispatch(
            tx.client,
            site,
            "purchase_order",
            row.id,
          );
          return {
            request: attachOrderDispatch(view, dispatch),
          };
        },
      );
    },
  };
}

export type PurchasingService = ReturnType<typeof createPurchasingService>;
