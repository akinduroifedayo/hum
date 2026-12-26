import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import http from "node:http";
import net, { type AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { createRecord, removeRecord, updateRecord, withActor } from "@hum/db";
import {
  type NotificationKind,
  parseAgentWithKey,
  parseNotificationPage,
  type Role,
} from "@hum/session";
import { emitEvent } from "../src/events.ts";
import { API_VERSION } from "../src/key-errors.ts";
import { dispatchEvents } from "../src/notifications.ts";
import { drainWebhooks, type WebhookQueue } from "../src/webhook-delivery.ts";
import { webhookPayload } from "../src/webhook-payload.ts";
import { createWebhookPoster } from "../src/webhook-send.ts";
import { createWebhookSetup } from "../src/webhook-setup.ts";
import {
  callHeaders,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// The queue, the payload and the sender together, as `index.ts` wires them
// (#1490; Webhook rules 2, 3 and 5, Event rules 1 and 3). The receiver runs on
// loopback, whatever address Hum chose, and what it got is what is checked.

const MINUTE = 60_000;
interface Got {
  path: string;
  id: string;
  raw: string;
}
let h: SyncHarness;
let status = 200;
const received: Got[] = [];
const receiver = http.createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  received.push({
    path: req.url ?? "",
    id: String(req.headers["webhook-id"]),
    raw,
  });
  res.writeHead(status).end();
});
const post = createWebhookPoster({
  resolve: async () => ["10.20.0.7"],
  connect: () =>
    net.connect({
      host: "127.0.0.1",
      port: (receiver.address() as AddressInfo).port,
    }),
});
before(async () => {
  h = await startSyncHarness();
  await new Promise<void>((done) => receiver.listen(0, "127.0.0.1", done));
});
after(async () => {
  receiver.close();
  await h?.close();
});

const as = <T>(fn: Parameters<typeof withActor<T>>[2]) =>
  withActor(h.appPool, h.admin, fn);

async function call(method: string, path: string, body?: object, key?: string) {
  const token = key ?? (await h.signIn(h.admin)).token;
  const res = await h.app.request(
    `http://hum.test${path}`,
    {
      method,
      headers: callHeaders(h.bearer(token)),
      ...(body && { body: JSON.stringify(body) }),
    },
    { incoming: { socket: { remoteAddress: "192.0.2.10" } } },
  );
  const text = await res.text();
  assert.ok(res.ok, `${method} ${path}: ${text}`);
  return text === "" ? null : JSON.parse(text);
}

/** One clock and one queue, over as many sites as a test adds. */
function live(io: Partial<WebhookQueue & { resendMs: number }> = {}) {
  let clock = Date.now();
  const delivery = {
    maySend: async () => true,
    send: post,
    webhookPayload,
    ...io,
  };
  const setup = createWebhookSetup({
    pool: h.appPool,
    statement: { stated: "self_host" },
    secretKey: randomBytes(32),
    now: () => new Date(clock),
    check: async () => ({ outcome: "ok", needs: "private_http" }),
    delivery,
  });
  return {
    setup,
    delivery,
    now: () => clock,
    advance: (ms: number) => {
      clock += ms;
    },
    async site(name = `Maple ${randomUUID()}`) {
      const { id } = await h.createSite(name, []);
      const allowed = await setup.changePrivateAddresses(h.admin, id, {
        intent: randomUUID(),
        private_addresses: "http",
        version: 0,
      });
      assert.ok("setting" in allowed);
      return id;
    },
    /** A webhook of its own path, so what it was sent can be told apart. */
    async hook(site: string, role: Role, events: NotificationKind[]) {
      const id = randomUUID();
      const made = await setup.create(h.admin, site, {
        intent: id,
        name: `Board ${id}`,
        address: `http://board.example.test/${id}`,
        events,
        account: { role },
      });
      assert.ok("webhook" in made, JSON.stringify(made));
      return {
        id,
        account: made.webhook.account.id,
        got: () => received.filter(({ path }) => path === `/${id}`),
        rows: async () => {
          const page = await setup.deliveries(h.admin, site, {
            webhook_id: id,
          });
          assert.ok("deliveries" in page);
          return page.deliveries;
        },
        view: async () => {
          const answer = await setup.detail(h.admin, site, id);
          assert.ok("webhook" in answer);
          return answer.webhook;
        },
      };
    },
  };
}

const setRoles = (person: string, site: string, roles: Role[]) =>
  as(async (tx) => {
    const { rows } = await tx.client.query<{ id: string }>(
      "SELECT id FROM site_member WHERE person_id=$1 AND site_id=$2 AND deleted_at IS NULL",
      [person, site],
    );
    const member = rows[0]?.id;
    if (!member)
      await createRecord(tx, "site_member", {
        site_id: site,
        person_id: person,
        roles,
      });
    else if (roles.length === 0) await removeRecord(tx, "site_member", member);
    else await updateRecord(tx, "site_member", member, { roles });
  });

