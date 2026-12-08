import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createRecord, setAuditContext, withActor } from "@hum/db";
import {
  DEFAULT_TIME_CATEGORIES,
  timeSheet,
  type WorkOrderHold,
  type WorkOrderTime,
  workOrderHoldOf,
  workOrderTimeOf,
} from "@hum/session";
import type { Change, Json, Receipt } from "@hum/sync";
import { FaultInjectingTransport } from "@hum/sync/testing";
import {
  labourSettingOf,
  logTime,
} from "../../mobile/src/work-orders/store.ts";
import { REVIEW_UNDO_GRACE_MS } from "../src/sync.ts";
import {
  noCloseOutRequired,
  readyToSchedule,
  startSyncHarness,
} from "./sync-harness.ts";

// On hold and each person's time from phones (#158): holds, resumes, undos
// and time entries sync like other work order changes; time is only ever
// added and never goes to the Conflict Inbox or the review queue.

async function setUp() {
  let skew = 0;
  const h = await startSyncHarness({ now: () => Date.now() + skew });
  const supervisor = await h.person("Sam Kim");
  const dana = await h.person("Dana Reyes");
  const marco = await h.person("Marco Velez");
  const ahmed = await h.person("Ahmed Siddiqui");
  const planner = await h.person("Priya Nair");
  const site = await h.createSite("Dallas Plant 02", []);
  // Not about close-out (#162): its work types require none.
  await noCloseOutRequired(h.pool, site.id);
  const wo = await withActor(h.pool, h.admin, async (tx) => {
    for (const [person, role] of [
      [dana, "Technician"],
      [marco, "Team lead"],
      [ahmed, "Technician"],
      [planner, "Planner"],
      [supervisor, "Supervisor"],
    ] as const)
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: person,
        roles: [role],
      });
    const roof = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Roof",
    });
    return roof.id;
  });
  const order = await withActor(h.pool, planner, async (tx) => {
    const made = await createRecord(tx, "work_order", {
      site_id: site.id,
      location_id: wo,
      title: "Replace inlet filter on AC-02",
      work_type: "corrective",
      status: "approved",
      urgency: "normal",
      priority: 3,
      target_from: new Date().toISOString(),
      finish_by: new Date(Date.now() + 86_400_000).toISOString(),
      lead_id: dana,
      assignee_ids: JSON.stringify([marco]),
    });
    return made.id;
  });
  await withActor(h.pool, planner, async (tx) => {
    await tx.client.query(
      "UPDATE work_order SET status = 'planned' WHERE id = $1",
      [order],
    );
  });
  await readyToSchedule(h.pool, planner, order);
  for (const status of ["scheduled", "in_progress"])
    await withActor(h.pool, dana, async (tx) => {
      await tx.client.query("UPDATE work_order SET status = $2 WHERE id = $1", [
        order,
        status,
      ]);
    });
  const identity = async (person: string) => {
    const session = await h.signIn(person);
    return {
      person_id: person,
      device_id: session.device_id,
      client: "phone" as const,
    };
  };
  const send = async (
    person: string,
    change: Partial<Change> &
      Pick<Change, "table" | "record_id" | "op" | "fields">,
  ): Promise<Receipt> => {
    const [receipt] = await h.sync.push(await identity(person), [
      {
        change_id: randomUUID(),
        site_id: site.id,
        base: {},
        made_at: new Date().toISOString(),
        ...change,
      } as Change,
    ]);
    assert.ok(receipt);
    return receipt;
  };
  const time = (
    person: string,
    fields: Record<string, Json>,
    more: Partial<Change> = {},
  ) =>
    send(person, {
      table: "work_order_time",
      record_id: randomUUID(),
      op: "create",
      fields: { work_order_id: order, person_id: person, ...fields },
      ...more,
    });
  const read = async () => {
    const holds = await h.pool.query(
      "SELECT * FROM work_order_hold WHERE work_order_id = $1 ORDER BY created_at",
      [order],
    );
    const times = await h.pool.query(
      "SELECT * FROM work_order_time WHERE work_order_id = $1",
      [order],
    );
    const status = await h.pool.query<{ status: string }>(
      "SELECT status FROM work_order WHERE id = $1",
      [order],
    );
    return {
      status: status.rows[0]?.status,
      holds: holds.rows.map(workOrderHoldOf) as WorkOrderHold[],
      time: times.rows.map(workOrderTimeOf) as WorkOrderTime[],
    };
  };
  const pastUndo = () => {
    skew += REVIEW_UNDO_GRACE_MS + 1;
    return h.sync.finalizeDue();
  };
  /** Moves the work order on as `person`, with a reason where one is needed. */
  const move = (person: string, status: string, reason = "") =>
    withActor(h.pool, person, async (tx) => {
      await tx.client.query("SELECT set_config('hum.reason', $1, true)", [
        reason,
      ]);
      await tx.client.query("UPDATE work_order SET status = $2 WHERE id = $1", [
        order,
        status,
      ]);
    });
  const supervisorToken = (await h.signIn(supervisor)).token;
  const detail = async () => {
    const res = await h.app.request(
      `http://hum.test/api/work-orders/${order}`,
      {
        headers: h.bearer(supervisorToken),
      },
    );
    return (await res.json()) as {
      work_order: { status: string };
      late_time: Array<{
        review_id: string;
        person_id: string;
        kind: string;
        late_reason: string;
        status: string;
      }>;
    };
  };
  /** The work order's Activity titles, oldest first, as the Supervisor reads them. */
  const activity = async () => {
    const res = await h.app.request(
      `http://hum.test/api/sites/${site.id}/audit?${new URLSearchParams({ table: "work_order", record: order })}`,
      { headers: h.bearer(supervisorToken) },
    );
    const body = (await res.json()) as {
      entries?: Array<{ table: string; action: string }>;
    };
    assert.equal(res.status, 200, JSON.stringify(body));
    return (body.entries ?? [])
      .filter((e) => e.table === "work_order_time")
      .map((e) => e.action)
      .reverse();
  };
  return {
    h,
    site,
    order,
    dana,
    marco,
    ahmed,
    supervisor,
    planner,
    send,
    time,
    read,
    pastUndo,
    move,
    detail,
    activity,
  };
}

