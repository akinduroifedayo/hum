import assert from "node:assert/strict";
import { test } from "node:test";
import { createRecord, withActor } from "@hum/db";
import { notificationWhat, type Role } from "@hum/session";
import pg from "pg";
import { emitEvent } from "../src/events.ts";
import { createMailDispatcher } from "../src/mail-dispatch.ts";
import { createMailSetup } from "../src/mail-setup.ts";
import {
  createNotificationsService,
  type NotificationView,
} from "../src/notification-inbox.ts";
import {
  createNotificationMailer,
  mayEmail,
} from "../src/notification-mail.ts";
import {
  dispatchEvents,
  type NotificationMailer,
} from "../src/notifications.ts";
import { sweepPmSummaries } from "../src/pm-summary.ts";
import { runPmSweep } from "../src/pms.ts";
import { wakeText } from "../src/push.ts";
import { createSmtpSender, createSmtpTestSender } from "../src/smtp-test.ts";
import { readMessage, smtpStub } from "./smtp-stub.ts";
import { startSyncHarness } from "./sync-harness.ts";

// #524: a site's Planners get one notification a day, at 06:00 site time,
// that sums up the PM work orders Hum created since the last one. Sample:
// Northfield Foods, Dallas Plant 02 and Fort Worth Plant 01, on
// Europe/Berlin time (UTC+1 in January). The days are in 2030, after the
// database's own clock, which dates the events the PM sweep writes.

type Who = "priya" | "tomas" | "ines" | "dana" | "faro";

const MEMBERS: Array<[Who, string, Role[], "here" | "there"]> = [
  ["priya", "Priya Nair", ["Planner"], "here"],
  ["tomas", "Tomas Berg", ["Planner"], "here"],
  ["ines", "Ines Duarte", ["Planner"], "here"],
  ["dana", "Dana Reyes", ["Technician"], "here"],
  // A Planner at the other site only.
  ["faro", "Faro Lindqvist", ["Planner"], "there"],
];

const berlin = (day: string, clock: string) => {
  const [h, m] = clock.split(":").map(Number) as [number, number];
  const at = new Date(`${day}T00:00:00Z`);
  at.setUTCHours(h - 1, m);
  return at;
};
const MON = "2030-01-07";
const TUE = "2030-01-08";
const WED = "2030-01-09";
const THU = "2030-01-10";

async function setUp() {
  let clock = berlin("2030-01-06", "12:00");
  const h = await startSyncHarness({ now: () => clock.getTime() });
  const site = await h.createSite("Dallas Plant 02", []);
  const other = await h.createSite("Fort Worth Plant 01", []);
  const ids = new Map<Who, string>();
  for (const [who, name] of MEMBERS) ids.set(who, await h.person(name));
  const id = (who: Who) => ids.get(who) as string;
  const line = await withActor(h.pool, h.admin, async (tx) => {
    for (const [who, , roles, where] of MEMBERS)
      await createRecord(tx, "site_member", {
        site_id: where === "here" ? site.id : other.id,
        person_id: id(who),
        roles,
      });
    return createRecord(tx, "location", { site_id: site.id, name: "Line 3" });
  });

  let codes = 0;
  /** A PM work order whose `pm_work_order_created` event is dated `at`. */
  const pmOrder = (at: Date, source = "hum") =>
    withActor(h.pool, h.admin, async (tx) => {
      const wo = await createRecord(tx, "work_order", {
        site_id: site.id,
        location_id: line.id,
        title: `Inspect seals ${++codes}`,
        work_type: "preventive",
        urgency: "normal",
        priority: 3,
        target_from: at,
        finish_by: at,
      });
      await tx.client.query("SELECT set_config('hum.source', $1, true)", [
        source,
      ]);
      await emitEvent(tx, {
        kind: "pm_work_order_created",
        siteId: site.id,
        recordId: wo.id,
        at,
      });
      return wo.id as string;
    });
  /**
   * Marks work orders deleted. Hum keeps every work order (the
   * `work_order_kept` trigger), so this stands in, under the trigger, for
   * any order a reader can no longer read.
   */
  const remove = async (orders: readonly string[]) => {
    const client = await h.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SET LOCAL session_replication_role = replica");
      await client.query(
        "UPDATE work_order SET deleted_at = now() WHERE id = ANY($1::uuid[])",
        [orders],
      );
      await client.query("COMMIT");
    } finally {
      client.release();
    }
  };
  const sweep = (at: Date, pool = h.appPool) => sweepPmSummaries(pool, at);
  /** The summaries written, oldest first: their day and orders. */
  const summaries = async () =>
    (
      await h.pool.query<{ day: string; ids: string[] }>(
        `SELECT payload->>'day' AS day,
                ARRAY(SELECT jsonb_array_elements_text(payload->'work_order_ids')) AS ids
         FROM hum_event WHERE kind = 'pm_work_orders_summary' AND site_id = $1
         ORDER BY created_at, id`,
        [site.id],
      )
    ).rows;
  const dispatch = async (
    at: Date,
    mailer: NotificationMailer | null = null,
  ) => {
    clock = at;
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
        kind: string;
        record_table: string;
        push_held_at: Date | null;
      }>(
        `SELECT kind, record_table, push_held_at FROM notification
         WHERE person_id = $1 ORDER BY created_at, id`,
        [id(who)],
      )
    ).rows;
  const inbox = createNotificationsService({ pool: h.appPool });
  const list = async (who: Who): Promise<NotificationView[]> => {
    const page = await inbox.list(id(who), "all", null);
    assert.ok(!("error" in page));
    return page.notifications;
  };
  const reads = (view: NotificationView) =>
    notificationWhat(view.what.kind, view.what.params);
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
  return {
    h,
    site,
    id,
    pmOrder,
    remove,
    sweep,
    summaries,
    dispatch,
    rows,
    list,
    reads,
    choose,
    setClock: (at: Date) => {
      clock = at;
    },
  };
}

