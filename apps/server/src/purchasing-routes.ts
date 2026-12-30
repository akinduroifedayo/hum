import {
  isIsoDate,
  MAX_PURCHASE_UNITS,
  type NewPurchaseRequest,
  type PurchaseJob,
  type PurchaseOrderEdit,
} from "@hum/session";
import type { Context } from "hono";
import { ownPage } from "./key-pages.ts";
import { type PurchasingService, purchaseErrorStatus } from "./purchasing.ts";
import type { RouteGate, SiteAuth } from "./route-gate.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const root = "/api/sites/:siteId/purchase-requests";
// i18n-ignore: API route pattern
const record = `${root}/:requestId` as const;

function uuid(value: unknown) {
  return typeof value === "string" && UUID.test(value)
    ? value.toLowerCase()
    : null;
}

function integer(value: unknown, max: number): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 1 &&
    value <= max
  );
}

function receiptQuantity(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    value <= MAX_PURCHASE_UNITS
  );
}

function fields(
  value: unknown,
  allowed: readonly string[],
): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return null;
  const object = value as Record<string, unknown>;
  return Object.keys(object).every((key) => allowed.includes(key))
    ? object
    : null;
}

function readRequest(value: unknown): NewPurchaseRequest | null {
  const body = fields(value, [
    "operation_id",
    "part_bin_id",
    "destination",
    "part_vendor_id",
    "units",
    "jobs",
    "replenishment",
  ]);
  if (!body) return null;
  const operation = uuid(body.operation_id);
  if (body.operation_id !== undefined && !operation) return null;
  const sent = operation ? { operation_id: operation } : {};
  const bin = uuid(body.part_bin_id);
  const offer = uuid(body.part_vendor_id);
  const links = body.jobs ?? [];
  if (body.destination !== undefined) {
    const destination = fields(body.destination, [
      "line_kind",
      "part_id",
      "work_order_id",
    ]);
    const part = uuid(destination?.part_id);
    const work = uuid(destination?.work_order_id);
    const kind = destination?.line_kind;
    if (
      !offer ||
      !part ||
      !work ||
      (kind !== "item" && kind !== "service") ||
      !integer(body.units, MAX_PURCHASE_UNITS) ||
      body.part_bin_id != null ||
      body.replenishment !== undefined ||
      !Array.isArray(links) ||
      links.length
    )
      return null;
    return {
      ...sent,
      part_bin_id: null,
      destination: { line_kind: kind, part_id: part, work_order_id: work },
      part_vendor_id: offer,
      units: body.units,
      jobs: [],
    };
  }
  if (
    !bin ||
    !offer ||
    !integer(body.units, MAX_PURCHASE_UNITS) ||
    !Array.isArray(links) ||
    links.length > 100
  )
    return null;
  const jobs = readJobs(links);
  const review = fields(body.replenishment, [
    "alert_id",
    "pm_work_order_id",
    "review_token",
  ]);
  const pmWorkOrder = uuid(review?.pm_work_order_id);
  const alert = uuid(review?.alert_id);
  const token = review?.review_token;
  if (
    body.replenishment !== undefined &&
    (Boolean(alert) === Boolean(pmWorkOrder) ||
      (review?.alert_id !== undefined && !alert) ||
      (review?.pm_work_order_id !== undefined && !pmWorkOrder) ||
      typeof token !== "string" ||
      !/^[a-f0-9]{64}$/.test(token) ||
      links.length)
  )
    return null;
  return jobs
    ? {
        ...sent,
        part_bin_id: bin,
        part_vendor_id: offer,
        units: body.units,
        jobs,
        ...(typeof token === "string" &&
          alert && {
            replenishment: { alert_id: alert, review_token: token },
          }),
        ...(typeof token === "string" &&
          pmWorkOrder && {
            replenishment: {
              pm_work_order_id: pmWorkOrder,
              review_token: token,
            },
          }),
      }
    : null;
}

