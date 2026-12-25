import assert from "node:assert/strict";
import { test } from "node:test";
import { type ActorTx, createRecord, updateRecord, withActor } from "@hum/db";
import { notificationWhat, type Role } from "@hum/session";
import pg from "pg";
import { sweepDueWork } from "../src/due-work.ts";
import { emitEvent } from "../src/events.ts";
import { createMailDispatcher } from "../src/mail-dispatch.ts";
import { createMailSetup } from "../src/mail-setup.ts";
import {
  createNotificationsService,
  type NotificationView,
  notificationView,
} from "../src/notification-inbox.ts";
import {
  createNotificationMailer,
  mayEmail,
} from "../src/notification-mail.ts";
import { createNotificationSettingsService } from "../src/notification-settings.ts";
import {
  dispatchEvents,
  type NotificationMailer,
  pruneNotifications,
} from "../src/notifications.ts";
import { createPushService, wakeText } from "../src/push.ts";
import { createSmtpSender, createSmtpTestSender } from "../src/smtp-test.ts";
import { readMessage, smtpStub } from "./smtp-stub.ts";
import { noCloseOutRequired, startSyncHarness } from "./sync-harness.ts";

// Notifications rule 3, "My work is due today, or overdue" (#413): the lead
// gets inbox rows and one push at the start of their shift. A work order's
// due date is its scheduled day (Compass ruling); overdue is past that day
// and not done. Rules 4–6 apply: push per event, quiet hours and shifts,
// never twice. Sample: Northfield Foods, Dallas Plant 02 and Fort Worth
// Plant 01, whose clocks run on Europe/Berlin time (UTC+1 in December).

type Who = "dana" | "marco" | "lee" | "omar" | "ahmed" | "planner";

const MEMBERS: Array<[Who, string, Role[]]> = [
  ["dana", "Dana Reyes", ["Technician"]],
  ["marco", "Marco Velez", ["Technician"]],
  ["lee", "Lee Okafor", ["Technician"]],
  ["omar", "Omar Haddad", ["Technician"]],
  ["ahmed", "Ahmed Siddiqui", ["Technician"]],
  ["planner", "Priya Nair", ["Planner"]],
];

// Monday 7 December 2026, Berlin time = UTC + 1.
const berlin = (day: string, clock: string) => {
  const [h, m] = clock.split(":").map(Number) as [number, number];
  const at = new Date(`${day}T00:00:00Z`);
  at.setUTCHours(h - 1, m);
  return at;
};
const MONDAY = "2026-12-07";
const TUESDAY = "2026-12-08";

async function setUp() {
  const h = await startSyncHarness();
  const site = await h.createSite("Dallas Plant 02", [], ["Viewer"]);
  const other = await h.createSite("Fort Worth Plant 01", [], ["Viewer"]);
  await noCloseOutRequired(h.pool, site.id);
  const ids = new Map<Who, string>();
  for (const [who, name] of MEMBERS) ids.set(who, await h.person(name));
  const id = (who: Who) => ids.get(who) as string;
  const made = await withActor(h.pool, h.admin, async (tx) => {
    for (const [who, , roles] of MEMBERS)
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: id(who),
        roles,
      });
    // Dana also works at Fort Worth, where she is in no crew.
    await createRecord(tx, "site_member", {
      site_id: other.id,
      person_id: id("dana"),
      roles: ["Technician"],
    });
    const line = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Line 3",
    });
    const dock = await createRecord(tx, "location", {
      site_id: other.id,
      name: "Dock 1",
    });
    const day = await createRecord(tx, "site_shift", {
      site_id: site.id,
      name: "Day shift",
      start_time: "06:00",
      end_time: "14:00",
      rotation_kind: "weekly",
      days_of_week: [1, 2, 3, 4, 5, 6, 7],
      effective_on: "2026-01-01",
    });
    // Overlaps the day shift: Dana's second crew runs 10:00–18:00.
    const mid = await createRecord(tx, "site_shift", {
      site_id: site.id,
      name: "Mid shift",
      start_time: "10:00",
      end_time: "18:00",
      rotation_kind: "weekly",
      days_of_week: [1, 2, 3, 4, 5, 6, 7],
      effective_on: "2026-01-01",
    });
    const fortWorth = await createRecord(tx, "site_shift", {
      site_id: other.id,
      name: "Dock shift",
      start_time: "08:00",
      end_time: "16:00",
      rotation_kind: "weekly",
      days_of_week: [1, 2, 3, 4, 5, 6, 7],
      effective_on: "2026-01-01",
    });
    await createRecord(tx, "site_crew", {
      site_id: site.id,
      name: "Crew A",
      shift_id: day.id,
      member_ids: JSON.stringify([
        id("dana"),
        id("lee"),
        id("omar"),
        id("ahmed"),
      ]),
    });
    await createRecord(tx, "site_crew", {
      site_id: site.id,
      name: "Crew B",
      shift_id: mid.id,
      member_ids: JSON.stringify([id("dana")]),
    });
    return { line, dock, day, mid, fortWorth };
  });

  const finishIn = async (
    tx: ActorTx,
    order: string,
    status: "complete" | "cancelled" | "closed",
  ) => {
    if (status === "cancelled") {
      await tx.client.query("SELECT set_config('hum.reason', $1, true)", [
        "Duplicate request",
      ]);
      await updateRecord(tx, "work_order", order, { status: "cancelled" });
      return;
    }
    for (const step of [
      "planned",
      "scheduled",
      "in_progress",
      "complete",
    ] as const)
      await updateRecord(tx, "work_order", order, { status: step });
    if (status === "closed")
      await updateRecord(tx, "work_order", order, { status: "closed" });
  };

  let codes = 0;
  const order = async (
    lead: Who,
    day: string,
    {
      at = site.id,
      shift = made.day.id,
      assignees = [] as Who[],
      status = "approved" as "approved" | "complete" | "cancelled" | "closed",
    } = {},
  ): Promise<string> =>
    withActor(h.pool, h.admin, async (tx) => {
      const wo = await createRecord(tx, "work_order", {
        site_id: at,
        location_id: at === site.id ? made.line.id : made.dock.id,
        title: `Check seal ${++codes}`,
        work_type: "corrective",
        urgency: "normal",
        priority: 3,
        target_from: new Date(),
        finish_by: new Date(),
      });
      await updateRecord(tx, "work_order", wo.id, {
        lead_id: id(lead),
        assignee_ids: JSON.stringify(assignees.map(id)),
        scheduled_day: day,
        scheduled_shift_id: shift,
      });
      if (status !== "approved") await finishIn(tx, wo.id, status);
      return wo.id as string;
    });
  /** Completes, closes or cancels a work order. */
  const finish = (order: string, status: "complete" | "cancelled" | "closed") =>
    withActor(h.pool, h.admin, (tx) => finishIn(tx, order, status));

  const sweep = (at: Date, pool = h.appPool) => sweepDueWork(pool, at);
  /** Runs the dispatcher; returns who may be pushed now, by name. */
  const dispatch = async (
    at: Date,
    mailer: NotificationMailer | null = null,
  ) => {
    const candidates = await dispatchEvents(h.appPool, {
      now: () => at,
      mailer,
    });
    const names = new Map([...ids].map(([who, pid]) => [pid, who]));
    return candidates.map((c) => names.get(c.person_id) ?? c.person_id).sort();
  };
  const rows = async (who: Who) =>
    (
      await h.pool.query<{
        id: string;
        site_id: string;
        kind: string;
        record_id: string;
        push_held_at: Date | null;
      }>(
        `SELECT id, site_id, kind, record_id, push_held_at FROM notification
         WHERE person_id = $1 ORDER BY created_at, id`,
        [id(who)],
      )
    ).rows;
  const dueEvents = async () =>
    Number(
      (
        await h.pool.query<{ n: string }>(
          "SELECT count(*) AS n FROM hum_event WHERE kind = 'work_due'",
        )
      ).rows[0]?.n,
    );
  const choose = (who: Who, body: Record<string, unknown>) =>
    withActor(h.pool, id(who), (tx) =>
      createRecord(tx, "person_notification_setting", {
        organisation_id: site.organisation_id,
        person_id: id(who),
        choices: {},
        any_hour_urgent: false,
        ...body,
      }),
    );
  const inbox = createNotificationsService({ pool: h.appPool });
  /** The person's inbox as the list shows it, newest first. */
  const list = async (who: Who): Promise<NotificationView[]> => {
    const page = await inbox.list(id(who), "all", null);
    assert.ok(!("error" in page));
    return page.notifications;
  };
  /** Each row's wording: what happened as the row reads it. */
  const reads = (view: NotificationView) =>
    notificationWhat(view.what.kind, view.what.params);
  const named = async (order: string) => {
    const row = (
      await h.pool.query<{ code: string; title: string }>(
        "SELECT code, title FROM work_order WHERE id = $1",
        [order],
      )
    ).rows[0];
    assert.ok(row);
    return `${row.code} ${row.title}`;
  };
  return {
    h,
    site,
    other,
    made,
    id,
    order,
    finish,
    inbox,
    list,
    reads,
    named,
    sweep,
    dispatch,
    rows,
    dueEvents,
    choose,
  };
}

