import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { createRecord } from "@hum/db";
import {
  type NotificationChoices,
  notificationWhat,
  parseMyNotificationSettings,
} from "@hum/session";
import { dispatchEvents } from "../src/notifications.ts";
import { read } from "./approval-answers.ts";
import {
  approve,
  ask,
  begin,
  type Caller,
  good,
  latest,
  lockWaited,
  pushed,
  queue,
  reassign,
  reject,
  said,
  someone,
} from "./approval-calls.ts";
import {
  as,
  edit,
  h,
  id,
  input,
  make,
  rule,
  schedule,
  setRoles,
  site,
  writeAs,
} from "./approval-harness.ts";
import {
  approvalEvents,
  choose,
  dispatch,
  feed,
  later,
  newPush,
  one,
  opened,
  packets,
  phoneFor,
  phoneOf,
  pushes,
  retryNow,
  sendPushes,
  settle,
  textOf,
  toldOn,
  waiting,
  world,
} from "./approval-post.ts";

// An approval that waits is a count that also pushes (#1488, Notifications
// rules 3 to 7 and 10): never in the feed, one push per record in 2 minutes,
// and only while it still waits for the person.

const WAITS = "Waiting for your approval. Asked by Priya Sample.";
const BOTH = [`Manager: ${WAITS}`, `Supervisor: ${WAITS}`];
const HOUR = 3_600_000;

afterEach(async () => {
  world.relay = true;
  world.now = () => new Date();
  for (const who of ["Manager", "Supervisor", "Planner"] as const)
    await choose(id(who), {});
});

const hiddenRow = async (order: string, who: "Manager" | "Supervisor") =>
  (
    await h.pool.query<{ id: string; unread: boolean; held: boolean }>(
      `SELECT id, read_at IS NULL AS unread, push_held_at IS NOT NULL AS held FROM notification
       WHERE record_id = $1 AND person_id = $2 AND kind = 'approval_waiting'
       ORDER BY first_event_at DESC LIMIT 1`,
      [order, id(who)],
    )
  ).rows[0] ?? assert.fail("no waiting notification");

const mine = async (who: Caller) => {
  const { what, body } = await good(
    ask(who, "GET", `/api/notification-settings?site=${site}`),
  );
  return read(what, body, parseMyNotificationSettings);
};
/** Quiet hours around the server's clock now, or well away from it. */
const quietHours = (now: boolean) => {
  const at = (hours: number) =>
    new Date(Date.now() + hours * HOUR).toISOString().slice(11, 16);
  return {
    quiet_from: at(now ? -2 : 4),
    quiet_to: at(now ? 2 : 6),
    quiet_time_zone: "UTC",
  };
};

it("counts what waits, and never shows it in the feed, the unread, a filter or a mark-all-read total", async () => {
  await rule("Big jobs");
  const order = await make();
  assert.deepEqual(await pushes(), BOTH);
  for (const filter of ["all", "unread", "mentions"])
    assert.ok(
      (await feed("Manager", { filter })).every((n) => n.record_id !== order),
      filter,
    );
  const row = await hiddenRow(order, "Manager");
  const before = await waiting("Manager");
  assert.ok(before && before.count > 0);

  const mark = async (body: object) =>
    (await good(ask("Manager", "POST", "/api/notifications/read", body))).body;
  await mark({ all: true, site });
  assert.deepEqual(await mark({ all: true, site }), { read: 0 });
  assert.deepEqual(await mark({ ids: [row.id] }), { read: 0 });
  assert.equal((await hiddenRow(order, "Manager")).unread, true);
  assert.deepEqual((await waiting("Manager"))?.count, before.count);

  // Its push and its email open it, so it reads by its id, for that person only.
  const mine = await one("Manager", row.id);
  assert.equal(mine.kind, "approval_waiting");
  assert.equal(mine.approval_id, (await latest(order)).id);
  assert.equal(notificationWhat(mine.what.kind, mine.what.params), WAITS);
  const theirs = await ask("Supervisor", "GET", `/api/notifications/${row.id}`);
  assert.equal(theirs.status, 404);
});