function readJobs(links: readonly unknown[]) {
  const jobs: PurchaseJob[] = [];
  const seen = new Set<string>();
  for (const value of links) {
    const job = fields(value, ["work_order_id", "units"]);
    const id = uuid(job?.work_order_id);
    if (!id || !job || seen.has(id) || !integer(job.units, MAX_PURCHASE_UNITS))
      return null;
    seen.add(id);
    jobs.push({ work_order_id: id, units: job.units });
  }
  return jobs;
}

function readAllocatedOrders(value: unknown) {
  const body = fields(value, ["batch_id", "orders", "review_token"]);
  const batch = uuid(body?.batch_id);
  if (
    !batch ||
    !Array.isArray(body?.orders) ||
    body.orders.length === 0 ||
    body.orders.length > 100
  )
    return null;
  const orders = [];
  let lineCount = 0;
  for (const order of body.orders) {
    if (!Array.isArray(order) || order.length === 0) return null;
    lineCount += order.length;
    if (lineCount > 100) return null;
    const lines = [];
    for (const value of order) {
      const line = fields(value, [
        "request_id",
        "version",
        "part_vendor_id",
        "units",
        "jobs",
      ]);
      const request = uuid(line?.request_id);
      const offer = uuid(line?.part_vendor_id);
      if (
        !line ||
        !request ||
        !offer ||
        !integer(line.version, 2_147_483_647) ||
        !integer(line.units, MAX_PURCHASE_UNITS) ||
        !Array.isArray(line.jobs) ||
        line.jobs.length > 100
      )
        return null;
      const jobs = readJobs(line.jobs);
      if (!jobs) return null;
      jobs.sort((a, b) => a.work_order_id.localeCompare(b.work_order_id));
      lines.push({
        request_id: request,
        version: line.version,
        part_vendor_id: offer,
        units: line.units,
        jobs,
      });
    }
    orders.push(lines);
  }
  const token = body.review_token;
  if (
    token !== undefined &&
    (typeof token !== "string" || !/^[0-9a-f]{64}$/.test(token))
  )
    return null;
  return { batch, orders, token };
}

function readDecision(body: Record<string, unknown>) {
  const { decision } = body;
  if (decision !== "approve" && decision !== "reject") return null;
  const supplied = body.reason;
  const reason = typeof supplied === "string" ? supplied.trim() : null;
  if (
    (supplied != null && reason === null) ||
    (reason !== null &&
      (!reason || reason.includes("\0") || reason.length > 2000))
  )
    return null;
  return { decision, reason } as const;
}

function readEdit(body: Record<string, unknown>): PurchaseOrderEdit | null {
  const edit: PurchaseOrderEdit = {};
  if ("part_vendor_id" in body) {
    const id = uuid(body.part_vendor_id);
    if (!id) return null;
    edit.part_vendor_id = id;
  }
  if ("units" in body) {
    if (!integer(body.units, MAX_PURCHASE_UNITS)) return null;
    edit.units = body.units;
  }
  if ("expected_date" in body) {
    const date = body.expected_date;
    if (date !== null && (typeof date !== "string" || !isIsoDate(date)))
      return null;
    edit.expected_date = date;
  }
  return Object.keys(edit).length === 0 ? null : edit;
}

function bad(c: Context) {
  return c.json({ error: "bad_request" }, 400);
}

type Result = Awaited<
  ReturnType<
    | PurchasingService["previewDirect"]
    | PurchasingService["saveServiceDate"]
    | PurchasingService["detail"]
    | PurchasingService["orderDetail"]
    | PurchasingService["receivableOrders"]
    | PurchasingService["dispatchAllocatedFixture"]
    | PurchasingService["closeUnavailableBalance"]
    | PurchasingService["recordSupplierReturn"]
    | PurchasingService["heldAmendment"]
    | PurchasingService["receiveOrder"]
    | PurchasingService["receiveAllocatedLine"]
    | PurchasingService["receiveAllocatedOrder"]
    | PurchasingService["list"]
    | PurchasingService["preview"]
    | PurchasingService["submit"]
    | PurchasingService["suggestion"]
    | PurchasingService["approvalSettings"]
    | PurchasingService["allocatedOrderDetail"]
    | PurchasingService["createAllocatedOrders"]
    | PurchasingService["decideAllocatedOrder"]
    | PurchasingService["reviseAllocatedLine"]
  >
