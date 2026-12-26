import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { before, type TestContext, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { createRecord, updateRecord, withActor } from "@hum/db";
import { addDays, localClock, type Role } from "@hum/session";
import pg, { type Pool } from "pg";
import { createMailSetup } from "../src/mail-setup.ts";
import { createNotificationsService } from "../src/notification-inbox.ts";
import { createNotificationMailer } from "../src/notification-mail.ts";
import { dispatchEvents } from "../src/notifications.ts";
import { postLiveBinCount } from "../src/part-count-posting.ts";
import { createPartMovementsService } from "../src/part-movements.ts";
import { createPartsService } from "../src/parts.ts";
import { hashPassword } from "../src/passwords.ts";
import { createPmsService, runPmSweep } from "../src/pms.ts";
import {
  createPurchasingService,
  signedInPurchasing,
} from "../src/purchasing.ts";
import { createPushService } from "../src/push.ts";
import { loadRestore } from "../src/restore-load.ts";
import { checkRestore } from "../src/restore-reader.ts";
import { createShortagesService } from "../src/shortages.ts";
import { sweepStockAlerts } from "../src/stock-replenishment.ts";
import { createWorkOrdersService } from "../src/work-orders.ts";
import { restoreDatabase } from "./restore-db.ts";
import { exported, fixture, limits, server } from "./restore-fixture.ts";
import {
  noonZone,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// The work order of a PM already due at the restore is made quietly (#1487).
// The stock it takes below a minimum is recorded and tells nobody, and what
// anyone else takes below it tells the storekeeper once (Event rules 5).
const secretKey = Buffer.alloc(32, 5);
const HOUR = 60 * 60 * 1000;
const start = new Date();
const zone = noonZone(start);
const today = localClock(start, zone).day;
const later = (hours: number) => new Date(Date.now() + hours * HOUR);

type Counts = Record<
  "open" | "resolved" | "audited" | "events" | "items" | "mail" | "push",
  number
>;
const none: Counts = {
  open: 0,
  resolved: 0,
  audited: 0,
  events: 0,
  items: 0,
  mail: 0,
  push: 0,
};
const silent: Counts = { ...none, open: 1, audited: 1 };
const once: Counts = { ...silent, events: 1, items: 1, mail: 1, push: 1 };
/** The quiet alert, resolved, and then one more. */
const silentThenOnce: Counts = { ...once, resolved: 1, audited: 3 };

type Step = (by: People, part: string) => Promise<unknown>;
interface Case {
  /** On hand in each bin. Every minimum is 5 and every maximum 10. */
  bins: number[];
  /** What each PM due before the restore needs, and one due the day after it. */
  due?: number[];
  tomorrow?: number;
  /** Changes people make before the quiet orders, after them, and after each stock sweep. */
  before?: Step;
  after?: Step;
  seen?: Step;
  again?: Step;
  want: Counts;
}

/** Each case is a part of its own, named for what happens to it. */
const CASES: Record<string, Case> = {
  "Quiet order": { bins: [8], due: [4], want: silent },
  "Quiet order, then used further": {
    bins: [8],
    due: [4],
    after: (by, part) => by.issue(part, 1),
    seen: (by, part) => by.issue(part, 1),
    want: silent,
  },
  "Two quiet orders": { bins: [8], due: [2, 2], want: silent },
  "Quiet order over two bins": { bins: [5, 4], due: [6], want: silent },
  "Quiet order, then moved between bins": {
    bins: [5, 4],
    due: [6],
    after: (by, part) => by.move(part, 3),
    seen: (by, part) => by.move(part, -3),
    want: silent,
  },
  "Quiet order leaves enough": { bins: [9], due: [2], want: none },
  "Quiet order, then refilled": {
    bins: [8],
    due: [4],
    after: (by, part) => by.count(part, 20),
    want: { ...none, resolved: 1, audited: 2 },
  },
  // A cancelled work order keeps its reservation, so the part stays short.
  "Quiet order cancelled": {
    bins: [8],
    due: [4],
    after: (by, part) => by.cancelOrder(part),
    want: silent,
  },
  "Low at the restore": { bins: [2], due: [1], want: silent },
  "Low at the restore, refilled, then a quiet order": {
    bins: [2],
    due: [4],
    before: (by, part) => by.count(part, 8),
    want: silent,
  },
  "Low at the restore, refilled, then issued": {
    bins: [2],
    before: (by, part) => by.count(part, 20),
    after: (by, part) => by.issue(part, 18),
    want: once,
  },
  "Low at the restore, then used further": {
    bins: [2],
    seen: (by, part) => by.issue(part, 1),
    want: silent,
  },
  "Low at the restore, then moved between bins": {
    bins: [2, 2],
    seen: (by, part) => by.move(part, 1),
    want: silent,
  },
  "Low at the restore, refilled and issued between sweeps": {
    bins: [2],
    seen: async (by, part) => {
      await by.count(part, 20);
      await by.issue(part, 18);
    },
    want: silentThenOnce,
  },
  "Low at the restore, refilled and reserved between sweeps": {
    bins: [2],
    seen: async (by, part) => {
      await by.count(part, 20);
      await by.reserve(part, 16);
    },
    want: silentThenOnce,
  },
  "Low at the restore, refilled and counted down between sweeps": {
    bins: [2],
    seen: async (by, part) => {
      await by.count(part, 20);
      await by.count(part, 3);
    },
    want: silentThenOnce,
  },
  "Low at the restore, told between sweeps, then used further": {
    bins: [2],
    seen: async (by, part) => {
      await by.count(part, 20);
      await by.issue(part, 16);
    },
    again: (by, part) => by.issue(part, 1),
    want: silentThenOnce,
  },
  "Low at the restore, refilled, issued, then a quiet order": {
    bins: [2],
    due: [1],
    before: async (by, part) => {
      await by.count(part, 20);
      await by.issue(part, 16);
    },
    want: once,
  },
  "Reserved, then a quiet order": {
    bins: [8],
    due: [4],
    before: (by, part) => by.reserve(part, 4),
    want: once,
  },
  "Issued, then a quiet order": {
    bins: [8],
    due: [4],
    before: (by, part) => by.issue(part, 4),
    want: once,
  },
  "Quiet order, then reserved": {
    bins: [9],
    due: [2],
    after: (by, part) => by.reserve(part, 3),
    want: once,
  },
  "Quiet order, then reserved after a sweep": {
    bins: [9],
    due: [2],
    seen: (by, part) => by.reserve(part, 3),
    want: once,
  },
  "Quiet order, then issued": {
    bins: [9],
    due: [2],
    after: (by, part) => by.issue(part, 3),
    want: once,
  },
  "Quiet order, then issued after a sweep": {
    bins: [9],
    due: [2],
    seen: (by, part) => by.issue(part, 3),
    want: once,
  },
  "Quiet order, then counted": {
    bins: [9],
    due: [2],
    after: (by, part) => by.count(part, 6),
    want: once,
  },
  "Quiet order, then counted after a sweep": {
    bins: [9],
    due: [2],
    seen: (by, part) => by.count(part, 6),
    want: once,
  },
  "Quiet order, then a higher minimum": {
    bins: [9],
    due: [2],
    after: (by, part) => by.setMinimum(part, 8),
    want: once,
  },
  "Refilled and issued before a sweep": {
    bins: [8],
    due: [4],
    after: async (by, part) => {
      await by.count(part, 20);
      await by.issue(part, 13);
    },
    want: silentThenOnce,
  },
  "Refilled and issued between sweeps": {
    bins: [8],
    due: [4],
    seen: async (by, part) => {
      await by.count(part, 20);
      await by.issue(part, 13);
    },
    want: silentThenOnce,
  },
  "Refilled, seen, then issued": {
    bins: [8],
    due: [4],
    seen: (by, part) => by.count(part, 20),
    again: (by, part) => by.issue(part, 13),
    want: silentThenOnce,
  },
  "Cancelled, refilled and reserved before a sweep": {
    bins: [8],
    due: [4],
    after: async (by, part) => {
      await by.cancelOrder(part);
      await by.count(part, 12);
      await by.reserve(part, 4);
    },
    want: silentThenOnce,
  },
  "Cancelled, refilled, seen, then reserved": {
    bins: [8],
    due: [4],
    after: async (by, part) => {
      await by.cancelOrder(part);
      await by.count(part, 12);
    },
    seen: (by, part) => by.reserve(part, 4),
    want: silentThenOnce,
  },
  "PM due after the restore": { bins: [8], tomorrow: 4, want: none },
};
const PLAIN = "Quiet order";
const NEXT_DAY = "PM due after the restore";

interface Site {
  site: string;
  /** Planner and Storekeeper, so also the one who is told. */
  oda: string;
  place: string;
  room: string;
  part: Record<string, string>;
  bins: Record<string, string[]>;
}

async function seed(
  pool: Pool,
  by: string,
  h: SyncHarness,
  cases: Record<string, Pick<Case, "bins" | "due" | "tomorrow">> = CASES,
): Promise<Site> {
  const oda = await h.person("Oda Brandt");
  const { id: site } = await h.createSite(
    "Tinmill East",
    [oda],
    ["Planner", "Storekeeper"] satisfies Role[],
    zone,
  );
  const mail = await createMailSetup({
    pool,
    secretKey,
    sendTest: async () => null,
  }).save(by, site, {
    host: "relay.example.test",
    port: 25,
    security: "none",
    from_name: "Hum",
    from_address: "hum@example.test",
  });
  assert.ok("status" in mail && mail.status === "on", JSON.stringify(mail));
  const part: Site["part"] = {};
  const bins: Site["bins"] = {};
  const { place, asset, room } = await withActor(pool, by, async (tx) => {
    const { rows } = await tx.client.query(
      "SELECT organisation_id FROM site WHERE id=$1",
      [site],
    );
    const { organisation_id } = rows[0];
    await createRecord(tx, "person_notification_setting", {
      organisation_id,
      person_id: oda,
      choices: { stock_below_minimum: { email: true, push: true } },
    });
    const place = await createRecord(tx, "location", {
      site_id: site,
      name: "Line 3",
    });
    const asset = await createRecord(tx, "asset", {
      site_id: site,
      location_id: place.id,
      name: "Mixer pump",
    });
    const room = await createRecord(tx, "storeroom", {
      site_id: site,
      name: "Seal store",
    });
    const racks: string[] = [];
    for (const name of ["Rack 1", "Rack 2"])
      racks.push(
        (
          await createRecord(tx, "storeroom_bin", {
            site_id: site,
            storeroom_id: room.id,
            name,
          })
        ).id,
      );
    for (const [name, { bins: held }] of Object.entries(cases)) {
      part[name] = (
        await createRecord(tx, "part", {
          organisation_id,
          site_id: site,
          name,
          stock_unit: "each",
        })
      ).id;
      const placed: string[] = [];
      for (const [i, on_hand] of held.entries())
        placed.push(
          (
            await createRecord(tx, "part_bin", {
              site_id: site,
              storeroom_id: room.id,
              bin_id: racks[i],
              part_id: part[name],
              on_hand,
              reserved: 0,
              on_order: 0,
            })
          ).id,
        );
      bins[name] = placed;
      await createRecord(tx, "part_stock_target", {
        site_id: site,
        part_id: part[name],
        storeroom_id: room.id,
        minimum: 5,
        maximum: 10,
      });
    }
    return {
      place: place.id as string,
      asset: asset.id,
      room: room.id as string,
    };
  });
  const planned = createPmsService(pool, () => Date.now() - 72 * HOUR);
  const pm = async (name: string, quantity: number, start_on: string) => {
    const saved = await planned.save(oda, site, null, {
      asset_id: asset,
      title: name,
      mode: "fixed",
      interval_days: 30,
      lead_days: 0,
      start_on,
      parts: [{ part_id: part[name], quantity }],
    });
    assert.ok("pm" in saved, JSON.stringify(saved));
  };
  for (const [name, { due = [], tomorrow }] of Object.entries(cases)) {
    for (const quantity of due) await pm(name, quantity, addDays(today, -31));
    if (tomorrow) await pm(name, tomorrow, addDays(today, -29));
  }
  return { site, oda, place, room, part, bins };
}

async function registerPhone(pool: Pool, person: string) {
  await withActor(pool, person, (tx) =>
    tx.client.query(
      `WITH s AS (INSERT INTO auth_session(organisation_id,person_id,device_id,client,token_hash)
         SELECT organisation_id,id,'oda-synthetic-phone','phone',encode(sha256('oda-synthetic-phone'),'hex') FROM person WHERE id=$1
         RETURNING id,organisation_id,person_id)
       INSERT INTO push_device(organisation_id,person_id,auth_session_id,platform,token)
       SELECT organisation_id,person_id,id,'ios','oda-synthetic-phone' FROM s`,
      [person],
    ),
  );
}

let path = "";
let dir = "";
let admin = "";
let s: Site;

async function restored(t: TestContext, from = path, person = admin, at = s) {
  const h = await restoreDatabase();
  const client = await h.owner.connect();
  const second = new pg.Pool({ connectionString: h.url });
  t.after(async () => {
    client.release();
    await second.end();
    await h.close();
  });
  const check = await checkRestore(from, server, limits);
  assert.ok(check.ok, JSON.stringify(check));
  const result = await loadRestore({
    client,
    check,
    restoreId: randomUUID(),
    admin: {
      personId: person,
      passwordHash: await hashPassword("Glintmill red pin 2026!"),
    },
  });
  assert.ok(result.ok, JSON.stringify(result));
  await registerPhone(h.app, at.oda);
  return { ...h, second };
}

/** Dispatches what the sweeps raised, and leaves its mail and push queued. */
async function dispatch(pool: Pool) {
  const push = createPushService({
    pool,
    notifications: createNotificationsService({ pool }),
    relay: { send: async () => true },
  });
  await dispatchEvents(pool, {
    batch: 1000,
    mailer: createNotificationMailer({
      secretKey,
      publicUrl: "https://hum.example.test",
    }),
    enqueuePush: push.enqueue,
  });
}

/** What Hum holds about each part's low stock, once everything is dispatched. */
async function told(t: TestContext, pool: Pool, at = s) {
  const found = await dispatched(pool, at);
  for (const [name, counts] of Object.entries(found))
    t.diagnostic(`${name}: ${Object.values(counts).join(" ")}`);
  return found;
}

async function dispatched(pool: Pool, at: Site) {
  await dispatch(pool);
  const { rows } = await pool.query(
    `SELECT p.name, a.open, a.resolved, a.audited, e.events, n.items, n.mail, n.push
     FROM part_stock_target t JOIN part p ON p.id=t.part_id
     CROSS JOIN LATERAL (SELECT array_agg(id) AS ids,
         count(*) FILTER (WHERE resolved_at IS NULL)::int AS open,
         count(resolved_at)::int AS resolved,
         (SELECT count(*)::int FROM audit_entry WHERE table_name='part_stock_alert'
            AND record_id IN (SELECT id FROM part_stock_alert WHERE target_id=t.id)) AS audited
       FROM part_stock_alert WHERE target_id=t.id) a
     CROSS JOIN LATERAL (SELECT count(*)::int AS events FROM hum_event
       WHERE kind='stock_below_minimum' AND record_id=ANY(a.ids)) e
     CROSS JOIN LATERAL (SELECT
         (SELECT count(*)::int FROM notification_item i JOIN hum_event v ON v.id=i.event_id
            WHERE v.record_id=ANY(a.ids)) AS items,
         (SELECT count(*)::int FROM mail_queue q JOIN mail_delivery d ON d.id=q.delivery_id
            WHERE q.next_attempt_at IS NOT NULL AND d.record_id=ANY(a.ids)) AS mail,
         (SELECT count(*)::int FROM push_wake w JOIN notification o ON o.id=w.notification_id
            WHERE w.sent_at IS NULL AND o.record_id=ANY(a.ids)) AS push) n
     WHERE t.site_id=$1 ORDER BY t.created_at`,
    [at.site],
  );
  return Object.fromEntries(
    rows.map(({ name, ...counts }) => [name, counts]),
  ) as Record<string, Counts>;
}

/** Stock changes people make, through the services their screens call. */
function people(pool: Pool, at = s) {
  const orders = createWorkOrdersService({ pool });
  const bin = (name: string, i = 0) => at.bins[name]?.[i] as string;
  return {
    async reserve(name: string, quantity: number) {
      const job = await withActor(pool, at.oda, (tx) =>
        createRecord(tx, "work_order", {
          site_id: at.site,
          location_id: at.place,
          title: `Needs ${name}`,
          work_type: "corrective",
          urgency: "normal",
          priority: 3,
          target_from: start,
          finish_by: start,
        }),
      );
      const saved = await orders.changePartReservations(at.oda, job.id, {
        kind: "reserve_part",
        reservation_id: randomUUID(),
        part_bin_id: bin(name),
        quantity,
      });
      assert.ok(!("error" in saved), JSON.stringify(saved));
      return job.id as string;
    },
    async issue(name: string, quantity: number) {
      const saved = await createPartMovementsService(pool).write(
        at.oda,
        at.site,
        {
          kind: "issue",
          id: randomUUID(),
          bin: bin(name),
          quantity: quantity * 1000,
          order: null,
          checkpoint: null,
          asset: null,
          centre: "Line 3",
          reason: "Used on the line",
          seen: null,
        },
      );
      assert.ok(!("error" in saved), JSON.stringify(saved));
    },
    async count(name: string, quantity: number) {
      const { rows } = await pool.query(
        "SELECT coalesce((field_versions->>'on_hand')::int, 0) AS version FROM part_bin WHERE id=$1",
        [bin(name)],
      );
      const saved = await withActor(pool, at.oda, (tx) =>
        postLiveBinCount(tx, at.site, {
          id: randomUUID(),
          bin: bin(name),
          countedAt: new Date(),
          balanceVersion: rows[0].version,
          quantity: BigInt(quantity) * 1000n,
          reason: "Shelf count",
        }),
      );
      assert.ok(
        "outcome" in saved && saved.outcome === "posted",
        JSON.stringify(saved),
      );
    },
    /** Moves free stock from the second bin to the first, or back, adding before it takes. */
    async move(name: string, units: number) {
      const [to, from] = units > 0 ? [0, 1] : [1, 0];
      await withActor(pool, at.oda, async (tx) => {
        for (const [i, by] of [
          [to, Math.abs(units)],
          [from, -Math.abs(units)],
        ] as const) {
          const { rows } = await tx.client.query(
            "SELECT on_hand::float8 FROM part_bin WHERE id=$1 FOR UPDATE",
            [bin(name, i)],
          );
          await updateRecord(tx, "part_bin", bin(name, i), {
            on_hand: rows[0].on_hand + by,
          });
        }
      });
    },
    async setMinimum(name: string, minimum: number) {
      const saved = await createPartsService({ pool }).updateStockTargets(
        at.oda,
        at.site,
        at.part[name] as string,
        at.room,
        { minimum, maximum: 10, version: 1 },
      );
      assert.ok(!("error" in saved), JSON.stringify(saved));
    },
    async cancelOrder(name: string) {
      const { rows } = await pool.query(
        "SELECT id, status FROM work_order WHERE title=$1 AND pm_id IS NOT NULL",
        [name],
      );
      const saved = await orders.command(at.oda, rows[0].id, {
        kind: "cancel",
        from: rows[0].status,
        reason: "Not needed",
      });
      assert.ok(!("error" in saved), JSON.stringify(saved));
    },
  };
}
type People = ReturnType<typeof people>;

async function step(pool: Pool, when: "before" | "after" | "seen" | "again") {
  for (const [part, spec] of Object.entries(CASES))
    await spec[when]?.(people(pool), part);
}
const wanted = (changed: Record<string, Counts> = {}) => ({
  ...Object.fromEntries(
    Object.entries(CASES).map(([part, { want }]) => [part, want]),
  ),
  ...changed,
});

/** What the quiet orders alone leave behind, with no change by anyone else. */
const QUIET_ONLY = Object.fromEntries(
  Object.entries(CASES).map(([part, { bins, due = [] }]) => {
    const sum = (all: number[]) => all.reduce((total, n) => total + n, 0);
    return [part, sum(bins) - sum(due) < 5 ? silent : none];
  }),
);

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "hum-quiet-order-stock-"));
  path = join(dir, "export.zip");
  admin = await fixture(path, async (pool, by, _site, _local, h) => {
    s = await seed(pool, by, h);
  });
});

