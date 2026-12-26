import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  createRecord,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import type { Role, SiteCrew, SiteShift, WorkOrder } from "@hum/session";
import {
  NOTIFICATION_PAGE_SIZE,
  type NotificationPage,
  type WaitingCounts,
} from "../src/notification-inbox.ts";
import { dispatchEvents, pruneNotifications } from "../src/notifications.ts";
import { applyWorkOrderUpdate } from "../src/work-orders.ts";
import { noCloseOutRequired, startSyncHarness } from "./sync-harness.ts";

// Notifications slice 1 (#413): events written in the change's own
// transaction, the dispatcher (rules 6–7, 12) and the inbox API (rules 1,
// 4, 11). Sample: Northfield Foods, Dallas Plant 02.

type Who =
  | "planner"
  | "supervisor"
  | "dana"
  | "marco"
  | "ahmed"
  | "lena"
  | "owen"
  | "rita";

const MEMBERS: Array<[Who, string, Role[]]> = [
  // The Planner also works shifts, so a crew can include the person assigning it.
  ["planner", "Priya Nair", ["Planner", "Technician"]],
  ["supervisor", "Sam Kim", ["Supervisor"]],
  ["dana", "Dana Reyes", ["Technician"]],
  ["marco", "Marco Velez", ["Technician"]],
  ["ahmed", "Ahmed Siddiqui", ["Technician"]],
  ["lena", "Lena Fischer", ["Technician"]],
  ["owen", "Owen Park", ["Technician"]],
  ["rita", "Rita Requester", ["Requester"]],
];

