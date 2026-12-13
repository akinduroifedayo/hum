import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { observeWrites, writeSignal } from "../src/api-call.ts";
import {
  createNotificationsApi,
  parseNotification,
  READ_BATCH,
} from "../src/notifications-api.ts";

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
  update_count: 2,
  items: [
    {
      what: {
        kind: "work_assigned",
        key: "assignedToCrew",
        params: { crew: "Boilers" },
      },
      actor: null,
      at: "2026-12-08T15:41:00Z",
    },
  ],
};

const SITE = "5d0f8f8e-6a43-4c1e-9d2a-0c7b9f3e2a11";

describe("notifications api", () => {
  it("asks for the open site and a filter, and pages with before", async () => {
    const { asked, fetchImpl } = recording(200, {
      notifications: [wire],
      next: "2026-12-08T15:41:00Z|n1",
    });
    const api = createNotificationsApi(fetchImpl);
    const first = await api.list(SITE, "unread", null);
    assert.ok(first.ok);
    assert.equal(first.value.notifications[0]?.update_count, 2);
    assert.equal(first.value.next, "2026-12-08T15:41:00Z|n1");
    await api.list(SITE, "all", "2026-12-08T15:41:00Z|n1");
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

  it("reads the open site's Waiting for you counts, null hiding a row", async () => {
    const { asked, fetchImpl } = recording(200, {
      requests: {
        count: 4,
        oldest_at: "2026-12-08T13:00:00Z",
        oldest_age_seconds: 7200,
      },
      conflicts: null,
      review: { count: 1, oldest_at: null, oldest_age_seconds: null },
    });
    const result = await createNotificationsApi(fetchImpl).waiting(SITE);
    assert.equal(asked[0]?.url, `/api/notifications/waiting?site=${SITE}`);
    assert.ok(result.ok);
    assert.deepEqual(result.value, {
      requests: {
        count: 4,
        oldest_at: "2026-12-08T13:00:00Z",
        oldest_age_seconds: 7200,
      },
      conflicts: null,
      review: { count: 1, oldest_at: null, oldest_age_seconds: null },
      agent_proposals: null,
    });
  });

  it("marks ids read, at most 500 at once, or all of the open site's", async () => {
    const { asked, fetchImpl } = recording(200, { read: 3 });
    const api = createNotificationsApi(fetchImpl);
    const ids = Array.from({ length: READ_BATCH + 20 }, (_, i) => `n${i}`);
    const some = await api.markRead(SITE, ids);
    assert.ok(some.ok);
    assert.equal(some.value, 3);
    await api.markRead(SITE, "all");
    assert.equal(asked[0]?.method, "POST");
    assert.equal(asked[0]?.url, "/api/notifications/read");
    const sent = asked[0]?.body as { ids: string[] } | undefined;
    assert.equal(sent?.ids.length, READ_BATCH);
    assert.deepEqual(sent && Object.keys(sent), ["ids"], "ids carry no site");
    assert.deepEqual(asked[1]?.body, { all: true, site: SITE });
  });

  it("hands back a Requester's 403 no_inbox", async () => {
    const { fetchImpl } = recording(403, { error: "no_inbox" });
    const result = await createNotificationsApi(fetchImpl).list(
      SITE,
      "all",
      null,
    );
    assert.deepEqual(result, { ok: false, error: { error: "no_inbox" } });
  });

  it("hands back sign-out and bad requests", async () => {
    const signedOut = await createNotificationsApi(
      recording(401, { error: "session_ended" }).fetchImpl,
    ).waiting(SITE);
    assert.deepEqual(signedOut, {
      ok: false,
      error: { error: "session_ended" },
    });
    const bad = await createNotificationsApi(
      recording(400, { error: "bad_request" }).fetchImpl,
    ).markRead(SITE, []);
    assert.deepEqual(bad, { ok: false, error: { error: "bad_request" } });
  });

  it("calls an unreadable answer or no connection a failure", async () => {
    const broken = await createNotificationsApi(
      recording(200, { notifications: "nope" }).fetchImpl,
    ).list(SITE, "all", null);
    assert.equal(broken.ok, false);
    const offline: typeof fetch = async () => {
      throw new TypeError("Failed to fetch");
    };
    const lost = await createNotificationsApi(offline).list(SITE, "all", null);
    assert.deepEqual(lost, { ok: false, error: { error: "no_connection" } });
    const failed = await createNotificationsApi(
      recording(500, {}).fetchImpl,
    ).waiting(SITE);
    assert.equal(failed.ok, false);
    if (!failed.ok) assert.equal(failed.error.error, "server_error");
  });

  it("refuses a row of an unknown kind", () => {
    assert.throws(() => parseNotification({ ...wire, kind: "telepathy" }));
    assert.throws(() => parseNotification({ ...wire, update_count: 0 }));
  });

  it("keeps the daily PM summary's count (#524)", () => {
    const summary = parseNotification({
      ...wire,
      kind: "pm_work_orders_summary",
      record_table: "site",
      what: {
        kind: "pm_work_orders_summary",
        key: "session.notifications.what.pmWorkOrdersCreated",
        params: { count: 4, extra: "dropped" },
      },
    });
    assert.deepEqual(summary.what.params, { count: 4 });
  });

  it("reading a notification leaves Activity's write signal alone", async () => {
    const fetchImpl = observeWrites(recording(200, { read: 1 }).fetchImpl);
    const before = writeSignal.current();
    await createNotificationsApi(fetchImpl).markRead(SITE, ["n1"]);
    await createNotificationsApi(fetchImpl).markRead(SITE, "all");
    assert.equal(writeSignal.current(), before);
  });
});
