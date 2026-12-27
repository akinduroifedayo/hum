import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "node:test";
import { setAuditContext } from "@hum/db";
import type { Role } from "@hum/session";
import type { Change } from "@hum/sync";
import { applyWorkOrderUpdate, insertWorkOrder } from "../src/work-orders.ts";
import { costBefore, jobBefore, upgrade } from "./approval-before.ts";
import {
  activity,
  approve,
  ask,
  atOnce,
  begin,
  type Caller,
  good,
  item,
  latest,
  orderAs,
  peopleTold,
  pushed,
  REJECTED,
  reject,
  said,
  someone,
  startByPhone,
  submit,
} from "./approval-calls.ts";
import {
  byApi,
  byMcp,
  confirm,
  DOORS,
  GRANT,
  held,
  leaves,
  program,
  proposed,
  refusalIn,
  START,
} from "./approval-doors.ts";
import {
  agent,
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
  make,
  move,
  ok,
  press,
  rule,
  rules,
  schedule,
  site,
  statusOf,
  WAITING,
  writeAs,
} from "./approval-harness.ts";

// The rule #1613 lets an Admin set, "estimated cost over $2,500", against
// scheduled work estimated at $5,200, $6,000 and $7,000 with nothing else in
// its way (#1481).

const AMOUNTS = [5200, 6000, 7000];
const COSTLY = "Costly work";
const costly = () => rule(COSTLY, { cost_over: 2500 });
const REFUSED = ["refused", "work_order_waiting_approval"];
const APPLIED = ["applied", null];

/** Scheduled for the Technician, at this estimate. */
async function job(estimate: number | null, over: object = {}) {
  const order = await make(over);
  if (estimate !== null) await cost(order, estimate);
  await schedule(order);
  return order;
}
/** One after another: the first one scheduled makes the shift the others use. */
async function three() {
  const orders: string[] = [];
  for (const amount of AMOUNTS) orders.push(await job(amount));
  return orders;
}
/** A start sent from a phone that has signal, `over` changing what it sends. */
const online = (who: Caller, order: string, over: Partial<Change> = {}) =>
  startByPhone(who, order, { made_offline: false, ...over });

/** People who may start work and hold this role too, so only the approval can stop them. */
const starters = async () =>
  Promise.all(
    (["Technician", "Supervisor", "Planner", "Manager", "Admin"] as const).map(
      async (role): Promise<[Role, Caller]> => [
        role,
        (
          await someone(
            `${role} Example`,
            ...new Set<Role>([role, "Technician"]),
          )
        ).by,
      ],
    ),
  );

/** Everyone and everything that can try to start work, ready before any rule asks. */
const gather = async () => ({
  everyone: await starters(),
  planner: await program(["Planner", "Supervisor"]),
  trusted: await program(["Planner", "Supervisor"], GRANT),
});
let gathered: ReturnType<typeof gather> | undefined;
const comers = () => (gathered ??= gather());
/** Tries every door that puts work In progress, and holds that none left a trace. */
async function heldAtEveryDoor(
  order: string,
  { everyone, planner, trusted }: Awaited<ReturnType<typeof comers>>,
) {
  assert.deepEqual(await history(order), [`${COSTLY} waiting`]);
  assert.deepEqual(
    await leaves(order, () => said(begin("Technician", order))),
    WAITING,
    "its lead",
  );
  assert.deepEqual(
    await leaves(order, () => online("Technician", order)),
    REFUSED,
    "its lead's phone",
  );
  // With nobody on it, anyone who may start work may start it.
  await edit(order, { lead_id: null });
  for (const [role, by] of everyone) {
    assert.deepEqual(
      await leaves(order, () => said(begin(by, order))),
      WAITING,
      role,
    );
    assert.deepEqual(
      await leaves(order, () => online(by, order)),
      REFUSED,
      `${role}'s phone`,
    );
  }
  for (const by of [planner, trusted])
    for (const door of DOORS)
      assert.deepEqual(
        refusalIn(await leaves(order, () => door(by, order, START))),
        WAITING,
      );
  // A program has no phone, so it can't say a start was made with no signal.
  const claimed = await leaves(order, () =>
    ask(trusted.key, "POST", "/api/sync/push", {
      changes: [
        {
          change_id: randomUUID(),
          table: "work_order",
          site_id: site,
          record_id: order,
          op: "command",
          fields: START,
          base: {},
          made_at: new Date().toISOString(),
          made_offline: true,
        },
      ],
    }),
  );
  assert.equal(claimed.status, 403, claimed.what);

  const guest = await guestOn(order);
  const { status, body } = await leaves(order, () =>
    guest.call("POST", `/api/work-orders/${order}/start`, {
      from: "scheduled",
    }),
  );
  assert.deepEqual(refusalIn({ status, body }), WAITING, "a guest on it");

  // Put On hold before any start, it hasn't started, so it can't resume.
  await edit(order, { lead_id: id("Technician"), assignee_ids: [] });
  const { kind, ...fields } = await held(order);
  assert.deepEqual(
    await leaves(order, () =>
      said(
        ask("Technician", "POST", `/api/work-orders/${order}/${kind}`, fields),
      ),
    ),
    WAITING,
    "a resume",
  );
  assert.deepEqual(
    await leaves(order, () =>
      online("Technician", order, { fields: { kind, ...fields } }),
    ),
    REFUSED,
    "a phone's resume",
  );
  for (const door of DOORS)
    assert.deepEqual(
      refusalIn(
        await leaves(order, () => door(trusted, order, { kind, ...fields })),
      ),
      WAITING,
    );
  assert.equal(await statusOf(order), "on_hold");
}