type Setup = Awaited<ReturnType<typeof setUp>>;

test("PM work orders from the real PM sweep make one summary at 06:00 for each Planner at the site, counting them; technicians, Planners elsewhere and per-order notices get none", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const planner = await s.h.signIn(s.id("priya"));
  const pms: string[] = [];
  for (const name of ["Filler 1", "Filler 2", "Capper"]) {
    const asset = await withActor(s.h.pool, s.h.admin, async (tx) => {
      const location = await createRecord(tx, "location", {
        site_id: s.site.id,
        name,
      });
      return (
        await createRecord(tx, "asset", {
          site_id: s.site.id,
          location_id: location.id,
          name: `${name} pump`,
        })
      ).id as string;
    });
    // Started three weeks back: the sweep catches up and issues its order.
    const res = await s.h.app.request(`/api/sites/${s.site.id}/pms`, {
      method: "POST",
      headers: {
        ...s.h.bearer(planner.token),
        "content-type": "application/json",
      },
      body: JSON.stringify({
        asset_id: asset,
        title: `Inspect ${name}`,
        interval_days: 10,
        start_on: "2029-12-22",
        lead_days: 4,
      }),
    });
    assert.equal(res.status, 201, await res.clone().text());
    pms.push(((await res.json()) as { pm: { id: string } }).pm.id);
  }
  await runPmSweep(s.h.appPool, berlin(MON, "00:30"));
  const orders = (
    await s.h.pool.query<{ id: string }>(
      "SELECT id FROM work_order WHERE pm_id = ANY($1::uuid[]) ORDER BY id",
      [pms],
    )
  ).rows.map((r) => r.id);
  assert.equal(orders.length, 3, "the PM sweep made an order for each PM");
  const created = await s.h.pool.query<{ record_id: string; source: string }>(
    "SELECT record_id, source FROM hum_event WHERE kind = 'pm_work_order_created'",
  );
  assert.deepEqual(created.rows.map((r) => r.record_id).sort(), orders);
  assert.ok(created.rows.every((r) => r.source === "hum"));
  await s.dispatch(berlin(MON, "00:31"));
  assert.deepEqual(await s.rows("priya"), [], "no notice per order");

  await s.sweep(berlin(MON, "05:59"));
  assert.deepEqual(await s.summaries(), [], "not before 06:00 site time");
  assert.equal(await s.sweep(berlin(MON, "06:00")), 1);
  assert.deepEqual(
    (await s.summaries()).map((r) => ({ ...r, ids: r.ids.sort() })),
    [{ day: MON, ids: orders }],
  );
  assert.deepEqual(await s.dispatch(berlin(MON, "06:00")), [], "inbox only");

  for (const who of ["priya", "tomas", "ines"] as const) {
    const [row, ...rest] = await s.list(who);
    assert.equal(rest.length, 0, who);
    assert.ok(row);
    assert.equal(row.kind, "pm_work_orders_summary");
    assert.equal(row.record_table, "site");
    assert.equal(row.record_id, s.site.id);
    assert.equal(row.title, "PM work orders");
    assert.equal(row.code, null);
    assert.equal(row.actor, null, "from Hum");
    assert.equal(s.reads(row), "3 created today");
  }
  assert.deepEqual(await s.rows("dana"), [], "technicians aren't told");
  assert.deepEqual(await s.rows("faro"), [], "nor Planners at other sites");
});