/** The review queue entry a late receipt names. */
const lateId = (receipt: Receipt): string =>
  "review_id" in receipt ? String(receipt.review_id) : "";

const ago = (minutes: number) =>
  new Date(Date.now() - minutes * 60_000).toISOString();

test("offline time uses the site's chosen category, and entries from older phones use Normal", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const requestSite = await s.h.createSite(
    "Request Plant",
    [s.dana],
    ["Requester"],
  );
  const foreignSite = await s.h.createSite("Other Plant", []);
  const custom = {
    key: "callout",
    name: "Callout",
    multiplier: "2",
    retired_at: null,
    retired_by: null,
  };
  await withActor(s.h.pool, s.h.admin, async (tx) => {
    for (const site of [s.site, requestSite, foreignSite])
      await createRecord(tx, "site_labour_setting", {
        site_id: site.id,
        categories: JSON.stringify([...DEFAULT_TIME_CATEGORIES, custom]),
      });
    await setAuditContext(tx, { role: { role: "Admin", company: true } });
    await tx.client.query(
      `INSERT INTO labour_rate (site_id, kind, effective_from, rate)
       SELECT id, 'site_default', (now() AT TIME ZONE time_zone)::date, 40
       FROM site WHERE id = $1`,
      [s.site.id],
    );
  });

  let offline = false;
  let faults!: FaultInjectingTransport;
  const phone = await s.h.device(
    s.dana,
    "time",
    (inner) => {
      faults = new FaultInjectingTransport(inner);
      return faults;
    },
    undefined,
    () => offline,
  );
  const fallback = labourSettingOf(phone.store, s.site.id);
  assert.equal(fallback.version, 0);
  assert.deepEqual(fallback.categories, [...DEFAULT_TIME_CATEGORIES]);
  await phone.engine.pull();
  assert.ok(phone.store.record("site", requestSite.id));
  assert.equal(phone.store.record("site", foreignSite.id), undefined);
  assert.deepEqual(
    phone.store.records("site_labour_setting").map((r) => r.site_id),
    [s.site.id],
  );
  const setting = labourSettingOf(phone.store, s.site.id);
  const selected = setting.categories.find((c) => c.key === custom.key);
  assert.ok(selected);
  assert.deepEqual(selected, custom);
  assert.equal(setting.labour_cost_open, false);
  assert.equal(labourSettingOf(phone.store, requestSite.id).version, 0);
  assert.equal(labourSettingOf(phone.store, foreignSite.id).version, 0);

  offline = true;
  faults.setProfile({ offline });
  const order = { id: s.order, site_id: s.site.id };
  const callout = {
    kind: "manual",
    started_at: ago(20),
    ended_at: ago(10),
    category: selected.key,
  } as const;
  const manual = logTime(phone.store, order, s.dana, callout);
  const start = logTime(phone.store, order, s.dana, {
    kind: "start",
    at: ago(9),
  });
  const stop = logTime(phone.store, order, s.dana, {
    kind: "stop",
    at: ago(5),
    category: selected.key,
  });
  const old = logTime(phone.store, order, s.dana, {
    kind: "manual",
    started_at: ago(30),
    ended_at: ago(25),
  });
  assert.ok(manual.ok && start.ok && stop.ok && old.ok);
  assert.equal(await phone.engine.push(), false);
  phone.restart();
  assert.deepEqual(
    phone.store
      .outbox()
      .map(({ change }) => [change.fields.category, change.made_offline]),
    [
      [custom.key, true],
      [undefined, true],
      [custom.key, true],
      [undefined, true],
    ],
  );
  offline = false;
  faults.setProfile({ offline });
  await phone.engine.syncUntilDrained();
  assert.deepEqual(phone.store.notApplied(), []);
  assert.equal(phone.store.pendingCount(), 0);

  const costs = await s.h.pool.query<{
    time_id: string;
    category_key: string | null;
    multiplier: string | null;
  }>(
    `SELECT time_id, category_key, multiplier::text FROM work_order_time_cost
     WHERE work_order_id = $1`,
    [s.order],
  );
  assert.deepEqual(
    new Map(
      costs.rows.map((row) => [
        row.time_id,
        [row.category_key, row.multiplier],
      ]),
    ),
    new Map([
      [manual.id, [custom.key, "2.00"]],
      [start.id, [null, null]],
      [stop.id, [custom.key, "2.00"]],
      [old.id, ["normal", "1.00"]],
    ]),
  );
  for (const table of [
    "labour_rate",
    "work_order_time_cost",
    "time_category_multiplier",
  ])
    assert.deepEqual(phone.store.records(table), [], table);
  const pulled = phone.store.record("work_order_time", manual.id);
  assert.ok(pulled);
  for (const field of [
    "category",
    "category_key",
    "multiplier",
    "rate",
    "amount",
  ])
    assert.ok(!(field in pulled.data), field);

  const invalidId = randomUUID();
  const invalid = await s.time(
    s.dana,
    { ...callout, category: "removed" },
    {
      record_id: invalidId,
      made_offline: true,
    },
  );
  assert.equal(
    invalid.outcome === "refused" && invalid.detail,
    "work_order_time_category_invalid",
  );
  const invalidTime = await s.h.pool.query(
    "SELECT id FROM work_order_time WHERE id = $1",
    [invalidId],
  );
  assert.equal(invalidTime.rowCount, 0);
  const startWithCategory = await s.time(s.dana, {
    kind: "start",
    started_at: ago(3),
    category: custom.key,
  });
  assert.equal(
    startWithCategory.outcome === "refused" && startWithCategory.detail,
    "bad_request",
  );
});

