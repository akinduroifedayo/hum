import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import { parseAssetsView, type Role, recentConfirmed } from "@hum/session";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

let h: SyncHarness, site: string, asset: string;
const tokens = new Map<Role, string>();
const firstDay = Date.now() - 26 * 86_400_000;
const day = (n: number) => new Date(firstDay + n * 86_400_000).toISOString();
async function api(
  role: Role,
  method: string,
  path: string,
  body?: unknown,
  status = 200,
) {
  const response = await h.app.request(path, {
    method,
    headers: {
      ...h.bearer(tokens.get(role) ?? ""),
      "content-type": "application/json",
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  // biome-ignore lint/suspicious/noExplicitAny: assertions exercise several distinct HTTP response shapes
  const result = (await response.json()) as Record<string, any>;
  assert.equal(response.status, status, JSON.stringify(result));
  return result;
}
before(async () => {
  h = await startSyncHarness();
  site = (await h.createSite("Birch Works", [])).id;
  for (const role of [
    "Technician",
    "Team lead",
    "Supervisor",
    "Admin",
    "Planner",
    "Requester",
    "Viewer",
  ] as const) {
    const person = await h.person(`Dial ${role}`);
    tokens.set(role, (await h.signIn(person)).token);
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site,
        person_id: person,
        roles: [role],
      }),
    );
  }
  asset = await withActor(h.pool, h.admin, async (tx) => {
    const loc = await createRecord(tx, "location", {
      site_id: site,
      name: "Packing",
    });
    return (
      await createRecord(tx, "asset", {
        site_id: site,
        name: "Press P1",
        location_id: loc.id,
      })
    ).id;
  });
});
after(() => h?.close());
const list = () => `/api/sites/${site}/assets/${asset}/meters`;
const path = (meter: string) => `/api/sites/${site}/meters/${meter}`;
const add = async (kind = "hours") =>
  (
    await api("Planner", "POST", list(), {
      name: "Feed dial",
      kind,
      unit: kind === "hours" ? "hr" : "cycles",
    })
  ).meter.id as string;
const take = async (
  meter: string,
  value: number,
  d: number,
  source = "typed",
) => {
  const id = randomUUID();
  await api("Technician", "POST", `${path(meter)}/readings`, {
    id,
    value,
    recorded_at: day(d),
    source,
  });
  return id;
};
const decide = (
  meter: string,
  input: unknown,
  status = 200,
  role: Role = "Team lead",
) => api(role, "POST", `${path(meter)}/decisions`, input, status);

it("opens one reading's Activity and its decisions for meter readers", async () => {
  const meter = await add();
  const reading = await take(meter, -1, 1);
  await take(meter, 0, 2);
  await decide(meter, { kind: "confirm", reading_id: reading });
  const activity = `/api/sites/${site}/audit?table=meter_reading&record=${reading}`;
  for (const role of ["Supervisor", "Technician", "Viewer"] as const) {
    const trail = await api(role, "GET", activity);
    assert.equal(trail.total, 2);
    assert.deepEqual(
      trail.entries.map((e: { action: string }) => e.action),
      ["Flagged reading confirmed", "Meter reading flagged"],
    );
  }
  await api("Requester", "GET", activity, undefined, 404);
  const siteTrail = `/api/sites/${site}/audit?record=${reading}`;
  await api("Supervisor", "GET", siteTrail, undefined, 403);
  assert.equal((await api("Admin", "GET", siteTrail)).total, 2);
});