const FIRST_SWEEPS = [
  "after the quiet orders",
  "at the restore",
  "at the restore and before the quiet orders",
];
for (const [early, when] of FIRST_SWEEPS.entries())
  test(`what last took a part below its minimum decides who is told, with stock sweeps from ${when}`, async (t) => {
    const { app } = await restored(t);
    if (early) await sweepStockAlerts(app);
    await step(app, "before");
    if (early === 2) await sweepStockAlerts(app);
    await runPmSweep(app, new Date());
    await step(app, "after");
    await sweepStockAlerts(app);
    await step(app, "seen");
    await sweepStockAlerts(app);
    await step(app, "again");
    await sweepStockAlerts(app);
    await sweepStockAlerts(app);
    const now: Record<string, Counts> = early
      ? {
          "Low at the restore, refilled, then issued": silentThenOnce,
          "Low at the restore, refilled, issued, then a quiet order":
            silentThenOnce,
          "Low at the restore, refilled, then a quiet order": {
            ...silent,
            resolved: 1,
            audited: 3,
          },
        }
      : {};
    assert.deepEqual(await told(t, app), wanted(now));

    await runPmSweep(app, later(24));
    await sweepStockAlerts(app);
    assert.deepEqual(
      await told(t, app),
      wanted({ ...now, [NEXT_DAY]: once }),
      "a PM due after the restore tells",
    );
  });

