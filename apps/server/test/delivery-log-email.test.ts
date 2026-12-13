import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createRecord, withActor } from "@hum/db";
import type {
  DeliveryLogPage,
  EmailDeliveryEntry,
  PushDeliveryEntry,
} from "../src/delivery-log.ts";
import { startSyncHarness } from "./sync-harness.ts";

test("the mixed ledger scopes recipients and counts, and pages through equal send keys", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const personId = await h.person("Ledger Person");
  const adminId = await h.person("Local Ledger Admin");
  const site = await h.createSite("Ledger site", [adminId], ["Admin"]);
  const other = await h.createSite("Other site", [adminId], ["Viewer"]);
  const token = (await h.signIn(adminId)).token;
  const base = `/api/sites/${site.id}/delivery-log`;
  async function get<
    Body = DeliveryLogPage<PushDeliveryEntry | EmailDeliveryEntry>,
  >(path: string, status = 200): Promise<Body> {
    const res = await h.app.request(`http://hum.test${path}`, {
      headers: h.bearer(token),
    });
    assert.equal(res.status, status, await res.clone().text());
    return (await res.json()) as Body;
  }

  const {
    rows: [clock],
  } = await h.pool.query<{ at: string }>(
    `SELECT to_char(now() AT TIME ZONE 'UTC' - interval '1 hour',
       'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS at`,
  );
  assert.ok(clock);
  const id = randomUUID();
  const assetId = randomUUID();
  const deviceId = randomUUID();
  await h.pool.query(
    `INSERT INTO notification (id, organisation_id, site_id, person_id, kind,
       record_table, record_id, first_event_at, last_event_at)
     VALUES ($1, $2, $3, $4, 'mentioned', 'asset', $5, $6, $6)`,
    [id, site.organisation_id, site.id, personId, assetId, clock.at],
  );
  const phoneSession = await h.signIn(personId, deviceId);
  const registered = await h.app.request("http://hum.test/api/push/device", {
    method: "POST",
    headers: {
      ...h.bearer(phoneSession.token),
      "content-type": "application/json",
    },
    body: JSON.stringify({
      platform: "ios",
      token: "delivery-log-test-phone-token",
    }),
  });
  assert.equal(registered.status, 200, await registered.clone().text());
  await h.pool.query(
    `INSERT INTO push_wake (notification_id, push_device_id, person_id, sealed, outcome, created_at)
     SELECT $1, id, $2, false, 'sent', $3 FROM push_device WHERE person_id = $2`,
    [id, personId, clock.at],
  );
  await h.pool.query(
    `INSERT INTO mail_delivery (id, site_id, created_at, event, recipient_person_id,
       recipient_address, outcome, attempt_count, last_attempt_at)
     VALUES
       ($1, $2, $4, 'password_reset', $5, 'Same@Example.test', 'delivered', 1, $4),
       ($6, $2, $4::timestamptz - interval '1 microsecond', 'request_decided', NULL,
          'Same@Example.test', 'delivered', 1, $4),
       ($7, $3, $4, 'requester_message', NULL, 'Other@Example.test', 'delivered', 1, $4),
       ($8, $2, $4::timestamptz - interval '91 days', 'invite', NULL,
          'Expired@Example.test', 'delivered', 1, $4),
       ($9, $2, $4, 'invite', NULL, 'Queued@Example.test', NULL, 0, NULL)`,
    [
      id,
      site.id,
      other.id,
      clock.at,
      personId,
      randomUUID(),
      randomUUID(),
      randomUUID(),
      randomUUID(),
    ],
  );

  const page = await get(`${base}?limit=1`);
  assert.equal(page.total, 3);
  assert.equal(page.matched, 3);
  assert.equal(page.email_available, true);
  assert.equal(page.entries[0]?.channel, "push");
  assert.ok(page.next);
  for (const cursor of [page.next, `${page.entries[0]?.created_at}_${id}`]) {
    const next = await get(
      `${base}?limit=1&before=${encodeURIComponent(cursor)}`,
    );
    assert.equal(next.entries[0]?.channel, "email");
    assert.equal(next.entries[0]?.id, id);
    assert.equal(next.entries[0]?.event, "password_reset");
    assert.equal(next.entries[0]?.record, null);
    assert.equal(next.matched, 3);
    assert.ok(next.next);
    const last = await get(
      `${base}?limit=1&before=${encodeURIComponent(next.next)}`,
    );
    assert.equal(last.entries[0]?.event, "request_decided");
    assert.equal(last.next, null);
  }

  const internal = await get(`${base}?person_id=${personId}`);
  assert.equal(internal.matched, 2);
  const external = await get(`${base}?recipient=outside`);
  assert.equal(external.matched, 1);
  assert.deepEqual(external.entries[0]?.recipient, {
    id: null,
    name: null,
    address: null,
  });
  await get(`${base}?recipient=same@example.test`, 400);
  const all = await get(`${base}?channel=email`);
  const known = all.entries.find(
    (e): e is EmailDeliveryEntry => e.channel === "email" && !!e.recipient.id,
  );
  assert.equal(known?.recipient.address, "Same@Example.test");
  const email = await get(`${base}?channel=email&outcome=delivered`);
  assert.equal(email.total, 3);
  assert.equal(email.matched, 2);

  type Choices = {
    recipients: (
      | { id: string; name: string; address?: string }
      | { outside: true }
    )[];
  };
  const searched = await get<Choices>(`${base}/recipients?q=example.test`);
  assert.equal(searched.recipients.length, 1);
  assert.deepEqual(searched.recipients[0], {
    id: personId,
    name: "Ledger Person",
    address: "Same@Example.test",
  });
  const picker = await get<Choices>(`${base}/recipients`);
  assert.deepEqual(picker.recipients.at(-1), { outside: true });
  assert.doesNotMatch(JSON.stringify(picker), /Other@|Expired@|Queued@/);
  await get(
    `/api/sites/${other.id}/delivery-log/recipients?q=example.test`,
    403,
  );
});