const addAgent = async (name: string, sites: string[]) =>
  parseAgentWithKey(
    await call("POST", "/api/agents", {
      kind: "agent",
      name,
      acts_for_id: null,
      sites: sites.map((site_id) => ({ site_id, roles: ["Planner"] })),
      company_role: null,
    }),
  );

/** An equipment flag: a Planner handles it, a Viewer doesn't see it. */
async function flag(site: string, name = "Unlisted fan") {
  return as(async (tx) => {
    const place = await createRecord(tx, "location", {
      site_id: site,
      name: "Hall",
    });
    const made = await createRecord(tx, "equipment_flag", {
      site_id: site,
      location_id: place.id,
      name,
    });
    await emitEvent(tx, {
      kind: "equipment_flagged",
      siteId: site,
      recordId: made.id,
    });
    return made.id as string;
  });
}

const AGENT_KINDS: NotificationKind[] = [
  "agent_added",
  "agent_key_issued",
  "agent_key_revoked",
  "agent_read_only_on",
  "agent_grant_given",
  "agent_proposal_made",
];

test("an agent's events reach Admins' webhooks where it works, leave no trace elsewhere, and hold nothing of a key", async () => {
  const f = live();
  const farName = `Faraway ${randomBytes(6).toString("hex")}`;
  const [here, there, nowhere] = [
    await f.site(),
    await f.site(farName),
    await f.site(),
  ];
  const admin = await f.hook(here, "Admin", AGENT_KINDS);
  const far = await f.hook(there, "Admin", AGENT_KINDS);
  const silent = [
    await f.hook(here, "Manager", [
      "agent_added",
      "agent_key_issued",
      "agent_grant_given",
    ]),
    await f.hook(nowhere, "Admin", AGENT_KINDS),
  ];

  const added = await addAgent("Example copilot", [here, there]);
  const path = `/api/agents/${added.agent.id}`;
  const issued = parseAgentWithKey(await call("POST", `${path}/keys`));
  await call("POST", `${path}/keys/${added.key.id}/revoke`);
  await call("PUT", `${path}/grants`, {
    site_id: here,
    action: "planWorkOrders",
    on: true,
  });
  const pump = await as((tx) =>
    createRecord(tx, "location", { site_id: here, name: "Pump hall" }),
  );
  const asset = await as((tx) =>
    createRecord(tx, "asset", {
      site_id: here,
      name: "Feed pump",
      location_id: pump.id,
    }),
  );
  await call(
    "PATCH",
    `/api/assets/${asset.id}`,
    { model: "M-9", reason: "Nameplate says so" },
    issued.key.key,
  );
  await call("PUT", `${path}/read-only`, { on: true });
  while ((await f.setup.drain()) > 0);

  const types = (got: Got[]) => got.map(({ raw }) => JSON.parse(raw).type);
  assert.deepEqual(
    [...new Set(types(admin.got()))].sort(),
    [...AGENT_KINDS].sort(),
  );
  assert.deepEqual([...new Set(types(far.got()))].sort(), [
    "agent_added",
    "agent_key_issued",
    "agent_key_revoked",
    "agent_read_only_on",
  ]);
  for (const { got, rows } of silent) {
    assert.deepEqual(got(), []);
    assert.deepEqual(await rows(), [], "not even a skipped row");
  }
  const { rows: captured } = await h.pool.query(
    `SELECT 1 FROM webhook_event WHERE subscribed && $1::uuid[]`,
    [silent.map(({ id }) => id)],
  );
  assert.deepEqual(captured, []);

  for (const [got, other, name] of [
    [admin.got(), there, farName],
    [far.got(), here, null],
  ] as const)
    for (const { raw } of got) {
      assert.ok(!raw.includes(other), "another site's ID");
      if (name) assert.ok(!raw.includes(name), "another site's name");
      assert.doesNotMatch(raw, /last_four|key_hash/);
      for (const { key } of [added, issued]) {
        assert.ok(
          !raw.includes(createHash("sha256").update(key.key).digest("hex")),
        );
        assert.ok(!raw.includes(key.key.slice(0, -4)));
        for (let n = 5; n <= key.key.length; n++)
          assert.ok(!raw.includes(key.key.slice(-n)), `its last ${n}`);
        assert.ok(!raw.includes(`"${key.last_four}"`), "its last four");
      }
    }
});

