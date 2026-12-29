import assert from "node:assert/strict";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import net, { type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, type TestContext, test } from "node:test";
import { createRecord, withActor } from "@hum/db";
import { type FullExportPage, parseAgentWithKey } from "@hum/session";
import { Uint8ArrayReader, Uint8ArrayWriter, ZipReader } from "@zip.js/zip.js";
import type pg from "pg";
import { createAuditService } from "../src/audit.ts";
import { runAutomationRules } from "../src/automation-engine.ts";
import { createAutomationRulesService } from "../src/automation-rules.ts";
import { emitEvent } from "../src/events.ts";
import { createFullExports } from "../src/full-exports.ts";
import { hashPassword } from "../src/passwords.ts";
import { loadRestore } from "../src/restore-load.ts";
import { checkRestore } from "../src/restore-reader.ts";
import { restoredList } from "../src/restored-list.ts";
import type { WebhookQueue } from "../src/webhook-delivery.ts";
import { webhookPayload } from "../src/webhook-payload.ts";
import {
  createWebhookPoster,
  createWebhookSaveCheck,
} from "../src/webhook-send.ts";
import { createWebhookSetup } from "../src/webhook-setup.ts";
import { startWebhookWorker } from "../src/webhook-worker.ts";
import { insertWorkOrder } from "../src/work-orders.ts";
import { automationPlant } from "./automation-plant.ts";
import { automationSteps } from "./automation-steps.ts";
import { restoreDatabase } from "./restore-db.ts";
import { limits, server } from "./restore-fixture.ts";
import {
  callHeaders,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// A webhook in a full export, and after a restore of it (#1490, #1499;
// Webhook rules 6 to 9; Import, export and restore rules 29 and 31). The
// receiver runs on loopback, whatever address Hum chose.

type Payload = WebhookQueue["webhookPayload"];
const DAY = 24 * 60 * 60_000;
let h: SyncHarness;
const canary = (what: string) => `${what}${randomBytes(9).toString("hex")}`;
const answerCanary = canary("answer");
const received: { headers: http.IncomingHttpHeaders; body: string }[] = [];
let status = 503;
/** Keeps each answer back while it is set, as a slow receiver does. */
let held: Promise<void> | null = null;
const receiver = http.createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  received.push({ headers: req.headers, body });
  await held;
  res.writeHead(status, { "x-note": answerCanary }).end(answerCanary);
});
const loopback = {
  resolve: async () => ["10.20.0.7"],
  connect: () =>
    net.connect({
      host: "127.0.0.1",
      port: (receiver.address() as AddressInfo).port,
    }),
};
before(async () => {
  h = await startSyncHarness();
  await new Promise<void>((done) => receiver.listen(0, "127.0.0.1", done));
});
after(async () => {
  receiver.close();
  await h?.close();
});

function setupOn(
  pool: pg.Pool,
  clock: { ms: number },
  payload: Payload = async (_, { event }) => ({ type: event.kind }),
) {
  return createWebhookSetup({
    pool,
    statement: { stated: "self_host" },
    secretKey: randomBytes(32),
    now: () => new Date(clock.ms),
    check: createWebhookSaveCheck(loopback),
    delivery: {
      maySend: async () => true,
      send: createWebhookPoster(loopback),
      webhookPayload: payload,
    },
  });
}
const settings = (name: string, address: string) => ({
  name,
  address,
  events: ["work_reopened"],
  account: { role: "Planner" },
});
const raise = (pool: pg.Pool, admin: string, siteId: string) =>
  withActor(pool, admin, (tx) =>
    emitEvent(tx, { siteId, kind: "work_reopened", recordId: randomUUID() }),
  );

interface Made {
  raw: Buffer;
  files: Map<string, Buffer>;
}
/** A real package from the app's own route, unpacked in memory. */
async function exported(): Promise<Made> {
  const headers = {
    ...h.bearer((await h.signIn(h.admin)).token),
    "content-type": "application/json",
  };
  const url = "http://hum.test/api/full-exports";
  const latest = async () => {
    const page = await h.app.request(url, { headers });
    return ((await page.json()) as FullExportPage).latest;
  };
  const body = JSON.stringify({
    site_id: null,
    after: (await latest())?.id ?? null,
  });
  const begun = await h.app.request(url, { method: "POST", headers, body });
  assert.equal(begun.status, 202, await begun.clone().text());
  await h.fullExports.idle();
  const ready = await latest();
  assert.equal(ready?.state, "ready");
  const file = await h.app.request(`${url}/${ready.id}/file`, { headers });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const files = new Map<string, Buffer>();
  const zip = new ZipReader(new Uint8ArrayReader(bytes), {
    useWebWorkers: false,
  });
  for (const entry of await zip.getEntries())
    if (!entry.directory)
      files.set(
        entry.filename,
        Buffer.from(await entry.getData(new Uint8ArrayWriter())),
      );
  await zip.close();
  return { raw: Buffer.from(bytes), files };
}

