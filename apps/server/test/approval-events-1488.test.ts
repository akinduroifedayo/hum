import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "node:test";
import { updateRecord } from "@hum/db";
import { approvalPaths } from "@hum/session";
import type { Change } from "@hum/sync";
import { type ReadEvent, readEvents } from "../src/event-readers.ts";
import { askForApproval } from "../src/work-order-approvals.ts";
import {
  approve,
  ask,
  begin,
  cancel,
  decide,
  FINE,
  fromRequestBy,
  good,
  latest,
  pushed,
  reassign,
  reject,
  rejectedWork,
  said,
  someone,
  startByPhone,
  submit,
} from "./approval-calls.ts";
import {
  byKey,
  cost,
  edit,
  h,
  id,
  line,
  make,
  press,
  rule,
  rules,
  schedule,
  writeAs,
} from "./approval-harness.ts";
import {
  type ApprovalEvent,
  approvalEvents,
  kindsOn,
} from "./approval-post.ts";

// The four approval events (#1488, Event rules 1 to 6): raised once at each
// point, by every way there, with nothing a reader mustn't have.

const WAITS = "approval_waiting";

const changeIn = (event: ApprovalEvent | undefined, table: string) =>
  event?.changes.find((change) => change.table === table)?.fields;

it("raises one waiting event for each way work comes to need an approval", async () => {
  await rule("Safety work", { work_type: "safety" });
  const safety = { fields: { work_type: "safety" }, base: { work_type: 1 } };
  const created = await make({ work_type: "safety" });
  assert.deepEqual(await kindsOn(created), [WAITS]);

  const edited = await make();
  assert.deepEqual(await kindsOn(edited), []);
  await edit(edited, { work_type: "safety" });
  assert.deepEqual(await kindsOn(edited), [WAITS]);
  // A second edit keeps the same approval, so nobody is asked again.
  await edit(edited, { title: "Replace guard" });
  assert.deepEqual(await kindsOn(edited), [WAITS]);

  const byPhone = await make();
  const change = {
    ...safety,
    change_id: randomUUID(),
    record_id: byPhone,
    op: "update",
  } as const;
  for (const _sentAgain of [1, 2])
    assert.deepEqual(await pushed("Planner", change), ["applied", null]);
  assert.deepEqual(await kindsOn(byPhone), [WAITS]);
});

it("raises one for work a request, an agent's key or a phone on the spot made", async () => {
  await rule("Everything");
  const { person: sender } = await someone("Rosa Requests", "Requester");
  assert.deepEqual(await kindsOn(await fromRequestBy(sender)), [WAITS]);

  const spot = randomUUID();
  const change: Partial<Change> = {
    change_id: randomUUID(),
    record_id: spot,
    op: "create",
    fields: {
      title: "Press jammed",
      asset_id: press,
      location_id: line,
      work_type: "breakdown",
      urgency: "high",
    },
    on_the_spot: {
      person_id: id("Technician"),
      machine_stopped: false,
      timer_snapshot: [],
    },
  };
  for (const _sentAgain of [1, 2])
    assert.deepEqual(await pushed("Technician", change), ["applied", null]);
  assert.deepEqual(await kindsOn(spot), [WAITS], "once, though it started");
});

it("raises one when a rule takes over from another, and one when rejected work is submitted again", async () => {
  await rule("Safety work", { work_type: "safety" });
  await rule("Costly jobs", { cost_over: 1000 });
  const order = await make();
  await cost(order, 4850);
  const first = await latest(order);
  await edit(order, { work_type: "safety", estimated_cost: 1 });
  const second = await latest(order);
  assert.notEqual(second.id, first.id);
  const events = await approvalEvents(order);
  assert.deepEqual(
    events.map(({ kind, payload }) => [kind, payload.approval_id]),
    [
      [WAITS, first.id],
      [WAITS, second.id],
    ],
  );

  const again = await rejectedWork();
  await cost(again.order, 420);
  const submits = () => said(submit(again.order, again.approval));
  assert.deepEqual(await submits(), FINE);
  assert.deepEqual(await submits(), FINE);
  assert.deepEqual(await kindsOn(again.order), [
    WAITS,
    "approval_rejected",
    WAITS,
  ]);
});

