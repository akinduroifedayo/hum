import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  createDecipheriv,
  createECDH,
  hkdfSync,
  randomUUID,
} from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import { serve } from "@hono/node-server";
import { createRecord, removeRecord, updateRecord, withActor } from "@hum/db";
import { freshDatabase } from "@hum/db/testing";
import { SEALED_TEXT, type WorkOrder } from "@hum/session";
import {
  createNotificationsService,
  type NotificationView,
} from "../src/notification-inbox.ts";
import { dispatchEvents, pruneNotifications } from "../src/notifications.ts";
import {
  createHttpRelayClient,
  createPushService,
  sealedPlaintext,
} from "../src/push.ts";
import type { PushProvider, RelayPacket } from "../src/push-relay.ts";
import { sealedInfo, sealText } from "../src/push-sealed.ts";
import { createRelayApp } from "../src/relay-app.ts";
import {
  createPgRelayInstallStore,
  createPgRelayWakeReceipts,
  createRateLimiter,
  newRelayKey,
  relayKeyHash,
  relayMigrationsDir,
} from "../src/relay-installs.ts";
import {
  noCloseOutRequired,
  PASSWORD,
  startSyncHarness,
} from "./sync-harness.ts";

// Push from a self-hosted Hum (#414, Notifications rule 10): a signed-in
// phone registers its token, each new notification becomes a wake the relay
// carries, and the text stays on this server unless the Admin picks sealed
// text. Sample: Northfield Foods, Dallas Plant 02.

const TOKEN = "apns-token-0123456789abcdef";