it("scopes meters and readings to an asset, its site, and the role table", async () => {
  await api("Technician", "POST", list(), { name: "Run", kind: "hours" }, 403);
  await api(
    "Planner",
    "POST",
    list(),
    { name: "Run", kind: "hours", flag_multiple: 3 },
    403,
  );
  const meter = await add();
  const detail = await api("Viewer", "GET", path(meter));
  assert.equal(detail.meter.flag_multiple, 3);
  assert.deepEqual(detail.pm_plans, []);
  await api("Requester", "GET", path(meter), undefined, 403);
  await api("Admin", "PATCH", path(meter), { flag_multiple: 4 });
  await api("Planner", "PATCH", path(meter), {
    kind: "counter",
    unit: "cycles",
  });
  const reading = await take(meter, -1, 1, "scanned");
  await api("Planner", "PATCH", path(meter), { unit: "turns" }, 409);
  await api("Planner", "PATCH", path(meter), { name: "Pump cycles" });
  await decide(meter, { kind: "confirm", reading_id: reading }, 403, "Admin");
  await decide(
    meter,
    { kind: "confirm", reading_id: reading },
    403,
    "Technician",
  );
  await decide(meter, { kind: "confirm", reading_id: reading });
  assert.equal(
    (await api("Viewer", "GET", list())).meters.find(
      (m: { id: string }) => m.id === meter,
    ).last_confirmed.value,
    -1,
  );
  const other = (await h.createSite("North Annex", [])).id;
  await api(
    "Supervisor",
    "GET",
    `/api/sites/${other}/meters/${meter}`,
    undefined,
    404,
  );
  await decide(
    await add(),
    { kind: "void", reading_id: reading, reason: "Wrong dial" },
    404,
  );
});

it("shows a tree warning until all flagged readings on an asset are handled", async () => {
  const meter = await add();
  const warned = async () =>
    parseAssetsView(
      await api("Viewer", "GET", `/api/sites/${site}/assets`),
    ).assets.find((row) => row.id === asset)?.has_reading_to_check;
  assert.equal(await warned(), false);
  const first = await take(meter, -1, 1);
  const second = await take(meter, -2, 2);
  assert.equal(await warned(), true);
  await decide(meter, { kind: "confirm", reading_id: first });
  assert.equal(await warned(), true);
  await decide(meter, {
    kind: "void",
    reading_id: second,
    reason: "Wrong dial",
  });
  assert.equal(await warned(), false);
});

it("checks hour and multiple limits against confirmed history and recomputes after a void", async () => {
  const m = await add();
  await take(m, 0, 0);
  assert.equal((await api("Viewer", "GET", path(m))).average_per_day, null);
  await take(m, 50, 10);
  await take(m, 45, 11);
  await take(m, 75, 11);
  const spike = await take(m, 68, 11);
  let history = await api("Viewer", "GET", path(m));
  assert.deepEqual(
    history.readings.map((r: { flag: string | null }) => r.flag),
    [null, null, "lower", "hours_per_day", "high_use"],
  );
  assert.equal(history.average_per_day, 5);
  await decide(m, { kind: "confirm", reading_id: spike });
  await decide(m, { kind: "void", reading_id: spike, reason: " " }, 400);
  await decide(m, {
    kind: "void",
    reading_id: spike,
    reason: "Read adjacent dial",
  });
  await take(m, 65, 11);
  history = await api("Viewer", "GET", path(m));
  assert.equal(history.readings.length, 6);
  assert.equal(history.last_confirmed.value, 65);
  assert.equal(history.average_per_day, 65 / 11);
  assert.equal(history.decisions.at(-1).actor_name, "Dial Team lead");
  const trail = await api(
    "Admin",
    "GET",
    `/api/sites/${site}/audit?table=asset&record=${asset}&activity=Readings`,
  );
  const entry = trail.entries.find(
    (e: { action: string }) => e.action === "Meter reading voided",
  );
  assert.ok(entry);
  assert.ok(
    entry.fields.some((f: { after: string }) => f.after === "Feed dial"),
  );
  assert.ok(entry.fields.some((f: { after: string }) => f.after === "68 hr"));
  assert.ok(
    entry.fields.some(
      (f: { after: string }) => f.after === "Read adjacent dial",
    ),
  );
});

it("normalizes usage through a replacement and counts the checked reading on the new dial", async () => {
  const m = await add("counter");
  await take(m, 9700, 0);
  await take(m, 9800, 10);
  const waiting = await take(m, 50, 25);
  await decide(m, {
    kind: "replacement",
    reading_id: waiting,
    old_final: 9900,
    new_start: 0,
    effective_at: day(20),
  });
  const h = await api("Viewer", "GET", path(m));
  assert.equal(h.rollover_adjustment, -9900);
  assert.equal(h.last_confirmed.value, 50);
  assert.equal(h.average_per_day, 10);
  assert.equal(h.decisions[0].kind, "replacement");
  await take(m, 80, 24);
  const backdated = await api("Viewer", "GET", path(m));
  assert.equal(
    backdated.readings.find((r: { value: number }) => r.value === 80).flag,
    null,
  );
  assert.equal(backdated.last_confirmed.value, 50);
});