it("gives the count the queue gives, for each site and for both", async () => {
  await rule("Big jobs");
  await make();
  await make();
  const { id: other } = await h.createSite(
    "Second Mill",
    [id("Manager"), id("Planner")],
    ["Manager", "Planner"],
  );
  await good(
    ask("Admin", "PATCH", `/api/sites/${other}/approval-rules`, { on: true }),
  );
  await good(
    ask("Admin", "POST", `/api/sites/${other}/approval-rules`, {
      name: "Second mill",
      work_type: null,
      cost_over: null,
      location_id: null,
      asset_id: null,
      approver_person_id: id("Manager"),
      approver_role: null,
      backup_person_id: h.admin,
      forbid_own_request: false,
    }),
  );
  const place = await writeAs(h.admin, (tx) =>
    createRecord(tx, "location", { site_id: other, name: "Second Line" }),
  );
  await good(
    ask(
      "Planner",
      "POST",
      `/api/sites/${other}/work-orders`,
      input({ asset_id: null, location_id: place.id }),
    ),
  );
  let sum = 0;
  for (const at of [site, other]) {
    const { count, oldest_asked_at } = await queue("Manager", "me", at);
    const row = await waiting("Manager", at);
    assert.equal(row?.count, count, at);
    assert.equal(row?.oldest_at, oldest_asked_at);
    sum += count;
  }
  const here = await waiting("Manager");
  const all = await waiting("Manager", null);
  assert.equal(all?.count, sum);
  assert.equal(all?.oldest_at, here?.oldest_at, "the older of the two");
  assert.ok((all?.oldest_age_seconds ?? -1) >= 0);

  // A person with nothing to decide has no row; an Admin always has one.
  assert.equal(await waiting("Technician"), null);
  assert.ok(await waiting("Admin"));
  assert.equal((await queue("Technician")).available, false);
  const told = await pushes();
  assert.equal(told.filter((text) => text === BOTH[0]).length, 3, `${told}`);
});

it("never takes a feed row in, or its place, and pushes once for both in 2 minutes", async () => {
  const both = await someone("Bo Both", "Manager", "Technician");
  await phoneOf("both", both.by);
  await rule("Safety work", {
    work_type: "safety",
    approver_person_id: both.person,
  });
  const mine = (texts: string[]) => texts.filter((t) => t.startsWith("both"));
  const about = async (order: string) =>
    (await feed(both.by)).filter((n) => n.record_id === order);

  const first = await make({ work_type: "safety" });
  assert.deepEqual(mine(await pushes()), [`both: ${WAITS}`]);
  await edit(first, { lead_id: both.person });
  assert.deepEqual(mine(await pushes()), [], "the 2 minutes hold");
  const [assigned, ...rest] = await about(first);
  assert.equal(rest.length, 0);
  assert.equal(assigned?.kind, "work_assigned");
  assert.equal(assigned?.update_count, 1);
  assert.equal(assigned?.unread, true);
  assert.equal(assigned?.approval_id, undefined);

  const second = await make();
  await edit(second, { lead_id: both.person });
  assert.deepEqual(mine(await pushes()), ["both: Assigned to you"]);
  await edit(second, { work_type: "safety" });
  assert.deepEqual(mine(await pushes()), []);
  assert.equal((await waiting(both.by))?.count, 2, "and it counts");

  // Past the 2 minutes each pushes for itself.
  const third = await make();
  await edit(third, { lead_id: both.person });
  await settle();
  await edit(third, { work_type: "safety" });
  assert.deepEqual(mine(await pushes()), [`both: ${WAITS}`]);
  await setRoles(both.person);
});

