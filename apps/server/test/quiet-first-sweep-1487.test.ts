import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { before, test } from "node:test";
import { type ActorTx, createRecord, updateRecord, withActor } from "@hum/db";
import { addDays, localClock, type Role } from "@hum/session";
import type { Pool } from "pg";
import { createAgentProposalsService } from "../src/agent-proposals.ts";
import { sweepGuests } from "../src/auth.ts";
import { createBacklogService } from "../src/backlog.ts";
import { sweepDueWork } from "../src/due-work.ts";
import { emitEvent } from "../src/events.ts";
import { createMailDispatcher } from "../src/mail-dispatch.ts";
import { createMailSetup } from "../src/mail-setup.ts";
import { createMetersService, recordMeterReading } from "../src/meters.ts";
import { createNotificationsService } from "../src/notification-inbox.ts";
import {
  createNotificationMailer,
  mayEmail,
} from "../src/notification-mail.ts";
import { dispatchEvents } from "../src/notifications.ts";
import { hashPassword } from "../src/passwords.ts";
import { createPmComplianceService } from "../src/pm-compliance.ts";
import { sweepIntervalProposals } from "../src/pm-interval-look.ts";
import { sweepPmSummaries } from "../src/pm-summary.ts";
import { createPmsService, runPmSweep } from "../src/pms.ts";
import { createPushService } from "../src/push.ts";
import { createReportExports } from "../src/report-exports.ts";
import { createReportRuns } from "../src/report-runs.ts";
import { createReportSchedules } from "../src/report-schedules.ts";
import { loadRestore } from "../src/restore-load.ts";
import { checkRestore } from "../src/restore-reader.ts";
import { sweepStockAlerts } from "../src/stock-replenishment.ts";
import { createSyncService } from "../src/sync.ts";
import { createTimeSheetExports } from "../src/time-sheet-exports.ts";
import { restoreDatabase } from "./restore-db.ts";
import {
  before0200,
  editArchive,
  exported,
  fixture,
  limits,
  readArchive,
  server,
} from "./restore-fixture.ts";
import {
  noCloseOutRequired,
  noonZone,
  type SyncHarness,
} from "./sync-harness.ts";

// A restore tells nobody about what was already so when it ran (#1487, Event
// rules 5). The sweeps, dispatch and mail are the server's own; only the
// relay and SMTP are recorders. It is about noon at Tinmill, whose mail has no
// password and so stays on, and 17:00 at Quarrybank, whose mail has one.
const secretKey = Buffer.alloc(32, 5);
const publicUrl = "https://hum.example.test";
const HOUR = 60 * 60 * 1000;
const start = new Date();
const later = (hours: number) => new Date(Date.now() + hours * HOUR);
const tinmillZone = noonZone(start);
const quarryZone = noonZone(new Date(start.getTime() - 5 * HOUR));
const today = localClock(start, tinmillZone).day;
const quarryToday = localClock(start, quarryZone).day;

const PEOPLE = {
  runa: "Runa Holt",
  timo: "Timo Varga",
  nils: "Nils Aker",
  pia: "Pia Storm",
  sefa: "Sefa Lind",
  oda: "Oda Brandt",
  juno: "Juno Falk",
} as const;
type Who = keyof typeof PEOPLE;

const ids = {} as Record<
  | Who
  | "tinmill"
  | "quarry"
  | "place"
  | "quarryPlace"
  | "asset"
  | "longShift"
  | "lateShift"
  | "longCrew"
  | "low"
  | "lowPart"
  | "enough"
  | "meter"
  | "flagged",
  string
>;
const pms = {} as Record<"due" | "tomorrow" | "metered", string>;
let dir = "";
let path = "";
let admin = "";