it("holds $5,200, $6,000 and $7,000 at every door that puts work In progress, and leaves no trace", async () => {
  // Nothing waits yet, so a yes given now is still inside its Undo below.
  const all = await comers();
  await costly();
  for (const order of await three()) await heldAtEveryDoor(order, all);
});

it("holds what a person confirms for a program at each amount", async () => {
  await costly();
  const planner = await program(["Planner", "Supervisor"]);
  for (const amount of AMOUNTS) {
    const order = await job(2000);
    const asked = [
      await proposed(byApi(planner, order, START)),
      await proposed(byMcp(planner, order, START)),
    ];
    await cost(order, amount);
    for (const proposal of asked)
      assert.deepEqual(
        refusalIn(await leaves(order, () => confirm(proposal, "Supervisor"))),
        WAITING,
      );
    assert.equal(await statusOf(order), "scheduled");
  }
});

it("moves nothing by a timer, logged time, parts or a check marked met", async () => {
  await costly();
  for (const order of await three()) {
    const at = `/api/work-orders/${order}`;
    await ok(call("Technician", "POST", `${at}/time`, { kind: "start" }));
    await ok(
      call("Technician", "POST", `${at}/time`, {
        kind: "stop",
        category: "normal",
      }),
    );
    await ok(
      call("Planner", "PUT", `${at}/readiness/machine_available`, {
        applies: true,
      }),
    );
    await ok(
      call("Supervisor", "POST", `${at}/readiness/machine_available/mark`, {
        met: true,
      }),
    );
    assert.equal(await statusOf(order), "scheduled");
    assert.deepEqual(await history(order), [`${COSTLY} waiting`]);
    assert.deepEqual(await said(begin("Technician", order)), WAITING);
  }
});

it("frees only the job that was approved, and holds one that was rejected", async () => {
  await costly();
  const [a = "", b = "", c = ""] = await three();
  await good(approve("Manager", a));
  assert.deepEqual(await said(begin("Technician", b)), WAITING);
  assert.deepEqual(await said(begin("Technician", c)), WAITING);
  await good(begin("Technician", a));
  await good(reject("Manager", b));
  assert.deepEqual(await said(begin("Technician", b)), REJECTED);
  assert.deepEqual(await said(begin("Technician", c)), WAITING);
  await good(approve("Manager", c));
  assert.deepEqual(await online("Technician", c), APPLIED);
  assert.deepEqual(await Promise.all([a, b, c].map(statusOf)), [
    "in_progress",
    "scheduled",
    "in_progress",
  ]);
  assert.deepEqual(await history(a), [`${COSTLY} approved`]);
  // Changed and submitted again it waits once more, and then goes.
  await edit(b, { title: "Replace the seal only" });
  await good(submit(b, (await latest(b)).id));
  assert.deepEqual(await said(begin("Technician", b)), WAITING);
  await good(approve("Manager", b));
  await good(begin("Technician", b));
});