test("a phone's hold, made with no signal, stops every timer on Hum where it began; resume and Undo sync as commands", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  assert.equal(
    (await s.time(s.dana, { kind: "start", started_at: ago(60) })).outcome,
    "applied",
  );
  assert.equal(
    (await s.time(s.marco, { kind: "start", started_at: ago(50) })).outcome,
    "applied",
  );
  // Someone else's time is refused; so is time from someone not assigned.
  const forMarco = await s.send(s.dana, {
    table: "work_order_time",
    record_id: randomUUID(),
    op: "create",
    fields: {
      work_order_id: s.order,
      person_id: s.marco,
      kind: "stop",
      ended_at: ago(1),
    },
  });
  assert.equal(forMarco.outcome, "refused");
  const ahmed = await s.time(s.ahmed, { kind: "start", started_at: ago(5) });
  assert.equal(ahmed.outcome, "refused");
  assert.equal(ahmed.detail, "work_order_not_assigned");

  const holdId = randomUUID();
  const sentAt = Date.now();
  const held = await s.send(s.dana, {
    table: "work_order",
    record_id: s.order,
    op: "command",
    fields: {
      kind: "hold",
      from: "in_progress",
      hold_id: holdId,
      reason_key: "parts",
      note: null,
    },
    made_at: ago(20),
    made_offline: true,
  });
  assert.equal(held.outcome, "applied");
  let now = await s.read();
  assert.equal(now.status, "on_hold");
  const hold = now.holds[0];
  // Never before the status it left began, never after it reached Hum.
  assert.ok(Date.parse(hold?.started_at ?? "") < sentAt);

  const stops = now.time.filter((e) => e.kind === "stop");
  assert.equal(stops.length, 2);
  assert.ok(
    stops.every((e) => e.hold_id === holdId && e.created_by === s.dana),
  );

  // Undo from a phone after its Undo time is refused; Resume brings it back.
  const resumed = await s.send(s.marco, {
    table: "work_order",
    record_id: s.order,
    op: "command",
    fields: { kind: "resume", hold_id: holdId },
  });
  assert.equal(resumed.outcome, "applied");
  now = await s.read();
  assert.equal(now.status, "in_progress");
  const sheet = timeSheet(now.time, now.holds, new Date().toISOString());
  for (const p of sheet.people)
    assert.equal(p.running, null, "resume starts no timer");

  // Marco starts his own again, then a hold and its Undo: still running.
  assert.equal(
    (await s.time(s.marco, { kind: "start", started_at: ago(0) })).outcome,
    "applied",
  );

  // A phone's Undo straight after its hold uploaded.
  const second = randomUUID();
  await s.send(s.marco, {
    table: "work_order",
    record_id: s.order,
    op: "command",
    fields: {
      kind: "hold",
      from: "in_progress",
      hold_id: second,
      reason_key: "vendor",
      note: null,
    },
  });
  const undone = await s.send(s.marco, {
    table: "work_order",
    record_id: s.order,
    op: "command",
    fields: { kind: "undo_hold", hold_id: second },
  });
  assert.equal(undone.outcome, "applied");
  now = await s.read();
  assert.equal(now.status, "in_progress");
  assert.equal(now.holds.at(-1)?.end_kind, "undone");
  const after = timeSheet(now.time, now.holds, new Date().toISOString());
  assert.notEqual(
    after.people.find((p) => p.person_id === s.marco)?.running,
    null,
  );
  const conflicts = await s.h.pool.query("SELECT 1 FROM sync_conflict");
  assert.equal(conflicts.rowCount, 0, "no Conflict Inbox, no review queue");
});