test("06:00 site time: an order made after it waits for the next morning's, also on a day with none at 06:00; one committed late is neither lost nor counted twice", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const a = await s.pmOrder(berlin("2030-01-06", "23:10"));
  const b = await s.pmOrder(berlin(MON, "00:05"));

  assert.equal(await s.sweep(berlin(MON, "05:59")), 0);
  assert.equal(await s.sweep(berlin(MON, "06:00")), 1);
  // Made at 14:00: Tuesday's.
  const c = await s.pmOrder(berlin(MON, "14:00"));
  // Dated 05:59 but committed after the 06:00 summary was written.
  const late = await s.pmOrder(berlin(MON, "05:59"));
  assert.equal(await s.sweep(berlin(MON, "14:01")), 0);
  assert.equal(await s.sweep(berlin(MON, "23:59")), 0);
  assert.equal(await s.sweep(berlin(TUE, "06:01")), 1);
  assert.deepEqual(await s.summaries(), [
    { day: MON, ids: [a, b] },
    { day: TUE, ids: [late, c] },
  ]);

  // Wednesday: nothing at 06:00, so nothing is written; one made at 14:00
  // waits for Thursday.
  assert.equal(await s.sweep(berlin(WED, "06:00")), 0);
  const d = await s.pmOrder(berlin(WED, "14:00"));
  assert.equal(await s.sweep(berlin(WED, "14:01")), 0);
  assert.equal(await s.sweep(berlin(THU, "05:59")), 0);
  assert.equal(await s.sweep(berlin(THU, "06:00")), 1);
  assert.deepEqual((await s.summaries()).slice(2), [{ day: THU, ids: [d] }]);
});

test("once a day: sweeping again, after a restart and from two servers at once, still writes one summary and tells each Planner once", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  await s.pmOrder(berlin(MON, "00:05"));
  await s.pmOrder(berlin(MON, "00:06"));
  const fresh = () =>
    new pg.Pool({
      connectionString: (
        s.h.appPool as unknown as { options: { connectionString: string } }
      ).options.connectionString,
    });
  const restarted = fresh();
  const second = fresh();
  const at = berlin(MON, "06:01");
  const written = await Promise.all([
    s.sweep(at),
    s.sweep(at, restarted),
    s.sweep(at, second),
  ]);
  assert.equal(
    written.reduce((x, y) => x + y, 0),
    1,
  );
  await s.sweep(berlin(MON, "06:02"), restarted);
  await s.sweep(berlin(MON, "09:00"));
  assert.equal((await s.summaries()).length, 1);
  await s.dispatch(berlin(MON, "09:00"));
  await s.dispatch(berlin(MON, "09:01"));
  assert.equal((await s.rows("priya")).length, 1);
  await Promise.all([restarted.end(), second.end()]);
});

test("an order the Planner can't read when it is sent or shown is left out of the count; none readable means no notification", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const a = await s.pmOrder(berlin(MON, "00:05"));
  const b = await s.pmOrder(berlin(MON, "00:06"));
  const c = await s.pmOrder(berlin(MON, "00:07"));
  await s.sweep(berlin(MON, "06:00"));
  await s.remove([b]);
  await s.dispatch(berlin(MON, "06:00"));
  const [row] = await s.list("priya");
  assert.ok(row);
  assert.equal(s.reads(row), "2 created today");
  assert.equal(wakeText(row).title, "PM work orders");
  assert.equal(wakeText(row).body, "2 created today", "the push says it too");

  // Read again when shown: gone once none of its orders can be read.
  await s.remove([a]);
  assert.equal(
    s.reads((await s.list("priya"))[0] as NotificationView),
    "1 created today",
  );
  await s.remove([c]);
  assert.deepEqual(await s.list("priya"), []);

  // Tuesday's only order is gone before the summary is sent: no row.
  const d = await s.pmOrder(berlin(TUE, "00:05"));
  await s.sweep(berlin(TUE, "06:00"));
  await s.remove([d]);
  await s.dispatch(berlin(TUE, "06:00"));
  assert.equal((await s.rows("priya")).length, 1, "Monday's row only");
  assert.equal((await s.rows("tomas")).length, 1, "Monday's row only");
});

