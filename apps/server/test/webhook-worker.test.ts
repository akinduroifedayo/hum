import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import net from "node:net";
import { after, before, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { withActor } from "@hum/db";
import type { WebhookSettings } from "@hum/session";
import { emitEvent } from "../src/events.ts";
import type { WebhookQueue } from "../src/webhook-delivery.ts";
import {
  createWebhookPoster,
  createWebhookSaveCheck,
  type WebhookConnectionOptions,
} from "../src/webhook-send.ts";
import { createWebhookSetup } from "../src/webhook-setup.ts";
import { startWebhookWorker } from "../src/webhook-worker.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

// The queue as `index.ts` wires it (#1490, #1499; Webhook rules 5, 7 and 8).
// Every address is invented and nothing leaves the process.

const MINUTE = 60_000;
let h: SyncHarness;
before(async () => {
  h = await startSyncHarness();
});
after(() => h?.close());

type Io = Partial<Pick<WebhookQueue, "maySend" | "send" | "webhookPayload">> & {
  install?: "cloud" | "self_host";
};

async function fixture(io: Io = {}) {
  const site = (await h.createSite(`Maple ${randomUUID()}`, [])).id;
  let clock = Date.now();
  const now = () => new Date(clock);
  const sent: Parameters<WebhookQueue["send"]>[0][] = [];
  const delivery = {
    maySend: async () => true,
    webhookPayload: async () => ({ invented: "record" }) as object | null,
    send: async (request) => {
      sent.push(request);
      return { outcome: "accepted", status: 204 };
    },
    ...io,
  } as Pick<WebhookQueue, "maySend" | "send"> &
    Partial<Pick<WebhookQueue, "webhookPayload">>;
  const using = (
    install: "cloud" | "self_host",
    check: ReturnType<typeof createWebhookSaveCheck> = async () => ({
      outcome: "ok",
      needs: "nothing",
    }),
  ) =>
    createWebhookSetup({
      pool: h.appPool,
      install,
      secretKey: key,
      now,
      delivery,
      check,
    });
  const key = randomBytes(32);
  const setup = using(io.install ?? "self_host");
  const settings = (address: string): WebhookSettings => ({
    name: "Line board",
    address,
    events: ["work_reopened"],
    account: { role: "Planner" },
  });
  const add = async (address = "https://hooks.example.test/in") => {
    const id = randomUUID();
    const saved = await setup.create(h.admin, site, {
      intent: id,
      ...settings(address),
    });
    assert.ok("webhook" in saved, JSON.stringify(saved));
    return id;
  };
  const emit = () =>
    withActor(h.appPool, h.admin, (tx) =>
      emitEvent(tx, {
        siteId: site,
        kind: "work_reopened",
        recordId: randomUUID(),
      }),
    );
  const log = async (query = {}) => {
    const answer = await setup.deliveries(h.admin, site, query);
    assert.ok("deliveries" in answer, JSON.stringify(answer));
    return answer;
  };
  return {
    site,
    setup,
    using,
    delivery,
    settings,
    sent,
    add,
    emit,
    log,
    by: (version = 1) => ({ intent: randomUUID(), version }),
    advance: (ms: number) => {
      clock += ms;
    },
  };
}

test("without a payload, tests and pauses work, no event is read and a resend is refused", async () => {
  const { setup, delivery, add, emit, log, by, sent, site } = await fixture();
  const payload = delivery.webhookPayload;
  delivery.webhookPayload = undefined;
  assert.equal(startWebhookWorker(setup), undefined);
  const id = await add();
  const tested = await setup.test(h.admin, site, id, by());
  assert.ok("outcome" in tested && tested.outcome === "accepted");
  assert.ok(
    "webhook" in (await setup.changeState(h.admin, site, id, by(1), "pause")),
  );
  assert.ok(
    "webhook" in (await setup.changeState(h.admin, site, id, by(2), "resume")),
  );
  const [row] = (await log()).deliveries;
  assert.ok(row);
  assert.deepEqual(
    await setup.resend(h.admin, site, { intent: randomUUID(), ids: [row.id] }),
    { error: "delivery_unavailable" },
  );

  await emit();
  await assert.rejects(setup.drain(), /delivery_unavailable/);
  const waiting = await h.pool.query(
    `SELECT r.read_at FROM hum_event_read r JOIN hum_event e ON e.id=r.event_id
     WHERE r.reader='webhooks' AND e.site_id=$1`,
    [site],
  );
  assert.deepEqual(waiting.rows, [{ read_at: null }]);
  assert.equal(sent.length, 1, "only the test was sent");
  assert.equal((await log()).total, 1);

  delivery.webhookPayload = payload;
  await setup.drain();
  assert.equal(sent.length, 2);
  assert.equal((await log()).total, 2);
});

test("the worker lets no receiver hold up another, stops cleanly, and says only what kind of error it met", async (t) => {
  const { setup, delivery, add, emit, sent, log } = await fixture();
  const said: unknown[][] = [];
  t.mock.method(console, "error", (...args: unknown[]) => said.push(args));
  const stuck = await add("https://stuck.example.test/in");
  await add("https://quick.example.test/in");
  await emit();
  await emit();
  await emit();
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  delivery.send = async (request) => {
    sent.push(request);
    if (request.address.includes("stuck")) await held;
    return { outcome: "accepted", status: 200 };
  };
  const worker = startWebhookWorker(setup, 5);
  assert.ok(worker);
  const until = async (done: () => boolean | Promise<boolean>) => {
    for (let i = 0; i < 400; i++) {
      if (await done()) return;
      await delay(10);
    }
    assert.fail("timed out");
  };
  const to = (host: string) =>
    sent.filter((r) => r.address.includes(host)).length;
  await until(() => to("quick") === 3);
  assert.equal(to("stuck"), 1, "one at a time to the same receiver");

  // Stopping waits for what is being sent, and remembers its answer.
  let stopped = false;
  const stopping = worker.stop().then(() => {
    stopped = true;
  });
  await emit();
  await delay(50);
  assert.equal(stopped, false);
  release();
  await stopping;
  assert.equal(to("quick"), 3);
  const { deliveries } = await log({ webhook_id: stuck });
  assert.equal(deliveries.filter((d) => d.result === "accepted").length, 1);

  const canary = randomBytes(12).toString("hex");
  delivery.webhookPayload = async () => {
    throw new TypeError(`https://stuck.example.test/${canary}`);
  };
  const failing = startWebhookWorker(setup, 5);
  await until(() => said.length > 0);
  await failing?.stop();
  assert.ok(!JSON.stringify(said).includes(canary));
  assert.match(String(said[0]?.[1]), /^TypeError$/);
});

test("a slow payload keeps its claim, so its send can't lose it", async () => {
  const { setup, delivery, add, emit, sent, log, advance } = await fixture();
  await add();
  await emit();
  const payload = delivery.webhookPayload;
  assert.ok(payload);
  let slow = true;
  delivery.webhookPayload = async (...args) => {
    if (slow) advance(50_000);
    slow = false;
    return payload(...args);
  };
  const send = delivery.send;
  delivery.send = async (request) => {
    // The sender's own deadline, and another worker looking for work.
    advance(15_000);
    await setup.drain();
    return send(request);
  };
  await setup.drain();
  assert.equal(sent.length, 1);
  const [row] = (await log()).deliveries;
  assert.equal(row?.result, "accepted");
  assert.equal(row?.attempts, 1);
});

test("a send that outlived its claim is still in the log and in the answer", async () => {
  const { setup, site, delivery, add, emit, log, advance } = await fixture();
  await add();
  await emit();
  delivery.webhookPayload = async () => null;
  await setup.drain();
  delivery.webhookPayload = async () => ({ invented: "record" });
  const [row] = (await log()).deliveries;
  assert.equal(row?.result, "skipped");
  delivery.send = async () => {
    advance(2 * MINUTE);
    await setup.drain(); // Frees every claim that ran out.
    return { outcome: "not_accepted", status: 503 };
  };
  const answer = await setup.resend(h.admin, site, {
    intent: randomUUID(),
    ids: [row.id],
  });
  assert.ok("sent" in answer, JSON.stringify(answer));
  assert.deepEqual(answer.sent, [row.id]);
  const detail = await setup.delivery(h.admin, site, row.id);
  assert.ok("tries" in detail);
  assert.deepEqual(
    detail.tries.map((x) => [x.status, x.manual]),
    [[503, true]],
  );
  assert.equal(detail.delivery.attempts, 1);
});

test("a resend waits its turn behind another delivery to the same receiver", async () => {
  const { setup, site, delivery, add, emit, sent, log } = await fixture();
  await add();
  await emit();
  await setup.drain();
  const [first] = (await log()).deliveries;
  assert.ok(first);
  await emit();
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let started!: () => void;
  const busy = new Promise<void>((resolve) => {
    started = resolve;
  });
  const send = delivery.send;
  delivery.send = async (request) => {
    delivery.send = send;
    started();
    await held;
    return send(request);
  };
  const draining = setup.drain();
  await busy;
  const resending = setup.resend(h.admin, site, {
    intent: randomUUID(),
    ids: [first.id],
  });
  await delay(300);
  release();
  await draining;
  assert.deepEqual(await resending, {
    sent: [first.id],
    skipped: [],
    replayed: false,
  });
  assert.equal(sent.length, 3);
});

test("Hum Cloud never reaches a private address, whatever is stored or asked", async () => {
  const dialled: string[] = [];
  const loopback: WebhookConnectionOptions = {
    resolve: async () => ["10.20.0.7"],
    connect: ({ host }) => {
      dialled.push(host);
      const socket = new net.Socket();
      setImmediate(() => socket.destroy(new Error("not dialled in a test")));
      return socket;
    },
  };
  const f = await fixture({
    install: "cloud",
    send: createWebhookPoster(loopback),
  });
  const { site, setup, using, settings, add, emit, log, by } = f;
  // As a restore from a self-host install brings it: allowed, with plain http.
  const self = using("self_host");
  const allow = {
    intent: randomUUID(),
    private_addresses: "http" as const,
    version: 0,
  };
  assert.ok(
    "setting" in (await self.changePrivateAddresses(h.admin, site, allow)),
  );
  const id = await add("http://board.example.test/in");

  assert.deepEqual(
    await setup.changePrivateAddresses(h.admin, site, {
      ...allow,
      intent: randomUUID(),
      version: 1,
    }),
    { error: "cloud_install" },
  );
  assert.deepEqual(await setup.privateAddresses(h.admin, site), {
    setting: null,
  });
  const checked = using("cloud", createWebhookSaveCheck(loopback));
  for (const [address, reason] of [
    ["http://board.example.test/in", "https_required"],
    ["https://board.example.test/in", "private_address"],
  ] as const)
    assert.deepEqual(
      await checked.create(h.admin, site, {
        intent: randomUUID(),
        ...settings(address),
      }),
      { error: "address_refused", reason },
    );
  // One saved before, inside the network.
  const secure = await add("https://board.example.test/in");
  await emit();
  await setup.drain();
  assert.ok("outcome" in (await setup.test(h.admin, site, id, by())));
  assert.ok("outcome" in (await setup.test(h.admin, site, secure, by())));
  const failed = (await log({ result: ["failed", "retry"] })).deliveries;
  assert.deepEqual(failed.map((d) => d.refusal).sort(), [
    "https_required",
    "https_required",
    "private_address",
    "private_address",
  ]);
  const ids = failed.map((d) => d.id);
  assert.deepEqual(
    await setup.resend(h.admin, site, { intent: randomUUID(), ids }),
    { sent: ids, skipped: [], replayed: false },
  );
  assert.deepEqual(dialled, []);

  // The same row on self-host does reach it, so the install is what stops it.
  await self.test(h.admin, site, id, by());
  assert.deepEqual(dialled, ["10.20.0.7"]);
});
