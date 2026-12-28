import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "node:test";
import { createRecord, removeRecord, updateRecord } from "@hum/db";
import {
  type ApprovalItem,
  approvalPaths,
  approvalStopsStart,
  parseApprovalChanges,
  type Role,
} from "@hum/session";
import { insertWorkOrder } from "../src/work-orders.ts";
import { errorIn, fieldIn, read } from "./approval-answers.ts";
import {
  approve,
  ask,
  begin,
  type Caller,
  cancel,
  decide,
  FINE,
  fromRequestBy,
  good,
  item,
  latest,
  orderAs,
  pushed,
  queue,
  REJECTED,
  reassign,
  reject,
  said,
  someone,
} from "./approval-calls.ts";
import {
  agent,
  byKey,
  endAccess,
  h,
  id,
  input,
  line,
  make,
  NAMES,
  press,
  push,
  rule,
  rules,
  schedule,
  setRoles,
  site,
  statusOf,
  WAITING,
  writeAs,
} from "./approval-harness.ts";

// What an approval says of emergency work, of who it asks, of the rule as it is
// now and of how many wait (#1488). All names are invented.

/** The item, once it, the work order and approvalStopsStart agree on a start. */
async function agreed(order: string, emergency: boolean) {
  const seen = await item(order);
  const { approval } = await orderAs("Technician", order);
  assert.equal(seen.emergency, emergency);
  if (approval?.state === "waiting")
    assert.equal(approval.emergency, emergency);
  const free =
    seen.started !== null ||
    (seen.state === "waiting" ? seen.emergency : seen.state === "approved");
  assert.equal(approvalStopsStart(approval), !free);
  return { state: seen.state, started: seen.started, free };
}
const byAgent = async () =>
  (
    await writeAs(agent, (tx) =>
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
    )
  ).id;

it("says emergency work doesn't wait, before and after it starts, as the work order and the start do", async () => {
  await rule("Everything");
  const order = await make({ urgency: "emergency" });
  await schedule(order);
  assert.deepEqual(await agreed(order, true), {
    state: "waiting",
    started: null,
    free: true,
  });
  assert.deepEqual(await said(begin("Technician", order)), FINE);
  assert.deepEqual(await agreed(order, true), {
    state: "waiting",
    started: "emergency",
    free: true,
  });
  await good(reject("Manager", order));
  assert.deepEqual(await agreed(order, true), {
    state: "rejected",
    started: "emergency",
    free: true,
  });
  assert.equal(await statusOf(order), "in_progress");
});

it("holds ordinary work, and an emergency only an agent chose, until someone approves it", async () => {
  await rule("Everything");
  for (const order of [await make(), await byAgent()]) {
    await schedule(order);
    assert.deepEqual(await agreed(order, false), {
      state: "waiting",
      started: null,
      free: false,
    });
    assert.deepEqual(await said(begin("Technician", order)), WAITING);
    await good(approve("Manager", order));
    assert.equal((await agreed(order, false)).free, true);
    assert.deepEqual(await said(begin("Technician", order)), FINE);
    assert.equal((await agreed(order, false)).started, "started");
  }
});

it("holds emergency work rejected before it started, and still says what it is", async () => {
  await rule("Everything");
  const order = await make({ urgency: "emergency" });
  await schedule(order);
  await good(reject("Manager", order));
  assert.deepEqual(await agreed(order, true), {
    state: "rejected",
    started: null,
    free: false,
  });
  assert.deepEqual(await said(begin("Technician", order)), REJECTED);
});

for (const work_type of ["breakdown", "safety"])
  it(`counts ${work_type} work raised on the spot as emergency work, whatever its urgency`, async () => {
    await rule("Everything");
    const order = randomUUID();
    const receipt = await push({
      record_id: order,
      op: "create",
      fields: {
        title: "Press jammed",
        asset_id: press,
        location_id: line,
        work_type,
        urgency: "normal",
      },
      on_the_spot: {
        person_id: id("Technician"),
        machine_stopped: false,
        timer_snapshot: [],
      },
    });
    assert.equal(receipt.outcome, "applied", JSON.stringify(receipt));
    assert.deepEqual(await agreed(order, true), {
      state: "waiting",
      started: "emergency",
      free: true,
    });
    assert.equal(await statusOf(order), "in_progress");
  });

