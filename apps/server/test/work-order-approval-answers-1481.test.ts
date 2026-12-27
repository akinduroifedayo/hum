import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "node:test";
import { setAuditContext, withActor } from "@hum/db";
import { applyWorkOrderUpdate, insertWorkOrder } from "../src/work-orders.ts";
import {
  answer,
  approvalOf,
  at,
  byKey,
  call,
  cost,
  detailOf,
  edit,
  guestOn,
  h,
  history,
  id,
  input,
  line,
  listAt,
  make,
  move,
  objectAt,
  ok,
  outcomeOf,
  press,
  push,
  receiptOf,
  rowOf,
  rule,
  rules,
  schedule,
  send,
  site,
  start,
  statusOf,
  textAt,
  WAITING,
  writeAs,
} from "./approval-harness.ts";

// What each answer says of an approval (#1481): null where Hum looked and
// none waits, no key where it didn't look, and only that it holds to a guest.

type Answered = Record<string, unknown>;

/** Every staff answer whose rows are work orders with a status or a start. */
const says: Record<string, (order: string) => Promise<Answered>> = {
  detail: async (order) =>
    objectAt(
      await ok(call("Technician", "GET", `/api/work-orders/${order}`)),
      "work_order",
    ),
  list: async (order) =>
    rowOf(
      listAt(
        await ok(call("Planner", "GET", `/api/sites/${site}/work-orders`)),
        "work_orders",
      ),
      order,
    ),
  "the asset's work": async (order) =>
    rowOf(
      listAt(
        await ok(call("Planner", "GET", `/api/assets/${press}/work-orders`)),
        "work_orders",
      ),
      order,
    ),
  "an edit's": async (order) =>
    objectAt(
      await ok(
        call("Planner", "PATCH", `/api/work-orders/${order}`, {
          description: `Seen ${randomUUID()}`,
        }),
      ),
      "work_order",
    ),
  "Home's site work": async (order) =>
    rowOf(
      listAt(
        await ok(
          call("Manager", "GET", `/api/sites/${site}/monitor/assigned_work`),
        ),
        "data",
        "orders",
      ),
      order,
    ),
};

/** Answers that don't look: a key's, a phone's rows, and lists that read no approval. */
const silent: Record<string, (order: string) => Promise<Answered>> = {
  "a key's detail": async (order) =>
    objectAt(
      (await send(byKey(), "GET", `/api/work-orders/${order}`)).body,
      "work_order",
    ),
  "a key's list": async (order) =>
    rowOf(
      listAt(
        (await send(byKey(), "GET", `/api/sites/${site}/work-orders`)).body,
        "work_orders",
      ),
      order,
    ),
  "a key's list for an asset": async (order) =>
    rowOf(
      listAt(
        (await send(byKey(), "GET", `/api/assets/${press}/work-orders`)).body,
        "work_orders",
      ),
      order,
    ),
  "a sync pull": async (order) => {
    const pulled = await ok(
      call("Technician", "POST", "/api/sync/pull", { cursors: {} }),
    );
    const rows = listAt(pulled, "pages").flatMap((page) =>
      listAt(page, "rows").map((sent) => objectAt(sent, "row")),
    );
    return rowOf(rows, order);
  },
  backlog: async (order) =>
    rowOf(
      listAt(
        await ok(call("Planner", "GET", `/api/sites/${site}/backlog`)),
        "orders",
      ),
      order,
    ),
};

it("says null where it looked and none waits, and leaves out what it didn't read", async () => {
  await rule("Safety work", { work_type: "safety" });
  const free = await make();
  const waiting = await make({ work_type: "safety" });
  for (const order of [free, waiting]) await schedule(order);
  // Backlog is work with no day yet.
  const unplanned = await make();
  const unplannedWaiting = await make({ work_type: "safety" });
  const asked = await approvalOf(waiting);
  assert.ok(asked);

  for (const [name, read] of Object.entries(says)) {
    assert.equal((await read(free)).approval, null, name);
    assert.deepEqual((await read(waiting)).approval, asked, name);
  }
  for (const [name, read] of Object.entries(silent)) {
    const [none, some] =
      name === "backlog" ? [unplanned, unplannedWaiting] : [free, waiting];
    for (const order of [none, some]) {
      const row = await read(order);
      assert.ok(!("approval" in row), name);
    }
  }
});