test("a phone's Complete made with no signal stops every timer on Hum where it was made; a stop or start from a phone that hadn't seen it adds no time after it (#383)", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  await s.time(s.dana, { kind: "start", started_at: ago(60) });
  await s.time(s.marco, { kind: "start", started_at: ago(50) });
  const madeAt = ago(10);
  const done = await s.send(s.dana, {
    table: "work_order",
    record_id: s.order,
    op: "command",
    fields: { kind: "complete", from: "in_progress" },
    made_at: madeAt,
    made_offline: true,
  });
  assert.equal(done.outcome, "applied", JSON.stringify(done));
  let now = await s.read();
  assert.equal(now.status, "complete");
  const completed = now.time.filter((e) => e.stop_reason === "completed");
  assert.deepEqual(
    completed.map((e) => [e.person_id, e.ended_at, e.created_by]).sort(),
    [
      [s.dana, madeAt, s.dana],
      [s.marco, madeAt, s.dana],
    ].sort(),
  );
  const audit = await s.h.pool.query<{ made_offline: boolean }>(
    `SELECT made_offline FROM audit_entry
     WHERE table_name = 'work_order_time' AND after_value ->> 'stop_reason' = 'completed'`,
  );
  assert.deepEqual(
    audit.rows.map((r) => r.made_offline),
    [true, true],
  );

  // Marco's phone hadn't seen it: his stop is kept as entered, adds nothing.
  const late = await s.time(
    s.marco,
    { kind: "stop", ended_at: ago(5), stop_reason: "stopped_by_me" },
    { made_offline: true },
  );
  assert.equal(late.outcome, "applied", JSON.stringify(late));
  // The Supervisor's offline start from before Complete stops where it did.
  const start = await s.time(
    s.supervisor,
    { kind: "start", started_at: ago(30) },
    { made_offline: true },
  );
  assert.equal(start.outcome, "applied", JSON.stringify(start));
  now = await s.read();
  const sheet = timeSheet(now.time, now.holds, new Date().toISOString());
  const minutes = (person: string) =>
    Math.round(
      (sheet.people.find((p) => p.person_id === person)?.total_ms ?? 0) /
        60_000,
    );
  assert.equal(minutes(s.dana), 50);
  assert.equal(minutes(s.marco), 40, "nothing after Complete");
  assert.equal(minutes(s.supervisor), 20);
  for (const p of sheet.people) assert.equal(p.running, null);
  const own = now.time.find(
    (e) => e.person_id === s.supervisor && e.kind === "stop",
  );
  assert.equal(own?.stop_reason, "completed");
  assert.equal(own?.ended_at, madeAt);
  assert.equal(own?.created_by, s.supervisor);

  // A start after Complete is normal work (WO rule 18): it runs.
  const after = await s.time(
    s.marco,
    { kind: "start", started_at: ago(1) },
    { made_offline: true },
  );
  assert.equal(after.outcome, "applied");
  now = await s.read();
  assert.notEqual(
    timeSheet(now.time, now.holds, new Date().toISOString()).people.find(
      (p) => p.person_id === s.marco,
    )?.running,
    null,
  );
  const titles = await s.activity();
  assert.equal(
    titles.filter((a) => a === "Timer stopped by Complete").length,
    3,
    titles.join(", "),
  );
  assert.ok(titles.includes("Timer stopped"), titles.join(", "));
  const conflicts = await s.h.pool.query("SELECT 1 FROM sync_conflict");
  assert.equal(conflicts.rowCount, 0, "no Conflict Inbox, no review queue");
});

