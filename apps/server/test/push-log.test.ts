import assert from "node:assert/strict";
import { createECDH, randomBytes } from "node:crypto";
import { test } from "node:test";
import { createRecord, withActor } from "@hum/db";
import type { WorkOrder } from "@hum/session";
import { dispatchEvents } from "../src/notifications.ts";
import { noCloseOutRequired, startSyncHarness } from "./sync-harness.ts";

// The push delivery log (#413, Notifications rule 11): an Admin reads where
// each wake of the last 90 days got to, so "I never got it" can be checked,
// without the record's words. Sample: Northfield Foods, Dallas Plant 02.

const TOKEN = "apns-token-0123456789abcdef";

async function setUp() {
  const h = await startSyncHarness();
  const site = await h.createSite("Dallas Plant 02", [], ["Viewer"]);
  await noCloseOutRequired(h.pool, site.id);
  const planner = await h.person("Priya Nair");
  const dana = await h.person("Dana Reyes");
  const motor = await withActor(h.pool, h.admin, async (tx) => {
    for (const [person, roles] of [
      [planner, ["Planner"]],
      [dana, ["Technician"]],
    ] as const)
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: person,
        roles,
      });
    const line = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Line 3",
    });
    return createRecord(tx, "asset", {
      site_id: site.id,
      name: "Drive Motor M-304",
      location_id: line.id,
    });
  });
  const admin = (await h.signIn(h.admin)).token;
  const plannerToken = (await h.signIn(planner)).token;
  const danaPhone = (await h.signIn(dana)).token;

  const request = async (
    token: string | null,
    method: string,
    path: string,
    body?: unknown,
  ) => {
    const res = await h.app.request(`http://hum.test${path}`, {
      method,
      headers: {
        ...(token ? h.bearer(token) : {}),
        ...(method === "GET" ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    return {
      status: res.status,
      cache: res.headers.get("cache-control"),
      // biome-ignore lint/suspicious/noExplicitAny: test answers vary by route
      body: (text ? JSON.parse(text) : null) as any,
    };
  };

  const assignDana = async (title: string) => {
    const made = await request(
      plannerToken,
      "POST",
      `/api/sites/${site.id}/work-orders`,
      {
        asset_id: motor.id,
        location_id: null,
        title,
        work_type: "corrective",
        sub_type_id: null,
        description: null,
        estimated_hours: 2,
        urgency: "normal",
      },
    );
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const order = made.body.work_order as WorkOrder;
    const planned = await request(
      plannerToken,
      "PATCH",
      `/api/work-orders/${order.id}`,
      { lead_id: dana },
    );
    assert.equal(planned.status, 200, JSON.stringify(planned.body));
    const candidates = await dispatchEvents(h.appPool);
    return { order, pushed: await h.push.send(candidates) };
  };

  return {
    h,
    planner,
    dana,
    admin,
    plannerToken,
    danaPhone,
    request,
    assignDana,
  };
}

/** A wake for another organisation's person, written straight to the tables. */
async function outsiderWake(h: Awaited<ReturnType<typeof setUp>>["h"]) {
  const { org, person, session } = await withActor(
    h.pool,
    "system:test",
    async (tx) => {
      const org = await createRecord(tx, "organisation", {
        name: "Harbour Mills",
      });
      const person = await createRecord(tx, "person", {
        organisation_id: org.id,
        name: "Noor Haddad",
      });
      const session = await createRecord(tx, "auth_session", {
        organisation_id: org.id,
        person_id: person.id,
        device_id: "harbour-phone",
        client: "phone",
        token_hash: randomBytes(32).toString("hex"),
      });
      return { org, person, session };
    },
  );
  const notification = await h.pool.query<{ id: string }>(
    `INSERT INTO notification (organisation_id, person_id, kind, record_table,
                               record_id, first_event_at, last_event_at)
     VALUES ($1, $2, 'work_order_assigned', 'work_order', gen_random_uuid(), now(), now())
     RETURNING id`,
    [org.id, person.id],
  );
  const device = await h.pool.query<{ id: string }>(
    `INSERT INTO push_device (organisation_id, person_id, auth_session_id, platform, token)
     VALUES ($1, $2, $3, 'android', $4) RETURNING id`,
    [org.id, person.id, session.id, TOKEN],
  );
  const wake = await h.pool.query<{ id: string }>(
    `INSERT INTO push_wake (notification_id, push_device_id, person_id, sealed, outcome, sent_at)
     VALUES ($1, $2, $3, false, 'sent', now()) RETURNING id`,
    [notification.rows[0]?.id, device.rows[0]?.id, person.id],
  );
  return wake.rows[0]?.id as string;
}

test("an Admin reads the organisation's wakes of the last 90 days with each status and no record words", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());

  await s.request(s.danaPhone, "POST", "/api/push/device", {
    platform: "ios",
    token: TOKEN,
  });
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const tablet = (await s.h.signIn(s.dana)).token;
  await s.request(tablet, "POST", "/api/push/device", {
    platform: "android",
    token: `${TOKEN}-android`,
    sealed_key: ecdh.getPublicKey().toString("base64url"),
  });
  await s.request(s.admin, "PUT", "/api/push/mode", { mode: "sealed" });

  const first = await s.assignDana("Replace bearing on Drive Motor M-304");
  assert.deepEqual(first.pushed, { sent: 2, failed: 0 });
  const fetchWake = s.h.relay.packets.find((p) => p.platform === "ios");
  assert.ok(fetchWake);
  const opened = await s.request(
    s.danaPhone,
    "GET",
    `/api/push/wakes/${fetchWake.wake_id}`,
  );
  assert.equal(opened.status, 200);

  s.h.relay.ok = false;
  await s.assignDana("Swap fuse F-2");
  // A relay call that hasn't finished yet leaves the outcome empty.
  const pending = await s.h.pool.query<{ id: string }>(
    `INSERT INTO push_wake (notification_id, push_device_id, person_id, sealed)
     SELECT notification_id, push_device_id, person_id, false FROM push_wake LIMIT 1
     RETURNING id`,
  );
  const old = await s.h.pool.query<{ id: string }>(
    `INSERT INTO push_wake (notification_id, push_device_id, person_id, sealed,
                            outcome, created_at, sent_at)
     SELECT notification_id, push_device_id, person_id, false, 'sent',
            now() - interval '91 days', now() - interval '91 days'
     FROM push_wake LIMIT 1 RETURNING id`,
  );
  const outsider = await outsiderWake(s.h);

  const log = await s.request(s.admin, "GET", "/api/push/log");
  assert.equal(log.status, 200, JSON.stringify(log.body));
  assert.equal(log.cache, "no-store");
  assert.equal(log.body.next, null);
  const wakes = log.body.wakes as Array<Record<string, unknown>>;
  const ids = wakes.map((w) => w.wake_id);
  assert.equal(wakes.length, 5);
  assert.ok(!ids.includes(outsider), "another organisation's wake stays out");
  assert.ok(!ids.includes(old.rows[0]?.id), "a wake past 90 days stays out");
  const times = wakes.map((w) => w.created_at as string);
  assert.deepEqual(times, [...times].sort().reverse(), "newest first");

  const byId = new Map(wakes.map((w) => [w.wake_id, w]));
  const delivered = byId.get(fetchWake.wake_id);
  assert.equal(delivered?.status, "delivered");
  assert.equal(delivered?.mode, "wake_only");
  assert.equal(delivered?.platform, "ios");
  assert.ok(delivered?.delivered_at);
  assert.deepEqual(delivered?.person, { id: s.dana, name: "Dana Reyes" });
  const kind = await s.h.pool.query<{ kind: string }>(
    `SELECT n.kind FROM notification n JOIN push_wake w ON w.notification_id = n.id
     WHERE w.id = $1`,
    [fetchWake.wake_id],
  );
  assert.deepEqual(delivered?.notification, {
    kind: kind.rows[0]?.kind,
    record_table: "work_order",
    record_id: first.order.id,
  });
  const sealed = wakes.find(
    (w) =>
      w.mode === "sealed" &&
      (w.notification as { record_id: string }).record_id === first.order.id,
  );
  assert.equal(sealed?.status, "sent");
  assert.ok(sealed?.sent_at);
  assert.equal(sealed?.delivered_at, null);
  assert.equal(wakes.filter((w) => w.status === "failed").length, 2);
  assert.equal(byId.get(pending.rows[0]?.id)?.status, "pending");
  assert.equal(byId.get(pending.rows[0]?.id)?.sent_at, null);
  assert.deepEqual(Object.keys(wakes[0] ?? {}).sort(), [
    "created_at",
    "delivered_at",
    "mode",
    "notification",
    "person",
    "platform",
    "sent_at",
    "status",
    "wake_id",
  ]);
  assert.doesNotMatch(
    JSON.stringify(log.body),
    /bearing|M-304|fuse|Dallas|Line 3|apns-token/i,
    "no record words or relay tokens",
  );
});

test("pages newest first by cursor and filters by person and status", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  await s.request(s.danaPhone, "POST", "/api/push/device", {
    platform: "ios",
    token: TOKEN,
  });
  for (const title of ["Check guard A", "Check guard B", "Check guard C"])
    await s.assignDana(title);
  s.h.relay.ok = false;
  for (const title of ["Check guard D", "Check guard E"])
    await s.assignDana(title);

  const all = await s.request(s.admin, "GET", "/api/push/log");
  const everyId = all.body.wakes.map((w: { wake_id: string }) => w.wake_id);
  assert.equal(everyId.length, 5);

  const walked: string[] = [];
  let before: string | null = null;
  for (let page = 0; page < 5; page++) {
    const query: string = before
      ? `?limit=2&before=${encodeURIComponent(before)}`
      : "?limit=2";
    const res = await s.request(s.admin, "GET", `/api/push/log${query}`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.ok(res.body.wakes.length <= 2);
    walked.push(...res.body.wakes.map((w: { wake_id: string }) => w.wake_id));
    before = res.body.next;
    if (!before) break;
  }
  assert.deepEqual(walked, everyId);

  const failed = await s.request(s.admin, "GET", "/api/push/log?status=failed");
  assert.equal(failed.body.wakes.length, 2);
  assert.ok(
    failed.body.wakes.every((w: { status: string }) => w.status === "failed"),
  );
  const sentPage = await s.request(
    s.admin,
    "GET",
    "/api/push/log?status=sent&limit=2",
  );
  assert.equal(sentPage.body.wakes.length, 2);
  const sentRest = await s.request(
    s.admin,
    "GET",
    `/api/push/log?status=sent&before=${encodeURIComponent(sentPage.body.next)}`,
  );
  assert.equal(sentRest.body.wakes.length, 1);
  assert.equal(sentRest.body.next, null);

  const danaOnly = await s.request(
    s.admin,
    "GET",
    `/api/push/log?person_id=${s.dana.toUpperCase()}`,
  );
  assert.equal(danaOnly.body.wakes.length, 5);
  const plannerOnly = await s.request(
    s.admin,
    "GET",
    `/api/push/log?person_id=${s.planner}`,
  );
  assert.deepEqual(plannerOnly.body, { wakes: [], next: null });
});

test("only someone who picks the push mode reads the log, and bad queries are refused", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());

  for (const token of [s.danaPhone, s.plannerToken]) {
    const res = await s.request(token, "GET", "/api/push/log");
    assert.deepEqual([res.status, res.body], [403, { error: "forbidden" }]);
  }
  const anonymous = await s.request(null, "GET", "/api/push/log");
  assert.equal(anonymous.status, 401);

  for (const query of [
    "limit=0",
    "limit=201",
    "limit=abc",
    "limit=-1",
    "limit=1.5",
    "person_id=nope",
    "status=loud",
    "before=junk",
    `before=2026-12-08T10:00:00.000000Z_nope`,
  ]) {
    const res = await s.request(s.admin, "GET", `/api/push/log?${query}`);
    assert.deepEqual(
      [res.status, res.body],
      [400, { error: "bad_request" }],
      query,
    );
  }
  const most = await s.request(s.admin, "GET", "/api/push/log?limit=200");
  assert.deepEqual([most.status, most.body], [200, { wakes: [], next: null }]);
});
