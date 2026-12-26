import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "node:test";
import { createRecord, removeRecord, updateRecord } from "@hum/db";
import {
  approvalPaths,
  parseAgentWithKey,
  parseApprovalChanges,
  parseApprovalDecision,
  parseApprovalReassigned,
  type Role,
} from "@hum/session";
import { runPmSweep } from "../src/pms.ts";
import { insertWorkOrder } from "../src/work-orders.ts";
import { errorIn, fieldIn, fieldsIn, read } from "./approval-answers.ts";
import {
  type Answer,
  activity,
  approvalsOn,
  approve,
  ask,
  atOnce,
  type Caller,
  cancel,
  decide,
  FINE,
  good,
  item,
  latest,
  orderAs,
  queue,
  reject,
  reserve,
  said,
  someone,
  stocked,
  submit,
} from "./approval-calls.ts";
import {
  agent,
  byKey,
  cost,
  edit,
  endAccess,
  guestOn,
  h,
  id,
  line,
  make,
  NAMES,
  press,
  rule,
  rules,
  schedule,
  setRoles,
  site,
  writeAs,
} from "./approval-harness.ts";

const REFUSED = [403, "role_refused"] as const;
const MISSING = [404, "not_found"] as const;
const reassign = async (who: Caller, order: string, to: string) => {
  const { id: approval, version } = await latest(order);
  return ask(who, "POST", approvalPaths.reassign(approval), {
    version,
    approver_person_id: to,
  });
};
/** Each route with a body that would work for someone it is open to. */
async function calls(order: string) {
  const { approval_id, facts_version, version } = await item(order);
  return {
    queue: ["GET", approvalPaths.queue(site), undefined],
    everyone: ["GET", approvalPaths.queue(site, "everyone"), undefined],
    item: ["GET", approvalPaths.item(approval_id), undefined],
    decision: [
      "POST",
      approvalPaths.decision(approval_id),
      { facts_version, decision: "approved" },
    ],
    reassign: [
      "POST",
      approvalPaths.reassign(approval_id),
      { version, approver_person_id: id("Planner") },
    ],
    submit: ["POST", approvalPaths.submitAgain(order), { approval_id }],
  } as const;
}

it("opens each route by role, and to nobody the approval doesn't ask", async () => {
  await rule("Big jobs");
  const order = await make();
  const open = await calls(order);
  const NOT_ASKED = [403, "approval_not_asked"] as const;
  const UNREJECTED = [409, "approval_not_rejected"] as const;
  const expected: Record<string, Partial<Record<Role, readonly unknown[]>>> = {
    queue: { Requester: MISSING },
    everyone: { Requester: MISSING, Admin: FINE },
    item: { Requester: MISSING, Admin: FINE },
    decision: { Requester: MISSING, Viewer: REFUSED },
    reassign: { Requester: MISSING, Admin: FINE },
    submit: { Requester: MISSING, Planner: UNREJECTED },
  };
  const usual = {
    queue: FINE,
    everyone: REFUSED,
    item: REFUSED,
    decision: NOT_ASKED,
    reassign: REFUSED,
    submit: REFUSED,
  } as const;
  for (const role of [
    "Requester",
    "Viewer",
    "Technician",
    "Team lead",
    "Planner",
    "Storekeeper",
    "Supervisor",
    "Manager",
    "Admin",
  ] as const) {
    const { by } = await someone(`Unasked ${role}`, role);
    for (const name of [
      "queue",
      "everyone",
      "item",
      "decision",
      "reassign",
      "submit",
    ] as const) {
      const [method, path, body] = open[name];
      assert.deepEqual(
        await said(ask(by, method, path, body)),
        expected[name]?.[role] ?? usual[name],
        `${role}: ${name}`,
      );
    }
  }
  assert.deepEqual(await approvalsOn(order), ["waiting"]);
});