test("a quiet order is on record, and its shortage shows where stock and purchasing read it", async (t) => {
  const { app } = await restored(t);
  await runPmSweep(app, new Date());
  await sweepStockAlerts(app);
  assert.deepEqual(await told(t, app), QUIET_ONLY);
  const { rows: kept } = await app.query(
    `SELECT DISTINCT e.table_name, e.action FROM work_order w
     JOIN work_order_part_reservation r ON r.work_order_id=w.id
     JOIN part_bin b ON b.id=r.part_bin_id
     JOIN audit_entry e ON e.sync_txid=w.sync_txid AND e.record_id IN (w.id, r.id, b.id)
     WHERE w.title=$1 ORDER BY 1,2`,
    [PLAIN],
  );
  assert.deepEqual(kept, [
    { table_name: "part_bin", action: "update" },
    { table_name: "work_order", action: "create" },
    { table_name: "work_order", action: "update" },
    { table_name: "work_order_part_reservation", action: "create" },
    { table_name: "work_order_part_reservation", action: "update" },
  ]);
  const { rows: alerts } = await app.query(
    "SELECT a.id FROM part_stock_alert a JOIN part_stock_target t ON t.id=a.target_id WHERE t.part_id=$1",
    [s.part[PLAIN]],
  );
  const purchasing = createPurchasingService({
    pool: app,
    policy: signedInPurchasing,
  });
  for (const service of [createPartsService({ pool: app }), purchasing]) {
    const read = await service.replenishment(s.oda, s.site, alerts[0].id);
    assert.ok("suggestion" in read, JSON.stringify(read));
    const { available, minimum, moreToRequest } = read.suggestion;
    assert.deepEqual(
      { available, minimum, moreToRequest },
      { available: 4, minimum: 5, moreToRequest: 6 },
    );
  }
  const board = await createShortagesService({ pool: app }).read(s.oda, s.site);
  assert.ok("data" in board, JSON.stringify(board));
  assert.deepEqual(
    board.data.shortages
      .filter((line) => line.part.name === PLAIN)
      .map(({ kind, available, minimum }) => ({ kind, available, minimum })),
    [{ kind: "low_stock", available: 4, minimum: 5 }],
  );
});