const order = async (
  tx: ActorTx,
  title: string,
  lead: string,
  day: string,
  { site = ids.tinmill, place = ids.place, shift = ids.longShift } = {},
) => {
  const made = await createRecord(tx, "work_order", {
    site_id: site,
    location_id: place,
    title,
    work_type: "corrective",
    urgency: "normal",
    priority: 3,
    target_from: start,
    finish_by: start,
  });
  await updateRecord(tx, "work_order", made.id, {
    lead_id: lead,
    scheduled_day: day,
    scheduled_shift_id: shift,
  });
  return made.id as string;
};

/** A site where Hum stopped with work still to tell people about, then was exported. */
async function seed(pool: Pool, by: string, h: SyncHarness) {
  for (const [who, name] of Object.entries(PEOPLE))
    ids[who as Who] = await h.person(name);
  const technicians = [ids.runa, ids.timo, ids.nils, ids.pia, ids.juno];
  ids.tinmill = (
    await h.createSite("Tinmill East", technicians, ["Technician"], tinmillZone)
  ).id;
  ids.quarry = (
    await h.createSite("Quarrybank", [ids.sefa], ["Technician"], quarryZone)
  ).id;
  await noCloseOutRequired(pool, ids.tinmill);
  for (const [site, username] of [
    [ids.tinmill, undefined],
    [ids.quarry, "mill"],
  ] as const) {
    const saved = await createMailSetup({
      pool,
      secretKey,
      sendTest: async () => null,
    }).save(by, site, {
      host: "relay.example.test",
      port: 25,
      security: "none",
      from_name: "Hum",
      from_address: "hum@example.test",
      ...(username && { username, password: "invented", security: "starttls" }),
    });
    assert.ok(
      "status" in saved && saved.status === "on",
      JSON.stringify(saved),
    );
  }
  await withActor(pool, by, async (tx) => {
    const { rows } = await tx.client.query(
      "SELECT organisation_id FROM site WHERE id=$1",
      [ids.tinmill],
    );
    const { organisation_id } = rows[0];
    await createRecord(tx, "site_member", {
      site_id: ids.tinmill,
      person_id: ids.oda,
      roles: ["Planner", "Storekeeper"] satisfies Role[],
    });
    const wanted = Object.fromEntries(
      [
        "work_due",
        "work_assigned",
        "work_parts_short",
        "pm_work_orders_summary",
        "stock_below_minimum",
      ].map((kind) => [kind, { email: true, push: true }]),
    );
    for (const who of Object.keys(PEOPLE) as Who[])
      await createRecord(tx, "person_notification_setting", {
        organisation_id,
        person_id: ids[who],
        choices: wanted,
      });
    const shift = (site_id: string, name: string, from: string, to: string) =>
      createRecord(tx, "site_shift", {
        site_id,
        name,
        start_time: from,
        end_time: to,
        rotation_kind: "weekly",
        days_of_week: [1, 2, 3, 4, 5, 6, 7],
        effective_on: "2026-01-01",
      });
    const crew = (site_id: string, name: string, on: string, who: string[]) =>
      createRecord(tx, "site_crew", {
        site_id,
        name,
        shift_id: on,
        member_ids: JSON.stringify(who),
      });
    const place = async (site_id: string) =>
      (await createRecord(tx, "location", { site_id, name: "Line 3" })).id;
    ids.place = await place(ids.tinmill);
    ids.quarryPlace = await place(ids.quarry);
    ids.longShift = (await shift(ids.tinmill, "Long", "11:00", "08:00"))
      .id as string;
    const early = await shift(ids.tinmill, "Early", "06:00", "10:00");
    ids.lateShift = (await shift(ids.quarry, "Late", "16:00", "20:00"))
      .id as string;
    const onNow = await crew(ids.tinmill, "Long crew", ids.longShift, [
      ids.runa,
      ids.nils,
      ids.pia,
    ]);
    await crew(ids.tinmill, "Early crew", early.id, [ids.timo]);
    for (const [name, from, to] of [
      ["Midnight to noon", "00:00", "12:00"],
      ["Noon to midnight", "12:00", "00:00"],
    ] as const) {
      const half = await shift(ids.tinmill, name, from, to);
      await crew(ids.tinmill, name, half.id, [ids.juno]);
    }
    await order(tx, "Told as due today", ids.nils, today);
    ids.asset = (
      await createRecord(tx, "asset", {
        site_id: ids.tinmill,
        location_id: ids.place,
        name: "Mixer pump",
      })
    ).id;

    const room = await createRecord(tx, "storeroom", {
      site_id: ids.tinmill,
      name: "Seal store",
    });
    const bin = await createRecord(tx, "storeroom_bin", {
      site_id: ids.tinmill,
      storeroom_id: room.id,
      name: "Rack 1",
    });
    const stock = async (name: string, on_hand: number) => {
      const part = await createRecord(tx, "part", {
        organisation_id,
        site_id: ids.tinmill,
        name,
        stock_unit: "each",
      });
      const placed = await createRecord(tx, "part_bin", {
        site_id: ids.tinmill,
        storeroom_id: room.id,
        bin_id: bin.id,
        part_id: part.id,
        on_hand,
        reserved: 0,
        on_order: 0,
      });
      await createRecord(tx, "part_stock_target", {
        site_id: ids.tinmill,
        part_id: part.id,
        storeroom_id: room.id,
        minimum: 5,
        maximum: 10,
      });
      return { part: part.id as string, bin: placed.id as string };
    };
    const low = await stock("Lip seal", 2);
    ids.low = low.bin;
    ids.enough = (await stock("Drive belt", 6)).bin;

    ids.lowPart = low.part;
    ids.longCrew = onNow.id;
  });

  // Hum's last sweep before it stopped; the rest of the seed came after it.
  assert.equal(await sweepDueWork(pool, new Date()), 1);
  await dispatchEvents(pool);
  const db = await pool.connect();
  try {
    await db.query("BEGIN; SET LOCAL session_replication_role=replica");
    await db.query(
      "UPDATE hum_event SET created_at=created_at-interval '2 days' WHERE kind='work_due_sweep'",
    );
    await db.query(
      `WITH r AS (INSERT INTO report(site_id,person_id,name,definition)
         VALUES($1,$2,'Daily','{}') RETURNING id, site_id, person_id),
       s AS (INSERT INTO report_schedule(site_id,report_id,sender_id,cadence,run_time,recipient_ids,ai_summary,next_run_at)
         SELECT site_id,id,person_id,'{}','08:00',ARRAY[person_id],false,now()-interval '1 hour' FROM r),
       run AS (INSERT INTO report_run(site_id,person_id,name,definition,charts_total,state)
         VALUES($1,$2,'Daily','{}',1,'running') RETURNING id)
       INSERT INTO report_export(site_id,person_id,run_id,format,handoff,charts,record_count,state)
       SELECT $1,$2,id,'pdf','download',ARRAY[gen_random_uuid()],0,'preparing' FROM run`,
      [ids.tinmill, ids.oda],
    );
    await db.query("COMMIT");
  } finally {
    db.release(true);
  }

  const threeDaysAgo = () => Date.now() - 72 * HOUR;
  const planned = createPmsService(pool, threeDaysAgo);
  const pm = async (title: string, fields: object) => {
    const saved = await planned.save(ids.oda, ids.tinmill, null, {
      asset_id: ids.asset,
      title,
      mode: "fixed",
      ...fields,
    });
    assert.ok("pm" in saved, JSON.stringify(saved));
    return saved.pm.id;
  };
  pms.due = await pm("Grease the mixer", {
    interval_days: 30,
    lead_days: 0,
    start_on: addDays(today, -31),
    default_crew_id: ids.longCrew,
    parts: [{ part_id: ids.lowPart, quantity: 9 }],
  });
  pms.tomorrow = await pm("Check the coupling", {
    interval_days: 30,
    lead_days: 0,
    start_on: addDays(today, -29),
  });
  const meters = createMetersService(pool, threeDaysAgo);
  const meter = await meters.save(by, ids.tinmill, ids.asset, true, {
    name: "Run hours",
    kind: "hours",
    unit: "hr",
  });
  assert.ok("meter" in meter && meter.meter, JSON.stringify(meter));
  ids.meter = meter.meter.id;
  const read = async (value: number, at: Date) => {
    const saved = await withActor(pool, ids.runa, (tx) =>
      recordMeterReading(tx, ids.tinmill, {
        kind: "record",
        id: randomUUID(),
        meter_id: ids.meter,
        work_order_id: null,
        value,
        source: "typed",
        recorded_at: at,
      }),
    );
    assert.ok("id" in saved && saved.id, JSON.stringify(saved));
    return saved.id;
  };
  await read(1000, new Date(threeDaysAgo()));
  pms.metered = await pm("Change the oil", {
    meter_id: ids.meter,
    meter_interval: 500,
    start_reading: 1000,
  });
  // More hours than three days hold, so it waits for a person to confirm it.
  ids.flagged = await read(1600, new Date());
  await withActor(pool, by, async (tx) => {
    await tx.client.query(
      `INSERT INTO meter_reading(id,site_id,meter_id,value,source,recorded_at,held)
       VALUES (gen_random_uuid(),$1,$2,1700,'typed',now(),true)`,
      [ids.tinmill, ids.meter],
    );

    await order(tx, "Untold, due today", ids.runa, today);
    await order(tx, "Untold, overdue", ids.runa, addDays(today, -3));
    await order(tx, "Due tomorrow", ids.runa, addDays(today, 1));
    await order(tx, "Moves to another lead", ids.runa, today);
    await order(tx, "Moves to another day", ids.runa, addDays(today, -1));
    const done = await order(tx, "Reopened", ids.runa, addDays(today, -1));
    for (const status of ["planned", "scheduled", "in_progress", "complete"])
      await updateRecord(tx, "work_order", done, { status });
    await order(tx, "Round the clock", ids.juno, addDays(today, -1));
    await order(tx, "Early crew, due today", ids.timo, today);
    await order(tx, "Early crew, overdue", ids.timo, addDays(today, -2));
    await order(tx, "Quarry, due today", ids.sefa, quarryToday, {
      site: ids.quarry,
      place: ids.quarryPlace,
      shift: ids.lateShift,
    });
    // A PM work order from yesterday that no summary has named.
    const made = await order(tx, "Made yesterday", ids.pia, addDays(today, 9));
    await tx.client.query("SELECT set_config('hum.source', 'hum', true)");
    await emitEvent(tx, {
      kind: "pm_work_order_created",
      siteId: ids.tinmill,
      recordId: made,
      at: later(-24),
    });
  });
}
/** Everything index.ts starts on a timer that can tell someone, once each, and what it told. */
async function sweeps(pool: Pool, now = new Date()) {
  const never = async (): Promise<never> => {
    throw new Error("unexpected send");
  };
  const gateway = { ready: async () => true, send: never };
  const clock = () => now.getTime();
  const mail = { secretKey, publicUrl };
  const before = await pool.query(
    "SELECT (SELECT array_agg(id) FROM hum_event) AS events, (SELECT array_agg(id) FROM notification_item) AS items",
  );
  const runs = createReportRuns({
    pool,
    backlog: createBacklogService({ pool, gateway }),
    pmCompliance: createPmComplianceService({ pool }),
    now: clock,
  });
  const schedules = createReportSchedules({
    pool,
    live: runs.live,
    mail,
    now: clock,
  });
  await createTimeSheetExports({ pool }).sweep();
  await runs.sweep();
  await createReportExports({ pool, fonts: never }).sweep();
  await schedules.sweep();
  await createSyncService({ pool }).finalizeDue();
  await createAgentProposalsService({ pool }).finalizeDue();
  await sweepGuests(pool);
  await runPmSweep(pool, now);
  await sweepDueWork(pool, now);
  await sweepStockAlerts(pool);
  await sweepPmSummaries(pool, now);
  await sweepIntervalProposals(pool, gateway, now);

  const pushed: string[] = [];
  const push = createPushService({
    pool,
    notifications: createNotificationsService({ pool }),
    now: () => now,
    relay: {
      async send({ token }) {
        pushed.push(token);
        return true;
      },
    },
  });
  await dispatchEvents(pool, {
    now: () => now,
    mailer: createNotificationMailer(mail),
    enqueuePush: push.enqueue,
  });
  await push.dispatchReady();
  const { rows: queued } = await pool.query<{ event: string }>(
    "SELECT d.event FROM mail_queue q JOIN mail_delivery d ON d.id=q.delivery_id WHERE q.next_attempt_at IS NOT NULL ORDER BY 1",
  );
  const mailed: string[] = [];
  await createMailDispatcher({
    pool,
    secretKey,
    maySend: mayEmail,
    compose: schedules.compose,
    async send({ recipient }) {
      mailed.push(recipient);
      return null;
    },
  }).dispatch();
  const { events, items } = before.rows[0];
  const { rows: told } = await pool.query<{ line: string }>(
    `SELECT concat_ws(' · ', p.name, e.kind, coalesce(w.title, e.payload->>'day', pt.name)) AS line
     FROM notification_item i JOIN hum_event e ON e.id=i.event_id JOIN person p ON p.id=i.person_id
     LEFT JOIN work_order w ON w.id=e.record_id
     LEFT JOIN part_stock_alert a ON a.id=e.record_id
     LEFT JOIN part_stock_target t ON t.id=a.target_id LEFT JOIN part pt ON pt.id=t.part_id
     WHERE i.id <> ALL($1::uuid[]) ORDER BY 1`,
    [items ?? []],
  );
  const { rows: written } = await pool.query<{ kind: string }>(
    "SELECT kind FROM hum_event WHERE id <> ALL($1::uuid[]) AND kind <> 'work_due_sweep' ORDER BY kind",
    [events ?? []],
  );
  return {
    events: written.map((e) => e.kind),
    inbox: told.map((r) => r.line),
    queued: queued.map((r) => r.event),
    mailed: mailed.sort(),
    pushed: pushed.sort(),
  };
}
const nothing = { events: [], inbox: [], queued: [], mailed: [], pushed: [] };

