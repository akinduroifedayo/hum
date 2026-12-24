import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import type { Role } from "@hum/session";
import { runPmSweep } from "../src/pms.ts";
import {
  noCloseOutRequired,
  readyToSchedule,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// Meter and whichever-first PMs (#519) through the server API. The DESIGN.md
// samples keep its dates and readings; every asset name is made up.

let h: SyncHarness;
let site: string;
let clock = new Date("2026-11-14T12:00:00.000Z");
type Who = Role | "Meter admin";
const people = new Map<Who, { id: string; token: string }>();

// biome-ignore lint/suspicious/noExplicitAny: the helper reads several HTTP answer shapes
type Answer = Record<string, any>;

const setDay = (iso: string) => {
  clock = new Date(`${iso}T12:00:00.000Z`);
};
const today = () => clock.toISOString().slice(0, 10);
const plus = (iso: string, days: number) =>
  new Date(Date.parse(`${iso}T12:00:00.000Z`) + days * 86_400_000)
    .toISOString()
    .slice(0, 10);

async function call(who: Who, method: string, path: string, body?: unknown) {
  const res = await h.app.request(path, {
    method,
    headers: {
      ...h.bearer(people.get(who)?.token ?? ""),
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, data: (await res.json()) as Answer };
}

async function api(
  who: Who,
  method: string,
  path: string,
  body?: unknown,
  status = 200,
) {
  const res = await call(who, method, path, body);
  assert.equal(
    res.status,
    status,
    `${method} ${path} ${JSON.stringify(res.data)}`,
  );
  return res.data;
}

const pms = () => `/api/sites/${site}/pms`;
const pmPath = (id: string) => `${pms()}/${id}`;
const meterPath = (id: string) => `/api/sites/${site}/meters/${id}`;

/** The actions on a PM's Activity, or on its asset's meter Activity, newest first. */
async function activity(table: "pm" | "asset", record: string) {
  const readings = table === "asset" ? "&activity=Readings" : "";
  const page = await api(
    "Planner",
    "GET",
    `/api/sites/${site}/audit?table=${table}&record=${record}${readings}`,
  );
  return page.entries.map((entry: Answer) => entry.action as string);
}

const justNow = (iso: string) =>
  Math.abs(Date.parse(iso) - Date.now()) < 60_000;

async function makeAsset(name: string) {
  return withActor(h.appPool, h.admin, async (tx) => {
    const location = await createRecord(tx, "location", {
      site_id: site,
      name: `${name} bay`,
    });
    return (
      await createRecord(tx, "asset", {
        site_id: site,
        location_id: location.id,
        name,
      })
    ).id as string;
  });
}

/** A meter with its starting reading now, or none. Counters carry no 24 hr a day check. */
async function makeMeter(
  asset: string,
  start: number | null,
  kind: "hours" | "counter" = "counter",
  unit = "hr",
) {
  const { meter } = await api(
    "Meter admin",
    "POST",
    `/api/sites/${site}/assets/${asset}/meters`,
    {
      name: "Run hours",
      kind,
      unit,
      flag_multiple: 1000,
      ...(start !== null && {
        starting_reading: {
          id: randomUUID(),
          value: start,
          source: "typed",
          recorded_at: clock.toISOString(),
        },
      }),
    },
  );
  return meter.id as string;
}

async function read(meter: string, value: number, who: Who = "Technician") {
  const id = randomUUID();
  await api(who, "POST", `${meterPath(meter)}/readings`, {
    id,
    value,
    source: "typed",
    recorded_at: clock.toISOString(),
  });
  return id;
}

const decide = (meter: string, body: unknown) =>
  api("Planner", "POST", `${meterPath(meter)}/decisions`, body);

async function statusOf(meter: string, reading: string) {
  const history = await api("Planner", "GET", meterPath(meter));
  return history.readings.find((r: Answer) => r.id === reading)?.status;
}

const meterTrigger = (
  meter: string,
  interval: number,
  start: number,
  more: Record<string, unknown> = {},
) => ({
  meter_id: meter,
  meter_interval: interval,
  start_reading: start,
  ...more,
});

const timeTrigger = (
  start_on: string,
  interval_days: number,
  lead_days: number,
) => ({
  start_on,
  interval_days,
  lead_days,
});

async function makePm(asset: string, fields: Record<string, unknown>) {
  return api(
    "Planner",
    "POST",
    pms(),
    {
      asset_id: asset,
      title: "Change compressor oil",
      mode: "fixed",
      ...fields,
    },
    201,
  );
}

const detail = (pm: string) => api("Planner", "GET", pmPath(pm));
const openOrder = async (pm: string) =>
  (await detail(pm)).open_work_order as Answer | null;

async function edit(pm: string, changes: Record<string, unknown>) {
  const { pm: current } = await detail(pm);
  return api("Planner", "PATCH", pmPath(pm), {
    version: current.version,
    ...changes,
  });
}

const skip = (pm: string, cycle: number) =>
  api("Team lead", "POST", `${pmPath(pm)}/skip`, {
    kind: "skip",
    cycle_index: cycle,
    reason: "Waiting for parts",
  });

const sweep = () => runPmSweep(h.appPool, clock);

async function move(
  id: string,
  kind: string,
  from: string,
  who: Who = "Planner",
) {
  return api(who, "POST", `/api/work-orders/${id}/${kind}`, {
    from,
    ...(kind === "cancel" && { reason: "Line stopped" }),
  });
}

async function startOrder(id: string) {
  await move(id, "plan", "approved");
  await readyToSchedule(h.appPool, people.get("Planner")?.id ?? "", id);
  await move(id, "schedule", "planned");
  await move(id, "start", "scheduled", "Technician");
}

async function complete(id: string) {
  await startOrder(id);
  await move(id, "complete", "in_progress", "Technician");
}

async function orders(pm: string) {
  return (
    await h.pool.query<{
      id: string;
      status: string;
      pm_cycle_index: number;
      pm_due_reading: number | null;
    }>(
      "SELECT id, status, pm_cycle_index, pm_due_reading FROM work_order WHERE pm_id=$1 ORDER BY pm_cycle_index",
      [pm],
    )
  ).rows;
}

const rows = (outcomes: Answer[]) =>
  outcomes.map((o) => [o.outcome, o.due_on ?? null, o.due_reading ?? null]);

before(async () => {
  h = await startSyncHarness({ now: () => clock.getTime() });
  site = (await h.createSite("Example Works", [])).id;
  await noCloseOutRequired(h.appPool, site);
  const members: [Who, Role[]][] = [
    ["Planner", ["Planner"]],
    ["Technician", ["Technician"]],
    ["Team lead", ["Team lead"]],
    ["Supervisor", ["Supervisor"]],
    // Only an Admin sets a meter's flag multiple.
    ["Meter admin", ["Admin", "Planner"]],
  ];
  for (const [who, roles] of members) {
    const id = await h.person(`Sample ${who}`);
    await withActor(h.appPool, h.admin, (tx) =>
      createRecord(tx, "site_member", { site_id: site, person_id: id, roles }),
    );
    people.set(who, { id, token: (await h.signIn(id)).token });
  }
});
after(() => h?.close());

it("lists each meter's actual PMs and due points on the asset and in its history (#1123)", async () => {
  setDay("2026-11-14");
  const asset = await makeAsset("Boiler pump");
  const meter = await makeMeter(asset, 115);
  const unused = await makeMeter(asset, null);
  const { pm } = await makePm(asset, {
    title: "Check shaft seal",
    ...meterTrigger(meter, 35, 115),
  });
  const { meters } = await api(
    "Technician",
    "GET",
    `/api/sites/${site}/assets/${asset}/meters`,
  );
  const plans = meters.find((row: Answer) => row.id === meter)?.pm_plans;
  assert.deepEqual(
    plans,
    (await api("Technician", "GET", meterPath(meter))).pm_plans,
  );
  assert.deepEqual(
    plans.map((plan: Answer) => [plan.id, plan.title, plan.next_due_reading]),
    [[pm.id, "Check shaft seal", 150]],
  );
  assert.deepEqual(
    meters.find((row: Answer) => row.id === unused)?.pm_plans,
    [],
  );
});

it("g1. DESIGN.md meter-only sample: from 14,020 every 500, order at 14,520, completed at 15,120, next due 15,520 with an overdue 15,020 row and a late 14,520 row", async () => {
  setDay("2026-11-14");
  const asset = await makeAsset("Air Compressor AC-2");
  const meter = await makeMeter(asset, 14_020);
  const { pm } = await makePm(asset, meterTrigger(meter, 500, 14_020));
  assert.equal(pm.next_due_reading, 14_520);
  assert.equal(pm.next_due_on, null);
  assert.deepEqual(pm.opens_at, { reading: 14_470, on: null });
  setDay("2026-12-07");
  await read(meter, 14_280);
  assert.equal(await openOrder(pm.id), null);
  setDay("2027-01-20");
  await read(meter, 14_480);
  const order = await openOrder(pm.id);
  assert.equal(order?.pm_due_reading, 14_520);
  setDay("2027-02-10");
  await read(meter, 15_060);
  let page = await detail(pm.id);
  assert.equal(page.open_work_order?.id, order?.id);
  assert.equal(page.pm.next_due_reading, 15_520);
  assert.deepEqual(rows(page.outcomes), [["overdue", null, 15_020]]);
  setDay("2027-02-16");
  await read(meter, 15_120);
  await complete(order?.id);
  page = await detail(pm.id);
  assert.deepEqual(rows(page.outcomes), [
    ["overdue", null, 15_020],
    ["late", null, 14_520],
  ]);
  assert.equal(page.outcomes[1].ended_reading, 15_120);
  assert.equal(page.pm.next_due_reading, 15_520);
  assert.equal(page.open_work_order, null);
});

it("g2. DESIGN.md combined sample: 14,520 hr or 12 Feb 2027, order on 5 Feb; open at 15,060 on 14 May gives one 13 May overdue row and next due 11 Aug with no meter row; completed 20 May at 15,120 gives 18 Aug and 15,620, meter governed 220% vs 208%", async () => {
  setDay("2026-11-14");
  const asset = await makeAsset("Air Compressor AC-3");
  const meter = await makeMeter(asset, 14_020);
  const { pm } = await makePm(asset, {
    ...meterTrigger(meter, 500, 14_020),
    ...timeTrigger("2026-11-14", 90, 7),
  });
  assert.equal(pm.next_due_on, "2027-02-12");
  assert.equal(pm.next_due_reading, 14_520);
  assert.deepEqual(pm.opens_at, { reading: 14_470, on: "2027-02-05" });
  setDay("2026-12-07");
  await read(meter, 14_280);
  setDay("2027-02-04");
  await sweep();
  assert.equal(await openOrder(pm.id), null);
  setDay("2027-02-05");
  await sweep();
  const order = await openOrder(pm.id);
  assert.equal(order?.pm_due_on, "2027-02-12");
  assert.equal(order?.pm_due_reading, 14_520);

  setDay("2027-05-14");
  await read(meter, 15_060);
  await sweep();
  let page = await detail(pm.id);
  assert.deepEqual(rows(page.outcomes), [["overdue", "2027-05-13", null]]);
  assert.equal(page.pm.next_due_on, "2027-08-11");
  assert.equal(page.pm.next_due_reading, null);
  assert.equal(page.pm.triggers.time.due_on, "2027-08-11");
  assert.equal(page.pm.triggers.meter, null);
  assert.equal(page.pm.opens_at, null);

  setDay("2027-05-20");
  await read(meter, 15_120);
  await complete(order?.id);
  page = await detail(pm.id);
  const done = page.outcomes.find(
    (o: { work_order_id: string | null }) => o.work_order_id === order?.id,
  );
  assert.equal(done.outcome, "late");
  assert.equal(done.governing, "meter");
  assert.equal(Math.round(done.meter_share * 100), 220);
  assert.equal(Math.round(done.time_share * 100), 208);
  assert.equal(page.pm.next_due_on, "2027-08-18");
  assert.equal(page.pm.next_due_reading, 15_620);
});

it("g4. an open combined order is late exactly when completing it now would be, also after an edit to its intervals or its triggers", async () => {
  const day0 = "2027-08-02";
  const noMeter = { meter_id: null, meter_interval: null, start_reading: null };
  const noTime = { interval_days: null, start_on: null, lead_days: null };
  const cases: [
    string,
    Record<string, unknown>,
    { days: number; day: number; reading: number; late: boolean },
  ][] = [
    ["not edited", {}, { days: 10, day: 11, reading: 520, late: false }],
    ["not edited", {}, { days: 10, day: 12, reading: 520, late: true }],
    ["not edited", {}, { days: 9, day: 10, reading: 552, late: false }],
    ["not edited", {}, { days: 10, day: 9, reading: 552, late: true }],
    // Time governs at 120% of the 10 days it was raised with, not of 100.
    [
      "days raised to 100",
      { interval_days: 100 },
      { days: 10, day: 12, reading: 520, late: true },
    ],
    // Time governs at 111% to 110.4%, and its window is still open.
    [
      "days raised to 90",
      { interval_days: 90 },
      { days: 9, day: 10, reading: 552, late: false },
    ],
    [
      "meter interval raised",
      { meter_interval: 5000 },
      { days: 10, day: 9, reading: 552, late: true },
    ],
    // The PM no longer reads the meter, so its last reading stays 460.
    [
      "meter trigger removed",
      noMeter,
      { days: 10, day: 9, reading: 552, late: false },
    ],
    [
      "meter trigger removed",
      noMeter,
      { days: 10, day: 12, reading: 552, late: true },
    ],
    [
      "time trigger removed",
      noTime,
      { days: 10, day: 12, reading: 520, late: true },
    ],
  ];
  for (const [n, [name, change, at]] of cases.entries()) {
    const say = `${name}: ${at.days} days, day ${at.day}, ${at.reading} hr`;
    setDay(day0);
    const asset = await makeAsset(`Coolant Pump CP-${n + 1}`);
    const meter = await makeMeter(asset, 0);
    const { pm } = await makePm(asset, {
      mode: "floating",
      ...meterTrigger(meter, 500, 0),
      ...timeTrigger(day0, at.days, 2),
    });
    setDay(plus(day0, at.days - 2));
    await read(meter, 460);
    await sweep();
    const order = await openOrder(pm.id);
    assert.equal(order?.late, false, say);
    if (Object.keys(change).length > 0) await edit(pm.id, change);
    setDay(plus(day0, at.day));
    await read(meter, at.reading);
    assert.equal((await openOrder(pm.id))?.late, at.late, say);
    await complete(order?.id);
    const [done] = (await detail(pm.id)).outcomes;
    assert.equal(done.outcome === "late", at.late, `${say}: ${done.outcome}`);
  }
});

it("g5. an open order is late exactly when completing it now would be, also after its PM moves to another meter", async () => {
  const day0 = "2027-08-02";
  const noMeter = { meter_id: null, meter_interval: null, start_reading: null };
  const noTime = { interval_days: null, start_on: null, lead_days: null };
  const cases = [
    { time: false, was: 552, now: 100, outcome: "early" },
    { time: false, was: 460, now: 10_000, outcome: "late" },
    { time: true, was: 552, now: 100, outcome: "on_time" },
    { time: true, was: 460, now: 10_000, outcome: "late" },
  ];
  for (const [n, at] of cases.entries()) {
    const say = `${at.time ? "combined" : "meter only"}: ${at.was} hr, then ${at.now} hr on the other meter`;
    setDay(day0);
    const asset = await makeAsset(`Coolant Pump CP-${n + 21}`);
    const meter = await makeMeter(asset, 0);
    const other = await makeMeter(asset, at.now);
    const { pm } = await makePm(asset, {
      mode: "floating",
      ...meterTrigger(meter, 500, 0),
      ...(at.time && timeTrigger(day0, 10, 2)),
    });
    setDay(plus(day0, 8));
    await read(meter, 460);
    await sweep();
    const order = await openOrder(pm.id);
    assert.equal(order?.late, false, say);
    setDay(plus(day0, 9));
    if (at.was !== 460) await read(meter, at.was);
    assert.equal((await openOrder(pm.id))?.late, at.was === 552, say);
    // Hum refuses the move in one save while the order is open. In two it
    // takes it: the PM runs by days alone in between.
    const { version } = (await detail(pm.id)).pm;
    const move = { version, meter_id: other };
    const refused = await api("Planner", "PATCH", pmPath(pm.id), move, 400);
    assert.equal(refused.problem, "order_open", say);
    await edit(pm.id, { ...noMeter, ...timeTrigger(day0, 10, 2) });
    await edit(pm.id, {
      ...meterTrigger(other, 500, 0),
      ...(!at.time && noTime),
    });
    assert.equal((await openOrder(pm.id))?.late, at.outcome === "late", say);
    await complete(order?.id);
    const [done] = (await detail(pm.id)).outcomes;
    assert.equal(done.outcome, at.outcome, say);
  }
});

it("g3. DESIGN.md never-behind sample: start 13,400 every 500 with 14,280 last confirmed gives next due 14,400, lead 14,350, forecast about 19 Dec", async () => {
  setDay("2026-11-14");
  const asset = await makeAsset("Air Compressor AC-4");
  const meter = await makeMeter(asset, 14_020, "hours");
  setDay("2026-12-07");
  await read(meter, 14_280);
  setDay("2026-12-08");
  const { pm } = await makePm(asset, meterTrigger(meter, 500, 13_400));
  assert.equal(pm.start_reading, 13_400);
  assert.equal(pm.next_due_reading, 14_400);
  assert.equal(pm.triggers.meter.start, 13_900);
  assert.equal(pm.triggers.meter.due, 14_400);
  assert.equal(pm.triggers.meter.lead, 14_350);
  assert.deepEqual(pm.opens_at, { reading: 14_350, on: null });
  assert.equal(Math.round(pm.meter.average_per_day * 10), 113);
  assert.deepEqual(pm.meter.last_confirmed?.value, 14_280);
  assert.equal(pm.triggers.meter.forecast.on, "2026-12-19");
  assert.equal(pm.triggers.likely_first, null);
});

it("a. meter and combined PMs, fixed and floating: field errors, decimals, never behind, a start above zero and the governing trigger", async () => {
  setDay("2027-03-01");
  const asset = await makeAsset("Boiler Feed Pump BP-1");
  const elsewhere = await makeMeter(await makeAsset("Glycol Chiller CH-9"), 0);
  const meter = await makeMeter(asset, 0);
  for (const [fields, field, problem] of [
    [meterTrigger(meter, 0, 0), "meter_interval", "interval_not_positive"],
    [meterTrigger(meter, 500, -1), "start_reading", "reading_negative"],
    [
      meterTrigger(meter, 500, 0, { meter_lead_percent: 10.5 }),
      "meter_lead_percent",
      "not_whole_percent",
    ],
    [
      meterTrigger(meter, 500, 0, { meter_lead_percent: 100 }),
      "meter_lead_percent",
      "not_whole_percent",
    ],
    [meterTrigger(elsewhere, 500, 0), "meter_id", "not_on_asset"],
  ] as const) {
    const refused = await api(
      "Planner",
      "POST",
      pms(),
      { asset_id: asset, title: "Refused", mode: "fixed", ...fields },
      400,
    );
    assert.equal(refused.field, field);
    assert.equal(refused.problem, problem);
  }
  const decimals = await makeMeter(await makeAsset("Dosing Pump DP-1"), 0);
  const { pm: fine } = await makePm(
    await assetOf(decimals),
    meterTrigger(decimals, 0.5, 0.25, { meter_lead_percent: 0 }),
  );
  assert.equal(fine.next_due_reading, 0.75);
  assert.equal(fine.triggers.meter.lead, 0.75);

  // A start above the current reading counts from it: first due 1,500.
  const { pm: fixed } = await makePm(asset, meterTrigger(meter, 500, 1_000));
  const { pm: floating } = await makePm(asset, {
    mode: "floating",
    ...meterTrigger(meter, 500, 1_000),
  });
  assert.equal(fixed.next_due_reading, 1_500);
  assert.equal(floating.next_due_reading, 1_500);
  setDay("2027-03-31");
  await read(meter, 1_460);
  const fixedOrder = await openOrder(fixed.id);
  const floatingOrder = await openOrder(floating.id);
  assert.equal(fixedOrder?.pm_due_reading, 1_500);
  assert.equal(floatingOrder?.pm_due_reading, 1_500);
  setDay("2027-04-01");
  await read(meter, 1_480);
  await complete(fixedOrder?.id);
  await complete(floatingOrder?.id);
  const fixedPage = await detail(fixed.id);
  const floatingPage = await detail(floating.id);
  assert.equal(fixedPage.outcomes[0].outcome, "on_time");
  assert.equal(floatingPage.outcomes[0].outcome, "on_time");
  assert.equal(fixedPage.pm.next_due_reading, 2_000);
  assert.equal(floatingPage.pm.next_due_reading, 1_980);

  // Never behind: a reading grid from 0 and a date grid from last year.
  const { pm: behind } = await makePm(asset, {
    ...meterTrigger(meter, 100, 0),
    ...timeTrigger("2026-01-01", 30, 3),
  });
  assert.equal(behind.next_due_reading, 1_500);
  assert.ok(behind.next_due_on >= today());
  assert.equal(
    ((Date.parse(behind.next_due_on) - Date.parse("2026-01-01")) / 86_400_000) %
      30,
    0,
  );

  // A combined floating PM: time governs one cycle, the meter the next.
  setDay("2027-05-01");
  const both = await makeMeter(await makeAsset("Boiler Feed Pump BP-2"), 0);
  const { pm: combined } = await makePm(await assetOf(both), {
    mode: "floating",
    ...meterTrigger(both, 1_000, 0),
    ...timeTrigger(today(), 30, 3),
  });
  setDay(plus("2027-05-01", 27));
  await sweep();
  const first = await openOrder(combined.id);
  assert.equal(first?.pm_due_on, plus("2027-05-01", 30));
  assert.equal(first?.pm_due_reading, 1_000);
  setDay(plus("2027-05-01", 30));
  await read(both, 200);
  await complete(first?.id);
  let page = await detail(combined.id);
  assert.equal(page.outcomes[0].governing, "time");
  assert.equal(page.outcomes[0].outcome, "on_time");
  assert.equal(page.outcomes[0].time_share, 1);
  assert.equal(page.outcomes[0].meter_share, 0.2);
  assert.equal(page.pm.next_due_on, plus("2027-05-01", 60));
  assert.equal(page.pm.next_due_reading, 1_200);
  setDay(plus("2027-05-01", 40));
  await read(both, 1_150);
  const second = await openOrder(combined.id);
  assert.equal(second?.pm_due_reading, 1_200);
  await complete(second?.id);
  page = await detail(combined.id);
  assert.equal(page.outcomes[0].governing, "meter");
  assert.equal(page.outcomes[0].outcome, "on_time");
  assert.equal(page.pm.next_due_on, plus("2027-05-01", 70));
  assert.equal(page.pm.next_due_reading, 2_150);
});

async function assetOf(meter: string) {
  const found = await h.pool.query<{ asset_id: string }>(
    "SELECT asset_id FROM meter WHERE id=$1",
    [meter],
  );
  return found.rows[0]?.asset_id ?? "";
}

it("a PM moved to another meter keeps each past cycle's unit", async () => {
  setDay("2027-02-01");
  const asset = await makeAsset("Forklift FL-9");
  const hours = await makeMeter(asset, 0);
  const { pm } = await makePm(asset, meterTrigger(hours, 200, 0));
  await skip(pm.id, 1);
  await read(hours, 390);
  await complete((await openOrder(pm.id))?.id);
  setDay("2027-02-02");
  const km = await makeMeter(asset, 5_000, "counter", "km");
  await edit(pm.id, meterTrigger(km, 1_000, 5_000));
  setDay("2027-02-03");
  await read(km, 5_950);
  await complete((await openOrder(pm.id))?.id);
  const units = (outcomes: Answer[]) =>
    outcomes.map((o) => [o.outcome, o.due_reading, o.meter_unit]);
  const page = await detail(pm.id);
  assert.equal(page.pm.meter.unit, "km");
  assert.deepEqual(units(page.outcomes), [
    ["on_time", 6_000, "km"],
    ["on_time", 400, "hr"],
    ["skipped", 200, "hr"],
  ]);
  const list = await api("Planner", "GET", pms());
  const row = list.pms.find((p: Answer) => p.id === pm.id);
  assert.deepEqual(units([row.last_outcome]), [["on_time", 6_000, "km"]]);
});

it("b. a confirmed reading at the lead point opens one order in its own transaction, also when synced; a flagged reading opens none until confirmed; lead defaults to 10%", async () => {
  setDay("2027-04-01");
  const sameXact = async (reading: string, order: string) =>
    (
      await h.pool.query<{ same: boolean }>(
        `SELECT (SELECT sync_txid FROM meter_reading WHERE id=$1)
          = (SELECT sync_txid FROM work_order WHERE id=$2) AS same`,
        [reading, order],
      )
    ).rows[0]?.same;

  const meter = await makeMeter(
    await makeAsset("Hydraulic Press HP-1"),
    0,
    "hours",
  );
  const { pm } = await makePm(
    await assetOf(meter),
    meterTrigger(meter, 200, 0),
  );
  assert.equal(pm.meter_lead_percent, 10);
  assert.equal(pm.triggers.meter.lead, 180);
  setDay("2027-04-11");
  await read(meter, 179);
  assert.equal(await openOrder(pm.id), null);
  setDay("2027-04-12");
  const reading = await read(meter, 180);
  const order = await openOrder(pm.id);
  assert.equal(order?.pm_due_reading, 200);
  assert.equal(await sameXact(reading, order?.id), true);
  setDay("2027-04-13");
  await read(meter, 195);
  assert.equal((await orders(pm.id)).length, 1);

  setDay("2027-04-01");
  const synced = await makeMeter(
    await makeAsset("Hydraulic Press HP-2"),
    0,
    "hours",
  );
  const { pm: syncedPm } = await makePm(
    await assetOf(synced),
    meterTrigger(synced, 200, 0),
  );
  setDay("2027-04-11");
  const recordId = randomUUID();
  const { receipts } = await api("Technician", "POST", "/api/sync/push", {
    changes: [
      {
        change_id: randomUUID(),
        site_id: site,
        table: "meter_reading",
        record_id: recordId,
        op: "create",
        base: {},
        fields: {
          meter_id: synced,
          value: 185,
          source: "typed",
          recorded_at: clock.toISOString(),
        },
        made_at: clock.toISOString(),
        made_offline: true,
      },
    ],
  });
  assert.equal(receipts[0].outcome, "applied", JSON.stringify(receipts[0]));
  const syncedOrder = await openOrder(syncedPm.id);
  assert.equal(syncedOrder?.pm_due_reading, 200);
  assert.equal(await sameXact(recordId, syncedOrder?.id), true);

  setDay("2027-04-01");
  const flagged = await makeMeter(
    await makeAsset("Hydraulic Press HP-3"),
    0,
    "hours",
  );
  const { pm: flaggedPm } = await makePm(
    await assetOf(flagged),
    meterTrigger(flagged, 200, 0),
  );
  setDay("2027-04-03");
  // 95 hr a day is more than an hours meter can run.
  const high = await read(flagged, 190);
  assert.equal(await statusOf(flagged, high), "flagged");
  await sweep();
  assert.equal(await openOrder(flaggedPm.id), null);
  await decide(flagged, { kind: "confirm", reading_id: high });
  const confirmed = await openOrder(flaggedPm.id);
  assert.equal(confirmed?.pm_due_reading, 200);
  assert.equal((await orders(flaggedPm.id)).length, 1);
});

it("c. combined: either trigger can open the order; due points passed while it is open count on the time trigger only, on the grid in force when the order was made", async () => {
  const day0 = "2027-05-01";
  setDay(day0);
  const meterFirstMeter = await makeMeter(
    await makeAsset("Cooling Tower Fan CT-1"),
    0,
  );
  const { pm: meterFirst } = await makePm(await assetOf(meterFirstMeter), {
    ...meterTrigger(meterFirstMeter, 1_000, 0),
    ...timeTrigger(day0, 30, 3),
  });
  const timeFirstMeter = await makeMeter(
    await makeAsset("Cooling Tower Fan CT-2"),
    0,
  );
  const { pm: timeFirst } = await makePm(await assetOf(timeFirstMeter), {
    ...meterTrigger(timeFirstMeter, 1_000, 0),
    ...timeTrigger(day0, 30, 3),
  });

  setDay(plus(day0, 5));
  await read(meterFirstMeter, 905);
  await read(timeFirstMeter, 50);
  const byMeter = await openOrder(meterFirst.id);
  assert.equal(byMeter?.pm_due_on, plus(day0, 30));
  assert.equal(byMeter?.pm_due_reading, 1_000);
  assert.equal(await openOrder(timeFirst.id), null);

  setDay(plus(day0, 27));
  await sweep();
  const byTime = await openOrder(timeFirst.id);
  assert.equal(byTime?.pm_due_on, plus(day0, 30));
  assert.equal(byTime?.pm_due_reading, 1_000);
  assert.equal((await orders(meterFirst.id)).length, 1);

  // A shorter interval saved while open applies from the cycle's end.
  await edit(timeFirst.id, { interval_days: 10 });
  for (const [day, reading] of [
    [40, 1_500],
    [50, 2_100],
    [65, 2_600],
  ] as const) {
    setDay(plus(day0, day));
    await read(timeFirstMeter, reading);
    await sweep();
  }
  const page = await detail(timeFirst.id);
  assert.equal(page.open_work_order?.id, byTime?.id);
  assert.deepEqual(rows(page.outcomes), [["overdue", plus(day0, 60), null]]);
  assert.equal((await orders(timeFirst.id)).length, 1);
});

it("d. a late confirmation moves the open order's due reading, same order; rollover and replacement shift every due point, an open order's too", async () => {
  const day0 = "2027-06-01";
  setDay(day0);
  const meter = await makeMeter(
    await makeAsset("Air Compressor AC-5"),
    13_520,
    "hours",
  );
  const { pm } = await makePm(await assetOf(meter), {
    mode: "floating",
    ...meterTrigger(meter, 500, 13_520),
  });
  setDay(plus(day0, 40));
  await read(meter, 13_980);
  const first = await openOrder(pm.id);
  assert.equal(first?.pm_due_reading, 14_020);
  setDay(plus(day0, 41));
  // 40 hr in a day: flagged, so the completion counts 13,980.
  const flagged = await read(meter, 14_020);
  assert.equal(await statusOf(meter, flagged), "flagged");
  await complete(first?.id);
  let page = await detail(pm.id);
  assert.equal(page.pm.next_due_reading, 14_480);
  const finished = page.outcomes;
  setDay(plus(day0, 60));
  await read(meter, 14_440);
  const next = await openOrder(pm.id);
  assert.equal(next?.pm_due_reading, 14_480);
  await decide(meter, { kind: "confirm", reading_id: flagged });
  page = await detail(pm.id);
  assert.equal(page.open_work_order?.id, next?.id);
  assert.equal(page.open_work_order?.pm_due_reading, 14_520);
  assert.deepEqual(page.outcomes, finished);
  const { confirmed_at, ...moved } = page.meter_note;
  assert.deepEqual(moved, {
    kind: "due_point_updated",
    work_order: { id: next?.id, code: next?.code },
    from: 14_480,
    to: 14_520,
  });
  assert.ok(justNow(confirmed_at));
  assert.equal((await activity("pm", pm.id))[0], "Due point updated");
  assert.equal(
    (await activity("asset", await assetOf(meter)))[0],
    "Flagged reading confirmed",
  );

  const day1 = "2027-07-01";
  setDay(day1);
  const dial = await makeMeter(await makeAsset("Air Compressor AC-6"), 0);
  const asset = await assetOf(dial);
  const { pm: short } = await makePm(asset, meterTrigger(dial, 500, 0));
  const { pm: long } = await makePm(asset, meterTrigger(dial, 2_000, 0));
  const { pm: both } = await makePm(asset, {
    ...meterTrigger(dial, 1_000, 0),
    ...timeTrigger(day1, 90, 7),
  });
  setDay(plus(day1, 30));
  await read(dial, 460);
  const open = await openOrder(short.id);
  assert.equal(open?.pm_due_reading, 500);
  setDay(plus(day1, 31));
  await decide(dial, {
    kind: "rollover",
    old_final: 480,
    new_start: 0,
    effective_at: clock.toISOString(),
    reading_id: null,
  });
  const due = async () => [
    (await openOrder(short.id))?.pm_due_reading,
    (await detail(long.id)).pm.next_due_reading,
    (await detail(both.id)).pm.next_due_reading,
  ];
  assert.deepEqual(await due(), [20, 1_520, 520]);
  assert.equal((await openOrder(short.id))?.id, open?.id);
  const rolledOn = clock.toISOString();
  assert.deepEqual((await detail(short.id)).meter_note, {
    kind: "meter_reset",
    reset: "rollover",
    on: rolledOn,
    due_reading: 20,
    use_left: 20,
  });
  assert.deepEqual((await detail(long.id)).meter_note, {
    kind: "meter_reset",
    reset: "rollover",
    on: rolledOn,
    due_reading: 1_520,
    use_left: 1_520,
  });
  assert.equal((await activity("pm", long.id))[0], "Meter rollover recorded");
  assert.equal((await activity("asset", asset))[0], "Meter rollover recorded");
  setDay(plus(day1, 32));
  await read(dial, 10);
  setDay(plus(day1, 33));
  await decide(dial, {
    kind: "replacement",
    old_final: 15,
    new_start: 1_000,
    effective_at: clock.toISOString(),
    reading_id: null,
  });
  assert.deepEqual(await due(), [1_005, 2_505, 1_505]);
  assert.equal((await openOrder(short.id))?.id, open?.id);
  assert.deepEqual((await detail(short.id)).meter_note, {
    kind: "meter_reset",
    reset: "replacement",
    on: clock.toISOString(),
    due_reading: 1_005,
    use_left: 5,
  });
  assert.equal(
    (await activity("pm", short.id))[0],
    "Meter replacement recorded",
  );
  assert.equal((await orders(short.id)).length, 1);
});

it("e. a flagged reading confirmed after completion corrects the next start, with and without a next order, and keeps the finished outcome; held and void readings move no due point; a void re-works due points and a raised order stays", async () => {
  // Without a next order: the corrected start is past the reading.
  const day0 = "2027-08-01";
  setDay(day0);
  const plain = await makeMeter(
    await makeAsset("Conveyor Gearbox GB-1"),
    0,
    "hours",
  );
  const { pm: alone } = await makePm(
    await assetOf(plain),
    meterTrigger(plain, 500, 0),
  );
  setDay(plus(day0, 30));
  await read(plain, 460);
  const order = await openOrder(alone.id);
  setDay(plus(day0, 31));
  const jump = await read(plain, 1_060);
  assert.equal(await statusOf(plain, jump), "flagged");
  await complete(order?.id);
  let page = await detail(alone.id);
  assert.equal(page.outcomes[0].outcome, "on_time");
  assert.equal(page.pm.next_due_reading, 1_000);
  const scored = page.outcomes;
  await decide(plain, { kind: "confirm", reading_id: jump });
  page = await detail(alone.id);
  assert.equal(page.pm.next_due_reading, 1_500);
  assert.equal(page.open_work_order, null);
  assert.deepEqual(page.outcomes, scored);
  const { confirmed_at, ...corrected } = page.meter_note;
  assert.deepEqual(corrected, {
    kind: "start_corrected",
    work_order: { id: order?.id, code: order?.code, outcome: "on_time" },
    reading: 1_060,
    next_due_reading: 1_500,
  });
  assert.ok(justNow(confirmed_at));
  assert.equal((await activity("pm", alone.id))[0], "Start point corrected");

  // With a next order: it stays open and its due reading moves.
  setDay(day0);
  const busy = await makeMeter(
    await makeAsset("Conveyor Gearbox GB-2"),
    0,
    "hours",
  );
  const { pm: withNext } = await makePm(
    await assetOf(busy),
    meterTrigger(busy, 500, 0),
  );
  setDay(plus(day0, 30));
  await read(busy, 460);
  const done = await openOrder(withNext.id);
  setDay(plus(day0, 31));
  const late = await read(busy, 1_060);
  await complete(done?.id);
  setDay(plus(day0, 80));
  await read(busy, 1_400);
  const next = await openOrder(withNext.id);
  assert.equal(next?.pm_due_reading, 1_000);
  const before = (await detail(withNext.id)).outcomes;
  await decide(busy, { kind: "confirm", reading_id: late });
  page = await detail(withNext.id);
  assert.equal(page.open_work_order?.id, next?.id);
  assert.equal(page.open_work_order?.pm_due_reading, 1_500);
  assert.deepEqual(page.outcomes, before);

  // Held and void readings never count.
  const day1 = "2027-09-01";
  setDay(day1);
  const quiet = await makeMeter(
    await makeAsset("Conveyor Gearbox GB-3"),
    0,
    "hours",
  );
  const { pm: still } = await makePm(
    await assetOf(quiet),
    meterTrigger(quiet, 500, 0),
  );
  setDay(plus(day1, 20));
  await withActor(h.appPool, people.get("Technician")?.id ?? "", (tx) =>
    tx.client.query(
      `INSERT INTO meter_reading(id,site_id,meter_id,value,source,recorded_at,held)
       VALUES($1,$2,$3,5000,'typed',$4,true)`,
      [randomUUID(), site, quiet, clock.toISOString()],
    ),
  );
  setDay(plus(day1, 21));
  await read(quiet, 300);
  setDay(plus(day1, 22));
  const wild = await read(quiet, 4_000);
  assert.equal(await statusOf(quiet, wild), "flagged");
  await decide(quiet, {
    kind: "void",
    reading_id: wild,
    reason: "Misread dial",
  });
  page = await detail(still.id);
  assert.equal(page.pm.next_due_reading, 500);
  assert.equal(page.open_work_order, null);
  assert.deepEqual(page.outcomes, []);

  // A void re-works the due points; the order it raised stays.
  const day2 = "2027-10-01";
  setDay(day2);
  const redo = await makeMeter(
    await makeAsset("Conveyor Gearbox GB-4"),
    0,
    "hours",
  );
  const { pm: floating } = await makePm(await assetOf(redo), {
    mode: "floating",
    ...meterTrigger(redo, 500, 0),
  });
  setDay(plus(day2, 30));
  await read(redo, 460);
  const firstOrder = await openOrder(floating.id);
  setDay(plus(day2, 32));
  await read(redo, 500);
  setDay(plus(day2, 33));
  const ended = await read(redo, 520);
  await complete(firstOrder?.id);
  assert.equal((await detail(floating.id)).pm.next_due_reading, 1_020);
  setDay(plus(day2, 55));
  const raising = await read(redo, 975);
  const raised = await openOrder(floating.id);
  assert.equal(raised?.pm_due_reading, 1_020);
  const kept = (await detail(floating.id)).outcomes;
  await decide(redo, {
    kind: "void",
    reading_id: ended,
    reason: "Wrong meter",
  });
  page = await detail(floating.id);
  assert.equal(page.open_work_order?.id, raised?.id);
  assert.equal(page.open_work_order?.pm_due_reading, 1_000);
  assert.deepEqual(page.outcomes, kept);
  // The void's own line explains the move; the page adds no note.
  assert.equal(page.meter_note, null);
  await decide(redo, {
    kind: "void",
    reading_id: raising,
    reason: "Wrong meter",
  });
  page = await detail(floating.id);
  assert.equal(page.open_work_order?.id, raised?.id);
  assert.equal((await orders(floating.id)).length, 2);
});

it("e2. meter only, the order open past the next due reading: a completion reading confirmed late still corrects the next start, and changes no outcome", async () => {
  // Meter only: 1,000 passes while the order for 500 is open.
  const day0 = "2028-02-01";
  setDay(day0);
  const hours = await makeMeter(
    await makeAsset("Palletizer Gearbox GB-5"),
    0,
    "hours",
  );
  const { pm: meterOnly } = await makePm(
    await assetOf(hours),
    meterTrigger(hours, 500, 0),
  );
  setDay(plus(day0, 30));
  await read(hours, 460);
  const order = await openOrder(meterOnly.id);
  setDay(plus(day0, 60));
  await read(hours, 1_010);
  setDay(plus(day0, 61));
  const jump = await read(hours, 1_510);
  assert.equal(await statusOf(hours, jump), "flagged");
  await complete(order?.id);
  let page = await detail(meterOnly.id);
  assert.equal(page.pm.next_due_reading, 1_500);
  assert.deepEqual(rows(page.outcomes).sort(), [
    ["late", null, 500],
    ["overdue", null, 1_000],
  ]);
  const scored = page.outcomes;
  await decide(hours, { kind: "confirm", reading_id: jump });
  page = await detail(meterOnly.id);
  assert.equal(page.pm.next_due_reading, 2_000);
  assert.equal(page.open_work_order, null);
  assert.deepEqual(page.outcomes, scored);
  assert.equal(page.meter_note.kind, "start_corrected");
  assert.equal(page.meter_note.work_order.id, order?.id);
  assert.equal(page.meter_note.next_due_reading, 2_000);
});

it("e3. combined, the order open past the next due date: a completion reading confirmed late still corrects the next start, and changes no outcome", async () => {
  const day1 = "2028-06-01";
  setDay(day1);
  const both = await makeMeter(
    await makeAsset("Palletizer Compressor AC-5"),
    0,
    "hours",
  );
  const { pm: combined } = await makePm(await assetOf(both), {
    ...timeTrigger(day1, 90, 9),
    ...meterTrigger(both, 500, 0),
  });
  setDay(plus(day1, 85));
  await sweep();
  const dated = await openOrder(combined.id);
  assert.equal(dated?.pm_due_on, plus(day1, 90));
  setDay(plus(day1, 184));
  await read(both, 200);
  setDay(plus(day1, 185));
  const late = await read(both, 240);
  assert.equal(await statusOf(both, late), "flagged");
  await complete(dated?.id);
  let page = await detail(combined.id);
  assert.equal(page.pm.next_due_reading, 700);
  const scored = page.outcomes;
  assert.deepEqual(scored.map((o: Answer) => [o.outcome, o.due_on]).sort(), [
    ["late", plus(day1, 90)],
    ["overdue", plus(day1, 180)],
  ]);
  await decide(both, { kind: "confirm", reading_id: late });
  page = await detail(combined.id);
  assert.equal(page.pm.next_due_reading, 740);
  assert.deepEqual(page.outcomes, scored);
});

it("f. an interval edited while the order is open, then the cycle skipped: fixed, floating with the skip after the due point, and combined", async () => {
  const day0 = "2027-11-01";
  setDay(day0);
  const fixedMeter = await makeMeter(await makeAsset("Vacuum Pump VP-1"), 0);
  const { pm: fixed } = await makePm(
    await assetOf(fixedMeter),
    meterTrigger(fixedMeter, 500, 0),
  );
  setDay(plus(day0, 30));
  await read(fixedMeter, 460);
  const fixedOrder = await openOrder(fixed.id);
  await edit(fixed.id, { meter_interval: 300 });
  assert.equal((await openOrder(fixed.id))?.pm_due_reading, 500);
  assert.equal((await openOrder(fixed.id))?.id, fixedOrder?.id);
  await skip(fixed.id, fixedOrder?.pm_cycle_index);
  let page = await detail(fixed.id);
  assert.deepEqual(rows(page.outcomes), [["skipped", null, 500]]);
  assert.equal(page.pm.next_due_reading, 800);
  assert.equal(page.open_work_order, null);

  // Floating meter: skipped at 560, past the 500 due point: 560 + 300.
  setDay(day0);
  const floatMeter = await makeMeter(await makeAsset("Vacuum Pump VP-2"), 0);
  const { pm: floating } = await makePm(await assetOf(floatMeter), {
    mode: "floating",
    ...meterTrigger(floatMeter, 500, 0),
  });
  setDay(plus(day0, 30));
  await read(floatMeter, 460);
  const floatOrder = await openOrder(floating.id);
  await edit(floating.id, { meter_interval: 300 });
  setDay(plus(day0, 40));
  await read(floatMeter, 560);
  await skip(floating.id, floatOrder?.pm_cycle_index);
  page = await detail(floating.id);
  assert.equal(page.pm.next_due_reading, 860);

  // Floating time: skipped on day 35, past the day-30 due date: day 35 + 20.
  setDay(day0);
  const { pm: floatingTime } = await makePm(
    await makeAsset("Vacuum Pump VP-3"),
    {
      mode: "floating",
      ...timeTrigger(day0, 30, 3),
    },
  );
  setDay(plus(day0, 27));
  await sweep();
  const timeOrder = await openOrder(floatingTime.id);
  assert.equal(timeOrder?.pm_due_on, plus(day0, 30));
  await edit(floatingTime.id, { interval_days: 20 });
  setDay(plus(day0, 35));
  await skip(floatingTime.id, timeOrder?.pm_cycle_index);
  page = await detail(floatingTime.id);
  assert.equal(page.pm.next_due_on, plus(day0, 55));

  // Combined fixed: time governs at the skip, so it moves on to the next
  // point on the new grid; the meter restarts from the reading at the skip.
  setDay(day0);
  const bothMeter = await makeMeter(await makeAsset("Vacuum Pump VP-4"), 0);
  const { pm: combined } = await makePm(await assetOf(bothMeter), {
    ...meterTrigger(bothMeter, 1_000, 0),
    ...timeTrigger(day0, 30, 3),
  });
  setDay(plus(day0, 27));
  await sweep();
  const bothOrder = await openOrder(combined.id);
  await edit(combined.id, { interval_days: 20, meter_interval: 600 });
  setDay(plus(day0, 28));
  await read(bothMeter, 200);
  await skip(combined.id, bothOrder?.pm_cycle_index);
  page = await detail(combined.id);
  assert.equal(page.outcomes[0].outcome, "skipped");
  assert.equal(page.pm.next_due_on, plus(day0, 50));
  assert.equal(page.pm.next_due_reading, 800);
});

it("f2. due points passed on the old grid while the order is open: a fixed PM still counts one new interval from the ended cycle's due point", async () => {
  const day0 = "2027-12-01";
  for (const end of ["skip", "complete"] as const) {
    setDay(day0);
    const meter = await makeMeter(await makeAsset(`Sample Mixer ${end}`), 0);
    const { pm } = await makePm(
      await assetOf(meter),
      meterTrigger(meter, 200, 0),
    );
    const { pm: timed } = await makePm(
      await makeAsset(`Sample Conveyor ${end}`),
      timeTrigger(day0, 14, 3),
    );
    setDay(plus(day0, 11));
    await read(meter, 190);
    await sweep();
    const order = await openOrder(pm.id);
    const timeOrder = await openOrder(timed.id);
    await edit(pm.id, { meter_interval: 350 });
    await edit(timed.id, { interval_days: 25 });
    setDay(plus(day0, 29));
    await read(meter, 415);
    await sweep();
    if (end === "skip") {
      await skip(pm.id, order?.pm_cycle_index);
      await skip(timed.id, timeOrder?.pm_cycle_index);
    } else {
      await complete(order?.id);
      await complete(timeOrder?.id);
    }
    // 400 and day 28 were recorded on the old grid; 200 + 350 and 14 + 25.
    const page = await detail(pm.id);
    assert.ok(
      page.outcomes.some(
        (o: { outcome: string; due_reading: number }) =>
          o.outcome === "overdue" && o.due_reading === 400,
      ),
      end,
    );
    assert.equal(page.pm.next_due_reading, 550, end);
    assert.equal((await detail(timed.id)).pm.next_due_on, plus(day0, 39), end);
  }
});

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

it("h. simulation: 60 meter and combined PMs through the API make no duplicate order, at most one open order per PM, and exactly one outcome per ended cycle with no gaps", async () => {
  const random = rng(519);
  const day0 = "2028-01-03";
  const days = 60;
  setDay(day0);
  const meters: { id: string; value: number; rate: number }[] = [];
  const ids: string[] = [];
  for (let i = 1; i <= 30; i++) {
    const meter = await makeMeter(await makeAsset(`Sample Line Pump ${i}`), 0);
    const asset = await assetOf(meter);
    meters.push({ id: meter, value: 0, rate: 8 + Math.floor(random() * 18) });
    const interval = 50 + 10 * Math.floor(random() * 6);
    ids.push(
      (
        await makePm(asset, {
          title: `Meter PM ${i}`,
          mode: random() < 0.5 ? "fixed" : "floating",
          ...meterTrigger(meter, interval, 0, {
            meter_lead_percent: Math.floor(random() * 30),
          }),
        })
      ).pm.id,
      (
        await makePm(asset, {
          title: `Combined PM ${i}`,
          mode: random() < 0.5 ? "fixed" : "floating",
          ...meterTrigger(meter, interval * 2, 0),
          ...timeTrigger(day0, 7 + Math.floor(random() * 10), 2),
        })
      ).pm.id,
    );
  }
  const counts = {
    readings: 0,
    flagged: 0,
    completed: 0,
    cancelled: 0,
    skipped: 0,
  };
  const pending: { meter: string; reading: string }[] = [];
  for (let day = 1; day <= days; day++) {
    setDay(plus(day0, day));
    for (const { meter, reading } of pending.splice(0))
      await decide(meter, {
        kind: "void",
        reading_id: reading,
        reason: "Misread dial",
      });
    for (const m of meters) {
      if (random() < 0.25) continue;
      if (random() < 0.04) {
        // A misread below the last reading: flagged, voided the next day.
        pending.push({
          meter: m.id,
          reading: await read(m.id, Math.max(0, m.value - 7)),
        });
        counts.flagged += 1;
        continue;
      }
      m.value += Math.round(m.rate * (0.5 + random()));
      await read(m.id, m.value);
      counts.readings += 1;
    }
    await sweep();
    const open = await h.pool.query<{
      id: string;
      pm_id: string;
      pm_cycle_index: number;
    }>(
      `SELECT id, pm_id, pm_cycle_index FROM work_order
        WHERE pm_id = ANY($1) AND status = 'approved' AND deleted_at IS NULL
        ORDER BY array_position($1::uuid[], pm_id)`,
      [ids],
    );
    for (const order of open.rows) {
      const roll = random();
      if (roll < 0.4) {
        await complete(order.id);
        counts.completed += 1;
      } else if (roll < 0.47) {
        await move(order.id, "cancel", "approved");
        counts.cancelled += 1;
      } else if (roll < 0.54) {
        await skip(order.pm_id, order.pm_cycle_index);
        counts.skipped += 1;
      }
    }
  }

  const ended = "status IN ('complete','closed','cancelled')";
  const none = async (what: string, sql: string) => {
    const found = await h.pool.query(sql, [ids]);
    assert.equal(
      found.rowCount,
      0,
      `${what}: ${JSON.stringify(found.rows.slice(0, 5))}`,
    );
  };
  await none(
    "duplicate orders",
    `SELECT pm_id, pm_cycle_index FROM work_order WHERE pm_id = ANY($1)
      GROUP BY 1, 2 HAVING count(*) > 1`,
  );
  await none(
    "more than one open order",
    `SELECT pm_id FROM work_order WHERE pm_id = ANY($1) AND NOT ${ended}
      GROUP BY 1 HAVING count(*) > 1`,
  );
  await none(
    "an ended order without exactly one outcome for its cycle",
    `SELECT w.id FROM work_order w LEFT JOIN pm_cycle_outcome o
        ON o.pm_id = w.pm_id AND o.cycle_index = w.pm_cycle_index
      WHERE w.pm_id = ANY($1) AND w.${ended}
      GROUP BY w.id HAVING count(o.id) <> 1`,
  );
  await none(
    "an open order whose cycle already ended",
    `SELECT w.id FROM work_order w JOIN pm_cycle_outcome o
        ON o.pm_id = w.pm_id AND o.cycle_index >= w.pm_cycle_index
      WHERE w.pm_id = ANY($1) AND NOT w.${ended}`,
  );
  await none(
    "a gap in a PM's cycles",
    `SELECT pm_id FROM (
        SELECT pm_id, cycle_index FROM pm_cycle_outcome WHERE pm_id = ANY($1)
        UNION SELECT pm_id, pm_cycle_index FROM work_order WHERE pm_id = ANY($1)
      ) c GROUP BY pm_id
      HAVING min(cycle_index) <> 1 OR count(DISTINCT cycle_index) <> max(cycle_index)`,
  );
  const cycles = await h.pool.query<{ n: number }>(
    `SELECT p.id, count(o.id)::int AS n FROM pm p
       LEFT JOIN pm_cycle_outcome o ON o.pm_id = p.id
      WHERE p.id = ANY($1) GROUP BY p.id`,
    [ids],
  );
  const perPm = cycles.rows.map((row) => row.n);
  const outcomes = await h.pool.query<{ outcome: string; n: number }>(
    `SELECT outcome, count(*)::int AS n FROM pm_cycle_outcome
      WHERE pm_id = ANY($1) GROUP BY 1 ORDER BY 1`,
    [ids],
  );
  const total = (
    await h.pool.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM work_order WHERE pm_id = ANY($1)",
      [ids],
    )
  ).rows[0]?.n;
  console.log(
    `simulation: ${ids.length} PMs over ${days} days; ${JSON.stringify(counts)}; ` +
      `${total} orders; outcomes ${JSON.stringify(Object.fromEntries(outcomes.rows.map((r) => [r.outcome, r.n])))}; ` +
      `cycles per PM min ${Math.min(...perPm)} mean ${(perPm.reduce((a, b) => a + b, 0) / perPm.length).toFixed(1)}`,
  );
  assert.equal(ids.length, 60);
  assert.ok(Math.min(...perPm) >= 2, "every PM ran at least two cycles");
  assert.ok(perPm.reduce((a, b) => a + b, 0) / perPm.length >= 3);
});

it("i. a reading at the next lead point, the completion, a skip, an edit, the sweep, an asset state change and a switch off at once: no deadlock, one outcome, at most one open order", async () => {
  const day0 = "2028-04-03";
  for (let round = 0; round < 6; round++) {
    setDay(day0);
    const asset = await makeAsset(`Sample Mixer ${round + 1}`);
    const meter = await makeMeter(asset, 0);
    const { pm } = await makePm(asset, {
      mode: round % 2 ? "floating" : "fixed",
      ...meterTrigger(meter, 100, 0),
      ...(round % 3 === 2 && timeTrigger(day0, 30, 3)),
    });
    setDay(plus(day0, 5));
    await read(meter, 95);
    const order = await openOrder(pm.id);
    assert.ok(order);
    await startOrder(order.id);
    const version = (await detail(pm.id)).pm.version;
    setDay(plus(day0, 6));
    const settled = await Promise.allSettled([
      call("Technician", "POST", `/api/work-orders/${order.id}/complete`, {
        from: "in_progress",
      }),
      call("Team lead", "POST", `${pmPath(pm.id)}/skip`, {
        kind: "skip",
        cycle_index: order.pm_cycle_index,
        reason: "Line stopped",
      }),
      call("Technician", "POST", `${meterPath(meter)}/readings`, {
        id: randomUUID(),
        value: 195,
        source: "typed",
        recorded_at: clock.toISOString(),
      }),
      call("Technician", "POST", "/api/sync/push", {
        changes: [
          {
            change_id: randomUUID(),
            site_id: site,
            table: "meter_reading",
            record_id: randomUUID(),
            op: "create",
            base: {},
            fields: {
              meter_id: meter,
              value: 196,
              source: "typed",
              recorded_at: clock.toISOString(),
            },
            made_at: clock.toISOString(),
          },
        ],
      }),
      call("Planner", "PATCH", pmPath(pm.id), { version, meter_interval: 120 }),
      sweep(),
      call("Planner", "POST", `/api/assets/${asset}/state`, {
        from: "in_service",
        to: "out_of_service",
      }),
      call("Planner", "POST", `${pmPath(pm.id)}/switch-off`, {
        reason: "Line rebuilt",
      }),
    ]);
    for (const result of settled) {
      assert.equal(
        result.status,
        "fulfilled",
        String((result as PromiseRejectedResult).reason),
      );
      const value = (result as PromiseFulfilledResult<unknown>).value;
      if (value && typeof value === "object" && "status" in value)
        assert.ok(
          (value as { status: number }).status < 500,
          JSON.stringify(value),
        );
    }
    const outcomes = await h.pool.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM pm_cycle_outcome WHERE pm_id=$1 AND cycle_index=$2",
      [pm.id, order.pm_cycle_index],
    );
    assert.equal(outcomes.rows[0]?.n, 1);
    const open = (await orders(pm.id)).filter(
      (o) => !["complete", "closed", "cancelled"].includes(o.status),
    );
    assert.ok(open.length <= 1, JSON.stringify(open));
  }
});

it("j. a late offline completion made at an earlier reading opens the next order at once when the meter has already passed the next lead point", async () => {
  const day0 = "2028-05-01";
  setDay(day0);
  const meter = await makeMeter(await makeAsset("Sample Blower BL-1"), 0);
  const { pm } = await makePm(
    await assetOf(meter),
    meterTrigger(meter, 100, 0),
  );
  setDay(plus(day0, 5));
  await read(meter, 95);
  const order = await openOrder(pm.id);
  assert.equal(order?.pm_due_reading, 100);
  await startOrder(order?.id);
  setDay(plus(day0, 6));
  await read(meter, 100);
  setDay(plus(day0, 8));
  await read(meter, 195);
  setDay(plus(day0, 9));
  const { receipts } = await api("Technician", "POST", "/api/sync/push", {
    changes: [
      {
        change_id: randomUUID(),
        site_id: site,
        table: "work_order",
        record_id: order?.id,
        op: "command",
        base: {},
        fields: { kind: "complete", from: "in_progress" },
        made_at: `${plus(day0, 6)}T13:00:00.000Z`,
        made_offline: true,
      },
    ],
  });
  assert.equal(receipts[0].outcome, "applied", JSON.stringify(receipts[0]));
  const page = await detail(pm.id);
  assert.equal(page.outcomes[0].ended_reading, 100);
  // The meter is at 195, past the next lead point of 190.
  assert.equal(page.open_work_order?.pm_due_reading, 200);
  assert.equal(page.open_work_order?.pm_cycle_index, 2);
});

/**
 * A 500-hour order opened at 460 and started, finished on a phone with no
 * signal at 990, whose sync comes after 1,005 is confirmed.
 */
async function finishedOfflineBefore1005(
  day0: string,
  name: string,
  fields: Record<string, unknown> = {},
) {
  setDay(day0);
  const meter = await makeMeter(await makeAsset(name), 0);
  const { pm } = await makePm(await assetOf(meter), {
    ...meterTrigger(meter, 500, 0),
    ...fields,
  });
  setDay(plus(day0, 30));
  await read(meter, 460);
  const order = await openOrder(pm.id);
  assert.equal(order?.pm_due_reading, 500);
  await startOrder(order?.id);
  setDay(plus(day0, 60));
  await read(meter, 990);
  setDay(plus(day0, 62));
  await read(meter, 1_005);
  const before = await detail(pm.id);
  setDay(plus(day0, 63));
  const { receipts } = await api("Technician", "POST", "/api/sync/push", {
    changes: [
      {
        change_id: randomUUID(),
        site_id: site,
        table: "work_order",
        record_id: order?.id,
        op: "command",
        base: {},
        fields: { kind: "complete", from: "in_progress" },
        made_at: `${plus(day0, 60)}T13:00:00.000Z`,
        made_offline: true,
      },
    ],
  });
  assert.equal(receipts[0].outcome, "applied", JSON.stringify(receipts[0]));
  return { pm: pm.id as string, meter, before, after: await detail(pm.id) };
}

it("j2. a fixed meter-only order finished offline at 990 and synced after 1,005 is next due at 1,500: 1,000 stays recorded once as overdue and no extra order opens", async () => {
  const { pm, meter, before, after } = await finishedOfflineBefore1005(
    "2029-01-01",
    "Sample Blower BL-21",
  );
  assert.deepEqual(rows(before.outcomes), [["overdue", null, 1_000]]);
  assert.equal(after.pm.next_due_reading, 1_500);
  assert.equal(after.open_work_order, null);
  assert.deepEqual(rows(after.outcomes), [
    ["overdue", null, 1_000],
    ["late", null, 500],
  ]);
  assert.equal(after.outcomes[1].ended_reading, 990);
  assert.equal((await orders(pm)).length, 1);
  // The next order opens at 1,450, as it does after a completion made online.
  setDay("2029-04-01");
  await read(meter, 1_455);
  const next = await detail(pm);
  assert.equal(next.open_work_order?.pm_due_reading, 1_500);
  assert.equal(next.outcomes.length, 2);
  assert.equal((await orders(pm)).length, 2);
});

it("j3. the same late sync on a floating or a whichever-first PM counts on from the completion as before", async () => {
  const floating = await finishedOfflineBefore1005(
    "2029-05-01",
    "Sample Blower BL-22",
    { mode: "floating" },
  );
  assert.equal(floating.after.pm.next_due_reading, 1_490);
  assert.equal(floating.after.open_work_order, null);
  assert.deepEqual(rows(floating.after.outcomes), [["late", null, 500]]);

  // The meter governs: its next due point is 500 + 500.
  const day0 = "2029-08-01";
  const both = await finishedOfflineBefore1005(day0, "Sample Blower BL-23", {
    ...timeTrigger(day0, 365, 7),
  });
  assert.deepEqual(
    both.after.outcomes.map((o: Answer) => [o.outcome, o.due_reading]),
    [["late", 500]],
  );
  assert.equal(both.after.open_work_order?.pm_due_reading, 1_000);
});

it("k. a meter trigger added while the time order is open starts from the meter's reading at the cycle's end: never behind, and an order at once past the lead point", async () => {
  const day0 = "2028-06-05";
  setDay(day0);
  const meter = await makeMeter(await makeAsset("Sample Blower BL-2"), 0);
  const { pm } = await makePm(await assetOf(meter), timeTrigger(day0, 30, 3));
  setDay(plus(day0, 27));
  await sweep();
  const order = await openOrder(pm.id);
  assert.equal(order?.pm_due_on, plus(day0, 30));
  await read(meter, 400);
  await edit(pm.id, meterTrigger(meter, 100, 0));
  setDay(plus(day0, 28));
  await read(meter, 495);
  await complete(order?.id);
  const page = await detail(pm.id);
  assert.equal(page.outcomes[0].outcome, "on_time");
  // From 495 the meter's next point not behind is 500, lead 490.
  assert.equal(page.open_work_order?.pm_due_reading, 500);
  assert.equal(page.open_work_order?.pm_cycle_index, 2);
});

it("l. an imported meter PM's first schedule counts from the meter's last reading: never behind, no switched-off backlog", async () => {
  const day0 = "2028-07-03";
  setDay(day0);
  const meter = await makeMeter(await makeAsset("Sample Blower BL-3"), 450);
  const asset = await assetOf(meter);
  const imported = await withActor(h.appPool, h.admin, async (tx) => {
    await tx.client.query("SELECT set_config('hum.source', 'import', true)");
    return createRecord(tx, "pm", {
      site_id: site,
      asset_id: asset,
      title: "Grease blower bearings",
      mode: "fixed",
      ...meterTrigger(meter, 100, 0),
      switched_off: false,
    });
  });
  setDay(plus(day0, 1));
  await sweep();
  let page = await detail(imported.id as string);
  assert.equal(page.pm.state, "switched_off");
  assert.equal(page.pm.next_due_reading, 500);
  setDay(plus(day0, 2));
  await read(meter, 460);
  page = await detail(imported.id as string);
  assert.deepEqual(rows(page.outcomes), []);
  assert.equal(page.pm.next_due_reading, 500);
});

it("m. with every confirmed reading voided, the PM stands as one with no reading yet", async () => {
  const day0 = "2028-08-07";
  setDay(day0);
  const meter = await makeMeter(await makeAsset("Sample Blower BL-4"), null);
  const { pm } = await makePm(await assetOf(meter), {
    mode: "floating",
    ...meterTrigger(meter, 100, 0),
  });
  setDay(plus(day0, 5));
  const misread = await read(meter, 95);
  const order = await openOrder(pm.id);
  assert.equal(order?.pm_due_reading, 100);
  setDay(plus(day0, 6));
  await decide(meter, {
    kind: "void",
    reading_id: misread,
    reason: "Misread dial",
  });
  assert.equal((await openOrder(pm.id))?.id, order?.id);
  setDay(plus(day0, 7));
  await complete(order?.id);
  const page = await detail(pm.id);
  // Floating from the start reading 0, not from the void 95.
  assert.equal(page.pm.next_due_reading, 100);
  assert.deepEqual(page.pm.opens_at, { reading: 90, on: null });
  assert.equal(page.open_work_order, null);
});

const assetState = (asset: string, from: string, to: string) =>
  api("Planner", "POST", `/api/assets/${asset}/state`, { from, to });

it("resume: a meter trigger keeps its due reading", async () => {
  const day0 = "2028-09-04";
  const kinds = [
    ["fixed", false],
    ["floating", false],
    ["fixed", true],
    ["floating", true],
  ] as const;
  for (const pause of ["asset", "switch"] as const)
    for (const [mode, combined] of kinds) {
      const label = `${pause} ${mode}${combined ? " combined" : ""}`;
      setDay(day0);
      const asset = await makeAsset(`Sample Pump ${label}`);
      const meter = await makeMeter(asset, 0);
      const { pm } = await makePm(asset, {
        mode,
        ...meterTrigger(meter, 100, 0),
        ...(combined && timeTrigger(day0, 60, 5)),
      });
      const off = pause === "asset" ? "paused" : "switched_off";
      // Rule 3: due at the start point plus one interval, 0 + 100 and day 60.
      const dueOn = combined ? plus(day0, 60) : null;
      const seen = async (state: string) => {
        const page = await detail(pm.id);
        assert.equal(page.pm.state, state, label);
        assert.equal(page.pm.next_due_reading, 100, label);
        assert.equal(page.pm.next_due_on, dueOn, label);
        return page;
      };
      setDay(plus(day0, 2));
      await read(meter, 50);
      await seen("on");

      setDay(plus(day0, 3));
      if (pause === "asset")
        await assetState(asset, "in_service", "out_of_service");
      else
        await api("Planner", "POST", `${pmPath(pm.id)}/switch-off`, {
          reason: "Line rebuilt",
        });
      await seen(off);
      setDay(plus(day0, 4));
      // Past the lead point of 90, short of the due point.
      await read(meter, 95);
      await sweep();
      const during = await seen(off);
      assert.equal(during.open_work_order, null, label);
      assert.deepEqual(rows(during.outcomes), [], label);

      setDay(plus(day0, 6));
      if (pause === "asset")
        await assetState(asset, "out_of_service", "in_service");
      else await api("Planner", "POST", `${pmPath(pm.id)}/switch-on`);
      const back = await detail(pm.id);
      assert.equal(back.pm.state, "on", label);
      // Rule 9 keeps 100; rule 4 opens its order now the reading is past 90.
      assert.equal(back.open_work_order?.pm_due_reading, 100, label);
      assert.equal(back.open_work_order?.pm_due_on, dueOn, label);
      setDay(plus(day0, 7));
      await read(meter, 97);
      await sweep();
      assert.equal((await orders(pm.id)).length, 1, label);
    }
});

it("resume: a combined PM keeps its meter's due reading when its calendar due date passed during the pause", async () => {
  const day0 = "2028-09-18";
  for (const pause of ["asset", "switch"] as const)
    for (const mode of ["fixed", "floating"] as const) {
      const label = `${pause} ${mode}`;
      setDay(day0);
      const asset = await makeAsset(`Sample Blower ${label}`);
      const meter = await makeMeter(asset, 100);
      const { pm } = await makePm(asset, {
        mode,
        ...meterTrigger(meter, 100, 100),
        ...timeTrigger(day0, 30, 3),
      });
      setDay(plus(day0, 2));
      await read(meter, 145);
      if (pause === "asset")
        await assetState(asset, "in_service", "out_of_service");
      else
        await api("Planner", "POST", `${pmPath(pm.id)}/switch-off`, {
          reason: "Line rebuilt",
        });
      setDay(plus(day0, 31));
      await sweep();
      const off = pause === "asset" ? "paused" : "switched_off";
      let page = await detail(pm.id);
      assert.deepEqual(
        rows(page.outcomes),
        [[off, plus(day0, 30), 200]],
        label,
      );
      assert.equal(page.pm.next_due_reading, 200, label);
      setDay(plus(day0, 32));
      if (pause === "asset")
        await assetState(asset, "out_of_service", "in_service");
      else await api("Planner", "POST", `${pmPath(pm.id)}/switch-on`);
      page = await detail(pm.id);
      assert.equal(page.pm.next_due_reading, 200, label);
      assert.equal(page.open_work_order, null, label);
      // Fixed picks up its grid; floating counts one interval from the return.
      assert.equal(
        page.pm.next_due_on,
        plus(day0, mode === "fixed" ? 60 : 62),
        label,
      );
      setDay(plus(day0, 33));
      await read(meter, 190);
      assert.equal((await openOrder(pm.id))?.pm_due_reading, 200, label);
      assert.equal((await orders(pm.id)).length, 1, label);
    }
});

it("raise now on a meter-only and a combined PM: one order at the next due point, none again at the lead point", async () => {
  const day0 = "2028-10-02";
  for (const combined of [false, true]) {
    const label = combined ? "combined" : "meter-only";
    setDay(day0);
    const asset = await makeAsset(`Sample Fan ${label}`);
    const meter = await makeMeter(asset, 0);
    const { pm } = await makePm(asset, {
      mode: "floating",
      ...meterTrigger(meter, 100, 0),
      ...(combined && timeTrigger(day0, 60, 5)),
    });
    const raise = (status: number) =>
      api("Planner", "POST", `${pmPath(pm.id)}/raise`, undefined, status);
    setDay(plus(day0, 3));
    await read(meter, 95);
    const first = await openOrder(pm.id);
    assert.equal((await raise(409)).error, "pm_work_order_open", label);
    setDay(plus(day0, 4));
    await complete(first?.id);
    assert.equal(
      (await raise(409)).error,
      "pm_not_overdue_for_completion",
      label,
    );

    setDay(plus(day0, 5));
    await assetState(asset, "in_service", "out_of_service");
    setDay(plus(day0, 6));
    // Due at 195 from the completion at 95: that cycle falls due while paused.
    await read(meter, 200);
    assert.equal((await raise(409)).error, "pm_paused", label);
    setDay(plus(day0, 8));
    await assetState(asset, "out_of_service", "in_service");
    const page = await detail(pm.id);
    // Floating restarts from the return: 200 + 100, and day 8 + 60.
    const dueOn = combined ? plus(day0, 68) : null;
    assert.equal(page.pm.needs_attention, true, label);
    assert.equal(page.pm.next_due_reading, 300, label);
    assert.equal(page.pm.next_due_on, dueOn, label);
    assert.equal(page.open_work_order, null, label);

    const raised = await raise(200);
    assert.equal(raised.open_work_order.pm_due_reading, 300, label);
    assert.equal(raised.open_work_order.pm_due_on, dueOn, label);
    // Its own page names the PM, the version that made it and its reading.
    const shown = await api(
      "Planner",
      "GET",
      `/api/work-orders/${raised.open_work_order.id}`,
    );
    const { pm_meter } = shown.work_order;
    assert.equal(pm_meter.pm_id, pm.id, label);
    assert.equal(pm_meter.code, page.pm.code, label);
    assert.equal(pm_meter.title, "Change compressor oil", label);
    assert.equal(pm_meter.version, page.version.number, label);
    assert.equal(pm_meter.unit, "hr", label);
    assert.equal(pm_meter.due_reading, 300, label);
    assert.equal((await raise(409)).error, "pm_work_order_open", label);
    setDay(plus(day0, 9));
    await read(meter, 291);
    await sweep();
    const open = (await orders(pm.id)).filter((o) => o.status !== "complete");
    assert.deepEqual(
      open.map((o) => [o.id, o.pm_due_reading]),
      [[raised.open_work_order.id, 300]],
      label,
    );
  }
});

it("retire ends a meter PM and cancels its open order as for a time PM, the cycle paused at its due reading", async () => {
  const day0 = "2028-11-06";
  setDay(day0);
  const asset = await makeAsset("Sample Press PR-1");
  const meter = await makeMeter(asset, 0);
  const { pm: meterOnly } = await makePm(asset, meterTrigger(meter, 100, 0));
  const { pm: combined } = await makePm(asset, {
    ...meterTrigger(meter, 500, 0),
    ...timeTrigger(day0, 60, 5),
  });
  setDay(plus(day0, 2));
  await read(meter, 95);
  const order = await openOrder(meterOnly.id);
  assert.equal(order?.pm_due_reading, 100);
  assert.equal(await openOrder(combined.id), null);

  setDay(plus(day0, 3));
  await api("Meter admin", "POST", `/api/assets/${asset}/retire`, {
    reason: "Scrapped",
    children: "retire",
    child_ids: [],
  });
  for (const pm of [meterOnly, combined]) {
    const page = await detail(pm.id);
    assert.equal(page.pm.state, "ended");
    assert.equal(page.open_work_order, null);
  }
  const page = await detail(meterOnly.id);
  assert.deepEqual(rows(page.outcomes), [["paused", null, 100]]);
  assert.deepEqual(
    (await orders(meterOnly.id)).map((o) => o.status),
    ["cancelled"],
  );
  const { events } = await api(
    "Planner",
    "GET",
    `/api/work-orders/${order?.id}`,
  );
  const cancelled = events.find((e: Answer) => e.to_status === "cancelled");
  assert.equal(cancelled.reason, "Asset retired");
  assert.deepEqual(rows((await detail(combined.id)).outcomes), []);
  assert.deepEqual(await orders(combined.id), []);
});

it("n. a copied default PM given a meter trigger has no schedule until its first switch-on, then starts at the last confirmed reading", async () => {
  setDay("2028-01-01");
  const asset = randomUUID();
  const found = await h.pool.query<{ type: string; location: string }>(
    `SELECT t.id AS type, l.id AS location FROM asset_type t, location l
      WHERE t.name='Pump' AND l.site_id=$1 LIMIT 1`,
    [site],
  );
  await api(
    "Meter admin",
    "POST",
    `/api/sites/${site}/assets`,
    {
      id: asset,
      name: "Sample pump P-9",
      location_id: found.rows[0]?.location,
      parent_id: null,
      asset_type_id: found.rows[0]?.type,
      field_values: {},
    },
    201,
  );
  const meter = await makeMeter(asset, 0);
  const copies = (
    await h.pool.query<{ id: string }>(
      "SELECT id FROM pm WHERE asset_id=$1 ORDER BY copied_position",
      [asset],
    )
  ).rows.map((pm) => pm.id);
  const [combined = "", meterOnly = ""] = copies;
  await edit(combined, meterTrigger(meter, 100, 0));
  await edit(meterOnly, {
    ...meterTrigger(meter, 100, 0),
    interval_days: null,
    start_on: null,
    lead_days: null,
  });
  setDay("2028-01-05");
  await read(meter, 130);
  await sweep();
  for (const id of [combined, meterOnly]) {
    const { pm, open_work_order } = await detail(id);
    assert.equal(pm.not_switched_on_yet, true);
    assert.equal(pm.next_due_reading, null);
    assert.equal(open_work_order, null);
  }
  for (const id of [combined, meterOnly]) {
    const { pm, outcomes } = await api(
      "Planner",
      "POST",
      `${pmPath(id)}/switch-on`,
    );
    assert.equal(pm.state, "on");
    assert.equal(pm.next_due_reading, 200);
    assert.equal(pm.start_on, id === combined ? "2028-01-05" : null);
    assert.deepEqual(outcomes, []);
  }
  await read(meter, 190);
  for (const id of [combined, meterOnly])
    assert.equal((await openOrder(id))?.pm_due_reading, 200);
});

it("o. an interval edited after a rollover with no order open counts from the shifted start, once", async () => {
  setDay("2028-02-01");
  const asset = await makeAsset("Sample compressor C-9");
  const meter = await makeMeter(asset, 0);
  const pm = (await makePm(asset, meterTrigger(meter, 500, 0))).pm.id;
  await read(meter, 300);
  setDay("2028-02-02");
  await decide(meter, {
    kind: "rollover",
    old_final: 300,
    new_start: 0,
    effective_at: clock.toISOString(),
    reading_id: null,
  });
  assert.equal((await detail(pm)).pm.next_due_reading, 200);
  await edit(pm, { meter_interval: 400 });
  assert.equal((await detail(pm)).pm.next_due_reading, 100);
  await edit(pm, { meter_interval: 600 });
  assert.equal((await detail(pm)).pm.next_due_reading, 300);
  assert.equal(await openOrder(pm), null);
  await read(meter, 240);
  assert.equal((await openOrder(pm))?.pm_due_reading, 300);
});