it("skips the multiple for zero use or a sparse 30-day window, and applies the configured multiple", async () => {
  const m = await add("counter");
  await take(m, 0, -60);
  await take(m, 100, 0);
  assert.equal((await api("Viewer", "GET", path(m))).average_per_day, null);
  await take(m, 100, 1);
  assert.equal((await api("Viewer", "GET", path(m))).average_per_day, 0);
  await take(m, 200, 2);
  await api("Admin", "PATCH", path(m), { flag_multiple: 2 });
  await take(m, 301, 3);
  const h = await api("Viewer", "GET", path(m));
  assert.equal(h.last_confirmed.value, 200);
  assert.equal(h.readings.at(-1).flag, "high_use");
});

it("gives no forecast and skips the multiple while confirmed readings span less than a day (#840)", async () => {
  const minute = 1 / 1440;
  const m = await add("counter");
  const row = async () =>
    (await api("Viewer", "GET", list())).meters.find(
      (r: { id: string }) => r.id === m,
    );
  await take(m, 0, 0);
  const one = await api("Viewer", "GET", path(m));
  await take(m, 1, minute);
  let h = await api("Viewer", "GET", path(m));
  assert.equal(h.average_per_day, null);
  assert.equal(h.no_forecast, "short_span");
  assert.equal(one.average_per_day, null);
  assert.equal(one.no_forecast, "few_readings");
  assert.deepEqual(
    [(await row()).average_per_day, (await row()).no_forecast],
    [null, "short_span"],
  );
  // The web works the forecast out again from these and the current time.
  assert.deepEqual(
    (await row()).recent_confirmed.map((p: { value: number }) => p.value),
    [0, 1],
  );
  // 5,000 in a day would be over 3 × a 1,440-a-day rate from the minute pair.
  await take(m, 5001, 1);
  h = await api("Viewer", "GET", path(m));
  assert.equal(h.readings.at(-1).flag, null);
  assert.equal(h.average_per_day, 5001);
  assert.equal(h.no_forecast, null);
  assert.equal((await row()).no_forecast, null);
});

it("tells entries with none confirmed from an empty history in the list (#623)", async () => {
  const m = await add();
  const row = async () => {
    const { meters } = await api("Viewer", "GET", list());
    const found = meters.find((r: { id: string }) => r.id === m);
    return [found.last_confirmed, found.has_readings];
  };
  assert.deepEqual(await row(), [null, false]);
  const flagged = await take(m, -1, 1);
  assert.deepEqual(await row(), [null, true]);
  await decide(m, { kind: "void", reading_id: flagged, reason: "Wrong dial" });
  assert.deepEqual(await row(), [null, true]);
});

it("keeps the multiple and rate a flag was checked against through later edits (#842)", async () => {
  const m = await add("counter");
  await take(m, 0, 0);
  await take(m, 100, 1);
  const spike = await take(m, 501, 2);
  await api("Admin", "PATCH", path(m), { flag_multiple: 5 });
  const between = await take(m, 400, 1.5);
  await decide(m, { kind: "confirm", reading_id: between });
  const h = await api("Viewer", "GET", path(m));
  const flagged = h.readings.find((r: { id: string }) => r.id === spike);
  assert.deepEqual(
    [flagged.flag, flagged.flag_multiple, flagged.flag_rate],
    ["high_use", 3, 401],
  );
  const confirmed = h.readings.find((r: { id: string }) => r.id === between);
  assert.deepEqual(
    [confirmed.flag, confirmed.flag_multiple, confirmed.flag_rate],
    ["high_use", 5, 600],
  );
});

