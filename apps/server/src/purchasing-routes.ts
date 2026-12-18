import {
  isIsoDate,
  MAX_PURCHASE_UNITS,
  type NewPurchaseRequest,
  type PurchaseJob,
  type PurchaseOrderEdit,
} from "@hum/session";
import type { Context, Hono } from "hono";
import { type PurchasingService, purchaseErrorStatus } from "./purchasing.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const root = "/api/sites/:siteId/purchase-requests";
// i18n-ignore: API route pattern
const record = `${root}/:requestId`;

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
    "part_bin_id",
    "part_vendor_id",
    "units",
    "jobs",
  ]);
  if (!body) return null;
  const bin = uuid(body.part_bin_id);
  const offer = uuid(body.part_vendor_id);
  const links = body.jobs ?? [];
  if (
    !bin ||
    !offer ||
    !integer(body.units, MAX_PURCHASE_UNITS) ||
    !Array.isArray(links) ||
    links.length > 100
  )
    return null;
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
  return { part_bin_id: bin, part_vendor_id: offer, units: body.units, jobs };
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
    | PurchasingService["detail"]
    | PurchasingService["orderDetail"]
    | PurchasingService["list"]
    | PurchasingService["preview"]
    | PurchasingService["submit"]
    | PurchasingService["approvalSettings"]
  >
>;

function send(c: Context, result: Result, status: 200 | 201 = 200) {
  return "error" in result
    ? c.json(result, purchaseErrorStatus[result.error])
    : c.json(result, status);
}

export function mountPurchasingRoutes(
  app: Hono,
  service: PurchasingService,
  identifyPerson: (c: Context) => Promise<string | Response>,
) {
  function handler(
    run: (
      c: Context,
      person: string,
      site: string,
      id: string | null,
    ) => Promise<Response>,
  ) {
    return async (c: Context) => {
      c.header("Cache-Control", "no-store");
      const person = await identifyPerson(c);
      if (typeof person !== "string") return person;
      const site = uuid(c.req.param("siteId"));
      const parameter = c.req.param("requestId");
      const id = uuid(parameter);
      if (!site || (parameter !== undefined && !id))
        return c.json({ error: "not_found" }, 404);
      return run(c, person, site, id);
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
  app.get(
    settings,
    handler(async (c, person, site) =>
      send(c, await service.approvalSettings(person, site)),
    ),
  );
  app.put(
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

  app.get(
    root,
    handler(async (c, person, site) => {
      const before = c.req.query("before");
      const cursor = uuid(before);
      if (before !== undefined && !cursor) return bad(c);
      return send(c, await service.list(person, site, cursor));
    }),
  );

  app.post(
    root,
    handler(async (c, person, site) => {
      const input = readRequest(await c.req.json().catch(() => null));
      return input
        ? send(c, await service.submit(person, site, input), 201)
        : bad(c);
    }),
  );

  app.post(
    `${root}/preview`,
    handler(async (c, person, site) => {
      const body = fields(await c.req.json().catch(() => null), [
        "part_bin_id",
        "part_vendor_id",
        "units",
      ]);
      const bin = uuid(body?.part_bin_id);
      const offer = uuid(body?.part_vendor_id);
      const units = body?.units ?? null;
      if (
        !body ||
        !bin ||
        !offer ||
        (units !== null && !integer(units, MAX_PURCHASE_UNITS))
      )
        return bad(c);
      return send(c, await service.preview(person, site, bin, offer, units));
    }),
  );

  app.get(
    "/api/sites/:siteId/purchase-orders/:orderId",
    handler(async (c, person, site) => {
      const id = uuid(c.req.param("orderId"));
      return id
        ? send(c, await service.orderDetail(person, site, id))
        : c.json({ error: "not_found" }, 404);
    }),
  );

  app.get(
    record,
    handler(async (c, person, site, id) =>
      id ? send(c, await service.detail(person, site, id)) : bad(c),
    ),
  );

  for (const [path, decide] of [
    [`${record}/decision`, service.decideRequest],
    [`${record}/order/decision`, service.decideOrder],
  ] as const) {
    app.post(
      path,
      mutation(
        ["decision", "reason"],
        async (c, body, person, site, id, version) => {
          const { decision } = body;
          if (decision !== "approve" && decision !== "reject") return bad(c);
          const supplied = body.reason;
          const reason = typeof supplied === "string" ? supplied.trim() : null;
          if (
            (supplied != null && reason === null) ||
            (reason !== null &&
              (!reason || reason.includes("\0") || reason.length > 2000))
          )
            return bad(c);
          return send(
            c,
            await decide(person, site, id, version, { decision, reason }),
          );
        },
      ),
    );
  }

  app.post(
    `${record}/order`,
    mutation([], async (c, _body, person, site, id, version) =>
      send(c, await service.createOrder(person, site, id, version), 201),
    ),
  );

  app.patch(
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

  app.post(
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
