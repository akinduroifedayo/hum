import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "node:test";
import { createRecord, updateRecord } from "@hum/db";
import { parseAgentProposalDetail } from "@hum/session";
import { SYNC_REGISTRY } from "@hum/sync";
import {
  agent,
  answer,
  approvalOf,
  byKey,
  call,
  cost,
  detailOf,
  edit,
  h,
  history,
  id,
  input,
  line,
  make,
  move,
  ok,
  outcomeOf,
  push,
  rule,
  ruleOf,
  schedule,
  send,
  site,
  start,
  statusOf,
  textAt,
  WAITING,
  writeAs,
} from "./approval-harness.ts";

// Every other writer of a work order against its approval (#1481): what a
// phone's cost edit asks for, and that nothing turns work into an emergency
// but a person who makes it one.

const costFromPhone = async (
  order: string,
  estimated_cost: number | null,
  over: object = {},
) => {
  const { rows } = await h.pool.query<{ seen: number | null }>(
    `SELECT (field_versions ->> 'estimated_cost')::int AS seen
     FROM work_order WHERE id = $1`,
    [order],
  );
  return push(
    {
      op: "update",
      record_id: order,
      fields: { estimated_cost },
      base: { estimated_cost: rows[0]?.seen ?? 0 },
      ...over,
    },
    "Planner",
  );
};

it("asks for a cost typed on a phone once it goes over the limit, with signal or without (#1619)", async () => {
  await rule("Big jobs", { cost_over: 2500 });
  for (const made_offline of [false, true]) {
    const order = await make();
    await schedule(order);
    const at = await costFromPhone(order, 2500, { made_offline });
    assert.equal(at.outcome, "applied", JSON.stringify(at));
    assert.deepEqual(await history(order), [], "the limit itself is allowed");
    const over = { change_id: randomUUID(), made_offline };
    assert.equal(
      (await costFromPhone(order, 2500.01, over)).outcome,
      "applied",
    );
    assert.deepEqual(await history(order), ["Big jobs waiting"]);
    assert.deepEqual(await answer(start(order)), WAITING);
    // The same change sent again is its first receipt, and asks nobody anew.
    assert.equal((await costFromPhone(order, 2500.01, over)).replayed, true);
    // Lower, or gone, it still waits for its answer.
    assert.equal((await costFromPhone(order, null)).outcome, "applied");
    assert.deepEqual(await history(order), ["Big jobs waiting"]);
  }
});

it("asks when a clash over a phone's cost is settled over the limit, and carries on work that started", async () => {
  await rule("Big jobs", { cost_over: 2500 });
  const order = await make();
  await schedule(order);
  await ok(start(order));
  await cost(order, 100);
  const clash = await push(
    {
      op: "update",
      record_id: order,
      fields: { estimated_cost: 9000 },
      base: { estimated_cost: 0 },
    },
    "Planner",
  );
  assert.equal(clash.outcome, "conflict", JSON.stringify(clash));
  assert.deepEqual(await history(order), [], "nothing was written yet");
  const { rows } = await h.pool.query<{ seen: number }>(
    `SELECT (field_versions ->> 'estimated_cost')::int AS seen
     FROM work_order WHERE id = $1`,
    [order],
  );
  const settled = await push(
    {
      table: "sync_conflict",
      record_id: clash.outcome === "conflict" ? clash.conflicts[0]?.id : "",
      fields: { kind: "settle", keep: "device", seen: rows[0]?.seen ?? 0 },
    },
    "Planner",
  );
  assert.equal(settled.outcome, "applied", JSON.stringify(settled));
  assert.deepEqual(await history(order), ["Big jobs waiting started"]);
  assert.equal(await statusOf(order), "in_progress");
});

it("asks for an estimate saved on the web, whichever button opened it (#1617, #1618)", async () => {
  await rule("Big jobs", { cost_over: 2500 });
  const order = await make();
  // The sheet sends both figures at once, with the versions it showed.
  await edit(order, { estimated_hours: 6, estimated_cost: 2400 });
  assert.deepEqual(await history(order), []);
  await edit(order, { estimated_hours: 9, estimated_cost: 2700 });
  assert.equal(await ruleOf(order), "Big jobs");
  await edit(order, { estimated_hours: 12 });
  assert.deepEqual(await history(order), ["Big jobs waiting"]);
});

