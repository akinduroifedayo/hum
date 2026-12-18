import { type ActorTx, createRecord, updateRecord, withActor } from "@hum/db";
import {
  dayIn,
  type NewPurchaseRequest,
  type PurchaseDecision,
  type PurchaseOrderEdit,
  purchaseDemand,
  purchaseIncrease,
  purchaseLimitCovers,
  purchaseProjection,
  purchaseTerms,
} from "@hum/session";
import type { Pool } from "pg";
import {
  actAs,
  type HeldRoles,
  mayDo,
  rolesAt,
  siteVisibleTo,
} from "./access.ts";
import { emitEvent } from "./events.ts";
import {
  alreadyNotified,
  approvalCeiling,
  editedSinceApproval,
  getOrder,
  getRequest,
  jobsFor,
  liveBin,
  liveJobs,
  liveOffer,
  loadTerms,
  type OrderRow,
  type PurchaseDb,
  pendingSince,
  purchaseView,
  type RequestRow,
  recordPurchaseHistory,
  saveTerms,
  stockPosition,
} from "./purchasing-data.ts";

type Action =
  | "read"
  | "submit"
  | "decide_request"
  | "create_order"
  | "edit_order"
  | "decide_order"
  | "dispatch_fixture";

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
  authorize(
    actor: PurchaseActor,
    action: Action,
    subject: PurchaseSubject | null,
  ): PurchaseAuthority | null;
  limitsEnabled?(siteId: string, currency: string): boolean;
  requestApprover?(siteId: string, subject: PurchaseSubject): string | null;
  escalationApprover?(siteId: string, subject: PurchaseSubject): string | null;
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