test("an agent that leaves is not told of any more: before the event is read, or before a retry or a resend", async () => {
  const f = live();
  const [here, there] = [await f.site(), await f.site()];
  const hook = await f.hook(here, "Admin", ["agent_added"]);
  const gone = await addAgent("Example early leaver", [here, there]);
  await setRoles(gone.agent.id, here, []);
  await f.setup.drain();
  assert.deepEqual(hook.got(), []);
  assert.deepEqual(await hook.rows(), []);

  status = 503;
  const bot = await addAgent("Example late leaver", [here, there]);
  await f.setup.drain();
  assert.equal(hook.got().length, 1);
  await setRoles(bot.agent.id, here, []);
  status = 200;
  f.advance(MINUTE);
  await f.setup.drain();
  const [row] = await hook.rows();
  assert.deepEqual([row?.result, row?.skipped], ["skipped", "no_access"]);
  const again = await f.setup.resend(h.admin, here, {
    intent: randomUUID(),
    ids: [row?.id as string],
  });
  assert.ok("skipped" in again);
  assert.deepEqual(again.skipped, [row?.id]);
  assert.equal(hook.got().length, 1);
});

test("a record every site shares goes to each site's webhooks, and never to another organisation's", async () => {
  const f = live();
  const [here, there] = [await f.site(), await f.site()];
  const hooks = [
    await f.hook(here, "Viewer", ["part_created"]),
    await f.hook(there, "Viewer", ["part_created"]),
  ];
  const other = await as(async (tx) => {
    const company = await createRecord(tx, "organisation", {
      name: "Another invented company",
    });
    const site = await createRecord(tx, "site", {
      organisation_id: company.id,
      name: "Another invented plant",
      code: "ZZ1",
      time_zone: "America/Chicago",
      currency: "USD",
    });
    const account = await createRecord(tx, "person", {
      organisation_id: company.id,
      name: "Another feed",
      company_role: "Admin",
    });
    await createRecord(tx, "agent", {
      id: account.id,
      organisation_id: company.id,
      kind: "webhook",
    });
    const id = randomUUID();
    await createRecord(tx, "webhook", {
      id,
      site_id: site.id,
      name: "Another board",
      address: "http://board.example.test/other",
      address_host: "board.example.test",
      address_needs: "private_http",
      events: ["part_created", "agent_added"],
      account_id: account.id,
      last_intent: id,
    });
    return id;
  });
  await addAgent("Example agent", [here]);
  const name = `Seal ${randomUUID()}`;
  await as(async (tx) => {
    const { rows } = await tx.client.query<{ organisation_id: string }>(
      "SELECT organisation_id FROM site WHERE id=$1",
      [here],
    );
    const organisation_id = rows[0]?.organisation_id as string;
    const part = await createRecord(tx, "part", {
      organisation_id,
      site_id: null,
      name,
      stock_unit: "each",
    });
    await emitEvent(tx, {
      kind: "part_created",
      siteId: null,
      organisationId: organisation_id,
      recordId: part.id,
    });
  });
  while ((await f.setup.drain()) > 0);
  for (const hook of hooks) {
    assert.equal(hook.got().length, 1);
    const { data } = JSON.parse(hook.got()[0]?.raw ?? "");
    assert.equal(data.event.site_id, null);
    assert.equal(data.record.detail.part.name, name);
  }
  const { rowCount } = await h.pool.query(
    "SELECT FROM webhook_event WHERE $1 = ANY(subscribed)",
    [other],
  );
  assert.equal(rowCount, 0);
  // A kind of record nobody has placed yet is told to none.
  const { rows: unplaced } = await h.pool.query(
    "SELECT hum_webhook_hears($1,$2,NULL,'work_order',$3) AS hears",
    [here, hooks[0]?.account, randomUUID()],
  );
  assert.ok(!unplaced[0].hears);
});

test("the first event may be one that names no site, and an off webhook only logs it", async () => {
  const f = live();
  const site = await f.site();
  const hook = await f.hook(site, "Admin", ["agent_added"]);
  const { version } = await hook.view();
  const paused = await f.setup.changeState(
    h.admin,
    site,
    hook.id,
    { intent: randomUUID(), version },
    "pause",
  );
  assert.ok("webhook" in paused);
  // As a restore leaves it: no reader, and no marks of one.
  await h.pool.query("DELETE FROM hum_event_read WHERE reader='webhooks'");
  await h.pool.query("DELETE FROM hum_event_reader WHERE name='webhooks'");
  const reads = async () =>
    (
      await h.pool.query(
        `SELECT e.kind, r.read_at IS NOT NULL AS read FROM hum_event_read r
         JOIN hum_event e ON e.id=r.event_id WHERE r.reader='webhooks'
         ORDER BY e.kind`,
      )
    ).rows;
  await f.setup.drain();
  assert.deepEqual(await reads(), []);
  await addAgent("Example first agent", [site]);
  // Its first key comes after it, for a reader that is there by then.
  const marks = (read: boolean) => [
    { kind: "agent_added", read },
    { kind: "agent_key_issued", read },
  ];
  assert.deepEqual(await reads(), marks(false));
  await f.setup.drain();
  assert.deepEqual(await reads(), marks(true));
  assert.deepEqual(hook.got(), []);
  const [row] = await hook.rows();
  assert.deepEqual([row?.result, row?.skipped], ["skipped", "paused"]);
});