async function setUp() {
  const h = await startSyncHarness();
  const site = await h.createSite("Dallas Plant 02", [], ["Viewer"]);
  await noCloseOutRequired(h.pool, site.id);
  const ids = new Map<Who, string>();
  const memberIds = new Map<Who, string>();
  for (const [who, name] of MEMBERS) ids.set(who, await h.person(name));
  const motor = await withActor(h.pool, h.admin, async (tx) => {
    for (const [who, , roles] of MEMBERS) {
      const member = await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: ids.get(who),
        roles,
      });
      memberIds.set(who, member.id);
    }
    const line = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Line 3",
    });
    return createRecord(tx, "asset", {
      site_id: site.id,
      name: "Drive Motor M-304",
      location_id: line.id,
    });
  });
  const tokens = new Map<Who, string>();
  for (const [who] of MEMBERS)
    tokens.set(who, (await h.signIn(ids.get(who) as string)).token);
  const id = (who: Who) => ids.get(who) as string;

  const request = async (
    token: string,
    method: string,
    path: string,
    body?: unknown,
  ) => {
    const res = await h.app.request(`http://hum.test${path}`, {
      method,
      headers: {
        ...h.bearer(token),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    // biome-ignore lint/suspicious/noExplicitAny: test answers vary by route
    return { status: res.status, body: (await res.json()) as any };
  };
  const call = (who: Who, method: string, path: string, body?: unknown) =>
    request(tokens.get(who) ?? "", method, path, body);

  const createOrder = async (title: string): Promise<WorkOrder> => {
    const made = await call(
      "planner",
      "POST",
      `/api/sites/${site.id}/work-orders`,
      {
        asset_id: motor.id,
        location_id: null,
        title,
        work_type: "corrective",
        sub_type_id: null,
        description: null,
        estimated_hours: 2,
        urgency: "normal",
      },
    );
    assert.equal(made.status, 201, JSON.stringify(made.body));
    return made.body.work_order;
  };
  const plan = async (order: string, body: Record<string, unknown>) => {
    const res = await call("planner", "PATCH", `/api/work-orders/${order}`, {
      ...body,
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body.work_order as WorkOrder;
  };
  const inbox = async (who: Who, query = ""): Promise<NotificationPage> => {
    const res = await call(who, "GET", `/api/notifications${query}`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body;
  };
  const rows = async (who: Who) =>
    (
      await h.pool.query<{
        id: string;
        kind: string;
        record_id: string;
        update_count: number;
        read_at: Date | null;
      }>(
        `SELECT id, kind, record_id, update_count, read_at FROM notification
         WHERE person_id = $1 ORDER BY last_event_at DESC, id DESC`,
        [id(who)],
      )
    ).rows;
  /** Moves every notification back in time, as if minutes had passed. */
  const later = (minutes: number) =>
    h.pool.query(
      `UPDATE notification SET first_event_at = first_event_at - $1 * interval '1 minute',
                               last_event_at = last_event_at - $1 * interval '1 minute',
                               pushed_at = pushed_at - $1 * interval '1 minute'`,
      [minutes],
    );
  const dispatch = () => dispatchEvents(h.appPool);

  return {
    h,
    site,
    motor,
    id,
    memberIds,
    tokens,
    call,
    request,
    createOrder,
    plan,
    inbox,
    rows,
    later,
    dispatch,
  };
}

async function crews(s: Awaited<ReturnType<typeof setUp>>) {
  const shift = await s.call(
    "planner",
    "POST",
    `/api/sites/${s.site.id}/shifts`,
    {
      name: "Day shift",
      start_time: "06:00",
      end_time: "14:00",
      rotation_kind: "weekly",
      days_of_week: [1, 2, 3, 4, 5],
      effective_on: "2026-11-30",
    },
  );
  assert.equal(shift.status, 201, JSON.stringify(shift.body));
  const crewA = await s.call(
    "planner",
    "POST",
    `/api/sites/${s.site.id}/crews`,
    {
      name: "Crew A",
      member_ids: [s.id("planner"), s.id("marco"), s.id("ahmed")],
    },
  );
  assert.equal(crewA.status, 201, JSON.stringify(crewA.body));
  const crewB = await s.call(
    "planner",
    "POST",
    `/api/sites/${s.site.id}/crews`,
    { name: "Crew B", member_ids: [s.id("ahmed")] },
  );
  assert.equal(crewB.status, 201, JSON.stringify(crewB.body));
  return {
    shift: shift.body as SiteShift,
    crewA: crewA.body as SiteCrew,
    crewB: crewB.body as SiteCrew,
  };
}

test("assigning work tells its lead, other technicians and crew once each, never the person who assigned it; changes within 2 minutes join that row and later ones start a new one", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const { shift, crewA } = await crews(s);
  const order = await s.createOrder("Replace bearing on M-304");
  assert.deepEqual(await s.dispatch(), [], "a plain create tells nobody");

  // Marco is named and in Crew A; Ahmed is in Crew A and Crew B.
  await s.plan(order.id, {
    lead_id: s.id("dana"),
    assignee_ids: [s.id("marco")],
    crew_id: crewA.id,
  });
  const pushed = await s.dispatch();
  assert.deepEqual(
    pushed.map((p) => p.person_id).sort(),
    [s.id("dana"), s.id("marco"), s.id("ahmed")].sort(),
    "each new row may push",
  );
  for (const who of ["dana", "marco", "ahmed"] as const) {
    const mine = await s.rows(who);
    assert.equal(mine.length, 1, who);
    assert.deepEqual(
      [mine[0]?.kind, mine[0]?.record_id, mine[0]?.update_count],
      ["work_assigned", order.id, 1],
      who,
    );
  }
  assert.equal((await s.rows("planner")).length, 0, "never your own change");
  assert.equal((await s.rows("supervisor")).length, 0);
  assert.deepEqual(await s.dispatch(), [], "an event is dispatched once");

  // The row says why, for each reader.
  const ahmed = (await s.inbox("ahmed")).notifications[0];
  assert.equal(ahmed?.title, "Replace bearing on M-304");
  assert.equal(ahmed?.code, order.code);
  assert.deepEqual(ahmed?.what.params, { crew: "Crew A" });
  assert.deepEqual(ahmed?.actor, { name: "Priya Nair", role: "Planner" });
  assert.equal(ahmed?.unread, true);
  const marco = (await s.inbox("marco")).notifications[0];
  assert.deepEqual(marco?.what.params, {}, "named, so Assigned to you");

  // Dana reads it, then a reschedule within 2 minutes joins her row and
  // makes it unread again; nothing new pushes.
  const danaRow = (await s.rows("dana"))[0]?.id as string;
  const read = await s.call("dana", "POST", "/api/notifications/read", {
    ids: [danaRow],
  });
  assert.deepEqual([read.status, read.body], [200, { read: 1 }]);
  await s.plan(order.id, {
    scheduled_day: "2026-12-17",
    scheduled_shift_id: shift.id,
  });
  assert.deepEqual(await s.dispatch(), [], "a grouped row does not push");
  const grouped = await s.rows("dana");
  assert.equal(grouped.length, 1);
  assert.deepEqual(
    [grouped[0]?.id, grouped[0]?.kind, grouped[0]?.update_count],
    [danaRow, "work_rescheduled", 2],
  );
  assert.equal(grouped[0]?.read_at, null, "unread again");
  const view = (await s.inbox("dana")).notifications[0];
  assert.equal(view?.update_count, 2);
  assert.equal(view?.items.length, 2);
  assert.deepEqual(view?.what.params, {
    day: "2026-12-17",
    shift: "Day shift",
  });

  // After 2 minutes, the next change starts a new row and pushes again.
  await s.later(3);
  const planned = await s.call(
    "planner",
    "POST",
    `/api/work-orders/${order.id}/plan`,
    { from: "approved" },
  );
  assert.equal(planned.status, 200, JSON.stringify(planned.body));
  assert.deepEqual(await s.dispatch(), [], "planning it tells nobody");
  const back = await s.call(
    "planner",
    "POST",
    `/api/work-orders/${order.id}/back`,
    { from: "planned", reason: "Bearing not in stock" },
  );
  assert.equal(back.status, 200, JSON.stringify(back.body));
  const again = await s.dispatch();
  assert.deepEqual(
    again.map((p) => p.person_id).sort(),
    [s.id("dana"), s.id("marco"), s.id("ahmed")].sort(),
  );
  const after = await s.rows("dana");
  assert.deepEqual(
    after.map((r) => [r.kind, r.update_count]),
    [
      ["work_moved_back", 1],
      ["work_rescheduled", 2],
    ],
  );
  const newest = (await s.inbox("dana")).notifications[0];
  assert.deepEqual(newest?.what.params, { status: "approved" });
});

test("a late event joins only within two minutes at full timestamp precision", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const order = await s.createOrder("Inspect the drive motor");
  await s.plan(order.id, { lead_id: s.id("dana") });
  const latest = "2026-12-08T00:00:00.123456Z";
  const boundary = "2026-12-07T23:58:00.123456Z";
  await s.h.pool.query("UPDATE hum_event SET created_at = $1", [latest]);
  const [first] = await s.dispatch();
  assert.ok(first);

  const addOlderEvent = (at: string) =>
    s.h.pool.query(
      `INSERT INTO hum_event (organisation_id, site_id, kind, record_table, record_id,
                             actor, actor_person_id, source, payload, created_at)
       SELECT organisation_id, site_id, 'work_moved_back', record_table, record_id,
              actor, actor_person_id, source, '{"to":"approved"}', $2::timestamptz
       FROM hum_event WHERE record_id = $1 AND kind = 'work_assigned'`,
      [order.id, at],
    );
  assert.equal((await addOlderEvent(boundary)).rowCount, 1);
  assert.deepEqual(
    await s.dispatch(),
    [],
    "the older event joins without a push",
  );
  const [group] = (await s.inbox("dana")).notifications;
  assert.deepEqual(
    [group?.id, group?.kind, group?.update_count],
    [first.notification_id, "work_assigned", 2],
  );
  const bounds = await s.h.pool.query(
    `SELECT first_event_at = $2::timestamptz AS first_matches,
            last_event_at = $3::timestamptz AS last_matches
     FROM notification WHERE id = $1`,
    [first.notification_id, boundary, latest],
  );
  assert.deepEqual(bounds.rows, [{ first_matches: true, last_matches: true }]);

  assert.equal(
    (await addOlderEvent("2026-12-07T23:58:00.123455Z")).rowCount,
    1,
  );
  const separate = await s.dispatch();
  assert.equal(
    separate.length,
    1,
    "a microsecond outside starts its own group",
  );
  assert.deepEqual(
    (await s.inbox("dana")).notifications.map((row) => [
      row.id,
      row.update_count,
    ]),
    [
      [first.notification_id, 2],
      [separate[0]?.notification_id, 1],
    ],
  );
});

/** Lead Dana on a new order, its assignment event stamped at `at`. */
async function pushedAt(s: Awaited<ReturnType<typeof setUp>>, at: string) {
  const order = await s.createOrder("Check the conveyor belt");
  await s.plan(order.id, { lead_id: s.id("dana") });
  await s.h.pool.query(
    "UPDATE hum_event SET created_at = $2 WHERE record_id = $1",
    [order.id, at],
  );
  const [first] = await s.dispatch();
  assert.ok(first, "the first event pushes at once");
  const add = async (when: string) =>
    assert.equal(
      (
        await s.h.pool.query(
          `INSERT INTO hum_event (organisation_id, site_id, kind, record_table, record_id,
                                 actor, actor_person_id, source, payload, created_at)
           SELECT organisation_id, site_id, 'work_moved_back', record_table, record_id,
                  actor, actor_person_id, source, '{"to":"approved"}', $2::timestamptz
           FROM hum_event WHERE record_id = $1 AND kind = 'work_assigned'`,
          [order.id, when],
        )
      ).rowCount,
      1,
    );
  return { first, add };
}

test("the 2-minute join window is fixed from the event that pushed, not sliding from the last (rule 6)", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const { first, add } = await pushedAt(s, "2026-12-08T10:00:00Z");

  await add("2026-12-08T10:01:30Z");
  assert.deepEqual(await s.dispatch(), [], "90 s after the push joins it");
  await add("2026-12-08T10:02:30Z");
  const again = await s.dispatch();
  assert.equal(
    again.length,
    1,
    "150 s after the push pushes again, though only 60 s after the last event",
  );
  assert.deepEqual(
    (await s.inbox("dana")).notifications.map((row) => [
      row.id,
      row.update_count,
    ]),
    [
      [again[0]?.notification_id, 1],
      [first.notification_id, 2],
    ],
    "the 150 s event starts a new group",
  );
});

test("a late event older than the push does not move the window: 90 s after the push still joins", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const { first, add } = await pushedAt(s, "2026-12-08T10:00:00Z");

  await add("2026-12-08T09:59:00Z");
  assert.deepEqual(await s.dispatch(), [], "a late event joins the push");
  await add("2026-12-08T10:01:30Z");
  assert.deepEqual(
    await s.dispatch(),
    [],
    "90 s after the push joins, though 150 s after the late event",
  );
  const [row] = (await s.inbox("dana")).notifications;
  assert.deepEqual(
    [row?.id, row?.update_count, row?.first_at],
    [first.notification_id, 3, "2026-12-08T09:59:00.000Z"],
    "the row still spans from its earliest event",
  );
});

test("a row made before pushed_at keeps its window at its push when a late event joins", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const { first, add } = await pushedAt(s, "2026-12-08T10:00:00Z");
  await s.h.pool.query("UPDATE notification SET pushed_at = NULL");

  await add("2026-12-08T09:59:00Z");
  assert.deepEqual(await s.dispatch(), [], "a late event joins the push");
  await add("2026-12-08T10:01:30Z");
  assert.deepEqual(
    await s.dispatch(),
    [],
    "90 s after the push still joins: the late event did not move the window",
  );
  const [row] = (await s.inbox("dana")).notifications;
  assert.deepEqual([row?.id, row?.update_count], [first.notification_id, 3]);
});