it("lets nobody change an urgency later, so no edit makes or ends an emergency", async () => {
  await rule("Everything");
  for (const [order, urgency] of [
    [await make(), "emergency"],
    [await make({ urgency: "emergency" }), "normal"],
    [await byAgent(), "normal"],
  ] as const) {
    const before = await item(order);
    const path = `/api/work-orders/${order}`;
    assert.deepEqual(await said(ask("Planner", "PATCH", path, { urgency })), [
      400,
      "bad_request",
    ]);
    const key = ask(byKey(), "PATCH", path, { urgency, reason: "Leak" });
    assert.equal((await key).status, 400, "under a grant to edit at once");
    const [outcome] = await pushed("Planner", {
      record_id: order,
      op: "update",
      fields: { urgency },
      base: { urgency: 1 },
    });
    assert.equal(outcome, "refused");
    for (const who of [id("Planner"), agent])
      await assert.rejects(
        writeAs(who, (tx) =>
          updateRecord(tx, "work_order", order, { urgency }),
        ),
        /work_order_kept/,
      );
    assert.deepEqual(await item(order), before);
  }
});

it("refuses an answer given before the priority changed, which makes no emergency", async () => {
  await rule("Everything");
  const order = await make();
  const { facts, facts_version } = await item(order);
  await good(
    ask("Planner", "POST", `/api/work-orders/${order}/priority`, {
      from: facts.priority,
      to: 1,
      reason: "The line stops on Friday",
    }),
  );
  const { what, body } = await decide("Manager", order, {
    facts_version,
    decision: "approved",
  });
  assert.equal(errorIn(what, body), "approval_work_changed");
  assert.deepEqual(
    read(what, fieldIn(what, body, "changes"), parseApprovalChanges).map(
      (change) => change.field,
    ),
    ["priority", "finish_by"],
  );
  assert.equal((await agreed(order, false)).free, false);
});

/** What `waits_for` and `backup` already say of who was asked. */
function alreadySaid({ asked, waits_for, backup }: ApprovalItem) {
  const { approver } = asked;
  const isWaitedFor = (person: string) =>
    waits_for?.kind === "person" && waits_for.id === person;
  return {
    approver:
      approver.kind === "role"
        ? waits_for?.kind === "role"
        : isWaitedFor(approver.id),
    backup: backup !== null || isWaitedFor(asked.backup.id),
  };
}
const canNow = ({ asked }: ApprovalItem) => ({
  approver: asked.approver.can_decide,
  backup: asked.backup.can_decide,
});

const WHY = ["can", "left", "lost access", "views", "barred"] as const;
for (const kind of ["person", "role"] as const)
  it(`says who can decide and never why not, no more than waits_for says, for a ${kind}`, async () => {
    for (const [m, first] of WHY.entries())
      for (const [n, second] of WHY.entries()) {
        const what = `approver ${first}, backup ${second}`;
        const names = [`Asked ${kind} ${m}${n}`, `Backup ${kind} ${m}${n}`];
        const approver = await someone(names[0] ?? "", "Storekeeper");
        const backup = await someone(names[1] ?? "", "Team lead", "Planner");
        const made = await rule("Everything", {
          ...(kind === "role"
            ? { approver_person_id: null, approver_role: "Storekeeper" }
            : { approver_person_id: approver.person }),
          backup_person_id: backup.person,
          forbid_own_request: true,
        });
        const order = await fromRequestBy(
          first === "barred" ? approver.person : id("Technician"),
          second === "barred" ? backup.by : "Planner",
        );
        for (const [why, person] of [
          [first, approver.person],
          [second, backup.person],
        ] as const)
          if (why === "left") await setRoles(person);
          else if (why === "views") await setRoles(person, "Viewer");
          else if (why === "lost access") await endAccess(person);
        const seen = await item(order);
        const { body } = await ask(
          "Admin",
          "GET",
          approvalPaths.item(seen.approval_id),
        );
        const can_decide = first === "can";
        assert.deepEqual(
          fieldIn(what, body, "asked"),
          {
            approver:
              kind === "role"
                ? { kind, role: "Storekeeper", can_decide }
                : { kind, id: approver.person, name: names[0], can_decide },
            backup: {
              id: backup.person,
              name: names[1],
              can_decide: second === "can",
            },
          },
          what,
        );
        assert.deepEqual(canNow(seen), alreadySaid(seen), what);
        await rules("DELETE", `/${made}`);
        // The role is asked next with only its own new holder.
        if (first !== "left") await setRoles(approver.person);
      }
  });

