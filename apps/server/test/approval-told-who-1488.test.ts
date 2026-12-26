import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "node:test";
import type { Role } from "@hum/session";
import { runPmSweep } from "../src/pms.ts";
import { insertWorkOrder } from "../src/work-orders.ts";
import { detailIn } from "./approval-answers.ts";
import {
  approve,
  ask,
  begin,
  type Caller,
  cancel,
  fromRequestBy,
  good,
  pushed,
  reassign,
  reject,
  someone,
  startByPhone,
} from "./approval-calls.ts";
import {
  agent,
  endAccess,
  guestOn,
  h,
  id,
  input,
  line,
  make,
  press,
  rule,
  rules,
  schedule,
  setRoles,
  site,
  writeAs,
} from "./approval-harness.ts";
import {
  dispatch,
  feed,
  phoneOf,
  pushes,
  settle,
  toldOn,
  waiting,
} from "./approval-post.ts";

// Who hears of an approval (#1488, DESIGN.md Who is told): the people kept
// with the event when it happened, and of them only those who still should.

const WAITS = "Waiting for your approval. Asked by Priya Sample.";
const FIRST =
  "Started before approval. It’s emergency work, so it didn’t wait for you.";
const BOTH = [`Manager: ${WAITS}`, `Supervisor: ${WAITS}`];

/** Work this caller raises, where `make` is always the Planner. */
async function raisedBy(who: Caller): Promise<string> {
  const { what, body } = await good(
    ask(who, "POST", `/api/sites/${site}/work-orders`, input()),
  );
  return detailIn(what, body).work_order.id;
}

/** What a person's inbox says about a work order, newest first. */
const saidOf = async (who: Caller, order: string) =>
  (await feed(who))
    .filter((row) => row.record_id === order)
    .flatMap((row) => [row.what, ...row.items.slice(1).map((i) => i.what)])
    .map(({ kind }) => kind);

it("tells who can decide that it waits, then who raised it what came of it", async () => {
  await rule("Big jobs");
  const order = await make();
  assert.deepEqual(await pushes(), BOTH);
  assert.deepEqual(await toldOn(order), [
    "Grace Sample approval_waiting",
    "Sam Sample approval_waiting",
  ]);
  await settle();
  await good(approve("Manager", order));
  assert.deepEqual(await pushes(), [], "an approval never pushes");
  assert.deepEqual(await saidOf("Planner", order), ["approval_approved"]);
  for (const who of ["Manager", "Supervisor", "Technician"] as const)
    assert.deepEqual(await saidOf(who, order), [], who);

  const other = await make();
  await pushes();
  await good(reject("Supervisor", other, "Too dear this month"));
  assert.deepEqual(await pushes(), ["Planner: Rejected by Sam Sample."]);
  assert.deepEqual(await saidOf("Planner", other), ["approval_rejected"]);
});

it("tells the new approver, not the backup twice, and who raised it that it moved", async () => {
  await rule("Big jobs");
  const order = await make();
  await settle();
  await good(reassign("Admin", order, id("Technician")));
  assert.deepEqual(await pushes(), [`Technician: ${WAITS}`]);
  assert.deepEqual(await saidOf("Planner", order), ["approval_reassigned"]);
  for (const who of ["Admin", "Manager", "Supervisor", "Technician"] as const)
    assert.deepEqual(await saidOf(who, order), [], who);

  // A Planner who becomes the approver gets the one that asks them.
  await settle();
  await good(reassign("Admin", order, id("Planner")));
  assert.deepEqual(await pushes(), [`Planner: ${WAITS}`]);
  assert.deepEqual(await saidOf("Planner", order), ["approval_reassigned"]);
});

it("tells an old approver nothing when it moved, was decided or ended before it was sent", async () => {
  await rule("Big jobs");
  const moved = await make();
  await good(reassign("Admin", moved, id("Technician")));
  assert.deepEqual(await pushes(), [
    `Supervisor: ${WAITS}`,
    `Technician: ${WAITS}`,
  ]);
  assert.deepEqual(await toldOn(moved), [
    "Dana Sample approval_waiting",
    "Priya Sample approval_reassigned",
    "Sam Sample approval_waiting",
  ]);
  await settle();

  const decided = await make();
  await good(approve("Manager", decided));
  assert.deepEqual(await pushes(), []);
  assert.deepEqual(await toldOn(decided), ["Priya Sample approval_approved"]);

  const cancelled = await make();
  await good(cancel(cancelled));
  assert.deepEqual(await pushes(), []);
  assert.deepEqual(await toldOn(cancelled), []);

  const off = await make();
  await rules("PATCH", "", { on: false });
  assert.deepEqual(await pushes(), []);
  assert.deepEqual(await toldOn(off), []);
});