/** Keeps PMs from the PM sweep, so one can make its order later than the rest. */
const holdPms = (root: Pool, ids: string[], held: boolean) =>
  root.query(
    `SET session_replication_role=replica;
     UPDATE pm SET deleted_at=${held ? "now()" : "NULL"} WHERE id IN ('${ids.join("','")}');
     RESET session_replication_role`,
  );

test("a later quiet order is quiet too, and leaves a told alert as it was", async (t) => {
  const { app, admin: root } = await restored(t);
  const by = people(app);
  const { rows: twice } = await root.query(
    "SELECT id FROM pm WHERE title='Two quiet orders' ORDER BY id",
  );
  const { rows: plain } = await root.query("SELECT id FROM pm WHERE title=$1", [
    PLAIN,
  ]);
  const late = [twice[1].id, plain[0].id];
  await holdPms(root, late, true);
  await by.count("Two quiet orders", 6);
  await by.issue(PLAIN, 4);
  await runPmSweep(app, new Date());
  await sweepStockAlerts(app);
  await by.count("Two quiet orders", 8);
  await by.count(PLAIN, 8);
  await holdPms(root, late, false);
  await runPmSweep(app, new Date());
  await sweepStockAlerts(app);
  assert.deepEqual(await told(t, app), {
    ...QUIET_ONLY,
    "Two quiet orders": { ...silent, resolved: 1, audited: 3 },
    [PLAIN]: once,
  });
});