async function setUp() {
  const h = await startSyncHarness();
  const site = await h.createSite("Dallas Plant 02", [], ["Viewer"]);
  await noCloseOutRequired(h.pool, site.id);
  const planner = await h.person("Priya Nair");
  const dana = await h.person("Dana Reyes");
  const rita = await h.person("Rita Requester");
  const motor = await withActor(h.pool, h.admin, async (tx) => {
    for (const [person, roles] of [
      [planner, ["Planner"]],
      [dana, ["Technician"]],
      [rita, ["Requester"]],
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
  const plannerToken = (await h.signIn(planner)).token;
  const danaPhone = (await h.signIn(dana)).token;

  const request = async (
    token: string,
    method: string,
    path: string,
    body?: unknown,
  ) => {
    const res = await h.app.request(`http://hum.test${path}`, {
      method,
      headers: {
        ...h.bearer(token),
        ...(method === "GET" ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    return {
      status: res.status,
      // biome-ignore lint/suspicious/noExplicitAny: test answers vary by route
      body: (text ? JSON.parse(text) : null) as any,
    };
  };

  const createDanaAssignment = async (title: string) => {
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
    return order;
  };

  const queueDana = async (title: string) => {
    const order = await createDanaAssignment(title);
    return { order, candidates: await dispatchEvents(h.appPool) };
  };

  const assignDana = async (title: string) => {
    const { order, candidates } = await queueDana(title);
    const pushed = await h.push.send(candidates);
    return { order, candidates, pushed };
  };

  return {
    h,
    site,
    planner,
    dana,
    rita,
    request,
    queueDana,
    createDanaAssignment,
    assignDana,
    danaPhone,
  };
}

/** The phone's side of sealed text: opens a body with its private key. */
function open(privateKey: Buffer, wakeId: string, sealed: string): string {
  const raw = Buffer.from(sealed, "base64url");
  const ephemeral = raw.subarray(0, 65);
  const iv = raw.subarray(65, 77);
  const tag = raw.subarray(raw.length - 16);
  const body = raw.subarray(77, raw.length - 16);
  const ecdh = createECDH("prime256v1");
  ecdh.setPrivateKey(privateKey);
  const secret = ecdh.computeSecret(ephemeral);
  const key = Buffer.from(
    hkdfSync("sha256", secret, ephemeral, sealedInfo(wakeId), 32),
  );
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]).toString(
    "utf8",
  );
}

test("a phone registers its token; a fetch wake carries no record words and only that session reads it", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());

  const relay = createHttpRelayClient({
    url: "https://relay.hum.test",
    key: "test-install-key",
  });
  s.h.relay.iosScope = relay.iosScope;
  const registered = await s.request(s.danaPhone, "POST", "/api/push/device", {
    platform: "ios",
    token: TOKEN,
  });
  assert.equal(registered.status, 200);
  assert.equal(registered.body.ok, true);
  assert.match(registered.body.scope, /^[a-f0-9]{64}$/);
  const rotatedToken = `${TOKEN}-rotated`;
  const rotated = await s.request(s.danaPhone, "POST", "/api/push/device", {
    platform: "ios",
    token: rotatedToken,
  });
  assert.deepEqual(
    rotated,
    registered,
    "APNs token rotation preserves the phone's source scope",
  );

  const { candidates, pushed } = await s.assignDana(
    "Replace bearing on Drive Motor M-304",
  );
  assert.equal(candidates.length, 1);
  assert.deepEqual(pushed, { sent: 1, failed: 0 });
  const [packet] = s.h.relay.packets;
  assert.ok(packet);
  assert.deepEqual(Object.keys(packet).sort(), [
    "envelope",
    "platform",
    "scope",
    "token",
    "wake_id",
  ]);
  assert.equal(packet.platform, "ios");
  assert.equal(packet.token, rotatedToken);
  assert.equal(packet.scope, registered.body.scope);
  assert.deepEqual(packet.envelope, { mode: "wake_only" });
  assert.doesNotMatch(JSON.stringify(packet), /bearing|M-304|Dallas/i);

  const wake = await s.request(
    s.danaPhone,
    "GET",
    `/api/push/wakes/${packet.wake_id}`,
  );
  assert.equal(wake.status, 200, JSON.stringify(wake.body));
  assert.equal(wake.body.wake_id, packet.wake_id);
  assert.match(wake.body.text.title, /Replace bearing on Drive Motor M-304/);
  assert.ok(wake.body.text.body.length > 0);
  assert.equal(
    wake.body.notification.id,
    candidates[0]?.notification_id,
    "the wake opens the notification it was made for",
  );
  const fetched = await s.h.pool.query(
    "SELECT outcome, fetched_at FROM push_wake WHERE id = $1",
    [packet.wake_id],
  );
  assert.equal(fetched.rows[0]?.outcome, "sent");
  assert.ok(fetched.rows[0]?.fetched_at);

  // Another session of the same person, and a stranger, both get nothing.
  const tablet = (await s.h.signIn(s.dana)).token;
  for (const token of [tablet, (await s.h.signIn(s.planner)).token]) {
    const other = await s.request(
      token,
      "GET",
      `/api/push/wakes/${packet.wake_id}`,
    );
    assert.deepEqual([other.status, other.body], [404, { error: "not_found" }]);
  }
  const junk = await s.request(s.danaPhone, "GET", "/api/push/wakes/nope");
  assert.equal(junk.status, 404);

  const audit = await s.h.pool.query(
    "SELECT 1 FROM audit_entry WHERE table_name IN ('push_device', 'push_wake')",
  );
  assert.equal(audit.rowCount, 0, "push devices and wakes are not audited");
});

test("registering refuses a web session, a Requester, a bad token or key, and extra fields", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());

  const web = await s.h.auth.signIn({
    email: "dana.reyes@example.test",
    password: PASSWORD,
    client: "web",
    device_id: randomUUID(),
  });
  assert.ok(web.ok);
  {
    const res = await s.request(web.token, "POST", "/api/push/device", {
      platform: "ios",
      token: TOKEN,
    });
    assert.deepEqual([res.status, res.body], [403, { error: "not_phone" }]);
  }

  const ritaPhone = (await s.h.signIn(s.rita)).token;
  const requester = await s.request(ritaPhone, "POST", "/api/push/device", {
    platform: "android",
    token: TOKEN,
  });
  assert.deepEqual(
    [requester.status, requester.body],
    [403, { error: "no_inbox" }],
  );

  for (const body of [
    { platform: "web", token: TOKEN },
    { platform: "ios", token: "short" },
    { platform: "ios", token: TOKEN, sealed_key: "not-a-key" },
    // 87 base64url characters that are not a point on the curve.
    { platform: "ios", token: TOKEN, sealed_key: `BA${"A".repeat(85)}` },
    { platform: "ios", token: TOKEN, name: "Dana's phone" },
  ]) {
    const res = await s.request(s.danaPhone, "POST", "/api/push/device", body);
    assert.deepEqual(
      [res.status, res.body],
      [400, { error: "bad_request" }],
      JSON.stringify(body),
    );
  }
  const none = await s.h.pool.query("SELECT 1 FROM push_device");
  assert.equal(none.rowCount, 0);
});

test("sealed text opens only with the phone's key and that wake; a phone with no key still gets a fetch wake", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());

  const set = await s.request(
    (await s.h.signIn(s.h.admin)).token,
    "PUT",
    "/api/push/mode",
    { mode: "sealed" },
  );
  assert.deepEqual([set.status, set.body], [200, { mode: "sealed" }]);

  const phoneKey = createECDH("prime256v1");
  phoneKey.generateKeys();
  const sealedKey = phoneKey.getPublicKey().toString("base64url");
  const withKey = await s.request(s.danaPhone, "POST", "/api/push/device", {
    platform: "android",
    token: TOKEN,
    sealed_key: sealedKey,
  });
  assert.equal(withKey.status, 200, JSON.stringify(withKey.body));
  const oldPhone = (await s.h.signIn(s.dana)).token;
  const noKey = await s.request(oldPhone, "POST", "/api/push/device", {
    platform: "ios",
    token: `${TOKEN}-old`,
  });
  assert.equal(noKey.status, 200, JSON.stringify(noKey.body));
  const devices = await s.h.pool.query(
    `SELECT d.platform, s.deleted_at, s.ended_reason FROM push_device d
     JOIN auth_session s ON s.id = d.auth_session_id`,
  );
  assert.equal(devices.rowCount, 2, JSON.stringify(devices.rows));

  const { order, pushed } = await s.assignDana("Grease conveyor C-12 bearings");
  assert.deepEqual(pushed, { sent: 2, failed: 0 });
  const sealed = s.h.relay.packets.find((p) => p.platform === "android");
  const plain = s.h.relay.packets.find((p) => p.platform === "ios");
  assert.ok(sealed && plain);
  assert.deepEqual(plain.envelope, { mode: "wake_only" });
  assert.equal(sealed.envelope.mode, "sealed");
  const ciphertext =
    sealed.envelope.mode === "sealed" ? sealed.envelope.ciphertext : "";
  assert.doesNotMatch(ciphertext, /Grease|C-12/);

  const text = JSON.parse(
    open(phoneKey.getPrivateKey(), sealed.wake_id, ciphertext),
  );
  assert.match(text.title, /Grease conveyor C-12 bearings/);
  assert.equal(text.record_table, "work_order");
  assert.equal(text.record_id, order.id);
  // The tap switches to the record's site and names it while it loads (DESIGN.md 2187, 2222).
  assert.equal(text.site_id, s.site.id);
  assert.equal(text.code, order.code);
  assert.throws(
    () => open(phoneKey.getPrivateKey(), plain.wake_id, ciphertext),
    "a sealed body opens only for the wake it came with",
  );
  const stranger = createECDH("prime256v1");
  stranger.generateKeys();
  assert.throws(() =>
    open(stranger.getPrivateKey(), sealed.wake_id, ciphertext),
  );
});