test("a package and the audit trail hold nothing of an address, a secret or an answer", async () => {
  const site = (await h.createSite(`Maple ${randomUUID()}`, [])).id;
  const clock = { ms: Date.now() };
  const setup = setupOn(h.appPool, clock);
  assert.ok(
    "setting" in
      (await setup.changePrivateAddresses(h.admin, site, {
        intent: randomUUID(),
        private_addresses: "http",
        version: 0,
      })),
  );
  const parts = Object.fromEntries(
    ["path", "query", "host", "newpath", "newquery", "newhost", "conflict"].map(
      (what) => [what, canary(what)],
    ),
  ) as Record<string, string>;
  const id = randomUUID();
  const made = await setup.create(h.admin, site, {
    intent: id,
    ...settings(
      "Line board",
      `http://${parts.host}.example.test/${parts.path}?key=${parts.query}`,
    ),
  });
  assert.ok("secret" in made && made.secret, JSON.stringify(made));
  const privateAddress = "10.213.117.94";
  const inside = await setup.create(h.admin, site, {
    intent: randomUUID(),
    ...settings("Oven", `http://${privateAddress}/in`),
  });
  assert.ok("webhook" in inside);

  // Every kind of history there is: tries, a switch-off with its notices, a
  // test, a new secret, a changed address and a removal.
  await raise(h.appPool, h.admin, site);
  for (let i = 0; i < 11; i++) {
    await setup.drain();
    clock.ms += 2 * DAY;
  }
  const view = async () => {
    const answer = await setup.detail(h.admin, site, id);
    assert.ok("webhook" in answer);
    return answer.webhook;
  };
  assert.equal((await view()).off?.reason, "failures");
  const by = async () => ({
    intent: randomUUID(),
    version: (await view()).version,
  });
  await setup.test(h.admin, site, id, await by());
  await setup.changeState(h.admin, site, id, await by(), "resume");
  const rotated = await setup.rotateSecret(h.admin, site, id, await by());
  assert.ok("secret" in rotated && rotated.secret, JSON.stringify(rotated));
  const address = `http://${parts.newhost}.example.test/${parts.newpath}?key=${parts.newquery}`;
  const edited = await setup.edit(h.admin, site, id, {
    ...(await by()),
    ...settings("Line board", address),
  });
  assert.ok("webhook" in edited, JSON.stringify(edited));
  await setup.remove(h.admin, site, inside.webhook.id, {
    intent: randomUUID(),
  });
  // Nothing syncs a webhook today. A copy in the sync history is hidden all the same.
  const copy = { address, address_host: `${parts.conflict}.example.test` };
  await withActor(h.appPool, h.admin, (tx) =>
    tx.client.query(
      `INSERT INTO sync_change(change_id,site_id,device_id,person_id,table_name,record_id,outcome,response,payload)
       VALUES ($1,$2,'phone',$3,'webhook',$4,'applied',$5,$5)`,
      [randomUUID(), site, h.admin, id, copy],
    ),
  );

  const { rows: sealed } = await h.pool.query<{ secret_ciphertext: string }>(
    "SELECT secret_ciphertext FROM webhook_secret WHERE webhook_id=$1 AND secret_ciphertext IS NOT NULL",
    [id],
  );
  assert.equal(sealed.length, 2, "the current secret and the one it replaced");
  const signatures = received.flatMap(({ headers }) =>
    String(headers["webhook-signature"])
      .split(" ")
      .map((one) => one.slice("v1,".length)),
  );
  assert.ok(signatures.length > 10);
  const hidden: Record<string, string> = {
    ...parts,
    privateAddress,
    answer: answerCanary,
    secret: made.secret.slice("whsec_".length),
    newSecret: rotated.secret.slice("whsec_".length),
    sealed: sealed[0]?.secret_ciphertext ?? "",
    oldSealed: sealed[1]?.secret_ciphertext ?? "",
    signature: signatures[0] ?? "",
    lastSignature: signatures.at(-1) ?? "",
  };

  const { raw, files } = await exported();
  assert.ok(files.size > 100);
  const find = (text: string) => {
    assert.ok(text.length > 11);
    const forms = [
      text,
      JSON.stringify(text).slice(1, -1),
      encodeURIComponent(text),
      Buffer.from(text).toString("base64").slice(0, -4),
      Buffer.from(text).toString("hex"),
    ];
    return [["package", raw] as const, ...files].flatMap(([name, bytes]) =>
      forms.some((form) => bytes.includes(form)) ? [name] : [],
    );
  };
  for (const [what, text] of Object.entries(hidden))
    assert.deepEqual(find(text), [], what);
  assert.ok(
    find(id).includes("records/webhook.jsonl"),
    "the scan finds what is there",
  );
  const about = JSON.parse(files.get("about.json")?.toString() ?? "");
  assert.deepEqual(Object.keys(about.records.webhook.withheld).sort(), [
    "address",
    "address_host",
  ]);

  // The audit trail page reads these rows as they are.
  for (const [what, text] of Object.entries(hidden)) {
    const { rowCount } = await h.pool.query(
      "SELECT FROM audit_entry a WHERE strpos(to_jsonb(a)::text, $1) > 0 LIMIT 1",
      [text],
    );
    assert.equal(rowCount, 0, `${what} is in the audit trail`);
  }
});