test("each try uses the role held now and builds the body again", async () => {
  const f = live();
  const site = await f.site();
  const hook = await f.hook(site, "Planner", ["equipment_flagged"]);
  status = 503;
  const record = await flag(site, "Unlisted fan");
  await f.setup.drain();
  await as((tx) =>
    updateRecord(tx, "equipment_flag", record, { name: "Roof fan" }),
  );
  f.advance(MINUTE);
  await f.setup.drain();
  const names = () =>
    hook.got().map(({ raw }) => JSON.parse(raw).data.record.detail.flag.name);
  assert.deepEqual(names(), ["Unlisted fan", "Roof fan"]);
  assert.equal(new Set(hook.got().map(({ id }) => id)).size, 1);

  // Lowered between two tries.
  await setRoles(hook.account, site, ["Viewer"]);
  status = 200;
  f.advance(4 * MINUTE);
  await f.setup.drain();
  assert.equal(hook.got().length, 2);
  const [row] = await hook.rows();
  assert.deepEqual([row?.result, row?.skipped], ["skipped", "no_access"]);
  const resend = async () => {
    const answer = await f.setup.resend(h.admin, site, {
      intent: randomUUID(),
      ids: [row?.id as string],
    });
    assert.ok("sent" in answer, JSON.stringify(answer));
    return answer.sent.length;
  };
  assert.equal(await resend(), 0);
  // All access taken away.
  await setRoles(hook.account, site, []);
  assert.equal(await resend(), 0);
  assert.equal(hook.got().length, 2);
  // Raised later: by hand it can go now, with the record as it is now.
  await setRoles(hook.account, site, ["Planner"]);
  assert.equal(await resend(), 1);
  assert.equal(names().at(-1), "Roof fan");
  const { rowCount } = await h.pool.query(
    "SELECT FROM information_schema.columns WHERE table_name IN ('webhook_delivery','webhook_try','webhook_event') AND data_type IN ('json','jsonb','bytea')",
  );
  assert.equal(rowCount, 0, "no table has a place to keep a body");
});

test("an asset an undone import kept is not told of: on a first try, a retry or a resend", async () => {
  const f = live();
  const site = await f.site();
  const hook = await f.hook(site, "Viewer", ["asset_created"]);
  const place = await as((tx) =>
    createRecord(tx, "location", { site_id: site, name: "Hall" }),
  );
  const made = async (name: string) =>
    (
      await as((tx) =>
        createRecord(tx, "asset", {
          site_id: site,
          name,
          location_id: place.id,
        }),
      )
    ).id as string;
  const undo = (id: string) =>
    as((tx) =>
      updateRecord(tx, "asset", id, { undone_at: new Date().toISOString() }),
    );
  await undo(await made("Gone before its first try"));
  status = 503;
  const later = await made("Gone before its retry");
  while ((await f.setup.drain()) > 0);
  assert.equal(hook.got().length, 1);
  await undo(later);
  status = 200;
  f.advance(MINUTE);
  while ((await f.setup.drain()) > 0);
  const rows = await hook.rows();
  assert.deepEqual(
    rows.map((row) => row.skipped),
    ["no_access", "no_access"],
  );
  const again = await f.setup.resend(h.admin, site, {
    intent: randomUUID(),
    ids: rows.map((row) => row.id),
  });
  assert.ok("skipped" in again);
  assert.equal(again.skipped.length, 2);
  assert.equal(hook.got().length, 1);
});

