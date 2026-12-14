import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import {
  type HeldPm,
  type Proposal,
  type Role,
  type WeekPm,
  type WorkOrder,
  weekPmGroups,
} from "@hum/session";
import type { AiGateway, AiSendResult } from "../src/ai.ts";
import { createApp } from "../src/app.ts";
import { runPmSweep } from "../src/pms.ts";
import { createWeekDrafts } from "../src/week-draft.ts";
import {
  readyToSchedule,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

// PMs in the planner's week (#533; PM rules 6, 7 and 10, AI rule 1): the due
// PMs reach the draft, a drafted PM stays inside its on-time window, and the
// manual week reads the same facts with AI off. The site is on Kiritimati
// (UTC+14), so its day runs ahead of the UTC one.

const WEEK = "2026-12-14";
const ZONE = "Pacific/Kiritimati";

let h: SyncHarness;
let app: ReturnType<typeof createApp>;
let clock = new Date("2026-11-21T00:00:00.000Z");
const now = () => clock.getTime();
const set = (iso: string) => {
  clock = new Date(iso);
};

type Who = Role | "Setup" | "Outsider";
const people = new Map<Who, { id: string; token: string }>();
let site: string;

let enabled = true;
let sends: Record<string, unknown>[] = [];
let answer: (fields: Record<string, unknown>) => AiSendResult = () => ({
  sent: true,
  status: 200,
  body: { placements: [] },
});
const gateway: AiGateway = {
  ready: async () => enabled,
  async send(_site, _feature, fields) {
    sends.push(fields);
    return answer(fields);
  },
};

type WorkOrderAnswer = { work_order: WorkOrder };
type WeekAnswer = { pms: WeekPm[] };

async function call(who: Who, method: string, path: string, body?: unknown) {
  const res = await app.request(`http://hum.test${path}`, {
    method,
    headers: {
      ...h.bearer(people.get(who)?.token ?? ""),
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, data: (await res.json()) as unknown };
}

async function api<T>(
  who: Who,
  method: string,
  path: string,
  body?: unknown,
  status = 200,
): Promise<T> {
  const res = await call(who, method, path, body);
  assert.equal(
    res.status,
    status,
    `${method} ${path} ${JSON.stringify(res.data)}`,
  );
  return res.data as T;
}

const week = (start = WEEK) => `/api/sites/${site}/weeks/${start}`;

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

async function makeMeter(asset: string) {
  const { meter } = await api<{ meter: { id: string } }>(
    "Setup",
    "POST",
    `/api/sites/${site}/assets/${asset}/meters`,
    {
      name: "Run hours",
      kind: "counter",
      unit: "hr",
      flag_multiple: 1000,
      starting_reading: {
        id: randomUUID(),
        value: 0,
        source: "typed",
        recorded_at: clock.toISOString(),
      },
    },
  );
  return meter.id;
}

const read = (meter: string, value: number) =>
  api("Technician", "POST", `/api/sites/${site}/meters/${meter}/readings`, {
    id: randomUUID(),
    value,
    source: "typed",
    recorded_at: clock.toISOString(),
  });

async function makePm(asset: string, title: string, fields: object) {
  const { pm } = await api<{ pm: { id: string } }>(
    "Planner",
    "POST",
    `/api/sites/${site}/pms`,
    { asset_id: asset, title, mode: "fixed", ...fields },
    201,
  );
  return pm.id;
}

/** The PM's open work order, moved on to Planned; its id. */
async function plannedOrder(pm: string) {
  const page = await api<{ open_work_order: { id: string } | null }>(
    "Planner",
    "GET",
    `/api/sites/${site}/pms/${pm}`,
  );
  const id = page.open_work_order?.id;
  assert.ok(id, `no open work order for ${pm}`);
  await api("Planner", "POST", `/api/work-orders/${id}/plan`, {
    from: "approved",
  });
  return id;
}

let shift: string;
let crew: string;
let mixer: string;
const orders: Record<"belt" | "grease" | "pump" | "fan", string> = {
  belt: "",
  grease: "",
  pump: "",
  fan: "",
};

before(async () => {
  h = await startSyncHarness({ now });
  app = createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: {
      ...services(h.appPool, undefined, undefined, now),
      weekDrafts: createWeekDrafts({ pool: h.appPool, gateway, now }),
    },
  });
  site = (await h.createSite("Example Mill", [], ["Viewer"], ZONE)).id;
  const members: [Who, Role[] | null][] = [
    ["Setup", ["Admin", "Planner"]],
    ["Planner", ["Planner"]],
    ["Technician", ["Technician"]],
    ["Manager", ["Manager"]],
    ["Viewer", ["Viewer"]],
    ["Requester", ["Requester"]],
    ["Outsider", null],
  ];
  for (const [who, roles] of members) {
    const id = await h.person(`Sample ${who}`);
    if (roles)
      await withActor(h.appPool, h.admin, (tx) =>
        createRecord(tx, "site_member", {
          site_id: site,
          person_id: id,
          roles,
        }),
      );
    people.set(who, { id, token: (await h.signIn(id)).token });
  }

  const made = await api<{ id: string }>(
    "Planner",
    "POST",
    `/api/sites/${site}/shifts`,
    {
      name: "Day shift",
      start_time: "06:00",
      end_time: "14:00",
      rotation_kind: "weekly",
      days_of_week: [1, 2, 3, 4, 5],
      effective_on: "2026-11-30",
    },
    201,
  );
  shift = made.id;
  crew = (
    await api<{ id: string }>(
      "Planner",
      "POST",
      `/api/sites/${site}/crews`,
      {
        name: "Crew A",
        shift_id: shift,
        member_ids: [people.get("Technician")?.id],
      },
      201,
    )
  ).id;

  // 21 Nov: the pump's meter starts at 0 hr.
  mixer = await makeAsset("Mixer MX-1");
  const pumpAsset = await makeAsset("Pump PU-2");
  const pumpMeter = await makeMeter(pumpAsset);
  const pump = await makePm(pumpAsset, "Change pump oil", {
    meter_id: pumpMeter,
    meter_interval: 1000,
    start_reading: 0,
    meter_lead_percent: 50,
  });

  // 9 Dec: two weekly PMs on the mixer, due Wed 16 and Thu 17, a day each side.
  set("2026-12-09T00:00:00.000Z");
  const belt = await makePm(mixer, "Check mixer belt", {
    start_on: "2026-12-09",
    interval_days: 7,
    lead_days: 3,
  });
  const grease = await makePm(mixer, "Grease mixer bearings", {
    start_on: "2026-12-10",
    interval_days: 7,
    lead_days: 4,
  });

  // 11 Dec: 800 hr in 20 days is 40 a day, and past the pump's lead point.
  // The fan's meter has two readings minutes apart: no forecast yet.
  set("2026-12-11T00:00:00.000Z");
  await read(pumpMeter, 800);
  const fanAsset = await makeAsset("Fan FN-3");
  const fanMeter = await makeMeter(fanAsset);
  const fan = await makePm(fanAsset, "Clean fan blades", {
    meter_id: fanMeter,
    meter_interval: 100,
    start_reading: 0,
    meter_lead_percent: 50,
  });
  set("2026-12-11T00:10:00.000Z");
  await read(fanMeter, 60);

  // Noon on Sun 13 Dec in UTC is 2 am on Mon 14 Dec on Kiritimati.
  set("2026-12-13T12:00:00.000Z");
  await runPmSweep(h.appPool, clock);
  orders.belt = await plannedOrder(belt);
  orders.grease = await plannedOrder(grease);
  orders.pump = await plannedOrder(pump);
  orders.fan = await plannedOrder(fan);
});

after(() => h?.close());

it("reads the week's PMs with AI off, the same for every role that reads the site; others get not found", async () => {
  enabled = false;
  sends = [];
  const { pms } = await api<WeekAnswer>("Planner", "GET", `${week()}/pms`);
  const byId = new Map(pms.map((pm) => [pm.work_order_id, pm]));
  assert.deepEqual(
    pms.map((pm) => pm.work_order_id),
    [orders.belt, orders.grease, orders.pump, orders.fan],
  );
  const group = `${mixer}:${WEEK}`;
  assert.deepEqual(byId.get(orders.belt), {
    work_order_id: orders.belt,
    asset_id: mixer,
    due_this_week: true,
    due_on: "2026-12-16",
    due_reading: null,
    forecast: null,
    governing: "time",
    day: "2026-12-16",
    window: {
      kind: "days",
      from: "2026-12-15",
      through: "2026-12-17",
      forecast: false,
      opened: false,
    },
    no_forecast: null,
    group_key: group,
  });
  assert.deepEqual(
    [byId.get(orders.grease)?.day, byId.get(orders.grease)?.group_key],
    ["2026-12-17", group],
  );
  // Forecast from the site's Monday: 200 hr to go at 40 a day is Sat 19, not
  // the Fri 18 a UTC Sunday would give.
  const pump = byId.get(orders.pump);
  assert.deepEqual(
    [pump?.governing, pump?.day, pump?.forecast, pump?.due_reading],
    [
      "meter",
      "2026-12-19",
      { kind: "date", on: "2026-12-19", average: 40 },
      { value: 1000, from: 900, through: 1100, unit: "hr" },
    ],
  );
  assert.deepEqual(pump?.window, {
    kind: "days",
    from: "2026-12-17",
    through: "2026-12-22",
    forecast: true,
    opened: false,
  });
  const fan = byId.get(orders.fan);
  assert.deepEqual(
    [fan?.due_this_week, fan?.day, fan?.window, fan?.no_forecast],
    [true, null, null, "short_span"],
  );

  for (const who of ["Technician", "Manager", "Viewer"] as const)
    assert.deepEqual(
      await api<WeekAnswer>(who, "GET", `${week()}/pms`),
      { pms },
      who,
    );
  for (const who of ["Requester", "Outsider"] as const)
    assert.equal((await call(who, "GET", `${week()}/pms`)).status, 404, who);
  assert.equal(
    (await call("Planner", "GET", `/api/sites/not-a-site/weeks/${WEEK}/pms`))
      .status,
    404,
  );
  assert.equal(
    (await call("Planner", "GET", `${week("2026-12-15")}/pms`)).status,
    400,
  );
  assert.equal(sends.length, 0);
  enabled = true;
});

it("sends the due PMs, keeps a drafted group together inside its shared window, and holds the rest", async () => {
  enabled = true;
  sends = [];
  // The provider puts the belt check on Monday, the grease on Wednesday and
  // everything else on Monday.
  answer = () => ({
    sent: true,
    status: 200,
    body: {
      placements: [orders.belt, orders.grease, orders.pump, orders.fan].map(
        (id) => ({
          work_order_id: id,
          day: id === orders.grease ? "2026-12-16" : WEEK,
          shift_id: shift,
          crew_id: crew,
          reason: "Crew A has room",
        }),
      ),
    },
  });
  const asked = await api<{ proposal: Proposal; held_pms: HeldPm[] }>(
    "Planner",
    "POST",
    `${week()}/draft`,
  );
  assert.equal(sends.length, 1);
  const fields = sends[0] as { due_pms: string[]; open_work: string[] };
  const group = `${mixer}:${WEEK}`;
  assert.deepEqual(fields.due_pms, [
    `${orders.belt} | ${await codeOf(orders.belt)} | Check mixer belt | 2026-12-16 | - | 2026-12-15 to 2026-12-17 | ${group} | -`,
    `${orders.grease} | ${await codeOf(orders.grease)} | Grease mixer bearings | 2026-12-17 | - | 2026-12-16 to 2026-12-18 | ${group} | -`,
    `${orders.pump} | ${await codeOf(orders.pump)} | Change pump oil | 1000 hr | 2026-12-19 | 2026-12-17 to 2026-12-22 | - | -`,
    `${orders.fan} | ${await codeOf(orders.fan)} | Clean fan blades | 100 hr | - | - | - | -`,
  ]);
  // The fan has no forecast, so the provider is never offered it.
  const offered = fields.open_work.map((line) => line.split(" | "));
  assert.deepEqual(
    offered.map((line) => [line[0], line.at(-1)]).sort(),
    [
      [orders.belt, "on time 2026-12-16 to 2026-12-17"],
      [orders.grease, "on time 2026-12-16 to 2026-12-17"],
      [orders.pump, "on time 2026-12-17 to 2026-12-20"],
    ].sort(),
  );
  assert.ok(!JSON.stringify(fields).includes("Sample"));

  assert.deepEqual(
    asked.proposal.rows.map((r) => [
      r.order.id,
      r.day,
      r.shift_id,
      r.crew_id,
      r.valid,
    ]),
    [
      [orders.belt, "2026-12-16", shift, crew, true],
      [orders.grease, "2026-12-16", shift, crew, true],
    ],
  );
  assert.deepEqual(asked.held_pms, [
    { work_order_id: orders.pump, reason: { kind: "outside_window" } },
    {
      work_order_id: orders.fan,
      reason: { kind: "no_forecast", reason: "short_span" },
    },
  ]);
  assert.deepEqual(
    asked.proposal.leftInBacklog.map((o) => o.id).sort(),
    [orders.pump, orders.fan].sort(),
  );
  const pump = await api<WorkOrderAnswer>(
    "Planner",
    "GET",
    `/api/work-orders/${orders.pump}`,
  );
  assert.deepEqual(
    [pump.work_order.status, pump.work_order.scheduled_day],
    ["planned", null],
  );
});

it("lets the Planner confirm a PM outside its window by hand", async () => {
  await readyToSchedule(
    h.appPool,
    people.get("Planner")?.id ?? "",
    orders.pump,
  );
  const { work_order } = await api<WorkOrderAnswer>(
    "Planner",
    "GET",
    `/api/work-orders/${orders.pump}`,
  );
  const confirmed = await api<{ scheduled: number }>(
    "Planner",
    "POST",
    `${week()}/draft/confirm`,
    {
      placements: [
        {
          work_order_id: orders.pump,
          version: work_order.version,
          day: WEEK,
          shift_id: shift,
          crew_id: crew,
        },
      ],
    },
  );
  assert.equal(confirmed.scheduled, 1);
  const placed = await api<WorkOrderAnswer>(
    "Planner",
    "GET",
    `/api/work-orders/${orders.pump}`,
  );
  assert.deepEqual(
    [placed.work_order.status, placed.work_order.scheduled_day],
    ["scheduled", WEEK],
  );
  // Placing it moves nothing it reads: still forecast for Saturday.
  const { pms } = await api<WeekAnswer>("Viewer", "GET", `${week()}/pms`);
  const pump = pms.find((pm) => pm.work_order_id === orders.pump);
  assert.deepEqual(
    [
      pump?.due_this_week,
      pump?.day,
      pump?.window?.kind === "days" && pump.window.from,
    ],
    [true, "2026-12-19", "2026-12-17"],
  );
});

it("never groups a route's work order, on a location whose asset has a group due the same days", async () => {
  const { work_order: belt } = await api<WorkOrderAnswer>(
    "Planner",
    "GET",
    `/api/work-orders/${orders.belt}`,
  );
  // Two weekly routes past the mixer, both due Wed 16 like its belt check.
  const makeRoute = async (title: string) => {
    const { pm } = await api<{ pm: { id: string } }>(
      "Planner",
      "POST",
      `/api/sites/${site}/routes`,
      {
        location_id: belt.location_id,
        title,
        start_on: "2026-12-09",
        interval_days: 7,
        lead_days: 4,
        checkpoints: [{ asset_id: mixer }],
      },
      201,
    );
    return pm.id;
  };
  const north = await makeRoute("North round");
  const south = await makeRoute("South round");
  await runPmSweep(h.appPool, clock);
  const routes = [await plannedOrder(north), await plannedOrder(south)];

  const { pms } = await api<WeekAnswer>("Planner", "GET", `${week()}/pms`);
  assert.deepEqual(
    pms
      .filter((pm) => routes.includes(pm.work_order_id))
      .map((pm) => [pm.asset_id, pm.day, pm.due_this_week, pm.group_key]),
    [
      [null, "2026-12-16", true, null],
      [null, "2026-12-16", true, null],
    ],
  );
  assert.deepEqual(
    weekPmGroups(pms).map((g) => g.members.map((m) => m.work_order_id)),
    [[orders.belt, orders.grease]],
  );

  const days = new Map([
    [orders.belt, "2026-12-16"],
    [orders.grease, "2026-12-16"],
    [routes[0], "2026-12-15"],
    [routes[1], "2026-12-17"],
  ]);
  answer = () => ({
    sent: true,
    status: 200,
    body: {
      placements: [...days].map(([id, day]) => ({
        work_order_id: id,
        day,
        shift_id: shift,
        crew_id: crew,
        reason: "Crew A has room",
      })),
    },
  });
  const { proposal } = await api<{ proposal: Proposal }>(
    "Planner",
    "POST",
    `${week()}/draft`,
  );
  assert.deepEqual(
    new Map(proposal.rows.map((r) => [r.order.id, r.day])),
    days,
  );
});

async function codeOf(id: string) {
  const { work_order } = await api<WorkOrderAnswer>(
    "Planner",
    "GET",
    `/api/work-orders/${id}`,
  );
  return work_order.code;
}