test("the longest sealed text still fits the relay's bound", () => {
  // Three UTF-8 bytes for every UTF-16 unit is the most a name or title
  // without control characters can take.
  const wide = "設".repeat(1000);
  const view: NotificationView = {
    id: randomUUID(),
    site_id: randomUUID(),
    kind: "work_assigned",
    record_table: "work_order",
    record_id: randomUUID(),
    code: "ABCDEFGHIJKL",
    title: wide,
    what: { kind: "work_assigned", key: "", params: { crew: wide } },
    actor: { name: wide, role: null },
    at: "2026-12-08T09:00:00Z",
    first_at: "2026-12-08T09:00:00Z",
    unread: true,
    update_count: 1,
    comment_id: null,
    items: [],
  };
  const scope = "a".repeat(64);
  const plaintext = sealedPlaintext(view, scope);
  const phone = createECDH("prime256v1");
  phone.generateKeys();
  const wakeId = randomUUID();
  const sealed = sealText(
    phone.getPublicKey().toString("base64url"),
    wakeId,
    plaintext,
  );
  assert.match(sealed, SEALED_TEXT, `${sealed.length} characters`);
  const text = JSON.parse(open(phone.getPrivateKey(), wakeId, sealed));
  assert.equal(text.site_id, view.site_id);
  assert.equal(text.code, "ABCDEFGHIJKL");
  assert.equal(text.scope, scope);
});

