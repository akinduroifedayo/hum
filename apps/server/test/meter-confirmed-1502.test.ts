import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import {
  type ActorTx,
  createRecord,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import { NOTIFICATION_EVENTS } from "@hum/session";
import {
  createMetersService,
  parseMeterReading,
  recordMeterReading,
  settleLateReading,
} from "../src/meters.ts";
import { dispatchEvents } from "../src/notifications.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

/** `meter_reading_confirmed`, once for each reading that counts (Event rules 2, #1502). */

let h: SyncHarness;
let planner: string;
let token: string;
let site: string;
let line: string;
let oven: string;
let meter: string;

const KIND = "meter_reading_confirmed";
const as = <T>(actor: string, fn: (tx: ActorTx) => Promise<T>) =>
  withActor(h.appPool, actor, fn);
const make = (table: string, values: Record<string, unknown>) =>
  as(h.admin, async (tx) => (await createRecord(tx, table, values)).id);

before(async () => {
  h = await startSyncHarness();
  planner = await h.person("Sample Planner");
  ({ token } = await h.signIn(planner));
});
after(() => h?.close());
beforeEach(async () => {
  site = (
    await h.createSite(
      "Example Meter Plant",
      [planner],
      ["Planner", "Supervisor", "Technician"],
    )
  ).id;
  const hall = await make("location", { site_id: site, name: "Hall 1" });
  line = await make("location", {
    site_id: site,
    name: "Line 3",
    parent_id: hall,
  });
  oven = await make("asset", {
    site_id: site,
    name: "Tunnel oven",
    location_id: line,
  });
  meter = await make("meter", {
    site_id: site,
    asset_id: oven,
    name: "Bearing temperature",
    kind: "counter",
    unit: "°C",
  });
});

const meters = () => createMetersService(h.appPool);
let seconds = 0;
const nextTime = () => new Date(Date.now() - 3_600_000 + ++seconds * 1_000);
const fieldsOf = (value: number, source = "typed") => ({
  id: randomUUID(),
  value,
  source,
  recorded_at: nextTime().toISOString(),
});
const save = async (fields: ReturnType<typeof fieldsOf>) => {
  const answer = await meters().record(planner, site, meter, fields);
  assert.ok(!("error" in answer), JSON.stringify(answer));
  return fields.id;
};
const read = (value: number, source?: string) => save(fieldsOf(value, source));
const decide = (decision: object) =>
  meters().decide(planner, site, meter, decision);
/** A lower reading than the last confirmed one, which Hum flags. */
const readFlagged = async () => {
  await read(500);
  return read(90);
};
/**
 * A reading taken in for review from someone whose access had ended. The
 * column is left to its default as the code before 0204 left it, which had
 * announced the reading by then.
 */
async function heldReading(value: number, unannounced?: true) {
  const id = randomUUID();
  await as(planner, (tx) =>
    tx.client.query(
      `INSERT INTO meter_reading (id, site_id, meter_id, value, source, recorded_at, held${unannounced ? ", unannounced" : ""})
       VALUES ($1, $2, $3, $4, 'typed', $5, true${unannounced ? ", true" : ""})`,
      [id, site, meter, value, nextTime()],
    ),
  );
  return id;
}
const settle = (reading: string, reason: string | null) =>
  as(planner, (tx) => settleLateReading(tx, site, reading, reason));

const kindsOf = async (reading: string) =>
  (
    await h.pool.query<{ kind: string }>(
      "SELECT kind FROM hum_event WHERE record_id = $1 ORDER BY created_at, kind",
      [reading],
    )
  ).rows.map(({ kind }) => kind.replace("meter_reading_", ""));
const confirmedEvent = async (reading: string) => {
  const { rows } = await h.pool.query(
    "SELECT * FROM hum_event WHERE record_id = $1 AND kind = $2",
    [reading, KIND],
  );
  assert.equal(rows.length, 1);
  return rows[0];
};
const push = async (fields: ReturnType<typeof fieldsOf>, change = {}) => {
  const { id, ...values } = fields;
  const res = await h.app.request("/api/sync/push", {
    method: "POST",
    headers: { ...h.bearer(token), "content-type": "application/json" },
    body: JSON.stringify({
      changes: [
        {
          change_id: randomUUID(),
          site_id: site,
          table: "meter_reading",
          record_id: id,
          op: "create",
          base: {},
          fields: { ...values, meter_id: meter },
          made_at: values.recorded_at,
          ...change,
        },
      ],
    }),
  });
  const body = (await res.json()) as { receipts: { outcome: string }[] };
  return body.receipts[0]?.outcome;
};

test("an unflagged reading is confirmed when it is saved, typed, scanned or from a sensor", async () => {
  for (const [value, source] of [
    [10, "typed"],
    [11, "scanned"],
    [12, "sensor"],
  ] as const)
    assert.deepEqual(await kindsOf(await read(value, source)), [
      "confirmed",
      "recorded",
    ]);
});

test("a starting reading and every dial of an asset's form are confirmed too", async () => {
  const starting = fieldsOf(3);
  const added = await meters().save(planner, site, oven, true, {
    name: "Fan speed",
    kind: "counter",
    unit: "rpm",
    starting_reading: starting,
  });
  assert.ok("meter" in added, JSON.stringify(added));
  await confirmedEvent(starting.id);
  const both = [meter, (added.meter as { id: string }).id].map((meter_id) => ({
    ...fieldsOf(20),
    meter_id,
  }));
  const form = await meters().recordAsset(planner, site, oven, {
    readings: both,
  });
  assert.ok(!("error" in form), JSON.stringify(form));
  for (const { id } of both) await confirmedEvent(id);
});

test("a flagged reading is confirmed only by a person's confirmation, rollover or replacement", async () => {
  const flagged = await readFlagged();
  assert.deepEqual(await kindsOf(flagged), ["flagged", "recorded"]);
  await decide({ kind: "confirm", reading_id: flagged });
  await confirmedEvent(flagged);

  for (const kind of ["rollover", "replacement"]) {
    const last = await read(700);
    assert.ok(last);
    const fields = fieldsOf(2);
    const low = await save(fields);
    assert.deepEqual(await kindsOf(low), ["flagged", "recorded"]);
    const answer = await decide({
      kind,
      reading_id: low,
      old_final: 700,
      new_start: 0,
      effective_at: fields.recorded_at,
    });
    assert.ok(!("error" in answer), JSON.stringify(answer));
    await confirmedEvent(low);
  }
});

test("a held reading gives none until it is accepted, and is then treated as saved", async () => {
  await read(500);
  const plain = await heldReading(501, true);
  const low = await heldReading(90, true);
  const refused = await heldReading(502, true);
  for (const id of [plain, low, refused])
    assert.deepEqual(await kindsOf(id), []);
  await settle(plain, null);
  await settle(low, null);
  await settle(refused, "Wrong machine");
  assert.deepEqual(await kindsOf(plain), ["confirmed", "recorded"]);
  assert.deepEqual(await kindsOf(low), ["flagged", "recorded"]);
  assert.deepEqual(await kindsOf(refused), []);
  await decide({ kind: "confirm", reading_id: low });
  await confirmedEvent(low);
  // Once announced, a void is announced too.
  await decide({ kind: "void", reading_id: plain, reason: "Misread" });
  assert.deepEqual(await kindsOf(plain), ["confirmed", "recorded", "voided"]);
});

test("a reading held before 0204 was announced then: accepting it only confirms or flags it, refusing it voids it, long after its event has gone", async () => {
  await read(500);
  for (const pruned of [false, true]) {
    const plain = await heldReading(pruned ? 520 : 510);
    const low = await heldReading(90);
    const refused = await heldReading(530);
    const all = [plain, low, refused];
    // What the code that held them sent.
    await h.pool.query(
      `INSERT INTO hum_event (organisation_id, site_id, kind, record_table, record_id, actor, source)
       SELECT s.organisation_id, s.id, 'meter_reading_recorded', 'meter_reading', r.id, $2, 'person'
       FROM site s, unnest($3::uuid[]) AS r (id) WHERE s.id = $1`,
      [site, planner, all],
    );
    if (pruned)
      await h.pool.query("DELETE FROM hum_event WHERE record_id = ANY ($1)", [
        all,
      ]);
    await settle(plain, null);
    await settle(low, null);
    await settle(refused, "Wrong machine");
    const before = pruned ? [] : ["recorded"];
    assert.deepEqual(await kindsOf(plain), [...before, "confirmed"]);
    assert.deepEqual(await kindsOf(low), [...before, "flagged"]);
    assert.deepEqual(await kindsOf(refused), [...before, "voided"]);
    await confirmedEvent(plain);
  }
});

test("a void reading never gives it", async () => {
  const flagged = await readFlagged();
  await decide({ kind: "void", reading_id: flagged, reason: "Misread" });
  assert.deepEqual(await decide({ kind: "confirm", reading_id: flagged }), {
    error: "meter_reading_changed",
  });
  assert.deepEqual(await kindsOf(flagged), ["flagged", "recorded", "voided"]);
});

test("each reading gives it once: a save or push sent again, a rollover after, and two decisions at once", async () => {
  const fields = fieldsOf(10);
  await save(fields);
  await save(fields);
  await confirmedEvent(fields.id);
  const queued = fieldsOf(11);
  const sent = await Promise.all([push(queued), push(queued), push(queued)]);
  assert.deepEqual(sent, ["applied", "applied", "applied"]);
  await confirmedEvent(queued.id);

  const flagged = await readFlagged();
  const both = await Promise.all([
    decide({ kind: "confirm", reading_id: flagged }),
    decide({ kind: "confirm", reading_id: flagged }),
  ]);
  assert.equal(both.filter((answer) => "error" in answer).length, 1);
  await confirmedEvent(flagged);
  const answer = await decide({
    kind: "rollover",
    reading_id: flagged,
    old_final: 900,
    new_start: 0,
    effective_at: new Date().toISOString(),
  });
  assert.ok("error" in answer);
  await confirmedEvent(flagged);
});

test("the database lets no writer give a reading a second one, nor one to a reading that doesn't count", async () => {
  /** Writes the decision and its event with none of the service's checks. */
  const force = async (tx: ActorTx, reading: string, kind = "confirm") => {
    await tx.client.query(
      `INSERT INTO meter_decision (site_id, meter_id, reading_id, kind, reason, effective_at)
       VALUES ($1, $2, $3, $4, CASE WHEN $4 = 'void' THEN 'Misread' END, now())`,
      [site, meter, reading, kind],
    );
    await tx.client.query(
      `INSERT INTO hum_event (organisation_id, site_id, kind, record_table, record_id, actor, source)
       SELECT organisation_id, id, $2, 'meter_reading', $3, $4, 'person' FROM site WHERE id = $1`,
      [site, KIND, reading, planner],
    );
  };
  const flagged = await readFlagged();
  let second: Promise<void> | undefined;
  await as(planner, async (tx) => {
    await force(tx, flagged);
    second = as(planner, (other) => force(other, flagged));
    // The second waits for the first, whose decision it then sees.
    await new Promise((done) => setTimeout(done, 200));
  });
  await second;
  await confirmedEvent(flagged);

  const plain = await read(600);
  await as(planner, (tx) => force(tx, plain));
  await confirmedEvent(plain);
  const held = await heldReading(601);
  await as(planner, (tx) => force(tx, held));
  const voided = await read(20);
  await as(planner, (tx) => force(tx, voided, "void"));
  for (const id of [held, voided])
    assert.ok(!(await kindsOf(id)).includes("confirmed"));
});

test("it carries the time on the device and the time Hum received it", async () => {
  const fields = fieldsOf(10);
  assert.equal(await push(fields, { made_offline: true }), "applied");
  const event = await confirmedEvent(fields.id);
  assert.equal(event.made_offline, true);
  assert.equal(event.made_at.toISOString(), fields.recorded_at);
  assert.ok(event.created_at > event.made_at);
  assert.equal(event.actor_person_id, planner);
});

test("an agent's or an integration's reading counts like a person's, and a quiet change gives none", async () => {
  const record = (value: number, prepare: (tx: ActorTx) => Promise<void>) =>
    as(planner, async (tx) => {
      await prepare(tx);
      const { id, ...fields } = fieldsOf(value);
      const input = parseMeterReading(id, { ...fields, meter_id: meter }, null);
      assert.ok(input);
      const answer = await recordMeterReading(tx, site, input);
      assert.ok(!("error" in answer), JSON.stringify(answer));
      return id;
    });
  const byAgent = await record(10, (tx) =>
    setAuditContext(tx, { source: "agent" }),
  );
  assert.equal((await confirmedEvent(byAgent)).source, "agent");
  const byFeed = await record(11, (tx) =>
    setAuditContext(tx, { source: "sensor_feed" }),
  );
  assert.equal((await confirmedEvent(byFeed)).source, "sensor_feed");
  for (const quiet of [{ source: "import" }, { quiet: true }] as const)
    assert.deepEqual(
      await kindsOf(await record(12, (tx) => setAuditContext(tx, quiet))),
      [],
    );
});

test("it keeps what a rule's conditions read, as it was then", async () => {
  await as(h.admin, (tx) =>
    updateRecord(tx, "asset", oven, {
      criticality: { safety: 5, production: 3, quality: 2, repairCost: 2 },
    }),
  );
  const reading = await read(94.5);
  await as(h.admin, async (tx) => {
    await updateRecord(tx, "asset", oven, {
      criticality: { safety: 1, production: 1, quality: 1, repairCost: 1 },
    });
    await updateRecord(tx, "meter", meter, { name: "Renamed" });
  });
  const { facts } = await confirmedEvent(reading);
  const { rows } = await h.pool.query(
    "SELECT asset_type_id, (SELECT parent_id FROM location WHERE id = $2) AS hall FROM asset WHERE id = $1",
    [oven, line],
  );
  assert.deepEqual(facts, {
    record: {
      code: "AST-0001",
      name: "Bearing temperature",
      created_by: planner,
      meter_id: meter,
      meter_kind: "counter",
      value: 94.5,
      unit: "°C",
    },
    asset: {
      id: oven,
      asset_type_id: rows[0].asset_type_id,
      criticality: { safety: 5, production: 3, quality: 2, repairCost: 2 },
    },
    places: [line, rows[0].hall],
  });
});

test("nobody is told of any meter event by default", async () => {
  const flagged = await readFlagged();
  await decide({ kind: "confirm", reading_id: flagged });
  const voided = await read(600);
  await decide({ kind: "void", reading_id: voided, reason: "Misread" });
  await dispatchEvents(h.appPool);
  const { rows } = await h.pool.query(
    `SELECT DISTINCT e.kind, e.dispatched_at IS NOT NULL AS sent,
            (SELECT count(*)::int FROM notification n WHERE n.record_id = e.record_id) AS told
     FROM hum_event e WHERE e.site_id = $1 AND e.record_table = 'meter_reading' ORDER BY 1`,
    [site],
  );
  assert.deepEqual(
    rows,
    ["confirmed", "flagged", "recorded", "voided"].map((kind) => ({
      kind: `meter_reading_${kind}`,
      sent: true,
      told: 0,
    })),
  );
  for (const [kind, { tell, queue, channels }] of Object.entries(
    NOTIFICATION_EVENTS,
  ))
    if (kind.startsWith("meter_reading_"))
      assert.deepEqual(
        [tell.kind, queue, channels.inbox || channels.push || channels.email],
        ["none", null, false],
      );
});
