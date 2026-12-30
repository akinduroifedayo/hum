import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { after, before, type TestContext, test } from "node:test";
import {
  type ActorTx,
  createRecord,
  removeRecord,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type AuditFilter,
  type AutomationRuleInput,
  can,
  type RuleCallSkip,
  roles,
} from "@hum/session";
import pg from "pg";
import { createAuditService } from "../src/audit.ts";
import {
  runAutomationRules,
  type TakeAction,
} from "../src/automation-engine.ts";
import { createAutomationRulesService } from "../src/automation-rules.ts";
import { createMetersService } from "../src/meters.ts";
import { dispatchEvents } from "../src/notifications.ts";
import {
  callWebhook,
  drainWebhooks,
  startWebhooks,
} from "../src/webhook-delivery.ts";
import { webhookPayload } from "../src/webhook-payload.ts";
import { insertWorkOrder } from "../src/work-orders.ts";
import { automationSteps, webhookSteps } from "./automation-steps.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

/** A rule's call to a webhook, through the engine and the webhook worker to a stub receiver: nothing leaves the test (#1503). */

const minute = 60_000;
let h: SyncHarness;
let steps: Awaited<ReturnType<typeof automationSteps>>;
let hooks: ReturnType<typeof webhookSteps>;
let rules: ReturnType<typeof createAutomationRulesService>;
let planner: string;
let technician: string;
let ahead = 0;
const now = () => new Date(Date.now() + ahead);

before(async () => {
  h = await startSyncHarness();
  steps = automationSteps(h.appPool, h.pool);
  hooks = webhookSteps(h.appPool, h.admin, now);
  rules = createAutomationRulesService({ pool: h.appPool });
  planner = await h.person("Sample Planner");
  technician = await h.person("Sample Technician");
});
after(() => h?.close());

const as = <T>(actor: string, fn: (tx: ActorTx) => Promise<T>) =>
  withActor(h.appPool, actor, fn);

let plants = 100;
async function plant() {
  const { id: site } = await h.createSite(
    `Example Plant ${++plants}`,
    [planner],
    ["Planner"],
  );
  const make = (table: string, values: Record<string, unknown>) =>
    as(
      h.admin,
      async (tx) =>
        (await createRecord(tx, table, { site_id: site, ...values })).id,
    );
  const line = await make("location", { name: "Line 3" });
  const pump = await make("asset", { name: "Feed pump", location_id: line });
  return { site, line, pump };
}
type Plant = Awaited<ReturnType<typeof plant>>;

/** A work order raised here, and the event it wrote. */
async function raise(at: Plant, quiet = false) {
  const { id } = await as(planner, async (tx) => {
    if (quiet)
      await tx.client.query("SELECT set_config('hum.quiet', 'true', true)");
    return insertWorkOrder(tx, planner, at.site, {
      asset_id: at.pump,
      location_id: at.line,
      title: "Seal leaks",
      work_type: "breakdown",
      sub_type_id: null,
      description: null,
      estimated_hours: null,
      urgency: "normal",
    });
  });
  const { rows } = await h.pool.query<{ id: string }>(
    "SELECT id FROM hum_event WHERE record_id = $1 AND kind = 'work_order_created'",
    [id],
  );
  return { order: id, event: rows[0]?.id ?? "" };
}

const calling = (
  webhook: string,
  over: Partial<AutomationRuleInput> = {},
): AutomationRuleInput => ({
  name: "Line 3 breakdowns",
  event: "work_order_created",
  conditions: [],
  actions: [{ kind: "webhook", webhook }],
  ...over,
});

const stop = (webhook: string, reason: string | null) =>
  as(h.admin, (tx) =>
    updateRecord(tx, "webhook", webhook, {
      off_reason: reason,
      off_since: reason ? now() : null,
    }),
  );
const subscribe = (webhook: string, events: string[]) =>
  as(h.admin, (tx) => updateRecord(tx, "webhook", webhook, { events }));

const remove = async (site: string, webhook: string) =>
  assert.ok(
    !(
      "error" in
      (await hooks.setup.remove(h.admin, site, webhook, {
        intent: randomUUID(),
      }))
    ),
  );

type Queue = Parameters<typeof drainWebhooks>[0];
const queue = (over: Partial<Queue> = {}, sent: string[] = []): Queue => ({
  pool: h.appPool,
  setup: hooks.setup,
  now,
  maySend: async () => true,
  webhookPayload: async (_, { event }) => ({ type: event.kind }),
  send: async ({ headers }) => {
    sent.push(headers["webhook-id"]);
    return { outcome: "accepted", status: 204 };
  },
  ...over,
});
/** One pass of the webhook worker. Returns the IDs it sent. */
async function drain(over: Partial<Queue> = {}) {
  const sent: string[] = [];
  await drainWebhooks(queue(over, sent));
  return sent;
}

const log = async (webhook: string) =>
  (
    await h.pool.query<{
      id: string;
      event_id: string;
      state: string;
      skipped: string | null;
      stopped_by: string | null;
      attempts: number;
    }>(
      `SELECT id, event_id, state, skipped, stopped_by, attempts
       FROM webhook_delivery WHERE webhook_id = $1 ORDER BY created_at`,
      [webhook],
    )
  ).rows;
const didAt = async (site: string) =>
  (
    await h.pool.query<{ did: unknown }>(
      "SELECT did FROM automation_rule_run WHERE site_id = $1 ORDER BY created_at",
      [site],
    )
  ).rows.map((run) => run.did);
const called = (webhook: string, skipped: RuleCallSkip | null = null) => [
  { kind: "webhook", webhook, skipped },
];

/** Waits until a connection of this database is held up by a lock. */
async function held() {
  for (const end = Date.now() + 5_000; Date.now() < end; ) {
    const { rows } = await h.pool.query(
      `SELECT count(*)::int AS n FROM pg_stat_activity
       WHERE datname = current_database() AND wait_event_type = 'Lock'`,
    );
    if (rows[0].n > 0) return;
  }
  assert.fail("a call should be waiting on a lock");
}

test("a rule calls a webhook that asks for no events, once however often it is delivered, and it keeps its ID through a retry", async () => {
  const at = await plant();
  const hook = await hooks.add(at.site);
  await raise(at);
  await steps.addOn(planner, at.site, calling(hook));
  const { event } = await raise(at);
  assert.deepEqual(await drain(), [], "only the rule asks for it");

  await steps.deliver([event]);
  await steps.deliver([event]);
  const refused: string[] = [];
  await drain({
    send: async ({ headers }) => {
      refused.push(headers["webhook-id"]);
      return { outcome: "not_accepted", status: 503 };
    },
  });
  ahead += minute;
  assert.deepEqual(await drain(), refused);
  assert.equal(refused.length, 1);
  await steps.deliver([event]);
  assert.deepEqual(await drain(), []);

  const [delivery, ...others] = await log(hook);
  assert.deepEqual(others, []);
  assert.equal(delivery?.event_id, event);
  assert.equal(delivery?.state, "accepted");
  assert.equal(delivery?.id, refused[0]);
  assert.deepEqual(await didAt(at.site), [called(hook)]);
});