it("reads a flag stored before its basis column with the multiple the meter had then (#842)", async () => {
  const m = await add("counter");
  await take(m, 0, 0);
  await take(m, 100, 1);
  const spike = await take(m, 501, 2);
  // Make the spike look like a flag written before migration 0071.
  const db = await h.pool.connect();
  try {
    await db.query("BEGIN");
    await db.query(
      "ALTER TABLE meter_reading DISABLE TRIGGER hum_add_only_no_change",
    );
    await db.query(
      "UPDATE meter_reading SET flag_multiple=NULL, flag_rate=NULL WHERE id=$1",
      [spike],
    );
    await db.query(
      "ALTER TABLE meter_reading ENABLE TRIGGER hum_add_only_no_change",
    );
    await db.query("COMMIT");
  } finally {
    db.release();
  }
  await api("Admin", "PATCH", path(m), { flag_multiple: 6 });
  const later = await take(m, 2000, 3);
  const h2 = await api("Viewer", "GET", path(m));
  const legacy = h2.readings.find((r: { id: string }) => r.id === spike);
  assert.deepEqual(
    [legacy.flag, legacy.flag_multiple, legacy.flag_rate],
    ["high_use", 3, null],
  );
  assert.equal(
    h2.readings.find((r: { id: string }) => r.id === later).flag_multiple,
    6,
  );
});

it("never lets a rollover make the one-day span, and carries it across readings a day apart (#840)", async () => {
  const minute = 1 / 1440;
  const m = await add("counter");
  await take(m, 100, 0);
  await take(m, 101, minute);
  await decide(m, {
    kind: "rollover",
    old_final: 110,
    new_start: 0,
    effective_at: day(2),
  });
  let h = await api("Viewer", "GET", path(m));
  assert.equal(h.average_per_day, null);
  assert.equal(h.no_forecast, "short_span");
  // Before the fix this forecast 5 a day and ran the 3× check on it.
  const after = await take(m, 100, 3);
  h = await api("Viewer", "GET", path(m));
  assert.equal(
    h.readings.find((r: { id: string }) => r.id === after).flag,
    null,
  );
  // Now readings span 3 days: (100 - 100 + 110) over 3 days, across the rollover.
  assert.ok(Math.abs(h.average_per_day - 110 / 3) < 1e-9);
});

it("sends the confirmed points from the last 60 days and the one in effect when they start (#840, #844)", () => {
  const at = new Date("2026-12-10T12:00:00Z");
  const point = (day: string) => ({ at: new Date(`2026-${day}T12:00:00Z`) });
  const old = [point("09-01"), point("09-20")];
  assert.deepEqual(recentConfirmed(old, at), [old[1]]);
  // 60 days: a record dialog keeping its opening time still has its window,
  // and 10-01 is what a reading on 10-15 is compared with.
  const kept = [
    point("09-01"),
    point("10-01"),
    point("10-20"),
    point("11-10"),
    point("12-09"),
  ];
  assert.deepEqual(recentConfirmed(kept, at), kept.slice(1));
  // A 61-day-old reading followed by a reset effective tomorrow: the summary
  // still has the 125 a reading today is compared with.
  const ahead = [point("10-09"), point("12-11")];
  assert.deepEqual(recentConfirmed(ahead, at), ahead);
  assert.deepEqual(recentConfirmed([], at), []);
});

it("serializes retries, refuses another author and makes only recording sync-writable", async () => {
  const m = await add("counter"),
    reading = randomUUID();
  const fields = {
    meter_id: m,
    value: 8,
    source: "route_checkpoint",
    recorded_at: day(2),
  };
  const push = async (
    role: Role,
    table: string,
    op: string,
    values: object,
    record: string = reading,
  ) => {
    const { receipts } = await api(role, "POST", "/api/sync/push", {
      changes: [
        {
          change_id: randomUUID(),
          site_id: site,
          table,
          record_id: record,
          op,
          base: {},
          fields: values,
          made_at: day(2),
        },
      ],
    });
    return receipts[0];
  };
  const retries = await Promise.all(
    Array.from({ length: 4 }, () =>
      push("Technician", "meter_reading", "create", fields),
    ),
  );
  assert.ok(
    retries.every((r) => r.outcome === "applied" && r.conflicts.length === 0),
  );
  assert.equal(
    (await push("Supervisor", "meter_reading", "create", fields)).detail,
    "id_taken",
  );
  assert.equal(
    (
      await push("Supervisor", "meter_reading", "create", {
        ...fields,
        value: 100,
      })
    ).outcome,
    "refused",
  );
  assert.equal(
    (
      await push("Supervisor", "meter_decision", "create", {
        kind: "confirm",
        reading_id: reading,
      })
    ).reason,
    "op_not_allowed",
  );
  assert.equal(
    (await push("Supervisor", "meter_reading", "update", { value: 0 })).reason,
    "op_not_allowed",
  );
  assert.equal(
    (await push("Admin", "meter", "update", { flag_multiple: 2 }, m)).reason,
    "op_not_allowed",
  );
  assert.equal(
    (
      await h.pool.query(
        "SELECT 1 FROM hum_event WHERE site_id=$1 AND record_id=$2 AND kind='meter_reading_recorded'",
        [site, reading],
      )
    ).rowCount,
    1,
  );
  await assert.rejects(
    withActor(h.appPool, h.admin, (tx) =>
      tx.client.query("UPDATE meter_reading SET value=7 WHERE id=$1", [
        reading,
      ]),
    ),
    /add.only|only.*added|cannot be changed/i,
  );
});

