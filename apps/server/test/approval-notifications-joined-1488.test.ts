import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "node:test";
import { approvalPaths, type Role } from "@hum/session";
import type { Change } from "@hum/sync";
import { receiptsIn } from "./approval-answers.ts";
import {
  approve,
  ask,
  atOnce,
  type Caller,
  good,
  latest,
  peopleTold,
  queue,
  reassign,
  reject,
  rejectedWork,
  someone,
  startByPhone,
  submit,
} from "./approval-calls.ts";
import {
  byKey,
  cost,
  edit,
  endAccess,
  guestOn,
  h,
  id,
  make,
  NAMES,
  rule,
  schedule,
  setRoles,
  site,
  statusOf,
} from "./approval-harness.ts";
import {
  dispatch,
  feed,
  kindsOn,
  later,
  mails,
  phoneOf,
  pushes,
  sendMails,
  settle,
  waiting,
} from "./approval-post.ts";

// Approvals and the inbox together (#1488): what joins one row, what a person
// was told when their start arrives, what meets at once, and what is left for
// someone who may no longer read it. Nothing is sent; the names are invented.

const REASON = "Too dear this month";
const KNOWN = ["refused", "work_order_approval_rejected"];
const STANDS = ["applied", null];

/** Each row about this work, newest first: `kind: what each update says`. */
const rows = async (who: Caller, order: string) =>
  (await feed(who))
    .filter((n) => n.record_id === order)
    .map(
      (n) =>
        `${n.kind} x${n.update_count}: ${n.items.map((i) => i.what.kind).join(", ")}`,
    );
const wakes = async (person: string) =>
  Number(
    (
      await h.pool.query<{ n: string }>(
        "SELECT count(*) AS n FROM push_wake WHERE person_id = $1",
        [person],
      )
    ).rows[0]?.n,
  );
const started = async (order: string) => (await latest(order)).started;

it("joins a rejection, the work asked about again and its approval in one row, newest first, with one push", async () => {
  await rule("Big jobs");
  const order = await make();
  await settle();
  const before = await wakes(id("Planner"));
  await good(reject("Manager", order, REASON));
  assert.deepEqual(await pushes(), ["Planner: Rejected by Grace Sample."]);
  await cost(order, 90);
  await good(submit(order, (await latest(order)).id));
  await good(approve("Supervisor", order));
  await dispatch();
  await pushes();
  assert.deepEqual(await rows("Planner", order), [
    "approval_approved x2: approval_approved, approval_rejected",
  ]);
  assert.equal((await wakes(id("Planner"))) - before, 1);
});

it("joins two and three events within 2 minutes, and starts a row just after", async () => {
  await rule("Big jobs");
  const order = await make();
  await settle();
  const before = await wakes(id("Planner"));
  const step = async (what: Promise<unknown>) => {
    await what;
    await pushes();
    return [
      await rows("Planner", order),
      (await wakes(id("Planner"))) - before,
    ];
  };
  assert.deepEqual(
    await step(good(reassign("Admin", order, id("Technician")))),
    [["approval_reassigned x1: "], 0],
    "a move never pushes",
  );
  assert.deepEqual(await step(good(reassign("Admin", order, id("Manager")))), [
    ["approval_reassigned x2: approval_reassigned, approval_reassigned"],
    0,
  ]);
  assert.deepEqual(await step(good(reject("Manager", order, REASON))), [
    [
      "approval_rejected x3: approval_rejected, approval_reassigned, approval_reassigned",
    ],
    0,
  ]);
  await later("121 seconds");
  await cost(order, 90);
  await good(submit(order, (await latest(order)).id));
  assert.deepEqual(await step(good(reject("Manager", order, REASON))), [
    [
      "approval_rejected x1: ",
      "approval_rejected x3: approval_rejected, approval_reassigned, approval_reassigned",
    ],
    1,
  ]);
});

it("tells of a rejection behind a newer entry once the inbox is opened, and not before", async () => {
  // The work's own lead raises and does it, so both kinds of news join one row.
  const { person, by } = await lead();
  const { order, approval } = await rejectedWork();
  await dispatch();
  await edit(order, { lead_id: person });
  await dispatch();
  assert.deepEqual(await rows(by, order), [
    "work_assigned x2: work_assigned, approval_rejected",
  ]);
  const row = (await feed(by)).find((n) => n.record_id === order);
  await good(ask(by, "POST", "/api/notifications/read", { ids: [row?.id] }));
  await good(ask(by, "POST", "/api/notifications/read", { all: true }));
  assert.ok(!(await peopleTold(approval)).includes(person));
  await feed(by, { opened: "1" });
  assert.ok((await peopleTold(approval)).includes(person));
});

it("keeps nobody as told of a rejection a later approval replaced, so the start just goes", async () => {
  const { person, by } = await lead();
  const { order, approval } = await rejectedWork();
  await cost(order, 90);
  await good(submit(order, approval));
  await good(approve("Supervisor", order));
  await edit(order, { lead_id: person });
  await dispatch();
  await feed(by, { opened: "1" });
  assert.ok(!(await peopleTold(approval)).includes(person));
  assert.deepEqual(await startByPhone(by, order), STANDS);
  assert.equal(await started(order), false, "it was approved first");
});