test("two rules and the webhook's own events send one call, whichever comes first or at once", async () => {
  const at = await plant();
  const hook = await hooks.add(at.site, "Line board", ["work_order_created"]);
  await steps.addOn(planner, at.site, calling(hook));
  await steps.addOn(planner, at.site, calling(hook, { name: "Second" }));

  const orders = [
    async (event: string) => {
      await steps.deliver([event]);
      return drain();
    },
    async (event: string) => {
      const sent = await drain();
      await steps.deliver([event]);
      return [...sent, ...(await drain())];
    },
    async (event: string) => {
      const [, first] = await Promise.all([steps.deliver([event]), drain()]);
      return [...first, ...(await drain())];
    },
  ];
  for (const [i, order] of orders.entries()) {
    const { event } = await raise(at);
    const sent = await order(event);
    const entries = await log(hook);
    assert.equal(entries.length, i + 1);
    assert.deepEqual(sent, [entries[i]?.id], `order ${i}`);
  }
  assert.deepEqual(
    await didAt(at.site),
    Array.from({ length: 6 }, () => called(hook)),
  );
});

test("a rule and the webhooks' reader that meet on one event wait for each other", async () => {
  const at = await plant();
  const hook = await hooks.add(at.site, "Line board", ["work_order_created"]);
  await steps.addOn(planner, at.site, calling(hook));
  const { event } = await raise(at);
  let draining: Promise<string[]> | undefined;
  const take: TakeAction = async (tx, { id, rule }) => {
    const call = await callWebhook(tx.client, {
      site: rule.site_id,
      event,
      run: id,
      webhook: hook,
    });
    draining = drain();
    await held();
    return call;
  };
  await steps.deliver([event], take);
  const sent = [...((await draining) ?? []), ...(await drain())];
  assert.deepEqual(
    (await log(hook)).map((d) => [d.id, d.state]),
    [[sent[0], "accepted"]],
  );
  assert.equal(sent.length, 1);
});

test("dropping the event from a webhook stops its own delivery, not a rule's call", async () => {
  const at = await plant();
  const events = ["work_order_created"];
  const office = await hooks.add(at.site, "Office", events);
  const both = await hooks.add(at.site, "Line board", events);
  const late = await hooks.add(at.site, "Stores board", events);
  await steps.addOn(planner, at.site, calling(both));
  await steps.addOn(planner, at.site, calling(late, { name: "Late" }));
  const { event } = await raise(at);

  await drain({
    webhookPayload: async () => {
      for (const hook of [office, both, late]) await subscribe(hook, []);
      return {};
    },
  });
  for (const hook of [office, both, late])
    assert.match(
      (await log(hook))[0]?.skipped ?? "",
      /^(changed|unsubscribed)$/,
    );
  const before = await log(both);
  await steps.deliver([event]);
  const sent = await drain();
  assert.equal(sent.length, 2);
  assert.ok(sent.includes(before[0]?.id ?? ""), "under the same ID");
  assert.equal((await log(office))[0]?.state, "skipped");
  assert.deepEqual(await didAt(at.site), [called(both), called(late)]);
});

test("a rule's call that arrives while the webhook's own delivery is being given up is still sent", async () => {
  const at = await plant();
  const hook = await hooks.add(at.site, "Line board", ["work_order_created"]);
  await steps.addOn(planner, at.site, calling(hook));
  const { event } = await raise(at);
  const first = await drain({
    webhookPayload: async () => {
      await subscribe(hook, []);
      await steps.deliver([event]);
      return {};
    },
  });
  assert.deepEqual(first, []);
  assert.equal((await drain()).length, 1);
  assert.deepEqual(await didAt(at.site), [called(hook)]);
});

test("a webhook paused, switched off or removed is not called, and the run says why", async () => {
  const at = await plant();
  const hook = await hooks.add(at.site);
  await steps.addOn(planner, at.site, calling(hook));
  const expected: unknown[] = [];
  const run = async (event: string, skipped: RuleCallSkip | null) => {
    await steps.deliver([event]);
    assert.equal((await drain()).length, skipped ? 0 : 1, String(skipped));
    expected.push(called(hook, skipped));
    assert.deepEqual(await didAt(at.site), expected);
  };

  await stop(hook, "paused");
  await run((await raise(at)).event, "paused");
  // Paused when it happened, on again since: a pause is never caught up.
  const missed = await raise(at);
  await stop(hook, null);
  await run(missed.event, "paused");
  // Paused and on again after it happened, before the rules ran.
  const between = await raise(at);
  await stop(hook, "paused");
  await stop(hook, null);
  await run(between.event, "paused");
  await run((await raise(at)).event, null);
  await stop(hook, "failures");
  await run((await raise(at)).event, "off");
  await stop(hook, "restore");
  await run((await raise(at)).event, "off");
  await stop(hook, null);
  const last = await raise(at);
  await remove(at.site, hook);
  await run(last.event, "removed");
});

test("a call stopped after the rule ran and before it was sent corrects the run, under its rule and author", async () => {
  const at = await plant();
  const hook = await hooks.add(at.site);
  const rule = await steps.addOn(planner, at.site, calling(hook));
  const cases: [RuleCallSkip, () => Promise<Partial<Queue>>][] = [
    [
      "paused",
      async () => {
        await stop(hook, "paused");
        await stop(hook, null);
        return {};
      },
    ],
    ["workspace", async () => ({ maySend: async () => false })],
    ["no_access", async () => ({ webhookPayload: async () => null })],
    [
      "paused",
      async () => ({
        webhookPayload: async () => {
          await stop(hook, "paused");
          await stop(hook, null);
          return {};
        },
      }),
    ],
  ];
  for (const [i, [why, stops]] of cases.entries()) {
    await steps.deliver([(await raise(at)).event]);
    assert.deepEqual((await didAt(at.site))[i], called(hook));
    assert.deepEqual(await drain(await stops()), []);
    assert.deepEqual((await didAt(at.site))[i], called(hook, why), why);
  }

  const { rows: trail } = await h.pool.query(
    `SELECT a.action, source, source_id, source_name, source_by_id, source_by_role
     FROM audit_entry a JOIN automation_rule_run r ON r.id = a.record_id
     WHERE a.table_name = 'automation_rule_run' AND r.site_id = $1`,
    [at.site],
  );
  assert.equal(trail.length, cases.length * 3, "made, ran and corrected");
  for (const { action, ...from } of trail)
    assert.deepEqual(
      from,
      {
        source: "automation_rule",
        source_id: rule,
        source_name: "Line 3 breakdowns",
        source_by_id: planner,
        source_by_role: "Planner",
      },
      action,
    );

  // Once sent, a later pause changes the delivery alone.
  await steps.deliver([(await raise(at)).event]);
  await drain({ send: async () => ({ outcome: "no_answer" }) });
  await stop(hook, "paused");
  await drain();
  assert.deepEqual((await didAt(at.site)).at(-1), called(hook));
});

