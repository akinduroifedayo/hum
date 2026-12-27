import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { withActor } from "@hum/db";
import { dispatchEvents } from "../src/notifications.ts";
import {
  approve,
  ask,
  type Caller,
  good,
  latest,
  lockWaited,
  reassign,
  reject,
  someone,
  submit,
} from "./approval-calls.ts";
import {
  as,
  cost,
  edit,
  endAccess,
  h,
  id,
  make,
  rule,
  setRoles,
  site,
} from "./approval-harness.ts";
import {
  choose,
  dispatch,
  feed,
  fetched,
  newPush,
  opened,
  packets,
  phoneFor,
  phoneOf,
  retryNow,
  sendPushes,
  settle,
  textOf,
  world,
} from "./approval-post.ts";

// A rejection that joins a group nobody was pushed about sends that group's
// one push (#1488, Notifications rule 6), and never a second. Nothing is sent;
// the names are invented.

const UNREACHABLE = { failure: "relay_unreachable" } as const;
const GONE = { failure: "invalid_device" } as const;
const BY_DANA = "Rejected by Dana Sample.";
const BY_GRACE = "Rejected by Grace Sample.";
const JOINED = ["approval_rejected", "approval_reassigned"];

afterEach(async () => {
  world.relay = true;
  world.now = () => new Date();
  await choose(id("Planner"), {});
});

/** Work whose approval moved to the Technician: a row that pushed nothing. */
async function moved() {
  await rule("Big jobs");
  const order = await make();
  await settle();
  await good(reassign("Admin", order, id("Technician")));
  await dispatch();
  await sendPushes();
  packets.length = 0;
  return order;
}
/** The pushes that leave while `send` runs, to one phone. */
async function leaving(phone: string, send: () => Promise<unknown>) {
  const from = packets.length;
  await send();
  const mine = packets.slice(from).filter((p) => phoneFor(p) === phone);
  return Promise.all(mine.map(textOf));
}
/** How many tries go to one phone; fetching their text would mark them as got. */
const tried = async (phone = "Planner") => {
  const from = packets.length;
  await both();
  return packets.slice(from).filter((p) => phoneFor(p) === phone).length;
};
const both = async () => {
  await dispatch();
  await sendPushes();
};
const told = (phone = "Planner") => leaving(phone, both);

const entries = async (who: Caller, order: string) =>
  (await feed(who))
    .filter((n) => n.record_id === order)
    .map((n) => n.items.map((i) => i.what.kind));
const wakesOf = async (order: string, person: string) =>
  (
    await h.pool.query<{ id: string; kind: string; sends: number }>(
      `SELECT w.id, w.event_kind AS kind, w.send_count AS sends
       FROM push_wake w JOIN notification n ON n.id = w.notification_id
       WHERE n.record_id = $1 AND w.person_id = $2 ORDER BY w.created_at, w.id`,
      [order, person],
    )
  ).rows;
const rowOf = async (order: string, person: string) =>
  (
    await h.pool.query<{ first: string; pushed: string; held: boolean }>(
      `SELECT first_event_at::text AS first, pushed_at::text AS pushed,
              push_held_at IS NOT NULL AS held
       FROM notification WHERE record_id = $1 AND person_id = $2
         AND kind <> 'approval_waiting' ORDER BY first_event_at DESC LIMIT 1`,
      [order, person],
    )
  ).rows[0] ?? assert.fail("no row");
const again = async (order: string) => {
  await cost(order, 60 + Math.ceil(Math.random() * 900));
  await good(submit(order, (await latest(order)).id));
};
const alter = (sql: string, values: unknown[]) =>
  withActor(h.pool, h.admin, (tx) => tx.client.query(sql, values));
/** A Technician who is also a Planner, so both assignments and rejections reach them. */
async function planner(name: string) {
  const { person, by } = await someone(name, "Technician", "Planner");
  await phoneOf("lead", by);
  return { person, by };
}
const quietNow = () => {
  const at = (hours: number) =>
    new Date(Date.now() + hours * 3_600_000).toISOString().slice(11, 16);
  return { quiet_from: at(-2), quiet_to: at(2), quiet_time_zone: "UTC" };
};
const heldFor = async (who: Caller) => {
  const { body } = await good(
    ask(who, "GET", `/api/notification-settings?site=${site}`),
  );
  return (body as { now: { held: number } }).now.held;
};