it("holds a cent over the limit, and not the limit itself or no estimate", async () => {
  await costly();
  for (const [estimate, holds] of [
    [2500, false],
    [2500.01, true],
    [null, false],
    [2000, false],
  ] as const) {
    const order = await job(estimate);
    assert.equal((await history(order)).length, holds ? 1 : 0, `${estimate}`);
    if (estimate === 2000) {
      await cost(order, 5200);
      assert.deepEqual(await said(begin("Technician", order)), WAITING);
    } else
      assert.deepEqual(
        await said(begin("Technician", order)),
        holds ? WAITING : [200, null],
        `${estimate}`,
      );
  }
});

it("refuses a phone and a page that never heard of the approval", async () => {
  await costly();
  let signal = true;
  const order = await job(2000);
  const phone = await h.device(
    id("Technician"),
    "stale",
    undefined,
    undefined,
    () => !signal,
  );
  await phone.engine.syncUntilDrained();
  const seen = () => phone.store.record("work_order", order);
  assert.equal(seen()?.data.status, "scheduled");
  await cost(order, 5200);

  // Its copy is from before the ask, and no phone's copy says one waits.
  assert.doesNotMatch(JSON.stringify(seen()), /approval/i);
  phone.store.command("work_order", order, {
    kind: "start",
    from: "scheduled",
  });
  await phone.engine.syncUntilDrained();
  assert.equal(await statusOf(order), "scheduled");
  assert.equal(seen()?.data.status, "scheduled", "the phone puts it back");
  const receipts = async () =>
    (
      await h.pool.query<{ outcome: string; detail: string }>(
        `SELECT outcome, response ->> 'detail' AS detail FROM sync_change
         WHERE record_id = $1 AND device_id = $2`,
        [order, phone.id],
      )
    ).rows;
  const refused = { outcome: "refused", detail: REFUSED[1] };
  assert.deepEqual(await receipts(), [refused]);
  // It isn't sent again.
  await phone.engine.syncUntilDrained();
  await phone.engine.syncUntilDrained();
  assert.deepEqual(await receipts(), [refused]);

  // A client from before the field that says it had signal, or not.
  const old = { made_offline: undefined };
  assert.deepEqual(await startByPhone("Technician", order, old), REFUSED);
  // The page's request says only the status it saw. Twice is refused twice.
  for (const _ of [1, 2])
    assert.deepEqual(
      await leaves(order, () => said(begin("Technician", order))),
      WAITING,
    );
  const twice = { change_id: randomUUID(), made_at: new Date().toISOString() };
  assert.deepEqual(await online("Technician", order, twice), REFUSED);
  assert.deepEqual(await online("Technician", order, twice), REFUSED);

  // With no signal the same phone starts it, and that stands (rule 7).
  signal = false;
  phone.store.command("work_order", order, {
    kind: "start",
    from: "scheduled",
  });
  signal = true;
  await phone.engine.syncUntilDrained();
  assert.equal(await statusOf(order), "in_progress");
  assert.deepEqual(await history(order), [`${COSTLY} waiting started`]);
});

it("lets a start meet the approval, and never starts it first unmarked", async () => {
  await costly();
  for (const amount of AMOUNTS) {
    const order = await job(amount);
    const { facts_version, approval_id } = await item(order);
    const [started, decided] = await atOnce(order, [
      () => said(begin("Technician", order)),
      () =>
        said(
          ask(
            "Manager",
            "POST",
            `/api/work-order-approvals/${approval_id}/decision`,
            { facts_version, decision: "approved" },
          ),
        ),
    ]);
    assert.deepEqual(decided, [200, null]);
    const went = started?.[0] === 200;
    if (!went) assert.deepEqual(started, WAITING);
    assert.equal(await statusOf(order), went ? "in_progress" : "scheduled");
    assert.deepEqual(await history(order), [`${COSTLY} approved`]);
  }
});