test("at the start of the lead's shift, work due today and overdue each get an inbox row and the lead gets one push; done work, later work and other people's work don't count", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());

  const today = await s.order("dana", MONDAY, { assignees: ["marco"] });
  const overdue = await s.order("dana", "2026-12-04");
  await s.order("dana", TUESDAY); // not due yet
  await s.order("dana", "2026-12-03", { status: "complete" });
  await s.order("dana", "2026-12-02", { status: "closed" });
  await s.order("dana", MONDAY, { status: "cancelled" });

  // Before the shift starts Dana is off shift (rule 5): no push. Sunday's
  // shift has ended, so what was due by then, the overdue order, waits in
  // the inbox (#748 round 4: after a shift ends, rows only).
  await s.sweep(berlin(MONDAY, "05:30"));
  assert.deepEqual(await s.dispatch(berlin(MONDAY, "05:30")), []);
  const sunday = await s.rows("dana");
  assert.deepEqual(
    sunday.map((r) => r.record_id),
    [overdue],
  );
  /** Dana's rows since Monday's shift started. */
  const monday = async () =>
    (await s.rows("dana")).filter((r) => r.id !== sunday[0]?.id);

  // 06:00 starts the day shift.
  const start = berlin(MONDAY, "06:01");
  await s.sweep(start);
  assert.deepEqual(await s.dispatch(start), ["dana"], "one push for the lead");
  const dana = await monday();
  assert.deepEqual(
    dana.map((r) => r.record_id).sort(),
    [today, overdue].sort(),
    "due today and overdue; done, cancelled and tomorrow's work left out",
  );
  assert.ok(dana.every((r) => r.kind === "work_due"));
  assert.equal(
    (await s.rows("marco")).length,
    0,
    "only the lead is told, not the other technicians",
  );

  // The rows say which: due today, or overdue. The pushed one, the most
  // overdue, also says how many more wait.
  const views = new Map<string, unknown>();
  for (const row of dana) {
    const view = await notificationView(s.h.pool, s.id("dana"), row.id);
    assert.ok(view && !("error" in view));
    views.set(row.record_id, view.what.params);
  }
  assert.deepEqual(views.get(overdue), { due: "overdue", more: 1 });
  assert.deepEqual(views.get(today), { due: "today" });

  // Never twice (rule 6): later sweeps in the same shift tell nobody again.
  await s.sweep(berlin(MONDAY, "06:02"));
  await s.sweep(berlin(MONDAY, "09:00"));
  assert.deepEqual(await s.dispatch(berlin(MONDAY, "09:00")), []);
  assert.equal((await monday()).length, 2);

  // Work that falls due during the shift joins the inbox without a push.
  const late = await s.order("dana", MONDAY);
  await s.sweep(berlin(MONDAY, "09:30"));
  assert.deepEqual(await s.dispatch(berlin(MONDAY, "09:30")), []);
  assert.deepEqual(
    (await monday()).map((r) => r.record_id).sort(),
    [today, overdue, late].sort(),
  );
});

test("one push per shift start across two crews, a restart and two servers at once; the next shift pushes again", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  await s.order("dana", MONDAY);

  await s.sweep(berlin(MONDAY, "06:00"));
  assert.deepEqual(await s.dispatch(berlin(MONDAY, "06:00")), ["dana"]);

  // Crew B's 10:00 start falls inside the stretch the day shift began, and
  // so does the rest of Crew B's shift after the day shift ends at 14:00.
  for (const clock of ["10:00", "10:01", "14:30", "17:59"]) {
    await s.sweep(berlin(MONDAY, clock));
    assert.deepEqual(await s.dispatch(berlin(MONDAY, clock)), [], clock);
  }

  // A restarted server (a new pool) and two servers sweeping at once.
  const fresh = () =>
    new pg.Pool({
      connectionString: (
        s.h.appPool as unknown as { options: { connectionString: string } }
      ).options.connectionString,
    });
  const restarted = fresh();
  const second = fresh();
  await s.sweep(berlin(MONDAY, "11:00"), restarted);
  assert.deepEqual(await s.dispatch(berlin(MONDAY, "11:00")), []);
  assert.equal(await s.dueEvents(), 1);

  // Tuesday's shift is a new start: Monday's work is now overdue.
  const tuesday = berlin(TUESDAY, "06:05");
  await Promise.all([
    s.sweep(tuesday, restarted),
    s.sweep(tuesday, second),
    s.sweep(tuesday),
  ]);
  assert.deepEqual(await s.dispatch(tuesday), ["dana"], "still one push");
  assert.equal(await s.dueEvents(), 2);
  assert.equal(
    (await s.list("dana")).length,
    1,
    "Tuesday's reminder takes the place of Monday's row for the same order",
  );
  await Promise.all([restarted.end(), second.end()]);
});