test("an install never restored tells of the same overdue PMs", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const at = await seed(h.pool, h.admin, h);
  await registerPhone(h.pool, at.oda);
  await runPmSweep(h.appPool, new Date());
  await sweepStockAlerts(h.appPool);
  await sweepStockAlerts(h.appPool);
  const every = Object.entries(QUIET_ONLY).map(([part, counts]) => [
    part,
    counts === silent ? once : counts,
  ]);
  assert.deepEqual(await told(t, h.appPool, at), Object.fromEntries(every));
  await refillAndDrop(people(h.appPool, at), LOW);
  await sweepStockAlerts(h.appPool);
  assert.deepEqual(await told(t, h.appPool, at), Object.fromEntries(every));
});

test("two processes sweeping at once leave one silent alert each", async (t) => {
  const { app, second } = await restored(t);
  await Promise.all([
    runPmSweep(app, new Date()),
    runPmSweep(second, new Date()),
    sweepStockAlerts(app),
    sweepStockAlerts(second),
  ]);
  await Promise.all([sweepStockAlerts(app), sweepStockAlerts(second)]);
  assert.deepEqual(await told(t, app), QUIET_ONLY);
  const { rows } = await app.query(
    "SELECT count(*)::int AS n FROM work_order WHERE pm_id IS NOT NULL",
  );
  assert.equal(
    rows[0].n,
    Object.values(CASES).flatMap(({ due = [] }) => due).length,
  );
});