it("pushes a rejection that joins a silent reassignment, once, in the same row", async () => {
  const order = await moved();
  const before = await rowOf(order, id("Planner"));
  await good(reject("Technician", order, "Cost is over 4200"));
  assert.deepEqual(await told(), [`Planner: ${BY_DANA}`]);
  assert.deepEqual(await entries("Planner", order), [JOINED]);
  assert.deepEqual(await rowOf(order, id("Planner")), before);
  assert.equal((await wakesOf(order, id("Planner"))).length, 1);
  assert.deepEqual(await told(), []);
});

it("pushes a rejection that joins a silent approval, after the work was asked about again", async () => {
  await rule("Big jobs");
  const order = await make();
  await settle();
  // Its first rejection is past the 2 minutes, so the approval starts a row.
  await good(reject("Manager", order));
  await settle();
  await again(order);
  await good(approve("Manager", order));
  assert.deepEqual(await told(), []);
  // Another rule takes over the approved work, and asks again.
  await rule("Safety work", { work_type: "safety" });
  await edit(order, { work_type: "safety", estimated_cost: 4000 });
  assert.equal((await latest(order)).state, "waiting");
  await good(reject("Manager", order));
  assert.deepEqual(await told(), [`Planner: ${BY_GRACE}`]);
  assert.deepEqual((await entries("Planner", order))[0], [
    "approval_rejected",
    "approval_approved",
  ]);
});

it("pushes again for a row that was read before the rejection", async () => {
  const order = await moved();
  await good(
    ask("Planner", "POST", "/api/notifications/read", { all: true, site }),
  );
  await good(reject("Technician", order));
  assert.deepEqual(await told(), [`Planner: ${BY_DANA}`]);
  const [row] = (await feed("Planner")).filter((n) => n.record_id === order);
  assert.equal(row?.unread, true);
});

for (const state of ["sent", "queued", "waiting for a retry", "fetched"])
  it(`stays quiet behind a push that is ${state}`, async () => {
    const { person, by } = await planner(`Lou ${state}`);
    await rule("Big jobs");
    const order = await make();
    await settle();
    await edit(order, { lead_id: person });
    await dispatch();
    if (state === "waiting for a retry") world.relay = UNREACHABLE;
    if (state !== "queued") await sendPushes();
    world.relay = true;
    if (state === "fetched") {
      const packet = packets.find((p) => phoneFor(p) === "lead");
      assert.ok(packet && (await fetched(packet)));
    }
    await good(reject("Manager", order));
    await dispatch();
    const [wake, ...more] = await wakesOf(order, person);
    assert.deepEqual([wake?.kind, more], ["work_assigned", []]);
    await retryNow();
    await sendPushes();
    await retryNow();
    await sendPushes();
    assert.equal((await wakesOf(order, person)).length, 1);
    assert.equal(
      (await wakesOf(order, person))[0]?.sends,
      state === "waiting for a retry" ? 2 : 1,
    );
    assert.equal((await entries(by, order)).length, 1);
    await setRoles(person);
  });

it("stays quiet behind an approval's push to someone who also plans", async () => {
  const { person, by } = await someone("Bo Both", "Manager", "Planner");
  await phoneOf("lead", by);
  await rule("Big jobs", {
    approver_person_id: person,
    backup_person_id: id("Manager"),
  });
  const order = await make();
  assert.deepEqual(await told("lead"), [
    "lead: Waiting for your approval. Asked by Priya Sample.",
  ]);
  await good(reassign("Admin", order, id("Technician")));
  assert.deepEqual(await told("lead"), []);
  await good(reject("Technician", order));
  assert.deepEqual(await told("lead"), []);
  assert.deepEqual(await entries(by, order), [JOINED]);
  await setRoles(person);
});

