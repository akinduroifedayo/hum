import assert from "node:assert/strict";
import { test } from "node:test";
import { createRecord, type Site, withActor } from "@hum/db";
import type { DeliveryLogPage } from "../src/delivery-log.ts";
import { createNotificationsService } from "../src/notification-inbox.ts";
import type { PushCandidate } from "../src/notifications.ts";
import { createHttpRelayClient, createPushService } from "../src/push.ts";
import { WAKE_RECEIPT_HEADER } from "../src/push-relay.ts";
import { startSyncHarness } from "./sync-harness.ts";

type Harness = Awaited<ReturnType<typeof startSyncHarness>>;
const TOKEN = "test-device-token-0123456789";

function ledger(site: Site) {
  return `/api/sites/${site.id}/delivery-log`;
}

async function get(h: Harness, token: string, path: string) {
  return h.app.request(`http://hum.test${path}`, { headers: h.bearer(token) });
}

async function page(
  h: Harness,
  token: string,
  path: string,
): Promise<DeliveryLogPage> {
  const response = await get(h, token, path);
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(response.headers.get("cache-control"), "no-store");
  return (await response.json()) as DeliveryLogPage;
}

async function phone(h: Harness, person: string, suffix: string) {
  const session = await h.signIn(person);
  const response = await h.app.request("http://hum.test/api/push/device", {
    method: "POST",
    headers: { ...h.bearer(session.token), "content-type": "application/json" },
    body: JSON.stringify({ platform: "ios", token: `${TOKEN}-${suffix}` }),
  });
  assert.equal(response.status, 200, await response.text());
  return session;
}

async function asset(h: Harness, site: Site, name: string) {
  return withActor(h.pool, h.admin, async (tx) => {
    const location = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Press room",
    });
    return createRecord(tx, "asset", {
      site_id: site.id,
      location_id: location.id,
      name,
    });
  });
}

async function notice(
  h: Harness,
  organisationId: string,
  siteId: string | null,
  personId: string,
  assetId: string,
): Promise<PushCandidate> {
  const result = await h.pool.query<{ id: string }>(
    `INSERT INTO notification
        (organisation_id, site_id, person_id, kind, record_table, record_id,
         first_event_at, last_event_at)
     VALUES ($1, $2, $3, 'mentioned', 'asset', $4, now(), now())
     RETURNING id`,
    [organisationId, siteId, personId, assetId],
  );
  const row = result.rows[0];
  assert.ok(row);
  return {
    notification_id: row.id,
    site_id: siteId,
    person_id: personId,
    kind: "mentioned",
    record_table: "asset",
    record_id: assetId,
  };
}

async function legacy(
  h: Harness,
  entry: PushCandidate,
  outcome: "sent" | "failed",
  old = false,
) {
  const made = await h.pool.query(
    `INSERT INTO push_wake
        (notification_id, push_device_id, person_id, sealed, outcome, created_at, sent_at)
     SELECT $1, id, person_id, false, $3, date_trunc('day', now()) - $4::interval, now()
     FROM push_device WHERE person_id = $2 LIMIT 1`,
    [
      entry.notification_id,
      entry.person_id,
      outcome,
      old ? "91 days" : "0 days",
    ],
  );
  assert.equal(made.rowCount, 1);
}