test("the ledger only links a request for an Admin who can open request triage", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const admin = await h.person("Admin");
  const planner = await h.person("Admin with Planner access");
  const site = await h.createSite("Request site", [admin], ["Admin"]);
  const requestId = randomUUID();
  await withActor(h.pool, h.admin, async (tx) => {
    await createRecord(tx, "site_member", {
      site_id: site.id,
      person_id: planner,
      roles: ["Admin", "Planner"],
    });
    const location = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Packing hall",
    });
    await createRecord(tx, "request", {
      id: requestId,
      site_id: site.id,
      location_id: location.id,
      description: "Test request",
      token_hash: "a".repeat(64),
      device_hash: "b".repeat(64),
      ip_hash: "c".repeat(64),
    });
    await tx.client.query(
      `INSERT INTO mail_delivery (id, site_id, event, recipient_address, record_table, record_id, outcome)
       VALUES ($1, $2, 'request_decided', 'outside@example.test', 'request', $3, 'not_sent')`,
      [randomUUID(), site.id, requestId],
    );
  });

  for (const [person, target] of [
    [admin, null],
    [planner, { kind: "request", id: requestId }],
  ] as const) {
    const { token } = await h.signIn(person);
    const response = await h.app.request(
      `http://hum.test/api/sites/${site.id}/delivery-log`,
      {
        headers: h.bearer(token),
      },
    );
    assert.equal(response.status, 200, await response.clone().text());
    const log = (await response.json()) as DeliveryLogPage<EmailDeliveryEntry>;
    assert.equal(log.entries[0]?.recipient.address, null);
    assert.deepEqual(log.entries[0]?.record, {
      kind: "request",
      code: null,
      title: "Packing hall",
      target,
    });
  }
});