it("pushes one of two rejections in a group", async () => {
  const order = await moved();
  await good(reject("Technician", order));
  assert.deepEqual(await told(), [`Planner: ${BY_DANA}`]);
  await again(order);
  await good(reject("Manager", order));
  assert.deepEqual(await told(), []);
  assert.equal((await entries("Planner", order))[0]?.length, 3);
  assert.equal((await wakesOf(order, id("Planner"))).length, 1);
});

it("pushes once however often, and by however many dispatchers, it is dispatched", async () => {
  for (let n = 0; n < 12; n += 1) {
    const order = await moved();
    await good(reject("Technician", order));
    // Every other time two rejections meet, one in each dispatcher's hands.
    if (n % 2) {
      await again(order);
      await good(reject("Manager", order));
      await alter(
        `UPDATE hum_event SET dispatch_after = now() + interval '1 hour'
         WHERE record_id = $1 AND kind = 'approval_waiting' AND dispatched_at IS NULL`,
        [order],
      );
    }
    const { rows } = await h.pool.query<{ id: string }>(
      "SELECT id FROM hum_event WHERE record_id = $1 AND kind = 'approval_rejected'",
      [order],
    );
    const lock = await h.pool.connect();
    await lock.query("BEGIN");
    await lock.query(
      "SELECT pg_advisory_xact_lock(hashtextextended('notification:' || $1 || ':' || $2, 0))",
      [id("Planner"), order],
    );
    const texts = await leaving("Planner", async () => {
      // A batch of one each, so both have a rejection when there are two.
      const push = newPush();
      const one = () =>
        dispatchEvents(h.appPool, { batch: 1, enqueuePush: push.enqueue });
      const meeting = Promise.all([one(), one()]);
      meeting.catch(() => {});
      await lockWaited(rows.length);
      await lock.query("COMMIT");
      lock.release();
      await meeting;
      await dispatch();
      await alter(
        "UPDATE hum_event SET dispatched_at = NULL WHERE id = ANY($1::uuid[])",
        [rows.map((r) => r.id)],
      );
      await Promise.all([dispatch(), dispatch()]);
      await Promise.all([newPush(), newPush()].map(sendPushes));
    });
    assert.equal(texts.length, 1, `round ${n}: ${texts}`);
    assert.equal((await wakesOf(order, id("Planner"))).length, 1);
    await settle();
  }
});

it("retries one wake until the relay is back, and delivers once", async () => {
  const order = await moved();
  world.relay = UNREACHABLE;
  await good(reject("Technician", order));
  await both();
  await retryNow();
  await sendPushes();
  world.relay = true;
  await retryNow();
  await both();
  await retryNow();
  await both();
  const tries = packets.filter((p) => phoneFor(p) === "Planner");
  assert.equal(tries.length, 3);
  assert.equal(new Set(tries.map((p) => p.wake_id)).size, 1);
  assert.equal((await wakesOf(order, id("Planner"))).length, 1);
});

it("doesn't try a rejection again once its own push failed for good", async () => {
  const order = await moved();
  world.relay = GONE;
  await good(reject("Technician", order));
  assert.equal(await tried(), 1);
  world.relay = true;
  await retryNow();
  assert.equal(await tried(), 0);
  // The next one is news of its own, and nothing got through yet.
  await again(order);
  await good(reject("Manager", order));
  assert.deepEqual(await told(), [`Planner: ${BY_GRACE}`]);
  const [wake, ...more] = await wakesOf(order, id("Planner"));
  assert.deepEqual([wake?.sends, more], [2, []]);
});

for (const how of ["failed for good", "was stopped"])
  it(`pushes a rejection into a row whose own push ${how}`, async () => {
    const { person } = await planner(`Fay ${how}`);
    await rule("Big jobs");
    const order = await make();
    await settle();
    await edit(order, { lead_id: person });
    await dispatch();
    if (how === "failed for good") world.relay = GONE;
    else await choose(person, { work_assigned: { push: false } });
    await sendPushes();
    world.relay = true;
    await good(reject("Manager", order));
    assert.deepEqual(await told("lead"), [`lead: ${BY_GRACE}`]);
    assert.equal((await wakesOf(order, person)).length, 1);
    await retryNow();
    assert.deepEqual(await told("lead"), []);
    await setRoles(person);
  });