test("a site Admin can only see the selected site's sends, counts, recipients and record targets", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const local = await h.person("Cedar Local Admin");
  const ash = await h.person("Ash Recipient");
  const birch = await h.person("Birch Recipient");
  const home = await h.createSite("Cedar Plant", [local], ["Admin"]);
  const away = await h.createSite("Birch Plant", [local], ["Viewer"]);
  await phone(h, ash, "ash");
  await phone(h, birch, "birch");
  const admin = (await h.signIn(local)).token;
  const viewer = (await h.signIn(ash)).token;
  const companyAdmin = (await h.signIn(h.admin)).token;
  const homeAsset = await asset(h, home, "Cedar roller");
  const awayAsset = await asset(h, away, "Birch private roller");
  const made = await notice(
    h,
    home.organisation_id,
    home.id,
    ash,
    homeAsset.id,
  );
  const unsafeLink = await notice(
    h,
    home.organisation_id,
    home.id,
    ash,
    awayAsset.id,
  );
  const other = await notice(
    h,
    home.organisation_id,
    away.id,
    birch,
    awayAsset.id,
  );
  const noSite = await notice(h, home.organisation_id, null, ash, homeAsset.id);
  const old = await notice(
    h,
    home.organisation_id,
    home.id,
    birch,
    homeAsset.id,
  );
  await legacy(h, made, "sent");
  await legacy(h, unsafeLink, "failed");
  await legacy(h, other, "sent");
  await legacy(h, noSite, "sent");
  await legacy(h, old, "sent", true);

  const path = ledger(home);
  const first = await page(h, admin, `${path}?limit=1`);
  assert.equal(first.total, 2);
  assert.equal(first.matched, 2);
  assert.ok(first.next);
  const next = await page(
    h,
    admin,
    `${path}?limit=1&before=${encodeURIComponent(first.next)}`,
  );
  assert.equal(next.next, null);
  assert.equal(next.matched, 2);
  const entries = [...first.entries, ...next.entries];
  assert.deepEqual(
    entries.map(({ id }) => id),
    [made.notification_id, unsafeLink.notification_id].sort().reverse(),
  );
  assert.deepEqual(
    entries.find(({ id }) => id === made.notification_id)?.record?.target,
    { kind: "asset", id: homeAsset.id },
  );
  assert.equal(
    entries.find(({ id }) => id === unsafeLink.notification_id)?.record,
    null,
  );
  for (const secret of [
    TOKEN,
    awayAsset.id,
    "Birch private roller",
    birch,
    other.notification_id,
  ]) {
    assert.ok(!JSON.stringify(entries).includes(secret), secret);
  }

  const failed = await page(
    h,
    admin,
    `${path}?outcome=failed,not_sent&channel=push&person_id=${ash}`,
  );
  assert.equal(failed.total, 2);
  assert.equal(failed.matched, 1);
  assert.equal(failed.entries[0]?.outcome, "failed");
  assert.equal(failed.entries[0]?.failure, null);
  assert.equal(failed.entries[0]?.attempt_count, null);
  assert.equal((await page(h, admin, `${path}?person_id=${birch}`)).matched, 0);
  assert.deepEqual(await page(h, admin, `${path}?channel=email`), {
    entries: [],
    total: 2,
    matched: 0,
    next: null,
    email_available: false,
    schedules: [],
  });
  for (const invalid of [
    "outcome=pending",
    "channel=sms",
    "before=bad",
    "person_id=bad",
    "limit=51",
  ])
    assert.equal((await get(h, admin, `${path}?${invalid}`)).status, 400);

  for (const suffix of ["", "/recipients?q=birch"]) {
    assert.equal((await get(h, admin, `${ledger(away)}${suffix}`)).status, 403);
    assert.equal((await get(h, viewer, `${path}${suffix}`)).status, 404);
  }
  assert.equal((await page(h, companyAdmin, ledger(away))).total, 1);
  assert.equal((await get(h, admin, "/api/push/log")).status, 403);

  const lookup = await get(
    h,
    admin,
    `${path}/recipients?q=ash.recipient%40example.test`,
  );
  assert.equal(lookup.status, 200);
  assert.deepEqual(await lookup.json(), {
    recipients: [{ id: ash, name: "Ash Recipient" }],
  });
  const unknown = await get(h, admin, `${path}/recipients?q=birch`);
  assert.deepEqual(await unknown.json(), { recipients: [] });
});