it("raises nothing for an answer sent twice, a refused one, or one another person gave first", async () => {
  await rule("Big jobs");
  const order = await make();
  const { id: approval, version } = await latest(order);
  const stale = { decision: "approved", facts_version: "1.0" };
  for (const refused of [
    ask("Technician", "POST", approvalPaths.decision(approval), stale),
    ask("Manager", "POST", approvalPaths.decision(approval), stale),
    ask(byKey(), "POST", approvalPaths.decision(approval), stale),
    reject("Manager", order, ""),
    reassign("Planner", order, id("Technician")),
    reassign("Admin", order, id("Supervisor")),
  ])
    assert.ok((await refused).status >= 400);
  assert.deepEqual(await kindsOn(order), [WAITS]);

  const move = () =>
    said(
      ask("Admin", "POST", approvalPaths.reassign(approval), {
        version,
        approver_person_id: id("Technician"),
      }),
    );
  assert.deepEqual(await move(), FINE);
  assert.deepEqual(await move(), FINE);
  assert.deepEqual(await kindsOn(order), [WAITS, "approval_reassigned"]);

  const reason = "Wait for the shutdown";
  assert.deepEqual(await said(reject("Technician", order, reason)), FINE);
  assert.deepEqual(await said(reject("Technician", order, reason)), FINE);
  assert.equal((await said(approve("Supervisor", order)))[0], 409);
  assert.deepEqual(await kindsOn(order), [
    WAITS,
    "approval_reassigned",
    "approval_rejected",
  ]);
});

it("raises nothing for an import, a change rolled back or an approval that ends", async () => {
  await rule("Safety work", { work_type: "safety" });
  for (const source of ["import", ""]) {
    const order = await make();
    let raised = -1;
    const undone = writeAs(id("Planner"), async (tx) => {
      const { client } = tx;
      await client.query("SELECT set_config('hum.source', $1, true)", [source]);
      await updateRecord(tx, "work_order", order, { work_type: "safety" });
      await askForApproval(tx, order, null);
      const { rowCount } = await client.query(
        "SELECT 1 FROM hum_event WHERE record_id = $1 AND kind = $2",
        [order, WAITS],
      );
      raised = rowCount ?? 0;
      throw new Error("the change fails after it asked");
    });
    await assert.rejects(undone, /fails after it asked/);
    assert.equal(raised, source === "import" ? 0 : 1);
    assert.deepEqual(await kindsOn(order), []);
  }

  await rule("Big jobs");
  const cancelled = await make();
  await good(cancel(cancelled));
  const left = [await make(), await make()];
  await rules("PATCH", "", { on: false });
  assert.deepEqual(await kindsOn(cancelled), [WAITS]);
  for (const order of left) assert.deepEqual(await kindsOn(order), [WAITS]);
});

it("tells a reader what changed in the approval, and leaves out what it mustn't have", async () => {
  await rule("Big jobs");
  const { person: sender } = await someone("Rana Asks", "Requester");
  const order = await fromRequestBy(sender);
  await cost(order, 4850);
  await good(reassign("Admin", order, id("Technician")));
  await good(reject("Technician", order, "Wait for the shutdown"));
  const events = await approvalEvents(order);
  const [asked, moved, rejected] = events;
  assert.equal(events.length, 3);
  const { id: approval } = await latest(order);

  assert.deepEqual(
    events.map(({ changes }) => changes.map(({ table }) => table)),
    [
      ["work_order_approval"],
      ["work_order_approval"],
      ["work_order_approval", "work_order_approval_decision"],
    ],
  );
  assert.deepEqual(changeIn(asked, "work_order_approval")?.state, {
    before: null,
    after: "waiting",
  });
  assert.deepEqual(changeIn(moved, "work_order_approval"), {
    approver_person_id: { before: id("Manager"), after: id("Technician") },
  });
  assert.deepEqual(changeIn(rejected, "work_order_approval"), {
    state: { before: "waiting", after: "rejected" },
  });
  const decision = changeIn(rejected, "work_order_approval_decision");
  assert.equal(decision?.decision?.after, "rejected");
  assert.equal(decision?.reason?.after, "Wait for the shutdown");
  assert.equal(Number(decision?.estimated_cost?.after), 4850);

  // The rule's own copies of the work hold its cost where no reader looks for
  // it, and "their own request" of a decider can only mean who sent it.
  for (const { changes, payload } of events) {
    for (const { fields } of changes)
      for (const kept of ["matched", "decided_on", "own_request"])
        assert.ok(!(kept in fields), kept);
    assert.equal(payload.approval_id, approval);
    const sent = JSON.stringify({ changes, payload });
    assert.ok(!sent.includes(sender), "never who sent the request");
    assert.ok(!sent.includes("Rana"), "nor their name");
    assert.ok(!JSON.stringify(payload).includes("shutdown"));
  }
  assert.deepEqual(moved?.payload.to_person_id, id("Technician"));
});