it("says a role and its backup can decide when one person is both", async () => {
  const both = await someone("Both Sample", "Storekeeper", "Team lead");
  await rule("Everything", {
    approver_person_id: null,
    approver_role: "Storekeeper",
    backup_person_id: both.person,
  });
  const order = await make();
  const seen = await item(order, both.by);
  assert.deepEqual(canNow(seen), { approver: true, backup: true });
  assert.deepEqual(canNow(seen), alreadySaid(seen));
  assert.equal(seen.you.as, "approver");
  assert.equal(seen.reassign, null);
  await setRoles(both.person, "Viewer");
  assert.deepEqual(canNow(await item(order)), {
    approver: false,
    backup: false,
  });
});

const edited = async (rule: string, over: object) => {
  const now = (await rules("GET")).rules.find((r) => r.id === rule);
  assert.ok(now);
  await rules("PUT", `/${rule}`, {
    name: now.name,
    work_type: now.work_type,
    cost_over: now.cost_over,
    location_id: null,
    asset_id: null,
    approver_person_id: now.approver.kind === "person" ? now.approver.id : null,
    approver_role: now.approver.kind === "role" ? now.approver.role : null,
    backup_person_id: now.backup.id,
    forbid_own_request: now.forbid_own_request,
    version: now.version,
    ...over,
  });
};
const person = (who: keyof typeof NAMES, can_decide = true) => ({
  kind: "person" as const,
  id: id(who),
  name: NAMES[who],
  can_decide,
});

it("asks the new approver after each reassignment, while the next one goes to the rule's own", async () => {
  const big = await rule("Big jobs");
  const order = await make();
  const now = async () => {
    const { asked, reassign, rule } = await item(order);
    return [asked.approver, reassign?.rule, rule.name];
  };
  const usual = { id: big, name: "Big jobs", approver: person("Manager") };
  assert.deepEqual(await now(), [person("Manager"), usual, "Big jobs"]);
  for (const to of ["Technician", "Planner"] as const) {
    await good(reassign("Admin", order, id(to)));
    assert.deepEqual(await now(), [person(to), usual, "Big jobs"]);
    for (const who of [to, "Supervisor"] as const)
      assert.equal((await item(order, who)).reassign, null, who);
  }
  const { backup } = (await item(order)).asked;
  assert.deepEqual([backup.id, backup.can_decide], [id("Supervisor"), true]);

  const next = await someone("Next Sample", "Manager");
  await edited(big, { name: "Bigger jobs", approver_person_id: next.person });
  const later = { kind: "person", id: next.person, name: "Next Sample" };
  assert.deepEqual(await now(), [
    person("Planner"),
    {
      id: big,
      name: "Bigger jobs",
      approver: { ...later, can_decide: true },
    },
    "Big jobs",
  ]);
  await setRoles(next.person, "Viewer");
  assert.deepEqual((await item(order)).reassign?.rule?.approver, {
    ...later,
    can_decide: false,
  });
  await edited(big, {
    approver_person_id: null,
    approver_role: "Supervisor",
  });
  const { rows } = await h.pool.query(
    `SELECT 1 FROM site_member m JOIN person p ON p.id::text = m.person_id::text
     WHERE m.site_id = $1 AND 'Supervisor' = ANY (m.roles) AND m.deleted_at IS NULL`,
    [site],
  );
  assert.deepEqual((await item(order)).reassign?.rule?.approver, {
    kind: "role",
    role: "Supervisor",
    holders: rows.length,
  });
});