test("a failed dispatch rolls back, leaves room for ready work, and retries once", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const failed = await s.createOrder("Inspect the pump seal");
  const next = await s.createOrder("Check the fan belt");
  await s.plan(failed.id, {
    lead_id: s.id("dana"),
    assignee_ids: [s.id("marco")],
  });
  await s.plan(next.id, { lead_id: s.id("dana") });
  await s.h.pool.query(`
    CREATE FUNCTION fail_notification_item() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION 'test dispatch failure';
    END;
    $$;
    CREATE TRIGGER fail_notification_item BEFORE INSERT ON notification_item
    FOR EACH ROW WHEN (NEW.person_id = '${s.id("marco")}')
    EXECUTE FUNCTION fail_notification_item();
  `);
  const error = t.mock.method(console, "error", () => {});
  const firstPass = await s.dispatch();
  assert.deepEqual(
    firstPass.map((p) => p.record_id),
    [next.id],
  );
  assert.equal(error.mock.callCount(), 1);
  assert.deepEqual(
    (await s.rows("dana")).map((row) => row.record_id),
    [next.id],
  );
  assert.deepEqual(await s.rows("marco"), []);
  const pending = await s.h.pool.query(
    "SELECT record_id FROM hum_event WHERE dispatched_at IS NULL",
  );
  assert.deepEqual(pending.rows, [{ record_id: failed.id }]);

  await s.h.pool.query(
    "DROP TRIGGER fail_notification_item ON notification_item",
  );
  const ready = await s.createOrder("Check the guard fasteners");
  await s.plan(ready.id, { lead_id: s.id("dana") });
  const readyPass = await dispatchEvents(s.h.appPool, { batch: 1 });
  assert.deepEqual(
    readyPass.map((p) => p.record_id),
    [ready.id],
  );

  await s.h.pool.query(
    "UPDATE hum_event SET dispatch_after = now() WHERE record_id = $1",
    [failed.id],
  );
  const retried = (await Promise.all([s.dispatch(), s.dispatch()])).flat();
  assert.deepEqual(
    retried.map((p) => p.person_id).sort(),
    [s.id("dana"), s.id("marco")].sort(),
  );
  assert.ok(retried.every((p) => p.record_id === failed.id));
  for (const who of ["dana", "marco"] as const) {
    const rows = (await s.rows(who)).filter(
      (row) => row.record_id === failed.id,
    );
    assert.deepEqual(
      rows.map((row) => row.update_count),
      [1],
    );
  }
  assert.deepEqual(await s.dispatch(), []);
});