it("lets the approver, the backup and a role holder in each of those roles decide", async () => {
  for (const role of [
    "Technician",
    "Team lead",
    "Planner",
    "Storekeeper",
    "Supervisor",
    "Manager",
    "Admin",
  ] as const) {
    const { person, by } = await someone(`Asked ${role}`, role);
    await rule(`For ${role}`, { approver_person_id: person });
    const order = await make();
    assert.equal((await item(order, by)).you.as, "approver", role);
    assert.deepEqual(await said(approve(by, order)), FINE, role);
    for (const { id: old } of (await rules("GET")).rules)
      await rules("DELETE", `/${old}`);
  }
  await rule("By role", {
    approver_person_id: null,
    approver_role: "Manager",
    backup_person_id: id("Technician"),
  });
  const order = await make();
  assert.equal((await item(order, "Technician")).you.as, "backup");
  assert.deepEqual(await said(approve("Technician", order)), FINE);
});

it("refuses a key on every route whatever its role, a revoked one too", async () => {
  await rule("Big jobs");
  const order = await make();
  const open = await calls(order);
  const { what, body } = await good(
    ask("Admin", "POST", "/api/agents", {
      name: "Example Admin Agent",
      acts_for_id: null,
      sites: [{ site_id: site, roles: ["Admin"] }],
      company_role: null,
    }),
  );
  const added = read(what, body, parseAgentWithKey);
  const strong = { authorization: `Bearer ${added.key.key}` };
  const every = async (by: Caller, wanted: readonly (number | string)[]) => {
    for (const [name, [method, path, sent]] of Object.entries(open)) {
      const got = await ask(by, method, path, sent);
      assert.ok(wanted.includes(got.status), `${name}: ${got.what}`);
      assert.ok(
        !JSON.stringify(got.body).includes("Big jobs"),
        `${name} says nothing of it`,
      );
    }
  };
  await every(byKey(), [403]);
  await every(strong, [403]);
  await good(
    ask("Admin", "PUT", `/api/agents/${added.agent.id}/read-only`, {
      on: true,
    }),
  );
  await every(strong, [403]);
  await good(
    ask(
      "Admin",
      "POST",
      `/api/agents/${added.agent.id}/keys/${added.key.id}/revoke`,
    ),
  );
  await every(strong, [401]);
  assert.equal(
    errorIn(
      "a direct reassignment to an agent",
      (await reassign("Admin", order, agent)).body,
    ),
    "cannot_decide",
  );
  assert.deepEqual(await approvalsOn(order), ["waiting"]);
});

it("refuses someone who left the site, lost their access or was never there", async () => {
  await rule("Big jobs");
  const gone = await someone("Left Sample", "Manager");
  const ended = await someone("Ended Sample", "Manager");
  const order = await make();
  const open = await calls(order);
  await setRoles(gone.person);
  await endAccess(ended.person);
  const never = h.bearer(
    (await h.signIn(await h.person("Never Sample"))).token,
  );
  for (const [method, path, body] of Object.values(open)) {
    assert.deepEqual(await said(ask(gone.by, method, path, body)), MISSING);
    assert.deepEqual(await said(ask(never, method, path, body)), MISSING);
    assert.equal((await ask(ended.by, method, path, body)).status, 401, path);
    assert.equal((await ask({}, method, path, body)).status, 401, path);
  }
});

it("hides an approval of another site, and answers nothing for a guest", async () => {
  await rule("Big jobs");
  const order = await make();
  const guest = await guestOn(order);
  for (const [method, path, body] of Object.values(await calls(order))) {
    const { status }: { status: number } = await guest.call(method, path, body);
    assert.equal(status, 404, path);
  }
  for (const wrong of ["nonsense", randomUUID(), order])
    assert.deepEqual(
      await said(ask("Admin", "GET", approvalPaths.item(wrong))),
      MISSING,
    );
  assert.deepEqual(
    await said(
      ask("Admin", "GET", `/api/sites/${site}/work-order-approvals?for=all`),
    ),
    [400, "bad_request"],
  );
});