async function restored(t: { after(fn: () => unknown): void }, from = path) {
  const h = await restoreDatabase();
  const client = await h.owner.connect();
  t.after(async () => {
    client.release();
    await h.close();
  });
  const check = await checkRestore(from, server, limits);
  assert.ok(check.ok, JSON.stringify(check));
  const result = await loadRestore({
    client,
    check,
    restoreId: randomUUID(),
    admin: {
      personId: admin,
      passwordHash: await hashPassword("Glintmill red pin 2026!"),
    },
  });
  assert.ok(result.ok, JSON.stringify(result));
  // No package holds a phone's push token; these are people who sign in again.
  for (const who of Object.keys(PEOPLE) as Who[])
    await withActor(h.app, admin, (tx) =>
      tx.client.query(
        `WITH s AS (INSERT INTO auth_session(organisation_id,person_id,device_id,client,token_hash)
         SELECT organisation_id,id,$2::text,'phone',encode(sha256(convert_to($2::text,'UTF8')),'hex') FROM person WHERE id=$1
         RETURNING id,organisation_id,person_id)
       INSERT INTO push_device(organisation_id,person_id,auth_session_id,platform,token)
       SELECT organisation_id,person_id,id,'ios',$2::text FROM s`,
        [ids[who], `${who}-synthetic-phone`],
      ),
    );
  return h;
}