test("only a company Admin sees and sets the mode, the change is audited, and off sends nothing", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const admin = (await s.h.signIn(s.h.admin)).token;

  const read = await s.request(admin, "GET", "/api/push/mode");
  assert.deepEqual([read.status, read.body], [200, { mode: "fetch" }]);
  for (const token of [s.danaPhone, (await s.h.signIn(s.planner)).token]) {
    const get = await s.request(token, "GET", "/api/push/mode");
    assert.deepEqual([get.status, get.body], [403, { error: "forbidden" }]);
    const put = await s.request(token, "PUT", "/api/push/mode", {
      mode: "off",
    });
    assert.deepEqual([put.status, put.body], [403, { error: "forbidden" }]);
  }
  for (const body of [{ mode: "loud" }, { mode: "off", also: 1 }, {}]) {
    const bad = await s.request(admin, "PUT", "/api/push/mode", body);
    assert.equal(bad.status, 400, JSON.stringify(body));
  }

  const off = await s.request(admin, "PUT", "/api/push/mode", { mode: "off" });
  assert.deepEqual([off.status, off.body], [200, { mode: "off" }]);
  const again = await s.request(admin, "PUT", "/api/push/mode", {
    mode: "off",
  });
  assert.equal(again.status, 200);
  const audit = await s.h.pool.query<{ created_by: string }>(
    `SELECT created_by FROM audit_entry
     WHERE table_name = 'organisation' AND action = 'update'
       AND before_value->>'push_from_server' IS DISTINCT FROM after_value->>'push_from_server'`,
  );
  assert.equal(audit.rowCount, 1, "one change, one audit entry");
  assert.equal(audit.rows[0]?.created_by, s.h.admin);

  await s.request(s.danaPhone, "POST", "/api/push/device", {
    platform: "ios",
    token: TOKEN,
  });
  const { candidates, pushed } = await s.assignDana("Check guard on press P-7");
  assert.equal(candidates.length, 1);
  assert.deepEqual(pushed, { sent: 0, failed: 0 });
  assert.equal(s.h.relay.packets.length, 0);
});

test("an unregistered or signed-out phone gets no push; a refused packet counts as failed", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());

  await s.request(s.danaPhone, "POST", "/api/push/device", {
    platform: "ios",
    token: TOKEN,
  });
  const left = await s.request(s.danaPhone, "DELETE", "/api/push/device");
  assert.deepEqual([left.status, left.body], [200, { ok: true }]);
  assert.deepEqual((await s.assignDana("Swap fuse F-2")).pushed, {
    sent: 0,
    failed: 0,
  });

  // Registering again picks the same session's device back up.
  await s.request(s.danaPhone, "POST", "/api/push/device", {
    platform: "ios",
    token: TOKEN,
  });
  s.h.relay.ok = false;
  assert.deepEqual((await s.assignDana("Swap fuse F-3")).pushed, {
    sent: 0,
    failed: 1,
  });
  const outcomes = await s.h.pool.query(
    "SELECT outcome FROM push_wake ORDER BY created_at",
  );
  assert.deepEqual(
    outcomes.rows.map((r) => r.outcome),
    ["failed"],
  );

  s.h.relay.ok = true;
  const out = await s.request(s.danaPhone, "POST", "/api/auth/sign-out");
  assert.ok(out.status < 300, JSON.stringify(out.body));
  assert.deepEqual((await s.assignDana("Swap fuse F-4")).pushed, {
    sent: 0,
    failed: 0,
  });
});

async function removeDanaFromSite(s: Awaited<ReturnType<typeof setUp>>) {
  await withActor(s.h.pool, s.h.admin, async (tx) => {
    const {
      rows: [membership],
    } = await tx.client.query<{ id: string }>(
      "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
      [s.site.id, s.dana],
    );
    assert.ok(membership);
    await removeRecord(tx, "site_member", membership.id, { roles: [] });
  });
}

test("a fetch wake stays off the relay when the recipient loses record access after dispatch", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const registration = await s.request(
    s.danaPhone,
    "POST",
    "/api/push/device",
    {
      platform: "ios",
      token: TOKEN,
    },
  );
  assert.equal(registration.status, 200);

  const { candidates } = await s.queueDana("Inspect guard latch");
  assert.equal(candidates.length, 1);

  await removeDanaFromSite(s);

  assert.deepEqual(await s.h.push.send(candidates), { sent: 0, failed: 0 });
  assert.deepEqual(s.h.relay.packets, []);
});