// Rule 7 takes the phone's word: whoever signs in and says there was no signal
// gets past the wait. It's kept and shown, and a rejection they saw ends it.
it("takes a phone's word that it had no signal while work waits, keeps it, and not once they saw it rejected", async () => {
  await costly();
  for (const order of await three()) {
    // They have read that it waits, and have just been refused with a signal.
    assert.equal(
      (await orderAs("Technician", order)).approval?.state,
      "waiting",
    );
    assert.deepEqual(await online("Technician", order), REFUSED);
    assert.deepEqual(await startByPhone("Technician", order), APPLIED);
    assert.equal(await statusOf(order), "in_progress");
    assert.deepEqual(await history(order), [`${COSTLY} waiting started`]);
    assert.equal((await item(order)).started, "started");
    assert.ok(
      (await activity(order)).some((e) => /before approval/i.test(e.action)),
    );
    await good(reject("Manager", order));
    assert.equal(await statusOf(order), "in_progress", "it stops nothing");
  }
  const order = await job(5200);
  await good(reject("Manager", order));
  await orderAs("Technician", order);
  const told = await peopleTold((await latest(order)).id);
  assert.ok(told.includes(id("Technician")));
  assert.deepEqual(await startByPhone("Technician", order), [
    "refused",
    REJECTED[1],
  ]);
});