it("names no next approver under a rule or site that asks nobody any more", async () => {
  const order = async () => {
    const big = await rule("Big jobs");
    return [big, await make()] as const;
  };
  const offs = {
    "rule off": (big: string) => rules("PATCH", `/${big}`, { enabled: false }),
    "rule removed": (big: string) => rules("DELETE", `/${big}`),
    "site off": () => rules("PATCH", "", { on: false }),
  };
  for (const [how, off] of Object.entries(offs)) {
    const [big, work] = await order();
    assert.equal((await item(work)).reassign?.rule?.id, big, how);
    await off(big);
    const seen = await item(work);
    assert.deepEqual([seen.state, seen.reassign], ["ended", null], how);
    assert.deepEqual(canNow(seen), { approver: false, backup: false }, how);
    assert.deepEqual(seen.asked.approver, person("Manager", false), how);
    if (how !== "rule removed") await rules("DELETE", `/${big}`);
    await rules("PATCH", "", { on: true });
  }
  // Hum ends what waits whenever a rule goes off, so only a write around it
  // leaves an approval waiting under one.
  const [big, work] = await order();
  const wrote = (
    table: string,
    record: string,
    fields: Record<string, unknown>,
  ) => writeAs(h.admin, (tx) => updateRecord(tx, table, record, fields));
  const nextRule = async () => {
    const seen = await item(work);
    assert.equal(seen.state, "waiting");
    assert.ok(seen.reassign, "it can still be reassigned");
    return seen.reassign.rule?.id ?? null;
  };
  await wrote("site", site, { approval_rules_on: false });
  assert.equal(await nextRule(), null);
  await wrote("site", site, { approval_rules_on: true });
  assert.equal(await nextRule(), big);
  await wrote("approval_rule", big, { enabled: false });
  assert.equal(await nextRule(), null);
  await wrote("approval_rule", big, { enabled: true });
  await writeAs(h.admin, (tx) => removeRecord(tx, "approval_rule", big));
  assert.equal(await nextRule(), null);
  await good(cancel(work));
});

it("lets an Admin who is asked decide and reassign, and says nobody can once it is decided", async () => {
  const admin = { ...person("Admin"), name: "Ada Admin" };
  await rule("Big jobs", { approver_person_id: admin.id });
  const order = await make();
  const seen = await item(order);
  assert.deepEqual([seen.you.as, seen.you.may_decide], ["approver", true]);
  assert.deepEqual(seen.asked.approver, admin);
  assert.ok(!seen.reassign?.people.some((p) => p.id === admin.id));
  assert.deepEqual(seen.reassign?.rule?.approver, admin);
  await good(approve("Admin", order));
  const after = await item(order);
  assert.deepEqual(canNow(after), { approver: false, backup: false });
  assert.deepEqual(after.asked.approver, { ...admin, can_decide: false });
  assert.equal(after.reassign, null);
});

it("never names who sent the request where a role is asked, and gives no reason", async () => {
  const sender = await someone("Hidden Sender", "Storekeeper");
  await rule("Everything", {
    approver_person_id: null,
    approver_role: "Storekeeper",
    forbid_own_request: true,
  });
  const order = await fromRequestBy(sender.person);
  const { id: approval } = await latest(order);
  for (const path of [
    approvalPaths.item(approval),
    approvalPaths.queue(site, "everyone"),
  ]) {
    const { body } = await good(ask("Admin", "GET", path));
    const raw = JSON.stringify(body);
    // Barred, so they aren't offered in the reassignment either.
    for (const hidden of [sender.person, "Hidden Sender"])
      assert.ok(!raw.includes(hidden), `${path}: ${hidden}`);
  }
});