test("push turned off for this event: inbox only; own quiet hours at the shift start: held in the inbox, never sent later", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  await s.choose("lee", { choices: { work_due: { push: false } } });
  await s.choose("omar", {
    quiet_from: "05:00",
    quiet_to: "07:00",
    quiet_time_zone: "Europe/Berlin",
  });
  await s.order("lee", MONDAY);
  await s.order("omar", "2026-12-01");
  await s.order("ahmed", MONDAY);

  const start = berlin(MONDAY, "06:01");
  await s.sweep(start);
  assert.deepEqual(await s.dispatch(start), ["ahmed"]);
  const lee = await s.rows("lee");
  assert.equal(lee.length, 1, "the inbox keeps it (rule 4)");
  assert.equal(lee[0]?.push_held_at, null, "not pushed at all, so not held");
  const omar = await s.rows("omar");
  assert.equal(omar.length, 1);
  assert.notEqual(omar[0]?.push_held_at, null, "held (rule 5)");

  // Omar's quiet hours end at 07:00; the held push is not sent then.
  await s.sweep(berlin(MONDAY, "07:30"));
  assert.deepEqual(await s.dispatch(berlin(MONDAY, "07:30")), []);
});

test("sites are separate; a lead in no crew there is told at the start of the shift their due work is on", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const dallas = await s.order("dana", MONDAY);
  const fortWorth = await s.order("dana", "2026-12-05", {
    at: s.other.id,
    shift: s.made.fortWorth.id,
  });

  // 06:01: Dallas's day shift (Dana's crew) has started and pushes; Fort
  // Worth's dock shift, the one her work there is on, hasn't, so its
  // overdue order gets an inbox-only row from Sunday's ended shift there.
  await s.sweep(berlin(MONDAY, "06:01"));
  assert.deepEqual(await s.dispatch(berlin(MONDAY, "06:01")), ["dana"]);
  let rows = await s.rows("dana");
  assert.deepEqual(
    rows.map((r) => [r.site_id, r.record_id]).sort(),
    [
      [s.site.id, dallas],
      [s.other.id, fortWorth],
    ].sort(),
  );

  await s.sweep(berlin(MONDAY, "08:01"));
  assert.deepEqual(
    await s.dispatch(berlin(MONDAY, "08:01")),
    ["dana"],
    "Fort Worth's own push",
  );
  rows = await s.rows("dana");
  assert.deepEqual(
    rows.slice(2).map((r) => [r.site_id, r.record_id]),
    [[s.other.id, fortWorth]],
    "Fort Worth's shift start writes its own row",
  );
  const listed = await s.list("dana");
  assert.deepEqual(
    listed.map((v) => v.record_id).sort(),
    [dallas, fortWorth].sort(),
  );
  await s.sweep(berlin(MONDAY, "09:00"));
  assert.deepEqual(await s.dispatch(berlin(MONDAY, "09:00")), []);
});

// The design lead's #748 ruling (2026-12-09): normal rows, one push that
// counts the rest, one email per shift start, one row per work order.

test("rows read Due today or Overdue, from Hum at the shift start; the push names the most overdue order and counts the rest, or says just the one", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const overdue = await s.order("dana", "2026-12-04");
  const today = await s.order("dana", MONDAY);
  const alsoToday = await s.order("dana", MONDAY);
  const leeToday = await s.order("lee", MONDAY);
  const omarOverdue = await s.order("omar", "2026-12-01");

  await s.sweep(berlin(MONDAY, "06:01"));
  assert.deepEqual(await s.dispatch(berlin(MONDAY, "06:01")), [
    "dana",
    "lee",
    "omar",
  ]);

  const dana = await s.list("dana");
  assert.equal(dana.length, 3);
  const byOrder = new Map(dana.map((v) => [v.record_id, v]));
  // Rows: the order's own title, what happened alone, Hum at 06:00.
  assert.equal(s.reads(byOrder.get(overdue) as NotificationView), "Overdue");
  assert.equal(s.reads(byOrder.get(today) as NotificationView), "Due today");
  assert.equal(
    s.reads(byOrder.get(alsoToday) as NotificationView),
    "Due today",
  );
  for (const view of dana) {
    assert.equal(view.kind, "work_due");
    assert.equal(view.actor, null, "Hum, not a person");
    assert.equal(view.at, berlin(MONDAY, "06:00").toISOString());
    assert.equal(view.update_count, 1);
    assert.equal(view.unread, true);
  }

  // The push: code and title of the most overdue order, then the count.
  assert.deepEqual(wakeText(byOrder.get(overdue) as NotificationView), {
    title: await s.named(overdue),
    body: "Overdue · 2 more due or overdue",
  });
  // With nothing else due, just the one word, never "0 more".
  const [lee] = await s.list("lee");
  assert.equal(lee?.record_id, leeToday);
  assert.deepEqual(wakeText(lee as NotificationView), {
    title: await s.named(leeToday),
    body: "Due today",
  });
  const [omar] = await s.list("omar");
  assert.equal(omar?.record_id, omarOverdue);
  assert.equal(wakeText(omar as NotificationView).body, "Overdue");
});

/** A site mail service on the local SMTP stub, with the mailer and sender around it. */
async function mailOn(
  s: Awaited<ReturnType<typeof setUp>>,
  t: { after: (fn: () => unknown) => void },
) {
  const smtp = await smtpStub();
  t.after(() => smtp.close());
  const resolveTarget = async (name: string) =>
    name === "smtp.example.test" ? "127.0.0.1" : null;
  const secretKey = Buffer.alloc(32, 41);
  const saved = await createMailSetup({
    pool: s.h.appPool,
    secretKey,
    sendTest: createSmtpTestSender(resolveTarget),
  }).save(s.h.admin, s.site.id, {
    host: "smtp.example.test",
    port: smtp.port,
    security: "none",
    from_name: "Northfield Maintenance",
    from_address: "maintenance@example.test",
    username: "mailer",
    password: "fake-smtp-password",
  });
  assert.ok("status" in saved && saved.status === "on");
  const mailer = createNotificationMailer({
    secretKey,
    publicUrl: "https://hum.example.test",
  });
  let clock = new Date();
  const sender = createMailDispatcher({
    pool: s.h.appPool,
    secretKey,
    maySend: mayEmail,
    send: createSmtpSender(resolveTarget),
    now: () => clock,
  });
  /** Sends what is queued, as the sender would at `at`. */
  const send = async (at: Date) => {
    clock = at;
    await sender.dispatch();
  };
  const queued = async () =>
    (
      await s.h.pool.query<{ recipient_address: string; record_id: string }>(
        `SELECT recipient_address, record_id FROM mail_delivery
         WHERE event = 'work_due' ORDER BY created_at, id`,
      )
    ).rows;
  return { smtp, mailer, send, queued };
}

