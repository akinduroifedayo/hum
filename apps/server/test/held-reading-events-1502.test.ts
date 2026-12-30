import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import {
  type ActorTx,
  createRecord,
  setAuditContext,
  withActor,
} from "@hum/db";
import type { Role } from "@hum/session";
import type { Change, Receipt } from "@hum/sync";
import { mayDo, rolesAt } from "../src/access.ts";
import { runAutomationRules } from "../src/automation-engine.ts";
import { type ReadEvent, readEvents } from "../src/event-readers.ts";
import { settleLateReading } from "../src/meters.ts";
import { REVIEW_UNDO_GRACE_MS } from "../src/sync.ts";
import { automationSteps } from "./automation-steps.ts";
import {
  callHeaders,
  PASSWORD,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

/**
 * What a held reading tells webhooks and automation rules (#1502, Event rule 2,
 * WO rule 18): nothing while it waits, and once a Supervisor accepts it, what a
 * reading saved then would.
 */

const HOOK = "sample_webhooks";
const RECORDED = "meter_reading_recorded";
const FLAGGED = "meter_reading_flagged";
const CONFIRMED = "meter_reading_confirmed";
const VOIDED = "meter_reading_voided";
const MINUTE = 60_000;

let h: SyncHarness;
let steps: ReturnType<typeof automationSteps>;
let skew = 0;
let site = "";
let asset = "";
const people = new Map<string, { id: string; token: string }>();
const who = (role: string) =>
  people.get(role) ?? assert.fail(`nobody is ${role}`);
const ago = (minutes: number) => new Date(Date.now() - minutes * MINUTE);

async function call(token: string, method: string, url: string, body: unknown) {
  const res = await h.app.request(`http://hum.test/api/${url}`, {
    method,
    headers: callHeaders(token ? h.bearer(token) : {}),
    body: JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : {} };
}
async function good(...asked: Parameters<typeof call>) {
  const answer = await call(...asked);
  assert.ok(answer.status < 300, `${asked[2]}: ${JSON.stringify(answer)}`);
  return answer.body;
}
const make = (table: string, values: Record<string, unknown>) =>
  withActor(
    h.pool,
    h.admin,
    async (tx) => (await createRecord(tx, table, values)).id as string,
  );

before(async () => {
  h = await startSyncHarness({ now: () => Date.now() + skew });
  steps = automationSteps(h.appPool, h.pool);
  site = (await h.createSite("Sample Dial Works", [], ["Viewer"])).id;
  for (const role of [
    "Planner",
    "Supervisor",
    "Technician",
    "Viewer",
    "Requester",
  ] satisfies Role[]) {
    const id = await h.person(`Sample ${role}`);
    await make("site_member", { site_id: site, person_id: id, roles: [role] });
    people.set(role, { id, token: (await h.signIn(id)).token });
  }
  const location = await make("location", { site_id: site, name: "Hall" });
  asset = await make("asset", {
    site_id: site,
    name: "Sample Press",
    location_id: location,
  });
  await h.pool.query("SELECT hum_add_event_reader($1)", [HOOK]);
});
after(() => h?.close());

const readingChange = (
  meter: string,
  value: number,
  at: Date,
  order: string | null = null,
): Change =>
  ({
    change_id: randomUUID(),
    base: {},
    made_at: at.toISOString(),
    op: "create",
    table: "meter_reading",
    site_id: site,
    record_id: randomUUID(),
    access: 0,
    fields: { meter_id: meter, work_order_id: order, value, source: "typed" },
  }) as Change;

const newMeter = () =>
  make("meter", {
    site_id: site,
    asset_id: asset,
    name: `Cycles ${randomUUID().slice(0, 8)}`,
    kind: "counter",
    unit: "cycles",
  });

/** A meter that read 100, and an ended guest's readings of it 15 minutes apart, held. */
async function heldReadings(values: readonly number[]) {
  const meter = await newMeter();
  await online(meter, 100, ago(120));
  const order = (
    await good(who("Planner").token, "POST", `sites/${site}/work-orders`, {
      asset_id: asset,
      location_id: null,
      title: "Read the dial",
      work_type: "preventive",
      urgency: "normal",
    })
  ).work_order.id;
  const invited = await good(
    who("Planner").token,
    "POST",
    `sites/${site}/guests`,
    {
      name: "Sample Guest",
      email: `guest.${randomUUID()}@example.test`,
      ends_on: "2099-12-31",
    },
  );
  const { token } = await good("", "POST", `links/${invited.link.token}`, {
    password: PASSWORD,
    client: "phone",
    device_id: randomUUID(),
  });
  const guest = invited.guest.id as string;
  await good(who("Planner").token, "PATCH", `work-orders/${order}`, {
    lead_id: who("Technician").id,
    assignee_ids: [guest],
  });
  const admin = (await h.signIn(h.admin)).token;
  await good(admin, "POST", `people/${guest}/end-access`, {});
  const changes = values.map((value, i) =>
    readingChange(meter, value, ago(30 - 15 * i), order),
  );
  const send = async () =>
    (await good(token, "POST", "sync/ended-guest", { changes }))
      .receipts as Receipt[];
  const receipts = await send();
  const held = changes.map((change, i) => {
    const receipt = receipts[i];
    assert.equal(receipt?.outcome, "late", JSON.stringify(receipt));
    return {
      id: change.record_id,
      review: (receipt as { review_id: string }).review_id,
    };
  });
  return { meter, guest, held, send };
}

const online = async (meter: string, value: number, at: Date) => {
  const body = {
    id: randomUUID(),
    value,
    recorded_at: at.toISOString(),
    source: "typed",
  };
  const save = () =>
    good(
      who("Technician").token,
      "POST",
      `sites/${site}/meters/${meter}/readings`,
      body,
    );
  await save();
  return { id: body.id, save };
};
const decide = (meter: string, body: object) =>
  call(
    who("Supervisor").token,
    "POST",
    `sites/${site}/meters/${meter}/decisions`,
    body,
  );
async function push(token: string, change: Change) {
  const { rows } = await h.pool.query("SELECT id FROM sync_epoch");
  const { receipts } = await good(token, "POST", "sync/push", {
    changes: [{ queued_install: rows[0].id, ...change }],
  });
  return receipts[0] as Receipt;
}
async function settle(review: string, fields: Record<string, string | number>) {
  const receipt = await push(who("Supervisor").token, {
    change_id: randomUUID(),
    base: {},
    made_at: new Date().toISOString(),
    op: "command",
    table: "sync_conflict",
    site_id: site,
    record_id: review,
    fields,
  } as Change);
  assert.equal(receipt.outcome, "applied", JSON.stringify(receipt));
}
const accept = (review: string) => settle(review, { kind: "accept", seen: 0 });
/** Two servers make what is past its Undo time final at once. */
async function pastUndo() {
  skew += REVIEW_UNDO_GRACE_MS + 1;
  await Promise.all([h.sync.finalizeDue(), h.sync.finalizeDue()]);
  await h.sync.finalizeDue();
}

interface Told {
  kind: string;
  actor: string;
  created_at: Date;
  changes: ReadEvent["changes"];
}
const told = async (reading: string) =>
  (
    await h.pool.query<Told>(
      `SELECT kind, actor, created_at, changes FROM hum_event WHERE record_id = $1
       ORDER BY created_at, kind = $2 DESC, kind`,
      [reading, RECORDED],
    )
  ).rows;
const kinds = async (reading: string) =>
  (await told(reading)).map((event) => event.kind);

test("a reading saved online or pushed tells once that it was recorded and confirmed, also when sent again", async () => {
  const meter = await newMeter();
  const typed = await online(meter, 10, ago(60));
  await typed.save();
  assert.deepEqual(await kinds(typed.id), [RECORDED, CONFIRMED]);

  const queued = readingChange(meter, 20, ago(50));
  const { token } = who("Technician");
  assert.equal((await push(token, queued)).outcome, "applied");
  assert.equal((await push(token, queued)).outcome, "applied");
  // The same reading in a new change, as after a phone lost the answer.
  const again = { ...queued, change_id: randomUUID() };
  assert.equal((await push(token, again)).outcome, "applied");
  assert.deepEqual(await kinds(queued.record_id), [RECORDED, CONFIRMED]);

  const low = await online(meter, 5, ago(40));
  await low.save();
  assert.deepEqual(await kinds(low.id), [RECORDED, FLAGGED]);
});

test("a held reading tells nothing until it is accepted, then what one saved then would, once", async () => {
  const { meter, held, send } = await heldReadings([110]);
  const [reading] = held;
  assert.ok(reading);
  assert.deepEqual(await kinds(reading.id), []);
  await Promise.all([send(), send()]);
  assert.deepEqual(await kinds(reading.id), []);

  // One switched on while the reading waits hears it: it is saved later.
  const rule = await steps.addOn(who("Planner").id, site, {
    name: "Tell of readings",
    event: CONFIRMED,
    conditions: [{ kind: "asset", value: asset }],
    actions: [
      { kind: "notify", people: [who("Technician").id], roles: [], crews: [] },
    ],
  });
  const runs = async () => {
    while ((await runAutomationRules(h.appPool)) > 0);
    return (
      await h.pool.query(
        "SELECT record_table, record_id FROM automation_rule_run WHERE rule_id = $1",
        [rule],
      )
    ).rows;
  };
  assert.deepEqual(await runs(), []);

  await accept(reading.review);
  assert.deepEqual(await kinds(reading.id), [], "Undo is still open");
  const from = Date.now();
  await pastUndo();
  const events = await told(reading.id);
  assert.deepEqual(
    events.map((e) => [e.kind, e.actor]),
    [
      [RECORDED, who("Supervisor").id],
      [CONFIRMED, who("Supervisor").id],
    ],
  );
  for (const { created_at } of events)
    assert.ok(created_at.getTime() >= from - 1_000, "dated when accepted");
  assert.deepEqual(await runs(), [{ record_table: "asset", record_id: asset }]);
  await send();
  await pastUndo();
  assert.deepEqual(await kinds(reading.id), [RECORDED, CONFIRMED]);
  assert.equal((await runs()).length, 1);

  // What a reading saved now tells, but for the mark that it waited.
  const plain = await online(meter, 120, ago(10));
  const [ours, theirs] = [events[0], (await told(plain.id))[0]].map(
    (event) => event?.changes?.[0]?.fields ?? {},
  );
  assert.deepEqual(ours?.value, { before: null, after: 110 });
  assert.deepEqual(
    [...Object.keys(ours ?? {}), "held"].sort(),
    [...Object.keys(theirs ?? {}), "work_order_id"].sort(),
  );
});

test("a rejected held reading tells only that it is void", async () => {
  const { held, send } = await heldReadings([110]);
  const [reading] = held;
  assert.ok(reading);
  await settle(reading.review, { kind: "reject", reason: "Wrong dial" });
  assert.deepEqual(await kinds(reading.id), []);
  await pastUndo();
  await send();
  await pastUndo();
  assert.deepEqual(await kinds(reading.id), [VOIDED]);
});

test("an accepted reading Hum flags waits for a person, and is confirmed once by a confirm or a replacement", async () => {
  for (const how of ["confirm", "replacement", "rollover"]) {
    const { meter, held } = await heldReadings([40]);
    const [reading] = held;
    assert.ok(reading);
    const confirm =
      how === "confirm"
        ? { kind: how, reading_id: reading.id }
        : {
            kind: how,
            reading_id: reading.id,
            old_final: 100,
            new_start: 0,
            effective_at: ago(60).toISOString(),
          };
    assert.equal((await decide(meter, confirm)).status, 409, "still held");
    await accept(reading.review);
    await pastUndo();
    assert.deepEqual(await kinds(reading.id), [RECORDED, FLAGGED]);
    const answers = await Promise.all([
      decide(meter, confirm),
      decide(meter, confirm),
    ]);
    assert.deepEqual(answers.map((a) => a.status).sort(), [200, 409], how);
    assert.deepEqual(await kinds(reading.id), [RECORDED, FLAGGED, CONFIRMED]);
  }
});

test("a replacement recorded while a reading waits is what it is judged on when accepted", async () => {
  const { meter, held } = await heldReadings([40]);
  const [reading] = held;
  assert.ok(reading);
  const replaced = await decide(meter, {
    kind: "replacement",
    reading_id: null,
    old_final: 100,
    new_start: 0,
    effective_at: ago(60).toISOString(),
  });
  assert.equal(replaced.status, 200);
  assert.deepEqual(await kinds(reading.id), []);
  await accept(reading.review);
  await pastUndo();
  assert.deepEqual(await kinds(reading.id), [RECORDED, CONFIRMED]);
});

test("what a held reading still owes is Hum's own: nobody sets it, no phone gets it, and a quiet or failed change tells nothing", async () => {
  const { meter, held } = await heldReadings([110, 111]);
  const [taken, quiet] = held;
  assert.ok(taken && quiet);
  const owed = async (id: string) =>
    (
      await h.pool.query(
        "SELECT recorded_owed FROM meter_reading WHERE id = $1",
        [id],
      )
    ).rows[0].recorded_owed;
  assert.equal(await owed(taken.id), true);
  assert.equal(await owed((await online(meter, 105, ago(50))).id), null);

  const { token } = who("Technician");
  const claimed = readingChange(meter, 106, ago(45));
  Object.assign(claimed.fields, { recorded_owed: true });
  assert.equal((await push(token, claimed)).outcome, "refused");
  await assert.rejects(
    h.pool.query(
      "UPDATE meter_reading SET recorded_owed = NULL WHERE id = $1",
      [taken.id],
    ),
  );
  const pulled = await good(token, "POST", "sync/pull", { cursors: {} });
  const rows = JSON.stringify(pulled);
  assert.ok(rows.includes(taken.id));
  assert.ok(!rows.includes("recorded_owed"));

  // An accept that fails tells nothing and still owes it; the next one tells.
  const { id } = who("Supervisor");
  const settleNow = (reading: string, then: (tx: ActorTx) => Promise<void>) =>
    withActor(h.appPool, id, async (tx) => {
      await setAuditContext(tx, {});
      await then(tx);
      assert.equal(await settleLateReading(tx, site, reading, null), true);
    });
  await assert.rejects(
    withActor(h.appPool, id, async (tx) => {
      assert.equal(await settleLateReading(tx, site, taken.id, null), true);
      throw new Error("the server stopped");
    }),
    /the server stopped/,
  );
  assert.deepEqual(await kinds(taken.id), []);
  await settleNow(taken.id, async () => {});
  assert.deepEqual(await kinds(taken.id), [RECORDED, CONFIRMED]);

  await settleNow(quiet.id, (tx) => setAuditContext(tx, { quiet: true }));
  await settleNow(quiet.id, async () => {});
  assert.deepEqual(await kinds(quiet.id), []);

  // Another site can't settle it.
  const [other] = (await heldReadings([110])).held;
  assert.ok(other);
  const elsewhere = (await h.createSite("Other Works", [])).id;
  await withActor(h.appPool, h.admin, async (tx) =>
    assert.equal(await settleLateReading(tx, elsewhere, other.id, null), false),
  );
  assert.deepEqual(await kinds(other.id), []);
});

test("a webhook hears of a held reading only once it is accepted, and only with a role that may read it", async (t) => {
  // Hum sends no webhooks yet, so this stands in for the sender (Webhook rule 2).
  const got: { to: string; kind: string; record: string }[] = [];
  const receiver = http.createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    got.push({ to: (req.url ?? "").slice(1), ...JSON.parse(body) });
    res.end();
  });
  await new Promise<void>((done) => receiver.listen(0, "127.0.0.1", done));
  t.after(() => new Promise((done) => receiver.close(done)));
  const { port } = receiver.address() as AddressInfo;
  const send = async () => {
    const out: { to: string; event: ReadEvent }[] = [];
    const read = () =>
      readEvents(h.appPool, HOOK, async (client, event) => {
        if (event.record_table !== "meter_reading" || !event.site_id) return;
        for (const to of ["Viewer", "Requester"])
          if (
            mayDo(
              await rolesAt(client, who(to).id, event.site_id),
              "readSiteRecords",
            )
          )
            out.push({ to, event });
      });
    while ((await read()) > 0);
    for (const { to, event } of out)
      await fetch(`http://127.0.0.1:${port}/${to}`, {
        method: "POST",
        body: JSON.stringify({ kind: event.kind, record: event.record_id }),
      });
  };
  const { held } = await heldReadings([110, 130]);
  const [taken, refused] = held;
  assert.ok(taken && refused);
  const about = () =>
    got
      .filter(({ record }) => held.some(({ id }) => id === record))
      .map(({ to, kind, record }) => [to, kind, record])
      .sort();
  await send();
  assert.deepEqual(about(), []);
  await accept(taken.review);
  await settle(refused.review, { kind: "reject", reason: "Wrong dial" });
  await pastUndo();
  await send();
  await send();
  assert.deepEqual(about(), [
    ["Viewer", CONFIRMED, taken.id],
    ["Viewer", RECORDED, taken.id],
    ["Viewer", VOIDED, refused.id],
  ]);
  const { rows } = await h.pool.query(
    `SELECT 1 FROM notification_item i JOIN hum_event e ON e.id = i.event_id
     WHERE e.record_table = 'meter_reading'`,
  );
  assert.equal(rows.length, 0, "nobody gets a notification of it");
});
