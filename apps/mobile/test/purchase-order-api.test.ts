import assert from "node:assert/strict";
import { test } from "node:test";
import { type PurchaseRequestRecord, purchaseTerms } from "@hum/session";
import { phonePurchases } from "../src/parts/purchase-order-api.ts";

const quote = purchaseTerms(
  {
    vendor_id: "vendor-a",
    pack_size: 1,
    whole_pack_only: true,
    lead_time_days: 4,
    last_price: "17.50",
  },
  2,
  "2026-12-19",
  true,
);
assert.ok(quote);
const terms = { ...quote, currency: "USD", lead_time_days: 4 };
const order = {
  id: "order-a",
  site_id: "site-a",
  version: 3,
  status: "approved" as const,
  part: "Example filter",
  vendor: "Example supplier",
  currency: "USD",
  lead_days: 4,
  terms,
};
const request: PurchaseRequestRecord = {
  id: "request-a",
  site_id: "site-a",
  part_bin_id: "bin-a",
  part_name: order.part,
  vendor_name: order.vendor,
  jobs: [],
  version: 2,
  status: "approved",
  terms,
  order,
  available_actions: [],
};
const signal = new AbortController().signal;

test("reads the authorized order and corresponding request in the signed-in site", async () => {
  const api = phonePurchases("https://example.invalid", "invented-token", {
    fetch: async (url, init) => {
      assert.equal(
        url,
        "https://example.invalid/api/sites/site-a/purchase-orders/order-a",
      );
      assert.equal(init.method, "GET");
      assert.equal(
        new Headers(init.headers).get("authorization"),
        "Bearer invented-token",
      );
      return Response.json({ order, request });
    },
  });
  assert.deepEqual(
    await api.record("site-a", { kind: "order", id: "order-a" }, signal),
    {
      kind: "ok",
      value: { ...request, receivingOrder: order },
    },
  );
});

test("confirms an allocated delivery with both lines and the reviewed balances", async () => {
  const lines = [
    {
      allocation_id: "line-one",
      receipt: {
        operation_id: "one",
        due_before: 12,
        packs: 1,
        loose_units: 0,
        damaged_units: 2,
      },
    },
    {
      allocation_id: "line-two",
      receipt: {
        operation_id: "two",
        due_before: 8,
        packs: 0,
        loose_units: 4,
        damaged_units: 0,
      },
    },
  ];
  let writes = 0;
  const api = phonePurchases("https://example.invalid", "invented-token", {
    fetch: async (url, init) => {
      writes += 1;
      assert.equal(
        new URL(url).pathname,
        "/api/sites/site-a/purchase-allocated-orders/order-a/receipts",
      );
      assert.equal(init.method, "POST");
      assert.deepEqual(JSON.parse(String(init.body)), { lines });
      return Response.json({ receipts: [] });
    },
  });
  assert.equal(
    (await api.receiveAllocated("site-a", "order-a", lines, signal)).kind,
    "ok",
  );
  assert.equal(writes, 1);
});

test("denial and a mismatched site or order never expose order terms", async () => {
  const denied = phonePurchases("https://example.invalid", "invented-token", {
    fetch: async () => Response.json({ order, request }, { status: 404 }),
  });
  const target = { kind: "order", id: "order-a" } as const;
  assert.deepEqual(await denied.record("site-a", target, signal), {
    kind: "refused",
    error: "unavailable",
  });

  const mismatch = phonePurchases("https://example.invalid", "invented-token", {
    fetch: async () => Response.json({ order, request }),
  });
  assert.deepEqual(await mismatch.record("site-b", target, signal), {
    kind: "unreachable",
  });
  assert.deepEqual(
    await mismatch.record("site-a", { ...target, id: "order-b" }, signal),
    {
      kind: "unreachable",
    },
  );
});

test("lists scoped records and sends a pending order decision at the reviewed version", async () => {
  const pending: PurchaseRequestRecord = {
    ...request,
    order: { ...order, status: "pending" },
    available_actions: ["approve", "reject"],
  };
  const requests: string[] = [];
  const api = phonePurchases("https://example.invalid", "invented-token", {
    fetch: async (url, init) => {
      const { pathname, search } = new URL(url);
      requests.push(pathname + search);
      if (init.method === "POST") {
        assert.deepEqual(JSON.parse(String(init.body)), {
          version: 3,
          decision: "approve",
        });
        return Response.json({ request });
      }
      return pathname.endsWith("/purchase-requests")
        ? Response.json({ requests: [pending], next: null })
        : Response.json({ request: pending });
    },
  });
  assert.deepEqual(await api.list("site-a", signal, "older-record"), {
    kind: "ok",
    value: { rows: [pending], next: null },
  });
  assert.deepEqual(
    await api.record("site-a", { kind: "request", id: "request-a" }, signal),
    {
      kind: "ok",
      value: pending,
    },
  );
  assert.deepEqual(await api.act(pending, "approve", signal), {
    kind: "ok",
    value: request,
  });
  assert.equal((await api.act(pending, "dispatch", signal)).kind, "refused");
  assert.deepEqual(requests, [
    "/api/sites/site-a/purchase-requests?before=older-record",
    "/api/sites/site-a/purchase-requests/request-a",
    "/api/sites/site-a/purchase-requests/request-a/order/decision",
  ]);
});