it("pushes what kept quiet when the push it kept quiet for never leaves", async () => {
  const both = await someone("Bea Both", "Manager", "Technician");
  await phoneOf("both", both.by);
  await rule("Big jobs", { approver_person_id: both.person });
  const order = await make();
  await dispatch();
  await edit(order, { lead_id: both.person });
  await dispatch();
  await good(approve("Supervisor", order));
  const from = packets.length;
  await sendPushes();
  const texts = await Promise.all(packets.slice(from).map(textOf));
  assert.deepEqual(texts, ["both: Assigned to you"]);
  await sendPushes();
  assert.equal(packets.length, from + 1);
  await setRoles(both.person);
});

const UNREACHABLE = { failure: "relay_unreachable" } as const;
/** The phones and texts of the pushes that leave while `send` runs. */
async function leaving(send: () => Promise<unknown>) {
  const from = packets.length;
  await send();
  const texts = await Promise.all(packets.slice(from).map(textOf));
  return texts.map((text) => text ?? "nothing").sort();
}
/** Work whose approver is also its Technician, with its approval's push queued. */
async function forBoth(name: string) {
  const both = await someone(name, "Manager", "Technician");
  await phoneOf("both", both.by);
  await rule("Big jobs", {
    approver_person_id: both.person,
    // No phone: only the one push is looked at.
    backup_person_id: h.admin,
  });
  await choose(h.admin, { approval_waiting: { push: false } });
  const order = await make();
  await dispatch();
  return {
    order,
    assign: async () => {
      await edit(order, { lead_id: both.person });
      await dispatch();
    },
    leave: () => setRoles(both.person),
  };
}
const ASSIGNED = ["both: Assigned to you"];

for (const tries of [1, 3])
  it(`pushes an assignment that kept quiet once the approval's push failed ${tries} time(s) and was decided`, async () => {
    const { order, assign, leave } = await forBoth(`Tess Tries ${tries}`);
    world.relay = UNREACHABLE;
    await sendPushes();
    await assign();
    for (let n = 1; n < tries; n += 1) {
      await retryNow();
      await sendPushes();
    }
    world.relay = true;
    await good(approve("Admin", order));
    await retryNow();
    assert.deepEqual(await leaving(sendPushes), ASSIGNED);
    await retryNow();
    assert.deepEqual(await leaving(sendPushes), [], "exactly one");
    await leave();
  });

/**
 * Priority 1 work whose approval's push failed once and has a next try, with
 * `Priority 1 created` quiet behind it: its own dispatch failed the first
 * time, so it came second.
 */
async function urgentBehind() {
  await rule("Big jobs");
  const order = await make({ urgency: "emergency" });
  const { rowCount } = await h.pool.query(
    `UPDATE hum_event SET dispatch_after = now() + interval '1 hour'
     WHERE record_id = $1 AND kind = 'priority_one_created'`,
    [order],
  );
  assert.equal(rowCount, 1);
  await dispatch();
  world.relay = UNREACHABLE;
  await sendPushes();
  await h.pool.query(
    "UPDATE hum_event SET dispatch_after = now() WHERE record_id = $1 AND dispatched_at IS NULL",
    [order],
  );
  await dispatch();
  await sendPushes();
  world.relay = true;
  return order;
}
const URGENT = "Supervisor: Priority 1 created";

it("pushes Priority 1 that kept quiet once the approval's push failed and was decided", async () => {
  const order = await urgentBehind();
  await good(approve("Manager", order));
  await retryNow();
  assert.deepEqual(await leaving(sendPushes), [URGENT]);
});

for (const any_hour_urgent of [true, false])
  it(`asks the quiet one for its own decision when quiet hours hold the first, with the any-hour opt-in ${any_hour_urgent ? "on" : "off"}`, async () => {
    const held = async () => (await mine("Supervisor")).now.held;
    const before = await held();
    const order = await urgentBehind();
    await choose(
      id("Supervisor"),
      {},
      { ...quietHours(true), any_hour_urgent },
    );
    await retryNow();
    const told = await leaving(sendPushes);
    assert.deepEqual(
      told.filter((text) => text.startsWith("Supervisor")),
      any_hour_urgent ? [URGENT] : [],
    );
    assert.equal((await hiddenRow(order, "Supervisor")).held, true);
    assert.equal(await held(), before + 1, "one order, held once");
    await retryNow();
    assert.deepEqual(await leaving(sendPushes), []);
    await good(approve("Manager", order));
    assert.equal(await held(), before);
  });