test("rechecks record access between relay sends to two devices", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());

  const tablet = (await s.h.signIn(s.dana)).token;
  for (const [session, token] of [
    [s.danaPhone, TOKEN],
    [tablet, `${TOKEN}-tablet`],
  ] as const) {
    const registration = await s.request(session, "POST", "/api/push/device", {
      platform: "ios",
      token,
    });
    assert.equal(registration.status, 200);
  }

  const send = s.h.relay.send.bind(s.h.relay);
  s.h.relay.send = async (packet) => {
    const accepted = await send(packet);
    if (s.h.relay.packets.length === 1) await removeDanaFromSite(s);
    return accepted;
  };

  assert.deepEqual((await s.assignDana("Check conveyor guard")).pushed, {
    sent: 1,
    failed: 0,
  });
  assert.equal(s.h.relay.packets.length, 1);
});

test("a queued retry stays in the inbox after channel, quiet-hour or crew changes", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const registered = await s.request(s.danaPhone, "POST", "/api/push/device", {
    platform: "ios",
    token: TOKEN,
  });
  assert.equal(registered.status, 200);
  const pool = s.h.appPool;
  let at = new Date("2026-12-16T12:00:00Z");
  let sends = 0;
  const push = createPushService({
    pool,
    notifications: createNotificationsService({ pool }),
    now: () => at,
    relay: {
      async send() {
        sends++;
        return { failure: "relay_unreachable" };
      },
    },
  });
  const setting = await withActor(s.h.pool, s.dana, (tx) =>
    createRecord(tx, "person_notification_setting", {
      organisation_id: s.site.organisation_id,
      person_id: s.dana,
      choices: JSON.stringify({}),
      any_hour_urgent: false,
    }),
  );
  const change = (fields: Record<string, unknown>) =>
    withActor(s.h.pool, s.dana, (tx) =>
      updateRecord(tx, "person_notification_setting", setting.id, fields),
    );
  const firstAttempt = async (title: string) => {
    await s.createDanaAssignment(title);
    const [candidate] = await dispatchEvents(pool, {
      now: () => at,
      enqueuePush: push.enqueue,
    });
    assert.ok(candidate);
    assert.deepEqual(await push.dispatchReady(), { sent: 0, failed: 1 });
    return candidate.notification_id;
  };
  const rejectedRetry = async (id: string, held: boolean) => {
    const before = sends;
    await pool.query(
      "UPDATE push_wake SET next_attempt_at = now() WHERE notification_id = $1",
      [id],
    );
    assert.deepEqual(await push.dispatchReady(), { sent: 0, failed: 0 });
    assert.equal(sends, before);
    const { rows } = await pool.query(
      `SELECT w.send_count, w.next_attempt_at, n.read_at, n.push_held_at IS NOT NULL AS held
       FROM push_wake w JOIN notification n ON n.id = w.notification_id WHERE n.id = $1`,
      [id],
    );
    assert.deepEqual(rows, [
      { send_count: 1, next_attempt_at: null, read_at: null, held },
    ]);
  };

  const switchedOff = await firstAttempt("Replace a worn guard");
  await change({ choices: JSON.stringify({ work_assigned: { push: false } }) });
  await rejectedRetry(switchedOff, false);

  await change({ choices: JSON.stringify({}) });
  const quiet = await firstAttempt("Replace a cracked flange");
  await change({
    quiet_from: "11:00",
    quiet_to: "13:00",
    quiet_time_zone: "UTC",
  });
  await rejectedRetry(quiet, true);

  await change({ quiet_from: null, quiet_to: null, quiet_time_zone: null });
  await withActor(s.h.pool, s.h.admin, async (tx) => {
    const shift = await createRecord(tx, "site_shift", {
      site_id: s.site.id,
      name: "Assembly day shift",
      start_time: "08:00",
      end_time: "16:00",
      rotation_kind: "weekly",
      days_of_week: [1, 2, 3, 4, 5, 6, 7],
      effective_on: "2026-01-01",
    });
    await createRecord(tx, "site_crew", {
      site_id: s.site.id,
      name: "Assembly crew",
      shift_id: shift.id,
      member_ids: JSON.stringify([s.dana]),
    });
  });
  const offShift = await firstAttempt("Replace the conveyor belt");
  at = new Date("2026-12-16T23:00:00Z");
  await rejectedRetry(offShift, true);
});