it("queues what waits for the reader oldest first, and all of it for an Admin", async () => {
  const before = await queue("Manager");
  assert.deepEqual([before.available, before.count], [false, 0]);
  await rule("Safety work", {
    work_type: "safety",
    approver_person_id: id("Technician"),
  });
  await rule("Big jobs");
  assert.equal((await queue("Manager")).available, true, "a rule names them");
  const first = await make({ title: "First seal" });
  const second = await make({ title: "Second seal", urgency: "emergency" });
  const other = await make({ title: "Guard rail", work_type: "safety" });
  const mine = await queue("Manager");
  assert.deepEqual(
    mine.items.map((i) => [i.work_order.id, i.waits_for_me]),
    [
      [first, true],
      [second, true],
    ],
  );
  assert.deepEqual(
    [mine.scope, mine.available, mine.may_see_everyone, mine.count],
    ["me", true, false, 2],
  );
  assert.deepEqual(mine.items[0]?.asked_by, {
    kind: "person",
    id: id("Planner"),
    name: NAMES.Planner,
  });
  assert.equal(mine.items[0]?.asset?.id, press);
  assert.equal(mine.items[1]?.started, null);
  assert.equal((await queue("Supervisor")).count, 3, "the backup of both");
  const plain = await queue("Planner");
  assert.deepEqual([plain.available, plain.items.length], [false, 0]);

  const own = await queue("Admin");
  assert.deepEqual([own.available, own.count, own.items], [true, 0, []]);
  const all = await queue("Admin", "everyone");
  assert.deepEqual(
    all.items.map((i) => [i.work_order.id, i.waits_for_me]),
    [
      [first, false],
      [second, false],
      [other, false],
    ],
  );
  assert.equal(all.count, 0);
  await good(approve("Manager", first));
  assert.deepEqual(
    (await queue("Manager")).items.map((i) => i.work_order.id),
    [second],
  );
});

it("says when an agent or a PM raised the work", async () => {
  await rule("Big jobs");
  const made = await writeAs(agent, (tx) =>
    insertWorkOrder(tx, agent, site, {
      asset_id: press,
      location_id: line,
      title: "Agent heard a leak",
      work_type: "corrective",
      sub_type_id: null,
      description: null,
      estimated_hours: null,
      urgency: "normal",
    }),
  );
  assert.deepEqual((await item(made.id)).asked_by, {
    kind: "agent",
    id: agent,
    name: "Example Agent",
  });
  await good(
    ask("Planner", "POST", `/api/sites/${site}/pms`, {
      asset_id: press,
      title: "Grease bearings",
      interval_days: 10,
      start_on: new Date(Date.now() - 8 * 86_400_000)
        .toISOString()
        .slice(0, 10),
      lead_days: 4,
    }),
  );
  await runPmSweep(h.appPool, new Date());
  const [raised] = (await queue("Manager")).items.filter(
    (i) => i.asked_by.kind === "pm",
  );
  assert.ok(raised?.asked_by.kind === "pm");
  assert.equal(raised.asked_by.name, "Grease bearings");
});

it("gives an Admin what nobody is left to decide, until they reassign it", async () => {
  const approver = await someone("Leaving Approver", "Manager");
  const backup = await someone("Leaving Backup", "Manager");
  await rule("Big jobs", {
    approver_person_id: approver.person,
    backup_person_id: backup.person,
  });
  const order = await make();
  await setRoles(approver.person);
  await endAccess(backup.person);
  const [stuck] = (await queue("Admin")).items;
  assert.equal(stuck?.work_order.id, order);
  assert.deepEqual(
    [stuck?.waits_for, stuck?.backup, stuck?.waits_for_me],
    [{ kind: "nobody" }, null, false],
  );
  assert.equal((await queue("Admin")).count, 1);
  const offered = (await item(order)).reassign?.people.map((p) => p.id) ?? [];
  assert.ok(offered.includes(id("Technician")));
  for (const out of [approver.person, backup.person, agent])
    assert.ok(!offered.includes(out));

  const { what, body } = await good(reassign("Admin", order, id("Technician")));
  const moved = read(
    what,
    fieldIn(what, body, "reassigned"),
    parseApprovalReassigned,
  );
  assert.deepEqual(moved.approver, {
    id: id("Technician"),
    name: NAMES.Technician,
  });
  assert.equal((await queue("Admin")).count, 0);
  assert.equal((await queue("Technician")).items[0]?.work_order.id, order);
  assert.deepEqual(await said(approve("Technician", order)), FINE);
});