test("a reading a program saved goes out as its own, without its key, and its grant to Admins only", async () => {
  const f = live();
  const [here, there] = [await f.site(), await f.site()];
  const kinds: NotificationKind[] = [
    "meter_reading_recorded",
    "agent_grant_given",
  ];
  const admin = await f.hook(here, "Admin", kinds);
  const viewer = await f.hook(here, "Viewer", kinds);
  const far = await f.hook(there, "Admin", kinds);
  const { agent, key } = parseAgentWithKey(
    await call("POST", "/api/agents", {
      kind: "integration",
      name: "Example line reader",
      acts_for_id: null,
      sites: [{ site_id: here, roles: ["Technician"] }],
      company_role: null,
    }),
  );
  await call("PUT", `/api/agents/${agent.id}/grants`, {
    site_id: here,
    action: "recordMeterReading",
    on: true,
  });
  const meter = await as(async (tx) => {
    const place = await createRecord(tx, "location", {
      site_id: here,
      name: "Hall",
    });
    const asset = await createRecord(tx, "asset", {
      site_id: here,
      name: "Stamping press",
      location_id: place.id,
    });
    return createRecord(tx, "meter", {
      site_id: here,
      asset_id: asset.id,
      name: "Strokes",
      kind: "counter",
      unit: "strokes",
      flag_multiple: 3,
    });
  });
  await call(
    "POST",
    `/api/sites/${here}/meters/${meter.id}/readings`,
    {
      value: 12,
      recorded_at: new Date(Date.now() - MINUTE).toISOString(),
      reason: "Read from the line controller",
    },
    key.key,
  );
  while ((await f.setup.drain()) > 0);
  const bodies = (got: Got[]) => got.map(({ raw }) => JSON.parse(raw));
  assert.deepEqual(
    bodies(admin.got())
      .map(({ type }) => type)
      .sort(),
    [...kinds].sort(),
  );
  assert.deepEqual(far.got(), []);
  assert.deepEqual(await far.rows(), []);
  const [reading, ...more] = bodies(viewer.got());
  assert.deepEqual(more, []);
  assert.deepEqual(
    [
      reading.type,
      reading.data.event.source,
      reading.data.event.actor.id,
      reading.data.record.detail.reading.source,
    ],
    ["meter_reading_recorded", "integration", agent.id, "api"],
  );
  for (const { raw } of [...admin.got(), ...viewer.got()])
    for (let n = 5; n <= key.key.length; n++)
      assert.ok(!raw.includes(key.key.slice(-n)), `its last ${n}`);
  assert.ok(viewer.got().every(({ raw }) => !raw.includes(key.id)));
});

test("a payload Hum can't build waits longer each time, blames no receiver, and holds nothing up", async (t) => {
  const said: unknown[][] = [];
  t.mock.method(console, "error", (...args: unknown[]) => said.push(args));
  const canary = randomBytes(12).toString("hex");
  let broken: "throws" | "hangs" | null = "throws";
  let builds = 0;
  let bad = "";
  const f = live({
    buildMs: 40,
    webhookPayload: async (...args) => {
      const [, { event }] = args;
      if (event.record_id !== bad || !broken) return webhookPayload(...args);
      builds++;
      if (broken === "throws") throw new TypeError(`no such ${canary}`);
      await delay(200);
      return webhookPayload(...args);
    },
  });
  const site = await f.site();
  const [hook, other] = [
    await f.hook(site, "Planner", ["equipment_flagged"]),
    await f.hook(site, "Planner", ["equipment_flagged"]),
  ];
  // The first to be tried, so it would stand in the way of the rest.
  bad = await flag(site, canary);
  await f.setup.drain();
  await flag(site, "Second");
  await f.setup.drain();
  await f.setup.drain();
  for (const { got } of [hook, other])
    assert.deepEqual(
      got().map(({ raw }) => JSON.parse(raw).data.record.detail.flag.name),
      ["Second"],
    );
  assert.equal(builds, 2, "not again at once");

  const { rows } = await h.pool.query<{ id: string }>(
    `SELECT d.id FROM webhook_delivery d JOIN hum_event e ON e.id=d.event_id
     WHERE e.record_id=$1`,
    [bad],
  );
  const ids = rows.map(({ id }) => id);
  assert.equal(said.length, 2);
  for (const args of said) {
    assert.ok(!JSON.stringify(args).includes(canary));
    assert.match(String(args[0]), /could not build/);
    assert.ok(ids.includes(String(args[1])));
    assert.equal(args[2], "TypeError");
  }

  // For days: each wait is longer, up to 6 hours, and it never counts.
  broken = "hangs";
  const waits: number[] = [];
  for (let i = 0; i < 14; i++) {
    const row = (await hook.rows()).find(({ record_id }) => record_id === bad);
    assert.deepEqual([row?.result, row?.attempts], ["retry", 0]);
    const wait = Date.parse(row?.next_try ?? "") - f.now();
    waits.push(Math.round(wait / MINUTE));
    f.advance(wait);
    await f.setup.drain();
  }
  assert.deepEqual(
    waits,
    [1, 1, 2, 4, 8, 16, 32, 64, 128, 256, 360, 360, 360, 360],
  );
  assert.match(String(said.at(-1)?.[2]), /TimeoutError/);
  assert.equal((await hook.view()).off, null);
  assert.equal(hook.got().length, 1, "a build that came too late isn't sent");

  // By hand it says that it wasn't sent, and keeps its place in the schedule.
  const id = (await hook.rows()).find(({ record_id }) => record_id === bad)
    ?.id as string;
  assert.deepEqual(
    await f.setup.resend(h.admin, site, { intent: randomUUID(), ids: [id] }),
    { sent: [], skipped: [], unreached: [id], replayed: false },
  );
  broken = null;
  f.advance(6 * 60 * MINUTE);
  await f.setup.drain();
  assert.equal(hook.got().length, 2);
  assert.equal(hook.got()[1]?.id, id);
});