test("copy restarts recover durable wakes and retry the same relay identity", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const registered = await s.request(s.danaPhone, "POST", "/api/push/device", {
    platform: "ios",
    token: TOKEN,
  });
  assert.equal(registered.status, 200);

  const pool = s.h.appPool;
  const relayDb = await freshDatabase(relayMigrationsDir);
  t.after(() => relayDb.close());
  const installs = createPgRelayInstallStore(relayDb.appPool);
  const key = newRelayKey();
  const otherKey = newRelayKey();
  await installs.issue(relayKeyHash(key));
  await installs.issue(relayKeyHash(otherKey));

  const forwarded: string[] = [];
  const tries: string[] = [];
  let failOnce = false;
  const provider: PushProvider = {
    async forward(packet) {
      if (failOnce) {
        failOnce = false;
        throw new Error("Fixture provider unavailable");
      }
      forwarded.push(packet.wake_id);
      return "sent";
    },
  };
  const setupRelay = () => ({
    installs,
    provider,
    limiter: createRateLimiter({ perMinute: 120, burst: 20 }),
    issueLimiter: createRateLimiter({ perMinute: 120, burst: 20 }),
    log() {},
  });
  let app = createRelayApp({
    ...setupRelay(),
    wakeReceipts: createPgRelayWakeReceipts(relayDb.appPool),
  });
  const legacyApp = createRelayApp(setupRelay());
  const server = serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const url = new URL(request.url);
      const legacy = url.pathname.startsWith("/legacy/");
      if (!legacy) return app.fetch(request);
      url.pathname = url.pathname.slice("/legacy".length);
      return legacyApp.fetch(new Request(url, request));
    },
  });
  await once(server, "listening");
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const origin = `http://127.0.0.1:${address.port}`;
  const restarted = (legacy = false) =>
    createPushService({
      pool,
      notifications: createNotificationsService({ pool }),
      relay: createHttpRelayClient({
        url: legacy
          ? "https://relay.hum.test/legacy/"
          : "https://relay.hum.test/",
        key,
        fetchImpl: async (input, init) => {
          const packet = JSON.parse(String(init?.body)) as RelayPacket;
          tries.push(packet.wake_id);
          return fetch(new URL(new URL(String(input)).pathname, origin), init);
        },
      }),
    });

  // The old path commits candidates but drops them if the process never sends.
  const old = await s.queueDana("Before durable push");
  assert.equal(old.candidates.length, 1);
  assert.deepEqual(await restarted().dispatchReady(), { sent: 0, failed: 0 });

  const notificationModule = new URL("../src/notifications.ts", import.meta.url)
    .href;
  const inboxModule = new URL("../src/notification-inbox.ts", import.meta.url)
    .href;
  const pushModule = new URL("../src/push.ts", import.meta.url).href;
  async function killCopyAt(
    stage: "queued" | "accepted",
    legacy = false,
  ): Promise<string | undefined> {
    const child = spawn(
      process.execPath,
      [
        "--input-type=module",
        "--eval",
        `
      import pg from "pg";
      import { dispatchEvents } from ${JSON.stringify(notificationModule)};
      import { createNotificationsService } from ${JSON.stringify(inboxModule)};
      import { createHttpRelayClient, createPushService } from ${JSON.stringify(pushModule)};
      const pool = new pg.Pool({ connectionString: process.env.HUM_TEST_PUSH_DATABASE });
      const push = createPushService({
        pool,
        notifications: createNotificationsService({ pool }),
        relay: createHttpRelayClient({
          url: ${JSON.stringify(legacy ? "https://relay.hum.test/legacy/" : "https://relay.hum.test/")},
          key: process.env.HUM_TEST_RELAY_KEY,
          fetchImpl: async (input, init) => {
            const response = await fetch(new URL(new URL(String(input)).pathname, ${JSON.stringify(origin)}), init);
            if (!response.ok) return response;
            process.send(JSON.parse(init.body).wake_id);
            await new Promise(() => {});
          },
        }),
      });
      setInterval(() => {}, 1000);
      await dispatchEvents(pool, { enqueuePush: push.enqueue });
      if (${JSON.stringify(stage)} === "queued") process.send("queued");
      else await push.dispatchReady();
    `,
      ],
      {
        cwd: new URL("../", import.meta.url),
        env: {
          ...process.env,
          HUM_TEST_PUSH_DATABASE: pool.options.connectionString,
          HUM_TEST_RELAY_KEY: key,
        },
        stdio: ["ignore", "ignore", "inherit", "ipc"],
      },
    );
    const stopped = once(child, "exit");
    try {
      const [value] = await Promise.race([
        once(child, "message"),
        stopped.then(([code]) => {
          throw new Error(`Copy exited before ${stage}: ${code}`);
        }),
        new Promise<never>((_, reject) =>
          setTimeout(
            () => reject(new Error(`Copy did not reach ${stage}`)),
            10_000,
          ).unref(),
        ),
      ]);
      assert.equal(typeof value, "string");
      if (stage === "queued") {
        assert.equal(value, "queued");
        return;
      }
      return value;
    } finally {
      child.kill("SIGKILL");
      await stopped;
    }
  }

  await s.createDanaAssignment("Copy stops before relay send");
  await killCopyAt("queued");
  const pair = await Promise.all([
    restarted().dispatchReady(),
    restarted().dispatchReady(),
  ]);
  assert.equal(
    pair.reduce((sum, pass) => sum + pass.sent, 0),
    1,
  );
  assert.equal(forwarded.length, 1);
  assert.equal(tries.length, 1);

  await s.createDanaAssignment("Relay times out temporarily");
  const push = restarted();
  await dispatchEvents(pool, { enqueuePush: push.enqueue });
  failOnce = true;
  assert.deepEqual(await push.dispatchReady(), { sent: 0, failed: 1 });
  assert.deepEqual(await push.dispatchReady(), { sent: 0, failed: 0 });
  const retryId = tries.at(-1);
  await pool.query(
    "UPDATE push_wake SET next_attempt_at = now() WHERE id = $1",
    [retryId],
  );
  assert.deepEqual(await restarted().dispatchReady(), { sent: 1, failed: 0 });
  assert.equal(tries.at(-1), retryId);
  assert.equal(forwarded.length, 2);

  await s.createDanaAssignment("Copy stops before acknowledging relay");
  const accepted = await killCopyAt("accepted");
  assert.ok(accepted);
  assert.deepEqual(await restarted().dispatchReady(), { sent: 0, failed: 0 });
  await pool.query(
    "UPDATE push_wake SET next_attempt_at = now() WHERE id = $1",
    [accepted],
  );
  assert.deepEqual(await restarted().dispatchReady(), { sent: 1, failed: 0 });
  assert.equal(tries.at(-1), accepted);
  assert.equal(forwarded.length, 3);
  assert.deepEqual(await restarted().dispatchReady(), { sent: 0, failed: 0 });

  // The accepted receipt survives construction of a fresh relay app, and
  // the same opaque wake ID presented by another install is independent.
  app = createRelayApp({
    ...setupRelay(),
    wakeReceipts: createPgRelayWakeReceipts(relayDb.appPool),
  });
  const packet = {
    platform: "ios",
    wake_id: accepted,
    token: TOKEN,
    envelope: { mode: "wake_only" },
  } as const;
  const submit = (bearer: string, wakeId = accepted) =>
    fetch(`${origin}/v2/wake`, {
      method: "POST",
      headers: { authorization: `Bearer ${bearer}` },
      body: JSON.stringify({ ...packet, wake_id: wakeId }),
    });
  assert.equal((await submit(key)).status, 200);
  assert.equal(forwarded.length, 3);
  assert.equal((await submit(otherKey)).status, 200);
  assert.equal(forwarded.length, 4);

  const racingWake = randomUUID();
  const races = await Promise.all([
    submit(key, racingWake),
    submit(key, racingWake),
  ]);
  assert.deepEqual(
    races.map((response) => response.status),
    [200, 200],
  );
  assert.equal(forwarded.filter((id) => id === racingWake).length, 1);

  // An old relay accepts the first send through v1. A crash after that
  // handoff leaves it non-retryable, including after relay upgrades.
  await s.createDanaAssignment("Legacy relay accepts before copy stops");
  const legacyId = await killCopyAt("accepted", true);
  assert.ok(legacyId);
  assert.equal(forwarded.filter((id) => id === legacyId).length, 1);
  assert.deepEqual(await restarted().dispatchReady(), { sent: 0, failed: 0 });
  assert.equal(forwarded.filter((id) => id === legacyId).length, 1);
});

