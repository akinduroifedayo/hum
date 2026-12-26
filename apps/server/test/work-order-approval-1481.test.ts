import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, it } from "node:test";
import {
  type ActorTx,
  createRecord,
  type RecordFields,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type AuditPage,
  approvalStopsStart,
  parseAgentWithKey,
  parseApprovalRules,
  type Role,
  type WorkOrder,
  type WorkOrderDetail,
  workOrderOf,
} from "@hum/session";
import { type Change, type Json, type Receipt, SYNC_REGISTRY } from "@hum/sync";
import { lockApprovals } from "../src/approval-rules.ts";
import { runPmSweep } from "../src/pms.ts";
import {
  applyWorkOrderCommand,
  applyWorkOrderUpdate,
  insertWorkOrder,
} from "../src/work-orders.ts";
import {
  callHeaders,
  noCloseOutRequired,
  readyToSchedule,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

const NAMES = {
  Admin: "Ada Sample",
  Manager: "Grace Sample",
  Supervisor: "Sam Sample",
  Planner: "Priya Sample",
  Technician: "Dana Sample",
} as const;
type Who = keyof typeof NAMES;

let h: SyncHarness;
let site = "";
let line = "";
let store = "";
let press = "";
let shelf = "";
let agent = "";
let agentKey = "";
const people = new Map<Who, string>();
const tokens = new Map<Who, string>();
const id = (who: Who) => people.get(who) as string;

async function send(
  headers: Record<string, string>,
  method: string,
  path: string,
  body?: unknown,
) {
  const res = await h.app.request(`http://hum.test${path}`, {
    method,
    headers: callHeaders(headers),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  // biome-ignore lint/suspicious/noExplicitAny: test answers vary by route
  return { status: res.status, body: (await res.json()) as any };
}
const as = (who: Who) => h.bearer(tokens.get(who) ?? "");
const byKey = () => ({ authorization: `Bearer ${agentKey}` });
const call = (who: Who, method: string, path: string, body?: unknown) =>
  send(as(who), method, path, body);
async function ok(sent: ReturnType<typeof call>) {
  const { status, body } = await sent;
  assert.ok(status < 300, `${status} ${JSON.stringify(body)}`);
  return body;
}

const rules = async (method: string, path = "", body?: unknown) =>
  parseApprovalRules(
    await ok(
      call("Admin", method, `/api/sites/${site}/approval-rules${path}`, body),
    ),
  );
async function rule(name: string, over: object = {}): Promise<string> {
  const view = await rules("POST", "", {
    name,
    work_type: null,
    cost_over: null,
    location_id: null,
    asset_id: null,
    approver_person_id: id("Manager"),
    approver_role: null,
    backup_person_id: id("Supervisor"),
    forbid_own_request: false,
    ...over,
  });
  return view.rules.at(-1)?.id ?? "";
}

const input = (over: object = {}) => ({
  asset_id: press,
  location_id: null,
  title: "Replace press seal",
  work_type: "corrective",
  sub_type_id: null,
  description: null,
  estimated_hours: null,
  urgency: "normal",
  ...over,
});
async function make(over: object = {}): Promise<string> {
  const made: WorkOrderDetail = await ok(
    call("Planner", "POST", `/api/sites/${site}/work-orders`, input(over)),
  );
  return made.work_order.id;
}
const edit = (order: string, changes: object) =>
  ok(call("Planner", "PATCH", `/api/work-orders/${order}`, changes));
const cost = (order: string, estimated_cost: number | null) =>
  edit(order, { estimated_cost });

async function approvalOf(order: string, who: Who = "Technician") {
  const detail = await ok(call(who, "GET", `/api/work-orders/${order}`));
  return workOrderOf(detail.work_order)?.approval ?? null;
}
const ruleOf = async (order: string) =>
  (await approvalOf(order))?.rule.name ?? null;

/** Every approval the work order has had, oldest first. */
async function history(order: string) {
  const { rows } = await h.pool.query<{
    rule_name: string;
    state: string;
    end_cause: string | null;
    started: boolean;
  }>(
    `SELECT rule_name, state, end_cause, started_event_id IS NOT NULL AS started
     FROM work_order_approval WHERE work_order_id = $1 ORDER BY created_at, id`,
    [order],
  );
  return rows.map((r) =>
    [r.rule_name, r.state, r.end_cause, r.started && "started"]
      .filter(Boolean)
      .join(" "),
  );
}

const move = (who: Who, order: string, kind: string, body: object) =>
  call(who, "POST", `/api/work-orders/${order}/${kind}`, body);
async function schedule(order: string) {
  await edit(order, { lead_id: id("Technician") });
  await ok(move("Planner", order, "plan", { from: "approved" }));
  await readyToSchedule(h.pool, id("Planner"), order);
  await ok(move("Planner", order, "schedule", { from: "planned" }));
}
const start = (order: string, who: Who = "Technician") =>
  move(who, order, "start", { from: "scheduled" });
const WAITING = [409, "work_order_waiting_approval"];
const answer = async (sent: ReturnType<typeof call>) => {
  const { status, body } = await sent;
  return [status, body.error ?? body.work_order.status];
};

const statusOf = async (order: string) =>
  (
    await h.pool.query<{ status: string }>(
      "SELECT status FROM work_order WHERE id = $1",
      [order],
    )
  ).rows[0]?.status;

async function push(over: Partial<Change>, who: Who = "Technician") {
  const body = await ok(
    call(who, "POST", "/api/sync/push", {
      changes: [
        {
          change_id: randomUUID(),
          table: "work_order",
          site_id: site,
          op: "command",
          fields: {},
          base: {},
          made_at: new Date().toISOString(),
          ...over,
        },
      ],
    }),
  );
  return (body.receipts as Receipt[])[0] as Receipt;
}

const writeAs = <T>(who: string, fn: (tx: ActorTx) => Promise<T>) =>
  withActor(h.appPool, who, fn);

before(async () => {
  h = await startSyncHarness();
  people.set("Admin", h.admin);
  for (const who of ["Manager", "Supervisor", "Planner", "Technician"] as const)
    people.set(who, await h.person(NAMES[who]));
  site = (await h.createSite("Example Mill", [])).id;
  await noCloseOutRequired(h.pool, site);
  await writeAs(h.admin, async (tx) => {
    for (const [who, person] of people)
      if (who !== "Admin")
        await createRecord(tx, "site_member", {
          site_id: site,
          person_id: person,
          roles: [who satisfies Role],
        });
    const place = async (table: string, name: string, over: object = {}) =>
      (
        await createRecord<RecordFields>(tx, table, {
          site_id: site,
          name,
          ...over,
        })
      ).id;
    line = await place("location", "Example Line");
    store = await place("location", "Example Store");
    press = await place("asset", "Example Press", { location_id: line });
    shelf = await place("asset", "Example Shelf", { location_id: store });
  });
  for (const who of people.keys())
    tokens.set(who, (await h.signIn(id(who))).token);
  const added = parseAgentWithKey(
    await ok(
      call("Admin", "POST", "/api/agents", {
        name: "Example Agent",
        acts_for_id: null,
        sites: [{ site_id: site, roles: ["Planner"] }],
        company_role: null,
      }),
    ),
  );
  agent = added.agent.id;
  agentKey = added.key.key;
  await ok(
    call("Admin", "PUT", `/api/agents/${agent}/grants`, {
      site_id: site,
      action: "editWorkOrders",
      on: true,
    }),
  );
});
after(() => h?.close());

beforeEach(async () => {
  for (const { id: old } of (await rules("GET")).rules)
    await rules("DELETE", `/${old}`);
  await rules("PATCH", "", { on: true });
});

it("asks nobody at a site with rules off, or for work no rule matches", async () => {
  await rule("Improvements", { work_type: "improvement" });
  const other = await make();
  assert.equal(await approvalOf(other), null);
  await rules("PATCH", "", { on: false });
  const off = await make({ work_type: "improvement" });
  const { work_order } = await ok(
    call("Planner", "GET", `/api/work-orders/${off}`),
  );
  assert.ok(!("approval" in work_order), "the answer is as it was before");
  await schedule(off);
  assert.deepEqual(await answer(start(off)), [200, "in_progress"]);
  assert.deepEqual(await history(off), []);
});

it("asks the approver of the first rule on that matches, as it was then", async () => {
  await rule("Stale", { work_type: "improvement" });
  const stale = (await rules("GET")).rules[0]?.id;
  await rules("PATCH", `/${stale}`, { enabled: false });
  const first = await rule("Line work", { location_id: line });
  await rule("Improvements", { work_type: "improvement" });
  const order = await make({ work_type: "improvement" });
  const asked = await approvalOf(order);
  assert.ok(asked && approvalStopsStart(asked));
  assert.deepEqual(asked.rule, { id: first, name: "Line work" });
  assert.deepEqual(asked.waits_for, {
    kind: "person",
    id: id("Manager"),
    name: NAMES.Manager,
  });
  assert.deepEqual(asked.backup, {
    id: id("Supervisor"),
    name: NAMES.Supervisor,
  });

  const list = await ok(
    call("Technician", "GET", `/api/sites/${site}/work-orders`),
  );
  assert.deepEqual(
    list.work_orders.find((w: WorkOrder) => w.id === order).approval,
    asked,
  );
  const shelved = await make({ asset_id: shelf, work_type: "improvement" });
  assert.equal(await ruleOf(shelved), "Improvements");
});

it("names the backup when the rule bars the approver's own request", async () => {
  await rule("Own work", {
    approver_person_id: id("Planner"),
    forbid_own_request: true,
  });
  await rule("By role", { approver_person_id: null, approver_role: "Manager" });
  const asked = await approvalOf(await make());
  assert.deepEqual(asked?.waits_for, {
    kind: "person",
    id: id("Supervisor"),
    name: NAMES.Supervisor,
  });
  assert.equal(asked?.backup, null);
  await rules("DELETE", `/${asked?.rule.id}`);
  assert.deepEqual((await approvalOf(await make()))?.waits_for, {
    kind: "role",
    role: "Manager",
  });
});

it("matches a cost only strictly over the limit, and None never", async () => {
  await rule("Any spend", { cost_over: 0 });
  const order = await make();
  assert.equal(await approvalOf(order), null, "None");
  await cost(order, 0);
  assert.equal(await approvalOf(order), null, "a typed zero is not over zero");
  await cost(order, 0.01);
  assert.equal(await ruleOf(order), "Any spend");
  await cost(order, null);
  assert.equal(await ruleOf(order), "Any spend", "a lower figure still waits");
});

it("reaches work already here only when an edit crosses a rule", async () => {
  const order = await make();
  await cost(order, 3000);
  await rule("Big jobs", { cost_over: 2500 });
  assert.equal(await approvalOf(order), null, "a new rule reaches nothing");
  await edit(order, { title: "Replace press seal and gasket" });
  await cost(order, 4000);
  assert.equal(await approvalOf(order), null, "it was over the limit already");
  await cost(order, 2500);
  await cost(order, 2501);
  assert.equal(await ruleOf(order), "Big jobs");

  await rule("Safety work", { work_type: "safety" });
  await edit(order, { work_type: "safety" });
  assert.deepEqual(await history(order), ["Big jobs waiting"]);
});

it("asks anew when an edit crosses into a rule higher in the list", async () => {
  await rule("Safety work", { work_type: "safety" });
  await rule("Big jobs", { cost_over: 2500 });
  const order = await make();
  await cost(order, 3000);
  await edit(order, { work_type: "safety" });
  assert.deepEqual(await history(order), [
    "Big jobs ended replaced",
    "Safety work waiting",
  ]);
});

it("lets waiting work be planned, kitted, scheduled and talked about, and nobody start it", async () => {
  await rule("Everything");
  const order = await make();
  await schedule(order);
  await ok(
    call(
      "Planner",
      "PUT",
      `/api/work-orders/${order}/readiness/machine_available`,
      { applies: true },
    ),
  );
  await ok(
    call("Technician", "POST", "/api/comments", {
      table: "work_order",
      record: order,
      id: randomUUID(),
      body: "The new seal is in the van",
      mentions: [],
      photos: [],
    }),
  );
  for (const who of ["Technician", "Supervisor", "Planner"] as const) {
    await edit(order, { lead_id: id(who) });
    assert.deepEqual(await answer(start(order, who)), WAITING, who);
  }
  for (const who of ["Manager", "Admin"] as const)
    assert.equal((await start(order, who)).status, 403, who);
  assert.equal(await statusOf(order), "scheduled");
});

it("refuses an agent's status move with the reason", async () => {
  await rule("Everything");
  const order = await make();
  await schedule(order);
  await edit(order, { lead_id: null });
  await writeAs(h.admin, async (tx) => {
    const { rows } = await tx.client.query<{ id: string }>(
      "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
      [site, agent],
    );
    await updateRecord(tx, "site_member", rows[0]?.id ?? "", {
      roles: ["Planner", "Supervisor"],
    });
  });
  assert.deepEqual(
    await writeAs(agent, (tx) =>
      applyWorkOrderCommand(tx, agent, order, {
        kind: "start",
        from: "scheduled",
      }),
    ),
    { error: "work_order_waiting_approval" },
  );
});

it("holds work put on hold before any start, and never work that has started", async () => {
  const off = await rule("Everything");
  const order = await make();
  await schedule(order);
  const hold = async (from: string) =>
    ok(move("Technician", order, "hold", { from, reason_key: "parts" }));
  const resume = async () => {
    const { holds } = await ok(
      call("Planner", "GET", `/api/work-orders/${order}`),
    );
    return ok(
      move("Technician", order, "resume", { hold_id: holds.at(-1).id }),
    );
  };
  await hold("scheduled");
  assert.equal((await resume()).work_order.status, "scheduled");
  assert.deepEqual(await answer(start(order)), WAITING);

  await rules("PATCH", `/${off}`, { enabled: false });
  await ok(start(order));
  await rule("Safety work", { work_type: "safety" });
  await edit(order, { work_type: "safety" });
  const asked = await approvalOf(order);
  assert.equal(asked?.started_before, true);
  assert.equal(approvalStopsStart(asked), false);
  await hold("in_progress");
  assert.equal((await resume()).work_order.status, "in_progress");
  await ok(move("Technician", order, "complete", { from: "in_progress" }));
  await ok(
    move("Supervisor", order, "back", {
      from: "complete",
      reason: "The guard is still off",
    }),
  );
  await ok(move("Technician", order, "complete", { from: "in_progress" }));
  await ok(move("Supervisor", order, "close", { from: "complete" }));
  await ok(
    move("Supervisor", order, "reopen", {
      from: "closed",
      reason: "It leaks again",
    }),
  );
  assert.deepEqual(await history(order), [
    "Everything ended rule_off",
    "Safety work waiting started",
  ]);
});

it("starts emergency work a person called an emergency, and keeps that it did", async () => {
  await rule("Everything");
  const order = await make({ urgency: "emergency" });
  const asked = await approvalOf(order);
  assert.equal(asked?.emergency, true);
  assert.equal(approvalStopsStart(asked), false);
  await schedule(order);
  assert.deepEqual(await answer(start(order)), [200, "in_progress"]);
  assert.equal((await approvalOf(order))?.started_before, true);

  const { rows } = await h.pool.query<{ id: string; event: string }>(
    `SELECT a.id, a.started_event_id AS event FROM work_order_approval a
     JOIN work_order_event e ON e.id = a.started_event_id
     WHERE a.work_order_id = $1 AND e.to_status = 'in_progress'`,
    [order],
  );
  assert.equal(rows.length, 1);
  const change = (fields: Record<string, unknown>) =>
    writeAs(id("Admin"), (tx) =>
      updateRecord(tx, "work_order_approval", rows[0]?.id ?? "", fields),
    );
  await assert.rejects(
    change({ started_event_id: null }),
    /work_order_approval_fixed/,
  );
  await assert.rejects(
    change({ backup_person_id: id("Planner") }),
    /work_order_approval_fixed/,
  );
  await assert.rejects(
    h.pool.query("DELETE FROM work_order_approval WHERE id = $1", [
      rows[0]?.id,
    ]),
  );
});

it("doesn't count an emergency only an agent chose, until a person confirms it", async () => {
  await rule("Everything");
  const made = await writeAs(agent, (tx) =>
    insertWorkOrder(tx, agent, site, {
      asset_id: press,
      location_id: line,
      title: "Agent says it is urgent",
      work_type: "corrective",
      sub_type_id: null,
      description: null,
      estimated_hours: null,
      urgency: "emergency",
    }),
  );
  assert.equal((await approvalOf(made.id))?.emergency, false);
  await schedule(made.id);
  assert.deepEqual(await answer(start(made.id)), WAITING);

  const { body, status } = await send(
    byKey(),
    "POST",
    `/api/sites/${site}/work-orders`,
    { ...input({ urgency: "emergency" }), id: randomUUID(), reason: "Leak" },
  );
  assert.equal(status, 202, JSON.stringify(body));
  const proposed = body.proposal.id as string;
  assert.deepEqual(await history(proposed), [], "a proposal asks nobody");
  const { proposal } = await ok(
    call("Planner", "GET", `/api/agent-proposals/${proposed}`),
  );
  await ok(
    call("Planner", "POST", `/api/agent-proposals/${proposed}/confirm`, {
      seen: proposal.seen,
      urgency: "emergency",
      priority: proposal.urgency_choices?.[0]?.priority ?? 1,
    }),
  );
  const confirmed = await approvalOf(proposed);
  assert.equal(confirmed?.rule.name, "Everything");
  assert.equal(confirmed?.emergency, true);
});

it("asks for an edit an agent makes under a grant, and tells a key nothing of who decides", async () => {
  await rule("Safety work", { work_type: "safety" });
  const order = await make();
  const written = await send(byKey(), "PATCH", `/api/work-orders/${order}`, {
    work_type: "safety",
    reason: "The guard is missing",
  });
  assert.equal(written.status, 200, JSON.stringify(written.body));
  assert.equal(await ruleOf(order), "Safety work");
  for (const path of [
    `/api/work-orders/${order}`,
    `/api/sites/${site}/work-orders`,
  ]) {
    const read = await send(byKey(), "GET", path);
    assert.equal(read.status, 200);
    assert.ok(!JSON.stringify(read.body).includes('"approval"'), path);
  }
});

it("asks for on-the-spot work after it started", async () => {
  await rule("Everything");
  const order = randomUUID();
  const receipt = await push({
    record_id: order,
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
  });
  assert.equal(receipt.outcome, "applied", JSON.stringify(receipt));
  assert.deepEqual(await history(order), ["Everything waiting started"]);
  assert.equal((await approvalOf(order))?.emergency, true);
});

it("keeps a start made with no signal, and refuses one made with it", async () => {
  await rule("Everything");
  const order = await make();
  await schedule(order);
  const begin = (made_offline: boolean) =>
    push({
      record_id: order,
      fields: { kind: "start", from: "scheduled" },
      made_offline,
    });
  const online = await begin(false);
  assert.deepEqual(
    [online.outcome, (online as { detail?: string }).detail],
    ["refused", "work_order_waiting_approval"],
  );
  assert.equal((await begin(true)).outcome, "applied");
  assert.equal(await statusOf(order), "in_progress");
  assert.deepEqual(await history(order), ["Everything waiting started"]);
});

it("checks a work order a phone makes, edits or settles a conflict on", async () => {
  await rule("Safety work", { work_type: "safety" });
  const order = randomUUID();
  const { estimated_hours: _, ...fields } = input({ location_id: line });
  assert.equal(
    (
      await push(
        {
          op: "create",
          record_id: order,
          fields: {
            ...fields,
            status: "approved",
            work_type: "safety",
          } as Record<string, Json>,
        },
        "Planner",
      )
    ).outcome,
    "applied",
  );
  assert.equal(await ruleOf(order), "Safety work");

  const edited = await make();
  const change = {
    op: "update",
    record_id: edited,
    fields: { work_type: "safety" },
  } as const;
  await push({ ...change, base: { work_type: 1 } }, "Planner");
  assert.equal(await ruleOf(edited), "Safety work");

  const clashed = await make();
  await edit(clashed, { work_type: "inspection" });
  const clash = await push(
    { ...change, record_id: clashed, base: { work_type: 1 } },
    "Planner",
  );
  assert.equal(clash.outcome, "conflict");
  assert.equal(await approvalOf(clashed), null, "nothing was written yet");
  const conflict = {
    table: "sync_conflict",
    record_id: clash.conflicts[0]?.id ?? "",
  };
  const settled = randomUUID();
  await push(
    {
      ...conflict,
      change_id: settled,
      fields: { kind: "settle", keep: "device", seen: 2 },
    },
    "Planner",
  );
  assert.equal(await ruleOf(clashed), "Safety work");

  await rule("Inspections", { work_type: "inspection" });
  const undone = await push(
    { ...conflict, fields: { kind: "undo", change_id: settled } },
    "Planner",
  );
  assert.equal(undone.outcome, "applied", JSON.stringify(undone));
  assert.equal(await ruleOf(clashed), "Inspections");
});

it("leaves what phones hold as it was", async () => {
  await rule("Everything");
  const order = await make();
  const phone = await h.device(id("Technician"), "approval-phone");
  await phone.engine.syncUntilDrained();
  const held = phone.store.record("work_order", order);
  assert.equal(held?.version, 1);
  assert.ok(held && !("approval" in held.data));
  const synced: string[] = SYNC_REGISTRY.map((t) => t.table);
  assert.ok(!synced.includes("work_order_approval"));
});

it("asks for work a PM raises", async () => {
  await rule("PM work", { work_type: "preventive" });
  await ok(
    call("Planner", "POST", `/api/sites/${site}/pms`, {
      asset_id: press,
      title: "Grease press bearings",
      interval_days: 30,
      start_on: new Date(Date.now() - 28 * 86_400_000)
        .toISOString()
        .slice(0, 10),
      lead_days: 4,
    }),
  );
  await runPmSweep(h.appPool, new Date());
  const { rows } = await h.pool.query<{ id: string }>(
    "SELECT id FROM work_order WHERE site_id = $1 AND pm_id IS NOT NULL",
    [site],
  );
  assert.equal(rows.length, 1);
  const order = rows[0]?.id ?? "";
  assert.equal(await ruleOf(order), "PM work");
  await schedule(order);
  assert.deepEqual(await answer(start(order)), WAITING);
});

it("asks nobody for an imported work order until an edit crosses a rule", async () => {
  await rule("Line work", { location_id: line });
  await rule("Big jobs", { cost_over: 2500 });
  const { id: order } = await writeAs(id("Planner"), async (tx) => {
    await setAuditContext(tx, { source: "import" });
    return insertWorkOrder(tx, id("Planner"), site, {
      asset_id: press,
      location_id: line,
      title: "Imported job",
      work_type: "corrective",
      sub_type_id: null,
      description: null,
      estimated_hours: null,
      urgency: "normal",
    });
  });
  assert.equal(await approvalOf(order), null);
  await edit(order, { title: "Imported job, renamed" });
  await cost(order, 100);
  assert.equal(await approvalOf(order), null);
  await cost(order, 2600);
  assert.equal(await ruleOf(order), "Line work", "the first in the list asks");
});

it("ends what waits when the work order is cancelled, or its rule or site is off", async () => {
  const seen: string[][] = [];
  for (const end of [
    (order: string) =>
      ok(
        move("Planner", order, "cancel", {
          from: "approved",
          reason: "Not needed",
        }),
      ),
    (_: string, by: string) => rules("PATCH", `/${by}`, { enabled: false }),
    (_: string, by: string) => rules("DELETE", `/${by}`),
    () => rules("PATCH", "", { on: false }),
  ]) {
    const by = await rule("Everything");
    const order = await make();
    await end(order, by);
    assert.equal(await approvalOf(order), null);
    seen.push(await history(order));
    await rules("PATCH", "", { on: true });
    for (const { id: old } of (await rules("GET")).rules)
      await rules("DELETE", `/${old}`);
  }
  assert.deepEqual(seen.flat(), [
    "Everything ended cancelled",
    "Everything ended rule_off",
    "Everything ended rule_removed",
    "Everything ended site_off",
  ]);
});

it("leaves nothing waiting under a rule switched off while it asked", async () => {
  const by = await rule("Everything");
  let off: Promise<unknown> | undefined;
  const order = await writeAs(id("Planner"), async (tx) => {
    const made = await insertWorkOrder(tx, id("Planner"), site, {
      asset_id: press,
      location_id: line,
      title: "Raised as the rule ends",
      work_type: "corrective",
      sub_type_id: null,
      description: null,
      estimated_hours: null,
      urgency: "normal",
    });
    off = rules("PATCH", `/${by}`, { enabled: false });
    const waits = async () =>
      (
        await h.pool.query(
          "SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND NOT granted",
        )
      ).rows.length > 0;
    while (!(await waits())) await new Promise((r) => setTimeout(r, 10));
    // The rule's end waits for this work order, and never holds one up:
    // a setting that locks the site and then this row would deadlock here.
    await applyWorkOrderUpdate(tx, id("Planner"), made.id, {
      estimated_cost: 10,
    });
    return made.id;
  });
  await off;
  assert.deepEqual(await history(order), ["Everything ended rule_off"]);

  await writeAs(id("Admin"), async (tx) => {
    await lockApprovals(tx, site, "work_order");
    await make();
  });
});

it("says in Activity who was asked, that work started first, and why it ended", async () => {
  const by = await rule("Big jobs");
  const order = await make({ urgency: "emergency" });
  await schedule(order);
  await ok(start(order));
  await rules("PATCH", `/${by}`, { enabled: false });
  const page: AuditPage = await ok(
    call(
      "Admin",
      "GET",
      `/api/sites/${site}/audit?${new URLSearchParams({ table: "work_order", record: order })}`,
    ),
  );
  const shown = page.entries.filter((e) => /approval/i.test(e.action));
  assert.deepEqual(
    shown.map((e) => e.action),
    ["Approval ended", "Started before approval", "Asked for approval"],
  );
  assert.deepEqual(
    shown[2]?.fields.map((f) => [f.name, f.after]),
    [
      ["Waits for", NAMES.Manager],
      ["Backup", NAMES.Supervisor],
      ["Rule", "Big jobs"],
    ],
  );
  assert.ok(
    shown[0]?.fields.some(
      (f) => f.name === "Why" && f.after === "The rule was switched off",
    ),
  );
});