for (const how of ["fails for good", "is stopped"])
  it(`hands on to a rejection that joined while the row's push was queued, once that ${how}`, async () => {
    const { person } = await planner(`Hal ${how}`);
    await rule("Big jobs");
    const order = await make();
    await settle();
    await edit(order, { lead_id: person });
    await dispatch();
    await good(reject("Manager", order));
    await dispatch();
    let tries = 0;
    if (how === "fails for good")
      world.relay = async () => (++tries === 1 ? GONE : true);
    else await choose(person, { work_assigned: { push: false } });
    const texts = await leaving("lead", sendPushes);
    assert.equal(texts.length, how === "fails for good" ? 2 : 1);
    assert.equal(texts.at(-1), `lead: ${BY_GRACE}`);
    // It fails too, once: nothing tries for ever.
    await retryNow();
    assert.deepEqual(await told("lead"), []);
    await setRoles(person);
  });

it("hands on to a rejection in a row that kept quiet for an approval's push", async () => {
  const { person, by } = await someone("Quin Quiet", "Manager", "Planner");
  await phoneOf("lead", by);
  await rule("Big jobs", {
    approver_person_id: person,
    backup_person_id: id("Manager"),
  });
  const order = await make();
  await dispatch();
  await good(reassign("Admin", order, id("Technician")));
  await dispatch();
  await good(reject("Technician", order));
  await dispatch();
  // The approval no longer waits for them, so its push is stopped.
  assert.deepEqual(await leaving("lead", sendPushes), [`lead: ${BY_DANA}`]);
  assert.deepEqual(await told("lead"), []);
  await setRoles(person);
});

it("tries a rejection that is handed on once, even if it fails too", async () => {
  const { person } = await planner("Nell Never");
  await rule("Big jobs");
  const order = await make();
  await settle();
  await edit(order, { lead_id: person });
  await dispatch();
  await good(reject("Manager", order));
  await dispatch();
  world.relay = GONE;
  assert.equal(await tried("lead"), 2);
  world.relay = true;
  await retryNow();
  assert.equal(await tried("lead"), 0);
  await setRoles(person);
});

it("carries the code, the title and who rejected it, sealed and fetched, and no reason or cost", async () => {
  const mode = (to: string) =>
    good(ask("Admin", "PUT", "/api/push/mode", { mode: to }));
  await phoneOf("sealed planner", as("Planner"), true);
  try {
    await mode("sealed");
    const order = await moved();
    const { id: approval } = await latest(order);
    await good(reject("Technician", order, "Far over the 4200 we had"));
    await both();
    const [packet, ...more] = packets.filter(
      (p) => phoneFor(p) === "sealed planner",
    );
    assert.ok(packet);
    assert.deepEqual(more, []);
    const sealed = opened(packet);
    assert.match(String(sealed.title), /^WO-\d+ Replace press seal$/);
    assert.equal(sealed.body, BY_DANA);
    assert.equal(sealed.record_id, order);
    assert.ok(!("approval_id" in sealed));
    const got = await fetched(packet);
    assert.ok(got);
    const { text, notification } = got.body as {
      text: Record<string, string>;
      notification: Record<string, unknown>;
    };
    assert.deepEqual(text, { title: sealed.title, body: sealed.body });
    assert.equal(notification.kind, "approval_rejected");
    assert.equal(notification.record_id, order);
    assert.equal(notification.approval_id, approval);
    for (const sent of [sealed, got.body])
      assert.doesNotMatch(JSON.stringify(sent), /4200|cost|reason/i);
  } finally {
    await mode("fetch");
    await phoneOf("Planner", as("Planner"));
  }
});