test("pruning a notification removes its relay wake", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const registration = await s.request(
    s.danaPhone,
    "POST",
    "/api/push/device",
    {
      platform: "ios",
      token: TOKEN,
    },
  );
  assert.equal(registration.status, 200);

  const { candidates, pushed } = await s.assignDana("Replace guard latch");
  assert.deepEqual(pushed, { sent: 1, failed: 0 });
  const id = candidates[0]?.notification_id;
  assert.ok(id);
  await s.h.pool.query(
    "UPDATE notification SET last_event_at = now() - interval '91 days' WHERE id = $1",
    [id],
  );
  assert.equal((await pruneNotifications(s.h.appPool)).notifications, 1);
  const stale = await s.h.pool.query(
    "SELECT 1 FROM push_wake WHERE notification_id = $1",
    [id],
  );
  assert.equal(stale.rowCount, 0);
});

test("the relay client refuses a non-HTTPS relay URL", () => {
  assert.throws(
    () =>
      createHttpRelayClient({
        url: "http://relay.hum.test",
        key: "fixture-key",
      }),
    /must use HTTPS/,
  );
});

test("the relay client posts one packet to /v1/wake with the install's key", async () => {
  const seen: Array<{ url: string; init: RequestInit | undefined }> = [];
  const relay = createHttpRelayClient({
    url: "https://relay.hum.test/base",
    key: "install-key",
    fetchImpl: async (url, init) => {
      seen.push({ url: String(url), init });
      return new Response(null, { status: seen.length === 1 ? 202 : 429 });
    },
  });
  const packet = {
    platform: "ios" as const,
    token: TOKEN,
    wake_id: randomUUID(),
    envelope: { mode: "wake_only" as const },
  };
  assert.equal(await relay.send(packet), true);
  assert.deepEqual(await relay.send(packet), { failure: "relay_rate_limited" });
  assert.equal(seen[0]?.url, "https://relay.hum.test/base/v1/wake");
  assert.equal(seen[0]?.init?.method, "POST");
  assert.deepEqual(seen[0]?.init?.headers, {
    authorization: "Bearer install-key",
    "content-type": "application/json",
  });
  assert.deepEqual(JSON.parse(String(seen[0]?.init?.body)), packet);
});