it("keeps urgency and unplanned as they were made, at every writer and in the database", async () => {
  await rule("Everything");
  const order = await make();
  const claims: Record<string, string | boolean>[] = [
    { urgency: "emergency" },
    { unplanned: true },
  ];
  const before = await approvalOf(order);
  for (const claim of claims) {
    const sent = await call(
      "Planner",
      "PATCH",
      `/api/work-orders/${order}`,
      claim,
    );
    assert.equal(sent.status, 400, JSON.stringify(sent.body));
    const queued = await push(
      { op: "update", record_id: order, fields: claim, base: {} },
      "Planner",
    );
    assert.deepEqual(outcomeOf(queued)[0], "refused", JSON.stringify(queued));
    // An import, a PM or anything else that writes the row itself.
    for (const who of [id("Planner"), agent, "system:pms"])
      await assert.rejects(
        writeAs(who, (tx) => updateRecord(tx, "work_order", order, claim)),
        /work_order_kept/,
      );
    // Even with the server's own rights over the table.
    const [[column, value] = ["", ""]] = Object.entries(claim);
    await assert.rejects(
      h.pool.query(`UPDATE work_order SET ${column} = $2 WHERE id = $1`, [
        order,
        value,
      ]),
      /work_order_kept/,
    );
  }
  assert.deepEqual(await approvalOf(order), before);

  // No phone names `unplanned`, and a clash can only be over what an update holds.
  const synced = SYNC_REGISTRY.find((t) => t.table === "work_order");
  assert.ok(synced && "needs" in synced);
  const named = [...synced.writable, ...(synced.updateOnly ?? [])].map(String);
  assert.ok(named.includes("work_type"));
  for (const column of ["urgency", "unplanned"])
    assert.ok(!named.includes(column), column);
  assert.ok(!(synced.createOnly ?? []).map(String).includes("unplanned"));
});

it("lets on-the-spot work come only from the person who does it", async () => {
  // As a program or Hum would have to write it: the row names its maker as lead.
  await assert.rejects(
    writeAs(agent, (tx) =>
      createRecord(tx, "work_order", {
        site_id: site,
        location_id: line,
        title: "Belt snapped",
        work_type: "breakdown",
        urgency: "emergency",
        priority: 1,
        unplanned: true,
        status: "in_progress",
        lead_id: id("Technician"),
        target_from: new Date(),
      }),
    ),
    /work_order_start_status/,
  );
  const spot = await send(byKey(), "POST", "/api/sync/push", { changes: [] });
  assert.equal(spot.status, 403);
});

it("makes a person pick the urgency of what a program asks for, a new work order or a request", async () => {
  await rule("Everything");
  for (const action of ["planWorkOrders", "triageRequests"])
    await call("Admin", "PUT", `/api/agents/${agent}/grants`, {
      site_id: site,
      action,
      on: true,
    });
  const asked = await send(byKey(), "POST", `/api/sites/${site}/work-orders`, {
    ...input({ urgency: "emergency" }),
    id: randomUUID(),
    reason: "Leak",
  });
  const request = await writeAs(id("Technician"), (tx) =>
    createRecord(tx, "request", {
      site_id: site,
      location_id: line,
      id: randomUUID(),
      description: "Water under the press",
      token_hash: "a".repeat(64),
      device_hash: "b".repeat(64),
      ip_hash: "b".repeat(64),
    }),
  );
  const triaged = await send(
    byKey(),
    "POST",
    `/api/requests/${request.id}/decision`,
    {
      kind: "approve",
      title: "Stop the leak",
      work_type: "corrective",
      urgency: "emergency",
      reason: "Water near the drive",
    },
  );
  for (const { status, body } of [asked, triaged]) {
    assert.equal(status, 202, JSON.stringify(body));
    const proposal = textAt(body, "proposal", "id");
    const view = parseAgentProposalDetail(
      await ok(call("Planner", "GET", `/api/agent-proposals/${proposal}`)),
    ).proposal;
    const at = `/api/agent-proposals/${proposal}/confirm`;
    const unsaid = await call("Planner", "POST", at, { seen: view.seen });
    assert.equal(unsaid.status, 400, JSON.stringify(unsaid.body));
    assert.equal(textAt(unsaid.body, "field"), "urgency");
  }
  const { rows } = await h.pool.query(
    "SELECT 1 FROM work_order WHERE title = 'Stop the leak' OR hum_is_agent(created_by)",
  );
  assert.equal(rows.length, 0, "a program alone made none");
});

it("ends a hold put on before any start only with the approval, or from a phone with no signal", async () => {
  await rule("Everything");
  const waiting = await make();
  await schedule(waiting);
  const held = detailOf(
    await ok(
      move("Technician", waiting, "hold", {
        from: "scheduled",
        reason_key: "parts",
      }),
    ),
  );
  const hold_id = held.holds.at(-1)?.id ?? "";
  assert.deepEqual(
    await answer(move("Technician", waiting, "resume", { hold_id })),
    WAITING,
  );
  // Made with no signal, a phone's resume is work already done.
  const offline = await push({
    record_id: waiting,
    fields: { kind: "resume", hold_id },
    made_offline: true,
  });
  assert.equal(offline.outcome, "applied", JSON.stringify(offline));
  assert.equal(await statusOf(waiting), "scheduled");
  assert.deepEqual(await answer(start(waiting)), WAITING);
});