test("a resend answers in time and names what it didn't get to", async () => {
  const f = live({ resendMs: 250 });
  const site = await f.site();
  const hook = await f.hook(site, "Planner", ["equipment_flagged"]);
  for (let i = 0; i < 6; i++) await flag(site);
  while ((await f.setup.drain()) > 0);
  const ids = (await hook.rows()).map(({ id }) => id);
  f.delivery.send = async (request) => {
    await delay(100);
    return post(request);
  };
  const intent = randomUUID();
  const answer = await f.setup.resend(h.admin, site, { intent, ids });
  assert.ok("sent" in answer && answer.unreached, JSON.stringify(answer));
  assert.ok(answer.sent.length > 0 && answer.unreached.length > 0);
  assert.deepEqual([...answer.sent, ...answer.unreached], ids);
  const sent = hook.got().slice(6);
  assert.deepEqual(
    sent.map(({ id }) => id),
    answer.sent,
  );
  assert.deepEqual(await f.setup.resend(h.admin, site, { intent, ids }), {
    ...answer,
    replayed: true,
  });
});

test("nothing is sent without room for it in the lease", async () => {
  const f = live();
  const site = await f.site();
  const hook = await f.hook(site, "Planner", ["equipment_flagged"]);
  await flag(site);
  let late = 0;
  // The database answers the renewal only after most of the lease has gone.
  const slow = new Proxy(h.appPool, {
    get(pool, name) {
      if (name !== "query") return Reflect.get(pool, name, pool);
      return async (sql: string, values: unknown[]) => {
        const answer = await pool.query(sql, values);
        if (/SET claimed_until=/.test(sql)) late += 50_000;
        return answer;
      };
    },
  });
  const queue: WebhookQueue = {
    ...f.delivery,
    pool: slow,
    setup: f.setup,
    now: () => new Date(Date.now() + late),
  };
  await drainWebhooks(queue);
  assert.equal(hook.got().length, 0);
  late = 0;
  await drainWebhooks({ ...queue, pool: h.appPool });
  assert.equal(hook.got().length, 1);
});

test("an event too large to send fails once and doesn't switch the webhook off", async () => {
  const f = live();
  const site = await f.site();
  const hook = await f.hook(site, "Planner", ["equipment_flagged"]);
  f.delivery.webhookPayload = async () =>
    ({ filler: "x".repeat(300_000) }) as never;
  await flag(site);
  await f.setup.drain();
  const [row] = await hook.rows();
  assert.deepEqual(
    [row?.result, row?.refusal, row?.attempts, row?.next_try],
    ["failed", "too_large", 1, null],
  );
  assert.equal((await hook.view()).off, null);
});

test("a test event has the envelope a real one has", async () => {
  const f = live();
  const site = await f.site();
  const hook = await f.hook(site, "Planner", ["equipment_flagged"]);
  const { version } = await hook.view();
  await f.setup.test(h.admin, site, hook.id, { intent: randomUUID(), version });
  await flag(site);
  await f.setup.drain();
  const [tested, real] = hook
    .got()
    .map(({ id, raw }) => ({ id, body: JSON.parse(raw) }));
  assert.ok(tested && real);
  assert.deepEqual(Object.keys(tested.body), Object.keys(real.body));
  for (const { id, body } of [tested, real]) {
    assert.equal(body.id, id, "the ID in the header");
    assert.equal(body.version, API_VERSION);
    assert.equal(new Date(body.timestamp).toISOString(), body.timestamp);
  }
  assert.equal(tested.body.type, "test");
  assert.deepEqual(tested.body.data, {});
});