test("a second restore from a package made before any stock sweep is as quiet", async (t) => {
  const first = await restored(t);
  await runPmSweep(first.app, new Date());
  await people(first.app).count("Two quiet orders", 20);
  await people(first.app).issue("Two quiet orders", 13);
  const again = join(dir, "again.zip");
  await exported(first.app, admin, again);

  const { app } = await restored(t, again);
  await sweepStockAlerts(app);
  await runPmSweep(app, new Date());
  await sweepStockAlerts(app);
  assert.deepEqual(await told(t, app), QUIET_ONLY);
  const by = people(app);
  await by.count(PLAIN, 20);
  await by.issue(PLAIN, 13);
  await sweepStockAlerts(app);
  assert.deepEqual(await told(t, app), {
    ...QUIET_ONLY,
    [PLAIN]: silentThenOnce,
  });
});

test("a quiet order that rolls back leaves no alert, order or reservation", async (t) => {
  const { app, owner } = await restored(t);
  await owner.query(`
    CREATE FUNCTION refuse_order() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN RAISE EXCEPTION 'order refused'; END $$;
    CREATE CONSTRAINT TRIGGER refuse_order AFTER INSERT ON work_order
      DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION refuse_order()`);
  await assert.rejects(runPmSweep(app, new Date()), /order refused/);
  const { rows } = await app.query(
    `SELECT (SELECT count(*) FROM part_stock_alert)::int AS alerts,
            (SELECT count(*) FROM work_order WHERE pm_id IS NOT NULL)::int AS orders,
            (SELECT count(*) FROM work_order_part_reservation)::int AS reservations,
            (SELECT sum(reserved) FROM part_bin)::int AS reserved`,
  );
  assert.deepEqual(rows, [
    { alerts: 0, orders: 0, reservations: 0, reserved: 0 },
  ]);
  await owner.query("DROP TRIGGER refuse_order ON work_order");
  await runPmSweep(app, new Date());
  await sweepStockAlerts(app);
  assert.deepEqual(await told(t, app), QUIET_ONLY);
});