test("nobody who lost read access, or whose access ended, is told, and a row already made leaves their list", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const order = await s.createOrder("Check guard on conveyor C-2");
  await s.plan(order.id, {
    lead_id: s.id("lena"),
    assignee_ids: [s.id("owen"), s.id("dana")],
  });
  // Between the change and its dispatch, Lena becomes a Requester only and
  // Owen's access ends.
  await withActor(s.h.pool, s.h.admin, async (tx) => {
    await updateRecord(tx, "site_member", s.memberIds.get("lena") as string, {
      roles: ["Requester"],
    });
    await updateRecord(tx, "person", s.id("owen"), {
      access_ended_at: new Date(),
      access_ended_by: s.h.admin,
    });
  });
  const pushed = await s.dispatch();
  assert.deepEqual(
    pushed.map((p) => p.person_id),
    [s.id("dana")],
  );
  assert.equal((await s.rows("lena")).length, 0);
  assert.equal((await s.rows("owen")).length, 0);

  // Read access checked again when listing.
  assert.equal((await s.inbox("dana")).notifications.length, 1);
  await withActor(s.h.pool, s.h.admin, (tx) =>
    updateRecord(tx, "site_member", s.memberIds.get("dana") as string, {
      roles: ["Viewer"],
    }),
  );
  assert.equal(
    (await s.inbox("dana")).notifications.length,
    1,
    "a Viewer still reads the site's work",
  );
  await withActor(s.h.pool, s.h.admin, (tx) =>
    updateRecord(tx, "site_member", s.memberIds.get("dana") as string, {
      roles: ["Requester"],
    }),
  );
  const gone = await s.call("dana", "GET", "/api/notifications");
  assert.equal(gone.status, 403, "a Requester only has no inbox");
});