const askedAt = async (order: string) => (await item(order)).asked_at;
/** The reader's number and its oldest, the same whichever way they look. */
async function waits(who: Caller, at = site) {
  const mine = await queue(who, "me", at);
  assert.equal(mine.count, mine.items.length);
  assert.equal(mine.oldest_asked_at, mine.items[0]?.asked_at ?? null);
  if (mine.may_see_everyone) {
    const all = await queue(who, "everyone", at);
    assert.deepEqual(
      [all.count, all.oldest_asked_at],
      [mine.count, mine.oldest_asked_at],
    );
  }
  return [mine.count, mine.oldest_asked_at];
}
const NONE = [0, null];

async function anotherSite() {
  const { id: other } = await h.createSite("Other Mill", []);
  const location_id = await writeAs(h.admin, async (tx) => {
    for (const [who, role] of [
      ["Planner", "Planner"],
      ["Manager", "Manager"],
      ["Supervisor", "Supervisor"],
    ] as const satisfies readonly (readonly [keyof typeof NAMES, Role])[])
      await createRecord(tx, "site_member", {
        site_id: other,
        person_id: id(who),
        roles: [role],
      });
    return (
      await createRecord(tx, "location", { site_id: other, name: "Other Line" })
    ).id;
  });
  const path = `/api/sites/${other}`;
  await good(ask("Admin", "PATCH", `${path}/approval-rules`, { on: true }));
  await good(
    ask("Admin", "POST", `${path}/approval-rules`, {
      name: "Other jobs",
      work_type: null,
      cost_over: null,
      location_id: null,
      asset_id: null,
      approver_person_id: id("Manager"),
      approver_role: null,
      backup_person_id: id("Supervisor"),
      forbid_own_request: false,
    }),
  );
  await good(
    ask(
      "Planner",
      "POST",
      `${path}/work-orders`,
      input({ asset_id: null, location_id }),
    ),
  );
  return other;
}

it("counts what waits for the reader, and since when, at one site", async () => {
  const other = await anotherSite();
  assert.equal((await waits("Manager", other))[0], 1);
  assert.deepEqual(await waits("Manager"), NONE);
  assert.deepEqual(await waits("Admin", other), NONE);

  const gone = await someone("Going Sample", "Manager");
  const goneToo = await someone("Going Too Sample", "Manager");
  await rule("Safety work", {
    work_type: "safety",
    approver_person_id: gone.person,
    backup_person_id: goneToo.person,
  });
  await rule("By role", {
    approver_person_id: null,
    approver_role: "Storekeeper",
    forbid_own_request: true,
  });
  const holder = await someone("Holding Sample", "Storekeeper");
  const sender = await someone("Sending Sample", "Storekeeper");
  const stuck = await make({ work_type: "safety" });
  const first = await fromRequestBy(sender.person);
  const second = await make();
  const [atStuck, atFirst, atSecond] = [
    await askedAt(stuck),
    await askedAt(first),
    await askedAt(second),
  ];
  assert.deepEqual(await waits(gone.by), [1, atStuck], "the approver");
  assert.deepEqual(await waits("Admin"), NONE, "an Admin who isn't asked");
  await setRoles(gone.person, "Viewer");
  await setRoles(goneToo.person, "Viewer");
  assert.deepEqual(await waits("Admin"), [1, atStuck], "nobody is left");
  assert.deepEqual(await waits(gone.by), NONE, "no longer able to");
  assert.deepEqual(await waits(holder.by), [2, atFirst], "holds the role");
  assert.deepEqual(await waits("Supervisor"), [2, atFirst], "the backup");
  assert.deepEqual(await waits(sender.by), [1, atSecond], "barred from one");
  assert.deepEqual(await waits("Technician"), NONE, "no part in it");

  await good(reassign("Admin", stuck, id("Technician")));
  assert.deepEqual(await waits("Admin"), NONE);
  assert.deepEqual(await waits("Technician"), [1, atStuck]);
  await good(approve(holder.by, first));
  assert.deepEqual(await waits(holder.by), [1, atSecond]);
  assert.deepEqual(await waits("Supervisor"), [1, atSecond]);
  await good(cancel(second));
  for (const who of [holder.by, sender.by, "Supervisor"] as const)
    assert.deepEqual(await waits(who), NONE);
  assert.equal((await waits("Manager", other))[0], 1, "the other site's own");
});