async function loseAutomaticAnswer(t: TestContext, hook: string) {
  const received: string[] = [];
  let status = 204;
  const receiver = createServer((request, response) => {
    received.push(request.url ?? "");
    response.writeHead(status).end();
  });
  receiver.listen(0, "127.0.0.1");
  t.after(() => {
    receiver.close();
  });
  await once(receiver, "listening");
  const address = receiver.address();
  assert.ok(address && typeof address !== "string");
  const post = async (id: string, answer: number) => {
    status = answer;
    const response = await fetch(`http://127.0.0.1:${address.port}/${id}`, {
      method: "POST",
    });
    return response.status;
  };
  const pool = new pg.Pool({ ...h.appPool.options });
  t.after(async () => {
    if (!pool.ending) await pool.end();
  });
  const jobs = await startWebhooks(
    queue({
      pool,
      send: async ({ headers }) => {
        const accepted = await post(headers["webhook-id"], 204);
        // Lose the worker before it can persist the receiver's answer.
        await pool.end();
        return { outcome: "accepted", status: accepted };
      },
    }),
  );
  await assert.rejects(Promise.all(jobs), /pool.*end/i);
  const [delivery] = await log(hook);
  assert.ok(delivery);
  assert.deepEqual(received, [`/${delivery.id}`]);
  assert.equal(delivery.attempts, 0);
  ahead += 2 * minute;
  return { deliveryId: delivery.id, post, received };
}

async function loseDispatch(t: TestContext, hook: string) {
  await loseAutomaticAnswer(t, hook);
  await stop(hook, "paused");
  assert.deepEqual(await drain(), []);
  assert.deepEqual(await drain(), []);
  assert.equal((await log(hook))[0]?.attempts, 0);
}

const namedSnapshot =
  "Hum couldn’t confirm the call to Line board before automatic retries stopped.";
const unnamedSnapshot =
  "Hum couldn’t confirm a webhook call before automatic retries stopped.";

test("a pause after a lost dispatch leaves the call unconfirmed, even with no recorded try", async (t) => {
  const at = await plant();
  const hook = await hooks.add(at.site, "Line board");
  await as(h.admin, (tx) =>
    createRecord(tx, "site_member", {
      site_id: at.site,
      person_id: technician,
      roles: ["Technician"],
    }),
  );
  await steps.addOn(planner, at.site, calling(hook));
  const { event, order } = await raise(at);
  await steps.deliver([event]);
  const { deliveryId } = await loseAutomaticAnswer(t, hook);
  const active = await hooks.setup.delivery(h.admin, at.site, deliveryId);
  assert.ok("tries" in active);
  assert.equal(active.delivery.possible_dispatch, true);
  assert.ok(active.delivery.next_try);
  assert.deepEqual(active.tries, []);

  await stop(hook, "paused");
  assert.deepEqual(await drain(), []);
  assert.deepEqual(await drain(), []);
  const paused = await hooks.setup.delivery(h.admin, at.site, deliveryId);
  assert.ok("tries" in paused);
  assert.equal(paused.delivery.possible_dispatch, true);
  assert.equal(paused.delivery.next_try, null);
  assert.equal(paused.delivery.attempts, 0);
  assert.deepEqual(paused.tries, []);
  assert.deepEqual(await didAt(at.site), [called(hook, "unconfirmed")]);

  const audit = createAuditService({ pool: h.appPool });
  const action = async (reader: string) => {
    const page = await audit.page(reader, at.site, {
      table: "work_order",
      record: order,
      source: "Automation rule",
    });
    if ("error" in page) assert.fail(page.error);
    return page.entries[0]?.action;
  };
  assert.equal(await action(planner), namedSnapshot);
  assert.equal(await action(technician), unnamedSnapshot);
});

for (const late of ["accepted", "refused"] as const) {
  test(`a late ${late} result stays in the delivery log without changing either rule’s history`, async (t) => {
    const at = await plant();
    const { site } = at;
    const hook = await hooks.add(site, "Line board");
    const target = await hooks.setup.deliveryTarget(hook);
    assert.ok("accountId" in target);
    const names = ["First call", "Second call"];
    const ids = [];
    for (const name of names)
      ids.push(await steps.addOn(planner, site, calling(hook, { name })));
    const { event, order } = await raise(at);
    await steps.deliver([event]);
    const { deliveryId, post, received } = await loseAutomaticAnswer(t, hook);
    await drainWebhooks(
      queue({
        send: async ({ headers }) => ({
          outcome: "not_accepted",
          status: await post(headers["webhook-id"], 503),
        }),
      }),
      { deliveryId, siteId: site, personId: h.admin },
    );

    // Pause and resume after dispatch. Hold finish's row lock until another
    // worker has expired the lease and written the two corrections.
    const blocker = await h.pool.connect();
    const history = async () =>
      (
        await h.pool.query(
          `SELECT a.id,a.after_value FROM audit_entry a
           JOIN automation_rule_run r ON r.id=a.record_id
           WHERE a.table_name='automation_rule_run' AND r.site_id=$1 ORDER BY a.id`,
          [site],
        )
      ).rows;
    const jobs = await startWebhooks(
      queue({
        send: async ({ headers }) => {
          const result =
            late === "accepted"
              ? {
                  outcome: "accepted" as const,
                  status: await post(headers["webhook-id"], 204),
                }
              : { outcome: "refused" as const, reason: "too_large" as const };
          await stop(hook, "paused");
          await stop(hook, null);
          await blocker.query("BEGIN");
          await blocker.query("SELECT FROM webhook WHERE id=$1 FOR UPDATE", [
            hook,
          ]);
          return result;
        },
      }),
    );
    let corrected: Awaited<ReturnType<typeof history>>;
    try {
      await held();
      ahead += 2 * minute;
      assert.deepEqual(await drain(), []);
      assert.deepEqual(
        await didAt(site),
        ids.map(() => called(hook, "unconfirmed")),
      );
      corrected = await history();
      assert.equal(
        corrected.length,
        6,
        "created, ran and corrected once per rule",
      );
    } finally {
      await blocker.query("ROLLBACK");
      blocker.release();
      await Promise.all(jobs);
    }
    assert.deepEqual(await drain(), []);
    assert.deepEqual(await history(), corrected);
    assert.deepEqual(
      received,
      Array(late === "accepted" ? 3 : 2).fill(`/${deliveryId}`),
    );
    const detail = await hooks.setup.delivery(h.admin, site, deliveryId);
    assert.ok("tries" in detail);
    assert.equal(
      detail.delivery.result,
      late === "accepted" ? "accepted" : "skipped",
    );
    assert.equal(detail.delivery.outcome, late);
    assert.equal(detail.delivery.possible_dispatch, undefined);
    assert.equal(detail.delivery.next_try, null);
    assert.deepEqual(
      detail.tries.map((x) => [x.manual, x.outcome, x.status, x.refusal]),
      [
        [true, "not_accepted", 503, null],
        [
          false,
          late,
          late === "accepted" ? 204 : null,
          late === "refused" ? "too_large" : null,
        ],
      ],
    );
    const audit = createAuditService({ pool: h.appPool });
    for (const [reader, sentence] of [
      [planner, namedSnapshot],
      [target.accountId, unnamedSnapshot],
    ] as const) {
      for (const id of ids) {
        const page = await rules.runs(reader, site, id, null);
        assert.ok("runs" in page);
        assert.deepEqual(
          page.runs.map((run) => run.did),
          [sentence],
        );
      }
    }
    const activity = { table: "work_order", record: order } as const;
    for (const [reader, filter, sentence] of [
      [h.admin, {}, namedSnapshot],
      [planner, activity, namedSnapshot],
      [target.accountId, activity, unnamedSnapshot],
    ] as const) {
      const page = await audit.page(reader, site, {
        ...filter,
        source: "Automation rule",
      });
      if ("error" in page) assert.fail(page.error);
      assert.equal(page.entries.length, 4);
      assert.deepEqual(
        page.entries
          .filter((e) => e.action === sentence)
          .map((e) => e.actorName)
          .sort(),
        names,
      );
    }
    const csv = await audit.startExport(h.admin, site, {});
    assert.ok("csv" in csv);
    assert.equal(csv.csv.split(namedSnapshot).length - 1, 2);
  });
}