let toni: ReturnType<typeof someone> | undefined;
/** Someone who plans and does the work, so its rejection is in their inbox and its start theirs. */
const lead = () => (toni ??= someone("Toni Leads", "Planner", "Technician"));
async function ownRejected() {
  const { person } = await lead();
  const work = await rejectedWork();
  await edit(work.order, { lead_id: person });
  await dispatch();
  return work;
}
const change = (order: string): Change =>
  ({
    change_id: randomUUID(),
    table: "work_order",
    record_id: order,
    site_id: site,
    op: "command",
    fields: { kind: "start", from: "scheduled" },
    base: {},
    made_at: new Date().toISOString(),
    made_offline: true,
  }) as Change;

it("keeps an offline start through passive refreshes, refuses it once the inbox was opened, and loses nothing beside it", async () => {
  const { person, by } = await lead();
  const timer = { "x-hum-automatic-read": "1" };
  const free = [await make(), await make()];
  for (const order of free) {
    await schedule(order);
    await edit(order, { lead_id: person });
  }
  const before = await ownRejected();
  await feed(by, {}, timer);
  await waiting(by);
  assert.deepEqual(await startByPhone(by, before.order), STANDS);
  assert.equal(await started(before.order), true);

  const after = await ownRejected();
  await feed(by, { opened: "1" });
  const { what, body } = await good(
    ask(by, "POST", "/api/sync/push", {
      changes: [free[0], after.order, free[1]].map((o) => change(String(o))),
    }),
  );
  assert.deepEqual(
    receiptsIn(what, body).map((r) => [r.outcome, r.detail]),
    [STANDS, KNOWN, STANDS],
  );
  assert.equal(await statusOf(after.order), "scheduled");
  for (const order of free) assert.equal(await statusOf(order), "in_progress");
});

it("takes no offline start from an agent, and a guest's only while Hum hasn't told them it is held", async () => {
  const { order } = await ownRejected();
  const agents = await ask(byKey(), "POST", "/api/sync/push", {
    changes: [change(order)],
  });
  assert.ok([401, 403].includes(agents.status), agents.what);
  assert.equal(await started(order), false);
  for (const read of [true, false]) {
    const held = await ownRejected();
    const guest = await guestOn(held.order);
    if (read) await guest.call("GET", `/api/work-orders/${held.order}`);
    const { body } = await guest.call("POST", "/api/sync/push", {
      changes: [change(held.order)],
    });
    const said = JSON.stringify(body);
    assert.match(said, read ? /"refused"/ : /"applied"/);
    assert.doesNotMatch(said, /Too dear|Grace|work_order_approval_rejected/);
    assert.equal(await started(held.order), !read);
  }
});

it("lets opening the rejection and the offline start meet, with one outcome each time", async () => {
  const { person, by } = await lead();
  for (let turn = 0; turn < 8; turn += 1) {
    const { order, approval } = await ownRejected();
    const [, start] = await Promise.all([
      feed(by, { opened: "1" }),
      startByPhone(by, order),
    ]);
    const refused = start[0] === "refused";
    assert.deepEqual([...start], refused ? KNOWN : STANDS);
    assert.equal(await statusOf(order), refused ? "scheduled" : "in_progress");
    assert.equal(await started(order), !refused);
    // Work that has started has nothing left to refuse, so nobody is kept as told.
    assert.equal((await peopleTold(approval)).includes(person), refused);
  }
});

it("tells once of the one decision, when two decide or a move meets it", async () => {
  await rule("Big jobs");
  const outcome = async (order: string) =>
    (await kindsOn(order)).filter((k) => k !== "approval_waiting");
  const both = await make();
  await settle();
  const decided = await atOnce(both, [
    () => approve("Manager", both),
    () => reject("Supervisor", both, REASON),
  ]);
  assert.deepEqual(decided.map((d) => d.status).sort(), [200, 409]);
  await pushes();
  const [kind, ...more] = await outcome(both);
  assert.deepEqual(more, []);
  assert.deepEqual(await rows("Planner", both), [`${kind} x1: `]);

  const moved = await make();
  await settle();
  const met = await atOnce(moved, [
    () => reject("Manager", moved, REASON),
    () => reassign("Admin", moved, id("Technician")),
  ]);
  assert.equal(met.filter((m) => m.status === 200).length, 1);
  await pushes();
  const [came, ...twice] = await outcome(moved);
  assert.deepEqual(twice, []);
  assert.deepEqual(await rows("Planner", moved), [`${came} x1: `]);
});