test("iOS source scope is stable per phone and differs across installs", () => {
  const makeRelay = (key: string) =>
    createHttpRelayClient({ url: "https://relay.hum.test", key });
  const scope = makeRelay("install-a").iosScope("test-phone");
  assert.match(scope, /^[a-f0-9]{64}$/);
  assert.equal(makeRelay("install-a").iosScope("test-phone"), scope);
  assert.notEqual(makeRelay("install-b").iosScope("test-phone"), scope);
  assert.notEqual(makeRelay("install-a").iosScope("another-phone"), scope);
});

test("a relay that explicitly rejects the scope receives a legacy retry", async () => {
  const seen: unknown[] = [];
  const relay = createHttpRelayClient({
    url: "https://relay.hum.test",
    key: "test-install-key",
    fetchImpl: async (_url, init) => {
      seen.push(JSON.parse(String(init?.body)));
      return seen.length === 1
        ? Response.json({ error: "unknown_field" }, { status: 400 })
        : new Response(null, { status: 202 });
    },
  });
  const legacy = {
    platform: "ios" as const,
    token: TOKEN,
    wake_id: randomUUID(),
    envelope: { mode: "wake_only" as const },
  };
  const scoped = { ...legacy, scope: relay.iosScope("test-phone") };
  assert.equal(await relay.send(scoped), true);
  assert.deepEqual(seen, [scoped, legacy]);
});

test("the relay client classifies transport errors and explicit device refusals", async () => {
  const packet = {
    platform: "ios" as const,
    token: TOKEN,
    wake_id: randomUUID(),
    envelope: { mode: "wake_only" as const },
  };
  let respond: typeof fetch = async () => {
    throw new TypeError("private diagnostic", {
      cause: Object.assign(new Error("private host"), { code: "ECONNREFUSED" }),
    });
  };
  const relay = createHttpRelayClient({
    url: "https://relay.hum.test",
    key: "install-key",
    fetchImpl: (...args) => respond(...args),
  });
  assert.deepEqual(await relay.send(packet), { failure: "relay_unreachable" });

  respond = async () => new Response("invalid_device", { status: 410 });
  assert.equal(await relay.send(packet), false);
  respond = async () =>
    Response.json({ error: "provider_invalid_device" }, { status: 410 });
  assert.equal(await relay.send(packet), false);
  respond = async () =>
    Response.json(
      { error: "invalid_device", detail: "private diagnostic" },
      { status: 410 },
    );
  assert.deepEqual(await relay.send(packet), { failure: "invalid_device" });
  respond = async () => new Response(null, { status: 503 });
  assert.equal(await relay.send(packet), false);
});