for (const [status, pauseFirst, joinAfter] of [
  [503, false, false],
  [204, false, false],
  [503, true, false],
  [204, true, false],
  [503, false, true],
  [204, false, true],
] as const) {
  test(`lost dispatch, manual ${status} ${pauseFirst ? "after" : "before"} pause, rule joins ${joinAfter ? "after" : "before"} resend`, async (t) => {
    const at = await plant();
    const hook = await hooks.add(at.site, "Line board", ["work_order_created"]);
    await steps.addOn(planner, at.site, calling(hook));
    const { event } = await raise(at);
    if (!joinAfter) await steps.deliver([event]);
    const { deliveryId } = await loseAutomaticAnswer(t, hook);
    if (pauseFirst) {
      await stop(hook, "paused");
      await stop(hook, null);
    }
    const sent: string[] = [];
    await drainWebhooks(
      queue({
        send: async ({ headers }) => {
          sent.push(headers["webhook-id"]);
          return status === 204
            ? { outcome: "accepted", status }
            : { outcome: "not_accepted", status };
        },
      }),
      { deliveryId, siteId: at.site, personId: h.admin },
    );
    assert.deepEqual(sent, [deliveryId]);
    if (joinAfter) await steps.deliver([event]);
    const immediate = joinAfter && status === 204;
    assert.deepEqual(await didAt(at.site), [
      called(hook, immediate ? "unconfirmed" : null),
    ]);
    if (!pauseFirst) await stop(hook, "paused");
    assert.deepEqual(await Promise.all([drain(), drain()]), [[], []]);
    if (!pauseFirst) await stop(hook, null);
    assert.deepEqual(await drain(), []);
    assert.deepEqual(await didAt(at.site), [called(hook, "unconfirmed")]);
    const detail = await hooks.setup.delivery(h.admin, at.site, deliveryId);
    assert.ok("tries" in detail);
    assert.equal(detail.delivery.possible_dispatch, undefined);
    assert.deepEqual(
      detail.tries.map((x) => [x.manual, x.status]),
      [[true, status]],
    );
    const tries = await h.pool.query(
      "SELECT manual,status FROM webhook_try WHERE delivery_id=$1",
      [deliveryId],
    );
    assert.deepEqual(tries.rows, [{ manual: true, status }]);
    const trail = await h.pool.query(
      `SELECT FROM audit_entry a JOIN automation_rule_run r ON r.id=a.record_id
       WHERE a.table_name='automation_rule_run' AND r.site_id=$1`,
      [at.site],
    );
    assert.equal(
      trail.rowCount,
      immediate ? 2 : 3,
      "made, ran, at most one correction",
    );
  });
}

test("a recorded automatic try between manual answers keeps the queued action", async (t) => {
  const at = await plant();
  const hook = await hooks.add(at.site);
  await steps.addOn(planner, at.site, calling(hook));
  await steps.deliver([(await raise(at)).event]);
  const { deliveryId } = await loseAutomaticAnswer(t, hook);
  const resend = { deliveryId, siteId: at.site, personId: h.admin };
  const failed = queue({
    send: async () => ({ outcome: "not_accepted", status: 503 }),
  });
  await drainWebhooks(failed, resend);
  await drainWebhooks(failed);
  await stop(hook, "paused");
  await stop(hook, null);
  await drainWebhooks(queue(), resend);
  assert.deepEqual(await drain(), []);
  assert.deepEqual(await didAt(at.site), [called(hook)]);
  const tries = await h.pool.query(
    "SELECT manual,status FROM webhook_try WHERE delivery_id=$1 ORDER BY attempt",
    [deliveryId],
  );
  assert.deepEqual(tries.rows, [
    { manual: true, status: 503 },
    { manual: false, status: 503 },
    { manual: true, status: 204 },
  ]);
});

test("a rule joining a paused subscription after a lost dispatch sees the same uncertainty", async (t) => {
  const at = await plant();
  const hook = await hooks.add(at.site, "Line board", ["work_order_created"]);
  await steps.addOn(planner, at.site, calling(hook));
  const { event } = await raise(at);
  await loseDispatch(t, hook);
  await steps.deliver([event]);
  assert.deepEqual(await didAt(at.site), [called(hook, "unconfirmed")]);
  assert.deepEqual(await drain(), []);
  assert.equal((await log(hook)).length, 1);
});

