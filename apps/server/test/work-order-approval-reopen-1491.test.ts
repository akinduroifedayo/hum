import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, it } from "node:test";
import {
  type ActorTx,
  createRecord,
  type RecordFields,
  readAuditTrail,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  approvalPaths,
  parseAgentProposalDetail,
  parseAgentWithKey,
  parseApprovalRules,
  type Role,
  type WorkOrderDetail,
} from "@hum/session";
import type { Change, Receipt } from "@hum/sync";
import { createAgentProposalsService } from "../src/agent-proposals.ts";
import {
  createWorkOrderApprovalDecisionsService,
  type WorkOrderApprovalDecisionsService,
} from "../src/work-order-approval-decisions.ts";
import { standingDecisions } from "../src/work-order-approval-reads.ts";
import { reopenApproval } from "../src/work-order-approval-reopen.ts";
import { ruledWorkOf } from "../src/work-order-approvals.ts";
import { itemIn } from "./approval-answers.ts";
import {
  callHeaders,
  noCloseOutRequired,
  readyToSchedule,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

const PEOPLE = {
  Ada: "Admin",
  Grace: "Manager",
  Mona: "Manager",
  Sam: "Supervisor",
  Priya: "Planner",
  Dana: "Technician",
} as const satisfies Record<string, Role>;
type Who = keyof typeof PEOPLE;

let h: SyncHarness;
let decisions: WorkOrderApprovalDecisionsService;
let site = "";
let agent = "";
let agentKey = "";
const people = new Map<Who, string>();
const tokens = new Map<Who, string>();
const members = new Map<string, string>();
const id = (who: Who) => people.get(who) as string;
/** Line holds Press, which holds Pump. Store holds Shelf. */
const at = { line: "", store: "", press: "", pump: "", shelf: "" };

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
const call = (who: Who, method: string, path: string, body?: unknown) =>
  send(h.bearer(tokens.get(who) ?? ""), method, path, body);
async function ok(sent: ReturnType<typeof send>) {
  const { status, body } = await sent;
  assert.ok(status < 300, `${status} ${JSON.stringify(body)}`);
  return body;
}
const writeAs = <T>(who: string, fn: (tx: ActorTx) => Promise<T>) =>
  withActor(h.appPool, who, fn);

const rules = async (method: string, path = "", body?: unknown) =>
  parseApprovalRules(
    await ok(
      call("Ada", method, `/api/sites/${site}/approval-rules${path}`, body),
    ),
  );
const rule = async (name: string, over: object = {}) =>
  (
    await rules("POST", "", {
      name,
      work_type: null,
      cost_over: null,
      location_id: null,
      asset_id: null,
      approver_person_id: id("Grace"),
      approver_role: null,
      backup_person_id: id("Sam"),
      forbid_own_request: false,
      ...over,
    })
  ).rules.at(-1)?.id ?? "";
const BIG = { cost_over: 2500 };
const SAFETY = { work_type: "safety" };

const patch = (who: Who, order: string, changes: object) =>
  call(who, "PATCH", `/api/work-orders/${order}`, changes);
async function make(estimated_cost: number | null = null, over: object = {}) {
  const made: WorkOrderDetail = await ok(
    call("Priya", "POST", `/api/sites/${site}/work-orders`, {
      asset_id: at.press,
      location_id: null,
      title: "Replace press seal",
      work_type: "corrective",
      sub_type_id: null,
      description: null,
      estimated_hours: null,
      urgency: "normal",
      ...over,
    }),
  );
  const order = made.work_order.id;
  if (estimated_cost !== null)
    await ok(patch("Priya", order, { estimated_cost }));
  return order;
}

async function rowOf(tx: ActorTx, order: string) {
  const { rows } = await tx.client.query(
    "SELECT * FROM work_order WHERE id = $1 FOR NO KEY UPDATE",
    [order],
  );
  return rows[0] as Record<string, unknown>;
}
/** An edit and its look at the rules, in one transaction. */
async function editIn(
  tx: ActorTx,
  order: string,
  changes: Record<string, unknown>,
) {
  const was = ruledWorkOf(await rowOf(tx, order));
  await updateRecord(tx, "work_order", order, changes);
  return reopenApproval(tx, order, was);
}
const edit = (
  order: string,
  changes: Record<string, unknown>,
  who = id("Priya"),
) => writeAs(who, (tx) => editIn(tx, order, changes));

/**
 * The same for a work order moved to another machine or place, which the
 * database refuses today, so its rule is off while this one is written.
 */
const moveTo = (order: string, asset: string | null, location: string) =>
  withActor(h.pool, id("Priya"), async (tx) => {
    const places = (does: string) =>
      tx.client.query(
        `ALTER TABLE work_order ${does} TRIGGER hum_a_work_order_rules`,
      );
    await places("DISABLE");
    const asked = await editIn(tx, order, {
      asset_id: asset,
      location_id: location,
    });
    await places("ENABLE");
    return asked;
  });

/** Every approval the work order has had, oldest first. */
async function history(order: string) {
  const { rows } = await h.pool.query<{
    rule_name: string;
    state: string;
    end_cause: string | null;
    started: boolean;
    cost: number | null;
  }>(
    `SELECT a.rule_name, a.state, a.end_cause, a.started_event_id IS NOT NULL AS started,
            d.estimated_cost::float8 AS cost
     FROM work_order_approval a
     LEFT JOIN work_order_approval_decision d ON d.approval_id = a.id
     WHERE a.work_order_id = $1 ORDER BY a.asked_order`,
    [order],
  );
  return rows.map((r) =>
    [
      r.rule_name,
      r.state,
      r.end_cause,
      r.cost && `at ${r.cost}`,
      r.started && "started",
    ]
      .filter(Boolean)
      .join(" "),
  );
}
const standing = async (order: string) =>
  (await standingDecisions(h.pool, [order])).get(order) ?? null;

async function decide(who: Who, order: string, body: object) {
  const { rows } = await h.pool.query<{ id: string }>(
    `SELECT id FROM work_order_approval
     WHERE work_order_id = $1 ORDER BY asked_order DESC LIMIT 1`,
    [order],
  );
  const approval = rows[0]?.id ?? "";
  const item = await ok(call("Ada", "GET", approvalPaths.item(approval)));
  return decisions.decide(id(who), approval, {
    facts_version: itemIn("reading an approval", item).facts_version,
    ...body,
  });
}
async function answer(who: Who, order: string, body: object) {
  const made = await decide(who, order, body);
  assert.ok(!("error" in made), JSON.stringify(made));
  return made.decided;
}
const approve = (order: string, who: Who = "Grace") =>
  answer(who, order, { decision: "approved" });
const reject = (order: string) =>
  answer("Grace", order, { decision: "rejected", reason: "Too dear" });

const move = (who: Who, order: string, kind: string, body: object) =>
  call(who, "POST", `/api/work-orders/${order}/${kind}`, body);
async function schedule(order: string) {
  await ok(patch("Priya", order, { lead_id: id("Dana") }));
  await ok(move("Priya", order, "plan", { from: "approved" }));
  await readyToSchedule(h.pool, id("Priya"), order);
  await ok(move("Priya", order, "schedule", { from: "planned" }));
}
const start = async (order: string) => {
  const { status, body } = await move("Dana", order, "start", {
    from: "scheduled",
  });
  return [status, body.error ?? body.work_order.status];
};
const STARTED = [200, "in_progress"];
const WAITING = [409, "work_order_waiting_approval"];
const hold = (order: string, from: string) =>
  ok(move("Dana", order, "hold", { from, reason_key: "parts" }));
async function resume(order: string) {
  const { holds } = await ok(call("Dana", "GET", `/api/work-orders/${order}`));
  const done = await ok(
    move("Dana", order, "resume", { hold_id: holds.at(-1).id }),
  );
  return done.work_order.status;
}

const setRoles = (person: string, roles: Role[]) =>
  writeAs(h.admin, (tx) =>
    updateRecord(tx, "site_member", members.get(person) as string, { roles }),
  );

function offline(order: string, over: Partial<Change>): Change {
  return {
    change_id: randomUUID(),
    table: "work_order",
    site_id: site,
    record_id: order,
    op: "update",
    fields: {},
    base: {},
    made_at: new Date().toISOString(),
    made_offline: true,
    ...over,
  };
}
async function push(who: Who, ...changes: Change[]) {
  const { receipts } = await ok(
    call(who, "POST", "/api/sync/push", { changes }),
  );
  return (receipts as Receipt[]).map((r) => r.outcome);
}

/** Starts `then` while `hold` keeps its locks, and commits once `then` waits for one. */
async function whileHeld<T>(
  who: string,
  holdIt: (tx: ActorTx) => Promise<unknown>,
  then: () => Promise<T>,
): Promise<T> {
  let waiting: Promise<T> | undefined;
  await writeAs(who, async (tx) => {
    await holdIt(tx);
    waiting = then();
    waiting.catch(() => {});
    const until = Date.now() + 10_000;
    for (;;) {
      const { rows } = await h.pool.query(
        `SELECT 1 FROM pg_stat_activity
         WHERE datname = current_database() AND wait_event_type = 'Lock'`,
      );
      if (rows.length > 0) return;
      assert.ok(Date.now() < until, "nothing waited for a lock");
      await new Promise((r) => setTimeout(r, 10));
    }
  });
  return waiting as Promise<T>;
}

before(async () => {
  h = await startSyncHarness();
  decisions = createWorkOrderApprovalDecisionsService({ pool: h.appPool });
  people.set("Ada", h.admin);
  for (const who of Object.keys(PEOPLE) as Who[])
    if (who !== "Ada") people.set(who, await h.person(`${who} Sample`));
  site = (await h.createSite("Example Mill", [])).id;
  await noCloseOutRequired(h.pool, site);
  await writeAs(h.admin, async (tx) => {
    const add = async (table: string, fields: object) =>
      (
        await createRecord<RecordFields>(tx, table, {
          site_id: site,
          ...fields,
        })
      ).id;
    for (const [who, person] of people)
      if (who !== "Ada")
        members.set(
          person,
          await add("site_member", { person_id: person, roles: [PEOPLE[who]] }),
        );
    at.line = await add("location", { name: "Example Line" });
    at.store = await add("location", { name: "Example Store" });
    at.press = await add("asset", {
      name: "Example Press",
      location_id: at.line,
    });
    at.pump = await add("asset", {
      name: "Example Pump",
      location_id: at.line,
      parent_id: at.press,
    });
    at.shelf = await add("asset", {
      name: "Example Shelf",
      location_id: at.store,
    });
  });
  for (const who of people.keys())
    tokens.set(who, (await h.signIn(id(who))).token);
  const added = parseAgentWithKey(
    await ok(
      call("Ada", "POST", "/api/agents", {
        name: "Example Agent",
        acts_for_id: null,
        sites: [{ site_id: site, roles: ["Planner"] }],
        company_role: null,
      }),
    ),
  );
  agent = added.agent.id;
  agentKey = added.key.key;
});
after(() => h?.close());

beforeEach(async () => {
  for (const { id: old } of (await rules("GET")).rules)
    await rules("DELETE", `/${old}`);
  await rules("PATCH", "", { on: true });
  for (const [who, role] of Object.entries(PEOPLE))
    if (who !== "Ada") await setRoles(id(who as Who), [role]);
});

it("asks again only when the cost goes from the limit or under it to over it", async () => {
  await rule("Big jobs", BIG);
  const order = await make(2501);
  const first = await approve(order);
  for (const estimated_cost of [9000, 2501, 2500, null, 0, 2400])
    assert.equal(await edit(order, { estimated_cost }), null);
  assert.deepEqual(await standing(order), first);

  const asked = await edit(order, { estimated_cost: 2500.01 });
  assert.deepEqual(asked?.earlier, first);
  assert.equal(asked?.earlier?.estimated_cost, 2501);
  assert.equal(asked?.started_before, false);
  assert.equal(await standing(order), null);
  assert.deepEqual(await history(order), [
    "Big jobs approved at 2501",
    "Big jobs waiting",
  ]);
});

it("leaves the approval standing on an edit no rule reads", async () => {
  await rule("Everything");
  const order = await make(3000);
  const first = await approve(order);
  for (const changes of [
    { title: "Replace press seal and gasket" },
    { description: "Leaking since Tuesday", estimated_hours: 6 },
    { lead_id: id("Dana") },
    { estimated_cost: 8000, work_type: "improvement" },
  ])
    assert.equal(await edit(order, changes), null);
  assert.deepEqual(await standing(order), first);
});

for (const { what, set, from, to, asks } of [
  {
    what: "into the first of two rules that never overlap",
    set: [
      ["Safety work", SAFETY],
      ["Inspections", { work_type: "inspection" }],
    ],
    from: { work_type: "inspection" },
    to: { work_type: "safety" },
    asks: "Safety work",
  },
  {
    what: "into the second of two rules that never overlap",
    set: [
      ["Safety work", SAFETY],
      ["Inspections", { work_type: "inspection" }],
    ],
    from: { work_type: "safety" },
    to: { work_type: "inspection" },
    asks: "Inspections",
  },
  {
    what: "into a lower rule, and asks under the first that still matches",
    set: [
      ["Safety work", SAFETY],
      ["Big jobs", BIG],
    ],
    from: { work_type: "safety", estimated_cost: 100 },
    to: { estimated_cost: 3000 },
    asks: "Safety work",
  },
  {
    what: "into a higher rule",
    set: [
      ["Safety work", SAFETY],
      ["Big jobs", BIG],
    ],
    from: { estimated_cost: 3000 },
    to: { work_type: "safety" },
    asks: "Safety work",
  },
  {
    what: "into a higher limit",
    set: [
      ["Huge jobs", { cost_over: 10_000 }],
      ["Big jobs", BIG],
    ],
    from: { estimated_cost: 3000 },
    to: { estimated_cost: 10_001 },
    asks: "Huge jobs",
  },
  {
    what: "out of the first of two rules that both matched",
    set: [
      ["Safety work", SAFETY],
      ["Big jobs", BIG],
    ],
    from: { work_type: "safety", estimated_cost: 3000 },
    to: { work_type: "corrective" },
    asks: null,
  },
  {
    what: "into half of a rule with two conditions",
    set: [
      ["Big safety jobs", { ...SAFETY, ...BIG }],
      ["Inspections", { work_type: "inspection" }],
    ],
    from: { work_type: "inspection", estimated_cost: 100 },
    to: { work_type: "safety" },
    asks: null,
  },
] as {
  what: string;
  set: [string, object][];
  from: Record<string, unknown>;
  to: Record<string, unknown>;
  asks: string | null;
}[])
  it(`reads the rules in order on an edit ${what}`, async () => {
    for (const [name, over] of set) await rule(name, over);
    const { estimated_cost = null, ...over } = from;
    const order = await make(estimated_cost as number | null, over);
    const first = await approve(order);
    const asked = await edit(order, to);
    assert.deepEqual(asked?.earlier ?? null, asks && first);
    assert.equal(
      (await history(order)).at(1) ?? null,
      asks && `${asks} waiting`,
    );
    assert.deepEqual(await standing(order), asks ? null : first);
  });

it("asks again when the machine or place comes under a rule, and not within it", async () => {
  await rule("Press work", { asset_id: at.press });
  await rule("Store work", { location_id: at.store });
  const order = await make(null, { asset_id: at.pump });
  const first = await approve(order);
  assert.equal(await moveTo(order, at.press, at.line), null, "up its own tree");
  assert.equal(await moveTo(order, null, at.line), null, "out of every rule");
  assert.deepEqual(await standing(order), first);

  const back = await moveTo(order, at.pump, at.line);
  assert.deepEqual(back?.earlier, first, "under Press again");
  await approve(order);
  assert.ok(await moveTo(order, at.shelf, at.store), "a machine in Store");
  await approve(order);
  assert.equal(await moveTo(order, null, at.store), null, "Store itself");
  assert.deepEqual(await history(order), [
    "Press work approved",
    "Press work approved",
    "Store work approved",
  ]);
});

it("asks once about work that already waits", async () => {
  await rule("Safety work", SAFETY);
  await rule("Big jobs", BIG);
  const order = await make(3000);
  await approve(order);
  const [first, again] = await writeAs(id("Priya"), async (tx) => {
    const was = ruledWorkOf(await rowOf(tx, order));
    await updateRecord(tx, "work_order", order, SAFETY);
    return [
      await reopenApproval(tx, order, was),
      await reopenApproval(tx, order, was),
    ];
  });
  assert.ok(first?.earlier);
  assert.equal(again, null);
  assert.equal(await edit(order, { estimated_cost: 100 }), null);
  assert.equal(await edit(order, { estimated_cost: 3000 }), null);
  assert.deepEqual(await history(order), [
    "Big jobs approved at 3000",
    "Safety work waiting",
  ]);
});

it("says so when a rule higher in the list takes over from the one that waits", async () => {
  await rule("Safety work", SAFETY);
  await rule("Big jobs", BIG);
  const order = await make(3000);
  const asked = await edit(order, SAFETY);
  assert.ok(asked);
  assert.equal(asked.earlier, null, "nobody had decided");
  assert.deepEqual(await history(order), [
    "Big jobs ended replaced",
    "Safety work waiting",
  ]);
});

it("leaves rejected work with the planner until it is submitted again", async () => {
  await rule("Big jobs", BIG);
  await rule("Safety work", SAFETY);
  const order = await make(3000);
  const first = await reject(order);
  assert.equal(await edit(order, { estimated_cost: 2000 }), null);
  assert.equal(await edit(order, { ...SAFETY, estimated_cost: 2600 }), null);
  assert.deepEqual(await standing(order), first);

  await ok(
    call("Priya", "POST", approvalPaths.submitAgain(order), {
      approval_id: first.approval_id,
    }),
  );
  assert.deepEqual(await history(order), [
    "Big jobs rejected at 3000",
    "Big jobs waiting",
  ]);
});

it("holds work that hasn't started, put on hold or not, until it is approved again", async () => {
  await rule("Everything on Press", { asset_id: at.press });
  await rule("Big jobs", BIG);
  const order = await make(100);
  await approve(order);
  await schedule(order);
  await hold(order, "scheduled");
  const asked = await edit(order, { estimated_cost: 4850 });
  assert.equal(asked?.started_before, false);
  assert.equal(await resume(order), "scheduled");
  assert.deepEqual(await start(order), WAITING);
  await approve(order);
  assert.deepEqual(await start(order), STARTED);
});

for (const paused of [false, true])
  it(`lets work ${paused ? "on hold after its start" : "in progress"} carry on`, async () => {
    await rule("Big jobs", BIG);
    const order = await make(3000);
    await approve(order);
    await ok(patch("Priya", order, { estimated_cost: 100 }));
    await schedule(order);
    assert.deepEqual(await start(order), STARTED);
    if (paused) await hold(order, "in_progress");
    const asked = await edit(order, { estimated_cost: 4850 });
    assert.equal(asked?.started_before, true);
    if (!paused) await hold(order, "in_progress");
    assert.equal(await resume(order), "in_progress");

    const late = await reject(order);
    assert.deepEqual([late.started_before, late.estimated_cost], [true, 4850]);
    await ok(patch("Priya", order, { estimated_cost: 2000 }));
    const next = await edit(order, { estimated_cost: 7000 });
    assert.deepEqual(next?.earlier, late, "nobody submits running work again");
    assert.deepEqual(await history(order), [
      "Big jobs approved at 3000",
      "Big jobs rejected at 4850 started",
      "Big jobs waiting started",
    ]);
  });

it("asks again about emergency work, which can still start", async () => {
  await rule("Everything on Press", { asset_id: at.press });
  await rule("Big jobs", BIG);
  const order = await make(null, { urgency: "emergency" });
  await approve(order);
  await schedule(order);
  const asked = await edit(order, { estimated_cost: 4850 });
  assert.equal(asked?.started_before, false);
  assert.deepEqual(await start(order), STARTED);
  assert.deepEqual(await history(order), [
    "Everything on Press approved",
    "Everything on Press waiting started",
  ]);
});

it("takes an edit made with no signal, once, and keeps work started meanwhile", async () => {
  await rule("Safety work", SAFETY);
  await rule("Inspections", { work_type: "inspection" });
  const order = await make(null, { work_type: "inspection" });
  await approve(order);
  await schedule(order);
  const late = offline(order, {
    fields: { work_type: "safety" },
    base: { work_type: 1 },
  });
  assert.deepEqual(await push("Priya", late), ["applied"]);
  assert.deepEqual(await push("Priya", late), ["applied"], "sent twice");
  const waits = ["Inspections approved", "Safety work waiting"];
  assert.deepEqual(await history(order), waits);

  const begin = { op: "command", fields: { kind: "start", from: "scheduled" } };
  const signal = { ...begin, made_offline: false } as Partial<Change>;
  assert.deepEqual(await push("Dana", offline(order, signal)), ["refused"]);
  assert.deepEqual(
    await push(
      "Dana",
      offline(order, begin as Partial<Change>),
      offline(order, {
        op: "command",
        fields: { kind: "complete", from: "in_progress" },
      }),
    ),
    ["applied", "applied"],
  );
  assert.deepEqual(await history(order), [
    waits[0],
    "Safety work waiting started",
  ]);
  assert.equal((await approve(order)).started_before, true);
});

it("asks again for an agent's own edit, and for one a person accepts", async () => {
  await rule("Safety work", SAFETY);
  await rule("Inspections", { work_type: "inspection" });
  const order = await make(null, { work_type: "inspection" });
  const first = await approve(order);
  const byKey = (work_type: string) =>
    send(
      { authorization: `Bearer ${agentKey}` },
      "PATCH",
      `/api/work-orders/${order}`,
      { work_type, reason: "The guard is missing" },
    );
  const proposed = await byKey("safety");
  assert.equal(proposed.status, 202, JSON.stringify(proposed.body));
  assert.deepEqual(await standing(order), first, "a proposal changes nothing");
  const path = `/api/agent-proposals/${proposed.body.proposal.id}`;
  const { proposal } = parseAgentProposalDetail(
    await ok(call("Priya", "GET", path)),
  );
  await ok(call("Priya", "POST", `${path}/confirm`, { seen: proposal.seen }));
  // The accepted change is written once its Undo closes.
  await createAgentProposalsService({
    pool: h.appPool,
    now: () => Date.now() + 3_600_000,
  }).finalizeDue();
  assert.deepEqual(await history(order), [
    "Inspections approved",
    "Safety work waiting",
  ]);
  await approve(order);

  await ok(
    call("Ada", "PUT", `/api/agents/${agent}/grants`, {
      site_id: site,
      action: "editWorkOrders",
      on: true,
    }),
  );
  assert.equal((await byKey("inspection")).status, 200);
  assert.equal((await history(order)).at(-1), "Inspections waiting");
  const own = await edit(order, SAFETY, agent);
  assert.ok(own, "the agent as the one who writes");
  assert.deepEqual(
    await decisions.decide(agent, own.approval_id, {
      facts_version: "1",
      decision: "approved",
    }),
    { error: "approval_needs_person" },
  );
});

it("asks whoever may decide now, and keeps what someone who has left the role decided", async () => {
  await rule("Big jobs", {
    ...BIG,
    approver_person_id: null,
    approver_role: "Manager",
  });
  const order = await make(3000);
  const first = await approve(order);
  await setRoles(id("Grace"), ["Technician"]);
  assert.deepEqual(await standing(order), first);
  await edit(order, { estimated_cost: 100 });
  assert.deepEqual(
    (await edit(order, { estimated_cost: 5000 }))?.earlier,
    first,
  );
  assert.deepEqual(await decide("Grace", order, { decision: "approved" }), {
    error: "approval_not_asked",
  });
  assert.equal((await approve(order, "Mona")).estimated_cost, 5000);

  const { rows } = await h.pool.query<{ id: string }>(
    "SELECT id FROM work_order_approval_decision WHERE approval_id = $1",
    [first.approval_id],
  );
  const trail = await readAuditTrail(
    h.pool,
    "work_order_approval_decision",
    rows[0]?.id ?? "",
  );
  assert.equal(trail.length, 1, "the first decision was never written over");
  assert.deepEqual(
    [trail[0]?.created_by, trail[0]?.after_value.estimated_cost],
    [id("Grace"), 3000],
  );
});

it("reopens nothing for a planner whose role is gone", async () => {
  await rule("Safety work", SAFETY);
  await rule("Inspections", { work_type: "inspection" });
  const order = await make(null, { work_type: "inspection" });
  const first = await approve(order);
  await setRoles(id("Priya"), ["Technician"]);
  assert.equal((await patch("Priya", order, SAFETY)).status, 403);
  const late = offline(order, {
    fields: { work_type: "safety" },
    base: { work_type: 1 },
  });
  assert.deepEqual(await push("Priya", late), ["refused"]);
  assert.deepEqual(await standing(order), first);
});

it("asks nobody while the rule or the site is off", async () => {
  const by = await rule("Big jobs", BIG);
  const order = await make(3000);
  const first = await approve(order);
  await edit(order, { estimated_cost: 100 });
  await rules("PATCH", `/${by}`, { enabled: false });
  assert.equal(await edit(order, { estimated_cost: 3000 }), null);
  await rules("PATCH", `/${by}`, { enabled: true });
  assert.equal(await edit(order, { estimated_cost: 3100 }), null);
  await edit(order, { estimated_cost: 100 });
  await rules("PATCH", "", { on: false });
  assert.equal(await edit(order, { estimated_cost: 3000 }), null);
  assert.deepEqual(await standing(order), first);
});

it("asks once when two edits cross at the same time", async () => {
  await rule("Safety work", SAFETY);
  await rule("Big jobs", BIG);
  await rule("Inspections", { work_type: "inspection" });
  const order = await make(100, { work_type: "inspection" });
  const first = await approve(order);
  let one: Awaited<ReturnType<typeof edit>> = null;
  const two = await whileHeld(
    id("Priya"),
    async (tx) => {
      one = await editIn(tx, order, SAFETY);
    },
    () => edit(order, { estimated_cost: 3000 }, id("Sam")),
  );
  assert.deepEqual((one as typeof two)?.earlier, first);
  assert.equal(two, null);
  assert.deepEqual(await history(order), [
    "Inspections approved at 100",
    "Safety work waiting",
  ]);
});

it("puts an edit after the decision or the start it waited for", async () => {
  await rule("Safety work", SAFETY);
  await rule("Everything");
  const order = await make(100);
  const { rows } = await h.pool.query<{ id: string }>(
    "SELECT id FROM work_order_approval WHERE work_order_id = $1",
    [order],
  );
  // The edit holds the work order first, so the answer was about older work.
  const stale = await whileHeld(
    id("Priya"),
    (tx) => editIn(tx, order, { estimated_cost: 200 }),
    () => decide("Grace", order, { decision: "approved" }),
  );
  assert.equal("error" in stale && stale.error, "approval_work_changed");

  // The answer lands first, so the edit that waited reopens it.
  const [reopened] = await whileHeld(
    id("Ada"),
    async (tx) => rowOf(tx, order),
    async () => {
      const answered = decide("Grace", order, { decision: "approved" });
      return Promise.all([answered.then(() => edit(order, SAFETY)), answered]);
    },
  );
  assert.equal(reopened?.earlier?.approval_id, rows[0]?.id);
  await approve(order);
  await schedule(order);

  await ok(patch("Priya", order, { work_type: "corrective" }));
  const refused = await whileHeld(
    id("Priya"),
    (tx) => editIn(tx, order, SAFETY),
    () => start(order),
  );
  assert.deepEqual(refused, WAITING, "a start reads the edit it waited for");
});

it("leaves nothing waiting under a rule switched off while an edit crossed it", async () => {
  const by = await rule("Safety work", SAFETY);
  await rule("Everything");
  const order = await make();
  await approve(order);
  await whileHeld(
    id("Priya"),
    (tx) => editIn(tx, order, SAFETY),
    () => rules("PATCH", `/${by}`, { enabled: false }),
  );
  assert.deepEqual(await history(order), [
    "Everything approved",
    "Safety work ended rule_off",
  ]);
});
