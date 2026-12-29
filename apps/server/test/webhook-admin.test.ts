import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { removeRecord, updateRecord, withActor } from "@hum/db";
import type {
  WebhookLog,
  WebhookLogDetail,
  WebhookResent,
  WebhookSaved,
  WebhookTestAnswer,
  WebhookView,
} from "@hum/session";
import { createApp } from "../src/app.ts";
import { emitEvent } from "../src/events.ts";
import { notificationView } from "../src/notification-inbox.ts";
import type { WebhookQueue } from "../src/webhook-delivery.ts";
import { createWebhookSetup } from "../src/webhook-setup.ts";
import {
  callHeaders,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

let h: SyncHarness;
let admin: Record<string, string>;
const key = randomBytes(32);
before(async () => {
  h = await startSyncHarness();
  admin = h.bearer((await h.signIn(h.admin)).token);
});
after(() => h?.close());
const by = (version: number) => ({ intent: randomUUID(), version });
async function fixture() {
  const reader = await h.person(`River Dale ${randomUUID()}`);
  const site = (
    await h.createSite(`Maple ${randomUUID()}`, [reader], ["Admin"])
  ).id;
  const second = h.bearer((await h.signIn(reader)).token);
  const pool = h.appPool;
  let clock = Date.now();
  const now = () => new Date(clock);
  const sent: Parameters<WebhookQueue["send"]>[0][] = [];
  const alerts: string[][] = [];
  const io: Omit<WebhookQueue, "pool" | "setup" | "now"> = {
    maySend: async () => true,
    webhookPayload: async () => ({ private: "canary-body" }),
    send: async (request) => {
      sent.push(request);
      return { outcome: "accepted", status: 202 };
    },
    switchedOff: async (_, { admins }) => {
      alerts.push(admins);
    },
  };
  const setup = createWebhookSetup({
    pool,
    secretKey: key,
    statement: { stated: "self_host" },
    now,
    delivery: io,
    check: async () => ({ outcome: "ok", needs: "nothing" }),
  });
  const app = createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: { ...services(pool), webhookSetup: setup },
  });
  async function call<T = unknown>(
    path: string,
    body?: object,
    status = 200,
    who = admin,
    scope = site,
  ) {
    const response = await app.request(
      `http://hum.test/api/sites/${scope}/webhooks${path}`,
      {
        method: body ? "POST" : "GET",
        headers: callHeaders(who),
        body: body ? JSON.stringify(body) : undefined,
      },
    );
    const text = await response.text();
    assert.equal(response.status, status, text);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.doesNotMatch(
      text,
      /whsec_|canary-body|audit_entry|secret_ciphertext|webhook-signature/,
    );
    if (path.startsWith("/deliveries"))
      assert.doesNotMatch(text, /canary-address|account_id|changes|payload/);
    return JSON.parse(text) as T;
  }
  const id = randomUUID();
  const saved = await setup.create(h.admin, site, {
    intent: id,
    name: "Kiln",
    address: "https://example.test/canary-address",
    events: ["work_reopened"],
    account: { role: "Planner" },
  });
  assert.ok("webhook" in saved);
  const emit = () =>
    withActor(pool, h.admin, (tx) =>
      emitEvent(tx, {
        siteId: site,
        kind: "work_reopened",
        recordId: randomUUID(),
      }),
    );
  const revoke = async (person: string) => {
    const {
      rows: [membership],
    } = await pool.query(
      "SELECT id FROM site_member WHERE site_id=$1 AND person_id=$2 AND deleted_at IS NULL",
      [site, person],
    );
    await withActor(pool, h.admin, (tx) =>
      updateRecord(tx, "site_member", membership.id, { roles: ["Technician"] }),
    );
  };
  const log = async (query = "") => call<WebhookLog>(`/deliveries${query}`);
  const detail = async (delivery: string) =>
    call<WebhookLogDetail>(`/deliveries/${delivery}`);
  const view = async () =>
    (await call<{ webhook: WebhookView }>(`/${id}`)).webhook;
  return {
    site,
    id,
    emit,
    io,
    alerts,
    setup,
    call,
    second,
    reader,
    revoke,
    sent,
    log,
    detail,
    view,
    account: saved.webhook.account.id,
    advance: (ms: number) => {
      clock += ms;
    },
  };
}