test("nothing is sent before a run commits, and a run that fails leaves no delivery", async (t) => {
  t.mock.method(console, "error", () => {});
  const at = await plant();
  const hook = await hooks.add(at.site);
  await steps.addOn(planner, at.site, calling(hook));
  const { event } = await raise(at);
  let meanwhile: Promise<string[]> | undefined;
  const fails: TakeAction = async (tx, { id, rule }) => {
    await callWebhook(tx.client, {
      site: rule.site_id,
      event,
      run: id,
      webhook: hook,
    });
    meanwhile = drain();
    await Promise.race([meanwhile, held()]);
    throw new Error("stopped partway");
  };
  await steps.deliver([event], fails);
  assert.deepEqual(await meanwhile, []);
  assert.deepEqual(await log(hook), []);
  assert.deepEqual(await didAt(at.site), []);
  assert.deepEqual(await drain(), []);

  await steps.deliver([event]);
  assert.equal((await drain()).length, 1);
});

test("a pause under way when the rule runs is seen by its call", async () => {
  const at = await plant();
  const hook = await hooks.add(at.site);
  await steps.addOn(planner, at.site, calling(hook));
  const { event } = await raise(at);
  await steps.deliver([]);
  await h.pool.query(
    `UPDATE hum_event_read SET read_at = NULL, ready_at = now()
     WHERE reader = 'automation_rules' AND event_id = $1`,
    [event],
  );
  const running = await as(h.admin, async (tx) => {
    await updateRecord(tx, "webhook", hook, {
      off_reason: "paused",
      off_since: now(),
    });
    const run = runAutomationRules(h.appPool, { limit: 1 });
    await held();
    return { run };
  });
  await running.run;
  assert.deepEqual(await drain(), []);
  assert.deepEqual(await didAt(at.site), [called(hook, "paused")]);
});

test("each try checks the webhook's account again, and a rule whose author lost their role calls nothing", async () => {
  const at = await plant();
  const hook = await hooks.add(at.site);
  await steps.addOn(planner, at.site, calling(hook));
  await steps.deliver([(await raise(at)).event]);
  await drain({ send: async () => ({ outcome: "no_answer" }) });
  const target = await hooks.setup.deliveryTarget(hook);
  assert.ok("accountId" in target);
  await as(h.admin, (tx) =>
    updateRecord(tx, "person", target.accountId, {
      access_ended_at: now(),
      access_ended_by: h.admin,
    }),
  );
  ahead += minute;
  assert.deepEqual(await drain(), []);
  assert.equal((await log(hook))[0]?.skipped, "no_access");
  // It was called once, so the run keeps saying so.
  assert.deepEqual(await didAt(at.site), [called(hook)]);

  const next = await raise(at);
  await steps.deliver([next.event]);
  await drain();
  assert.deepEqual((await didAt(at.site))[1], called(hook, "no_access"));

  const missed = await raise(at);
  const { rows } = await h.pool.query<{ id: string }>(
    "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
    [at.site, planner],
  );
  await as(h.admin, (tx) => removeRecord(tx, "site_member", rows[0]?.id ?? ""));
  await steps.deliver([missed.event]);
  assert.equal((await didAt(at.site)).length, 2);
  assert.equal((await log(hook)).length, 2);
});

test("an import calls nothing, and an event or queued call from before a restore is never sent", async () => {
  const at = await plant();
  const hook = await hooks.add(at.site);
  await steps.addOn(planner, at.site, calling(hook));
  assert.equal((await raise(at, true)).event, "", "an import writes no event");

  const queued = await raise(at);
  await steps.deliver([queued.event]);
  await h.pool.query("UPDATE sync_epoch SET id = gen_random_uuid()");
  assert.deepEqual(await drain(), []);
  assert.equal((await log(hook))[0]?.attempts, 0);
});

test("only this site's webhooks can be picked, by name and state alone, by someone who may build rules", async () => {
  const at = await plant();
  const elsewhere = await hooks.add((await plant()).site, "Elsewhere");
  const hook = await hooks.add(at.site);
  const paused = await hooks.add(at.site, "Stores board");
  const removed = await hooks.add(at.site, "Old board");
  await stop(paused, "paused");
  await remove(at.site, removed);
  await steps.addOn(planner, at.site, calling(hook));

  const list = await rules.list(planner, at.site);
  assert.ok("rules" in list);
  assert.deepEqual(list.choices?.webhook, [
    {
      id: hook,
      code: null,
      name: "Line board",
      work_type: null,
      parent_id: null,
      meter: null,
      state: "on",
    },
    {
      id: paused,
      code: null,
      name: "Stores board",
      work_type: null,
      parent_id: null,
      meter: null,
      state: "paused",
    },
  ]);
  assert.doesNotMatch(JSON.stringify(list), /example\.test|whsec|Elsewhere/);
  for (const webhook of [elsewhere, removed, randomUUID(), "one"])
    assert.deepEqual(
      await rules.add(planner, at.site, {
        id: randomUUID(),
        ...calling(webhook),
      }),
      { error: "invalid", field: "actions" },
    );
  for (const webhook of [elsewhere, randomUUID()])
    assert.deepEqual(
      await rules.preview(planner, at.site, {
        ...calling(webhook),
      }),
      { error: "invalid", field: "actions" },
    );

  await as(h.admin, (tx) =>
    createRecord(tx, "site_member", {
      site_id: at.site,
      person_id: technician,
      roles: ["Technician"],
    }),
  );
  assert.deepEqual(await rules.list(technician, at.site), {
    error: "role_refused",
  });
});