test("an import raises no PM event, and a day with nothing to report writes nothing", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  await s.pmOrder(berlin(MON, "00:05"), "import");
  const events = await s.h.pool.query(
    "SELECT 1 FROM hum_event WHERE kind LIKE 'pm_work_order%'",
  );
  assert.equal(events.rowCount, 0);
  assert.equal(await s.sweep(berlin(MON, "06:00")), 0);
  assert.equal(await s.sweep(berlin(MON, "12:00")), 0);
  await s.dispatch(berlin(MON, "12:00"));
  assert.deepEqual(await s.summaries(), []);
  assert.deepEqual(await s.rows("priya"), []);
});

/** A site mail service on the local SMTP stub, with the mailer and sender around it. */
async function mailOn(s: Setup, t: { after: (fn: () => unknown) => void }) {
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
  const send = async (at: Date) => {
    clock = at;
    await sender.dispatch();
  };
  const queued = async () =>
    (
      await s.h.pool.query<{ recipient_address: string }>(
        `SELECT recipient_address FROM mail_delivery
         WHERE event = 'pm_work_orders_summary' ORDER BY created_at, id`,
      )
    ).rows.map((r) => r.recipient_address);
  return { smtp, mailer, send, queued };
}

test("push and email only for Planners who turned them on; quiet hours hold the push while the inbox row stays", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const { smtp, mailer, send, queued } = await mailOn(s, t);
  await s.choose("tomas", {
    choices: { pm_work_orders_summary: { push: true, email: true } },
  });
  await s.choose("ines", {
    choices: { pm_work_orders_summary: { push: true } },
    quiet_from: "05:00",
    quiet_to: "07:00",
    quiet_time_zone: "Europe/Berlin",
  });
  await s.pmOrder(berlin(MON, "00:05"));
  await s.pmOrder(berlin(MON, "00:06"));
  await s.sweep(berlin(MON, "06:00"));
  assert.deepEqual(await s.dispatch(berlin(MON, "06:00"), mailer), ["tomas"]);
  for (const who of ["priya", "tomas", "ines"] as const)
    assert.equal((await s.rows(who)).length, 1, who);
  assert.equal((await s.rows("priya"))[0]?.push_held_at, null, "never pushes");
  assert.notEqual((await s.rows("ines"))[0]?.push_held_at, null, "held");
  assert.deepEqual(await queued(), ["tomas.berg@example.test"]);

  await send(berlin(MON, "06:01"));
  assert.equal(smtp.messages.length, 1);
  const mail = readMessage(smtp.messages[0]?.raw ?? "");
  assert.equal(mail.subject, "PM work orders · 2 created today");
  assert.match(mail.text, /2 created today/);
});

test("an outside agent in the Planner role never gets the summary; its Planners do", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const admin = await s.h.signIn(s.h.admin);
  const res = await s.h.app.request("/api/agents", {
    method: "POST",
    headers: {
      ...s.h.bearer(admin.token),
      "content-type": "application/json",
    },
    body: JSON.stringify({
      name: "Planner Bot",
      acts_for_id: null,
      sites: [{ site_id: s.site.id, roles: ["Planner"] }],
      company_role: null,
    }),
  });
  assert.equal(res.status, 201, await res.clone().text());
  await s.pmOrder(berlin(MON, "00:05"));
  assert.equal(await s.sweep(berlin(MON, "06:00")), 1);
  await s.dispatch(berlin(MON, "06:00"));
  const told = await s.h.pool.query<{ person_id: string }>(
    "SELECT person_id FROM notification WHERE kind = 'pm_work_orders_summary'",
  );
  assert.deepEqual(
    told.rows.map((r) => r.person_id).sort(),
    [s.id("priya"), s.id("tomas"), s.id("ines")].sort(),
  );
});