test("versioned pause and resume keep skipped totals across pages and replay one manual batch", async () => {
  const { site, id, emit, call, setup, log, detail, sent, view } =
    await fixture();
  const pause = by(1);
  const paused = await call<WebhookSaved>(`/${id}/pause`, pause);
  assert.equal(paused.webhook.off?.reason, "paused");
  assert.equal(
    (await call<WebhookSaved>(`/${id}/pause`, pause)).replayed,
    true,
  );
  await call(`/${id}/resume`, by(1), 409);
  await call(`/${id}/switch-on`, { intent: randomUUID() }, 409);
  await call(`/${id}/test`, by(2), 409);
  await emit();
  await emit();
  await setup.drain();
  const first = await log(`?webhook_id=${id}&result=skipped&limit=1`);
  assert.equal(first.total, 2);
  assert.equal(first.skipped_count, 2);
  assert.equal((await view()).skipped_count, 2);
  assert.ok(first.next);
  const next = await log(`?limit=1&before=${first.next}`);
  const ids = [...first.deliveries, ...next.deliveries].map((row) => row.id);
  assert.equal(new Set(ids).size, 2);
  assert.equal(first.deliveries[0]?.skipped, "paused");
  for (const [query, total] of [
    ["result=failed,skipped", 2],
    ["result=failed,retry", 0],
    ["result=skipped", 2],
  ] as const)
    assert.equal((await log(`?${query}`)).total, total, query);
  const batch = { intent: randomUUID(), ids };
  await call("/deliveries/resend", batch, 409);
  const resume = by(2);
  assert.equal(
    (await call<WebhookSaved>(`/${id}/resume`, resume)).webhook.off,
    null,
  );
  assert.equal(
    (await call<WebhookSaved>(`/${id}/resume`, resume)).replayed,
    true,
  );
  await setup.drain();
  assert.equal(sent.length, 0);
  const result = await call<WebhookResent>("/deliveries/resend", batch);
  assert.deepEqual(result, { sent: ids, skipped: [], replayed: false });
  assert.deepEqual(await call("/deliveries/resend", batch), {
    ...result,
    replayed: true,
  });
  await call("/deliveries/resend", { ...batch, ids: ids.slice(1) }, 409);
  assert.equal(sent.length, 2);
  for (const delivery of ids) {
    const row = await detail(delivery);
    assert.equal(row.delivery.id, delivery);
    assert.equal(row.delivery.result, "accepted");
    assert.equal(row.tries[0]?.by_name, "Ada Admin");
    assert.equal(row.tries[0]?.manual, true);
  }
  assert.ok((await view()).last_accepted_at);
  assert.equal((await log()).skipped_count, 0);
  const elsewhere = (await h.createSite("Maple West", [])).id;
  assert.notEqual(site, elsewhere);
  await call(`/deliveries/${ids[0]}`, undefined, 404, admin, elsewhere);
  await call(
    "/deliveries/resend",
    { ...batch, intent: randomUUID() },
    404,
    admin,
    elsewhere,
  );
});

test("one-shot tests replay answers, respect read-only, restore and removal, and never retry", async () => {
  const { site, id, io, call, setup, log, detail, advance } = await fixture();
  let sends = 0;
  io.send = async () => {
    sends++;
    return { outcome: "not_accepted", status: 401 };
  };
  const request = by(1);
  const answer = await call<WebhookTestAnswer>(`/${id}/test`, request);
  assert.deepEqual(answer, {
    outcome: "not_accepted",
    status: 401,
    at: answer.at,
    replayed: false,
  });
  assert.deepEqual(await call(`/${id}/test`, request), {
    ...answer,
    replayed: true,
  });
  await setup.drain();
  assert.equal(sends, 1);
  const [row] = (await log()).deliveries;
  assert.ok(row && row.event === "test" && row.next_try === null);
  const batch = { intent: randomUUID(), ids: [row.id] };
  await call("/deliveries/resend", batch);
  assert.equal((await detail(row.id)).tries.length, 2);
  io.maySend = async () => false;
  await call(`/${id}/test`, by(1), 409);
  await call("/deliveries/resend", { ...batch, intent: randomUUID() }, 409);
  assert.equal(sends, 2);
  io.maySend = async () => true;
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "webhook", id, {
      off_reason: "restore",
      off_since: new Date(),
    }),
  );
  await call(`/${id}/resume`, by(2), 409);
  await call(`/${id}/test`, by(2), 409);
  await setup.remove(h.admin, site, id, { intent: randomUUID() });
  assert.equal((await detail(row.id)).delivery.removed, true);
  await call("/deliveries/resend", { ...batch, intent: randomUUID() }, 404);
  advance(30 * 86400000);
  assert.equal((await log()).total, 0);
  await call(`/deliveries/${row.id}`, undefined, 404);
});