test("an import tells nobody; a change pushed from a phone that was offline tells people when it arrives", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const imported = await s.createOrder("Lubricate gearbox G-7");
  await withActor(s.h.appPool, s.id("planner"), async (tx) => {
    await setAuditContext(tx, { source: "import" });
    const done = await applyWorkOrderUpdate(tx, s.id("planner"), imported.id, {
      lead_id: s.id("dana"),
    });
    assert.ok(!("error" in done), JSON.stringify(done));
  });
  const events = await s.h.pool.query(
    "SELECT kind FROM hum_event WHERE record_id = $1",
    [imported.id],
  );
  assert.deepEqual(
    events.rows,
    [{ kind: "work_order_created" }],
    "rule 12: the import adds no event at all",
  );
  assert.deepEqual(await s.dispatch(), []);
  assert.equal((await s.rows("dana")).length, 0);

  const order = await s.createOrder("Tighten belt on fan F-3");
  const { rows } = await s.h.pool.query<{ fv: number | null }>(
    "SELECT (field_versions ->> 'lead_id')::int AS fv FROM work_order WHERE id = $1",
    [order.id],
  );
  const madeAt = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const push = await s.call("planner", "POST", "/api/sync/push", {
    changes: [
      {
        change_id: randomUUID(),
        table: "work_order",
        record_id: order.id,
        site_id: s.site.id,
        op: "update",
        fields: { lead_id: s.id("marco") },
        base: { lead_id: rows[0]?.fv ?? 0 },
        made_at: madeAt,
        made_offline: true,
      },
    ],
  });
  assert.equal(push.status, 200);
  assert.equal(push.body.receipts[0]?.outcome, "applied");
  const event = await s.h.pool.query<{
    made_offline: boolean;
    created_at: Date;
  }>(
    "SELECT made_offline, created_at FROM hum_event WHERE record_id = $1 AND kind = 'work_assigned'",
    [order.id],
  );
  assert.equal(event.rows[0]?.made_offline, true);
  assert.ok(
    (event.rows[0]?.created_at.getTime() ?? 0) > Date.parse(madeAt),
    "timed by its arrival, not the phone's clock",
  );
  const pushed = await s.dispatch();
  assert.deepEqual(
    pushed.map((p) => [p.person_id, p.kind]),
    [[s.id("marco"), "work_assigned"]],
  );
});

