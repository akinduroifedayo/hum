import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { withActor } from "@hum/db";
import {
  applyWorkOrderCommands,
  parseWorkOrderMove,
  roundOf,
  type TargetFinish,
  type TemporaryFixCommand,
  type TemporaryFixEvent,
  temporaryFixEventOf,
  type WorkOrder,
  workOrderEventOf,
} from "@hum/session";
import type { Change } from "@hum/sync";
import type pg from "pg";
import { hashPassword } from "../src/passwords.ts";
import { loadRestore } from "../src/restore-load.ts";
import { checkRestore } from "../src/restore-reader.ts";
import { createSyncService, REVIEW_UNDO_GRACE_MS } from "../src/sync.ts";
import {
  applyTemporaryFix,
  temporaryFixesAt,
  temporaryFixesOn,
} from "../src/temporary-fixes.ts";
import { restoreDatabase } from "./restore-db.ts";
import { exported, limits, server } from "./restore-fixture.ts";
import {
  answer,
  changeOf,
  kept,
  link,
  mark,
  type Plant,
  resolve,
  startPlant,
} from "./temporary-fixes-harness.ts";

// The order of a work order's events, and temporary fixes, as PostgreSQL, a
// phone and a restored Hum hold them (#1726).

let p: Plant;
before(async () => {
  p = await startPlant();
});
after(() => p?.h.close());