test("a role change during projection blocks resend and a revoked Admin cannot read or replay", async () => {
  const {
    id,
    emit,
    setup,
    io,
    account,
    revoke,
    reader,
    second,
    call,
    log,
    sent,
  } = await fixture();
  await emit();
  await setup.drain();
  const [row] = (await log()).deliveries;
  assert.ok(row);
  io.webhookPayload = async () => {
    await revoke(account);
    return { private: "canary-body" };
  };
  const request = { intent: randomUUID(), ids: [row.id] };
  assert.deepEqual(await call("/deliveries/resend", request, 200, second), {
    sent: [],
    skipped: [row.id],
    replayed: false,
  });
  assert.equal(sent.length, 1);
  await revoke(reader);
  for (const path of ["/deliveries", `/deliveries/${row.id}`])
    await call(path, undefined, 403, second);
  await call("/deliveries/resend", request, 403, second);
  for (const action of ["pause", "resume", "test"])
    await call(`/${id}/${action}`, by(1), 403, second);
  await call("/deliveries?payload=1", undefined, 400);
  await call("/deliveries?result=wrong", undefined, 400);
  await call("/deliveries?result=failed,wrong", undefined, 400);
  await call("/deliveries?since=2026-12-24T07:00:00.000Z", undefined, 400);
  await call("/deliveries?limit=1&limit=2", undefined, 400);
  await call("/deliveries/resend", { ...request, ids: [row.id, row.id] }, 400);
});

test("a removed current secret cannot fall back to the old rotating secret", async () => {
  const { id, site, setup, call, sent } = await fixture();
  await setup.rotateSecret(h.admin, site, id, { intent: randomUUID() });
  const {
    rows: [secret],
  } = await h.pool.query(
    "SELECT id FROM webhook_secret WHERE webhook_id=$1 AND works_until IS NULL",
    [id],
  );
  await withActor(h.pool, h.admin, (tx) =>
    removeRecord(tx, "webhook_secret", secret.id, { secret_ciphertext: null }),
  );
  await call(`/${id}/test`, by(2), 503);
  assert.equal(sent.length, 0);
});

test("removing a webhook stops waiting deliveries and retries, preserving completed results", async () => {
  const { id, site, emit, setup, io, log, detail, advance } = await fixture();
  await emit();
  await setup.drain();
  const [accepted] = (await log()).deliveries;
  assert.ok(accepted);
  let sends = 0;
  io.send = async () => {
    sends++;
    return { outcome: "not_accepted", status: 503 };
  };
  await emit();
  await emit();
  await setup.drain();
  assert.equal((await log("?result=retry")).total, 2);
  await setup.remove(h.admin, site, id, { intent: randomUUID() });
  const rows = (await log()).deliveries;
  assert.equal(rows.length, 3);
  assert.ok(rows.every((row) => row.removed && row.next_try === null));
  assert.equal((await log("?result=retry")).total, 0);
  assert.equal((await detail(accepted.id)).delivery.result, "accepted");
  const skipped = (await log("?result=skipped")).deliveries;
  assert.equal(skipped.length, 2);
  assert.ok(skipped.every((row) => row.skipped === "removed"));
  const retry = skipped.find((row) => row.attempts === 1);
  assert.ok(retry);
  assert.equal((await detail(retry.id)).tries[0]?.status, 503);
  advance(120000);
  await setup.drain();
  assert.equal(sends, 1);
});

test("removing a webhook during projection cancels the claimed retry before sending", async () => {
  const { id, site, emit, setup, io, log, advance } = await fixture();
  let sends = 0;
  io.send = async () => {
    sends++;
    return { outcome: "no_answer" };
  };
  await emit();
  await setup.drain();
  advance(120000);
  let retriesAtRemoval: number | undefined;
  io.webhookPayload = async () => {
    await setup.remove(h.admin, site, id, { intent: randomUUID() });
    retriesAtRemoval = (await log("?result=retry")).total;
    return {};
  };
  await setup.drain();
  const [row] = (await log()).deliveries;
  assert.equal(retriesAtRemoval, 0);
  assert.ok(row?.removed && row.skipped === "removed" && row.next_try === null);
  assert.equal(sends, 1);
});

