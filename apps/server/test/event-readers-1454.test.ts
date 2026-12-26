import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import {
  createRecord,
  removeRecord,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import { dayIn, labelToken, type WorkOrder } from "@hum/session";
import pg from "pg";
import { type ReadEvent, readEvents } from "../src/event-readers.ts";
import { emitEvent } from "../src/events.ts";
import { dispatchEvents, pruneNotifications } from "../src/notifications.ts";
import {
  createPurchasingService,
  signedInPurchasing,
} from "../src/purchasing.ts";
import { purchasePhoneData } from "./purchase-phone-data.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

let h: SyncHarness;
let site: string;
let planner: string;
let tech: string;
let plannerToken: string;
let motor: string;

before(async () => {
  h = await startSyncHarness();
  planner = await h.person("Priya Nair");
  tech = await h.person("Dana Reyes");
  site = (await h.createSite("Example Plant 02", [planner], ["Planner"])).id;
  await withActor(h.pool, h.admin, async (tx) => {
    await createRecord(tx, "site_member", {
      site_id: site,
      person_id: tech,
      roles: ["Technician"],
    });
    const line = await createRecord(tx, "location", {
      site_id: site,
      name: "Line 3",
    });
    motor = (
      await createRecord(tx, "asset", {
        site_id: site,
        name: "Drive Motor M-304",
        location_id: line.id,
      })
    ).id;
  });
  plannerToken = (await h.signIn(planner)).token;
  // The reference locks the event's row, as a webhook's delivery row will.
  await h.pool.query(
    `CREATE TABLE test_effect (reader text NOT NULL, event_id uuid NOT NULL REFERENCES hum_event(id))`,
  );
  await h.pool.query("GRANT SELECT, INSERT ON test_effect TO PUBLIC");
});
after(() => h.close());

async function call(method: string, path: string, body: unknown) {
  const res = await h.app.request(`http://hum.test${path}`, {
    method,
    headers: {
      ...h.bearer(plannerToken),
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
  assert.ok(res.ok, await res.clone().text());
  return res.json();
}

async function createOrder(title: string): Promise<WorkOrder> {
  const made = (await call("POST", `/api/sites/${site}/work-orders`, {
    asset_id: motor,
    location_id: null,
    title,
    work_type: "corrective",
    sub_type_id: null,
    description: null,
    estimated_hours: 2,
    urgency: "normal",
  })) as { work_order: WorkOrder };
  return made.work_order;
}

const assign = (order: string, lead: string | null) =>
  call("PATCH", `/api/work-orders/${order}`, { lead_id: lead });

type StoredEvent = ReadEvent & { payload: unknown };

const eventsOn = async (record: string, pool = h.pool) =>
  (
    await pool.query<StoredEvent>(
      "SELECT * FROM hum_event WHERE record_id = $1 ORDER BY created_at",
      [record],
    )
  ).rows;

const fieldsOf = (
  event: Pick<ReadEvent, "changes"> | undefined,
  table: string,
) => event?.changes?.find((c) => c.table === table)?.fields;

const siteEvent = (tx: Parameters<typeof emitEvent>[0]) =>
  emitEvent(tx, {
    kind: "pm_work_orders_summary",
    siteId: site,
    recordId: site,
  });

const addReader = (name: string) =>
  h.appPool.query("SELECT hum_add_event_reader($1)", [name]);

const keep = (reader: string) => (client: pg.PoolClient, event: ReadEvent) =>
  client
    .query("INSERT INTO test_effect (reader, event_id) VALUES ($1, $2)", [
      reader,
      event.id,
    ])
    .then(() => {});

const kept = async (reader: string) =>
  (
    await h.pool.query<{ event_id: string }>(
      "SELECT event_id FROM test_effect WHERE reader = $1 ORDER BY event_id",
      [reader],
    )
  ).rows.map((r) => r.event_id);

test("an event names who, when and where, with each changed detail before and after", async () => {
  const order = await createOrder("Inspect the drive motor");
  await assign(order.id, tech);
  const [, event] = await eventsOn(order.id);
  assert.ok(event);
  assert.deepEqual(
    [
      event.kind,
      event.record_table,
      event.site_id,
      event.actor,
      event.actor_person_id,
      event.actor_role,
      event.source,
      event.made_offline,
      event.made_at,
    ],
    [
      "work_assigned",
      "work_order",
      site,
      planner,
      planner,
      "Planner",
      "person",
      false,
      null,
    ],
  );
  assert.ok(event.created_at instanceof Date);
  const entry = await h.pool.query<{ id: string }>(
    "SELECT max(id) AS id FROM audit_entry WHERE table_name = 'work_order' AND record_id = $1",
    [order.id],
  );
  assert.deepEqual(event.changes, [
    {
      table: "work_order",
      record_id: order.id,
      audit_entry_id: Number(entry.rows[0]?.id),
      site_id: site,
      fields: { lead_id: { before: null, after: tech } },
    },
  ]);
  assert.deepEqual(
    event.payload,
    { person_ids: [tech], crew_id: null },
    "what notifications read stays apart and as it was",
  );
});

test("values keep their type, take in the other records the change wrote, and leave out what an earlier event reported", async () => {
  const order = await createOrder("Grease the motor bearings");
  const kinds = ["work_reopened", "work_cancelled", "work_rescheduled"];
  await withActor(h.appPool, planner, async (tx) => {
    await updateRecord(tx, "work_order", order.id, { estimated_hours: 3 });
    await updateRecord(tx, "work_order", order.id, {
      estimated_hours: 4.5,
      title: "Grease both bearings",
    });
    const placed = await createRecord(tx, "location", {
      site_id: site,
      name: "Spares cage",
    });
    await emitEvent(tx, {
      kind: "work_reopened",
      siteId: site,
      recordId: order.id,
      changed: [
        { table: "location", id: placed.id },
        { table: "asset", id: motor },
      ],
    });
    await removeRecord(tx, "location", placed.id);
    await updateRecord(tx, "work_order", order.id, { estimated_hours: null });
    await emitEvent(tx, {
      kind: "work_cancelled",
      siteId: site,
      recordId: order.id,
      changed: [{ table: "location", id: placed.id }],
    });
    await emitEvent(tx, {
      kind: "work_rescheduled",
      siteId: site,
      recordId: order.id,
    });
  });
  const [event, later, sameWrite] = (await eventsOn(order.id))
    .filter((e) => kinds.includes(e.kind))
    .sort((a, b) => kinds.indexOf(a.kind) - kinds.indexOf(b.kind));
  assert.deepEqual(fieldsOf(event, "work_order"), {
    estimated_hours: { before: 2, after: 4.5 },
    title: {
      before: "Grease the motor bearings",
      after: "Grease both bearings",
    },
  });
  assert.deepEqual(fieldsOf(event, "location")?.name, {
    before: null,
    after: "Spares cage",
  });
  assert.equal(
    fieldsOf(event, "asset"),
    undefined,
    "a record the transaction didn't write is left out",
  );
  const removed = fieldsOf(later, "location");
  assert.equal(removed?.deleted_at?.before, null);
  assert.ok(removed?.deleted_at?.after);
  assert.ok(!("name" in removed), "the first event told of the new location");
  const cleared = { estimated_hours: { before: 4.5, after: null } };
  assert.deepEqual(fieldsOf(later, "work_order"), cleared);
  assert.deepEqual(
    fieldsOf(sameWrite, "work_order"),
    cleared,
    "two events for one write both carry it",
  );
});

test("no secret reaches an event", async () => {
  const agent = await withActor(h.pool, h.admin, async (tx) => {
    const { rows } = await tx.client.query<{ organisation_id: string }>(
      "SELECT organisation_id FROM site WHERE id = $1",
      [site],
    );
    const organisation = rows[0]?.organisation_id as string;
    const person = await createRecord(tx, "person", {
      organisation_id: organisation,
      name: "Report Bot",
    });
    await createRecord(tx, "agent", {
      id: person.id,
      organisation_id: organisation,
    });
    const key = await createRecord(tx, "agent_key", {
      organisation_id: organisation,
      agent_id: person.id,
      key_hash: "a".repeat(64),
      last_four: "wxyz",
    });
    await emitEvent(tx, {
      kind: "agent_key_issued",
      siteId: null,
      organisationId: organisation,
      recordId: person.id,
      changed: [{ table: "agent_key", id: key.id }],
    });
    return person.id;
  });
  const [event] = await eventsOn(agent);
  const fields = fieldsOf(event, "agent_key");
  assert.deepEqual(fields?.last_four, { before: null, after: "wxyz" });
  assert.ok(fields && !("key_hash" in fields));
  assert.equal(
    event?.changes?.find((c) => c.table === "agent_key")?.site_id,
    null,
  );
});

test("an order's edit carries its terms before and after, though each edit stores new terms", async (t) => {
  const data = await purchasePhoneData();
  t.after(() => data.h.close());
  const { buyer, reviewer, site: at, fixture } = data;
  const purchasing = createPurchasingService({
    pool: data.h.appPool,
    policy: signedInPurchasing,
  });
  const sent = await purchasing.submit(buyer, at.id, {
    part_bin_id: fixture.placement.id,
    part_vendor_id: fixture.first.id,
    units: 8,
    jobs: [],
  });
  assert.ok("request" in sent, JSON.stringify(sent));
  const approved = await purchasing.decideRequest(
    reviewer,
    at.id,
    sent.request.id,
    sent.request.version,
    { decision: "approve", reason: null },
  );
  assert.ok("request" in approved, JSON.stringify(approved));
  const made = await purchasing.createOrder(
    buyer,
    at.id,
    sent.request.id,
    approved.request.version,
  );
  assert.ok("request" in made && made.request.order, JSON.stringify(made));
  const day = dayIn(at.time_zone, new Date(Date.now() + 9 * 86_400_000));
  const edited = await purchasing.editOrder(
    buyer,
    at.id,
    sent.request.id,
    made.request.order.version,
    { expected_date: day },
  );
  assert.ok("request" in edited, JSON.stringify(edited));
  const event = (await eventsOn(made.request.order.id, data.h.pool)).at(-1);
  assert.equal(event?.kind, "purchase_order_changed");
  const terms = fieldsOf(event, "purchase_terms");
  assert.deepEqual(Object.keys(terms ?? {}), ["expected_date"]);
  assert.equal(terms?.expected_date?.after, day);
  assert.notEqual(terms?.expected_date?.before, day);
});

for (const count of [0, 1, 2])
  test(`a request sent with ${count} photos carries each photo's details, and no address or token`, async () => {
    const id = randomUUID();
    const email = "requester@example.test";
    const photos = Array.from({ length: count }, () => {
      const photo = randomUUID();
      return {
        id: photo,
        byte_size: 1000,
        part_size: 65536,
        digest: createHash("sha256").update(photo).digest("hex"),
      };
    });
    const res = await h.app.request(
      "http://hum.test/api/public/requests",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          id,
          label: labelToken({ kind: "asset", id: motor }),
          description: "Motor is humming",
          email,
          photos,
        }),
      },
      { incoming: { socket: { remoteAddress: "192.0.2.10" } } },
    );
    assert.equal(res.status, 201, await res.clone().text());
    const { token } = (await res.json()) as { token: string };
    const [event, ...others] = await eventsOn(id);
    assert.deepEqual([event?.kind, others], ["request_waiting", []]);
    assert.deepEqual(event?.payload, {});
    assert.deepEqual(
      event?.changes?.map((c) => [c.table, c.record_id]),
      [["request", id], ...photos.map((p) => ["media", p.id])],
    );
    const made = (after: unknown) => ({ before: null, after });
    assert.deepEqual(
      event?.changes?.slice(1).map((c) => c.fields),
      photos.map((photo) => ({
        site_id: made(site),
        request_id: made(id),
        kind: made("photo"),
        mime_type: made("image/jpeg"),
        byte_size: made(photo.byte_size),
        part_size: made(photo.part_size),
        part_count: made(1),
        digest: made(photo.digest),
      })),
    );
    const stored = JSON.stringify(event);
    for (const secret of [email, token, "192.0.2.10"])
      assert.ok(!stored.includes(secret));
  });

test("a change made with no signal carries the time on the device and the time Hum received it", async () => {
  const order = await createOrder("Tighten the fan belt");
  const madeAt = new Date(Date.now() - 60 * 60 * 1000);
  const sent = Date.now();
  const pushed = (await call("POST", "/api/sync/push", {
    changes: [
      {
        change_id: randomUUID(),
        table: "work_order",
        record_id: order.id,
        site_id: site,
        op: "update",
        fields: { lead_id: tech },
        base: {},
        made_at: madeAt.toISOString(),
        made_offline: true,
      },
    ],
  })) as { receipts: { outcome: string }[] };
  assert.equal(pushed.receipts[0]?.outcome, "applied");
  const [, event] = await eventsOn(order.id);
  assert.equal(event?.kind, "work_assigned");
  assert.equal(event?.made_offline, true);
  assert.deepEqual(event?.made_at, madeAt);
  assert.ok((event?.created_at.getTime() ?? 0) >= sent - 1000);
});

test("an event and its change land together or not at all, and an import writes neither event nor reader row", async () => {
  const order = await createOrder("Check the guard");
  await addReader("together");
  await assert.rejects(
    withActor(h.appPool, planner, async (tx) => {
      await updateRecord(tx, "work_order", order.id, { title: "Changed" });
      await emitEvent(tx, {
        kind: "work_reopened",
        siteId: site,
        recordId: order.id,
      });
      throw new Error("stop");
    }),
    /stop/,
  );
  await assert.rejects(
    withActor(h.appPool, planner, async (tx) => {
      await updateRecord(tx, "work_order", order.id, { title: "Changed" });
      await emitEvent(tx, {
        kind: "work_reopened",
        siteId: randomUUID(),
        recordId: "not-an-id",
      });
    }),
  );
  await withActor(h.appPool, planner, async (tx) => {
    await setAuditContext(tx, { source: "import" });
    await emitEvent(tx, {
      kind: "work_reopened",
      siteId: site,
      recordId: order.id,
    });
  });
  assert.deepEqual(
    (await eventsOn(order.id)).map((e) => e.kind),
    ["work_order_created"],
  );
  const { rows } = await h.pool.query(
    "SELECT title FROM work_order WHERE id = $1",
    [order.id],
  );
  assert.deepEqual(rows, [{ title: "Check the guard" }]);
  assert.equal(await readEvents(h.appPool, "together", keep("together")), 0);
});

test("a second reader gets every event once: across servers, a crash, a restart and a late commit", async () => {
  await addReader("second");
  await addReader("second");
  const late = await h.appPool.connect();
  try {
    // Written first, committed last: a reader that kept its place by time or
    // order would pass it by.
    await late.query("BEGIN");
    await late.query("SELECT set_config('hum.actor', $1, true)", [planner]);
    await siteEvent({ client: late });
    for (let i = 0; i < 12; i++)
      await withActor(h.appPool, planner, (tx) => siteEvent(tx));

    const crash = new pg.Pool({ ...h.appPool.options, max: 1 });
    crash.on("connect", (client) => client.on("error", () => {}));
    await assert.rejects(
      readEvents(crash, "second", async (client, event) => {
        await keep("second")(client, event);
        const { rows } = await client.query<{ pid: number }>(
          "SELECT pg_backend_pid() AS pid",
        );
        await h.pool.query("SELECT pg_terminate_backend($1)", [rows[0]?.pid]);
        await client.query("SELECT 1");
      }),
    );
    await crash.end();
    assert.deepEqual(await kept("second"), []);

    const servers = [0, 1, 2].map(
      () => new pg.Pool({ ...h.appPool.options, max: 1 }),
    );
    const counts = await Promise.all(
      servers.map((pool) => readEvents(pool, "second", keep("second"))),
    );
    await Promise.all(servers.map((pool) => pool.end()));
    assert.equal(
      counts.reduce((a, b) => a + b, 0),
      12,
    );
    await late.query("COMMIT");
  } finally {
    late.release(true);
  }
  assert.equal(await readEvents(h.appPool, "second", keep("second")), 1);
  assert.equal(await readEvents(h.appPool, "second", keep("second")), 0);
  const all = await h.pool.query<{ id: string }>(
    "SELECT id FROM hum_event WHERE kind = 'pm_work_orders_summary' ORDER BY id",
  );
  assert.deepEqual(
    await kept("second"),
    all.rows.map((r) => r.id),
  );
});

test("a reader added while an event is being written waits for it, then gets every later event", async () => {
  const writer = await h.appPool.connect();
  let added = false;
  try {
    await writer.query("BEGIN");
    await writer.query("SELECT set_config('hum.actor', $1, true)", [planner]);
    await siteEvent({ client: writer });
    const adding = addReader("newcomer").then(() => {
      added = true;
    });
    let waiting = 0;
    while (waiting === 0 && !added)
      waiting = Number(
        (
          await h.pool.query<{ n: string }>(
            `SELECT count(*) AS n FROM pg_locks
             WHERE NOT granted AND relation = 'hum_event'::regclass`,
          )
        ).rows[0]?.n,
      );
    assert.equal(added, false);
    const next = withActor(h.appPool, planner, (tx) => siteEvent(tx));
    await writer.query("COMMIT");
    await Promise.all([adding, next]);
  } finally {
    writer.release(true);
  }
  assert.equal(await readEvents(h.appPool, "newcomer", keep("newcomer")), 1);
});

test("a slow or failing reader holds up neither notifications nor another reader", async (t) => {
  const order = await createOrder("Replace the coupling");
  for (const name of ["slow", "failing", "steady"]) await addReader(name);
  await dispatchEvents(h.appPool);
  await assign(order.id, tech);
  const [, event] = await eventsOn(order.id);
  assert.ok(event);

  const errors = t.mock.method(console, "error", () => {});
  await readEvents(h.appPool, "failing", async (client, read) => {
    await keep("failing")(client, read);
    throw new Error("the other end is down");
  });
  assert.equal(errors.mock.callCount(), 1);
  assert.deepEqual(await kept("failing"), []);

  let holding = () => {};
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    holding = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const slow = readEvents(h.appPool, "slow", async (client, read) => {
    await keep("slow")(client, read);
    holding();
    await gate;
  });
  await held;
  t.after(release);
  const told = await dispatchEvents(h.appPool);
  assert.deepEqual(
    told.map((p) => [p.person_id, p.record_id]),
    [[tech, order.id]],
    "told while the slow reader still holds the event",
  );
  assert.deepEqual(await dispatchEvents(h.appPool), []);
  assert.equal(await readEvents(h.appPool, "steady", keep("steady")), 1);
  release();
  assert.equal(await slow, 1);

  assert.equal(
    await readEvents(h.appPool, "failing", keep("failing")),
    0,
    "a failed event waits before its next try",
  );
  await h.pool.query(
    "UPDATE hum_event_read SET ready_at = now() WHERE reader = 'failing'",
  );
  assert.equal(await readEvents(h.appPool, "failing", keep("failing")), 1);
  for (const reader of ["slow", "failing", "steady"])
    assert.deepEqual(await kept(reader), [event.id]);
});

test("an event and its readers' progress last 90 days, and the sweep's mark is no event", async () => {
  await addReader("keeping");
  const at = (days: number) => new Date(Date.now() - days * 86_400_000);
  const write = (days: number) =>
    withActor(h.appPool, planner, (tx) =>
      emitEvent(tx, {
        kind: "work_reopened",
        siteId: site,
        recordId: motor,
        at: at(days),
      }),
    );
  await write(89);
  await write(91);
  await h.pool.query(
    `INSERT INTO hum_event (organisation_id, site_id, kind, record_table, record_id, actor, source)
     SELECT organisation_id, id, 'work_due_sweep', 'site', id, 'system:due-work', 'hum'
     FROM site WHERE id = $1`,
    [site],
  );
  const waiting = async () =>
    (
      await h.pool.query<{ created_at: Date }>(
        `SELECT e.created_at FROM hum_event_read r JOIN hum_event e ON e.id = r.event_id
         WHERE r.reader = 'keeping' ORDER BY e.created_at`,
      )
    ).rows.length;
  assert.equal(await waiting(), 2);
  await pruneNotifications(h.appPool);
  assert.equal(await waiting(), 1);
  assert.deepEqual((await eventsOn(motor)).map((e) => e.kind).sort(), [
    "asset_created",
    "work_reopened",
  ]);
});