test("a delayed Complete caps an already synced timer and an old stop leaves a newer timer running (#383)", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const restartedAt = ago(30);
  const completedAt = ago(10);
  const newerStart = ago(2);
  const oldStop = ago(3);
  const offline = { made_offline: true };
  const time = async (fields: Record<string, Json>) => {
    const receipt = await s.time(s.marco, fields, offline);
    assert.equal(receipt.outcome, "applied", JSON.stringify(receipt));
  };
  await time({ kind: "start", started_at: ago(40) });
  await time({ kind: "stop", ended_at: restartedAt });
  await time({ kind: "start", started_at: restartedAt });
  await time({ kind: "stop", ended_at: ago(5) });
  const beforeArrival = await s.time(
    s.dana,
    { kind: "start", started_at: ago(4) },
    offline,
  );
  assert.equal(beforeArrival.outcome, "applied", JSON.stringify(beforeArrival));
  const done = await s.send(s.dana, {
    table: "work_order",
    record_id: s.order,
    op: "command",
    fields: { kind: "complete", from: "in_progress" },
    made_at: completedAt,
    ...offline,
  });
  assert.equal(done.outcome, "applied", JSON.stringify(done));
  await time({ kind: "start", started_at: newerStart });
  await time({ kind: "stop", ended_at: oldStop });

  const state = await s.read();
  const sheet = timeSheet(state.time, state.holds, new Date().toISOString());
  const completer = sheet.people.find((p) => p.person_id === s.dana);
  assert.equal(completer?.running, null);
  assert.equal(completer?.total_ms, 0);
  assert.equal(completer?.intervals[0]?.stop_reason, "completed");
  const person = sheet.people.find((p) => p.person_id === s.marco);
  assert.equal(person?.running, newerStart);
  assert.deepEqual(
    person?.intervals.map((i) => [i.ended_at, i.stop_reason]),
    [
      [restartedAt, "stopped_by_me"],
      [completedAt, "completed"],
      [null, null],
    ],
  );
});

