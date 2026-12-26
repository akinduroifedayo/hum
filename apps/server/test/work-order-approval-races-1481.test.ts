import assert from "node:assert/strict";
import { it } from "node:test";
import { type ActorTx, setAuditContext } from "@hum/db";
import { lockApprovals } from "../src/approval-rules.ts";
import {
  applyWorkOrderCommand,
  applyWorkOrderUpdate,
} from "../src/work-orders.ts";
import {
  answer,
  call,
  cost,
  edit,
  h,
  history,
  id,
  make,
  ok,
  push,
  rule,
  rules,
  schedule,
  site,
  start,
  statusOf,
  WAITING,
  writeAs,
} from "./approval-harness.ts";

// A start against an edit that asks for approval, and against the rule being
// switched off (#1481), each on its own database connection.

/** Runs `first`, lets `second` reach the lock `first` holds, then lets both finish. */
async function overlap<A, B>(
  who: string,
  first: (tx: ActorTx) => Promise<A>,
  second: () => Promise<B>,
): Promise<[A, B]> {
  let later: Promise<B> | undefined;
  const done = await writeAs(who, async (tx) => {
    const result = await first(tx);
    later = second();
    await blocked(1);
    return result;
  });
  return [done, await (later as Promise<B>)];
}

/** Waits until this many connections to this test's database wait for a lock. */
async function blocked(count: number): Promise<void> {
  const until = Date.now() + 10_000;
  for (;;) {
    const { rows } = await h.pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pg_stat_activity
       WHERE datname = current_database() AND wait_event_type = 'Lock'`,
    );
    if ((rows[0]?.n ?? 0) >= count) return;
    assert.ok(Date.now() < until, "nothing waited for the lock");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const begin = (order: string) => (tx: ActorTx) =>
  applyWorkOrderCommand(tx, id("Technician"), order, {
    kind: "start",
    from: "scheduled",
  });
const startedEvents = async (order: string) =>
  (
    await h.pool.query(
      "SELECT 1 FROM work_order_event WHERE work_order_id = $1 AND to_status = 'in_progress'",
      [order],
    )
  ).rows.length;

/** What must hold however a start and an ask overlap. */
async function noUnmarkedStart(): Promise<void> {
  const { rows } = await h.pool.query(
    `SELECT w.code FROM work_order_approval a JOIN work_order w ON w.id = a.work_order_id
     WHERE a.state = 'waiting' AND a.started_event_id IS NULL
       AND EXISTS (SELECT 1 FROM work_order_event e
                   WHERE e.work_order_id = w.id AND e.to_status = 'in_progress')`,
  );
  assert.deepEqual(rows, []);
}

it("refuses a start that waited for an edit crossing a rule", async () => {
  await rule("Big jobs", { cost_over: 2500 });
  const order = await make();
  await schedule(order);
  const [, sent] = await overlap(
    id("Planner"),
    (tx) =>
      applyWorkOrderUpdate(tx, id("Planner"), order, { estimated_cost: 3000 }),
    () => answer(start(order)),
  );
  assert.deepEqual(sent, WAITING);
  assert.equal(await statusOf(order), "scheduled");
  assert.deepEqual(await history(order), ["Big jobs waiting"]);
});

it("marks work started before an edit crossing a rule that waited for the start", async () => {
  await rule("Big jobs", { cost_over: 2500 });
  const order = await make();
  await schedule(order);
  const [begun] = await overlap(id("Technician"), begin(order), () =>
    cost(order, 3000),
  );
  assert.ok("row" in begun);
  assert.equal(await statusOf(order), "in_progress");
  assert.deepEqual(await history(order), ["Big jobs waiting started"]);
});

it("never leaves started work waiting unmarked, whichever comes first", async () => {
  await rule("Big jobs", { cost_over: 2500 });
  const orders = await Promise.all(Array.from({ length: 8 }, () => make()));
  for (const order of orders) await schedule(order);
  const seen = new Set<string>();
  for (const order of orders) {
    const [begun] = await Promise.all([
      answer(start(order)),
      cost(order, 3000),
    ]);
    const [status] = begun;
    assert.ok(status === 200 || status === 409, String(begun));
    const waits = await history(order);
    assert.deepEqual(waits, [
      status === 200 ? "Big jobs waiting started" : "Big jobs waiting",
    ]);
    seen.add(String(status));
  }
  assert.ok(seen.size > 0);
  await noUnmarkedStart();
});

it("starts work whose rule is switched off while the start waits", async () => {
  const by = await rule("Everything");
  const order = await make();
  await schedule(order);
  let off: Promise<unknown> | undefined;
  let begun: ReturnType<typeof answer> | undefined;
  // Holding the approval's row stops the switch-off half way, with its lock
  // taken and nothing committed; the start then waits for that lock.
  await writeAs(id("Admin"), async (tx) => {
    await tx.client.query(
      "SELECT 1 FROM work_order_approval WHERE work_order_id = $1 FOR UPDATE",
      [order],
    );
    off = rules("PATCH", `/${by}`, { enabled: false });
    await blocked(1);
    begun = answer(start(order));
    await blocked(2);
  });
  await off;
  assert.deepEqual(await begun, [200, "in_progress"]);
  assert.deepEqual(await history(order), ["Everything ended rule_off"]);
});

it("keeps that work started first when its rule is switched off after", async () => {
  const by = await rule("Everything");
  const order = await make();
  await schedule(order);
  await overlap(
    id("Technician"),
    async (tx) => {
      await setAuditContext(tx, {
        device: {
          id: "approval-phone",
          changeId: "approval-start",
          madeAt: null,
          madeOffline: true,
        },
      });
      return begin(order)(tx);
    },
    () => rules("PATCH", `/${by}`, { enabled: false }),
  );
  assert.equal(await statusOf(order), "in_progress");
  assert.deepEqual(await history(order), ["Everything ended rule_off started"]);
  await noUnmarkedStart();
});

it("refuses a start sent while the switch-off hasn't begun, then lets it go", async () => {
  const by = await rule("Everything");
  const order = await make();
  await schedule(order);
  await writeAs(id("Technician"), async (tx) => {
    assert.deepEqual(await begin(order)(tx), {
      error: "work_order_waiting_approval",
    });
  });
  await rules("PATCH", `/${by}`, { enabled: false });
  assert.deepEqual(await answer(start(order)), [200, "in_progress"]);
});

it("lets work orders be raised at once, and doesn't deadlock on settings", async () => {
  await rule("Everything");
  await writeAs(id("Admin"), async (tx) => {
    await lockApprovals(tx, site, "work_order");
    await make();
  });
});

/** All a refused start could have written. */
const written = async (order: string) =>
  (
    await h.pool.query(
      `SELECT w.version, w.status, w.status_since,
              (SELECT count(*) FROM work_order_event WHERE work_order_id = w.id) AS events,
              (SELECT count(*) FROM work_order_time WHERE work_order_id = w.id) AS timers,
              (SELECT count(*) FROM hum_event) AS sent,
              (SELECT json_agg(a.version) FROM work_order_approval a WHERE a.work_order_id = w.id) AS approvals
       FROM work_order w WHERE w.id = $1`,
      [order],
    )
  ).rows[0];

it("asks for a stale edit that crosses a rule, and refuses a start from a stale screen", async () => {
  await rule("Safety work", { work_type: "safety" });
  const order = await make();
  await schedule(order);
  const stale = await ok(
    call("Technician", "GET", `/api/work-orders/${order}`),
  );
  assert.equal(stale.work_order.approval, null);

  await edit(order, { title: "Replace press seal and guard" });
  const late = await push(
    {
      op: "update",
      record_id: order,
      fields: { work_type: "safety" },
      base: { work_type: stale.work_order.version },
    },
    "Planner",
  );
  assert.equal(late.outcome, "applied", JSON.stringify(late));
  assert.deepEqual(await history(order), ["Safety work waiting"]);

  const before = await written(order);
  assert.deepEqual(await answer(start(order)), WAITING);
  const sent = await push({
    record_id: order,
    fields: { kind: "start", from: stale.work_order.status },
  });
  assert.deepEqual(
    [sent.outcome, (sent as { detail?: string }).detail],
    ["refused", "work_order_waiting_approval"],
  );
  assert.deepEqual(await written(order), before);
  assert.equal(await startedEvents(order), 0);
});