it("speaks of the rejection when it is dispatched after a newer reassignment", async () => {
  await rule("Big jobs");
  const order = await make();
  await settle();
  const rejected = await latest(order);
  await good(reject("Manager", order));
  await alter(
    "UPDATE hum_event SET dispatch_after = now() + interval '1 hour' WHERE record_id = $1 AND dispatched_at IS NULL",
    [order],
  );
  await again(order);
  await good(reassign("Admin", order, id("Technician")));
  assert.deepEqual(await told(), []);
  await alter(
    "UPDATE hum_event SET dispatch_after = now() WHERE record_id = $1 AND dispatched_at IS NULL",
    [order],
  );
  assert.deepEqual(await told(), [`Planner: ${BY_GRACE}`]);
  const packet = packets.findLast((p) => phoneFor(p) === "Planner");
  assert.ok(packet);
  const got = await fetched(packet);
  assert.ok(got);
  const { notification } = got.body as {
    notification: Record<string, unknown>;
  };
  assert.equal(notification.approval_id, rejected.id);
});

for (const then of ["moved", "approved"])
  it(`speaks of the rejection when it was ${then} before the push left`, async () => {
    const order = await moved();
    await good(reject("Technician", order));
    await dispatch();
    await again(order);
    await good(
      then === "moved"
        ? reassign("Admin", order, id("Technician"))
        : approve("Manager", order),
    );
    assert.deepEqual(await told(), [`Planner: ${BY_DANA}`]);
    assert.equal((await entries("Planner", order))[0]?.length, 3);
  });

it("follows the person's switch and the site's default, also after it was queued", async () => {
  const defaults = async (body: object) => {
    const { body: now } = await good(
      ask("Admin", "GET", `/api/sites/${site}/notification-defaults`),
    );
    await good(
      ask("Admin", "PUT", `/api/sites/${site}/notification-defaults`, {
        version: (now as { version: number }).version,
        defaults: body,
      }),
    );
  };
  await choose(id("Planner"), { approval_rejected: { push: false } });
  const first = await moved();
  await good(reject("Technician", first));
  assert.deepEqual(await told(), []);
  assert.equal((await rowOf(first, id("Planner"))).held, false);

  await choose(id("Planner"), {});
  await defaults({ approval_rejected: { push: false, email: false } });
  const second = await moved();
  await good(reject("Technician", second));
  assert.deepEqual(await told(), []);
  await defaults({});

  const third = await moved();
  await good(reject("Technician", third));
  await dispatch();
  assert.equal((await wakesOf(third, id("Planner"))).length, 1);
  await choose(id("Planner"), { approval_rejected: { push: false } });
  assert.deepEqual(await told(), []);
});

it("holds a rejection once in quiet hours, and lets the next push once they end", async () => {
  const held = await heldFor("Planner");
  const order = await moved();
  await choose(id("Planner"), {}, quietNow());
  await good(reject("Technician", order));
  assert.deepEqual(await told(), []);
  assert.equal(await heldFor("Planner"), held + 1);
  await again(order);
  await good(reject("Manager", order));
  assert.deepEqual(await told(), []);
  assert.equal(await heldFor("Planner"), held + 1);
  assert.equal((await wakesOf(order, id("Planner"))).length, 0);

  await choose(id("Planner"), {});
  assert.deepEqual(await told(), [], "held pushes wait in the inbox");
  await again(order);
  await good(reject("Manager", order));
  assert.deepEqual(await told(), [`Planner: ${BY_GRACE}`]);
  assert.equal(await heldFor("Planner"), held, "nothing waits any more");
});

it("holds a queued rejection when quiet hours start before it leaves", async () => {
  const held = await heldFor("Planner");
  const order = await moved();
  await good(reject("Technician", order));
  await dispatch();
  await choose(id("Planner"), {}, quietNow());
  assert.deepEqual(await told(), []);
  assert.equal(await heldFor("Planner"), held + 1);
});

for (const when of ["before the dispatch", "in the queue"])
  it(`sends nothing to someone who may no longer hear of it, ${when}`, async () => {
    const changes: Record<string, (person: string) => Promise<unknown>> = {
      "role removed": (person) => setRoles(person, "Technician"),
      "made Viewer": (person) => setRoles(person, "Viewer"),
      "moved off the site": (person) => setRoles(person),
      "access ended": (person) => endAccess(person),
    };
    for (const [name, change] of Object.entries(changes)) {
      const { person } = await planner(`Pat ${name} ${when}`);
      const order = await moved();
      await good(reject("Technician", order));
      if (when === "in the queue") {
        await dispatch();
        assert.equal((await wakesOf(order, person)).length, 1, name);
      }
      await change(person);
      assert.deepEqual(await told("lead"), [], name);
      if (name === "role removed" || name === "made Viewer")
        await setRoles(person);
      await settle();
    }
  });