test("removing a webhook during a send keeps its eventual acceptance", async () => {
  const { id, site, emit, setup, io, log, detail } = await fixture();
  io.send = async () => {
    await setup.remove(h.admin, site, id, { intent: randomUUID() });
    return { outcome: "accepted", status: 204 };
  };
  await emit();
  await setup.drain();
  const [row] = (await log()).deliveries;
  assert.ok(row?.removed && row.result === "accepted" && row.next_try === null);
  assert.equal((await detail(row.id)).tries[0]?.status, 204);
});

test("a pause while a try is in flight terminates retries and keeps the actual answer", async () => {
  const { id, emit, setup, io, call, log, detail } = await fixture();
  let count = 0;
  io.send = async () => {
    count++;
    await call(`/${id}/pause`, by(1));
    return { outcome: "not_accepted", status: 503 };
  };
  await emit();
  await setup.drain();
  const [row] = (await log()).deliveries;
  assert.ok(row && row.result === "skipped" && !row.next_try);
  assert.equal((await detail(row.id)).tries[0]?.status, 503);
  await call(`/${id}/resume`, by(2));
  await setup.drain();
  assert.equal(count, 1);
});

test("exhaustion tells current Admins in their inbox, allows repair tests and resumes without rotation", async () => {
  const { id, emit, setup, io, alerts, reader, revoke, call, view, advance } =
    await fixture();
  io.send = async () => ({ outcome: "no_answer" });
  await emit();
  for (let i = 0; i < 11; i++) {
    await setup.drain();
    advance(2 * 86400000);
  }
  assert.equal(alerts.length, 1);
  assert.deepEqual(new Set(alerts[0]), new Set([reader, h.admin]));
  const {
    rows: [notice],
  } = await h.pool.query(
    "SELECT id FROM notification WHERE record_id=$1 AND person_id=$2",
    [id, reader],
  );
  const inbox = await notificationView(h.appPool, reader, notice.id);
  assert.ok(
    inbox &&
      "kind" in inbox &&
      inbox.kind === "webhook_switched_off" &&
      inbox.title === "Kiln",
  );
  await revoke(reader);
  assert.equal(await notificationView(h.appPool, reader, notice.id), null);
  const off = await view();
  assert.equal(off.off?.reason, "failures");
  assert.equal(
    (await call<WebhookTestAnswer>(`/${id}/test`, by(off.version))).outcome,
    "no_answer",
  );
  const resumed = await call<WebhookSaved>(`/${id}/resume`, by(off.version));
  assert.equal(resumed.webhook.secret_issued_at, off.secret_issued_at);
  assert.equal(resumed.webhook.off, null);
});

test("revoking the requesting Admin during a resend releases the claim without posting", async () => {
  const { emit, setup, io, reader, revoke, second, call, log, sent } =
    await fixture();
  await emit();
  await setup.drain();
  const [row] = (await log()).deliveries;
  assert.ok(row);
  const project = io.webhookPayload;
  io.webhookPayload = async (...args) => {
    await revoke(reader);
    return project(...args);
  };
  const ids = [row.id];
  await call("/deliveries/resend", { intent: randomUUID(), ids }, 403, second);
  assert.equal(sent.length, 1);
  io.webhookPayload = project;
  await call("/deliveries/resend", { intent: randomUUID(), ids });
  assert.equal(sent.length, 2);
});

test("resuming before enqueue retains the pause reason and a read-only refusal doesn't consume a send", async () => {
  const { id, emit, setup, io, call, log, sent } = await fixture();
  await call(`/${id}/pause`, by(1));
  await emit();
  await call(`/${id}/resume`, by(2));
  await setup.drain();
  const [row] = (await log()).deliveries;
  assert.equal(row?.skipped, "paused");
  assert.equal(sent.length, 0);
  const request = by(3);
  io.maySend = async () => false;
  await call(`/${id}/test`, request, 409);
  io.maySend = async () => true;
  await call(`/${id}/test`, request);
  assert.equal(sent.length, 1);
});