const orderCalled = async (pool: Pool, title: string) =>
  (
    await pool.query<{ id: string }>(
      "SELECT id FROM work_order WHERE title=$1",
      [title],
    )
  ).rows[0]?.id as string;

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "hum-quiet-sweep-"));
  path = join(dir, "export.zip");
  admin = await fixture(path, (pool, by, _site, _local, h) =>
    seed(pool, by, h),
  );
});

test("the first sweeps tell nobody what was already so at the restore", async (t) => {
  const { app } = await restored(t);
  const { rows: kept } = await app.query(
    "SELECT site_id, deleted_at IS NULL AS live FROM site_mail_setting WHERE site_id=ANY($1::uuid[]) ORDER BY live",
    [[ids.tinmill, ids.quarry]],
  );
  assert.deepEqual(kept, [
    { site_id: ids.quarry, live: false },
    { site_id: ids.tinmill, live: true },
  ]);
  for (const hours of [0, 0, 1 / 60, 2, 10])
    assert.deepEqual(
      await sweeps(app, later(hours)),
      nothing,
      `after ${hours} h`,
    );
  const { rows: made } = await app.query(
    "SELECT pm_id, status FROM work_order WHERE pm_id=ANY($1::uuid[])",
    [Object.values(pms)],
  );
  assert.deepEqual(
    made.map((r) => r.pm_id),
    [pms.due],
    "the PM already due has its work order",
  );
  const { rows: alerts } = await app.query(
    "SELECT resolved_at FROM part_stock_alert",
  );
  assert.deepEqual(
    alerts,
    [{ resolved_at: null }],
    "the low stock is on record",
  );
});