it("lets a start meet a rejection or the work being asked about again, with one outcome", async () => {
  await rule("Big jobs");
  for (let turn = 0; turn < 4; turn += 1) {
    const order = await make();
    await schedule(order);
    await settle();
    const [no, start] = await atOnce<unknown>(order, [
      () => reject("Manager", order, REASON),
      () => startByPhone("Technician", order),
    ]);
    assert.equal((no as { status: number }).status, 200);
    assert.deepEqual([...(start as string[])], STANDS, "they weren't told");
    assert.equal(await started(order), true);
    assert.equal((await latest(order)).state, "rejected");
    await pushes();
    assert.equal(
      (await kindsOn(order)).filter((k) => k === "approval_rejected").length,
      1,
    );

    const again = await rejectedWork();
    await cost(again.order, 90);
    const [asked, late] = await atOnce<unknown>(again.order, [
      () => submit(again.order, again.approval),
      () => startByPhone("Technician", again.order),
    ]);
    assert.deepEqual([...(late as string[])], STANDS);
    const { status } = asked as { status: number };
    assert.ok(status === 200 || status === 409, `${status}`);
    assert.equal(await statusOf(again.order), "in_progress");
    assert.equal(
      (await kindsOn(again.order)).filter((k) => k === "approval_waiting")
        .length,
      status === 200 ? 2 : 1,
    );
  }
});

const LOST: Record<string, (person: string) => Promise<unknown>> = {
  "made a Requester": (person) => setRoles(person, "Requester"),
  "moved off the site": (person) => setRoles(person),
  "cut off": (person) => endAccess(person),
};
let lost = 0;
for (const [how, lose] of Object.entries(LOST))
  for (const role of ["Manager", "Planner"] as Role[])
    it(`leaves a ${role} ${how} nothing of an approval in a row, a count, a link, a push or an email`, async () => {
      lost += 1;
      const name = `Lou Leaves ${lost}`;
      const { person, by } = await someone(name, role);
      await phoneOf(`lou ${"abcdefghij"[lost - 1]}`, by);
      await rule("Big jobs", { approver_person_id: person });
      const waits = await make();
      await cost(waits, 90);
      const came = await make();
      await dispatch();
      await good(reject("Supervisor", came, REASON));
      await dispatch();
      const { rows: held } = await h.pool.query<{ id: string }>(
        "SELECT id FROM notification WHERE person_id = $1 AND kind LIKE 'approval%'",
        [person],
      );
      assert.ok(held.length > 0, "listed before");
      assert.equal((await waiting(by))?.count, 1);
      const unsent = await make();

      await lose(person);
      assert.ok(!(await pushes()).some((text) => text.startsWith("lou")));
      await sendMails();
      assert.deepEqual(
        mails.filter((m) => m.to.includes("lou")),
        [],
      );
      const approval = (await latest(waits)).id;
      const asked = await Promise.all(
        [
          `/api/notifications?site=${site}&opened=1`,
          `/api/notifications/waiting?site=${site}`,
          ...held.map((n) => `/api/notifications/${n.id}`),
          approvalPaths.item(approval),
          approvalPaths.queue(site, "me"),
        ].map((path) => ask(by, "GET", path)),
      );
      for (const { what, status, body } of asked) {
        const said = JSON.stringify(body);
        assert.doesNotMatch(
          said,
          /Too dear|approval_(waiting|rejected|approved)|"approvals":\{|estimated_cost/,
          `${status} ${what}`,
        );
        for (const order of [waits, came, unsent])
          assert.ok(!said.includes(order), `${what} names the work`);
        assert.ok(!said.includes(NAMES.Supervisor), what);
      }
    });

it("shows someone made a Viewer no count or approval, and no more than the work order says", async () => {
  const { person, by } = await someone("Vic Viewer", "Planner");
  await phoneOf("vic", by);
  await rule("Big jobs", { approver_person_id: person });
  const waits = await make();
  await cost(waits, 90);
  const came = await make();
  await dispatch();
  await good(reject("Supervisor", came, REASON));
  await dispatch();
  const { rows: held } = await h.pool.query<{ id: string; kind: string }>(
    "SELECT id, kind FROM notification WHERE person_id = $1 AND record_id = ANY ($2)",
    [person, [waits, came]],
  );
  await setRoles(person, "Viewer");
  assert.ok(!(await pushes()).some((text) => text.startsWith("vic")));
  assert.equal(await waiting(by), null);
  const approval = (await latest(waits)).id;
  const item = await ask(by, "GET", approvalPaths.item(approval));
  assert.equal(item.status, 403);
  const { available, count, items } = await queue(by);
  assert.deepEqual([available, count, items], [false, 0, []]);
  for (const { id: row, kind } of held) {
    const seen = await good(ask(by, "GET", `/api/notifications/${row}`));
    assert.doesNotMatch(JSON.stringify(seen.body), /cost|\b90\b/, kind);
  }
  const page = await good(ask(by, "GET", `/api/work-orders/${came}`));
  assert.ok(JSON.stringify(page.body).includes(REASON), "a Viewer reads it");
  await good(ask(by, "GET", `/api/work-orders/${waits}`));
});