test("a bulk resend starts independent receivers and preserves the requested ID order", async () => {
  const { site, id, setup, io, emit, log, call } = await fixture();
  const second = await setup.create(h.admin, site, {
    intent: randomUUID(),
    name: "Oven",
    address: "https://oven.example.test",
    events: ["work_reopened"],
    account: { role: "Planner" },
  });
  assert.ok("webhook" in second);
  await emit();
  await setup.drain();
  const entries = (await log()).deliveries;
  const slow = entries.find((row) => row.webhook_id === id);
  const fast = entries.find((row) => row.webhook_id === second.webhook.id);
  assert.ok(slow && fast);
  const ids = [slow.id, fast.id];
  let release!: () => void;
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  let independent = false;
  io.send = async ({ headers }) => {
    if (headers["webhook-id"] === slow.id) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        independent = await Promise.race([
          ready.then(() => true),
          new Promise<boolean>((resolve) => {
            timer = setTimeout(() => resolve(false), 3000);
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
    } else release();
    return { outcome: "accepted", status: 204 };
  };
  const request = { intent: randomUUID(), ids };
  const result = await call<WebhookResent>("/deliveries/resend", request);
  assert.equal(independent, true);
  assert.deepEqual(result.sent, ids);
  assert.deepEqual(result.skipped, []);
});

test("a failed manual resend leaves all ten automatic retries on their original timeline", async () => {
  const { emit, setup, io, call, log, detail, advance, alerts } =
    await fixture();
  io.send = async () => ({ outcome: "not_accepted", status: 503 });
  await emit();
  await setup.drain();
  const [row] = (await log()).deliveries;
  assert.ok(row?.next_try);
  advance(30_000);
  await call("/deliveries/resend", { intent: randomUUID(), ids: [row.id] });
  const pending = await detail(row.id);
  assert.equal(pending.delivery.result, "retry");
  assert.equal(pending.delivery.next_try, row.next_try);
  assert.deepEqual(
    pending.tries.map((t) => t.manual),
    [false, true],
  );

  let elapsed = 30_000;
  let due = 0;
  for (const minutes of [1, 4, 10, 15, 30, 60, 120, 480, 1440, 2160]) {
    due += minutes * 60_000;
    advance(due - elapsed - 1);
    assert.equal(await setup.drain(), 0);
    assert.equal(alerts.length, 0);
    advance(1);
    assert.equal(await setup.drain(), 1);
    elapsed = due;
  }
  const failed = await detail(row.id);
  assert.equal(failed.delivery.result, "failed");
  assert.equal(failed.delivery.attempts, 12);
  assert.equal(failed.tries.filter((t) => !t.manual).length, 11);
  assert.equal(alerts.length, 1);
});

test("a successful manual resend cancels the pending retry", async () => {
  const { emit, setup, io, call, log, detail, advance } = await fixture();
  const accept = io.send;
  io.send = async () => ({ outcome: "no_answer" });
  await emit();
  await setup.drain();
  const [row] = (await log()).deliveries;
  assert.ok(row?.next_try);
  io.send = accept;
  await call("/deliveries/resend", { intent: randomUUID(), ids: [row.id] });
  advance(60_000);
  assert.equal(await setup.drain(), 0);
  const { delivery, tries } = await detail(row.id);
  assert.equal(delivery.result, "accepted");
  assert.equal(delivery.next_try, null);
  assert.deepEqual(
    tries.map((t) => t.manual),
    [false, true],
  );
});

for (const reason of ["paused", "failures"] as const) {
  test(`a failed manual resend preserves the stop when the webhook is switched to ${reason} in flight`, async () => {
    const { id, emit, setup, io, call, log, detail, advance } = await fixture();
    io.send = async () => ({ outcome: "no_answer" });
    await emit();
    await setup.drain();
    const [row] = (await log()).deliveries;
    assert.ok(row?.next_try);
    io.send = async () => {
      if (reason === "paused") await call(`/${id}/pause`, by(1));
      else
        await withActor(h.appPool, "system:webhooks", (tx) =>
          updateRecord(tx, "webhook", id, {
            off_reason: reason,
            off_since: new Date(),
          }),
        );
      await call(`/${id}/resume`, by(2));
      return { outcome: "not_accepted", status: 503 };
    };
    await call("/deliveries/resend", { intent: randomUUID(), ids: [row.id] });
    const { delivery, tries } = await detail(row.id);
    assert.equal(delivery.result, reason === "paused" ? "skipped" : "failed");
    assert.equal(delivery.next_try, null);
    assert.equal(tries[1]?.manual, true);
    assert.equal(tries[1]?.status, 503);
    advance(60_000);
    assert.equal(await setup.drain(), 0);
  });
}
