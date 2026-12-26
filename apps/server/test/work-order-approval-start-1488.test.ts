import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "node:test";
import type { Role } from "@hum/session";
import { toldOf } from "../src/work-order-approval-reads.ts";
import { detailIn } from "./approval-answers.ts";
import {
  activity,
  approve,
  ask,
  begin,
  FINE,
  good,
  item,
  latest,
  lockWaited,
  orderAs,
  peopleTold,
  REJECTED,
  reject,
  rejectedWork,
  said,
  someone,
  startByPhone,
} from "./approval-calls.ts";
import {
  byKey,
  edit,
  guestOn,
  id,
  make,
  rule,
  schedule,
  site,
  statusOf,
  writeAs,
} from "./approval-harness.ts";

const KNOWN = ["refused", "work_order_approval_rejected"];
const HELD = ["refused", "work_order_waiting_approval"];
const STANDS = ["applied", null];

it("refuses a first start of rejected work to every role, and starts it once approved", async () => {
  const { order } = await rejectedWork();
  const roles: Role[] = [
    "Team lead",
    "Planner",
    "Storekeeper",
    "Supervisor",
    "Manager",
    "Admin",
  ];
  assert.deepEqual(await said(begin("Technician", order)), REJECTED);
  for (const role of roles) {
    const { person, by } = await someone(`Lead ${role}`, "Technician", role);
    await edit(order, { lead_id: person });
    assert.deepEqual(await said(begin(by, order)), REJECTED, role);
  }
  assert.equal(await statusOf(order), "scheduled");
  assert.equal((await latest(order)).started, false);
});

it("starts approved work, and doesn't call it started before approval", async () => {
  await rule("Big jobs");
  for (const phone of [false, true]) {
    const order = await make();
    await schedule(order);
    assert.deepEqual(await said(approve("Manager", order)), FINE);
    if (phone)
      assert.deepEqual(
        await startByPhone("Technician", order, {
          made_offline: true,
          made_at: new Date(Date.now() - 3_600_000).toISOString(),
        }),
        STANDS,
      );
    else assert.deepEqual(await said(begin("Technician", order)), FINE);
    assert.equal((await latest(order)).started, false);
    const { approval } = await orderAs("Technician", order);
    assert.equal(approval?.state, "approved");
  }
});

it("refuses emergency work rejected before it started, and work an agent's key would start", async () => {
  const { order } = await rejectedWork({ urgency: "emergency" });
  assert.deepEqual(await said(begin("Technician", order)), REJECTED);
  const [status] = await said(begin(byKey(), order));
  assert.equal(status, 403);
  assert.equal(await statusOf(order), "scheduled");
});

it("holds rejected work through a hold made before it started, resumed or undone", async () => {
  const { order } = await rejectedWork();
  for (const how of ["resume", "undo-hold"]) {
    const { what, body } = await good(
      ask("Technician", "POST", `/api/work-orders/${order}/hold`, {
        from: "scheduled",
        reason_key: "parts",
      }),
    );
    const hold = detailIn(what, body).holds?.at(-1)?.id;
    await good(
      ask("Technician", "POST", `/api/work-orders/${order}/${how}`, {
        hold_id: hold,
      }),
    );
    assert.equal(await statusOf(order), "scheduled", how);
    assert.deepEqual(await said(begin("Technician", order)), REJECTED, how);
  }
});

it("never stops work that had started when it was rejected", async () => {
  await rule("Big jobs");
  const order = await make({ urgency: "emergency" });
  await schedule(order);
  assert.deepEqual(await said(begin("Technician", order)), FINE);
  assert.deepEqual(await said(reject("Manager", order)), FINE);
  const { what, body } = await good(
    ask("Technician", "POST", `/api/work-orders/${order}/hold`, {
      from: "in_progress",
      reason_key: "parts",
    }),
  );
  await good(
    ask("Technician", "POST", `/api/work-orders/${order}/resume`, {
      hold_id: detailIn(what, body).holds?.at(-1)?.id,
    }),
  );
  assert.equal(await statusOf(order), "in_progress");
  const { approval } = await orderAs("Planner", order);
  assert.ok(approval?.state === "rejected");
  assert.deepEqual(
    [approval.started_before, approval.submit_again],
    [true, null],
  );
  assert.deepEqual(
    await peopleTold((await latest(order)).id),
    [],
    "it stops nothing",
  );
});

it("keeps a start made with no signal by someone Hum hadn't told, and records it", async () => {
  const { order, approval } = await rejectedWork();
  assert.deepEqual(await peopleTold(approval), [id("Manager")]);
  assert.deepEqual(await startByPhone("Technician", order), STANDS);
  assert.equal(await statusOf(order), "in_progress");
  const now = await latest(order);
  assert.deepEqual([now.state, now.started], ["rejected", true]);
  assert.equal((await item(order)).decided?.started_before, true);
  assert.deepEqual(
    (await activity(order)).map((entry) => entry.action),
    [
      "Started before approval",
      "Grace Sample rejected this",
      "Asked for approval",
    ],
  );
});