const GONE = { failure: "invalid_device" } as const;

it("keeps nothing quiet after a push that failed for good", async () => {
  const { assign, leave } = await forBoth("Ana After");
  world.relay = GONE;
  await sendPushes();
  world.relay = true;
  await assign();
  assert.deepEqual(await leaving(sendPushes), ASSIGNED);
  await leave();
});

it("pushes what kept quiet once the push it kept quiet for fails for good", async () => {
  const { assign, leave } = await forBoth("Ben Before");
  world.relay = UNREACHABLE;
  await sendPushes();
  await assign();
  let tries = 0;
  world.relay = async () => (++tries === 1 ? GONE : true);
  await retryNow();
  // The first is the approval's last try, which its phone never got.
  assert.deepEqual(await leaving(sendPushes), [...ASSIGNED, `both: ${WAITS}`]);
  await leave();
});

for (const answer of [true, UNREACHABLE])
  it(`keeps quiet behind a push an older relay is still sending, and ${answer === true ? "after it" : "pushes when that fails"}`, async () => {
    const { assign, leave } = await forBoth(`Olga Older ${answer === true}`);
    let tries = 0;
    world.relay = async (_packet, queued) => {
      if (++tries > 1) return true;
      assert.equal(await queued?.beginLegacySend(), true);
      await assign();
      // Another sender finds nothing to send while this one is out.
      assert.deepEqual(await newPush().dispatchReady(), { sent: 0, failed: 0 });
      return answer;
    };
    const told = await leaving(sendPushes);
    assert.equal(tries, answer === true ? 1 : 2);
    assert.deepEqual(told, [
      ...(answer === true ? [] : ASSIGNED),
      `both: ${WAITS}`,
    ]);
    await leave();
  });

it("loses no push that goes quiet while the one it waits for is being stopped", async () => {
  const { order, leave } = await forBoth("Rae Races");
  await good(approve("Admin", order));
  await dispatch();
  const { rows } = await h.pool.query<{ person_id: string }>(
    "SELECT person_id FROM notification WHERE record_id = $1 AND kind = 'approval_waiting' AND person_id <> $2",
    [order, h.admin],
  );
  await edit(order, { lead_id: rows[0]?.person_id });
  const push = newPush();
  const told = await leaving(async () => {
    let sending: Promise<void> | undefined;
    await dispatchEvents(h.appPool, {
      async enqueuePush(db, candidates) {
        await push.enqueue(db, candidates);
        sending ??= sendPushes(push);
        await Promise.race([sending, lockWaited()]);
      },
    });
    await sending;
  });
  assert.deepEqual(told, ASSIGNED);
  await leave();
});

it("sends nothing that waited in the queue once it was decided, moved or no longer theirs", async () => {
  await rule("Big jobs");
  const lead = await someone("Lee Leads", "Team lead");
  await phoneOf("lead", lead.by);
  const cases: Record<string, (order: string) => Promise<unknown>> = {
    decided: (order) => good(approve("Supervisor", order)),
    moved: (order) => good(reassign("Admin", order, id("Admin"))),
    ended: (order) =>
      good(
        ask("Planner", "POST", `/api/work-orders/${order}/cancel`, {
          from: "approved",
          reason: "Not needed",
        }),
      ),
    "role lost": () => setRoles(id("Manager"), "Viewer"),
  };
  for (const [name, change] of Object.entries(cases)) {
    // Once before its first try, and once between tries.
    for (const tried of [false, true]) {
      const order = await make();
      await dispatch();
      if (tried) {
        world.relay = { failure: "relay_unreachable" };
        await sendPushes();
        world.relay = true;
      }
      await change(order);
      if (tried) await retryNow();
      const from = packets.length;
      await sendPushes();
      const phones = packets.slice(from).map(phoneFor);
      assert.ok(
        !phones.includes("Manager"),
        `${name}, tried ${tried}: ${phones}`,
      );
      await setRoles(id("Manager"), "Manager");
      await settle();
    }
  }
});