it("leaves the work order's own changes to the events about them", async () => {
  await rule("Costly jobs", { cost_over: 1000 });
  const order = await make({ urgency: "emergency" });
  await edit(order, { estimated_cost: 4850, lead_id: id("Technician") });
  const { rows } = await h.pool.query<ApprovalEvent>(
    "SELECT * FROM hum_event WHERE record_id = $1 AND kind = 'work_assigned'",
    [order],
  );
  const fields = changeIn(rows[0], "work_order");
  assert.equal(fields?.lead_id?.after, id("Technician"));
  assert.equal(Number(fields?.estimated_cost?.after), 4850);
});

it("carries the phone's time beside Hum's, whatever the phone says", async () => {
  await rule("Safety work", { work_type: "safety" });
  for (const made_at of [
    "2001-01-01T00:00:00.000Z",
    "2099-01-01T00:00:00.000Z",
  ]) {
    const order = await make();
    const from = Date.now();
    await pushed("Planner", {
      record_id: order,
      op: "update",
      fields: { work_type: "safety" },
      base: { work_type: 1 },
      made_at,
      made_offline: true,
    });
    const [event] = await approvalEvents(order);
    assert.equal(event?.made_offline, true);
    assert.equal(event?.made_at?.toISOString(), made_at);
    const at = event?.created_at.getTime() ?? 0;
    assert.ok(Math.abs(at - from) < 60_000, "it is dated by Hum's clock");
  }
});

it("never lets another reader hear that emergency work started first", async () => {
  const { rows: added } = await h.appPool.query(
    "SELECT hum_add_event_reader('sample_webhooks') AS done",
  );
  assert.equal(added.length, 1);
  await rule("Big jobs");
  const order = await make({ urgency: "emergency" });
  await schedule(order);
  await good(begin("Technician", order));
  const kinds = await kindsOn(order);
  assert.deepEqual(kinds, [WAITS, "approval_started_first"]);
  assert.deepEqual((await approvalEvents(order))[1]?.changes, []);

  const heard: ReadEvent[] = [];
  await readEvents(h.appPool, "sample_webhooks", async (_client, event) => {
    heard.push(event);
  });
  const about = heard.filter((event) => event.record_id === order);
  assert.equal(about.filter(({ kind }) => kind === WAITS).length, 1);
  assert.ok(!about.some(({ kind }) => kind === "approval_started_first"));
  const { rows } = await h.pool.query(
    `SELECT 1 FROM hum_event_read r JOIN hum_event e ON e.id = r.event_id
     WHERE e.kind = 'approval_started_first' AND r.read_at IS NULL`,
  );
  assert.equal(rows.length, 0);
  // A reader gets no payload, so not who was to be told either.
  assert.ok(about.every((event) => !("payload" in event)));
});

it("tells of a start before approval only while emergency work waits", async () => {
  await rule("Big jobs");
  const offline = await make();
  await schedule(offline);
  assert.deepEqual(await startByPhone("Technician", offline), [
    "applied",
    null,
  ]);
  assert.deepEqual(await kindsOn(offline), [WAITS]);

  const approved = await make({ urgency: "emergency" });
  await schedule(approved);
  await good(decide("Manager", approved, { decision: "approved" }));
  await good(begin("Technician", approved));
  assert.deepEqual(await kindsOn(approved), [WAITS, "approval_approved"]);
});