/** Exports this Hum and restores it into an empty one. */
async function restored(t: { after(fn: () => Promise<void>): void }) {
  const dir = await mkdtemp(join(tmpdir(), "hum-restore-fixes-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "export.zip");
  server.migrations = (
    await p.h.pool.query<{ name: string }>("SELECT name FROM schema_migration")
  ).rows.map((r) => r.name);
  await exported(p.h.pool, p.h.admin, file);
  const to = await restoreDatabase();
  const client = await to.owner.connect();
  t.after(async () => {
    client.release();
    await to.close();
  });
  const check = await checkRestore(file, server, limits);
  assert.ok(check.ok, JSON.stringify(check));
  const result = await loadRestore({
    client,
    check,
    restoreId: randomUUID(),
    admin: {
      personId: p.h.admin,
      passwordHash: await hashPassword("Glintmill red pin 2026!"),
    },
  });
  assert.ok(result.ok, JSON.stringify(result));
  return to;
}

const eventsIn = async (pool: pg.Pool, order: string) =>
  (
    await pool.query(
      "SELECT * FROM work_order_event WHERE work_order_id = $1 ORDER BY id",
      [order],
    )
  ).rows;

const read = (rows: readonly unknown[]) =>
  rows.map((row) => {
    const event = temporaryFixEventOf(row);
    assert.ok(event, JSON.stringify(row));
    return event;
  });

/** The same events forward, backward and shuffled. */
function orders<T>(rows: readonly T[]): T[][] {
  const turned = (by: number) => [...rows.slice(by), ...rows.slice(0, by)];
  const odd = rows.filter((_, n) => n % 2);
  const even = rows.filter((_, n) => n % 2 === 0);
  return [
    [...rows],
    [...rows].reverse(),
    turned(2),
    turned(3).reverse(),
    [...odd, ...even],
  ];
}

const FIRST = "2026-12-30T07:10:00.000Z";
const SECOND = "2026-12-30T07:55:00.000Z";
const utc = (when: unknown) => new Date(String(when)).toISOString();

/** When each event of the second half was stored, in microseconds. */
const CLOCKS = {
  "in one millisecond": [
    "08:00:00.000100",
    "08:00:00.000200",
    "08:00:00.000300",
  ],
  "at the very same time": [
    "08:00:00.000100",
    "08:00:00.000100",
    "08:00:00.000100",
  ],
  "with Hum's clock set back": [
    "08:00:00.000300",
    "08:00:00.000200",
    "08:00:00.000100",
  ],
};

/** Complete at 07:10, moved back, and Complete again at 07:55. */
async function finishedTwice(clock: readonly string[]) {
  const order = await p.job();
  kept(await p.send("Dana", mark({ work_order_id: order, round: 0 })));
  await p.complete(order);
  await p.back(order);
  await p.complete(order);
  const { rows } = await p.h.pool.query<{ id: string }>(
    `SELECT id FROM work_order_event WHERE work_order_id = $1
     ORDER BY sync_seq DESC LIMIT 3`,
    [order],
  );
  const made = [FIRST, null, SECOND];
  for (const [n, { id }] of rows.reverse().entries())
    await p.directly(
      "work_order_event",
      "UPDATE work_order_event SET created_at = $2, made_at = $3 WHERE id = $1",
      [id, `2026-12-30T${clock[n]}Z`, made[n]],
    );
  return order;
}

describe("the order of events (#1726)", () => {
  const made = new Map<string, string>();
  before(async () => {
    for (const [name, clock] of Object.entries(CLOCKS))
      made.set(name, await finishedTwice(clock));
  });
  const finishes = (events: readonly TemporaryFixEvent[], order: string) =>
    roundOf(order, events).finished.map((at) => at && utc(at));

  it("is Hum's own in rows from PostgreSQL, which the driver cuts to milliseconds", async () => {
    for (const [name, order] of made) {
      const rows = await eventsIn(p.h.pool, order);
      const stored = rows.filter((r) => r.to_status === "complete");
      assert.equal(typeof stored[0].sync_seq, "string");
      assert.ok(stored[0].created_at instanceof Date);
      assert.equal(+stored[0].created_at, +stored[1].created_at, name);
      for (const given of orders(rows))
        assert.deepEqual(finishes(read(given), order), [FIRST, SECOND], name);
      const { fixes } = await temporaryFixesOn(
        p.h.appPool,
        p.person("Vera"),
        p.site,
        order,
      ).then((r) => ("fixes" in r ? r : assert.fail(r.error)));
      assert.equal(utc(fixes[0]?.finished_at), FIRST, name);
    }
  });

  it("is the same on a phone, whose unsent moves follow Hum's as it queued them", async () => {
    const phone = await p.h.device(p.person("Priya"), "priya");
    await phone.engine.pull();
    for (const [name, order] of made) {
      const rows = phone.store
        .records("work_order_event")
        .map((r) => r.data)
        .filter((r) => r.work_order_id === order);
      assert.equal(typeof rows[0]?.sync_seq, "number");
      for (const given of orders(rows))
        assert.deepEqual(finishes(read(given), order), [FIRST, SECOND], name);

      // No signal: moved back, and finished again twice more.
      for (const [kind, from] of [
        ["back", "complete"],
        ["complete", "in_progress"],
        ["back", "complete"],
        ["complete", "in_progress"],
      ])
        phone.store.command("work_order", order, {
          kind: kind as string,
          from: from as string,
          ...(kind === "back" && { reason: "It leaks again" }),
        });
      const held = phone.store
        .records("work_order")
        .find((r) => r.id === order);
      assert.ok(held);
      // The phone's clock was put back while it had no signal.
      const clock = ["06:40", "06:30", "06:20", "06:10"];
      const unsent = applyWorkOrderCommands(
        [held.data as unknown as WorkOrder],
        phone.store
          .commandsShown("work_order")
          .filter((c) => c.record_id === order)
          .map((c, n) => {
            const command = parseWorkOrderMove(c.fields);
            assert.ok(command);
            return {
              work_order_id: order,
              change_id: c.change_id,
              command,
              at: `2026-12-30T${clock[n]}:00.000Z`,
            };
          }),
        { name: "Priya", role: "Supervisor" },
        {} as TargetFinish,
      ).events;
      assert.equal(unsent.length, 4);
      const events = [
        ...read(rows),
        ...unsent.map(
          (e, queued): TemporaryFixEvent => ({ ...e, sync_seq: null, queued }),
        ),
      ];
      for (const given of orders(events))
        assert.deepEqual(
          finishes(given, order),
          [
            FIRST,
            SECOND,
            "2026-12-30T06:30:00.000Z",
            "2026-12-30T06:10:00.000Z",
          ],
          name,
        );
      // Without their place in the queue no time is a guess.
      assert.deepEqual(
        finishes(
          events.map((e) => ({ ...e, queued: null })),
          order,
        ),
        [null, null, null, null],
      );
    }
  });

  it("is lost in the work order's own answer, so its finish times are unknown", async () => {
    const order = made.get("in one millisecond") as string;
    const answerOf = await p.api("Vera", "GET", `/api/work-orders/${order}`);
    const sent = answerOf.events as unknown[];
    assert.ok(sent.every((e) => workOrderEventOf(e)));
    assert.deepEqual(finishes(read(sent), order), [null, null]);
    assert.equal(roundOf(order, read(sent)).round, 1);
  });

  it("numbers the events of one transaction one by one", async () => {
    const { rows } = await p.h.pool.query<{ n: number; seqs: number }>(
      `SELECT count(*)::int AS n, count(DISTINCT sync_seq)::int AS seqs
       FROM work_order_event`,
    );
    assert.ok((rows[0]?.n ?? 0) > 0);
    assert.equal(rows[0]?.n, rows[0]?.seqs);
  });

  it("and everything said of temporary fixes is the same after an export and restore", async (t) => {
    // One resolved by a repair, one by a supervisor, one put back by a
    // reopening, and one still waiting.
    const byRepair = await p.linked();
    await p.complete(byRepair.repair, "Luis");
    const no = kept(
      await p.send(
        "Luis",
        answer(byRepair.fix, byRepair.repair, { answer: "no" }),
      ),
    );
    kept(
      await p.send(
        "Luis",
        answer(byRepair.fix, byRepair.repair, { replaces: [no.id] }),
      ),
    );
    const bySupervisor = await p.linked();
    const said = resolve(bySupervisor.fix);
    const first = kept(await p.send("Priya", said));
    const reopened = await p.linked();
    await p.complete(reopened.repair, "Luis");
    kept(await p.send("Luis", answer(reopened.fix, reopened.repair)));
    await p.close(reopened.repair);
    await p.reopen(reopened.repair);

    const to = await restored(t);
    const all =
      "SELECT to_jsonb(r) AS row FROM temporary_fix_record r ORDER BY id";
    const { rows } = await p.h.pool.query(all);
    assert.ok(rows.length >= 12);
    assert.deepEqual((await to.admin.query(all)).rows, rows);
    const receipts = `SELECT change_id, person_id, record_id, payload, response
      FROM sync_change WHERE payload ->> 'op' = 'temporary_fix' ORDER BY change_id`;
    assert.deepEqual(
      (await to.admin.query(receipts)).rows,
      (await p.h.pool.query(receipts)).rows,
    );
    const at = (pool: pg.Pool) =>
      temporaryFixesAt(pool, p.person("Vera"), p.site);
    const live = await at(p.h.appPool);
    assert.ok("fixes" in live);
    assert.deepEqual(await at(to.app), live);
    assert.deepEqual(
      [byRepair, bySupervisor, reopened].map(
        ({ order }) =>
          live.fixes.find((f) => f.fix.work_order_id === order)?.outstanding,
      ),
      [false, false, true],
    );
    for (const [name, order] of made)
      for (const given of orders(await eventsIn(to.app, order)))
        assert.deepEqual(finishes(read(given), order), [FIRST, SECOND], name);

    // It is another install, and goes on where the first one was.
    const epoch = async (pool: pg.Pool) =>
      (await pool.query("SELECT id FROM sync_epoch")).rows[0].id;
    assert.notEqual(await epoch(to.admin), await epoch(p.h.pool));
    const there = (
      command: Parameters<typeof applyTemporaryFix>[2],
      who = "Priya",
    ) =>
      withActor(to.app, p.person(who), (tx) =>
        applyTemporaryFix(tx, p.site, command),
      );
    assert.deepEqual(await there(said), { record: first, write: false });
    assert.deepEqual(await there({ ...said, reason: "Another reason" }), {
      error: "id_taken",
    });
    const again = await there(link(byRepair.fix, byRepair.repair));
    assert.ok("record" in again && !again.write);
    const fresh = kept(await there(resolve(reopened.fix)));
    const { rows: last } = await to.admin.query(
      "SELECT id FROM temporary_fix_record ORDER BY sync_seq DESC LIMIT 1",
    );
    assert.equal(last[0].id, fresh.id);
  });
});

describe("late evidence that waits (#1726)", () => {
  const luis = () => ({
    person_id: p.person("Luis"),
    device_id: "luis-late",
    client: "phone" as const,
  });
  const sent = async (command: TemporaryFixCommand) => {
    const change = changeOf(command, p.site);
    const [receipt] = await p.h.sync.push(luis(), [change]);
    assert.ok(receipt?.outcome === "late", JSON.stringify(receipt));
    return { change, review: receipt.review_id };
  };
  const decision = (review: string, fields: Change["fields"]): Change => ({
    change_id: randomUUID(),
    table: "sync_conflict",
    record_id: review,
    site_id: p.site,
    op: "command",
    fields,
    base: {},
    made_at: new Date().toISOString(),
  });
  const priya = () => ({
    person_id: p.person("Priya"),
    device_id: "priya-web",
    client: "web" as const,
  });

  it("keeps its doubt through an export and restore, and is decided there", async (t) => {
    const closed = async (yes: boolean) => {
      const made = await p.linked();
      if (yes) kept(await p.send("Luis", answer(made.fix, made.repair)));
      await p.complete(made.repair, "Luis");
      await p.close(made.repair);
      return made;
    };
    const open = await closed(true);
    const pending = await closed(true);
    const turned = await closed(true);
    const unsaid = await closed(false);
    const mine = { work_order_id: open.repair, round: 0 };
    const waits = await sent(mark(mine));
    const decided = await sent(
      mark({ work_order_id: pending.repair, round: 0 }),
    );
    await sent(answer(turned.fix, turned.repair, { answer: "no" }));
    const yes = await sent(answer(unsaid.fix, unsaid.repair));
    // Accepted, and not yet final when the export is made.
    const [accepted] = await p.h.sync.push(priya(), [
      decision(decided.review, { kind: "accept", seen: 0 }),
    ]);
    assert.equal(accepted?.outcome, "applied");

    const to = await restored(t);
    const at = async (pool: pg.Pool) => {
      const read = await temporaryFixesAt(pool, p.person("Vera"), p.site);
      assert.ok("fixes" in read);
      return read.fixes;
    };
    const of = async (pool: pg.Pool, order: string) =>
      (await at(pool)).find((f) => f.fix.work_order_id === order);
    assert.deepEqual(await at(to.app), await at(p.h.appPool));
    for (const { order } of [open, pending, turned, unsaid])
      assert.equal((await of(to.app, order))?.outstanding, true);
    assert.deepEqual((await of(to.app, open.order))?.doubts, [
      { review_id: waits.review, repair_id: open.repair },
    ]);
    assert.equal((await of(to.app, pending.order))?.doubts.length, 1);
    const [said] = (await of(to.app, open.order))?.history ?? [];
    assert.deepEqual(
      [said?.answer.by_name, said?.counts, said?.against[0]?.review_id],
      ["Luis", false, waits.review],
    );

    let skew = 0;
    const there = createSyncService({
      pool: to.app,
      now: () => Date.now() + skew,
    });
    // The phone that sent it asks the restored Hum again: one entry still.
    const [again] = await there.push(luis(), [
      { ...waits.change, change_id: randomUUID(), queued_install: null },
    ]);
    assert.equal(
      again?.outcome === "late" && again.review_id,
      waits.review,
      JSON.stringify(again),
    );
    for (const [review, fields] of [
      [waits.review, { kind: "reject", reason: "It was the lasting part" }],
      [yes.review, { kind: "accept", seen: 0 }],
    ] as const) {
      const [receipt] = await there.push(priya(), [
        { ...decision(review, fields), queued_install: null },
      ]);
      assert.equal(receipt?.outcome, "applied", JSON.stringify(receipt));
    }
    skew = REVIEW_UNDO_GRACE_MS + 1;
    await there.finalizeDue();
    assert.equal((await of(to.app, open.order))?.outstanding, false);
    assert.equal((await of(to.app, unsaid.order))?.outstanding, false);
    const { rows } = await to.admin.query(
      `SELECT r.created_by, w.status FROM temporary_fix_record r
       JOIN work_order w ON w.id = r.repair_id WHERE r.id = $1`,
      [yes.change.record_id],
    );
    assert.deepEqual(rows, [
      { created_by: p.person("Luis"), status: "closed" },
    ]);
  });
});

describe("a phone (#1726)", () => {
  it("pulls every statement, and sends its own", async () => {
    const { order, repair } = await p.linked();
    const phone = await p.h.device(p.person("Luis"), "luis");
    await phone.engine.pull();
    const rows = phone.store
      .records("temporary_fix_record")
      .filter((r) => r.data.work_order_id === order);
    assert.deepEqual(rows.map((r) => r.data.kind).sort(), ["link", "mark"]);
    assert.equal(rows.length, 2);
    const { record_id } = phone.store.create("temporary_fix_record", p.site, {
      work_order_id: repair,
      round: 0,
      kind: "mark",
    });
    phone.store.queueSaved();
    assert.equal(await phone.engine.push(), true);
    const { records } = await p.stored(repair);
    assert.deepEqual(
      records.map((r) => [r.id, r.kind, r.created_by]),
      [[record_id, "mark", p.person("Luis")]],
    );
  });
});