test("Hum alone writes a Complete's stops: not for someone else's running timer outside a move into Complete, and never on work that isn't Complete (#383)", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  await s.time(s.marco, { kind: "start", started_at: ago(30) });
  const stopFor = (person: string, by: string) =>
    withActor(s.h.pool, by, (tx) =>
      createRecord(tx, "work_order_time", {
        site_id: s.site.id,
        work_order_id: s.order,
        person_id: person,
        kind: "stop",
        ended_at: ago(1),
        stop_reason: "completed",
      }),
    );
  await assert.rejects(stopFor(s.marco, s.marco), /work_order_time_invalid/);
  await s.move(s.dana, "complete");
  // Complete in an earlier transaction: Dana can't stop Marco's timer now.
  await assert.rejects(stopFor(s.marco, s.dana), /work_order_time_not_own/);
  // In the move's own transaction, only for a timer that runs.
  await s.move(s.supervisor, "in_progress", "Not finished");
  await assert.rejects(
    withActor(s.h.pool, s.dana, async (tx) => {
      await tx.client.query(
        "UPDATE work_order SET status = 'complete' WHERE id = $1",
        [s.order],
      );
      await createRecord(tx, "work_order_time", {
        site_id: s.site.id,
        work_order_id: s.order,
        person_id: s.ahmed,
        kind: "stop",
        ended_at: ago(1),
        stop_reason: "completed",
      });
    }),
    /work_order_time_not_own/,
  );
  await withActor(s.h.pool, s.dana, async (tx) => {
    await tx.client.query(
      "UPDATE work_order SET status = 'complete' WHERE id = $1",
      [s.order],
    );
    await createRecord(tx, "work_order_time", {
      site_id: s.site.id,
      work_order_id: s.order,
      person_id: s.marco,
      kind: "stop",
      ended_at: ago(1),
      stop_reason: "completed",
    });
  });
  const now = await s.read();
  assert.equal(now.time.filter((e) => e.stop_reason === "completed").length, 1);
});

test("offline time that overlaps a hold is kept exactly as entered and reads as logged while on hold", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  await s.time(s.dana, { kind: "start", started_at: ago(90) });
  const holdId = randomUUID();
  await s.send(s.marco, {
    table: "work_order",
    record_id: s.order,
    op: "command",
    fields: {
      kind: "hold",
      from: "in_progress",
      hold_id: holdId,
      reason_key: "approval",
      note: null,
    },
  });

  // Dana's phone never saw the hold: she stopped her timer later.
  const stop = await s.time(
    s.dana,
    { kind: "stop", ended_at: new Date(Date.now() + 1000).toISOString() },
    { made_offline: true },
  );
  assert.equal(stop.outcome, "applied");
  // Marco started his timer on a phone that hadn't seen the hold, before it.
  const early = await s.time(
    s.marco,
    { kind: "start", started_at: ago(30) },
    { made_offline: true },
  );
  assert.equal(early.outcome, "applied");
  // Online, no timer starts while on hold.
  const online = await s.time(s.marco, { kind: "start", started_at: ago(0) });
  assert.equal(online.outcome, "refused");
  assert.equal(online.detail, "work_order_on_hold");
  // Time added by hand during the hold is kept.
  const manual = await s.time(
    s.marco,
    { kind: "manual", started_at: ago(-0.05), ended_at: ago(-1) },
    { made_offline: true },
  );
  assert.equal(manual.outcome, "applied");

  const now = await s.read();
  const sheet = timeSheet(
    now.time,
    now.holds,
    new Date(Date.now() + 5000).toISOString(),
  );
  const dana = sheet.people.find((p) => p.person_id === s.dana);
  assert.equal(dana?.running, null);
  assert.equal(dana?.intervals.length, 1, "kept as entered, never trimmed");
  assert.equal(dana?.intervals[0]?.while_on_hold, true);
  const marco = sheet.people.find((p) => p.person_id === s.marco);
  assert.equal(marco?.running, null, "the hold stopped his earlier start");
  assert.equal(marco?.stopped?.hold_id, holdId);
  assert.ok(marco?.intervals.some((i) => i.manual && i.while_on_hold));
  assert.deepEqual(
    now.time
      .filter((e) => e.kind === "stop")
      .map((e) => [e.person_id === s.dana ? "dana" : "marco", e.stop_reason])
      .sort(),
    [
      ["dana", "hold"],
      ["dana", "stopped_by_me"],
      ["marco", "hold"],
    ],
    "a stop Hum writes for a hold says hold; the phone's own says by them",
  );
  // The Activity says so too, for the time that overlaps the hold.
  assert.deepEqual(await s.activity(), [
    "Timer started",
    "Timer stopped by On hold",
    "Timer stopped · logged while on hold",
    "Timer started",
    "Timer stopped by On hold",
    "Time added · logged while on hold",
  ]);
  const conflicts = await s.h.pool.query("SELECT 1 FROM sync_conflict");
  assert.equal(conflicts.rowCount, 0);
});