test("queue events count under Waiting for you and make no rows", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const order = await s.createOrder("Inspect seal on pump P-9");
  // The title moves on while the Planner's phone still has the old one.
  const edited = await s.call(
    "planner",
    "PATCH",
    `/api/work-orders/${order.id}`,
    {
      title: "Inspect seal and gasket on pump P-9",
    },
  );
  assert.equal(edited.status, 200, JSON.stringify(edited.body));
  await withActor(s.h.pool, s.h.admin, (tx) =>
    updateRecord(tx, "work_order", order.id, {
      title: "Inspect pump P-9 seal",
    }),
  );
  const push = await s.call("planner", "POST", "/api/sync/push", {
    changes: [
      {
        change_id: randomUUID(),
        table: "work_order",
        record_id: order.id,
        site_id: s.site.id,
        op: "update",
        fields: { title: "Replace pump P-9 seal" },
        base: { title: 1 },
        made_at: new Date().toISOString(),
      },
    ],
  });
  assert.equal(push.status, 200, JSON.stringify(push.body));
  const queued = await s.h.pool.query<{ kind: string }>(
    "SELECT kind FROM hum_event WHERE kind = 'conflict_waiting'",
  );
  assert.equal(queued.rowCount, 1, JSON.stringify(push.body));
  assert.deepEqual(await s.dispatch(), []);
  const all = await s.h.pool.query("SELECT 1 FROM notification");
  assert.equal(all.rowCount, 0, "queue events are counts, never rows");

  const planner = await s.call("planner", "GET", "/api/notifications/waiting");
  assert.equal(planner.status, 200);
  const counts = planner.body as WaitingCounts;
  assert.equal(counts.conflicts?.count, 1);
  assert.equal(counts.requests?.count, 0, "a Planner triages requests");
  assert.equal(counts.review, null, "only those who settle any conflict");
  const supervisor = (
    await s.call("supervisor", "GET", "/api/notifications/waiting")
  ).body as WaitingCounts;
  assert.equal(supervisor.review?.count, 0);
  const technician = (await s.call("dana", "GET", "/api/notifications/waiting"))
    .body as WaitingCounts;
  assert.equal(technician.requests, null, "a Technician does not triage");
});

test("Waiting for you counts a late change for its author and the supervisor", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const order = await s.createOrder("Inspect the drive motor");
  const admin = await s.h.signIn(s.h.admin);
  const retired = await s.request(
    admin.token,
    "POST",
    `/api/assets/${s.motor.id}/retire`,
    { reason: "Motor replaced", children: "move_up", child_ids: [] },
  );
  assert.equal(retired.status, 200, JSON.stringify(retired.body));
  const now = Date.now();
  const pushed = await s.call("dana", "POST", "/api/sync/push", {
    changes: [
      {
        change_id: randomUUID(),
        table: "work_order_time",
        record_id: randomUUID(),
        site_id: s.site.id,
        op: "create",
        fields: {
          work_order_id: order.id,
          person_id: s.id("dana"),
          kind: "manual",
          started_at: new Date(now - 31 * 60_000).toISOString(),
          ended_at: new Date(now - 60_000).toISOString(),
        },
        base: {},
        made_at: new Date(now).toISOString(),
        made_offline: true,
      },
    ],
  });
  assert.equal(pushed.status, 200);
  assert.equal(
    pushed.body.receipts[0]?.outcome,
    "late",
    JSON.stringify(pushed.body),
  );
  assert.deepEqual(await s.dispatch(), []);

  const waiting = async (who: Who): Promise<WaitingCounts> => {
    const res = await s.call(who, "GET", "/api/notifications/waiting");
    assert.equal(res.status, 200);
    return res.body;
  };
  const supervisor = await waiting("supervisor");
  assert.equal(supervisor.review?.count, 1);
  assert.equal(supervisor.conflicts?.count, 0);
  const author = await waiting("dana");
  assert.equal(author.conflicts?.count, 1);
  assert.equal(author.conflicts?.oldest_at, supervisor.review?.oldest_at);
  assert.equal(author.review, null);
  assert.equal((await waiting("marco")).conflicts?.count, 0);
  assert.deepEqual((await s.inbox("dana")).notifications, []);

  await withActor(s.h.pool, s.h.admin, (tx) =>
    updateRecord(tx, "site_member", s.memberIds.get("dana") as string, {
      roles: ["Requester"],
    }),
  );
  const other = await s.h.createSite(
    "Another Plant",
    [s.id("dana")],
    ["Technician"],
  );
  assert.notEqual(other.id, s.site.id);
  assert.equal((await waiting("dana")).conflicts?.count, 0);
  assert.equal((await waiting("supervisor")).review?.count, 1);
});