/** A package made from a restored install, whose people haven't signed in. */
async function exportedFrom(pool: pg.Pool): Promise<{ raw: Buffer }> {
  const exports = createFullExports({ pool });
  const held = { company: "Admin" as const, site: [] };
  const latest = async () =>
    (
      await pool.query<{ id: string; state: string }>(
        "SELECT id::text,state FROM full_export ORDER BY started_at DESC LIMIT 1",
      )
    ).rows[0];
  const after = (await latest())?.id ?? null;
  await exports.start(h.admin, held, { siteId: null, after });
  await exports.idle();
  const ready = await latest();
  assert.equal(ready?.state, "ready");
  const file = await exports.download(h.admin, ready.id);
  assert.ok(file);
  return { raw: Buffer.from(await new Response(file.body).arrayBuffer()) };
}

/** Restores a package, as Hum does, into a clean install with its own logins. */
async function restored(t: TestContext, { raw }: Pick<Made, "raw">) {
  const dir = await mkdtemp(join(tmpdir(), "hum-webhook-restore-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "export.zip");
  await writeFile(path, raw);
  server.migrations = (
    await h.pool.query<{ name: string }>("SELECT name FROM schema_migration")
  ).rows.map((r) => r.name);
  const check = await checkRestore(path, server, limits);
  assert.ok(check.ok, JSON.stringify(check));
  const db = await restoreDatabase();
  t.after(() => db.close());
  const client = await db.owner.connect();
  try {
    const result = await loadRestore({
      client,
      check,
      admin: {
        personId: h.admin,
        passwordHash: await hashPassword("a new password for after"),
      },
      restoreId: randomUUID(),
    });
    assert.ok(result.ok, JSON.stringify(result));
  } finally {
    client.release();
  }
  return { pool: db.owner, appPool: db.app };
}

test("after a restore nothing old is sent, and a webhook sends again once it has an address and a new secret", async (t) => {
  const site = (await h.createSite(`Oak ${randomUUID()}`, [])).id;
  const clock = { ms: Date.now() };
  const before = setupOn(h.appPool, clock);
  const id = randomUUID();
  // The second one stays off, so the Admin's list still has something on it.
  const elsewhere = (await h.createSite(`Ash ${randomUUID()}`, [])).id;
  for (const [at, intent] of [
    [site, id],
    [elsewhere, randomUUID()],
  ] as const) {
    await before.changePrivateAddresses(h.admin, at, {
      intent: randomUUID(),
      private_addresses: "http",
      version: 0,
    });
    const made = await before.create(h.admin, at, {
      intent,
      ...settings("Line board", "http://board.example.test/in"),
    });
    assert.ok("webhook" in made, JSON.stringify(made));
  }
  status = 503;
  await raise(h.appPool, h.admin, site);
  await before.drain();
  await raise(h.appPool, h.admin, site); // Exported before anything read it.

  const db = await restored(t, await exported());
  received.length = 0;
  status = 200;
  const setup = setupOn(db.appPool, clock);
  const webhook = async () => {
    const answer = await setup.detail(h.admin, site, id);
    assert.ok("webhook" in answer, JSON.stringify(answer));
    return answer.webhook;
  };
  const log = async () => {
    const answer = await setup.deliveries(h.admin, site, { webhook_id: id });
    assert.ok("deliveries" in answer);
    return answer.deliveries;
  };
  const reader = async () =>
    (
      await db.pool.query(
        `SELECT count(*)::int AS marks, count(r.read_at)::int AS read,
           EXISTS (SELECT FROM hum_event_reader WHERE name='webhooks') AS registered
         FROM hum_event_read r WHERE r.reader='webhooks'`,
      )
    ).rows[0];
  const events = async () =>
    (await db.pool.query("SELECT count(*)::int AS n FROM hum_event")).rows[0].n;

  // Loaded: the events and the history are there, and no reader is.
  assert.ok((await events()) >= 2);
  assert.deepEqual(await reader(), { registered: false, marks: 0, read: 0 });
  await setup.drain();
  assert.deepEqual(await reader(), { registered: false, marks: 0, read: 0 });
  assert.equal(received.length, 0);
  assert.deepEqual(await log(), []);
  const {
    rows: [old],
  } = await db.pool.query(
    "SELECT id,state,stopped_by FROM webhook_delivery WHERE webhook_id=$1",
    [id],
  );
  assert.deepEqual([old.state, old.stopped_by], ["skipped", "restore"]);

  // The Admin's list of what is left has it, and says where.
  const left = async () => {
    const list = await restoredList(db.appPool);
    assert.ok(list, "the list is there while a webhook is still off");
    const { webhooks, ...rest } = list.remaining;
    assert.deepEqual([...new Set(Object.values(rest))], [0]);
    return {
      n: webhooks,
      here: list.sites.webhooks.includes(site),
      elsewhere: list.sites.webhooks.includes(elsewhere),
    };
  };
  // Every webhook in the package, those of other tests in this file included.
  const all: number = (
    await db.pool.query(
      "SELECT count(*)::int AS n FROM webhook WHERE deleted_at IS NULL",
    )
  ).rows[0].n;
  assert.ok(all >= 2);
  assert.deepEqual(await left(), { n: all, here: true, elsewhere: true });

  // Off, and without an address there is nothing to do with it but edit it.
  const off = await webhook();
  assert.equal(off.address, null);
  assert.equal(off.off?.reason, "restore");
  assert.equal(off.resendable_count, 0);
  const by = async () => ({
    intent: randomUUID(),
    version: (await webhook()).version,
  });
  assert.deepEqual(await setup.deliveryTarget(id), { notSent: "off" });
  assert.deepEqual(
    await setup.switchOn(h.admin, site, id, { intent: randomUUID() }),
    { error: "invalid", field: "address", problem: "blank" },
  );
  for (const refused of [
    await setup.test(h.admin, site, id, await by()),
    await setup.changeState(h.admin, site, id, await by(), "resume"),
    await setup.rotateSecret(h.admin, site, id, await by()),
  ])
    assert.deepEqual(refused, { error: "webhook_off" });
  assert.deepEqual(
    await setup.resend(h.admin, site, { intent: randomUUID(), ids: [old.id] }),
    { error: "not_found" },
  );

  // The first new event registers the reader, and is kept as skipped.
  await raise(db.appPool, h.admin, site);
  assert.deepEqual(await reader(), { registered: true, marks: 1, read: 0 });
  await setup.drain();
  assert.deepEqual(await reader(), { registered: true, marks: 1, read: 1 });
  const [skipped, ...none] = await log();
  assert.equal(none.length, 0);
  assert.equal(skipped?.result, "skipped");
  assert.equal(skipped.skipped, "off");
  assert.deepEqual(
    await setup.resend(h.admin, site, {
      intent: randomUUID(),
      ids: [skipped.id],
    }),
    { error: "webhook_off" },
  );
  assert.equal(received.length, 0);

  // An address alone doesn't switch it on, and a new secret does.
  const saved = await setup.edit(h.admin, site, id, {
    ...(await by()),
    ...settings("Line board", "http://board.example.test/again"),
  });
  assert.ok("webhook" in saved, JSON.stringify(saved));
  assert.deepEqual(saved.webhook.off, off.off);
  assert.equal(saved.webhook.secret_issued_at, null);
  await setup.drain();
  assert.equal(received.length, 0);
  const on = await setup.switchOn(h.admin, site, id, { intent: randomUUID() });
  assert.ok("secret" in on && on.secret, JSON.stringify(on));
  assert.equal(on.webhook.off, null);
  assert.equal(on.webhook.resendable_count, 1);
  assert.deepEqual(await left(), { n: all - 1, here: false, elsewhere: true });

  // Once the rest are removed nothing is left anywhere, and the list is gone.
  const rest = await restoredList(db.appPool);
  for (const at of rest?.sites.webhooks ?? []) {
    const listed = await setup.list(h.admin, at);
    assert.ok("webhooks" in listed, JSON.stringify(listed));
    for (const { id: other } of listed.webhooks) {
      assert.ok(await restoredList(db.appPool));
      assert.deepEqual(
        await setup.remove(h.admin, at, other, { intent: randomUUID() }),
        { replayed: false },
      );
    }
  }
  assert.equal(await restoredList(db.appPool), null);

  clock.ms = Date.now();
  await raise(db.appPool, h.admin, site);
  const worker = startWebhookWorker(setup, 5);
  for (let i = 0; i < 400 && received.length === 0; i++)
    await new Promise((done) => setTimeout(done, 10));
  await new Promise((done) => setTimeout(done, 100));
  await worker?.stop();
  assert.equal(received.length, 1);
  const [{ headers, body }] = received as [(typeof received)[0]];
  const [latest] = await log();
  assert.equal(latest?.result, "accepted");
  assert.equal(headers["webhook-id"], latest.id);
  const key = Buffer.from(on.secret.slice("whsec_".length), "base64");
  const signature = createHmac("sha256", key)
    .update(`${headers["webhook-id"]}.${headers["webhook-timestamp"]}.${body}`)
    .digest("base64");
  assert.equal(headers["webhook-signature"], `v1,${signature}`);

  // What it skipped goes by hand. Nothing from before the restore can.
  assert.deepEqual(
    await setup.resend(h.admin, site, {
      intent: randomUUID(),
      ids: [skipped.id],
    }),
    { sent: [skipped.id], skipped: [], replayed: false },
  );
  assert.equal(received.length, 2);
  assert.deepEqual(
    await setup.resend(h.admin, site, { intent: randomUUID(), ids: [old.id] }),
    { error: "not_found" },
  );
});

test("a program's words that a webhook sent are in a package as its comment, and in nothing of the webhook's", async () => {
  const site = (await h.createSite(`Elm ${randomUUID()}`, [])).id;
  const setup = setupOn(h.appPool, { ms: Date.now() }, webhookPayload);
  await setup.changePrivateAddresses(h.admin, site, {
    intent: randomUUID(),
    private_addresses: "http",
    version: 0,
  });
  const made = await setup.create(h.admin, site, {
    intent: randomUUID(),
    ...settings("Line board", "http://board.example.test/in"),
    events: ["work_commented", "agent_proposal_made", "agent_grant_given"],
    account: { role: "Admin" },
  });
  assert.ok("webhook" in made, JSON.stringify(made));
  const token = h.bearer((await h.signIn(h.admin)).token);
  const call = async (
    who: Record<string, string>,
    method: string,
    path: string,
    body: object,
  ) => {
    const res = await h.app.request(
      `http://hum.test${path}`,
      { method, headers: callHeaders(who), body: JSON.stringify(body) },
      { incoming: { socket: { remoteAddress: "192.0.2.10" } } },
    );
    const text = await res.text();
    assert.ok(res.ok, `${method} ${path}: ${text}`);
    return JSON.parse(text);
  };
  const { agent, key } = parseAgentWithKey(
    await call(token, "POST", "/api/agents", {
      kind: "integration",
      name: "Line Watch",
      acts_for_id: null,
      sites: [{ site_id: site, roles: ["Technician"] }],
      company_role: null,
    }),
  );
  const order = await withActor(h.appPool, h.admin, async (tx) => {
    const place = await createRecord(tx, "location", {
      site_id: site,
      name: "Hall",
    });
    return createRecord(tx, "work_order", {
      site_id: site,
      location_id: place.id,
      title: "Belt slips",
      work_type: "corrective",
      urgency: "normal",
      priority: 3,
      target_from: new Date(),
      finish_by: new Date(),
    });
  });
  const [proposed, posted, why] = [
    canary("proposed"),
    canary("posted"),
    canary("reason"),
  ];
  const comment = (body: string) =>
    call(h.bearer(key.key), "POST", `/api/work-orders/${order.id}/comments`, {
      body,
      mentions: [],
      reason: why,
    });
  await comment(proposed);
  await call(token, "PUT", `/api/agents/${agent.id}/grants`, {
    site_id: site,
    action: "commentOnWorkOrders",
    on: true,
  });
  await comment(posted);
  received.length = 0;
  status = 503;
  while ((await setup.drain()) > 0);
  const bodies = received.map(({ body }) => body).join("\n");
  for (const words of [proposed, posted, why])
    assert.ok(bodies.includes(words), "the webhook sent it");

  const { files } = await exported();
  const holding = (words: string) =>
    [...files].flatMap(([name, bytes]) =>
      bytes.includes(words) ? [name] : [],
    );
  assert.ok(holding(posted).includes("records/comment_version.jsonl"));
  assert.ok(holding(proposed).includes("records/agent_proposal.jsonl"));
  assert.ok(files.has("records/webhook_try.jsonl"));
  for (const words of [proposed, posted, why])
    assert.deepEqual(
      holding(words).filter((name) => name.includes("webhook")),
      [],
    );
  const { rows } = await h.pool.query<{ name: string }>(
    "SELECT tablename AS name FROM pg_tables WHERE schemaname='public' AND tablename LIKE '%webhook%'",
  );
  assert.ok(rows.length > 5);
  for (const { name } of rows)
    for (const words of [proposed, posted, why]) {
      const { rowCount } = await h.pool.query(
        `SELECT FROM ${name} t WHERE strpos(to_jsonb(t)::text, $1) > 0 LIMIT 1`,
        [words],
      );
      assert.equal(rowCount, 0, name);
    }
});

test("after a restore a run says its queued call won't be made, with the queued entry kept, and what was already sent or tried stays true", async (t) => {
  const clock = { ms: Date.now() };
  const source = setupOn(h.appPool, clock);
  const board = async (site: string, name: string, events: string[] = []) => {
    const id = randomUUID();
    const made = await source.create(h.admin, site, {
      intent: id,
      ...settings(name, "http://board.example.test/in"),
      events,
    });
    assert.ok("webhook" in made, JSON.stringify(made));
    return id;
  };
  const plant = async (name: string) => {
    const at = await automationPlant(h, `${name} ${randomUUID()}`);
    await source.changePrivateAddresses(h.admin, at.site, {
      intent: randomUUID(),
      private_addresses: "http",
      version: 0,
    });
    return at;
  };
  const calls = (webhook: string, name: string) => ({
    name,
    actions: [{ kind: "webhook" as const, webhook }],
  });
  const here = await plant("Elm");
  const there = await plant("Fir");
  // The webhook asks for the event too, so one delivery has three causes.
  const line = await board(here.site, "Line board", ["work_order_created"]);
  const stores = await board(here.site, "Stores board");
  const other = await board(there.site, "Gate board");
  const on = async (at: typeof here, webhook: string, name: string) =>
    at.addOn(at.planner, at.site, at.rule(calls(webhook, name)));
  const first = await on(here, line, "First");
  const second = await on(here, line, "Second");
  const third = await on(here, stores, "Third");
  const gate = await on(there, other, "Gate");
  const ruled = async (pool: pg.Pool) => {
    while ((await runAutomationRules(pool)) > 0);
  };
  const raised = async (name: string) => {
    await here.raise(name);
    await ruled(h.appPool);
    clock.ms = Date.now();
  };
  // Nothing old of this file's other webhooks is due while these are sent.
  await h.pool.query(
    "UPDATE webhook_delivery SET state='failed',due_at=NULL WHERE due_at IS NOT NULL",
  );
  status = 200;
  await raised("Sent");
  while ((await source.drain()) > 0);
  status = 503;
  await raised("Tried");
  while ((await source.drain()) > 0);
  await raised("Queued");
  await there.raise("Belt slips");
  await ruled(h.appPool);
  // Paused just before the export, so no pass has corrected its runs yet, and
  // the package can't show whether it was being sent.
  const paused = await source.detail(h.admin, here.site, stores);
  assert.ok("webhook" in paused);
  await source.changeState(
    h.admin,
    here.site,
    stores,
    { intent: randomUUID(), version: paused.webhook.version },
    "pause",
  );
  await here.raise("Unread"); // Exported before a rule read it.

  const db = await restored(t, await exported());
  received.length = 0;
  status = 200;
  const all = async (sql: string, values: unknown[] = []) =>
    (await db.pool.query(sql, values)).rows;
  const shown = async (site: string, rule: string) => {
    const page = await createAutomationRulesService({ pool: db.appPool }).runs(
      h.admin,
      site,
      rule,
      null,
    );
    assert.ok("runs" in page, JSON.stringify(page));
    return Object.fromEntries(page.runs.map((run) => [run.name, run.did]));
  };
  const history = () =>
    all(
      `SELECT id,webhook_id,event_id,created_at,state,skipped,stopped_by,attempts,by_rule,
              (SELECT count(*)::int FROM webhook_try t WHERE t.delivery_id=d.id) AS tries
       FROM webhook_delivery d ORDER BY id`,
    );
  const told = () =>
    all(
      `SELECT (SELECT count(*) FROM notification) AS notices,
              (SELECT count(*) FROM mail_delivery) AS mail,
              (SELECT count(*) FROM hum_event) AS events,
              (SELECT count(*) FROM hum_event_read) AS waiting`,
    );
  const trail = () =>
    all(
      `SELECT a.id,a.record_id,a.action,a.after_value->'did' AS did,a.source,a.source_id
       FROM audit_entry a WHERE a.table_name='automation_rule_run' ORDER BY a.id`,
    );
  const [log, quiet, audited] = [await history(), await told(), await trail()];

  assert.deepEqual(
    log
      .filter((d) => d.webhook_id === line)
      .sort((a, b) => a.created_at - b.created_at)
      .map((d) => [d.state, d.stopped_by, d.attempts, d.tries]),
    [
      ["accepted", null, 1, 1],
      ["skipped", "restore", 1, 1],
      ["skipped", "restore", 0, 0],
    ],
  );

  const after = setupOn(db.appPool, clock);
  const worker = async () => {
    await ruled(db.appPool);
    clock.ms = Date.now();
    await Promise.all(await after.startDue());
    await after.drain();
  };
  await worker();
  assert.equal(received.length, 0);
  const queued = "Call to Line board queued";
  const off = "Line board wasn’t called: it is switched off.";
  const ended = (name: string) =>
    `Hum couldn’t confirm the call to ${name}. It won’t make this call after restore.`;
  for (const rule of [first, second])
    assert.deepEqual(await shown(here.site, rule), {
      Sent: queued,
      Tried: queued,
      Queued: ended("Line board"),
    });
  const stays = "Call to Stores board queued";
  assert.deepEqual(await shown(here.site, third), {
    Sent: stays,
    Tried: stays,
    Queued: ended("Stores board"),
  });
  assert.deepEqual(await shown(there.site, gate), {
    "Belt slips": ended("Gate board"),
  });

  // The log and its tries are the package's, and nobody was told of anything.
  assert.deepEqual(await history(), log);
  assert.deepEqual(await told(), quiet);
  // Each correction is an entry of its own. What the runs said before stays.
  const added = (await trail()).slice(audited.length);
  assert.deepEqual((await trail()).slice(0, audited.length), audited);
  assert.deepEqual(
    added.map((entry) => [entry.source, entry.source_id]).sort(),
    [first, second, third, gate].map((id) => ["automation_rule", id]).sort(),
  );
  for (const { record_id } of added)
    assert.ok(
      audited.some(
        (entry) =>
          entry.record_id === record_id && entry.did?.[0]?.skipped === null,
      ),
      "the queued entry is kept",
    );
  await worker();
  assert.equal((await trail()).length, audited.length + added.length);

  // A call after the restore, while the webhook is still off, then by hand.
  const steps = automationSteps(db.appPool, db.pool);
  await steps.switchOn(h.admin, here.site, first);
  const raiseAfter = () =>
    withActor(db.appPool, h.admin, (tx) =>
      insertWorkOrder(tx, h.admin, here.site, {
        asset_id: here.pump,
        location_id: here.line,
        title: "Since",
        work_type: "breakdown",
        sub_type_id: null,
        description: null,
        estimated_hours: null,
        urgency: "normal",
      }),
    );
  await raiseAfter();
  await worker();
  assert.equal((await shown(here.site, first)).Since, off);
  assert.equal(received.length, 0);
  const missed = await after.deliveries(h.admin, here.site, {
    webhook_id: line,
  });
  assert.ok("deliveries" in missed);
  assert.equal(missed.deliveries.length, 1, "none from before the restore");
  const found = await after.detail(h.admin, here.site, line);
  assert.ok("webhook" in found);
  const saved = await after.edit(h.admin, here.site, line, {
    ...settings("Line board", "http://board.example.test/again"),
    events: [],
    intent: randomUUID(),
    version: found.webhook.version,
  });
  assert.ok("webhook" in saved, JSON.stringify(saved));
  const back = await after.switchOn(h.admin, here.site, line, {
    intent: randomUUID(),
  });
  assert.ok("secret" in back, JSON.stringify(back));
  await worker();
  assert.equal(received.length, 0, "switching it on sends nothing old");
  const [row] = missed.deliveries;
  assert.ok(row);
  const old = log.find((d) => d.webhook_id === line && d.state === "skipped");
  assert.deepEqual(
    await after.resend(h.admin, here.site, {
      intent: randomUUID(),
      ids: [old?.id],
    }),
    { error: "not_found" },
  );
  assert.deepEqual(
    await after.resend(h.admin, here.site, {
      intent: randomUUID(),
      ids: [row.id],
    }),
    { sent: [row.id], skipped: [], replayed: false },
  );
  await worker();
  assert.deepEqual(
    received.map(({ headers }) => headers["webhook-id"]),
    [row.id],
  );
  assert.deepEqual(await shown(here.site, first), {
    Sent: queued,
    Tried: queued,
    Queued: ended("Line board"),
    Since: off,
  });
  const ids = new Set(log.map(({ id }) => id));
  assert.deepEqual(
    (await history()).filter(({ id }) => ids.has(id)),
    log,
  );
});

test("a call its receiver had when the package was made isn't said to be unmade after the restore, nor is one it can't be told from", async (t) => {
  const at = await automationPlant(h, `Yew ${randomUUID()}`);
  const clock = { ms: Date.now() };
  const source = setupOn(h.appPool, clock);
  await source.changePrivateAddresses(h.admin, at.site, {
    intent: randomUUID(),
    private_addresses: "http",
    version: 0,
  });
  // Nothing of this file's other webhooks is due while these are sent.
  await h.pool.query(
    "UPDATE webhook_delivery SET state='failed',due_at=NULL WHERE due_at IS NOT NULL",
  );
  const add = async (name: string) => {
    const id = randomUUID();
    const made = await source.create(h.admin, at.site, {
      intent: id,
      ...settings(name, "http://board.example.test/in"),
      events: [],
    });
    assert.ok("webhook" in made, JSON.stringify(made));
    const actions = [{ kind: "webhook" as const, webhook: id }];
    const rule = await at.addOn(
      at.planner,
      at.site,
      at.rule({ name: `Calls ${name}`, actions }),
    );
    return { id, name, rule };
  };
  const pause = async (id: string) => {
    const found = await source.detail(h.admin, at.site, id);
    assert.ok("webhook" in found);
    const by = { intent: randomUUID(), version: found.webhook.version };
    await source.changeState(h.admin, at.site, id, by, "pause");
  };
  const ruled = async (pool: pg.Pool) => {
    while ((await runAutomationRules(pool)) > 0);
  };
  const known = await add("Known board");
  const sending = await add("Sending board");
  const stopped = await add("Stopped board");
  const waiting = await add("Waiting board");
  const everyone = [known, sending, stopped, waiting];

  // The source says why this one wasn't called, so the package does too.
  await at.raise("Early");
  await ruled(h.appPool);
  await pause(known.id);
  status = 200;
  clock.ms = Date.now();
  while ((await source.drain()) > 0);

  // One is still queued when the package is made. Two have been received, and
  // one of those is paused, before Hum writes down either answer.
  const order = await at.raise("Seal leaks");
  await ruled(h.appPool);
  await h.pool.query(
    "UPDATE webhook_delivery SET due_at=due_at+interval '1 hour' WHERE webhook_id=$1 AND state='waiting'",
    [waiting.id],
  );
  received.length = 0;
  let answer = () => {};
  held = new Promise((done) => {
    answer = done;
  });
  t.after(() => answer());
  clock.ms = Date.now();
  const sends = await source.startDue();
  while (received.length < 2) await new Promise((next) => setTimeout(next, 10));
  await pause(stopped.id);
  const receipts = received.map(({ headers }) => headers["webhook-id"]).sort();
  const made = await exported();
  answer();
  held = null;
  await Promise.all(sends);

  const lines = (table: string) =>
    (made.files.get(`records/${table}.jsonl`)?.toString() ?? "")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  const packed = (webhook: string) =>
    lines("webhook_delivery")
      .filter((row) => row.webhook_id === webhook && row.attempts === 0)
      .map(({ id, state, skipped, stopped_by }) => ({
        id,
        shape: [state, skipped, stopped_by],
      }));
  assert.deepEqual(
    [sending, stopped].flatMap(({ id }) => packed(id).map((d) => d.id)).sort(),
    receipts,
    "both were received, and the package has no try for either",
  );
  assert.deepEqual(
    packed(sending.id).map((d) => d.shape),
    packed(waiting.id).map((d) => d.shape),
    "the package can't tell the received one from the queued one",
  );

  const db = await restored(t, made);
  received.length = 0;
  const after = setupOn(db.appPool, clock);
  const worker = async () => {
    await ruled(db.appPool);
    clock.ms = Date.now();
    await Promise.all(await after.startDue());
    await after.drain();
  };
  const trail = async () =>
    (
      await db.pool.query(
        `SELECT a.id,a.record_id,a.after_value->'did' AS did FROM audit_entry a
         WHERE a.table_name='automation_rule_run' ORDER BY a.id`,
      )
    ).rows;
  const told = async () =>
    (
      await db.pool.query(
        `SELECT (SELECT count(*) FROM notification) AS notices,
                (SELECT count(*) FROM mail_delivery) AS mail`,
      )
    ).rows;
  const [before, quiet] = [await trail(), await told()];
  // Restored again before any pass has corrected a run.
  const again = await restored(t, await exportedFrom(db.appPool));
  // Two workers at once correct each run once.
  await Promise.all([worker(), worker()]);
  await worker();
  const shown = async ({ rule }: { rule: string }, pool = db.appPool) => {
    const page = await createAutomationRulesService({ pool }).runs(
      h.admin,
      at.site,
      rule,
      null,
    );
    assert.ok("runs" in page, JSON.stringify(page));
    return Object.fromEntries(page.runs.map((run) => [run.name, run.did]));
  };
  const unknown = (name: string) =>
    `Hum couldn’t confirm the call to ${name}. It won’t make this call after restore.`;
  for (const one of [sending, stopped, waiting])
    assert.deepEqual(await shown(one), {
      Early: `Call to ${one.name} queued`,
      "Seal leaks": unknown(one.name),
    });
  assert.deepEqual(await shown(known), {
    Early: "Known board wasn’t called: it is paused.",
    "Seal leaks": "Known board wasn’t called: it is paused.",
  });
  assert.equal(received.length, 0, "nothing is sent again");
  assert.deepEqual(await told(), quiet);

  const now = await trail();
  assert.deepEqual(now.slice(0, before.length), before);
  const mine = new Set(everyone.map(({ id }) => id));
  const added = now
    .slice(before.length)
    .filter(({ did }) => mine.has(did[0].webhook));
  assert.deepEqual(
    added.map(({ did }) => did),
    added.map(({ did }) => [
      { kind: "webhook", webhook: did[0].webhook, skipped: "restore" },
    ]),
  );
  assert.equal(added.length, 3);

  // Activity, the audit trail and its CSV say the same, and a reader who may
  // not know the site's webhooks is told of the call without its name.
  const audit = createAuditService({ pool: db.appPool });
  const activity = async (reader: string) => {
    const page = await audit.page(reader, at.site, {
      table: "work_order",
      record: order,
    });
    assert.ok("entries" in page, JSON.stringify(page));
    return page.entries.map((entry) => entry.action);
  };
  const nameless =
    "Hum couldn’t confirm a webhook call. It won’t make this call after restore.";
  const [forAdmin, forTech] = [
    await activity(h.admin),
    await activity(at.tech),
  ];
  for (const { name } of [sending, stopped, waiting]) {
    assert.equal(forAdmin.filter((said) => said === unknown(name)).length, 1);
    assert.ok(
      forAdmin.includes(`Call to ${name} queued by rule “Calls ${name}”`),
    );
  }
  assert.equal(forTech.filter((said) => said === nameless).length, 3);
  assert.ok(!/to \w+ board/.test(JSON.stringify(forTech)));
  const file = await audit.startExport(h.admin, at.site, {});
  assert.ok("csv" in file, JSON.stringify(file));
  for (const { name } of [sending, stopped, waiting])
    assert.equal(file.csv.split(unknown(name)).length, 2, name);
  assert.ok(!/(Sending|Stopped|Waiting) board wasn’t called/.test(file.csv));

  // A second restore says the same, whether or not the first had corrected it.
  const later = await restored(t, await exportedFrom(db.appPool));
  for (const [pool, more] of [
    [again.appPool, 3],
    [later.appPool, 0],
  ] as const) {
    const count = async () =>
      (
        await pool.query(
          `SELECT count(*)::int AS n FROM audit_entry
           WHERE table_name='automation_rule_run' AND site_id=$1`,
          [at.site],
        )
      ).rows[0].n;
    const had = await count();
    const next = setupOn(pool, clock);
    await next.drain();
    await next.drain();
    assert.equal(await count(), had + more);
    for (const one of [sending, stopped, waiting])
      assert.equal((await shown(one, pool))["Seal leaks"], unknown(one.name));
    assert.equal(
      (await shown(known, pool))["Seal leaks"],
      "Known board wasn’t called: it is paused.",
    );
  }
  assert.equal(received.length, 0);
});