it("tells nobody whose role or access went before it was sent, and nobody who came after", async () => {
  const gone = await someone("Lena Leaves", "Team lead");
  const demoted = await someone("Dev Demoted", "Team lead");
  const kept = await someone("Kim Keeps", "Team lead");
  for (const [name, { by }] of Object.entries({ gone, demoted, kept }))
    await phoneOf(name, by);
  await rule("Lead decides", {
    approver_person_id: null,
    approver_role: "Team lead",
  });
  const order = await make();
  await endAccess(gone.person);
  await setRoles(demoted.person, "Technician");
  const late = await someone("Nora New", "Team lead");
  await phoneOf("late", late.by);
  assert.deepEqual(await pushes(), [`Supervisor: ${WAITS}`, `kept: ${WAITS}`]);
  assert.deepEqual(await toldOn(order), [
    "Kim Keeps approval_waiting",
    "Sam Sample approval_waiting",
  ]);
  await setRoles(late.person);
  await setRoles(kept.person);
});

it("tells every holder of the role once, however many roles they have", async () => {
  const holders = [];
  for (let n = 1; n <= 12; n += 1) {
    const holder = await someone(
      `Holder ${String(n).padStart(2, "0")}`,
      "Storekeeper",
      ...(n % 2 ? (["Planner", "Supervisor"] as const) : []),
    );
    await phoneOf(`holder ${String.fromCharCode(96 + n)}`, holder.by);
    holders.push(holder);
  }
  await rule("Stores decide", {
    approver_person_id: null,
    approver_role: "Storekeeper",
    backup_person_id: holders[0]?.person,
  });
  const order = await make();
  const told = await pushes();
  assert.equal(told.length, 12);
  assert.equal(new Set(told).size, 12, "one push each");
  assert.equal((await toldOn(order)).length, 12);

  // The first holds Planner too: told once of what came of it, not as the decider.
  await settle();
  const decider = holders[0]?.by ?? assert.fail("nobody");
  await good(reject(decider, order, "Wait for the shutdown"));
  await pushes();
  const rejected = (await toldOn(order)).filter((t) => t.endsWith("rejected"));
  assert.equal(new Set(rejected).size, rejected.length);
  assert.deepEqual(rejected, [
    ...[3, 5, 7, 9, 11].map(
      (n) => `Holder ${String(n).padStart(2, "0")} approval_rejected`,
    ),
    "Priya Sample approval_rejected",
  ]);
  for (const { person } of holders) await setRoles(person);
});

it("never tells the person who asked that their own work waits for them", async () => {
  const both = await someone("Alex Asks", "Manager", "Planner");
  await phoneOf("both", both.by);
  for (const forbid_own_request of [false, true]) {
    await rule("Own work", {
      approver_person_id: both.person,
      forbid_own_request,
    });
    await raisedBy(both.by);
    assert.deepEqual(await pushes(), [
      "Supervisor: Waiting for your approval. Asked by Alex Asks.",
    ]);
    await rules("PATCH", "", { on: false });
    await rules("PATCH", "", { on: true });
    for (const { id: old } of (await rules("GET")).rules)
      await rules("DELETE", `/${old}`);
    await settle();
  }
  // Someone else's work reaches them, own request allowed or not.
  await rule("Own work", {
    approver_person_id: both.person,
    forbid_own_request: true,
  });
  await make();
  assert.deepEqual(await pushes(), [`Supervisor: ${WAITS}`, `both: ${WAITS}`]);
  await setRoles(both.person);
});

it("tells nobody for having sent the request, and whoever accepted it is who asked", async () => {
  await rule("Big jobs");
  const sender = await someone("Rosa Requests", "Requester");
  const techSent = id("Technician");
  for (const who of [sender.person, techSent]) {
    const order = await fromRequestBy(who);
    assert.deepEqual(await pushes(), BOTH);
    await settle();
    await good(reassign("Admin", order, id("Admin")));
    await good(reject("Admin", order, "Wait for the shutdown"));
    await pushes();
    const told = (await toldOn(order)).join();
    assert.ok(!told.includes("Rosa"), told);
    assert.ok(!told.includes("Dana"), told);
    assert.ok(told.includes("Priya Sample approval_rejected"));
    await settle();
  }
});