test("email: one per lead per shift start, only with Email on for this event, saying what the push says; inbox-only rows never email", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const { smtp, mailer, send, queued } = await mailOn(s, t);

  // Dana turned Email on for this event; Lee keeps the default (off).
  await s.choose("dana", { choices: { work_due: { email: true } } });
  const overdue = await s.order("dana", "2026-12-04");
  await s.order("dana", MONDAY);
  await s.order("dana", MONDAY);
  await s.order("lee", MONDAY);

  await s.sweep(berlin(MONDAY, "06:01"));
  await s.dispatch(berlin(MONDAY, "06:01"), mailer);
  assert.deepEqual(
    await queued(),
    [{ recipient_address: "dana.reyes@example.test", record_id: overdue }],
    "one email, for the pushed order; none per inbox-only row, none for Lee",
  );
  await send(berlin(MONDAY, "06:02"));
  assert.equal(smtp.messages.length, 1);
  const mail = readMessage(smtp.messages[0]?.raw ?? "");
  const [pushed] = (await s.list("dana")).filter(
    (v) => v.record_id === overdue,
  );
  const push = wakeText(pushed as NotificationView);
  assert.equal(mail.subject, push.title, "the push title");
  const text = mail.text.split("\n");
  assert.equal(text[2], push.title);
  assert.equal(text[3], "Overdue · 2 more due or overdue", "the push body");
  assert.equal((mail.html.match(/>Open in Hum</g) ?? []).length, 1);
  assert.doesNotMatch(mail.text, /fake-smtp-password/);

  // Later in the shift: nothing more. The next shift start: one more email.
  await s.order("dana", MONDAY);
  await s.sweep(berlin(MONDAY, "09:30"));
  await s.dispatch(berlin(MONDAY, "09:30"), mailer);
  assert.equal((await queued()).length, 1);
  await s.sweep(berlin(TUESDAY, "06:01"));
  await s.dispatch(berlin(TUESDAY, "06:01"), mailer);
  assert.deepEqual(
    (await queued()).map((m) => m.record_id),
    [overdue, overdue],
  );
  await send(berlin(TUESDAY, "06:02"));
  assert.equal(smtp.messages.length, 2);
  const tuesday = readMessage(smtp.messages[1]?.raw ?? "");
  assert.equal(tuesday.subject, push.title);
  assert.equal(tuesday.text.split("\n")[3], "Overdue · 3 more due or overdue");
});

test("one row per work order: the next shift start writes a new row on top, unread, now reading Overdue; yesterday's row and its read mark stay out of it", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const first = await s.order("dana", MONDAY);
  const second = await s.order("dana", MONDAY);
  const lees = await s.order("lee", MONDAY, { assignees: ["dana"] });

  await s.sweep(berlin(MONDAY, "06:01"));
  await s.dispatch(berlin(MONDAY, "06:01"));
  const monday = await s.list("dana");
  assert.equal(monday.length, 2);
  // Dana reads Monday's rows.
  assert.deepEqual(
    await s.inbox.markRead(s.id("dana"), { ids: monday.map((v) => v.id) }),
    { read: 2 },
  );

  // Something else reaches Dana at noon: a newer row above them.
  await withActor(s.h.pool, s.h.admin, (tx) =>
    emitEvent(tx, {
      kind: "work_assigned",
      siteId: s.site.id,
      recordId: lees,
      at: berlin(MONDAY, "12:00"),
      payload: { person_ids: [s.id("dana")] },
    }),
  );
  await s.dispatch(berlin(MONDAY, "12:00"));
  assert.deepEqual((await s.list("dana")).map((v) => v.record_id)[0], lees);

  await s.sweep(berlin(TUESDAY, "06:01"));
  await s.dispatch(berlin(TUESDAY, "06:01"));
  const tuesday = await s.list("dana");
  assert.equal(tuesday.length, 3, "no second row per order");
  const [a, b, c] = tuesday;
  assert.deepEqual(
    [a?.record_id, b?.record_id].sort(),
    [first, second].sort(),
    "on top",
  );
  assert.equal(c?.record_id, lees);
  for (const view of [a, b] as NotificationView[]) {
    assert.ok(
      !monday.some((m) => m.id === view.id),
      "a new row, not Monday's again",
    );
    assert.equal(view.unread, true, "Monday's read mark doesn't carry over");
    assert.equal(view.at, berlin(TUESDAY, "06:00").toISOString());
    assert.equal(s.reads(view), "Overdue");
    assert.equal(view.update_count, 1, "a reminder, not N updates");
  }

  // A phone that read Monday's rows offline sends those marks late: they
  // land on Monday's rows, and Tuesday's stay unread.
  await s.inbox.markRead(s.id("dana"), { ids: monday.map((v) => v.id) });
  const unread = await s.inbox.list(s.id("dana"), "unread", null);
  assert.ok(!("error" in unread));
  assert.deepEqual(
    unread.notifications.map((v) => v.record_id).sort(),
    [first, second, lees].sort(),
    "Tuesday's reminders and the noon assignment",
  );
  // Monday's rows are gone from the list, and opening one finds nothing.
  for (const old of monday)
    assert.equal(await s.inbox.get(s.id("dana"), old.id), null);
});

test("a due row leaves the inbox once its order is complete, closed or cancelled", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const completed = await s.order("dana", MONDAY);
  const closed = await s.order("dana", MONDAY);
  const cancelled = await s.order("dana", "2026-12-04");
  const open = await s.order("dana", MONDAY);

  await s.sweep(berlin(MONDAY, "06:01"));
  await s.dispatch(berlin(MONDAY, "06:01"));
  assert.equal((await s.list("dana")).length, 4);

  await s.finish(completed, "complete");
  await s.finish(closed, "closed");
  await s.finish(cancelled, "cancelled");
  assert.deepEqual(
    (await s.list("dana")).map((v) => v.record_id),
    [open],
  );
});

// Verifier findings on 71ba1967 (#748 round 3).

test("a reminder never joins another kind's row: an assignment held off shift at 05:59 leaves the 06:00 reminder its own row, push and email", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const { mailer, queued } = await mailOn(s, t);
  await s.choose("dana", { choices: { work_due: { email: true } } });
  const order = await s.order("dana", MONDAY);

  // 05:59: Dana is put on the work by name, off shift, so it's held.
  await withActor(s.h.pool, s.h.admin, (tx) =>
    emitEvent(tx, {
      kind: "work_assigned",
      siteId: s.site.id,
      recordId: order,
      at: berlin(MONDAY, "05:59"),
      payload: { person_ids: [s.id("dana")] },
    }),
  );
  assert.deepEqual(await s.dispatch(berlin(MONDAY, "05:59"), mailer), []);

  await s.sweep(berlin(MONDAY, "06:00"));
  assert.deepEqual(
    await s.dispatch(berlin(MONDAY, "06:00"), mailer),
    ["dana"],
    "the shift start's push",
  );
  assert.deepEqual(
    (await queued()).map((m) => m.record_id),
    [order],
    "the shift start's email",
  );
  const rows = await s.list("dana");
  assert.deepEqual(
    rows.map((v) => [v.kind, s.reads(v), v.update_count]),
    [
      ["work_due", "Due today", 1],
      ["work_assigned", "Assigned to you", 1],
    ],
  );
});