it("shows the person deciding what they decide on, then what came of it", async () => {
  const by = await rule("Big jobs");
  const order = await make({ description: "Leaks at the flange" });
  await edit(order, { estimated_hours: 2, planned_headcount: 2 });
  await cost(order, 4850);
  const seal = await stocked("Example seal");
  const strip = await stocked("Example strip", null);
  await reserve(order, seal.bin, 2);
  await reserve(order, strip.bin, 1);
  const seen = await item(order, "Manager");
  assert.deepEqual(seen.facts.reserved_parts, {
    lines: [
      { part_id: seal.part, name: "Example seal", quantity: 2, unit: "each" },
      { part_id: strip.part, name: "Example strip", quantity: 1, unit: "each" },
    ],
    amount: 25,
    unpriced: 1,
  });
  assert.deepEqual(
    [
      seen.facts.description,
      seen.facts.labour_hours,
      seen.facts.estimated_cost,
      seen.rule,
      seen.state,
      seen.decided,
      seen.reassign,
    ],
    [
      "Leaks at the flange",
      { estimated_hours: 2, planned_headcount: 2, labour_hours_override: null },
      4850,
      { id: by, name: "Big jobs" },
      "waiting",
      null,
      null,
    ],
  );
  assert.deepEqual(seen.you, {
    may_decide: true,
    as: "approver",
    own_request: false,
    barred_own_request: false,
  });
  await good(reject("Manager", order));
  const after = await item(order, "Supervisor");
  assert.deepEqual(
    [after.state, after.waits_for, after.you.may_decide, after.decided?.reason],
    ["rejected", null, false, "Too dear this month"],
  );
});

const DECIDED = (sent: Answer) =>
  read(
    sent.what,
    fieldIn(sent.what, sent.body, "decided"),
    parseApprovalDecision,
  );

it("lets one of many at once decide, through the route", async () => {
  await rule("Any manager", {
    approver_person_id: null,
    approver_role: "Manager",
  });
  const second = await someone("Mona Sample", "Manager");
  const order = await make();
  const { approval_id, facts_version } = await item(order);
  const send = (who: Caller, body: object) => () =>
    ask(who, "POST", approvalPaths.decision(approval_id), {
      facts_version,
      ...body,
    });
  const answers = await atOnce(order, [
    send("Manager", { decision: "approved" }),
    send(second.by, { decision: "rejected", reason: "Not this year" }),
    send("Supervisor", { decision: "approved" }),
  ]);
  assert.deepEqual(answers.map((a) => a.status).sort(), [200, 409, 409]);
  const [stands, ...rest] = answers.map(DECIDED);
  for (const one of rest) assert.deepEqual(one, stands);
  assert.equal((await approvalsOn(order)).length, 1);
});

it("lets a cancel and a decision meet only once", async () => {
  await rule("Big jobs");
  const order = await make();
  const { approval_id, facts_version } = await item(order);
  const [cancelled, decided] = await atOnce(order, [
    () => cancel(order),
    () =>
      ask("Manager", "POST", approvalPaths.decision(approval_id), {
        facts_version,
        decision: "rejected",
        reason: "Too dear",
      }),
  ]);
  assert.equal(cancelled?.status, 200);
  assert.ok(decided, "the decision was answered");
  const [status, error] = await said(Promise.resolve(decided));
  assert.ok(status === 200 || error === "approval_ended", `${status} ${error}`);
  const now = await latest(order);
  assert.deepEqual([now.state, now.end_cause], ["ended", "cancelled"]);
  assert.equal((await orderAs("Planner", order)).approval, null);
});

it("meets reservations and cancels on the same work without a deadlock", async () => {
  await rule("Big jobs");
  const { bin } = await stocked("Example bearing");
  const orders = await Promise.all(
    Array.from({ length: 4 }, (_, n) => make({ title: `Bearing ${n}` })),
  );
  const sent: (() => Promise<Answer>)[] = [];
  for (const [n, order] of orders.entries()) {
    const { approval_id, facts_version } = await item(order);
    sent.push(
      () =>
        ask("Planner", "POST", `/api/work-orders/${order}/part-reservations`, {
          kind: "reserve_part",
          reservation_id: randomUUID(),
          part_bin_id: bin,
          quantity: 1,
        }),
      () =>
        ask("Manager", "POST", approvalPaths.decision(approval_id), {
          facts_version,
          decision: "approved",
        }),
      ...(n % 2 ? [() => cancel(order)] : []),
    );
  }
  const answers = await Promise.all(sent.map((one) => one()));
  for (const { what, status, body } of answers)
    assert.ok(status < 500, `${what}: ${JSON.stringify(body)}`);
  const reserved = answers.filter((a) => a.what.includes("part-reservations"));
  assert.ok(
    reserved.some((a) => a.status < 300),
    JSON.stringify(reserved),
  );
});