it("starts an emergency a person set while it waits, and holds one rejected first or only an agent chose", async () => {
  await costly();
  for (const amount of AMOUNTS) {
    const urgent = await job(amount, { urgency: "emergency" });
    await good(begin("Technician", urgent));
    assert.deepEqual(await history(urgent), [`${COSTLY} waiting started`]);
    await good(approve("Manager", urgent));

    const refused = await job(amount, { urgency: "emergency" });
    await good(reject("Manager", refused));
    assert.deepEqual(await said(begin("Technician", refused)), REJECTED);

    const { id: chosen } = await writeAs(agent, (tx) =>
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
    await cost(chosen, amount);
    await schedule(chosen);
    assert.deepEqual(await said(begin("Technician", chosen)), WAITING);
  }
});

it("records on-the-spot Breakdown and Safety work as started first, and asks once its cost goes over", async () => {
  await costly();
  for (const work_type of ["breakdown", "safety"]) {
    const order = randomUUID();
    const made = await pushed("Technician", {
      record_id: order,
      op: "create",
      fields: {
        title: "Press jammed",
        asset_id: press,
        location_id: line,
        work_type,
        urgency: "high",
      },
      on_the_spot: {
        person_id: id("Technician"),
        machine_stopped: false,
        timer_snapshot: [],
      },
    });
    assert.deepEqual(made, APPLIED);
    assert.deepEqual(await history(order), [], "it has no estimate yet");
    await cost(order, 5200);
    assert.deepEqual(await history(order), [`${COSTLY} waiting started`]);
    assert.equal((await item(order)).emergency, true);
  }
});

it("holds Priority 1 and planned Breakdown or Safety work, and lets nobody call it an emergency later", async () => {
  await costly();
  for (const over of [
    { urgency: "high" },
    { work_type: "breakdown" },
    { work_type: "safety" },
  ]) {
    const order = await job(5200, over);
    const { priority } = await orderAs("Planner", order);
    if (priority !== 1)
      await ok(
        move("Planner", order, "priority", {
          from: priority,
          to: 1,
          reason: "Before the audit",
        }),
      );
    assert.equal((await orderAs("Planner", order)).priority, 1);
    for (const who of [
      "Technician",
      "Supervisor",
      "Planner",
      "Admin",
    ] as const) {
      const { status } = await ask(who, "PATCH", `/api/work-orders/${order}`, {
        urgency: "emergency",
      });
      assert.ok(status >= 400, `${who} changed the urgency`);
      for (const fields of [
        { urgency: "emergency" },
        { unplanned: true },
      ] as Change["fields"][]) {
        const [outcome] = await pushed(who, {
          record_id: order,
          op: "update",
          fields,
          base: {},
        });
        assert.equal(outcome, "refused", `${who} ${JSON.stringify(fields)}`);
      }
    }
    assert.deepEqual(await said(begin("Technician", order)), WAITING);
  }
});

// Approval rule 1: a new or changed rule applies to work created or edited
// after it. Rules 4 and 9: an import asks nobody until an edit crosses one.
it("lets work that was there before the rule start, until an edit changes what the rule reads", async () => {
  const [first, lowered] = [await job(5200), await job(6000)];
  const by = await rule(COSTLY, { cost_over: 6500 });
  await good(begin("Technician", first));
  const saved = (await rules("GET")).rules[0];
  await rules("PUT", `/${by}`, {
    name: COSTLY,
    work_type: null,
    cost_over: 2500,
    location_id: null,
    asset_id: null,
    approver_person_id: id("Manager"),
    approver_role: null,
    backup_person_id: id("Supervisor"),
    forbid_own_request: false,
    version: saved?.version,
  });
  assert.deepEqual(await history(lowered), []);
  await good(begin("Technician", lowered));

  await rules("PATCH", `/${by}`, { enabled: false });
  const edited = await job(5200);
  await rules("PATCH", `/${by}`, { enabled: true });
  await edit(edited, { title: "Replace press seal and gasket" });
  assert.deepEqual(await history(edited), []);
  await cost(edited, 5300);
  assert.deepEqual(await said(begin("Technician", edited)), WAITING);
});

it("lets work start that was made while rules were off, or whose wait their switch ended", async () => {
  await costly();
  const waited = await job(5200);
  await rules("PATCH", "", { on: false });
  const between = await job(6000);
  await rules("PATCH", "", { on: true });
  assert.deepEqual(await history(waited), [`${COSTLY} ended site_off`]);
  for (const order of [waited, between]) await good(begin("Technician", order));
  assert.deepEqual(
    await said(begin("Technician", await job(7000))),
    WAITING,
    "work made after it waits",
  );
});

it("lets imported work start, and holds it once an edit crosses the limit", async () => {
  await costly();
  const bring = (estimated_cost: number) =>
    writeAs(id("Planner"), async (tx) => {
      await setAuditContext(tx, { source: "import" });
      const made = await insertWorkOrder(tx, id("Planner"), site, {
        ...input({ title: "Imported job", location_id: line }),
      } as Parameters<typeof insertWorkOrder>[3]);
      await applyWorkOrderUpdate(tx, id("Planner"), made.id, {
        estimated_cost,
      });
      return made;
    });
  const { id: order } = await bring(5200);
  await schedule(order);
  await good(begin("Technician", order));

  const { id: small } = await bring(2000);
  await schedule(small);
  await cost(small, 5200);
  assert.deepEqual(await said(begin("Technician", small)), WAITING);
});

// Before 0177 Hum saved the work and its rule, and asked nobody. The upgrade
// asks before the server listens (approval-upgrade.ts).
it("holds work a Hum from before approvals made or raised after the rule was on, until each is approved", async () => {
  const all = await comers();
  const raised = await jobBefore(2000);
  await costly();
  const orders: string[] = [];
  for (const estimate of AMOUNTS) orders.push(await jobBefore(estimate));
  await costBefore(raised, 5200);
  orders.push(raised);
  assert.deepEqual(await history(raised), []);

  assert.deepEqual(await upgrade(), { held: 4, started: 0, unknown: [] });
  for (const order of orders) await heldAtEveryDoor(order, all);
  for (const [i, order] of orders.entries()) {
    await good(approve("Manager", order));
    for (const other of orders.slice(i + 1))
      assert.deepEqual(await history(other), [`${COSTLY} waiting`]);
    const { status, ...hold } = await resumable(order);
    assert.equal(status, "on_hold");
    await good(
      ask("Technician", "POST", `/api/work-orders/${order}/resume`, hold),
    );
    await good(begin("Technician", order));
    assert.equal(await statusOf(order), "in_progress");
  }
});

/** Its status, and the hold a resume names. */
async function resumable(order: string) {
  const { work_order, holds } = detailOf(
    await ok(call("Technician", "GET", `/api/work-orders/${order}`)),
  );
  return { status: work_order.status, hold_id: holds.at(-1)?.id };
}