test("work turning overdue inside that shift stays quiet, and tomorrow's work is told", async (t) => {
  const { app } = await restored(t);
  assert.deepEqual(await sweeps(app), nothing);
  // 02:00 at Tinmill, still on the shift the restore fell in. A crew that
  // never goes off shift is told anew each day, as before a restore.
  const night = await sweeps(app, later(14));
  assert.deepEqual(night.inbox, [
    "Juno Falk · work_due · Round the clock",
    "Runa Holt · work_due · Due tomorrow",
  ]);
});

test("real changes after the restore, in the same shift, still tell people", async (t) => {
  const { app } = await restored(t);
  assert.deepEqual(await sweeps(app), nothing);
  await withActor(app, admin, async (tx) => {
    const made = await order(tx, "New today", ids.runa, today);
    await emitEvent(tx, {
      kind: "work_assigned",
      siteId: ids.tinmill,
      recordId: made,
      payload: { person_ids: [ids.runa] },
    });
    await updateRecord(
      tx,
      "work_order",
      await orderCalled(app, "Moves to another lead"),
      { lead_id: ids.pia },
    );
    await updateRecord(
      tx,
      "work_order",
      await orderCalled(app, "Moves to another day"),
      { scheduled_day: today },
    );
    // Not a new lead or day.
    await updateRecord(
      tx,
      "work_order",
      await orderCalled(app, "Untold, overdue"),
      { estimated_hours: 2 },
    );
    await updateRecord(tx, "part_bin", ids.enough, { on_hand: 4 });
    await tx.client.query("SELECT set_config('hum.reason', 'Leaks', true)");
    await updateRecord(tx, "work_order", await orderCalled(app, "Reopened"), {
      status: "in_progress",
    });
  });
  const told = await sweeps(app);
  assert.deepEqual(told.inbox, [
    "Oda Brandt · stock_below_minimum · Drive belt",
    "Pia Storm · work_due · Moves to another lead",
    "Runa Holt · work_assigned · New today",
    "Runa Holt · work_due · Moves to another day",
    "Runa Holt · work_due · New today",
    "Runa Holt · work_due · Reopened",
  ]);
  assert.deepEqual(told.queued, ["stock_below_minimum", "work_assigned"]);
  assert.deepEqual(told.mailed, [
    "oda.brandt@example.test",
    "runa.holt@example.test",
  ]);
  assert.deepEqual(told.pushed, [
    "oda-synthetic-phone",
    "runa-synthetic-phone",
  ]);
  assert.deepEqual(await sweeps(app), nothing);
});