const PLAN = {
  title: "Refit press seal",
  description: "Now leaks badly",
  work_type: "safety",
  estimated_hours: 5,
  estimated_cost: 9000,
};
for (const [field, value] of Object.entries(PLAN))
  it(`refuses a decision once ${field} changed, and says who changed it`, async () => {
    await rule("Big jobs");
    const order = await make();
    const { facts_version } = await item(order);
    await edit(order, { [field]: value });
    const { status, what, body } = await decide("Manager", order, {
      facts_version,
      decision: "approved",
    });
    assert.deepEqual(
      [status, errorIn(what, body)],
      [409, "approval_work_changed"],
    );
    const changes = read(
      what,
      fieldIn(what, body, "changes"),
      parseApprovalChanges,
    );
    assert.deepEqual(
      changes.map((c) => [c.field, c.by]),
      [
        [
          field === "estimated_hours" ? "labour_hours" : field,
          { id: id("Planner"), name: NAMES.Planner },
        ],
      ],
    );
    assert.deepEqual(await said(approve("Manager", order)), FINE);
  });

it("refuses a decision once reserved parts were added, changed, released or priced again", async () => {
  await rule("Big jobs");
  const order = await make();
  const seal = await stocked("Example gasket");
  let held = "";
  const planner = { id: id("Planner"), name: NAMES.Planner };
  const as = (fn: Parameters<typeof writeAs<unknown>>[1]) => () =>
    writeAs(id("Planner"), fn);
  const moves: [string, () => Promise<unknown>, typeof planner | null][] = [
    [
      "added",
      async () => {
        held = await reserve(order, seal.bin, 2);
      },
      planner,
    ],
    [
      "changed",
      as((tx) =>
        updateRecord(tx, "work_order_part_reservation", held, { reserved: 1 }),
      ),
      planner,
    ],
    [
      "priced again",
      () =>
        writeAs(h.admin, (tx) =>
          tx.client.query(
            "UPDATE part_site_cost SET average_cost = 99 WHERE id = $1",
            [seal.cost],
          ),
        ),
      null,
    ],
    [
      "released",
      as((tx) => removeRecord(tx, "work_order_part_reservation", held)),
      planner,
    ],
  ];
  for (const [how, move, by] of moves) {
    const { facts_version } = await item(order);
    await move();
    const { what, body } = await decide("Manager", order, {
      facts_version,
      decision: "approved",
    });
    assert.equal(errorIn(what, body), "approval_work_changed", how);
    assert.deepEqual(
      read(what, fieldIn(what, body, "changes"), parseApprovalChanges).map(
        (c) => [c.field, c.by],
      ),
      [["reserved_parts", by]],
      how,
    );
  }
  assert.deepEqual(await said(approve("Manager", order)), FINE);
});

it("takes no notice of a new lead or a schedule, and refuses facts it never gave", async () => {
  await rule("Big jobs");
  const order = await make();
  const { facts_version } = await item(order);
  await schedule(order);
  for (const wrong of ["1", "nonsense", ""])
    assert.deepEqual(
      await said(
        decide("Manager", order, {
          facts_version: wrong,
          decision: "approved",
        }),
      ),
      [400, "bad_request"],
    );
  assert.deepEqual(
    await said(
      decide("Manager", order, { facts_version, decision: "approved" }),
    ),
    FINE,
  );
});