test("a submit is refused only when Hum said no, and unreachable when nobody knows", async () => {
  const input = {
    operation_id: "0f0b9d3e-0000-4000-8000-000000000001",
    part_bin_id: "bin-a",
    part_vendor_id: "offer-a",
    units: 2,
    jobs: [],
  };
  const submit = async (fetch: () => Promise<Response>) =>
    (
      await phonePurchases("https://example.invalid", "invented-token", {
        fetch,
      }).submit("site-a", input, signal)
    ).kind;
  for (const status of [400, 403, 409, 422])
    assert.equal(
      await submit(async () => Response.json({ error: "no" }, { status })),
      "refused",
      String(status),
    );
  for (const status of [500, 502, 503])
    assert.equal(
      await submit(async () => new Response("", { status })),
      "unreachable",
      String(status),
    );
  assert.equal(
    await submit(async () => {
      throw new TypeError("connection lost");
    }),
    "unreachable",
  );
  // An answer cut off half way says nothing about what was saved.
  assert.equal(
    await submit(async () => new Response('{"request":', { status: 201 })),
    "unreachable",
  );
});

test("after a server error nobody knows if a change was saved, and a no is only a no", async () => {
  const delivery = {
    packs: 1,
    loose_units: 0,
    damaged_units: 0,
  } as unknown as Parameters<ReturnType<typeof phonePurchases>["receive"]>[3];
  const calls: Record<
    string,
    (api: ReturnType<typeof phonePurchases>) => Promise<{ kind: string }>
  > = {
    decide: (api) =>
      api.act(
        { ...request, available_actions: ["dispatch"] },
        "dispatch",
        signal,
      ),
    amend: (api) => api.amend(request, { version: 3, units: 4 }, signal),
    "decide a split order": (api) =>
      api.decideAllocation(
        "site-a",
        "split-a",
        { version: 1, decision: "approve", reason: null },
        signal,
      ),
    "amend a split order": (api) =>
      api.saveAllocatedRevision("site-a", "split-a", "line-a", {}, signal),
    receive: (api) => api.receive(order, "operation-a", 4, delivery, signal),
    "receive a split order": (api) =>
      api.receiveAllocated("site-a", "split-a", [], signal),
    "settle held units": (api) => api.resolveDelivery("/api/x", {}, signal),
    "vendor date": (api) =>
      api.saveServiceDate("/api/x", { vendor_date: null, version: 1 }, signal),
    "read a record": (api) =>
      api.record("site-a", { id: "request-a", kind: "request" }, signal),
    "read the list": (api) => api.list("site-a", signal),
  };
  for (const [name, run] of Object.entries(calls))
    for (const status of [400, 403, 404, 409, 500, 502, 503])
      assert.equal(
        (
          await run(
            phonePurchases("https://example.invalid", "invented-token", {
              fetch: async () => Response.json({ error: "no" }, { status }),
            }),
          )
        ).kind,
        status < 500 ? "refused" : "unreachable",
        `${name}, ${status}`,
      );
});

test("previews and creates a site request, then submits a versioned order amendment", async () => {
  const input = { part_bin_id: "bin-a", part_vendor_id: "offer-a", units: 2 };
  const created = { ...request, order: null, status: "pending" };
  const preview = { terms, currency: "USD", demand: null, projection: null };
  const jobs = [{ work_order_id: "work-a", units: 1 }];
  const amendment = { version: 3, units: 4, expected_date: "2026-12-31" };
  const seen: unknown[] = [];
  const api = phonePurchases("https://example.invalid", "invented-token", {
    fetch: async (url, init) => {
      const { pathname } = new URL(url);
      seen.push([init.method, pathname, JSON.parse(String(init.body))]);
      if (pathname.endsWith("/preview")) return Response.json(preview);
      if (init.method === "PATCH")
        return Response.json({ error: "version_conflict" }, { status: 409 });
      return Response.json({ request: created }, { status: 201 });
    },
  });
  assert.deepEqual(await api.preview("site-a", input, signal), {
    kind: "ok",
    value: preview,
  });
  assert.deepEqual(await api.submit("site-a", { ...input, jobs }, signal), {
    kind: "ok",
    value: created,
  });
  assert.equal((await api.amend(request, amendment, signal)).kind, "refused");
  assert.deepEqual(seen, [
    ["POST", "/api/sites/site-a/purchase-requests/preview", input],
    ["POST", "/api/sites/site-a/purchase-requests", { ...input, jobs }],
    ["PATCH", "/api/sites/site-a/purchase-requests/request-a/order", amendment],
  ]);
});
