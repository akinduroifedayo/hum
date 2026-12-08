import assert from "node:assert/strict";
import { test } from "node:test";
import { createRecord, withActor } from "@hum/db";
import {
  notificationQuietLine,
  notificationSettingChannels,
  parseMyNotificationSettings,
  type Role,
  type WorkOrder,
} from "@hum/session";
import type { MyNotificationSettings } from "../src/notification-settings.ts";
import { dispatchEvents } from "../src/notifications.ts";
import { noCloseOutRequired, startSyncHarness } from "./sync-harness.ts";

// Notification settings (#413, Notifications rules 4 and 5): choices per
// event over site defaults over rule 3, quiet hours, the crew-shift rule
// and the any-hour opt-in, as the dispatcher applies them. Sample: Northfield
// Foods, Dallas Plant 02, whose clocks run on Europe/Berlin time.

type Who = "planner" | "supervisor" | "dana" | "marco" | "rita";

const MEMBERS: Array<[Who, string, Role[]]> = [
  ["planner", "Priya Nair", ["Planner"]],
  ["supervisor", "Sam Kim", ["Supervisor"]],
  ["dana", "Dana Reyes", ["Technician"]],
  ["marco", "Marco Velez", ["Technician"]],
  ["rita", "Rita Requester", ["Requester"]],
];

// Monday 7 December 2026. Berlin is UTC+1.
const ON_SHIFT = new Date("2026-12-07T09:00:00Z"); // 10:00 in Berlin
const OFF_SHIFT = new Date("2026-12-07T16:00:00Z"); // 17:00 in Berlin