it("tells the person who rejected it nothing", async () => {
  const { person, by } = await someone("Ray Rejects", "Manager", "Planner");
  await phoneOf("lead", by);
  await rule("Big jobs");
  const order = await make();
  await settle();
  await good(reassign("Admin", order, id("Technician")));
  await good(reassign("Admin", order, person));
  await both();
  packets.length = 0;
  await good(reject(by, order));
  await both();
  assert.deepEqual(
    packets.map(phoneFor).filter((name) => name !== "Planner"),
    [],
  );
  assert.equal(packets.length, 1);
  const wakes = await wakesOf(order, person);
  assert.ok(wakes.every(({ kind }) => kind === "approval_waiting"));
  await setRoles(person);
});

it("keeps the 2 minutes from the group's first event, whenever the rejection pushed", async () => {
  /** Puts the event that waits to be dispatched this long after the group began. */
  const after = (order: string, start: string, by: string) =>
    alter(
      `UPDATE hum_event SET created_at = $2::timestamptz + $3::interval
       WHERE record_id = $1 AND dispatched_at IS NULL`,
      [order, start, by],
    );
  for (const [by, rows] of [
    ["2 minutes", 1],
    ["2 minutes 1 millisecond", 2],
  ] as const) {
    const order = await moved();
    const { pushed } = await rowOf(order, id("Planner"));
    await good(reject("Technician", order));
    await after(order, pushed, by);
    assert.deepEqual(await told(), [`Planner: ${BY_DANA}`], by);
    assert.equal((await entries("Planner", order)).length, rows, by);
  }
  const order = await moved();
  const { pushed } = await rowOf(order, id("Planner"));
  await good(reject("Technician", order));
  await after(order, pushed, "1 minute 59 seconds");
  assert.deepEqual(await told(), [`Planner: ${BY_DANA}`]);
  assert.equal((await rowOf(order, id("Planner"))).pushed, pushed);
  await again(order);
  await good(reject("Manager", order));
  await after(order, pushed, "2 minutes 1 second");
  // Two seconds apart, and a group of its own, as any other event is.
  assert.deepEqual(await told(), [`Planner: ${BY_GRACE}`]);
  assert.equal((await entries("Planner", order)).length, 2);
});

it("decides it for each person, and rings every phone of theirs", async () => {
  const { person, by } = await planner("Dee Differs");
  const second = h.bearer((await h.signIn(id("Planner"))).token);
  await phoneOf("second phone", second);
  await rule("Big jobs");
  const order = await make();
  await settle();
  await edit(order, { lead_id: person });
  assert.deepEqual(await told("lead"), ["lead: Assigned to you"]);
  await good(reassign("Admin", order, id("Technician")));
  await both();
  packets.length = 0;
  await good(reject("Technician", order));
  await both();
  const phones = packets.map(phoneFor).sort();
  assert.deepEqual(phones, ["Planner", "second phone"]);
  assert.equal((await entries(by, order)).length, 1);
  await good(ask(second, "DELETE", "/api/push/device"));
  await setRoles(person);
});

it("pushes nothing for any other kind that joins a silent row", async () => {
  const { person, by } = await planner("Una Unmoved");
  const order = await moved();
  await edit(order, { lead_id: person });
  await good(reassign("Admin", order, id("Manager")));
  await good(approve("Manager", order));
  assert.deepEqual(await told("lead"), []);
  assert.deepEqual(await told(), []);
  const [kinds] = await entries(by, order);
  assert.ok(kinds?.includes("work_assigned"), `${kinds}`);
  assert.ok(kinds?.includes("approval_approved"), `${kinds}`);
  await setRoles(person);
});