test("the record and the audit trail show each call with its rule and author, and name the webhook only to someone who may build rules", async () => {
  const at = await plant();
  const hook = await hooks.add(at.site);
  const other = await hooks.add(at.site, "Stores board");

  await as(h.admin, (tx) =>
    createRecord(tx, "site_member", {
      site_id: at.site,
      person_id: technician,
      roles: ["Technician"],
    }),
  );
  await steps.addOn(
    planner,
    at.site,
    calling(hook, {
      actions: [
        { kind: "webhook", webhook: hook },
        { kind: "webhook", webhook: other },
        { kind: "notify", people: [planner], roles: [], crews: [] },
      ],
    }),
  );
  const { event, order } = await raise(at);
  await stop(other, "paused");
  await steps.deliver([event]);
  await stop(hook, "paused");
  await drain();

  const audit = createAuditService({ pool: h.appPool });
  const shown = async (reader: string, filter: AuditFilter) => {
    const page = await audit.page(reader, at.site, {
      ...filter,
      source: "Automation rule",
    });
    if ("error" in page) assert.fail(page.error);
    return page.entries;
  };
  const activity = { table: "work_order", record: order } as const;
  const [corrected, ran, ...rest] = await shown(planner, activity);
  assert.deepEqual(rest, []);
  assert.ok(corrected && ran);
  assert.equal(
    ran.action,
    "Call to Line board queued, Notice raised by rule “Line 3 breakdowns”. Stores board wasn’t called: it is paused.",
  );
  assert.equal(corrected.action, "Line board wasn’t called: it is paused.");
  for (const entry of [ran, corrected]) {
    assert.equal(entry.table, "work_order");
    assert.equal(entry.recordId, order);
    assert.equal(entry.activityKind, "Work");
    assert.deepEqual(entry.fields, []);
    assert.equal(entry.actorName, "Line 3 breakdowns");
    assert.deepEqual(entry.sourceBy, {
      name: "Sample Planner",
      role: "Planner",
      company: false,
    });
  }
  assert.deepEqual(
    (await shown(h.admin, {})).map((e) => e.action),
    [corrected.action, ran.action],
  );

  const agent = await as(h.admin, async (tx) => {
    const { rows } = await tx.client.query<{ id: string }>(
      "SELECT account_id AS id FROM webhook WHERE id = $1",
      [hook],
    );
    return rows[0]?.id ?? "";
  });
  for (const reader of [technician, agent]) {
    const entries = await shown(reader, activity);
    assert.deepEqual(
      entries.map((e) => e.action),
      [
        "A webhook wasn’t called.",
        "Webhook call queued, Notice raised by rule “Line 3 breakdowns”. A webhook wasn’t called.",
      ],
    );
    assert.doesNotMatch(
      JSON.stringify(entries),
      new RegExp(`${hook}|${other}|board|example`),
    );
  }
  const csv = await audit.startExport(h.admin, at.site, {});
  assert.ok("csv" in csv);
  assert.match(csv.csv, /Line board wasn’t called: it is paused\./);
  assert.doesNotMatch(csv.csv, new RegExp(`${hook}|board\\.example`));

  const agentView = await rules.list(agent, at.site);
  assert.ok("rules" in agentView);
  assert.deepEqual(agentView.rules[0]?.actions[0], {
    kind: "webhook",
    webhook: null,
  });
  assert.doesNotMatch(
    JSON.stringify(agentView),
    new RegExp(`${hook}|${other}|board`),
  );
});

test("one rule raises work, tells people and calls a webhook once however often it is delivered, and a stopped call corrects its own part alone", async () => {
  const at = await plant();
  const hook = await hooks.add(at.site);
  await steps.addOn(
    planner,
    at.site,
    calling(hook, {
      event: "meter_reading_confirmed",
      actions: [
        {
          kind: "raise_work_order",
          title: "Check the hot bearing",
          work_type: "corrective",
          urgency: "high",
        },
        { kind: "webhook", webhook: hook },
        { kind: "notify", people: [planner], roles: [], crews: [] },
      ],
    }),
  );
  const { id: meter } = await as(h.admin, (tx) =>
    createRecord(tx, "meter", {
      site_id: at.site,
      asset_id: at.pump,
      name: "Bearing temperature",
      kind: "counter",
      unit: "°C",
    }),
  );
  const read = async (value: number, minutesAgo: number) => {
    const id = randomUUID();
    const answer = await createMetersService(h.appPool).record(
      planner,
      at.site,
      meter,
      {
        id,
        value,
        source: "typed",
        recorded_at: new Date(Date.now() - minutesAgo * minute).toISOString(),
      },
    );
    assert.ok(!("error" in answer), JSON.stringify(answer));
    const { rows } = await h.pool.query<{ id: string }>(
      "SELECT id FROM hum_event WHERE record_id = $1 AND kind = 'meter_reading_confirmed'",
      [id],
    );
    return rows[0]?.id ?? assert.fail("no confirmation");
  };
  const parts = async () =>
    (await didAt(at.site)).map((did) =>
      (did as { kind: string; skipped?: string | null }[]).map(
        ({ kind, skipped }) => (skipped ? `${kind}: ${skipped}` : kind),
      ),
    );

  const first = await read(91, 9);
  await steps.deliver([first]);
  await steps.deliver([first]);
  assert.deepEqual(await parts(), [["raise_work_order", "webhook", "notify"]]);
  const [ran] = (await didAt(at.site)) as { kind: string }[][];
  await stop(hook, "paused");
  assert.deepEqual(await drain(), []);
  assert.deepEqual(
    (await didAt(at.site))[0],
    ran?.map((one) =>
      one.kind === "webhook" ? { ...one, skipped: "paused" } : one,
    ),
  );

  // The correction came later, and a key still reads which rule raised the work.
  const { rows: made } = await h.pool.query<{
    id: string;
    title: string;
    account: string;
  }>(
    `SELECT o.id, o.title, w.account_id AS account FROM work_order o, webhook w
     WHERE o.site_id = $1 AND w.id = $2`,
    [at.site, hook],
  );
  assert.equal(made.length, 1);
  const work = made[0] ?? assert.fail();
  assert.equal(work.title, "Check the hot bearing");
  const page = await createAuditService({ pool: h.appPool }).page(
    work.account,
    at.site,
    { table: "work_order", record: work.id, source: "Automation rule" },
  );
  assert.ok("entries" in page, JSON.stringify(page));
  assert.ok(page.entries.length > 0);
  for (const entry of page.entries)
    assert.equal(entry.actorName, "Line 3 breakdowns", entry.action);

  // The next reading's call goes with the words a webhook really gets.
  await stop(hook, null);
  await steps.deliver([await read(92, 5)]);
  const bodies: unknown[] = [];
  const real: Partial<Queue> = {
    webhookPayload: async (pool, input) => {
      const body = await webhookPayload(pool, input);
      bodies.push(body?.type);
      return body;
    },
  };
  assert.equal((await drain(real)).length, 1);
  assert.deepEqual(await drain(real), []);
  assert.deepEqual(bodies, ["meter_reading_confirmed"]);
});