it("gives a phone no text for a push that is no longer for its person", async () => {
  await rule("Big jobs");
  for (const change of [
    (order: string) => good(approve("Supervisor", order)),
    (order: string) => good(reassign("Admin", order, id("Admin"))),
    () => setRoles(id("Manager"), "Viewer"),
  ]) {
    const order = await make();
    const from = packets.length;
    await dispatch();
    await sendPushes();
    const sent = packets.slice(from);
    assert.deepEqual((await Promise.all(sent.map(textOf))).sort(), BOTH);
    await change(order);
    const now = await Promise.all(sent.map(textOf));
    assert.ok(!now.some((text) => text?.startsWith("Manager")), `${now}`);
    await setRoles(id("Manager"), "Manager");
    await settle();
  }
  // The same for what came of one, once whoever raised it can't be told.
  const order = await make();
  await settle();
  await good(reject("Manager", order));
  const from = packets.length;
  await dispatch();
  await sendPushes();
  const [packet] = packets.slice(from);
  assert.ok(packet);
  assert.equal(await textOf(packet), "Planner: Rejected by Grace Sample.");
  await setRoles(id("Planner"), "Viewer");
  assert.equal(await textOf(packet), null);
  await setRoles(id("Planner"), "Planner");
});

it("tells each person once through several workers, a crash and every retry", async () => {
  await rule("Big jobs");
  const orders = [];
  for (let n = 0; n < 8; n += 1) orders.push(await make());

  // A worker's connection dies halfway: nothing of what it did stays.
  let queued = 0;
  await assert.rejects(
    dispatchEvents(h.appPool, {
      async enqueuePush(db, candidates) {
        queued += candidates.length;
        if (queued < 6) return;
        db.on("error", () => {});
        await db.query("SELECT pg_terminate_backend(pg_backend_pid())");
      },
    }),
  );
  assert.equal(queued, 6);
  for (const order of orders) assert.deepEqual(await toldOn(order), []);

  await Promise.all(Array.from({ length: 4 }, () => dispatch()));
  await dispatch();
  for (const order of orders)
    assert.deepEqual(await toldOn(order), [
      "Grace Sample approval_waiting",
      "Sam Sample approval_waiting",
    ]);

  const from = packets.length;
  world.relay = { failure: "relay_unreachable" };
  await sendPushes();
  assert.equal(packets.length - from, 16);
  world.relay = true;
  await retryNow();
  await Promise.all([newPush(), newPush(), newPush()].map(sendPushes));
  await retryNow();
  await sendPushes();
  const sent = packets.slice(from);
  assert.equal(sent.length, 32, "each tried twice and sent once");
  assert.equal(new Set(sent.map((p) => p.wake_id)).size, 16);
});

it("holds the push in quiet hours, emergency or not, and keeps the count", async () => {
  await rule("Big jobs");
  await choose(
    id("Manager"),
    {},
    { ...quietHours(true), any_hour_urgent: true },
  );
  const order = await make({ urgency: "emergency" });
  await schedule(order);
  await good(begin("Technician", order));
  const told = await pushes();
  assert.ok(!told.some((text) => text.startsWith("Manager")), `${told}`);
  assert.equal((await hiddenRow(order, "Manager")).held, true);
  const { count } = await queue("Manager");
  assert.equal((await waiting("Manager"))?.count, count);
  const held = (await mine("Manager")).now.held;
  assert.ok(held > 0);
  // Decided, it isn't held for them any more.
  await good(approve("Supervisor", order));
  assert.equal((await mine("Manager")).now.held, held - 1);
});