it("says it in crew home and in every command's answer", async () => {
  await rule("Safety work", { work_type: "safety" });
  const order = await make({ work_type: "safety", urgency: "emergency" });
  await schedule(order);
  const made = await ok(
    call("Planner", "POST", `/api/sites/${site}/work-orders`, input()),
  );
  assert.equal(at(made, "work_order", "approval"), null);

  const begun = await ok(start(order));
  const asked = objectAt(begun, "work_order", "approval");
  assert.equal(asked.started_before, true);
  const path = `/api/work-orders/${order}`;
  const hold = () =>
    ok(
      move("Technician", order, "hold", {
        from: "in_progress",
        reason_key: "parts",
        note: null,
      }),
    );
  const held = await hold();
  const answers = [
    held,
    await ok(
      move("Technician", order, "resume", {
        hold_id: detailOf(held).holds.at(-1)?.id,
      }),
    ),
    at(
      await ok(call("Technician", "POST", `${path}/time`, { kind: "start" })),
      "detail",
    ),
    await ok(
      call("Technician", "PATCH", `${path}/close-out`, { note: "Done" }),
    ),
  ];
  // A Supervisor's crew home names work on hold.
  await hold();
  const home = await ok(
    call("Supervisor", "GET", `/api/sites/${site}/monitor/crew`),
  );
  assert.deepEqual(
    rowOf(listAt(home, "data", "orders"), order).approval,
    asked,
  );
  for (const sent of answers)
    assert.deepEqual(at(sent, "work_order", "approval"), asked);
});

it("tells a guest only that a start is held, on their own work", async () => {
  await rule("Everything");
  const urgent = await make({ urgency: "emergency" });
  const theirs = await make();
  await schedule(urgent);
  const guest = await guestOn(urgent);
  const read = await guest.call("GET", `/api/work-orders/${urgent}`);
  assert.equal(
    at(read.body, "work_order", "approval"),
    null,
    "emergency holds nothing",
  );
  const other = await guest.call("GET", `/api/work-orders/${theirs}`);
  assert.deepEqual([other.status, other.body], [404, { error: "not_found" }]);
  const tried = await guest.call("POST", `/api/work-orders/${theirs}/start`, {
    from: "scheduled",
  });
  assert.deepEqual([tried.status, tried.body], [404, { error: "not_found" }]);
});

it("refuses a guest whose screen still said nothing holds it", async () => {
  await rule("Big jobs", { cost_over: 2500 });
  const order = await make();
  await schedule(order);
  const guest = await guestOn(order);
  const seen = await guest.call("GET", `/api/work-orders/${order}`);
  assert.equal(at(seen.body, "work_order", "approval"), null);
  await cost(order, 3000);
  const sent = await guest.call("POST", `/api/work-orders/${order}/start`, {
    from: textAt(seen.body, "work_order", "status"),
  });
  assert.deepEqual(
    [sent.status, sent.body],
    [409, { error: "work_order_waiting_approval" }],
  );
  assert.equal(await statusOf(order), "scheduled");
});

const versionOf = async (order: string) =>
  (
    await h.pool.query<{ version: number }>(
      "SELECT version FROM work_order WHERE id = $1",
      [order],
    )
  ).rows[0]?.version ?? 0;

