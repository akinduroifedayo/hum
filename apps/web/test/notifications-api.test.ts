import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { observeWrites, writeSignal } from "../src/api-call.ts";
import { createNotificationsApi } from "../src/notifications-api.ts";

interface Asked {
  method: string;
  url: string;
  body: unknown;
}

function recording(status: number, answer: unknown) {
  const asked: Asked[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    asked.push({
      method: init?.method ?? "GET",
      url: String(input),
      body: typeof init?.body === "string" ? JSON.parse(init.body) : null,
    });
    return Response.json(answer, { status });
  };
  return { asked, fetchImpl };
}

const wire = {
  id: "n1",
  site_id: "00000000-0000-4000-8000-000000000d02",
  kind: "work_assigned",
  record_table: "work_order",
  record_id: "wo-1",
  code: "WO-1051",
  title: "Boiler B-1 low water trip",
  what: {
    kind: "work_assigned",
    key: "assignedToCrew",
    params: { crew: "Boilers" },
  },
  actor: { name: "Priya Nair", role: "Planner" },
  at: "2026-12-08T15:41:00Z",
  first_at: "2026-12-08T15:40:00Z",
  unread: true,
  update_count: 1,
  items: [],
};

const SITE = "5d0f8f8e-6a43-4c1e-9d2a-0c7b9f3e2a11";

describe("notifications api", () => {
  it("loads just the requested page of upgrade work for this site", async () => {
    const page = {
      count: 26,
      orders: [{ id: SITE, code: "WO-22", title: "Drive seal" }],
      next: null,
    };
    const { asked, fetchImpl } = recording(200, page);
    const api = createNotificationsApi(fetchImpl);
    assert.deepEqual(await api.upgradeOrders("n1", SITE, "cursor"), {
      ok: true,
      value: page,
    });
    assert.deepEqual(asked, [
      {
        method: "GET",
        url: `/api/notifications/n1/work-orders?site=${SITE}&after=cursor`,
        body: null,
      },
    ]);
  });
  it("asks for the open site and a filter, and pages with before", async () => {
    const answer = { notifications: [wire], next: "2026-12-08T15:41:00Z|n1" };
    const { asked, fetchImpl } = recording(200, answer);
    const { transport } = createNotificationsApi(fetchImpl);
    assert.deepEqual(await transport.list(SITE, "unread", null), {
      kind: "ok",
      body: answer,
    });
    await transport.list(SITE, "all", "2026-12-08T15:41:00Z|n1");
    assert.equal(
      asked[0]?.url,
      `/api/notifications?site=${SITE}&filter=unread`,
    );
    assert.equal(
      asked[1]?.url,
      `/api/notifications?site=${SITE}&filter=all&before=2026-12-08T15%3A41%3A00Z%7Cn1`,
    );
    assert.equal(asked[0]?.method, "GET");
  });

  it("asks for the open site's Waiting for you counts", async () => {
    const { asked, fetchImpl } = recording(200, { requests: null });
    const { transport } = createNotificationsApi(fetchImpl);
    assert.deepEqual(await transport.waiting?.(SITE), {
      kind: "ok",
      body: { requests: null },
    });
    assert.equal(asked[0]?.url, `/api/notifications/waiting?site=${SITE}`);
  });

  it("marks ids read with no site, or all of the open site's", async () => {
    const { asked, fetchImpl } = recording(200, { read: 3 });
    const { transport } = createNotificationsApi(fetchImpl);
    await transport.markRead(SITE, ["n1", "n2"]);
    await transport.markRead(SITE, "all");
    assert.equal(asked[0]?.method, "POST");
    assert.equal(asked[0]?.url, "/api/notifications/read");
    assert.deepEqual(
      asked[0]?.body,
      { ids: ["n1", "n2"] },
      "ids carry no site",
    );
    assert.deepEqual(asked[1]?.body, { all: true, site: SITE });
  });

  it("hands over refusals and server failures, and no connection as unreachable", async () => {
    const { transport } = createNotificationsApi(
      recording(403, { error: "no_inbox" }).fetchImpl,
    );
    assert.deepEqual(await transport.list(SITE, "all", null), {
      kind: "refused",
      body: { error: "no_inbox" },
    });
    const failed = await createNotificationsApi(
      recording(500, {}).fetchImpl,
    ).transport.waiting?.(SITE);
    assert.deepEqual(failed, {
      kind: "refused",
      body: { error: "server_error", status: 500 },
    });
    const offline: typeof fetch = async () => {
      throw new TypeError("Failed to fetch");
    };
    assert.deepEqual(
      await createNotificationsApi(offline).transport.list(SITE, "all", null),
      { kind: "unreachable" },
    );
  });

  it("opens one notification for an email's link, or says it's gone", async () => {
    const { asked, fetchImpl } = recording(200, wire);
    const found = await createNotificationsApi(fetchImpl).get("n/1");
    assert.equal(asked[0]?.url, "/api/notifications/n%2F1");
    assert.ok(found.ok);
    assert.equal(found.value.comment_id, null);
    const gone = await createNotificationsApi(
      recording(404, { error: "not_found" }).fetchImpl,
    ).get("n1");
    assert.deepEqual(gone, { ok: false, error: { error: "not_found" } });
    const future = await createNotificationsApi(
      recording(200, { ...wire, kind: "telepathy" }).fetchImpl,
    ).get("n1");
    assert.equal(future.ok, false);
  });

  it("reading a notification leaves Activity's write signal alone", async () => {
    const fetchImpl = observeWrites(recording(200, { read: 1 }).fetchImpl);
    const before = writeSignal.current();
    const { transport } = createNotificationsApi(fetchImpl);
    await transport.markRead(SITE, ["n1"]);
    await transport.markRead(SITE, "all");
    assert.equal(writeSignal.current(), before);
  });
});

it("only treats Hum's actual refusal as a loss of upgrade links", async () => {
  for (const [status, body, error] of [
    [500, { error: "not_found" }, "server_error"],
    [503, { error: "signed_out" }, "server_error"],
    [404, {}, "server_error"],
    [404, { error: "not_found" }, "not_found"],
    [401, {}, "signed_out"],
    [403, {}, "no_inbox"],
  ] as const) {
    const api = createNotificationsApi(recording(status, body).fetchImpl);
    const result = await api.upgradeOrders("n1", SITE, null);
    assert.ok(!result.ok);
    assert.equal(result.error.error, error);
  }
});