it("holds the push while the person's crew is off shift", async () => {
  const { person, by } = await someone("Shay Shift", "Manager", "Technician");
  await phoneOf("shift", by);
  await rule("Safety work", {
    work_type: "safety",
    approver_person_id: person,
  });
  await writeAs(h.admin, async (tx) => {
    const shift = await createRecord(tx, "site_shift", {
      site_id: site,
      name: "Example shift",
      start_time: "08:00",
      end_time: "16:00",
      rotation_kind: "weekly",
      days_of_week: [1, 2, 3, 4, 5, 6, 7],
      effective_on: "2026-01-01",
    });
    await createRecord(tx, "site_crew", {
      site_id: site,
      name: "Example crew",
      shift_id: shift.id,
      member_ids: JSON.stringify([person]),
    });
  });
  const on = async (hour: string) => {
    const day = new Date().toISOString().slice(0, 10);
    // The site is in Berlin, an hour or two ahead.
    world.now = () => new Date(`${day}T${hour}:00Z`);
    await make({ work_type: "safety" });
    const texts = (await pushes()).filter((t) => t.startsWith("shift"));
    world.now = () => new Date();
    await settle();
    return texts;
  };
  assert.deepEqual(await on("11:00"), [`shift: ${WAITS}`]);
  assert.deepEqual(await on("22:00"), []);
  await setRoles(person);
});

it("lets no time a phone claims move quiet hours, the 2 minutes or a push", async () => {
  await rule("Safety work", { work_type: "safety" });
  const change = async (order: string, made_at: Date) =>
    assert.deepEqual(
      await pushed("Planner", {
        record_id: order,
        op: "update",
        fields: { work_type: "safety" },
        base: { work_type: 1 },
        made_at: made_at.toISOString(),
        made_offline: true,
      }),
      ["applied", null],
    );
  const forged = [-24 * 365, -3, 3, 24 * 365].map(
    (hours) => new Date(Date.now() + hours * HOUR),
  );
  for (const made_at of forged) {
    await choose(id("Manager"), {}, quietHours(true));
    const quiet = await make();
    await change(quiet, made_at);
    assert.deepEqual(await pushes(), [BOTH[1]], "it is quiet now");
    await choose(id("Manager"), {}, quietHours(false));
    const order = await make();
    await change(order, made_at);
    assert.deepEqual(await pushes(), BOTH, "it isn't quiet now");
    const { rows } = await h.pool.query<{ near: boolean }>(
      `SELECT abs(extract(epoch FROM first_event_at - now())) < 60 AS near
       FROM notification WHERE record_id = $1`,
      [order],
    );
    assert.ok(rows.every(({ near }) => near));
    // A move and back inside the 2 minutes still doesn't push.
    await good(reassign("Admin", order, id("Admin")));
    await good(reassign("Admin", order, id("Manager")));
    assert.deepEqual(await pushes(), []);
    await settle();
  }
});

it("carries both times on the event, and shows Hum's", async () => {
  await rule("Safety work", { work_type: "safety" });
  const order = await make();
  const made_at = "2099-01-01T00:00:00.000Z";
  await pushed("Planner", {
    record_id: order,
    op: "update",
    fields: { work_type: "safety" },
    base: { work_type: 1 },
    made_at,
    made_offline: true,
  });
  await dispatch();
  const [event] = await approvalEvents(order);
  assert.equal(event?.made_at?.toISOString(), made_at);
  const row = await one("Manager", (await hiddenRow(order, "Manager")).id);
  assert.ok(Math.abs(Date.parse(row.at) - Date.now()) < 60_000);
});

