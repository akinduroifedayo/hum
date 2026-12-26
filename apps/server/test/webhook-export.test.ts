import assert from "node:assert/strict";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import http from "node:http";
import net, { type AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { createRecord, withActor } from "@hum/db";
import { freshDatabase } from "@hum/db/testing";
import { type FullExportPage, parseAgentWithKey } from "@hum/session";
import { Uint8ArrayReader, Uint8ArrayWriter, ZipReader } from "@zip.js/zip.js";
import type pg from "pg";
import { emitEvent } from "../src/events.ts";
import type { WebhookQueue } from "../src/webhook-delivery.ts";
import { webhookPayload } from "../src/webhook-payload.ts";
import {
  createWebhookPoster,
  createWebhookSaveCheck,
} from "../src/webhook-send.ts";
import { createWebhookSetup } from "../src/webhook-setup.ts";
import { startWebhookWorker } from "../src/webhook-worker.ts";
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
const receiver = http.createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  received.push({ headers: req.headers, body });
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

/**
 * Loads a package into a clean, migrated database as `docs/full-export.md`
 * says a restore does: triggers off, checks on, foreign keys made again after.
 * The real loader is #1487's.
 */
async function restored({ files }: Made) {
  const db = await freshDatabase();
  const c = await db.pool.connect();
  const about = JSON.parse(files.get("about.json")?.toString() ?? "");
  const rowsOf = (table: string): Record<string, unknown>[] =>
    (files.get(`records/${table}.jsonl`)?.toString() ?? "")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  try {
    await c.query("BEGIN; SET LOCAL session_replication_role = replica");
    const { rows: columns } = await c.query<{
      table: string;
      names: string[];
    }>(
      `SELECT table_name AS table, array_agg(column_name::text) AS names FROM information_schema.columns
       WHERE table_schema='public' AND is_generated='NEVER' GROUP BY 1`,
    );
    const namesOf = new Map(columns.map((r) => [r.table, r.names]));
    const load = async (
      table: string,
      rows: object[],
      set: Record<string, string> = {},
    ) => {
      if (rows.length === 0) return;
      const names = namesOf.get(table);
      assert.ok(names, table);
      const kept = names.filter((name) => name in (rows[0] ?? {}));
      const all = [...new Set([...kept, ...Object.keys(set)])];
      await c.query(
        `INSERT INTO "${table}" (${all.map((n) => `"${n}"`).join()}) OVERRIDING SYSTEM VALUE
         SELECT ${all.map((n) => set[n] ?? `r."${n}"`).join()}
         FROM json_populate_recordset(NULL::"${table}", $1::json) r`,
        [JSON.stringify(rows)],
      );
    };
    const ZERO = "'00000000-0000-0000-0000-000000000000'::uuid";
    const history = rowsOf("webhook_delivery");
    const seen = new Map<string, string>();
    for (const { event_id, created_at } of history) {
      const [event, at] = [event_id as string | null, created_at as string];
      const first = event && seen.get(event);
      if (event && (!first || at < first)) seen.set(event, at);
    }
    await load(
      "webhook_event",
      [...seen].map(([event_id, captured_at]) => ({ event_id, captured_at })),
      { epoch: ZERO, subscribed: "'{}'", switched_off: "'{}'" },
    );
    const live = "r.state IN ('waiting','retry')";
    const special: Record<string, Record<string, string>> = {
      webhook: {
        off_reason: "CASE WHEN r.deleted_at IS NULL THEN 'restore' END",
        off_since: "CASE WHEN r.deleted_at IS NULL THEN now() END",
      },
      webhook_delivery: {
        test_epoch: `CASE WHEN r.event_id IS NULL THEN ${ZERO} END`,
        state: `CASE WHEN ${live} THEN 'skipped' ELSE r.state END`,
        skipped: `CASE WHEN ${live} THEN 'off' ELSE r.skipped END`,
        stopped_by: `CASE WHEN ${live} THEN 'restore' ELSE r.stopped_by END`,
      },
    };
    for (const table of Object.keys(about.records))
      await load(table, rowsOf(table), special[table]);
    await c.query(
      `UPDATE agent SET read_only_at=now(), read_only_by=(SELECT person_id FROM login LIMIT 1);
       SELECT setval('hum_sync_seq', 1000000);
       SELECT setval(pg_get_serial_sequence('audit_entry','id'), 1000000);
       UPDATE sync_epoch SET id=gen_random_uuid(); COMMIT`,
    );
    const { rows: keys } = await c.query<{ again: string }>(
      `SELECT format('ALTER TABLE %s DROP CONSTRAINT %I, ADD CONSTRAINT %I %s',
         conrelid::regclass, conname, conname, pg_get_constraintdef(oid)) AS again
       FROM pg_constraint WHERE contype='f' AND conrelid::regclass::text LIKE '%webhook%'`,
    );
    assert.ok(keys.length > 5);
    for (const { again } of keys) await c.query(again);
  } finally {
    c.release();
  }
  return db;
}

test("after a restore nothing old is sent, and a webhook sends again once it has an address and a new secret", async (t) => {
  const site = (await h.createSite(`Oak ${randomUUID()}`, [])).id;
  const clock = { ms: Date.now() };
  const before = setupOn(h.appPool, clock);
  await before.changePrivateAddresses(h.admin, site, {
    intent: randomUUID(),
    private_addresses: "http",
    version: 0,
  });
  const id = randomUUID();
  const made = await before.create(h.admin, site, {
    intent: id,
    ...settings("Line board", "http://board.example.test/in"),
  });
  assert.ok("webhook" in made, JSON.stringify(made));
  status = 503;
  await raise(h.appPool, h.admin, site);
  await before.drain();
  await raise(h.appPool, h.admin, site); // Exported before anything read it.

  const db = await restored(await exported());
  t.after(() => db.close());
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