test("a delayed offline start is stopped at a historical hold after Resume and on Cancelled work after review", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const holdId = randomUUID();
  const orderCommand = (fields: Record<string, Json>) =>
    s.send(s.dana, {
      table: "work_order",
      record_id: s.order,
      op: "command",
      fields,
    });
  assert.equal(
    (
      await orderCommand({
        kind: "hold",
        from: "in_progress",
        hold_id: holdId,
        reason_key: "parts",
        note: null,
      })
    ).outcome,
    "applied",
  );
  assert.equal(
    (await orderCommand({ kind: "resume", hold_id: holdId })).outcome,
    "applied",
  );
  const startedAt = ago(30);
  const delayed = (person: string) =>
    s.time(
      person,
      { kind: "start", started_at: startedAt },
      { made_offline: true },
    );
  assert.equal((await delayed(s.dana)).outcome, "applied");

  await s.move(s.planner, "cancelled", "Unit replaced");
  const late = await delayed(s.marco);
  assert.equal(late.outcome, "late");
  const decision = await s.send(s.supervisor, {
    table: "sync_conflict",
    record_id: lateId(late),
    op: "command",
    fields: { kind: "accept", seen: 0 },
  });
  assert.equal(decision.outcome, "applied");
  await s.pastUndo();
  const { status, time, holds } = await s.read();
  assert.equal(status, "cancelled");
  const sheet = timeSheet(time, holds, new Date().toISOString());
  const stoppedAt = holds[0]?.started_at;
  for (const person of [s.dana, s.marco]) {
    const timer = sheet.people.find((p) => p.person_id === person);
    assert.equal(timer?.running, null);
    assert.deepEqual(timer?.stopped, { at: stoppedAt, hold_id: holdId });
    assert.equal(timer?.intervals[0]?.started_at, startedAt);
    assert.equal(timer?.intervals[0]?.ended_at, stoppedAt);
  }
});