test("an assignment after the reminder keeps its own row; completing the order takes away only the reminder", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const order = await s.order("dana", MONDAY);
  await s.sweep(berlin(MONDAY, "06:00"));
  await s.dispatch(berlin(MONDAY, "06:00"));

  // 06:01, a minute later on the same order: Dana is put on it by name.
  await withActor(s.h.pool, s.h.admin, (tx) =>
    emitEvent(tx, {
      kind: "work_assigned",
      siteId: s.site.id,
      recordId: order,
      at: berlin(MONDAY, "06:01"),
      payload: { person_ids: [s.id("dana")] },
    }),
  );
  assert.deepEqual(
    await s.dispatch(berlin(MONDAY, "06:01")),
    ["dana"],
    "its own push",
  );
  assert.deepEqual(
    (await s.list("dana")).map((v) => [v.kind, v.update_count]),
    [
      ["work_assigned", 1],
      ["work_due", 1],
    ],
  );

  // Tuesday's reminder doesn't touch the assignment row.
  await s.sweep(berlin(TUESDAY, "06:00"));
  await s.dispatch(berlin(TUESDAY, "06:00"));
  const tuesday = await s.list("dana");
  assert.deepEqual(
    tuesday.map((v) => [v.kind, s.reads(v), v.update_count]),
    [
      ["work_due", "Overdue", 1],
      ["work_assigned", "Assigned to you", 1],
    ],
  );

  await s.finish(order, "complete");
  assert.deepEqual(
    (await s.list("dana")).map((v) => v.kind),
    ["work_assigned"],
    "the assignment stays; only the reminder leaves",
  );
});

test("work first due at 09:00 after a shift start with nothing due: an inbox row dated 09:00, no push and no email", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const { mailer, queued } = await mailOn(s, t);
  await s.choose("dana", { choices: { work_due: { email: true } } });

  assert.equal(await s.sweep(berlin(MONDAY, "06:00")), 0, "nothing due");
  await s.dispatch(berlin(MONDAY, "06:00"), mailer);

  const late = await s.order("dana", MONDAY);
  await s.sweep(berlin(MONDAY, "09:00"));
  assert.deepEqual(
    await s.dispatch(berlin(MONDAY, "09:00"), mailer),
    [],
    "no push mid-shift",
  );
  assert.deepEqual(await queued(), [], "no email mid-shift");
  const [row, ...rest] = await s.list("dana");
  assert.equal(rest.length, 0);
  assert.equal(row?.record_id, late);
  assert.equal(row?.at, berlin(MONDAY, "09:00").toISOString());
  assert.equal(row?.what.params.more, undefined);
});

test("a site default of Email on doesn't email a lead who hasn't turned Email on themselves", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const { mailer, queued } = await mailOn(s, t);
  await withActor(s.h.pool, s.h.admin, (tx) =>
    createRecord(tx, "site_notification_setting", {
      site_id: s.site.id,
      defaults: { work_due: { push: true, email: true } },
    }),
  );
  await s.order("lee", MONDAY);
  await s.order("dana", MONDAY);
  await s.choose("dana", { choices: { work_due: { email: true } } });

  await s.sweep(berlin(MONDAY, "06:00"));
  assert.deepEqual(await s.dispatch(berlin(MONDAY, "06:00"), mailer), [
    "dana",
    "lee",
  ]);
  assert.deepEqual(
    (await queued()).map((m) => m.recipient_address),
    ["dana.reyes@example.test"],
    "Dana chose it; Lee only has the site default",
  );
});

// The design lead's round-4 ruling (#748): a late shift-start batch still
// sends while that shift is on, once; after the shift ends, rows only; due
// turning overdue mid-shift updates the row's line.

test("a late shift start (Hum down at 06:00, back at 09:30, shift still on): one push and one email, exactly once across a restart and two servers", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const { mailer, queued } = await mailOn(s, t);
  await s.choose("dana", { choices: { work_due: { email: true } } });
  const overdue = await s.order("dana", "2026-12-04");
  await s.order("dana", MONDAY);

  // The last sweep before the outage, before the shift (Sunday's ended
  // shift leaves the overdue order an inbox-only row).
  await s.sweep(berlin(MONDAY, "05:30"));
  assert.deepEqual(await s.dispatch(berlin(MONDAY, "05:30"), mailer), []);
  assert.deepEqual(await queued(), []);

  const fresh = () =>
    new pg.Pool({
      connectionString: (
        s.h.appPool as unknown as { options: { connectionString: string } }
      ).options.connectionString,
    });
  const restarted = fresh();
  const second = fresh();
  const late = berlin(MONDAY, "09:30");
  await Promise.all([
    s.sweep(late, restarted),
    s.sweep(late, second),
    s.sweep(late),
  ]);
  assert.deepEqual(
    await s.dispatch(late, mailer),
    ["dana"],
    "the shift's one push",
  );
  assert.deepEqual(
    (await queued()).map((m) => m.record_id),
    [overdue],
    "and its one email",
  );
  const [pushed] = (await s.list("dana")).filter(
    (v) => v.record_id === overdue,
  );
  assert.equal(
    wakeText(pushed as NotificationView).body,
    "Overdue · 1 more due or overdue",
  );
  assert.equal(
    pushed?.at,
    berlin(MONDAY, "06:00").toISOString(),
    "Hum · 06:00",
  );
  assert.equal((await s.list("dana")).length, 2, "one row per order");

  // A restart later in the shift sends nothing again.
  await s.sweep(berlin(MONDAY, "09:31"), restarted);
  await s.sweep(berlin(MONDAY, "11:00"), second);
  assert.deepEqual(await s.dispatch(berlin(MONDAY, "11:00"), mailer), []);
  await Promise.all([restarted.end(), second.end()]);
  assert.equal((await queued()).length, 1);
  assert.equal(await s.dueEvents(), 3, "Sunday's row, then Monday's two");
});

test("a shift start first found after the shift ended: rows only, no push and no email; the next start pushes as usual", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const { mailer, queued } = await mailOn(s, t);
  await s.choose("lee", { choices: { work_due: { email: true } } });
  const order = await s.order("lee", MONDAY);

  // Lee's day shift ran 06:00–14:00 while Hum was down; back at 15:00.
  await s.sweep(berlin(MONDAY, "15:00"));
  assert.deepEqual(await s.dispatch(berlin(MONDAY, "15:00"), mailer), []);
  assert.deepEqual(await queued(), []);
  const [row, ...rest] = await s.list("lee");
  assert.equal(rest.length, 0);
  assert.equal(row?.record_id, order);
  assert.equal(s.reads(row as NotificationView), "Due today");
  assert.equal(row?.at, berlin(MONDAY, "15:00").toISOString());

  // Later off-shift sweeps add no row; after midnight the same row reads
  // Overdue, still with no push or email.
  await s.sweep(berlin(MONDAY, "20:00"));
  assert.equal(await s.dueEvents(), 1);
  await s.sweep(berlin(TUESDAY, "01:00"));
  await s.sweep(berlin(TUESDAY, "01:01"));
  assert.deepEqual(await s.dispatch(berlin(TUESDAY, "01:01"), mailer), []);
  assert.deepEqual(await queued(), []);
  const night = await s.list("lee");
  assert.equal(night.length, 1);
  assert.equal(night[0]?.id, row?.id);
  assert.equal(s.reads(night[0] as NotificationView), "Overdue");
  assert.equal(await s.dueEvents(), 2);

  await s.sweep(berlin(TUESDAY, "06:00"));
  assert.deepEqual(await s.dispatch(berlin(TUESDAY, "06:00"), mailer), ["lee"]);
  assert.equal((await queued()).length, 1);
  const tuesday = await s.list("lee");
  assert.equal(tuesday.length, 1, "one row per order");
  assert.equal(s.reads(tuesday[0] as NotificationView), "Overdue");
});