const errors = {
  not_found: 404,
  role_refused: 403,
  bad_request: 400,
  version_changed: 409,
  invalid_state: 409,
  purchase_limit: 403,
  offer_unavailable: 409,
  stock_capacity: 409,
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
  write = false,
) {
  // i18n-ignore: SQL row lock clause
  const lockClause = write ? "FOR SHARE OF s, p" : "";
  const site = (
    await db.query<{ currency: string; time_zone: string }>(
      `SELECT s.currency, s.time_zone FROM site s
     JOIN person p ON p.id = $1 AND p.deleted_at IS NULL AND p.access_ended_at IS NULL
     WHERE s.id = $2 AND ${siteVisibleTo("$1")}
       AND NOT EXISTS (SELECT 1 FROM agent a WHERE a.id = p.id)
     ${lockClause}`,
      [personId, siteId],
    )
  ).rows[0];
  if (!site) return null;
  if (write) {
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
) => Promise<boolean>;

interface DecisionInput {
  decision: PurchaseDecision;
  reason: string | null;
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
  const limitsOn = (site: string, currency: string) =>
    policy.limitsEnabled?.(site, currency) ?? false;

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

  async function decisionRefusal(
    db: PurchaseDb,
    actor: LiveActor,
    request: RequestRow,
    order: OrderRow | null,
    decision: PurchaseDecision,
  ): Promise<PurchaseErrorCode | null> {
    const subject = subjectOf(request, order);
    const action = order ? "decide_order" : "decide_request";
    const grant = policy.authorize(actor, action, subject);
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
    const enabled = limitsOn(actor.siteId, actor.currency);
    if (order) {
      const previous = await approvalCeiling(db, request, null);
      if (!previous.approved) return "invalid_state";
      if (!purchaseLimitCovers(enabled, previous.ceiling, original.total_minor))
        return "purchase_limit";
    }
    if (
      !purchaseLimitCovers(
        enabled,
        grant.ceilingMinor ?? null,
        original.total_minor,
        revised.total_minor,
      )
    )
      return "purchase_limit";
    return null;
  }

  async function approvalNotice(
    tx: ActorTx,
    request: RequestRow,
    order: OrderRow | null,
  ) {
    const site = request.site_id;
    const subject = subjectOf(request, order);
    for (const select of [policy.requestApprover, policy.escalationApprover]) {
      const person = select?.call(policy, site, subject)?.toLowerCase();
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
  ) => {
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
        await tx.client.query(
          `SELECT ${write ? "pg_advisory_xact_lock" : "pg_advisory_xact_lock_shared"}(
             hashtextextended('purchasing:' || $1::uuid::text, 0))`,
          [site],
        );
        const actor = requirePurchase(
          await liveActor(tx.client, person, site, true),
          "not_found",
        );
        if (write) await actAs(tx, actor.held, "readSiteRecords");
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
      grant: PurchaseAuthority,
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
      return run(tx, actor, request, order, authority(actor, action, subject));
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

  return {
    canReadNotice,
    canReadOrder,
    readableCommentOrders,

    list(person: string, site: string, before: string | null) {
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
             ORDER BY q.created_at DESC, q.id DESC LIMIT 50`,
              [site, cursor],
            )
          ).rows;
          for (const row of rows) {
            const order = (await getOrder(tx.client, site, row.id)) ?? null;
            if (!policy.authorize(actor, "read", subjectOf(row, order)))
              continue;
            if (requests.length === 50) {
              hasMore = true;
              break;
            }
            requests.push(await purchaseView(tx.client, row, order));
          }
          if (hasMore || rows.length < 50) break;
          cursor = rows.at(-1)?.id ?? null;
        }
        return {
          requests,
          next: hasMore ? (requests.at(-1)?.id ?? null) : null,
        };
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
        const terms = await loadTerms(tx.client, site, order.terms_id);
        const labels = (
          await tx.client.query<{ part: string; vendor: string }>(
            "SELECT p.name AS part, v.name AS vendor FROM part p CROSS JOIN vendor v WHERE p.id = $1 AND v.id = $2",
            [request.part_id, terms.vendor_id],
          )
        ).rows[0];
        return {
          order: {
            id: order.id,
            site_id: site,
            version: order.version,
            status: order.status,
            part: labels?.part ?? request.part_id,
            vendor: labels?.vendor ?? terms.vendor_id,
            currency: terms.currency,
            lead_days: terms.lead_time_days,
            terms,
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
        const request = await purchaseView(tx.client, row, order);
        const position = policy.authorize(actor, "read", null)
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

    preview(
      person: string,
      site: string,
      binId: string,
      offerId: string,
      units: number | null,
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

    submit(person: string, site: string, input: NewPurchaseRequest) {
      return transact(person, site, true, async (tx, actor) => {
        authority(actor, "submit", null);
        const bin = requirePurchase(
          await liveBin(tx.client, site, input.part_bin_id, true),
          "not_found",
        );
        const offer = requirePurchase(
          await liveOffer(
            tx.client,
            site,
            bin.part_id,
            input.part_vendor_id,
            true,
          ),
          "offer_unavailable",
        );
        const jobs = await liveJobs(
          tx.client,
          site,
          input.jobs.map((job) => job.work_order_id),
          true,
        );
        requirePurchase(jobs.length === input.jobs.length, "not_found");
        requirePurchase(
          input.jobs.reduce((units, job) => units + job.units, 0) <=
            input.units,
          "bad_request",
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
        const saved = await saveTerms(tx, {
          site,
          part: bin.part_id,
          offer: input.part_vendor_id,
          currency: actor.currency,
          leadTime: offer.lead_time_days,
          terms,
        });
        const row = await createRecord<RequestRow>(tx, "purchase_request", {
          site_id: site,
          part_bin_id: bin.id,
          part_id: bin.part_id,
          terms_id: saved.id,
          requested_units: input.units,
        });
        const subject = subjectOf(row, null);
        authority(actor, "read", subject);
        for (const job of input.jobs)
          await createRecord(tx, "purchase_request_job", {
            ...job,
            site_id: site,
            request_id: row.id,
          });
        await recordPurchaseHistory(tx, row, null, "submitted");
        await approvalNotice(tx, row, null);
        return { request: await purchaseView(tx.client, row, null) };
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
        async (tx, actor, request, _order, grant) => {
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
          const enabled = limitsOn(site, actor.currency);
          const ceiling = grant.ceilingMinor ?? null;
          const action = input.decision === "approve" ? "approved" : "rejected";
          const row = await updateRecord<RequestRow>(
            tx,
            "purchase_request",
            id,
            { status: action },
          );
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
          return { request: await purchaseView(tx.client, row, null) };
        },
      );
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
            request.status === "approved" && order === null,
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
          if (row.status === "pending") await approvalNotice(tx, request, row);
          await emitEvent(tx, {
            kind: "purchase_order_changed",
            siteId: site,
            recordId: row.id,
            payload: { action: "created" },
          });
          return { request: await purchaseView(tx.client, request, row) };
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
            return { request: await purchaseView(tx.client, request, current) };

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
          if (row.status === "pending") await approvalNotice(tx, request, row);
          await emitEvent(tx, {
            kind: "purchase_order_changed",
            siteId: site,
            recordId: row.id,
            payload: { action: "edited", status },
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
                });
            }
          }
          return { request: await purchaseView(tx.client, request, row) };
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
        async (tx, actor, request, order, grant) => {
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
          const enabled = limitsOn(site, actor.currency);
          const ceiling = grant.ceilingMinor ?? null;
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
          return { request: await purchaseView(tx.client, request, row) };
        },
      );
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
          const enabled = limitsOn(site, actor.currency);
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
          await updateRecord(tx, "part_bin", bin.id, { on_order: stock.next });
          const row = await updateRecord<OrderRow>(
            tx,
            "purchase_order",
            current.id,
            { status: "dispatched" },
          );
          await recordPurchaseHistory(tx, request, row, "dispatched");
          await emitEvent(tx, {
            kind: "purchase_order_changed",
            siteId: site,
            recordId: row.id,
            payload: { action: "dispatched" },
          });
          return { request: await purchaseView(tx.client, request, row) };
        },
      );
    },
  };
}

export type PurchasingService = ReturnType<typeof createPurchasingService>;