test("read marks are each person's own and show on every device; a Requester has no inbox", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const order = await s.createOrder("Replace filter on compressor K-1");
  await s.plan(order.id, {
    lead_id: s.id("dana"),
    assignee_ids: [s.id("marco")],
  });
  await s.dispatch();
  const danaRow = (await s.rows("dana"))[0]?.id as string;
  const marcoRow = (await s.rows("marco"))[0]?.id as string;

  // Marking someone else's row read does nothing.
  const theirs = await s.call("dana", "POST", "/api/notifications/read", {
    ids: [marcoRow],
  });
  assert.deepEqual(theirs.body, { read: 0 });
  const mine = await s.call("dana", "POST", "/api/notifications/read", {
    all: true,
  });
  assert.deepEqual(mine.body, { read: 1 });
  assert.equal((await s.rows("marco"))[0]?.read_at, null);

  const tablet = await s.h.signIn(s.id("dana"));
  const seen = await s.request(tablet.token, "GET", "/api/notifications");
  assert.equal(seen.body.notifications[0]?.id, danaRow);
  assert.equal(seen.body.notifications[0]?.unread, false);
  const unread = await s.request(
    tablet.token,
    "GET",
    "/api/notifications?filter=unread",
  );
  assert.equal(unread.body.notifications.length, 0);
  const marcoUnread = await s.inbox("marco", "?filter=unread");
  assert.equal(marcoUnread.notifications.length, 1);
  assert.equal(
    (await s.inbox("marco", "?filter=mentions")).notifications.length,
    0,
    "no mentions until comments come",
  );

  const audit = await s.h.pool.query(
    "SELECT 1 FROM audit_entry WHERE table_name IN ('notification', 'notification_item', 'hum_event')",
  );
  assert.equal(audit.rowCount, 0, "a read mark is not a change");

  for (const [method, path, body] of [
    ["GET", "/api/notifications", undefined],
    ["GET", "/api/notifications/waiting", undefined],
    ["POST", "/api/notifications/read", { all: true }],
  ] as const) {
    const res = await s.call("rita", method, path, body);
    assert.deepEqual(
      [res.status, res.body],
      [403, { error: "no_inbox" }],
      path,
    );
  }
  const bad = await s.call("dana", "GET", "/api/notifications?filter=loud");
  assert.equal(bad.status, 400);
  const badCursor = await s.call(
    "dana",
    "GET",
    "/api/notifications?before=yesterday",
  );
  assert.equal(badCursor.status, 400);
  const noBody = await s.call("dana", "POST", "/api/notifications/read", {});
  assert.equal(noBody.status, 400);
});

test("inbox pages retain rows separated by microseconds and accept millisecond cursors", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const order = await s.createOrder("Inspect the compressor coupling");
  const ids = Array.from({ length: NOTIFICATION_PAGE_SIZE + 3 }, () =>
    randomUUID(),
  );
  await s.h.pool.query(
    `INSERT INTO notification (id, organisation_id, person_id, site_id, kind, record_table,
                               record_id, first_event_at, last_event_at)
     SELECT seed.id, s.organisation_id, $3, s.id, 'work_assigned', 'work_order',
            $1, seed.at, seed.at
     FROM work_order w JOIN site s ON s.id = w.site_id
     CROSS JOIN (
       SELECT id, timestamptz '2026-12-08 00:00:00+00' + (n - 2) * interval '1 microsecond' AS at
       FROM unnest($2::uuid[]) WITH ORDINALITY AS input(id, n)
     ) seed
     WHERE w.id = $1`,
    [order.id, ids, s.id("dana")],
  );
  const first = await s.inbox("dana");
  assert.equal(first.notifications.length, NOTIFICATION_PAGE_SIZE);
  assert.ok(first.next);
  const next = await s.inbox(
    "dana",
    `?before=${encodeURIComponent(first.next)}`,
  );
  assert.deepEqual(
    [...first.notifications, ...next.notifications].map((row) => row.id),
    ids.slice().reverse(),
  );
  assert.equal(next.next, null);

  const anchor = first.notifications.at(-1);
  assert.ok(anchor);
  const legacy = `${anchor.at}_${anchor.id}`;
  assert.deepEqual(await s.inbox("dana", `?before=${legacy}`), next);

  for (const invalid of [
    "2026-02-30T00:00:00.000000Z",
    "2026",
    "2026-12-08T24:00:00.000Z",
    "0000-12-08T00:00:00.000Z",
    "2026-12-08T00:00:00.0000Z",
  ]) {
    await t.test(`rejects ${invalid}`, async () => {
      const res = await s.h.app.request(
        `http://hum.test/api/notifications?before=${invalid}_${anchor.id}`,
        { headers: s.h.bearer(s.tokens.get("dana") ?? "") },
      );
      assert.equal(res.status, 400);
      assert.deepEqual(await res.json(), { error: "bad_request" });
    });
  }
});