async function setUp(now?: Date) {
  const h = await startSyncHarness(now ? { now: () => now.getTime() } : {});
  const site = await h.createSite("Dallas Plant 02", [], ["Viewer"]);
  await noCloseOutRequired(h.pool, site.id);
  const ids = new Map<Who, string>();
  for (const [who, name] of MEMBERS) ids.set(who, await h.person(name));
  const motor = await withActor(h.pool, h.admin, async (tx) => {
    for (const [who, , roles] of MEMBERS)
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: ids.get(who),
        roles,
      });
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
  const tokens = new Map<Who | "admin", string>();
  for (const [who] of MEMBERS)
    tokens.set(who, (await h.signIn(ids.get(who) as string)).token);
  tokens.set("admin", (await h.signIn(h.admin)).token);
  const id = (who: Who) => ids.get(who) as string;

  const call = async (
    who: Who | "admin",
    method: string,
    path: string,
    body?: unknown,
  ) => {
    const res = await h.app.request(`http://hum.test${path}`, {
      method,
      headers: {
        ...h.bearer(tokens.get(who) ?? ""),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    // biome-ignore lint/suspicious/noExplicitAny: test answers vary by route
    return { status: res.status, body: (await res.json()) as any };
  };
  const mine = async (who: Who, query = "") => {
    const res = await call(who, "GET", `/api/notification-settings${query}`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body as MyNotificationSettings;
  };
  const save = (who: Who, body: Record<string, unknown>) =>
    call(who, "PUT", "/api/notification-settings", {
      version: 0,
      choices: {},
      quiet: null,
      any_hour_urgent: false,
      ...body,
    });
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
  const assign = async (order: string, body: Record<string, unknown>) => {
    const res = await call("planner", "PATCH", `/api/work-orders/${order}`, {
      ...body,
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
  };
  const dispatch = async (at: Date) =>
    (await dispatchEvents(h.appPool, { now: () => at }))
      .map((p) => p.person_id)
      .sort();
  const held = async (who: Who) =>
    (
      await h.pool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM notification
         WHERE person_id = $1 AND push_held_at IS NOT NULL`,
        [id(who)],
      )
    ).rows[0]?.n ?? 0;
  const inboxCount = async (who: Who) =>
    (
      await h.pool.query<{ n: number }>(
        "SELECT count(*)::int AS n FROM notification WHERE person_id = $1",
        [id(who)],
      )
    ).rows[0]?.n ?? 0;

  return {
    h,
    site,
    id,
    call,
    mine,
    save,
    createOrder,
    assign,
    dispatch,
    held,
    inboxCount,
  };
}

test("a person starts from rule 3, chooses push per event, and the inbox keeps every notification; no email without a mail service; a Requester has no settings", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());

  const first = await s.mine("dana");
  assert.equal(first.version, 0);
  assert.equal(first.site_id, s.site.id, "their first site");
  assert.equal(first.mail, false);
  assert.deepEqual(first.crews, []);
  assert.deepEqual(first.now, { quiet: null, until: null, held: 0 });
  const assigned = first.events.find((e) => e.kind === "work_assigned");
  assert.deepEqual(assigned, {
    kind: "work_assigned",
    inbox: true,
    push: true,
    email: false,
    site_push: true,
    site_email: false,
    chosen: null,
  });
  const flagged = first.events.find((e) => e.kind === "equipment_flagged");
  assert.equal(flagged?.push, false, "inbox only by rule 3");
  assert.ok(
    !first.events.some((e) => e.kind === "request_waiting"),
    "a queue count is not in the matrix",
  );

  assert.equal(
    (await s.call("rita", "GET", "/api/notification-settings")).status,
    403,
  );
  assert.deepEqual(
    (
      await s.call(
        "dana",
        "GET",
        "/api/notification-settings?site=00000000-0000-4000-8000-000000000000",
      )
    ).status,
    404,
  );

  // Bad input is refused whole.
  for (const body of [
    { choices: { work_assigned: { inbox: false } } },
    { choices: { request_waiting: { push: true } } },
    { quiet: { from: "22:00", to: "22:00", time_zone: "Europe/Berlin" } },
    { quiet: { from: "22:00", to: "06:00", time_zone: "Nowhere/Else" } },
    { any_hour_urgent: "yes" },
    { extra: true },
  ]) {
    const res = await s.save("dana", body);
    assert.equal(res.status, 400, JSON.stringify(body));
  }
  // Postgres knows fewer names than the browser; still a 400, never a 500.
  for (const time_zone of ["europe/berlin", "+01:00"]) {
    const res = await s.save("dana", {
      quiet: { from: "22:00", to: "06:00", time_zone },
    });
    assert.equal(res.status, 400, time_zone);
  }
  const email = await s.save("dana", {
    choices: { work_assigned: { email: true } },
  });
  assert.deepEqual([email.status, email.body], [400, { error: "no_mail" }]);

  const saved = await s.save("dana", {
    choices: { work_assigned: { push: false } },
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(saved.body.version, 1);
  const off = (saved.body as MyNotificationSettings).events.find(
    (e) => e.kind === "work_assigned",
  );
  assert.deepEqual(
    [off?.push, off?.site_push, off?.chosen],
    [false, true, { push: false }],
  );
  const stale = await s.save("dana", { choices: {} });
  assert.deepEqual(
    [stale.status, stale.body],
    [409, { error: "notification_settings_changed" }],
  );

  // Dana turned push off for assignments; Marco didn't. Both get the row.
  const order = await s.createOrder("Replace bearing on M-304");
  await s.assign(order.id, {
    lead_id: s.id("dana"),
    assignee_ids: [s.id("marco")],
  });
  assert.deepEqual(await s.dispatch(ON_SHIFT), [s.id("marco")]);
  assert.equal(await s.inboxCount("dana"), 1, "the inbox keeps it (rule 4)");
  assert.equal(await s.held("dana"), 0, "not held: not pushed at all");

  // The change is audited like any other record change.
  const audited = await s.h.pool.query(
    `SELECT 1 FROM audit_entry WHERE table_name = 'person_notification_setting'`,
  );
  assert.ok((audited.rowCount ?? 0) > 0);
});

test("an Admin sets site defaults; a person who chose keeps their choice, the rest follow, and Reset to site defaults follows again", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const path = `/api/sites/${s.site.id}/notification-defaults`;

  const start = await s.call("planner", "GET", path);
  assert.equal(start.status, 200);
  assert.equal(start.body.version, 0);
  assert.deepEqual(
    start.body.events.find((e: { kind: string }) => e.kind === "work_on_hold"),
    {
      kind: "work_on_hold",
      inbox: true,
      push: true,
      email: false,
      rule_push: true,
    },
  );

  const body = {
    version: 0,
    defaults: {
      work_assigned: { push: false, email: false },
      equipment_flagged: { push: true, email: false },
    },
  };
  assert.deepEqual(
    [(await s.call("planner", "PUT", path, body)).status],
    [403],
    "Admins only",
  );
  assert.equal(
    (
      await s.call("admin", "PUT", path, {
        ...body,
        defaults: { work_assigned: { push: false, email: true } },
      })
    ).body.error,
    "no_mail",
  );
  assert.equal(
    (
      await s.call("admin", "PUT", path, {
        ...body,
        defaults: { work_assigned: { push: false } },
      })
    ).status,
    400,
  );
  const set = await s.call("admin", "PUT", path, body);
  assert.equal(set.status, 200, JSON.stringify(set.body));
  assert.equal(set.body.version, 1);
  assert.equal((await s.call("admin", "PUT", path, body)).status, 409);

  // Marco chose push for assignments before; Dana didn't choose.
  assert.equal(
    (await s.save("marco", { choices: { work_assigned: { push: true } } }))
      .status,
    200,
  );
  const dana = await s.mine("dana");
  const assigned = dana.events.find((e) => e.kind === "work_assigned");
  assert.deepEqual(
    [assigned?.push, assigned?.site_push, assigned?.chosen],
    [false, false, null],
  );

  const order = await s.createOrder("Replace bearing on M-304");
  await s.assign(order.id, {
    lead_id: s.id("dana"),
    assignee_ids: [s.id("marco")],
  });
  assert.deepEqual(await s.dispatch(ON_SHIFT), [s.id("marco")]);

  // Reset: Marco's choices go, and he follows the site again.
  const reset = await s.save("marco", { version: 1, choices: {} });
  assert.equal(reset.status, 200);
  const marco = (reset.body as MyNotificationSettings).events.find(
    (e) => e.kind === "work_assigned",
  );
  assert.deepEqual([marco?.push, marco?.chosen], [false, null]);
  const next = await s.createOrder("Check coupling on M-304");
  await s.assign(next.id, { lead_id: s.id("marco") });
  assert.deepEqual(await s.dispatch(ON_SHIFT), []);
});

test("a person in a crew gets no pushes while none of their crews is on shift; the push waits in the inbox and the settings say until when", async (t) => {
  // The settings view reads the clock at 17:00 in Berlin, off shift.
  const s = await setUp(OFF_SHIFT);
  t.after(() => s.h.close());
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
  const crew = await s.call(
    "planner",
    "POST",
    `/api/sites/${s.site.id}/crews`,
    {
      name: "Crew A",
      shift_id: shift.body.id,
      member_ids: [s.id("marco")],
    },
  );
  assert.equal(crew.status, 201, JSON.stringify(crew.body));

  const order = await s.createOrder("Replace bearing on M-304");
  await s.assign(order.id, {
    lead_id: s.id("dana"),
    assignee_ids: [s.id("marco")],
  });
  // Off shift: Marco's push waits; Dana is in no crew, so hers goes.
  assert.deepEqual(await s.dispatch(OFF_SHIFT), [s.id("dana")]);
  assert.equal(await s.held("marco"), 1);
  assert.equal(await s.inboxCount("marco"), 1);

  const settings = await s.mine("marco");
  assert.deepEqual(settings.crews, [
    {
      id: crew.body.id,
      name: "Crew A",
      shift: { name: "Day shift", start_time: "06:00", end_time: "14:00" },
    },
  ]);
  assert.equal(settings.now.held, 1);
  assert.equal(settings.now.quiet, "off_shift");
  // Tuesday 06:00 in Berlin.
  assert.equal(settings.now.until, "2026-12-08T05:00:00.000Z");

  // On shift, the next one pushes.
  const next = await s.createOrder("Check coupling on M-304");
  await s.assign(next.id, { lead_id: s.id("marco") });
  assert.deepEqual(await s.dispatch(ON_SHIFT), [s.id("marco")]);
});

test("own quiet hours hold pushes; the any-hour opt-in lets Priority 1 and on-the-spot Safety through", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  // Sam's own hours cover the whole working day in Berlin.
  const quiet = { from: "08:00", to: "20:00", time_zone: "Europe/Berlin" };
  assert.equal((await s.save("supervisor", { quiet })).status, 200);

  const order = await s.createOrder("Boiler B-1 low water trip");
  const raise = (kind: string) =>
    s.h.pool.query(
      `INSERT INTO hum_event (organisation_id, site_id, kind, record_table, record_id,
                              actor, actor_person_id, source)
       SELECT s.organisation_id, s.id, $2, 'work_order', $3, $4::text, $4::uuid, 'web'
       FROM site s WHERE s.id = $1`,
      [s.site.id, kind, order.id, s.id("planner")],
    );
  await raise("priority_one_created");
  assert.deepEqual(await s.dispatch(ON_SHIFT), [], "held in his own hours");
  assert.equal(await s.held("supervisor"), 1);

  assert.equal(
    (await s.save("supervisor", { version: 1, quiet, any_hour_urgent: true }))
      .status,
    200,
  );
  // A new record so the event doesn't join the earlier group (rule 6).
  const urgent = await s.createOrder("Boiler B-2 low water trip");
  await s.h.pool.query(
    `INSERT INTO hum_event (organisation_id, site_id, kind, record_table, record_id,
                            actor, actor_person_id, source)
     SELECT s.organisation_id, s.id, 'safety_on_the_spot', 'work_order', $2, $3::text, $3::uuid, 'web'
     FROM site s WHERE s.id = $1`,
    [s.site.id, urgent.id, s.id("planner")],
  );
  assert.deepEqual(await s.dispatch(ON_SHIFT), [s.id("supervisor")]);
});

test("personal settings show server-wide push off without clearing saved preferences", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());

  const initial = await s.mine("dana");
  assert.equal(initial.push_mode, "fetch");
  const { push_mode: _, ...legacy } = initial;
  assert.equal(parseMyNotificationSettings(legacy).push_mode, null);

  const saved = await s.save("dana", {
    choices: { work_assigned: { push: false } },
  });
  assert.equal(saved.status, 200);
  const off = await s.call("admin", "PUT", "/api/push/mode", { mode: "off" });
  assert.equal(off.status, 200);

  const view = parseMyNotificationSettings(await s.mine("dana"));
  assert.equal(view.push_mode, "off");
  assert.deepEqual(notificationSettingChannels(view.mail, view.push_mode), []);
  assert.deepEqual(notificationSettingChannels(true, view.push_mode), [
    "email",
  ]);
  assert.equal(
    notificationQuietLine(view, "Europe/Berlin"),
    "Quiet hours apply again when push is back on.",
  );
  assert.deepEqual(
    view.events.find((event) => event.kind === "work_assigned")?.chosen,
    { push: false },
  );

  const on = await s.call("admin", "PUT", "/api/push/mode", { mode: "sealed" });
  assert.equal(on.status, 200);
  const sealed = await s.mine("dana");
  assert.deepEqual(notificationSettingChannels(sealed.mail, sealed.push_mode), [
    "push",
  ]);
  assert.deepEqual(
    sealed.events.find((event) => event.kind === "work_assigned")?.chosen,
    { push: false },
  );
});