test("two phones share an attempt, and a repeat updates the same ledger row", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const recipient = await h.person("Fern Recipient");
  const site = await h.createSite("Fern Plant", [recipient], ["Technician"]);
  const mobile = await phone(h, recipient, "mobile");
  const tablet = await phone(h, recipient, "tablet");
  const admin = (await h.signIn(h.admin)).token;
  const record = await asset(h, site, "Fern roller");
  const candidate = await notice(
    h,
    site.organisation_id,
    site.id,
    recipient,
    record.id,
  );
  let reply = () =>
    new Response(JSON.stringify({ error: "raw diagnostic: relay-secret" }), {
      status: 429,
    });
  const packets: Array<{ wake_id: string; token: string }> = [];
  const push = createPushService({
    pool: h.appPool,
    notifications: createNotificationsService({ pool: h.appPool }),
    relay: createHttpRelayClient({
      url: "https://relay.example.test",
      key: "relay-secret",
      fetchImpl: async (_url, init) => {
        packets.push(JSON.parse(String(init?.body)));
        return reply();
      },
    }),
  });

  assert.deepEqual(await push.send([candidate]), { sent: 0, failed: 2 });
  const first = await page(h, admin, ledger(site));
  assert.equal(first.total, 1);
  assert.equal(first.entries[0]?.id, candidate.notification_id);
  assert.equal(first.entries[0]?.attempt_count, 1);
  assert.equal(first.entries[0]?.outcome, "failed");
  assert.equal(first.entries[0]?.failure, "relay_rate_limited");
  assert.doesNotMatch(
    JSON.stringify(first),
    /relay-secret|raw diagnostic|test-device-token|wake_id|platform/i,
  );

  assert.equal(first.entries[0]?.event, candidate.kind);

  // An earlier event that arrives after the push joins the existing group.
  await h.pool.query(
    `WITH event AS (
       INSERT INTO hum_event
           (organisation_id, site_id, kind, record_table, record_id, actor, source, created_at)
       VALUES ($1, $2, 'work_commented', 'asset', $3, $4, 'web', now() - interval '10 seconds')
       RETURNING id
     ), item AS (
       INSERT INTO notification_item (notification_id, event_id, person_id)
       SELECT $5, id, $6 FROM event
     )
     UPDATE notification SET update_count = update_count + 1 WHERE id = $5`,
    [
      site.organisation_id,
      site.id,
      record.id,
      h.admin,
      candidate.notification_id,
      recipient,
    ],
  );
  const grouped = await page(h, admin, ledger(site));
  assert.equal(grouped.total, 1);
  assert.equal(grouped.entries[0]?.event, candidate.kind);
  assert.equal(grouped.entries[0]?.attempt_count, 1);

  await push.setMode(h.admin, "sealed");
  reply = () =>
    new Response(null, {
      status: 202,
      headers: { [WAKE_RECEIPT_HEADER]: "1" },
    });
  const mobileWake = packets.find(({ token }) => token.endsWith("-mobile"));
  const tabletWake = packets.find(({ token }) => token.endsWith("-tablet"));
  assert.ok(mobileWake && tabletWake);
  const due = (id: string) =>
    h.pool.query("UPDATE push_wake SET next_attempt_at = now() WHERE id = $1", [
      id,
    ]);
  await due(mobileWake.wake_id);
  assert.deepEqual(await push.dispatchReady(), { sent: 1, failed: 0 });
  const asymmetric = await page(h, admin, ledger(site));
  assert.equal(asymmetric.entries[0]?.attempt_count, 2);
  await due(tabletWake.wake_id);
  assert.deepEqual(await push.dispatchReady(), { sent: 1, failed: 0 });
  const repeated = await page(h, admin, ledger(site));
  assert.equal(repeated.total, 1);
  assert.equal(repeated.entries[0]?.id, first.entries[0]?.id);
  assert.equal(repeated.entries[0]?.created_at, first.entries[0]?.created_at);
  assert.equal(repeated.entries[0]?.attempt_count, 2);
  assert.equal(repeated.entries[0]?.outcome, "sent");
  assert.equal(repeated.entries[0]?.failure, null);
  assert.equal(packets.length, 4);
  assert.deepEqual(
    packets.slice(2).map((p) => p.wake_id),
    [mobileWake.wake_id, tabletWake.wake_id],
  );

  const wake = packets.slice(2).find(({ token }) => token.endsWith("-mobile"));
  assert.ok(wake);
  assert.ok(!JSON.stringify(repeated).includes(wake.wake_id));
  const wakePath = `/api/push/wakes/${wake.wake_id}`;
  assert.equal((await get(h, tablet.token, wakePath)).status, 404);
  assert.equal((await get(h, mobile.token, wakePath)).status, 200);
  const delivered = await page(h, admin, ledger(site));
  assert.equal(delivered.entries[0]?.outcome, "delivered");
  assert.equal(delivered.entries[0]?.sealed, true);
  assert.equal(delivered.entries[0]?.sealed_key_missing, true);
  assert.equal(delivered.entries[0]?.attempt_count, 2);

  const existing = await notice(
    h,
    site.organisation_id,
    site.id,
    recipient,
    record.id,
  );
  await legacy(h, existing, "failed");
  reply = () => Response.json({ error: "invalid_device" }, { status: 410 });
  assert.deepEqual(await push.send([existing]), { sent: 0, failed: 2 });
  const mixed = await page(h, admin, `${ledger(site)}?outcome=failed`);
  assert.equal(mixed.matched, 1);
  assert.equal(mixed.entries[0]?.failure, "invalid_device");
  assert.equal(mixed.entries[0]?.attempt_count, null);
});