it("saves all dials on an asset together and applies the recording grant to a starting reading", async () => {
  const starting = {
    id: randomUUID(),
    source: "typed",
    recorded_at: day(0),
    value: 0,
  };
  const fields = {
    name: "Bearing cycles",
    kind: "counter",
    unit: "cycles",
    starting_reading: starting,
  };
  await api("Admin", "POST", list(), fields, 403);
  const m = (await api("Planner", "POST", list(), fields)).meter.id;
  const other = await add("counter");
  const readings = [m, other].map((meter_id) => ({
    ...starting,
    id: randomUUID(),
    meter_id,
    value: 10,
    recorded_at: day(1),
  }));
  await api(
    "Technician",
    "POST",
    `${list()}/readings`,
    {
      readings: [
        ...readings,
        { ...starting, meter_id: "ffffffff-ffff-ffff-ffff-ffffffffffff" },
      ],
    },
    404,
  );
  assert.equal((await api("Viewer", "GET", path(m))).readings.length, 1);
  assert.equal((await api("Viewer", "GET", path(other))).readings.length, 0);
  await api("Technician", "POST", `${list()}/readings`, { readings });
  await api("Technician", "POST", `${list()}/readings`, { readings });
  assert.equal((await api("Viewer", "GET", path(m))).readings.length, 2);
  assert.equal((await api("Viewer", "GET", path(other))).readings.length, 1);
});

it("reads the meter's added date and the real review reason for a late reading", async () => {
  const retired = await withActor(h.pool, h.admin, async (tx) => {
    const place = await createRecord(tx, "location", {
      site_id: site,
      name: "Finishing",
    });
    return createRecord(tx, "asset", {
      site_id: site,
      name: "Press P2",
      location_id: place.id,
    });
  });
  const meters = `/api/sites/${site}/assets/${retired.id}/meters`;
  const meter = (
    await api("Planner", "POST", meters, { name: "Belt hours", kind: "hours" })
  ).meter.id as string;
  await api("Admin", "POST", `/api/assets/${retired.id}/retire`, {
    reason: "Replaced by Press P3",
    children: "move_up",
    child_ids: [],
  });
  const reading = randomUUID();
  const { receipts } = await api("Technician", "POST", "/api/sync/push", {
    changes: [
      {
        change_id: randomUUID(),
        site_id: site,
        table: "meter_reading",
        record_id: reading,
        op: "create",
        base: {},
        made_at: day(5),
        fields: {
          meter_id: meter,
          value: 42,
          source: "typed",
          recorded_at: day(5),
        },
      },
    ],
  });
  assert.equal(receipts[0].outcome, "late");
  const history = await api("Viewer", "GET", path(meter));
  assert.ok(Number.isFinite(Date.parse(history.meter.created_at)));
  assert.equal(
    (await api("Viewer", "GET", meters)).meters[0].created_at,
    history.meter.created_at,
  );
  assert.equal(history.readings[0].id, reading);
  assert.equal(history.readings[0].late_reason, "retired");
  assert.equal(history.readings[0].status, "confirmed");
});