it("follows the two settings: one for what waits, one for all that came of it", async () => {
  await rule("Big jobs");
  const kinds = (await mine("Manager")).events
    .filter(({ kind }) => kind.startsWith("approval"))
    .map(({ kind, push, email }) => [kind, push, email]);
  assert.deepEqual(kinds, [
    ["approval_waiting", true, false],
    ["approval_rejected", true, false],
  ]);

  const off: NotificationChoices = {
    approval_waiting: { push: false },
    approval_rejected: { push: false },
  };
  await choose(id("Manager"), off);
  await choose(id("Planner"), off);
  const order = await make();
  assert.deepEqual(await pushes(), [BOTH[1]]);
  await settle();
  await good(reject("Manager", order));
  assert.deepEqual(await pushes(), [], "the inbox alone");
  assert.equal((await feed("Planner"))[0]?.kind, "approval_rejected");

  // Push stays off for an approval and a move, even chosen, here or for the site.
  await good(
    ask("Admin", "PUT", `/api/sites/${site}/notification-defaults`, {
      version: 0,
      defaults: { approval_rejected: { push: true, email: false } },
    }),
  );
  await choose(id("Planner"), { approval_rejected: { push: true } });
  const other = await make();
  await settle();
  await good(reassign("Admin", other, id("Technician")));
  assert.deepEqual(await pushes(), [`Technician: ${WAITS}`]);
  await settle();
  await good(approve("Technician", other));
  assert.deepEqual(await pushes(), []);

  // The site's own default, and a person's choice over it.
  const site_off = { approval_waiting: { push: false, email: false } };
  const saved = await good(
    ask("Admin", "PUT", `/api/sites/${site}/notification-defaults`, {
      version: 1,
      defaults: site_off,
    }),
  );
  assert.ok(saved.status < 300);
  await choose(id("Supervisor"), { approval_waiting: { push: true } });
  await make();
  assert.deepEqual(await pushes(), [BOTH[1]]);
  for (const kind of ["approval_approved", "approval_reassigned"]) {
    const [status] = await said(
      ask("Admin", "PUT", `/api/sites/${site}/notification-defaults`, {
        version: 2,
        defaults: { [kind]: { push: true, email: false } },
      }),
    );
    assert.equal(status, 400, kind);
  }
  await good(
    ask("Admin", "PUT", `/api/sites/${site}/notification-defaults`, {
      version: 2,
      defaults: {},
    }),
  );
  await settle();
  for (const who of ["Manager", "Supervisor"] as const)
    await choose(id(who), {});
  await make();
  assert.deepEqual(await pushes(), BOTH, "Reset goes back to the start");
});

it("keeps a move and its rejection in one row that pushes once, within 2 minutes", async () => {
  await rule("Big jobs");
  const rows = async (order: string) =>
    (await feed("Planner"))
      .filter((n) => n.record_id === order)
      .map((n) => [n.kind, n.update_count, n.items.map((i) => i.what.kind)]);
  const joined = await make();
  await settle();
  await good(reassign("Admin", joined, id("Technician")));
  await pushes();
  await good(reject("Technician", joined));
  assert.deepEqual(await pushes(), ["Planner: Rejected by Dana Sample."]);
  assert.deepEqual(await rows(joined), [
    ["approval_rejected", 2, ["approval_rejected", "approval_reassigned"]],
  ]);

  const apart = await make();
  await settle();
  await good(reassign("Admin", apart, id("Technician")));
  await pushes();
  await later("3 minutes");
  await good(reject("Technician", apart));
  assert.deepEqual(await pushes(), ["Planner: Rejected by Dana Sample."]);
  assert.equal((await rows(apart)).length, 2);
});

it("opens the approval from a sealed push, and the work order from any other", async () => {
  const set = (mode: string) =>
    good(ask("Admin", "PUT", "/api/push/mode", { mode }));
  await phoneOf("sealed", as("Manager"), true);
  await phoneOf("sealed planner", as("Planner"), true);
  await set("sealed");
  await rule("Big jobs");
  const order = await make();
  await dispatch();
  await sendPushes();
  const { id: approval } = await latest(order);
  const texts = packets.filter((p) => p.envelope.mode === "sealed").map(opened);
  assert.equal(texts.length, 1);
  assert.equal(texts[0]?.approval_id, approval);
  assert.equal(texts[0]?.body, WAITS);
  await settle();
  await good(reject("Manager", order, "Wait for the shutdown"));
  await dispatch();
  await sendPushes();
  const [rejected] = packets.map(opened);
  assert.equal(rejected?.body, "Rejected by Grace Sample.");
  assert.ok(!("approval_id" in (rejected ?? {})));
  await set("fetch");
});