test("each try of a program's comment follows its words, its work order and its account's role as they are then", async () => {
  const f = live();
  const site = await f.site();
  const kinds: NotificationKind[] = [
    "work_commented",
    "mentioned",
    "agent_proposal_made",
  ];
  const [viewer, manager, lowered] = [
    await f.hook(site, "Viewer", kinds),
    await f.hook(site, "Manager", kinds),
    await f.hook(site, "Manager", kinds),
  ];
  const { agent, key } = parseAgentWithKey(
    await call("POST", "/api/agents", {
      kind: "agent",
      name: "Example note taker",
      acts_for_id: null,
      sites: [{ site_id: site, roles: ["Technician"] }],
      company_role: null,
    }),
  );
  const grant = (on: boolean) =>
    call("PUT", `/api/agents/${agent.id}/grants`, {
      site_id: site,
      action: "commentOnWorkOrders",
      on,
    });
  const reader = await h.person("Lena Sample");
  await setRoles(reader, site, ["Technician"]);
  const order = await as(async (tx) => {
    const place = await createRecord(tx, "location", {
      site_id: site,
      name: "Hall",
    });
    const made = await createRecord(tx, "work_order", {
      site_id: site,
      location_id: place.id,
      title: "Belt slips",
      work_type: "corrective",
      urgency: "normal",
      priority: 3,
      target_from: new Date(),
      finish_by: new Date(),
    });
    return made.id as string;
  });
  const path = `/api/work-orders/${order}/comments`;
  const [first, second, proposed] = [
    "@Lena Sample first words",
    "@Lena Sample second words",
    "Proposed words",
  ] as const;
  const write = (method: string, to: string, body: string) =>
    call(
      method,
      to,
      {
        body,
        mentions: body.startsWith("@")
          ? [{ kind: "person", id: reader, label: "Lena Sample", at: 0 }]
          : [],
        reason: "The run log shows it",
      },
      key.key,
    );
  await grant(true);
  const { written } = await write("POST", path, first);
  const comment = written.comment.id as string;
  await grant(false);
  await write("POST", path, proposed);

  status = 503;
  const drained = async () => {
    while ((await f.setup.drain()) > 0);
  };
  /** Which of the words the newest body of each event holds. */
  const told = ({ got }: typeof viewer) =>
    Object.fromEntries(
      kinds.map((kind) => {
        const raw = got()
          .filter((one) => JSON.parse(one.raw).type === kind)
          .at(-1)?.raw;
        return [
          kind,
          raw &&
            [first, second, proposed].filter((words) => raw.includes(words)),
        ];
      }),
    );
  await drained();
  const posted = { work_commented: [first], mentioned: [first] };
  assert.deepEqual(told(viewer), { ...posted, agent_proposal_made: undefined });
  assert.deepEqual(told(manager), {
    ...posted,
    agent_proposal_made: [proposed],
  });

  // Edited before the second try, and one account lowered.
  await grant(true);
  await write("PATCH", `${path}/${comment}`, second);
  await setRoles(lowered.account, site, ["Viewer"]);
  f.advance(MINUTE);
  await drained();
  const none = { work_commented: [], mentioned: [] };
  assert.deepEqual(told(viewer), { ...none, agent_proposal_made: undefined });
  assert.deepEqual(told(manager), {
    ...posted,
    agent_proposal_made: [proposed],
  });
  const skipped = async (hook: typeof viewer) =>
    (await hook.rows())
      .filter((row) => row.result === "skipped")
      .map((row) => [row.event, row.skipped]);
  assert.deepEqual(told(lowered), {
    ...none,
    agent_proposal_made: [proposed], // From the first try, when it could.
  });
  assert.deepEqual(await skipped(lowered), [
    ["agent_proposal_made", "no_access"],
  ]);

  // Withdrawn, and its role given back: by hand, each goes as it reads now.
  await call("POST", `${path}/${comment}/withdraw`, undefined, key.key);
  await setRoles(lowered.account, site, ["Manager"]);
  status = 200;
  f.advance(4 * MINUTE);
  await drained();
  const resend = async (hook: typeof viewer) => {
    const answer = await f.setup.resend(h.admin, site, {
      intent: randomUUID(),
      ids: (await hook.rows()).map((row) => row.id),
    });
    assert.ok("sent" in answer, JSON.stringify(answer));
    return answer;
  };
  const again = await resend(lowered);
  assert.equal(again.skipped.length, 0);
  assert.deepEqual(told(lowered), {
    ...posted,
    agent_proposal_made: [proposed],
  });
  await resend(viewer);
  assert.deepEqual(told(viewer), { ...none, agent_proposal_made: undefined });
  for (const { raw } of [viewer, manager, lowered].flatMap((o) => o.got())) {
    assert.ok(!raw.includes(key.key.slice(-8)) && !raw.includes(key.id));
    const { event } = JSON.parse(raw).data;
    assert.deepEqual(event.actor, {
      type: "agent",
      id: agent.id,
      name: "Example note taker",
      role: "Technician",
    });
  }

  // Gone before a first try, a retry and a resend.
  status = 503;
  await write("POST", path, "Third words");
  await drained();
  await write("POST", path, "Fourth words");
  const sent = manager.got().length;
  const client = await h.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL session_replication_role = replica");
    await client.query(
      "UPDATE work_order SET deleted_at = now() WHERE id = $1",
      [order],
    );
    await client.query("COMMIT");
  } finally {
    client.release();
  }
  status = 200;
  f.advance(MINUTE);
  await drained();
  const last = await resend(manager);
  assert.deepEqual(last.sent, []);
  assert.equal(last.skipped.length, (await manager.rows()).length);
  assert.equal(manager.got().length, sent);
});