test("due turning overdue during a night shift: the same row now reads Overdue, with no new row and no new push", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  await withActor(s.h.pool, s.h.admin, async (tx) => {
    const night = await createRecord(tx, "site_shift", {
      site_id: s.site.id,
      name: "Night shift",
      start_time: "22:00",
      end_time: "06:00",
      rotation_kind: "weekly",
      days_of_week: [1, 2, 3, 4, 5, 6, 7],
      effective_on: "2026-01-01",
    });
    await createRecord(tx, "site_crew", {
      site_id: s.site.id,
      name: "Crew N",
      shift_id: night.id,
      member_ids: JSON.stringify([s.id("marco")]),
    });
  });
  const order = await s.order("marco", MONDAY);

  await s.sweep(berlin(MONDAY, "22:00"));
  assert.deepEqual(await s.dispatch(berlin(MONDAY, "22:00")), ["marco"]);
  const [before] = await s.list("marco");
  assert.equal(s.reads(before as NotificationView), "Due today");

  // Midnight: Monday's work is now overdue, in the same shift.
  await s.sweep(berlin(TUESDAY, "00:01"));
  assert.deepEqual(await s.dispatch(berlin(TUESDAY, "00:01")), [], "no push");
  const after = await s.list("marco");
  assert.equal(after.length, 1, "no second row");
  assert.equal(after[0]?.id, before?.id, "the same row");
  assert.equal(after[0]?.record_id, order);
  assert.equal(s.reads(after[0] as NotificationView), "Overdue");

  // Once only.
  await s.sweep(berlin(TUESDAY, "00:02"));
  await s.sweep(berlin(TUESDAY, "03:00"));
  assert.deepEqual(await s.dispatch(berlin(TUESDAY, "03:00")), []);
  assert.equal(await s.dueEvents(), 2);
});

test("DST: a shift starting in the spring-forward gap starts at the jump, never stamped after now; in the fall-back fold, at the first 02:30, once", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  await withActor(s.h.pool, s.h.admin, async (tx) => {
    const early = await createRecord(tx, "site_shift", {
      site_id: s.site.id,
      name: "Early shift",
      start_time: "02:30",
      end_time: "10:30",
      rotation_kind: "weekly",
      days_of_week: [1, 2, 3, 4, 5, 6, 7],
      effective_on: "2026-01-01",
    });
    await createRecord(tx, "site_crew", {
      site_id: s.site.id,
      name: "Crew E",
      shift_id: early.id,
      member_ids: JSON.stringify([s.id("marco")]),
    });
  });

  // 29 Mar 2026: Berlin's clock jumps from 02:00 CET to 03:00 CEST.
  await s.order("marco", "2026-03-29");
  await s.sweep(new Date("2026-03-29T00:59:00Z")); // 01:59 CET
  assert.equal(await s.dueEvents(), 0, "not on shift before the jump");
  const jump = new Date("2026-03-29T01:00:00Z"); // 03:00 CEST
  await s.sweep(jump);
  assert.deepEqual(await s.dispatch(jump), ["marco"]);
  const [spring] = await s.list("marco");
  assert.equal(spring?.at, jump.toISOString(), "03:00, not 03:30");

  // 25 Oct 2026: Berlin reads 02:00–03:00 twice. Hum comes back at the
  // first 02:50: the push goes, dated the first 02:30.
  const fall = await s.order("marco", "2026-10-25");
  const first0250 = new Date("2026-10-25T00:50:00Z");
  await s.sweep(first0250);
  assert.deepEqual(await s.dispatch(first0250), ["marco"]);
  const [october] = (await s.list("marco")).filter((v) => v.record_id === fall);
  assert.equal(october?.at, "2026-10-25T00:30:00.000Z");
  assert.ok(new Date(october?.at ?? "") <= first0250);
  // The clock going back to 02:00, and the second 02:30, change nothing.
  const events = await s.dueEvents();
  for (const at of ["01:05", "01:30", "01:50"]) {
    await s.sweep(new Date(`2026-10-25T${at}:00Z`));
    assert.deepEqual(await s.dispatch(new Date(`2026-10-25T${at}:00Z`)), []);
  }
  assert.equal(await s.dueEvents(), events);
});

test("email at send time: none for a reminder whose order is done, nor once its shift has ended; a dispatch backlog past the shift's end is inbox only", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const { smtp, mailer, send, queued } = await mailOn(s, t);
  await s.choose("dana", { choices: { work_due: { email: true } } });
  await s.choose("lee", { choices: { work_due: { email: true } } });
  await s.choose("omar", { choices: { work_due: { email: true } } });
  const danas = await s.order("dana", MONDAY);
  await s.order("lee", MONDAY);
  await s.order("omar", MONDAY);

  const start = berlin(MONDAY, "06:00");
  // Omar's event waits: dispatch it only after the shift (below).
  await s.sweep(start);
  await s.h.pool.query(
    `UPDATE hum_event SET dispatch_after = now() + interval '1 day'
     WHERE kind = 'work_due' AND payload->>'lead_id' = $1`,
    [s.id("omar")],
  );
  assert.deepEqual(await s.dispatch(start, mailer), ["dana", "lee"]);
  assert.equal((await queued()).length, 2);

  // Lee's mail waits in the queue (below).
  const hold = (until: string) =>
    s.h.pool.query(
      `UPDATE mail_queue q SET next_attempt_at = now() + $2::interval
       FROM mail_delivery d WHERE d.id = q.delivery_id AND d.recipient_person_id = $1`,
      [s.id("lee"), until],
    );
  await hold("1 day");
  // Dana's order is done before her mail goes: no email.
  await s.finish(danas, "complete");
  await send(berlin(MONDAY, "07:00"));
  assert.equal(smtp.messages.length, 0, "not for done work");
  // Lee's mail comes up only after the shift ended at 14:00: no email.
  await hold("0 seconds");
  await send(berlin(MONDAY, "14:00"));
  assert.equal(smtp.messages.length, 0, "not after the shift");
  await send(berlin(MONDAY, "13:00"));
  assert.equal(smtp.messages.length, 0, "cleared, never sent later");

  // Omar's event dispatched after 14:00: a row, no push, no email.
  await s.h.pool.query(
    `UPDATE hum_event SET dispatch_after = now()
     WHERE kind = 'work_due' AND payload->>'lead_id' = $1`,
    [s.id("omar")],
  );
  assert.deepEqual(await s.dispatch(berlin(MONDAY, "14:01"), mailer), []);
  assert.equal((await queued()).length, 2);
  assert.equal((await s.list("omar")).length, 1);
});