test("a webhook hears of the work a rule raises, and only people get the rule's notice (Event rules 1)", async () => {
  const at = await plant();
  const hook = await hooks.add(at.site, "Line board", ["work_order_created"]);
  await steps.addOn(
    planner,
    at.site,
    calling(hook, {
      event: "asset_changed",
      actions: [
        {
          kind: "raise_work_order",
          title: "Check the guard",
          work_type: "corrective",
          urgency: "normal",
        },
        { kind: "notify", people: [planner], roles: [], crews: [] },
      ],
    }),
  );
  await as(h.admin, (tx) =>
    updateRecord(tx, "asset", at.pump, { name: "Feed pump 2" }),
  );
  const { rows: changed } = await h.pool.query<{ id: string }>(
    "SELECT id FROM hum_event WHERE record_id = $1 AND kind = 'asset_changed'",
    [at.pump],
  );
  await steps.deliver(changed.map(({ id }) => id));

  const { rows: caused } = await h.pool.query<{ id: string; kind: string }>(
    `SELECT id, kind FROM hum_event
     WHERE site_id = $1 AND caused_by_rule IS NOT NULL ORDER BY kind`,
    [at.site],
  );
  assert.deepEqual(
    caused.map(({ kind }) => kind),
    ["automation_rule_notice", "work_order_created"],
  );
  const types: unknown[] = [];
  const sent = await drain({
    webhookPayload: async (pool, input) => {
      const body = await webhookPayload(pool, input);
      types.push(body?.type);
      return body;
    },
  });
  assert.equal(sent.length, 1);
  assert.deepEqual(types, ["work_order_created"]);
  assert.deepEqual(
    (await log(hook)).map(({ event_id, state }) => [event_id, state]),
    [[caused[1]?.id, "accepted"]],
  );

  await dispatchEvents(h.appPool);
  const { rows: told } = await h.pool.query(
    "SELECT person_id FROM notification WHERE site_id = $1 AND kind = 'automation_rule_notice'",
    [at.site],
  );
  assert.deepEqual(told, [{ person_id: planner }]);
});

test("the preview counts the calls and says why there are none, and writes and sends nothing", async () => {
  const at = await plant();
  const [on, paused, off, blind] = await Promise.all(
    ["Line board", "Stores board", "Old board", "Gate board"].map((name) =>
      hooks.add(at.site, name),
    ),
  );
  assert.ok(on && paused && off && blind);
  await stop(paused, "paused");
  await stop(off, "failures");
  const target = await hooks.setup.deliveryTarget(blind);
  assert.ok("accountId" in target);
  await as(h.admin, (tx) =>
    updateRecord(tx, "person", target.accountId, {
      access_ended_at: now(),
      access_ended_by: h.admin,
    }),
  );
  await raise(at);
  await raise(at);
  await steps.deliver([]);
  const written = async () =>
    (
      await h.pool.query(
        `SELECT (SELECT count(*) FROM webhook_delivery) AS deliveries,
                (SELECT count(*) FROM webhook_event) AS events,
                (SELECT count(*) FROM automation_rule_run) AS runs,
                (SELECT count(*) FROM hum_event) AS raised,
                (SELECT count(*) FROM audit_entry) AS audited`,
      )
    ).rows[0];
  const before = await written();
  const webhooks = [on, paused, off, blind];
  const preview = await rules.preview(planner, at.site, {
    ...calling(on),
    actions: webhooks.map((webhook) => ({ kind: "webhook", webhook })),
  });
  assert.ok("calls" in preview, JSON.stringify(preview));
  assert.deepEqual(preview.calls, [
    { webhook: on, name: "Line board", calls: 2, skipped: null },
    { webhook: paused, name: "Stores board", calls: 0, skipped: "paused" },
    { webhook: off, name: "Old board", calls: 0, skipped: "off" },
    { webhook: blind, name: "Gate board", calls: 0, skipped: "no_access" },
  ]);
  assert.deepEqual(await written(), before);
  assert.deepEqual(await drain(), []);
});

test("an edited rule calls the webhook it named when the event was written", async () => {
  const at = await plant();
  const was = await hooks.add(at.site);
  const is = await hooks.add(at.site, "Stores board");
  const rule = await steps.addOn(planner, at.site, calling(was));
  const { event } = await raise(at);
  await steps.edit(planner, at.site, rule, {
    actions: [{ kind: "webhook", webhook: is }],
  });
  await steps.deliver([event]);
  assert.equal((await drain()).length, 1);
  assert.equal((await log(was))[0]?.state, "accepted");
  assert.deepEqual(await log(is), []);
  assert.deepEqual(await didAt(at.site), [called(was)]);
});

test("the running worker corrects a stopped call by its next pass, and keeps sending when it can't", async (t) => {
  const at = await plant();
  const hook = await hooks.add(at.site);
  await steps.addOn(planner, at.site, calling(hook));
  const pass = async (over: Partial<Queue> = {}) => {
    const sent: string[] = [];
    await Promise.all(await startWebhooks(queue(over, sent)));
    return sent;
  };
  await steps.deliver([(await raise(at)).event]);
  assert.deepEqual(await pass({ maySend: async () => false }), []);
  assert.deepEqual(await didAt(at.site), [called(hook)]);

  const { event } = await raise(at);
  await steps.deliver([event]);
  const said = t.mock.method(console, "error", () => {});
  await h.pool.query(
    "ALTER TABLE automation_rule_run ADD CONSTRAINT broken CHECK (did::text NOT LIKE '%workspace%') NOT VALID",
  );
  try {
    assert.equal((await pass()).length, 1);
  } finally {
    await h.pool.query(
      "ALTER TABLE automation_rule_run DROP CONSTRAINT broken",
    );
  }
  assert.equal(said.mock.callCount(), 1);
  assert.deepEqual(await didAt(at.site), [called(hook), called(hook)]);
  assert.deepEqual(await pass(), []);
  assert.deepEqual(await didAt(at.site), [
    called(hook, "workspace"),
    called(hook),
  ]);
});

test("the log forgets a call after 30 days, and the run keeps it", async () => {
  const at = await plant();
  const hook = await hooks.add(at.site);
  await steps.addOn(planner, at.site, calling(hook));
  await steps.deliver([(await raise(at)).event]);
  assert.equal((await drain()).length, 1);
  await h.pool.query(
    "UPDATE webhook_delivery SET created_at = created_at - interval '31 days' WHERE webhook_id = $1",
    [hook],
  );
  await drain();
  assert.deepEqual(await log(hook), []);
  assert.deepEqual(await didAt(at.site), [called(hook)]);
});

test("a webhook that may not hear of an event is not called, and other rules go on", async () => {
  const at = await plant();
  const hook = await hooks.add(at.site);
  const { event } = await raise(at);
  // No rule starts from an agent's event today; the queue still says no for itself.
  await h.pool.query(
    "UPDATE hum_event SET record_table = 'agent' WHERE id = $1",
    [event],
  );
  const run = randomUUID();
  const call = { site: at.site, event, run, webhook: hook };
  assert.deepEqual(
    await as(h.admin, (tx) => callWebhook(tx.client, call)),
    called(hook, "no_access")[0],
  );
  assert.deepEqual(await log(hook), []);
});