it("never starts waiting work from an ended guest's queue without marking it", async () => {
  await rule("Everything");
  for (const made_offline of [true, undefined]) {
    const order = await make();
    await schedule(order);
    const guest = await guestOn(order);
    const made_at = new Date().toISOString();
    await ok(call("Admin", "POST", `/api/people/${guest.person}/end-access`));
    const queued = await guest.call("POST", "/api/sync/ended-guest", {
      changes: [
        {
          change_id: randomUUID(),
          table: "work_order",
          record_id: order,
          site_id: site,
          op: "command",
          fields: { kind: "start", from: "scheduled" },
          base: {},
          made_at,
          ...(made_offline && { made_offline }),
        },
      ],
    });
    const receipt = receiptOf(queued.body);
    assert.ok(receipt.outcome === "late", JSON.stringify(queued.body));
    assert.deepEqual(
      [await statusOf(order), await history(order)],
      ["scheduled", ["Everything waiting"]],
      "it waits for a Supervisor",
    );

    const review = receipt.review_id;
    const accepted = await push(
      {
        table: "sync_conflict",
        record_id: review,
        fields: { kind: "accept", seen: await versionOf(order) },
      },
      "Supervisor",
    );
    assert.deepEqual(
      outcomeOf(accepted),
      made_offline
        ? ["applied", undefined]
        : ["refused", "work_order_waiting_approval"],
    );
    if (made_offline)
      await withActor(h.pool, "system:migration", (tx) =>
        tx.client.query(
          "UPDATE sync_conflict SET undo_until = clock_timestamp() - interval '1 second' WHERE id = $1",
          [review],
        ),
      );
    await h.sync.finalizeDue();
    assert.deepEqual(
      [await statusOf(order), await history(order)],
      made_offline
        ? ["in_progress", ["Everything waiting started"]]
        : ["scheduled", ["Everything waiting"]],
    );
  }
});

const rows = async () =>
  (
    await h.pool.query<{ id: string; state: string; row: Answered }>(
      "SELECT id, state, to_jsonb(a) AS row FROM work_order_approval a ORDER BY id",
    )
  ).rows;

it("ends only what waits when a rule or the site is switched off, and keeps the rest", async () => {
  const off: ((by: string) => Promise<unknown>)[] = [
    (by) => rules("PATCH", `/${by}`, { enabled: false }),
    (by) => rules("DELETE", `/${by}`),
    () => rules("PATCH", "", { on: false }),
  ];
  for (const [i, end] of off.entries()) {
    const by = await rule("Safety work", { work_type: "safety" });
    await rule("Improvements", { work_type: "improvement" });
    const cancelled = await make({ work_type: "safety" });
    await ok(
      move("Planner", cancelled, "cancel", {
        from: "approved",
        reason: "Not needed",
      }),
    );
    const order = await make({ work_type: "safety" });
    const other = await make({ work_type: "improvement" });
    const before = await rows();
    await end(by);
    const after = await rows();
    assert.deepEqual(
      after.map((row) => row.id),
      before.map((row) => row.id),
      "none is deleted",
    );
    for (const [n, was] of before.entries())
      if (was.state !== "waiting") assert.deepEqual(after[n], was);
    assert.equal(await approvalOf(order), null);
    const site_off = i === 2;
    assert.equal(
      (await approvalOf(other))?.rule.name ?? null,
      site_off ? null : "Improvements",
    );
    await rules("PATCH", "", { on: true });
    for (const { id: old } of (await rules("GET")).rules)
      await rules("DELETE", `/${old}`);
  }
  await assert.rejects(
    withActor(h.pool, id("Admin"), (tx) =>
      tx.client.query("DELETE FROM work_order_approval"),
    ),
  );
});

it("asks nobody for work an import changes, until an edit in Hum crosses a rule", async () => {
  await rule("Big jobs", { cost_over: 2500 });
  await rule("Safety work", { work_type: "safety" });
  const order = await writeAs(id("Planner"), async (tx) => {
    await setAuditContext(tx, { source: "import" });
    const made = await insertWorkOrder(tx, id("Planner"), site, {
      asset_id: press,
      location_id: line,
      title: "Imported job",
      work_type: "corrective",
      sub_type_id: null,
      description: null,
      estimated_hours: null,
      urgency: "normal",
    });
    await applyWorkOrderUpdate(tx, id("Planner"), made.id, {
      estimated_cost: 3000,
    });
    return made.id;
  });
  assert.deepEqual(await history(order), []);
  await edit(order, { title: "Imported job, checked" });
  await cost(order, 3100);
  assert.deepEqual(await history(order), [], "it was over the limit already");
  await edit(order, { work_type: "safety" });
  assert.deepEqual(await history(order), ["Big jobs waiting"]);
  await schedule(order);
  assert.deepEqual(await answer(start(order)), WAITING);
});