test("settings: with the site's due-work Email default on, a lead who hasn't chosen sees Email off, as delivery does", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  await withActor(s.h.pool, s.h.admin, (tx) =>
    createRecord(tx, "site_notification_setting", {
      site_id: s.site.id,
      defaults: {
        work_due: { push: true, email: true },
        work_assigned: { push: true, email: true },
      },
    }),
  );
  const settings = createNotificationSettingsService({
    pool: s.h.appPool,
    mail: async () => true,
  });
  const event = async (who: "lee" | "dana", kind: string) => {
    const mine = await settings.mine(s.id(who), s.site.id);
    assert.ok(!("error" in mine));
    return mine.events.find((e) => e.kind === kind);
  };
  // The screens show `chosen ?? site_email`: Off for Lee, as delivery is.
  assert.deepEqual(
    { ...(await event("lee", "work_due")), kind: undefined },
    {
      kind: undefined,
      inbox: true,
      push: true,
      email: false,
      site_push: true,
      site_email: false,
      chosen: null,
    },
  );
  // Other events still follow the site's default.
  assert.equal((await event("lee", "work_assigned"))?.site_email, true);
  assert.equal((await event("lee", "work_assigned"))?.email, true);
  // Dana's own choice turns it on.
  await s.choose("dana", { choices: { work_due: { email: true } } });
  assert.equal((await event("dana", "work_due"))?.email, true);
});

test("a night shift crossing midnight: work due on the new calendar day gets its inbox row at 00:01, mid-shift, with no push", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  await withActor(s.h.pool, s.h.admin, async (tx) => {
    const night = await createRecord(tx, "site_shift", {
      site_id: s.site.id,
      name: "Night shift",
      start_time: "22:00",
      end_time: "06:00",
      rotation_kind: "weekly",
      days_of_week: [1, 2, 3, 4, 5, 6, 7],
      effective_on: "2026-01-01",
    });
    await createRecord(tx, "site_crew", {
      site_id: s.site.id,
      name: "Crew N",
      shift_id: night.id,
      member_ids: JSON.stringify([s.id("marco")]),
    });
  });

  // Monday 22:00 starts the shift with nothing due.
  assert.equal(await s.sweep(berlin(MONDAY, "22:00")), 0);
  const tuesdays = await s.order("marco", TUESDAY);

  // 00:01 Tuesday, the same shift: Tuesday's order is due now.
  await s.sweep(berlin(TUESDAY, "00:01"));
  assert.deepEqual(
    await s.dispatch(berlin(TUESDAY, "00:01")),
    [],
    "no push mid-shift",
  );
  const [row, ...rest] = await s.list("marco");
  assert.equal(rest.length, 0);
  assert.equal(row?.record_id, tuesdays);
  assert.equal(s.reads(row as NotificationView), "Due today");
  assert.equal(row?.at, berlin(TUESDAY, "00:01").toISOString());
});

test("a night shift crossing midnight: with no sweep since 21:59, Tuesday's work at 00:01 is inbox only, dated 00:01, not a start batch", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  await withActor(s.h.pool, s.h.admin, async (tx) => {
    const night = await createRecord(tx, "site_shift", {
      site_id: s.site.id,
      name: "Night shift",
      start_time: "22:00",
      end_time: "06:00",
      rotation_kind: "weekly",
      days_of_week: [1, 2, 3, 4, 5, 6, 7],
      effective_on: "2026-01-01",
    });
    await createRecord(tx, "site_crew", {
      site_id: s.site.id,
      name: "Crew N",
      shift_id: night.id,
      member_ids: JSON.stringify([s.id("marco")]),
    });
  });

  // The last sweep before the shift, then Hum is down until after midnight.
  assert.equal(await s.sweep(berlin(MONDAY, "21:59")), 0);
  const tuesdays = await s.order("marco", TUESDAY);

  await s.sweep(berlin(TUESDAY, "00:01"));
  assert.deepEqual(
    await s.dispatch(berlin(TUESDAY, "00:01")),
    [],
    "work due on the new day is not the 22:00 start batch",
  );
  const [row, ...rest] = await s.list("marco");
  assert.equal(rest.length, 0);
  assert.equal(row?.record_id, tuesdays);
  assert.equal(s.reads(row as NotificationView), "Due today");
  assert.equal(row?.at, berlin(TUESDAY, "00:01").toISOString());
});

// #769: rare shift-timing cases moved out of #748.

const crewOn = async (
  s: Awaited<ReturnType<typeof setUp>>,
  who: Who,
  shifts: Array<[name: string, start: string, end: string]>,
) =>
  withActor(s.h.pool, s.h.admin, async (tx) => {
    for (const [name, start, end] of shifts) {
      const shift = await createRecord(tx, "site_shift", {
        site_id: s.site.id,
        name,
        start_time: start,
        end_time: end,
        rotation_kind: "weekly",
        days_of_week: [1, 2, 3, 4, 5, 6, 7],
        effective_on: "2026-01-01",
      });
      await createRecord(tx, "site_crew", {
        site_id: s.site.id,
        name: `Crew ${name}`,
        shift_id: shift.id,
        member_ids: JSON.stringify([s.id(who)]),
      });
    }
  });

async function readyDueWakes(s: Awaited<ReturnType<typeof setUp>>, who: Who) {
  const session = await s.h.signIn(s.id(who));
  const registered = await s.h.app.request("http://hum.test/api/push/device", {
    method: "POST",
    headers: {
      ...s.h.bearer(session.token),
      "content-type": "application/json",
    },
    body: JSON.stringify({
      platform: "ios",
      token: "fixture-due-device-token-01",
    }),
  });
  assert.equal(registered.status, 200);
  const at = (date: Date) =>
    createPushService({
      pool: s.h.appPool,
      notifications: s.inbox,
      relay: s.h.relay,
      now: () => date,
    });
  const queue = async (date: Date) =>
    dispatchEvents(s.h.appPool, {
      now: () => date,
      enqueuePush: at(date).enqueue,
    });
  return { queue, restartAt: at };
}

