import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "node:test";
import type {
  AgentProposalConfirm,
  AgentProposalView,
  WorkOrderApproval,
} from "@hum/session";
import type { DeviceStore } from "@hum/sync/device";
import {
  begin,
  FINE,
  good,
  latest,
  orderAs,
  reject,
  rejectedWork,
  said,
  submit,
} from "./approval-calls.ts";
import { confirm, proposed, shown } from "./approval-doors.ts";
import {
  byKey,
  edit,
  h,
  id,
  make,
  pastUndo,
  rule,
  schedule,
  send,
  site,
} from "./approval-harness.ts";

// A planner's phone against Hum's real sync (#1523): it queues no correction
// of rejected work that never started. What it queued before it heard, and
// what the web changes and submits again, reach Hum as before.

// The phone checks its types with its own globals, so the server's leave it out.
const WORK = "../../mobile/src/work-orders";
type Known = ReadonlyMap<
  string,
  { approval: WorkOrderApproval; read_at: string }
>;
type Said = { ok: boolean; approval?: string };
const { startCommands, planWorkOrder } = (await import(`${WORK}/store.ts`)) as {
  startCommands: (
    store: DeviceStore,
    from: {
      siteId: string;
      actor: { id: string; name: string; role: string };
      assets: [];
      approvals: () => Known;
    },
  ) => { edit: (order: string, changes: object) => Said };
  planWorkOrder: (store: DeviceStore, order: string, plan: object) => Said;
};
const { approvalsApi, withRead } = (await import(
  `${WORK}/approvals-saved.ts`
)) as {
  approvalsApi: (
    server: string,
    token: string,
    siteId: string,
    options: { fetch: (url: string, init: RequestInit) => Promise<Response> },
  ) => () => Promise<{
    kind: string;
    value: ReadonlyMap<string, WorkOrderApproval | null>;
  }>;
  withRead: (
    known: Known,
    read: ReadonlyMap<string, WorkOrderApproval | null>,
    at: string,
  ) => Known;
};
const { confirmBody, editsOf, writtenFields } = (await import(
  "../../mobile/src/agent-proposals/model.ts" as string
)) as {
  confirmBody: (view: AgentProposalView, pick: object) => AgentProposalConfirm;
  editsOf: (view: AgentProposalView, raw: object) => object | null;
  writtenFields: (
    view: AgentProposalView,
    body: AgentProposalConfirm,
  ) => string[];
};

async function plannerPhone() {
  const device = await h.device(id("Planner"), `planner-${randomUUID()}`);
  let known: Known = new Map();
  const { edit: change } = startCommands(device.store, {
    siteId: site,
    actor: { id: id("Planner"), name: "Priya Nair", role: "Planner" },
    assets: [],
    approvals: () => known,
  });
  const read = approvalsApi("https://hum.test", device.token, site, {
    fetch: async (url, init) => h.app.request(url, init),
  });
  await device.engine.syncUntilDrained();
  return {
    store: device.store,
    change,
    sync: () => device.engine.syncUntilDrained(),
    /** What the phone does after each sync. */
    async hear() {
      const answer = await read();
      assert.equal(answer.kind, "ok");
      known = withRead(known, answer.value, new Date().toISOString());
    },
    unsent: () =>
      device.store.outbox().filter(({ state }) => state !== "sent").length,
  };
}
const REFUSED = { ok: false, approval: "rejected" };

it("queues no correction of rejected work, and plans it still", async () => {
  const { order } = await rejectedWork();
  const phone = await plannerPhone();
  await phone.hear();
  const before = await orderAs("Planner", order);
  for (const changes of [
    { title: "Repair the gearbox" },
    { description: "Second quote attached" },
    { work_type: "safety" },
    { estimated_cost: 900 },
  ])
    assert.deepEqual(phone.change(order, changes), REFUSED);
  assert.equal(phone.unsent(), 0);
  await phone.sync();
  const after = await orderAs("Planner", order);
  assert.equal(after.version, before.version);
  assert.ok(after.approval?.state === "rejected");
  assert.equal(after.approval.submit_again?.locked, "nothing_changed");

  assert.ok(planWorkOrder(phone.store, order, { lead_id: null }).ok);
  await phone.sync();
  assert.equal((await orderAs("Planner", order)).lead_id, null);
});

it("sends an edit queued before it heard, and takes the next after the web submits again", async () => {
  await rule("Big jobs");
  const order = await make();
  await schedule(order);
  const phone = await plannerPhone();
  await phone.hear();
  assert.ok(phone.change(order, { title: "Queued before the news" }).ok);
  await good(reject("Manager", order));
  await phone.hear();
  assert.deepEqual(phone.change(order, { title: "Too late" }), REFUSED);
  assert.equal(phone.unsent(), 1);
  await phone.sync();
  assert.equal(phone.unsent(), 0);
  assert.equal(
    (await orderAs("Planner", order)).title,
    "Queued before the news",
  );

  // The web's own edit and Submit again are as they were.
  await edit(order, { title: "Corrected on the web" });
  await good(submit(order, (await latest(order)).id));
  await phone.sync();
  await phone.hear();
  assert.ok(phone.change(order, { title: "Waiting again" }).ok);
  await phone.sync();
  assert.equal((await orderAs("Planner", order)).title, "Waiting again");
});

it("still changes work that had started when it was rejected", async () => {
  await rule("Big jobs");
  const order = await make({ urgency: "emergency" });
  await schedule(order);
  assert.deepEqual(await said(begin("Technician", order)), FINE);
  await good(reject("Manager", order));
  const phone = await plannerPhone();
  await phone.hear();
  assert.ok(phone.change(order, { title: "Carries on" }).ok);
  await phone.sync();
  const now = await orderAs("Planner", order);
  assert.equal(now.title, "Carries on");
  assert.ok(now.approval?.state === "rejected" && now.approval.started_before);
});

it("plans rejected work from a mixed proposal whose title the phone keeps", async () => {
  const { order } = await rejectedWork();
  const { title, description, lead_id } = await orderAs("Planner", order);
  assert.ok(lead_id);
  const proposal = await proposed(
    send(byKey(), "PATCH", `/api/work-orders/${order}`, {
      title: "Swap the gearbox",
      description: "Use the spare from the store",
      lead_id: null,
      reason: "The spare fits, and another crew is free.",
    }),
  );
  const view = await shown(proposal, "Planner");
  const bodyOf = (raw: object) =>
    confirmBody(view, {
      choices: {},
      edits: editsOf(view, raw),
      urgency: null,
    });
  assert.deepEqual(writtenFields(view, bodyOf({})).sort(), [
    "description",
    "lead_id",
    "title",
  ]);
  const body = bodyOf({ title, description });
  assert.deepEqual(writtenFields(view, body), ["lead_id"]);
  const { status, body: answer } = await confirm(proposal, "Planner", body);
  assert.equal(status, 200, JSON.stringify(answer));
  await pastUndo();
  const now = await orderAs("Planner", order);
  assert.deepEqual(
    [now.title, now.description, now.lead_id],
    [title, description, null],
  );
  // No correction reached it, so the web still can't submit it again.
  assert.ok(now.approval?.state === "rejected");
  assert.equal(now.approval.submit_again?.locked, "nothing_changed");
});