test("late offline time (after Close or Cancel, or after access ended) goes to the review queue whole, never refused; accepting files it as entered (WO rule 18)", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const review = (receipt: Receipt) =>
    s.h.pool.query<{
      table_name: string;
      route: string;
      late_reason: string;
      status: string;
      resolution: string | null;
    }>("SELECT * FROM sync_conflict WHERE id = $1", [lateId(receipt)]);
  const decide = (review_id: string, fields: Record<string, Json>) =>
    s.send(s.supervisor, {
      table: "sync_conflict",
      record_id: review_id,
      op: "command",
      fields,
    });
  const filed = async (id: string) =>
    (
      await s.h.pool.query(
        "SELECT kind, started_at, ended_at, created_by FROM work_order_time WHERE id = $1",
        [id],
      )
    ).rows[0];

  // Queued before Dana's access ended, sent after it was restored.
  await withActor(s.h.pool, s.h.admin, (tx) =>
    tx.client.query(
      "UPDATE person SET access_generation = access_generation + 1 WHERE id = $1",
      [s.dana],
    ),
  );
  const ended = await s.time(
    s.dana,
    { kind: "manual", started_at: ago(120), ended_at: ago(110) },
    { made_offline: true, access: 0 },
  );
  assert.equal(ended.outcome, "late");
  assert.equal((await review(ended)).rows[0]?.late_reason, "access_ended");

  // After Close: kept, shown on the record, never applied silently.
  await s.move(s.dana, "complete");
  await s.move(s.supervisor, "closed");
  const closedId = randomUUID();
  const entered = { started_at: ago(100), ended_at: ago(90) };
  const afterClose = await s.time(
    s.dana,
    { kind: "manual", ...entered, category: "overtime" },
    { record_id: closedId, made_offline: true },
  );
  assert.equal(afterClose.outcome, "late");
  const row = (await review(afterClose)).rows[0];
  assert.equal(row?.route, "review_queue");
  assert.equal(row?.table_name, "work_order_time");
  assert.equal(row?.late_reason, "closed");
  assert.equal(await filed(closedId), undefined);
  const shown = await s.detail();
  assert.deepEqual(
    shown.late_time.map((l) => [l.kind, l.late_reason, l.status]).sort(),
    [
      ["manual", "access_ended", "open"],
      ["manual", "closed", "open"],
    ],
  );

  // Accepting files it as entered; on Closed work, as a reopen (WO rule 18).
  assert.equal(
    (await decide(lateId(afterClose), { kind: "accept", seen: 0 })).outcome,
    "applied",
  );
  await s.pastUndo();
  const kept = await filed(closedId);
  assert.equal(kept?.created_by, s.dana);
  assert.equal(new Date(kept?.started_at).toISOString(), entered.started_at);
  assert.equal(new Date(kept?.ended_at).toISOString(), entered.ended_at);
  const cost = await s.h.pool.query(
    "SELECT category_key, multiplier::text FROM work_order_time_cost WHERE time_id = $1",
    [closedId],
  );
  assert.deepEqual(cost.rows, [
    { category_key: "overtime", multiplier: "1.50" },
  ]);
  assert.equal((await s.read()).status, "in_progress");
  const reopened = await s.h.pool.query<{ reason: string }>(
    "SELECT reason FROM work_order_event WHERE work_order_id = $1 AND kind = 'reopened'",
    [s.order],
  );
  assert.equal(reopened.rows[0]?.reason, "Late offline entry");

  // After Cancel: rejecting keeps the entry; accepting attaches the time and
  // the status never changes.
  await s.move(s.planner, "cancelled", "Unit replaced");
  const rejectedId = randomUUID();
  const toReject = await s.time(
    s.dana,
    { kind: "manual", started_at: ago(80), ended_at: ago(70) },
    { record_id: rejectedId, made_offline: true },
  );
  assert.equal(toReject.outcome, "late");
  assert.equal((await review(toReject)).rows[0]?.late_reason, "cancelled");
  await decide(lateId(toReject), {
    kind: "reject",
    reason: "Not on this job",
  });
  await s.pastUndo();
  assert.equal((await review(toReject)).rows[0]?.resolution, "rejected");
  assert.equal(await filed(rejectedId), undefined);

  const attachedId = randomUUID();
  const toAttach = await s.time(
    s.dana,
    { kind: "manual", started_at: ago(60), ended_at: ago(50) },
    { record_id: attachedId, made_offline: true },
  );
  await decide(lateId(toAttach), { kind: "accept", seen: 0 });
  await s.pastUndo();
  assert.equal((await review(toAttach)).rows[0]?.resolution, "accepted");
  assert.equal((await filed(attachedId))?.kind, "manual");
  assert.equal((await s.read()).status, "cancelled");

  const inbox = await s.h.pool.query(
    "SELECT 1 FROM sync_conflict WHERE route = 'conflict_inbox'",
  );
  assert.equal(inbox.rowCount, 0, "never the Conflict Inbox");
});

test("a phone's timer stop carries why it stopped; a phone can't claim a hold or Complete stopped it (#161)", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  await s.time(s.dana, { kind: "start", started_at: ago(60) });
  for (const stop_reason of ["hold", "completed", "lunch"]) {
    const refused = await s.time(
      s.dana,
      { kind: "stop", ended_at: ago(40), stop_reason },
      { made_offline: true },
    );
    assert.equal(refused.outcome, "refused", stop_reason);
  }
  const switched = await s.time(
    s.dana,
    { kind: "stop", ended_at: ago(30), stop_reason: "switched" },
    { made_offline: true },
  );
  assert.equal(switched.outcome, "applied");
  const now = await s.read();
  assert.deepEqual(
    now.time.filter((e) => e.kind === "stop").map((e) => e.stop_reason),
    ["switched"],
  );
  assert.deepEqual(await s.activity(), [
    "Timer started",
    "Timer paused for another work order",
  ]);
});