test("an unexpired due wake cannot use an old crew shift for its first send after a restart", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  await crewOn(s, "marco", [["Original shift", "06:00", "14:00"]]);
  await s.order("marco", MONDAY);
  const wake = await readyDueWakes(s, "marco");
  const queuedAt = berlin(MONDAY, "06:01");
  await s.sweep(queuedAt);
  const [candidate] = await wake.queue(queuedAt);
  assert.equal(candidate?.person_id, s.id("marco"));
  assert.equal(candidate.due_shift_end, berlin(MONDAY, "14:00").toISOString());
  await withActor(s.h.pool, s.h.admin, async (tx) => {
    const {
      rows: [shift],
    } = await tx.client.query<{ id: string }>(
      "SELECT id FROM site_shift WHERE site_id = $1 AND name = 'Original shift'",
      [s.site.id],
    );
    assert.ok(shift);
    await updateRecord(tx, "site_shift", shift.id, {
      start_time: "18:00",
      end_time: "22:00",
    });
  });
  assert.deepEqual(
    await wake.restartAt(berlin(MONDAY, "07:00")).dispatchReady(),
    { sent: 0, failed: 0 },
  );
  assert.deepEqual(s.h.relay.packets, []);
  const [inbox] = await s.rows("marco");
  assert.equal(inbox?.kind, "work_due");
  assert.ok(inbox?.push_held_at, "the push stays held in the inbox");
});

test("DST fold: a start push found at the second 02:10, after the first 02:30 began the shift, goes now and isn't held as off shift (#769)", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  await crewOn(s, "marco", [["Early shift", "02:30", "10:30"]]);
  await s.order("marco", "2026-10-25");
  // 25 Oct 2026: Berlin reads 02:00–03:00 twice. The last sweep ran at the
  // first 02:29; Hum is back at the second 02:10, 40 minutes into the shift.
  await s.sweep(new Date("2026-10-25T00:29:00Z"));
  const second0210 = new Date("2026-10-25T01:10:00Z");
  await s.sweep(second0210);
  const wake = await readyDueWakes(s, "marco");
  assert.deepEqual(
    (await wake.queue(second0210)).map((c) => c.person_id),
    [s.id("marco")],
  );
  assert.deepEqual(await wake.restartAt(second0210).dispatchReady(), {
    sent: 1,
    failed: 0,
  });
  assert.equal(s.h.relay.packets.length, 1);
  const [row] = await s.rows("marco");
  assert.equal(row?.push_held_at, null, "not held as off shift");
});

test("overlapping shifts: a 22:00–06:00 run running into a 05:00–10:00 run is one stretch to 10:00 from its start, so a backlog dispatched at 06:30 still pushes (#769)", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  await crewOn(s, "marco", [
    ["Night shift", "22:00", "06:00"],
    ["Early shift", "05:00", "10:00"],
  ]);
  await s.order("marco", MONDAY);
  await s.sweep(berlin(MONDAY, "22:00"));
  const end = await s.h.pool.query<{ shift_end: string }>(
    "SELECT payload->>'shift_end' AS shift_end FROM hum_event WHERE kind = 'work_due'",
  );
  assert.deepEqual(
    end.rows.map((r) => r.shift_end),
    [berlin(TUESDAY, "10:00").toISOString()],
  );
  // The dispatcher is behind: it reaches the start batch at 06:30, with the
  // lead still on the stretch.
  assert.deepEqual(await s.dispatch(berlin(TUESDAY, "06:30")), ["marco"]);
});

test("two servers: a sweep that read the last-sweep mark before another server's empty start sweep finished doesn't push later work as the start batch (#769)", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  await crewOn(s, "marco", [["Late shift", "14:00", "22:00"]]);
  // Server B's 14:00 sweep found nothing due and finished.
  await s.sweep(berlin(MONDAY, "13:59"));
  await s.sweep(berlin(MONDAY, "14:00"));
  const order = await s.order("marco", MONDAY);
  // Server A started its 14:01 sweep before B's mark landed. Simulate that:
  // put the mark back to 13:59, hold A at the lead's lock, then let B's
  // mark land before A goes on.
  await s.h.pool.query(
    "UPDATE hum_event SET created_at = $1 WHERE kind = 'work_due_sweep'",
    [berlin(MONDAY, "13:59")],
  );
  const hold = await s.h.pool.connect();
  await hold.query("BEGIN");
  const marco = s.id("marco");
  await hold.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('work_due:' || $1 || ':' || $2, 0))",
    [s.site.id, marco],
  );
  const a = s.sweep(berlin(MONDAY, "14:01"));
  // Wait until A is waiting on the lock.
  for (let i = 0; i < 100; i++) {
    const waiting = await s.h.pool.query(
      `SELECT 1 FROM pg_locks
           WHERE locktype = 'advisory' AND NOT granted
             AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`,
    );
    if ((waiting.rowCount ?? 0) > 0) break;
    await new Promise((r) => setTimeout(r, 20));
  }
  await s.h.pool.query(
    "UPDATE hum_event SET created_at = $1 WHERE kind = 'work_due_sweep'",
    [berlin(MONDAY, "14:00")],
  );
  await hold.query("COMMIT");
  hold.release();
  await a;
  assert.deepEqual(
    await s.dispatch(berlin(MONDAY, "14:01")),
    [],
    "work found after an empty start batch is inbox only",
  );
  const [row] = await s.list("marco");
  assert.equal(row?.record_id, order);
});

test("a delayed start whose dispatch is retried after the same stretch's Overdue event made the row still pushes once (#769)", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  await crewOn(s, "marco", [["Night shift", "22:00", "06:00"]]);
  await s.order("marco", MONDAY);
  // Hum is down from 21:59 to 23:59: the start batch is written late, and
  // its first dispatch fails, so it is retried after the next event.
  await s.sweep(berlin(MONDAY, "21:59"));
  await s.sweep(berlin(MONDAY, "23:59"));
  await s.h.pool.query(
    "UPDATE hum_event SET dispatch_after = now() + interval '1 hour' WHERE kind = 'work_due'",
  );
  // 00:01: Monday's work turns overdue in the same stretch.
  await s.sweep(berlin(TUESDAY, "00:01"));
  assert.deepEqual(await s.dispatch(berlin(TUESDAY, "00:01")), []);
  await s.h.pool.query(
    "UPDATE hum_event SET dispatch_after = now() - interval '1 second' WHERE dispatched_at IS NULL",
  );
  assert.deepEqual(
    await s.dispatch(berlin(TUESDAY, "00:02")),
    ["marco"],
    "the start's push still goes, the shift being on",
  );
  const all = await s.list("marco");
  assert.equal(all.length, 1, "one row");
  assert.equal(s.reads(all[0] as NotificationView), "Overdue");
});

test("prune keeps each site's last-sweep mark and doesn't count it, however old (#769)", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  await s.sweep(berlin(MONDAY, "06:00"));
  await s.h.pool.query(
    "UPDATE hum_event SET created_at = now() - interval '91 days' WHERE kind = 'work_due_sweep'",
  );
  const marks = async () =>
    Number(
      (
        await s.h.pool.query<{ n: string }>(
          "SELECT count(*) AS n FROM hum_event WHERE kind = 'work_due_sweep'",
        )
      ).rows[0]?.n,
    );
  const before = await marks();
  assert.ok(before > 0);
  assert.deepEqual(await pruneNotifications(s.h.appPool), {
    notifications: 0,
    events: 0,
  });
  assert.equal(await marks(), before);
});