test("stock that recovers and falls again is told, also a part low at the restore", async (t) => {
  const { app } = await restored(t);
  // Used before the first sweep: it was already below its minimum.
  await withActor(app, admin, (tx) =>
    updateRecord(tx, "part_bin", ids.low, { on_hand: 1 }),
  );
  assert.deepEqual(await sweeps(app), nothing);
  await withActor(app, admin, (tx) =>
    updateRecord(tx, "part_bin", ids.low, { on_hand: 40 }),
  );
  assert.deepEqual(await sweeps(app), nothing);
  await withActor(app, admin, (tx) =>
    updateRecord(tx, "part_bin", ids.low, { on_hand: 3 }),
  );
  assert.deepEqual((await sweeps(app)).inbox, [
    "Oda Brandt · stock_below_minimum · Lip seal",
  ]);
});

test("the next shift, the next PM and a confirmed reading tell people as usual", async (t) => {
  const { app } = await restored(t);
  assert.deepEqual(await sweeps(app), nothing);
  const confirmed = await createMetersService(app).decide(
    ids.oda,
    ids.tinmill,
    ids.meter,
    { kind: "confirm", reading_id: ids.flagged },
  );
  assert.ok(!("error" in confirmed), JSON.stringify(confirmed));
  // Tomorrow, 12:00 at Tinmill: the long shift has started again.
  const next = await sweeps(app, later(24));
  const lines = (prefix: string) =>
    next.inbox.filter((line) => line.startsWith(prefix));
  assert.deepEqual(lines("Runa Holt"), [
    "Runa Holt · work_due · Due tomorrow",
    "Runa Holt · work_due · Moves to another day",
    "Runa Holt · work_due · Moves to another lead",
    "Runa Holt · work_due · Untold, due today",
    "Runa Holt · work_due · Untold, overdue",
  ]);
  assert.deepEqual(lines("Timo Varga"), [
    "Timo Varga · work_due · Early crew, due today",
    "Timo Varga · work_due · Early crew, overdue",
  ]);
  assert.ok(next.pushed.includes("runa-synthetic-phone"));
  assert.ok(next.mailed.includes("runa.holt@example.test"));
  assert.deepEqual(lines("Oda Brandt"), [
    `Oda Brandt · pm_work_orders_summary · ${addDays(today, 1)}`,
  ]);
  const { rows: summed } = await app.query(
    `SELECT w.pm_id FROM hum_event e
     CROSS JOIN LATERAL jsonb_array_elements_text(e.payload->'work_order_ids') named
     JOIN work_order w ON w.id=named::uuid WHERE e.kind='pm_work_orders_summary'`,
  );
  assert.deepEqual(
    summed.map((r) => r.pm_id).sort(),
    [pms.metered, pms.tomorrow].sort(),
    "the summary leaves out the backlog's order",
  );
});

test("a package from before 0200, and a second restore, are as quiet", async (t) => {
  const older = await editArchive(await readArchive(path), dir, (m, files) => {
    before0200(m, files);
    m.hum.migrations = m.hum.migrations.filter((n) => !n.startsWith("0200"));
  });
  const first = await restored(t, older);
  // Work given out after the first restore, exported before anyone was told.
  await withActor(first.app, admin, (tx) =>
    order(tx, "Between restores", ids.runa, today),
  );
  const again = join(dir, "again.zip");
  await exported(first.app, admin, again);
  assert.deepEqual((await sweeps(first.app)).inbox, [
    "Runa Holt · work_due · Between restores",
  ]);
  const second = await restored(t, again);
  assert.deepEqual(await sweeps(second.app), nothing);
  assert.deepEqual(await sweeps(second.app, later(2)), nothing);
});