/** Work from a request this person sent signed in, accepted by the Planner. */
async function fromRequestBy(sender: string): Promise<string> {
  const request = randomUUID();
  await writeAs(sender, (tx) =>
    createRecord(tx, "request", {
      id: request,
      site_id: site,
      asset_id: press,
      location_id: line,
      description: "Seal is leaking",
      token_hash: randomUUID().replaceAll("-", "").repeat(2),
      device_hash: "b".repeat(64),
      ip_hash: "b".repeat(64),
    }),
  );
  const order = randomUUID();
  await good(
    ask("Planner", "POST", `/api/requests/${request}/decision`, {
      kind: "approve",
      work_order_id: order,
      title: "Replace press seal",
      work_type: "corrective",
      urgency: "normal",
    }),
  );
  return order;
}

it("never names who sent the request, and never says why they can't be asked", async () => {
  const sender = await someone("Quiet Sender", "Manager");
  await rule("Big jobs", { forbid_own_request: true });
  const order = await fromRequestBy(sender.person);
  const answers: Answer[] = [];
  const keep = async (sent: Promise<Answer>) => {
    const answer = await sent;
    answers.push(answer);
    return answer;
  };
  const { id: approval } = await latest(order);
  const view = await item(order);
  assert.deepEqual(view.asked_by, {
    kind: "person",
    id: id("Planner"),
    name: NAMES.Planner,
  });
  for (const [who, path] of [
    ["Admin", approvalPaths.queue(site)],
    ["Admin", approvalPaths.queue(site, "everyone")],
    ["Manager", approvalPaths.queue(site)],
    ["Admin", approvalPaths.item(approval)],
    ["Manager", approvalPaths.item(approval)],
  ] as const)
    await keep(ask(who, "GET", path));
  const refused = await keep(reassign("Admin", order, sender.person));
  assert.equal(errorIn(refused.what, refused.body), "cannot_decide");
  const raised = await keep(reassign("Admin", order, id("Planner")));
  assert.equal(errorIn(raised.what, raised.body), "own_request");
  await keep(reject("Manager", order));
  await keep(submit(order, approval));
  await edit(order, { title: "Refit press seal" });
  assert.equal((await keep(submit(order, approval))).status, 200);
  await keep(approve("Manager", order));
  await keep(ask("Admin", "GET", `/api/work-orders/${order}`));
  const raw = JSON.stringify(answers);
  for (const hidden of [sender.person, "Quiet Sender"])
    assert.ok(!raw.includes(hidden), hidden);
});

it("bars the sender from deciding, and records it when the rule allows it", async () => {
  const sender = await someone("Asking Manager", "Manager");
  const strict = await rule("Strict", {
    approver_person_id: null,
    approver_role: "Manager",
    forbid_own_request: true,
  });
  const barred = await fromRequestBy(sender.person);
  assert.equal((await queue(sender.by)).count, 0);
  assert.deepEqual((await item(barred, sender.by)).you, {
    may_decide: false,
    as: "approver",
    own_request: true,
    barred_own_request: true,
  });
  assert.deepEqual(await said(approve(sender.by, barred)), [
    403,
    "approval_own_request",
  ]);
  await rules("DELETE", `/${strict}`);
  await rule("Open", { approver_person_id: null, approver_role: "Manager" });
  const allowed = await fromRequestBy(sender.person);
  assert.equal(DECIDED(await approve(sender.by, allowed)).own_request, true);
  assert.equal(
    (await activity(allowed))[0]?.action,
    "Asking Manager approved this, their own request",
  );
});

it("keeps an approval from keys and from a guest, as before", async () => {
  await rule("Big jobs");
  const order = await make();
  const guest = await guestOn(order);
  const theirs = "the guest's work order";
  const seen = async () => {
    const key = await good(ask(byKey(), "GET", `/api/work-orders/${order}`));
    const { body }: { body: unknown } = await guest.call(
      "GET",
      `/api/work-orders/${order}`,
    );
    return [
      "approval" in
        fieldsIn(key.what, fieldIn(key.what, key.body, "work_order")),
      fieldIn(theirs, fieldIn(theirs, body, "work_order"), "approval"),
    ];
  };
  const waiting = await seen();
  await good(reject("Manager", order));
  assert.deepEqual(await seen(), waiting, "a rejection reads the same");
  assert.deepEqual(waiting[1], { state: "held" });
  await edit(order, { title: "Refit press seal" });
  await good(submit(order, (await latest(order)).id));
  await good(approve("Manager", order));
  assert.deepEqual((await seen())[1], null);
});