test("the open site keeps the list, counts and mark-all to its rows and rows with no site", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const order = await s.createOrder("Check the conveyor belt tension");
  const other = await s.h.createSite(
    "Fort Worth Plant 05",
    [s.id("dana"), s.id("planner")],
    ["Technician"],
  );
  // Rows point at one readable work order; only `site_id` tells them apart.
  const seed = async (site: string | null, count: number, from: number) => {
    const ids = Array.from({ length: count }, () => randomUUID());
    await s.h.pool.query(
      `INSERT INTO notification (id, organisation_id, person_id, site_id, kind, record_table,
                                 record_id, first_event_at, last_event_at)
       SELECT seed.id, s.organisation_id, $3, $4::uuid, 'work_assigned', 'work_order',
              $1, seed.at, seed.at
       FROM work_order w JOIN site s ON s.id = w.site_id
       CROSS JOIN (
         SELECT id, timestamptz '2026-12-08 00:00:00+00' + ($5 + n) * interval '1 second' AS at
         FROM unnest($2::uuid[]) WITH ORDINALITY AS input(id, n)
       ) seed
       WHERE w.id = $1`,
      [order.id, ids, s.id("dana"), site, from],
    );
    return ids;
  };
  const here = await seed(s.site.id, NOTIFICATION_PAGE_SIZE + 2, 0);
  const there = await seed(other.id, 3, 100);
  const nowhere = await seed(null, 1, 200);
  const all = async (who: Who, query: string) => {
    const first = await s.inbox(who, query);
    const ids = first.notifications.map((n) => n.id);
    let next = first.next;
    while (next) {
      const page = await s.inbox(
        who,
        `${query}${query ? "&" : "?"}before=${encodeURIComponent(next)}`,
      );
      ids.push(...page.notifications.map((n) => n.id));
      next = page.next;
    }
    return ids;
  };
  const newest = (...lists: string[][]) => lists.flat().reverse();

  assert.deepEqual(
    await all("dana", `?site=${s.site.id}`),
    newest(here, nowhere),
    "pages keep to the open site and rows with no site",
  );
  assert.deepEqual(
    await all("dana", `?site=${other.id.toUpperCase()}`),
    newest(there, nowhere),
  );
  assert.deepEqual(await all("dana", ""), newest(here, there, nowhere));

  await s.h.pool.query(
    "UPDATE notification SET read_at = now() WHERE id = $1",
    [there[0]],
  );
  assert.deepEqual(
    await all("dana", `?site=${other.id}&filter=unread`),
    newest(there.slice(1), nowhere),
    "the unread filter applies within the site",
  );

  const marked = await s.call("dana", "POST", "/api/notifications/read", {
    all: true,
    site: other.id,
  });
  assert.deepEqual(marked.body, { read: 3 });
  assert.equal(
    (await s.rows("dana")).filter((r) => r.read_at === null).length,
    here.length,
    "the other site's rows stay unread",
  );

  const waiting = async (who: Who, site: string): Promise<WaitingCounts> => {
    const res = await s.call(
      who,
      "GET",
      `/api/notifications/waiting?site=${site}`,
    );
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body;
  };
  assert.equal((await waiting("planner", s.site.id)).requests?.count, 0);
  assert.equal(
    (await waiting("planner", other.id)).requests,
    null,
    "a Technician there does not triage",
  );
  assert.equal((await waiting("supervisor", s.site.id)).review?.count, 0);
  assert.equal(
    (await waiting("supervisor", other.id)).review,
    null,
    "not a member there",
  );

  for (const [method, path, body] of [
    ["GET", "/api/notifications?site=plant-02", undefined],
    ["GET", "/api/notifications/waiting?site=plant-02", undefined],
    ["POST", "/api/notifications/read", { all: true, site: "plant-02" }],
    ["POST", "/api/notifications/read", { ids: [here[0]], site: other.id }],
  ] as const) {
    const res = await s.call("dana", method, path, body);
    assert.deepEqual(
      [res.status, res.body],
      [400, { error: "bad_request" }],
      `${path} ${JSON.stringify(body)}`,
    );
  }
});

test("notifications and events past 90 days are removed by the server's own login", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const order = await s.createOrder("Grease bearings on mixer X-4");
  await s.plan(order.id, { lead_id: s.id("dana") });
  await s.dispatch();
  await s.h.pool.query(
    `UPDATE notification SET first_event_at = now() - interval '91 days',
                             last_event_at = now() - interval '91 days'`,
  );
  await s.h.pool.query(
    "UPDATE hum_event SET created_at = now() - interval '91 days' WHERE record_id = $1",
    [order.id],
  );
  const order2 = await s.createOrder("Grease bearings on mixer X-5");
  await s.plan(order2.id, { lead_id: s.id("dana") });
  await s.dispatch();
  const removed = await pruneNotifications(s.h.appPool);
  assert.deepEqual(removed, { notifications: 1, events: 2 });
  const left = await s.rows("dana");
  assert.deepEqual(
    left.map((r) => r.record_id),
    [order2.id],
  );
  const items = await s.h.pool.query("SELECT 1 FROM notification_item");
  assert.equal(items.rowCount, 1);
});