test("one inbox holds a program's mention and comment, a person's comment and a switched-off webhook, each as its own", async () => {
  const f = live({ send: async () => ({ outcome: "no_answer" }) });
  const site = await f.site();
  const personAt = async (name: string, ...roles: Role[]) => {
    const id = await h.person(name);
    await setRoles(id, site, roles);
    return { id, token: (await h.signIn(id)).token };
  };
  const technician = await personAt("Tess Sample", "Technician");
  const planner = await personAt("Priya Sample", "Planner");
  const reader = await personAt("Dana Sample", "Technician", "Admin");
  const { agent, key } = parseAgentWithKey(
    await call("POST", "/api/agents", {
      kind: "integration",
      name: "Line Watch",
      acts_for_id: null,
      sites: [{ site_id: site, roles: ["Technician"] }],
      company_role: null,
    }),
  );
  await call("PUT", `/api/agents/${agent.id}/grants`, {
    site_id: site,
    action: "commentOnWorkOrders",
    on: true,
  });
  const place = await as((tx) =>
    createRecord(tx, "location", { site_id: site, name: "Hall" }),
  );
  /** Work the reader leads, so each comment on it reaches them. */
  const order = async (title: string): Promise<string> => {
    const { work_order } = await call(
      "POST",
      `/api/sites/${site}/work-orders`,
      {
        asset_id: null,
        location_id: place.id,
        title,
        work_type: "corrective",
        urgency: "normal",
      },
      planner.token,
    );
    await as((tx) =>
      updateRecord(tx, "work_order", work_order.id, { lead_id: reader.id }),
    );
    return work_order.id;
  };
  const [mentioned, commented, answered] = [
    await order("Guard sensor trips"),
    await order("Belt slips"),
    await order("Oil on the floor"),
  ];
  const reason = "Third trip in the run log";
  await call(
    "POST",
    `/api/work-orders/${mentioned}/comments`,
    {
      body: "@Dana Sample it tripped again",
      mentions: [
        { kind: "person", id: reader.id, label: "Dana Sample", at: 0 },
      ],
      reason,
    },
    key.key,
  );
  await call(
    "POST",
    `/api/work-orders/${commented}/comments`,
    { body: "It slipped at 60 Hz", mentions: [], reason },
    key.key,
  );
  await call(
    "POST",
    "/api/comments",
    {
      id: randomUUID(),
      table: "work_order",
      record: answered,
      body: "Wiped up",
      mentions: [],
    },
    technician.token,
  );
  const hook = await f.hook(site, "Planner", ["equipment_flagged"]);
  await flag(site);
  for (let i = 0; i < 12; i++) {
    await f.setup.drain();
    f.advance(2 * 24 * 60 * MINUTE);
  }
  assert.equal((await hook.view()).off?.reason, "failures");
  await dispatchEvents(h.appPool, { now: () => new Date(f.now()) });

  const { notifications } = parseNotificationPage(
    await call(
      "GET",
      `/api/notifications?site=${site}`,
      undefined,
      reader.token,
    ),
  );
  const program = { name: "Line Watch", kind: "integration" };
  const line = { name: "Integration Line Watch", role: "Technician", program };
  const tess = { name: "Tess Sample", role: "Technician" };
  const off = (await hook.view()).off?.since;
  for (const [record, kind, title, actor] of [
    [mentioned, "mentioned", "Guard sensor trips", line],
    [commented, "work_commented", "Belt slips", line],
    [answered, "work_commented", "Oil on the floor", tess],
    [hook.id, "webhook_switched_off", `Board ${hook.id}`, null],
  ] as const) {
    const [row, ...more] = notifications.filter((n) => n.record_id === record);
    assert.ok(row && more.length === 0, title);
    assert.deepEqual([row.kind, row.title, row.actor], [kind, title, actor]);
    const { rows } = await h.pool.query<{ at: Date }>(
      "SELECT created_at AS at FROM hum_event WHERE kind = $1 AND record_id = $2",
      [kind, record],
    );
    assert.equal(
      row.at,
      off && record === hook.id ? off : rows[0]?.at.toISOString(),
    );
  }
});