const LOW = "Low at the restore";
const FURTHER = "Low at the restore, then used further";
/** Refilled and taken low again, with no stock sweep in between. */
async function refillAndDrop(by: People, part: string) {
  await by.count(part, 20);
  await by.issue(part, 18);
}

test("an alert opened silently after one restore is silent after the next", async (t) => {
  const first = await restored(t);
  await people(first.app).issue(PLAIN, 4);
  await sweepStockAlerts(first.app);
  const { rows: authors } = await first.app.query(
    `SELECT p.name, a.created_by, e.created_by AS audited, e.source, v.actor AS event
     FROM part_stock_alert a JOIN part_stock_target t ON t.id=a.target_id
     JOIN part p ON p.id=t.part_id
     JOIN audit_entry e ON e.record_id=a.id
     LEFT JOIN hum_event v ON v.record_id=a.id
     WHERE p.name=ANY($1) ORDER BY t.created_at`,
    [[PLAIN, LOW]],
  );
  const by = (created_by: string) => ({
    created_by,
    audited: created_by,
    source: "hum",
  });
  const sweep = "system:stock-replenishment";
  assert.deepEqual(authors, [
    { name: PLAIN, ...by(sweep), event: sweep },
    { name: LOW, ...by("system:restore"), event: null },
  ]);
  await refillAndDrop(people(first.app), FURTHER);
  const again = join(dir, "again-low.zip");
  await exported(first.app, admin, again);

  const { app } = await restored(t, again);
  const low = async () => {
    await sweepStockAlerts(app);
    const { [LOW]: untouched, [FURTHER]: dropped } = await told(t, app);
    return [untouched, dropped];
  };
  assert.deepEqual(await low(), [silent, silent]);
  await refillAndDrop(people(app), LOW);
  assert.deepEqual(await low(), [silentThenOnce, silent]);
  assert.deepEqual(await low(), [silentThenOnce, silent]);
  await refillAndDrop(people(app), FURTHER);
  assert.deepEqual(await low(), [silentThenOnce, silentThenOnce]);
});

test("an alert the source install raised is no silent one, sent or not", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const at = await seed(h.pool, h.admin, h, {
    Sent: { bins: [2] },
    Waiting: { bins: [8] },
  });
  await sweepStockAlerts(h.pool);
  await told(t, h.pool, at);
  await people(h.pool, at).issue("Waiting", 4);
  await sweepStockAlerts(h.pool);
  const from = join(dir, "told.zip");
  await exported(h.pool, h.admin, from);

  const { app } = await restored(t, from, h.admin, at);
  const by = people(app, at);
  // The restore settles an event still waiting, so it goes to nobody.
  const sent = { ...once, mail: 0, push: 0 };
  const waiting = { ...sent, items: 0 };
  const after = async (change: (part: string) => Promise<unknown>) => {
    for (const part of ["Sent", "Waiting"]) await change(part);
    await sweepStockAlerts(app);
    return told(t, app, at);
  };
  const as = { Sent: sent, Waiting: waiting };
  assert.deepEqual(await after(async () => {}), as);
  assert.deepEqual(await after((part) => refillAndDrop(by, part)), as);
  await after((part) => by.count(part, 20));
  const again = await after((part) => by.issue(part, 18));
  for (const part of ["Sent", "Waiting"])
    assert.deepEqual(again[part], {
      ...silentThenOnce,
      events: 2,
      items: as[part as keyof typeof as].items + 1,
    });
});

const ROUNDS = 30;
const parts = (kind: string) =>
  Array.from({ length: ROUNDS }, (_, i) => `${kind} ${i + 1}`);