const LEARNS: Record<string, (order: string) => Promise<unknown>> = {
  "the work order": (order) => orderAs("Technician", order),
  "the list": () =>
    good(ask("Technician", "GET", `/api/sites/${site}/work-orders`)),
  "the asset's work": async (order) =>
    good(
      ask(
        "Technician",
        "GET",
        `/api/assets/${(await orderAs("Planner", order)).asset_id}/work-orders`,
      ),
    ),
  Home: () =>
    good(ask("Technician", "GET", `/api/sites/${site}/monitor/assigned_work`)),
  "a refused start": (order) => begin("Technician", order),
};
for (const [how, learn] of Object.entries(LEARNS))
  it(`refuses a start sent as offline once ${how} said it was rejected`, async () => {
    const { order, approval } = await rejectedWork();
    await learn(order);
    assert.ok((await peopleTold(approval)).includes(id("Technician")), how);
    for (const over of [
      { made_offline: true },
      { made_offline: true, made_at: "2026-01-05T08:00:00.000Z" },
      { made_at: "2026-01-05T08:00:00.000Z" },
    ])
      assert.deepEqual(await startByPhone("Technician", order, over), KNOWN);
    assert.equal(await statusOf(order), "scheduled");
  });

it("refuses a start made with a signal, and the same one sent again as offline", async () => {
  const { order } = await rejectedWork();
  for (const made_offline of [false, true])
    assert.deepEqual(
      await startByPhone("Technician", order, { made_offline }),
      KNOWN,
    );
  assert.equal(await statusOf(order), "scheduled");
});

it("doesn't hold what one person was told against another", async () => {
  const { order, approval } = await rejectedWork();
  const other = await someone("Omar Sample", "Technician");
  await edit(order, { assignee_ids: [other.person] });
  assert.deepEqual(await said(begin("Technician", order)), REJECTED);
  assert.ok(!(await peopleTold(approval)).includes(other.person));
  assert.deepEqual(await startByPhone(other.by, order), STANDS);
});

it("counts the approver who lost to a rejection as told", async () => {
  await rule("Big jobs", { backup_person_id: id("Technician") });
  const order = await make();
  await schedule(order);
  const { approval_id, facts_version } = await item(order);
  assert.deepEqual(await said(reject("Manager", order)), FINE);
  const lost = await said(
    ask(
      "Technician",
      "POST",
      `/api/work-order-approvals/${approval_id}/decision`,
      { facts_version, decision: "approved" },
    ),
  );
  assert.deepEqual(lost, [409, "approval_decided"]);
  assert.deepEqual(await startByPhone("Technician", order), KNOWN);
});

it("makes a start wait for an answer that is telling the same person", async () => {
  const { order } = await rejectedWork();
  let sent: ReturnType<typeof startByPhone> | undefined;
  await writeAs(id("Technician"), async (tx) => {
    await toldOf(tx.client, id("Technician"), [order]);
    sent = startByPhone("Technician", order);
    await lockWaited();
  });
  assert.deepEqual(await sent, KNOWN);
});

it("tells once, however often it is read, and never an agent's key", async () => {
  const { order, approval } = await rejectedWork();
  await Promise.all(
    Array.from({ length: 6 }, () => orderAs("Technician", order)),
  );
  await good(ask(byKey(), "GET", `/api/work-orders/${order}`));
  assert.deepEqual(
    (await peopleTold(approval)).sort(),
    [id("Manager"), id("Technician")].sort(),
  );
});

it("tells a guest only that the start is held, and holds them to it", async () => {
  const { order, approval } = await rejectedWork();
  const guest = await guestOn(order);
  const path = `/api/work-orders/${order}`;
  const seen: unknown = (await guest.call("GET", path)).body;
  const detail = detailIn("a guest's work order", seen);
  assert.deepEqual(detail.work_order.approval, { state: "held" });
  const refused: { status: number; body: unknown } = await guest.call(
    "POST",
    `${path}/start`,
    { from: "scheduled" },
  );
  assert.deepEqual(refused, {
    status: 409,
    body: { error: "work_order_waiting_approval" },
  });
  const raw = JSON.stringify([seen, refused.body]);
  for (const hidden of ["Grace Sample", id("Manager"), "Too dear", "rejected"])
    assert.ok(!raw.includes(hidden), hidden);
  assert.ok((await peopleTold(approval)).includes(guest.person));
  const sent: unknown = (
    await guest.call("POST", "/api/sync/push", {
      changes: [
        {
          change_id: randomUUID(),
          table: "work_order",
          record_id: order,
          site_id: site,
          op: "command",
          fields: { kind: "start", from: "scheduled" },
          base: {},
          made_at: new Date().toISOString(),
          made_offline: true,
        },
      ],
    })
  ).body;
  assert.ok(JSON.stringify(sent).includes(HELD[1] ?? ""), JSON.stringify(sent));
  assert.equal(await statusOf(order), "scheduled");
});