it("tells whoever raised it only while they work there in more than a Viewer's role", async () => {
  await rule("Big jobs");
  const after: Role[][] = [[], ["Requester"], ["Viewer"], ["Technician"]];
  for (const [n, roles] of after.entries()) {
    const raiser = await someone(`Raiser ${n}`, "Team lead", "Planner");
    await phoneOf("raiser", raiser.by);
    const order = await raisedBy(raiser.by);
    await settle();
    await setRoles(raiser.person, ...roles);
    await good(reject("Manager", order, "Wait for the shutdown"));
    const works = roles.includes("Technician");
    assert.deepEqual(
      await pushes(),
      [
        "Planner: Rejected by Grace Sample.",
        ...(works ? ["raiser: Rejected by Grace Sample."] : []),
      ],
      `now ${roles}`,
    );
    assert.deepEqual(await toldOn(order), [
      "Grace Sample approval_waiting",
      "Priya Sample approval_rejected",
      ...(works ? [`Raiser ${n} approval_rejected`] : []),
      "Sam Sample approval_waiting",
    ]);
    await settle();
  }
});

it("tells no guest and no agent, whatever they raised or are on", async () => {
  await rule("Big jobs");
  const work = {
    asset_id: press,
    title: "Agent heard a leak",
    work_type: "corrective",
    sub_type_id: null,
    description: null,
    estimated_hours: null,
    urgency: "normal",
  } as const;
  const { id: order } = await writeAs(agent, (tx) =>
    insertWorkOrder(tx, agent, site, { ...work, location_id: line }),
  );
  const guest = await guestOn(order);
  assert.deepEqual(await pushes(), [
    "Manager: Waiting for your approval. Asked by Example Agent.",
    "Supervisor: Waiting for your approval. Asked by Example Agent.",
  ]);
  await settle();
  await good(reject("Manager", order, "Wait for the shutdown"));
  await pushes();
  const { rows } = await h.pool.query(
    "SELECT 1 FROM notification WHERE person_id = $1",
    [agent],
  );
  assert.equal(rows.length, 0);
  const theirs = await guest.call("GET", "/api/notifications");
  assert.equal(theirs.status, 200);
  assert.ok(!JSON.stringify(theirs.body).includes("approval"));
});

it("tells who can decide when emergency work starts first, but not who started it", async () => {
  await rule("Big jobs", { backup_person_id: id("Technician") });
  const order = await make({ urgency: "emergency" });
  await schedule(order);
  assert.deepEqual(await pushes(), [
    `Manager: ${WAITS}`,
    "Supervisor: Priority 1 created",
    `Technician: ${WAITS}`,
  ]);
  await settle();
  await good(begin("Technician", order));
  assert.deepEqual(await pushes(), [`Manager: ${FIRST}`]);
  assert.deepEqual(await pushes(), []);
});

it("says work started first once for on-the-spot work, and never of work that isn't an emergency", async () => {
  await rule("Big jobs");
  assert.deepEqual(
    await pushed("Technician", {
      record_id: randomUUID(),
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
    }),
    ["applied", null],
  );
  // The Supervisor's one push about the work says that the press broke down.
  // The approval is in their count, and reads the same when they open it.
  assert.deepEqual(await pushes(), [
    `Manager: ${FIRST}`,
    "Planner: Breakdown raised on the spot",
    "Supervisor: Breakdown raised on the spot",
  ]);
  assert.equal((await waiting("Supervisor"))?.count, 1);
  await settle();

  const order = await make();
  await schedule(order);
  assert.deepEqual(await startByPhone("Technician", order), ["applied", null]);
  assert.deepEqual(
    await pushes(),
    [...BOTH, "Technician: Assigned to you"],
    "the ordinary waiting words",
  );
  await settle();
  assert.deepEqual(await pushes(), []);
});

it("never says that started work can start, when the approval comes late", async () => {
  await rule("Big jobs");
  const words = async (order: string) =>
    (await feed("Planner")).find((row) => row.record_id === order)?.what.params;
  const order = await make({ urgency: "emergency" });
  await schedule(order);
  await good(approve("Manager", order));
  await dispatch();
  assert.deepEqual(await words(order), { by: "Grace Sample", can_start: true });
  await good(begin("Technician", order));
  assert.deepEqual(await words(order), {
    by: "Grace Sample",
    can_start: false,
  });

  const late = await make({ urgency: "emergency" });
  await schedule(late);
  await good(begin("Technician", late));
  await good(approve("Manager", late));
  await dispatch();
  assert.deepEqual(await words(late), { by: "Grace Sample", can_start: false });
});

it("names the PM that raised the work", async () => {
  await rule("Big jobs");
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
  const text = "Waiting for your approval. Raised by the PM Grease bearings.";
  assert.deepEqual(
    (await pushes()).filter((told) => told.includes("approval")),
    [`Manager: ${text}`, `Supervisor: ${text}`],
  );
});