const RACES = {
  "Swept twice at once": {},
  "Dropped during a sweep": {},
  "Dropped during a PM sweep": {},
  "Taken by a quiet order": { due: [4] },
} satisfies Record<string, { due?: number[] }>;

test("sweeps racing each other, a drop and quiet orders tell once of the drop only", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const at = await seed(
    h.pool,
    h.admin,
    h,
    Object.fromEntries(
      Object.entries(RACES).flatMap(([kind, race]) =>
        parts(kind).map((part) => [part, { bins: [2], ...race }]),
      ),
    ),
  );
  const from = join(dir, "races.zip");
  await exported(h.pool, h.admin, from);
  const { app, second, admin: root } = await restored(t, from, h.admin, at);
  const by = people(app, at);
  const both = () =>
    Promise.all([sweepStockAlerts(app), sweepStockAlerts(second)]);
  const { rows: orders } = await root.query(
    "SELECT id FROM pm WHERE site_id=$1 ORDER BY created_at",
    [at.site],
  );
  await holdPms(
    root,
    orders.map(({ id }) => id),
    true,
  );
  await both();

  for (const part of parts("Swept twice at once")) {
    await refillAndDrop(by, part);
    await both();
  }
  for (const [i, part] of parts("Dropped during a sweep").entries()) {
    await by.count(part, 20);
    await Promise.all([both(), sleep(4 * i).then(() => by.issue(part, 18))]);
    await both();
  }
  const quiet = parts("Taken by a quiet order");
  for (const [i, part] of parts("Dropped during a PM sweep").entries()) {
    await by.count(part, 20);
    await by.count(quiet[i] as string, 8);
    await holdPms(root, [orders[i].id], false);
    await Promise.all([
      runPmSweep(app, new Date()),
      runPmSweep(second, new Date()),
      by.issue(part, 18),
      sleep(2 * i).then(both),
    ]);
    await both();
  }

  const found = await dispatched(app, at);
  const silentAgain = { ...silent, resolved: 1, audited: 3 };
  for (const kind of Object.keys(RACES))
    for (const part of parts(kind))
      assert.deepEqual(
        found[part],
        kind === "Taken by a quiet order" ? silentAgain : silentThenOnce,
        part,
      );
  const { rows } = await app.query(
    `SELECT regexp_replace(p.name, ' [0-9]+$', '') AS kind, count(*)::int AS parts,
            count(*) FILTER (WHERE ended.id<fall.id)::int AS split,
            count(*) FILTER (WHERE ended.id<fall.id AND ended.sync_txid=opened.sync_txid)::int AS within
     FROM part_stock_alert a JOIN part_stock_target t ON t.id=a.target_id JOIN part p ON p.id=t.part_id
     JOIN audit_entry ended ON ended.record_id=a.id AND ended.action='update'
     JOIN part_stock_alert o ON o.target_id=t.id AND o.resolved_at IS NULL
     JOIN audit_entry opened ON opened.record_id=o.id
     JOIN LATERAL (SELECT max(e.id) AS id FROM part_bin b JOIN audit_entry e ON e.record_id=b.id
       WHERE b.part_id=t.part_id) fall ON true
     GROUP BY 1 ORDER BY 1`,
  );
  for (const { kind, parts, split, within } of rows)
    t.diagnostic(
      `${kind}: ${parts} rounds, a sweep saw the refill first in ${split}, and the fall as well in ${within}`,
    );
});

test("a refill and drop that land while the silent alert is being written still tell", async (t) => {
  const { app, owner } = await restored(t);
  const { rows } = await app.query(
    "SELECT id FROM part_stock_target WHERE part_id=$1",
    [s.part[LOW]],
  );
  // The alert's foreign key waits for its target, after the sweep has judged it.
  const holder = await owner.connect();
  let sweeping: Promise<void>;
  try {
    await holder.query("BEGIN");
    await holder.query(
      "SELECT 1 FROM part_stock_target WHERE id=$1 FOR UPDATE",
      [rows[0].id],
    );
    sweeping = sweepStockAlerts(app);
    for (let waiting = 0; !waiting; await sleep(5)) {
      const { rowCount } = await holder.query(
        "SELECT 1 FROM pg_locks WHERE NOT granted",
      );
      waiting = rowCount ?? 0;
    }
    await refillAndDrop(people(app), LOW);
    await holder.query("ROLLBACK");
  } finally {
    holder.release();
  }
  await sweeping;
  await sweepStockAlerts(app);
  await sweepStockAlerts(app);
  const { [LOW]: { open, events, items } = none } = await told(t, app);
  assert.deepEqual({ open, events, items }, { open: 1, events: 1, items: 1 });
});