>;

function send(c: Context, result: Result, status: 200 | 201 = 200) {
  return "error" in result
    ? c.json(result, purchaseErrorStatus[result.error])
    : c.json(result, status);
}

export function mountPurchasingRoutes(
  gate: RouteGate,
  service: PurchasingService,
) {
  function handler(
    run: (
      c: Context,
      person: string,
      site: string,
      id: string | null,
    ) => Promise<Response>,
  ) {
    return async (c: Context, { actor, siteId }: SiteAuth) => {
      c.header("Cache-Control", "no-store");
      const parameter = c.req.param("requestId");
      const id = uuid(parameter);
      if (parameter !== undefined && !id)
        return c.json({ error: "not_found" }, 404);
      return run(c, actor, siteId, id);
    };
  }

  function mutation(
    allowed: readonly string[],
    run: (
      c: Context,
      body: Record<string, unknown>,
      person: string,
      site: string,
      id: string,
      version: number,
    ) => Promise<Response>,
  ) {
    return handler(async (c, person, site, id) => {
      const body = fields(await c.req.json().catch(() => null), [
        "version",
        ...allowed,
      ]);
      if (!id || !body || !integer(body.version, 2_147_483_647)) return bad(c);
      return run(c, body, person, site, id, body.version);
    });
  }

  const settings = "/api/sites/:siteId/purchase-approval-settings";
  gate.get(
    settings,
    handler(async (c, person, site) =>
      send(c, await service.approvalSettings(person, site)),
    ),
  );
  gate.put(
    settings,
    handler(async (c, person, site) => {
      const body = fields(await c.req.json().catch(() => null), [
        "version",
        "currency",
        "escalation_person_id",
        "limits",
      ]);
      if (
        !body ||
        !(body.version === 0 || integer(body.version, 2_147_483_647)) ||
        typeof body.currency !== "string" ||
        !/^[A-Z]{3}$/.test(body.currency)
      )
        return bad(c);
      const escalation = uuid(body.escalation_person_id);
      if (!escalation && body.escalation_person_id !== null) return bad(c);
      let limits: Record<string, { request: string; order: string }> | null =
        null;
      if (body.limits !== null) {
        if (
          typeof body.limits !== "object" ||
          !body.limits ||
          Array.isArray(body.limits)
        )
          return bad(c);
        const entries = Object.entries(body.limits);
        if (entries.length > 1000) return bad(c);
        limits = {};
        for (const [key, value] of entries) {
          const id = uuid(key);
          const entry = fields(value, ["request", "order"]);
          if (
            !id ||
            Object.hasOwn(limits, id) ||
            !entry ||
            typeof entry.request !== "string" ||
            !/^(0|[1-9][0-9]{0,23})$/.test(entry.request) ||
            typeof entry.order !== "string" ||
            !/^(0|[1-9][0-9]{0,23})$/.test(entry.order)
          )
            return bad(c);
          limits[id] = { request: entry.request, order: entry.order };
        }
      }
      return send(
        c,
        await service.configureApproval(
          person,
          site,
          body.version,
          body.currency,
          {
            escalation_person_id: escalation,
            limits,
          },
        ),
      );
    }),
  );

  gate.get(
    root,
    handler(async (c, person, site) => {
      const {
        query: { before },
        limit,
      } = ownPage(c, "before");
      const cursor = uuid(before);
      if (before !== undefined && !cursor) return bad(c);
      return send(c, await service.list(person, site, cursor, limit));
    }),
  );

  gate.post(
    root,
    handler(async (c, person, site) => {
      const input = readRequest(await c.req.json().catch(() => null));
      return input
        ? send(c, await service.submit(person, site, input), 201)
        : bad(c);
    }),
  );

  // i18n-ignore: API route pattern
  gate.post(
    `${root}/direct-preview`,
    handler(async (c, person, site) => {
      const input = readRequest(await c.req.json().catch(() => null));
      return input?.destination
        ? send(
            c,
            await service.previewDirect(person, site, {
              ...input,
              destination: input.destination,
            }),
          )
        : bad(c);
    }),
  );

  gate.post(
    `${root}/preview`,
    handler(async (c, person, site) => {
      const body = fields(await c.req.json().catch(() => null), [
        "part_bin_id",
        "part_vendor_id",
        "units",
        "alert_id",
        "pm_work_order_id",
      ]);
      const bin = uuid(body?.part_bin_id);
      const offer = uuid(body?.part_vendor_id);
      const units = body?.units ?? null;
      const alert = uuid(body?.alert_id);
      const pmWorkOrder = uuid(body?.pm_work_order_id);
      if (
        !body ||
        !bin ||
        !offer ||
        (units !== null && !integer(units, MAX_PURCHASE_UNITS)) ||
        (body.alert_id !== undefined && !alert) ||
        (body.pm_work_order_id !== undefined && !pmWorkOrder) ||
        (alert && pmWorkOrder)
      )
        return bad(c);
      return send(
        c,
        await service.preview(
          person,
          site,
          bin,
          offer,
          units,
          alert
            ? { alert_id: alert }
            : pmWorkOrder
              ? { pm_work_order_id: pmWorkOrder }
              : undefined,
        ),
      );
    }),
  );

  gate.get(
    "/api/sites/:siteId/purchase-orders/receivable",
    handler(async (c, person, site) => {
      const search = c.req.query("search")?.trim() ?? "";
      if (search.length > 200) return bad(c);
      // The search picker stops at 50. Key pages need the entire matching list.
      return send(
        c,
        await service.receivableOrders(
          person,
          site,
          search,
          c.get("permit").agent ? null : 50,
        ),
      );
    }),
  );

  gate.get(
    "/api/sites/:siteId/purchase-suggestions/:suggestionId",
    handler(async (c, person, site) => {
      const id = uuid(c.req.param("suggestionId"));
      return id
        ? send(c, await service.suggestion(person, site, id))
        : c.json({ error: "not_found" }, 404);
    }),
  );

  gate.get(
    "/api/sites/:siteId/purchase-orders/:orderId",
    handler(async (c, person, site) => {
      const id = uuid(c.req.param("orderId"));
      return id
        ? send(c, await service.orderDetail(person, site, id))
        : c.json({ error: "not_found" }, 404);
    }),
  );

  function readReceipt(value: unknown) {
    const body = fields(value, [
      "operation_id",
      "due_before",
      "packs",
      "loose_units",
      "damaged_units",
    ]);
    const operation = uuid(body?.operation_id);
    if (!body || !operation) return null;
    const {
      due_before: due,
      packs,
      loose_units: loose,
      damaged_units: damaged,
    } = body;
    if (
      !receiptQuantity(due) ||
      !receiptQuantity(packs) ||
      !receiptQuantity(loose) ||
      !receiptQuantity(damaged)
    )
      return null;
    const delivery = { packs, looseUnits: loose, damagedUnits: damaged };
    return { operation, due, delivery };
  }

  function recordReceipt(allocatedLine: boolean) {
    return handler(async (c, person, site) => {
      const id = uuid(c.req.param(allocatedLine ? "requestId" : "orderId"));
      const line = allocatedLine ? uuid(c.req.param("lineId")) : null;
      if (!id || (allocatedLine && !line))
        return c.json({ error: "not_found" }, 404);
      const input = readReceipt(await c.req.json().catch(() => null));
      if (!input) return bad(c);
      const { operation, due, delivery } = input;
      return send(
        c,
        line
          ? await service.receiveAllocatedLine(
              person,
              site,
              id,
              line,
              operation,
              delivery,
              due,
            )
          : await service.receiveOrder(
              person,
              site,
              id,
              operation,
              delivery,
              due,
            ),
      );
    });
  }

  function closeBalance(allocatedLine: boolean) {
    return handler(async (c, person, site) => {
      const id = uuid(c.req.param(allocatedLine ? "requestId" : "orderId"));
      const line = allocatedLine ? uuid(c.req.param("lineId")) : null;
      if (!id || (allocatedLine && !line))
        return c.json({ error: "not_found" }, 404);
      const body = fields(await c.req.json().catch(() => null), [
        "operation_id",
        "due_before",
        "reason",
      ]);
      const operation = uuid(body?.operation_id);
      const due = body?.due_before;
      const reason = body?.reason;
      if (
        !operation ||
        !integer(due, MAX_PURCHASE_UNITS) ||
        typeof reason !== "string"
      )
        return bad(c);
      return send(
        c,
        await service.closeUnavailableBalance(person, site, id, line, {
          operation,
          due,
          reason,
        }),
      );
    });
  }

  function returnHeldUnits(allocatedLine: boolean) {
    return handler(async (c, person, site) => {
      const id = uuid(c.req.param(allocatedLine ? "requestId" : "orderId"));
      const line = allocatedLine ? uuid(c.req.param("lineId")) : null;
      const receipt = uuid(c.req.param("receiptId"));
      if (!id || !receipt || (allocatedLine && !line))
        return c.json({ error: "not_found" }, 404);
      const body = fields(await c.req.json().catch(() => null), [
        "operation_id",
        "held_before",
      ]);
      const operation = uuid(body?.operation_id);
      const units = body?.held_before;
      if (
        !operation ||
        typeof units !== "number" ||
        !Number.isSafeInteger(units) ||
        units <= 0
      )
        return bad(c);
      return send(
        c,
        await service.recordSupplierReturn(person, site, id, line, {
          operation,
          receipt,
          units,
        }),
      );
    });
  }

  function amendHeldUnits(allocatedLine: boolean) {
    return handler(async (c, person, site) => {
      const id = uuid(c.req.param(allocatedLine ? "requestId" : "orderId"));
      const line = allocatedLine ? uuid(c.req.param("lineId")) : null;
      const receipt = uuid(c.req.param("receiptId"));
      if (!id || !receipt || (allocatedLine && !line))
        return c.json({ error: "not_found" }, 404);
      if (c.req.method === "GET")
        return send(
          c,
          await service.heldAmendment(person, site, id, line, receipt, {
            action: "preview",
          }),
        );
      const body = fields(await c.req.json().catch(() => null), [
        "action",
        "operation_id",
        "order_total_minor",
        "request_total_minor",
        "version",
        "decision",
        "reason",
      ]);
      if (!body) return bad(c);
      const { action, version } = body;
      const operation = uuid(body.operation_id);
      const orderTotal = body.order_total_minor;
      const requestTotal = body.request_total_minor;
      if (
        action === "propose" &&
        operation &&
        typeof orderTotal === "string" &&
        typeof requestTotal === "string" &&
        /^\d{1,24}$/.test(orderTotal) &&
        /^\d{1,24}$/.test(requestTotal)
      )
        return send(
          c,
          await service.heldAmendment(person, site, id, line, receipt, {
            action,
            operation,
            orderTotal,
            requestTotal,
          }),
        );
      if (!integer(version, 2_147_483_647)) return bad(c);
      if (action === "accept" && operation)
        return send(
          c,
          await service.heldAmendment(person, site, id, line, receipt, {
            action,
            version,
            operation,
          }),
        );
      const decision = action === "decide" ? readDecision(body) : null;
      if (decision)
        return send(
          c,
          await service.heldAmendment(person, site, id, line, receipt, {
            action: "decide",
            version,
            decision,
          }),
        );
      return bad(c);
    });
  }

  const allocated = "/api/sites/:siteId/purchase-allocated-orders";
  const saveServiceDate = (allocatedOrder: boolean) =>
    handler(async (c, person, site) => {
      const id = uuid(c.req.param(allocatedOrder ? "requestId" : "orderId"));
      const line = allocatedOrder ? uuid(c.req.param("lineId")) : null;
      if (!id || (allocatedOrder && !line))
        return c.json({ error: "not_found" }, 404);
      const body = fields(await c.req.json().catch(() => null), [
        "vendor_date",
        "version",
      ]);
      if (
        !body ||
        (body.vendor_date !== null &&
          (typeof body.vendor_date !== "string" ||
            !isIsoDate(body.vendor_date))) ||
        typeof body.version !== "number" ||
        !Number.isSafeInteger(body.version) ||
        body.version < 0
      )
        return bad(c);
      return send(
        c,
        await service.saveServiceDate(person, site, id, line, {
          vendor_date: body.vendor_date,
          version: body.version,
        }),
      );
    });
  gate.put(
    "/api/sites/:siteId/purchase-orders/:orderId/service-date",
    saveServiceDate(false),
  );
  // i18n-ignore: API route pattern
  gate.put(
    `${allocated}/:requestId/lines/:lineId/service-date`,
    saveServiceDate(true),
  );

  gate.on(
    ["GET", "POST"],
    "/api/sites/:siteId/purchase-orders/:orderId/receipts/:receiptId/held-amendment",
    amendHeldUnits(false),
  );
  gate.on(
    ["GET", "POST"],
    // i18n-ignore: API route pattern
    `${allocated}/:requestId/lines/:lineId/receipts/:receiptId/held-amendment`,
    amendHeldUnits(true),
  );
  gate.post(
    "/api/sites/:siteId/purchase-orders/:orderId/receipts/:receiptId/supplier-return",
    returnHeldUnits(false),
  );
  gate.post(
    // i18n-ignore: API route pattern
    `${allocated}/:requestId/lines/:lineId/receipts/:receiptId/supplier-return`,
    returnHeldUnits(true),
  );
  gate.post(
    "/api/sites/:siteId/purchase-orders/:orderId/balance-closure",
    closeBalance(false),
  );
  gate.post(
    // i18n-ignore: API route pattern
    `${allocated}/:requestId/lines/:lineId/balance-closure`,
    closeBalance(true),
  );
  gate.post(
    "/api/sites/:siteId/purchase-orders/:orderId/receipts",
    recordReceipt(false),
  );
  gate.post(
    // i18n-ignore: API route pattern
    `${allocated}/:requestId/lines/:lineId/receipts`,
    recordReceipt(true),
  );
  gate.post(
    // i18n-ignore: API route pattern
    `${allocated}/:requestId/receipts`,
    handler(async (c, person, site) => {
      const id = uuid(c.req.param("requestId"));
      if (!id) return c.json({ error: "not_found" }, 404);
      const body = fields(await c.req.json().catch(() => null), ["lines"]);
      const values = body?.lines;
      if (!Array.isArray(values) || !values.length || values.length > 100)
        return bad(c);
      const lines = values.map((value: unknown) => {
        const line = fields(value, ["allocation_id", "receipt"]);
        const allocation = uuid(line?.allocation_id);
        const receipt = readReceipt(line?.receipt);
        return allocation && receipt ? { allocation, ...receipt } : null;
      });
      if (lines.some((line) => !line)) return bad(c);
      const valid = lines.filter((line) => line !== null);
      if (
        new Set(valid.map(({ allocation }) => allocation)).size !==
          valid.length ||
        new Set(valid.map(({ operation }) => operation)).size !== valid.length
      )
        return bad(c);
      return send(
        c,
        await service.receiveAllocatedOrder(person, site, id, valid),
      );
    }),
  );
  gate.post(
    allocated,
    handler(async (c, person, site) => {
      const input = readAllocatedOrders(await c.req.json().catch(() => null));
      if (!input) return bad(c);
      const result = await service.createAllocatedOrders(
        person,
        site,
        input.orders,
        input.batch,
        input.token ? { token: input.token } : {},
      );
      if ("error" in result) return send(c, result);
      return c.json(
        {
          orders: result.orders.map(({ id, status, version }) => ({
            id,
            status,
            version,
          })),
        },
        201,
      );
    }),
  );
  gate.post(
    // i18n-ignore: API route pattern
    `${allocated}/preview`,
    handler(async (c, person, site) => {
      const input = readAllocatedOrders(await c.req.json().catch(() => null));
      if (!input) return bad(c);
      return send(
        c,
        await service.createAllocatedOrders(
          person,
          site,
          input.orders,
          input.batch,
          { preview: true },
        ),
      );
    }),
  );
  gate.get(
    `${allocated}/:requestId`,
    handler(async (c, person, site, id) =>
      id
        ? send(c, await service.allocatedOrderDetail(person, site, id))
        : bad(c),
    ),
  );
  function allocationRevision(preview: boolean) {
    return mutation(
      ["units", "expected_date", "vendor_id", "review_token"],
      async (c, body, person, site, id, version) => {
        const line = uuid(c.req.param("lineId"));
        const { version: _version, vendor_id, review_token, ...fields } = body;
        const vendor = uuid(vendor_id);
        const edit = readEdit(fields);
        if (
          !line ||
          (!edit && !vendor) ||
          (vendor_id !== undefined && !vendor) ||
          (Object.keys(fields).length > 0 && !edit) ||
          (review_token !== undefined &&
            (typeof review_token !== "string" ||
              !/^[0-9a-f]{64}$/.test(review_token)))
        )
          return bad(c);
        return send(
          c,
          await service.reviseAllocatedLine(
            person,
            site,
            id,
            line,
            version,
            { ...edit, vendor_id: vendor ?? undefined },
            { preview, token: review_token },
          ),
        );
      },
    );
  }
  // i18n-ignore: API route pattern
  gate.post(
    `${allocated}/:requestId/dispatch-fixture`,
    mutation(["confirmed"], async (c, body, person, site, id, version) =>
      body.confirmed === true
        ? send(
            c,
            await service.dispatchAllocatedFixture(person, site, id, version),
          )
        : bad(c),
    ),
  );
  // i18n-ignore: API route pattern
  const allocationLine = `${allocated}/:requestId/lines/:lineId` as const;
  gate.post(`${allocationLine}/preview`, allocationRevision(true));
  gate.patch(allocationLine, allocationRevision(false));
  gate.get(
    record,
    handler(async (c, person, site, id) =>
      id ? send(c, await service.detail(person, site, id)) : bad(c),
    ),
  );

  for (const [path, decide] of [
    [`${record}/decision`, service.decideRequest],
    [`${record}/order/decision`, service.decideOrder],
    // i18n-ignore: API route pattern
    [`${allocated}/:requestId/decision`, service.decideAllocatedOrder],
  ] as const) {
    gate.post(
      path,
      mutation(
        ["decision", "reason"],
        async (c, body, person, site, id, version) => {
          const decision = readDecision(body);
          return decision
            ? send(c, await decide(person, site, id, version, decision))
            : bad(c);
        },
      ),
    );
  }

  gate.post(
    `${record}/order`,
    mutation([], async (c, _body, person, site, id, version) =>
      send(c, await service.createOrder(person, site, id, version), 201),
    ),
  );

  gate.patch(
    `${record}/order`,
    mutation(
      ["part_vendor_id", "units", "expected_date"],
      async (c, body, person, site, id, version) => {
        const edit = readEdit(body);
        return edit
          ? send(c, await service.editOrder(person, site, id, version, edit))
          : bad(c);
      },
    ),
  );

  gate.post(
    `${record}/order/dispatch-fixture`,
    mutation(["confirmed"], async (c, body, person, site, id, version) => {
      if (body.confirmed !== true) return bad(c);
      return send(
        c,
        await service.dispatchFixture(person, site, id, version, true),
      );
    }),
  );
}