test("an action that doesn't read stops neither the change nor the site's other webhooks", async (t) => {
  t.mock.method(console, "error", () => {});
  const at = await plant();
  const hook = await hooks.add(at.site, "Line board", ["work_order_created"]);
  const good = await hooks.add(at.site, "Stores board");
  const rule = await steps.addOn(planner, at.site, calling(good));
  const other = await steps.addOn(
    planner,
    at.site,
    calling(good, { name: "Second" }),
  );
  await as(h.admin, (tx) =>
    updateRecord(tx, "automation_rule", rule, {
      actions: JSON.stringify([
        { kind: "webhook", webhook: "one" },
        { kind: "webhook" },
      ]),
    }),
  );
  const { event } = await raise(at);
  await steps.deliver([event]);
  assert.equal((await drain()).length, 2);
  assert.equal((await log(hook))[0]?.state, "accepted");
  assert.equal((await log(good))[0]?.state, "accepted");
  const { rows } = await h.pool.query(
    "SELECT rule_id FROM automation_rule_run WHERE site_id = $1",
    [at.site],
  );
  assert.deepEqual(rows, [{ rule_id: other }]);
});

test("the rule's own list of runs, and its entry in the audit trail, name its webhooks to people alone", async () => {
  const at = await plant();
  const hook = await hooks.add(at.site);
  const other = await hooks.add(at.site, "Stores board");
  await stop(other, "paused");
  const rule = await steps.addOn(
    planner,
    at.site,
    calling(hook, {
      actions: [
        { kind: "webhook", webhook: hook },
        { kind: "webhook", webhook: other },
      ],
    }),
  );
  await steps.deliver([(await raise(at)).event]);
  const target = await hooks.setup.deliveryTarget(hook);
  assert.ok("accountId" in target);
  const audit = createAuditService({ pool: h.appPool });
  const ran = async (reader: string) => {
    const page = await rules.runs(reader, at.site, rule, null);
    assert.ok("runs" in page);
    return page.runs.map((run) => run.did);
  };
  assert.deepEqual(await ran(planner), [
    "Call to Line board queued. Stores board wasn’t called: it is paused.",
  ]);
  assert.deepEqual(await ran(target.accountId), [
    "Webhook call queued. A webhook wasn’t called.",
  ]);
  const trail = await audit.page(h.admin, at.site, {});
  if ("error" in trail) assert.fail(trail.error);
  assert.match(
    JSON.stringify(trail.entries),
    /Call Line board · Call Stores board/,
  );
});

test("an Admin is told which of the site's rules call a webhook, and nobody else is", async () => {
  const at = await plant();
  const far = await plant();
  const hook = await hooks.add(at.site);
  const other = await hooks.add(at.site, "Stores board");
  const elsewhere = await hooks.add(far.site, "Line board");
  const callers = async (site: string, webhook: string) => {
    const answer = await hooks.setup.detail(h.admin, site, webhook);
    assert.ok("webhook" in answer, JSON.stringify(answer));
    const listed = await hooks.setup.list(h.admin, site);
    assert.ok(!("error" in listed));
    assert.deepEqual(
      listed.webhooks.find(({ id }) => id === webhook)?.called_by,
      answer.webhook.called_by,
    );
    return answer.webhook.called_by.map(({ name }) => name);
  };
  assert.deepEqual(await callers(at.site, hook), []);

  const on = await steps.addOn(planner, at.site, calling(hook));
  await steps.add(
    planner,
    at.site,
    calling(hook, {
      name: "Never on",
      actions: [
        { kind: "webhook", webhook: other },
        { kind: "webhook", webhook: hook },
      ],
    }),
  );
  const gone = await steps.add(
    planner,
    at.site,
    calling(hook, { name: "Removed" }),
  );
  const newer = await steps.add(
    planner,
    at.site,
    calling(hook, { name: "From a newer Hum" }),
  );
  const broken = await steps.add(
    planner,
    at.site,
    calling(hook, { name: "Broken" }),
  );
  await steps.addOn(
    planner,
    far.site,
    calling(elsewhere, { name: "Far away" }),
  );
  const set = (id: string, values: Record<string, unknown>) =>
    as(h.admin, (tx) => updateRecord(tx, "automation_rule", id, values));
  await as(h.admin, (tx) => removeRecord(tx, "automation_rule", gone));
  await set(newer, { event: "a_later_event", name: "From a\u0007 newer Hum" });
  await set(broken, { actions: JSON.stringify(["one", { kind: "webhook" }]) });

  assert.deepEqual(await callers(at.site, hook), [
    "Line 3 breakdowns",
    "Never on",
    "From a\ufffd newer Hum",
  ]);
  assert.deepEqual(await callers(at.site, other), ["Never on"]);
  assert.deepEqual(await callers(far.site, elsewhere), ["Far away"]);

  // Whoever may ask about webhooks may read the rules, and no one else asks.
  for (const role of roles)
    assert.ok(
      !can(role, "setUpWebhooks") || can(role, "buildAutomationRules"),
      role,
    );
  const farAdmin = await h.person("Sample Far Admin");
  await as(h.admin, (tx) =>
    createRecord(tx, "site_member", {
      site_id: far.site,
      person_id: farAdmin,
      roles: ["Admin"],
    }),
  );
  for (const [reader, site, error] of [
    [planner, at.site, "role_refused"],
    [farAdmin, at.site, "not_found"],
    [farAdmin, far.site, "not_found"],
  ] as const)
    assert.deepEqual(await hooks.setup.detail(reader, site, hook), { error });

  // Removing it leaves the rule, which then calls nothing.
  const { event } = await raise(at);
  await remove(at.site, hook);
  await steps.deliver([event]);
  await drain();
  assert.deepEqual(await log(hook), []);
  assert.deepEqual(await didAt(at.site), [called(hook, "removed")]);
  const kept = (await steps.rules(planner, at.site)).find(
    ({ id }) => id === on,
  );
  assert.equal(kept?.refs[0]?.gone, true);
});

test("every stopped call corrects its run before the log forgets it, however many a restore brought", async () => {
  const at = await plant();
  const pair = [
    await hooks.add(at.site),
    await hooks.add(at.site, "Stores board"),
  ];
  for (const hook of pair) await steps.addOn(planner, at.site, calling(hook));
  const events: string[] = [];
  for (let i = 0; i < 51; i++) events.push((await raise(at)).event);
  await steps.deliver(events);
  for (const hook of pair) await stop(hook, "paused");
  const { rows: old } = await h.pool.query<{ id: string }>(
    `UPDATE webhook_delivery SET created_at = created_at - interval '31 days'
     WHERE webhook_id = ANY ($1) RETURNING id`,
    [pair],
  );
  assert.equal(old.length, 102);
  const sent = await drain();
  assert.ok(old.every(({ id }) => !sent.includes(id)));
  assert.deepEqual(await log(pair[0] ?? ""), []);
  const did = await didAt(at.site);
  assert.equal(did.length, 102);
  assert.ok(did.every((one) => JSON.stringify(one).includes("paused")));
});
